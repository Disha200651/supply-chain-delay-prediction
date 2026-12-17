import type { LucideIcon } from "lucide-react";

type Accent = "brand" | "amber" | "crimson" | "slate";

const accents: Record<Accent, { icon: string; bar: string; value: string }> = {
  brand: { icon: "bg-brand-soft text-brand", bar: "bg-brand", value: "text-ink" },
  amber: { icon: "bg-warm-soft text-warm-deep", bar: "bg-warm", value: "text-ink" },
  crimson: { icon: "bg-risk-highSoft text-risk-high", bar: "bg-risk-high", value: "text-ink" },
  slate: { icon: "bg-slate-100 text-slate-600", bar: "bg-slate-500", value: "text-ink" },
};

export function KpiCard({
  label,
  value,
  meta,
  icon: Icon,
  accent = "brand",
}: {
  label: string;
  value: string;
  meta: string;
  icon: LucideIcon;
  accent?: Accent;
}) {
  const palette = accents[accent];
  return (
    <div className="card relative overflow-hidden p-4 sm:p-5">
      <div className={`absolute inset-x-0 top-0 h-[2px] ${palette.bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted">{label}</p>
          <p
            className={`mt-2.5 font-mono font-semibold tracking-[-0.03em] ${palette.value} ${
              value.length > 9 ? "text-[20px] leading-[1.15]" : "text-[27px] leading-none"
            }`}
          >
            {value}
          </p>
        </div>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${palette.icon}`}>
          <Icon className="h-4 w-4" strokeWidth={1.9} />
        </span>
      </div>
      <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] leading-normal text-muted">{meta}</p>
    </div>
  );
}
