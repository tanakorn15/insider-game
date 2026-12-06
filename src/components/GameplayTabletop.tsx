"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import { playTactileSound } from "@/lib/sound";
import type {
  AnswerType,
  PublicRoomState,
  SecretRevealResponse,
} from "@/lib/types";
import "@/app/room/[code]/gameplay.css";

interface GameplayTabletopProps {
  room: PublicRoomState;
  currentPlayerId: string;
  secret: SecretRevealResponse | null;
  remainingSec: number;
  nowMs: number;
  isMaster: boolean;
  isHost: boolean;
  busyAction: boolean;
  soundEnabled: boolean;
  pickingGuesser: boolean;
  depressedKey: string | null;
  privateMemos: Record<string, "suspect" | "cleared">;
  error: string | null;
  onToggleSound: () => void;
  onCycleMemo: (playerId: string) => void;
  onSetPickingGuesser: (val: boolean) => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 65; // ~408.4

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

function getArcTransform(idx: number, total: number): { y: number; rot: number } {
  if (total <= 1) return { y: 0, rot: 0 };
  const mid = (total - 1) / 2;
  const dist = idx - mid;
  const norm = mid > 0 ? dist / mid : 0; // -1 .. +1
  return {
    y: Math.round(norm * norm * 14),
    rot: Number((norm * 3).toFixed(2)),
  };
}

export function GameplayTabletop({
  room,
  currentPlayerId,
  secret,
  remainingSec,
  nowMs,
  isMaster,
  isHost,
  busyAction,
  soundEnabled,
  pickingGuesser,
  depressedKey,
  privateMemos,
  error,
  onToggleSound,
  onCycleMemo,
  onSetPickingGuesser,
  onAction,
}: GameplayTabletopProps) {
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [lockShaking, setLockShaking] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [floatingStamp, setFloatingStamp] = useState<{
    key: number;
    ans: AnswerType;
  } | null>(null);
  const [animateNewestRow, setAnimateNewestRow] = useState(false);

  const prevSignalNumRef = useRef<number>(room.lastSignal?.num ?? 0);
  const prevStatusRef = useRef(room.status);

  const caseStr = String(room.caseNumber).padStart(3, "0");
  const deckMeta = DECK_LABELS[room.deck];
  const deckCount =
    room.deck === "all"
      ? WORD_BANK.length
      : WORD_BANK.filter((w) => w.deck === room.deck).length;

  const isPhase1 = room.status === "phase1";
  const isPhase2 = room.status === "phase2";
  const isVoteOrVerdict =
    room.status === "voteA" ||
    room.status === "voteB" ||
    room.status === "verdict" ||
    room.status === "timeout";

  const role = secret?.role ?? "commoner";
  const canPeekCard = role === "master" || role === "insider";

  // Reset secret card face-down on new case, skip word, or phase change
  useEffect(() => {
    setIsCardFlipped(false);
  }, [room.caseNumber, room.skipUsed, room.status]);

  // Trigger floating stamp & clipboard stamp slam when new signal arrives
  useEffect(() => {
    const latest = room.lastSignal;
    if (!latest) {
      prevSignalNumRef.current = 0;
      return;
    }
    if (latest.num > prevSignalNumRef.current && room.status === "phase1") {
      setFloatingStamp({ key: latest.num, ans: latest.answer });
      setAnimateNewestRow(true);
      const t1 = setTimeout(() => setFloatingStamp(null), 980);
      const t2 = setTimeout(() => setAnimateNewestRow(false), 450);
      prevSignalNumRef.current = latest.num;
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
    prevSignalNumRef.current = latest.num;
  }, [room.lastSignal, room.status]);

  // Play chime on Phase II transition
  useEffect(() => {
    if (prevStatusRef.current === "phase1" && room.status === "phase2") {
      playTactileSound("chime", soundEnabled);
    }
    prevStatusRef.current = room.status;
  }, [room.status, soundEnabled]);

  const phase1Total = room.phase1DurationSec || 300;
  const totalSec = isPhase1 ? phase1Total : Math.max(1, room.phase2DurationSec);
  const progressRatio =
    isPhase1 || isPhase2
      ? Math.max(0, Math.min(1, remainingSec / totalSec))
      : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progressRatio);

  const isLowTime =
    isPhase2 || (isPhase1 && remainingSec > 0 && remainingSec <= 60);
  const isTimerPaused = (!isPhase1 && !isPhase2) || remainingSec <= 0;

  const timerSubLabel = isPhase1
    ? isLowTime
      ? "เวลาใกล้หมดแล้ว!"
      : "กำลังสืบหาคำลับ"
    : isPhase2
    ? "ช่วงจับผิด INSIDER!"
    : "ลงคะแนนตัดสิน";

  const phasePillLabel = isPhase1
    ? "ช่วงที่ 1 // สืบหาคำลับ"
    : isPhase2
    ? "ช่วงที่ 2 // จับผิด INSIDER"
    : room.status === "voteA"
    ? "โหวต 1/2 // ตัดสินผู้ทายถูก"
    : room.status === "voteB"
    ? "โหวต 2/2 // ชี้ตัวผู้ต้องสงสัย"
    : "สรุปผลคดี // CASE CLOSED";

  const pingActive = Boolean(
    room.pingedPlayerId && nowMs < room.pingExpiresAt
  );
  const reversedSignals = [...room.signals].reverse();

  const guesser = room.players.find((p) => p.id === room.guesserId);
  let spotlightTag = "ผู้ทายถูก (GUESSER)";
  let spotlightPlayer = guesser ?? null;
  let insiderIdRevealed: string | null = null;

  if ((room.status === "verdict" || room.status === "timeout") && room.verdict) {
    const insiderEntry = Object.entries(room.verdict.rolesByPlayerId).find(
      ([, r]) => r === "insider"
    );
    insiderIdRevealed = insiderEntry?.[0] ?? null;
    const insiderPlayer = insiderIdRevealed
      ? room.players.find((p) => p.id === insiderIdRevealed) ?? null
      : null;
    spotlightTag =
      room.verdict.winners === "none" ? "หมดเวลา (INSIDER)" : "INSIDER ตัวจริง";
    spotlightPlayer = insiderPlayer ?? guesser ?? null;
  }

  const revealedWord = room.verdict?.word ?? secret?.word ?? "—";
  const revealedCat = room.verdict?.category ?? secret?.category ?? "";

  function handleSecretCardToggle() {
    if (!canPeekCard) {
      setLockShaking(false);
      requestAnimationFrame(() => setLockShaking(true));
      playTactileSound("lock", soundEnabled);
      return;
    }
    setIsCardFlipped((prev) => !prev);
    playTactileSound("flip", soundEnabled);
  }

  function renderStampBadge(answer: AnswerType, animate: boolean) {
    const animCls = animate ? "animate-stamp-slam" : "";
    if (answer === "yes") {
      return <span className={`ink-stamp stamp-yes ${animCls}`}>✓ ใช่</span>;
    }
    if (answer === "no") {
      return <span className={`ink-stamp stamp-no ${animCls}`}>✗ ไม่ใช่</span>;
    }
    return <span className={`ink-stamp stamp-unknown ${animCls}`}>? ไม่รู้</span>;
  }

  function renderNotepadRows() {
    if (reversedSignals.length === 0) {
      return <div className="notepad-empty">ยังไม่มีสัญญาณคำตอบ</div>;
    }
    return reversedSignals.map((sig, idx) => (
      <div key={sig.num} className="notepad-row">
        <span className="notepad-q font-mono-sp">Q{sig.num}</span>
        {renderStampBadge(sig.answer, animateNewestRow && idx === 0)}
        <span className="notepad-time font-mono-sp">{sig.timeStr}</span>
      </div>
    ));
  }

  const hasVotedA = room.voteASubmittedIds.includes(currentPlayerId);
  const hasVotedB = room.voteBSubmittedIds.includes(currentPlayerId);

  return (
    <main className={`gameplay-root ${isPhase2 ? "is-phase2" : ""}`}>
      <div className="gameplay-felt-grain" aria-hidden="true" />

      <div className="stage-content">
        {/* ================================================================
             ZONE 1: ROOM METADATA & CURVED SEATED PLAYERS ARC
             ================================================================ */}
        <header className="zone-top-header">
          <div className="room-meta-bar">
            <span className="room-case-label font-mono-sp">
              CASE #{caseStr} • ROOM {room.code}
            </span>

            <div className="room-meta-right">
              <button
                type="button"
                onClick={() => {
                  playTactileSound("flip", !soundEnabled);
                  onToggleSound();
                }}
                className={`gp-sfx-btn font-mono-sp ${
                  soundEnabled ? "" : "is-muted"
                }`}
                title="เปิด/ปิดเสียงเอฟเฟกต์"
              >
                {soundEnabled ? "เสียง ON" : "เสียง OFF"}
              </button>

              <div
                className={`phase-status-pill ${isPhase2 ? "is-crimson" : ""}`}
              >
                <span className="phase-pulse-dot" />
                <span className="phase-status-text font-ui">
                  {phasePillLabel}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="gp-error-banner" role="alert">
              {error}
            </div>
          )}

          {/* Curved Player Seat Placards */}
          <div
            className="players-arc"
            style={
              {
                "--player-count": Math.max(4, room.players.length),
              } as CSSProperties
            }
            aria-label="ผู้เล่นรอบโต๊ะ"
          >
            {room.players.map((p, idx) => {
              const isPlayerMaster = p.id === room.masterId;
              const isGuesser = !isPhase1 && p.id === room.guesserId;
              const isRevealedInsider = insiderIdRevealed === p.id;
              const isSpeaking = pingActive && p.id === room.pingedPlayerId;
              const memo = privateMemos[p.id];
              const hasVoted =
                (room.status === "voteA" &&
                  room.voteASubmittedIds.includes(p.id)) ||
                (room.status === "voteB" &&
                  room.voteBSubmittedIds.includes(p.id));

              const arc = getArcTransform(idx, room.players.length);
              const initial = Array.from(p.name)[0] ?? "?";

              const unitCls = [
                "seat-unit",
                isSpeaking ? "is-speaking" : "",
                memo === "suspect" ? "is-suspect" : "",
                memo === "cleared" ? "is-cleared" : "",
              ]
                .filter(Boolean)
                .join(" ");

              const roleCardCls = [
                "seat-role-card",
                isPlayerMaster ? "is-master" : "",
                isGuesser ? "is-guesser" : "",
                isRevealedInsider ? "is-insider-revealed" : "",
              ]
                .filter(Boolean)
                .join(" ");

              const cardSymbol = isPlayerMaster
                ? "M"
                : isRevealedInsider
                ? "!"
                : isGuesser || hasVoted
                ? "✓"
                : "✦";

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onCycleMemo(p.id)}
                  className={unitCls}
                  style={
                    {
                      "--arc-y": `${arc.y}px`,
                      "--arc-rot": `${arc.rot}deg`,
                    } as CSSProperties
                  }
                  title={
                    p.id === currentPlayerId
                      ? `${p.name} (คุณ) — แตะเพื่อปักหมุด/โน้ตส่วนตัว`
                      : `แตะชื่อ ${p.name} เพื่อปักหมุดน่าสงสัย / ปลดล็อก`
                  }
                >
                  <div className="seat-placard">
                    {memo === "suspect" && (
                      <span
                        className="seat-pin-badge"
                        title="ปักหมุดน่าสงสัย"
                      >
                        🔍
                      </span>
                    )}
                    {memo === "cleared" && (
                      <span
                        className="seat-pin-badge is-cleared"
                        title="น่าจะบริสุทธิ์"
                      >
                        ✓
                      </span>
                    )}

                    <span className="seat-avatar font-ui">{initial}</span>
                    <span className="seat-name font-ui">{p.name}</span>

                    {isSpeaking && (
                      <span
                        className="seat-wave-group"
                        title="กำลังขอจังหวะพูดใน Discord"
                      >
                        <span className="wave-bar" />
                        <span className="wave-bar" />
                        <span className="wave-bar" />
                      </span>
                    )}
                  </div>

                  <div
                    className={roleCardCls}
                    title={
                      isPlayerMaster
                        ? "Master ประจำรอบ"
                        : "ไพ่บทบาทคว่ำหน้า"
                    }
                  >
                    <span style={{ position: "relative", zIndex: 1 }}>
                      {cardSymbol}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </header>

        {/* ================================================================
             MAIN PLAY WRAPPER (Splits side-by-side on Mobile Landscape)
             ================================================================ */}
        <div className="main-play-wrapper">
          {/* ==============================================================
               ZONE 2: CENTER STITCHED PLAYMAT (4 TACTILE PROPS)
               ============================================================== */}
          <section className="playmat-frame" aria-label="โต๊ะเล่นเกมกลาง">
            <span className="playmat-corner pc-tl" aria-hidden="true" />
            <span className="playmat-corner pc-tr" aria-hidden="true" />
            <span className="playmat-corner pc-bl" aria-hidden="true" />
            <span className="playmat-corner pc-br" aria-hidden="true" />

            {/* Floating Stamp Feedback Anchor */}
            <div className="floating-stamp-layer" aria-live="polite">
              {floatingStamp && (
                <div key={floatingStamp.key} className="floating-stamp">
                  <div
                    className={`floating-stamp-box font-ui is-${floatingStamp.ans}`}
                  >
                    {floatingStamp.ans === "yes"
                      ? "✓ ใช่ (YES)"
                      : floatingStamp.ans === "no"
                      ? "✗ ไม่ใช่ (NO)"
                      : "? ไม่รู้"}
                  </div>
                </div>
              )}
            </div>

            <div className="playmat-grid">
              {/* PROP 1: 3D STACKED DRAW DECK */}
              <div className="prop-draw-deck">
                <span className="prop-kicker font-mono-sp">กองไพ่คำศัพท์</span>
                <div className="draw-deck-stack" title={deckMeta.name}>
                  <span className="draw-deck-code font-mono-sp">DRAW DECK</span>
                  <strong className="draw-deck-name font-ui">
                    {deckMeta.name}
                  </strong>
                  <span className="draw-deck-divider" />
                  <span className="draw-deck-count font-mono-sp">
                    {deckCount} ใบ
                  </span>
                </div>
              </div>

              {/* PROP 2A: HERO 3D SECRET WORD CARD (PHASE I & II) */}
              {!isVoteOrVerdict && (
                <div className="prop-secret-card">
                  <div className="secret-card-head">
                    <span className="prop-kicker font-mono-sp">
                      คำลับประจำรอบ
                    </span>
                    {role === "insider" && (
                      <span className="insider-covert-badge font-ui">
                        แอบดูคำลับ (Insider)
                      </span>
                    )}
                  </div>

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={handleSecretCardToggle}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSecretCardToggle();
                      }
                    }}
                    className={`secret-card-scene ${
                      isCardFlipped && canPeekCard ? "is-flipped" : ""
                    } ${lockShaking ? "animate-lock-shake" : ""}`}
                    aria-label={
                      canPeekCard
                        ? "การ์ดคำลับ แตะเพื่อพลิกดูหรือซ่อน"
                        : "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน"
                    }
                  >
                    <div className="secret-card-inner">
                      {/* CARD BACK */}
                      <div className="secret-card-face secret-card-back">
                        <svg
                          className="secret-card-back-svg"
                          viewBox="0 0 180 250"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="10"
                            y="10"
                            width="160"
                            height="230"
                            rx="6"
                            stroke="#D9A441"
                            strokeOpacity="0.65"
                            strokeWidth="1.2"
                          />
                          <polygon
                            points="90,26 154,125 90,224 26,125"
                            stroke="#D9A441"
                            strokeOpacity="0.28"
                            strokeWidth="1"
                          />
                          <g transform="translate(90, 74)">
                            <polygon
                              points="0,-24 26,14 -26,14"
                              fill="#18060A"
                              fillOpacity="0.45"
                              stroke="#F2CB78"
                              strokeWidth="1.3"
                            />
                            <path
                              d="M-15 3 Q0 -8 15 3 Q0 14 -15 3 Z"
                              fill="#F5EFE4"
                            />
                            <circle cx="0" cy="3" r="5" fill="#C82333" />
                            <circle cx="0" cy="3" r="2.2" fill="#1C1917" />
                          </g>
                        </svg>

                        <div className="classified-stamp">
                          <span className="classified-stamp-text font-mono-sp">
                            CLASSIFIED
                          </span>
                        </div>

                        <p className="card-back-prompt font-ui">
                          {canPeekCard ? (
                            <>
                              กดค้างหรือแตะ
                              <br />
                              เพื่อพลิกดูคำลับ
                            </>
                          ) : (
                            <>
                              🔒 ล็อกคำลับ
                              <br />
                              (สำหรับชาวบ้าน)
                            </>
                          )}
                        </p>

                        {canPeekCard && (
                          <span className="peel-corner" aria-hidden="true" />
                        )}
                      </div>

                      {/* CARD FRONT */}
                      <div className="secret-card-face secret-card-front">
                        <div className="secret-front-head font-mono-sp">
                          <span>SECRET WORD</span>
                          <span className="secret-front-case">#{caseStr}</span>
                        </div>

                        <div className="secret-front-mid">
                          <span className="secret-cat-pill font-ui">
                            {secret?.category ?? deckMeta.name}
                          </span>
                          <div className="secret-word-text font-ui">
                            {secret?.word ?? "???"}
                          </div>
                        </div>

                        <div className="secret-front-foot">
                          {isMaster &&
                          isPhase1 &&
                          !room.skipUsed &&
                          room.signals.length === 0 ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={(e) => {
                                e.stopPropagation();
                                playTactileSound("flip", soundEnabled);
                                onAction("skip_word");
                              }}
                              className="skip-word-btn font-ui"
                            >
                              ↻ เปลี่ยนคำลับ (Skip)
                            </button>
                          ) : (
                            <span className="secret-role-note font-ui">
                              {role === "master"
                                ? "MASTER • ตอบ ใช่ / ไม่ใช่ / ไม่รู้"
                                : "INSIDER • ชี้นำอย่างแนบเนียน"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {canPeekCard && (
                    <button
                      type="button"
                      onClick={handleSecretCardToggle}
                      className="secret-card-helper font-ui"
                    >
                      แตะเพื่อพลิกดู / ซ่อนคำลับ
                    </button>
                  )}
                </div>
              )}

              {/* PROP 2B: CASE EVIDENCE (VOTE A / VOTE B / VERDICT / TIMEOUT) */}
              {isVoteOrVerdict && (
                <div className="case-evidence-wrap">
                  <span className="prop-kicker font-mono-sp">
                    CASE EVIDENCE
                  </span>
                  <div className="case-summary-pair">
                    <div className="suspect-spotlight-card">
                      <span className="spotlight-tag font-mono-sp">
                        {spotlightTag}
                      </span>
                      <div className="spotlight-avatar font-ui">
                        {spotlightPlayer
                          ? Array.from(spotlightPlayer.name)[0]
                          : "?"}
                      </div>
                      <strong className="spotlight-name font-ui">
                        {spotlightPlayer
                          ? spotlightPlayer.name
                          : "ไม่มีผู้ทายถูก"}
                      </strong>
                    </div>

                    <div className="revealed-word-card">
                      <span className="revealed-badge font-mono-sp">
                        คำลับที่เฉลย
                      </span>
                      <strong className="revealed-word-text font-ui">
                        {revealedWord}
                      </strong>
                      <span className="revealed-cat">{revealedCat}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* PROP 3: DIEGETIC BRASS HOURGLASS CENTERPIECE */}
              <div className="prop-hourglass">
                <div
                  className={`hourglass-coaster ${
                    isLowTime ? "is-low-time" : ""
                  }`}
                >
                  <svg
                    className="timer-ring-svg"
                    viewBox="0 0 144 144"
                    aria-hidden="true"
                  >
                    <circle
                      cx="72"
                      cy="72"
                      r="65"
                      fill="none"
                      stroke="rgba(217, 164, 65, 0.18)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="72"
                      cy="72"
                      r="65"
                      fill="none"
                      stroke={isLowTime ? "#D92B3A" : "#D9A441"}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={dashOffset.toFixed(1)}
                      style={{
                        transition:
                          "stroke-dashoffset 0.35s linear, stroke 0.3s ease",
                      }}
                    />
                  </svg>

                  <svg
                    className={`hourglass-svg ${isPhase2 ? "is-flipped" : ""} ${
                      isTimerPaused ? "is-paused" : ""
                    }`}
                    viewBox="0 0 64 64"
                    fill="none"
                    aria-hidden="true"
                  >
                    <rect
                      x="14"
                      y="6"
                      width="36"
                      height="4.5"
                      rx="2"
                      fill="#D9A441"
                    />
                    <rect
                      x="14"
                      y="53.5"
                      width="36"
                      height="4.5"
                      rx="2"
                      fill="#D9A441"
                    />
                    <rect
                      x="17"
                      y="10"
                      width="2.5"
                      height="44"
                      fill="#9A6D1F"
                    />
                    <rect
                      x="44.5"
                      y="10"
                      width="2.5"
                      height="44"
                      fill="#9A6D1F"
                    />
                    <path
                      d="M21 11 H43 C43 22 34 28 34 32 C34 36 43 42 43 53 H21 C21 42 30 36 30 32 C30 28 21 22 21 11 Z"
                      fill="#1D0B0F"
                      stroke="#F5EFE4"
                      strokeOpacity="0.55"
                      strokeWidth="1.4"
                    />
                    <path
                      d="M24 19 Q32 22 40 19 C38 25 33 29 32 31 C31 29 26 25 24 19 Z"
                      fill="#F2CB78"
                    />
                    <path
                      d="M23 52 C26 45 29 41 32 40 C35 41 38 45 41 52 Z"
                      fill="#D9A441"
                    />
                    <circle
                      cx="32"
                      cy="31"
                      r="1.2"
                      fill="#F2CB78"
                      className="sand-p1"
                    />
                    <circle
                      cx="31.5"
                      cy="31"
                      r="1"
                      fill="#D9A441"
                      className="sand-p2"
                    />
                    <circle
                      cx="32.5"
                      cy="31"
                      r="1.1"
                      fill="#FFF3C4"
                      className="sand-p3"
                    />
                  </svg>
                </div>

                <div className="timer-digits-wrap">
                  <div
                    className={`timer-digits font-mono-sp ${
                      isLowTime ? "is-low" : ""
                    }`}
                  >
                    {formatMMSS(isPhase1 || isPhase2 ? remainingSec : 0)}
                  </div>
                  <span className="timer-sub-label font-ui">
                    {timerSubLabel}
                  </span>

                  {isPhase2 && (isMaster || isHost) && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("start_vote")}
                      className="pass-vote-pill font-mono-sp"
                    >
                      Pass → โหวต
                    </button>
                  )}
                </div>

                {/* Mobile Landscape Drawer Trigger */}
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(true);
                    playTactileSound("flip", soundEnabled);
                  }}
                  className="ml-only-el drawer-pill-btn is-ml font-ui"
                >
                  <span>📋 บันทึกคดี ({room.signals.length})</span>
                </button>
              </div>

              {/* PROP 4: TACTILE EVIDENCE CLIPBOARD */}
              <div className="prop-clipboard">
                <div className="evidence-notepad">
                  <svg
                    className="notepad-paperclip"
                    viewBox="0 0 32 52"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M23 14V36C23 41.5228 18.5228 46 13 46C7.47715 46 3 41.5228 3 36V12C3 7.58172 6.58172 4 11 4C15.4183 4 19 7.58172 19 12V33C19 36.3137 16.3137 39 13 39C9.68629 39 7 36.3137 7 33V15"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                    />
                  </svg>

                  <div className="notepad-header">
                    <span className="notepad-title font-ui">
                      บันทึกการสืบสวน
                    </span>
                    <span className="notepad-case font-mono-sp">#{caseStr}</span>
                  </div>

                  <div className="notepad-list">{renderNotepadRows()}</div>
                </div>
              </div>

              {/* Mobile Portrait Case Note Drawer Trigger */}
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(true);
                  playTactileSound("flip", soundEnabled);
                }}
                className="mp-only-el drawer-pill-btn font-ui"
              >
                <span>📋 บันทึกคดี ({room.signals.length})</span>
              </button>
            </div>
          </section>

          {/* ================================================================
               ZONE 3: RECESSED TABLE-RIM STAMP TRAY
               ================================================================ */}
          <section className="table-rim-tray" aria-label="แผงควบคุมคำตอบ">
            {/* PHASE I — MASTER POV */}
            {isPhase1 && isMaster && (
              <div className="master-tray-layout">
                <div className="answer-tiles-group">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("stamp", { answer: "yes" })}
                    className={`answer-tile tile-yes ${
                      depressedKey === "yes" ? "is-pressed" : ""
                    }`}
                  >
                    <span className="desktop-keycap tile-keycap font-mono-sp">
                      [1]
                    </span>
                    <span className="tile-symbol is-yes">✓</span>
                    <span className="tile-label font-ui">ใช่ (YES)</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("stamp", { answer: "no" })}
                    className={`answer-tile tile-no ${
                      depressedKey === "no" ? "is-pressed" : ""
                    }`}
                  >
                    <span className="desktop-keycap tile-keycap font-mono-sp">
                      [2]
                    </span>
                    <span className="tile-symbol is-no">✗</span>
                    <span className="tile-label font-ui">ไม่ใช่ (NO)</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("stamp", { answer: "maybe" })}
                    className={`answer-tile tile-unknown ${
                      depressedKey === "maybe" ? "is-pressed" : ""
                    }`}
                  >
                    <span className="desktop-keycap tile-keycap font-mono-sp">
                      [3]
                    </span>
                    <span className="tile-symbol is-unknown">?</span>
                    <span className="tile-label font-ui">ไม่รู้</span>
                  </button>
                </div>

                <div className="tray-divider" />

                <div className="wax-seal-wrap">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onSetPickingGuesser(true)}
                    className={`wax-seal-btn ${
                      depressedKey === "found" ? "is-pressed" : ""
                    }`}
                    title="กดเมื่อมีคนพูดคำลับถูกใน Discord"
                  >
                    <span className="wax-seal-icon">🎯</span>
                    <span className="wax-seal-label font-ui">ทายถูกแล้ว!</span>
                  </button>
                  <span className="desktop-keycap wax-keycap font-mono-sp">
                    [ENTER]
                  </span>
                </div>
              </div>
            )}

            {/* PHASE I — INSIDER / COMMONER POV */}
            {isPhase1 && !isMaster && (
              <div className="non-master-tray">
                <div className="non-master-hint-row">
                  <span style={{ fontSize: "18px" }}>
                    {role === "insider" ? "👁️" : "🔍"}
                  </span>
                  <p className="non-master-hint-text font-ui">
                    {role === "insider"
                      ? "คุณคือ Insider — คอยชี้นำอย่างแนบเนียน (แตะชื่อเพื่อนด้านบนเพื่อปักหมุด)"
                      : "แตะที่ชื่อเพื่อนด้านบนเพื่อปักหมุดคนน่าสงสัย"}
                  </p>
                </div>
                <div className="tray-action-row">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("ping_hand")}
                    className="tray-pill-btn is-amber font-ui"
                  >
                    <span>✋</span>
                    <span>ขอจังหวะถาม</span>
                    <span className="desktop-keycap font-mono-sp" style={{ fontSize: "10px", opacity: 0.75 }}>
                      [SPC]
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* PHASE II — INTERROGATION */}
            {isPhase2 && (
              <div className="non-master-tray">
                <div className="non-master-hint-row">
                  <span style={{ fontSize: "18px" }}>🔥</span>
                  <p className="non-master-hint-text font-ui">
                    <strong>{guesser?.name ?? "ผู้เล่น"}</strong> ทายคำถูกแล้ว!
                    ถกเถียงจับพิรุธใน Discord ก่อนหมดเวลา
                  </p>
                </div>
                <div className="tray-action-row">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("ping_hand")}
                    className="tray-pill-btn is-amber font-ui"
                  >
                    <span>✋</span>
                    <span>ขอพูดแย้ง</span>
                  </button>
                  {(isMaster || isHost) && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("start_vote")}
                      className="tray-pill-btn is-crimson font-ui"
                    >
                      <span>⚖</span>
                      <span>เข้าสู่โหวตทันที</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* VOTE A */}
            {room.status === "voteA" && (
              <div className="non-master-tray">
                <div className="non-master-hint-row">
                  <span style={{ fontSize: "18px" }}>⚖️</span>
                  <p className="non-master-hint-text font-ui">
                    โหวต 1/2: สงสัยว่า{" "}
                    <strong>&ldquo;{guesser?.name ?? ""}&rdquo;</strong> คือ
                    Insider ใช่หรือไม่? ({room.voteASubmittedIds.length}/
                    {room.players.length})
                  </p>
                </div>
                <div className="tray-action-row">
                  {hasVotedA ? (
                    <span className="tray-pill-btn is-muted font-ui">
                      ✓ ลงคะแนนแล้ว รอเพื่อนที่เหลือ...
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onAction("vote_a", { suspect: true })}
                        className="tray-pill-btn is-no font-ui"
                      >
                        ! ใช่ — สงสัย
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onAction("vote_a", { suspect: false })}
                        className="tray-pill-btn is-yes font-ui"
                      >
                        ✓ ไม่ใช่ — รอด
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* VOTE B */}
            {room.status === "voteB" && !room.tieCandidates && (
              <div className="non-master-tray">
                <div className="non-master-hint-row">
                  <span style={{ fontSize: "18px" }}>👉</span>
                  <p className="non-master-hint-text font-ui">
                    โหวต 2/2: {guesser?.name ?? ""} รอดแล้ว — ชี้ตัวผู้ต้องสงสัย (
                    {room.voteBSubmittedIds.length}/{room.players.length})
                  </p>
                </div>
                <div className="tray-action-row">
                  {hasVotedB ? (
                    <span className="tray-pill-btn is-muted font-ui">
                      ✓ ชี้ตัวแล้ว รอเพื่อนที่เหลือ...
                    </span>
                  ) : (
                    room.players
                      .filter(
                        (p) =>
                          p.id !== room.masterId && p.id !== room.guesserId
                      )
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            onAction("vote_b", { targetId: p.id })
                          }
                          className="tray-pill-btn is-no font-ui"
                        >
                          ☞ {p.name}
                        </button>
                      ))
                  )}
                </div>
              </div>
            )}

            {/* VOTE B — TIE BREAKER */}
            {room.status === "voteB" && room.tieCandidates && (
              <div className="non-master-tray">
                <div className="non-master-hint-row">
                  <span style={{ fontSize: "18px" }}>⚖️</span>
                  <p className="non-master-hint-text font-ui">
                    คะแนนโหวตเสมอกัน! ผู้ทายคำถูก ({guesser?.name ?? ""})
                    เป็นผู้ชี้ขาด
                  </p>
                </div>
                <div className="tray-action-row">
                  {currentPlayerId === room.guesserId ? (
                    room.tieCandidates.map((cid) => {
                      const cand = room.players.find((pl) => pl.id === cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            onAction("tie_break", { targetId: cid })
                          }
                          className="tray-pill-btn is-crimson font-ui"
                        >
                          ⚖ ชี้ขาด {cand?.name ?? ""}
                        </button>
                      );
                    })
                  ) : (
                    <span className="tray-pill-btn is-muted font-ui">
                      รอ {guesser?.name ?? ""} ชี้ขาดผล...
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* VERDICT / TIMEOUT */}
            {(room.status === "verdict" || room.status === "timeout") &&
              room.verdict && (
                <div className="non-master-tray">
                  <div className="non-master-hint-row">
                    <span style={{ fontSize: "18px" }}>
                      {room.verdict.winners === "citizens"
                        ? "🏆"
                        : room.verdict.winners === "insider"
                        ? "🕵️"
                        : "⏳"}
                    </span>
                    <p className="non-master-hint-text font-ui">
                      <strong>{room.verdict.title}</strong> —{" "}
                      {room.verdict.detail}
                    </p>
                  </div>
                  <div className="tray-action-row">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        playTactileSound("shuffle", soundEnabled);
                        onAction("start_round");
                      }}
                      className="tray-pill-btn is-amber font-ui"
                    >
                      ↻ เริ่มตารอบถัดไป
                    </button>
                  </div>
                </div>
              )}
          </section>
        </div>
      </div>

      {/* ====================================================================
           MOBILE SLIDE-UP CASE NOTE DRAWER OVERLAY
           ==================================================================== */}
      {drawerOpen && (
        <div
          className="gp-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="gp-drawer-card">
            <div className="gp-drawer-head">
              <div>
                <span
                  className="font-mono-sp"
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    color: "#C82333",
                  }}
                >
                  CASE #{caseStr}
                </span>
                <h3
                  className="font-ui"
                  style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}
                >
                  บันทึกการสืบสวนทั้งหมด
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="gp-close-btn"
                aria-label="ปิดหน้าต่าง"
              >
                ✕
              </button>
            </div>
            <div className="notepad-list" style={{ maxHeight: "none", flex: 1 }}>
              {renderNotepadRows()}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
           MASTER GUESSER PICKER MODAL ("ทายถูกแล้ว!")
           ==================================================================== */}
      {isPhase1 && isMaster && pickingGuesser && (
        <div
          className="gp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="เลือกผู้ที่พูดคำลับถูก"
          onClick={(e) => {
            if (e.target === e.currentTarget) onSetPickingGuesser(false);
          }}
        >
          <div className="gp-guesser-card">
            <div className="gp-drawer-head" style={{ borderBottomColor: "rgba(28,25,23,0.12)" }}>
              <div>
                <span
                  className="font-mono-sp"
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    color: "#227A5B",
                  }}
                >
                  PHASE I COMPLETE
                </span>
                <h3
                  className="font-ui"
                  style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}
                >
                  ใครเป็นผู้พูดคำลับถูกใน Discord?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSetPickingGuesser(false)}
                className="gp-close-btn"
                aria-label="ยกเลิก"
              >
                ✕
              </button>
            </div>

            <p
              className="font-body"
              style={{
                margin: "6px 0 0",
                fontSize: "13px",
                color: "#5C544E",
              }}
            >
              เลือกชื่อผู้เล่นที่ทายคำลับถูกเพื่อพลิกนาฬิกาเข้าสู่ Phase II (จับผิด Insider)
            </p>

            <div className="gp-guesser-grid">
              {room.players
                .filter((p) => p.id !== room.masterId)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      onSetPickingGuesser(false);
                      onAction("word_found", { guesserId: p.id });
                    }}
                    className="gp-guesser-btn font-ui"
                  >
                    <span>✓</span>
                    <span>{p.name}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
