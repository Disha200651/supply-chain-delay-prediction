import { AlertTriangle, Info } from "lucide-react";
import type { GuardrailWarning } from "../types";

export function GuardrailBadge({ warnings }: { warnings: GuardrailWarning[] }) {
  if (!warnings.length) return null;
  return (
    <div className="space-y-1.5">
      {warnings.map((warning) => (
        <div
          key={`${warning.field}-${warning.message}`}
          className="flex items-start gap-2 rounded-lg border border-[#F2D3A2] bg-[#FFF9ED] px-2.5 py-2 text-[11px] leading-snug text-[#874D0A]"
        >
          {warning.severity === "info" ? (
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{warning.message}</span>
        </div>
      ))}
    </div>
  );
}
