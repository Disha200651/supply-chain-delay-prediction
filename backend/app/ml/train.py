"""Leakage-free training, evaluation and artifact generation for RoutePulse."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import GradientBoostingClassifier, GradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, train_test_split

from .feature_pipeline import FeatureEngineer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from ..config import (
    ARTIFACTS_DIR,
    CLASSIFIER_ARTIFACT,
    DATA_DIR,
    EVALUATION_REPORT,
    INFERENCE_METADATA,
    REGRESSOR_ARTIFACT,
)
from .dataset_loader import (
    CATEGORICAL_FEATURES,
    FEATURE_COLUMNS,
    NUMERIC_FEATURES,
    ROUTE_DISTANCES,
    add_time_features,
    load_clean_dataset,
    load_raw_dataset,
)

MODEL_DEFINITIONS = {
    "gradient_boosting_calibrated": {
        "name": "Calibrated Gradient Boosting",
        "factory": lambda: CalibratedClassifierCV(
            GradientBoostingClassifier(
                n_estimators=220,
                learning_rate=0.05,
                max_depth=3,
                min_samples_leaf=12,
                subsample=0.9,
                random_state=42,
            ),
            method="isotonic",
            cv=3,
        ),
    },
}

FEATURE_LABELS = {
    "supplier": "Supplier",
    "shipping_method": "Shipping method",
    "route": "Route",
    "origin_region": "Origin region",
    "destination_region": "Destination region",
    "distance_km": "Distance",
    "order_quantity": "Order quantity",
    "order_value": "Order value",
    "promised_days": "Promised days",
    "dispatch_day_of_week": "Dispatch weekday",
    "dispatch_month": "Dispatch month",
    "implied_avg_speed_kmh": "Implied avg speed",
    "value_per_unit": "Value per unit",
    "is_peak_season": "Peak season",
    "is_monsoon_window": "Monsoon window",
    "route_hist_avg_days": "Route avg days",
    "schedule_buffer_ratio": "Schedule buffer ratio",
    "supplier_hist_late_rate": "Supplier late rate",
    "route_method_late_rate": "Route-method late rate",
}


def _json_safe(value):
    if isinstance(value, dict):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        value = float(value)
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    return value


def _model_matrix(frame: pd.DataFrame) -> pd.DataFrame:
    """Use plain object/float dtypes so scikit-learn imputers handle NaN."""
    matrix = frame[FEATURE_COLUMNS].copy()
    for column in CATEGORICAL_FEATURES:
        matrix[column] = matrix[column].astype(object)
        matrix[column] = matrix[column].where(pd.notna(matrix[column]), np.nan)
    for column in NUMERIC_FEATURES:
        matrix[column] = pd.to_numeric(matrix[column], errors="coerce").astype(float)
    return matrix


def build_preprocessor() -> ColumnTransformer:
    numeric_steps = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    categorical_steps = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="constant", fill_value="Unknown")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", numeric_steps, NUMERIC_FEATURES),
            ("cat", categorical_steps, CATEGORICAL_FEATURES),
        ],
        remainder="drop",
        verbose_feature_names_out=True,
    )


def _group_rate_map(frame: pd.DataFrame, column: str, target: pd.Series, prior: float, alpha: int = 24) -> dict[str, float]:
    grouped = pd.DataFrame({column: frame[column].astype(str), "target": target.values}).groupby(column)["target"]
    sums = grouped.sum()
    counts = grouped.count()
    rates = (sums + prior * alpha) / (counts + alpha)
    return {str(key): float(value) for key, value in rates.items()}


def _oof_encoding(
    train_frame: pd.DataFrame,
    target: pd.Series,
    column: str,
    prior: float,
    folds: int = 5,
) -> pd.Series:
    encoded = pd.Series(prior, index=train_frame.index, dtype=float)
    n_splits = min(folds, int(target.value_counts().min()))
    if n_splits < 2:
        return encoded
    splitter = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
    for fit_index, holdout_index in splitter.split(train_frame, target):
        fit_target = target.iloc[fit_index]
        fold_prior = float(fit_target.mean())
        mapping = _group_rate_map(train_frame.iloc[fit_index], column, fit_target, fold_prior)
        encoded.iloc[holdout_index] = (
            train_frame.iloc[holdout_index][column].astype(str).map(mapping).fillna(fold_prior).to_numpy()
        )
    return encoded


def _prepare_training_encodings(train_frame: pd.DataFrame, train_target: pd.Series):
    prior = float(train_target.mean())
    train_encoded = train_frame.copy()
    full_maps: dict[str, dict[str, float]] = {}
    for column in ("supplier", "route"):
        feature_name = f"{column}_hist_delay_rate"
        train_encoded[feature_name] = _oof_encoding(train_frame, train_target, column, prior)
        full_maps[column] = _group_rate_map(train_frame, column, train_target, prior)
    return train_encoded, full_maps, prior


def _apply_encoding(frame: pd.DataFrame, maps: dict[str, dict[str, float]], prior: float) -> pd.DataFrame:
    encoded = frame.copy()
    for column in ("supplier", "route"):
        feature_name = f"{column}_hist_delay_rate"
        encoded[feature_name] = encoded[column].astype(str).map(maps[column]).fillna(prior).astype(float)
    return encoded


def _classification_metrics(y_true: pd.Series, probabilities: np.ndarray, threshold: float = 0.5) -> dict:
    predictions = (probabilities >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, predictions, labels=[0, 1]).ravel()
    roc_auc = float(roc_auc_score(y_true, probabilities)) if len(np.unique(y_true)) > 1 else 0.5
    return {
        "threshold": threshold,
        "accuracy": round(float(accuracy_score(y_true, predictions)), 4),
        "precision": round(float(precision_score(y_true, predictions, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, predictions, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, predictions, zero_division=0)), 4),
        "roc_auc": round(roc_auc, 4),
        "confusion": {
            "tp": int(tp),
            "fp": int(fp),
            "tn": int(tn),
            "fn": int(fn),
        },
        "flagged_pct": round(float(predictions.mean()) * 100, 2),
    }


def _threshold_curve(y_true: pd.Series, probabilities: np.ndarray) -> list[dict]:
    points: list[dict] = []
    for threshold in np.round(np.arange(0.10, 0.9001, 0.05), 2):
        packet = _classification_metrics(y_true, probabilities, float(threshold))
        points.append(
            {
                "threshold": float(threshold),
                "precision": packet["precision"],
                "recall": packet["recall"],
                "f1_score": packet["f1_score"],
                **packet["confusion"],
                "flagged_pct": packet["flagged_pct"],
            }
        )
    return points


def _regression_metrics(y_true: pd.Series, predictions: np.ndarray) -> dict:
    return {
        "mae": round(float(mean_absolute_error(y_true, predictions)), 4),
        "rmse": round(float(math.sqrt(mean_squared_error(y_true, predictions))), 4),
        "r2": round(float(r2_score(y_true, predictions)), 4),
    }


def _feature_importance(pipeline: Pipeline, model_key: str, top_n: int = 20) -> list[dict]:
    preprocessor: ColumnTransformer = pipeline.named_steps["preprocessor"]
    encoded_names = preprocessor.get_feature_names_out()
    estimator = pipeline.named_steps["classifier"]
    if hasattr(estimator, "calibrated_classifiers_") and estimator.calibrated_classifiers_:
        estimator = estimator.calibrated_classifiers_[0].estimator
    if hasattr(estimator, "feature_importances_"):
        raw_values = np.abs(np.asarray(estimator.feature_importances_, dtype=float))
    elif hasattr(estimator, "coef_"):
        raw_values = np.abs(np.asarray(estimator.coef_[0], dtype=float))
    else:
        raw_values = np.ones(len(encoded_names))
    totals: dict[str, float] = {column: 0.0 for column in FEATURE_COLUMNS}
    for encoded_name, value in zip(encoded_names, raw_values):
        name = str(encoded_name)
        body = name.split("__", 1)[1] if "__" in name else name
        source = body
        for column in CATEGORICAL_FEATURES:
            if body.startswith(f"{column}_"):
                source = column
                break
        if source not in totals:
            direct_match = next((column for column in FEATURE_COLUMNS if body == column), None)
            source = direct_match or source
        totals[source] = totals.get(source, 0.0) + float(value)
    total_value = sum(totals.values()) or 1.0
    ranked = sorted(
        [
            {
                "feature": key,
                "label": FEATURE_LABELS.get(key, key.replace("_", " ").title()),
                "importance": round(value / total_value * 100, 2),
                "model": model_key,
            }
            for key, value in totals.items()
        ],
        key=lambda item: item["importance"],
        reverse=True,
    )
    return ranked[:top_n]


def _slice_packet(
    frame: pd.DataFrame,
    group_column: str,
    y_true: pd.Series,
    predictions: np.ndarray,
    regression_predictions: np.ndarray,
    low_sample_threshold: int = 25,
) -> list[dict]:
    rows: list[dict] = []
    frame = frame.reset_index(drop=True)
    y_series = pd.Series(np.asarray(y_true), index=frame.index)
    prediction_series = pd.Series(np.asarray(predictions), index=frame.index)
    regression_series = pd.Series(np.asarray(regression_predictions), index=frame.index)
    actual_series = pd.Series(np.asarray(frame["actual_days"]), index=frame.index)
    for group_value, positions in frame.groupby(group_column, dropna=False).groups.items():
        index = pd.Index(positions)
        truth = y_series.loc[index]
        flags = prediction_series.loc[index]
        absolute_error = (regression_series.loc[index] - actual_series.loc[index]).abs()
        tn, fp, fn, tp = confusion_matrix(truth, flags, labels=[0, 1]).ravel()
        positives = int(tp + fn)
        false_negative_rate = float(fn / positives) if positives else 0.0
        low_sample = len(index) < low_sample_threshold
        high_false_negative = false_negative_rate > 0.35
        flags_list = []
        if low_sample:
            flags_list.append("Low sample")
        if high_false_negative:
            flags_list.append("High false negatives")
        rows.append(
            {
                "slice": "Unknown" if pd.isna(group_value) else str(group_value),
                "sample_count": int(len(index)),
                "actual_delay_rate": round(float(truth.mean()), 4),
                "precision": round(float(precision_score(truth, flags, zero_division=0)), 4),
                "recall": round(float(recall_score(truth, flags, zero_division=0)), 4),
                "f1_score": round(float(f1_score(truth, flags, zero_division=0)), 4),
                "mae": round(float(absolute_error.mean()), 4),
                "false_negative_rate": round(false_negative_rate, 4),
                "tp": int(tp),
                "fp": int(fp),
                "tn": int(tn),
                "fn": int(fn),
                "low_sample": bool(low_sample),
                "high_false_negative": bool(high_false_negative),
                "status": "; ".join(flags_list) if flags_list else "Healthy",
            }
        )
    return sorted(rows, key=lambda item: item["sample_count"], reverse=True)


def _split_dataset(frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    working = frame.copy()
    working["order_date"] = pd.to_datetime(working["order_date"], errors="coerce")
    date_coverage = float(working["order_date"].notna().mean())
    if date_coverage >= 0.95 and working["order_date"].nunique() > 20:
        working = working.sort_values("order_date", kind="mergesort").reset_index(drop=True)
        cutoff = int(len(working) * 0.8)
        train_frame = working.iloc[:cutoff].copy()
        test_frame = working.iloc[cutoff:].copy()
        if train_frame["is_delayed"].nunique() > 1 and test_frame["is_delayed"].nunique() > 1:
            return train_frame, test_frame, "chronological 80/20"
    train_frame, test_frame = train_test_split(
        working,
        test_size=0.2,
        random_state=42,
        stratify=working["is_delayed"],
    )
    return train_frame.copy(), test_frame.copy(), "stratified 80/20"


def _distribution(frame: pd.DataFrame, column: str) -> list[dict]:
    grouped = frame.groupby(column, dropna=False)
    output = []
    for name, group in grouped:
        output.append(
            {
                "name": str(name),
                "shipments": int(len(group)),
                "delay_rate": round(float(group["is_delayed"].mean()) * 100, 2),
                "avg_days": round(float(group["actual_days"].mean()), 2),
            }
        )
    return sorted(output, key=lambda item: item["shipments"], reverse=True)


def train_all() -> dict:
    """Generate data, train all models, evaluate and save artifacts."""
    raw, source = load_raw_dataset(force_regenerate=False)
    raw_path = DATA_DIR / "supply_chain_shipments.csv"
    if not raw_path.exists() and "fallback" in source.lower():
        raw.to_csv(raw_path, index=False)

    audit: dict = {}
    frame = load_cleaned_for_training(raw, audit)
    frame = add_time_features(frame)
    train_frame, test_frame, split_method = _split_dataset(frame)

    prior = float(train_frame["is_delayed"].mean())
    _train_encoded, full_encodings, _ = _prepare_training_encodings(
        train_frame, train_frame["is_delayed"]
    )

    X_train = train_frame.copy()
    y_train = train_frame["is_delayed"].astype(int)
    X_test = test_frame.copy()
    y_test = test_frame["is_delayed"].astype(int)

    classifiers: dict[str, Pipeline] = {}
    class_metrics: dict[str, dict] = {}
    threshold_curves: dict[str, list[dict]] = {}
    feature_importance_by_model: dict[str, list[dict]] = {}
    test_probabilities: dict[str, np.ndarray] = {}

    for model_key, definition in MODEL_DEFINITIONS.items():
        pipeline = Pipeline(
            steps=[
                ("feature_engineer", FeatureEngineer()),
                ("preprocessor", build_preprocessor()),
                ("classifier", definition["factory"]()),
            ]
        )
        pipeline.fit(X_train, y_train)
        probabilities = pipeline.predict_proba(X_test)[:, 1]
        classifiers[model_key] = pipeline
        test_probabilities[model_key] = probabilities
        metrics = _classification_metrics(y_test, probabilities)
        metrics["name"] = definition["name"]
        class_metrics[model_key] = metrics
        threshold_curves[model_key] = _threshold_curve(y_test, probabilities)
        feature_importance_by_model[model_key] = _feature_importance(pipeline, model_key)

    best_model_key = max(
        class_metrics,
        key=lambda key: (class_metrics[key]["f1_score"], class_metrics[key]["roc_auc"]),
    )
    best_pipeline = classifiers[best_model_key]

    regression_definitions = {
        "gradient_boosting": lambda: GradientBoostingRegressor(
            n_estimators=180,
            learning_rate=0.055,
            max_depth=3,
            min_samples_leaf=12,
            subsample=0.9,
            loss="huber",
            random_state=42,
        ),
    }
    regressors: dict[str, Pipeline] = {}
    regression_metrics: dict[str, dict] = {}
    regression_predictions: dict[str, np.ndarray] = {}
    _promised = pd.to_numeric(train_frame["promised_days"], errors="coerce").fillna(5.0)
    _actual = pd.to_numeric(train_frame["actual_days"], errors="coerce").fillna(_promised)
    regression_target = (_actual.astype(float) - _promised.astype(float)).clip(lower=0.0)
    regression_weights = train_frame["is_delayed"].astype(float).to_numpy()
    for model_key, factory in regression_definitions.items():
        pipeline = Pipeline(
            steps=[
                ("feature_engineer", FeatureEngineer()),
                ("preprocessor", build_preprocessor()),
                ("regressor", factory()),
            ]
        )
        pipeline.fit(X_train, regression_target, regressor__sample_weight=regression_weights)
        delay_predictions = pipeline.predict(X_test)
        total_predictions = test_frame["promised_days"].astype(float).to_numpy() + np.clip(delay_predictions, 0.0, None)
        predictions = total_predictions
        regressors[model_key] = pipeline
        regression_predictions[model_key] = predictions
        _test_actual = pd.to_numeric(test_frame["actual_days"], errors="coerce").fillna(test_frame["promised_days"])
        metrics = _regression_metrics(_test_actual.astype(float), np.nan_to_num(predictions, nan=5.0))
        metrics["name"] = "Random Forest Regressor" if model_key == "random_forest" else "Gradient Boosting Regressor"
        regression_metrics[model_key] = metrics

    best_regression_key = min(regression_metrics, key=lambda key: regression_metrics[key]["mae"])
    best_regressor = regressors[best_regression_key]
    best_regression_predictions = regression_predictions[best_regression_key]

    slice_performance: dict[str, dict[str, list[dict]]] = {}
    for model_key, probabilities in test_probabilities.items():
        flags = (probabilities >= 0.5).astype(int)
        slice_performance[model_key] = {
            "supplier": _slice_packet(test_frame, "supplier", y_test, flags, best_regression_predictions),
            "route": _slice_packet(test_frame, "route", y_test, flags, best_regression_predictions),
        }

    best_metrics = class_metrics[best_model_key]
    best_regression = regression_metrics[best_regression_key]
    slice_reference = {
        "f1_score": best_metrics["f1_score"],
        "mae": best_regression["mae"],
        "precision": best_metrics["precision"],
        "recall": best_metrics["recall"],
        "model": best_model_key,
        "regression_model": best_regression_key,
    }

    date_series = pd.to_datetime(frame["order_date"], errors="coerce")
    summary = {
        "rows_clean": int(len(frame)),
        "rows_train": int(len(train_frame)),
        "rows_test": int(len(test_frame)),
        "suppliers": int(frame["supplier"].nunique()),
        "routes": int(frame["route"].nunique()),
        "shipping_methods": int(frame["shipping_method"].nunique()),
        "delay_rate": round(float(frame["is_delayed"].mean()), 4),
        "date_start": date_series.min().date().isoformat() if date_series.notna().any() else None,
        "date_end": date_series.max().date().isoformat() if date_series.notna().any() else None,
        "source": source,
    }

    medians = {column: float(pd.to_numeric(train_frame[column], errors="coerce").median()) for column in [
        "distance_km",
        "order_quantity",
        "order_value",
        "promised_days",
        "dispatch_day_of_week",
        "dispatch_month",
    ]}
    modes = {}
    for column in ["supplier", "shipping_method", "route", "origin_region", "destination_region"]:
        value_counts = train_frame[column].astype(str).value_counts()
        modes[column] = str(value_counts.index[0]) if not value_counts.empty else "Unknown"
    percentiles = {
        column: float(pd.to_numeric(train_frame[column], errors="coerce").quantile(0.99))
        for column in ["distance_km", "order_quantity", "order_value", "promised_days"]
    }

    metadata = {
        "model_key": best_model_key,
        "model_name": MODEL_DEFINITIONS[best_model_key]["name"],
        "regression_key": best_regression_key,
        "regression_name": regression_metrics[best_regression_key]["name"],
        "threshold": 0.5,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "global_delay_rate": prior,
        "supplier_rates": full_encodings["supplier"],
        "route_rates": full_encodings["route"],
        "suppliers": sorted(frame["supplier"].dropna().astype(str).unique().tolist()),
        "shipping_methods": sorted(frame["shipping_method"].dropna().astype(str).unique().tolist()),
        "routes": sorted(frame["route"].dropna().astype(str).unique().tolist()),
        "route_distances": ROUTE_DISTANCES,
        "medians": medians,
        "modes": modes,
        "percentile_99": percentiles,
        "feature_labels": FEATURE_LABELS,
        "class_metrics": class_metrics,
        "regression_metrics": regression_metrics,
    }

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": summary,
        "data_quality": audit,
        "split": {
            "method": split_method,
            "train_rows": int(len(train_frame)),
            "test_rows": int(len(test_frame)),
            "test_delay_rate": round(float(y_test.mean()), 4),
        },
        "models": class_metrics,
        "best_model": best_model_key,
        "best_model_name": MODEL_DEFINITIONS[best_model_key]["name"],
        "regression_models": regression_metrics,
        "best_regression_model": best_regression_key,
        "threshold_curves": threshold_curves,
        "feature_importance": feature_importance_by_model[best_model_key],
        "feature_importance_by_model": feature_importance_by_model,
        "slice_performance": slice_performance,
        "slice_reference": slice_reference,
        "distributions": {
            "supplier": _distribution(frame, "supplier"),
            "shipping_method": _distribution(frame, "shipping_method"),
            "route": _distribution(frame, "route"),
        },
        "training_config": {
            "feature_columns": FEATURE_COLUMNS,
            "numeric_features": NUMERIC_FEATURES,
            "categorical_features": CATEGORICAL_FEATURES,
            "target_encoding": "5-fold out-of-fold smoothed empirical Bayes; global-mean fallback",
            "split": split_method,
        },
    }

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(classifiers[best_model_key], CLASSIFIER_ARTIFACT)
    joblib.dump(regressors[best_regression_key], REGRESSOR_ARTIFACT)
    with INFERENCE_METADATA.open("w", encoding="utf-8") as handle:
        json.dump(_json_safe(metadata), handle, indent=2, ensure_ascii=False)
    with EVALUATION_REPORT.open("w", encoding="utf-8") as handle:
        json.dump(_json_safe(report), handle, indent=2, ensure_ascii=False)

    print("\nRoutePulse training complete")
    print(f"  Dataset: {len(frame):,} clean rows | {source}")
    print(f"  Split:   {split_method} | train {len(train_frame):,} / test {len(test_frame):,}")
    for key, metrics in class_metrics.items():
        print(
            f"  {metrics['name']:<20} F1 {metrics['f1_score']:.3f}  "
            f"Precision {metrics['precision']:.3f}  Recall {metrics['recall']:.3f}  "
            f"ROC-AUC {metrics['roc_auc']:.3f}"
        )
    for key, metrics in regression_metrics.items():
        print(f"  {metrics['name']:<28} MAE {metrics['mae']:.3f} days")
    print(f"  Selected: {MODEL_DEFINITIONS[best_model_key]['name']} + {regression_metrics[best_regression_key]['name']}")
    print(f"  Artifacts: {ARTIFACTS_DIR}\n")

    return report


def load_cleaned_for_training(raw: pd.DataFrame, audit: dict) -> pd.DataFrame:
    from .dataset_loader import clean_dataframe

    return clean_dataframe(raw, audit)


if __name__ == "__main__":
    train_all()
