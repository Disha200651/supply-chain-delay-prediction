"""Dataset ingestion, normalization, generation and cleaning.

RoutePulse accepts a Kaggle CSV placed in ``backend/data`` and normalizes it to a
single schema. When no CSV is present, it creates a reproducible 8,000-row data
set with realistic logistics relationships and deliberate data-quality defects.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import pandas as pd

from ..config import DATA_DIR, FALLBACK_DATASET, KAGGLE_FILENAMES

UNIFIED_COLUMNS = [
    "shipment_id",
    "order_date",
    "supplier",
    "shipping_method",
    "origin_region",
    "destination_region",
    "route",
    "distance_km",
    "order_quantity",
    "order_value",
    "promised_days",
    "actual_days",
    "is_delayed",
]

CATEGORICAL_FEATURES = [
    "supplier",
    "shipping_method",
    "route",
    "origin_region",
    "destination_region",
]

NUMERIC_FEATURES = [
    "distance_km",
    "order_quantity",
    "order_value",
    "promised_days",
    "dispatch_day_of_week",
    "dispatch_month",
    "implied_avg_speed_kmh",
    "value_per_unit",
    "is_peak_season",
    "is_monsoon_window",
    "route_hist_avg_days",
    "schedule_buffer_ratio",
    "supplier_hist_late_rate",
    "route_method_late_rate",
]

FEATURE_COLUMNS = NUMERIC_FEATURES + CATEGORICAL_FEATURES

SHIPPING_METHODS = [
    "Surface FTL",
    "Surface PTL",
    "Rail Cargo",
    "Air Cargo",
    "Coastal Ship",
]

SUPPLIERS = {
    "BharatRoad Logistics": 0.07,
    "Deccan Cargo Movers": 0.18,
    "Sahyadri Freight Lines": 0.24,
    "Kaveri Express Supply": 0.10,
    "Vindhya TransLogix": 0.16,
    "Ganga Bulk Carriers": 0.27,
    "Malabar Coastal Freight": 0.29,
    "Aravalli ColdChain & Cargo": 0.09,
    "Narmada Industrial Supply": 0.15,
    "Coromandel Rapid Logistics": 0.08,
}

# (origin, destination, highway/air/coastal distance in km, lane difficulty)
ROUTES = [
    ("Mumbai, MH", "Bengaluru, KA", 985, 1.08),
    ("Mumbai, MH", "Delhi NCR", 1420, 1.00),
    ("Bengaluru, KA", "Chennai, TN", 350, 0.82),
    ("Bengaluru, KA", "Hyderabad, TS", 570, 0.88),
    ("Chennai, TN", "Kolkata, WB", 1670, 1.12),
    ("Delhi NCR", "Kolkata, WB", 1530, 1.05),
    ("Delhi NCR", "Ahmedabad, GJ", 950, 0.95),
    ("Pune, MH", "Hyderabad, TS", 560, 0.90),
    ("Ahmedabad, GJ", "Mumbai, MH", 530, 0.86),
    ("Hubballi, KA", "Mumbai, MH", 580, 1.14),
    ("Hubballi, KA", "Bengaluru, KA", 410, 1.02),
    ("Kochi, KL", "Chennai, TN", 690, 1.16),
    ("Jaipur, RJ", "Lucknow, UP", 575, 0.98),
    ("Visakhapatnam, AP", "Hyderabad, TS", 620, 1.06),
    ("Surat, GJ", "Indore, MP", 450, 0.92),
]

# Exact corridor distance keyed by the stored route label.
ROUTE_DISTANCES = {
    f"{origin} → {destination}": int(base_distance)
    for origin, destination, base_distance, _lane_risk in ROUTES
}

# Lanes that carry the Western Ghats and coastal monsoon load.
MONSOON_SENSITIVE_LANES = {
    ("Mumbai, MH", "Bengaluru, KA"),
    ("Hubballi, KA", "Mumbai, MH"),
    ("Hubballi, KA", "Bengaluru, KA"),
    ("Kochi, KL", "Chennai, TN"),
    ("Chennai, TN", "Kolkata, WB"),
}

# Transit-time multiplier per carrier. A tighter spread keeps high-risk
# shipments spread across the network instead of one carrier dominating.
SUPPLIER_RELIABILITY = {
    "BharatRoad Logistics": 0.94,
    "Deccan Cargo Movers": 1.03,
    "Sahyadri Freight Lines": 1.09,
    "Kaveri Express Supply": 0.96,
    "Vindhya TransLogix": 1.05,
    "Ganga Bulk Carriers": 1.10,
    "Malabar Coastal Freight": 1.12,
    "Aravalli ColdChain & Cargo": 0.95,
    "Narmada Industrial Supply": 1.01,
    "Coromandel Rapid Logistics": 0.92,
}

# Mode speed in km per operating day.
METHOD_SPEED_KM_PER_DAY = {
    "Surface FTL": 640,
    "Surface PTL": 480,
    "Rail Cargo": 700,
    "Air Cargo": 1800,
    "Coastal Ship": 780,
}

# Service buffer in the committed delivery window, in days. Premium modes
# promise more slack; part truckload commits tighter than it can hold.
METHOD_PROMISE_BUFFER = {
    "Surface FTL": 0.0,
    "Surface PTL": -0.35,
    "Rail Cargo": 0.2,
    "Air Cargo": 1.2,
    "Coastal Ship": 0.4,
}

# Fixed terminal handling at each end of the move, in days.
METHOD_HANDLING_DAYS = {
    "Surface FTL": 1.6,
    "Surface PTL": 2.4,
    "Rail Cargo": 2.6,
    "Air Cargo": 1.5,
    "Coastal Ship": 3.2,
}


def add_time_features(df: pd.DataFrame) -> pd.DataFrame:
    """Add dispatch calendar features consistently across training and serving."""
    frame = df.copy()
    if "order_date" in frame.columns:
        dates = pd.to_datetime(frame["order_date"], errors="coerce")
    else:
        dates = pd.Series(pd.NaT, index=frame.index)
    if "dispatch_month" not in frame.columns:
        frame["dispatch_month"] = dates.dt.month.fillna(1).astype(int)
    else:
        frame["dispatch_month"] = pd.to_numeric(frame["dispatch_month"], errors="coerce").fillna(1).clip(1, 12).astype(int)
    if "dispatch_day_of_week" not in frame.columns:
        frame["dispatch_day_of_week"] = dates.dt.dayofweek.fillna(2).astype(int)
    else:
        frame["dispatch_day_of_week"] = (
            pd.to_numeric(frame["dispatch_day_of_week"], errors="coerce").fillna(2).clip(0, 6).astype(int)
        )
    return frame


def _pick_method(rng: np.random.Generator, distance: float) -> str:
    if distance > 1500:
        weights = [0.30, 0.18, 0.28, 0.14, 0.10]
    elif distance > 700:
        weights = [0.34, 0.26, 0.22, 0.10, 0.08]
    else:
        weights = [0.34, 0.38, 0.14, 0.10, 0.04]
    weights_array = np.array(weights, dtype=float)
    weights_array = weights_array / weights_array.sum()
    return str(rng.choice(SHIPPING_METHODS, p=weights_array))


def generate_fallback_dataset(path: Path = FALLBACK_DATASET, rows: int = 8000) -> pd.DataFrame:
    """Create a realistic, reproducible fallback dataset with cleanable defects."""
    rng = np.random.default_rng(42)
    duplicated_rows = 6
    base_rows = rows - duplicated_rows
    years_months = [(year, month) for year in (2024, 2025, 2026) for month in range(1, 13)]
    month_weights = np.array([1.0, 0.96, 1.0, 0.94, 0.94, 0.95, 0.97, 0.98, 1.04, 1.24, 1.31, 1.42])
    month_probabilities = np.tile(month_weights, 3)
    month_probabilities = month_probabilities[: len(years_months)]
    month_probabilities = month_probabilities / month_probabilities.sum()
    chosen_month_indices = rng.choice(len(years_months), size=base_rows, p=month_probabilities)
    supplier_names = list(SUPPLIERS.keys())
    supplier_weights = np.array([0.14, 0.13, 0.11, 0.09, 0.10, 0.09, 0.08, 0.10, 0.09, 0.07])
    supplier_weights = supplier_weights / supplier_weights.sum()
    route_names = [f"{origin} → {destination}" for origin, destination, _, _ in ROUTES]
    route_weights = np.array([0.04 + (index % 5) * 0.008 for index in range(len(ROUTES))])
    route_weights = route_weights / route_weights.sum()

    records: list[dict] = []
    for index in range(base_rows):
        year, month = years_months[int(chosen_month_indices[index])]
        days_in_month = int(pd.Period(f"{year}-{month:02d}").days_in_month)
        day = int(rng.integers(1, days_in_month + 1))
        order_date = pd.Timestamp(year=year, month=month, day=day)
        supplier = str(rng.choice(supplier_names, p=supplier_weights))
        route_index = int(rng.choice(len(ROUTES), p=route_weights))
        origin, destination, base_distance, lane_risk = ROUTES[route_index]
        distance = float(np.clip(base_distance + rng.normal(0, base_distance * 0.045), 120, 2200))
        shipping_method = _pick_method(rng, distance)
        quantity = int(np.clip(round(rng.lognormal(mean=3.95, sigma=0.72)), 1, 900))
        cold_chain = supplier in ("Aravalli ColdChain & Cargo", "Malabar Coastal Freight")
        unit_cost = float(rng.uniform(650, 4600) * (1.55 if cold_chain else 1.0))
        order_value = float(
            np.clip(quantity * unit_cost * rng.uniform(0.86, 1.14), 15_000.0, 12_50_000.0)
        )
        monsoon = month in (6, 7, 8, 9)
        festive = month in (10, 11)
        monsoon_lane = (origin, destination) in MONSOON_SENSITIVE_LANES

        # Nominal transit: lane speed plus handling, carrier reliability and
        # the extra handling that bulky or high-value consignments need.
        base_transit = METHOD_HANDLING_DAYS[shipping_method] + distance / METHOD_SPEED_KM_PER_DAY[shipping_method]
        lane_multiplier = 1.0 + (lane_risk - 1.0) * 0.9
        nominal_transit = base_transit * lane_multiplier * SUPPLIER_RELIABILITY[supplier]

        # Handling load for bulky and high-value consignments lands on the
        # outbound leg, after the delivery window is already committed.
        quantity_overhead = min(2.0, 0.9 * quantity / 300.0)
        value_overhead = 2.0 * order_value / 10_00_000.0

        # Peak-season load slows the move but promises stay near the nominal
        # plan, so monsoon and festive windows produce more late deliveries.
        month_multiplier = 1.0
        if monsoon:
            month_multiplier += 0.10 + (0.10 if monsoon_lane else 0.0)
        if festive:
            month_multiplier += 0.07

        promised = int(
            np.clip(
                round(
                    nominal_transit * rng.uniform(1.15, 1.45)
                    + METHOD_PROMISE_BUFFER[shipping_method]
                ),
                1,
                30,
            )
        )
        # A short promised window leaves no recovery buffer, so it adds
        # operational pressure; a generous window absorbs small setbacks.
        sla_pressure = 0.20 * (5.5 - promised)
        actual = int(
            np.clip(
                round(
                    nominal_transit * month_multiplier * float(rng.lognormal(mean=0.0, sigma=0.20))
                    + sla_pressure
                    + quantity_overhead
                    + value_overhead
                    + rng.normal(0.05, 0.40)
                ),
                1,
                40,
            )
        )
        # Tight promised windows now raise delay probability directly.
        is_delayed = int(actual > promised)
        records.append(
            {
                "shipment_id": f"SHP-{year}-{index + 1:06d}",
                "order_date": order_date.date().isoformat(),
                "supplier": supplier,
                "shipping_method": shipping_method,
                "origin_region": origin,
                "destination_region": destination,
                "route": f"{origin} → {destination}",
                "distance_km": round(distance, 1),
                "order_quantity": quantity,
                "order_value": round(order_value, 2),
                "promised_days": promised,
                "actual_days": actual,
                "is_delayed": is_delayed,
            }
        )

    df = pd.DataFrame.from_records(records)

    # Add missing values at a realistic ~3% rate on operational fields.
    for column in [
        "supplier",
        "shipping_method",
        "origin_region",
        "distance_km",
        "order_quantity",
        "order_value",
        "promised_days",
    ]:
        missing_index = rng.choice(df.index, size=max(1, int(rows * 0.03)), replace=False)
        df.loc[missing_index, column] = np.nan

    # Deliberate dirty records exercise the cleaning and audit pipeline.
    dirty_specs = [
        ("distance_km", -240.0, 9),
        ("order_quantity", 0, 6),
        ("order_value", -35.0, 5),
        ("promised_days", 0, 5),
    ]
    for column, bad_value, count in dirty_specs:
        candidate_index = rng.choice(df.index, size=count, replace=False)
        df.loc[candidate_index, column] = bad_value

    # Duplicate shipment identifiers.
    duplicate_id_index = rng.choice(df.index[20:], size=11, replace=False)
    for offset, source_index in enumerate(duplicate_id_index):
        df.loc[source_index, "shipment_id"] = df.loc[source_index - (offset + 1), "shipment_id"]

    # Exact duplicate rows.
    duplicates = df.iloc[:duplicated_rows].copy()
    df = pd.concat([df, duplicates], ignore_index=True)
    df = df.sample(frac=1.0, random_state=42).reset_index(drop=True)

    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(path, index=False, encoding="utf-8")
    return df


def _find_kaggle_file() -> Path | None:
    for filename in KAGGLE_FILENAMES:
        candidate = DATA_DIR / filename
        if candidate.exists() and candidate.is_file() and candidate.stat().st_size > 0:
            return candidate
    for candidate in sorted(DATA_DIR.glob("*.csv")):
        if candidate.resolve() == FALLBACK_DATASET.resolve():
            continue
        lower_name = candidate.name.lower()
        if "dataco" in lower_name or lower_name in ("train.csv", "e-commerce shipping data.csv"):
            return candidate
    return None


def _read_csv_robust(path: Path) -> pd.DataFrame:
    for encoding in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            return pd.read_csv(path, encoding=encoding, low_memory=False)
        except UnicodeDecodeError:
            continue
    return pd.read_csv(path, encoding="latin-1", low_memory=False)


def _column_lookup(df: pd.DataFrame) -> dict[str, str]:
    lookup: dict[str, str] = {}
    for column in df.columns:
        normalized = str(column).strip().lower()
        lookup[normalized] = column
        compact = normalized.replace(" ", "").replace("_", "").replace("-", "")
        lookup.setdefault(compact, column)
    return lookup


def _find_column(lookup: dict[str, str], candidates: list[str]) -> str | None:
    for candidate in candidates:
        key = candidate.strip().lower()
        if key in lookup:
            return lookup[key]
        compact = key.replace(" ", "").replace("_", "").replace("-", "")
        if compact in lookup:
            return lookup[compact]
    return None


def canonical_method(value: object) -> str:
    text = str(value or "").strip().lower()
    mapping = {
        "surface ftl": "Surface FTL",
        "surface ptl": "Surface PTL",
        "rail cargo": "Rail Cargo",
        "air cargo": "Air Cargo",
        "coastal ship": "Coastal Ship",
        # Kaggle mode labels map to the nearest Indian freight mode.
        "standard class": "Surface FTL",
        "second class": "Surface PTL",
        "first class": "Rail Cargo",
        "same day": "Air Cargo",
        "standard": "Surface FTL",
        "second": "Surface PTL",
        "first": "Rail Cargo",
        "road": "Surface FTL",
        "flight": "Air Cargo",
        "ship": "Coastal Ship",
        "sea": "Coastal Ship",
        "rail": "Rail Cargo",
    }
    return mapping.get(text, str(value or "Surface FTL").strip() or "Surface FTL")


def _stable_distance(route: str, index: int) -> float:
    digest = hashlib.md5(f"{route}|{index // 7}".encode("utf-8")).hexdigest()
    return float(380 + (int(digest[:8], 16) % 11500))


def _normalize_dataco(df: pd.DataFrame) -> pd.DataFrame:
    lookup = _column_lookup(df)
    order_id = _find_column(lookup, ["Order Id", "Order ID", "order_id"])
    item_id = _find_column(lookup, ["Order Item Id", "Order Item ID", "order_item_id", "Order Item Cardprod Id"])
    date_col = _find_column(lookup, ["order date (DateOrders)", "order date", "Order Date", "order_date"])
    supplier_col = _find_column(lookup, ["Category Name", "Department Name", "Product Name", "Supplier"])
    method_col = _find_column(lookup, ["Shipping Mode", "Shipping Method", "shipping_mode"])
    origin_col = _find_column(lookup, ["Market", "Order Region", "Order Country", "Origin Region"])
    destination_col = _find_column(lookup, ["Order Region", "Order Country", "Customer City", "Destination Region"])
    quantity_col = _find_column(lookup, ["Order Item Quantity", "Order Quantity", "Quantity"])
    value_col = _find_column(lookup, ["Sales", "Order Item Total", "Order Value", "Profit"])
    promised_col = _find_column(lookup, ["Days for shipment (scheduled)", "Days for Shipping (scheduled)", "Scheduled Days"])
    actual_col = _find_column(lookup, ["Days for shipping (real)", "Days for Shipping (real)", "Actual Days"])
    late_col = _find_column(lookup, ["Delivery Status", "Late_delivery_risk", "is_delayed"])

    result = pd.DataFrame(index=df.index)
    if order_id:
        ids = df[order_id].astype(str)
        if item_id:
            ids = ids + "-" + df[item_id].astype(str)
        result["shipment_id"] = ids
    else:
        result["shipment_id"] = [f"DC-{index + 1:06d}" for index in range(len(df))]
    result["order_date"] = pd.to_datetime(df[date_col], errors="coerce") if date_col else pd.NaT
    result["supplier"] = df[supplier_col].astype(str) if supplier_col else "Unknown supplier"
    result["shipping_method"] = df[method_col].map(canonical_method) if method_col else "Surface FTL"
    result["origin_region"] = df[origin_col].astype(str) if origin_col else "Unknown origin"
    result["destination_region"] = df[destination_col].astype(str) if destination_col else "Unknown destination"
    result["route"] = result["origin_region"] + " → " + result["destination_region"]
    estimated_distance = [
        _stable_distance(route, index)
        for index, route in enumerate(result["route"].fillna("Unknown → Unknown").astype(str))
    ]
    result["distance_km"] = estimated_distance
    result["order_quantity"] = (
        pd.to_numeric(df[quantity_col], errors="coerce") if quantity_col else 1
    )
    result["order_value"] = pd.to_numeric(df[value_col], errors="coerce") if value_col else np.nan
    result["promised_days"] = (
        pd.to_numeric(df[promised_col], errors="coerce") if promised_col else np.nan
    )
    result["actual_days"] = pd.to_numeric(df[actual_col], errors="coerce") if actual_col else np.nan

    if actual_col and promised_col:
        result["is_delayed"] = (result["actual_days"] > result["promised_days"]).astype(int)
    elif late_col:
        late_text = df[late_col].astype(str).str.lower().str.strip()
        result["is_delayed"] = late_text.isin(["late delivery", "late", "1", "true", "yes"]).astype(int)
    else:
        result["is_delayed"] = np.nan
    result.loc[result["is_delayed"].isna(), "is_delayed"] = np.nan
    return result[UNIFIED_COLUMNS]


def _normalize_ecommerce(df: pd.DataFrame) -> pd.DataFrame:
    lookup = _column_lookup(df)
    method_col = _find_column(lookup, ["Mode_of_Shipment", "Mode of Shipment", "Shipping Mode"])
    warehouse_col = _find_column(lookup, ["Warehouse_block", "Warehouse Block", "Supplier"])
    value_col = _find_column(lookup, ["Cost_of_the_Product", "Cost of the Product", "Order Value"])
    quantity_col = _find_column(lookup, ["Order_Quantity", "Order Quantity", "Prior_purchases"])
    target_col = _find_column(lookup, ["Reached.on.Time_Y.N", "Reached on Time", "is_delayed"])
    date_col = _find_column(lookup, ["order_date", "Order Date", "date"])

    method_values = df[method_col].map(canonical_method) if method_col else "Surface FTL"
    methods = pd.Series(method_values, index=df.index).astype(str)
    methods = methods.where(methods.isin(SHIPPING_METHODS), "Surface FTL")
    promised = methods.map({"Coastal Ship": 7, "Air Cargo": 2, "Surface FTL": 4, "Surface PTL": 3, "Rail Cargo": 4}).fillna(3).astype(int)

    result = pd.DataFrame(index=df.index)
    result["shipment_id"] = [f"EC-{index + 1:06d}" for index in range(len(df))]
    result["order_date"] = pd.to_datetime(df[date_col], errors="coerce") if date_col else pd.NaT
    warehouse = df[warehouse_col].astype(str) if warehouse_col else "Warehouse A"
    result["supplier"] = "Warehouse " + warehouse.str.replace("Warehouse ", "", regex=False).str.strip()
    result["shipping_method"] = methods
    result["origin_region"] = warehouse
    zone_digest = [int(hashlib.md5(str(index).encode()).hexdigest()[:4], 16) % 4 for index in range(len(df))]
    result["destination_region"] = [f"Customer Zone {chr(65 + zone)}" for zone in zone_digest]
    result["route"] = result["origin_region"].astype(str) + " → " + result["destination_region"].astype(str)
    result["distance_km"] = [
        _stable_distance(route, index) for index, route in enumerate(result["route"].astype(str))
    ]
    result["order_quantity"] = (
        pd.to_numeric(df[quantity_col], errors="coerce").fillna(1).clip(lower=1)
        if quantity_col
        else 1
    )
    result["order_value"] = pd.to_numeric(df[value_col], errors="coerce") if value_col else np.nan
    result["promised_days"] = promised

    if target_col:
        raw_target = pd.to_numeric(df[target_col], errors="coerce")
        # Kaggle's field is documented as reached-on-time (1 = on time).
        result["is_delayed"] = (raw_target == 0).astype(float)
        result.loc[raw_target.isna(), "is_delayed"] = np.nan
    else:
        result["is_delayed"] = np.nan

    rng = np.random.default_rng(17)
    lateness = rng.integers(1, 6, size=len(result))
    result["actual_days"] = np.where(
        result["is_delayed"] == 1,
        result["promised_days"] + lateness,
        np.maximum(1, result["promised_days"] - rng.integers(0, 2, size=len(result))),
    )
    result.loc[result["is_delayed"].isna(), "actual_days"] = np.nan
    return result[UNIFIED_COLUMNS]


def normalize_kaggle_dataset(df: pd.DataFrame) -> pd.DataFrame:
    lookup = _column_lookup(df)
    has_dataco_shape = any(
        key in lookup
        for key in ("days for shipping (real)", "shipping mode", "delivery status", "order date (dateorders)")
    )
    has_ecommerce_shape = any(
        key in lookup
        for key in ("mode_of_shipment", "reached.on.time_y.n", "warehouse_block")
    )
    if has_dataco_shape:
        normalized = _normalize_dataco(df)
    elif has_ecommerce_shape:
        normalized = _normalize_ecommerce(df)
    else:
        fallback_lookup = _column_lookup(df)
        required = ["supplier", "shipping_method", "route", "distance_km", "promised_days", "actual_days"]
        missing = [column for column in required if _find_column(fallback_lookup, [column]) is None]
        if missing:
            raise ValueError(
                "Unsupported CSV. Place the Kaggle DataCo or E-Commerce Shipping CSV in backend/data, "
                f"or use the RoutePulse schema. Missing columns: {', '.join(missing)}"
            )
        normalized = pd.DataFrame(index=df.index)
        for column in UNIFIED_COLUMNS:
            source = _find_column(fallback_lookup, [column])
            normalized[column] = df[source] if source else np.nan
        if normalized["origin_region"].isna().all() or normalized["destination_region"].isna().all():
            route_parts = normalized["route"].astype(str).str.split(r"→|->", n=1, expand=True)
            normalized["origin_region"] = normalized["origin_region"].fillna(route_parts[0].str.strip())
            normalized["destination_region"] = normalized["destination_region"].fillna(route_parts[1].str.strip())
        normalized["order_date"] = pd.to_datetime(normalized["order_date"], errors="coerce")
    normalized = add_time_features(normalized)
    return normalized


def load_raw_dataset(force_regenerate: bool = False) -> tuple[pd.DataFrame, str]:
    """Return the raw dataset and a human-readable source label."""
    kaggle_path = _find_kaggle_file()
    if kaggle_path is not None:
        raw = _read_csv_robust(kaggle_path)
        normalized = normalize_kaggle_dataset(raw)
        return normalized, f"Kaggle CSV: {kaggle_path.name}"

    if force_regenerate or not FALLBACK_DATASET.exists():
        raw = generate_fallback_dataset()
        return raw, "Generated fallback dataset"
    raw = pd.read_csv(FALLBACK_DATASET, low_memory=False)
    return raw, "Generated fallback dataset"


def clean_dataframe(df: pd.DataFrame, audit: dict | None = None) -> pd.DataFrame:
    """Clean and validate records. Audit counts are written into the model report."""
    working = df.copy()
    text_columns = [
        column for column in ["shipment_id", "supplier", "shipping_method", "origin_region", "destination_region", "route"]
        if column in working.columns
    ]
    for column in text_columns:
        working[column] = working[column].astype("string").str.strip()
        working[column] = working[column].replace({"": pd.NA, "nan": pd.NA, "None": pd.NA})

    report = audit if audit is not None else {}
    report["rows_raw"] = int(len(df))
    report["missing_values"] = {
        "total_cells": int(df.isna().sum().sum()),
        "by_column": {
            str(column): int(count)
            for column, count in df.isna().sum().items()
            if int(count) > 0
        },
        "missing_rate": round(float(df.isna().sum().sum() / max(df.shape[0] * df.shape[1], 1)), 4),
    }
    report["duplicate_rows"] = int(working.duplicated().sum())
    report["duplicate_ids"] = int(working["shipment_id"].duplicated(keep="first").sum()) if "shipment_id" in working else 0
    working = working.drop_duplicates(keep="first")
    if "shipment_id" in working.columns:
        working = working.drop_duplicates(subset=["shipment_id"], keep="first")

    numeric_columns = ["distance_km", "order_quantity", "order_value", "promised_days", "actual_days", "is_delayed"]
    for column in numeric_columns:
        working[column] = pd.to_numeric(working[column], errors="coerce")
    working["order_date"] = pd.to_datetime(working["order_date"], errors="coerce") if "order_date" in working else pd.NaT

    # Missing feature values remain in the frame so the training pipeline can
    # impute them without leakage. Only explicit, non-null invalid values drop.
    invalid_masks = {
        "invalid_distance": working["distance_km"].notna() & (working["distance_km"] <= 0),
        "invalid_order_quantity": working["order_quantity"].notna() & (working["order_quantity"] <= 0),
        "invalid_order_value": working["order_value"].notna() & (working["order_value"] < 0),
        "invalid_promised_days": working["promised_days"].notna() & (working["promised_days"] <= 0),
        "invalid_actual_days": working["actual_days"].isna() | (working["actual_days"] <= 0),
        "missing_target": working["is_delayed"].isna(),
    }
    report["invalid_records"] = {name: int(mask.sum()) for name, mask in invalid_masks.items()}
    invalid_any = pd.Series(False, index=working.index)
    for mask in invalid_masks.values():
        invalid_any = invalid_any | mask
    report["invalid_records"]["total"] = int(invalid_any.sum())
    working = working.loc[~invalid_any].copy()

    if working.empty:
        raise ValueError("No valid records remain after cleaning the dataset.")

    # Keep categorical NaNs in the model frame. The scikit-learn ColumnTransformer
    # imputes them to "Unknown" at fit/transform time, which avoids leakage.
    if "route" not in working.columns:
        working["route"] = working["origin_region"].astype(str) + " → " + working["destination_region"].astype(str)
    missing_route = working["route"].isna()
    if missing_route.any():
        working.loc[missing_route, "route"] = (
            working.loc[missing_route, "origin_region"].astype(str)
            + " → "
            + working.loc[missing_route, "destination_region"].astype(str)
        )
    # Preserve supplied labels. Derive only when a label is unavailable.
    labels = pd.to_numeric(working["is_delayed"], errors="coerce")
    derived = (working["actual_days"] > working["promised_days"]).astype(float)
    working["is_delayed"] = labels.where(labels.notna(), derived).round().astype(int)
    working["actual_days"] = working["actual_days"].round().astype(int)
    working["order_quantity"] = working["order_quantity"].round()
    working["promised_days"] = working["promised_days"].round()
    working = add_time_features(working).reset_index(drop=True)

    report["rows_clean"] = int(len(working))
    report["rows_dropped"] = int(report["rows_raw"] - report["rows_clean"])
    report["rows_dropped_rate"] = round(report["rows_dropped"] / max(report["rows_raw"], 1), 4)
    report["class_balance"] = {
        "delayed": int(working["is_delayed"].sum()),
        "on_time": int((working["is_delayed"] == 0).sum()),
        "delay_rate": round(float(working["is_delayed"].mean()), 4),
    }
    if pd.to_datetime(working["order_date"], errors="coerce").notna().any():
        dates = pd.to_datetime(working["order_date"], errors="coerce")
        report["date_range"] = {
            "start": dates.min().date().isoformat(),
            "end": dates.max().date().isoformat(),
        }
    else:
        report["date_range"] = {"start": None, "end": None}
    return working


def load_clean_dataset() -> tuple[pd.DataFrame, str, dict]:
    raw, source = load_raw_dataset()
    audit: dict = {}
    clean = clean_dataframe(raw, audit)
    return clean, source, audit
