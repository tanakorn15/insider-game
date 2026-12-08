"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { DECK_LABELS } from "@/data/words";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  validateKickTarget,
} from "@/lib/roomRules";
import { playTactileSound, vibrate } from "@/lib/sound";
import { LandscapeGuard } from "@/components/LandscapeGuard";
import { RulesModal } from "@/components/RulesModal";
import { SoftSpotlight, type SpotlightStep } from "@/components/SoftSpotlight";
import type {
  AnswerType,
  PublicRoomState,
  SecretRevealResponse,
} from "@/lib/types";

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
  trainingEnabled: boolean;
  pickingGuesser: boolean;
  depressedKey: string | null;
  privateMemos: Record<string, "suspect" | "cleared">;
  error: string | null;
  onToggleSound: () => void;
  onToggleTraining: () => void;
  onDisableTraining: () => void;
  onCycleMemo: (playerId: string) => void;
  onSetPickingGuesser: (val: boolean) => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
}

const RING_CIRC = 2 * Math.PI * 65;

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

function getArcTransform(idx: number, total: number): { y: number; rot: number } {
  if (total <= 1) return { y: 0, rot: 0 };
  const mid = (total - 1) / 2;
  const dist = idx - mid;
  const norm = mid > 0 ? dist / mid : 0;
  return {
    y: Math.round(norm * norm * 12),
    rot: Number((norm * 2.8).toFixed(2)),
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
  trainingEnabled,
  pickingGuesser,
  depressedKey,
  privateMemos,
  error,
  onToggleSound,
  onToggleTraining,
  onDisableTraining,
  onCycleMemo,
  onSetPickingGuesser,
  onAction,
}: GameplayTabletopProps) {
  const router = useRouter();

  // Hold-to-Peek & Card Animations
  const [holdingPeek, setHoldingPeek] = useState(false);
  const [hasPeekedRole, setHasPeekedRole] = useState(false);
  const [lockShaking, setLockShaking] = useState(false);
  const [roleCardShaking, setRoleCardShaking] = useState(false);
  const [verdictRevealed, setVerdictRevealed] = useState(false);

  // Tabletop & Modals
  const [hourglassFlipped, setHourglassFlipped] = useState(true);
  const [circledClues, setCircledClues] = useState<Record<number, boolean>>({});
  const [evidenceSheetOpen, setEvidenceSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [pickingKickTarget, setPickingKickTarget] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Vote pre-confirm selections
  const [v1Choice, setV1Choice] = useState<"suspect" | "clear" | null>(null);
  const [v2TargetId, setV2TargetId] = useState<string | null>(null);

  // Floating Stamp Feedback
  const [floatingStamp, setFloatingStamp] = useState<{
    key: number;
    ans: AnswerType;
  } | null>(null);

  // Soft Spotlight Training state
  const [coachStep, setCoachStep] = useState(0);
  const [coachDismissedPhase, setCoachDismissedPhase] = useState(false);
  const [dismissedCoachKeys, setDismissedCoachKeys] = useState<
    Record<string, boolean>
  >({});
  const [coachCompletedRound, setCoachCompletedRound] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(true);

  const prevSignalNumRef = useRef<number>(room.lastSignal?.num ?? 0);
  const prevStatusRef = useRef(room.status);
  const criticalHapticRef = useRef(false);
  const trainingEnabledRef = useRef(trainingEnabled);
  trainingEnabledRef.current = trainingEnabled;

  const caseStr = String(room.caseNumber).padStart(3, "0");
  const deckMeta = DECK_LABELS[room.deck];

  const isRoleReveal = room.status === "roleReveal";
  const isPhase1 = room.status === "phase1";
  const isPhase2 = room.status === "phase2";
  const isVoteA = room.status === "voteA";
  const isVoteB = room.status === "voteB";
  const isVerdict = room.status === "verdict" || room.status === "timeout";

  const role = secret?.role ?? "commoner";
  const canPeekWord = role === "master" || role === "insider";

  function showToast(msg: string) {
    setToastText(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastText(null), 2200);
  }

  useEffect(() => {
    const updateVp = () => setIsDesktopViewport(window.innerWidth >= 900);
    updateVp();
    window.addEventListener("resize", updateVp);
    return () => {
      window.removeEventListener("resize", updateVp);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Reset per-phase local states & trigger dramatic verdict flip
  useEffect(() => {
    setHoldingPeek(false);
    setCoachStep(0);
    setCoachDismissedPhase(false);
    setDismissedCoachKeys({});
    setEvidenceSheetOpen(false);
    setMenuOpen(false);
    criticalHapticRef.current = false;

    if (room.status === "roleReveal") {
      setHasPeekedRole(false);
      setCircledClues({});
      setV1Choice(null);
      setV2TargetId(null);
      setVerdictRevealed(false);
      setCoachCompletedRound(false);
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
      if (trainingEnabledRef.current) setCoachCompletedRound(true);
      setVerdictRevealed(false);
      const t = setTimeout(() => setVerdictRevealed(true), 160);
      return () => clearTimeout(t);
    }
  }, [room.caseNumber, room.status]);

  useEffect(() => {
    if (room.tieCandidates) setV2TargetId(null);
  }, [room.tieCandidates]);

  useEffect(() => {
    if (trainingEnabled) {
      setCoachDismissedPhase(false);
      setDismissedCoachKeys({});
    }
  }, [trainingEnabled]);

  // Floating stamp + advance training step when Master stamps
  useEffect(() => {
    const latest = room.lastSignal;
    if (!latest) {
      prevSignalNumRef.current = 0;
      return;
    }
    if (latest.num > prevSignalNumRef.current && room.status === "phase1") {
      setFloatingStamp({ key: latest.num, ans: latest.answer });
      if (trainingEnabled && !coachDismissedPhase && coachStep <= 1 && isMaster) {
        setCoachStep(2);
      }
      const t1 = setTimeout(() => setFloatingStamp(null), 920);
      prevSignalNumRef.current = latest.num;
      return () => clearTimeout(t1);
    }
    prevSignalNumRef.current = latest.num;
  }, [room.lastSignal, room.status, trainingEnabled, coachDismissedPhase, coachStep, isMaster]);

  // Sound & haptic cues on phase transitions
  useEffect(() => {
    if (prevStatusRef.current === "roleReveal" && room.status === "phase1") {
      playTactileSound("chime", soundEnabled);
      vibrate(20);
    }
    if (prevStatusRef.current === "phase1" && room.status === "phase2") {
      playTactileSound("chime", soundEnabled);
      vibrate([20, 40, 20]);
    }
    if (
      prevStatusRef.current !== room.status &&
      (room.status === "verdict" || room.status === "timeout")
    ) {
      playTactileSound("reveal", soundEnabled);
      vibrate([25, 40, 25]);
    }
    prevStatusRef.current = room.status;
  }, [room.status, soundEnabled]);

  const phase1Total = room.phase1DurationSec || 300;
  const totalSec = isPhase1 ? phase1Total : Math.max(1, room.phase2DurationSec);
  const progressRatio =
    isPhase1 || isPhase2
      ? Math.max(0, Math.min(1, remainingSec / totalSec))
      : 0;
  const dashOffset = RING_CIRC * (1 - progressRatio);
  const pct = Math.round(progressRatio * 100);

  const isPhase2Paused = isPhase2 && room.phase2PausedAt != null;
  const isCritical =
    (isPhase2 && remainingSec <= 20) ||
    (isPhase1 && remainingSec > 0 && remainingSec <= 60);
  const isTimerPaused =
    (!isPhase1 && !isPhase2) || isPhase2Paused || remainingSec <= 0;

  // One-shot haptic alert when entering critical time
  useEffect(() => {
    if (isCritical && !criticalHapticRef.current) {
      criticalHapticRef.current = true;
      vibrate([30, 50, 30]);
    }
  }, [isCritical]);

  const phaseLabel = isRoleReveal
    ? "เปิดไพ่บทบาท"
    : isPhase1
    ? "ช่วงที่ 1 // สืบหาคำลับ"
    : isPhase2
    ? "ช่วงที่ 2 // สอบสวนจับผิด"
    : isVoteA
    ? "โหวต 1 // ตัดสินผู้ทายถูก"
    : isVoteB
    ? "โหวต 2 // ชี้ตัว INSIDER"
    : "VERDICT // เฉลยคดี";

  const phasePillTone =
    isRoleReveal || isVerdict
      ? "bg-brass/25 border-brass text-brass-light"
      : isPhase2 || isVoteA || isVoteB
      ? "bg-crimson/30 border-crimson/75 text-brass-light"
      : "bg-black/45 border-brass/35 text-brass-light";

  const roleReadyIds = room.roleReadyIds ?? [];
  const isSelfRoleReady = roleReadyIds.includes(currentPlayerId);
  const readyToVoteIds = room.readyToVoteIds ?? [];
  const isSelfReadyVote = readyToVoteIds.includes(currentPlayerId);
  const nonMasterCount = Math.max(
    1,
    room.players.filter((p) => !p.isBot && p.id !== room.masterId).length
  );

  const pingActive = Boolean(
    room.pingedPlayerId && nowMs < room.pingExpiresAt
  );
  const isSelfRaisingHand =
    pingActive && room.pingedPlayerId === currentPlayerId;
  const reversedSignals = [...room.signals].reverse();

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
  const hasVotedA = room.voteASubmittedIds.includes(currentPlayerId);
  const hasVotedB = room.voteBSubmittedIds.includes(currentPlayerId);

  const vote2Candidates = room.tieCandidates
    ? room.players.filter((p) => room.tieCandidates?.includes(p.id))
    : room.players.filter(
        (p) => p.id !== room.masterId && p.id !== room.guesserId
      );
  const selectedV2Candidate = vote2Candidates.find((p) => p.id === v2TargetId);
  const canPickV2 =
    isVoteB &&
    (room.tieCandidates ? currentPlayerId === room.guesserId : !hasVotedB);

  function finishTrainingAutoDisable() {
    if (coachCompletedRound && trainingEnabled) {
      setCoachCompletedRound(false);
      onDisableTraining();
      showToast("จบการฝึกสอนแล้ว! เปิดใหม่ได้ตลอดที่หน้า Lobby/เมนู");
    }
  }

  // Hold-to-Peek handlers
  function startHoldPeek(mode: "role" | "secret", e?: React.PointerEvent) {
    if (mode === "secret" && !canPeekWord) {
      setLockShaking(false);
      requestAnimationFrame(() => setLockShaking(true));
      playTactileSound("lock", soundEnabled);
      vibrate([25, 25, 25]);
      showToast("🔒 ชาวบ้านไม่สามารถเปิดดูคำลับได้");
      return;
    }
    if (e) {
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures
      }
    }
    setHoldingPeek(true);
    if (mode === "role") {
      if (!hasPeekedRole) {
        setHasPeekedRole(true);
      } else if (trainingEnabled && !coachDismissedPhase) {
        // Already saw step 2/2 before peeking again; don't re-pop it on release
        setDismissedCoachKeys((prev) =>
          prev["roleReveal:1"] ? prev : { ...prev, "roleReveal:1": true }
        );
      }
    } else if (
      mode === "secret" &&
      isPhase1 &&
      trainingEnabled &&
      !coachDismissedPhase
    ) {
      if (coachStep === 0) {
        setCoachStep(1);
      } else {
        const currentKey = !isMaster
          ? "phase1:nonmaster"
          : coachStep === 1
          ? "phase1:1"
          : "phase1:2";
        setDismissedCoachKeys((prev) =>
          prev[currentKey] ? prev : { ...prev, [currentKey]: true }
        );
      }
    }
    playTactileSound("flip", soundEnabled);
    vibrate(10);
  }

  function endHoldPeek(_mode?: "role" | "secret") {
    if (!holdingPeek) return;
    setHoldingPeek(false);
  }

  function handleConfirmRoleReady() {
    if (busyAction || isSelfRoleReady) return;
    if (!hasPeekedRole) {
      setRoleCardShaking(false);
      requestAnimationFrame(() => setRoleCardShaking(true));
      playTactileSound("lock", soundEnabled);
      vibrate([30, 30, 30]);
      showToast("กรุณากดค้างที่ไพ่เพื่อแง้มดูบทบาทก่อน!");
      return;
    }
    setHoldingPeek(false);
    playTactileSound("stamp", soundEnabled);
    vibrate(18);
    onAction("confirm_role_ready");
  }

  function handleToggleClueCircle(num: number) {
    setCircledClues((prev) => ({ ...prev, [num]: !prev[num] }));
    playTactileSound("scratch", soundEnabled);
    vibrate(10);
    if (trainingEnabled && !coachDismissedPhase && isPhase2 && coachStep <= 1 && !evidenceSheetOpen) {
      setCoachStep(2);
    }
  }

  function handleConfirmVoteA() {
    if (!v1Choice || hasVotedA || busyAction) return;
    playTactileSound("stamp", soundEnabled);
    vibrate(18);
    onAction("vote_a", { suspect: v1Choice === "suspect" });
  }

  function handleConfirmVoteB() {
    if (!v2TargetId || !canPickV2 || busyAction) return;
    playTactileSound("stamp", soundEnabled);
    vibrate(18);
    if (room.tieCandidates) {
      onAction("tie_break", { targetId: v2TargetId });
    } else {
      onAction("vote_b", { targetId: v2TargetId });
    }
  }

  function handleRequestExit() {
    setMenuOpen(false);
    if (isVerdict) {
      finishTrainingAutoDisable();
      playTactileSound("flip", soundEnabled);
      if (isHost) onAction("return_lobby");
      else router.push("/");
      return;
    }
    playTactileSound("card", soundEnabled);
    setConfirmExitOpen(true);
  }

  // ==================== SOFT SPOTLIGHT STEP RESOLVER ====================
  function resolveSpotlightStep(): SpotlightStep | null {
    if (!trainingEnabled || coachDismissedPhase || holdingPeek) return null;
    if (
      rulesOpen ||
      pickingGuesser ||
      menuOpen ||
      confirmExitOpen ||
      evidenceSheetOpen ||
      pickingKickTarget
    ) {
      return null;
    }

    if (isRoleReveal) {
      if (isSelfRoleReady) return null;
      if (!hasPeekedRole) {
        return {
          key: "roleReveal:0",
          selector: '[data-coach-target="role-card"]',
          badge: "ฝึกสอน 1/2",
          title: "กดค้างเพื่อแง้มดูบทบาท",
          desc: "กดค้างที่ไพ่เพื่อดูว่าเป็น Master, Insider หรือชาวบ้าน (ปล่อยมือไพ่จะคว่ำทันที)",
          hasNext: false,
        };
      }
      const mission1Line =
        role === "master"
          ? "คุณคือ 👑 Master: รู้คำลับ รอตอบ ใช่/ไม่ใช่/ไม่รู้"
          : role === "insider"
          ? "คุณคือ 👁️ Insider: แอบรู้คำลับ เนียนใบ้ให้เพื่อนทายถูก"
          : "คุณคือ 🔍 ชาวบ้าน: ช่วยกันถามหาคำลับและจับผิดไส้ศึก";
      return {
        key: "roleReveal:1",
        selector: '[data-coach-target="role-ready"]',
        badge: "ฝึกสอน 2/2",
        title: mission1Line,
        desc: "กดปุ่มนี้เพื่อยืนยันพร้อมเริ่มเกม",
        hasNext: false,
      };
    }

    if (isPhase1) {
      if (coachStep === 0) {
        const desc =
          role === "master"
            ? "กดค้างที่ไพ่เพื่อแง้มดูคำลับ (เปลี่ยนคำได้ 1 ครั้งก่อนเริ่มถาม)"
            : role === "insider"
            ? "คุณแอบรู้คำลับแล้ว! กดค้างดูได้หากลืม และเนียนช่วยเพื่อนใบ้"
            : "คำลับถูกล็อกไว้สำหรับชาวบ้าน ช่วยกันถามคำถาม Master เพื่อทายให้ถูก";
        return {
          key: "phase1:0",
          selector: '[data-coach-target="secret-card"]',
          badge: isMaster ? "ฝึกสอน 1/3" : "ฝึกสอน 1/2",
          title: "ไพ่คำลับ (Hold-to-Peek)",
          desc,
          hasNext: true,
        };
      }
      if (isMaster) {
        if (coachStep === 1) {
          return {
            key: "phase1:1",
            selector: '[data-coach-target="answer-tiles"]',
            badge: "ฝึกสอน 2/3",
            title: "กดปั๊มตอบคำถามเพื่อน",
            desc: "กดปั๊มตอบเพื่อน (ใช่ / ไม่ใช่ / ไม่รู้) เพื่อบันทึกลงสมุดสืบสวน",
            hasNext: true,
          };
        }
        return {
          key: "phase1:2",
          selector: '[data-coach-target="word-found"]',
          badge: "ฝึกสอน 3/3",
          title: "มีคนทายคำลับถูกแล้ว!",
          desc: "เมื่อมีคนพูดคำลับถูกในวง กดปุ่มนี้เพื่อเลือกชื่อผู้ทายและพลิกนาฬิกา",
          hasNext: false,
        };
      }
      return {
        key: "phase1:nonmaster",
        selector: '[data-coach-target="non-master-actions"]',
        badge: "ฝึกสอน 2/2",
        title: "ขอจังหวะถาม & ปักหมุดเพื่อน",
        desc: "กดปุ่มเพื่อยกมือขอจังหวะถาม หรือแตะป้ายชื่อเพื่อนด้านบนเพื่อปักหมุดน่าสงสัย",
        hasNext: false,
      };
    }

    if (isPhase2) {
      if (coachStep === 0) {
        return {
          key: "phase2:0",
          selector: isDesktopViewport
            ? '[data-coach-target="timer-desktop"]'
            : '[data-coach-target="timer-mobile"]',
          badge: "ฝึกสอน 1/4",
          title: "นาฬิกาพลิกกลับแล้ว!",
          desc: "เวลาสอบสวนจับผิดจะเท่ากับเวลาที่ใช้ทายคำใน Phase 1",
          hasNext: true,
        };
      }
      if (coachStep === 1) {
        return {
          key: "phase2:1",
          selector: isDesktopViewport
            ? '[data-coach-target="evidence-desktop"]'
            : '[data-coach-target="evidence-mobile"]',
          badge: "ฝึกสอน 2/4",
          title: "ตรวจบันทึกและวงจุดสงสัย",
          desc: isDesktopViewport
            ? "แตะแถวคำถามในบันทึกเพื่อวงจุดน่าสงสัย"
            : "แตะแถบนี้เพื่อเปิดบันทึกสืบสวนและวงจุดน่าสงสัย",
          hasNext: true,
        };
      }
      if (coachStep === 2) {
        return {
          key: "phase2:2",
          selector: '[data-coach-target="players-arc"]',
          badge: "ฝึกสอน 3/4",
          title: "ปักหมุดผู้ต้องสงสัย",
          desc: "แตะป้ายชื่อผู้เล่นเพื่อปักหมุดน่าสงสัย 🔍 หรือบริสุทธิ์ ✓",
          hasNext: true,
        };
      }
      if (isMaster || isHost) {
        return {
          key: "phase2:3:host",
          selector: '[data-coach-target="start-vote"]',
          badge: "ฝึกสอน 4/4",
          title: "พร้อมลงคะแนนโหวต",
          desc: "คุยจับผิดเสร็จแล้ว กดปุ่มนี้เพื่อเข้าสู่โหวต 1",
          hasNext: false,
        };
      }
      return {
        key: "phase2:3:guest",
        selector: '[data-coach-target="ready-vote"]',
        badge: "ฝึกสอน 4/4",
        title: "ส่งสัญญาณพร้อมโหวต",
        desc: "คุยจับผิดเสร็จแล้ว กดปุ่มนี้เพื่อส่งสัญญาณให้ Master/Host เปิดโหวต",
        hasNext: false,
      };
    }

    if (isVoteA && !hasVotedA) {
      return {
        key: "voteA:0",
        selector: '[data-coach-target="v1-ballots"]',
        badge: "ฝึกสอน • โหวต 1",
        title: "โหวต 1: ตัดสินผู้ทายถูก",
        desc: "สงสัยว่าผู้ทายถูกเป็น Insider หรือไม่? ถ้าเสียงส่วนใหญ่สงสัยจะเปิดไพ่เฉลยทันที",
        hasNext: false,
      };
    }

    if (isVoteB && canPickV2) {
      return {
        key: "voteB:0",
        selector: '[data-coach-target="v2-grid"]',
        badge: "ฝึกสอน • โหวต 2",
        title: room.tieCandidates
          ? "โหวตชี้ขาดกรณีคะแนนเสมอ!"
          : "โหวต 2: ชี้ตัว INSIDER",
        desc: room.tieCandidates
          ? "คุณเป็นผู้ทายถูก! แตะเลือก 1 คนจากผู้ที่ได้คะแนนเท่ากันเพื่อปิดคดี"
          : "ผู้ทายถูกรอดแล้ว! แตะเลือกผู้ต้องสงสัยที่คิดว่าเป็น Insider ตัวจริง (ห้ามโหวตตัวเอง)",
        hasNext: false,
      };
    }

    if (isVerdict) {
      return {
        key: "verdict:0",
        selector: '[data-coach-target="verdict-card"]',
        badge: "จบรอบฝึกสอน",
        title: "เปิดไพ่เฉลยตัวจริงและสรุปผลโหวต",
        desc: "จบการฝึกสอนรอบแรกแล้ว! รอบถัดไปจะปิดโหมดฝึกสอนให้อัตโนมัติ",
        hasNext: false,
      };
    }

    return null;
  }

  const rawSpotlightStep = resolveSpotlightStep();
  const spotlightStep =
    rawSpotlightStep && !dismissedCoachKeys[rawSpotlightStep.key]
      ? rawSpotlightStep
      : null;

  // ==================== RENDER HELPERS ====================
  function renderStampBadge(answer: AnswerType) {
    if (answer === "yes") {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-heading text-[11px] font-bold border border-emeraldInk/75 text-emeraldInk bg-emeraldInk/10 -rotate-2">
          ✓ ใช่
        </span>
      );
    }
    if (answer === "no") {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-heading text-[11px] font-bold border border-red-700/75 text-red-700 bg-red-700/10 -rotate-2">
          ✗ ไม่ใช่
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-heading text-[11px] font-bold border border-ink-soft/75 text-ink-soft bg-ink-soft/10 -rotate-2">
        ? ไม่รู้
      </span>
    );
  }

  function renderNotepadRows() {
    if (reversedSignals.length === 0) {
      return (
        <div className="py-5 text-center text-xs text-ink-soft">
          ยังไม่มีสัญญาณคำตอบ
        </div>
      );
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
            className={`min-h-[40px] flex items-center justify-between gap-2 px-2 py-1.5 border-b border-dashed border-ink/15 text-xs cursor-pointer rounded transition ${
              isCircled ? "bg-crimson/15 ring-1 ring-crimson/75" : "hover:bg-brass/15"
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-ink-soft w-7">
                Q{sig.num}
              </span>
              {renderStampBadge(sig.answer)}
            </div>
            <span className="font-mono text-[11px] text-ink/70">
              {sig.timeStr}{" "}
              {isCircled && <span className="text-crimson font-bold ml-1">●</span>}
            </span>
          </div>
        );
      });
    }
    return reversedSignals.map((sig) => (
      <div
        key={sig.num}
        className="flex items-center justify-between gap-2 px-1.5 py-1.5 border-b border-dashed border-ink/15 text-xs"
      >
        <span className="font-mono text-xs font-bold text-ink-soft">
          Q{sig.num}
        </span>
        {renderStampBadge(sig.answer)}
        <span className="font-mono text-[11px] text-ink/60">{sig.timeStr}</span>
      </div>
    ));
  }

  const revealMeta =
    role === "master"
      ? {
          en: "MASTER",
          th: "ผู้กุมคำลับ",
          icon: "👑",
          frontCls: "bg-gradient-to-b from-[#FAF6EE] to-[#EADEC8] text-ink border-brass",
          slipCls: "bg-[#230E12] border-brass/55 text-brass-light",
          wLbl: "คำลับประจำรอบ",
          wVal: secret?.word ?? "...",
        }
      : role === "insider"
      ? {
          en: "INSIDER",
          th: "ไส้ศึกแฝงตัว",
          icon: "👁️",
          frontCls:
            "bg-gradient-to-br from-[#B81D2B] via-[#630D16] to-[#1A080C] text-ivory border-brass",
          slipCls: "bg-black/45 border-brass/55 text-brass-light",
          wLbl: "คำลับที่คุณแอบรู้",
          wVal: secret?.word ?? "...",
        }
      : {
          en: "COMMONER",
          th: "ชาวบ้านผู้สืบสวน",
          icon: "🔍",
          frontCls: "bg-gradient-to-b from-[#F8F4EC] to-[#E3DDD2] text-ink border-[#8A8177]",
          slipCls: "bg-ink/10 border-ink/15 text-ink-soft",
          wLbl: "คำลับประจำรอบ",
          wVal: "??? (ยังไม่รู้)",
        };

  return (
    <div
      className={`relative w-full h-[100dvh] table-felt text-ivory font-body flex flex-col overflow-hidden transition-shadow duration-300 ${
        isPhase2 ? "phase2-rim" : ""
      }`}
    >
      <div className="relative z-[5] w-full h-full max-w-7xl mx-auto px-3 desk:px-5 pt-safe pb-safe flex flex-col justify-between gap-2 min-h-0">
        {/* ================================================================
             LAYER 1: TOP STRIP & BANNERS
             ================================================================ */}
        <header className="shrink-0 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-brass/20">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs tracking-wider text-ivory/80 shrink-0">
                #{caseStr} • {room.code}
              </span>
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border truncate ${phasePillTone}`}
              >
                <span className="w-2 h-2 rounded-full bg-current animate-pulse shrink-0" />
                <span className="font-heading text-[11px] font-semibold truncate">
                  {phaseLabel}
                </span>
              </div>
            </div>

            {/* Mobile Menu Trigger (< 900px) */}
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setMenuOpen(true);
              }}
              className="desk:hidden min-w-[44px] min-h-[44px] px-3 rounded-xl bg-black/45 border border-brass/35 text-xs font-heading font-bold text-ivory flex items-center justify-center gap-1.5 shrink-0"
            >
              ☰ เมนู
            </button>

            {/* Desktop Inline Tools (>= 900px) */}
            <div className="hidden desk:flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleRequestExit}
                className="px-3 py-1.5 rounded-full bg-black/45 border border-brass/35 text-xs font-heading font-semibold text-ivory hover:border-brass disabled:opacity-50"
              >
                ← {isHost && isVerdict ? "Lobby" : "ออก"}
              </button>

              <button
                type="button"
                onClick={() => {
                  playTactileSound("card", soundEnabled);
                  onToggleTraining();
                }}
                className={`px-3 py-1.5 rounded-full bg-black/45 border text-xs font-heading font-semibold ${
                  trainingEnabled
                    ? "border-brass text-brass-light"
                    : "border-brass/30 text-ivory/55"
                }`}
              >
                🎓 ฝึกสอน: {trainingEnabled ? "ON" : "OFF"}
              </button>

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
                className="px-3 py-1.5 rounded-full bg-crimson/15 border border-crimson/50 text-xs font-heading font-semibold text-red-200 hover:bg-crimson/25 disabled:opacity-45"
                title={
                  kickableTargets.length === 0
                    ? "ไม่มีผู้เล่นที่สามารถโหวตเตะได้"
                    : "เสนอโหวตเตะผู้เล่น"
                }
              >
                {activeKickVote ? "⏳ โหวตเตะ" : "👢 โหวตเตะ"}
              </button>

              <button
                type="button"
                onClick={() => {
                  playTactileSound("flip", !soundEnabled);
                  onToggleSound();
                }}
                className={`px-3 py-1.5 rounded-full bg-black/45 border border-brass/35 text-xs font-heading font-semibold ${
                  soundEnabled ? "text-brass-light" : "text-ivory/55"
                }`}
              >
                {soundEnabled ? "🔊 เสียง ON" : "🔇 เสียง OFF"}
              </button>

              <button
                type="button"
                onClick={() => {
                  playTactileSound("card", soundEnabled);
                  setRulesOpen(true);
                }}
                className="px-3 py-1.5 rounded-full bg-black/45 border border-brass/35 text-xs font-heading font-semibold text-ivory hover:border-brass"
              >
                📖 กติกา
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="px-3 py-1.5 rounded-lg bg-crimson/25 border border-crimson text-red-200 text-xs font-semibold text-center"
            >
              {error}
            </div>
          )}

          {showSystemNotice && (
            <div
              role="status"
              className="px-3 py-1.5 rounded-lg bg-brass/15 border border-brass/55 text-amber-200 text-xs font-semibold"
            >
              📣 {room.systemNotice}
            </div>
          )}

          {activeKickVote && (
            <div
              role="dialog"
              aria-label="โหวตเตะผู้เล่น"
              className="px-3 py-2 rounded-xl bg-gradient-to-br from-red-950/90 to-[#2C0F14]/95 border border-crimson/75 text-ivory text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shadow-lg"
            >
              <span>
                🚨 <strong>{activeKickVote.initiatedByName}</strong> เสนอโหวตเตะ{" "}
                <strong>{activeKickVote.targetName}</strong>{" "}
                <span className="font-mono text-brass-light">
                  ({activeKickVote.yesIds.length}/{kickMajority} เสียง •{" "}
                  {kickSecLeft}s)
                </span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {canVoteKickNow ? (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        playTactileSound("stamp", soundEnabled);
                        onAction("cast_kick_vote", { approve: true });
                      }}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-crimson text-ivory font-heading font-bold text-xs"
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
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-white/15 border border-white/25 text-ivory font-heading font-bold text-xs"
                    >
                      ✗ ไม่เห็นด้วย
                    </button>
                  </>
                ) : activeKickVote.targetId === currentPlayerId ? (
                  <span className="font-mono text-[11px] text-red-200">
                    กำลังโหวตเกี่ยวกับคุณ...
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-amber-200">
                    ✓ ลงคะแนนแล้ว — รอเพื่อน
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ================================================================
               LAYER 2: PLAYERS RIBBON (MOBILE SNAP) / CURVED ARC (DESKTOP)
               ================================================================ */}
          <div
            data-coach-target="players-arc"
            aria-label="ผู้เล่นรอบโต๊ะ"
            className="ribbon-fade-mask flex desk:grid overflow-x-auto desk:overflow-visible snap-x snap-mandatory no-scrollbar gap-2 desk:gap-2.5 w-full max-w-5xl mx-auto py-0.5 rounded-xl"
            style={
              {
                gridTemplateColumns: `repeat(${Math.max(4, room.players.length)}, minmax(0, 1fr))`,
              } as CSSProperties
            }
          >
            {room.players.map((p, idx) => {
              const isPlayerMaster = p.id === room.masterId;
              const isGuesser = !isPhase1 && p.id === room.guesserId;
              const isRevealedInsider = insiderIdRevealed === p.id;
              const isSpeaking = pingActive && p.id === room.pingedPlayerId;
              const memo = privateMemos[p.id];
              const isInteractiveSeat = isPhase1 || isPhase2;
              const isMasterLockedInPhase2 = isPhase2 && isPlayerMaster;
              const isLocked = !isInteractiveSeat || isMasterLockedInPhase2;

              const votedV1 = isVoteA && room.voteASubmittedIds.includes(p.id);
              const votedV2 = isVoteB && room.voteBSubmittedIds.includes(p.id);
              const isV2Picked = isVoteB && p.id === v2TargetId;
              const isRoleReady = isRoleReveal && roleReadyIds.includes(p.id);
              const isSelfInReveal = isRoleReveal && p.id === currentPlayerId;

              const arc = getArcTransform(idx, room.players.length);
              const initial = Array.from(p.name)[0] ?? "?";
              const isBot = Boolean(p.isBot);

              let placardTone =
                "bg-gradient-to-b from-[#F8F3EA] to-[#EAE1D1] border-ink/15 border-b-[#CBBFA9]";
              if (
                isSelfInReveal ||
                (isVoteA && isGuesser) ||
                (isVerdict && isPlayerMaster && !isRevealedInsider)
              ) {
                placardTone =
                  "bg-gradient-to-b from-[#FAF6EE] to-[#EDE2CE] border-brass border-b-[#8F651C] ring-2 ring-brass/80";
              } else if (isV2Picked || (isVerdict && isRevealedInsider)) {
                placardTone =
                  "bg-gradient-to-b from-[#FDF0F1] to-[#F7DCE0] border-crimson border-b-[#74111B] ring-2 ring-crimson/85";
              } else if ((isPhase2 || isVoteB) && isGuesser) {
                placardTone =
                  "bg-gradient-to-b from-[#EDF9F4] to-[#DCEEE6] border-emeraldInk border-b-[#16523C] ring-2 ring-emeraldInk/70";
              } else if (isInteractiveSeat && isSpeaking) {
                placardTone =
                  "bg-gradient-to-b from-[#FFFBEB] to-[#FEF3C7] border-brass border-b-[#8F651C] ring-2 ring-brass";
              } else if (isInteractiveSeat && memo === "suspect" && !isLocked) {
                placardTone =
                  "bg-gradient-to-b from-[#FDF0F1] to-[#F7DCE0] border-crimson border-b-[#74111B] ring-2 ring-crimson/75";
              } else if (isInteractiveSeat && memo === "cleared" && !isLocked) {
                placardTone =
                  "bg-gradient-to-b from-[#EDF9F4] to-[#DCEEE6] border-emeraldInk border-b-[#16523C]";
              } else if (isRoleReady) {
                placardTone =
                  "bg-gradient-to-b from-[#EDF9F4] to-[#DCEEE6] border-emeraldInk border-b-[#154E3A]";
              } else if (isPhase2 && isPlayerMaster) {
                placardTone =
                  "bg-gradient-to-b from-[#FAF6EE] to-[#EDE2CE] border-brass/75 border-b-[#966C20]";
              }

              let rcCls =
                "bg-gradient-to-br from-[#C82333] to-[#74111B] border-ivory text-brass-light";
              let cardSymbol = "✦";
              if (isRoleReveal) {
                cardSymbol = isRoleReady ? "✓" : "✦";
                if (isRoleReady) {
                  rcCls =
                    "bg-gradient-to-br from-emeraldInk to-[#15523C] border-ivory text-ivory";
                }
              } else if (isVerdict) {
                if (isRevealedInsider) {
                  rcCls =
                    "bg-gradient-to-br from-crimson to-[#26090D] border-brass text-brass-light scale-110";
                  cardSymbol = "I";
                } else if (isPlayerMaster) {
                  rcCls =
                    "bg-gradient-to-br from-brass to-[#8F651C] border-ivory text-ink";
                  cardSymbol = "M";
                } else {
                  rcCls =
                    "bg-gradient-to-b from-[#FAF6EE] to-[#DED4C1] border-[#C5B9A3] text-ink";
                  cardSymbol = "C";
                }
              } else if (isPlayerMaster) {
                rcCls =
                  "bg-gradient-to-br from-brass to-[#8F651C] border-ivory text-ink";
                cardSymbol = "M";
              } else if (isGuesser) {
                rcCls =
                  "bg-gradient-to-br from-emeraldInk to-[#144D39] border-ivory text-ivory";
                cardSymbol = isVoteA ? "★" : "✓";
              }

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (isLocked) return;
                    onCycleMemo(p.id);
                    vibrate(10);
                    if (
                      trainingEnabled &&
                      !coachDismissedPhase &&
                      isPhase2 &&
                      coachStep === 2
                    ) {
                      setCoachStep(3);
                    }
                  }}
                  style={
                    {
                      "--arc-y": `${arc.y}px`,
                      "--arc-rot": `${arc.rot}deg`,
                    } as CSSProperties
                  }
                  className={`seat-arc snap-start shrink-0 w-[124px] desk:w-auto min-h-[44px] flex flex-col items-center justify-center gap-1 transition-transform duration-200 ${
                    isLocked
                      ? "cursor-default"
                      : "cursor-pointer active:scale-95"
                  }`}
                  title={
                    isLocked
                      ? p.name
                      : "แตะชื่อเพื่อนเพื่อปักหมุดน่าสงสัย / บริสุทธิ์"
                  }
                >
                  <div
                    className={`relative w-full rounded-xl border border-b-[3px] px-2 py-1.5 flex items-center gap-1.5 text-ink shadow-md min-w-0 ${placardTone}`}
                  >
                    {isInteractiveSeat && isSpeaking && (
                      <span className="absolute -top-2 -left-1.5 w-5 h-5 rounded-full bg-brass text-ink text-[10px] flex items-center justify-center border border-ivory z-10 shadow">
                        ✋
                      </span>
                    )}
                    {isInteractiveSeat && memo === "suspect" && !isLocked && (
                      <span className="absolute -top-2 -right-1.5 w-5 h-5 rounded-full bg-crimson text-ivory text-[10px] font-bold flex items-center justify-center border border-ivory z-10 shadow">
                        🔍
                      </span>
                    )}
                    {isInteractiveSeat && memo === "cleared" && !isLocked && (
                      <span className="absolute -top-2 -right-1.5 w-5 h-5 rounded-full bg-emeraldInk text-ivory text-[10px] font-bold flex items-center justify-center border border-ivory z-10 shadow">
                        ✓
                      </span>
                    )}
                    <span
                      className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-heading font-bold border ${
                        isBot
                          ? "bg-slate-800 text-blue-300 border-blue-300/40"
                          : "bg-[#2B1015] text-brass-light border-brass/50"
                      }`}
                    >
                      {isBot ? "🤖" : initial}
                    </span>
                    <span className="font-heading text-xs font-bold truncate">
                      {p.name}
                    </span>
                    {isPlayerMaster && (
                      <span className="ml-auto text-[11px] shrink-0">👑</span>
                    )}
                    {!isPhase1 && isGuesser && !isVerdict && (
                      <span className="ml-auto text-[11px] text-emeraldInk shrink-0">
                        ★
                      </span>
                    )}
                    {isVerdict && isRevealedInsider && (
                      <span className="ml-auto text-[11px] shrink-0">👁️</span>
                    )}
                    {(votedV1 || votedV2) && (
                      <span className="ml-auto w-2 h-2 rounded-full bg-emeraldInk shrink-0" />
                    )}
                    {isRoleReveal && (
                      <span
                        className={`ml-auto w-2 h-2 rounded-full shrink-0 ${
                          isRoleReady ? "bg-emeraldInk" : "bg-brass/60"
                        }`}
                      />
                    )}
                  </div>
                  <div
                    className={`hidden desk:flex w-6 h-8 rounded border-[1.5px] shadow-md items-center justify-center text-[9px] font-heading font-bold ${rcCls}`}
                  >
                    <span>{cardSymbol}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </header>

        {/* ================================================================
             LAYER 3: FOCUS STAGE (SWAPS BY PHASE)
             ================================================================ */}
        <section className="relative w-full flex-1 flex items-start justify-center rounded-2xl border-[1.5px] border-dashed border-brass/35 bg-black/25 shadow-[inset_0_0_0_4px_rgba(14,4,7,0.42)] px-3 py-2.5 desk:px-6 desk:py-5 min-h-0 overflow-y-auto">
          <span className="pointer-events-none absolute top-2 left-2 w-3.5 h-3.5 border-t-2 border-l-2 border-brass/60 rounded-tl" />
          <span className="pointer-events-none absolute top-2 right-2 w-3.5 h-3.5 border-t-2 border-r-2 border-brass/60 rounded-tr" />
          <span className="pointer-events-none absolute bottom-2 left-2 w-3.5 h-3.5 border-b-2 border-l-2 border-brass/60 rounded-bl" />
          <span className="pointer-events-none absolute bottom-2 right-2 w-3.5 h-3.5 border-b-2 border-r-2 border-brass/60 rounded-br" />

          {/* Floating Stamp Feedback (Phase I) */}
          {isPhase1 && floatingStamp && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute inset-0 overflow-hidden z-30"
            >
              <div
                key={floatingStamp.key}
                className={`floating-stamp z-40 px-5 py-2 rounded-xl border-4 font-heading text-xl font-bold bg-ivory/95 shadow-2xl whitespace-nowrap ${
                  floatingStamp.ans === "yes"
                    ? "text-emeraldInk border-emeraldInk"
                    : floatingStamp.ans === "no"
                    ? "text-red-700 border-red-700"
                    : "text-ink-soft border-ink-soft"
                }`}
              >
                {floatingStamp.ans === "yes"
                  ? "✓ ใช่ (YES)"
                  : floatingStamp.ans === "no"
                  ? "✗ ไม่ใช่ (NO)"
                  : "? ไม่รู้"}
              </div>
            </div>
          )}

          {/* -------------------- VIEW 0: ROLE REVEAL -------------------- */}
          {isRoleReveal && (
            <div className="my-auto w-full flex flex-col desk:flex-row items-center justify-center gap-3 desk:gap-8">
              <div
                role="button"
                tabIndex={0}
                data-coach-target="role-card"
                data-hold-peek="role"
                onPointerDown={(e) => {
                  e.preventDefault();
                  startHoldPeek("role", e);
                }}
                onPointerUp={() => endHoldPeek("role")}
                onPointerCancel={() => endHoldPeek("role")}
                onLostPointerCapture={() => endHoldPeek("role")}
                onKeyDown={(e) => {
                  if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                    e.preventDefault();
                    startHoldPeek("role");
                  }
                }}
                onKeyUp={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    endHoldPeek("role");
                  }
                }}
                onAnimationEnd={() => setRoleCardShaking(false)}
                aria-label="ไพ่บทบาทของคุณ กดค้างเพื่อแง้มดู"
                className={`card-scene w-[164px] h-[228px] sm:w-[180px] sm:h-[250px] desk:w-[208px] desk:h-[290px] cursor-pointer shrink-0 ${
                  holdingPeek ? "is-flipped" : ""
                } ${roleCardShaking ? "animate-lock-shake" : ""}`}
              >
                <div className="card-inner">
                  <div className="card-face rounded-2xl overflow-hidden shadow-2xl bg-gradient-to-br from-[#C82333] via-[#861420] to-[#4F0A12] border-[5px] border-ivory flex flex-col items-center justify-center p-3.5 text-center">
                    <div className="px-2.5 py-1 border-2 border-ivory/90 rounded bg-[#74111B]/90 -rotate-3 mb-2 font-mono text-[11px] font-bold tracking-widest">
                      YOUR ROLE
                    </div>
                    <p className="font-heading text-xs sm:text-sm font-bold leading-snug">
                      กดค้างเพื่อแง้มดู
                    </p>
                    <span className="text-[10.5px] text-ivory/80 mt-0.5">
                      (ปล่อยมือเพื่อคว่ำทันที)
                    </span>
                  </div>

                  <div
                    className={`card-face card-face-front rounded-2xl overflow-hidden shadow-2xl border-4 flex flex-col items-center justify-between p-3 desk:p-3.5 text-center ${revealMeta.frontCls}`}
                  >
                    <div className="w-full flex justify-between font-mono text-[9.5px] font-bold border-b border-current/20 pb-1">
                      <span>ROLE CARD</span>
                      <span>#{caseStr}</span>
                    </div>
                    <div className="text-3xl desk:text-4xl my-auto">
                      {revealMeta.icon}
                    </div>
                    <div className="w-full min-w-0">
                      <div className="font-display text-base desk:text-lg font-bold tracking-[0.12em]">
                        {revealMeta.en}
                      </div>
                      <div className="font-heading text-[11px] desk:text-xs font-semibold opacity-85">
                        {revealMeta.th}
                      </div>
                      <div
                        className={`mt-1.5 desk:mt-2 w-full rounded-lg px-2 py-1 desk:px-2.5 desk:py-1.5 border ${revealMeta.slipCls}`}
                      >
                        <span className="block font-heading text-[9px] opacity-80">
                          {revealMeta.wLbl}
                        </span>
                        <strong className="block font-heading text-sm desk:text-base leading-snug break-words">
                          {revealMeta.wVal}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center desk:items-start text-center desk:text-left max-w-xs desk:max-w-sm w-full gap-1.5 desk:gap-2.5 desk:rounded-2xl desk:bg-black/35 desk:border desk:border-brass/25 desk:p-5">
                <div className="px-2.5 py-0.5 desk:px-3 desk:py-1 rounded-full bg-black/45 border border-brass/35 font-mono text-[10px] desk:text-[10.5px] text-brass-light tracking-wider">
                  {hasPeekedRole
                    ? "✓ แง้มดูแล้ว • พร้อมกดยืนยัน"
                    : "HOLD TO PEEK • กดค้างที่ไพ่"}
                </div>
                <h2 className="font-heading text-base sm:text-lg desk:text-2xl font-bold text-ivory leading-snug">
                  เปิดดูไพ่บทบาทของคุณ
                </h2>
                <p className="text-[11.5px] desk:text-sm text-ivory/75 leading-relaxed">
                  กดค้างที่ไพ่เพื่อแง้มดูบทบาทและคำลับ ปล่อยมือเพื่อคว่ำทันที
                </p>

                <div className="w-full rounded-xl bg-black/45 border border-brass/30 px-3 py-2 desk:px-3.5 desk:py-2.5 flex flex-col gap-1.5 desk:gap-2 mt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-[11.5px] desk:text-xs">
                      ผู้เล่นที่พร้อมแล้ว
                    </span>
                    <strong className="font-mono text-xs text-brass-light">
                      {roleReadyIds.length} / {room.players.length} คน
                    </strong>
                  </div>
                  <div className="flex items-center justify-center desk:justify-start flex-wrap gap-1.5">
                    {room.players.map((p, i) => {
                      const ok = i < roleReadyIds.length;
                      return (
                        <div
                          key={p.id}
                          className={`w-6 h-6 desk:w-7 desk:h-7 rounded-full flex items-center justify-center font-mono text-[10px] desk:text-[11px] font-bold ${
                            ok
                              ? "bg-emeraldInk text-ivory border-2 border-ivory"
                              : "bg-black/50 text-ivory/40 border border-dashed border-brass/40"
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

          {/* -------------------- VIEW 1: PHASE I & PHASE II -------------------- */}
          {(isPhase1 || isPhase2) && (
            <div className="my-auto w-full h-full flex flex-col justify-between desk:justify-center gap-2.5">
              {/* Mobile Compact Timer Bar (< 900px) */}
              <div
                data-coach-target="timer-mobile"
                className="desk:hidden w-full rounded-xl bg-black/50 border border-brass/30 px-3 py-2 flex flex-col gap-1.5 shrink-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-heading text-xs font-semibold text-brass-light">
                    ⏳{" "}
                    {isPhase1
                      ? "เวลาสืบหาคำลับ"
                      : isPhase2Paused
                      ? "พักเวลาสอบสวน"
                      : "เวลาสอบสวนจับผิด"}
                  </span>
                  <span
                    className={`font-mono text-lg font-bold tracking-wider ${
                      isCritical ? "text-crimson" : "text-ivory"
                    }`}
                  >
                    {formatMMSS(remainingSec)}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${
                      isCritical ? "bg-crimson" : "bg-brass"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Center Playmat Grid */}
              <div className="flex-1 flex items-center justify-center desk:grid desk:grid-cols-[0.8fr_1.15fr_1fr_1.15fr] desk:items-center desk:justify-items-center gap-4 desk:gap-5 min-h-0">
                {/* 1. Desktop Only: Draw Deck */}
                <div className="hidden desk:flex flex-col items-center gap-1.5">
                  <span className="font-mono text-[10px] tracking-[0.16em] text-brass/80 uppercase">
                    กองไพ่คำศัพท์
                  </span>
                  <div
                    className={`w-[114px] h-[160px] rounded-xl bg-gradient-to-b from-[#F8F3EA] to-[#EAE1D1] text-ink border border-ink/15 -rotate-2 shadow-[0_3px_0_#DDD3C0,0_6px_0_#CCC0AA,0_9px_0_#B8AA92,0_20px_30px_rgba(0,0,0,0.62)] flex flex-col items-center justify-center p-3 text-center ${
                      isPhase2 ? "opacity-70" : ""
                    }`}
                  >
                    <span className="font-mono text-[9px] text-crimson font-bold tracking-[0.16em]">
                      DRAW DECK
                    </span>
                    <strong className="font-heading text-sm my-1">
                      {deckMeta.name}
                    </strong>
                    <span className="w-7 h-0.5 bg-brass/70 my-1" />
                    <span className="font-mono text-[11px] text-ink-soft">
                      {room.deck}
                    </span>
                  </div>
                </div>

                {/* 2. Hero Card: Secret Word (Hold-to-Peek) or Revealed Card */}
                {isPhase1 ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="hidden desk:block font-mono text-[10px] tracking-[0.16em] text-brass/80 uppercase">
                      คำลับประจำรอบ
                    </span>
                    <div
                      role="button"
                      tabIndex={0}
                      data-coach-target="secret-card"
                      data-hold-peek="secret"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        startHoldPeek("secret", e);
                      }}
                      onPointerUp={() => endHoldPeek("secret")}
                      onPointerCancel={() => endHoldPeek("secret")}
                      onLostPointerCapture={() => endHoldPeek("secret")}
                      onKeyDown={(e) => {
                        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                          e.preventDefault();
                          startHoldPeek("secret");
                        }
                      }}
                      onKeyUp={(e) => {
                        if (e.key === " " || e.key === "Enter") {
                          endHoldPeek("secret");
                        }
                      }}
                      onAnimationEnd={() => setLockShaking(false)}
                      aria-label={
                        canPeekWord
                          ? "การ์ดคำลับ กดค้างเพื่อแง้มดู"
                          : "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน"
                      }
                      className={`card-scene w-[184px] h-[244px] desk:w-[176px] desk:h-[246px] cursor-pointer ${
                        holdingPeek && canPeekWord ? "is-flipped" : ""
                      } ${lockShaking ? "animate-lock-shake" : ""}`}
                    >
                      <div className="card-inner">
                        <div className="card-face rounded-xl overflow-hidden shadow-2xl bg-gradient-to-br from-[#C82333] via-[#861420] to-[#4F0A12] border-[5px] border-ivory flex flex-col items-center justify-center p-3 text-center">
                          <div className="px-2.5 py-1 border-2 border-ivory/90 rounded bg-[#74111B]/90 -rotate-3 mb-2 font-mono text-[11px] font-bold">
                            CLASSIFIED
                          </div>
                          {canPeekWord ? (
                            <p className="font-heading text-xs font-bold leading-snug">
                              กดค้างเพื่อแง้มดูคำลับ
                              <br />
                              <span className="font-normal text-[10.5px] opacity-85">
                                (ปล่อยมือเพื่อคว่ำทันที)
                              </span>
                            </p>
                          ) : (
                            <p className="font-heading text-xs font-bold leading-snug">
                              🔒 ล็อกคำลับ
                              <br />
                              <span className="font-normal text-[10.5px] opacity-85">
                                (สำหรับชาวบ้าน)
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="card-face card-face-front rounded-xl overflow-hidden shadow-2xl bg-gradient-to-b from-[#FAF6EE] to-[#ECE4D5] text-ink border-4 border-brass flex flex-col items-center justify-between p-3 text-center">
                          <div className="w-full flex justify-between font-mono text-[10px] border-b border-ink/15 pb-1">
                            <span>SECRET WORD</span>
                            <span className="text-crimson font-bold">
                              #{caseStr}
                            </span>
                          </div>
                          <div className="my-auto">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-brass/25 text-[#8F651C] font-heading text-[10px] font-bold mb-1.5">
                              {secret?.category ?? deckMeta.name}
                            </span>
                            <div className="font-heading text-xl font-bold leading-snug">
                              {secret?.word ?? "???"}
                            </div>
                          </div>
                          <div className="w-full pt-1.5 border-t border-ink/15">
                            <span className="font-heading text-[10px] text-ink-soft">
                              ปล่อยมือเพื่อซ่อนคำลับ
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Skip Word Button BELOW the card so Master doesn't need to hold card to skip */}
                    {isMaster && !room.skipUsed && room.signals.length === 0 && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => {
                          playTactileSound("flip", soundEnabled);
                          vibrate(15);
                          onAction("skip_word");
                        }}
                        className="mt-1 min-h-[36px] px-3 py-1 rounded-full bg-black/45 border border-brass/40 text-brass-light font-heading text-xs font-semibold hover:bg-brass/20 transition disabled:opacity-50"
                      >
                        ↻ เปลี่ยนคำลับ (Skip ได้ 1 ครั้ง)
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="hidden desk:block font-mono text-[10px] tracking-[0.16em] text-brass/80 uppercase">
                      คำลับที่เฉลยแล้ว
                    </span>
                    <div className="w-[184px] h-[244px] desk:w-[176px] desk:h-[246px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#ECE4D5] text-ink border-4 border-brass -rotate-1 shadow-[0_4px_0_#CBBFA9,0_18px_34px_rgba(0,0,0,0.66)] flex flex-col items-center justify-between p-3 text-center">
                      <div className="w-full flex justify-between font-mono text-[10px] border-b border-ink/15 pb-1">
                        <span>REVEALED</span>
                        <span className="text-emeraldInk font-bold">
                          #{caseStr}
                        </span>
                      </div>
                      <div className="my-auto">
                        <span className="inline-block px-2 py-0.5 rounded border border-emeraldInk/70 bg-emeraldInk/10 text-emeraldInk font-heading text-[10px] font-bold mb-1.5">
                          ✓ ทายถูกแล้ว!
                        </span>
                        <div className="font-heading text-xl font-bold">
                          {secret?.word ?? "—"}
                        </div>
                        <div className="font-heading text-[10px] text-ink-soft mt-1">
                          หมวด: {secret?.category ?? deckMeta.name}
                        </div>
                      </div>
                      <div className="w-full rounded-lg bg-[#230E12] text-ivory px-2.5 py-1.5 border border-brass/45 text-left">
                        <div className="font-heading text-[11px] font-bold text-brass-light truncate">
                          ★ ผู้ทายถูก: {guesser?.name ?? "—"}
                        </div>
                        <div className="font-mono text-[9.5px] opacity-75">
                          ใช้เวลาทาย {formatMMSS(room.phase2DurationSec)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. Desktop Only: Brass Hourglass SVG */}
                <div
                  data-coach-target="timer-desktop"
                  className="hidden desk:flex flex-col items-center justify-center rounded-2xl p-2"
                >
                  <div
                    onClick={() => {
                      if (!isPhase2) return;
                      setHourglassFlipped((p) => !p);
                      playTactileSound("flip", soundEnabled);
                    }}
                    title={isPhase2 ? "คลิกเพื่อพลิกนาฬิกาทราย" : undefined}
                    className={`relative w-36 h-36 rounded-full bg-[radial-gradient(circle_at_50%_45%,#231115_0%,#120608_78%)] flex items-center justify-center transition-shadow ${
                      isPhase2 ? "cursor-pointer" : ""
                    } ${
                      isCritical
                        ? "shadow-[0_0_28px_rgba(217,43,58,0.6),0_14px_30px_rgba(0,0,0,0.68)]"
                        : "shadow-[0_14px_30px_rgba(0,0,0,0.68),inset_0_2px_6px_rgba(242,203,120,0.16)]"
                    }`}
                  >
                    <svg
                      className="absolute inset-0 w-full h-full -rotate-90"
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
                        strokeDasharray={RING_CIRC}
                        strokeDashoffset={dashOffset.toFixed(1)}
                        style={{
                          transition:
                            "stroke-dashoffset 0.35s linear, stroke 0.3s ease",
                        }}
                      />
                    </svg>
                    <svg
                      className={`hourglass-svg relative z-10 w-16 h-16 ${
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
                      <rect x="17" y="10" width="2.5" height="44" fill="#9A6D1F" />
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
                      <circle cx="32" cy="31" r="1.2" fill="#F2CB78" className="sand-p1" />
                      <circle cx="31.5" cy="31" r="1" fill="#D9A441" className="sand-p2" />
                      <circle cx="32.5" cy="31" r="1.1" fill="#FFF3C4" className="sand-p3" />
                    </svg>
                  </div>
                  <div className="mt-2 text-center">
                    <div
                      className={`font-mono text-[28px] font-bold tracking-wider leading-none ${
                        isCritical ? "text-crimson" : "text-ivory"
                      }`}
                    >
                      {formatMMSS(remainingSec)}
                    </div>
                    <span className="block mt-1 font-heading text-[10.5px] text-brass/90">
                      {isPhase1
                        ? isCritical
                          ? "เวลาใกล้หมดแล้ว!"
                          : "กำลังสืบหาคำลับ"
                        : isPhase2Paused
                        ? "พักเวลาสอบสวนชั่วคราว"
                        : "เวลาจับผิด (เท่าเวลาที่ใช้ทาย)"}
                    </span>
                  </div>
                </div>

                {/* 4. Desktop Only: Evidence Clipboard */}
                <div className="hidden desk:flex w-full max-w-[260px] flex-col items-center">
                  <div
                    data-coach-target="evidence-desktop"
                    className="relative w-full bg-gradient-to-b from-[#F8F3EA] to-[#EDE5D6] text-ink rounded-md border border-[#D5CAB6] rotate-1 shadow-[0_3px_0_#D3C8B4,0_16px_32px_rgba(0,0,0,0.56)] px-3.5 pt-4 pb-3"
                  >
                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-12 h-3.5 rounded-t bg-gradient-to-b from-brass-light to-[#9A6D1F] border border-[#6E4D12] shadow" />
                    <div className="flex items-center justify-between border-b-2 border-crimson/70 pb-1.5 mb-1">
                      <span className="font-heading text-xs font-bold">
                        บันทึกการสืบสวน
                      </span>
                      <span className="font-heading text-[10px] font-bold text-crimson">
                        {isPhase2 ? "แตะวงจุดสงสัย" : `#${caseStr}`}
                      </span>
                    </div>
                    <div className="max-h-[155px] overflow-y-auto">
                      {renderNotepadRows()}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile 1-Line Evidence Pill (< 900px) */}
              <button
                type="button"
                data-coach-target="evidence-mobile"
                onClick={() => {
                  setEvidenceSheetOpen(true);
                  playTactileSound("flip", soundEnabled);
                }}
                className="desk:hidden w-full min-h-[44px] rounded-xl bg-black/55 border border-brass/35 px-3 py-2 flex items-center justify-between gap-2 text-xs font-heading text-ivory shrink-0 active:bg-black/75"
              >
                {room.signals.length === 0 ? (
                  <>
                    <span className="truncate">
                      📝 บันทึกสืบสวน (0) • ยังไม่มีคำตอบ
                    </span>
                    <span className="shrink-0 text-brass-light font-bold">
                      ดูทั้งหมด ▲
                    </span>
                  </>
                ) : (
                  (() => {
                    const last = room.signals[room.signals.length - 1];
                    const lbl =
                      last.answer === "yes"
                        ? "✓ ใช่"
                        : last.answer === "no"
                        ? "✗ ไม่ใช่"
                        : "? ไม่รู้";
                    const clr =
                      last.answer === "yes"
                        ? "text-emerald-300"
                        : last.answer === "no"
                        ? "text-red-300"
                        : "text-ivory/80";
                    return (
                      <>
                        <span className="truncate">
                          📝 บันทึก ({room.signals.length}) • ล่าสุด Q{last.num}:{" "}
                          <strong className={clr}>{lbl}</strong>
                        </span>
                        <span className="shrink-0 text-brass-light font-bold">
                          {isPhase2 ? "วงจุดสงสัย ▲" : "ดูทั้งหมด ▲"}
                        </span>
                      </>
                    );
                  })()
                )}
              </button>
            </div>
          )}

          {/* -------------------- VIEW 2: VOTE 1 -------------------- */}
          {isVoteA && (
            <div className="my-auto w-full flex flex-col desk:flex-row items-center justify-center gap-5 desk:gap-8">
              <div className="relative w-full max-w-[270px] p-4 flex flex-col items-center text-center bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-[3px] border-brass border-b-[6px] border-b-[#B5A891] rounded-2xl shadow-2xl -rotate-1">
                <span className="px-2.5 py-0.5 rounded-full bg-crimson text-ivory font-mono text-[10px] font-bold tracking-wider -mt-7 mb-2 border-2 border-ivory">
                  SUSPECT #1 • ผู้ทายถูก
                </span>
                <div className="w-14 h-14 rounded-full bg-emeraldInk text-ivory text-2xl font-heading font-bold flex items-center justify-center border-4 border-brass">
                  {guesser
                    ? guesser.isBot
                      ? "🤖"
                      : Array.from(guesser.name)[0]
                    : "?"}
                </div>
                <h2 className="font-heading text-xl font-bold mt-2">
                  {guesser?.name ?? "ผู้ทายถูก"}
                </h2>
                <p className="font-heading text-xs text-ink-soft mt-0.5">
                  ทายคำลับถูกในเวลา{" "}
                  <strong className="font-mono text-ink">
                    {formatMMSS(room.phase2DurationSec)}
                  </strong>
                </p>
                <div className="w-full mt-3 pt-2 border-t border-dashed border-ink/20 flex justify-between items-center text-xs">
                  <span className="text-ink-soft">คำลับประจำรอบ</span>
                  <span className="font-heading px-2 py-0.5 rounded bg-[#230E12] text-brass-light font-bold">
                    {revealedWord}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center text-center max-w-sm gap-2">
                <div className="px-3 py-1 rounded-full bg-black/45 border border-brass/35 font-mono text-[10.5px] text-brass-light">
                  VOTE 1 OF 2 • SECRET BALLOT
                </div>
                <h3 className="font-heading text-lg desk:text-xl font-bold">
                  ตัดสินผู้ทายถูก:{" "}
                  <span className="text-brass-light underline">
                    {guesser?.name ?? ""}
                  </span>{" "}
                  คือ Insider หรือไม่?
                </h3>
                <p className="text-xs desk:text-sm text-ivory/80">
                  หากเสียงส่วนใหญ่ “สงสัย” จะเปิดไพ่เฉลยทันที
                </p>
                <div className="w-full rounded-xl bg-black/45 border border-brass/30 px-3.5 py-2 flex justify-between font-heading text-xs">
                  <span>ลงคะแนนแล้ว</span>
                  <strong className="font-mono text-brass-light">
                    {room.voteASubmittedIds.length} / {room.players.length} คน
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* -------------------- VIEW 3: VOTE 2 -------------------- */}
          {isVoteB && (
            <div className="my-auto w-full flex flex-col items-center gap-3">
              <div className="flex flex-wrap justify-center gap-1.5">
                <span className="font-heading px-2.5 py-0.5 rounded-full bg-emeraldInk/25 border border-emeraldInk/70 text-emerald-200 text-[11px]">
                  ✓ {guesser?.name ?? ""} รอดจากโหวต 1
                  {room.voteAResult
                    ? ` (ใช่ ${room.voteAResult.yesCount} / ไม่ใช่ ${room.voteAResult.noCount})`
                    : ""}
                </span>
                <span className="font-heading px-2.5 py-0.5 rounded-full bg-black/45 border border-brass/35 text-brass-light text-[11px]">
                  คำลับ: {revealedWord}
                </span>
                <span className="font-mono px-2.5 py-0.5 rounded-full bg-crimson/20 border border-crimson/55 text-[11px]">
                  ลงคะแนน {room.voteBSubmittedIds.length} /{" "}
                  {room.players.length}
                </span>
              </div>

              <h2 className="font-heading text-base desk:text-lg font-bold text-center">
                {room.tieCandidates ? (
                  <>
                    คะแนนเสมอกัน!{" "}
                    <span className="text-brass-light">
                      {guesser?.name ?? ""}
                    </span>{" "}
                    เป็นผู้ชี้ขาด
                  </>
                ) : (
                  <>
                    แตะเลือกผู้ต้องสงสัยที่คิดว่าเป็น{" "}
                    <span className="text-crimson">INSIDER</span>
                  </>
                )}
              </h2>

              <div
                data-coach-target="v2-grid"
                className="w-full max-w-2xl grid grid-cols-2 desk:grid-cols-4 gap-2.5 rounded-2xl p-1"
              >
                {vote2Candidates.map((p) => {
                  const isSelf = !room.tieCandidates && p.id === currentPlayerId;
                  const isAccused = p.id === v2TargetId;
                  const tieVotes = room.voteBCounts?.[p.id];
                  const disabledCard = !canPickV2 || busyAction || isSelf;
                  const initial = Array.from(p.name)[0] ?? "?";

                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabledCard}
                      onClick={() => {
                        if (disabledCard) return;
                        setV2TargetId(p.id);
                        playTactileSound("card", soundEnabled);
                      }}
                      className={`relative min-h-[108px] rounded-2xl border-2 border-b-[5px] px-2.5 py-3 flex flex-col items-center justify-center text-center gap-1.5 transition ${
                        isSelf
                          ? "bg-ivory/60 border-ink/10 border-b-ink/20 text-ink/50 cursor-not-allowed"
                          : isAccused
                          ? "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-crimson border-b-[#8F1520] ring-2 ring-crimson/80 -translate-y-0.5 shadow-xl"
                          : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-ink/15 border-b-[#C5B9A3] shadow-lg"
                      }`}
                    >
                      {isAccused && (
                        <span className="absolute -top-2.5 right-2 px-2 py-0.5 rounded-full bg-crimson text-ivory font-heading text-[10px] font-bold border border-ivory">
                          🎯 ชี้ตัว
                        </span>
                      )}
                      {isSelf && (
                        <span className="absolute -top-2.5 right-2 px-2 py-0.5 rounded-full bg-ink text-ivory font-heading text-[10px] font-bold">
                          ตัวคุณเอง
                        </span>
                      )}
                      <span className="w-10 h-10 rounded-full bg-[#2B1015] text-brass-light text-base font-heading font-bold flex items-center justify-center border-2 border-brass/70">
                        {p.isBot ? "🤖" : initial}
                      </span>
                      <strong className="font-heading text-sm truncate w-full">
                        {p.name}
                      </strong>
                      <span className="text-[11px] text-ink-soft">
                        {isSelf
                          ? "ห้ามโหวตตัวเอง"
                          : room.tieCandidates && tieVotes !== undefined
                          ? `ได้ ${tieVotes} โหวต`
                          : p.isBot
                          ? "บอท"
                          : "ผู้ต้องสงสัย"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* -------------------- VIEW 4: VERDICT / TIMEOUT -------------------- */}
          {isVerdict && room.verdict && (
            <div className="my-auto w-full flex flex-col desk:flex-row items-center justify-center gap-5 desk:gap-8">
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <div
                  role="button"
                  tabIndex={0}
                  data-coach-target="verdict-card"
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
                  title="คลิกเพื่อพลิกไพ่ดูอีกครั้ง"
                  className={`card-scene w-[144px] h-[200px] desk:w-[172px] desk:h-[240px] cursor-pointer ${
                    verdictRevealed ? "is-revealed" : ""
                  }`}
                >
                  <div className="card-inner">
                    <div className="card-face rounded-xl overflow-hidden shadow-2xl bg-gradient-to-br from-[#C82333] to-[#6D1018] border-4 border-ivory flex items-center justify-center">
                      <span className="font-mono text-xs font-bold tracking-[0.18em] border border-ivory/75 px-2.5 py-1 rounded -rotate-6">
                        CLASSIFIED
                      </span>
                    </div>
                    <div className="card-face card-face-front rounded-xl overflow-hidden shadow-2xl bg-gradient-to-br from-[#B81D2B] via-[#630D16] to-[#1D0B0F] border-4 border-brass flex flex-col items-center justify-between p-3 text-center">
                      <div className="w-full flex justify-between font-mono text-[9.5px] text-brass-light border-b border-brass/35 pb-1">
                        <span>ROLE REVEAL</span>
                        <span>★</span>
                      </div>
                      <div className="text-4xl desk:text-5xl my-auto">👁️</div>
                      <div className="w-full">
                        <div className="font-mono text-[11px] font-bold tracking-[0.2em] text-brass-light">
                          INSIDER
                        </div>
                        <div className="mt-1 px-2 py-1 rounded-md bg-ivory text-ink font-heading text-sm font-bold truncate">
                          {insiderPlayerRevealed?.name ?? "—"}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center desk:items-start text-center desk:text-left gap-2 w-full max-w-md">
                <div
                  className={`px-3 py-1 rounded-lg border-[3px] border-double font-heading text-sm desk:text-base font-bold ${
                    room.verdict.winners === "citizens"
                      ? "text-emerald-300 border-emerald-400 bg-emerald-950/75"
                      : room.verdict.winners === "insider"
                      ? "text-red-300 border-red-400 bg-red-950/80"
                      : "text-amber-200 border-brass bg-[#261A0C]/85"
                  }`}
                >
                  {room.verdict.winners === "citizens"
                    ? `🏆 CASE SOLVED • ${room.verdict.title}`
                    : room.verdict.winners === "insider"
                    ? `👁️ INSIDER ESCAPED • ${room.verdict.title}`
                    : `⏳ TIME’S UP • ${room.verdict.title}`}
                </div>
                <p className="text-xs desk:text-sm text-ivory/85">
                  {room.verdict.detail}
                </p>

                <div className="w-full p-3 text-xs bg-gradient-to-b from-[#F8F3EA] to-[#EAE1D1] text-ink border border-[#D5CAB6] border-b-4 border-b-[#C5B9A3] rounded-xl flex flex-col gap-2 text-left shadow-xl">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-white/75 px-2.5 py-1.5 border border-ink/10">
                      <span className="block text-[10px] text-ink-soft">
                        คำลับประจำรอบ
                      </span>
                      <strong className="font-heading text-sm text-crimson">
                        {room.verdict.word}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white/75 px-2.5 py-1.5 border border-ink/10">
                      <span className="block text-[10px] text-ink-soft">
                        เวลาที่ใช้ทาย
                      </span>
                      <strong className="font-mono text-sm">
                        {room.status === "timeout"
                          ? `${formatMMSS(phase1Total)} (หมดเวลา)`
                          : formatMMSS(room.phase2DurationSec)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {room.verdict.voteBreakdown &&
                    room.verdict.voteBreakdown.length > 0 ? (
                      room.verdict.voteBreakdown.map((v, i) => (
                        <span
                          key={i}
                          className={`px-2 py-0.5 rounded-md border font-heading text-[11px] ${
                            v.hit
                              ? "bg-emeraldInk/15 border-emeraldInk/50 text-emeraldInk font-semibold"
                              : "bg-ink/5 border-ink/15 text-ink-soft"
                          }`}
                        >
                          {v.voterName} → <strong>{v.targetName}</strong>{" "}
                          {v.hit ? "✓" : ""}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-ink-soft italic">
                        {room.status === "timeout"
                          ? "ไม่มีการโหวตเนื่องจากหมดเวลาใน Phase I"
                          : `คำลับประจำรอบคือ "${room.verdict.word}"`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ================================================================
             LAYER 4: THUMB ZONE DOCK (ADAPTS TO ALL PHASES & ROLES)
             ================================================================ */}
        <section
          aria-label="แผงควบคุมการเล่น"
          className="w-full max-w-3xl mx-auto rounded-2xl bg-[#14070A]/95 border border-brass/35 shadow-[inset_0_4px_12px_rgba(0,0,0,0.7),0_12px_28px_rgba(0,0,0,0.65)] px-3 py-2.5 desk:px-5 desk:py-3 shrink-0"
        >
          {/* ROLE REVEAL TRAY */}
          {isRoleReveal && (
            <div className="grid grid-cols-2 desk:flex desk:flex-row items-center justify-between gap-2 desk:gap-4">
              <button
                type="button"
                data-hold-peek="role"
                onPointerDown={(e) => {
                  e.preventDefault();
                  startHoldPeek("role", e);
                }}
                onPointerUp={() => endHoldPeek("role")}
                onPointerCancel={() => endHoldPeek("role")}
                onLostPointerCapture={() => endHoldPeek("role")}
                className="w-full desk:flex-1 min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-2.5 desk:px-4 py-2 flex items-center justify-center gap-1.5 desk:gap-2.5 shadow-lg active:translate-y-0.5"
              >
                <span className="text-lg desk:text-xl">👁️</span>
                <span className="font-heading text-xs sm:text-sm font-bold">
                  <span className="desk:hidden">กดค้างแง้มดู</span>
                  <span className="hidden desk:inline">กดค้างเพื่อแง้มดูบทบาท</span>
                </span>
              </button>
              <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
              <button
                type="button"
                data-coach-target="role-ready"
                disabled={busyAction || isSelfRoleReady}
                onClick={handleConfirmRoleReady}
                className={`w-full desk:w-[82px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-full border-2 desk:border-[3px] border-brass text-ivory font-heading flex desk:flex-col items-center justify-center gap-1.5 desk:gap-0.5 shrink-0 transition active:translate-y-0.5 px-2 ${
                  isSelfRoleReady
                    ? "bg-gradient-to-br from-[#2D9A74] to-[#104231] shadow-[0_4px_0_#0B2D21]"
                    : "bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] shadow-[0_4px_0_#5E0A12]"
                } ${!hasPeekedRole && !isSelfRoleReady ? "opacity-45 grayscale" : ""}`}
              >
                <span className="text-sm desk:text-base">{isSelfRoleReady ? "⏳" : "✓"}</span>
                <span className="text-xs sm:text-sm desk:text-[11px] font-bold">
                  {isSelfRoleReady
                    ? `รอเพื่อน (${roleReadyIds.length}/${room.players.length})`
                    : "พร้อมเริ่มเกม"}
                </span>
              </button>
            </div>
          )}

          {/* PHASE I — MASTER POV */}
          {isPhase1 && isMaster && (
            <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-4">
              <div
                data-coach-target="answer-tiles"
                className="grid grid-cols-3 gap-2 desk:gap-2.5 w-full desk:flex-1 rounded-xl"
              >
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    vibrate(15);
                    onAction("stamp", { answer: "yes" });
                  }}
                  className={`relative min-h-[54px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-emeraldInk px-2 py-2 flex flex-col items-center justify-center shadow-lg transition ${
                    depressedKey === "yes" ? "translate-y-1 border-b-2" : "active:translate-y-0.5"
                  }`}
                >
                  <span className="hidden desk:block absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 rounded bg-ink/10 text-ink/70">
                    [1]
                  </span>
                  <span className="text-lg font-bold text-emeraldInk leading-none">
                    ✓
                  </span>
                  <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                    ใช่ (YES)
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    vibrate(15);
                    onAction("stamp", { answer: "no" });
                  }}
                  className={`relative min-h-[54px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-red-700 px-2 py-2 flex flex-col items-center justify-center shadow-lg transition ${
                    depressedKey === "no" ? "translate-y-1 border-b-2" : "active:translate-y-0.5"
                  }`}
                >
                  <span className="hidden desk:block absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 rounded bg-ink/10 text-ink/70">
                    [2]
                  </span>
                  <span className="text-lg font-bold text-red-700 leading-none">
                    ✗
                  </span>
                  <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                    ไม่ใช่ (NO)
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    vibrate(15);
                    onAction("stamp", { answer: "maybe" });
                  }}
                  className={`relative min-h-[54px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-ink-soft px-2 py-2 flex flex-col items-center justify-center shadow-lg transition ${
                    depressedKey === "maybe" ? "translate-y-1 border-b-2" : "active:translate-y-0.5"
                  }`}
                >
                  <span className="hidden desk:block absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 rounded bg-ink/10 text-ink/70">
                    [3]
                  </span>
                  <span className="text-lg font-bold text-ink-soft leading-none">
                    ?
                  </span>
                  <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                    ไม่รู้
                  </span>
                </button>
              </div>
              <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
              <div className="w-full desk:w-auto flex flex-col items-center shrink-0">
                <button
                  type="button"
                  data-coach-target="word-found"
                  disabled={busyAction}
                  onClick={() => onSetPickingGuesser(true)}
                  className={`w-full desk:w-[82px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-full bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 active:translate-y-0.5 ${
                    depressedKey === "found" ? "translate-y-1" : ""
                  }`}
                >
                  <span className="text-base">🎯</span>
                  <span className="text-sm desk:text-[11px] font-bold">
                    ทายถูกแล้ว!
                  </span>
                </button>
                <span className="hidden desk:block font-mono text-[9.5px] text-brass/80 mt-1">
                  [ENTER]
                </span>
              </div>
            </div>
          )}

          {/* PHASE I — NON-MASTER POV */}
          {isPhase1 && !isMaster && (
            <div
              data-coach-target="non-master-actions"
              className="flex flex-col desk:flex-row items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 text-xs desk:text-sm text-ivory/90">
                <span className="text-lg">{role === "insider" ? "👁️" : "🔍"}</span>
                <span className="font-heading">
                  {role === "insider"
                    ? "คุณคือ Insider — คอยชี้นำอย่างแนบเนียน (แตะชื่อเพื่อนด้านบนเพื่อปักหมุด)"
                    : "แตะชื่อเพื่อนด้านบนเพื่อปักหมุดคนน่าสงสัย"}
                </span>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  vibrate(15);
                  onAction("ping_hand");
                }}
                className="w-full desk:w-auto min-h-[48px] px-4 py-2 rounded-xl bg-gradient-to-b from-[#E8B857] to-[#C6902B] text-[#1A1108] border border-brass-light shadow-[0_3px_0_#7C5615] font-heading text-xs desk:text-sm font-bold flex items-center justify-center gap-2 active:translate-y-0.5"
              >
                <span>✋</span>
                <span>ขอจังหวะถาม</span>
                <span className="hidden desk:inline font-mono text-[10px] opacity-75">
                  [SPC]
                </span>
              </button>
            </div>
          )}

          {/* PHASE II — MASTER / HOST POV */}
          {isPhase2 && (isMaster || isHost) && (
            <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-4">
              <div className="grid grid-cols-2 gap-2.5 w-full desk:flex-1">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("flip", soundEnabled);
                    vibrate(15);
                    onAction("ping_hand");
                  }}
                  className={`relative min-h-[50px] rounded-xl border border-ink/15 border-b-[5px] px-3 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5 ${
                    isSelfRaisingHand
                      ? "bg-gradient-to-b from-brass-light to-brass text-ink border-b-[#7D5410]"
                      : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-b-[#B88324]"
                  }`}
                >
                  <span className="hidden desk:block absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 rounded bg-ink/10 text-ink/70">
                    [H]
                  </span>
                  <span className="text-base leading-none">✋</span>
                  <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                    ขอพูดแย้ง
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("flip", soundEnabled);
                    onAction("toggle_phase2_pause");
                  }}
                  className="relative min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-ink-soft px-3 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5"
                >
                  <span className="hidden desk:block absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 rounded bg-ink/10 text-ink/70">
                    [SPACE]
                  </span>
                  <span className="text-base leading-none">
                    {isPhase2Paused ? "▶" : "⏸"}
                  </span>
                  <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                    {isPhase2Paused ? "เดินเวลาต่อ" : "พักเวลา"}
                  </span>
                </button>
              </div>
              <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
              <div className="w-full desk:w-auto flex flex-col items-center shrink-0">
                <button
                  type="button"
                  data-coach-target="start-vote"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("chime", soundEnabled);
                    onAction("start_vote");
                  }}
                  className="w-full desk:w-[82px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-full bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 active:translate-y-0.5"
                >
                  <span className="text-base">⚖️</span>
                  <span className="text-sm desk:text-[11px] font-bold">
                    เข้าสู่โหวต 1
                  </span>
                </button>
                <span className="hidden desk:block font-mono text-[9.5px] text-brass/80 mt-1">
                  [ENTER]
                </span>
              </div>
            </div>
          )}

          {/* PHASE II — NON-MASTER / NON-HOST POV */}
          {isPhase2 && !isMaster && !isHost && (
            <div className="grid grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  playTactileSound("flip", soundEnabled);
                  vibrate(15);
                  onAction("ping_hand");
                }}
                className={`min-h-[50px] rounded-xl border border-ink/15 border-b-[5px] px-3 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5 ${
                  isSelfRaisingHand
                    ? "bg-gradient-to-b from-brass-light to-brass text-ink border-b-[#7D5410]"
                    : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-b-[#B88324]"
                }`}
              >
                <span className="text-base leading-none">✋</span>
                <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                  ยกมือขอพูดแย้ง
                </span>
              </button>
              <button
                type="button"
                data-coach-target="ready-vote"
                disabled={busyAction}
                onClick={() => {
                  playTactileSound("pin", soundEnabled);
                  vibrate(15);
                  onAction("toggle_ready_vote");
                }}
                className={`min-h-[50px] rounded-xl border border-ink/15 border-b-[5px] px-3 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5 ${
                  isSelfReadyVote
                    ? "bg-gradient-to-b from-[#2D8F6C] to-[#1F684E] text-ivory border-b-[#113D2D]"
                    : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-b-emeraldInk"
                }`}
              >
                <span className="text-base leading-none">✓</span>
                <span className="font-heading text-xs desk:text-sm font-bold mt-0.5">
                  {isSelfReadyVote
                    ? `พร้อมโหวตแล้ว (${readyToVoteIds.length}/${nonMasterCount})`
                    : `พร้อมโหวต (${readyToVoteIds.length}/${nonMasterCount})`}
                </span>
              </button>
            </div>
          )}

          {/* VOTE 1 TRAY */}
          {isVoteA &&
            (hasVotedA ? (
              <div className="rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-[10px] text-brass-light">
                    VOTE 1 LOCKED
                  </span>
                  <strong className="font-heading text-sm">
                    ✓ ลงคะแนนโหวต 1 แล้ว — รอเพื่อนที่เหลือ (
                    {room.voteASubmittedIds.length}/{room.players.length})
                  </strong>
                </div>
                <span className="text-xl">🗳️</span>
              </div>
            ) : (
              <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-4">
                <div
                  data-coach-target="v1-ballots"
                  className="grid grid-cols-2 gap-2.5 w-full desk:flex-1 rounded-xl"
                >
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      setV1Choice("suspect");
                      playTactileSound("card", soundEnabled);
                    }}
                    className={`min-h-[54px] rounded-xl border border-b-[5px] border-b-red-700 px-3 py-2 flex flex-col items-center justify-center shadow-lg transition text-ink ${
                      v1Choice === "suspect"
                        ? "bg-gradient-to-b from-red-100 to-red-200 border-crimson ring-2 ring-crimson/80"
                        : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] border-ink/15"
                    }`}
                  >
                    <span className="text-base">🎯</span>
                    <span className="font-heading text-xs desk:text-sm font-bold text-crimson">
                      สงสัย {guesser?.name ?? ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      setV1Choice("clear");
                      playTactileSound("card", soundEnabled);
                    }}
                    className={`min-h-[54px] rounded-xl border border-b-[5px] border-b-emeraldInk px-3 py-2 flex flex-col items-center justify-center shadow-lg transition text-ink ${
                      v1Choice === "clear"
                        ? "bg-gradient-to-b from-emerald-100 to-emerald-200 border-emeraldInk ring-2 ring-emeraldInk/80"
                        : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] border-ink/15"
                    }`}
                  >
                    <span className="text-base">🛡️</span>
                    <span className="font-heading text-xs desk:text-sm font-bold text-emeraldInk">
                      ปล่อยผ่าน (บริสุทธิ์)
                    </span>
                  </button>
                </div>
                <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
                <button
                  type="button"
                  disabled={!v1Choice || busyAction}
                  onClick={handleConfirmVoteA}
                  className="w-full desk:w-[82px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-full bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 shrink-0 transition disabled:opacity-40 disabled:grayscale disabled:cursor-not-allowed active:translate-y-0.5"
                >
                  <span className="text-base">🗳️</span>
                  <span className="text-sm desk:text-[11px] font-bold">
                    ยืนยันโหวต
                  </span>
                </button>
              </div>
            ))}

          {/* VOTE 2 TRAY */}
          {isVoteB &&
            (room.tieCandidates && currentPlayerId !== room.guesserId ? (
              <div className="rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-[10px] text-brass-light">
                    TIE-BREAKER
                  </span>
                  <strong className="font-heading text-sm">
                    ⚖️ คะแนนเสมอกัน! รอ {guesser?.name ?? "ผู้ทายถูก"}{" "}
                    ชี้ขาดผล...
                  </strong>
                </div>
                <span className="text-xl">⚖️</span>
              </div>
            ) : !room.tieCandidates && hasVotedB ? (
              <div className="rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-[10px] text-brass-light">
                    VOTE 2 LOCKED
                  </span>
                  <strong className="font-heading text-sm">
                    ✓ ยืนยันการชี้ตัวแล้ว — รอเพื่อนที่เหลือ (
                    {room.voteBSubmittedIds.length}/{room.players.length})
                  </strong>
                </div>
                <span className="text-xl">⚖️</span>
              </div>
            ) : (
              <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-4">
                <div className="w-full desk:flex-1 rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block font-mono text-[10px] text-brass/85">
                      {room.tieCandidates
                        ? "ผู้ต้องสงสัยที่คุณชี้ขาด"
                        : "ผู้ต้องสงสัยที่คุณเลือก"}
                    </span>
                    <strong className="font-heading text-sm truncate block">
                      {selectedV2Candidate
                        ? `ชี้ตัว “${selectedV2Candidate.name}”`
                        : "แตะการ์ดด้านบนเพื่อเลือก"}
                    </strong>
                  </div>
                  <span
                    className={`text-xl ${
                      selectedV2Candidate ? "opacity-100" : "opacity-40"
                    }`}
                  >
                    🎯
                  </span>
                </div>
                <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
                <button
                  type="button"
                  disabled={!v2TargetId || busyAction}
                  onClick={handleConfirmVoteB}
                  className="w-full desk:w-[82px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-full bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 shrink-0 transition disabled:opacity-40 disabled:grayscale disabled:cursor-not-allowed active:translate-y-0.5"
                >
                  <span className="text-base">⚖️</span>
                  <span className="text-sm desk:text-[11px] font-bold">
                    {room.tieCandidates ? "ชี้ขาดผล" : "ชี้ตัวคนนี้"}
                  </span>
                </button>
              </div>
            ))}

          {/* VERDICT / TIMEOUT TRAY */}
          {isVerdict && (
            <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5">
              {isHost ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    finishTrainingAutoDisable();
                    playTactileSound("flip", soundEnabled);
                    onAction("return_lobby");
                  }}
                  className="w-full desk:flex-1 min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-4 py-2.5 flex items-center justify-center gap-2 font-heading text-sm font-bold shadow-lg active:translate-y-0.5"
                >
                  <span>🪑</span>
                  <span>กลับโต๊ะ Lobby</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    finishTrainingAutoDisable();
                    router.push("/");
                  }}
                  className="w-full desk:flex-1 min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-4 py-2.5 flex items-center justify-center gap-2 font-heading text-sm font-bold shadow-lg active:translate-y-0.5"
                >
                  <span>🏠</span>
                  <span>กลับหน้าหลัก</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  finishTrainingAutoDisable();
                  playTactileSound("shuffle", soundEnabled);
                  onAction("start_round");
                }}
                className="w-full desk:flex-[1.4] min-h-[52px] rounded-xl bg-gradient-to-b from-[#E63946] to-[#B81D2B] border border-brass border-b-[5px] border-b-[#6E0E17] text-ivory px-5 py-2.5 flex items-center justify-center gap-2 font-heading text-sm font-bold shadow-xl active:translate-y-0.5 disabled:opacity-65"
              >
                <span>🔄</span>
                <span>เล่นรอบถัดไป (สลับ Master)</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* ================================================================
           NON-BLOCKING SOFT SPOTLIGHT TRAINING
           ================================================================ */}
      <SoftSpotlight
        step={spotlightStep}
        onNext={() => {
          playTactileSound("card", soundEnabled);
          setCoachStep((s) => s + 1);
          setCoachDismissedPhase(false);
        }}
        onDismiss={() => {
          playTactileSound("card", soundEnabled);
          if (isVerdict) {
            finishTrainingAutoDisable();
          } else {
            setCoachDismissedPhase(true);
          }
        }}
        onOptOut={() => {
          playTactileSound("card", soundEnabled);
          setCoachCompletedRound(false);
          setCoachDismissedPhase(true);
          onDisableTraining();
          showToast("ปิดโหมดฝึกสอนแล้ว (เปิดใหม่ได้ที่หน้า Lobby/เมนู)");
        }}
      />

      {/* ================================================================
           MOBILE EVIDENCE BOTTOM SHEET
           ================================================================ */}
      {evidenceSheetOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setEvidenceSheetOpen(false);
              if (trainingEnabled && !coachDismissedPhase && isPhase2 && coachStep <= 1) {
                setCoachStep(2);
              }
            }
          }}
          className="fixed inset-0 z-[65] bg-black/70 flex items-end justify-center"
        >
          <div className="w-full max-w-lg rounded-t-3xl bg-gradient-to-b from-[#FAF6EE] to-[#EDE5D6] text-ink border-t-4 border-brass shadow-2xl px-4 pt-3 pb-safe max-h-[72dvh] flex flex-col">
            <div className="w-10 h-1.5 rounded-full bg-ink/20 mx-auto mb-3 shrink-0" />
            <div className="flex items-center justify-between border-b-2 border-crimson/70 pb-2 mb-2 shrink-0">
              <div>
                <h3 className="font-heading text-base font-bold">
                  📝 บันทึกการสืบสวน (#{caseStr})
                </h3>
                <p className="text-[11px] text-ink-soft">
                  {isPhase2
                    ? "แตะแถวคำถามเพื่อวงจุดน่าสงสัย"
                    : "ประวัติคำตอบจาก Master"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEvidenceSheetOpen(false);
                  if (
                    trainingEnabled &&
                    !coachDismissedPhase &&
                    isPhase2 &&
                    coachStep <= 1
                  ) {
                    setCoachStep(2);
                  }
                }}
                aria-label="ปิดหน้าต่าง"
                className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 font-bold text-sm"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNotepadRows()}</div>
          </div>
        </div>
      )}

      {/* ================================================================
           MOBILE GAMEPLAY MENU MODAL
           ================================================================ */}
      {menuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="เมนูเกม"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
          className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xs rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl flex flex-col gap-2.5">
            <div className="flex items-center justify-between border-b border-ink/15 pb-2">
              <h3 className="font-heading text-lg font-bold">☰ เมนูเกม</h3>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 font-bold"
              >
                ✕
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                playTactileSound("flip", !soundEnabled);
                onToggleSound();
              }}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>เสียงเอฟเฟกต์</span>
              <span>{soundEnabled ? "🔊 ON" : "🔇 OFF"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                onToggleTraining();
              }}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>โหมดฝึกสอน</span>
              <span>{trainingEnabled ? "🎓 ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              disabled={
                busyAction ||
                Boolean(activeKickVote) ||
                kickableTargets.length === 0
              }
              onClick={() => {
                setMenuOpen(false);
                setPickingKickTarget(true);
                playTactileSound("flip", soundEnabled);
              }}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between disabled:opacity-45"
            >
              <span>👢 เสนอโหวตเตะ</span>
              <span>→</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setRulesOpen(true);
                playTactileSound("card", soundEnabled);
              }}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>📖 กติกาการเล่น</span>
              <span>→</span>
            </button>
            <button
              type="button"
              onClick={handleRequestExit}
              className="mt-1 w-full min-h-[48px] px-4 rounded-xl bg-crimson/10 border border-crimson/40 text-crimson font-heading text-sm font-bold"
            >
              ← {isHost && isVerdict ? "กลับโต๊ะ Lobby" : "ออกจากห้อง"}
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
           CONFIRM EXIT ACTIVE GAME MODAL
           ================================================================ */}
      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการออกจากรอบ"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmExitOpen(false);
          }}
          className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-ivory text-ink p-5 border-2 border-crimson shadow-2xl">
            <h3 className="font-heading text-lg font-bold text-crimson">
              ออกจากห้องที่กำลังเล่น?
            </h3>
            <p className="text-sm text-ink-soft mt-1.5 font-body">
              หากออกกลางคันอาจกระทบกับเพื่อนในโต๊ะที่กำลังเล่นรอบนี้
              คุณต้องการออกจากห้องกลับหน้าหลักหรือไม่?
            </p>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="flex-1 min-h-[48px] rounded-xl bg-ink/10 text-ink font-heading text-sm font-bold"
              >
                เล่นต่อ
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmExitOpen(false);
                  onAction("leave_room");
                  router.push("/");
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-crimson text-ivory font-heading text-sm font-bold shadow"
              >
                ยืนยันออก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
           MASTER GUESSER PICKER MODAL ("ทายถูกแล้ว!")
           ================================================================ */}
      {isPhase1 && isMaster && pickingGuesser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="เลือกผู้ที่พูดคำลับถูก"
          onClick={(e) => {
            if (e.target === e.currentTarget) onSetPickingGuesser(false);
          }}
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl max-h-[86dvh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-ink/15 pb-2">
              <div>
                <span className="font-mono text-[10px] font-bold text-emeraldInk">
                  PHASE I COMPLETE
                </span>
                <h3 className="font-heading text-lg font-bold">
                  ใครเป็นผู้พูดคำลับถูก?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSetPickingGuesser(false)}
                aria-label="ยกเลิก"
                className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 font-bold text-sm"
              >
                ✕
              </button>
            </div>
            <p className="text-xs sm:text-sm text-ink-soft mt-2 font-body">
              เลือกชื่อผู้เล่นที่ทายคำลับถูกเพื่อพลิกนาฬิกาเข้าสู่ Phase II
            </p>
            <div className="grid grid-cols-2 gap-2.5 mt-4">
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
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-ink border border-ink/15 border-b-[3px] border-b-emeraldInk font-heading text-sm font-bold flex items-center justify-center gap-1.5"
                  >
                    <span>{p.isBot ? "🤖" : "✓"}</span>
                    <span className="truncate">{p.name}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
           VOTE-KICK TARGET PICKER MODAL
           ================================================================ */}
      {pickingKickTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="เลือกผู้เล่นที่จะเสนอโหวตเตะ"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickingKickTarget(false);
          }}
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl max-h-[86dvh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-ink/15 pb-2">
              <div>
                <span className="font-mono text-[10px] font-bold text-crimson">
                  VOTE KICK • MAJORITY RULE
                </span>
                <h3 className="font-heading text-lg font-bold">
                  เลือกผู้เล่นที่จะเสนอโหวตเตะ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPickingKickTarget(false)}
                aria-label="ยกเลิก"
                className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 font-bold text-sm"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-ink-soft mt-2 font-body">
              นับผลจากเสียงโหวตเกิน 50% ของคนในโต๊ะ (ไม่สามารถเตะ Host ได้)
              หากเตะผู้ถือบทบาทสำคัญ ระบบจะเริ่มรอบใหม่ให้อัตโนมัติ
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4">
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
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-white hover:bg-red-50 text-ink border border-ink/15 border-b-[3px] border-b-crimson font-heading text-sm font-bold flex items-center justify-between gap-2 disabled:opacity-45"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span>{isBot ? "🤖" : "👢"}</span>
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-ink/10 text-ink-soft shrink-0">
                      {isBot ? "BOT" : isTargetMaster ? "MASTER" : "ผู้เล่น"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
      <LandscapeGuard />

      {toastText && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full bg-ivory text-ink border-2 border-brass font-heading text-xs font-bold shadow-2xl pointer-events-none whitespace-nowrap"
        >
          {toastText}
        </div>
      )}
    </div>
  );
}
