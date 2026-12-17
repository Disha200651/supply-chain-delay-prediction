"""Operational analytics, model reporting and retraining."""
from __future__ import annotations

import json
import threading
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..auth import get_current_user, require_admin
from ..config import (
    DECISION_THRESHOLD,
    EVALUATION_REPORT,
    RISK_LOW_MAX,
    RISK_MEDIUM_MAX,
)
from ..ml.dataset_loader import load_clean_dataset
from ..ml.inference import ModelNotReadyError, clear_cache, load_resources, score_dataframe
from ..models import User

router = APIRouter(prefix="/analytics", tags=["Analytics"])

_dataset_cache: dict = {"data": None, "source": "", "audit": {}}
_cache_lock = threading.Lock()
_retrain_lock = threading.Lock()


def _dataset():
    with _cache_lock:
        if _dataset_cache["data"] is None:
            frame, source, audit = load_clean_dataset()
            # Analytics needs complete numeric fields for charts and tables. The
            # model path still receives the original NaNs and imputes in-pipeline.
            display_frame = frame.copy()
            for column in ["distance_km", "order_quantity", "order_value", "promised_days"]:
                display_frame[column] = display_frame[column].fillna(display_frame[column].median())
            _dataset_cache["data"] = display_frame
            _dataset_cache["source"] = source
            _dataset_cache["audit"] = audit
        return _dataset_cache["data"], _dataset_cache["source"], _dataset_cache["audit"]


def _clear_caches() -> None:
    with _cache_lock:
        _dataset_cache["data"] = None
        _dataset_cache["source"] = ""
        _dataset_cache["audit"] = {}
    clear_cache()


def _load_report() -> dict:
    if not EVALUATION_REPORT.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evaluation report is missing. Run the training pipeline.",
        )
    with EVALUATION_REPORT.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _apply_filters(frame: pd.DataFrame, supplier: str | None, method: str | None, route: str | None) -> pd.DataFrame:
    filtered = frame
    if supplier:
        filtered = filtered[filtered["supplier"] == supplier]
    if method:
        filtered = filtered[filtered["shipping_method"] == method]
    if route:
        filtered = filtered[filtered["route"] == route]
    return filtered.copy()


def _safe_round(value: float, digits: int = 2) -> float:
    if value is None or pd.isna(value) or np.isinf(value):
        return 0.0
    return round(float(value), digits)


@router.get("/overview")
def overview(
    supplier: str | None = Query(default=None),
    shipping_method: str | None = Query(default=None),
    route: str | None = Query(default=None),
    _user: User = Depends(get_current_user),
) -> dict:
    frame, source, _audit = _dataset()
    filtered = _apply_filters(frame, supplier, shipping_method, route)
    filter_options = {
        "suppliers": sorted(frame["supplier"].dropna().astype(str).unique().tolist()),
        "shipping_methods": sorted(frame["shipping_method"].dropna().astype(str).unique().tolist()),
        "routes": sorted(frame["route"].dropna().astype(str).unique().tolist()),
    }
    route_distances = (
        frame.dropna(subset=["route", "distance_km"])
        .groupby("route")["distance_km"]
        .median()
        .round()
        .astype(int)
        .to_dict()
    )

    if filtered.empty:
        return {
            "kpis": {
                "total_shipments": 0,
                "delay_rate": 0.0,
                "high_risk_orders": 0,
                "delivery_mae": 0.0,
                "top_delayed_mode": "—",
                "top_delayed_mode_rate": 0.0,
            },
            "trend": [],
            "shipping_breakdown": [],
            "high_risk_orders": [],
            "filter_options": filter_options,
            "route_distances": route_distances,
            "dataset_meta": {
                "rows": int(len(frame)),
                "source": source,
                "date_start": None,
                "date_end": None,
            },
        }

    try:
        scored = score_dataframe(filtered, load_resources())
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    scored["delay_probability"] = scored["delay_probability"].clip(0.02, 0.95)
    high_risk_mask = scored["delay_probability"] >= RISK_MEDIUM_MAX
    delivery_mae = float(np.abs(scored["estimated_days"] - scored["actual_days"]).mean())

    method_delay = (
        filtered.groupby("shipping_method")["is_delayed"]
        .agg(["mean", "count"])
        .query("count >= 5")
        .sort_values("mean", ascending=False)
    )
    if method_delay.empty:
        top_mode = filtered.groupby("shipping_method")["is_delayed"].mean().sort_values(ascending=False)
        top_mode_name = str(top_mode.index[0]) if not top_mode.empty else "—"
        top_mode_rate = _safe_round(top_mode.iloc[0] * 100) if not top_mode.empty else 0.0
    else:
        top_mode_name = str(method_delay.index[0])
        top_mode_rate = _safe_round(float(method_delay.iloc[0]["mean"]) * 100)

    working = filtered.copy()
    working["date"] = pd.to_datetime(working["order_date"], errors="coerce")
    trend = []
    if working["date"].notna().any():
        working["month"] = working["date"].dt.to_period("M")
        monthly = (
            working.groupby("month")
            .agg(volume=("is_delayed", "size"), delay_rate=("is_delayed", "mean"))
            .reset_index()
            .sort_values("month")
        )
        for _, month_row in monthly.iterrows():
            period = month_row["month"]
            trend.append(
                {
                    "month": period.strftime("%b %y"),
                    "volume": int(month_row["volume"]),
                    "delay_rate": _safe_round(float(month_row["delay_rate"]) * 100),
                }
            )

    breakdown_frame = filtered.copy()
    breakdown_frame["lateness"] = breakdown_frame["actual_days"] - breakdown_frame["promised_days"]
    breakdown_frame["bucket"] = np.select(
        [breakdown_frame["lateness"] <= 0, breakdown_frame["lateness"] <= 2],
        ["on_time", "minor"],
        default="severe",
    )
    breakdown = (
        breakdown_frame.groupby(["shipping_method", "bucket"])
        .size()
        .unstack(fill_value=0)
        .reset_index()
    )
    shipping_breakdown = []
    for _, row in breakdown.iterrows():
        shipping_breakdown.append(
            {
                "method": str(row["shipping_method"]),
                "on_time": int(row.get("on_time", 0)),
                "minor": int(row.get("minor", 0)),
                "severe": int(row.get("severe", 0)),
            }
        )
    shipping_breakdown.sort(key=lambda item: item["on_time"] + item["minor"] + item["severe"], reverse=True)

    high_risk = scored.loc[high_risk_mask].sort_values("delay_probability", ascending=False).head(12)
    high_risk_orders = []
    for _, row in high_risk.iterrows():
        high_risk_orders.append(
            {
                "shipment_id": str(row["shipment_id"]),
                "supplier": str(row["supplier"]),
                "shipping_method": str(row["shipping_method"]),
                "route": str(row["route"]),
                "distance_km": _safe_round(float(row["distance_km"]), 1),
                "order_quantity": int(row["order_quantity"]),
                "order_value": _safe_round(float(row["order_value"]), 2),
                "promised_days": int(row["promised_days"]),
                "actual_days": int(row["actual_days"]),
                "estimated_days": _safe_round(float(row["estimated_days"]), 1),
                "delay_probability": _safe_round(float(row["delay_probability"]), 4),
                "risk_tier": str(row["risk_tier"]),
                "order_date": pd.to_datetime(row["order_date"]).date().isoformat()
                if pd.notna(pd.to_datetime(row["order_date"], errors="coerce"))
                else None,
                "dispatch_month": int(row["dispatch_month"]),
                "dispatch_day_of_week": int(row["dispatch_day_of_week"]),
                "origin_region": str(row["origin_region"]),
                "destination_region": str(row["destination_region"]),
            }
        )

    dates = pd.to_datetime(filtered["order_date"], errors="coerce")
    return {
        "kpis": {
            "total_shipments": int(len(filtered)),
            "delay_rate": _safe_round(float(filtered["is_delayed"].mean()) * 100),
            "high_risk_orders": int(high_risk_mask.sum()),
            "high_risk_rate": _safe_round(float(high_risk_mask.mean()) * 100),
            "delivery_mae": _safe_round(delivery_mae, 2),
            "top_delayed_mode": top_mode_name,
            "top_delayed_mode_rate": top_mode_rate,
        },
        "trend": trend,
        "shipping_breakdown": shipping_breakdown,
        "high_risk_orders": high_risk_orders,
        "filter_options": filter_options,
        "route_distances": route_distances,
        "dataset_meta": {
            "rows": int(len(frame)),
            "source": source,
            "date_start": dates.min().date().isoformat() if dates.notna().any() else None,
            "date_end": dates.max().date().isoformat() if dates.notna().any() else None,
            "active_rows": int(len(filtered)),
        },
    }


@router.get("/drivers")
def drivers(_user: User = Depends(get_current_user)) -> dict:
    report = _load_report()
    frame, _source, _audit = _dataset()
    sample = frame.sample(n=min(720, len(frame)), random_state=11)
    sample = sample.assign(lateness=sample["actual_days"] - sample["promised_days"])
    on_time = sample[sample["is_delayed"] == 0]
    delayed = sample[sample["is_delayed"] == 1]

    def scatter_rows(subset: pd.DataFrame) -> list[dict]:
        return [
            {
                "distance_km": _safe_round(float(row["distance_km"]), 1),
                "actual_days": int(row["actual_days"]),
                "promised_days": int(row["promised_days"]),
                "shipping_method": str(row["shipping_method"]),
            }
            for _, row in subset.iterrows()
        ]

    supplier_group = (
        frame.groupby("supplier")
        .agg(
            shipments=("is_delayed", "size"),
            delay_rate=("is_delayed", "mean"),
            avg_distance=("distance_km", "mean"),
            avg_actual_days=("actual_days", "mean"),
        )
        .reset_index()
        .sort_values("shipments", ascending=False)
    )
    supplier_reliability = [
        {
            "supplier": str(row["supplier"]),
            "shipments": int(row["shipments"]),
            "delay_rate": _safe_round(float(row["delay_rate"]) * 100),
            "avg_distance": _safe_round(float(row["avg_distance"]), 0),
            "avg_actual_days": _safe_round(float(row["avg_actual_days"]), 1),
        }
        for _, row in supplier_group.iterrows()
    ]

    method_patterns = []
    for method, group in frame.groupby("shipping_method"):
        method_patterns.append(
            {
                "method": str(method),
                "shipments": int(len(group)),
                "delay_rate": _safe_round(float(group["is_delayed"].mean()) * 100),
                "avg_actual_days": _safe_round(float(group["actual_days"].mean()), 1),
                "avg_promised_days": _safe_round(float(group["promised_days"].mean()), 1),
            }
        )
    method_patterns.sort(key=lambda item: item["delay_rate"], reverse=True)

    return {
        "feature_importance": report.get("feature_importance", []),
        "best_model_name": report.get("best_model_name"),
        "scatter": {
            "on_time": scatter_rows(on_time),
            "delayed": scatter_rows(delayed),
        },
        "supplier_reliability": supplier_reliability,
        "shipping_patterns": method_patterns,
        "global_delay_rate": _safe_round(float(frame["is_delayed"].mean()) * 100),
        "total_shipments": int(len(frame)),
    }


@router.get("/slices")
def slices(
    group_by: str = Query(default="supplier", pattern="^(supplier|route)$"),
    model: str | None = Query(default=None),
    _user: User = Depends(get_current_user),
) -> dict:
    report = _load_report()
    available_models = report.get("models", {})
    if not available_models:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Model metrics are unavailable.")
    selected = model if model in available_models else report.get("best_model")
    slice_groups = report.get("slice_performance", {}).get(selected, {})
    model_rows = [
        {"key": key, "name": value.get("name", key), "f1_score": value.get("f1_score", 0)}
        for key, value in available_models.items()
    ]
    return {
        "group_by": group_by,
        "model": selected,
        "model_name": available_models.get(selected, {}).get("name", selected),
        "models": model_rows,
        "slices": slice_groups.get(group_by, []),
        "reference": report.get("slice_reference", {}),
        "best_model": report.get("best_model"),
        "generated_at": report.get("generated_at"),
    }


@router.get("/models")
def models(_user: User = Depends(require_admin)) -> dict:
    report = _load_report()
    resources = load_resources()
    metadata = resources["metadata"]
    return {
        "models": report.get("models", {}),
        "regression_models": report.get("regression_models", {}),
        "threshold_curves": report.get("threshold_curves", {}),
        "best_model": report.get("best_model"),
        "best_model_name": report.get("best_model_name"),
        "best_regression_model": report.get("best_regression_model"),
        "slice_reference": report.get("slice_reference", {}),
        "feature_importance_by_model": report.get("feature_importance_by_model", {}),
        "split": report.get("split", {}),
        "data_quality": report.get("data_quality", {}),
        "dataset": report.get("dataset", {}),
        "training_config": report.get("training_config", {}),
        "model_metadata": {
            "threshold": metadata.get("threshold", DECISION_THRESHOLD),
            "trained_at": metadata.get("trained_at"),
            "risk_low_max": RISK_LOW_MAX,
            "risk_medium_max": RISK_MEDIUM_MAX,
        },
        "generated_at": report.get("generated_at"),
        "threshold_reference": {
            "default": DECISION_THRESHOLD,
            "min": 0.10,
            "max": 0.90,
            "step": 0.05,
        },
    }


@router.post("/retrain")
def retrain(_user: User = Depends(require_admin)) -> dict:
    if not _retrain_lock.acquire(blocking=False):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A retraining run is already in progress.")
    try:
        from ..ml.train import train_all

        report = train_all()
        _clear_caches()
        return {
            "status": "complete",
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "best_model": report.get("best_model_name"),
            "best_model_f1": report.get("models", {}).get(report.get("best_model"), {}).get("f1_score"),
            "rows_train": report.get("split", {}).get("train_rows"),
            "rows_test": report.get("split", {}).get("test_rows"),
        }
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Retraining failed: {exc}",
        ) from exc
    finally:
        _retrain_lock.release()
