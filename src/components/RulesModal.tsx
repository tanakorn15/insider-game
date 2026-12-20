"use client";

import { useEffect, useRef, useState } from "react";
import { EyeKeyholeIcon, SandHourglassIcon } from "@/components/InsiderIcons";

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

type RoleKey = "master" | "insider" | "commoner";

const PAGES = [
  {
    num: "P.01",
    title: "เป้าหมายของเกม",
    subtitle: "4–8 คน • คุยเสียงสด",
  },
  {
    num: "P.02",
    title: "บทบาทลับ 3 แบบ",
    subtitle: "แตะการ์ดแต่ละใบเพื่อพลิกดูหน้าที่",
  },
  {
    num: "P.03",
    title: "ช่วงที่ 1 — สืบหาคำลับ",
    subtitle: "ก่อนนาฬิกาทรายหมดเวลา",
  },
  {
    num: "P.04",
    title: "ช่วงที่ 2 — เจรจาจับผิด",
    subtitle: "ทบทวนทุกคำถามในวง",
  },
  {
    num: "P.05",
    title: "โหวตรอบเดียว & เปิดเฉลย",
    subtitle: "ใครรอด ใครถูกจับได้",
  },
] as const;

const ROLE_CARDS: Array<{
  key: RoleKey;
  short: string;
  label: string;
  count: string;
  frontDesc: string;
  backTitle: string;
  backDesc: string;
  bg: string;
  fg: string;
  accent: string;
  tilt: string;
}> = [
  {
    key: "master",
    short: "M",
    label: "MASTER",
    count: "1 คน",
    frontDesc: "ผู้คุมวง",
    backTitle: "รู้คำลับ • คุมเกม",
    backDesc: "ตอบได้แค่ ใช่ / ไม่ใช่ / ไม่รู้ และกดทายถูก เพิ่มเวลา เปิดเฉลย",
    bg: "#FFFFFF",
    fg: "#1C1917",
    accent: "#D93829",
    tilt: "-rotate-2",
  },
  {
    key: "insider",
    short: "I",
    label: "INSIDER",
    count: "1 คน",
    frontDesc: "คนวงใน",
    backTitle: "แอบรู้คำลับ",
    backDesc: "เนียนช่วยใบ้ให้วงทายถูกโดยไม่ให้เพื่อนจับได้ว่าเป็นตัวเอง",
    bg: "#D93829",
    fg: "#FFFFFF",
    accent: "#1C1917",
    tilt: "rotate-0",
  },
  {
    key: "commoner",
    short: "C",
    label: "COMMONER",
    count: "ที่เหลือ",
    frontDesc: "ชาวบ้าน",
    backTitle: "ไม่รู้คำลับ",
    backDesc: "ช่วยกันถามหาคำและจับพิรุธว่าใครถามตรงจุดเกินจริง",
    bg: "#1C1917",
    fg: "#F5F0E6",
    accent: "#D93829",
    tilt: "rotate-2",
  },
];

function TableOverviewDiagram() {
  return (
    <svg
      viewBox="0 0 280 112"
      className="w-full max-w-[268px] mx-auto block"
      aria-hidden="true"
    >
      <ellipse
        cx="140"
        cy="56"
        rx="108"
        ry="42"
        fill="none"
        stroke="#1C1917"
        strokeWidth="1.6"
        strokeDasharray="6 5"
      />
      <rect
        x="100"
        y="36"
        width="80"
        height="40"
        fill="#FFFFFF"
        stroke="#D93829"
        strokeWidth="2.5"
        transform="rotate(-3 140 56)"
      />
      <text
        x="140"
        y="61"
        textAnchor="middle"
        fill="#1C1917"
        fontSize="13"
        fontWeight="800"
        transform="rotate(-3 140 56)"
      >
        คำลับ ?
      </text>
      <g transform="translate(46, 22)">
        <rect x="-28" y="-12" width="56" height="24" fill="#FFFFFF" stroke="#1C1917" strokeWidth="1.8" />
        <text x="0" y="4" textAnchor="middle" fill="#1C1917" fontSize="12" fontWeight="800">
          Master
        </text>
      </g>
      <g transform="translate(234, 24)">
        <rect x="-30" y="-12" width="60" height="24" fill="#D93829" stroke="#1C1917" strokeWidth="1.8" />
        <text x="0" y="4" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">
          Insider
        </text>
      </g>
      <g transform="translate(140, 98)">
        <rect x="-42" y="-12" width="84" height="24" fill="#1C1917" stroke="#1C1917" strokeWidth="1.5" />
        <text x="0" y="4" textAnchor="middle" fill="#F5F0E6" fontSize="12" fontWeight="700">
          ชาวบ้าน 2–6
        </text>
      </g>
    </svg>
  );
}

function Phase2Diagram() {
  return (
    <svg
      viewBox="0 0 280 96"
      className="w-full max-w-[268px] mx-auto block"
      aria-hidden="true"
    >
      <rect
        x="8"
        y="10"
        width="160"
        height="76"
        fill="#FFFFFF"
        stroke="#1C1917"
        strokeWidth="2"
        transform="rotate(-1.5 88 48)"
      />
      <text x="22" y="34" fill="#1C1917" fontSize="12" fontWeight="700">
        Q2: กินได้ไหม? — ใช่
      </text>
      <ellipse
        cx="86"
        cy="56"
        rx="66"
        ry="15"
        fill="none"
        stroke="#D93829"
        strokeWidth="2.4"
        transform="rotate(-2 86 56)"
      />
      <text x="30" y="60" fill="#1C1917" fontSize="12" fontWeight="700">
        Q5: แช่เย็น? — ใช่
      </text>
      <g transform="translate(186, 20)">
        <rect
          x="0"
          y="0"
          width="86"
          height="56"
          fill="#D93829"
          stroke="#1C1917"
          strokeWidth="2"
          transform="rotate(2.5 43 28)"
        />
        <text
          x="43"
          y="27"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="13"
          fontWeight="800"
          transform="rotate(2.5 43 28)"
        >
          +30 วิ
        </text>
        <text
          x="43"
          y="44"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="12"
          transform="rotate(2.5 43 28)"
        >
          +1 นาที
        </text>
      </g>
    </svg>
  );
}

function VoteFlowDiagram() {
  return (
    <svg
      viewBox="0 0 288 100"
      className="w-full max-w-[276px] mx-auto block"
      aria-hidden="true"
    >
      <rect x="4" y="28" width="68" height="44" fill="#FFFFFF" stroke="#1C1917" strokeWidth="1.8" />
      <text x="38" y="48" textAnchor="middle" fill="#1C1917" fontSize="12" fontWeight="800">
        โหวต
      </text>
      <text x="38" y="64" textAnchor="middle" fill="#6B6056" fontSize="11">
        รอบเดียว
      </text>

      <line x1="72" y1="50" x2="94" y2="50" stroke="#D93829" strokeWidth="2.2" />
      <polygon points="94,45 102,50 94,55" fill="#D93829" />

      <rect x="104" y="6" width="90" height="38" fill="#D93829" stroke="#1C1917" strokeWidth="1.8" />
      <text x="149" y="24" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">
        คะแนนเสมอ
      </text>
      <text x="149" y="38" textAnchor="middle" fill="#F5F0E6" fontSize="11">
        Insider ชนะ!
      </text>

      <rect x="104" y="54" width="90" height="40" fill="#FFFFFF" stroke="#1C1917" strokeWidth="1.8" />
      <text x="149" y="72" textAnchor="middle" fill="#1C1917" fontSize="12" fontWeight="800">
        ได้คนสูงสุด
      </text>
      <text x="149" y="88" textAnchor="middle" fill="#6B6056" fontSize="11">
        Master ตรวจ
      </text>

      <line x1="194" y1="74" x2="212" y2="74" stroke="#1C1917" strokeWidth="1.8" />
      <polygon points="212,69 220,74 212,79" fill="#1C1917" />

      <rect x="222" y="54" width="62" height="40" fill="#1C1917" stroke="#1C1917" strokeWidth="1.8" />
      <text x="253" y="72" textAnchor="middle" fill="#F5F0E6" fontSize="12" fontWeight="700">
        เฉลย
      </text>
      <text x="253" y="88" textAnchor="middle" fill="#F5F0E6" fontSize="11">
        ทีละขั้น
      </text>
    </svg>
  );
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  const [page, setPage] = useState(0);
  const [flippedRoles, setFlippedRoles] = useState<Record<RoleKey, boolean>>({
    master: false,
    insider: false,
    commoner: false,
  });
  const touchStartXRef = useRef<number | null>(null);

  // Always reset to Page 1 (P.01) whenever the booklet opens
  useEffect(() => {
    if (open) {
      setPage(0);
      setFlippedRoles({ master: false, insider: false, commoner: false });
    }
  }, [open]);

  // Keyboard navigation: Escape closes, Left/Right flips pages
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        setPage((p) => Math.min(PAGES.length - 1, p + 1));
      } else if (e.key === "ArrowLeft") {
        setPage((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const current = PAGES[page];

  function toggleRole(key: RoleKey) {
    setFlippedRoles((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="กติกาเกม INSIDER"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        className="op-booklet w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 sm:p-6 flex flex-col gap-4"
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const startX = touchStartXRef.current;
          touchStartXRef.current = null;
          if (startX === null) return;
          const endX = e.changedTouches[0]?.clientX ?? startX;
          const dx = endX - startX;
          if (Math.abs(dx) < 48) return;
          if (dx < 0) setPage((p) => Math.min(PAGES.length - 1, p + 1));
          else setPage((p) => Math.max(0, p - 1));
        }}
      >
        {/* Booklet Header */}
        <div className="flex items-start justify-between gap-3 border-b-2 border-ink pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="font-heading text-xs font-extrabold tracking-wide text-ink">
                คู่มือการเล่น
              </span>
              <span className="mono text-[11px] font-bold px-1.5 py-0.5 bg-crimson text-white">
                {current.num} / 05
              </span>
            </div>
            <h3 className="font-heading text-xl font-extrabold text-ink leading-snug">
              {current.title}
            </h3>
            <p className="font-body text-xs font-semibold text-crimson mt-0.5">
              {current.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดกติกา"
            className="min-w-[44px] min-h-[44px] border-2 border-ink bg-white hover:bg-ivory-mid text-ink font-heading font-extrabold text-sm shrink-0 transition"
          >
            ✕
          </button>
        </div>

        {/* Booklet Page Body */}
        <div
          key={page}
          className="op-page-turn flex flex-col gap-3.5 min-h-[250px] justify-center"
        >
          {page === 0 && (
            <>
              <div className="py-3 border-y border-dashed border-ink/30">
                <TableOverviewDiagram />
              </div>
              <p className="font-body text-sm leading-relaxed text-ink">
                ผู้เล่น <strong>4–8 คน</strong> คุยเสียงสดร่วมกันเพื่อช่วยกันถามหา{" "}
                <strong>“คำลับ”</strong> ให้ทันเวลา แต่ระวังไว้ — ในวงมี{" "}
                <strong>Insider</strong> อยู่ 1 คนที่แอบรู้คำตอบอยู่ก่อนแล้ว!
              </p>
              <div className="grid grid-cols-2 gap-2.5 text-xs font-body">
                <div className="p-2.5 bg-white border border-ink/30">
                  <strong className="font-heading block text-ink mb-0.5">
                    ฝ่ายชาวบ้าน + Master
                  </strong>
                  ทายคำลับให้ทัน แล้วโหวตจับ Insider ตัวจริงให้ได้
                </div>
                <div className="p-2.5 bg-[#FDECEA] border border-crimson">
                  <strong className="font-heading block text-crimson-dark mb-0.5">
                    ฝ่าย Insider
                  </strong>
                  แอบใบ้ให้วงทายถูก โดยไม่ให้เพื่อนจับได้ว่าเป็นตัวเอง
                </div>
              </div>
            </>
          )}

          {page === 1 && (
            <>
              <div className="grid grid-cols-3 gap-2 py-1">
                {ROLE_CARDS.map((card) => {
                  const flipped = flippedRoles[card.key];
                  return (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => toggleRole(card.key)}
                      aria-pressed={flipped}
                      aria-label={`การ์ดบทบาท ${card.label} แตะเพื่อพลิก`}
                      className={`op-flip-scene ${flipped ? "is-flipped" : ""} text-left ${card.tilt}`}
                    >
                      <div className="op-flip-body">
                        <div
                          className="op-flip-face border-2 border-ink p-2 flex flex-col items-center justify-center text-center shadow-[2px_3px_0_rgba(28,25,23,0.18)]"
                          style={{ background: card.bg, color: card.fg }}
                        >
                          <span className="mono text-[11px] font-bold opacity-85">
                            {card.count}
                          </span>
                          <span className="font-heading text-2xl font-extrabold leading-none my-1">
                            {card.short}
                          </span>
                          <span className="font-heading text-[11px] font-extrabold tracking-wide">
                            {card.label}
                          </span>
                          <span className="font-body text-[11px] opacity-85 mt-0.5">
                            {card.frontDesc}
                          </span>
                        </div>
                        <div className="op-flip-face op-flip-back bg-white text-ink border-2 border-crimson p-2 flex flex-col justify-between">
                          <div>
                            <div className="font-heading text-[11px] font-extrabold text-crimson">
                              {card.label}
                            </div>
                            <div className="font-heading text-[11px] font-bold mt-0.5 leading-tight">
                              {card.backTitle}
                            </div>
                            <p className="font-body text-[11px] leading-snug text-ink-soft mt-1">
                              {card.backDesc}
                            </p>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="font-body text-xs sm:text-sm leading-relaxed text-ink border-l-4 border-crimson pl-3 py-0.5">
                • <strong>Master (1 คน):</strong> รู้คำลับ ตอบได้แค่{" "}
                <em>ใช่ / ไม่ใช่ / ไม่รู้</em> และเป็นผู้คุมจังหวะเกม
                <br />• <strong>Insider (1 คน):</strong> แอบรู้คำลับ
                ต้องเนียนช่วยใบ้ให้ทายถูกโดยไม่ให้ถูกจับได้
                <br />• <strong>Commoner (ที่เหลือ):</strong> ไม่รู้คำลับ
                ช่วยกันถามและจับผิด Insider
              </div>
            </>
          )}

          {page === 2 && (
            <>
              <div className="py-3 border-y border-dashed border-ink/30 flex items-center justify-center gap-5">
                <SandHourglassIcon
                  width={56}
                  progress={0.62}
                  frameColor="#1C1917"
                  sandColor="#D93829"
                />
                <div className="flex flex-col gap-1.5 font-heading text-xs font-extrabold">
                  <span className="px-3 py-1 bg-white border-2 border-ink -rotate-1 inline-block">
                    ใช่
                  </span>
                  <span className="px-3 py-1 bg-crimson text-white border-2 border-ink rotate-1 inline-block">
                    ไม่ใช่
                  </span>
                  <span className="px-3 py-1 bg-ivory-mid border-2 border-ink/60 -rotate-1 inline-block">
                    ไม่รู้
                  </span>
                </div>
              </div>
              <p className="font-body text-sm leading-relaxed text-ink">
                ถามคำถาม Yes/No ในวงพูดคุย (กดค้างหรือแตะเพื่อแง้มดูคำลับได้)
                Master เปลี่ยนคำลับได้ <strong>1 ครั้งเฉพาะช่วงเปิดไพ่บทบาท</strong>{" "}
                (เมื่อเข้าช่วงที่ 1 แล้วจะเปลี่ยนคำไม่ได้) หากทายถูกให้ Master กด{" "}
                <em>ทายถูกแล้ว!</em> แล้วเลือกชื่อผู้ทาย
              </p>
            </>
          )}

          {page === 3 && (
            <>
              <div className="py-3 border-y border-dashed border-ink/30">
                <Phase2Diagram />
              </div>
              <p className="font-body text-sm leading-relaxed text-ink">
                ทุกคนถกเถียงจับพิรุธ วงคำถามในบันทึก และปักหมุดผู้ต้องสงสัย{" "}
                <strong>Master</strong> สามารถกด{" "}
                <em>+30 วิ / +1 นาที</em> เพิ่มเวลาเจรจาได้ทั้งระหว่างคุยและหลังหมดเวลา
                และเป็นคนกด <em>ยืนยันเข้าสู่ Phase Vote</em> เมื่อวงพร้อม
              </p>
            </>
          )}

          {page === 4 && (
            <>
              <div className="py-3 border-y border-dashed border-ink/30">
                <VoteFlowDiagram />
              </div>
              <div className="font-body text-sm leading-relaxed text-ink flex flex-col gap-2">
                <p>
                  • ทุกคนชี้ตัวผู้ต้องสงสัยได้ 1 คน (รวมถึงผู้ทายคำถูก{" "}
                  <strong>ยกเว้น Master</strong> และห้ามโหวตตัวเอง) ภายในเวลาโหวตที่กำหนด
                </p>
                <p className="p-2 bg-[#FDECEA] border-l-4 border-crimson text-ink">
                  • <strong>กรณีคะแนนโหวตเท่ากัน:</strong> ถือว่าจับตัวไม่เด็ดขาด{" "}
                  <strong className="text-crimson-dark">ฝ่าย Insider ชนะทันที!</strong>
                </p>
                <p>
                  • <strong>การเปิดเฉลยเป็นขั้นๆ:</strong> หลังโหวตเสร็จ
                  ระบบจะแสดงผลโหวตสูงสุดและใครโหวตใครก่อน แล้วให้{" "}
                  <strong>Master กดตรวจผู้ถูกโหวต</strong>{" "}
                  (หากโหวตผิดหรือเสมอกันจะแจ้งผลว่า Insider ชนะก่อน
                  แล้วค่อยกดเปิดชื่อ Insider ตัวจริงอีกขั้น!)
                </p>
              </div>
            </>
          )}
        </div>

        {/* Booklet Footer Navigation */}
        <div className="flex flex-col gap-2 border-t-2 border-ink pt-2.5">
          <div
            className="flex items-center justify-center"
            role="group"
            aria-label="เลือกหน้าคู่มือ"
          >
            {PAGES.map((p, idx) => {
              const active = idx === page;
              return (
                <button
                  key={p.num}
                  type="button"
                  onClick={() => setPage(idx)}
                  aria-label={`ไปหน้า ${idx + 1}: ${p.title}`}
                  aria-current={active ? "page" : undefined}
                  className="min-w-[40px] min-h-[32px] flex items-center justify-center"
                >
                  <span
                    className={`block transition-all ${
                      active
                        ? "w-5 h-2 bg-crimson border border-ink"
                        : idx < page
                        ? "w-2 h-2 bg-ink"
                        : "w-2 h-2 bg-transparent border border-ink/50"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="flex-1 min-h-[44px] px-3.5 border-2 border-ink bg-white text-ink font-heading text-xs font-extrabold whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed hover:bg-ivory-mid transition"
            >
              ← หน้าก่อน
            </button>

            {page < PAGES.length - 1 ? (
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(PAGES.length - 1, p + 1))}
                className="flex-1 min-h-[44px] px-4 bg-ink text-ivory border-2 border-ink font-heading text-xs font-extrabold whitespace-nowrap hover:bg-crimson hover:border-ink transition"
              >
                หน้าถัดไป →
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] px-4 bg-crimson text-white border-2 border-ink font-heading text-xs font-extrabold whitespace-nowrap hover:bg-crimson-dark transition"
              >
                เข้าใจแล้ว
              </button>
            )}
          </div>

          {page < PAGES.length - 1 && (
            <div className="flex items-center justify-between text-[11px] font-body text-ink-soft">
              <span className="flex items-center gap-1.5">
                <EyeKeyholeIcon
                  width={22}
                  outerColor="#F5F0E6"
                  strokeColor="#1C1917"
                  accentColor="#D93829"
                  pupilColor="#1C1917"
                />
                ปัดซ้าย/ขวาเพื่อพลิกหน้าได้
              </span>
              <button
                type="button"
                onClick={() => setPage(4)}
                className="underline font-bold text-ink hover:text-crimson"
              >
                ข้ามไปหน้าโหวต (P.05)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
