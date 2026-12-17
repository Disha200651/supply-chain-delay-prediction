import { CircleDot, RefreshCw, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { ApiError, api } from "../api/client";
import { ErrorPanel, LoadingPanel } from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import type { DriverData } from "../types";
import { formatNumber, formatPercent } from "../utils/format";

function ImportanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label: string; importance: number; feature: string } }>;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="chart-tooltip min-w-[150px]">
      <p className="text-[10px] font-semibold text-ink">{item.label}</p>
      <p className="mt-1 font-mono text-[11px] text-brand">{formatPercent(item.importance, 2)} importance</p>
      <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-slate-400">{item.feature}</p>
    </div>
  );
}

function DistanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    payload?: { distance_km: number; actual_days: number; promised_days: number; shipping_method: string };
  }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div className="chart-tooltip min-w-[155px]">
      <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-400">Shipment</p>
      <div className="mt-1.5 space-y-1 text-[10.5px]">
        <p className="flex justify-between gap-4"><span className="text-muted">Distance</span><span className="font-mono font-medium">{formatNumber(point.distance_km)} km</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Actual</span><span className="font-mono font-medium">{point.actual_days} d</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Promised</span><span className="font-mono font-medium">{point.promised_days} d</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Mode</span><span className="font-medium">{point.shipping_method}</span></p>
      </div>
    </div>
  );
}

function SupplierTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    payload?: {
      supplier: string;
      shipments: number;
      delay_rate: number;
      avg_distance: number;
      avg_actual_days: number;
    };
  }>;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="chart-tooltip min-w-[180px]">
      <p className="text-[10px] font-semibold text-ink">{item.supplier}</p>
      <div className="mt-1.5 space-y-1 text-[10.5px]">
        <p className="flex justify-between gap-4"><span className="text-muted">Shipments</span><span className="font-mono font-medium">{formatNumber(item.shipments)}</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Delay rate</span><span className="font-mono font-medium">{formatPercent(item.delay_rate)}</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Avg distance</span><span className="font-mono font-medium">{formatNumber(item.avg_distance)} km</span></p>
        <p className="flex justify-between gap-4"><span className="text-muted">Actual days</span><span className="font-mono font-medium">{item.avg_actual_days.toFixed(1)} d</span></p>
      </div>
    </div>
  );
}

export default function DriversPage() {
  const [data, setData] = useState<DriverData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api.drivers());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load driver analytics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Delay Drivers & Patterns" meta="Loading model attribution" />
        <LoadingPanel label="Loading delay drivers" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Delay Drivers & Patterns" />
        <ErrorPanel message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const drivers = data!;
  // Ascending order: the vertical chart draws the first row at the bottom,
  // so the strongest signal renders at the top.
  const importance = [...drivers.feature_importance]
    .sort((a, b) => a.importance - b.importance)
    .slice(-10);
  const topDriver = drivers.feature_importance[0];
  const highestSupplier = [...drivers.supplier_reliability].sort((a, b) => b.delay_rate - a.delay_rate)[0];

  return (
    <div className="page-shell animate-fade-up">
      <PageHeader
        title="Delay Drivers & Patterns"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" />
              {drivers.best_model_name}
            </span>
            <span className="text-slate-300">/</span>
            <span>Network delay rate {formatPercent(drivers.global_delay_rate)}</span>
            <span className="text-slate-300">/</span>
            <span>{formatNumber(drivers.scatter.on_time.length + drivers.scatter.delayed.length)} sampled shipments</span>
          </>
        }
        actions={
          <button type="button" className="btn-secondary h-9" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {error ? (
        <div className="mb-4 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] text-risk-high">
          {error}
        </div>
      ) : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-3 p-3.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand">
            <TrendingUp className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-muted">Top signal</p>
            <p className="mt-0.5 text-[12px] font-semibold text-ink">{topDriver?.label ?? "—"}</p>
          </div>
          <span className="ml-auto font-mono text-[12px] font-medium text-brand">{topDriver ? formatPercent(topDriver.importance, 1) : "—"}</span>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-warm-soft text-warm-deep">
            <CircleDot className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-muted">Highest supplier risk</p>
            <p className="mt-0.5 max-w-[140px] truncate text-[12px] font-semibold text-ink">{highestSupplier?.supplier ?? "—"}</p>
          </div>
          <span className="ml-auto font-mono text-[12px] font-medium text-risk-high">{highestSupplier ? formatPercent(highestSupplier.delay_rate) : "—"}</span>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-600">
            <CircleDot className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-muted">Suppliers monitored</p>
            <p className="mt-0.5 text-[12px] font-semibold text-ink">{drivers.supplier_reliability.length} active suppliers</p>
          </div>
          <span className="ml-auto font-mono text-[12px] font-medium text-slate-600">
            {formatNumber(drivers.total_shipments)}
          </span>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.92fr_1.08fr]">
        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-start justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Global feature importance</h2>
              <p className="mt-1 text-[10px] text-muted">Model attribution, top 10</p>
            </div>
            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">GLOBAL</span>
          </div>
          <div className="h-[390px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={importance} layout="vertical" margin={{ top: 4, right: 24, bottom: 0, left: 4 }}>
                <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" horizontal={false} />
                <XAxis
                  type="number"
                  unit="%"
                  tick={{ fontSize: 9, fill: "#94A3B8" }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={118}
                  tick={{ fontSize: 10, fill: "#4B5563" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ImportanceTooltip />} cursor={{ fill: "rgba(15,118,110,0.04)" }} />
                <Bar dataKey="importance" barSize={15} radius={[0, 2, 2, 0]}>
                  {importance.map((item, index) => (
                    <Cell key={item.feature} fill={index === importance.length - 1 ? "#0F766E" : "#83BDB6"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Distance vs actual delivery days</h2>
              <p className="mt-1 text-[10px] text-muted">Sampled shipments, colored by outcome</p>
            </div>
            <div className="flex items-center gap-3 pt-0.5 text-[9px] font-medium text-muted">
              <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-risk-low" />On time</span>
              <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-risk-high" />Delayed</span>
            </div>
          </div>
          <div className="h-[390px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 10, bottom: 18, left: -8 }}>
                <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" />
                <XAxis
                  type="number"
                  dataKey="distance_km"
                  name="Distance"
                  unit=" km"
                  domain={[0, "auto"]}
                  tick={{ fontSize: 9, fill: "#94A3B8" }}
                  tickLine={false}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickFormatter={(value: number) => `${Math.round(value / 1000)}k`}
                />
                <YAxis
                  type="number"
                  dataKey="actual_days"
                  name="Actual days"
                  domain={[0, "auto"]}
                  tick={{ fontSize: 9, fill: "#94A3B8" }}
                  tickLine={false}
                  axisLine={false}
                />
                <ZAxis range={[18, 18]} />
                <Tooltip content={<DistanceTooltip />} cursor={{ strokeDasharray: "3 3", stroke: "#CBD5E1" }} />
                <Scatter data={drivers.scatter.on_time} name="On time" fill="#15803D" fillOpacity={0.42} />
                <Scatter data={drivers.scatter.delayed} name="Delayed" fill="#B91C1C" fillOpacity={0.5} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="card mt-4 p-4 sm:p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-ink">Supplier reliability</h2>
            <p className="mt-1 text-[10px] text-muted">
              Shipment volume vs delay rate · bubble size = average lane distance
            </p>
          </div>
          <div className="flex items-center gap-3 text-[9px] font-medium text-muted">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border border-brand bg-brand/20" />Supplier</span>
            <span className="flex items-center gap-1.5"><span className="h-px w-4 border-t border-dashed border-warm" />Network rate</span>
          </div>
        </div>
        <div className="h-[360px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 16, right: 30, bottom: 16, left: 0 }}>
              <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" />
              <XAxis
                type="number"
                dataKey="shipments"
                name="Shipments"
                tick={{ fontSize: 9, fill: "#94A3B8" }}
                tickLine={false}
                axisLine={{ stroke: "#E2E8F0" }}
              />
              <YAxis
                type="number"
                dataKey="delay_rate"
                name="Delay rate"
                unit="%"
                domain={[0, "auto"]}
                tick={{ fontSize: 9, fill: "#94A3B8" }}
                tickLine={false}
                axisLine={false}
              />
              <ZAxis type="number" dataKey="avg_distance" range={[70, 430]} />
              <Tooltip content={<SupplierTooltip />} cursor={{ strokeDasharray: "3 3", stroke: "#CBD5E1" }} />
              <ReferenceLine
                y={drivers.global_delay_rate}
                stroke="#D97706"
                strokeDasharray="5 4"
                label={{
                  value: `Network ${formatPercent(drivers.global_delay_rate)}`,
                  position: "insideTopRight",
                  fontSize: 9,
                  fill: "#B45309",
                }}
              />
              <Scatter data={drivers.supplier_reliability} name="Suppliers" fill="#0F766E" fillOpacity={0.58} stroke="#0F766E" strokeWidth={1}>
                {drivers.supplier_reliability.map((supplier) => (
                  <Cell
                    key={supplier.supplier}
                    fill={supplier.delay_rate >= 25 ? "#D97706" : "#0F766E"}
                    fillOpacity={0.5}
                  />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
