"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { DECK_LABELS } from "@/data/words";
import { EyeKeyholeIcon, SandHourglassIcon } from "@/components/InsiderIcons";
import { LandscapeGuard } from "@/components/LandscapeGuard";
import { RulesModal } from "@/components/RulesModal";
import { SoftSpotlight, type SpotlightStep } from "@/components/SoftSpotlight";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  groupVotesByTarget,
  validateKickTarget,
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
import type { PublicRoomState, SecretRevealResponse } from "@/lib/types";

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

const PHASE_STEPS = ["บทบาท", "ถาม", "จับผิด", "โหวต", "เฉลย"] as const;

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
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
  timerAlertPulse = false,
  error,
  onToggleSound,
  onToggleVoice,
  onToggleHaptics,
  onToggleTableAudio,
  onToggleTraining,
  onDisableTraining,
  onSetPickingGuesser,
  onAction,
  onLeaveGame,
}: GameplayTabletopProps) {
  const router = useRouter();

  // Peek & Card State
  const [holdingPeek, setHoldingPeek] = useState(false);
  const [tapPeekMode, setTapPeekMode] = useState(false);
  const [hasPeekedRole, setHasPeekedRole] = useState(false);
  const [verdictTab, setVerdictTab] = useState<"summary" | "votes">("summary");
  const [insiderSkipAlert, setInsiderSkipAlert] = useState(false);
  const [voteTargetId, setVoteTargetId] = useState<string | null>(null);

  // Modals & Feedback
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
  const [dismissedCoachKeys, setDismissedCoachKeys] = useState<
    Record<string, boolean>
  >({});

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapPeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekHoldStartedAtRef = useRef<number | null>(null);
  const wasTapOpenOnDownRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const prevStatusRef = useRef<string>(room.status);
  const prevWordVersionRef = useRef<number>(room.wordVersion ?? 1);

  const isRoleReveal = room.status === "roleReveal";
  const isPhase1 = room.status === "phase1";
  const isPhase2 = room.status === "phase2";
  const isVote = room.status === "vote";
  const isVerdictSealed = room.status === "verdictSealed";
  const isVerdictChecked = room.status === "verdictChecked";
  const isVerdict = room.status === "verdict" || room.status === "timeout";

  const isWordSynced =
    Boolean(secret) && (secret?.wordVersion ?? 1) >= (room.wordVersion ?? 1);
  const role = isMaster ? "master" : isWordSynced ? secret?.role ?? "commoner" : "commoner";
  const isRoleLoading = !secret || !isWordSynced;
  const isCardOpen = (holdingPeek || tapPeekMode) && !isRoleLoading;
  const canRevealWord =
    isMaster || (isWordSynced && (secret?.role === "insider" || !isRoleReveal && !isPhase1));

  const caseStr = String(room.caseNumber).padStart(3, "0");
  const deckMeta = DECK_LABELS[room.deck];
  const isPhase1Paused = isPhase1 && room.phase1PausedAt != null;
  const isPhase2Paused = isPhase2 && room.phase2PausedAt != null;
  const isPhase2Expired = isPhase2 && remainingSec <= 0;
  const isVoteExpired = isVote && remainingSec <= 0;
  const isCritical =
    (isPhase1 && remainingSec <= 30) ||
    (isPhase2 && remainingSec <= 30) ||
    (isVote && remainingSec <= 15);
  const isTimerPaused =
    (!isPhase1 && !isPhase2 && !isVote) ||
    isPhase1Paused ||
    isPhase2Paused ||
    remainingSec <= 0;

  const phase1Total = Math.max(1, room.phase1DurationSec || 300);
  const phase2Total = Math.max(1, room.phase2DurationSec || 180);
  const voteTotal = Math.max(1, room.voteDurationSec ?? 60);
  const hourglassProgress = isPhase1
    ? remainingSec / phase1Total
    : isPhase2
    ? remainingSec / phase2Total
    : isVote
    ? remainingSec / voteTotal
    : 0.5;

  const phaseStepIndex = isRoleReveal
    ? 0
    : isPhase1
    ? 1
    : isPhase2
    ? 2
    : isVote
    ? 3
    : 4;

  const isParanoiaMood =
    isPhase2 ||
    isVote ||
    isVerdictSealed ||
    isVerdictChecked ||
    (isVerdict && room.verdict?.winners === "insider");
  const isCitizensMood = isVerdict && room.verdict?.winners === "citizens";

  const roleReadyIds = room.roleReadyIds ?? [];
  const isSelfRoleReady = roleReadyIds.includes(currentPlayerId);
  const unreadyPlayers = room.players.filter((p) => !roleReadyIds.includes(p.id));

  const readyToVoteIds = room.readyToVoteIds ?? [];
  const isSelfReadyVote = readyToVoteIds.includes(currentPlayerId);
  const nonMasterHumans = room.players.filter(
    (p) => !p.isBot && p.id !== room.masterId
  );

  const hasSelfVoted = room.voteSubmittedIds.includes(currentPlayerId);
  const pendingVoters = room.players.filter(
    (p) => !room.voteSubmittedIds.includes(p.id)
  );
  const voteCandidates = room.players.filter(
    (p) => p.id !== currentPlayerId && p.id !== room.masterId
  );
  const selectedVoteTarget =
    voteCandidates.find((p) => p.id === voteTargetId) ?? null;

  const guesser = room.players.find((p) => p.id === room.guesserId) ?? null;
  const masterPlayer = room.players.find((p) => p.id === room.masterId) ?? null;
  const pingedPlayer =
    room.pingedPlayerId && nowMs < room.pingExpiresAt
      ? room.players.find((p) => p.id === room.pingedPlayerId) ?? null
      : null;

  const revealedWord = isWordSynced && secret?.word
    ? secret.word
    : room.verdict?.word ?? room.sealedVerdict?.word ?? "...";
  const revealedCategory = isWordSynced && secret?.category
    ? secret.category
    : room.verdict?.category ?? room.sealedVerdict?.category ?? "";

  const sealedMaxVotes = room.sealedVerdict?.maxVotes ?? 0;
  const groupedSealedVotes = room.sealedVerdict
    ? groupVotesByTarget(room.sealedVerdict.voteBreakdown)
    : [];
  const groupedVerdictVotes = room.verdict?.voteBreakdown
    ? groupVotesByTarget(room.verdict.voteBreakdown)
    : [];
  const insiderIdRevealed = room.verdict
    ? Object.entries(room.verdict.rolesByPlayerId).find(
        ([, r]) => r === "insider"
      )?.[0] ?? null
    : null;
  const insiderPlayerRevealed = insiderIdRevealed
    ? room.players.find((p) => p.id === insiderIdRevealed) ?? null
    : null;
  const verdictAccusedName =
    room.verdict?.accusedName ??
    room.players.find((p) => p.id === room.verdict?.accusedId)?.name ??
    null;
  const verdictTiedNames = room.verdict?.tiedNames ?? [];

  const activeKickVote =
    room.kickVote && nowMs < room.kickVote.expiresAt ? room.kickVote : null;
  const kickEligibleVoters = activeKickVote
    ? getEligibleKickVoterIds(room.players, activeKickVote.targetId)
    : [];
  const kickMajority = activeKickVote
    ? getKickMajorityCount(kickEligibleVoters.length)
    : 1;
  const kickRemainingSec = activeKickVote
    ? Math.max(0, Math.ceil((activeKickVote.expiresAt - nowMs) / 1000))
    : 0;
  const canVoteKick = Boolean(
    activeKickVote &&
      kickEligibleVoters.includes(currentPlayerId) &&
      !activeKickVote.yesIds.includes(currentPlayerId) &&
      !activeKickVote.noIds.includes(currentPlayerId)
  );

  const scoreboard = room.scoreboard ?? { citizens: 0, insider: 0, timeout: 0 };
  const effectiveTableSound = soundEnabled && (!tableAudioOnly || isHost || isMaster);

  function showToast(text: string, ms = 2200) {
    setToastText(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastText(null), ms);
  }

  function triggerCelebration(
    kind:
      | "word_found"
      | "verdict_missed"
      | "verdict_tie"
      | "citizens_win"
      | "insider_wins",
    ms = 2400
  ) {
    setCelebrationSplash({ kind, key: Date.now() });
    if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
    celebrationTimerRef.current = setTimeout(() => setCelebrationSplash(null), ms);
  }

  useEffect(() => {
    setVoiceStatus(getThaiVoiceStatus());
    return subscribeThaiVoices(() => setVoiceStatus(getThaiVoiceStatus()));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setInviteUrl(`${window.location.origin}/room/${room.code}`);
  }, [room.code]);

  useEffect(() => {
    if (!shareModalOpen || !inviteUrl) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#1C1917", light: "#F5F0E6" },
    })
      .then((d) => {
        if (active) setQrDataUrl(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shareModalOpen, inviteUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (rulesOpen) setRulesOpen(false);
      else if (shareModalOpen) setShareModalOpen(false);
      else if (confirmExitOpen) setConfirmExitOpen(false);
      else if (pickingKickTarget) setPickingKickTarget(false);
      else if (menuOpen) setMenuOpen(false);
      else if (celebrationSplash) setCelebrationSplash(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rulesOpen, shareModalOpen, confirmExitOpen, pickingKickTarget, menuOpen, celebrationSplash]);

  // Reset peek state & alert Insider when wordVersion changes (Master skipped word)
  useEffect(() => {
    const curVer = room.wordVersion ?? 1;
    if (curVer > prevWordVersionRef.current) {
      prevWordVersionRef.current = curVer;
      setHasPeekedRole(false);
      setHoldingPeek(false);
      setTapPeekMode(false);
      if (secret?.role === "insider") {
        setInsiderSkipAlert(true);
        vibrate([80, 40, 80], hapticsEnabled);
      }
    }
  }, [room.wordVersion, secret?.role, hapticsEnabled]);

  // Celebration splashes & Thai TTS cues on phase transitions
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = room.status;
    if (prev === room.status) return;

    setHoldingPeek(false);
    setTapPeekMode(false);
    if (room.status === "roleReveal") {
      setHasPeekedRole(false);
      setInsiderSkipAlert(false);
      setVoteTargetId(null);
      setVerdictTab("summary");
      setCelebrationSplash(null);
    }

    if (room.status === "phase2" && prev === "phase1") {
      triggerCelebration("word_found", 2200);
      playTactileSound("fanfare", effectiveTableSound);
      vibrate([60, 40, 100], hapticsEnabled);
      speakThaiAnnouncement(
        "ทายคำลับถูกต้องแล้ว! เริ่มช่วงจับพิรุธครับ",
        voiceEnabled && effectiveTableSound
      );
    } else if (room.status === "verdictChecked") {
      const isTie = Boolean(room.sealedVerdict?.isTie);
      triggerCelebration(isTie ? "verdict_tie" : "verdict_missed", 2500);
      playTactileSound("error", effectiveTableSound);
      vibrate([90, 50, 120], hapticsEnabled);
      speakThaiAnnouncement(
        isTie
          ? "คะแนนโหวตเสมอกัน! ฝ่ายอินไซเดอร์ชนะแล้วครับ"
          : "ทายผิดตัว! ฝ่ายอินไซเดอร์ชนะแล้วครับ",
        voiceEnabled && effectiveTableSound
      );
    } else if (room.status === "verdict" && room.verdict) {
      const citizensWon = room.verdict.winners === "citizens";
      triggerCelebration(citizensWon ? "citizens_win" : "insider_wins", 2600);
      playTactileSound(citizensWon ? "fanfare" : "error", effectiveTableSound);
      vibrate([80, 45, 80, 45, 140], hapticsEnabled);
      speakThaiAnnouncement(
        citizensWon
          ? "จับตัวอินไซเดอร์ได้สำเร็จ! ฝ่ายชาวบ้านชนะ!"
          : "เฉลยอินไซเดอร์ตัวจริงเรียบร้อยแล้วครับ",
        voiceEnabled && effectiveTableSound
      );
    }
  }, [
    room.status,
    room.sealedVerdict?.isTie,
    room.verdict,
    effectiveTableSound,
    voiceEnabled,
    hapticsEnabled,
  ]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        setHoldingPeek(false);
        setTapPeekMode(false);
        if (tapPeekTimerRef.current) {
          clearTimeout(tapPeekTimerRef.current);
          tapPeekTimerRef.current = null;
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (tapPeekTimerRef.current) clearTimeout(tapPeekTimerRef.current);
      if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
    };
  }, []);

  function clearTapPeekTimer() {
    if (tapPeekTimerRef.current) {
      clearTimeout(tapPeekTimerRef.current);
      tapPeekTimerRef.current = null;
    }
  }

  function startHoldPeek() {
    if (isRoleLoading) {
      showToast("กำลังโหลดบทบาทของคุณ กรุณารอสักครู่...");
      return;
    }
    peekHoldStartedAtRef.current = Date.now();
    wasTapOpenOnDownRef.current = tapPeekMode;
    suppressNextClickRef.current = false;
    unlockAudio();
    if (!tapPeekMode) {
      playTactileSound("peek", soundEnabled);
      vibrate(12, hapticsEnabled);
    }
    setHoldingPeek(true);
    setHasPeekedRole(true);
    setInsiderSkipAlert(false);
  }

  function endHoldPeek() {
    const startedAt = peekHoldStartedAtRef.current;
    peekHoldStartedAtRef.current = null;
    setHoldingPeek(false);
    // If the user genuinely held (>= 250ms), hide immediately on release
    // and ignore the trailing synthetic `click` event so it won't stick open.
    if (startedAt !== null && Date.now() - startedAt >= 250) {
      suppressNextClickRef.current = true;
      clearTapPeekTimer();
      setTapPeekMode(false);
    }
  }

  function cancelHoldPeek() {
    peekHoldStartedAtRef.current = null;
    setHoldingPeek(false);
  }

  function triggerTapPeek() {
    if (isRoleLoading) {
      showToast("กำลังโหลดบทบาทของคุณ กรุณารอสักครู่...");
      return;
    }
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    // If card was already open via Tap-to-Peek, clicking again closes it immediately.
    if (wasTapOpenOnDownRef.current || tapPeekMode) {
      wasTapOpenOnDownRef.current = false;
      clearTapPeekTimer();
      setTapPeekMode(false);
      setHoldingPeek(false);
      return;
    }
    unlockAudio();
    playTactileSound("peek", soundEnabled);
    vibrate(12, hapticsEnabled);
    setTapPeekMode(true);
    setHasPeekedRole(true);
    setInsiderSkipAlert(false);
    clearTapPeekTimer();
    tapPeekTimerRef.current = setTimeout(() => setTapPeekMode(false), 3_000);
  }

  function handleConfirmRoleReady() {
    if (!hasPeekedRole && !isSelfRoleReady) {
      showToast("กรุณากดค้างเพื่อดูบทบาทก่อนกดพร้อมครับ");
      playTactileSound("error", soundEnabled);
      return;
    }
    playTactileSound("stamp", soundEnabled);
    vibrate(15, hapticsEnabled);
    onAction("confirm_role_ready");
  }

  function copyInviteFromModal() {
    const url = inviteUrl || `${window.location.origin}/room/${room.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setModalCopied(true);
    playTactileSound("stamp", soundEnabled);
    setTimeout(() => setModalCopied(false), 1800);
  }

  function renderGroupedVotes(
    groups: ReturnType<typeof groupVotesByTarget>,
    opts: {
      topName: string | null;
      tiedNames: string[];
      isTie: boolean;
      revealInsider: boolean;
      insiderName?: string | null;
    }
  ) {
    return (
      <div className="flex flex-col gap-1.5">
        {groups.map((g) => {
          const isTop = opts.isTie
            ? opts.tiedNames.includes(g.targetName)
            : opts.topName === g.targetName;
          const isInsider =
            opts.revealInsider && opts.insiderName === g.targetName;
          return (
            <div
              key={g.targetName}
              className={`px-2.5 py-1.5 border text-xs flex items-start justify-between gap-2 ${
                isInsider
                  ? "border-crimson bg-crimson/10 text-ink"
                  : isTop
                  ? "border-ink/40 bg-black/5 text-ink"
                  : "border-ink/15 bg-white/50 text-ink"
              }`}
            >
              <div className="min-w-0">
                <strong className="font-heading">
                  {g.targetName} ({g.count} เสียง)
                  {isInsider ? " • INSIDER" : ""}
                </strong>
                <div className="text-[11px] text-ink-soft">
                  ← {g.voters.map((v) => v.voterName).join(", ")}
                </div>
              </div>
              {opts.revealInsider && (
                <span
                  className={`font-mono text-[10px] font-bold shrink-0 ${
                    isInsider ? "text-crimson" : "text-ink-soft"
                  }`}
                >
                  {isInsider ? "ตัวจริง" : "ไม่ใช่ Insider"}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  const topTitleNode = isRoleReveal ? (
    <>
      <b>CASE {caseStr}</b> • บทบาทลับ
    </>
  ) : isPhase1 ? (
    <>
      <b>PHASE 1</b> • {isMaster ? "MASTER" : role === "insider" ? "INSIDER" : "สืบคำลับ"}
    </>
  ) : isPhase2 ? (
    <>
      <b>PHASE 2</b> • จับพิรุธ
    </>
  ) : isVote ? (
    <>
      <b>VOTE</b> • {formatMMSS(remainingSec)}
    </>
  ) : isVerdictSealed ? (
    <>
      <b>VERDICT</b> • 1/3
    </>
  ) : isVerdictChecked ? (
    <>
      <b>VERDICT</b> • {room.sealedVerdict?.isTie ? "เสมอ" : "2/3"}
    </>
  ) : (
    <>
      <b>VERDICT</b> • {room.status === "timeout" ? "TIMEOUT" : "3/3"}
    </>
  );

  // Soft Spotlight (non-blocking) for first-time players
  const spotlightStep: SpotlightStep | null =
    trainingEnabled && isRoleReveal && !hasPeekedRole && !dismissedCoachKeys["role:peek"]
      ? {
          key: "role:peek",
          selector: '[data-coach-target="role-card"]',
          badge: "ฝึกสอน",
          title: "กดค้างเพื่อเปิดดูบทบาท",
          desc: "ปล่อยนิ้วแล้วไพ่จะปิดทันที กันเพื่อนข้างๆ แอบส่อง",
          hasNext: false,
        }
      : trainingEnabled && isVerdict && !dismissedCoachKeys["verdict:card"]
      ? {
          key: "verdict:card",
          selector: '[data-coach-target="verdict-card"]',
          badge: "สรุปผล",
          title: "ดูผลตัดสินและคะแนนโหวต",
          desc: "สลับแท็บเพื่อเช็กว่าใครโหวตใครในตานี้",
          hasNext: false,
        }
      : null;

  return (
    <div className="ib-root ib-root--locked">
      <div
        className={`ib-canvas ${
          isCitizensMood ? "mood-citizens" : isParanoiaMood ? "mood-paranoia" : ""
        } ${timerAlertPulse ? "ring-4 ring-inset ring-crimson animate-pulse" : ""}`}
      >
        {/* Subtle Giant Hourglass Watermark — Authentic Insider Black Motif */}
        <div className="ib-bg-hourglass" aria-hidden="true">
          <svg width="290" height="420" viewBox="0 0 200 300" fill="none">
            <line x1="25" y1="20" x2="175" y2="20" stroke="#F5F0E6" strokeWidth="4" />
            <line x1="25" y1="280" x2="175" y2="280" stroke="#F5F0E6" strokeWidth="4" />
            <path d="M40 20 L160 20 L106 146 L94 146 Z" stroke="#F5F0E6" strokeWidth="3" />
            <path d="M40 280 L160 280 L106 154 L94 154 Z" stroke="#F5F0E6" strokeWidth="3" />
            <path d="M62 72 L138 72 L102 142 L98 142 Z" fill="#D93829" />
            <path d="M54 276 L146 276 L100 226 Z" fill="#D93829" />
          </svg>
        </div>

        <div className="ib-inner">
          {/* Minimal Insider Black Header */}
          <header className="ib-topbar">
            <button
              type="button"
              onClick={() => setConfirmExitOpen(true)}
              aria-label="ออกจากห้อง"
              className="ib-nav-btn"
            >
              ←
            </button>
            <span className="ib-top-title">{topTitleNode}</span>
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setMenuOpen(true);
              }}
              aria-label="เปิดเมนูและตั้งค่า"
              className="ib-nav-btn"
            >
              ⚙
            </button>
          </header>

          {/* Diamond-dot Phase Track */}
          <nav className="ib-phase-track" aria-label="ลำดับช่วงเกม">
            {PHASE_STEPS.map((label, i) => (
              <div key={label} className="inline-flex items-center gap-1.5">
                <span
                  className={`ib-pt-step ${
                    i === phaseStepIndex ? "active" : i < phaseStepIndex ? "past" : ""
                  }`}
                >
                  <span className="ib-pt-diamond" />
                  <span>{label}</span>
                </span>
                {i < PHASE_STEPS.length - 1 && <span className="ib-pt-bar" />}
              </div>
            ))}
          </nav>

          {/* Error / System / Skip Banners */}
          {error && (
            <div
              role="alert"
              className="px-3 py-1.5 bg-crimson/25 border border-crimson text-red-200 text-xs font-semibold text-center shrink-0"
            >
              {error}
            </div>
          )}

          {insiderSkipAlert && role === "insider" && (
            <div
              role="alert"
              className="px-3 py-2 bg-[#3A1916] border-2 border-crimson text-ivory text-xs font-heading font-bold text-center shrink-0"
            >
              ⚠ Master เปลี่ยนคำลับใหม่แล้ว! แตะเปิดดูไพ่อีกครั้ง
            </div>
          )}

          {activeKickVote && (
            <div
              role="dialog"
              aria-label="โหวตเตะผู้เล่น"
              className="px-3 py-2 bg-[#3A1916] border border-crimson text-ivory text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shrink-0"
            >
              <span>
                {activeKickVote.initiatedByName} เสนอโหวตเตะ{" "}
                {activeKickVote.targetName} ({activeKickVote.yesIds.length}/
                {kickMajority} เสียง • {kickRemainingSec}s)
              </span>
              {canVoteKick && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("cast_kick_vote", { approve: true })}
                    className="px-2.5 py-1 bg-crimson text-white font-bold"
                  >
                    เห็นด้วย
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("cast_kick_vote", { approve: false })}
                    className="px-2.5 py-1 border border-ivory/30 text-ivory font-bold"
                  >
                    ไม่เห็นด้วย
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW 0: ROLE REVEAL ==================== */}
          {isRoleReveal && (
            <>
              <main className="ib-split">
                <aside className="ib-wide-only ib-wide-poster">
                  <div className="ib-wide-kicker">STEP 01 // SECRET DEAL</div>
                  <h2 className="ib-wide-title">
                    HOLD TO
                    <br />
                    <span>REVEAL</span>
                  </h2>
                  <p className="text-xs text-ivory/65 leading-relaxed">
                    • <strong className="text-white">MASTER:</strong> รู้คำลับ ตอบได้แค่ ใช่/ไม่ใช่/ไม่รู้
                    <br />• <strong className="text-crimson-bright">INSIDER:</strong> รู้คำลับ แฝงตัวเนียนพาเพื่อนทายถูก
                    <br />• <strong className="text-white">COMMONER:</strong> ถามหาคำลับและจับตัวเนียน
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span className="ib-meta-pill red">
                      พร้อมแล้ว {roleReadyIds.length}/{room.players.length}
                    </span>
                    <span className="ib-meta-pill">{deckMeta.name}</span>
                  </div>
                </aside>

                <div className="flex flex-col gap-3 flex-1 justify-center items-center w-full">
                  <div>
                    <h2 className="ib-cue-h2">
                      {isCardOpen ? "จำคำลับนี้ไว้!" : "กดค้างเพื่อแอบดู"}
                    </h2>
                    <p className="ib-cue-sub">
                      ปล่อยนิ้วปุ๊บปิดทันที กันเพื่อนข้างๆ ส่อง
                    </p>
                  </div>

                  <button
                    type="button"
                    data-coach-target="role-card"
                    data-hold-peek="true"
                    className={`ib-role-card max-w-md ${isCardOpen ? "open" : ""}`}
                    onPointerDown={startHoldPeek}
                    onPointerUp={endHoldPeek}
                    onPointerCancel={cancelHoldPeek}
                    onPointerLeave={endHoldPeek}
                    onClick={triggerTapPeek}
                    aria-label={
                      isRoleLoading
                        ? "กำลังโหลดบทบาทของคุณ"
                        : isCardOpen
                        ? "ไพ่บทบาทเปิดอยู่"
                        : "กดค้างเพื่อเปิดดูบทบาท"
                    }
                  >
                    {isCardOpen ? (
                      <>
                        <span className="ib-stamp mb-3 text-sm">
                          {role === "master"
                            ? "MASTER • ผู้ตั้งโจทย์"
                            : role === "insider"
                            ? "INSIDER • ตัวเนียน"
                            : "COMMONER • ชาวบ้าน"}
                        </span>
                        {role === "master" || role === "insider" ? (
                          <>
                            <div className="font-heading text-4xl font-extrabold leading-tight">
                              {revealedWord}
                            </div>
                            <div className="ib-card-divider" />
                            <div className="text-xs text-ink-soft">
                              {revealedCategory
                                ? `หมวด: ${revealedCategory}`
                                : role === "insider"
                                ? "เนียนพาเพื่อนทายถูก แต่อย่าให้จับได้!"
                                : "ตอบคำถามสดในวงจนกว่าจะมีคนทายถูก"}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-heading text-2xl font-extrabold">
                              ไม่รู้คำลับ
                            </div>
                            <div className="ib-card-divider" />
                            <div className="text-xs text-ink-soft">
                              ช่วยกันถามหาคำลับและจับสังเกตตัวเนียนในวง
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <EyeKeyholeIcon
                          width={96}
                          className="mb-2"
                          outerColor="#F5F0E6"
                          strokeColor="#1C1917"
                          accentColor="#1C1917"
                          pupilColor="#F5F0E6"
                        />
                        <div className="mono text-xs tracking-[0.22em] text-ivory/90 font-bold">
                          {isRoleLoading ? "LOADING..." : "SECRET CARD"}
                        </div>
                        <div className="font-heading text-xl font-extrabold mt-1 text-ivory">
                          บทบาทของคุณ
                        </div>
                        <div className="text-xs text-ivory/85 mt-1">
                          {isRoleLoading
                            ? "กำลังรับข้อมูลลับจากเซิร์ฟเวอร์"
                            : "แตะหรือกดค้างเพื่อเปิดไพ่"}
                        </div>
                      </>
                    )}
                  </button>

                  {unreadyPlayers.length > 0 && (
                    <p className="text-xs font-body text-ivory/80 text-center">
                      ยังไม่พร้อม: {unreadyPlayers.map((p) => p.name).join(", ")}
                    </p>
                  )}
                </div>
              </main>

              <footer className="ib-dock">
                {isMaster && !room.skipUsed && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("skip_word")}
                    className="ib-nav-btn w-full h-11"
                  >
                    เปลี่ยนคำลับ (ใช้ได้ 1 ครั้งก่อนเริ่มถาม)
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction || isSelfRoleReady}
                  onClick={handleConfirmRoleReady}
                  className="ib-primary-btn ib-primary-btn--bone"
                >
                  {isSelfRoleReady ? "พร้อมแล้ว • รอเพื่อน..." : "จำได้แล้ว • พร้อม!"}
                </button>
              </footer>
            </>
          )}

          {/* ==================== VIEW 1: PHASE 1 — LIVE QUESTIONING ==================== */}
          {isPhase1 && (
            <>
              <div>
                <h2 className="ib-cue-h2">
                  {isMaster ? "ตอบคำถามสดในวง" : role === "insider" ? "เนียนพาไปคำลับ!" : "ถามหาคำ • จับพิรุธ!"}
                </h2>
                <p className="ib-cue-sub">
                  {isMaster
                    ? "มีคนทายถูกเมื่อไหร่ กดปุ่มด้านล่างทันที"
                    : pingedPlayer
                    ? `✋ ${pingedPlayer.name} ขอยกมือถาม!`
                    : `Master: ${masterPlayer?.name ?? "—"}`}
                </p>
              </div>

              <main className="ib-split">
                <div className="flex flex-col items-center gap-2">
                  <SandHourglassIcon
                    width={108}
                    progress={hourglassProgress}
                    urgent={isCritical}
                    paused={isTimerPaused}
                  />
                  <div className="ib-timer-num">{formatMMSS(remainingSec)}</div>
                  {isPhase1Paused && (
                    <span className="font-mono text-[10px] tracking-[0.2em] text-crimson-bright">
                      PAUSED • เลือกผู้ทายถูก
                    </span>
                  )}
                </div>

                {isMaster || role === "insider" ? (
                  <button
                    type="button"
                    data-hold-peek="true"
                    onPointerDown={startHoldPeek}
                    onPointerUp={endHoldPeek}
                    onPointerCancel={cancelHoldPeek}
                    onPointerLeave={endHoldPeek}
                    onClick={triggerTapPeek}
                    aria-label={
                      isCardOpen
                        ? "คำลับเปิดอยู่"
                        : "กดค้างหรือแตะเพื่อแอบดูคำลับ"
                    }
                    className={`w-full max-w-md mx-auto p-6 text-center cursor-pointer select-none transition ${
                      isCardOpen ? "ib-card" : "ib-card-dark"
                    }`}
                  >
                    {isCardOpen ? (
                      <>
                        <div className="ib-card-kicker">THEME CARD • คำลับ</div>
                        <div className="ib-card-divider" />
                        <div className="font-heading text-4xl font-extrabold leading-tight text-ink">
                          {revealedWord}
                        </div>
                        {revealedCategory && (
                          <div className="text-xs text-ink-soft mt-2">
                            หมวด: {revealedCategory}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <EyeKeyholeIcon
                          width={68}
                          className="mx-auto mb-2"
                          outerColor="#1C1917"
                          strokeColor="#1C1917"
                          accentColor="#D93829"
                          pupilColor="#F5F0E6"
                        />
                        <div className="ib-card-kicker">SECRET CARD</div>
                        <div className="font-heading text-2xl font-extrabold mt-1 text-ink">
                          ???
                        </div>
                        <div className="text-xs text-ink-soft mt-1">
                          กดค้างเพื่อแอบดู (แตะสั้น 3 วิ)
                        </div>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    data-coach-target="commoner-card"
                    onClick={() => {
                      playTactileSound("error", soundEnabled);
                      showToast("การ์ดคำลับถูกล็อกสำหรับชาวบ้าน");
                    }}
                    aria-label="การ์ดคำลับถูกล็อกสำหรับชาวบ้าน"
                    className="op-paper p-6 text-center w-full max-w-md mx-auto cursor-pointer"
                  >
                    <EyeKeyholeIcon
                      width={68}
                      className="mx-auto mb-2"
                      outerColor="#1C1917"
                      strokeColor="#1C1917"
                      accentColor="#D93829"
                      pupilColor="#F5F0E6"
                    />
                    <div className="ib-card-kicker">SECRET CARD</div>
                    <div className="font-heading text-2xl font-extrabold mt-1 text-ink">
                      ???
                    </div>
                    <div className="text-xs text-ink-soft mt-1">
                      กดค้างเพื่อแอบดู (แตะสั้น 3 วิ)
                    </div>
                  </button>
                )}
              </main>

              <footer className="ib-dock">
                {isMaster ? (
                  <button
                    type="button"
                    data-coach-target="word-found"
                    disabled={busyAction}
                    onClick={() => onSetPickingGuesser(true)}
                    className="ib-primary-btn"
                  >
                    ✓ ทายถูกแล้ว! → เข้าช่วงจับผิด
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      vibrate(15, hapticsEnabled);
                      onAction("ping_hand");
                    }}
                    className="ib-primary-btn ib-primary-btn--bone"
                  >
                    ✋ ขอจังหวะถาม
                  </button>
                )}
              </footer>
            </>
          )}

          {/* ==================== VIEW 2: PHASE 2 — INTERROGATION ==================== */}
          {isPhase2 && (
            <>
              <div>
                <h2 className="ib-cue-h2">ใครรู้ดีเกินไป?</h2>
                <p className="ib-cue-sub">
                  คุยจับผิดกันในวงได้เลย ไม่มีมาร์กหัวให้รกตา
                </p>
              </div>

              <main className="ib-split">
                <div className="flex flex-col items-center gap-2">
                  <SandHourglassIcon
                    width={108}
                    progress={hourglassProgress}
                    urgent={true}
                    paused={isTimerPaused}
                  />
                  <div className="ib-timer-num">{formatMMSS(remainingSec)}</div>
                  <span className="font-mono text-[10px] tracking-[0.2em] text-ivory/60">
                    {isPhase2Expired
                      ? "หมดเวลา • รอ Master"
                      : isPhase2Paused
                      ? "PAUSED"
                      : "INTERROGATION"}
                  </span>
                </div>

                <div className="op-paper p-5 text-center w-full max-w-md mx-auto">
                  <div className="ib-card-kicker">คำลับที่เพิ่งทายถูก</div>
                  <div className="ib-card-divider" />
                  <div className="font-heading text-4xl font-extrabold text-ink leading-tight">
                    {revealedWord}
                  </div>
                  <div className="text-xs text-ink-soft mt-2">
                    {guesser ? `ผู้ทายถูก: ${guesser.name} • ` : ""}
                    ใครเป็นคนชี้นำคำตอบอยู่เงียบๆ?
                  </div>
                </div>
              </main>

              <footer className="ib-dock">
                {isMaster ? (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onAction("extend_phase2", { seconds: 30 })}
                        className="ib-nav-btn h-10 text-[11px]"
                      >
                        +30วิ
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onAction("extend_phase2", { seconds: 60 })}
                        className="ib-nav-btn h-10 text-[11px]"
                      >
                        +1 นาที
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onAction("toggle_phase2_pause")}
                        className="ib-nav-btn h-10 text-[11px]"
                      >
                        {isPhase2Paused ? "เดินเวลาต่อ" : "พักเวลา"}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("start_vote")}
                      className="ib-primary-btn"
                    >
                      เปิดโหวตจับ INSIDER
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("toggle_ready_vote")}
                    className={`ib-primary-btn ${isSelfReadyVote ? "ib-primary-btn--bone" : ""}`}
                  >
                    {isSelfReadyVote
                      ? `✓ พร้อมโหวตแล้ว (${readyToVoteIds.length}/${Math.max(1, nonMasterHumans.length)})`
                      : `พร้อมโหวตแล้ว (${readyToVoteIds.length}/${Math.max(1, nonMasterHumans.length)})`}
                  </button>
                )}
              </footer>
            </>
          )}

          {/* ==================== VIEW 3: SINGLE-PHASE VOTE ==================== */}
          {isVote && (
            <>
              <main className="ib-split">
                <aside className="ib-wide-only ib-wide-poster">
                  <SandHourglassIcon
                    width={82}
                    progress={hourglassProgress}
                    urgent={true}
                    paused={isVoteExpired}
                  />
                  <div className="ib-wide-kicker">STEP 04 // INTERROGATION</div>
                  <h2 className="ib-wide-title">
                    WHO IS
                    <br />
                    <span>LYING?</span>
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <span className="ib-meta-pill red">
                      {formatMMSS(remainingSec)} LEFT
                    </span>
                    <span className="ib-meta-pill">SECRET BALLOT</span>
                  </div>
                </aside>

                <div className="flex flex-col gap-3 w-full">
                  <div>
                    <h2 className="ib-cue-h2">ชี้ตัว INSIDER</h2>
                    <p className="ib-cue-sub">
                      {hasSelfVoted
                        ? `ลงคะแนน ${room.voteSubmittedIds.length}/${room.players.length} • รอ ${pendingVoters.map((p) => p.name).join(", ") || "..."}`
                        : `ลงคะแนน ${room.voteSubmittedIds.length}/${room.players.length} • ปิดลับจนกว่าทุกคนจะโหวต (เสมอ → Insider ชนะ)`}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 max-h-[42dvh] overflow-y-auto pr-0.5">
                    {voteCandidates.map((p, i) => {
                      const picked = voteTargetId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={busyAction || hasSelfVoted}
                          onClick={() => {
                            playTactileSound("card", soundEnabled);
                            vibrate(10, hapticsEnabled);
                            setVoteTargetId(p.id);
                          }}
                          className={`ib-ballot-row ${picked ? "picked" : ""}`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-xs text-crimson-bright">
                              {String(i + 1).padStart(2, "0")}
                            </span>
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span className="font-mono text-[11px] shrink-0">
                            {picked ? "ACCUSING ●" : "เลือก"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </main>

              <footer className="ib-dock">
                {hasSelfVoted ? (
                  <button type="button" disabled className="ib-primary-btn ib-primary-btn--bone">
                    ✓ ส่งโหวตแล้ว ({room.voteSubmittedIds.length}/{room.players.length}) — รอเพื่อน
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction || !selectedVoteTarget}
                    onClick={() => {
                      if (!selectedVoteTarget) return;
                      playTactileSound("stamp", soundEnabled);
                      vibrate(20, hapticsEnabled);
                      onAction("cast_vote", { targetId: selectedVoteTarget.id });
                    }}
                    className="ib-primary-btn"
                  >
                    {selectedVoteTarget
                      ? `ยืนยันโหวต ${selectedVoteTarget.name}`
                      : `เลือกผู้ต้องสงสัย 1 คน (${room.voteSubmittedIds.length}/${room.players.length})`}
                  </button>
                )}
              </footer>
            </>
          )}

          {/* ==================== VIEW 4A: VERDICT STEP 1/3 ==================== */}
          {isVerdictSealed && room.sealedVerdict && (
            <>
              <main className="ib-split">
                <aside className="ib-wide-only ib-wide-poster">
                  <EyeKeyholeIcon width={82} />
                  <div className="ib-wide-kicker">STEP 1/3 // BALLOT TALLY</div>
                  <h2 className="ib-wide-title">
                    MOST
                    <br />
                    <span>VOTED</span>
                  </h2>
                  <p className="text-xs text-ivory/65 leading-relaxed">
                    นับคะแนนโหวตเรียบร้อยแล้ว
                    <br />
                    รอ <strong className="text-white">Master</strong> กดตรวจผู้ต้องสงสัย
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span className="ib-meta-pill red">STEP 1 / 3</span>
                    <span className="ib-meta-pill">MASTER CONTROL</span>
                  </div>
                </aside>

                <div className="ib-card p-5 text-center flex flex-col items-center gap-3 w-full max-w-md mx-auto">
                  <div className="ib-card-kicker">
                    STEP 1/3 • ถูกโหวตมากที่สุด ({sealedMaxVotes} เสียง)
                  </div>
                  <div className="font-heading text-4xl font-extrabold leading-tight">
                    {room.sealedVerdict.accusedName ?? "—"}
                  </div>
                  <div className="w-full border-t border-dashed border-ink/25 pt-3 text-left">
                    {renderGroupedVotes(groupedSealedVotes, {
                      topName: room.sealedVerdict.accusedName,
                      tiedNames: room.sealedVerdict.tiedNames,
                      isTie: room.sealedVerdict.isTie,
                      revealInsider: false,
                    })}
                  </div>
                </div>
              </main>

              <footer className="ib-dock">
                {isMaster ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("reveal_verdict")}
                    className="ib-primary-btn"
                  >
                    (MASTER) ตรวจผู้ถูกโหวต →
                  </button>
                ) : (
                  <button type="button" disabled className="ib-primary-btn">
                    รอ Master กดตรวจผู้ถูกโหวต...
                  </button>
                )}
              </footer>
            </>
          )}

          {/* ==================== VIEW 4B: VERDICT STEP 2/3 & TIE ==================== */}
          {isVerdictChecked && room.sealedVerdict && (
            <>
              <main className="ib-split">
                <aside className="ib-wide-only ib-wide-poster">
                  <EyeKeyholeIcon width={82} />
                  <div className="ib-wide-kicker">
                    {room.sealedVerdict.isTie
                      ? "TIE VOTE // RESULT"
                      : "STEP 2/3 // INSPECTION"}
                  </div>
                  <h2 className="ib-wide-title">
                    {room.sealedVerdict.isTie ? (
                      <>
                        INSIDER
                        <br />
                        <span>WINS!</span>
                      </>
                    ) : (
                      <>
                        WRONG
                        <br />
                        <span>GUESS</span>
                      </>
                    )}
                  </h2>
                  <p className="text-xs text-ivory/65 leading-relaxed">
                    {room.sealedVerdict.isTie
                      ? "คะแนนสูงสุดเสมอกัน — จับตัวคนร้ายไม่ได้ ฝ่าย Insider ชนะรอบนี้ทันที"
                      : "จับผิดคน! ชาวบ้านแพ้แล้วในรอบนี้ รอ Master เปิดชื่อตัวจริง"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span className="ib-meta-pill red">
                      {room.sealedVerdict.isTie ? "TIE VOTE" : "STEP 2 / 3"}
                    </span>
                    <span className="ib-meta-pill">MASTER REVEALS</span>
                  </div>
                </aside>

                <div className="ib-card p-5 text-center flex flex-col items-center gap-3 w-full max-w-md mx-auto">
                  <div className="ib-card-kicker">
                    {room.sealedVerdict.isTie
                      ? `คะแนนสูงสุดเสมอกัน (${sealedMaxVotes} เสียง)`
                      : "STEP 2/3 • ผลตรวจผู้ต้องสงสัย"}
                  </div>
                  <div className="font-heading text-3xl font-extrabold leading-tight">
                    {room.sealedVerdict.isTie
                      ? room.sealedVerdict.tiedNames.join(", ") || "—"
                      : `${room.sealedVerdict.accusedName ?? "—"} ไม่ใช่!`}
                  </div>
                  <span className="ib-stamp">
                    {room.sealedVerdict.isTie
                      ? "เสมอ • INSIDER ชนะ!"
                      : "ทายผิด • INSIDER ชนะ!"}
                  </span>

                  {room.sealedVerdict.isTie && groupedSealedVotes.length > 0 && (
                    <div className="w-full border-t border-dashed border-ink/25 pt-3 text-left">
                      {renderGroupedVotes(groupedSealedVotes, {
                        topName: room.sealedVerdict.accusedName,
                        tiedNames: room.sealedVerdict.tiedNames,
                        isTie: true,
                        revealInsider: false,
                      })}
                    </div>
                  )}

                  <div className="w-full bg-ink text-ivory border-l-4 border-crimson px-3 py-2.5 flex items-center justify-between font-heading text-sm font-bold">
                    <span>ใครคือผู้ชักใยตัวจริง?</span>
                    <span className="font-mono text-[10px] text-crimson-bright">
                      SEALED
                    </span>
                  </div>
                </div>
              </main>

              <footer className="ib-dock">
                {isMaster ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onAction("reveal_insider")}
                    className="ib-primary-btn"
                  >
                    (MASTER) เฉลยตัวจริง →
                  </button>
                ) : (
                  <button type="button" disabled className="ib-primary-btn">
                    รอ Master เฉลยตัวจริง...
                  </button>
                )}
              </footer>
            </>
          )}

          {/* ==================== VIEW 4C: VERDICT STEP 3/3 & TIMEOUT ==================== */}
          {isVerdict && room.verdict && (
            <>
              <main className="ib-split" data-coach-target="verdict-card">
                <aside className="ib-wide-only ib-wide-poster">
                  <EyeKeyholeIcon width={82} />
                  <div className="ib-wide-kicker">
                    {room.status === "timeout"
                      ? "TIME OUT // UNSOLVED"
                      : "STEP 3/3 // CASE CLOSED"}
                  </div>
                  <h2 className="ib-wide-title">
                    {room.verdict.winners === "citizens" ? (
                      <>
                        CITIZENS
                        <br />
                        <span>WIN!</span>
                      </>
                    ) : room.verdict.winners === "insider" ? (
                      <>
                        THE
                        <br />
                        <span>INSIDER</span>
                      </>
                    ) : (
                      <>
                        TIME
                        <br />
                        <span>OUT</span>
                      </>
                    )}
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <span className="ib-meta-pill red">
                      ชาวบ้าน {scoreboard.citizens} • Insider {scoreboard.insider}
                    </span>
                    <span className="ib-meta-pill">CASE #{caseStr}</span>
                  </div>
                </aside>

                <div className="ib-card p-5 text-center flex flex-col items-center gap-3 w-full max-w-md mx-auto">
                  {room.status === "verdict" && (
                    <div className="ib-tabs w-full">
                      <button
                        type="button"
                        onClick={() => setVerdictTab("summary")}
                        className={`ib-tab ${verdictTab === "summary" ? "active" : ""}`}
                      >
                        สรุปผล
                      </button>
                      <button
                        type="button"
                        onClick={() => setVerdictTab("votes")}
                        className={`ib-tab ${verdictTab === "votes" ? "active" : ""}`}
                      >
                        ใครโหวตใคร
                      </button>
                    </div>
                  )}

                  {verdictTab === "summary" || room.status === "timeout" ? (
                    <>
                      <div className="ib-card-kicker">
                        {room.status === "timeout" ? "หมดเวลา" : "STEP 3/3 • เฉลยตัวจริง"}
                      </div>
                      <EyeKeyholeIcon width={64} />
                      <div className="font-heading text-3xl font-extrabold text-crimson leading-tight">
                        INSIDER: {insiderPlayerRevealed?.name ?? "—"}
                      </div>
                      <span className="ib-stamp">
                        {room.verdict.winners === "citizens"
                          ? "ชาวบ้าน & Master ชนะ!"
                          : room.verdict.winners === "insider"
                          ? "ฝ่าย INSIDER ชนะ!"
                          : "หมดเวลา — แพ้ร่วมกัน!"}
                      </span>
                      <div className="text-xs text-ink-soft">
                        คำลับ: <strong className="text-ink">{room.verdict.word}</strong>
                        {guesser ? ` • ผู้ทายถูก: ${guesser.name}` : ""}
                      </div>
                    </>
                  ) : (
                    <div className="w-full text-left">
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
              </main>

              <footer className="ib-dock">
                {isHost ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("return_lobby")}
                      className="ib-primary-btn ib-primary-btn--bone"
                    >
                      กลับห้องรอ
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("start_round")}
                      className="ib-primary-btn"
                    >
                      เล่นรอบถัดไป →
                    </button>
                  </div>
                ) : (
                  <button type="button" disabled className="ib-primary-btn ib-primary-btn--bone">
                    รอ Host เริ่มรอบถัดไป...
                  </button>
                )}
              </footer>
            </>
          )}
        </div>
      </div>

      {/* Guesser Picker Modal */}
      {pickingGuesser && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => onSetPickingGuesser(false)}
        >
          <div
            role="dialog"
            aria-label="เลือกผู้ที่ทายคำลับถูก"
            onClick={(e) => e.stopPropagation()}
            className="op-paper w-full max-w-sm p-5 flex flex-col gap-3"
          >
            <div>
              <div className="ib-card-kicker">WORD SOLVED</div>
              <h2 className="font-heading text-xl font-extrabold text-ink">
                ใครเป็นคนทายคำลับถูก?
              </h2>
            </div>
            <div className="flex flex-col gap-1.5">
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
                    className="ib-ballot-row"
                  >
                    <span>{p.name}</span>
                    <span className="font-heading text-xs font-bold text-crimson">เลือก →</span>
                  </button>
                ))}
            </div>
            <button
              type="button"
              onClick={() => onSetPickingGuesser(false)}
              className="ib-nav-btn ib-nav-btn--paper w-full h-10"
            >
              ยกเลิก (กลับไปจับเวลาต่อ)
            </button>
          </div>
        </div>
      )}

      {/* Settings / Menu Modal */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-label="เมนูและตั้งค่า"
            onClick={(e) => e.stopPropagation()}
            className="op-paper w-full max-w-sm p-5 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between border-b-2 border-ink pb-2.5">
              <h2 className="font-heading text-lg font-extrabold text-ink">
                เมนูห้อง <span className="mono">{room.code}</span>
              </h2>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="ib-nav-btn ib-nav-btn--paper"
                aria-label="ปิดเมนู"
              >
                ✕
              </button>
            </div>
            <button type="button" onClick={onToggleSound} className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold">
              <span>เสียงเอฟเฟกต์ (SFX)</span>
              <span className={`mono ${soundEnabled ? "text-crimson" : "text-ink-soft"}`}>{soundEnabled ? "ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                if (onToggleVoice) onToggleVoice();
              }}
              className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold"
            >
              <span>เสียงพูดประกาศ (TTS)</span>
              <span className={`mono ${voiceEnabled ? "text-crimson" : "text-ink-soft"}`}>{voiceEnabled ? "ON" : "OFF"}</span>
            </button>
            {voiceStatus.available && voiceStatus.voiceName && (
              <div className="flex justify-between text-[11px] text-ink-soft px-1">
                <span>พบเสียงไทย: {voiceStatus.voiceName}</span>
                <button
                  type="button"
                  onClick={() => speakThaiAnnouncement("ทดสอบเสียงภาษาไทยครับ", true)}
                  className="underline text-ink font-semibold"
                >
                  ทดสอบ
                </button>
              </div>
            )}
            <button type="button" onClick={onToggleHaptics} className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold">
              <span>สั่นเตือนเวลา</span>
              <span className={`mono ${hapticsEnabled ? "text-crimson" : "text-ink-soft"}`}>{hapticsEnabled ? "ON" : "OFF"}</span>
            </button>
            <button type="button" onClick={onToggleTableAudio} className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold">
              <span>โหมดเสียงวงโต๊ะ</span>
              <span className={`mono ${tableAudioOnly ? "text-crimson" : "text-ink-soft"}`}>{tableAudioOnly ? "ON" : "OFF"}</span>
            </button>
            <button type="button" onClick={onToggleTraining} className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold">
              <span>โหมดฝึกสอน</span>
              <span className={`mono ${trainingEnabled ? "text-crimson" : "text-ink-soft"}`}>{trainingEnabled ? "ON" : "OFF"}</span>
            </button>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setShareModalOpen(true);
                }}
                className="ib-nav-btn ib-nav-btn--paper"
              >
                แชร์ QR
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setRulesOpen(true);
                }}
                className="py-2.5 bg-ink text-ivory border-2 border-ink font-heading text-xs font-bold"
              >
                กติกา
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setPickingKickTarget(true);
              }}
              className="ib-nav-btn ib-nav-btn--paper w-full"
            >
              โหวตเตะผู้เล่น
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setConfirmExitOpen(true);
              }}
              className="w-full py-2.5 bg-white border-2 border-crimson text-crimson font-heading text-xs font-bold"
            >
              ออกจากห้อง
            </button>
          </div>
        </div>
      )}

      {/* Kick Target Picker */}
      {pickingKickTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPickingKickTarget(false)}
        >
          <div
            role="dialog"
            aria-label="เลือกผู้เล่นเพื่อโหวตเตะ"
            onClick={(e) => e.stopPropagation()}
            className="op-paper w-full max-w-sm p-5 flex flex-col gap-2"
          >
            <h2 className="font-heading text-base font-extrabold text-ink mb-1">
              เสนอโหวตเตะใครออกจากห้อง?
            </h2>
            {room.players
              .filter((p) => p.id !== currentPlayerId && p.id !== room.hostId)
              .map((p) => {
                const check = validateKickTarget(
                  room.players,
                  currentPlayerId,
                  p.id,
                  room.hostId
                );
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!check.ok || busyAction}
                    onClick={() => {
                      setPickingKickTarget(false);
                      onAction("start_kick_vote", { targetId: p.id });
                    }}
                    className="ib-ballot-row"
                  >
                    <span>{p.name}</span>
                    <span className="font-body text-[11px] font-bold text-crimson">
                      {check.ok ? "เสนอเตะ" : check.error}
                    </span>
                  </button>
                );
              })}
            <button
              type="button"
              onClick={() => setPickingKickTarget(false)}
              className="ib-nav-btn ib-nav-btn--paper w-full mt-1"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* QR Share Modal */}
      {shareModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setShareModalOpen(false)}
        >
          <div
            role="dialog"
            aria-label="แชร์ลิงก์และ QR Code ห้องเกม"
            onClick={(e) => e.stopPropagation()}
            className="ib-card w-full max-w-sm p-5 flex flex-col items-center gap-3 text-center"
          >
            <div className="ib-card-kicker">INVITE // ROOM {room.code}</div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`QR Code สำหรับเข้าห้อง ${room.code}`}
                className="w-52 h-52 border-2 border-ink"
              />
            )}
            <div className="w-full flex gap-1.5">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                aria-label="ลิงก์เชิญเข้าห้อง"
                className="flex-1 min-w-0 px-2.5 py-2 border border-ink/30 bg-white text-ink font-mono text-xs"
              />
              <button
                type="button"
                onClick={copyInviteFromModal}
                className="px-3 bg-ink text-ivory font-heading text-xs font-bold"
              >
                {modalCopied ? "✓ แล้ว" : "คัดลอก"}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShareModalOpen(false)}
              className="w-full py-2.5 border-2 border-ink text-ink font-heading text-xs font-bold"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Confirm Exit Modal */}
      {confirmExitOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setConfirmExitOpen(false)}
        >
          <div
            role="dialog"
            aria-label="ยืนยันออกจากห้อง"
            onClick={(e) => e.stopPropagation()}
            className="op-paper w-full max-w-xs p-5 flex flex-col gap-3 text-center"
          >
            <h2 className="font-heading text-lg font-extrabold text-ink">
              ออกจากห้อง <span className="mono">{room.code}</span>?
            </h2>
            <p className="text-xs text-ink-soft leading-relaxed">
              หากออกระหว่างเกมอาจกระทบผู้เล่นคนอื่นในวง
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="ib-nav-btn ib-nav-btn--paper h-11"
              >
                อยู่ต่อ
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmExitOpen(false);
                  if (onLeaveGame) onLeaveGame();
                  else router.push("/");
                }}
                className="h-11 bg-crimson border-2 border-ink text-white font-heading text-xs font-bold"
              >
                ออกเลย
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Celebration Splash */}
      {celebrationSplash && (
        <div
          key={celebrationSplash.key}
          role="status"
          onClick={() => setCelebrationSplash(null)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-6 cursor-pointer"
        >
          <div className="ib-card p-6 text-center max-w-sm w-full flex flex-col items-center gap-2">
            <EyeKeyholeIcon
              width={64}
              outerColor="#1C1917"
              strokeColor="#1C1917"
              accentColor="#D93829"
              pupilColor="#F5F0E6"
            />
            <span className="ib-stamp">
              {celebrationSplash.kind === "word_found"
                ? "ทายคำลับถูกแล้ว!"
                : celebrationSplash.kind === "verdict_tie"
                ? "เสมอ • INSIDER ชนะ!"
                : celebrationSplash.kind === "verdict_missed"
                ? "ทายผิด • INSIDER ชนะ!"
                : celebrationSplash.kind === "citizens_win"
                ? "ชาวบ้านชนะ!"
                : "INSIDER ชนะ!"}
            </span>
            <span className="font-mono text-[10px] text-ink-soft">แตะเพื่อปิด</span>
          </div>
        </div>
      )}

      {toastText && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 bg-ivory text-ink border-2 border-crimson font-heading text-xs font-bold shadow-2xl pointer-events-none whitespace-nowrap"
        >
          {toastText}
        </div>
      )}

      <SoftSpotlight
        step={spotlightStep}
        onNext={() =>
          spotlightStep &&
          setDismissedCoachKeys((p) => ({ ...p, [spotlightStep.key]: true }))
        }
        onDismiss={() =>
          spotlightStep &&
          setDismissedCoachKeys((p) => ({ ...p, [spotlightStep.key]: true }))
        }
        onOptOut={onDisableTraining}
      />

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
      <LandscapeGuard />
    </div>
  );
}
