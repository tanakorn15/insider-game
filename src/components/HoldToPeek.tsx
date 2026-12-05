"use client";

import { useEffect, useState } from "react";
import { playTactileSound } from "@/lib/sound";
import type { Role } from "@/lib/types";

interface HoldToPeekProps {
  role: Role;
  word: string | null;
  category: string | null;
  soundEnabled: boolean;
}

export function HoldToPeek({
  role,
  word,
  category,
  soundEnabled,
}: HoldToPeekProps) {
  const [peeking, setPeeking] = useState(false);

  useEffect(() => {
    const close = () => setPeeking(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, []);

  const startPeek = () => {
    if (!peeking) {
      setPeeking(true);
      playTactileSound("peek", soundEnabled);
    }
  };

  const stopPeek = () => setPeeking(false);

  const badgeText =
    role === "master"
      ? "THE MASTER (ผู้คุมเกม)"
      : role === "insider"
      ? "THE INSIDER (ไส้ศึก)"
      : "COMMONER (ชาวบ้าน)";

  const hintText =
    role === "master"
      ? `หมวด: ${category ?? "-"} — ฟังเสียงบน Discord แล้วกดตอบ`
      : role === "insider"
      ? "พาเพื่อนทายคำให้ถูกทาง Discord โดยห้ามให้ใครจับพิรุธได้!"
      : "ฟังเสียงเพื่อนใน Discord จับผิดว่าใครถามตรงจุดเกินจริง!";

  return (
    <div className={`peek-card ${peeking ? "is-peeking" : ""}`}>
      <div className="peek-secret-layer">
        <div className="peek-role-row">
          <span
            className={`peek-role-badge ${
              role === "insider"
                ? "is-insider"
                : role === "commoner"
                ? "is-commoner"
                : ""
            }`}
          >
            {badgeText}
          </span>
          <span className="mono peek-clearance">EYES ONLY</span>
        </div>

        <div
          className={`peek-word-display ${
            word ? "" : "is-hidden-word"
          }`}
        >
          {word ?? "ไม่ทราบคำลับ"}
        </div>
        <p className="peek-role-hint">{hintText}</p>
      </div>

      <button
        type="button"
        className="redacted-cover"
        onPointerDown={(e) => {
          e.preventDefault();
          startPeek();
        }}
        onPointerUp={stopPeek}
        onPointerLeave={stopPeek}
        onPointerCancel={stopPeek}
        aria-label="กดค้างเพื่อแง้มดูบทบาทและคำลับ"
      >
        <div className="redacted-stripes" />
        <div className="redacted-label">
          <span className="redacted-tag">CLASSIFIED // กดค้างเพื่อแง้มดู</span>
          <span className="redacted-sub">ปล่อยนิ้วเพื่อปิดผนึกทันที</span>
        </div>
      </button>
    </div>
  );
}
