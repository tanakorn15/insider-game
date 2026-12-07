"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  validateKickTarget,
} from "@/lib/roomRules";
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
  const router = useRouter();
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [hasPeekedRole, setHasPeekedRole] = useState(false);
  const [roleCardShaking, setRoleCardShaking] = useState(false);
  const [roleToast, setRoleToast] = useState<string | null>(null);
  const roleToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lockShaking, setLockShaking] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hourglassFlipped, setHourglassFlipped] = useState(true);
  const [circledClues, setCircledClues] = useState<Record<number, boolean>>({});
  const [pickingKickTarget, setPickingKickTarget] = useState(false);

  // Vote 1 & Vote 2 local pre-confirm selections
  const [v1Choice, setV1Choice] = useState<"suspect" | "clear" | null>(null);
  const [v2TargetId, setV2TargetId] = useState<string | null>(null);
  const [verdictRevealed, setVerdictRevealed] = useState(false);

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

  const isRoleReveal = room.status === "roleReveal";
  const isPhase1 = room.status === "phase1";
  const isPhase2 = room.status === "phase2";
  const isVoteA = room.status === "voteA";
  const isVoteB = room.status === "voteB";
  const isVerdict = room.status === "verdict" || room.status === "timeout";

  const role = secret?.role ?? "commoner";
  const canPeekCard = role === "master" || role === "insider";

  // Reset per-phase local states & trigger dramatic verdict flip
  useEffect(() => {
    setIsCardFlipped(false);
    if (room.status === "roleReveal") {
      setHasPeekedRole(false);
      setRoleToast(null);
      setCircledClues({});
      setV1Choice(null);
      setV2TargetId(null);
      setVerdictRevealed(false);
    } else if (room.status === "phase1") {
      setCircledClues({});
      setV1Choice(null);
      setV2TargetId(null);
      setVerdictRevealed(false);
    } else if (room.status === "phase2") {
      setHourglassFlipped(true);
    } else if (room.status === "voteA") {
      setV1Choice(null);
      setV2TargetId(null);
    } else if (room.status === "voteB") {
      setV2TargetId(null);
    } else if (room.status === "verdict" || room.status === "timeout") {
      setVerdictRevealed(false);
      const t = setTimeout(() => setVerdictRevealed(true), 140);
      return () => clearTimeout(t);
    }
  }, [room.caseNumber, room.skipUsed, room.status]);

  useEffect(() => {
    return () => {
      if (roleToastTimerRef.current) clearTimeout(roleToastTimerRef.current);
    };
  }, []);

  // Reset tie-break local target when entering tieCandidates
  useEffect(() => {
    if (room.tieCandidates) {
      setV2TargetId(null);
    }
  }, [room.tieCandidates]);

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

  // Sound cues on phase transitions
  useEffect(() => {
    if (prevStatusRef.current === "roleReveal" && room.status === "phase1") {
      playTactileSound("chime", soundEnabled);
    }
    if (prevStatusRef.current === "phase1" && room.status === "phase2") {
      playTactileSound("chime", soundEnabled);
    }
    if (
      prevStatusRef.current !== room.status &&
      (room.status === "verdict" || room.status === "timeout")
    ) {
      playTactileSound("reveal", soundEnabled);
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

  const isPhase2Paused = isPhase2 && room.phase2PausedAt != null;
  const isCritical =
    (isPhase2 && remainingSec <= 20) ||
    (isPhase1 && remainingSec > 0 && remainingSec <= 60);
  const isTimerPaused =
    (!isPhase1 && !isPhase2) || isPhase2Paused || remainingSec <= 0;

  const timerSubLabel = isPhase1
    ? isCritical
      ? "เวลาใกล้หมดแล้ว!"
      : "กำลังสืบหาคำลับ"
    : isPhase2
    ? isPhase2Paused
      ? "พักเวลาสอบสวนชั่วคราว"
      : isCritical
      ? "ใกล้หมดเวลาสอบสวนแล้ว!"
      : "เวลาจับผิด (เท่าเวลาที่ใช้ทาย)"
    : "ลงคะแนนตัดสิน";

  const phasePillLabel = isRoleReveal
    ? "เตรียมตัว // เปิดไพ่บทบาท"
    : isPhase1
    ? "ช่วงที่ 1 // สืบหาคำลับ"
    : isPhase2
    ? "ช่วงที่ 2 // สอบสวนจับผิด"
    : isVoteA
    ? "โหวต 1 // ตัดสินผู้ทายถูก"
    : isVoteB
    ? "โหวต 2 // ชี้ตัว INSIDER"
    : "VERDICT // เปิดไพ่เฉลยคดี";

  const phasePillTone =
    isRoleReveal || isVerdict
      ? "is-brass"
      : isPhase2 || isVoteA || isVoteB
      ? "is-crimson"
      : "";

  const roleReadyIds = room.roleReadyIds ?? [];
  const isSelfRoleReady = roleReadyIds.includes(currentPlayerId);

  const revealMeta =
    role === "master"
      ? {
          en: "MASTER",
          th: "ผู้กุมคำลับ",
          themeClass: "theme-master",
          wordSlipClass: "is-master",
          badgeText: "ROLE: MASTER • ผู้คุมเกม",
          heading: "คุณคือ MASTER (ผู้กุมคำลับ)",
          mission:
            "คุณรู้คำลับประจำรอบ ตอบคำถามของเพื่อนได้แค่ “ใช่ / ไม่ใช่ / ไม่รู้” และคอยจับตาดูว่าใครคือไส้ศึก!",
          wordLabel: "คำลับประจำรอบ",
          wordValue: secret?.word ?? "...",
        }
      : role === "insider"
      ? {
          en: "INSIDER",
          th: "ไส้ศึกแฝงตัว",
          themeClass: "theme-insider",
          wordSlipClass: "is-insider",
          badgeText: "ROLE: INSIDER • ความลับสูงสุด",
          heading: "คุณคือ INSIDER (ไส้ศึกแฝงตัว)",
          mission:
            "คุณแอบรู้คำลับ! จงช่วยชี้นำให้เพื่อนทายคำลับให้ทันเวลา โดยทำตัวให้เนียนที่สุดอย่าให้ถูกจับได้",
          wordLabel: "คำลับที่คุณแอบรู้",
          wordValue: secret?.word ?? "...",
        }
      : {
          en: "COMMONER",
          th: "ชาวบ้านผู้สืบสวน",
          themeClass: "theme-commoner",
          wordSlipClass: "",
          badgeText: "ROLE: COMMONER • ทีมสืบสวน",
          heading: "คุณคือ COMMONER (ชาวบ้าน)",
          mission:
            "ช่วยกันถามคำถาม Master เพื่อทายคำลับให้ทันเวลา แล้วร่วมกันจับผิดว่าใครแอบรู้คำลับอยู่ก่อนแล้ว!",
          wordLabel: "คำลับประจำรอบ",
          wordValue: "??? (ยังไม่รู้)",
        };

  function showRoleToast(msg: string) {
    setRoleToast(msg);
    if (roleToastTimerRef.current) clearTimeout(roleToastTimerRef.current);
    roleToastTimerRef.current = setTimeout(() => setRoleToast(null), 1800);
  }

  function handleRoleRevealFlip() {
    setIsCardFlipped((prev) => {
      const next = !prev;
      if (next) setHasPeekedRole(true);
      return next;
    });
    playTactileSound("flip", soundEnabled);
  }

  function handleConfirmRoleReady() {
    if (busyAction || isSelfRoleReady) return;
    if (!hasPeekedRole) {
      setRoleCardShaking(false);
      requestAnimationFrame(() => setRoleCardShaking(true));
      playTactileSound("lock", soundEnabled);
      showRoleToast("กรุณาเปิดดูไพ่บทบาทก่อนกดพร้อม!");
      return;
    }
    setIsCardFlipped(false);
    playTactileSound("stamp", soundEnabled);
    onAction("confirm_role_ready");
  }

  const pingActive = Boolean(
    room.pingedPlayerId && nowMs < room.pingExpiresAt
  );
  const isSelfRaisingHand =
    pingActive && room.pingedPlayerId === currentPlayerId;
  const reversedSignals = [...room.signals].reverse();

  const readyToVoteIds = room.readyToVoteIds ?? [];
  const isSelfReadyVote = readyToVoteIds.includes(currentPlayerId);
  const nonMasterCount = Math.max(
    1,
    room.players.filter((p) => !p.isBot && p.id !== room.masterId).length
  );

  const activeKickVote =
    room.kickVote && nowMs < room.kickVote.expiresAt ? room.kickVote : null;
  const kickEligibleVoters = activeKickVote
    ? getEligibleKickVoterIds(room.players, activeKickVote.targetId)
    : [];
  const kickMajority = activeKickVote
    ? getKickMajorityCount(kickEligibleVoters.length)
    : 1;
  const kickSecLeft = activeKickVote
    ? Math.max(0, Math.ceil((activeKickVote.expiresAt - nowMs) / 1000))
    : 0;
  const kickableTargets = room.players.filter(
    (p) => p.id !== currentPlayerId && p.id !== room.hostId
  );
  const canVoteKickNow = Boolean(
    activeKickVote &&
      kickEligibleVoters.includes(currentPlayerId) &&
      !activeKickVote.yesIds.includes(currentPlayerId) &&
      !activeKickVote.noIds.includes(currentPlayerId)
  );
  const showSystemNotice = Boolean(
    room.systemNotice &&
      room.systemNoticeAt &&
      nowMs - room.systemNoticeAt < 15_000
  );

  const masterPlayer = room.players.find((p) => p.id === room.masterId);
  const guesser = room.players.find((p) => p.id === room.guesserId);

  let insiderIdRevealed: string | null = null;
  let insiderPlayerRevealed = null;
  if (isVerdict && room.verdict) {
    const insiderEntry = Object.entries(room.verdict.rolesByPlayerId).find(
      ([, r]) => r === "insider"
    );
    insiderIdRevealed = insiderEntry?.[0] ?? null;
    insiderPlayerRevealed = insiderIdRevealed
      ? room.players.find((p) => p.id === insiderIdRevealed) ?? null
      : null;
  }

  const revealedWord = room.verdict?.word ?? secret?.word ?? "—";
  const revealedCat = room.verdict?.category ?? secret?.category ?? "";

  const hasVotedA = room.voteASubmittedIds.includes(currentPlayerId);
  const hasVotedB = room.voteBSubmittedIds.includes(currentPlayerId);

  // Vote 2 candidate list
  const vote2Candidates = room.tieCandidates
    ? room.players.filter((p) => room.tieCandidates?.includes(p.id))
    : room.players.filter(
        (p) => p.id !== room.masterId && p.id !== room.guesserId
      );

  const selectedV2Candidate = vote2Candidates.find((p) => p.id === v2TargetId);
  const canPickV2 =
    isVoteB &&
    (room.tieCandidates
      ? currentPlayerId === room.guesserId
      : !hasVotedB);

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

  function handleToggleClueCircle(num: number) {
    setCircledClues((prev) => ({ ...prev, [num]: !prev[num] }));
    playTactileSound("scratch", soundEnabled);
  }

  function handleFlipHourglassVisual() {
    if (!isPhase2) return;
    setHourglassFlipped((prev) => !prev);
    playTactileSound("flip", soundEnabled);
  }

  function handleConfirmVoteA() {
    if (!v1Choice || hasVotedA || busyAction) return;
    playTactileSound("stamp", soundEnabled);
    onAction("vote_a", { suspect: v1Choice === "suspect" });
  }

  function handleConfirmVoteB() {
    if (!v2TargetId || !canPickV2 || busyAction) return;
    playTactileSound("stamp", soundEnabled);
    if (room.tieCandidates) {
      onAction("tie_break", { targetId: v2TargetId });
    } else {
      onAction("vote_b", { targetId: v2TargetId });
    }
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

    if (isPhase2) {
      return reversedSignals.map((sig) => {
        const isCircled = Boolean(circledClues[sig.num]);
        return (
          <div
            key={sig.num}
            role="button"
            tabIndex={0}
            onClick={() => handleToggleClueCircle(sig.num)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleToggleClueCircle(sig.num);
              }
            }}
            className={`clue-row ${isCircled ? "is-circled" : ""}`}
            title="แตะเพื่อวงจุดน่าสงสัยด้วยหมึกแดง"
          >
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span
                className="notepad-q font-mono-sp"
                style={{ width: "24px" }}
              >
                Q{sig.num}
              </span>
              {renderStampBadge(sig.answer, false)}
            </div>
            <div
              className="font-mono-sp"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "4px",
                fontSize: "10.5px",
                color: "rgba(28, 25, 23, 0.65)",
              }}
            >
              <span>{sig.timeStr}</span>
              {isCircled && <span className="clue-circled-dot">●</span>}
            </div>
          </div>
        );
      });
    }

    return reversedSignals.map((sig, idx) => (
      <div key={sig.num} className="notepad-row">
        <span className="notepad-q font-mono-sp">Q{sig.num}</span>
        {renderStampBadge(sig.answer, animateNewestRow && idx === 0)}
        <span className="notepad-time font-mono-sp">{sig.timeStr}</span>
      </div>
    ));
  }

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
                disabled={
                  busyAction ||
                  Boolean(activeKickVote) ||
                  kickableTargets.length === 0
                }
                onClick={() => {
                  setPickingKickTarget(true);
                  playTactileSound("flip", soundEnabled);
                }}
                className="gp-kick-btn font-ui"
                title={
                  kickableTargets.length === 0
                    ? "ไม่มีผู้เล่นที่สามารถโหวตเตะได้"
                    : "เสนอโหวตเตะผู้เล่น"
                }
              >
                {activeKickVote ? "⏳ กำลังโหวตเตะ" : "👢 โหวตเตะ"}
              </button>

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

              <div className={`phase-status-pill ${phasePillTone}`}>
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

          {showSystemNotice && (
            <div className="gp-status-banner is-notice font-ui" role="status">
              <span>📣 {room.systemNotice}</span>
            </div>
          )}

          {activeKickVote && (
            <div
              className="gp-status-banner is-kick-vote font-ui"
              role="dialog"
              aria-label="โหวตเตะผู้เล่น"
            >
              <span>
                🚨 <strong>{activeKickVote.initiatedByName}</strong> เสนอโหวตเตะ{" "}
                <strong>{activeKickVote.targetName}</strong>{" "}
                <span className="font-mono-sp" style={{ color: "#F2CB78" }}>
                  ({activeKickVote.yesIds.length}/{kickMajority} เสียง •{" "}
                  {kickSecLeft}s)
                </span>
              </span>
              <div className="gp-banner-actions">
                {canVoteKickNow ? (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        playTactileSound("stamp", soundEnabled);
                        onAction("cast_kick_vote", { approve: true });
                      }}
                      className="gp-banner-btn is-yes font-ui"
                    >
                      ✓ เห็นด้วยเตะ
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        playTactileSound("flip", soundEnabled);
                        onAction("cast_kick_vote", { approve: false });
                      }}
                      className="gp-banner-btn is-no font-ui"
                    >
                      ✗ ไม่เห็นด้วย
                    </button>
                  </>
                ) : activeKickVote.targetId === currentPlayerId ? (
                  <span className="font-mono-sp" style={{ fontSize: "11px", color: "#FECACA" }}>
                    กำลังโหวตเกี่ยวกับคุณ...
                  </span>
                ) : (
                  <span className="font-mono-sp" style={{ fontSize: "11px", color: "#FDE68A" }}>
                    ✓ ลงคะแนนแล้ว — รอเพื่อน
                  </span>
                )}
              </div>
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
              const isInteractiveSeat = isPhase1 || isPhase2;
              const isMasterLockedInPhase2 = isPhase2 && isPlayerMaster;

              const votedV1 = isVoteA && room.voteASubmittedIds.includes(p.id);
              const votedV2 = isVoteB && room.voteBSubmittedIds.includes(p.id);
              const isV2Picked = isVoteB && p.id === v2TargetId;
              const isRoleReady = isRoleReveal && roleReadyIds.includes(p.id);
              const isSelfInReveal = isRoleReveal && p.id === currentPlayerId;

              const arc = getArcTransform(idx, room.players.length);
              const initial = Array.from(p.name)[0] ?? "?";
              const isBot = Boolean(p.isBot);

              let highlightCls = "";
              if (isVoteA) {
                if (isGuesser) highlightCls = "is-highlight-brass";
              } else if (isVoteB) {
                if (isV2Picked) highlightCls = "is-highlight-crimson";
                else if (isGuesser) highlightCls = "is-highlight-yes";
              } else if (isVerdict) {
                if (isRevealedInsider) highlightCls = "is-highlight-crimson";
                else if (isPlayerMaster) highlightCls = "is-highlight-brass";
              }

              const unitCls = [
                "seat-unit",
                highlightCls,
                isSelfInReveal ? "is-self-reveal" : "",
                isRoleReady ? "is-role-ready" : "",
                isPhase2 && isPlayerMaster ? "is-master-seat" : "",
                !isInteractiveSeat || isMasterLockedInPhase2
                  ? "is-master-locked"
                  : "",
                isPhase2 && isGuesser ? "is-guesser-seat" : "",
                isInteractiveSeat && isSpeaking ? "is-speaking" : "",
                isInteractiveSeat && memo === "suspect" ? "is-suspect" : "",
                isInteractiveSeat && memo === "cleared" ? "is-cleared" : "",
              ]
                .filter(Boolean)
                .join(" ");

              let roleCardCls = "seat-role-card";
              let cardSymbol = "✦";

              if (isRoleReveal) {
                cardSymbol = isRoleReady ? "✓" : "✦";
              } else if (isVerdict) {
                if (isRevealedInsider) {
                  roleCardCls = "seat-role-card rc-insider";
                  cardSymbol = "I";
                } else if (isPlayerMaster) {
                  roleCardCls = "seat-role-card is-master";
                  cardSymbol = "M";
                } else {
                  roleCardCls = "seat-role-card rc-commoner";
                  cardSymbol = "C";
                }
              } else if (isVoteA || isVoteB) {
                if (isGuesser) {
                  roleCardCls = "seat-role-card rc-cleared";
                  cardSymbol = isVoteA ? "★" : "✓";
                } else if (isPlayerMaster) {
                  roleCardCls = "seat-role-card is-master";
                  cardSymbol = "M";
                }
              } else {
                if (isPlayerMaster) {
                  roleCardCls = "seat-role-card is-master";
                  cardSymbol = "M";
                } else if (isGuesser) {
                  roleCardCls = "seat-role-card is-guesser";
                  cardSymbol = "✓";
                }
              }

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (!isInteractiveSeat || isMasterLockedInPhase2) return;
                    onCycleMemo(p.id);
                  }}
                  className={unitCls}
                  style={
                    {
                      "--arc-y": `${arc.y}px`,
                      "--arc-rot": `${arc.rot}deg`,
                    } as CSSProperties
                  }
                  title={
                    !isInteractiveSeat
                      ? p.name
                      : isMasterLockedInPhase2
                      ? `${p.name} (Master)`
                      : p.id === currentPlayerId
                      ? `${p.name} (คุณ) — แตะเพื่อปักหมุด/โน้ตส่วนตัว`
                      : `แตะชื่อ ${p.name} เพื่อปักหมุดน่าสงสัย / ปลดล็อก`
                  }
                >
                  <div className="seat-placard">
                    {isInteractiveSeat && isSpeaking && isPhase2 && (
                      <span
                        className="raised-hand-badge"
                        title="ยกมือขอพูดแย้ง"
                      >
                        ✋
                      </span>
                    )}

                    {isInteractiveSeat &&
                      memo === "suspect" &&
                      !isMasterLockedInPhase2 && (
                        <span
                          className="seat-pin-badge"
                          title="ปักหมุดน่าสงสัย"
                        >
                          🔍
                        </span>
                      )}
                    {isInteractiveSeat &&
                      memo === "cleared" &&
                      !isMasterLockedInPhase2 && (
                        <span
                          className="seat-pin-badge is-cleared"
                          title="น่าจะบริสุทธิ์"
                        >
                          ✓
                        </span>
                      )}

                    <span
                      className={`seat-avatar font-ui ${
                        isBot ? "is-bot" : isPhase2 && isGuesser ? "is-guesser-avatar" : ""
                      }`}
                    >
                      {isBot ? "🤖" : initial}
                    </span>
                    <span className="seat-name font-ui">{p.name}</span>

                    {isInteractiveSeat && isSpeaking && !isPhase2 && (
                      <span
                        className="seat-wave-group"
                        title="กำลังขอจังหวะพูดใน Discord"
                      >
                        <span className="wave-bar" />
                        <span className="wave-bar" />
                        <span className="wave-bar" />
                      </span>
                    )}

                    {/* Right-side role/vote badges */}
                    {isRoleReveal && (
                      <span
                        className={`reveal-status-dot ${
                          isRoleReady ? "is-ready" : "is-viewing"
                        }`}
                        title={isRoleReady ? "พร้อมแล้ว" : "กำลังดูไพ่"}
                      />
                    )}
                    {isPhase2 && isPlayerMaster && (
                      <span className="seat-role-badge-right" title="Master">
                        👑
                      </span>
                    )}
                    {isPhase2 && isGuesser && (
                      <span
                        className="seat-role-badge-right is-star"
                        title="ผู้ทายถูก"
                      >
                        ★
                      </span>
                    )}

                    {isVoteA && isGuesser && (
                      <span
                        className="seat-role-badge-right is-star"
                        title="ผู้ทายถูก"
                      >
                        ★
                      </span>
                    )}
                    {isVoteA && isPlayerMaster && !isGuesser && (
                      <span className="seat-role-badge-right" title="Master">
                        👑
                      </span>
                    )}
                    {votedV1 && (
                      <span
                        className="voted-dot-badge"
                        title="ลงคะแนนแล้ว"
                      />
                    )}

                    {isVoteB && isV2Picked && (
                      <span
                        className="seat-role-badge-right"
                        title="เลือกชี้ตัว"
                      >
                        🎯
                      </span>
                    )}
                    {isVoteB && !isV2Picked && isGuesser && (
                      <span
                        className="seat-role-badge-right is-star"
                        title="รอดจากโหวต 1"
                      >
                        ✓
                      </span>
                    )}
                    {isVoteB && !isV2Picked && isPlayerMaster && (
                      <span className="seat-role-badge-right" title="Master">
                        👑
                      </span>
                    )}
                    {votedV2 && (
                      <span
                        className="voted-dot-badge"
                        title="ลงคะแนนแล้ว"
                      />
                    )}

                    {isVerdict && isRevealedInsider && (
                      <span className="seat-role-badge-right" title="Insider">
                        👁️
                      </span>
                    )}
                    {isVerdict && !isRevealedInsider && isPlayerMaster && (
                      <span className="seat-role-badge-right" title="Master">
                        👑
                      </span>
                    )}
                  </div>

                  <div className={roleCardCls}>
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
               ZONE 2: CENTER STITCHED PLAYMAT (SWAPS BY PHASE)
               ============================================================== */}
          <section className="playmat-frame" aria-label="โต๊ะเล่นเกมกลาง">
            <span className="playmat-corner pc-tl" aria-hidden="true" />
            <span className="playmat-corner pc-tr" aria-hidden="true" />
            <span className="playmat-corner pc-bl" aria-hidden="true" />
            <span className="playmat-corner pc-br" aria-hidden="true" />

            {/* Floating Stamp Feedback Anchor (Phase I) */}
            {isPhase1 && (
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
            )}

            {/* ============================================================
                 MAT VIEW 0: ROLE REVEAL — 3D FLIP ROLE CARD + BRIEFING
                 ============================================================ */}
            {isRoleReveal && (
              <div className="reveal-layout">
                {/* LEFT: HERO 3D FLIPPABLE ROLE CARD */}
                <div className="role-card-col">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={handleRoleRevealFlip}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleRoleRevealFlip();
                      }
                    }}
                    onAnimationEnd={() => setRoleCardShaking(false)}
                    className={`role-card-scene ${
                      isCardFlipped ? "is-flipped" : ""
                    } ${roleCardShaking ? "animate-role-shake" : ""}`}
                    aria-label="ไพ่บทบาทของคุณ แตะเพื่อพลิกดู"
                  >
                    <div className="role-card-inner">
                      {/* BACK: ANTI-PEEK FACE-DOWN COVER */}
                      <div className="role-card-face role-face-back">
                        <svg
                          className="role-back-svg"
                          viewBox="0 0 220 310"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="12"
                            y="12"
                            width="196"
                            height="286"
                            rx="8"
                            stroke="#D9A441"
                            strokeOpacity="0.7"
                            strokeWidth="1.4"
                          />
                          <polygon
                            points="110,30 186,155 110,280 34,155"
                            stroke="#D9A441"
                            strokeOpacity="0.28"
                            strokeWidth="1"
                          />
                          <g transform="translate(110, 108)">
                            <circle
                              cx="0"
                              cy="0"
                              r="34"
                              fill="#18060A"
                              fillOpacity="0.48"
                              stroke="#F2CB78"
                              strokeWidth="1.5"
                            />
                            <path
                              d="M-20 0 Q0 -14 20 0 Q0 14 -20 0 Z"
                              fill="#F5EFE4"
                            />
                            <circle cx="0" cy="0" r="6.5" fill="#C82333" />
                            <circle cx="0" cy="0" r="2.8" fill="#1C1917" />
                          </g>
                        </svg>

                        <div className="role-back-stamp">
                          <span className="role-back-stamp-text font-mono-sp">
                            YOUR ROLE
                          </span>
                        </div>

                        <p className="role-back-title font-ui">
                          แตะเพื่อเปิดดูบทบาท
                        </p>
                        <span className="role-back-sub font-body">
                          ระวังเพื่อนแอบมองหน้าจอ!
                        </span>

                        <span className="peel-corner" aria-hidden="true" />
                      </div>

                      {/* FRONT: ROLE ILLUSTRATION + INTEGRATED WORD SLIP */}
                      <div
                        className={`role-card-face role-face-front ${revealMeta.themeClass}`}
                      >
                        <div className="role-front-head font-mono-sp">
                          <span>ROLE CARD</span>
                          <span>#{caseStr}</span>
                        </div>

                        {role === "master" && (
                          <svg
                            className="card-art-svg"
                            viewBox="0 0 100 100"
                            fill="none"
                            aria-hidden="true"
                          >
                            <circle
                              cx="50"
                              cy="50"
                              r="42"
                              fill="#1C1917"
                              fillOpacity="0.06"
                              stroke="#B68731"
                              strokeWidth="1.6"
                              strokeDasharray="4 4"
                            />
                            <path
                              d="M24 46 L31 24 L43 38 L50 18 L57 38 L69 24 L76 46 Z"
                              fill="#D9A441"
                              stroke="#7A5311"
                              strokeWidth="2"
                              strokeLinejoin="round"
                            />
                            <rect
                              x="24"
                              y="48"
                              width="52"
                              height="5.5"
                              rx="2.5"
                              fill="#966C20"
                            />
                            <circle cx="50" cy="67" r="7" fill="#1C1917" />
                            <path
                              d="M46.5 72 L44 84 H56 L53.5 72 Z"
                              fill="#1C1917"
                            />
                          </svg>
                        )}

                        {role === "insider" && (
                          <svg
                            className="card-art-svg"
                            viewBox="0 0 100 100"
                            fill="none"
                            aria-hidden="true"
                          >
                            <polygon
                              points="50,12 86,74 14,74"
                              fill="#160508"
                              fillOpacity="0.65"
                              stroke="#F2CB78"
                              strokeWidth="2.2"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M26 54 Q50 37 74 54 Q50 71 26 54 Z"
                              fill="#F5EFE4"
                              stroke="#1C1917"
                              strokeWidth="1.6"
                            />
                            <circle cx="50" cy="54" r="8.5" fill="#D92B3A" />
                            <circle cx="50" cy="54" r="3.8" fill="#1C1917" />
                            <circle cx="52.5" cy="51.5" r="1.5" fill="#FFFFFF" />
                          </svg>
                        )}

                        {role === "commoner" && (
                          <svg
                            className="card-art-svg"
                            viewBox="0 0 100 100"
                            fill="none"
                            aria-hidden="true"
                          >
                            <circle
                              cx="50"
                              cy="50"
                              r="42"
                              fill="#1C1917"
                              fillOpacity="0.05"
                              stroke="#6B645C"
                              strokeOpacity="0.55"
                              strokeWidth="1.6"
                              strokeDasharray="4 4"
                            />
                            <circle
                              cx="44"
                              cy="43"
                              r="21"
                              fill="#FAF6EE"
                              stroke="#1C1917"
                              strokeWidth="3.2"
                            />
                            <path
                              d="M30 43 Q44 33 58 43 Q44 53 30 43 Z"
                              fill="none"
                              stroke="#C82333"
                              strokeWidth="2"
                            />
                            <circle cx="44" cy="43" r="4" fill="#1C1917" />
                            <line
                              x1="60"
                              y1="59"
                              x2="77"
                              y2="76"
                              stroke="#966C20"
                              strokeWidth="6"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}

                        <div style={{ width: "100%" }}>
                          <div className="card-title-en">{revealMeta.en}</div>
                          <div className="card-title-th font-ui">
                            {revealMeta.th}
                          </div>

                          <div
                            className={`role-word-slip ${revealMeta.wordSlipClass}`}
                          >
                            <span className="role-word-label font-ui">
                              {revealMeta.wordLabel}
                            </span>
                            <strong className="card-word-text font-ui">
                              {revealMeta.wordValue}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* RIGHT: ROLE BRIEFING & READY TRACKER */}
                <div className="reveal-briefing-col">
                  <div className="briefing-status-pill font-mono-sp">
                    {isCardFlipped
                      ? revealMeta.badgeText
                      : hasPeekedRole
                      ? "ซ่อนไพ่แล้ว • พร้อมกดยืนยัน"
                      : "ANTI-PEEK • แตะไพ่เพื่อเปิดดู"}
                  </div>

                  <h2 className="briefing-title font-ui">
                    {isCardFlipped
                      ? revealMeta.heading
                      : hasPeekedRole
                      ? "คุณดูบทบาทเรียบร้อยแล้ว"
                      : "เปิดดูไพ่บทบาทของคุณ"}
                  </h2>

                  <p className="briefing-mission font-body">
                    {isCardFlipped
                      ? revealMeta.mission
                      : hasPeekedRole
                      ? "กดปุ่ม “พร้อมเริ่มเกม” ด้านล่างเพื่อส่งสัญญาณให้โต๊ะเริ่มนับถอยหลัง Phase I"
                      : "ตรวจสอบให้แน่ใจว่าไม่มีใครมองหน้าจอ จากนั้นแตะที่ไพ่ด้านซ้ายเพื่อดูบทบาทและคำลับประจำรอบ"}
                  </p>

                  <div className="briefing-desc-extra font-body">
                    <span style={{ color: "#D9A441", flexShrink: 0 }}>💡</span>
                    <span>
                      ทุกบทบาทกดเปิดดูและยืนยันพร้อมในจังหวะเดียวกัน
                      เพื่อป้องกันการจับพิรุธ
                    </span>
                  </div>

                  <div className="ready-tracker-card">
                    <div className="ready-tracker-head font-ui">
                      <span>ผู้เล่นที่พร้อมเริ่มเกม</span>
                      <strong
                        className="font-mono-sp"
                        style={{ color: "#F2CB78" }}
                      >
                        {roleReadyIds.length} / {room.players.length} คน
                      </strong>
                    </div>
                    <div className="ready-tokens-row">
                      {room.players.map((p, i) => {
                        const ok = i < roleReadyIds.length;
                        return (
                          <div
                            key={p.id}
                            className={`ready-token font-mono-sp ${
                              ok ? "token-ready" : "token-waiting"
                            }`}
                          >
                            {ok ? "✓" : "•"}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================
                 PHASE I & PHASE II: 4 TACTILE PROPS GRID
                 ============================================================ */}
            {(isPhase1 || isPhase2) && (
              <div className="playmat-grid">
                {/* PROP 1: 3D STACKED DRAW DECK */}
                <div className="prop-draw-deck">
                  <span className="prop-kicker font-mono-sp">กองไพ่คำศัพท์</span>
                  <div
                    className={`draw-deck-stack ${
                      isPhase2 ? "is-phase2-resting" : ""
                    }`}
                    title={deckMeta.name}
                  >
                    <span className="draw-deck-code font-mono-sp">
                      DRAW DECK
                    </span>
                    <strong className="draw-deck-name font-ui">
                      {deckMeta.name}
                    </strong>
                    <span className="draw-deck-divider" />
                    <span className="draw-deck-count font-mono-sp">
                      {deckCount} ใบ
                    </span>
                  </div>
                </div>

                {/* PROP 2A: PHASE I — HERO 3D FLIP SECRET WORD CARD */}
                {isPhase1 && (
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

                        <div className="secret-card-face secret-card-front">
                          <div className="secret-front-head font-mono-sp">
                            <span>SECRET WORD</span>
                            <span className="secret-front-case">
                              #{caseStr}
                            </span>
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

                {/* PROP 2B: PHASE II — REVEALED VERTICAL SECRET WORD CARD */}
                {isPhase2 && (
                  <div className="prop-secret-card">
                    <span className="prop-kicker font-mono-sp">
                      คำลับที่เฉลยแล้ว
                    </span>

                    <div className="revealed-card-vertical">
                      <div className="revealed-vert-head font-mono-sp">
                        <span>REVEALED</span>
                        <span className="revealed-vert-case">#{caseStr}</span>
                      </div>

                      <div className="revealed-vert-mid">
                        <span className="revealed-found-badge font-ui">
                          ✓ ทายถูกแล้ว!
                        </span>
                        <div className="word-card-title font-ui">
                          {secret?.word ?? "—"}
                        </div>
                        <span className="revealed-vert-cat font-ui">
                          หมวด: {secret?.category ?? deckMeta.name}
                        </span>
                      </div>

                      <div className="revealed-guesser-plaque">
                        <div className="revealed-guesser-name font-ui">
                          ★ ผู้ทายถูก: {guesser?.name ?? "—"}
                        </div>
                        <div className="revealed-guesser-time font-mono-sp">
                          ใช้เวลาทาย {formatMMSS(room.phase2DurationSec)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* PROP 3: DIEGETIC BRASS HOURGLASS CENTERPIECE */}
                <div className="prop-hourglass">
                  <div
                    onClick={handleFlipHourglassVisual}
                    title={isPhase2 ? "คลิกเพื่อพลิกนาฬิกาทราย" : undefined}
                    className={`hourglass-coaster ${
                      isPhase2 ? "is-clickable" : ""
                    } ${isCritical ? "is-low-time" : ""}`}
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
                        stroke={isCritical ? "#D92B3A" : "#D9A441"}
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
                      className={`hourglass-svg ${
                        isPhase2 && hourglassFlipped ? "is-flipped" : ""
                      } ${isTimerPaused ? "is-paused" : ""}`}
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
                        isCritical ? "is-low" : ""
                      }`}
                    >
                      {formatMMSS(remainingSec)}
                    </div>
                    <span className="timer-sub-label font-ui">
                      {timerSubLabel}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(true);
                      playTactileSound("flip", soundEnabled);
                    }}
                    className="ml-only-el drawer-pill-btn is-ml font-ui"
                  >
                    <span>
                      📋 {isPhase2 ? "หลักฐาน" : "บันทึกคดี"} (
                      {room.signals.length})
                    </span>
                  </button>
                </div>

                {/* PROP 4: TACTILE INTERACTIVE EVIDENCE CLIPBOARD */}
                <div className="prop-clipboard">
                  <div
                    className={`evidence-notepad ${
                      isPhase2 ? "is-phase2-wide" : ""
                    }`}
                  >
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
                      {isPhase2 ? (
                        <span className="notepad-clue-hint font-ui">
                          แตะวงจุดสงสัย
                        </span>
                      ) : (
                        <span className="notepad-case font-mono-sp">
                          #{caseStr}
                        </span>
                      )}
                    </div>

                    <div className="notepad-list">{renderNotepadRows()}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(true);
                    playTactileSound("flip", soundEnabled);
                  }}
                  className="mp-only-el drawer-pill-btn font-ui"
                >
                  <span>
                    📋 {isPhase2 ? "บันทึกหลักฐาน" : "บันทึกคดี"} (
                    {room.signals.length})
                  </span>
                </button>
              </div>
            )}

            {/* ============================================================
                 MAT VIEW 1: VOTE 1 — GUESSER VOTE (ตัดสินคนทายถูก)
                 ============================================================ */}
            {isVoteA && (
              <div className="vote1-layout">
                {/* Suspect Spotlight Dossier */}
                <div className="suspect-dossier-card">
                  <span className="suspect-dossier-pill font-mono-sp">
                    SUSPECT #1 • ผู้ทายถูก
                  </span>

                  <div className="suspect-dossier-avatar font-ui">
                    {guesser ? (guesser.isBot ? "🤖" : Array.from(guesser.name)[0]) : "?"}
                  </div>

                  <h2 className="suspect-dossier-name font-ui">
                    {guesser?.name ?? "ผู้ทายถูก"}
                  </h2>
                  <p className="suspect-dossier-time font-ui">
                    ทายคำลับถูกในเวลา{" "}
                    <strong className="font-mono-sp" style={{ color: "#1C1917" }}>
                      {formatMMSS(room.phase2DurationSec)}
                    </strong>
                  </p>

                  <div className="suspect-dossier-word-row">
                    <span style={{ color: "#5C544E" }}>คำลับประจำรอบ</span>
                    <span className="suspect-dossier-word-chip font-ui">
                      {revealedWord}
                    </span>
                  </div>
                </div>

                {/* Question Prompt & Secret Ballot Box */}
                <div className="vote1-prompt-col">
                  <div className="vote1-kicker-pill font-mono-sp">
                    VOTE 1 OF 2 • SECRET BALLOT
                  </div>

                  <h3 className="vote1-heading font-ui">
                    ตัดสินผู้ทายถูก:{" "}
                    <span className="vote1-guesser-hl">
                      &ldquo;{guesser?.name ?? ""}&rdquo;
                    </span>{" "}
                    คือ Insider หรือไม่?
                  </h3>

                  <p className="vote1-desc font-body">
                    คะแนนโหวตจะถูกปิดเป็นความลับจนกว่าทุกคนจะลงคะแนนครบ
                    หากเสียงส่วนใหญ่{" "}
                    <strong>&ldquo;สงสัย{guesser?.name ?? ""}&rdquo;</strong>{" "}
                    จะเปิดไพ่เฉลยทันที
                  </p>

                  <div className="ballot-box-card">
                    <div className="ballot-box-head font-ui">
                      <span style={{ color: "rgba(245, 239, 228, 0.75)" }}>
                        สถานะการลงคะแนน
                      </span>
                      <strong
                        className="font-mono-sp"
                        style={{ color: "#F2CB78" }}
                      >
                        {room.voteASubmittedIds.length} / {room.players.length}{" "}
                        คน
                      </strong>
                    </div>

                    <div className="ballot-tokens-row">
                      {room.players.map((p, i) => {
                        const isCast = i < room.voteASubmittedIds.length;
                        return (
                          <div
                            key={p.id}
                            className={`ballot-token font-mono-sp ${
                              isCast ? "ballot-cast" : "ballot-pending"
                            }`}
                          >
                            {isCast ? "✓" : "•"}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================
                 MAT VIEW 2: VOTE 2 — POINTING / ACCUSATION VOTE
                 ============================================================ */}
            {isVoteB && (
              <div className="mat-vote2">
                <div className="vote2-badges-row">
                  <span className="v2-pill-green font-ui">
                    ✓ {guesser?.name ?? ""} รอดตัวจากโหวต 1
                    {room.voteAResult
                      ? ` (ใช่ ${room.voteAResult.yesCount} / ไม่ใช่ ${room.voteAResult.noCount})`
                      : ""}
                  </span>
                  <span className="v2-pill-brass font-ui">
                    คำลับ: {revealedWord}
                  </span>
                  <span className="v2-pill-crimson font-mono-sp">
                    ลงคะแนน {room.voteBSubmittedIds.length} /{" "}
                    {room.players.length}
                  </span>
                </div>

                <div>
                  <h2 className="vote2-title font-ui">
                    {room.tieCandidates ? (
                      <>
                        คะแนนโหวตเสมอกัน!{" "}
                        <span style={{ color: "#F2CB78" }}>
                          {guesser?.name ?? ""}
                        </span>{" "}
                        เป็นผู้ชี้ขาด
                      </>
                    ) : (
                      <>
                        แตะเลือกผู้ต้องสงสัยที่คิดว่าเป็น{" "}
                        <span style={{ color: "#D92B3A" }}>INSIDER</span>
                      </>
                    )}
                  </h2>
                  <p className="vote2-subtitle font-body">
                    {room.tieCandidates
                      ? "ผู้ทายคำถูกเลือกผู้ที่ได้คะแนนสูงสุดคนใดคนหนึ่งเพื่อปิดคดี"
                      : `(ยกเว้น ${masterPlayer?.name ?? "Master"} ที่เป็น Master และ ${guesser?.name ?? "ผู้ทายถูก"} ที่ผ่านการโหวตรอบแรกแล้ว)`}
                  </p>
                </div>

                <div className="vote2-grid">
                  {vote2Candidates.map((p) => {
                    const initial = Array.from(p.name)[0] ?? "?";
                    const isAccused = p.id === v2TargetId;
                    const tieVotes = room.voteBCounts?.[p.id];

                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!canPickV2 || busyAction}
                        onClick={() => {
                          if (!canPickV2) return;
                          setV2TargetId(p.id);
                          playTactileSound("card", soundEnabled);
                        }}
                        className={`suspect-pick-card ${
                          isAccused ? "is-accused" : ""
                        }`}
                      >
                        {isAccused && (
                          <span className="suspect-pick-badge font-ui">
                            🎯 ชี้ตัว
                          </span>
                        )}
                        <span className="suspect-pick-avatar font-ui">
                          {p.isBot ? "🤖" : initial}
                        </span>
                        <strong className="suspect-pick-name font-ui">
                          {p.name}
                        </strong>
                        <span className="suspect-pick-sub font-body">
                          {room.tieCandidates && tieVotes !== undefined
                            ? `ได้ ${tieVotes} โหวต`
                            : p.isBot
                            ? "บอทผู้ต้องสงสัย"
                            : "ผู้ต้องสงสัย"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ============================================================
                 MAT VIEW 3: VERDICT / TIMEOUT — REVEAL & CASE SUMMARY
                 ============================================================ */}
            {isVerdict && room.verdict && (
              <div className="verdict-layout">
                {/* Left: 3D Flipped True Insider Card */}
                <div className="verdict-card-col">
                  <span className="prop-kicker font-mono-sp">
                    เปิดไพ่เฉลยตัวจริง
                  </span>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setVerdictRevealed((v) => !v);
                      playTactileSound("flip", soundEnabled);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setVerdictRevealed((v) => !v);
                        playTactileSound("flip", soundEnabled);
                      }
                    }}
                    className={`verdict-card-scene ${
                      verdictRevealed ? "is-revealed" : ""
                    }`}
                    title="คลิกเพื่อพลิกไพ่ดูอีกครั้ง"
                  >
                    <div className="verdict-card-inner">
                      <div className="verdict-card-face verdict-back">
                        <span
                          className="font-mono-sp"
                          style={{
                            fontSize: "12px",
                            fontWeight: 700,
                            letterSpacing: "0.18em",
                            color: "rgba(245, 239, 228, 0.9)",
                            border: "1px solid rgba(245, 239, 228, 0.7)",
                            padding: "4px 8px",
                            borderRadius: "4px",
                            transform: "rotate(-6deg)",
                          }}
                        >
                          CLASSIFIED
                        </span>
                      </div>

                      <div className="verdict-card-face verdict-front">
                        <div className="verdict-front-head font-mono-sp">
                          <span>ROLE REVEAL</span>
                          <span>★</span>
                        </div>

                        <svg
                          width="64"
                          height="64"
                          viewBox="0 0 80 80"
                          fill="none"
                          aria-hidden="true"
                        >
                          <polygon
                            points="40,10 68,58 12,58"
                            fill="#18060A"
                            fillOpacity="0.65"
                            stroke="#F2CB78"
                            strokeWidth="2"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M22 43 Q40 30 58 43 Q40 56 22 43 Z"
                            fill="#F5EFE4"
                          />
                          <circle cx="40" cy="43" r="6.5" fill="#D92B3A" />
                          <circle cx="40" cy="43" r="2.8" fill="#1C1917" />
                        </svg>

                        <div style={{ width: "100%" }}>
                          <div
                            className="font-mono-sp"
                            style={{
                              fontSize: "12px",
                              fontWeight: 700,
                              letterSpacing: "0.2em",
                              color: "#F2CB78",
                              textTransform: "uppercase",
                            }}
                          >
                            INSIDER
                          </div>
                          <div className="verdict-insider-name font-ui">
                            {insiderPlayerRevealed?.name ?? "—"}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: Giant Verdict Stamp + Case Summary Dossier */}
                <div className="verdict-summary-col">
                  <div
                    className={`verdict-stamp font-ui ${
                      room.verdict.winners === "citizens"
                        ? "vstamp-win"
                        : room.verdict.winners === "insider"
                        ? "vstamp-insider"
                        : "vstamp-timeout"
                    }`}
                  >
                    <span>
                      {room.verdict.winners === "citizens"
                        ? `🏆 CASE SOLVED • ${room.verdict.title}`
                        : room.verdict.winners === "insider"
                        ? `👁️ INSIDER ESCAPED • ${room.verdict.title}`
                        : `⏳ TIME’S UP • ${room.verdict.title}`}
                    </span>
                  </div>

                  <p className="verdict-subtitle font-body">
                    {room.verdict.detail}
                  </p>

                  <div className="summary-dossier">
                    <div className="summary-dossier-head">
                      <span className="font-ui" style={{ fontWeight: 700 }}>
                        สรุปสำนวนคดี #{caseStr}
                      </span>
                      <span
                        className="font-mono-sp"
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          color: "#C82333",
                        }}
                      >
                        CASE CLOSED
                      </span>
                    </div>

                    <div className="summary-dossier-grid">
                      <div className="summary-stat-box">
                        <span
                          style={{
                            fontSize: "10px",
                            color: "#5C544E",
                            display: "block",
                          }}
                        >
                          คำลับประจำรอบ
                        </span>
                        <strong
                          className="font-ui"
                          style={{ fontSize: "14px", color: "#C82333" }}
                        >
                          {room.verdict.word}
                        </strong>
                      </div>
                      <div className="summary-stat-box">
                        <span
                          style={{
                            fontSize: "10px",
                            color: "#5C544E",
                            display: "block",
                          }}
                        >
                          เวลาที่ใช้ทาย
                        </span>
                        <strong
                          className="font-mono-sp"
                          style={{ fontSize: "14px", color: "#1C1917" }}
                        >
                          {room.status === "timeout"
                            ? `${formatMMSS(phase1Total)} (หมดเวลา)`
                            : formatMMSS(room.phase2DurationSec)}
                        </strong>
                      </div>
                    </div>

                    <div style={{ paddingTop: "2px" }}>
                      <span
                        className="font-ui"
                        style={{
                          fontSize: "10.5px",
                          fontWeight: 700,
                          color: "#5C544E",
                          display: "block",
                          marginBottom: "6px",
                        }}
                      >
                        สรุปผลโหวต (ใครชี้ใคร)
                      </span>
                      <div className="summary-votes-pills">
                        {room.verdict.voteBreakdown &&
                        room.verdict.voteBreakdown.length > 0 ? (
                          room.verdict.voteBreakdown.map((v, i) => (
                            <span
                              key={i}
                              className={`vote-chip font-ui ${
                                v.hit ? "is-hit" : ""
                              }`}
                            >
                              {v.voterName} → <strong>{v.targetName}</strong>{" "}
                              {v.hit ? "✓" : ""}
                            </span>
                          ))
                        ) : (
                          <span
                            style={{
                              fontSize: "12px",
                              color: "#5C544E",
                              fontStyle: "italic",
                            }}
                          >
                            {room.status === "timeout"
                              ? "ไม่มีการโหวตเนื่องจากหมดเวลาใน Phase I"
                              : `คำลับประจำรอบคือ "${room.verdict.word}"`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* ================================================================
               ZONE 3: RECESSED TABLE-RIM TRAY (ADAPTS TO ALL PHASES)
               ================================================================ */}
          <section className="table-rim-tray" aria-label="แผงควบคุมการเล่น">
            {/* ROLE REVEAL TRAY */}
            {isRoleReveal && (
              <div className="tray-row-desktop">
                <button
                  type="button"
                  onClick={handleRoleRevealFlip}
                  className="reveal-flip-tile"
                >
                  <span style={{ fontSize: "20px", lineHeight: 1 }}>
                    {isCardFlipped ? "🙈" : "👁️"}
                  </span>
                  <div style={{ textAlign: "left" }}>
                    <span
                      className="font-ui"
                      style={{
                        display: "block",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#1C1917",
                        lineHeight: 1.2,
                      }}
                    >
                      {isCardFlipped
                        ? "คว่ำซ่อนไพ่บทบาท"
                        : hasPeekedRole
                        ? "แง้มดูบทบาทอีกครั้ง"
                        : "เปิดดูไพ่บทบาท"}
                    </span>
                    <span
                      className="font-body"
                      style={{
                        display: "block",
                        fontSize: "11px",
                        color: "#5C544E",
                      }}
                    >
                      {isCardFlipped
                        ? "ซ่อนหน้าไพ่หากมีเพื่อนอยู่ใกล้"
                        : "แตะอีกครั้งเพื่อคว่ำซ่อนทันที"}
                    </span>
                  </div>
                </button>

                <div className="tray-divider" />

                <div className="wax-seal-wrap">
                  <button
                    type="button"
                    disabled={busyAction || isSelfRoleReady}
                    onClick={handleConfirmRoleReady}
                    className={`wax-seal-btn ${
                      isSelfRoleReady
                        ? "is-confirmed"
                        : !hasPeekedRole
                        ? "is-locked-hint"
                        : ""
                    }`}
                    title={
                      isSelfRoleReady
                        ? "คุณยืนยันพร้อมแล้ว รอเพื่อนที่เหลือ"
                        : "กดเมื่อดูบทบาทเสร็จแล้ว"
                    }
                  >
                    <span className="wax-seal-icon">
                      {isSelfRoleReady ? "⏳" : "✓"}
                    </span>
                    <span className="wax-seal-label font-ui">
                      {isSelfRoleReady
                        ? `รอเพื่อน (${roleReadyIds.length}/${room.players.length})`
                        : "พร้อมเริ่มเกม"}
                    </span>
                  </button>
                </div>
              </div>
            )}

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
                    <span
                      className="desktop-keycap font-mono-sp"
                      style={{ fontSize: "10px", opacity: 0.75 }}
                    >
                      [SPC]
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* PHASE II — MASTER / HOST POV */}
            {isPhase2 && (isMaster || isHost) && (
              <div className="master-tray-layout">
                <div className="tiles-group-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("flip", soundEnabled);
                      onAction("ping_hand");
                    }}
                    className={`action-tile tile-brass ${
                      isSelfRaisingHand ? "is-raised" : ""
                    }`}
                  >
                    <span className="desktop-keycap tile-keycap font-mono-sp">
                      [H]
                    </span>
                    <span className="tile-symbol">✋</span>
                    <span className="tile-label font-ui">ขอพูดแย้ง</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("flip", soundEnabled);
                      onAction("toggle_phase2_pause");
                    }}
                    className="action-tile tile-slate"
                  >
                    <span className="desktop-keycap tile-keycap font-mono-sp">
                      [SPACE]
                    </span>
                    <span className="tile-symbol">
                      {isPhase2Paused ? "▶" : "⏸"}
                    </span>
                    <span className="tile-label font-ui">
                      {isPhase2Paused ? "เดินเวลาต่อ" : "พักเวลา"}
                    </span>
                  </button>
                </div>

                <div className="tray-divider" />

                <div className="wax-seal-wrap">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("chime", soundEnabled);
                      onAction("start_vote");
                    }}
                    className="wax-seal-btn"
                  >
                    <span className="wax-seal-icon">⚖️</span>
                    <span className="wax-seal-label font-ui">
                      เข้าสู่โหวต 1
                    </span>
                  </button>
                  <span className="desktop-keycap wax-keycap font-mono-sp">
                    [ENTER]
                  </span>
                </div>
              </div>
            )}

            {/* PHASE II — INSIDER / COMMONER POV */}
            {isPhase2 && !isMaster && !isHost && (
              <div className="master-tray-layout">
                <div className="tiles-group-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("flip", soundEnabled);
                      onAction("ping_hand");
                    }}
                    className={`action-tile tile-brass ${
                      isSelfRaisingHand ? "is-raised" : ""
                    }`}
                  >
                    <span className="tile-symbol">✋</span>
                    <span className="tile-label font-ui">ยกมือขอพูดแย้ง</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("pin", soundEnabled);
                      onAction("toggle_ready_vote");
                    }}
                    className={`action-tile tile-emerald ${
                      isSelfReadyVote ? "is-ready-active" : ""
                    }`}
                  >
                    <span className="tile-symbol">✓</span>
                    <span className="tile-label font-ui">
                      {isSelfReadyVote
                        ? `คุณพร้อมโหวตแล้ว (${readyToVoteIds.length}/${nonMasterCount})`
                        : `พร้อมโหวตแล้ว (${readyToVoteIds.length}/${nonMasterCount})`}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* TRAY 1: VOTE 1 BALLOTS + WAX SEAL CONFIRM */}
            {isVoteA && (
              <div className="tray-row-desktop">
                {hasVotedA ? (
                  <div className="v2-selected-box">
                    <div>
                      <span
                        className="font-mono-sp"
                        style={{
                          fontSize: "10px",
                          color: "#F2CB78",
                          textTransform: "uppercase",
                          display: "block",
                        }}
                      >
                        VOTE 1 LOCKED
                      </span>
                      <strong className="font-ui" style={{ fontSize: "15px" }}>
                        ✓ ลงคะแนนโหวต 1 แล้ว — รอเพื่อนที่เหลือ (
                        {room.voteASubmittedIds.length}/{room.players.length})
                      </strong>
                    </div>
                    <span style={{ fontSize: "22px" }}>🗳️</span>
                  </div>
                ) : (
                  <>
                    <div className="ballot-group">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => {
                          setV1Choice("suspect");
                          playTactileSound("card", soundEnabled);
                        }}
                        className={`ballot-tile tile-suspect ${
                          v1Choice === "suspect" ? "is-picked-suspect" : ""
                        }`}
                      >
                        <span
                          style={{ fontSize: "18px", lineHeight: 1 }}
                          aria-hidden="true"
                        >
                          🎯
                        </span>
                        <span
                          className="font-ui"
                          style={{
                            fontSize: "13.5px",
                            fontWeight: 700,
                            color: "#C82333",
                          }}
                        >
                          สงสัย{guesser?.name ?? ""} (ชี้ตัว!)
                        </span>
                        <span
                          className="font-body"
                          style={{ fontSize: "10.5px", color: "#5C544E" }}
                        >
                          คิดว่าเป็น Insider
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => {
                          setV1Choice("clear");
                          playTactileSound("card", soundEnabled);
                        }}
                        className={`ballot-tile tile-clear ${
                          v1Choice === "clear" ? "is-picked-clear" : ""
                        }`}
                      >
                        <span
                          style={{ fontSize: "18px", lineHeight: 1 }}
                          aria-hidden="true"
                        >
                          🛡️
                        </span>
                        <span
                          className="font-ui"
                          style={{
                            fontSize: "13.5px",
                            fontWeight: 700,
                            color: "#227A5B",
                          }}
                        >
                          ปล่อยผ่าน (บริสุทธิ์)
                        </span>
                        <span
                          className="font-body"
                          style={{ fontSize: "10.5px", color: "#5C544E" }}
                        >
                          ไปชี้ตัวคนอื่นในโหวต 2
                        </span>
                      </button>
                    </div>

                    <div className="tray-divider" />

                    <div className="wax-seal-wrap">
                      <button
                        type="button"
                        disabled={!v1Choice || busyAction}
                        onClick={handleConfirmVoteA}
                        className="wax-seal-btn"
                      >
                        <span className="wax-seal-icon">🗳️</span>
                        <span className="wax-seal-label font-ui">
                          ยืนยันโหวต
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TRAY 2: VOTE 2 TARGET SUMMARY + WAX SEAL ACCUSE */}
            {isVoteB && (
              <div className="tray-row-desktop">
                {room.tieCandidates && currentPlayerId !== room.guesserId ? (
                  <div className="v2-selected-box">
                    <div>
                      <span
                        className="font-mono-sp"
                        style={{
                          fontSize: "10px",
                          color: "#F2CB78",
                          textTransform: "uppercase",
                          display: "block",
                        }}
                      >
                        TIE-BREAKER
                      </span>
                      <strong className="font-ui" style={{ fontSize: "15px" }}>
                        ⚖️ คะแนนเสมอกัน! รอ {guesser?.name ?? "ผู้ทายถูก"}{" "}
                        ชี้ขาดผล...
                      </strong>
                    </div>
                    <span style={{ fontSize: "22px" }}>⚖️</span>
                  </div>
                ) : !room.tieCandidates && hasVotedB ? (
                  <div className="v2-selected-box">
                    <div>
                      <span
                        className="font-mono-sp"
                        style={{
                          fontSize: "10px",
                          color: "#F2CB78",
                          textTransform: "uppercase",
                          display: "block",
                        }}
                      >
                        VOTE 2 LOCKED
                      </span>
                      <strong className="font-ui" style={{ fontSize: "15px" }}>
                        ✓ ยืนยันการชี้ตัวแล้ว — รอเพื่อนที่เหลือ (
                        {room.voteBSubmittedIds.length}/{room.players.length})
                      </strong>
                    </div>
                    <span style={{ fontSize: "22px" }}>⚖️</span>
                  </div>
                ) : (
                  <>
                    <div className="v2-selected-box">
                      <div style={{ minWidth: 0 }}>
                        <span
                          className="font-mono-sp"
                          style={{
                            fontSize: "10px",
                            color: "rgba(217, 164, 65, 0.8)",
                            textTransform: "uppercase",
                            display: "block",
                          }}
                        >
                          {room.tieCandidates
                            ? "ผู้ต้องสงสัยที่คุณชี้ขาด"
                            : "ผู้ต้องสงสัยที่คุณเลือก"}
                        </span>
                        <strong
                          className="font-ui"
                          style={{
                            fontSize: "15px",
                            color: "#F5EFE4",
                            display: "block",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {selectedV2Candidate
                            ? `ชี้ตัว “${selectedV2Candidate.name}” เป็น Insider`
                            : "ยังไม่ได้เลือก (แตะการ์ดด้านบน)"}
                        </strong>
                      </div>
                      <span
                        style={{
                          fontSize: "24px",
                          opacity: selectedV2Candidate ? 1 : 0.45,
                          flexShrink: 0,
                        }}
                      >
                        🎯
                      </span>
                    </div>

                    <div className="tray-divider" />

                    <div className="wax-seal-wrap">
                      <button
                        type="button"
                        disabled={!v2TargetId || busyAction}
                        onClick={handleConfirmVoteB}
                        className="wax-seal-btn"
                      >
                        <span className="wax-seal-icon">⚖️</span>
                        <span className="wax-seal-label font-ui">
                          {room.tieCandidates ? "ชี้ขาดผล" : "ชี้ตัวคนนี้"}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TRAY 3: VERDICT POST-GAME ACTIONS */}
            {isVerdict && (
              <div className="tray-row-desktop">
                {isHost ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("flip", soundEnabled);
                      onAction("return_lobby");
                    }}
                    className="ballot-tile tile-brass-wide"
                    style={{ flex: 1, width: "100%" }}
                  >
                    <span style={{ fontSize: "16px" }}>🪑</span>
                    <span
                      className="font-ui"
                      style={{ fontSize: "13.5px", fontWeight: 700 }}
                    >
                      กลับโต๊ะ Lobby (เปลี่ยนสำรับ)
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => router.push("/")}
                    className="ballot-tile tile-brass-wide"
                    style={{ flex: 1, width: "100%" }}
                  >
                    <span style={{ fontSize: "16px" }}>🏠</span>
                    <span
                      className="font-ui"
                      style={{ fontSize: "13.5px", fontWeight: 700 }}
                    >
                      กลับหน้าหลัก
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("shuffle", soundEnabled);
                    onAction("start_round");
                  }}
                  className="btn-crimson-wide font-ui"
                >
                  <span>🔄</span>
                  <span>เล่นรอบถัดไป (สลับ Master)</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>

      {roleToast && (
        <div className="reveal-table-toast font-ui" role="status">
          {roleToast}
        </div>
      )}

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
                  {isPhase2
                    ? "บันทึกการสืบสวน Phase I"
                    : "บันทึกการสืบสวนทั้งหมด"}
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
            {isPhase2 && (
              <p
                style={{
                  margin: "0 0 8px",
                  fontSize: "11px",
                  color: "#C82333",
                  fontWeight: 600,
                }}
              >
                แตะบรรทัดคำถามเพื่อวงจุดน่าสงสัยด้วยหมึกแดง
              </p>
            )}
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
            <div
              className="gp-drawer-head"
              style={{ borderBottomColor: "rgba(28,25,23,0.12)" }}
            >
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
              เลือกชื่อผู้เล่นที่ทายคำลับถูกเพื่อพลิกนาฬิกาเข้าสู่ Phase II
              (จับผิด Insider)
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
                    <span>{p.isBot ? "🤖" : "✓"}</span>
                    <span>{p.name}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
           VOTE-KICK TARGET PICKER MODAL
           ==================================================================== */}
      {pickingKickTarget && (
        <div
          className="gp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="เลือกผู้เล่นที่จะเสนอโหวตเตะ"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickingKickTarget(false);
          }}
        >
          <div className="gp-guesser-card">
            <div
              className="gp-drawer-head"
              style={{ borderBottomColor: "rgba(28,25,23,0.12)" }}
            >
              <div>
                <span
                  className="font-mono-sp"
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    color: "#C82333",
                  }}
                >
                  VOTE KICK • MAJORITY RULE
                </span>
                <h3
                  className="font-ui"
                  style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}
                >
                  เลือกผู้เล่นที่จะเสนอโหวตเตะ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPickingKickTarget(false)}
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
                fontSize: "12.5px",
                color: "#5C544E",
              }}
            >
              นับผลจากเสียงโหวตเกิน 50% ของคนในโต๊ะ (ไม่สามารถเตะ Host ได้)
              หากเตะผู้ถือบทบาทสำคัญ (Master / Insider / ผู้ทายถูก)
              ระบบจะเริ่มรอบใหม่ให้อัตโนมัติ
            </p>

            <div className="gp-guesser-grid">
              {kickableTargets.map((p) => {
                const isBot = Boolean(p.isBot);
                const isTargetMaster = p.id === room.masterId;
                const kickValidation = validateKickTarget(
                  room.players,
                  currentPlayerId,
                  p.id,
                  room.hostId
                );

                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={
                      busyAction ||
                      Boolean(activeKickVote) ||
                      !kickValidation.ok
                    }
                    title={
                      kickValidation.ok
                        ? `เสนอโหวตเตะ ${p.name} (ต้องการ ${kickValidation.majorityNeeded}/${kickValidation.eligibleVoterIds.length} เสียง)`
                        : kickValidation.error
                    }
                    onClick={() => {
                      setPickingKickTarget(false);
                      playTactileSound("stamp", soundEnabled);
                      onAction("start_kick_vote", { targetId: p.id });
                    }}
                    className="gp-guesser-btn font-ui"
                  >
                    <span>{isBot ? "🤖" : "👢"}</span>
                    <span>{p.name}</span>
                    <span
                      className={`gp-kick-target-meta font-mono-sp ${
                        isBot ? "is-bot" : isTargetMaster ? "is-role" : "is-online"
                      }`}
                    >
                      {isBot ? "BOT" : isTargetMaster ? "MASTER" : "ผู้เล่น"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
