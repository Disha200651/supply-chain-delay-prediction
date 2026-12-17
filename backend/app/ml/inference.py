"""Model loading, guardrails, batch scoring and local factor contributions."""
from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Iterable

import joblib
import numpy as np
import pandas as pd

from ..config import CLASSIFIER_ARTIFACT, INFERENCE_METADATA, REGRESSOR_ARTIFACT, RISK_MEDIUM_MAX
from ..schemas import FactorContribution, GuardrailWarning, PredictionResponse, ShipmentInput, probability_to_tier
from .dataset_loader import FEATURE_COLUMNS, add_time_features

_lock = threading.RLock()
_cache: dict = {"stamp": None, "resources": None}


class ModelNotReadyError(RuntimeError):
    """Raised when the model artifacts are missing or cannot be loaded."""


def artifacts_ready() -> bool:
    return all(path.exists() for path in (CLASSIFIER_ARTIFACT, REGRESSOR_ARTIFACT, INFERENCE_METADATA))


def _artifact_stamp() -> tuple:
    return tuple(
        path.stat().st_mtime if path.exists() else 0.0
        for path in (CLASSIFIER_ARTIFACT, REGRESSOR_ARTIFACT, INFERENCE_METADATA)
    )


def clear_cache() -> None:
    with _lock:
        _cache["stamp"] = None
        _cache["resources"] = None


def load_resources(force: bool = False) -> dict:
    stamp = _artifact_stamp()
    with _lock:
        if not force and _cache["resources"] is not None and _cache["stamp"] == stamp:
            return _cache["resources"]
        if not artifacts_ready():
            raise ModelNotReadyError(
                "Model artifacts are missing. Run `python -m app.ml.train` inside backend/."
            )
        try:
            classifier = joblib.load(CLASSIFIER_ARTIFACT)
            regressor = joblib.load(REGRESSOR_ARTIFACT)
            with INFERENCE_METADATA.open("r", encoding="utf-8") as handle:
                metadata = json.load(handle)
        except Exception as exc:  # pragma: no cover - depends on local files
            raise ModelNotReadyError(f"Could not load model artifacts: {exc}") from exc
        resources = {
            "classifier": classifier,
            "regressor": regressor,
            "metadata": metadata,
            "stamp": stamp,
        }
        _cache["resources"] = resources
        _cache["stamp"] = stamp
        return resources


def _split_route(route: str) -> tuple[str, str]:
    route = str(route or "").strip()
    for separator in ("→", "->"):
        if separator in route:
            origin, destination = route.split(separator, 1)
            return origin.strip(), destination.strip()
    return "Unknown origin", route or "Unknown destination"


def _append_rate_features(frame: pd.DataFrame, metadata: dict) -> pd.DataFrame:
    frame = add_time_features(frame)
    supplier_rates = metadata.get("supplier_rates", {})
    route_rates = metadata.get("route_rates", {})
    prior = float(metadata.get("global_delay_rate", 0.2))
    frame["supplier_hist_delay_rate"] = (
        frame["supplier"].astype(str).map(supplier_rates).fillna(prior).astype(float)
    )
    frame["route_hist_delay_rate"] = (
        frame["route"].astype(str).map(route_rates).fillna(prior).astype(float)
    )
    for column in ["distance_km", "order_quantity", "order_value", "promised_days"]:
        fallback = float(metadata["medians"].get(column, 0) or 0)
        frame[column] = pd.to_numeric(frame[column], errors="coerce").fillna(fallback)
    for column in ["supplier", "shipping_method", "route", "origin_region", "destination_region"]:
        if column not in frame.columns:
            frame[column] = "Unknown"
        frame[column] = frame[column].fillna("Unknown").astype(str)
    frame["dispatch_month"] = pd.to_numeric(frame["dispatch_month"], errors="coerce").fillna(1).clip(1, 12).astype(int)
    frame["dispatch_day_of_week"] = (
        pd.to_numeric(frame["dispatch_day_of_week"], errors="coerce").fillna(2).clip(0, 6).astype(int)
    )
    return frame


def score_dataframe(frame: pd.DataFrame, resources: dict | None = None) -> pd.DataFrame:
    """Score a batch with one model pass. Adds probability and estimated_days."""
    resources = resources or load_resources()
    metadata = resources["metadata"]
    prepared = frame.copy()
    prior = float(metadata.get("global_delay_rate", 0.2))
    probabilities = resources["classifier"].predict_proba(prepared)[:, 1]
    delay_predictions = resources["regressor"].predict(prepared)
    promised = pd.to_numeric(prepared.get("promised_days", 1), errors="coerce").fillna(1.0)
    estimated = promised.astype(float).to_numpy() + np.clip(delay_predictions, 0.0, None)
    output = prepared.copy()
    output["delay_probability"] = np.clip(probabilities, 0.02, 0.95)
    output["estimated_days"] = np.clip(estimated, 1.0, 90.0)
    output["risk_tier"] = np.where(
        output["delay_probability"] < 0.35,
        "Low",
        np.where(output["delay_probability"] < RISK_MEDIUM_MAX, "Medium", "High"),
    )
    # Historical late rates for downstream consumers.
    output["supplier_hist_delay_rate"] = (
        output["supplier"].astype(str).map(metadata.get("supplier_rates", {})).fillna(prior).astype(float)
    )
    output["route_hist_delay_rate"] = (
        output["route"].astype(str).map(metadata.get("route_rates", {})).fillna(prior).astype(float)
    )
    return output


def _records_to_frame(records: list[ShipmentInput]) -> pd.DataFrame:
    rows = []
    for record in records:
        origin = record.origin_region
        destination = record.destination_region
        if not origin or not destination:
            origin, destination = _split_route(record.route)
        rows.append(
            {
                "shipment_id": record.shipment_id,
                "supplier": record.supplier,
                "shipping_method": record.shipping_method,
                "route": record.route,
                "origin_region": origin,
                "destination_region": destination,
                "distance_km": record.distance_km,
                "order_quantity": record.order_quantity,
                "order_value": record.order_value,
                "promised_days": record.promised_days,
                "dispatch_month": record.dispatch_month,
                "dispatch_day_of_week": record.dispatch_day_of_week,
                "order_date": record.order_date,
            }
        )
    return pd.DataFrame(rows)


def _inr(value: float) -> str:
    """Format a number with Indian digit grouping (1,45,000)."""
    rounded = int(round(abs(float(value))))
    text = str(rounded)
    if len(text) <= 3:
        grouped = text
    else:
        last_three = text[-3:]
        rest = text[:-3]
        chunks = []
        while len(rest) > 2:
            chunks.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            chunks.insert(0, rest)
        grouped = ",".join(chunks + [last_three])
    return ("-" if float(value) < 0 else "") + "₹" + grouped


def _format_value(feature: str, value) -> str:
    if feature == "distance_km":
        return f"{float(value):,.0f} km"
    if feature == "order_value":
        return _inr(float(value))
    if feature == "promised_days":
        return f"{int(round(float(value)))} days"
    if feature == "order_quantity":
        return f"{int(round(float(value))):,} units"
    if feature == "dispatch_month":
        month_names = [
            "Jan", "Feb", "Mar", "Apr", "May", "Jun",
            "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ]
        return month_names[int(value) - 1]
    return str(value)


def _local_factors(record: ShipmentInput, current_probability: float, resources: dict) -> list[FactorContribution]:
    metadata = resources["metadata"]
    baseline_values = {
        **metadata["medians"],
        **metadata["modes"],
    }
    local_features = [
        ("supplier", "Supplier"),
        ("shipping_method", "Shipping method"),
        ("route", "Route"),
        ("distance_km", "Distance"),
        ("order_quantity", "Order quantity"),
        ("order_value", "Order value"),
        ("promised_days", "Promised days"),
        ("dispatch_month", "Dispatch month"),
    ]
    current_record = record.model_dump()
    current_record.pop("order_date", None)
    candidate_values = []
    valid_features: list[tuple[str, str]] = []
    for feature, label in local_features:
        candidate = dict(current_record)
        baseline = baseline_values.get(feature)
        if baseline is None:
            continue
        candidate[feature] = baseline
        if feature == "route":
            origin, destination = _split_route(str(baseline))
            candidate["origin_region"] = origin
            candidate["destination_region"] = destination
        try:
            candidate_values.append(ShipmentInput(**candidate))
            valid_features.append((feature, label))
        except Exception:
            continue
    if not candidate_values:
        return []
    candidate_frame = _records_to_frame(candidate_values)
    baseline_probabilities = resources["classifier"].predict_proba(candidate_frame)[:, 1]
    factors: list[FactorContribution] = []
    for (feature, label), baseline_probability in zip(valid_features, baseline_probabilities):
        impact = (current_probability - float(baseline_probability)) * 100
        current_value = getattr(record, feature, None)
        if current_value is None:
            continue
        factors.append(
            FactorContribution(
                feature=feature,
                label=label,
                impact=round(float(impact), 2),
                value=_format_value(feature, current_value),
            )
        )
    return sorted(factors, key=lambda factor: abs(factor.impact), reverse=True)[:8]


def _guardrails(record: ShipmentInput, metadata: dict) -> list[GuardrailWarning]:
    warnings: list[GuardrailWarning] = []
    known_suppliers = set(metadata.get("suppliers", []))
    known_routes = set(metadata.get("routes", []))
    if record.supplier not in known_suppliers:
        warnings.append(
            GuardrailWarning(
                field="supplier",
                message="Unseen supplier. Global historical average used.",
                severity="warning",
            )
        )
    if record.route not in known_routes:
        warnings.append(
            GuardrailWarning(
                field="route",
                message="Unseen route. Global historical average used.",
                severity="warning",
            )
        )
    percentile_99 = metadata.get("percentile_99", {})
    checks = [
        ("distance_km", "Distance", "km"),
        ("order_quantity", "Order quantity", "units"),
        ("order_value", "Order value", "INR"),
        ("promised_days", "Promised days", "days"),
    ]
    for field, label, unit in checks:
        limit = percentile_99.get(field)
        actual = getattr(record, field)
        if limit is not None and float(actual) > float(limit):
            if field == "order_value":
                limit_text = _inr(float(limit))
            else:
                limit_text = f"{float(limit):,.0f} {unit}"
            warnings.append(
                GuardrailWarning(
                    field=field,
                    message=f"{label} exceeds the training 99th percentile ({limit_text}).",
                    severity="warning",
                )
            )
    return warnings


def _reason_codes(resources: dict, frame: pd.DataFrame, prior: float) -> list[str]:
    try:
        fe = resources["classifier"].named_steps["feature_engineer"]
        engineered = fe.transform(frame)
        row = engineered.iloc[0]
    except Exception:
        return []
    reasons: list[str] = []
    ratio = float(row.get("schedule_buffer_ratio", 1.0))
    if ratio < 0.85:
        reasons.append(f"Tight schedule buffer ({ratio:.2f}x route avg)")
    supplier_late = float(row.get("supplier_hist_late_rate", prior))
    if supplier_late > prior + 0.05:
        reasons.append("High supplier historical late rate")
    rm_late = float(row.get("route_method_late_rate", prior))
    if rm_late > prior + 0.05:
        reasons.append("Route-method lane has high late rate")
    if int(row.get("is_monsoon_window", 0)) == 1:
        reasons.append("Monsoon window exposure")
    if int(row.get("is_peak_season", 0)) == 1:
        reasons.append("Peak season load")
    speed = float(row.get("implied_avg_speed_kmh", 0.0))
    if speed > 40:
        reasons.append("Aggressive transit speed")
    return reasons[:3]


def predict_one(record: ShipmentInput) -> PredictionResponse:
    resources = load_resources()
    metadata = resources["metadata"]
    frame = _records_to_frame([record])
    probability = float(resources["classifier"].predict_proba(frame)[0, 1])
    probability = float(np.clip(probability, 0.02, 0.95))
    delay_pred = float(resources["regressor"].predict(frame)[0])
    if probability >= float(metadata.get("threshold", 0.5)):
        estimated = record.promised_days + max(0.0, delay_pred)
    else:
        estimated = float(record.promised_days)
    estimated = float(np.clip(estimated, 1.0, 90.0))
    factors = _local_factors(record, probability, resources)
    threshold = float(metadata.get("threshold", 0.5))
    prior = float(metadata.get("global_delay_rate", 0.2))
    supplier_rate = float(metadata.get("supplier_rates", {}).get(str(record.supplier), prior))
    route_rate = float(metadata.get("route_rates", {}).get(str(record.route), prior))
    reason_codes = _reason_codes(resources, frame, prior)
    return PredictionResponse(
        shipment_id=record.shipment_id,
        delay_probability=round(probability, 4),
        risk_tier=probability_to_tier(probability),
        predicted_delayed=probability >= threshold,
        estimated_days=round(estimated, 1),
        promised_days=record.promised_days,
        day_gap=round(estimated - record.promised_days, 1),
        decision_threshold=threshold,
        supplier_hist_delay_rate=round(supplier_rate, 4),
        route_hist_delay_rate=round(route_rate, 4),
        factors=factors,
        guardrails=_guardrails(record, metadata),
        reason_codes=reason_codes,
    )


def form_options() -> dict:
    resources = load_resources()
    metadata = resources["metadata"]
    report = {}
    from ..config import EVALUATION_REPORT

    if EVALUATION_REPORT.exists():
        with EVALUATION_REPORT.open("r", encoding="utf-8") as handle:
            report = json.load(handle)
    return {
        "suppliers": metadata.get("suppliers", []),
        "shipping_methods": metadata.get("shipping_methods", []),
        "routes": metadata.get("routes", []),
        "route_distances": metadata.get("route_distances", {}),
        "months": list(range(1, 13)),
        "percentile_99": metadata.get("percentile_99", {}),
        "global_delay_rate": metadata.get("global_delay_rate", 0),
        "model_name": metadata.get("model_name", "Gradient Boosting"),
        "regression_name": metadata.get("regression_name", "Gradient Boosting Regressor"),
        "trained_at": metadata.get("trained_at"),
        "dataset_rows": report.get("dataset", {}).get("rows_clean", 0),
    }


def score_uploaded_frame(frame: pd.DataFrame, limit: int = 500) -> tuple[list[dict], list[str]]:
    """Validate and score an uploaded batch. Returns serializable row dictionaries."""
    if len(frame) > limit:
        raise ValueError(f"Batch upload is limited to {limit} rows.")
    normalized = frame.copy()
    normalized.columns = [str(column).strip() for column in normalized.columns]
    lower_lookup = {column.lower(): column for column in normalized.columns}
    expected = ["supplier", "shipping_method", "route", "distance_km", "order_quantity", "order_value", "promised_days", "dispatch_month"]
    mapping = {}
    for column in expected:
        source = lower_lookup.get(column)
        if source is None:
            raise ValueError(f"Missing required column: {column}")
        mapping[column] = source
    normalized = normalized.rename(columns={value: key for key, value in mapping.items()})
    optional_pairs = {
        "shipment_id": "shipment_id",
        "dispatch_day_of_week": "dispatch_day_of_week",
        "origin_region": "origin_region",
        "destination_region": "destination_region",
    }
    for target, source_name in optional_pairs.items():
        source = lower_lookup.get(source_name)
        if source is not None and source not in mapping.values():
            normalized[target] = frame[source]

    records: list[ShipmentInput] = []
    row_numbers: list[int] = []
    errors: list[str] = []
    for position, (_, row) in enumerate(normalized.iterrows()):
        row_number = int(position) + 2
        if row.isna().all():
            continue
        payload = {key: (None if pd.isna(value) else value) for key, value in row.to_dict().items()}
        if payload.get("shipment_id") is None:
            payload["shipment_id"] = None
        try:
            records.append(ShipmentInput(**payload))
            row_numbers.append(row_number)
        except Exception as exc:
            errors.append(f"Row {row_number}: {str(exc).splitlines()[0]}")
    if not records:
        raise ValueError("No valid rows found in the uploaded CSV.")
    record_frame = _records_to_frame(records)
    scored = score_dataframe(record_frame)
    resources = load_resources()
    metadata = resources["metadata"]
    prior = float(metadata.get("global_delay_rate", 0.2))
    try:
        fe = resources["classifier"].named_steps["feature_engineer"]
        engineered = fe.transform(record_frame)
    except Exception:
        engineered = None
    rows: list[dict] = []
    threshold = float(metadata.get("threshold", 0.5))
    for index, record in enumerate(records):
        scored_row = scored.iloc[index]
        probability = float(scored_row["delay_probability"])
        reason_codes: list[str] = []
        if engineered is not None:
            try:
                row_eng = engineered.iloc[index]
                reason_codes = _reason_codes(resources, record_frame.iloc[[index]], prior)
            except Exception:
                reason_codes = []
        rows.append(
            {
                "row_number": row_numbers[index],
                "shipment_id": record.shipment_id,
                "supplier": record.supplier,
                "shipping_method": record.shipping_method,
                "route": record.route,
                "order_value": record.order_value,
                "delay_probability": round(probability, 4),
                "risk_tier": probability_to_tier(probability),
                "predicted_delayed": probability >= threshold,
                "estimated_days": round(float(scored_row["estimated_days"]), 1),
                "promised_days": record.promised_days,
                "day_gap": round(float(scored_row["estimated_days"]) - record.promised_days, 1),
                "decision_threshold": threshold,
                "supplier_hist_delay_rate": round(float(scored_row["supplier_hist_delay_rate"]), 4),
                "route_hist_delay_rate": round(float(scored_row["route_hist_delay_rate"]), 4),
                "reason_codes": reason_codes,
                "factors": [],
                "guardrails": [],
            }
        )
    return rows, errors


def batch_records_from_rows(rows: Iterable[dict]) -> list[ShipmentInput]:
    return [ShipmentInput(**row) for row in rows]
