import React from "react";

export function EyeKeyholeIcon({
  width = 88,
  className = "",
}: {
  width?: number;
  className?: string;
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
        fill="#0A0A0C"
        stroke="#F2EDE3"
        strokeWidth="3"
      />
      <circle cx="60" cy="37" r="14" fill="#E31B2D" />
      <path d="M60 32 L54 49 H66 Z" fill="#0A0A0C" />
      <circle cx="60" cy="34" r="4" fill="#0A0A0C" />
    </svg>
  );
}

export function SandHourglassIcon({
  progress = 0.65,
  urgent = false,
  paused = false,
  width = 104,
  className = "",
}: {
  /** Remaining fraction from 0 (empty top) to 1 (full top). */
  progress?: number;
  urgent?: boolean;
  paused?: boolean;
  width?: number;
  className?: string;
}) {
  const pct = Math.max(0.02, Math.min(1, progress));
  const sandColor = urgent ? "#FF293D" : "#E31B2D";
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
      <rect x="14" y="8" width="84" height="7" fill="#F2EDE3" />
      <rect x="14" y="133" width="84" height="7" fill="#F2EDE3" />
      <path
        d="M24 15 L88 15 L59 71 L53 71 Z"
        stroke="#F2EDE3"
        strokeWidth="2.5"
        fill="rgba(255,255,255,0.03)"
      />
      <path
        d="M24 133 L88 133 L59 77 L53 77 Z"
        stroke="#F2EDE3"
        strokeWidth="2.5"
        fill="rgba(255,255,255,0.03)"
      />
      <path
        d={`M${topInset.toFixed(1)} ${topY.toFixed(1)} L${(112 - topInset).toFixed(1)} ${topY.toFixed(1)} L57 68 L55 68 Z`}
        fill={sandColor}
      />
      {!paused && pct > 0.03 && (
        <line
          className="ib-sand-stream"
          x1="56"
          y1="71"
          x2="56"
          y2="118"
          stroke={sandColor}
          strokeWidth="2.5"
          strokeDasharray="4 3"
        />
      )}
      <path
        d={`M30 131 L82 131 L56 ${(131 - bottomHeight).toFixed(1)} Z`}
        fill={sandColor}
      />
    </svg>
  );
}
