import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  Download,
  FileSpreadsheet,
  History,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  UploadCloud,
  Wand2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { useLocation } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiError, api } from "../api/client";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../components/Feedback";
import { GuardrailBadge } from "../components/GuardrailBadge";
import { PageHeader } from "../components/PageHeader";
import BatchPredictor from "../components/BatchPredictor";
import { RiskBadge } from "../components/RiskBadge";
import { RiskGauge } from "../components/RiskGauge";
import type {
  BatchResponse,
  Prediction,
  PredictionHistory,
  PredictionOptions,
  ShipmentPayload,
} from "../types";
import {
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatProbability,
  truncate,
} from "../utils/format";

type Tab = "single" | "batch" | "history";

interface FormState {
  supplier: string;
  shipping_method: string;
  route: string;
  distance_km: number;
  order_quantity: number;
  order_value: number;
  promised_days: number;
  dispatch_month: number;
}

interface PredictorLocationState {
  shipment?: ShipmentPayload;
}

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const DEFAULT_SUPPLIER = "Deccan Cargo Movers";
const DEFAULT_METHOD = "Surface PTL";
const DEFAULT_ROUTE = "Hubballi, KA → Mumbai, MH";

function toInt(text: string): number {
  const digits = text.replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "");
  return digits ? Number(digits) : 0;
}

const blankForm: FormState = {
  supplier: DEFAULT_SUPPLIER,
  shipping_method: DEFAULT_METHOD,
  route: DEFAULT_ROUTE,
  distance_km: 580,
  order_quantity: 240,
  order_value: 185000,
  promised_days: 4,
  dispatch_month: new Date().getMonth() + 1,
};

function formFromOptions(options: PredictionOptions): FormState {
  const route = options.routes.includes(DEFAULT_ROUTE) ? DEFAULT_ROUTE : options.routes[0] ?? "";
  return {
    ...blankForm,
    supplier: options.suppliers.includes(DEFAULT_SUPPLIER)
      ? DEFAULT_SUPPLIER
      : options.suppliers[0] ?? "",
    shipping_method: options.shipping_methods.includes(DEFAULT_METHOD)
      ? DEFAULT_METHOD
      : options.shipping_methods[0] ?? "",
    route,
    distance_km: options.route_distances?.[route] ?? blankForm.distance_km,
  };
}

function FactorTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label: string; value: string; impact: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const factor = payload[0]?.payload;
  if (!factor) return null;
  return (
    <div className="chart-tooltip min-w-[165px]">
      <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-400">{factor.label}</p>
      <p className="mt-1 text-[11px] font-medium text-ink">{factor.value}</p>
      <p className={`mt-1.5 font-mono text-[11px] font-semibold ${factor.impact >= 0 ? "text-risk-high" : "text-risk-low"}`}>
        {factor.impact >= 0 ? "+" : ""}
        {factor.impact.toFixed(2)} pts
      </p>
    </div>
  );
}

function FormHint({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-1.5 rounded-md border border-[#F2D3A2] bg-[#FFF9ED] px-2 py-1.5 text-[10px] leading-snug text-[#874D0A]">
      <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function LiveConditionsSection({ result }: { result: Prediction }) {
  const telemetry = result.live_telemetry;
  if (!telemetry) return null;
  const trafficLive = telemetry.traffic_status === "live";
  const trafficBusy = trafficLive && telemetry.traffic_ratio > 1.05;
  const showLiveRisk = typeof result.live_adjustment === "number" && result.live_adjustment > 0;
  const baseProbability = result.base_delay_probability ?? result.delay_probability;
  const weatherPillClass = (status: "live" | "fallback", condition: string) =>
    status !== "live"
      ? "border-line bg-white text-muted"
      : condition === "Clear"
        ? "border-[#BBE3C4] bg-risk-lowSoft text-risk-low"
        : "border-[#F2D3A2] bg-[#FFF9ED] text-[#874D0A]";
  return (
    <div className="border-t border-line px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">
          <Activity className="h-3 w-3" />
          Live conditions
        </div>
        {showLiveRisk ? (
          <div className="flex items-center gap-1.5 font-mono text-[9px]">
            <span className="text-muted">
              Base ML <strong className="font-semibold text-ink">{formatProbability(baseProbability)}</strong>
            </span>
            <ArrowUpRight className="h-3 w-3 text-risk-high" />
            <span className="text-risk-high">
              Adjusted live <strong className="font-semibold">{formatProbability(result.delay_probability)}</strong>
            </span>
          </div>
        ) : null}
      </div>
      <div className="mt-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-slate-50/60 px-2.5 py-2">
          <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-muted">Live traffic</span>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold ${
                !trafficLive
                  ? "border-line bg-white text-muted"
                  : trafficBusy
                    ? "border-[#F2D3A2] bg-[#FFF9ED] text-[#874D0A]"
                    : "border-[#BBE3C4] bg-risk-lowSoft text-risk-low"
              }`}
            >
              {!trafficLive
                ? "Static fallback"
                : trafficBusy
                  ? `${telemetry.traffic_ratio.toFixed(2)}x traffic`
                  : "Normal traffic"}
            </span>
            {trafficLive && telemetry.normal_duration_min !== null && telemetry.traffic_duration_min !== null ? (
              <span className="font-mono text-[9px] text-muted">
                {telemetry.traffic_duration_min.toFixed(0)} min vs {telemetry.normal_duration_min.toFixed(0)} min · {telemetry.live_distance_km.toFixed(0)} km
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-slate-50/60 px-2.5 py-2">
          <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-muted">Weather</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold ${weatherPillClass(telemetry.origin_weather.status, telemetry.origin_weather.condition)}`}>
              Origin · {telemetry.origin_weather.condition}
            </span>
            <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold ${weatherPillClass(telemetry.destination_weather.status, telemetry.destination_weather.condition)}`}>
              Dest · {telemetry.destination_weather.condition}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof ScanSearch;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex h-11 items-center gap-2 px-3 text-[11px] font-semibold transition sm:px-4 ${
        active ? "text-brand" : "text-muted hover:text-ink"
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
      {count !== undefined ? (
        <span className="rounded bg-slate-100 px-1 font-mono text-[9px] text-muted">{count}</span>
      ) : null}
      {active ? <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-t bg-brand" /> : null}
    </button>
  );
}

export default function PredictorPage() {
  const location = useLocation();
  const initialShipment = (location.state as PredictorLocationState | null)?.shipment;
  const [tab, setTab] = useState<Tab>("single");
  const [options, setOptions] = useState<PredictionOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState("");
  const [form, setForm] = useState<FormState>(blankForm);
  const [result, setResult] = useState<Prediction | null>(null);
  const [predictionError, setPredictionError] = useState("");
  const [predicting, setPredicting] = useState(false);
  const [initialPayload, setInitialPayload] = useState<ShipmentPayload | null>(null);
  const [simMethod, setSimMethod] = useState("");
  const [simPromised, setSimPromised] = useState(0);
  const [simulation, setSimulation] = useState<Prediction | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState("");
  const [simHighlight, setSimHighlight] = useState(false);
  const simBarRef = useRef<HTMLDivElement>(null);

  const [batchFile, setBatchFile] = useState<File | null>(null);
  const [batchResult, setBatchResult] = useState<BatchResponse | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [historyRows, setHistoryRows] = useState<PredictionHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const runPrediction = useCallback(async (payload: ShipmentPayload) => {
    setPredicting(true);
    setPredictionError("");
    try {
      const prediction = await api.predict(payload, true);
      setResult(prediction);
      setInitialPayload(payload);
      setSimMethod(payload.shipping_method);
      setSimPromised(payload.promised_days);
      setSimulation(null);
      setSimError("");
    } catch (err) {
      setPredictionError(err instanceof ApiError ? err.message : "Prediction failed.");
    } finally {
      setPredicting(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .options()
      .then((response) => {
        if (!active) return;
        setOptions(response);
        if (initialShipment) {
          const nextForm: FormState = {
            supplier: initialShipment.supplier,
            shipping_method: initialShipment.shipping_method,
            route: initialShipment.route,
            distance_km: Math.max(1, Math.round(initialShipment.distance_km)),
            order_quantity: Math.max(1, Math.round(initialShipment.order_quantity)),
            order_value: Math.max(0, Math.round(initialShipment.order_value)),
            promised_days: Math.max(1, Math.round(initialShipment.promised_days)),
            dispatch_month: initialShipment.dispatch_month,
          };
          setForm(nextForm);
          setSimHighlight(true);
          void runPrediction(initialShipment);
        } else {
          setForm(formFromOptions(response));
        }
      })
      .catch((err: unknown) => {
        if (active) setOptionsError(err instanceof ApiError ? err.message : "Model options unavailable.");
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => {
      active = false;
    };
    // The route-state prefill is intentionally read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!result || !initialPayload) return;
    const changed =
      simMethod !== initialPayload.shipping_method || simPromised !== initialPayload.promised_days;
    if (!changed) {
      setSimulation(null);
      setSimLoading(false);
      setSimError("");
      return;
    }
    let active = true;
    setSimulation(null);
    setSimError("");
    setSimLoading(true);
    const timer = window.setTimeout(() => {
      api
        .predict(
          {
            ...initialPayload,
            shipping_method: simMethod,
            promised_days: simPromised,
          },
          false,
        )
        .then((response) => {
          if (active) setSimulation(response);
        })
        .catch((err: unknown) => {
          if (active) setSimError(err instanceof ApiError ? err.message : "Simulation failed.");
        })
        .finally(() => {
          if (active) setSimLoading(false);
        });
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [simMethod, simPromised, result, initialPayload]);

  useEffect(() => {
    if (!simHighlight || !result) return;
    simBarRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => setSimHighlight(false), 2600);
    return () => window.clearTimeout(timer);
  }, [simHighlight, result]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      setHistoryRows(await api.history());
    } catch (err) {
      setHistoryError(err instanceof ApiError ? err.message : "Could not load prediction history.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "history") void loadHistory();
  }, [tab, loadHistory]);

  const preflightWarnings = useMemo(() => {
    if (!options) return [];
    const warnings: string[] = [];
    if (form.distance_km > (options.percentile_99.distance_km ?? Infinity)) {
      warnings.push(`Distance exceeds the training 99th percentile (${formatNumber(options.percentile_99.distance_km)} km).`);
    }
    if (form.order_quantity > (options.percentile_99.order_quantity ?? Infinity)) {
      warnings.push(`Order quantity exceeds the training 99th percentile (${formatNumber(options.percentile_99.order_quantity)} units).`);
    }
    if (form.order_value > (options.percentile_99.order_value ?? Infinity)) {
      warnings.push(`Order value exceeds the training 99th percentile (${formatCurrency(options.percentile_99.order_value)}).`);
    }
    if (form.promised_days > (options.percentile_99.promised_days ?? Infinity)) {
      warnings.push(`Promised days exceed the training 99th percentile (${formatNumber(options.percentile_99.promised_days)} days).`);
    }
    return warnings;
  }, [form, options]);

  const submitForm = (event: FormEvent) => {
    event.preventDefault();
    if (!form.supplier || !form.shipping_method || !form.route) {
      setPredictionError("Supplier, shipping method and route are required.");
      return;
    }
    const payload: ShipmentPayload = {
      supplier: form.supplier,
      shipping_method: form.shipping_method,
      route: form.route,
      distance_km: Number(form.distance_km),
      order_quantity: Number(form.order_quantity),
      order_value: Number(form.order_value),
      promised_days: Number(form.promised_days),
      dispatch_month: Number(form.dispatch_month),
      dispatch_day_of_week: 2,
    };
    if (payload.distance_km <= 0 || payload.order_quantity <= 0 || payload.promised_days <= 0 || payload.order_value < 0) {
      setPredictionError("Numeric inputs must be positive.");
      return;
    }
    void runPrediction(payload);
  };

  const resetForm = () => {
    if (!options) return;
    setForm(formFromOptions(options));
    setResult(null);
    setInitialPayload(null);
    setPredictionError("");
    setSimulation(null);
  };

  const handleFile = (file: File | null) => {
    setBatchResult(null);
    setBatchError("");
    if (file && !file.name.toLowerCase().endsWith(".csv")) {
      setBatchError("Select a .csv file.");
      setBatchFile(null);
      return;
    }
    setBatchFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    handleFile(event.dataTransfer.files?.[0] ?? null);
  };

  const scoreBatch = async () => {
    if (!batchFile) return;
    setBatchLoading(true);
    setBatchError("");
    try {
      setBatchResult(await api.batch(batchFile));
    } catch (err) {
      setBatchError(err instanceof ApiError ? err.message : "Batch scoring failed.");
    } finally {
      setBatchLoading(false);
    }
  };

  const downloadSample = async () => {
    setBatchError("");
    try {
      await api.sampleCsv();
    } catch (err) {
      setBatchError(err instanceof ApiError ? err.message : "Sample download failed.");
    }
  };

  const downloadScored = () => {
    if (!batchResult) return;
    const headers = [
      "shipment_id",
      "supplier",
      "shipping_method",
      "route",
      "promised_days",
      "estimated_days",
      "delay_probability",
      "risk_tier",
      "predicted_delayed",
    ];
    const lines = batchResult.rows.map((row) =>
      [
        row.shipment_id ?? "",
        row.supplier,
        row.shipping_method,
        row.route,
        row.promised_days,
        row.estimated_days,
        row.delay_probability,
        row.risk_tier,
        row.predicted_delayed ? "1" : "0",
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(","),
    );
    const blob = new Blob([[headers.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "routepulse_scored_shipments.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const factorData = result?.factors.filter((factor) => Math.abs(factor.impact) >= 0.005) ?? [];
  const hasSimChange =
    Boolean(initialPayload) &&
    (simMethod !== initialPayload?.shipping_method || simPromised !== initialPayload?.promised_days);
  const delta = simulation && result ? (simulation.delay_probability - result.delay_probability) * 100 : 0;

  if (loadingOptions) {
    return (
      <div className="page-shell">
        <PageHeader title="Shipment Risk Predictor" meta="Loading model interface" />
        <LoadingPanel label="Loading prediction model" />
      </div>
    );
  }

  if (optionsError || !options) {
    return (
      <div className="page-shell">
        <PageHeader title="Shipment Risk Predictor" />
        <ErrorPanel
          message={optionsError || "Prediction options are unavailable."}
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  return (
    <div className="page-shell animate-fade-up">
      <PageHeader
        title="Shipment Risk Predictor"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-risk-low" />
              Model online
            </span>
            <span className="text-slate-300">/</span>
            <span>{options.model_name}</span>
            <span className="text-slate-300">/</span>
            <span>{options.regression_name}</span>
            <span className="text-slate-300">/</span>
            <span>{formatNumber(options.dataset_rows)} training records</span>
          </>
        }
      />

      <div className="card mb-4 flex items-center justify-between overflow-x-auto px-2">
        <div className="flex min-w-fit">
          <TabButton active={tab === "single"} onClick={() => setTab("single")} icon={ScanSearch} label="Single shipment" />
          <TabButton active={tab === "batch"} onClick={() => setTab("batch")} icon={FileSpreadsheet} label="Batch CSV" />
          <TabButton active={tab === "history"} onClick={() => setTab("history")} icon={History} label="History" count={historyRows.length || undefined} />
        </div>
        <span className="hidden shrink-0 pr-3 font-mono text-[9px] text-slate-400 sm:block">
          WHAT-IF · LOCAL FACTORS · GUARDRAILS
        </span>
      </div>

      {tab === "single" ? (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)]">
          <form onSubmit={submitForm} className="card p-4 sm:p-5 xl:sticky xl:top-6">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-line pb-3.5">
              <div>
                <h2 className="text-[13px] font-semibold text-ink">Shipment profile</h2>
                <p className="mt-1 text-[10px] text-muted">Pre-dispatch fields only</p>
              </div>
              <button type="button" className="btn-ghost h-8 px-2" onClick={resetForm}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="field-label">Supplier</span>
                <div className="relative">
                  <select
                    className="field-select"
                    value={form.supplier}
                    onChange={(event) => setForm({ ...form, supplier: event.target.value })}
                    required
                  >
                    {options.suppliers.map((supplier) => (
                      <option key={supplier} value={supplier}>
                        {supplier}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>
              <label className="block">
                <span className="field-label">Shipping method</span>
                <div className="relative">
                  <select
                    className="field-select"
                    value={form.shipping_method}
                    onChange={(event) => setForm({ ...form, shipping_method: event.target.value })}
                    required
                  >
                    {options.shipping_methods.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>
              <label className="block">
                <span className="field-label">Dispatch month</span>
                <div className="relative">
                  <select
                    className="field-select"
                    value={form.dispatch_month}
                    onChange={(event) => setForm({ ...form, dispatch_month: Number(event.target.value) })}
                  >
                    {monthNames.map((month, index) => (
                      <option key={month} value={index + 1}>
                        {month}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>
              <label className="block sm:col-span-2">
                <span className="field-label">Route</span>
                <div className="relative">
                  <select
                    className="field-select"
                    value={form.route}
                    onChange={(event) => {
                      const route = event.target.value;
                      setForm({
                        ...form,
                        route,
                        distance_km: options.route_distances?.[route] ?? form.distance_km,
                      });
                    }}
                    required
                  >
                    {options.routes.map((route) => (
                      <option key={route} value={route}>
                        {route}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>
              <label className="block">
                <span className="field-label">Distance (km)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  className="field-input font-mono"
                  value={form.distance_km}
                  onChange={(event) => setForm({ ...form, distance_km: toInt(event.target.value) })}
                  onBlur={() =>
                    setForm((current) => ({ ...current, distance_km: Math.max(1, Math.round(current.distance_km)) }))
                  }
                  required
                />
              </label>
              <label className="block">
                <span className="field-label">Order quantity</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  className="field-input font-mono"
                  value={form.order_quantity}
                  onChange={(event) => setForm({ ...form, order_quantity: toInt(event.target.value) })}
                  onBlur={() =>
                    setForm((current) => ({
                      ...current,
                      order_quantity: Math.max(1, Math.round(current.order_quantity)),
                    }))
                  }
                  required
                />
              </label>
              <label className="block">
                <span className="field-label">Order value (₹)</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className="field-input font-mono"
                  value={form.order_value}
                  onChange={(event) => setForm({ ...form, order_value: toInt(event.target.value) })}
                  onBlur={() =>
                    setForm((current) => ({
                      ...current,
                      order_value: Math.max(0, Math.round(current.order_value)),
                    }))
                  }
                  required
                />
                <span className="mt-1 block font-mono text-[9px] text-slate-400">
                  {formatCurrency(form.order_value)}
                </span>
              </label>
              <label className="block">
                <span className="field-label">Promised days</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  className="field-input font-mono"
                  value={form.promised_days}
                  onChange={(event) => setForm({ ...form, promised_days: toInt(event.target.value) })}
                  onBlur={() =>
                    setForm((current) => ({
                      ...current,
                      promised_days: Math.min(120, Math.max(1, Math.round(current.promised_days))),
                    }))
                  }
                  required
                />
              </label>
            </div>

            {preflightWarnings.length ? (
              <div className="mt-3.5 space-y-1.5">
                {preflightWarnings.map((warning) => (
                  <FormHint key={warning} message={warning} />
                ))}
              </div>
            ) : null}

            {predictionError ? (
              <div className="mt-3.5 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] leading-snug text-risk-high">
                {predictionError}
              </div>
            ) : null}

            <button type="submit" className="btn-primary mt-4 h-11 w-full" disabled={predicting}>
              {predicting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
              {predicting ? "Scoring shipment" : "Predict delay risk"}
            </button>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[9px] text-slate-400">Model: {options.model_name}</span>
              <span className="font-mono text-[9px] text-slate-400">
                P99 {formatNumber(options.percentile_99.distance_km)} km
              </span>
            </div>
          </form>

          <div className="min-w-0">
            {result ? (
              <div className="card overflow-hidden">
                <div className="flex flex-col gap-2 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="flex items-center gap-2.5">
                    <span className={`h-2 w-2 rounded-full ${result.risk_tier === "High" ? "bg-risk-high" : result.risk_tier === "Medium" ? "bg-risk-medium" : "bg-risk-low"}`} />
                    <div>
                      <h2 className="text-[13px] font-semibold text-ink">Risk assessment</h2>
                      <p className="mt-0.5 font-mono text-[9px] text-slate-400">
                        {result.shipment_id || "UNREFERENCED SHIPMENT"} · {result.predicted_delayed ? "FLAGGED" : "WITHIN THRESHOLD"}
                      </p>
                    </div>
                  </div>
                  <RiskBadge tier={result.risk_tier} />
                </div>

                <div className="grid gap-4 px-4 py-5 sm:grid-cols-[minmax(210px,0.9fr)_1.1fr] sm:px-5">
                  <div className="flex items-center">
                    <RiskGauge probability={result.delay_probability} tier={result.risk_tier} />
                  </div>
                  <div className="flex flex-col justify-center gap-3">
                    <div className="rounded-lg border border-line bg-slate-50/60 p-3">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Estimated delivery</p>
                      <div className="mt-1.5 flex items-end gap-2">
                        <span className="font-mono text-[26px] font-semibold leading-none text-ink">{result.estimated_days.toFixed(1)}</span>
                        <span className="pb-0.5 text-[11px] text-muted">days</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg border border-line p-3">
                        <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Promised</p>
                        <p className="mt-1.5 font-mono text-[17px] font-semibold text-ink">{result.promised_days} d</p>
                      </div>
                      <div className={`rounded-lg border p-3 ${result.day_gap > 0 ? "border-[#F1C0C0] bg-risk-highSoft" : "border-[#BBE3C4] bg-risk-lowSoft"}`}>
                        <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Gap</p>
                        <p className={`mt-1.5 flex items-center gap-1 font-mono text-[17px] font-semibold ${result.day_gap > 0 ? "text-risk-high" : "text-risk-low"}`}>
                          {result.day_gap > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                          {result.day_gap > 0 ? "+" : ""}
                          {result.day_gap.toFixed(1)} d
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-[9px] text-muted">
                      <span>Supplier history <strong className="font-mono font-medium text-ink">{formatProbability(result.supplier_hist_delay_rate)}</strong></span>
                      <span className="h-3 w-px bg-line" />
                      <span>Route history <strong className="font-mono font-medium text-ink">{formatProbability(result.route_hist_delay_rate)}</strong></span>
                    </div>
                  </div>
                </div>

                <LiveConditionsSection result={result} />

                {result.guardrails.length ? (
                  <div className="border-t border-line px-4 py-3 sm:px-5">
                    <div className="mb-2 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-warm-deep">
                      <ShieldAlert className="h-3 w-3" />
                      Input guardrails
                    </div>
                    <GuardrailBadge warnings={result.guardrails} />
                  </div>
                ) : null}

                <div className="border-t border-line px-4 py-4 sm:px-5">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[12px] font-semibold text-ink">Local factor contribution</h3>
                      <p className="mt-0.5 text-[9px] text-muted">Probability impact vs. baseline</p>
                    </div>
                    <div className="flex items-center gap-2.5 text-[8px] font-medium text-muted">
                      <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-risk-high" />Risk up</span>
                      <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-risk-low" />Risk down</span>
                    </div>
                  </div>
                  {factorData.length ? (
                    <div className="h-[254px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={factorData} layout="vertical" margin={{ top: 0, right: 14, bottom: 0, left: 0 }}>
                          <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" horizontal={false} />
                          <XAxis
                            type="number"
                            tick={{ fontSize: 9, fill: "#94A3B8" }}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}`}
                          />
                          <YAxis
                            type="category"
                            dataKey="label"
                            width={98}
                            tick={{ fontSize: 9.5, fill: "#4B5563" }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip content={<FactorTooltip />} cursor={{ fill: "rgba(15,118,110,0.04)" }} />
                          <ReferenceLine x={0} stroke="#CBD5E1" strokeWidth={1} />
                          <Bar dataKey="impact" name="Impact" barSize={13} radius={[0, 2, 2, 0]}>
                            {factorData.map((factor) => (
                              <Cell key={factor.feature} fill={factor.impact >= 0 ? "#B91C1C" : "#15803D"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyPanel message="No material factor contributions for this shipment." />
                  )}
                </div>

                <div
                  ref={simBarRef}
                  className={`border-t border-line bg-brand-faint px-4 py-4 transition sm:px-5 ${
                    simHighlight ? "ring-2 ring-inset ring-brand/40" : ""
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Wand2 className="h-3.5 w-3.5 text-brand" />
                      <h3 className="text-[12px] font-semibold text-ink">What-if simulator</h3>
                    </div>
                    {hasSimChange ? (
                      <button
                        type="button"
                        className="btn-ghost h-7 px-2 text-[9px]"
                        onClick={() => {
                          if (!initialPayload) return;
                          setSimMethod(initialPayload.shipping_method);
                          setSimPromised(initialPayload.promised_days);
                        }}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Shipping method</p>
                      <div className="flex flex-wrap gap-1.5">
                        {options.shipping_methods.map((method) => (
                          <button
                            key={method}
                            type="button"
                            onClick={() => setSimMethod(method)}
                            className={`rounded-md border px-2 py-1.5 text-[9.5px] font-medium transition ${
                              simMethod === method
                                ? "border-brand bg-brand text-white"
                                : "border-line bg-white text-muted hover:border-brand/30 hover:text-brand"
                            }`}
                          >
                            {method}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Promised days</p>
                      <div className="inline-flex h-9 items-center rounded-lg border border-line bg-white">
                        <button
                          type="button"
                          className="grid h-full w-9 place-items-center text-muted transition hover:text-brand disabled:opacity-30"
                          onClick={() => setSimPromised((value) => Math.max(1, value - 1))}
                          disabled={simPromised <= 1}
                          aria-label="Decrease promised days"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-12 text-center font-mono text-[13px] font-semibold text-ink">{simPromised} d</span>
                        <button
                          type="button"
                          className="grid h-full w-9 place-items-center text-muted transition hover:text-brand disabled:opacity-30"
                          onClick={() => setSimPromised((value) => Math.min(120, value + 1))}
                          disabled={simPromised >= 120}
                          aria-label="Increase promised days"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 divide-x divide-line overflow-hidden rounded-lg border border-line bg-white">
                    <div className="p-3">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Original risk</p>
                      <p className="mt-1.5 font-mono text-[21px] font-semibold text-ink">{formatProbability(result.delay_probability)}</p>
                      <p className="mt-1 text-[9px] text-muted">{initialPayload?.shipping_method} · {initialPayload?.promised_days} d</p>
                    </div>
                    <div className="p-3">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Simulated risk</p>
                      {simLoading ? (
                        <p className="mt-1.5 flex h-[25px] items-center gap-1.5 font-mono text-[11px] text-muted">
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-brand" />
                          Calculating
                        </p>
                      ) : simError ? (
                        <p className="mt-1.5 text-[10px] text-risk-high">{simError}</p>
                      ) : hasSimChange && simulation ? (
                        <>
                          <p className={`mt-1.5 font-mono text-[21px] font-semibold ${simulation.delay_probability > result.delay_probability ? "text-risk-high" : "text-risk-low"}`}>
                            {formatProbability(simulation.delay_probability)}
                          </p>
                          <p className={`mt-1 flex items-center gap-1 text-[9px] font-medium ${delta > 0 ? "text-risk-high" : "text-risk-low"}`}>
                            {delta > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                            {delta > 0 ? "+" : ""}
                            {delta.toFixed(1)} pts
                            <span className="font-normal text-muted">vs original</span>
                          </p>
                        </>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-muted">Adjust a control</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="card flex min-h-[520px] flex-col items-center justify-center px-8 py-12 text-center">
                <div className="relative mb-5 grid h-16 w-16 place-items-center rounded-2xl border border-brand/10 bg-brand-soft">
                  <ScanSearch className="h-7 w-7 text-brand" strokeWidth={1.6} />
                  <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-warm" />
                </div>
                <h2 className="text-[15px] font-semibold text-ink">Awaiting shipment profile</h2>
                <p className="mt-2 max-w-[300px] text-[11px] leading-relaxed text-muted">
                  Enter the pre-dispatch details to score delay probability, estimated delivery and local risk drivers.
                </p>
                <div className="mt-7 grid w-full max-w-[360px] grid-cols-3 divide-x divide-line rounded-lg border border-line bg-slate-50/60 py-3">
                  {[
                    ["Model", options.model_name.split(" ").map((part) => part[0]).join("")],
                    ["Features", String(options.suppliers.length + options.routes.length + 10)],
                    ["Threshold", "50%"],
                  ].map(([label, value]) => (
                    <div key={label} className="text-center">
                      <p className="font-mono text-[12px] font-semibold text-ink">{value}</p>
                      <p className="mt-0.5 text-[8px] uppercase tracking-[0.1em] text-slate-400">{label}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === "batch" ? (
        <BatchPredictor />
      ) : null}

      {tab === "history" ? (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Prediction history</h2>
              <p className="mt-1 text-[10px] text-muted">Your latest 100 scored shipments</p>
            </div>
            <button type="button" className="btn-secondary h-8" onClick={() => void loadHistory()} disabled={historyLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
          {historyError ? (
            <div className="p-4"><ErrorPanel message={historyError} onRetry={() => void loadHistory()} /></div>
          ) : historyLoading && !historyRows.length ? (
            <LoadingPanel label="Loading prediction history" rows={5} />
          ) : historyRows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse">
                <thead>
                  <tr className="table-head">
                    <th className="px-4 py-2.5 font-semibold">Logged</th>
                    <th className="px-4 py-2.5 font-semibold">Reference</th>
                    <th className="px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="px-4 py-2.5 font-semibold">Route</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Order value</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Est. days</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Probability</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Risk</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="table-cell whitespace-nowrap text-[10px] text-muted">{formatDateTime(row.created_at)}</td>
                      <td className="table-cell font-mono text-[10px]">{row.shipment_ref || "—"}</td>
                      <td className="table-cell max-w-[170px] truncate">{row.supplier}</td>
                      <td className="table-cell max-w-[220px] truncate text-muted">{row.route}</td>
                      <td className="table-cell whitespace-nowrap text-right font-mono text-[11px]">{formatCurrency(row.order_value)}</td>
                      <td className="table-cell text-right font-mono text-[11px]">{row.estimated_days.toFixed(1)}</td>
                      <td className="table-cell text-right font-mono text-[11px] font-medium">{formatProbability(row.delay_probability)}</td>
                      <td className="table-cell text-right"><RiskBadge tier={row.risk_tier} size="small" /></td>
                      <td className="table-cell text-right">
                        <span className="rounded border border-line px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.06em] text-muted">{row.source}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyPanel message="No predictions logged yet." />
          )}
        </section>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 text-[9px] text-slate-400">
        <span className="flex items-center gap-1.5"><Clock3 className="h-3 w-3" /> Pre-dispatch features only</span>
        <span className="flex items-center gap-1.5"><ShieldAlert className="h-3 w-3" /> Post-delivery fields excluded</span>
        <span className="ml-auto font-mono">THRESHOLD 0.50 · {truncate(options.model_name.toUpperCase(), 24)}</span>
      </div>
    </div>
  );
}
