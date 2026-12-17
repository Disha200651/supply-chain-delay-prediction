import { AlertCircle, Inbox, LoaderCircle, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function LoadingPanel({ label = "Loading", rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div className="card flex min-h-[220px] flex-col items-center justify-center gap-3 p-8">
      <LoaderCircle className="h-5 w-5 animate-spin text-brand" />
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <div className="mt-2 w-full max-w-sm space-y-2">
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="h-2.5 animate-pulse rounded bg-slate-100"
            style={{ width: `${92 - index * 11}%` }}
          />
        ))}
      </div>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex min-h-[220px] flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-risk-highSoft text-risk-high">
        <AlertCircle className="h-5 w-5" />
      </span>
      <div>
        <p className="text-[13px] font-semibold text-ink">Unable to load this view</p>
        <p className="mt-1 text-[12px] text-muted">{message}</p>
      </div>
      {onRetry ? (
        <button type="button" className="btn-secondary mt-1 h-9" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyPanel({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 p-8 text-center">
      <Inbox className="h-5 w-5 text-slate-400" />
      <p className="text-[12px] text-muted">{message}</p>
      {children}
    </div>
  );
}
