"use client";

import type { GameStatus } from "@/lib/types";

interface HourglassProps {
  status: GameStatus;
  remainingSec: number;
  phase1DurationSec: number;
  phase2DurationSec: number;
}

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function Hourglass({
  status,
  remainingSec,
  phase1DurationSec,
  phase2DurationSec,
}: HourglassProps) {
  const isPhase1 = status === "phase1";
  const isPhase2 = status === "phase2";
  const isFlipped = !isPhase1;

  const isUrgent = (isPhase1 || isPhase2) && remainingSec <= 15;
  const isWarning =
    (isPhase1 && !isUrgent && remainingSec <= 45) ||
    (isPhase2 && !isUrgent && remainingSec <= 25);
  const isCritical = isUrgent || isPhase2;

  let topY = 24;
  let topH = 116;
  let botY = 256;
  let botH = 0;
  let streamY1 = 140;
  let streamY2 = 254;
  let streamVisible = false;

  if (isPhase1) {
    const ratio = Math.max(0, Math.min(1, remainingSec / phase1DurationSec));
    topH = 116 * ratio;
    topY = 140 - topH;
    botH = 114 * (1 - ratio);
    botY = 256 - botH;
    streamVisible = remainingSec > 0;
  } else {
    const maxScale = Math.min(1, phase2DurationSec / phase1DurationSec);
    const remRatio =
      phase2DurationSec > 0
        ? Math.max(0, Math.min(1, (isPhase2 ? remainingSec : 0) / phase2DurationSec))
        : 0;
    const usedRatio = 1 - remRatio;

    botY = 142;
    botH = 114 * maxScale * remRatio;
    topY = 24;
    topH = 116 * maxScale * usedRatio;
    streamY1 = 138;
    streamY2 = 26;
    streamVisible = isPhase2 && remainingSec > 0;
  }

  const caption = isPhase1
    ? "เวลาตามหาคำลับ (Discord Voice)"
    : isPhase2
    ? "เวลาจับผิดใน Discord (เท่าเวลาที่ใช้ไป)"
    : "หมดเวลา — เข้าสู่ขั้นตอนตัดสิน";

  return (
    <div className="sand-bar">
      <div className="hourglass-mini-wrap">
        <div
          className={`hourglass-vessel ${isFlipped ? "is-flipped" : ""} ${
            isCritical ? "is-critical" : ""
          }`}
        >
          <svg viewBox="0 0 180 280" className="hourglass-svg" aria-hidden="true">
            <defs>
              <clipPath id="hgTopClip">
                <path d="M 32 24 C 32 95, 76 122, 86 138 L 94 138 C 104 122, 148 95, 148 24 Z" />
              </clipPath>
              <clipPath id="hgBotClip">
                <path d="M 86 142 C 76 158, 32 185, 32 256 L 148 256 C 148 185, 104 158, 94 142 Z" />
              </clipPath>
            </defs>

            <rect className="hg-cap" x="20" y="10" width="140" height="14" rx="2" />
            <rect className="hg-cap" x="20" y="256" width="140" height="14" rx="2" />
            <line className="hg-rod" x1="30" y1="24" x2="30" y2="256" strokeWidth="3" />
            <line className="hg-rod" x1="150" y1="24" x2="150" y2="256" strokeWidth="3" />

            <path
              className="hg-glass"
              d="M 32 24 C 32 95, 76 122, 86 138 L 94 138 C 104 122, 148 95, 148 24 Z"
            />
            <path
              className="hg-glass"
              d="M 86 142 C 76 158, 32 185, 32 256 L 148 256 C 148 185, 104 158, 94 142 Z"
            />

            <g clipPath="url(#hgTopClip)">
              <rect className="hg-sand" x="24" y={topY} width="132" height={topH} />
            </g>

            <line
              className="hg-stream"
              x1="90"
              y1={streamY1}
              x2="90"
              y2={streamY2}
              strokeWidth="3"
              strokeDasharray="4 3"
              style={{ opacity: streamVisible ? 1 : 0 }}
            />

            <g clipPath="url(#hgBotClip)">
              <rect className="hg-sand" x="24" y={botY} width="132" height={botH} />
            </g>

            <path
              className="hg-outline"
              d="M 32 24 C 32 95, 76 122, 86 138 L 94 138 C 104 122, 148 95, 148 24 Z"
              fill="none"
              strokeWidth="2.4"
            />
            <path
              className="hg-outline"
              d="M 86 142 C 76 158, 32 185, 32 256 L 148 256 C 148 185, 104 158, 94 142 Z"
              fill="none"
              strokeWidth="2.4"
            />
            <path
              className="hg-glint"
              d="M 44 38 C 44 74, 62 100, 74 118"
              fill="none"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>

      <div className="sand-readout">
        <div
          className={`timer-digits mono ${isWarning ? "is-warning" : ""} ${
            isUrgent ? "is-urgent" : ""
          }`}
        >
          {formatMMSS(isPhase1 || isPhase2 ? remainingSec : 0)}
        </div>
        <div className="timer-sub">{caption}</div>
        {!isPhase1 && phase2DurationSec > 0 && (
          <div className="timer-flip-note mono">
            ↻ พลิกนาฬิกา (ใช้เวลาไป {formatMMSS(phase2DurationSec)})
          </div>
        )}
      </div>
    </div>
  );
}
