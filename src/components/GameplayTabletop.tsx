"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { DECK_LABELS } from "@/data/words";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  groupVotesByTarget,
  validateKickTarget,
  type GroupedVoteTarget,
} from "@/lib/roomRules";
import {
  getThaiVoiceStatus,
  playTactileSound,
  speakThaiAnnouncement,
  subscribeThaiVoices,
  unlockAudio,
  vibrate,
  type ThaiVoiceStatus,
} from "@/lib/sound";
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
  voiceEnabled?: boolean;
  hapticsEnabled?: boolean;
  tableAudioOnly?: boolean;
  trainingEnabled: boolean;
  pickingGuesser: boolean;
  depressedKey: string | null;
  privateMemos: Record<string, "suspect" | "cleared">;
  timerAlertPulse?: boolean;
  error: string | null;
  onToggleSound: () => void;
  onToggleVoice?: () => void;
  onToggleHaptics?: () => void;
  onToggleTableAudio?: () => void;
  onToggleTraining: () => void;
  onDisableTraining: () => void;
  onCycleMemo: (playerId: string) => void;
  onSetPickingGuesser: (val: boolean) => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
  onLeaveGame?: () => void;
}

const RING_CIRC = 2 * Math.PI * 65;

const PHASE_STEPS = ["บทบาท", "ถาม", "จับผิด", "โหวต", "เฉลย"] as const;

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
  voiceEnabled = true,
  hapticsEnabled = true,
  tableAudioOnly = false,
  trainingEnabled,
  pickingGuesser,
  depressedKey,
  privateMemos,
  timerAlertPulse = false,
  error,
  onToggleSound,
  onToggleVoice,
  onToggleHaptics,
  onToggleTableAudio,
  onToggleTraining,
  onDisableTraining,
  onCycleMemo,
  onSetPickingGuesser,
  onAction,
  onLeaveGame,
}: GameplayTabletopProps) {
  const router = useRouter();

  // Peek modes & Card Animations
  const [holdingPeek, setHoldingPeek] = useState(false);
  const [tapPeekMode, setTapPeekMode] = useState(false);
  const [hasPeekedRole, setHasPeekedRole] = useState(false);
  const [lockShaking, setLockShaking] = useState(false);
  const [roleCardShaking, setRoleCardShaking] = useState(false);
  const [verdictTab, setVerdictTab] = useState<"summary" | "votes">("summary");
  const [insiderSkipAlert, setInsiderSkipAlert] = useState(false);

  // Tabletop & Modals
  const [hourglassFlipped, setHourglassFlipped] = useState(true);
  const [circledClues, setCircledClues] = useState<Record<number, boolean>>({});
  const [evidenceSheetOpen, setEvidenceSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [modalCopied, setModalCopied] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [pickingKickTarget, setPickingKickTarget] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<ThaiVoiceStatus>({
    supported: true,
    available: false,
    voiceName: null,
  });
  const [celebrationSplash, setCelebrationSplash] = useState<{
    kind:
      | "word_found"
      | "verdict_missed"
      | "verdict_tie"
      | "citizens_win"
      | "insider_wins";
    key: number;
  } | null>(null);
  const [phaseStinger, setPhaseStinger] = useState<{
    kicker: string;
    title: string;
    tone: "brass" | "crimson";
    key: number;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapPeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseStingerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStingerStatusRef = useRef<string>(room.status);
  const pendingWordSpeechRef = useRef(false);

  // Vote pre-confirm selection
  const [voteTargetId, setVoteTargetId] = useState<string | null>(null);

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
  const prevWordVersionRef = useRef<number>(room.wordVersion ?? 1);
  const trainingEnabledRef = useRef(trainingEnabled);
  trainingEnabledRef.current = trainingEnabled;

  const caseStr = String(room.caseNumber).padStart(3, "0");
  const deckMeta = DECK_LABELS[room.deck];

  const isRoleReveal = room.status === "roleReveal";
  const isPhase1 = room.status === "phase1";
  const isPhase2 = room.status === "phase2";
  const isVote = room.status === "vote";
  const isVerdictSealed = room.status === "verdictSealed";
  const isVerdictChecked = room.status === "verdictChecked";
  const isVerdict = room.status === "verdict" || room.status === "timeout";

  const isSecretLoaded = Boolean(secret);
  const role = secret?.role ?? "commoner";
  const canPeekWord = isSecretLoaded && (role === "master" || role === "insider");

  function showToast(msg: string) {
    setToastText(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastText(null), 2600);
  }

  useEffect(() => {
    setVoiceStatus(getThaiVoiceStatus());
    return subscribeThaiVoices(() => setVoiceStatus(getThaiVoiceStatus()));
  }, []);

  useEffect(() => {
    const updateVp = () => setIsDesktopViewport(window.innerWidth >= 900);
    updateVp();
    window.addEventListener("resize", updateVp);
    return () => {
      window.removeEventListener("resize", updateVp);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (tapPeekTimerRef.current) clearTimeout(tapPeekTimerRef.current);
      if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
    };
  }, []);

  function triggerCelebration(
    kind:
      | "word_found"
      | "verdict_missed"
      | "verdict_tie"
      | "citizens_win"
      | "insider_wins",
    durationMs = 2600
  ) {
    if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
    setCelebrationSplash({ kind, key: Date.now() });
    celebrationTimerRef.current = setTimeout(() => {
      setCelebrationSplash(null);
    }, durationMs);
  }

  // Prepare invite QR when Share modal opens
  useEffect(() => {
    if (!shareModalOpen || typeof window === "undefined") return;
    const url = `${window.location.origin}/room/${room.code}`;
    setInviteUrl(url);
    QRCode.toDataURL(url, {
      width: 220,
      margin: 2,
      color: { dark: "#1C1917", light: "#FAF6EE" },
    })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => {});
  }, [shareModalOpen, room.code]);

  // Escape key closes open modals or dramatic overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (celebrationSplash) setCelebrationSplash(null);
      else if (rulesOpen) setRulesOpen(false);
      else if (shareModalOpen) setShareModalOpen(false);
      else if (confirmExitOpen) setConfirmExitOpen(false);
      else if (pickingKickTarget) setPickingKickTarget(false);
      else if (evidenceSheetOpen) setEvidenceSheetOpen(false);
      else if (menuOpen) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    celebrationSplash,
    rulesOpen,
    shareModalOpen,
    confirmExitOpen,
    pickingKickTarget,
    evidenceSheetOpen,
    menuOpen,
  ]);

  // Reset Insider skip alert only when starting a fresh round
  useEffect(() => {
    setInsiderSkipAlert(false);
  }, [room.caseNumber]);

  // Reset per-phase local states & handle Master-authorized verdict reveal
  useEffect(() => {
    setHoldingPeek(false);
    if (tapPeekTimerRef.current) clearTimeout(tapPeekTimerRef.current);
    setCoachStep(0);
    setCoachDismissedPhase(false);
    setDismissedCoachKeys({});
    setEvidenceSheetOpen(false);
    setMenuOpen(false);

    if (room.status === "roleReveal") {
      setHasPeekedRole(false);
      setCircledClues({});
      setVoteTargetId(null);
      setVerdictTab("summary");
      setCoachCompletedRound(false);
    } else if (room.status === "phase1") {
      setCircledClues({});
      setVoteTargetId(null);
      setVerdictTab("summary");
    } else if (room.status === "phase2") {
      setHourglassFlipped(true);
    } else if (room.status === "vote") {
      setVoteTargetId(null);
    } else if (room.status === "verdictSealed" || room.status === "verdictChecked") {
      setVerdictTab("summary");
    } else if (room.status === "verdict" || room.status === "timeout") {
      if (trainingEnabledRef.current) setCoachCompletedRound(true);
      setVerdictTab("summary");
    }
  }, [room.caseNumber, room.status]);

  useEffect(() => {
    if (trainingEnabled) {
      setCoachDismissedPhase(false);
      setDismissedCoachKeys({});
    }
  }, [trainingEnabled]);

  // Notify Insider clearly when Master skips/switches word (persists until Insider peeks the new word)
  useEffect(() => {
    const nextVer = room.wordVersion ?? 1;
    if (
      nextVer > prevWordVersionRef.current &&
      prevWordVersionRef.current > 0 &&
      room.skipUsed &&
      secret?.role === "insider"
    ) {
      setInsiderSkipAlert(true);
      playTactileSound("alarm", soundEnabled);
      vibrate([100, 50, 100, 50, 140], hapticsEnabled);
      showToast("🚨 Master สลับคำลับใหม่แล้ว! แง้มดูคำใหม่ด้วย");
    }
    prevWordVersionRef.current = nextVer;
  }, [room.wordVersion, room.skipUsed, secret?.role, soundEnabled, hapticsEnabled]);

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

  const tableAudioActive = soundEnabled && (!tableAudioOnly || isHost || isMaster);
  const tableVoiceActive = voiceEnabled && tableAudioActive;

  // Speak deferred word announcement once secret word finishes fetching for Commoners
  useEffect(() => {
    if (
      pendingWordSpeechRef.current &&
      room.status === "phase2" &&
      secret?.word
    ) {
      pendingWordSpeechRef.current = false;
      speakThaiAnnouncement(
        `ทายถูกแล้ว! คำลับคือ ${secret.word}`,
        tableVoiceActive
      );
    }
  }, [room.status, secret?.word, tableVoiceActive]);

  // Sound, voice & dramatic visual cues on phase transitions
  useEffect(() => {
    if (room.status === "roleReveal" || room.status === "lobby") {
      pendingWordSpeechRef.current = false;
      setCelebrationSplash(null);
    }
    if (prevStatusRef.current === "roleReveal" && room.status === "phase1") {
      playTactileSound("chime", tableAudioActive);
      vibrate(20, hapticsEnabled);
      speakThaiAnnouncement("เริ่มสืบหาคำลับครับ", tableVoiceActive);
    }
    if (prevStatusRef.current === "phase1" && room.status === "phase2") {
      playTactileSound("fanfare", tableAudioActive);
      vibrate([80, 50, 80, 50, 180], hapticsEnabled);
      triggerCelebration("word_found", 2600);
      if (secret?.word) {
        pendingWordSpeechRef.current = false;
        speakThaiAnnouncement(
          `ทายถูกแล้ว! คำลับคือ ${secret.word}`,
          tableVoiceActive
        );
      } else {
        pendingWordSpeechRef.current = true;
      }
    }
    if (prevStatusRef.current === "phase2" && room.status === "vote") {
      playTactileSound("chime", tableAudioActive);
      vibrate([30, 40, 30], hapticsEnabled);
      speakThaiAnnouncement(
        "เข้าสู่ช่วงโหวต ชี้ตัวอินไซเดอร์ครับ",
        tableVoiceActive
      );
    }
    if (
      prevStatusRef.current === "verdictSealed" &&
      room.status === "verdictChecked"
    ) {
      playTactileSound("buzzer", tableAudioActive);
      vibrate([220, 90, 220], hapticsEnabled);
      const isTieMiss = Boolean(room.sealedVerdict?.isTie);
      triggerCelebration(isTieMiss ? "verdict_tie" : "verdict_missed", 2500);
      speakThaiAnnouncement(
        isTieMiss
          ? "คะแนนเสมอกัน! ทายผิด ฝ่ายอินไซเดอร์ชนะ!"
          : `${room.sealedVerdict?.accusedName ?? "คนนี้"} ไม่ใช่อินไซเดอร์! ฝ่ายอินไซเดอร์ชนะ!`,
        tableVoiceActive
      );
    }
    if (
      prevStatusRef.current !== room.status &&
      (room.status === "verdict" || room.status === "timeout")
    ) {
      if (room.status === "timeout") {
        playTactileSound("buzzer", tableAudioActive);
        vibrate([220, 90, 220], hapticsEnabled);
        const timeoutEntry = room.verdict
          ? Object.entries(room.verdict.rolesByPlayerId).find(
              ([, r]) => r === "insider"
            )
          : null;
        const timeoutInsName =
          (timeoutEntry?.[0]
            ? room.players.find((p) => p.id === timeoutEntry[0])?.name
            : null) ?? "";
        const timeoutWord = room.verdict?.word ?? "";
        speakThaiAnnouncement(
          timeoutInsName
            ? `หมดเวลาแล้ว! คำลับคือ ${timeoutWord} อินไซเดอร์ตัวจริงคือ ${timeoutInsName}`
            : `หมดเวลาแล้ว! คำลับคือ ${timeoutWord}`,
          tableVoiceActive
        );
      } else if (room.verdict) {
        const entry = Object.entries(room.verdict.rolesByPlayerId).find(
          ([, r]) => r === "insider"
        );
        const insName =
          (entry?.[0]
            ? room.players.find((p) => p.id === entry[0])?.name
            : null) ?? "";

        if (room.verdict.winners === "citizens") {
          playTactileSound("fanfare", tableAudioActive);
          vibrate([90, 50, 90, 50, 220], hapticsEnabled);
          triggerCelebration("citizens_win", 2600);
          speakThaiAnnouncement(
            insName
              ? `ถูกต้อง! ${insName} คืออินไซเดอร์ตัวจริง ชาวบ้านและมาสเตอร์ชนะ!`
              : "ถูกต้อง! ชาวบ้านและมาสเตอร์ชนะ!",
            tableVoiceActive
          );
        } else {
          playTactileSound("dramatic", tableAudioActive);
          vibrate([100, 60, 260], hapticsEnabled);
          triggerCelebration("insider_wins", 2600);
          speakThaiAnnouncement(
            insName
              ? `อินไซเดอร์ตัวจริงคือ ${insName}!`
              : "เปิดเฉลยอินไซเดอร์ตัวจริง!",
            tableVoiceActive
          );
        }
      }
    }
    prevStatusRef.current = room.status;
  }, [
    room.status,
    room.sealedVerdict,
    room.verdict,
    room.players,
    secret?.word,
    tableAudioActive,
    tableVoiceActive,
    hapticsEnabled,
  ]);

  const phase1Total = room.phase1DurationSec || 300;
  const phase2Total = Math.max(
    1,
    room.phase2BaseDurationSec || room.phase2DurationSec || 120
  );
  const voteTotal = Math.max(1, room.voteDurationSec ?? 60);

  const totalSec = isPhase1
    ? phase1Total
    : isPhase2
    ? phase2Total
    : isVote
    ? voteTotal
    : 1;

  const progressRatio =
    isPhase1 || isPhase2 || isVote
      ? Math.max(0, Math.min(1, remainingSec / totalSec))
      : 0;
  const dashOffset = RING_CIRC * (1 - progressRatio);
  const pct = Math.round(progressRatio * 100);

  const isPhase1Paused = isPhase1 && room.phase1PausedAt != null;
  const isPhase2Paused = isPhase2 && room.phase2PausedAt != null;
  const isPhase2Expired = isPhase2 && remainingSec <= 0;
  const isVoteExpired = isVote && (remainingSec <= 0 || Boolean(room.voteTimedOut));

  const isCritical =
    (isPhase1 && remainingSec > 0 && remainingSec <= 60) ||
    (isPhase2 && remainingSec <= 30) ||
    (isVote && remainingSec <= 15);
  const isTimerPaused =
    (!isPhase1 && !isPhase2 && !isVote) ||
    isPhase1Paused ||
    isPhase2Paused ||
    remainingSec <= 0;

  const phaseLabel = isRoleReveal
    ? "เปิดไพ่บทบาท"
    : isPhase1
    ? "ช่วงที่ 1 // สืบหาคำลับ"
    : isPhase2
    ? isPhase2Expired
      ? "ช่วงที่ 2 // หมดเวลาเจรจา"
      : "ช่วงที่ 2 // เจรจาจับผิด"
    : isVote
    ? isVoteExpired
      ? "โหวต // หมดเวลาโหวต!"
      : "โหวต // ชี้ตัว INSIDER"
    : isVerdictSealed
    ? "ขั้น 1/3 • สรุปผลโหวต"
    : isVerdictChecked
    ? "ขั้น 2/3 • ตรวจผู้ถูกโหวต"
    : "VERDICT • เฉลยคดี";

  const phasePillTone =
    isRoleReveal || isVerdict || isVerdictSealed || isVerdictChecked
      ? "bg-brass/25 border-brass text-brass-light"
      : isPhase2 || isVote
      ? "bg-crimson/30 border-crimson/75 text-brass-light"
      : "bg-black/45 border-brass/35 text-brass-light";

  const phaseStepIndex = isRoleReveal
    ? 0
    : isPhase1
    ? 1
    : isPhase2
    ? 2
    : isVote
    ? 3
    : 4;

  const isInsiderRole = secret?.role === "insider";
  const hasSelfVoted = room.voteSubmittedIds.includes(currentPlayerId);

  const roleReadyIds = room.roleReadyIds ?? [];
  const isSelfRoleReady = roleReadyIds.includes(currentPlayerId);
  const unreadyPlayers = room.players.filter((p) => !roleReadyIds.includes(p.id));

  const roleCue = isRoleReveal
    ? !hasPeekedRole && !isSelfRoleReady
      ? "กดค้างเพื่อแอบดู!"
      : !isSelfRoleReady
      ? "ดูแล้ว กดพร้อมเลย!"
      : "รอเพื่อนกดพร้อม..."
    : isPhase1
    ? isMaster
      ? "ตอบ ใช่ / ไม่ใช่ / ไม่รู้"
      : isInsiderRole
      ? "เนียนพาไปคำลับ!"
      : "ถามหาคำ • จับพิรุธ!"
    : isPhase2
    ? isMaster
      ? "ครบเวลาแล้วกดเปิดโหวต"
      : isInsiderRole
      ? "เบี่ยงประเด็นให้เนียน!"
      : "ใครรู้ดีเกินไป?"
    : isVote
    ? isMaster
      ? "รอวงจิ้มผู้ต้องสงสัย"
      : hasSelfVoted
      ? "โหวตแล้ว รอเพื่อน..."
      : "จิ้มคนที่สงสัย!"
    : isVerdictSealed
    ? isMaster
      ? "กดตรวจผู้ถูกโหวต!"
      : "รอ Master กดตรวจ..."
    : isVerdictChecked
    ? isMaster
      ? "กดเฉลยตัวจริง!"
      : "รอ Master เฉลยตัวจริง..."
    : "จบตา! พร้อมเริ่มรอบใหม่";

  const phaseMoodClass = isRoleReveal
    ? "table-felt--role"
    : isPhase1
    ? "table-felt--phase1"
    : isPhase2
    ? "table-felt--phase2 phase2-rim"
    : isVote
    ? "table-felt--vote phase2-rim"
    : isVerdict && room.verdict?.winners === "citizens"
    ? "table-felt--verdict-citizens"
    : isVerdict && room.verdict?.winners === "insider"
    ? "table-felt--verdict-insider"
    : "";

  // Bold non-blocking stamp stinger on key phase transitions (for loud/dim drinking circles)
  useEffect(() => {
    const prev = lastStingerStatusRef.current;
    lastStingerStatusRef.current = room.status;
    if (prev === room.status) return;

    let next: { kicker: string; title: string; tone: "brass" | "crimson" } | null =
      null;
    if (room.status === "phase1" && prev === "roleReveal") {
      next = { kicker: "เริ่มสืบหาคำลับ", title: "ถามเลย!", tone: "brass" };
    } else if (room.status === "phase2" && prev === "phase1") {
      next = { kicker: "ได้คำลับแล้ว!", title: "จับพิรุธ!", tone: "crimson" };
    } else if (room.status === "vote" && prev === "phase2") {
      next = { kicker: "หมดเวลาคุย", title: "โหวต!", tone: "crimson" };
    }

    if (!next) return;
    setPhaseStinger({ ...next, key: Date.now() });
    vibrate([45, 35, 60], hapticsEnabled);
    if (phaseStingerTimerRef.current) {
      clearTimeout(phaseStingerTimerRef.current);
    }
    phaseStingerTimerRef.current = setTimeout(() => {
      setPhaseStinger(null);
    }, 1_150);
  }, [room.status, hapticsEnabled]);

  useEffect(() => {
    return () => {
      if (phaseStingerTimerRef.current) {
        clearTimeout(phaseStingerTimerRef.current);
      }
    };
  }, []);

  const readyToVoteIds = room.readyToVoteIds ?? [];
  const isSelfReadyVote = readyToVoteIds.includes(currentPlayerId);
  const nonMasterHumans = room.players.filter(
    (p) => !p.isBot && p.id !== room.masterId
  );
  const nonMasterCount = Math.max(1, nonMasterHumans.length);
  const readyVoteNames = room.players
    .filter((p) => readyToVoteIds.includes(p.id))
    .map((p) => p.name);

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

  const masterPlayer = room.players.find((p) => p.id === room.masterId) ?? null;

  const groupedSealedVotes = groupVotesByTarget(
    room.sealedVerdict?.voteBreakdown
  );
  const sealedMaxVotes =
    room.sealedVerdict?.maxVotes ??
    (groupedSealedVotes.find((g) => !g.isAbstain)?.count ?? 0);

  const groupedVerdictVotes = groupVotesByTarget(room.verdict?.voteBreakdown);
  const verdictMaxVotes =
    room.verdict?.maxVotes ??
    (groupedVerdictVotes.find((g) => !g.isAbstain)?.count ?? 0);
  const verdictAccusedName =
    room.verdict?.accusedName ??
    (room.verdict?.accusedId
      ? room.players.find((p) => p.id === room.verdict?.accusedId)?.name ?? null
      : null);
  const verdictTiedNames =
    room.verdict?.tiedNames && room.verdict.tiedNames.length > 0
      ? room.verdict.tiedNames
      : groupedVerdictVotes
          .filter(
            (g) =>
              !g.isAbstain &&
              g.count === verdictMaxVotes &&
              verdictMaxVotes > 0
          )
          .map((g) => g.targetName);

  const revealedWord =
    room.verdict?.word ?? room.sealedVerdict?.word ?? secret?.word ?? "—";
  const hasVoted = room.voteSubmittedIds.includes(currentPlayerId);
  const pendingVoters = room.players.filter(
    (p) => !room.voteSubmittedIds.includes(p.id)
  );

  // Single-phase Vote candidates: everyone except Master (Guesser included!)
  const voteCandidates = room.players.filter((p) => p.id !== room.masterId);
  const selectedVoteCandidate = voteCandidates.find((p) => p.id === voteTargetId);
  const canPickVote = isVote && !hasVoted;

  function finishTrainingAutoDisable() {
    if (coachCompletedRound && trainingEnabled) {
      setCoachCompletedRound(false);
      onDisableTraining();
      showToast("จบการฝึกสอนแล้ว! เปิดใหม่ได้ตลอดที่หน้า Lobby/เมนู");
    }
  }

  function triggerTapAutoPeek(mode: "role" | "secret") {
    if (!isSecretLoaded) {
      showToast("⏳ กำลังโหลดข้อมูลบทบาท กรุณารอสักครู่...");
      return;
    }
    if (mode === "secret" && !canPeekWord) {
      setLockShaking(false);
      requestAnimationFrame(() => setLockShaking(true));
      playTactileSound("lock", soundEnabled);
      vibrate([25, 25, 25], hapticsEnabled);
      showToast("🔒 ชาวบ้านไม่สามารถเปิดดูคำลับได้");
      return;
    }
    if (tapPeekTimerRef.current) clearTimeout(tapPeekTimerRef.current);
    setHoldingPeek(true);
    if (mode === "role" && !hasPeekedRole) {
      setHasPeekedRole(true);
    }
    if (
      insiderSkipAlert &&
      (secret?.wordVersion ?? room.wordVersion ?? 1) >= (room.wordVersion ?? 1)
    ) {
      setInsiderSkipAlert(false);
    }
    playTactileSound("flip", soundEnabled);
    vibrate(10, hapticsEnabled);
    tapPeekTimerRef.current = setTimeout(() => {
      setHoldingPeek(false);
    }, 3000);
  }

  // Hold-to-Peek handlers
  function startHoldPeek(mode: "role" | "secret", e?: React.PointerEvent) {
    if (tapPeekMode) {
      triggerTapAutoPeek(mode);
      return;
    }
    if (!isSecretLoaded) {
      showToast("⏳ กำลังโหลดข้อมูลบทบาท กรุณารอสักครู่...");
      return;
    }
    if (mode === "secret" && !canPeekWord) {
      setLockShaking(false);
      requestAnimationFrame(() => setLockShaking(true));
      playTactileSound("lock", soundEnabled);
      vibrate([25, 25, 25], hapticsEnabled);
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
    if (
      insiderSkipAlert &&
      (secret?.wordVersion ?? room.wordVersion ?? 1) >= (room.wordVersion ?? 1)
    ) {
      setInsiderSkipAlert(false);
    }
    if (mode === "role") {
      if (!hasPeekedRole) {
        setHasPeekedRole(true);
      } else if (trainingEnabled && !coachDismissedPhase) {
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
    vibrate(10, hapticsEnabled);
  }

  function endHoldPeek(_mode?: "role" | "secret") {
    if (tapPeekMode) return;
    if (!holdingPeek) return;
    setHoldingPeek(false);
  }

  function handleConfirmRoleReady() {
    if (busyAction || isSelfRoleReady) return;
    if (!hasPeekedRole) {
      setRoleCardShaking(false);
      requestAnimationFrame(() => setRoleCardShaking(true));
      playTactileSound("lock", soundEnabled);
      vibrate([30, 30, 30], hapticsEnabled);
      showToast("กรุณากดค้างที่ไพ่เพื่อแง้มดูบทบาทก่อน!");
      return;
    }
    setHoldingPeek(false);
    playTactileSound("stamp", soundEnabled);
    vibrate(18, hapticsEnabled);
    onAction("confirm_role_ready");
  }

  function handleToggleClueCircle(num: number) {
    setCircledClues((prev) => ({ ...prev, [num]: !prev[num] }));
    playTactileSound("scratch", soundEnabled);
    vibrate(10, hapticsEnabled);
    if (
      trainingEnabled &&
      !coachDismissedPhase &&
      isPhase2 &&
      coachStep <= 1 &&
      !evidenceSheetOpen
    ) {
      setCoachStep(2);
    }
  }

  function handleConfirmVote() {
    if (!voteTargetId || !canPickVote || busyAction) return;
    playTactileSound("stamp", soundEnabled);
    vibrate(18, hapticsEnabled);
    onAction("cast_vote", { targetId: voteTargetId });
  }

  function handleRequestExit() {
    setMenuOpen(false);
    if (isVerdict) {
      finishTrainingAutoDisable();
      playTactileSound("flip", soundEnabled);
      if (isHost) {
        onAction("return_lobby");
      } else if (onLeaveGame) {
        onLeaveGame();
      } else {
        onAction("leave_room");
        router.push("/");
      }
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
      shareModalOpen ||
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
          title: "แง้มดูบทบาทของคุณ",
          desc: "กดค้างที่ไพ่เพื่อดูว่าเป็น Master, Insider หรือชาวบ้าน (ปล่อยมือไพ่จะคว่ำทันที)",
          hasNext: false,
        };
      }
      const mission1Line =
        role === "master"
          ? "คุณคือ 👑 Master: รู้คำลับ คุมเวลา และเปิดเฉลย"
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
            ? "กดค้างที่ไพ่เพื่อแง้มดูคำลับ (เมื่อเข้าช่วงที่ 1 แล้วจะไม่สามารถเปลี่ยนคำลับได้)"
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
          desc: "เมื่อมีคนพูดคำลับถูกในวง กดปุ่มนี้เพื่อเลือกชื่อผู้ทายและเข้าช่วงเจรจา",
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
          title: "ช่วงเจรจาจับผิด",
          desc: "ถกเถียงจับพิรุธในวง! Master เพิ่มเวลา (+30 วิ/+1 นาที) และกดยืนยันเข้าโหวตได้",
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
      if (isMaster) {
        return {
          key: "phase2:3:master",
          selector: '[data-coach-target="start-vote"]',
          badge: "ฝึกสอน 4/4",
          title: "ยืนยันเข้าสู่ Phase Vote",
          desc: "เมื่อวงคุยเสร็จแล้ว Master กดปุ่มนี้เพื่อเปิดให้ทุกคนโหวตพร้อมกัน",
          hasNext: false,
        };
      }
      return {
        key: "phase2:3:guest",
        selector: '[data-coach-target="ready-vote"]',
        badge: "ฝึกสอน 4/4",
        title: "ส่งสัญญาณพร้อมโหวต",
        desc: "คุยจับผิดเสร็จแล้ว กดปุ่มนี้เพื่อบอก Master ว่าพร้อมโหวตแล้ว",
        hasNext: false,
      };
    }

    if (isVote && canPickVote) {
      return {
        key: "vote:0",
        selector: '[data-coach-target="vote-grid"]',
        badge: "ฝึกสอน • โหวต",
        title: "โหวตชี้ตัว INSIDER (รอบเดียว)",
        desc: "เลือกผู้ต้องสงสัยได้ทุกคนยกเว้น Master และตัวเอง หากคะแนนเท่ากัน Insider ชนะ!",
        hasNext: false,
      };
    }

    if (isVerdictSealed && isMaster) {
      return {
        key: "verdictSealed:0",
        selector: '[data-coach-target="reveal-verdict-btn"]',
        badge: "ฝึกสอน • ขั้น 1/3",
        title: "ตรวจดูว่าผู้ถูกโหวตใช่ Insider หรือไม่",
        desc: "ทุกคนเห็นผลโหวตแล้ว กดปุ่มนี้เพื่อเช็กว่าคนที่โดนโหวตมากที่สุดใช่ Insider ตัวจริงไหม",
        hasNext: false,
      };
    }

    if (isVerdictChecked && isMaster) {
      return {
        key: "verdictChecked:0",
        selector: '[data-coach-target="reveal-insider-btn"]',
        badge: "ฝึกสอน • ขั้น 2/3",
        title: "ได้จังหวะเฉลย Insider ตัวจริง!",
        desc: "ทุกคนลุ้นกันสุดขีดแล้ว กดปุ่มนี้เพื่อเปิดชื่อผู้ชนะฝ่าย Insider ตัวจริง",
        hasNext: false,
      };
    }

    if (isVerdict) {
      return {
        key: "verdict:0",
        selector: '[data-coach-target="verdict-card"]',
        badge: "จบรอบฝึกสอน",
        title: "เฉลยตัวจริงและสรุปผลการโหวต",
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

  function renderVerdictStepBar(activeStep: 1 | 2 | 3) {
    const stepLabels: Record<1 | 2 | 3, string> = {
      1: "STEP 1 / 3 • ผลโหวต",
      2: "STEP 2 / 3 • ตรวจผู้ต้องสงสัย",
      3: "STEP 3 / 3 • เฉลยตัวจริง",
    };
    return (
      <div
        aria-label="ขั้นตอนการเฉลย"
        className="flex items-center justify-center gap-2.5 text-brass-light/85"
      >
        <div className="flex items-center gap-1" aria-hidden="true">
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className={`h-1.5 rounded-full transition-all ${
                n === activeStep
                  ? "w-4 bg-brass"
                  : n < activeStep
                  ? "w-1.5 bg-brass/70"
                  : "w-1.5 bg-ivory/25"
              }`}
            />
          ))}
        </div>
        <span className="font-mono text-[10px] tracking-[0.14em] uppercase">
          {stepLabels[activeStep]}
        </span>
      </div>
    );
  }

  function renderGroupedVotes(
    groups: GroupedVoteTarget[],
    options: {
      topName?: string | null;
      tiedNames?: string[];
      isTie?: boolean;
      revealInsider?: boolean;
      insiderName?: string | null;
    }
  ) {
    if (groups.length === 0) {
      return (
        <div className="text-xs text-ink-soft italic text-center py-3">
          ไม่มีข้อมูลการลงคะแนน
        </div>
      );
    }

    return (
      <div className="divide-y divide-ink/10 max-h-[220px] desk:max-h-[250px] overflow-y-auto pr-0.5">
        {groups.map((g) => {
          const isTop =
            !g.isAbstain &&
            (options.isTie
              ? Boolean(options.tiedNames?.includes(g.targetName))
              : g.targetName === options.topName);
          const isInsiderGroup =
            Boolean(options.revealInsider) &&
            !g.isAbstain &&
            ((Boolean(options.insiderName) &&
              g.targetName === options.insiderName) ||
              g.hasHit);

          return (
            <div
              key={g.targetName}
              className={`py-2 px-1 flex flex-col gap-1 ${
                isInsiderGroup ? "bg-crimson/[0.06] rounded-lg px-2" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <strong className="font-heading text-sm text-ink truncate">
                    {g.isAbstain ? "งดออกเสียง (หมดเวลา)" : g.targetName}
                  </strong>
                  {isInsiderGroup && (
                    <span className="px-1.5 py-0.5 border border-crimson text-crimson font-mono text-[9.5px] font-bold uppercase tracking-wider shrink-0">
                      INSIDER
                    </span>
                  )}
                  {isTop && !isInsiderGroup && (
                    <span className="px-1.5 py-0.5 border border-ink/35 text-ink-soft font-mono text-[9.5px] font-bold shrink-0">
                      {options.isTie ? "เสมอ" : "สูงสุด"}
                    </span>
                  )}
                </div>
                <span className="font-mono text-xs font-bold text-ink shrink-0">
                  {g.count} เสียง
                </span>
              </div>

              <div className="text-[11.5px] text-ink-soft leading-snug">
                <span>{g.isAbstain ? "ผู้ที่ไม่ได้โหวต: " : "โหวตโดย "}</span>
                {g.voters.map((v, idx) => (
                  <span key={`${g.targetName}-${v.voterName}-${idx}`}>
                    {idx > 0 && ", "}
                    <span
                      className={
                        options.revealInsider && v.hit
                          ? "font-semibold text-emeraldInk"
                          : "font-medium text-ink"
                      }
                    >
                      {v.voterName}
                      {options.revealInsider && v.hit ? " ✓" : ""}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const showInsiderSkipBanner = Boolean(
    insiderSkipAlert && role === "insider" && (isRoleReveal || isPhase1)
  );
  const isWordSyncPending = Boolean(
    secret && (secret.wordVersion ?? 1) < (room.wordVersion ?? 1)
  );

  const revealMeta = !isSecretLoaded
    ? {
        en: "LOADING...",
        th: "กำลังรับไพ่บทบาท",
        icon: "⏳",
        frontCls: "bg-gradient-to-b from-[#FAF6EE] to-[#EADEC8] text-ink border-brass",
        slipCls: "bg-ink/10 border-ink/15 text-ink-soft",
        wLbl: "กำลังเชื่อมต่อเซิร์ฟเวอร์",
        wVal: "...",
      }
    : role === "master"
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
        wVal: isWordSyncPending ? "⏳ กำลังอัปเดตคำใหม่..." : secret?.word ?? "...",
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

  const scoreboard = room.scoreboard ?? { citizens: 0, insider: 0, timeout: 0 };

  return (
    <div
      className={`relative w-full h-[100dvh] table-felt text-ivory font-body flex flex-col overflow-hidden transition-[box-shadow,background-image] duration-500 ${phaseMoodClass} ${
        timerAlertPulse ? "ring-4 ring-inset ring-crimson animate-pulse" : ""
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

            {/* Unified Menu Trigger (Mobile, Tablet & Desktop) */}
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setMenuOpen(true);
              }}
              className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-black/45 border border-brass/35 hover:border-brass text-xs font-heading font-bold text-ivory flex items-center justify-center gap-1.5 shrink-0 transition"
            >
              ☰ เมนู
            </button>
          </div>

          {/* Speakeasy Mobile-First Phase Strip & Punchy 3–5 Word Role Cue */}
          <div className="flex flex-col gap-0.5 pt-0.5" aria-label="ลำดับช่วงเกมและภารกิจปัจจุบัน">
            <div className="flex items-center justify-center gap-1.5 sm:gap-2.5 text-[10px] sm:text-[11px] font-heading">
              {PHASE_STEPS.map((label, idx) => {
                const isActive = idx === phaseStepIndex;
                const isPast = idx < phaseStepIndex;
                return (
                  <div key={label} className="flex items-center gap-1.5 sm:gap-2.5">
                    <span
                      className={
                        isActive
                          ? `font-bold px-1 pb-0.5 border-b-2 ${
                              isPhase2 || isVote
                                ? "text-ivory border-crimson"
                                : "text-brass-light border-brass"
                            }`
                          : isPast
                          ? "text-ivory/35 line-through decoration-brass/40"
                          : "text-ivory/25"
                      }
                    >
                      {label}
                    </span>
                    {idx < PHASE_STEPS.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={
                          isPast ? "text-brass/45 text-[9px]" : "text-ivory/15 text-[9px]"
                        }
                      >
                        ▸
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p
              className={`phase-cue-text text-center font-heading font-bold text-xs sm:text-sm leading-tight ${
                isPhase2 || isVote ? "text-red-200" : "text-brass-light"
              }`}
            >
              {roleCue}
            </p>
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

          {showInsiderSkipBanner && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-red-950/95 via-[#4B1018] to-red-950/95 border-2 border-brass text-ivory text-xs sm:text-sm font-heading font-bold flex items-center justify-between gap-2 shadow-[0_0_20px_rgba(217,43,58,0.5)] animate-pulse"
            >
              <span>
                🚨 แจ้งเตือน INSIDER: Master สลับคำลับใหม่แล้ว! แง้มดูไพ่เพื่อรับคำใหม่ก่อนเริ่มใบ้
              </span>
              <button
                type="button"
                onClick={() => setInsiderSkipAlert(false)}
                className="px-2.5 py-1 rounded-lg bg-brass text-[#1A1108] font-heading text-[11px] font-bold shrink-0"
              >
                รับทราบ
              </button>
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

              const voted = isVote && room.voteSubmittedIds.includes(p.id);
              const isVotePicked = isVote && p.id === voteTargetId;
              const isRoleReady = isRoleReveal && roleReadyIds.includes(p.id);
              const isSelfInReveal = isRoleReveal && p.id === currentPlayerId;

              const arc = getArcTransform(idx, room.players.length);
              const initial = Array.from(p.name)[0] ?? "?";
              const isBot = Boolean(p.isBot);

              let placardTone =
                "bg-gradient-to-b from-[#F8F3EA] to-[#EAE1D1] border-ink/15 border-b-[#CBBFA9]";
              if (
                isSelfInReveal ||
                (isVerdict && isPlayerMaster && !isRevealedInsider)
              ) {
                placardTone =
                  "bg-gradient-to-b from-[#FAF6EE] to-[#EDE2CE] border-brass border-b-[#8F651C] ring-2 ring-brass/80";
              } else if (isVotePicked || (isVerdict && isRevealedInsider)) {
                placardTone =
                  "bg-gradient-to-b from-[#FDF0F1] to-[#F7DCE0] border-crimson border-b-[#74111B] ring-2 ring-crimson/85";
              } else if ((isPhase2 || isVote) && isGuesser) {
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
                cardSymbol = "★";
              }

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (isLocked) return;
                    onCycleMemo(p.id);
                    vibrate(10, hapticsEnabled);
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
                    {!isPhase1 && isGuesser && !isVerdict && !isPlayerMaster && (
                      <span className="ml-auto text-[11px] text-emeraldInk shrink-0">
                        ★
                      </span>
                    )}
                    {isVerdict && isRevealedInsider && (
                      <span className="ml-auto text-[11px] shrink-0">👁️</span>
                    )}
                    {voted && (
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
              <div className="flex flex-col items-center gap-1.5 shrink-0">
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
                      {showInsiderSkipBanner && (
                        <span className="mb-1.5 px-2 py-0.5 rounded-full bg-brass text-[#1A1108] font-heading text-[10px] font-bold animate-bounce">
                          🆕 คำลับใหม่! แง้มดูด้วย
                        </span>
                      )}
                      <div className="px-2.5 py-1 border-2 border-ivory/90 rounded bg-[#74111B]/90 -rotate-3 mb-2 font-mono text-[11px] font-bold tracking-widest">
                        YOUR ROLE
                      </div>
                      <p className="font-heading text-xs sm:text-sm font-bold leading-snug">
                        {tapPeekMode ? "แตะเพื่อดู 3 วินาที" : "กดค้างเพื่อแง้มดู"}
                      </p>
                      <span className="text-[10.5px] text-ivory/80 mt-0.5">
                        {tapPeekMode ? "(ซ่อนอัตโนมัติ)" : "(ปล่อยมือเพื่อคว่ำทันที)"}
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

                {isMaster && !room.skipUsed && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("flip", soundEnabled);
                      vibrate(15, hapticsEnabled);
                      onAction("skip_word");
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-full bg-black/45 border border-brass/45 text-brass-light font-heading text-xs font-semibold hover:bg-brass/20 transition disabled:opacity-50"
                  >
                    ↻ เปลี่ยนคำลับ (Skip ได้ 1 ครั้ง)
                  </button>
                )}
              </div>

              <div className="flex flex-col items-center desk:items-start text-center desk:text-left max-w-xs desk:max-w-sm w-full gap-1.5 desk:gap-2.5 desk:rounded-2xl desk:bg-black/35 desk:border desk:border-brass/25 desk:p-5">
                <div className="flex items-center gap-1.5 flex-wrap justify-center desk:justify-start">
                  <div className="px-2.5 py-0.5 desk:px-3 desk:py-1 rounded-full bg-black/45 border border-brass/35 font-mono text-[10px] desk:text-[10.5px] text-brass-light tracking-wider">
                    {hasPeekedRole
                      ? "✓ แง้มดูแล้ว • พร้อมกดยืนยัน"
                      : tapPeekMode
                      ? "TAP TO PEEK • แตะดู 3 วิ"
                      : "HOLD TO PEEK • กดค้างที่ไพ่"}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setHoldingPeek(false);
                      setTapPeekMode((v) => !v);
                    }}
                    className="px-2 py-0.5 rounded-full bg-white/10 border border-ivory/25 font-heading text-[10px] text-ivory/80 hover:border-brass"
                  >
                    {tapPeekMode ? "สลับ: กดค้าง" : "สลับ: แตะ 3 วิ"}
                  </button>
                </div>

                <h2 className="font-heading text-base sm:text-lg desk:text-2xl font-bold text-ivory leading-snug">
                  เปิดดูไพ่บทบาทของคุณ
                </h2>
                <p className="text-[11.5px] desk:text-sm text-ivory/75 leading-relaxed">
                  {tapPeekMode
                    ? "แตะที่ไพ่เพื่อเปิดดู 3 วินาที แล้วไพ่จะคว่ำเองอัตโนมัติ"
                    : "กดค้างที่ไพ่เพื่อแง้มดูบทบาทและคำลับ ปล่อยมือเพื่อคว่ำทันที"}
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
                    {room.players.map((p) => {
                      const ok = roleReadyIds.includes(p.id);
                      return (
                        <span
                          key={p.id}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-heading text-[11px] font-semibold border ${
                            ok
                              ? "bg-emeraldInk/25 text-emerald-200 border-emerald-400/60"
                              : "bg-black/40 text-ivory/65 border-dashed border-brass/35"
                          }`}
                        >
                          <span>{ok ? "✓" : "⏳"}</span>
                          <span>{p.name}</span>
                        </span>
                      );
                    })}
                  </div>
                  {unreadyPlayers.length > 0 && (
                    <p className="text-[10.5px] text-amber-200/85">
                      ยังไม่พร้อม: {unreadyPlayers.map((p) => p.name).join(", ")}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* -------------------- VIEW 1: PHASE I & PHASE II -------------------- */}
          {(isPhase1 || isPhase2) && (
            <div className="my-auto w-full h-full flex flex-col justify-between desk:justify-center gap-2.5">
              {/* Mobile Large Readable Timer Bar (< 900px) */}
              <div
                data-coach-target="timer-mobile"
                className="desk:hidden w-full rounded-xl bg-black/55 border border-brass/35 px-3.5 py-2 flex flex-col gap-1.5 shrink-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-heading text-xs font-semibold text-brass-light">
                    ⏳{" "}
                    {isPhase1
                      ? isPhase1Paused
                        ? "กำลังเลือกผู้ทายถูก"
                        : "เวลาสืบหาคำลับ"
                      : isPhase2Paused
                      ? "พักเวลาเจรจา"
                      : isPhase2Expired
                      ? "หมดเวลาเจรจาแล้ว!"
                      : "เวลาเจรจาจับผิด"}
                    {isPhase2 && (room.phase2ExtendCount ?? 0) > 0 && (
                      <span className="ml-1 text-[10px] text-amber-200">
                        (ต่อเวลา x{room.phase2ExtendCount})
                      </span>
                    )}
                  </span>
                  <span
                    className={`font-mono text-2xl font-bold tracking-wider ${
                      isCritical || isPhase2Expired ? "text-crimson" : "text-ivory"
                    }`}
                  >
                    {formatMMSS(remainingSec)}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${
                      isCritical || isPhase2Expired ? "bg-crimson" : "bg-brass"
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

                {/* 2. Hero Card: Secret Word (Hold/Tap-to-Peek) or Revealed Card */}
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
                          {showInsiderSkipBanner && (
                            <span className="mb-1.5 px-2 py-0.5 rounded-full bg-brass text-[#1A1108] font-heading text-[10px] font-bold animate-bounce">
                              🆕 คำลับใหม่! แง้มดูด้วย
                            </span>
                          )}
                          <div className="px-2.5 py-1 border-2 border-ivory/90 rounded bg-[#74111B]/90 -rotate-3 mb-2 font-mono text-[11px] font-bold">
                            CLASSIFIED
                          </div>
                          {!isSecretLoaded ? (
                            <p className="font-heading text-xs font-bold leading-snug">
                              ⏳ กำลังโหลด...
                            </p>
                          ) : canPeekWord ? (
                            <p className="font-heading text-xs font-bold leading-snug">
                              {tapPeekMode ? "แตะเพื่อแง้มดูคำลับ" : "กดค้างเพื่อแง้มดูคำลับ"}
                              <br />
                              <span className="font-normal text-[10.5px] opacity-85">
                                {tapPeekMode
                                  ? "(ซ่อนอัตโนมัติใน 3 วิ)"
                                  : "(ปล่อยมือเพื่อคว่ำทันที)"}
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
                              {isWordSyncPending ? "⏳ กำลังอัปเดต..." : secret?.word ?? "???"}
                            </div>
                          </div>
                          <div className="w-full pt-1.5 border-t border-ink/15">
                            <span className="font-heading text-[10px] text-ink-soft">
                              {tapPeekMode ? "ซ่อนอัตโนมัติใน 3 วิ" : "ปล่อยมือเพื่อซ่อนคำลับ"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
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
                          เวลาเจรจา: {formatMMSS(room.phase2DurationSec)}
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
                      isCritical || isPhase2Expired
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
                        stroke={isCritical || isPhase2Expired ? "#D92B3A" : "#D9A441"}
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
                      <rect x="14" y="6" width="36" height="4.5" rx="2" fill="#D9A441" />
                      <rect x="14" y="53.5" width="36" height="4.5" rx="2" fill="#D9A441" />
                      <rect x="17" y="10" width="2.5" height="44" fill="#9A6D1F" />
                      <rect x="44.5" y="10" width="2.5" height="44" fill="#9A6D1F" />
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
                        isCritical || isPhase2Expired ? "text-crimson" : "text-ivory"
                      }`}
                    >
                      {formatMMSS(remainingSec)}
                    </div>
                    <span className="block mt-1 font-heading text-[10.5px] text-brass/90">
                      {isPhase1
                        ? isPhase1Paused
                          ? "กำลังเลือกชื่อผู้ทายถูก"
                          : isCritical
                          ? "เวลาใกล้หมดแล้ว!"
                          : "กำลังสืบหาคำลับ"
                        : isPhase2Paused
                        ? "พักเวลาเจรจาชั่วคราว"
                        : isPhase2Expired
                        ? "⏰ หมดเวลา — รอ Master ต่อเวลาหรือเปิดโหวต"
                        : "กำลังเจรจาจับผิด"}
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

              {/* Phase 2 Master Expired Banner & Ready-to-Vote Status */}
              {isPhase2 && (isPhase2Expired || readyToVoteIds.length > 0) && (
                <div className="w-full rounded-xl bg-black/55 border border-brass/40 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  {isPhase2Expired ? (
                    <span className="font-heading font-bold text-red-300">
                      ⏰ หมดเวลาเจรจาแล้ว —{" "}
                      {isMaster
                        ? "กด +30วิ/+1นาที เพื่อต่อเวลา หรือกดยืนยันเข้าสู่ Phase Vote"
                        : "รอ Master ต่อเวลาหรือยืนยันเข้าสู่ Phase Vote"}
                    </span>
                  ) : (
                    <span className="font-heading text-emerald-200">
                      ✓ เพื่อนพร้อมโหวต {readyToVoteIds.length}/{nonMasterCount} คน
                      {readyVoteNames.length > 0 ? ` (${readyVoteNames.join(", ")})` : ""}
                    </span>
                  )}
                </div>
              )}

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

          {/* -------------------- VIEW 2: SINGLE-PHASE VOTE -------------------- */}
          {isVote && (
            <div className="my-auto w-full flex flex-col items-center gap-3">
              {/* Vote Timer Strip */}
              <div
                className={`w-full max-w-2xl rounded-xl px-3.5 py-2 border flex items-center justify-between gap-3 ${
                  isVoteExpired
                    ? "bg-red-950/85 border-crimson text-red-200 animate-pulse"
                    : remainingSec <= 15
                    ? "bg-crimson/20 border-crimson text-red-200"
                    : "bg-black/50 border-brass/35 text-ivory"
                }`}
              >
                <span className="font-heading text-xs sm:text-sm font-bold">
                  {isVoteExpired
                    ? "⏰ เวลาโหวตสิ้นสุดแล้ว!"
                    : "🗳️ เวลาลงคะแนนโหวต (รอบเดียว)"}
                </span>
                <span className="font-mono text-xl font-bold tracking-wider">
                  {formatMMSS(remainingSec)}
                </span>
              </div>

              <div className="flex flex-wrap justify-center gap-1.5">
                <span className="font-heading px-2.5 py-0.5 rounded-full bg-black/45 border border-brass/35 text-brass-light text-[11px]">
                  คำลับ: {revealedWord}
                </span>
                <span className="font-mono px-2.5 py-0.5 rounded-full bg-crimson/20 border border-crimson/55 text-[11px]">
                  ลงคะแนน {room.voteSubmittedIds.length} / {room.players.length}
                </span>
                <span className="font-heading px-2.5 py-0.5 rounded-full bg-amber-950/70 border border-brass/45 text-amber-200 text-[11px]">
                  ⚖️ คะแนนเท่ากัน → Insider ชนะ
                </span>
              </div>

              {pendingVoters.length > 0 && (
                <p className="text-[11.5px] text-amber-200/90 text-center">
                  ⏳ ยังไม่ลงคะแนน: {pendingVoters.map((p) => p.name).join(", ")}
                </p>
              )}

              <h2 className="font-heading text-base desk:text-lg font-bold text-center">
                แตะเลือกผู้ต้องสงสัยที่คิดว่าเป็น{" "}
                <span className="text-crimson">INSIDER</span>
              </h2>

              <div
                data-coach-target="vote-grid"
                className="w-full max-w-2xl grid grid-cols-2 desk:grid-cols-4 gap-2.5 rounded-2xl p-1"
              >
                {voteCandidates.map((p) => {
                  const isSelf = p.id === currentPlayerId;
                  const isAccused = p.id === voteTargetId;
                  const isGuesserTarget = p.id === room.guesserId;
                  const disabledCard = !canPickVote || busyAction || isSelf;
                  const initial = Array.from(p.name)[0] ?? "?";

                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabledCard}
                      onClick={() => {
                        if (disabledCard) return;
                        setVoteTargetId(p.id);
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
                      {!isSelf && isGuesserTarget && (
                        <span className="absolute -top-2.5 left-2 px-2 py-0.5 rounded-full bg-emeraldInk text-ivory font-heading text-[10px] font-bold">
                          ★ ผู้ทายถูก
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
                          : p.isBot
                          ? "บอท"
                          : isGuesserTarget
                          ? "ผู้ทายถูก (โหวตได้)"
                          : "ผู้ต้องสงสัย"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* -------------------- VIEW 3A: VERDICT STEP 1 — BALLOT TALLY CARD -------------------- */}
          {isVerdictSealed && room.sealedVerdict && (
            <div className="my-auto w-full max-w-md mx-auto flex flex-col items-center gap-2.5">
              {renderVerdictStepBar(1)}

              <div className="w-full rounded-2xl bg-gradient-to-b from-[#FAF6EE] to-[#EDE4D3] text-ink border border-[#D8CCB6] border-b-4 border-b-[#B5A58B] shadow-[0_20px_44px_rgba(0,0,0,0.65)] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-ink/12 flex items-center justify-between text-[10.5px] font-mono text-ink-soft">
                  <span className="tracking-[0.14em] uppercase">BALLOT TALLY • CASE #{caseStr}</span>
                  <span>{room.sealedVerdict.voteBreakdown.length} เสียง</span>
                </div>

                {/* Primary Result */}
                <div className="px-4 py-3.5 border-b border-ink/12 flex items-center justify-between gap-3 bg-white/45">
                  <div className="min-w-0 text-left">
                    <span className="block font-heading text-[11px] text-ink-soft">
                      {room.sealedVerdict.isTie
                        ? "คะแนนโหวตสูงสุดเสมอกัน"
                        : "ผู้ที่ถูกโหวตมากที่สุด"}
                    </span>
                    <strong className="font-heading text-xl sm:text-2xl font-bold text-ink block truncate">
                      {room.sealedVerdict.isTie
                        ? room.sealedVerdict.tiedNames.join(", ") || "—"
                        : room.sealedVerdict.accusedName ?? "—"}
                    </strong>
                  </div>
                  <span className="px-2.5 py-1 border-2 border-ink/75 text-ink font-mono text-xs font-bold shrink-0">
                    {room.sealedVerdict.isTie
                      ? `คนละ ${sealedMaxVotes} เสียง`
                      : `${sealedMaxVotes} เสียง`}
                  </span>
                </div>

                {/* Grouped Votes */}
                <div className="px-4 py-3 text-left">
                  <div className="font-mono text-[10px] tracking-[0.14em] text-ink-soft uppercase mb-1">
                    ใครโหวตใครบ้าง
                  </div>
                  {renderGroupedVotes(groupedSealedVotes, {
                    topName: room.sealedVerdict.accusedName,
                    tiedNames: room.sealedVerdict.tiedNames,
                    isTie: room.sealedVerdict.isTie,
                    revealInsider: false,
                  })}
                </div>
              </div>
            </div>
          )}

          {/* -------------------- VIEW 3B: VERDICT STEP 2 — STAMP + SEALED CARD -------------------- */}
          {isVerdictChecked && room.sealedVerdict && (
            <div className="my-auto w-full max-w-md mx-auto flex flex-col items-center gap-2.5">
              {renderVerdictStepBar(2)}

              <div className="w-full rounded-2xl bg-gradient-to-b from-[#FAF6EE] to-[#EDE4D3] text-ink border border-[#D8CCB6] border-b-4 border-b-[#B5A58B] shadow-[0_20px_44px_rgba(0,0,0,0.65)] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-ink/12 flex items-center justify-between text-[10.5px] font-mono text-ink-soft">
                  <span className="tracking-[0.14em] uppercase">INSPECTION • CASE #{caseStr}</span>
                  <span>ผลตรวจผู้ต้องสงสัย</span>
                </div>

                {/* Accused Miss / Tie Stamp */}
                <div className="px-4 py-5 flex flex-col items-center text-center gap-2.5">
                  <span className="font-heading text-xs text-ink-soft">
                    {room.sealedVerdict.isTie
                      ? `คะแนนเสมอกัน (${sealedMaxVotes} เสียง)`
                      : `ผู้ถูกโหวตมากที่สุด (${sealedMaxVotes} เสียง)`}
                  </span>

                  <h2 className="font-heading text-2xl font-bold text-ink leading-tight">
                    {room.sealedVerdict.isTie
                      ? room.sealedVerdict.tiedNames.join(", ") || "—"
                      : `${room.sealedVerdict.accusedName ?? "—"} ไม่ใช่ Insider!`}
                  </h2>

                  <div className="px-3.5 py-1 border-2 border-crimson text-crimson font-heading text-xs sm:text-sm font-bold tracking-wide -rotate-1 bg-crimson/[0.04]">
                    {room.sealedVerdict.isTie
                      ? "คะแนนเสมอกัน • ทายผิด!"
                      : "ทายผิดตัว • ไม่ใช่ INSIDER"}
                  </div>

                  <p className="font-heading text-sm font-bold text-crimson mt-0.5">
                    ฝ่าย INSIDER ชนะรอบนี้แล้ว!
                  </p>
                </div>

                {/* Show grouped vote breakdown immediately on tie (since tie skips verdictSealed) */}
                {room.sealedVerdict.isTie && groupedSealedVotes.length > 0 && (
                  <div className="px-4 py-3 border-t border-ink/12 bg-white/40 text-left">
                    <div className="font-mono text-[10px] tracking-[0.14em] text-ink-soft uppercase mb-1">
                      ใครโหวตใครบ้าง
                    </div>
                    {renderGroupedVotes(groupedSealedVotes, {
                      topName: room.sealedVerdict.accusedName,
                      tiedNames: room.sealedVerdict.tiedNames,
                      isTie: true,
                      revealInsider: false,
                    })}
                  </div>
                )}

                {/* Face-Down Sealed Insider Card */}
                <div className="px-4 pb-4">
                  <div
                    aria-label="ชื่อ Insider ตัวจริงยังปิดอยู่ รอ Master กดเฉลย"
                    className="w-full rounded-xl bg-gradient-to-br from-[#A61926] via-[#6D1018] to-[#26070B] border-2 border-brass/75 px-4 py-3.5 text-ivory flex items-center justify-between gap-3 shadow-inner"
                  >
                    <div className="flex flex-col text-left min-w-0">
                      <span className="font-mono text-[9.5px] tracking-[0.2em] text-brass-light uppercase">
                        CLASSIFIED • STEP 3
                      </span>
                      <strong className="font-heading text-sm text-ivory truncate">
                        ใครคือ INSIDER ตัวจริง?
                      </strong>
                    </div>
                    <span className="px-2 py-0.5 border border-ivory/60 font-mono text-[10px] tracking-[0.16em] text-ivory/90 -rotate-3 shrink-0">
                      SEALED
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* -------------------- VIEW 4: VERDICT STEP 3 / TIMEOUT — SINGLE TABLETOP CARD -------------------- */}
          {isVerdict && room.verdict && (
            <div
              data-coach-target="verdict-card"
              className="my-auto w-full max-w-md mx-auto flex flex-col items-center gap-2.5"
            >
              {room.status === "verdict" && renderVerdictStepBar(3)}

              <div className="w-full rounded-2xl bg-gradient-to-b from-[#FAF6EE] to-[#EDE4D3] text-ink border border-[#D8CCB6] border-b-4 border-b-[#B5A58B] shadow-[0_20px_44px_rgba(0,0,0,0.65)] overflow-hidden">
                {/* Card Header: Outcome Stamp + Summary/Votes Tab */}
                <div className="px-4 py-2.5 border-b border-ink/12 flex items-center justify-between gap-2 bg-white/40">
                  <span
                    className={`px-2.5 py-0.5 border-2 font-heading text-xs font-bold tracking-wide -rotate-1 ${
                      room.verdict.winners === "citizens"
                        ? "border-emeraldInk text-emeraldInk bg-emeraldInk/[0.06]"
                        : room.verdict.winners === "insider"
                        ? "border-crimson text-crimson bg-crimson/[0.06]"
                        : "border-[#8A641E] text-[#7A5311] bg-brass/10"
                    }`}
                  >
                    {room.verdict.winners === "citizens"
                      ? "ชาวบ้าน & Master ชนะ!"
                      : room.verdict.winners === "insider"
                      ? "INSIDER ชนะ!"
                      : "หมดเวลา — แพ้ร่วมกัน!"}
                  </span>

                  {room.status === "verdict" ? (
                    <div className="flex items-center rounded-lg bg-ink/10 p-0.5 text-[11px] font-heading font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          playTactileSound("card", soundEnabled);
                          setVerdictTab("summary");
                        }}
                        className={`px-2.5 py-1 rounded-md transition ${
                          verdictTab === "summary"
                            ? "bg-ivory text-ink shadow-sm"
                            : "text-ink-soft hover:text-ink"
                        }`}
                      >
                        ผลเฉลย
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playTactileSound("card", soundEnabled);
                          setVerdictTab("votes");
                        }}
                        className={`px-2.5 py-1 rounded-md transition ${
                          verdictTab === "votes"
                            ? "bg-ivory text-ink shadow-sm"
                            : "text-ink-soft hover:text-ink"
                        }`}
                      >
                        ใครโหวตใคร ({room.verdict.voteBreakdown?.length ?? 0})
                      </button>
                    </div>
                  ) : (
                    <span className="font-mono text-[10px] text-ink-soft tracking-[0.14em]">
                      CASE #{caseStr}
                    </span>
                  )}
                </div>

                {room.status === "timeout" ? (
                  /* Timeout Card Body */
                  <div className="p-4 flex flex-col gap-3">
                    <div className="rounded-xl bg-gradient-to-br from-[#A61926] via-[#6D1018] to-[#26070B] border-2 border-brass/80 px-4 py-5 text-center text-ivory shadow-inner">
                      <span className="font-mono text-[10px] tracking-[0.22em] text-brass-light uppercase block">
                        INSIDER ตัวจริงคือ
                      </span>
                      <div className="font-heading text-2xl sm:text-3xl font-bold text-ivory mt-1">
                        {insiderPlayerRevealed?.name ?? "—"}
                      </div>
                    </div>

                    <div className="border-t border-ink/12 pt-2.5 flex items-center justify-between gap-2 text-xs text-ink-soft">
                      <span>
                        คำลับ:{" "}
                        <strong className="text-crimson font-heading text-sm">
                          {room.verdict.word}
                        </strong>
                      </span>
                      {masterPlayer && (
                        <span>
                          Master: <strong className="text-ink">{masterPlayer.name}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                ) : verdictTab === "summary" ? (
                  /* Main Reveal Card Body */
                  <div className="p-4 flex flex-col gap-3">
                    {/* 1. Most Voted Result */}
                    <div className="flex items-center justify-between gap-3 border-b border-ink/12 pb-3">
                      <div className="min-w-0 text-left">
                        <span className="block font-heading text-[11px] text-ink-soft">
                          {room.verdict.isTie
                            ? "คะแนนโหวตสูงสุดเสมอกัน"
                            : "ถูกโหวตมากที่สุด"}
                        </span>
                        <strong className="font-heading text-base sm:text-lg text-ink block truncate">
                          {room.verdict.isTie
                            ? `${verdictTiedNames.join(", ") || "—"} (คนละ ${verdictMaxVotes} เสียง)`
                            : `${verdictAccusedName ?? "—"} (${verdictMaxVotes} เสียง)`}
                        </strong>
                      </div>
                      <span
                        className={`px-2 py-0.5 border font-heading text-[11px] font-bold shrink-0 ${
                          room.verdict.winners === "citizens"
                            ? "border-emeraldInk text-emeraldInk bg-emeraldInk/[0.08]"
                            : "border-crimson text-crimson bg-crimson/[0.08]"
                        }`}
                      >
                        {room.verdict.winners === "citizens"
                          ? "ใช่ Insider"
                          : room.verdict.isTie
                          ? "ทายผิด"
                          : "ไม่ใช่ Insider"}
                      </span>
                    </div>

                    {/* 2. Iconic Physical Crimson Insider Card */}
                    <div className="rounded-xl bg-gradient-to-br from-[#A61926] via-[#6D1018] to-[#26070B] border-2 border-brass/80 px-4 py-4 text-center text-ivory shadow-inner">
                      <span className="font-mono text-[10px] tracking-[0.22em] text-brass-light uppercase block">
                        INSIDER ตัวจริงคือ
                      </span>
                      <div className="font-heading text-2xl sm:text-3xl font-bold text-ivory mt-1">
                        {insiderPlayerRevealed?.name ?? "—"}
                      </div>
                    </div>

                    {/* 3. Subtle Word & Guesser Footer */}
                    <div className="border-t border-ink/12 pt-2.5 flex items-center justify-between gap-2 text-xs text-ink-soft">
                      <span>
                        คำลับ:{" "}
                        <strong className="text-crimson font-heading text-sm">
                          {room.verdict.word}
                        </strong>
                      </span>
                      {guesser && (
                        <span>
                          ผู้ทายถูก: <strong className="text-ink">{guesser.name}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Vote Breakdown Tab inside the same Card */
                  <div className="p-4 text-left flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs border-b border-ink/12 pb-1.5">
                      <span className="font-heading font-bold text-ink">
                        ใครโหวตใครบ้าง
                      </span>
                      <span className="font-heading font-bold text-crimson">
                        Insider: {insiderPlayerRevealed?.name ?? "—"}
                      </span>
                    </div>
                    {renderGroupedVotes(groupedVerdictVotes, {
                      topName: verdictAccusedName,
                      tiedNames: verdictTiedNames,
                      isTie: Boolean(room.verdict.isTie),
                      revealInsider: true,
                      insiderName: insiderPlayerRevealed?.name ?? null,
                    })}
                  </div>
                )}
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
                  <span className="desk:hidden">
                    {tapPeekMode ? "แตะดู 3 วิ" : "กดค้างแง้มดู"}
                  </span>
                  <span className="hidden desk:inline">
                    {tapPeekMode ? "แตะเพื่อดูบทบาท 3 วินาที" : "กดค้างเพื่อแง้มดูบทบาท"}
                  </span>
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
                    vibrate(15, hapticsEnabled);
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
                    vibrate(15, hapticsEnabled);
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
                    vibrate(15, hapticsEnabled);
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
              {room.signals.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("rustle", soundEnabled);
                    onAction("undo_stamp");
                  }}
                  className="w-full desk:w-auto min-h-[42px] px-3 py-1.5 rounded-xl bg-black/50 border border-brass/35 text-brass-light font-heading text-xs font-semibold hover:bg-brass/15 shrink-0"
                  title="ย้อนกลับคำตอบล่าสุดที่ปั๊มผิด"
                >
                  ↩ ย้อนล่าสุด
                </button>
              )}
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
                  vibrate(15, hapticsEnabled);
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

          {/* PHASE II — MASTER POV (Controls Extend Time, Pause, AND Confirm Start Vote) */}
          {isPhase2 && isMaster && (
            <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-3">
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2 w-full desk:flex-1">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("card", soundEnabled);
                    vibrate(15, hapticsEnabled);
                    onAction("extend_phase2", { seconds: 30 });
                  }}
                  className="min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-1.5 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5"
                  title="เพิ่มเวลาเจรจา +30 วินาที (กดได้แม้หมดเวลาแล้ว)"
                >
                  <span className="font-mono text-xs sm:text-sm font-bold text-[#8F651C]">
                    +30วิ
                  </span>
                  <span className="font-heading text-[10px] font-bold">
                    ต่อเวลา
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("card", soundEnabled);
                    vibrate(15, hapticsEnabled);
                    onAction("extend_phase2", { seconds: 60 });
                  }}
                  className="min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-1.5 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5"
                  title="เพิ่มเวลาเจรจา +1 นาที (กดได้แม้หมดเวลาแล้ว)"
                >
                  <span className="font-mono text-xs sm:text-sm font-bold text-[#8F651C]">
                    +1นาที
                  </span>
                  <span className="font-heading text-[10px] font-bold">
                    ต่อเวลา
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("flip", soundEnabled);
                    onAction("toggle_phase2_pause");
                  }}
                  className="min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-ink-soft px-1.5 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5"
                >
                  <span className="text-sm leading-none">
                    {isPhase2Paused ? "▶" : "⏸"}
                  </span>
                  <span className="font-heading text-[10.5px] font-bold mt-0.5">
                    {isPhase2Paused ? "เดินเวลา" : "พักเวลา"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("flip", soundEnabled);
                    vibrate(15, hapticsEnabled);
                    onAction("ping_hand");
                  }}
                  className={`min-h-[50px] rounded-xl border border-ink/15 border-b-[5px] px-1.5 py-2 flex flex-col items-center justify-center shadow-lg active:translate-y-0.5 ${
                    isSelfRaisingHand
                      ? "bg-gradient-to-b from-brass-light to-brass text-ink border-b-[#7D5410]"
                      : "bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border-b-[#B88324]"
                  }`}
                >
                  <span className="text-sm leading-none">✋</span>
                  <span className="font-heading text-[10.5px] font-bold mt-0.5">
                    ขอพูดแย้ง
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
                  className={`w-full desk:w-[96px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-2xl bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 active:translate-y-0.5 ${
                    isPhase2Expired || readyToVoteIds.length >= nonMasterCount
                      ? "ring-2 ring-brass-light animate-pulse"
                      : ""
                  }`}
                >
                  <span className="text-base">🗳️</span>
                  <span className="text-xs desk:text-[11px] font-bold leading-tight text-center">
                    ยืนยันเข้าโหวต ({readyToVoteIds.length}/{nonMasterCount})
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* PHASE II — NON-MASTER POV */}
          {isPhase2 && !isMaster && (
            <div className="grid grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  playTactileSound("flip", soundEnabled);
                  vibrate(15, hapticsEnabled);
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
                  vibrate(15, hapticsEnabled);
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

          {/* SINGLE-PHASE VOTE TRAY */}
          {isVote &&
            (hasVoted ? (
              <div className="rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-[10px] text-brass-light">
                    VOTE LOCKED
                  </span>
                  <strong className="font-heading text-sm">
                    ✓ ยืนยันการชี้ตัวแล้ว — รอเพื่อนที่เหลือ (
                    {room.voteSubmittedIds.length}/{room.players.length})
                  </strong>
                </div>
                <span className="text-xl">⚖️</span>
              </div>
            ) : (
              <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5 desk:gap-4">
                <div className="w-full desk:flex-1 rounded-xl bg-black/45 border border-brass/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block font-mono text-[10px] text-brass/85">
                      ผู้ต้องสงสัยที่คุณเลือก
                    </span>
                    <strong className="font-heading text-sm truncate block">
                      {selectedVoteCandidate
                        ? `ชี้ตัว “${selectedVoteCandidate.name}”`
                        : "แตะการ์ดด้านบนเพื่อเลือก"}
                    </strong>
                  </div>
                  <span
                    className={`text-xl ${
                      selectedVoteCandidate ? "opacity-100" : "opacity-40"
                    }`}
                  >
                    🎯
                  </span>
                </div>
                <div className="hidden desk:block w-px h-14 bg-brass/30 shrink-0" />
                <button
                  type="button"
                  disabled={!voteTargetId || busyAction}
                  onClick={handleConfirmVote}
                  className="w-full desk:w-[96px] min-h-[50px] desk:h-[82px] rounded-xl desk:rounded-2xl bg-gradient-to-br from-[#E63946] via-[#B81D2B] to-[#7C0F19] border-2 desk:border-[3px] border-brass shadow-[0_4px_0_#5E0A12] text-ivory font-heading flex desk:flex-col items-center justify-center gap-2 desk:gap-0.5 shrink-0 transition disabled:opacity-40 disabled:grayscale disabled:cursor-not-allowed active:translate-y-0.5"
                >
                  <span className="text-base">⚖️</span>
                  <span className="text-sm desk:text-[11px] font-bold">
                    ยืนยันโหวต
                  </span>
                </button>
              </div>
            ))}

          {/* VERDICT STEP 1 TRAY (MASTER CHECKS ACCUSED) */}
          {isVerdictSealed && (
            <div className="flex items-center justify-center">
              {isMaster ? (
                <button
                  type="button"
                  data-coach-target="reveal-verdict-btn"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("flip", soundEnabled);
                    vibrate([25, 40, 25], hapticsEnabled);
                    onAction("reveal_verdict");
                  }}
                  className="w-full min-h-[52px] rounded-xl bg-gradient-to-b from-[#E63946] to-[#B81D2B] border-2 border-brass border-b-[5px] border-b-[#6E0E17] text-ivory px-5 py-2.5 flex items-center justify-center font-heading text-base font-bold shadow-xl active:translate-y-0.5"
                >
                  ตรวจผู้ถูกโหวต (ใช่ Insider ไหม?)
                </button>
              ) : (
                <div className="w-full py-2.5 text-center font-heading text-sm text-brass-light/85">
                  รอ Master กดตรวจผู้ถูกโหวต...
                </div>
              )}
            </div>
          )}

          {/* VERDICT STEP 2 TRAY (MASTER REVEALS REAL INSIDER) */}
          {isVerdictChecked && (
            <div className="flex items-center justify-center">
              {isMaster ? (
                <button
                  type="button"
                  data-coach-target="reveal-insider-btn"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("reveal", soundEnabled);
                    vibrate([25, 45, 25], hapticsEnabled);
                    onAction("reveal_insider");
                  }}
                  className="w-full min-h-[52px] rounded-xl bg-gradient-to-b from-[#E63946] to-[#B81D2B] border-2 border-brass border-b-[5px] border-b-[#6E0E17] text-ivory px-5 py-2.5 flex items-center justify-center font-heading text-base font-bold shadow-xl active:translate-y-0.5"
                >
                  เฉลยชื่อ Insider ตัวจริง
                </button>
              ) : (
                <div className="w-full py-2.5 text-center font-heading text-sm text-brass-light/85">
                  รอ Master กดเปิดชื่อ Insider ตัวจริง...
                </div>
              )}
            </div>
          )}

          {/* VERDICT / TIMEOUT TRAY (HOST CONTROLS NEXT ROUND) */}
          {isVerdict && (
            <div className="flex flex-col gap-2">
              {/* Quiet Tabletop Tally Line */}
              <div className="flex items-center justify-center gap-3 font-mono text-[11px] text-brass-light/80">
                <span>ชาวบ้านชนะ: {scoreboard.citizens}</span>
                <span aria-hidden="true">•</span>
                <span>Insider ชนะ: {scoreboard.insider}</span>
                {scoreboard.timeout > 0 && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span>หมดเวลา: {scoreboard.timeout}</span>
                  </>
                )}
              </div>

              <div className="flex flex-col desk:flex-row items-center justify-between gap-2.5">
                {isHost ? (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        finishTrainingAutoDisable();
                        playTactileSound("flip", soundEnabled);
                        onAction("return_lobby");
                      }}
                      className="w-full desk:flex-1 min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-4 py-2.5 flex items-center justify-center font-heading text-sm font-bold shadow-lg active:translate-y-0.5"
                    >
                      กลับโต๊ะ Lobby
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        finishTrainingAutoDisable();
                        playTactileSound("shuffle", soundEnabled);
                        onAction("start_round");
                      }}
                      className="w-full desk:flex-[1.4] min-h-[52px] rounded-xl bg-gradient-to-b from-[#E63946] to-[#B81D2B] border border-brass border-b-[5px] border-b-[#6E0E17] text-ivory px-5 py-2.5 flex items-center justify-center font-heading text-sm font-bold shadow-xl active:translate-y-0.5 disabled:opacity-65"
                    >
                      เล่นรอบถัดไป ({room.masterMode === "random" ? "สุ่ม Master" : "สลับ Master"})
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        finishTrainingAutoDisable();
                        if (onLeaveGame) onLeaveGame();
                        else {
                          onAction("leave_room");
                          router.push("/");
                        }
                      }}
                      className="w-full desk:flex-1 min-h-[50px] rounded-xl bg-gradient-to-b from-[#FAF6EE] to-[#EAE1D1] text-ink border border-ink/15 border-b-[5px] border-b-[#B88324] px-4 py-2.5 flex items-center justify-center font-heading text-sm font-bold shadow-lg active:translate-y-0.5"
                    >
                      ออกจากห้องกลับหน้าหลัก
                    </button>
                    <div className="w-full desk:flex-[1.4] min-h-[50px] rounded-xl bg-black/45 border border-dashed border-brass/35 text-brass-light px-4 py-2.5 flex items-center justify-center font-heading text-sm font-semibold">
                      รอ Host กดเริ่มรอบถัดไปหรือกลับ Lobby...
                    </div>
                  </>
                )}
              </div>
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
          <div className="w-full max-w-xs rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl flex flex-col gap-2">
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
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>เสียงเอฟเฟกต์</span>
              <span>{soundEnabled ? "🔊 ON" : "🔇 OFF"}</span>
            </button>
            {onToggleVoice && (
              <div className="w-full rounded-xl bg-white border border-ink/15 p-2.5 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={onToggleVoice}
                  className="w-full min-h-[36px] px-1.5 font-heading text-sm font-bold flex items-center justify-between"
                >
                  <span>เสียงพูดประกาศ (TTS)</span>
                  <span>{voiceEnabled ? "🗣️ ON" : "OFF"}</span>
                </button>
                <div className="flex items-center justify-between gap-2 px-1.5 pt-1 border-t border-ink/10 text-[11px]">
                  <span
                    className={
                      !voiceStatus.supported || !voiceStatus.available
                        ? "text-crimson font-semibold"
                        : "text-emeraldInk font-semibold truncate"
                    }
                  >
                    {!voiceStatus.supported
                      ? "เบราว์เซอร์ไม่รองรับ TTS"
                      : voiceStatus.available
                      ? `พบเสียงไทย: ${voiceStatus.voiceName}`
                      : "⚠️ ยังไม่พบเสียงภาษาไทย (th-TH)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudio();
                      const nextStatus = getThaiVoiceStatus();
                      setVoiceStatus(nextStatus);
                      speakThaiAnnouncement(
                        "ทดสอบเสียงพากษ์ภาษาไทย พร้อมเริ่มเกมครับ",
                        true
                      );
                      if (!nextStatus.available) {
                        showToast("⚠️ เครื่องนี้ยังไม่พบเสียงภาษาไทย (th-TH)");
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#230E12] text-brass-light font-heading text-[11px] font-bold shrink-0"
                  >
                    🔊 ทดสอบเสียง
                  </button>
                </div>
              </div>
            )}
            {onToggleHaptics && (
              <button
                type="button"
                onClick={onToggleHaptics}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
              >
                <span>สั่นเตือนเวลา</span>
                <span>{hapticsEnabled ? "📳 ON" : "OFF"}</span>
              </button>
            )}
            {onToggleTableAudio && (
              <button
                type="button"
                onClick={onToggleTableAudio}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
              >
                <span>โหมดเสียงวงโต๊ะ</span>
                <span>{tableAudioOnly ? "🎙️ เฉพาะ Host/Master" : "ทุกเครื่อง"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                onToggleTraining();
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>โหมดฝึกสอน</span>
              <span>{trainingEnabled ? "🎓 ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setShareModalOpen(true);
                playTactileSound("card", soundEnabled);
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>📤 QR เชิญเพื่อนเข้าวง</span>
              <span>→</span>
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
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between disabled:opacity-45"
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
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>📖 กติกาการเล่น</span>
              <span>→</span>
            </button>
            <button
              type="button"
              onClick={handleRequestExit}
              className="mt-1 w-full min-h-[44px] px-4 rounded-xl bg-crimson/10 border border-crimson/40 text-crimson font-heading text-sm font-bold"
            >
              ← {isHost && isVerdict ? "กลับโต๊ะ Lobby" : "ออกจากห้อง"}
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
           IN-GAME QR / INVITE MODAL
           ================================================================ */}
      {shareModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="แชร์ลิงก์และ QR Code ห้องเกม"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareModalOpen(false);
          }}
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-ivory text-ink border-2 border-brass shadow-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-ink/15 pb-2">
              <h3 className="font-heading text-base font-bold">
                📤 เชิญเพื่อนเข้าห้อง {room.code}
              </h3>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                aria-label="ปิดหน้าต่างแชร์"
                className="min-w-[40px] min-h-[40px] rounded-full bg-ink/10 font-bold"
              >
                ✕
              </button>
            </div>
            <div className="flex flex-col items-center gap-2 p-3 rounded-xl bg-white border border-brass/40">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR Code สำหรับเข้าห้อง ${room.code}`}
                  className="w-40 h-40 rounded-lg"
                />
              )}
              <span className="font-mono text-xs font-bold text-crimson">
                รหัสห้อง: {room.code}
              </span>
              <span className="text-[11px] text-ink-soft text-center">
                เพื่อนที่เข้ามาระหว่างเกมจะเข้าคิวรอรอบถัดไปให้อัตโนมัติ
              </span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-ink/20 bg-white font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(inviteUrl).catch(() => {});
                  }
                  setModalCopied(true);
                  setTimeout(() => setModalCopied(false), 1800);
                }}
                className="px-3 rounded-lg bg-[#230E12] text-brass-light font-heading text-xs font-bold shrink-0"
              >
                {modalCopied ? "✓ คัดลอกแล้ว" : "📋 คัดลอก"}
              </button>
            </div>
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
              ระบบจะนำชื่อคุณออกจากโต๊ะและปรับสมดุลเกมให้เพื่อนเล่นต่อได้อัตโนมัติ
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
                  if (onLeaveGame) onLeaveGame();
                  else {
                    onAction("leave_room");
                    router.push("/");
                  }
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
                  PHASE I COMPLETE • หยุดเวลาชั่วคราว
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
              เลือกชื่อผู้เล่นที่ทายคำลับถูกเพื่อเข้าสู่ช่วงเจรจาจับผิด (Phase II)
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

      {celebrationSplash && (
        <div
          key={celebrationSplash.key}
          role="status"
          aria-live="polite"
          data-testid="celebration-splash"
          onClick={() => setCelebrationSplash(null)}
          style={
            {
              "--flash-color":
                celebrationSplash.kind === "word_found" ||
                celebrationSplash.kind === "citizens_win"
                  ? "rgba(52, 211, 153, 0.85)"
                  : "rgba(230, 57, 70, 0.9)",
            } as CSSProperties
          }
          className={`fixed inset-0 z-[95] flex items-center justify-center p-5 backdrop-blur-md cursor-pointer animate-edge-flash ${
            celebrationSplash.kind === "word_found" ||
            celebrationSplash.kind === "citizens_win"
              ? "bg-emerald-950/90"
              : "bg-[#2C080D]/92"
          }`}
        >
          {/* Decorative Burst Pulse Ring */}
          <div
            aria-hidden="true"
            className={`w-64 h-64 rounded-full border-4 pointer-events-none absolute animate-burst-ring ${
              celebrationSplash.kind === "word_found" ||
              celebrationSplash.kind === "citizens_win"
                ? "border-emerald-300/60"
                : "border-crimson/60"
            }`}
          />

          <div
            className={`relative w-full max-w-sm rounded-2xl border-2 border-b-[6px] p-6 text-center shadow-[0_28px_64px_rgba(0,0,0,0.85)] flex flex-col items-center gap-3 ${
              celebrationSplash.kind === "verdict_missed" ||
              celebrationSplash.kind === "verdict_tie"
                ? "animate-celebration-shake bg-gradient-to-b from-[#FAF6EE] to-[#EAE0CE] text-ink border-crimson border-b-[#7C141F]"
                : celebrationSplash.kind === "insider_wins"
                ? "animate-celebration-pop bg-gradient-to-br from-[#A61926] via-[#6D1018] to-[#26070B] text-ivory border-brass border-b-[#8A641E]"
                : "animate-celebration-pop bg-gradient-to-b from-[#FAF6EE] to-[#EAE0CE] text-ink border-brass border-b-[#8A641E]"
            }`}
          >
            {celebrationSplash.kind === "word_found" && (
              <>
                <span className="px-3 py-0.5 border-2 border-emeraldInk text-emeraldInk font-heading text-xs font-bold tracking-wide -rotate-1 bg-emeraldInk/[0.06]">
                  ทายคำลับถูกแล้ว!
                </span>
                <div className="font-heading text-3xl sm:text-4xl font-bold text-ink tracking-tight py-1">
                  {secret?.word ?? "กำลังเฉลยคำ..."}
                </div>
                <p className="font-heading text-sm text-ink-soft font-semibold border-t border-ink/15 pt-2 w-full">
                  ผู้ทายถูก: <strong className="text-ink">{guesser?.name ?? "—"}</strong> • เริ่มจับเวลาเจรจา
                </p>
              </>
            )}

            {celebrationSplash.kind === "verdict_missed" && (
              <>
                <span className="px-3 py-0.5 border-2 border-crimson text-crimson font-heading text-xs font-bold tracking-wide -rotate-1 bg-crimson/[0.06]">
                  ทายผิดตัว!
                </span>
                <h2 className="font-heading text-2xl sm:text-3xl font-bold text-ink leading-tight">
                  {room.sealedVerdict?.accusedName ?? "—"} ไม่ใช่ Insider!
                </h2>
                <p className="font-heading text-sm sm:text-base text-crimson font-bold border-t border-ink/15 pt-2 w-full">
                  ฝ่าย INSIDER ชนะรอบนี้แล้ว!
                </p>
              </>
            )}

            {celebrationSplash.kind === "verdict_tie" && (
              <>
                <span className="px-3 py-0.5 border-2 border-crimson text-crimson font-heading text-xs font-bold tracking-wide -rotate-1 bg-crimson/[0.06]">
                  คะแนนเสมอกัน • ทายผิด!
                </span>
                <h2 className="font-heading text-2xl sm:text-3xl font-bold text-ink leading-tight">
                  จับตัวไม่เด็ดขาด!
                </h2>
                <p className="font-heading text-sm sm:text-base text-crimson font-bold border-t border-ink/15 pt-2 w-full">
                  ฝ่าย INSIDER ชนะรอบนี้แล้ว!
                </p>
              </>
            )}

            {celebrationSplash.kind === "citizens_win" && (
              <>
                <span className="px-3 py-0.5 border-2 border-emeraldInk text-emeraldInk font-heading text-xs font-bold tracking-wide -rotate-1 bg-emeraldInk/[0.06]">
                  จับตัว INSIDER สำเร็จ!
                </span>
                <div className="font-heading text-3xl sm:text-4xl font-bold text-ink tracking-tight py-1">
                  {insiderPlayerRevealed?.name ?? verdictAccusedName ?? "—"}
                </div>
                <p className="font-heading text-sm text-emeraldInk font-bold border-t border-ink/15 pt-2 w-full">
                  คือ INSIDER ตัวจริง — ชาวบ้าน & Master ชนะ!
                </p>
              </>
            )}

            {celebrationSplash.kind === "insider_wins" && (
              <>
                <span className="font-mono text-[11px] tracking-[0.22em] text-brass-light uppercase">
                  INSIDER ตัวจริงคือ
                </span>
                <div className="font-heading text-3xl sm:text-4xl font-bold text-ivory tracking-tight py-1">
                  {insiderPlayerRevealed?.name ?? "—"}
                </div>
                <p className="font-heading text-sm text-ivory/85 font-semibold border-t border-ivory/20 pt-2 w-full">
                  ฝ่าย INSIDER ชนะรอบนี้!
                </p>
              </>
            )}

            <span className="font-mono text-[10px] opacity-55">
              แตะเพื่อปิด
            </span>
          </div>
        </div>
      )}

      {phaseStinger && !celebrationSplash && (
        <div
          key={phaseStinger.key}
          aria-hidden="true"
          className="fixed inset-0 z-[72] flex items-center justify-center pointer-events-none px-6"
        >
          <div
            className={`phase-stinger-stamp px-7 py-4 border-2 text-center shadow-2xl ${
              phaseStinger.tone === "crimson"
                ? "bg-[#2A070B]/95 border-crimson text-ivory"
                : "bg-[#22120B]/95 border-brass text-brass-light"
            }`}
          >
            <div className="font-mono text-[10px] tracking-[0.22em] uppercase opacity-80">
              {phaseStinger.kicker}
            </div>
            <div className="font-heading text-3xl sm:text-4xl font-bold tracking-tight mt-0.5">
              {phaseStinger.title}
            </div>
          </div>
        </div>
      )}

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
