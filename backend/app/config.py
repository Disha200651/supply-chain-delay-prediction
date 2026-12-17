"""Application paths and runtime configuration."""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
DATABASE_FILE = BASE_DIR / "routepulse.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)


def _load_env_file(path: Path) -> None:
    """Load KEY=VALUE pairs from a .env file without overriding real env vars."""
    if not path.exists():
        return
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(BASE_DIR / ".env")

DATABASE_URL = os.getenv("ROUTEPULSE_DATABASE_URL", f"sqlite:///{DATABASE_FILE.as_posix()}")
JWT_SECRET = os.getenv(
    "ROUTEPULSE_JWT_SECRET",
    "routepulse-local-jwt-secret-change-before-production-7f3b2c9a",
)
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 12 * 60

RISK_LOW_MAX = 0.35
RISK_MEDIUM_MAX = 0.65
DECISION_THRESHOLD = 0.50

# Optional live telemetry providers. Empty values disable the provider cleanly.
OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY", "").strip()
WEATHERAPI_KEY = os.getenv("WEATHERAPI_KEY", "").strip()
GOOGLE_MAPS_ROUTES_API_KEY = os.getenv("GOOGLE_MAPS_ROUTES_API_KEY", "").strip()
TOMTOM_API_KEY = os.getenv("TOMTOM_API_KEY", "").strip()


def _positive_int_env(name: str, default: int) -> int:
    raw_value = os.getenv(name, "").strip()
    if not raw_value:
        return default
    try:
        parsed = int(float(raw_value))
    except ValueError:
        return default
    return parsed if parsed > 0 else default


LIVE_TELEMETRY_CACHE_TTL_SECONDS = _positive_int_env("LIVE_TELEMETRY_CACHE_TTL_SECONDS", 900)
LIVE_TELEMETRY_TIMEOUT_SECONDS = 3.0

CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

DEMO_USERS = [
    {
        "email": "ananya.deshmukh@routepulse.in",
        "password": "Admin@123",
        "full_name": "Ananya Deshmukh",
        "role": "admin",
    },
    {
        "email": "rohan.kulkarni@routepulse.in",
        "password": "Ops@123",
        "full_name": "Rohan Kulkarni",
        "role": "ops",
    },
]

FALLBACK_DATASET = DATA_DIR / "supply_chain_shipments.csv"
EVALUATION_REPORT = ARTIFACTS_DIR / "evaluation_report.json"
CLASSIFIER_ARTIFACT = ARTIFACTS_DIR / "classifier.joblib"
REGRESSOR_ARTIFACT = ARTIFACTS_DIR / "regressor.joblib"
INFERENCE_METADATA = ARTIFACTS_DIR / "inference_metadata.json"

KAGGLE_FILENAMES = [
    "DataCoSupplyChainDataset.csv",
    "DataCoSupplyChainDataset_subset.csv",
    "Train.csv",
    "train.csv",
    "E-Commerce Shipping Data.csv",
]
