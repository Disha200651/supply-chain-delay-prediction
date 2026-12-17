# RoutePulse Logistics

End-to-end supply chain delay prediction and freight risk operations.

- FastAPI + SQLite + JWT authentication
- Leakage-free scikit-learn training (Logistic Regression, Random Forest, Gradient Boosting)
- React + TypeScript + Vite + Tailwind CSS + Recharts
- 8,000-row reproducible Indian freight fallback dataset with realistic defects and missing values
- Optional Kaggle dataset ingestion (DataCo or E-Commerce Shipping)

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Role | Name | Email | Password |
| --- | --- | --- | --- |
| Admin / ML Lead | Ananya Deshmukh | `ananya.deshmukh@routepulse.in` | `Admin@123` |
| Ops Dispatcher | Rohan Kulkarni | `rohan.kulkarni@routepulse.in` | `Ops@123` |

The accounts are created automatically on first API startup. Public registration creates an Ops Dispatcher account.

## Requirements

- Python 3.11 or newer
- Node.js 20 or newer
- npm 10 or newer
- Windows PowerShell for the commands below

## Quick start (PowerShell)

Open PowerShell in the project root:

```powershell
cd "D:\Haegl\AI ML Projects\Supply_chain_delay_prediction"

python -m venv backend\.venv
backend\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt

cd backend
python -m app.ml.train
uvicorn app.main:app --reload --port 8000
```

If PowerShell blocks the activation script, allow it for this terminal only:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
backend\.venv\Scripts\Activate.ps1
```

The training command generates the fallback dataset, cleans it, trains and compares all models, writes artifacts, and prints a short evaluation summary.

In a second PowerShell window, start the frontend:

```powershell
cd "D:\Haegl\AI ML Projects\Supply_chain_delay_prediction\frontend"
npm install
npm run dev
```

Open `http://localhost:5173`.

The frontend uses `http://localhost:8000/api` by default. To use a different API port, set `VITE_API_URL` before `npm run dev`:

```powershell
$env:VITE_API_URL = "http://127.0.0.1:8010/api"
npm run dev
```

## Kaggle CSV placement

Place one of these files in `backend/data/`:

- `DataCoSupplyChainDataset.csv`
- `Train.csv` (Kaggle E-Commerce Shipping Data)

The loader automatically prefers a Kaggle CSV over `backend/data/supply_chain_shipments.csv`. Retrain after placing the file:

```powershell
cd backend
python -m app.ml.train
```

Supported mappings:

| Unified field | DataCo source | E-Commerce source |
| --- | --- | --- |
| shipment_id | Order Id + Order Item Id | Generated `EC-######` |
| order_date | `order date (DateOrders)` | Optional `order_date` |
| supplier | Category / Department Name | Warehouse block |
| shipping_method | Shipping Mode | Mode_of_Shipment |
| origin_region | Market / Order Region | Warehouse block |
| destination_region | Order Region / Order Country | Deterministic customer zone |
| route | origin → destination | origin → destination |
| distance_km | Deterministic lane estimate (not present in DataCo) | Deterministic lane estimate |
| order_quantity | Order Item Quantity | Prior purchases / 1 |
| order_value | Sales | Cost_of_the_Product |
| promised_days | Days for shipment (scheduled) | Based on shipping mode |
| actual_days | Days for shipping (real) | Derived from reached-on-time target |
| is_delayed | Actual days > promised days | Reached.on.Time_Y.N = 0 |

The DataCo file does not contain a distance field. RoutePulse creates a deterministic lane distance and documents it in the loader. The E-Commerce file has no dispatch date or actual transit days, so the loader creates a transparent fallback from its binary on-time target. For a fully time-aware evaluation, use DataCo or the generated dataset.

If no external file exists, the app automatically generates `backend/data/supply_chain_shipments.csv` with 8,000 rows. The data covers 15 Indian freight corridors, 10 Indian logistics suppliers, five freight modes (Surface FTL, Surface PTL, Rail Cargo, Air Cargo, Coastal Ship), monsoon (June to September) and festive (October to November) delay effects, and order values in Indian Rupees from ₹15,000 to ₹12,50,000.

Kaggle shipping-mode labels are mapped to the nearest Indian mode: Standard Class to Surface FTL, Second Class to Surface PTL, First Class to Rail Cargo, Same Day to Air Cargo, and Ship to Coastal Ship.

## Machine learning design

Prediction-time features only:

- Categorical: supplier, shipping method, route, origin region, destination region
- Numeric: distance, order quantity, order value, promised days, dispatch weekday, dispatch month
- Historical target encoding: `supplier_hist_delay_rate`, `route_hist_delay_rate`

No post-delivery field is used as a model input.

- Chronological 80/20 split when dates cover at least 95% of records; stratified 80/20 otherwise
- Target encoding uses 5-fold out-of-fold smoothed empirical Bayes on the training split
- Test records map through the full train-only encoding with global-mean fallback
- Median numeric imputation and `Unknown` categorical imputation live inside the scikit-learn pipeline
- Classification comparison: Logistic Regression, Random Forest, Gradient Boosting
- Regression comparison: Random Forest Regressor, Gradient Boosting Regressor
- Evaluation: Precision, Recall, F1, ROC-AUC, MAE, RMSE, R², threshold curves
- Slice audit by supplier and route, with low-sample (<25) and high false-negative (>35%) flags
- Local contributions for single predictions use signed baseline-ablation probability points

Artifacts:

```text
backend/artifacts/classifier.joblib
backend/artifacts/regressor.joblib
backend/artifacts/inference_metadata.json
backend/artifacts/evaluation_report.json
```

## Application routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/login` | Public | Sign in or register |
| `/` | All authenticated users | Overview, KPIs, trends, high-risk queue |
| `/predict` | All authenticated users | Single shipment, what-if simulator, batch CSV, history |
| `/drivers` | All authenticated users | Feature importance, distance scatter, supplier reliability |
| `/slices` | All authenticated users | Supplier / route performance audit |
| `/models` | Admin / ML Lead | Model comparison, threshold tuning, retrain, data quality |

API documentation is available at `http://localhost:8000/docs`.

### Main API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create an Operations account |
| POST | `/api/auth/login` | JWT login |
| GET | `/api/auth/me` | Current user |
| GET | `/api/predict/options` | Suppliers, methods, routes, P99 bounds |
| POST | `/api/predict` | Single prediction; `?log=false` for simulations |
| POST | `/api/predict/batch` | Score a CSV batch (max 500 rows) |
| GET | `/api/predict/sample-csv` | Download batch template |
| GET | `/api/predict/history` | Logged-in user's prediction history |
| GET | `/api/analytics/overview` | Filterable KPIs, trends, high-risk orders |
| GET | `/api/analytics/drivers` | Feature importance and operational patterns |
| GET | `/api/analytics/slices` | Slice metrics for a selected model |
| GET | `/api/analytics/models` | Model comparison, threshold curves, data audit (admin) |
| POST | `/api/analytics/retrain` | Retrain artifacts (admin) |

## Repository layout

```text
supply-chain-delay-app/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── auth.py
│   │   ├── routers/
│   │   │   ├── auth_router.py
│   │   │   ├── predict_router.py
│   │   │   └── analytics_router.py
│   │   └── ml/
│   │       ├── dataset_loader.py
│   │       ├── train.py
│   │       └── inference.py
│   ├── data/
│   ├── artifacts/
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.ts
│   │   ├── context/AuthContext.tsx
│   │   ├── components/
│   │   └── pages/
│   ├── package.json
│   └── tailwind.config.js
└── README.md
```

## Runtime files

- SQLite database: `backend/routepulse.db` (created automatically)
- Fallback dataset: `backend/data/supply_chain_shipments.csv`
- Model artifacts: `backend/artifacts/`
- Prediction history is per user and stored in `prediction_logs`

## Quality checks

```powershell
cd frontend
npm run build
```

```powershell
cd backend
python -m app.ml.train
python -m uvicorn app.main:app --port 8000
```

The production build uses no dark theme and no blue primary actions. The interface palette is warm alabaster, white surfaces, charcoal ink, forest teal, warm amber, sage green, and crimson brick.
