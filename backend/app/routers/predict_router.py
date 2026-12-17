"""Single, batch and historical delay predictions."""
from __future__ import annotations

import io
import json

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import DECISION_THRESHOLD
from ..database import get_db
from ..ml.inference import (
    ModelNotReadyError,
    form_options,
    predict_one,
    score_uploaded_frame,
)
from ..models import PredictionLog, User
from ..schemas import (
    BatchResponse,
    FactorContribution,
    LiveTelemetry,
    PredictionHistoryOut,
    PredictionResponse,
    ShipmentInput,
    probability_to_tier,
)
from ..services.live_telemetry import get_live_telemetry

router = APIRouter(prefix="/predict", tags=["Prediction"])

WEATHER_FLAG_PENALTIES = {
    "heavy_rain": 0.04,
    "fog_visibility": 0.03,
    "extreme_heat": 0.03,
    "severe_wind": 0.02,
}
WEATHER_FLAG_LABELS = {
    "heavy_rain": "Heavy rain",
    "fog_visibility": "Fog / low visibility",
    "extreme_heat": "Extreme heat",
    "severe_wind": "Severe wind",
}
WEATHER_ADJUSTMENT_CAP = 0.09
TRAFFIC_ADJUSTMENT_CAP = 0.06
TRAFFIC_EXTRA_DAYS_CAP = 3.0


def _serialize_factors(response: PredictionResponse) -> list[dict]:
    return [factor.model_dump() for factor in response.factors]


def _apply_live_adjustment(record: ShipmentInput, response: PredictionResponse) -> PredictionResponse:
    """Apply bounded live weather and traffic adjustments on top of the base ML output."""
    base_probability = float(response.delay_probability)
    base_estimated_days = float(response.estimated_days)
    live = get_live_telemetry(
        route=record.route,
        origin_region=record.origin_region,
        destination_region=record.destination_region,
        distance_km=record.distance_km,
    )
    telemetry = LiveTelemetry(**live)

    weather_adjustment = sum(
        WEATHER_FLAG_PENALTIES.get(flag, 0.0) for flag in telemetry.weather_flags
    )
    weather_adjustment = min(weather_adjustment, WEATHER_ADJUSTMENT_CAP)

    traffic_adjustment = 0.0
    if telemetry.traffic_ratio > 1.05:
        traffic_adjustment = min(
            TRAFFIC_ADJUSTMENT_CAP, (telemetry.traffic_ratio - 1.0) * 0.10
        )

    live_adjustment = min(weather_adjustment + traffic_adjustment, 0.15)
    adjusted_probability = round(min(max(base_probability + live_adjustment, 0.0), 0.99), 4)

    extra_transit_days = 0.0
    if telemetry.traffic_ratio > 1.10:
        extra_transit_days = min(
            TRAFFIC_EXTRA_DAYS_CAP, (telemetry.traffic_ratio - 1.0) * 2.0
        )
    adjusted_estimated_days = round(
        min(max(base_estimated_days + extra_transit_days, 1.0), 90.0), 1
    )

    factors = list(response.factors)
    if traffic_adjustment > 0:
        normal_min = telemetry.normal_duration_min
        live_min = telemetry.traffic_duration_min
        if normal_min is not None and live_min is not None:
            traffic_value = (
                f"{telemetry.traffic_ratio:.2f}x · {live_min:.0f} min vs {normal_min:.0f} min"
            )
        else:
            traffic_value = f"{telemetry.traffic_ratio:.2f}x traffic"
        factors.append(
            FactorContribution(
                feature="live_traffic",
                label="Live traffic",
                impact=round(traffic_adjustment * 100, 2),
                value=traffic_value,
            )
        )
    if weather_adjustment > 0:
        labels = [
            WEATHER_FLAG_LABELS.get(flag, flag.replace("_", " "))
            for flag in telemetry.weather_flags
        ]
        factors.append(
            FactorContribution(
                feature="live_weather",
                label="Live weather",
                impact=round(weather_adjustment * 100, 2),
                value=", ".join(labels),
            )
        )
    factors.sort(key=lambda factor: abs(factor.impact), reverse=True)

    threshold = float(response.decision_threshold)
    return response.model_copy(
        update={
            "delay_probability": adjusted_probability,
            "risk_tier": probability_to_tier(adjusted_probability),
            "predicted_delayed": adjusted_probability >= threshold,
            "estimated_days": adjusted_estimated_days,
            "day_gap": round(adjusted_estimated_days - response.promised_days, 1),
            "factors": factors,
            "base_delay_probability": round(base_probability, 4),
            "base_estimated_days": round(base_estimated_days, 1),
            "live_adjustment": round(live_adjustment, 4),
            "live_telemetry": telemetry,
        }
    )


def _log_prediction(
    db: Session,
    user: User,
    record: ShipmentInput,
    response: PredictionResponse,
    source: str,
) -> None:
    log = PredictionLog(
        user_id=user.id,
        shipment_ref=response.shipment_id,
        supplier=record.supplier,
        shipping_method=record.shipping_method,
        route=record.route,
        origin_region=record.origin_region or "Unknown origin",
        destination_region=record.destination_region or "Unknown destination",
        distance_km=record.distance_km,
        order_quantity=record.order_quantity,
        order_value=record.order_value,
        promised_days=record.promised_days,
        dispatch_month=record.dispatch_month,
        delay_probability=response.delay_probability,
        risk_tier=response.risk_tier,
        predicted_delayed=response.predicted_delayed,
        estimated_days=response.estimated_days,
        factors=_serialize_factors(response),
        source=source,
    )
    db.add(log)


@router.post("", response_model=PredictionResponse)
def create_prediction(
    payload: ShipmentInput,
    log_prediction: bool = Query(default=True, alias="log"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> PredictionResponse:
    try:
        response = _apply_live_adjustment(payload, predict_one(payload))
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    if log_prediction:
        _log_prediction(db, user, payload, response, "single")
        db.commit()
    return response


@router.post("/batch", response_model=BatchResponse)
async def batch_prediction(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BatchResponse:
    filename = (file.filename or "").lower()
    if not filename.endswith(".csv"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Upload a CSV file.")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The uploaded CSV is empty.")
    if content[:4] == b"PK\x03\x04":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is an Excel (.xlsx) archive, not a plain CSV. Save as CSV (UTF-8) and retry.",
        )
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("latin-1")
    try:
        frame = pd.read_csv(io.StringIO(text))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not parse CSV: {exc}") from exc
    try:
        rows, errors = score_uploaded_frame(frame)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    for row in rows:
        record = ShipmentInput(
            shipment_id=row.get("shipment_id"),
            supplier=row["supplier"],
            shipping_method=row["shipping_method"],
            route=row["route"],
            distance_km=max(float(row.get("distance_km", 1) or 1), 1),
            order_quantity=max(int(row.get("order_quantity", 1) or 1), 1),
            order_value=max(float(row.get("order_value", 0) or 0), 0),
            promised_days=max(int(row.get("promised_days", 1) or 1), 1),
            dispatch_month=int(row.get("dispatch_month", 1) or 1),
        )
        response = PredictionResponse(**row)
        _log_prediction(db, user, record, response, "batch")
    db.commit()

    high_risk_count = sum(1 for row in rows if row["risk_tier"] == "High")
    medium_risk_count = sum(1 for row in rows if row["risk_tier"] == "Medium")
    low_risk_count = sum(1 for row in rows if row["risk_tier"] == "Low")
    avg_delay_probability = (
        sum(float(row["delay_probability"]) for row in rows) / len(rows) if rows else 0.0
    )
    total_value_at_risk = sum(
        float(row.get("order_value", 0) or 0) for row in rows if row["risk_tier"] == "High"
    )
    from ..schemas import BatchSummary

    summary = BatchSummary(
        total_rows=len(rows),
        high_risk_count=high_risk_count,
        medium_risk_count=medium_risk_count,
        low_risk_count=low_risk_count,
        avg_delay_probability=round(avg_delay_probability, 4),
        total_value_at_risk=round(total_value_at_risk, 2),
    )
    return BatchResponse(
        rows=rows,
        total=len(rows),
        high_risk=high_risk_count,
        medium_risk=medium_risk_count,
        low_risk=low_risk_count,
        avg_delay_probability=round(avg_delay_probability, 4),
        total_value_at_risk=round(total_value_at_risk, 2),
        summary=summary,
        errors=errors,
    )


@router.get("/sample-csv")
def sample_csv(_user: User = Depends(get_current_user)) -> Response:
    try:
        options = form_options()
        suppliers = options["suppliers"]
        methods = options["shipping_methods"]
        routes = options["routes"]
    except ModelNotReadyError:
        suppliers = ["Deccan Cargo Movers", "BharatRoad Logistics", "Malabar Coastal Freight"]
        methods = ["Surface PTL", "Surface FTL", "Coastal Ship"]
        routes = ["Mumbai, MH → Bengaluru, KA", "Delhi NCR → Kolkata, WB", "Kochi, KL → Chennai, TN"]
    if not suppliers or not methods or not routes:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="No model options available.")
    sample_rows = []
    prefixes = ["BATCH-001", "BATCH-002", "BATCH-003", "BATCH-004", "BATCH-005"]
    supplier_picks = ["Deccan Cargo Movers", "BharatRoad Logistics", "Malabar Coastal Freight", "Coromandel Rapid Logistics", "Sahyadri Freight Lines"]
    method_picks = ["Surface PTL", "Surface FTL", "Coastal Ship", "Air Cargo", "Rail Cargo"]
    route_picks = [
        ("Mumbai, MH → Bengaluru, KA", 985),
        ("Delhi NCR → Kolkata, WB", 1530),
        ("Kochi, KL → Chennai, TN", 690),
        ("Bengaluru, KA → Chennai, TN", 350),
        ("Hubballi, KA → Mumbai, MH", 580),
    ]
    quantities = [240, 120, 60, 18, 400]
    order_values = [185000, 462000, 128000, 96000, 742000]
    promised_days = [4, 5, 6, 2, 4]
    dispatch_months = [7, 11, 8, 10, 3]
    dispatch_days = [2, 4, 1, 5, 3]
    for index in range(5):
        route, distance = route_picks[index]
        supplier = supplier_picks[index] if supplier_picks[index] in suppliers else suppliers[index % len(suppliers)]
        method = method_picks[index] if method_picks[index] in methods else methods[index % len(methods)]
        if route not in routes:
            route, distance = route_picks[index]
        sample_rows.append(
            {
                "shipment_id": prefixes[index],
                "supplier": supplier,
                "shipping_method": method,
                "route": route,
                "distance_km": distance,
                "order_quantity": quantities[index],
                "order_value": order_values[index],
                "promised_days": promised_days[index],
                "dispatch_month": dispatch_months[index],
                "dispatch_day_of_week": dispatch_days[index],
            }
        )
    csv_content = pd.DataFrame(sample_rows).to_csv(index=False)
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="routepulse_batch_sample.csv"'},
    )


@router.get("/history", response_model=list[PredictionHistoryOut])
def prediction_history(
    limit: int = Query(default=100, ge=1, le=250),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[PredictionLog]:
    return list(
        db.scalars(
            select(PredictionLog)
            .where(PredictionLog.user_id == user.id)
            .order_by(PredictionLog.created_at.desc())
            .limit(limit)
        )
    )


@router.get("/options")
def prediction_options(_user: User = Depends(get_current_user)) -> dict:
    try:
        return form_options()
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/health")
def prediction_health(_user: User = Depends(get_current_user)) -> dict:
    try:
        options = form_options()
        return {
            "status": "ready",
            "model": options["model_name"],
            "regression_model": options["regression_name"],
            "trained_at": options["trained_at"],
            "threshold": DECISION_THRESHOLD,
        }
    except ModelNotReadyError as exc:
        return {"status": "models_missing", "detail": str(exc)}
