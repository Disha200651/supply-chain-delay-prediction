"""SQLAlchemy persistence models."""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="ops", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    predictions: Mapped[list["PredictionLog"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class ShipmentRecord(Base):
    __tablename__ = "shipment_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    shipment_id: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    order_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    supplier: Mapped[str] = mapped_column(String(160), nullable=False)
    shipping_method: Mapped[str] = mapped_column(String(60), nullable=False)
    origin_region: Mapped[str] = mapped_column(String(120), nullable=False)
    destination_region: Mapped[str] = mapped_column(String(120), nullable=False)
    route: Mapped[str] = mapped_column(String(280), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    order_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    order_value: Mapped[float] = mapped_column(Float, nullable=False)
    promised_days: Mapped[int] = mapped_column(Integer, nullable=False)
    actual_days: Mapped[int] = mapped_column(Integer, nullable=False)
    is_delayed: Mapped[bool] = mapped_column(Boolean, nullable=False)


class PredictionLog(Base):
    __tablename__ = "prediction_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    shipment_ref: Mapped[str | None] = mapped_column(String(80), nullable=True)
    supplier: Mapped[str] = mapped_column(String(160), nullable=False)
    shipping_method: Mapped[str] = mapped_column(String(60), nullable=False)
    route: Mapped[str] = mapped_column(String(280), nullable=False)
    origin_region: Mapped[str] = mapped_column(String(120), nullable=False)
    destination_region: Mapped[str] = mapped_column(String(120), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    order_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    order_value: Mapped[float] = mapped_column(Float, nullable=False)
    promised_days: Mapped[int] = mapped_column(Integer, nullable=False)
    dispatch_month: Mapped[int] = mapped_column(Integer, nullable=False)
    delay_probability: Mapped[float] = mapped_column(Float, nullable=False)
    risk_tier: Mapped[str] = mapped_column(String(20), nullable=False)
    predicted_delayed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    estimated_days: Mapped[float] = mapped_column(Float, nullable=False)
    factors: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    source: Mapped[str] = mapped_column(String(20), default="single", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    user: Mapped["User"] = relationship(back_populates="predictions")
