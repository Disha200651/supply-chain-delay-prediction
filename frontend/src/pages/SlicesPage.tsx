import { Boxes, ChevronDown, RefreshCw, Route as RouteIcon, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
import { PageHeader } from "../components/PageHeader";
import type { SliceData, SliceMetric } from "../types";
import { formatDateTime, formatNumber, formatPercent, truncate } from "../utils/format";

function sliceLabel(value: string): string {
  if (!value.includes("→")) return value;
  return value
    .split("→")
    .map((part) => part.trim().split(",")[0])
    .join(" → ");
}

function SliceTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SliceMetric & { chartLabel?: string } }>;
  metric: "f1" | "mae";
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="chart-tooltip min-w-[170px]">
      <p className="text-[10px] font-semibold text-ink">{item.slice}</p>
      <div className="mt-1.5 space-y-1 text-[10.5px]">
        <p className="flex justify-between gap-4"><span className="text-muted">Samples</span><span className="font-mono font-medium">{formatNumber(item.sample_count)}</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">F1 score</span><span className="font-mono font-medium">{formatNumber(item.f1_score, 3)}</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">MAE</span><span className="font-mono font-medium">{formatNumber(item.mae, 2)} d</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Status</span><span className="font-medium">{item.status}</span></p>
        <p className="pt-1 text-[9px] text-slate-400">{metric === "f1" ? "Classification quality" : "Days of absolute error"}</p>
      </div>
    </div>
  );
}

function StatusBadge({ row }: { row: SliceMetric }) {
  if (row.low_sample && row.high_false_negative) {
    return (
      <span className="chip border-slate-200 bg-slate-100 text-slate-600">
        <ShieldAlert className="h-2.5 w-2.5" />
        Low n / high FN
      </span>
    );
  }
  if (row.high_false_negative) {
    return (
      <span className="chip border-[#F1C0C0] bg-risk-highSoft text-risk-high">
        <ShieldAlert className="h-2.5 w-2.5" />
        High FN
      </span>
    );
  }
  if (row.low_sample) {
    return (
      <span className="chip border-slate-200 bg-slate-100 text-slate-600">
        <ShieldAlert className="h-2.5 w-2.5" />
        Low sample
      </span>
    );
  }
  return (
    <span className="chip border-[#BBE3C4] bg-risk-lowSoft text-risk-low">
      <span className="h-1 w-1 rounded-full bg-risk-low" />
      Healthy
    </span>
  );
}

export default function SlicesPage() {
  const [groupBy, setGroupBy] = useState<"supplier" | "route">("supplier");
  const [selectedModel, setSelectedModel] = useState("");
  const [data, setData] = useState<SliceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (group: "supplier" | "route", model?: string) => {
    setLoading(true);
    setError("");
    try {
      const response = await api.slices(group, model);
      setData(response);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load slice analysis.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(groupBy, selectedModel || undefined);
  }, [groupBy, selectedModel, load]);

  if (loading && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Supplier & Route Slice Performance" meta="Loading slice audit" />
        <LoadingPanel label="Loading slice diagnostics" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Supplier & Route Slice Performance" />
        <ErrorPanel message={error} onRetry={() => void load(groupBy, selectedModel || undefined)} />
      </div>
    );
  }

  const slices = data!;
  const currentModel = selectedModel || slices.model;
  const f1Rows = [...slices.slices]
    .sort((a, b) => b.f1_score - a.f1_score)
    .map((row) => ({ ...row, chartLabel: sliceLabel(row.slice) }));
  const maeRows = [...slices.slices]
    .sort((a, b) => a.mae - b.mae)
    .map((row) => ({ ...row, chartLabel: sliceLabel(row.slice) }));
  const chartHeight = Math.max(320, slices.slices.length * 34);
  const flagged = slices.slices.filter((row) => row.low_sample || row.high_false_negative).length;

  return (
    <div className="page-shell animate-fade-up">
      <PageHeader
        title="Supplier & Route Slice Performance"
        meta={
          <>
            <span>{slices.model_name}</span>
            <span className="text-slate-300">/</span>
            <span>{slices.slices.length} {groupBy === "supplier" ? "supplier" : "route"} slices</span>
            <span className="text-slate-300">/</span>
            <span>{flagged} flagged</span>
            <span className="text-slate-300">/</span>
            <span>Evaluated {formatDateTime(slices.generated_at)}</span>
          </>
        }
        actions={
          <button type="button" className="btn-secondary h-9" onClick={() => void load(groupBy, currentModel)} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <div className="card mb-4 flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <span className="mr-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Group by</span>
          <div className="flex rounded-lg border border-line bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setGroupBy("supplier")}
              className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[10px] font-semibold transition ${
                groupBy === "supplier" ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              <Boxes className="h-3 w-3" />
              Supplier
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("route")}
              className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[10px] font-semibold transition ${
                groupBy === "route" ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              <RouteIcon className="h-3 w-3" />
              Route
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Active model</span>
            <div className="relative">
              <select
                className="h-8 min-w-[170px] appearance-none rounded-lg border border-line bg-white pl-2.5 pr-8 text-[10.5px] font-semibold text-ink outline-none focus:border-brand"
                value={currentModel}
                onChange={(event) => setSelectedModel(event.target.value)}
              >
                {slices.models.map((model) => (
                  <option key={model.key} value={model.key}>
                    {model.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3 w-3 text-slate-400" />
            </div>
          </div>
          <div className="hidden h-5 w-px bg-line sm:block" />
          <div className="flex items-center gap-4 font-mono text-[9px] text-muted">
            <span>Global F1 <strong className="text-ink">{formatNumber(slices.reference.f1_score, 3)}</strong></span>
            <span>Global MAE <strong className="text-ink">{formatNumber(slices.reference.mae, 2)} d</strong></span>
          </div>
        </div>
      </div>

      {error ? (
        <div className="mb-4 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] text-risk-high">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-start justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">F1 score by {groupBy}</h2>
              <p className="mt-1 text-[10px] text-muted">Descending · dashed line is global F1</p>
            </div>
            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">F1</span>
          </div>
          <div style={{ height: chartHeight }} className="w-full">
            {f1Rows.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={f1Rows} layout="vertical" margin={{ top: 2, right: 24, bottom: 2, left: 0 }}>
                  <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" horizontal={false} />
                  <XAxis type="number" domain={[0, 1]} tick={{ fontSize: 9, fill: "#94A3B8" }} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="chartLabel"
                    width={150}
                    tick={{ fontSize: 9, fill: "#4B5563" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: string) => truncate(value, 22)}
                  />
                  <Tooltip content={<SliceTooltip metric="f1" />} cursor={{ fill: "rgba(15,118,110,0.04)" }} />
                  <ReferenceLine
                    x={slices.reference.f1_score}
                    stroke="#B45309"
                    strokeDasharray="5 4"
                    label={{ value: "Global", position: "insideTopRight", fontSize: 8, fill: "#B45309" }}
                  />
                  <Bar dataKey="f1_score" name="F1 score" barSize={14} radius={[0, 2, 2, 0]}>
                    {f1Rows.map((row) => (
                      <Cell key={row.slice} fill={row.low_sample ? "#94A3B8" : "#0F766E"} fillOpacity={row.low_sample ? 0.65 : 0.9} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyPanel message="No slices in this group." />
            )}
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-start justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Delivery MAE by {groupBy}</h2>
              <p className="mt-1 text-[10px] text-muted">Lowest error first · dashed line is global MAE</p>
            </div>
            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">MAE</span>
          </div>
          <div style={{ height: chartHeight }} className="w-full">
            {maeRows.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={maeRows} layout="vertical" margin={{ top: 2, right: 24, bottom: 2, left: 0 }}>
                  <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" horizontal={false} />
                  <XAxis type="number" unit=" d" tick={{ fontSize: 9, fill: "#94A3B8" }} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="chartLabel"
                    width={150}
                    tick={{ fontSize: 9, fill: "#4B5563" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: string) => truncate(value, 22)}
                  />
                  <Tooltip content={<SliceTooltip metric="mae" />} cursor={{ fill: "rgba(217,119,6,0.04)" }} />
                  <ReferenceLine
                    x={slices.reference.mae}
                    stroke="#475569"
                    strokeDasharray="5 4"
                    label={{ value: "Global", position: "insideTopRight", fontSize: 8, fill: "#475569" }}
                  />
                  <Bar dataKey="mae" name="MAE" barSize={14} radius={[0, 2, 2, 0]}>
                    {maeRows.map((row) => (
                      <Cell key={row.slice} fill={row.low_sample ? "#94A3B8" : "#D97706"} fillOpacity={row.low_sample ? 0.65 : 0.88} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyPanel message="No slices in this group." />
            )}
          </div>
        </section>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-[13px] font-semibold text-ink">Slice audit</h2>
            <p className="mt-1 text-[10px] text-muted">Test split · operators can inspect precision and false-negative exposure</p>
          </div>
          <div className="flex items-center gap-2 text-[8px] text-muted">
            <span className="inline-flex h-2 w-2 rounded-full bg-[#94A3B8]" />
            Low sample &lt; 25 rows
            <span className="ml-2 inline-flex h-2 w-2 rounded-full bg-risk-highSoft ring-1 ring-[#F1C0C0]" />
            FN rate &gt; 35%
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] border-collapse">
            <thead>
              <tr className="table-head">
                <th className="px-4 py-2.5 font-semibold">{groupBy === "supplier" ? "Supplier" : "Route"}</th>
                <th className="px-4 py-2.5 text-right font-semibold">Samples</th>
                <th className="px-4 py-2.5 text-right font-semibold">Delay rate</th>
                <th className="px-4 py-2.5 text-right font-semibold">Precision</th>
                <th className="px-4 py-2.5 text-right font-semibold">Recall</th>
                <th className="px-4 py-2.5 text-right font-semibold">F1 score</th>
                <th className="px-4 py-2.5 text-right font-semibold">MAE</th>
                <th className="px-4 py-2.5 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {slices.slices.map((row) => (
                <tr key={row.slice} className="transition hover:bg-slate-50/70">
                  <td className="table-cell max-w-[280px]">
                    <span className="block truncate font-medium">{row.slice}</span>
                  </td>
                  <td className="table-cell text-right font-mono">{formatNumber(row.sample_count)}</td>
                  <td className="table-cell text-right font-mono">{formatPercent(row.actual_delay_rate * 100)}</td>
                  <td className="table-cell text-right font-mono">{formatNumber(row.precision, 3)}</td>
                  <td className="table-cell text-right font-mono">{formatNumber(row.recall, 3)}</td>
                  <td className="table-cell text-right font-mono font-medium">{formatNumber(row.f1_score, 3)}</td>
                  <td className="table-cell text-right font-mono">{formatNumber(row.mae, 2)} d</td>
                  <td className="table-cell text-right"><StatusBadge row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
