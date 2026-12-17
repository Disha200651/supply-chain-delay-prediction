import type { RiskTier } from "../types";

const styles: Record<RiskTier, string> = {
  Low: "border-[#BBE3C4] bg-risk-lowSoft text-risk-low",
  Medium: "border-[#F2D3A2] bg-risk-mediumSoft text-risk-medium",
  High: "border-[#F1C0C0] bg-risk-highSoft text-risk-high",
};

const dots: Record<RiskTier, string> = {
  Low: "bg-risk-low",
  Medium: "bg-risk-medium",
  High: "bg-risk-high",
};

export function RiskBadge({
  tier,
  size = "default",
}: {
  tier: RiskTier;
  size?: "default" | "small";
}) {
  return (
    <span
      className={`chip ${styles[tier]} ${size === "small" ? "px-1.5 py-0.5 text-[9px]" : ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[tier]}`} />
      {tier}
    </span>
  );
}
