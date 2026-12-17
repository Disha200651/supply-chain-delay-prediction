"""RoutePulse FastAPI application entry point."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import pandas as pd
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from .auth import hash_password, seed_demo_users
from .config import (
    CORS_ORIGINS,
    EVALUATION_REPORT,
    FALLBACK_DATASET,
)
from .database import SessionLocal, init_db
from .ml.dataset_loader import load_clean_dataset
from .ml.inference import artifacts_ready, clear_cache
from .models import ShipmentRecord
from .routers.analytics_router import router as analytics_router
from .routers.auth_router import router as auth_router
from .routers.predict_router import router as predict_router

logger = logging.getLogger("routepulse")
logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")


def _seed_shipment_records() -> None:
    with SessionLocal() as db:
        existing = db.scalar(select(ShipmentRecord.id).limit(1))
        if existing is not None:
            return
        try:
            frame, _source, _audit = load_clean_dataset()
        except Exception as exc:
            logger.warning("Shipment record seeding skipped: %s", exc)
            return
        recent = frame.sort_values("order_date", ascending=False).head(1200).copy()
        for column in ["distance_km", "order_quantity", "order_value", "promised_days"]:
            recent[column] = recent[column].fillna(frame[column].median())
        for _, row in recent.iterrows():
            order_date = row["order_date"]
            db.add(
                ShipmentRecord(
                    shipment_id=str(row["shipment_id"]),
                    order_date=order_date.date() if pd.notna(order_date) else None,
                    supplier=str(row["supplier"]),
                    shipping_method=str(row["shipping_method"]),
                    origin_region=str(row["origin_region"]),
                    destination_region=str(row["destination_region"]),
                    route=str(row["route"]),
                    distance_km=float(row["distance_km"]),
                    order_quantity=int(round(row["order_quantity"])),
                    order_value=float(row["order_value"]),
                    promised_days=int(round(row["promised_days"])),
                    actual_days=int(row["actual_days"]),
                    is_delayed=bool(row["is_delayed"]),
                )
            )
        db.commit()
        logger.info("Seeded %s shipment records", len(recent))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_demo_users(db)
    logger.info("Demo accounts ready")

    if not artifacts_ready():
        logger.info("Model artifacts missing. Training now; this runs once.")
        try:
            from .ml.train import train_all

            train_all()
            clear_cache()
        except Exception as exc:  # pragma: no cover - depends on local dataset
            logger.error("Automatic training failed: %s", exc)
    else:
        logger.info("Model artifacts loaded")

    if not FALLBACK_DATASET.exists() and not EVALUATION_REPORT.exists():
        logger.warning("Dataset and evaluation report are both missing")
    _seed_shipment_records()
    logger.info("RoutePulse API ready")
    yield


app = FastAPI(
    title="RoutePulse Logistics API",
    description="Supply chain delay prediction and operational analytics.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/api")
app.include_router(predict_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": "RoutePulse Logistics API",
        "models_ready": artifacts_ready(),
    }


@app.get("/")
def root() -> dict:
    return {
        "service": "RoutePulse Logistics API",
        "docs": "/docs",
        "health": "/api/health",
    }
