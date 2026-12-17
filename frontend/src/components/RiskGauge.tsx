import type { RiskTier } from "../types";

const tierColor: Record<RiskTier, string> = {
  Low: "#15803D",
  Medium: "#B45309",
  High: "#B91C1C",
};

export function RiskGauge({
  probability,
  tier,
}: {
  probability: number;
  tier: RiskTier;
}) {
  const percent = Math.max(0, Math.min(100, probability * 100));
  const displayPercent = percent.toFixed(1);
  const color = tierColor[tier];
  return (
    <div className="relative mx-auto w-full max-w-[280px]">
      <svg viewBox="0 0 240 140" className="w-full" role="img" aria-label={`Delay probability ${displayPercent} percent`}>
        <path
          d="M 24 120 A 96 96 0 0 1 216 120"
          fill="none"
          stroke="#EEF2F6"
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
        />
        <g opacity="0.9">
          <path
            d="M 24 120 A 96 96 0 0 1 216 120"
            fill="none"
            stroke="#BBE3C4"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray="35 100"
          />
          <path
            d="M 24 120 A 96 96 0 0 1 216 120"
            fill="none"
            stroke="#F0D2A6"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray="30 100"
            strokeDashoffset="-35"
          />
          <path
            d="M 24 120 A 96 96 0 0 1 216 120"
            fill="none"
            stroke="#EDC1C1"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray="35 100"
            strokeDashoffset="-65"
          />
        </g>
        <path
          d="M 24 120 A 96 96 0 0 1 216 120"
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${percent} 100`}
          style={{ transition: "stroke-dasharray 480ms ease-out, stroke 300ms ease-out" }}
        />
        <circle cx="24" cy="120" r="2.2" fill="#CBD5E1" />
        <circle cx="216" cy="120" r="2.2" fill="#CBD5E1" />
        <text x="120" y="82" textAnchor="middle" fill="#111827" fontSize="30" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
          {displayPercent}
          <tspan fontSize="15" dy="-10">%</tspan>
        </text>
        <text x="120" y="102" textAnchor="middle" fill="#4B5563" fontSize="9" fontWeight="500" letterSpacing="0.13em">
          DELAY PROBABILITY
        </text>
        <text x="24" y="137" textAnchor="middle" fill="#94A3B8" fontSize="8" fontFamily="IBM Plex Mono, monospace">0</text>
        <text x="216" y="137" textAnchor="middle" fill="#94A3B8" fontSize="8" fontFamily="IBM Plex Mono, monospace">100</text>
      </svg>
    </div>
  );
}
