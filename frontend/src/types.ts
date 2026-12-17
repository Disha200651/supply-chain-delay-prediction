export type Role = "admin" | "ops";
export type RiskTier = "Low" | "Medium" | "High";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface FactorContribution {
  feature: string;
  label: string;
  impact: number;
  value: string;
}

export interface GuardrailWarning {
  field: string;
  message: string;
  severity: "warning" | "info" | "error";
}

export interface ShipmentPayload {
  shipment_id?: string | null;
  supplier: string;
  shipping_method: string;
  route: string;
  distance_km: number;
  order_quantity: number;
  order_value: number;
  promised_days: number;
  dispatch_month: number;
  dispatch_day_of_week?: number;
  order_date?: string | null;
  origin_region?: string | null;
  destination_region?: string | null;
}

export interface WeatherSnapshot {
  status: "live" | "fallback";
  city: string;
  condition: string;
  temperature_c: number | null;
  wind_kph: number | null;
  visibility_km: number | null;
  flags: string[];
}

export interface LiveTelemetry {
  weather_status: "live" | "fallback";
  traffic_status: "live" | "fallback";
  origin_weather: WeatherSnapshot;
  destination_weather: WeatherSnapshot;
  weather_flags: string[];
  live_distance_km: number;
  normal_duration_min: number | null;
  traffic_duration_min: number | null;
  traffic_ratio: number;
}

export interface Prediction {
  shipment_id: string | null;
  delay_probability: number;
  risk_tier: RiskTier;
  predicted_delayed: boolean;
  estimated_days: number;
  promised_days: number;
  day_gap: number;
  decision_threshold: number;
  supplier_hist_delay_rate: number;
  route_hist_delay_rate: number;
  factors: FactorContribution[];
  guardrails: GuardrailWarning[];
  reason_codes?: string[];
  base_delay_probability?: number | null;
  base_estimated_days?: number | null;
  live_adjustment?: number;
  live_telemetry?: LiveTelemetry | null;
}

export interface PredictionOptions {
  suppliers: string[];
  shipping_methods: string[];
  routes: string[];
  route_distances: Record<string, number>;
  months: number[];
  percentile_99: Record<string, number>;
  global_delay_rate: number;
  model_name: string;
  regression_name: string;
  trained_at: string | null;
  dataset_rows: number;
}

export interface BatchRow extends Prediction {
  row_number: number;
  order_value?: number;
  supplier: string;
  shipping_method: string;
  route: string;
}

export interface BatchSummary {
  total_rows: number;
  high_risk_count: number;
  medium_risk_count: number;
  low_risk_count: number;
  avg_delay_probability: number;
  total_value_at_risk: number;
}

export interface BatchResponse {
  rows: BatchRow[];
  total: number;
  high_risk: number;
  medium_risk?: number;
  low_risk?: number;
  avg_delay_probability?: number;
  total_value_at_risk?: number;
  summary?: BatchSummary | null;
  errors: string[];
}

export interface PredictionHistory {
  id: number;
  shipment_ref: string | null;
  supplier: string;
  shipping_method: string;
  route: string;
  distance_km: number;
  order_quantity: number;
  order_value: number;
  promised_days: number;
  dispatch_month: number;
  delay_probability: number;
  risk_tier: RiskTier;
  predicted_delayed: boolean;
  estimated_days: number;
  factors: FactorContribution[];
  source: string;
  created_at: string;
}

export interface HighRiskOrder {
  shipment_id: string;
  supplier: string;
  shipping_method: string;
  route: string;
  distance_km: number;
  order_quantity: number;
  order_value: number;
  promised_days: number;
  actual_days: number;
  estimated_days: number;
  delay_probability: number;
  risk_tier: RiskTier;
  order_date: string | null;
  dispatch_month: number;
  dispatch_day_of_week: number;
  origin_region: string;
  destination_region: string;
}

export interface OverviewData {
  kpis: {
    total_shipments: number;
    delay_rate: number;
    high_risk_orders: number;
    high_risk_rate?: number;
    delivery_mae: number;
    top_delayed_mode: string;
    top_delayed_mode_rate: number;
  };
  trend: { month: string; volume: number; delay_rate: number }[];
  shipping_breakdown: { method: string; on_time: number; minor: number; severe: number }[];
  high_risk_orders: HighRiskOrder[];
  filter_options: {
    suppliers: string[];
    shipping_methods: string[];
    routes: string[];
  };
  route_distances?: Record<string, number>;
  dataset_meta: {
    rows: number;
    source: string;
    date_start: string | null;
    date_end: string | null;
    active_rows?: number;
  };
}

export interface SliceMetric {
  slice: string;
  sample_count: number;
  actual_delay_rate: number;
  precision: number;
  recall: number;
  f1_score: number;
  mae: number;
  false_negative_rate: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  low_sample: boolean;
  high_false_negative: boolean;
  status: string;
}

export interface SliceData {
  group_by: "supplier" | "route";
  model: string;
  model_name: string;
  models: { key: string; name: string; f1_score: number }[];
  slices: SliceMetric[];
  reference: {
    f1_score: number;
    mae: number;
    precision: number;
    recall: number;
    model: string;
    regression_model: string;
  };
  best_model: string;
  generated_at: string;
}

export interface DriverFeature {
  feature: string;
  label: string;
  importance: number;
  model: string;
}

export interface DriverData {
  feature_importance: DriverFeature[];
  best_model_name: string;
  scatter: {
    on_time: {
      distance_km: number;
      actual_days: number;
      promised_days: number;
      shipping_method: string;
    }[];
    delayed: {
      distance_km: number;
      actual_days: number;
      promised_days: number;
      shipping_method: string;
    }[];
  };
  supplier_reliability: {
    supplier: string;
    shipments: number;
    delay_rate: number;
    avg_distance: number;
    avg_actual_days: number;
  }[];
  shipping_patterns: {
    method: string;
    shipments: number;
    delay_rate: number;
    avg_actual_days: number;
    avg_promised_days: number;
  }[];
  global_delay_rate: number;
  total_shipments: number;
}

export interface ModelMetrics {
  name: string;
  threshold: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1_score: number;
  roc_auc: number;
  confusion: { tp: number; fp: number; tn: number; fn: number };
  flagged_pct: number;
}

export interface ThresholdPoint {
  threshold: number;
  precision: number;
  recall: number;
  f1_score: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  flagged_pct: number;
}

export interface ModelsData {
  models: Record<string, ModelMetrics>;
  regression_models: Record<
    string,
    { name: string; mae: number; rmse: number; r2: number }
  >;
  threshold_curves: Record<string, ThresholdPoint[]>;
  best_model: string;
  best_model_name: string;
  best_regression_model: string;
  slice_reference: Record<string, number | string>;
  feature_importance_by_model: Record<string, DriverFeature[]>;
  split: {
    method: string;
    train_rows: number;
    test_rows: number;
    test_delay_rate: number;
  };
  data_quality: {
    rows_raw: number;
    rows_clean: number;
    rows_dropped: number;
    rows_dropped_rate: number;
    duplicate_rows: number;
    duplicate_ids: number;
    missing_values: {
      total_cells: number;
      missing_rate: number;
      by_column: Record<string, number>;
    };
    invalid_records: Record<string, number>;
    class_balance: { delayed: number; on_time: number; delay_rate: number };
    date_range: { start: string | null; end: string | null };
  };
  dataset: {
    rows_clean: number;
    suppliers: number;
    routes: number;
    shipping_methods: number;
    source: string;
    delay_rate: number;
  };
  training_config: {
    feature_columns: string[];
    numeric_features: string[];
    categorical_features: string[];
    target_encoding: string;
    split: string;
  };
  model_metadata: {
    threshold: number;
    trained_at: string;
    risk_low_max: number;
    risk_medium_max: number;
  };
  threshold_reference: { default: number; min: number; max: number; step: number };
  generated_at: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  models_ready: boolean;
}
