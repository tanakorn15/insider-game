import React from "react";

export function EyeKeyholeIcon({
  width = 88,
  className = "",
  outerColor = "#F5F0E6",
  strokeColor = "#1C1917",
  accentColor = "#D93829",
  pupilColor = "#1C1917",
}: {
  width?: number;
  className?: string;
  outerColor?: string;
  strokeColor?: string;
  accentColor?: string;
  pupilColor?: string;
}) {
  const height = Math.round(width * 0.62);
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 120 74"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 37 Q60 0 112 37 Q60 74 8 37 Z"
        fill={outerColor}
        stroke={strokeColor}
        strokeWidth="4"
      />
      <circle cx="60" cy="37" r="14" fill={accentColor} />
      <path d="M60 32 L54 49 H66 Z" fill={pupilColor} />
      <circle cx="60" cy="34" r="4" fill={pupilColor} />
    </svg>
  );
}

export function SandHourglassIcon({
  progress = 0.65,
  urgent = false,
  paused = false,
  width = 104,
  className = "",
  frameColor = "#F5F0E6",
  sandColor,
}: {
  /** Remaining fraction from 0 (empty top) to 1 (full top). */
  progress?: number;
  urgent?: boolean;
  paused?: boolean;
  width?: number;
  className?: string;
  frameColor?: string;
  sandColor?: string;
}) {
  const pct = Math.max(0.02, Math.min(1, progress));
  const resolvedSand = sandColor ?? (urgent ? "#E04A3B" : "#D93829");
  const topY = 22 + (1 - pct) * 40;
  const topInset = 29 + (1 - pct) * 18;
  const bottomHeight = (1 - pct) * 52;
  const height = Math.round(width * 1.32);

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 112 148"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="14" y="8" width="84" height="7" fill={frameColor} />
      <rect x="14" y="133" width="84" height="7" fill={frameColor} />
      <path
        d="M24 15 L88 15 L59 71 L53 71 Z"
        stroke={frameColor}
        strokeWidth="2.5"
        fill="rgba(245,240,230,0.03)"
      />
      <path
        d="M24 133 L88 133 L59 77 L53 77 Z"
        stroke={frameColor}
        strokeWidth="2.5"
        fill="rgba(245,240,230,0.03)"
      />
      <path
        d={`M${topInset.toFixed(1)} ${topY.toFixed(1)} L${(112 - topInset).toFixed(1)} ${topY.toFixed(1)} L57 68 L55 68 Z`}
        fill={resolvedSand}
      />
      {!paused && pct > 0.03 && (
        <line
          className="ib-sand-stream"
          x1="56"
          y1="71"
          x2="56"
          y2="118"
          stroke={resolvedSand}
          strokeWidth="2.5"
          strokeDasharray="4 3"
        />
      )}
      <path
        d={`M30 131 L82 131 L56 ${(131 - bottomHeight).toFixed(1)} Z`}
        fill={resolvedSand}
      />
    </svg>
  );
}
