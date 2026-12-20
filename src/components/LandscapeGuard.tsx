"use client";

import { useState } from "react";

export function LandscapeGuard() {
  const [dismissed, setDismissed] = useState(false);

  return (
    <div
      className={`landscape-guard fixed inset-0 z-[95] bg-[#1F1B1A]/95 flex-col items-center justify-center p-6 text-center gap-3 ${
        dismissed ? "is-dismissed" : ""
      }`}
    >
      <svg
        width="44"
        height="58"
        viewBox="0 0 44 58"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="4"
          y="3"
          width="36"
          height="52"
          rx="4"
          stroke="#F5F0E6"
          strokeWidth="2.5"
        />
        <line x1="16" y1="48" x2="28" y2="48" stroke="#D93829" strokeWidth="3" />
      </svg>
      <h2 className="font-heading text-lg font-extrabold text-ivory">
        แนะนำให้หมุนเครื่องเป็นแนวตั้ง
      </h2>
      <p className="text-sm text-ivory/80 max-w-xs font-body leading-relaxed">
        หน้าจอเกม INSIDER ออกแบบมาเพื่อการถือเล่นในแนวตั้ง (Portrait)
        เพื่อความชัดเจนสูงสุด
      </p>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="mt-2 min-h-[44px] px-5 py-2 bg-ivory text-ink border-2 border-ink font-heading text-sm font-bold shadow-[3px_3px_0_#D93829]"
      >
        เล่นแนวนอนต่อไป
      </button>
    </div>
  );
}
