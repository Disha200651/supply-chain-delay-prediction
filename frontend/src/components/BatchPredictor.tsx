import { Download, FileSpreadsheet, LoaderCircle, UploadCloud, X } from "lucide-react";
import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ApiError, api } from "../api/client";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./Feedback";
import { RiskBadge } from "./RiskBadge";
import type { BatchResponse, BatchRow } from "../types";
import { formatCurrency, formatNumber, formatProbability } from "../utils/format";

function downloadBlob(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function riskBadgeTier(tier: string) {
  return tier as "Low" | "Medium" | "High";
}

export default function BatchPredictor() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<BatchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<"all" | "high">("all");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = (next: File | null) => {
    setResult(null);
    setError("");
    if (next && !next.name.toLowerCase().endsWith(".csv")) {
      setError("Select a .csv file.");
      setFile(null);
      return;
    }
    setFile(next);
  };

  const score = useCallback(async () => {
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      setResult(await api.batch(file));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Batch scoring failed.");
    } finally {
      setLoading(false);
    }
  }, [file]);

  const downloadSample = async () => {
    setError("");
    try {
      await api.sampleCsv();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sample download failed.");
    }
  };

  const exportScored = () => {
    if (!result) return;
    const headers = [
      "shipment_id",
      "supplier",
      "shipping_method",
      "route",
      "order_value",
      "promised_days",
      "estimated_days",
      "delay_probability",
      "risk_tier",
      "predicted_delayed",
      "reason_codes",
    ];
    const lines = result.rows.map((row: BatchRow) =>
      [
        row.shipment_id ?? "",
        row.supplier,
        row.shipping_method,
        row.route,
        row.order_value ?? "",
        row.promised_days,
        row.estimated_days,
        row.delay_probability,
        row.risk_tier,
        row.predicted_delayed ? "1" : "0",
        (row.reason_codes ?? []).join("; "),
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(","),
    );
    downloadBlob([headers.join(","), ...lines].join("\n"), "routepulse_scored_shipments.csv");
  };

  const visibleRows = (result?.rows ?? []).filter((row) =>
    filter === "high" ? row.risk_tier === "High" : true,
  );

  const summary = result?.summary;
  const totalRows = summary?.total_rows ?? result?.total ?? 0;
  const highRisk = summary?.high_risk_count ?? result?.high_risk ?? 0;
  const avgProb = summary?.avg_delay_probability ?? result?.avg_delay_probability ?? 0;
  const valueAtRisk = summary?.total_value_at_risk ?? result?.total_value_at_risk ?? 0;

  return (
    <div className="space-y-4">
      <section className="card p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-ink">Score a shipment batch</h2>
            <p className="mt-1 text-[10px] text-muted">CSV up to 500 rows · one model pass</p>
          </div>
          <button type="button" className="btn-secondary h-9" onClick={() => void downloadSample()}>
            <Download className="h-3.5 w-3.5" />
            Download sample CSV
          </button>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              setDragging(false);
              handleFile(event.dataTransfer.files?.[0] ?? null);
            }}
            className={`flex min-h-[190px] flex-col items-center justify-center rounded-xl border border-dashed px-5 py-7 text-center transition ${
              dragging ? "border-brand bg-brand-faint" : "border-slate-300 bg-slate-50/60"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(event: ChangeEvent<HTMLInputElement>) => handleFile(event.target.files?.[0] ?? null)}
            />
            <div className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-white text-brand shadow-sm">
              <UploadCloud className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <p className="mt-3 text-[12px] font-medium text-ink">{file ? file.name : "Drop a CSV file or browse"}</p>
            <p className="mt-1 text-[10px] text-muted">
              {file ? `${(file.size / 1024).toFixed(1)} KB ready` : "Required columns are listed beside"}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" className="btn-secondary h-8" onClick={() => inputRef.current?.click()}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Choose file
              </button>
              {file ? (
                <button type="button" className="btn-ghost h-8 px-2" onClick={() => handleFile(null)} aria-label="Remove file">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-white p-4">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Expected fields</p>
            <p className="mt-2 font-mono text-[9.5px] leading-[1.7] text-slate-500">
              supplier, shipping_method, route,
              <br />
              distance_km, order_quantity,
              <br />
              order_value, promised_days,
              <br />
              dispatch_month
            </p>
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">Output</p>
              <p className="mt-2 text-[10px] leading-relaxed text-muted">
                Delay probability, risk tier, estimated days, reason codes.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary mt-4 h-9 w-full"
              onClick={() => void score()}
              disabled={!file || loading}
            >
              {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              {loading ? "Scoring batch" : "Score batch"}
            </button>
          </div>
        </div>

        {error ? (
          <div className="mt-3 rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] text-risk-high">{error}</div>
        ) : null}
      </section>

      {result ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Total shipments</p>
              <p className="mt-1.5 font-mono text-[20px] font-semibold text-ink">{formatNumber(totalRows)}</p>
            </div>
            <div className="card p-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">High-risk flagged</p>
              <p className="mt-1.5 font-mono text-[20px] font-semibold text-risk-high">{formatNumber(highRisk)}</p>
            </div>
            <div className="card p-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Avg delay probability</p>
              <p className="mt-1.5 font-mono text-[20px] font-semibold text-ink">{formatProbability(avgProb)}</p>
            </div>
            <div className="card p-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">Order value at risk</p>
              <p className="mt-1.5 font-mono text-[20px] font-semibold text-risk-high">{formatCurrency(valueAtRisk)}</p>
            </div>
          </div>

          <section className="card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="text-[13px] font-semibold text-ink">Scored batch</h2>
                <p className="mt-1 text-[10px] text-muted">
                  {formatNumber(result.total)} scored · {formatNumber(result.high_risk)} high risk
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-line bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    className={`rounded-md px-2.5 py-1 text-[9.5px] font-medium ${filter === "all" ? "bg-brand text-white" : "text-muted"}`}
                  >
                    All rows
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter("high")}
                    className={`rounded-md px-2.5 py-1 text-[9.5px] font-medium ${filter === "high" ? "bg-brand text-white" : "text-muted"}`}
                  >
                    High risk only
                  </button>
                </div>
                <button type="button" className="btn-primary h-9" onClick={exportScored}>
                  <Download className="h-3.5 w-3.5" />
                  Export scored CSV
                </button>
              </div>
            </div>
            {result.errors.length ? (
              <div className="border-b border-[#F2D3A2] bg-[#FFF9ED] px-4 py-2.5 text-[10px] text-[#874D0A] sm:px-5">
                {result.errors.length} row{result.errors.length === 1 ? "" : "s"} skipped · {result.errors[0]}
              </div>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] border-collapse">
                <thead>
                  <tr className="table-head">
                    <th className="px-4 py-2.5 font-semibold">Row</th>
                    <th className="px-4 py-2.5 font-semibold">Shipment</th>
                    <th className="px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="px-4 py-2.5 font-semibold">Method</th>
                    <th className="px-4 py-2.5 font-semibold">Route</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Est. days</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Delay prob.</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Risk</th>
                    <th className="px-4 py-2.5 font-semibold">Primary risk drivers</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.slice(0, 50).map((row) => (
                    <tr key={`${row.row_number}-${row.shipment_id}`} className="hover:bg-slate-50/70">
                      <td className="table-cell font-mono text-[10px] text-muted">{row.row_number}</td>
                      <td className="table-cell font-mono text-[10px]">{row.shipment_id || "—"}</td>
                      <td className="table-cell max-w-[150px] truncate">{row.supplier}</td>
                      <td className="table-cell whitespace-nowrap">{row.shipping_method}</td>
                      <td className="table-cell max-w-[210px] truncate text-muted">{row.route}</td>
                      <td className="table-cell text-right font-mono text-[11px]">{row.estimated_days.toFixed(1)}</td>
                      <td className="table-cell text-right font-mono text-[11px] font-medium">{formatProbability(row.delay_probability)}</td>
                      <td className="table-cell text-right">
                        <RiskBadge tier={riskBadgeTier(row.risk_tier)} size="small" />
                      </td>
                      <td className="table-cell">
                        <div className="flex flex-wrap gap-1">
                          {(row.reason_codes ?? []).map((code) => (
                            <span
                              key={code}
                              className="rounded-md border border-line bg-slate-50 px-1.5 py-0.5 text-[8.5px] font-medium text-muted"
                            >
                              {code}
                            </span>
                          ))}
                          {!row.reason_codes?.length ? <span className="text-[9px] text-slate-400">—</span> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="card">
          <EmptyPanel message="No batch scored yet. Upload a CSV to preview row-level risk." />
        </section>
      )}
    </div>
  );
}
