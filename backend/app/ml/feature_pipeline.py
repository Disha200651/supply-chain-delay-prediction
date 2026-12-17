"""Shared feature engineering for RoutePulse training and serving.

The :class:`FeatureEngineer` transformer is fitted once during training and
serialized inside the model pipelines. Because the exact same object runs at
inference time, there is zero training-serving skew.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

from .dataset_loader import add_time_features

ENGINEERED_NUMERIC = [
    "implied_avg_speed_kmh",
    "value_per_unit",
    "is_peak_season",
    "is_monsoon_window",
    "route_hist_avg_days",
    "schedule_buffer_ratio",
    "supplier_hist_late_rate",
    "route_method_late_rate",
]

SMOOTHING_ALPHA = 24


def _safe_series(frame: pd.DataFrame, column: str, default) -> pd.Series:
    if column in frame.columns:
        return frame[column]
    return pd.Series(default, index=frame.index)


class FeatureEngineer(BaseEstimator, TransformerMixin):
    """Derive high-signal features from the 8 raw shipment columns."""

    def __init__(self, alpha: int = SMOOTHING_ALPHA):
        self.alpha = alpha

    def fit(self, X, y=None):
        frame = X.copy() if isinstance(X, pd.DataFrame) else pd.DataFrame(X)
        frame = add_time_features(frame)

        # Target for late-rate aggregations.
        if y is None and "is_delayed" in frame.columns:
            y = frame["is_delayed"]
        target = pd.Series(y, index=frame.index) if y is not None else None
        if target is not None:
            target = pd.to_numeric(target, errors="coerce").fillna(0).astype(float)
        global_late_rate = float(target.mean()) if target is not None and len(target) else 0.2
        self.global_late_rate_ = global_late_rate

        # route_hist_avg_days uses actual_days when available.
        if "actual_days" in frame.columns:
            actual = pd.to_numeric(frame["actual_days"], errors="coerce")
        else:
            actual = pd.to_numeric(frame.get("promised_days"), errors="coerce")
        global_avg_days = float(actual.dropna().mean()) if actual.notna().any() else 5.0
        self.global_avg_days_ = global_avg_days

        alpha = int(self.alpha)

        # route -> mean actual days (smoothed toward global mean).
        route_groups = pd.DataFrame({"route": frame["route"].astype(str), "actual": actual})
        route_counts = route_groups.groupby("route")["actual"].count()
        route_sums = route_groups.groupby("route")["actual"].sum()
        route_avg = (route_sums + global_avg_days * alpha) / (route_counts + alpha)
        self.route_avg_days_ = {str(k): float(v) for k, v in route_avg.items()}

        # supplier -> late rate (smoothed).
        if target is not None:
            supplier_frame = pd.DataFrame({"supplier": frame["supplier"].astype(str), "target": target.values})
            s_counts = supplier_frame.groupby("supplier")["target"].count()
            s_sums = supplier_frame.groupby("supplier")["target"].sum()
            supplier_rate = (s_sums + global_late_rate * alpha) / (s_counts + alpha)
            self.supplier_late_rate_ = {str(k): float(v) for k, v in supplier_rate.items()}
        else:
            self.supplier_late_rate_ = {}

        # route + method -> late rate (smoothed).
        if target is not None:
            rm_frame = pd.DataFrame(
                {
                    "key": frame["route"].astype(str) + "||" + frame["shipping_method"].astype(str),
                    "target": target.values,
                }
            )
            rm_counts = rm_frame.groupby("key")["target"].count()
            rm_sums = rm_frame.groupby("key")["target"].sum()
            rm_rate = (rm_sums + global_late_rate * alpha) / (rm_counts + alpha)
            self.route_method_late_rate_ = {str(k): float(v) for k, v in rm_rate.items()}
        else:
            self.route_method_late_rate_ = {}

        return self

    def transform(self, X):
        frame = X.copy() if isinstance(X, pd.DataFrame) else pd.DataFrame(X)
        frame = add_time_features(frame)

        # Ensure required raw columns exist.
        for column in ["supplier", "shipping_method", "route", "origin_region", "destination_region"]:
            if column not in frame.columns:
                frame[column] = "Unknown"
            frame[column] = frame[column].replace({pd.NA: np.nan}).fillna("Unknown").astype(str).astype(object)
        for column in ["distance_km", "order_quantity", "order_value", "promised_days"]:
            if column not in frame.columns:
                frame[column] = 0
            frame[column] = pd.to_numeric(frame[column].replace({pd.NA: np.nan}), errors="coerce")

        promised = frame["promised_days"].fillna(1).clip(lower=0.5)
        distance = frame["distance_km"].fillna(0)
        quantity = frame["order_quantity"].fillna(1).clip(lower=1)
        value = frame["order_value"].fillna(0)

        frame["implied_avg_speed_kmh"] = (distance / (np.maximum(promised, 0.5) * 24)).astype(float)
        frame["value_per_unit"] = (value / np.maximum(quantity, 1)).astype(float)
        months = pd.to_numeric(frame["dispatch_month"], errors="coerce").fillna(1).astype(int)
        frame["is_peak_season"] = months.isin([10, 11, 12, 3]).astype(int)
        frame["is_monsoon_window"] = months.isin([6, 7, 8, 9]).astype(int)

        # Aggregation lookups with global fallback.
        route_avg = frame["route"].astype(str).map(self.route_avg_days_).fillna(self.global_avg_days_).astype(float)
        frame["route_hist_avg_days"] = route_avg
        frame["schedule_buffer_ratio"] = (promised / route_avg.replace(0, np.nan)).fillna(1.0).astype(float)
        frame["supplier_hist_late_rate"] = (
            frame["supplier"].astype(str).map(self.supplier_late_rate_).fillna(self.global_late_rate_).astype(float)
        )
        rm_key = frame["route"].astype(str) + "||" + frame["shipping_method"].astype(str)
        frame["route_method_late_rate"] = (
            rm_key.map(self.route_method_late_rate_).fillna(self.global_late_rate_).astype(float)
        )

        return frame

    def get_feature_names_out(self, input_features=None):
        return np.array(
            list(input_features or []) + [c for c in ENGINEERED_NUMERIC if c not in (input_features or [])],
            dtype=object,
        )
