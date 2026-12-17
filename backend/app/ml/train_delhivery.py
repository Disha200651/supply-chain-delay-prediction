"""Train delay and travel-time models on Delhivery data.

Run from backend/:  python -m app.ml.train_delhivery
"""
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.metrics import (average_precision_score, brier_score_loss, f1_score,
                             mean_absolute_error, precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder

from .delhivery_loader import FEATURES, load_delhivery

BACKEND = Path(__file__).resolve().parents[2]
DATA = BACKEND / "data" / "delhivery_data.csv"
OUT = BACKEND / "artifacts" / "delhivery"

CATEGORICAL = ["route", "route_type", "source_name", "destination_name"]
INPUTS = FEATURES + ["hour", "weekday"]  # all known at dispatch


def prepare(frame):
    frame = frame.copy()
    frame["hour"] = frame["order_date"].dt.hour
    frame["weekday"] = frame["order_date"].dt.dayofweek
    frame[CATEGORICAL] = frame[CATEGORICAL].fillna("Unknown").astype(str)
    return frame


def pipeline(model):
    encoder = OneHotEncoder(handle_unknown="infrequent_if_exist",
                            min_frequency=20, sparse_output=False)
    columns = ColumnTransformer([("cat", encoder, CATEGORICAL)], remainder="passthrough")
    return make_pipeline(columns, model)


def scores(y, p, threshold):
    flag = p >= threshold
    return {"roc_auc": roc_auc_score(y, p), "pr_auc": average_precision_score(y, p),
            "brier": brier_score_loss(y, p),
            "precision": precision_score(y, flag, zero_division=0),
            "recall": recall_score(y, flag, zero_division=0),
            "f1": f1_score(y, flag, zero_division=0)}


def main():
    train, test, limit = load_delhivery(DATA)
    train, test = prepare(train), prepare(test)

    # Latest 20% of the training period is used only to pick the threshold.
    cutoff = train["order_date"].quantile(0.8)
    fit, valid = train[train["order_date"] <= cutoff], train[train["order_date"] > cutoff]

    classifier = CalibratedClassifierCV(
        pipeline(HistGradientBoostingClassifier(learning_rate=0.05, max_iter=200, random_state=42)),
        method="sigmoid", cv=TimeSeriesSplit(3))
    classifier.fit(fit[INPUTS], fit["is_delayed"])
    valid_p = classifier.predict_proba(valid[INPUTS])[:, 1]
    threshold = max(np.arange(0.05, 0.91, 0.01),
                    key=lambda t: f1_score(valid["is_delayed"], valid_p >= t, zero_division=0))
    test_p = classifier.predict_proba(test[INPUTS])[:, 1]

    # Baseline: each route's past delay rate.
    rates = fit.groupby("route")["is_delayed"].mean()
    base_p = test["route"].map(rates).fillna(fit["is_delayed"].mean())

    # Travel time: predict the slowdown ratio, then multiply by the routing estimate.
    regressor = pipeline(HistGradientBoostingRegressor(
        loss="absolute_error", learning_rate=0.05, max_iter=200, random_state=42))
    ratio = train["actual_time"] / train["osrm_time"]
    regressor.fit(train[INPUTS], ratio)
    predicted = regressor.predict(test[INPUTS]) * test["osrm_time"]

    report = {
        "definition": f"delayed = actual_time > {limit:.2f} x osrm_time",
        "rows": {"fit": len(fit), "validation": len(valid), "test": len(test)},
        "test_delay_rate": test["is_delayed"].mean(),
        "threshold": float(threshold),
        "classifier": scores(test["is_delayed"], test_p, threshold),
        "baseline_route_rate": {
            "roc_auc": roc_auc_score(test["is_delayed"], base_p),
            "pr_auc": average_precision_score(test["is_delayed"], base_p)},
        "time_mae_minutes": {
            "model": mean_absolute_error(test["actual_time"], predicted),
            "osrm_only": mean_absolute_error(test["actual_time"], test["osrm_time"]),
            "osrm_x_median_ratio": mean_absolute_error(
                test["actual_time"], test["osrm_time"] * ratio.median())},
    }

    OUT.mkdir(parents=True, exist_ok=True)
    joblib.dump(classifier, OUT / "classifier.joblib")
    joblib.dump(regressor, OUT / "regressor.joblib")
    text = json.dumps(report, indent=2, default=float)
    (OUT / "report.json").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()