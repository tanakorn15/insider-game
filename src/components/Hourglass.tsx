"use client";

import type { GameStatus } from "@/lib/types";

const RING_CIRCUMFERENCE = 2 * Math.PI * 82;

interface HourglassProps {
  status: GameStatus;
  remainingSec: number;
  phase1DurationSec: number;
  phase2DurationSec: number;
  canPassToVote?: boolean;
  onPassToVote?: () => void;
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
  canPassToVote = false,
  onPassToVote,
}: HourglassProps) {
  const isPhase1 = status === "phase1";
  const isPhase2 = status === "phase2";
  const isFlipped = !isPhase1;

  const total = isPhase1 ? phase1DurationSec : Math.max(1, phase2DurationSec);
  const ratioLeft = isPhase1 || isPhase2 ? Math.max(0, Math.min(1, remainingSec / total)) : 0;
  const isCritical = isPhase2 || (isPhase1 && ratioLeft <= 0.22);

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

  const dashOffset = RING_CIRCUMFERENCE * (1 - ratioLeft);
  const subLabel = isPhase1
    ? "ตามหาคำลับ"
    : isPhase2
    ? "จับผิด INSIDER!"
    : "ลงคะแนนตัดสิน";

  return (
    <div className="pm-item pm-hourglass">
      <div className="coaster-unit">
        <svg className="diegetic-ring-svg" viewBox="0 0 180 180" aria-hidden="true">
          <circle className="ring-track" cx="90" cy="90" r="82" />
          <circle
            className={`ring-progress ${isCritical ? "is-crimson" : ""}`}
            cx="90"
            cy="90"
            r="82"
            style={{
              strokeDasharray: RING_CIRCUMFERENCE,
              strokeDashoffset: dashOffset,
            }}
          />
        </svg>

        <div className="brass-coaster">
          <div className="coaster-inner-ring">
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

                <rect className="hg-cap" x="18" y="8" width="144" height="16" rx="3" />
                <rect className="hg-cap" x="18" y="256" width="144" height="16" rx="3" />
                <line className="hg-rod" x1="30" y1="24" x2="30" y2="256" strokeWidth="4" />
                <line className="hg-rod" x1="150" y1="24" x2="150" y2="256" strokeWidth="4" />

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
                  d="M 45 40 C 45 76, 62 102, 74 118"
                  fill="none"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>

      <div className="coaster-readout">
        <div className={`timer-digits mono ${isCritical ? "is-critical" : ""}`}>
          {formatMMSS(isPhase1 || isPhase2 ? remainingSec : 0)}
        </div>
        <div className="timer-phase-sub">{subLabel}</div>
        {isPhase2 && canPassToVote && onPassToVote && (
          <button type="button" className="pass-btn mono" onClick={onPassToVote}>
            Pass → โหวต
          </button>
        )}
      </div>
    </div>
  );
}
