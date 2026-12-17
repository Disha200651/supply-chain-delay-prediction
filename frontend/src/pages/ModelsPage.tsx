import {
  AlertTriangle,
  Check,
  Database,
  LoaderCircle,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiError, api } from "../api/client";
import { ErrorPanel, LoadingPanel } from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import type { ModelsData, ThresholdPoint } from "../types";
import { formatDateTime, formatNumber, formatPercent } from "../utils/format";

const metricColors = {
  precision: "#0F766E",
  recall: "#D97706",
  f1_score: "#475569",
  roc_auc: "#059669",
};

function ModelTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip min-w-[155px]">
      <p className="mb-2 text-[10px] font-semibold text-ink">{label}</p>
      {payload.map((item, index) => (
        <div key={`${item.name}-${index}`} className="mt-1 flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[10px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
            {item.name}
          </span>
          <span className="font-mono text-[10px] font-medium text-ink">{formatNumber(Number(item.value), 3)}</span>
        </div>
      ))}
    </div>
  );
}

function ThresholdTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: number | string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip min-w-[160px]">
      <p className="mb-2 font-mono text-[10px] font-semibold text-ink">Threshold {Number(label).toFixed(2)}</p>
      {payload.map((item, index) => (
        <div key={`${item.name}-${index}`} className="mt-1 flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[10px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
            {item.name}
          </span>
          <span className="font-mono text-[10px] font-medium text-ink">{formatNumber(Number(item.value), 3)}</span>
        </div>
      ))}
    </div>
  );
}

function MetricTile({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "brand" | "risk" }) {
  const classes =
    tone === "brand"
      ? "border-brand/15 bg-brand-faint text-brand"
      : tone === "risk"
        ? "border-[#F1C0C0] bg-risk-highSoft text-risk-high"
        : "border-line bg-slate-50/60 text-ink";
  return (
    <div className={`rounded-lg border p-2.5 ${classes}`}>
      <p className="text-[8px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      <p className="mt-1 font-mono text-[17px] font-semibold leading-none">{value}</p>
    </div>
  );
}

export default function ModelsPage() {
  const [data, setData] = useState<ModelsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [threshold, setThreshold] = useState(0.5);
  const [retraining, setRetraining] = useState(false);
  const [retrainMessage, setRetrainMessage] = useState("");
  const [retrainError, setRetrainError] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const response = await api.models();
      setData(response);
      setSelectedModel((current) => current || response.best_model);
      setThreshold(response.threshold_reference.default);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the model lab.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeModel = selectedModel || data?.best_model || "";
  const curve: ThresholdPoint[] = data?.threshold_curves[activeModel] ?? [];
  const activeMetrics = data?.models[activeModel];
  const selectedPoint = useMemo(() => {
    if (!curve.length) return null;
    return curve.reduce((best, point) =>
      Math.abs(point.threshold - threshold) < Math.abs(best.threshold - threshold) ? point : best,
    );
  }, [curve, threshold]);

  const comparisonChart = useMemo(() => {
    if (!data) return [];
    return Object.entries(data.models).map(([key, metrics]) => ({
      key,
      name: metrics.name.replace("Gradient Boosting", "Gradient Boosting"),
      precision: metrics.precision,
      recall: metrics.recall,
      f1: metrics.f1_score,
      roc_auc: metrics.roc_auc,
    }));
  }, [data]);

  const handleRetrain = async () => {
    setRetraining(true);
    setRetrainMessage("");
    setRetrainError("");
    try {
      const summary = await api.retrain();
      setRetrainMessage(`Retrained ${summary.best_model} · F1 ${formatNumber(summary.best_model_f1, 3)}`);
      await load(true);
    } catch (err) {
      setRetrainError(err instanceof ApiError ? err.message : "Retraining failed.");
    } finally {
      setRetraining(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Model Lab & Thresholds" meta="Loading evaluation artifacts" />
        <LoadingPanel label="Loading model evaluation" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Model Lab & Thresholds" />
        <ErrorPanel message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const models = data!;
  const quality = models.data_quality;
  const invalidTotal = quality.invalid_records?.total ?? 0;
  const missingColumns = Object.entries(quality.missing_values.by_column);
  const activeCurve = models.threshold_curves[activeModel] ?? [];

  return (
    <div className="page-shell animate-fade-up">
      <PageHeader
        title="Model Lab & Thresholds"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" />
              {models.best_model_name}
            </span>
            <span className="text-slate-300">/</span>
            <span>{models.split.method}</span>
            <span className="text-slate-300">/</span>
            <span>Trained {formatDateTime(models.generated_at)}</span>
          </>
        }
        actions={
          <button type="button" className="btn-secondary h-9" onClick={() => void handleRetrain()} disabled={retraining}>
            {retraining ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5" />}
            {retraining ? "Retraining models" : "Retrain models"}
          </button>
        }
      />

      {retrainMessage ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#BBE3C4] bg-risk-lowSoft px-3 py-2 text-[11px] text-risk-low">
          <Check className="h-3.5 w-3.5" />
          {retrainMessage}
        </div>
      ) : null}
      {retrainError ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] text-risk-high">
          <AlertTriangle className="h-3.5 w-3.5" />
          {retrainError}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-4 py-4 sm:px-5">
            <h2 className="text-[13px] font-semibold text-ink">Classifier comparison</h2>
            <p className="mt-1 text-[10px] text-muted">Holdout test split · default threshold 0.50</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="table-head">
                  <th className="px-4 py-2.5 font-semibold">Model</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Precision</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Recall</th>
                  <th className="px-4 py-2.5 text-right font-semibold">F1</th>
                  <th className="px-4 py-2.5 text-right font-semibold">ROC-AUC</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(models.models).map(([key, metrics]) => (
                  <tr key={key} className={key === models.best_model ? "bg-brand-faint/80" : "hover:bg-slate-50/70"}>
                    <td className="table-cell">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{metrics.name}</span>
                        {key === models.best_model ? (
                          <span className="inline-flex items-center gap-1 rounded border border-brand/15 bg-white px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.05em] text-brand">
                            <Sparkles className="h-2.5 w-2.5" />
                            Selected
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.precision, 3)}</td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.recall, 3)}</td>
                    <td className="table-cell text-right font-mono font-semibold">{formatNumber(metrics.f1_score, 3)}</td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.roc_auc, 3)}</td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.accuracy, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line px-4 py-3 text-[9px] text-muted sm:px-5">
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-brand" />Best F1: {formatNumber(models.models[models.best_model].f1_score, 3)}</span>
            <span>Train {formatNumber(models.split.train_rows)}</span>
            <span>Test {formatNumber(models.split.test_rows)}</span>
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-start justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Quality profile</h2>
              <p className="mt-1 text-[10px] text-muted">Precision, recall, F1 and ROC-AUC</p>
            </div>
            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">HOLDOUT</span>
          </div>
          <div className="h-[264px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChart} margin={{ top: 5, right: 0, bottom: 0, left: -20 }} barGap={3}>
                <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 9, fill: "#4B5563" }}
                  tickLine={false}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickFormatter={(value: string) =>
                    value === "Logistic Regression" ? "Logistic" : value === "Random Forest" ? "Random forest" : "Gradient boost"
                  }
                />
                <YAxis domain={[0, 1]} tick={{ fontSize: 9, fill: "#94A3B8" }} tickLine={false} axisLine={false} />
                <Tooltip content={<ModelTooltip />} cursor={{ fill: "rgba(15,118,110,0.035)" }} />
                <Legend iconType="circle" iconSize={6} wrapperStyle={{ fontSize: 9, paddingTop: 10 }} />
                <Bar dataKey="precision" name="Precision" fill={metricColors.precision} radius={[2, 2, 0, 0]} maxBarSize={14} />
                <Bar dataKey="recall" name="Recall" fill={metricColors.recall} radius={[2, 2, 0, 0]} maxBarSize={14} />
                <Bar dataKey="f1" name="F1" fill={metricColors.f1_score} radius={[2, 2, 0, 0]} maxBarSize={14} />
                <Bar dataKey="roc_auc" name="ROC-AUC" fill={metricColors.roc_auc} radius={[2, 2, 0, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 lg:flex-row lg:items-center lg:justify-between sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-brand-soft text-brand">
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Decision threshold tuning</h2>
              <p className="mt-0.5 text-[10px] text-muted">Flag rate and confusion respond to the selected cut-off</p>
            </div>
          </div>
          <div className="flex rounded-lg border border-line bg-slate-50 p-0.5">
            {Object.entries(models.models).map(([key, metrics]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedModel(key)}
                className={`h-8 rounded-md px-2.5 text-[9.5px] font-semibold transition ${
                  activeModel === key ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
                }`}
              >
                {metrics.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-5 p-4 sm:p-5 xl:grid-cols-[0.92fr_1.08fr]">
          <div>
            <div className="rounded-xl border border-line bg-slate-50/50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Flag shipments at</p>
                  <p className="mt-1.5 font-mono text-[30px] font-semibold leading-none text-ink">
                    {selectedPoint ? selectedPoint.threshold.toFixed(2) : threshold.toFixed(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Flagged</p>
                  <p className="mt-1.5 font-mono text-[18px] font-semibold leading-none text-warm-deep">
                    {selectedPoint ? formatPercent(selectedPoint.flagged_pct) : "—"}
                  </p>
                  <p className="mt-1 text-[8px] text-slate-400">of test set</p>
                </div>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={threshold}
                onChange={(event) => setThreshold(Number(event.target.value))}
                className="mt-4 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200"
                aria-label="Decision threshold"
              />
              <div className="mt-2 flex justify-between font-mono text-[8px] text-slate-400">
                <span>0.10</span>
                <span>0.50</span>
                <span>0.90</span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <MetricTile label="Precision" value={selectedPoint ? formatNumber(selectedPoint.precision, 3) : "—"} tone="brand" />
              <MetricTile label="Recall" value={selectedPoint ? formatNumber(selectedPoint.recall, 3) : "—"} />
              <MetricTile label="F1 score" value={selectedPoint ? formatNumber(selectedPoint.f1_score, 3) : "—"} />
            </div>

            <div className="mt-3 rounded-xl border border-line p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Confusion matrix</p>
                <span className="font-mono text-[8px] text-slate-400">ACTUAL × PREDICTED</span>
              </div>
              <div className="grid grid-cols-[44px_1fr_1fr] gap-1.5 text-center">
                <span />
                <span className="py-1 text-[8px] font-semibold uppercase tracking-[0.06em] text-slate-400">Delayed</span>
                <span className="py-1 text-[8px] font-semibold uppercase tracking-[0.06em] text-slate-400">On-time</span>

                <span className="grid place-items-center text-[8px] font-semibold uppercase tracking-[0.06em] text-slate-400">Delay</span>
                <div className="rounded-md border border-[#BBE3C4] bg-risk-lowSoft px-2 py-2.5">
                  <p className="font-mono text-[17px] font-semibold text-risk-low">{selectedPoint ? formatNumber(selectedPoint.tp) : "—"}</p>
                  <p className="text-[7.5px] uppercase tracking-[0.08em] text-risk-low/70">True positive</p>
                </div>
                <div className="rounded-md border border-[#F1C0C0] bg-risk-highSoft px-2 py-2.5">
                  <p className="font-mono text-[17px] font-semibold text-risk-high">{selectedPoint ? formatNumber(selectedPoint.fn) : "—"}</p>
                  <p className="text-[7.5px] uppercase tracking-[0.08em] text-risk-high/70">False negative</p>
                </div>

                <span className="grid place-items-center text-[8px] font-semibold uppercase tracking-[0.06em] text-slate-400">On-time</span>
                <div className="rounded-md border border-[#F2D3A2] bg-warm-soft px-2 py-2.5">
                  <p className="font-mono text-[17px] font-semibold text-warm-deep">{selectedPoint ? formatNumber(selectedPoint.fp) : "—"}</p>
                  <p className="text-[7.5px] uppercase tracking-[0.08em] text-warm-deep/70">False positive</p>
                </div>
                <div className="rounded-md border border-line bg-slate-50 px-2 py-2.5">
                  <p className="font-mono text-[17px] font-semibold text-slate-600">{selectedPoint ? formatNumber(selectedPoint.tn) : "—"}</p>
                  <p className="text-[7.5px] uppercase tracking-[0.08em] text-slate-400">True negative</p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line p-3">
            <div className="mb-2 flex items-start justify-between px-1">
              <div>
                <p className="text-[10px] font-semibold text-ink">Precision / recall trade-off</p>
                <p className="mt-0.5 text-[9px] text-muted">{activeMetrics?.name ?? "Model"} across thresholds</p>
              </div>
              <div className="flex items-center gap-2.5 text-[8px] text-muted">
                <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-brand" />Precision</span>
                <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-warm" />Recall</span>
                <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-slate-500" />F1</span>
              </div>
            </div>
            <div className="h-[360px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activeCurve} margin={{ top: 10, right: 10, bottom: 4, left: -18 }}>
                  <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="threshold"
                    type="number"
                    domain={[0.1, 0.9]}
                    ticks={[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]}
                    tick={{ fontSize: 9, fill: "#94A3B8" }}
                    tickLine={false}
                    axisLine={{ stroke: "#E2E8F0" }}
                    tickFormatter={(value: number) => value.toFixed(1)}
                  />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 9, fill: "#94A3B8" }} tickLine={false} axisLine={false} />
                  <Tooltip content={<ThresholdTooltip />} cursor={{ stroke: "#CBD5E1", strokeDasharray: "3 3" }} />
                  <ReferenceLine
                    x={selectedPoint?.threshold ?? threshold}
                    stroke="#0F766E"
                    strokeDasharray="4 4"
                    label={{
                      value: `Cut-off ${(selectedPoint?.threshold ?? threshold).toFixed(2)}`,
                      position: "insideTopLeft",
                      fontSize: 9,
                      fill: "#0F766E",
                    }}
                  />
                  <Line type="monotone" dataKey="precision" name="Precision" stroke={metricColors.precision} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="recall" name="Recall" stroke={metricColors.recall} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="f1_score" name="F1" stroke={metricColors.f1_score} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-4 py-4 sm:px-5">
            <h2 className="text-[13px] font-semibold text-ink">Delivery-time regressors</h2>
            <p className="mt-1 text-[10px] text-muted">Estimated actual delivery days</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse">
              <thead>
                <tr className="table-head">
                  <th className="px-4 py-2.5 font-semibold">Model</th>
                  <th className="px-4 py-2.5 text-right font-semibold">MAE</th>
                  <th className="px-4 py-2.5 text-right font-semibold">RMSE</th>
                  <th className="px-4 py-2.5 text-right font-semibold">R²</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(models.regression_models).map(([key, metrics]) => (
                  <tr key={key} className={key === models.best_regression_model ? "bg-brand-faint/80" : "hover:bg-slate-50/70"}>
                    <td className="table-cell">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{metrics.name}</span>
                        {key === models.best_regression_model ? (
                          <span className="rounded border border-brand/15 bg-white px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.05em] text-brand">
                            Selected
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="table-cell text-right font-mono font-semibold">{formatNumber(metrics.mae, 2)} d</td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.rmse, 2)}</td>
                    <td className="table-cell text-right font-mono">{formatNumber(metrics.r2, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-4 py-3 text-[9px] leading-relaxed text-muted sm:px-5">
            Split: {models.split.method} · test delay rate {formatPercent(models.split.test_delay_rate * 100)}
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-start justify-between border-b border-line px-4 py-4 sm:px-5">
            <div className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-md bg-slate-100 text-slate-600">
                <Database className="h-3.5 w-3.5" />
              </span>
              <div>
                <h2 className="text-[13px] font-semibold text-ink">Data quality audit</h2>
                <p className="mt-0.5 text-[10px] text-muted">Raw ingestion through cleaning</p>
              </div>
            </div>
            <span className="font-mono text-[8px] text-slate-400">EVALUATION REPORT</span>
          </div>

          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3 sm:p-5">
            <MetricTile label="Raw records" value={formatNumber(quality.rows_raw)} />
            <MetricTile label="Clean records" value={formatNumber(quality.rows_clean)} tone="brand" />
            <MetricTile label="Dropped" value={formatNumber(quality.rows_dropped)} />
            <MetricTile label="Duplicate rows" value={formatNumber(quality.duplicate_rows)} />
            <MetricTile label="Invalid records" value={formatNumber(invalidTotal)} tone="risk" />
            <MetricTile label="Missing cells" value={`${formatNumber(quality.missing_values.total_cells)} · ${formatPercent(quality.missing_values.missing_rate * 100)}`} />
          </div>

          <div className="px-4 pb-4 sm:px-5">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Missing values by field</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {missingColumns.map(([column, count]) => (
                <span key={column} className="rounded-md border border-line bg-slate-50 px-2 py-1 font-mono text-[9px] text-muted">
                  {column} <strong className="font-medium text-ink">{formatNumber(count)}</strong>
                </span>
              ))}
              {quality.duplicate_ids ? (
                <span className="rounded-md border border-line bg-slate-50 px-2 py-1 font-mono text-[9px] text-muted">
                  duplicate ids <strong className="font-medium text-ink">{formatNumber(quality.duplicate_ids)}</strong>
                </span>
              ) : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-3 text-[9px] text-muted">
              <span>Source: {models.dataset.source}</span>
              <span>Suppliers: {models.dataset.suppliers}</span>
              <span>Routes: {models.dataset.routes}</span>
              <span>Encoding: {models.training_config.target_encoding.split(";")[0]}</span>
            </div>
          </div>
        </section>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 font-mono text-[9px] text-slate-400">
        <span className="flex items-center gap-1.5"><RefreshCw className="h-3 w-3" /> {activeModel || "MODEL"}</span>
        <span>THRESHOLD {selectedPoint ? selectedPoint.threshold.toFixed(2) : threshold.toFixed(2)}</span>
        <span className="ml-auto">ARTIFACTS · EVALUATION_REPORT.JSON</span>
      </div>
    </div>
  );
}
