"""Pydantic v2 request and response schemas."""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from .config import RISK_LOW_MAX, RISK_MEDIUM_MAX


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return " ".join(value.split())


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    role: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ShipmentInput(BaseModel):
    shipment_id: str | None = Field(default=None, max_length=80)
    supplier: str = Field(min_length=1, max_length=160)
    shipping_method: str = Field(min_length=1, max_length=60)
    route: str = Field(min_length=3, max_length=280)
    distance_km: float = Field(gt=0, le=50000)
    order_quantity: int = Field(gt=0, le=1_000_000)
    order_value: float = Field(ge=0, le=100_000_000)
    promised_days: int = Field(gt=0, le=120)
    dispatch_month: int = Field(ge=1, le=12)
    dispatch_day_of_week: int = Field(default=2, ge=0, le=6)
    order_date: date | None = None
    origin_region: str | None = Field(default=None, max_length=120)
    destination_region: str | None = Field(default=None, max_length=120)

    @field_validator("supplier", "shipping_method", "route")
    @classmethod
    def strip_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Value cannot be empty")
        return value

    @model_validator(mode="after")
    def derive_regions(self) -> "ShipmentInput":
        if not self.origin_region or not self.destination_region:
            separator = "→" if "→" in self.route else "->"
            if separator in self.route:
                origin, destination = self.route.split(separator, 1)
                self.origin_region = self.origin_region or origin.strip()
                self.destination_region = self.destination_region or destination.strip()
            else:
                self.origin_region = self.origin_region or "Unknown origin"
                self.destination_region = self.destination_region or self.route.strip()
        return self


class FactorContribution(BaseModel):
    feature: str
    label: str
    impact: float
    value: str


class GuardrailWarning(BaseModel):
    field: str
    message: str
    severity: Literal["warning", "info", "error"] = "warning"


class WeatherSnapshot(BaseModel):
    status: Literal["live", "fallback"] = "fallback"
    city: str
    condition: str = "Fallback"
    temperature_c: float | None = None
    wind_kph: float | None = None
    visibility_km: float | None = None
    flags: list[str] = []


class LiveTelemetry(BaseModel):
    weather_status: Literal["live", "fallback"] = "fallback"
    traffic_status: Literal["live", "fallback"] = "fallback"
    origin_weather: WeatherSnapshot
    destination_weather: WeatherSnapshot
    weather_flags: list[str] = []
    live_distance_km: float
    normal_duration_min: float | None = None
    traffic_duration_min: float | None = None
    traffic_ratio: float = 1.0


class PredictionResponse(BaseModel):
    shipment_id: str | None
    delay_probability: float
    risk_tier: Literal["Low", "Medium", "High"]
    predicted_delayed: bool
    estimated_days: float
    promised_days: int
    day_gap: float
    decision_threshold: float
    supplier_hist_delay_rate: float
    route_hist_delay_rate: float
    factors: list[FactorContribution]
    guardrails: list[GuardrailWarning]
    reason_codes: list[str] = []
    base_delay_probability: float | None = None
    base_estimated_days: float | None = None
    live_adjustment: float = 0.0
    live_telemetry: LiveTelemetry | None = None


class BatchRow(PredictionResponse):
    row_number: int
    supplier: str
    shipping_method: str
    route: str


class BatchSummary(BaseModel):
    total_rows: int
    high_risk_count: int
    medium_risk_count: int
    low_risk_count: int
    avg_delay_probability: float
    total_value_at_risk: float


class BatchResponse(BaseModel):
    rows: list[BatchRow]
    total: int
    high_risk: int
    medium_risk: int = 0
    low_risk: int = 0
    avg_delay_probability: float = 0.0
    total_value_at_risk: float = 0.0
    summary: BatchSummary | None = None
    errors: list[str] = []


class PredictionHistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    shipment_ref: str | None
    supplier: str
    shipping_method: str
    route: str
    distance_km: float
    order_quantity: int
    order_value: float
    promised_days: int
    dispatch_month: int
    delay_probability: float
    risk_tier: str
    predicted_delayed: bool
    estimated_days: float
    factors: list
    source: str
    created_at: datetime


class FilterOptions(BaseModel):
    suppliers: list[str]
    shipping_methods: list[str]
    routes: list[str]
    months: list[int]
    percentile_99: dict[str, float]
    global_delay_rate: float


def probability_to_tier(probability: float) -> str:
    if probability < RISK_LOW_MAX:
        return "Low"
    if probability < RISK_MEDIUM_MAX:
        return "Medium"
    return "High"
