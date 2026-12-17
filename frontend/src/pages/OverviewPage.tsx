import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Clock3,
  Gauge,
  RefreshCw,
  Ship,
  Truck,
  Wand2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiError, api } from "../api/client";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../components/Feedback";
import { KpiCard } from "../components/KpiCard";
import { PageHeader } from "../components/PageHeader";
import { RiskBadge } from "../components/RiskBadge";
import { TopFilterBar } from "../components/TopFilterBar";
import type { HighRiskOrder, OverviewData } from "../types";
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatProbability,
  formatRange,
} from "../utils/format";

const initialFilters = { supplier: "", shipping_method: "", route: "" };

function OverviewTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string; dataKey?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip min-w-[150px]">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">{label}</p>
      {payload.map((item, index) => (
        <div key={`${item.dataKey}-${index}`} className="mt-1 flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
            {item.name}
          </span>
          <span className="font-mono text-[11px] font-medium text-ink">
            {item.dataKey === "delay_rate" ? `${item.value}%` : formatNumber(Number(item.value))}
          </span>
        </div>
      ))}
    </div>
  );
}

function SeverityTooltip({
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
    <div className="chart-tooltip min-w-[150px]">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">{label}</p>
      {payload.map((item, index) => (
        <div key={`${item.name}-${index}`} className="mt-1 flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
            {item.name}
          </span>
          <span className="font-mono text-[11px] font-medium text-ink">{formatNumber(Number(item.value))}</span>
        </div>
      ))}
    </div>
  );
}

export default function OverviewPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewData | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (nextFilters = filters, quiet = false) => {
      if (!quiet) setLoading(true);
      setRefreshing(true);
      setError("");
      try {
        const response = await api.overview(nextFilters);
        setData(response);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load operations data.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    void load(initialFilters);
    // Initial load only; filters are loaded explicitly below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilters = (next: typeof filters) => {
    setFilters(next);
    void load(next, true);
  };

  const handleReset = () => {
    setFilters(initialFilters);
    void load(initialFilters, true);
  };

  const openSimulation = (order: HighRiskOrder) => {
    navigate("/predict", {
      state: {
        shipment: {
          shipment_id: order.shipment_id,
          supplier: order.supplier,
          shipping_method: order.shipping_method,
          route: order.route,
          distance_km: order.distance_km,
          order_quantity: order.order_quantity,
          order_value: order.order_value,
          promised_days: order.promised_days,
          dispatch_month: order.dispatch_month,
          dispatch_day_of_week: order.dispatch_day_of_week,
          order_date: order.order_date,
          origin_region: order.origin_region,
          destination_region: order.destination_region,
        },
      },
    });
  };

  if (loading && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Operations Overview" meta="Loading active shipment data" />
        <LoadingPanel label="Loading shipment analytics" rows={5} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-shell">
        <PageHeader title="Operations Overview" />
        <ErrorPanel message={error} onRetry={() => void load(filters)} />
      </div>
    );
  }

  const overview = data!;
  const kpis = overview.kpis;
  const hasFilters = Boolean(filters.supplier || filters.shipping_method || filters.route);

  return (
    <div className="page-shell animate-fade-up">
      <PageHeader
        title="Operations Overview"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-risk-low" />
              Live model
            </span>
            <span className="text-slate-300">/</span>
            <span>{formatNumber(kpis.total_shipments)} active shipments</span>
            <span className="text-slate-300">/</span>
            <span>{formatRange(overview.dataset_meta.date_start, overview.dataset_meta.date_end)}</span>
            {hasFilters ? (
              <>
                <span className="text-slate-300">/</span>
                <span className="font-medium text-brand">Filtered view</span>
              </>
            ) : null}
          </>
        }
        actions={
          <button
            type="button"
            className="btn-secondary h-9"
            onClick={() => void load(filters, true)}
            disabled={refreshing}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <TopFilterBar
        filters={filters}
        options={overview.filter_options}
        onChange={handleFilters}
        onReset={handleReset}
        loading={refreshing}
      />

      {error ? (
        <div className="mb-4 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] text-risk-high">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Overall delay rate"
          value={formatPercent(kpis.delay_rate)}
          meta={`${formatNumber(kpis.total_shipments)} shipments in scope`}
          icon={Gauge}
          accent="brand"
        />
        <KpiCard
          label="High-risk orders"
          value={formatNumber(kpis.high_risk_orders)}
          meta={`${formatPercent(kpis.high_risk_rate ?? 0)} of active shipments`}
          icon={AlertTriangle}
          accent="crimson"
        />
        <KpiCard
          label="Delivery MAE"
          value={`${formatNumber(kpis.delivery_mae, 2)} d`}
          meta="Estimated vs actual delivery"
          icon={Clock3}
          accent="slate"
        />
        <KpiCard
          label="Top delayed mode"
          value={kpis.top_delayed_mode}
          meta={`${formatPercent(kpis.top_delayed_mode_rate)} delay rate`}
          icon={Ship}
          accent="amber"
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.22fr_1fr]">
        <section className="card min-w-0 p-4 sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Monthly shipment volume</h2>
              <p className="mt-1 text-[10px] text-muted">Volume vs actual delay rate</p>
            </div>
            <div className="flex items-center gap-3 pt-0.5 text-[9px] font-medium text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-brand" />
                Volume
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-[2px] w-3 rounded bg-warm" />
                Delay %
              </span>
            </div>
          </div>
          <div className="h-[276px] w-full">
            {overview.trend.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={overview.trend} margin={{ top: 8, right: 0, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 9, fill: "#6B7280" }}
                    tickLine={false}
                    axisLine={{ stroke: "#E2E8F0" }}
                    interval="preserveStartEnd"
                    minTickGap={28}
                  />
                  <YAxis
                    yAxisId="volume"
                    tick={{ fontSize: 9, fill: "#94A3B8" }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    unit="%"
                    domain={[0, "auto"]}
                    tick={{ fontSize: 9, fill: "#B45309" }}
                    tickLine={false}
                    axisLine={false}
                    width={36}
                  />
                  <Tooltip content={<OverviewTooltip />} cursor={{ fill: "rgba(15,118,110,0.04)" }} />
                  <Bar
                    yAxisId="volume"
                    dataKey="volume"
                    name="Volume"
                    fill="#0F766E"
                    fillOpacity={0.72}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                  />
                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="delay_rate"
                    name="Delay rate"
                    stroke="#D97706"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 3, fill: "#D97706", stroke: "#fff", strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <EmptyPanel message="No dated shipments in this view." />
            )}
          </div>
        </section>

        <section className="card min-w-0 p-4 sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">Delivery severity by mode</h2>
              <p className="mt-1 text-[10px] text-muted">On-time, minor and severe delays</p>
            </div>
            <Truck className="h-4 w-4 text-slate-300" />
          </div>
          <div className="h-[276px] w-full">
            {overview.shipping_breakdown.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={overview.shipping_breakdown}
                  layout="vertical"
                  margin={{ top: 2, right: 8, bottom: 0, left: 0 }}
                  barCategoryGap="26%"
                >
                  <CartesianGrid stroke="#EEF2F6" strokeDasharray="3 4" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 9, fill: "#94A3B8" }} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="method"
                    width={92}
                    tick={{ fontSize: 9.5, fill: "#4B5563" }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<SeverityTooltip />} cursor={{ fill: "rgba(15,118,110,0.04)" }} />
                  <Legend
                    iconType="circle"
                    iconSize={6}
                    wrapperStyle={{ fontSize: 9, paddingTop: 8 }}
                  />
                  <Bar dataKey="on_time" name="On-time" stackId="a" fill="#15803D" maxBarSize={22} />
                  <Bar dataKey="minor" name="Minor" stackId="a" fill="#B45309" maxBarSize={22} />
                  <Bar dataKey="severe" name="Severe" stackId="a" fill="#B91C1C" radius={[0, 3, 3, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyPanel message="No shipping method data in this view." />
            )}
          </div>
        </section>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-risk-highSoft text-risk-high">
              <Activity className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-[13px] font-semibold text-ink">High-risk shipments</h2>
              <p className="text-[10px] text-muted">Ranked by predicted delay probability</p>
            </div>
          </div>
          <span className="inline-flex w-fit items-center rounded-md border border-[#F1C0C0] bg-risk-highSoft px-2 py-1 font-mono text-[10px] font-medium text-risk-high">
            {formatNumber(kpis.high_risk_orders)} flagged
          </span>
        </div>

        {overview.high_risk_orders.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr className="table-head">
                  <th className="px-4 py-2.5 font-semibold">Shipment</th>
                  <th className="px-4 py-2.5 font-semibold">Supplier</th>
                  <th className="px-4 py-2.5 font-semibold">Method</th>
                  <th className="px-4 py-2.5 font-semibold">Route</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Order value</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Promised / Est.</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Risk</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {overview.high_risk_orders.map((order) => (
                  <tr key={order.shipment_id} className="group transition hover:bg-slate-50/70">
                    <td className="table-cell font-mono text-[10.5px] font-medium">{order.shipment_id}</td>
                    <td className="table-cell">
                      <span className="block max-w-[150px] truncate font-medium">{order.supplier}</span>
                      <span className="mt-0.5 block text-[10px] text-muted">{formatNumber(order.order_quantity)} units</span>
                    </td>
                    <td className="table-cell whitespace-nowrap">{order.shipping_method}</td>
                    <td className="table-cell">
                      <span className="block max-w-[210px] truncate text-muted">{order.route}</span>
                    </td>
                    <td className="table-cell whitespace-nowrap text-right font-mono text-[11px]">
                      {formatCurrency(order.order_value)}
                    </td>
                    <td className="table-cell whitespace-nowrap text-right font-mono text-[11px]">
                      <span className="text-muted">{order.promised_days} d</span>
                      <span className="mx-1.5 text-slate-300">/</span>
                      <span className="font-semibold text-risk-high">{order.estimated_days} d</span>
                    </td>
                    <td className="table-cell text-right">
                      <div className="flex items-center justify-end gap-2">
                        <span className="font-mono text-[11px] font-medium">{formatProbability(order.delay_probability)}</span>
                        <RiskBadge tier={order.risk_tier} size="small" />
                      </div>
                    </td>
                    <td className="table-cell text-right">
                      <button
                        type="button"
                        onClick={() => openSimulation(order)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-white px-2 text-[10px] font-semibold text-muted transition hover:border-brand/30 hover:bg-brand-faint hover:text-brand"
                      >
                        <Wand2 className="h-3 w-3" />
                        Simulate fix
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyPanel message="No high-risk shipments in the current view." />
        )}
      </section>
    </div>
  );
}
