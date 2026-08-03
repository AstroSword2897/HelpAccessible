import { LEVEL_TO_RANK, type ComplexityLevel } from "@shared/learn-and-play";

const COLORS: Record<ComplexityLevel, string> = {
  1: "#94a3b8",
  2: "#22c55e",
  3: "#38bdf8",
  4: "#a78bfa",
  5: "#fbbf24",
};

interface RankBadgeProps {
  level: ComplexityLevel;
  size?: number;
}

export function RankBadge({ level, size = 64 }: RankBadgeProps) {
  const label = LEVEL_TO_RANK[level];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`Rank ${label}, level ${level}`}
    >
      <circle cx="32" cy="32" r="28" fill={COLORS[level]} stroke="#0f172a" strokeWidth="4" />
      <text x="32" y="28" textAnchor="middle" fontSize="12" fill="#0f172a" fontWeight="700">
        L{level}
      </text>
      <text x="32" y="44" textAnchor="middle" fontSize="8" fill="#0f172a">
        {label}
      </text>
    </svg>
  );
}
