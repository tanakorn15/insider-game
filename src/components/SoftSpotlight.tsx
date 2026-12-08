"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

export interface SpotlightStep {
  key: string;
  selector: string;
  badge: string;
  title: string;
  desc: string;
  hasNext: boolean;
}

interface SoftSpotlightProps {
  step: SpotlightStep | null;
  onNext: () => void;
  onDismiss: () => void;
  onOptOut: () => void;
}

interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cardLeft: number;
  cardTop: number;
  cardWidth: number;
  caretLeft: number;
  placeBelow: boolean;
}

export function SoftSpotlight({
  step,
  onNext,
  onDismiss,
  onOptOut,
}: SoftSpotlightProps) {
  const maskId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<BoxRect | null>(null);

  const recompute = useCallback(() => {
    if (!step) {
      setBox(null);
      return;
    }
    const target = document.querySelector(step.selector);
    if (!target) {
      setBox(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      setBox(null);
      return;
    }

    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const pad = 6;
    const x = Math.max(4, rect.left - pad);
    const y = Math.max(4, rect.top - pad);
    const w = Math.min(vw - x - 4, rect.width + pad * 2);
    const h = Math.min(vh - y - 4, rect.height + pad * 2);

    const cardW = Math.min(316, vw - 24);
    const cardH = cardRef.current?.offsetHeight || 132;
    const spaceBelow = vh - (y + h);
    const placeBelow = spaceBelow >= cardH + 16 || spaceBelow >= y;
    const cardTop = placeBelow
      ? Math.min(vh - cardH - 12, y + h + 12)
      : Math.max(12, y - cardH - 12);
    const centerX = x + w / 2;
    const cardLeft = Math.max(12, Math.min(vw - cardW - 12, centerX - cardW / 2));
    const caretLeft = Math.max(18, Math.min(cardW - 26, centerX - cardLeft - 6));

    setBox({ x, y, w, h, cardLeft, cardTop, cardWidth: cardW, caretLeft, placeBelow });
  }, [step]);

  useEffect(() => {
    if (!step) {
      setBox(null);
      return;
    }

    const raf = requestAnimationFrame(recompute);
    const t = setTimeout(recompute, 180);

    const onSync = () => requestAnimationFrame(recompute);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onSync) : null;
    ro?.observe(document.body);

    const vv = window.visualViewport;
    vv?.addEventListener("resize", onSync);
    vv?.addEventListener("scroll", onSync);
    window.addEventListener("resize", onSync);
    window.addEventListener("scroll", onSync, true);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
      ro?.disconnect();
      vv?.removeEventListener("resize", onSync);
      vv?.removeEventListener("scroll", onSync);
      window.removeEventListener("resize", onSync);
      window.removeEventListener("scroll", onSync, true);
    };
  }, [step, recompute]);

  if (!step || !box) return null;

  return (
    <div className="fixed inset-0 z-50 pointer-events-none">
      <svg className="w-full h-full pointer-events-none" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              rx="14"
              ry="14"
              fill="black"
            />
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(6, 2, 4, 0.56)"
          mask={`url(#${maskId})`}
        />
        <rect
          x={box.x}
          y={box.y}
          width={box.w}
          height={box.h}
          rx="14"
          ry="14"
          fill="none"
          stroke="#F2CB78"
          strokeWidth="2.5"
          className="spotlight-ring-glow"
        />
      </svg>

      <div
        ref={cardRef}
        style={{
          left: `${box.cardLeft}px`,
          top: `${box.cardTop}px`,
          width: `${box.cardWidth}px`,
        }}
        className="pointer-events-auto fixed rounded-2xl bg-gradient-to-b from-[#FAF6EE] to-[#EDE5D6] text-ink border-2 border-brass shadow-[0_18px_42px_rgba(0,0,0,0.82)] p-3.5 transition-[top,left] duration-150"
      >
        <div
          style={{
            left: `${box.caretLeft}px`,
            top: box.placeBelow ? "-6px" : "auto",
            bottom: box.placeBelow ? "auto" : "-6px",
            transform: box.placeBelow ? "rotate(45deg)" : "rotate(225deg)",
          }}
          className="pointer-events-none absolute w-3 h-3 bg-[#FAF6EE] border-t-2 border-l-2 border-brass"
        />
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="px-2 py-0.5 rounded-md bg-[#230E12] text-brass-light font-mono text-[10px] font-bold">
            🎓 {step.badge}
          </span>
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[32px] px-2.5 rounded-md bg-ink/10 hover:bg-ink/20 text-ink-soft font-heading text-xs font-bold"
          >
            ซ่อน
          </button>
        </div>
        <h4 className="font-heading text-sm font-bold text-ink leading-snug">
          {step.title}
        </h4>
        <p className="text-xs text-ink-soft mt-1 leading-relaxed">{step.desc}</p>
        <div className="mt-2.5 pt-2 border-t border-ink/15 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOptOut}
            className="min-h-[36px] px-2 rounded-lg font-heading text-xs font-semibold text-crimson hover:bg-crimson/10"
          >
            ไม่ต้องสอนอีก
          </button>
          {step.hasNext ? (
            <button
              type="button"
              onClick={onNext}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#230E12] text-brass-light border border-brass/50 font-heading text-xs font-bold shadow"
            >
              ถัดไป →
            </button>
          ) : (
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#230E12] text-brass-light border border-brass/50 font-heading text-xs font-bold shadow"
            >
              เข้าใจแล้ว
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
