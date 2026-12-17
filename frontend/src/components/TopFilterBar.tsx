import { ChevronDown, Filter, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface FilterState {
  supplier: string;
  shipping_method: string;
  route: string;
}

interface FilterOptions {
  suppliers: string[];
  shipping_methods: string[];
  routes: string[];
}

function FilterSelect({
  label,
  value,
  placeholder,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: string[];
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative block">
      <span className="field-label">{label}</span>
      <button
        type="button"
        className={`field-select flex items-center justify-between gap-2 text-left ${
          open ? "border-brand/40 ring-2 ring-brand/10" : ""
        }`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={`block truncate ${value ? "text-ink" : "text-slate-500"}`}>
          {value || placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-30 mt-1 max-h-60 w-full min-w-[180px] overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-lg shadow-slate-900/5"
        >
          <button
            type="button"
            role="option"
            aria-selected={value === ""}
            className={`flex w-full items-center rounded-md px-2 py-1.5 text-left text-[11px] transition hover:bg-brand-faint ${
              value === "" ? "font-semibold text-brand" : "text-muted"
            }`}
            onClick={() => choose("")}
          >
            {placeholder}
          </button>
          {options.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={value === option}
              className={`flex w-full items-center rounded-md px-2 py-1.5 text-left text-[11px] transition hover:bg-brand-faint ${
                value === option ? "bg-brand-faint font-semibold text-brand" : "text-muted"
              }`}
              onClick={() => choose(option)}
            >
              <span className="truncate">{option}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TopFilterBar({
  filters,
  options,
  onChange,
  onReset,
  loading,
}: {
  filters: FilterState;
  options: FilterOptions;
  onChange: (next: FilterState) => void;
  onReset: () => void;
  loading?: boolean;
}) {
  const activeCount = Object.values(filters).filter(Boolean).length;
  return (
    <div className="card mb-5 px-4 py-3.5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
        <div className="flex h-10 shrink-0 items-center gap-2 pr-2 text-[11px] font-semibold text-muted">
          <Filter className="h-3.5 w-3.5 text-brand" />
          Filters
          {activeCount > 0 ? (
            <span className="grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 font-mono text-[9px] text-white">
              {activeCount}
            </span>
          ) : null}
        </div>
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3">
          <FilterSelect
            label="Supplier"
            value={filters.supplier}
            placeholder="All suppliers"
            options={options.suppliers}
            disabled={loading}
            onChange={(supplier) => onChange({ ...filters, supplier })}
          />
          <FilterSelect
            label="Shipping method"
            value={filters.shipping_method}
            placeholder="All methods"
            options={options.shipping_methods}
            disabled={loading}
            onChange={(shipping_method) => onChange({ ...filters, shipping_method })}
          />
          <FilterSelect
            label="Route"
            value={filters.route}
            placeholder="All routes"
            options={options.routes}
            disabled={loading}
            onChange={(route) => onChange({ ...filters, route })}
          />
        </div>
        <button
          type="button"
          className="btn-secondary h-10 shrink-0 self-end px-3"
          onClick={onReset}
          disabled={activeCount === 0 || loading}
          title="Reset filters"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>
    </div>
  );
}
