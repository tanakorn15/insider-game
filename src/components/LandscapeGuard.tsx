"use client";

import { useState } from "react";

export function LandscapeGuard() {
  const [dismissed, setDismissed] = useState(false);

  return (
    <div
      className={`landscape-guard fixed inset-0 z-[95] bg-[#110507]/95 flex-col items-center justify-center p-6 text-center gap-3 ${
        dismissed ? "is-dismissed" : ""
      }`}
    >
      <div className="text-4xl">📱</div>
      <h2 className="font-heading text-lg font-bold text-brass-light">
        แนะนำให้หมุนเครื่องเป็นแนวตั้ง
      </h2>
      <p className="text-sm text-ivory/80 max-w-xs font-body">
        หน้าจอเกม INSIDER ออกแบบมาเพื่อการถือเล่นในแนวตั้ง (Portrait)
        เพื่อความชัดเจนสูงสุด
      </p>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="mt-2 min-h-[44px] px-5 py-2 rounded-xl bg-ivory/10 border border-brass/50 text-ivory font-heading text-sm font-bold"
      >
        เล่นแนวนอนต่อไป
      </button>
    </div>
  );
}
