"use client";

import { useEffect, useState } from "react";
import { playTactileSound } from "@/lib/sound";
import type { Role } from "@/lib/types";

interface RoleCard3DProps {
  role: Role;
  word: string | null;
  category: string | null;
  soundEnabled: boolean;
  onToggleInspect: (title: string, desc: string) => void;
}

export function RoleCard3D({
  role,
  word,
  category,
  soundEnabled,
  onToggleInspect,
}: RoleCard3DProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const close = () => setRevealed(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, []);

  const openCard = () => {
    if (!revealed) {
      setRevealed(true);
      playTactileSound("peek", soundEnabled);
    }
  };
  const closeCard = () => setRevealed(false);

  const roleLabel =
    role === "master" ? "MASTER" : role === "insider" ? "INSIDER" : "COMMONER";
  const footText =
    role === "master"
      ? "ตอบได้เฉพาะ ใช่ / ไม่ใช่ / ไม่รู้"
      : role === "insider"
      ? "นำทางเพื่อนให้ทายถูกโดยอย่าให้จับได้"
      : "ถามหาคำลับและจับพิรุธเพื่อน";

  const ruleDesc =
    role === "master"
      ? "คุณรู้คำลับและต้องตอบคำถามเพื่อนด้วย ใช่ / ไม่ใช่ / ไม่รู้ เท่านั้น ห้ามใบ้เพิ่ม"
      : role === "insider"
      ? "คุณรู้คำลับเหมือน Master ต้องแอบถามนำทางให้เพื่อนทายถูกโดยไม่โดนจับพิรุธ"
      : "คุณไม่รู้คำลับ ต้องช่วยกันถามและจับสังเกตว่าใครถามตรงจุดเกินจริง";

  return (
    <div className="role-card-wrap">
      <div
        className={`role-card-3d ${revealed ? "is-revealed" : ""}`}
        tabIndex={0}
        role="button"
        aria-label="กดค้างเพื่อพลิกดูบทบาทและคำลับ"
        onPointerDown={(e) => {
          e.preventDefault();
          openCard();
        }}
        onPointerUp={closeCard}
        onPointerLeave={closeCard}
        onPointerCancel={closeCard}
        onKeyDown={(e) => {
          if (e.code === "Space" || e.key === "Enter") {
            e.preventDefault();
            openCard();
          }
        }}
        onKeyUp={closeCard}
      >
        {/* Physical Crimson Card Back */}
        <div className="card-face card-face--back">
          <div className="card-back-inner">
            <svg
              className="card-back-motif"
              viewBox="0 0 120 170"
              aria-hidden="true"
            >
              <rect
                x="6"
                y="6"
                width="108"
                height="158"
                rx="4"
                fill="none"
                stroke="rgba(244,239,230,0.34)"
                strokeWidth="1"
              />
              <rect
                x="11"
                y="11"
                width="98"
                height="148"
                rx="2"
                fill="none"
                stroke="rgba(217,164,65,0.42)"
                strokeWidth="1"
                strokeDasharray="3 2"
              />
              <polygon
                points="60,22 96,85 60,148 24,85"
                fill="none"
                stroke="rgba(217,164,65,0.28)"
                strokeWidth="1"
              />
              <path
                d="M 32 85 Q 60 62 88 85 Q 60 108 32 85 Z"
                fill="none"
                stroke="rgba(244,239,230,0.28)"
                strokeWidth="1.2"
              />
              <circle
                cx="60"
                cy="85"
                r="8"
                fill="none"
                stroke="rgba(217,164,65,0.45)"
                strokeWidth="1.2"
              />
              <circle cx="60" cy="85" r="3" fill="rgba(217,164,65,0.5)" />
            </svg>
            <span className="corner-pip mono">✦</span>
            <div className="back-emblem">
              <span className="seal-stamp">CLASSIFIED</span>
              <strong>กดค้างเพื่อพลิกไพ่</strong>
              <small>Hold to Peek</small>
            </div>
            <span className="corner-pip corner-pip--br mono">✦</span>
            <span className="corner-peel" aria-hidden="true" />
          </div>
        </div>

        {/* Warm Ivory Card Front */}
        <div
          className={`card-face card-face--front ${
            role === "insider" ? "is-insider" : ""
          }`}
        >
          <div className="card-front-inner">
            <div className="card-front-head">
              <span className="role-pill mono">{roleLabel}</span>
              <span className="cat-pill">{category ?? "ไม่ทราบหมวด"}</span>
            </div>
            <div className="card-secret-word">{word ?? "???"}</div>
            <div className="card-front-foot">{footText}</div>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="inspect-mini-btn mono"
        onClick={() => onToggleInspect(`กติกาบทบาท: ${roleLabel}`, ruleDesc)}
      >
        ⓘ กติกาบทบาท
      </button>
    </div>
  );
}
