"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { WORD_BANK } from "@/data/words";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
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
import { LandscapeGuard } from "@/components/LandscapeGuard";
import { RulesModal } from "@/components/RulesModal";
import type {
  DeckId,
  MasterMode,
  Phase2Mode,
  PublicRoomState,
} from "@/lib/types";

interface LobbyTabletopProps {
  room: PublicRoomState;
  currentPlayerId: string;
  nowMs: number;
  isHost: boolean;
  busyAction: boolean;
  soundEnabled: boolean;
  voiceEnabled?: boolean;
  hapticsEnabled?: boolean;
  tableAudioOnly?: boolean;
  trainingEnabled: boolean;
  error: string | null;
  onToggleSound: () => void;
  onToggleVoice?: () => void;
  onToggleHaptics?: () => void;
  onToggleTableAudio?: () => void;
  onToggleTraining: () => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
  onLeaveLobby: () => void;
}

interface LobbyDeckMeta {
  id: DeckId;
  name: string;
  desc: string;
  featured?: boolean;
  obsidian?: boolean;
}

const LOBBY_DECKS: LobbyDeckMeta[] = [
  {
    id: "all",
    name: "รวมทุกหมวด",
    desc: "ผสมคำศัพท์ครบทุกแนว แนะนำสำหรับเริ่มเล่น",
    featured: true,
  },
  {
    id: "everyday",
    name: "ข้าวของในชีวิต",
    desc: "สิ่งของจับต้องได้ ทายง่าย สนุกไว",
  },
  {
    id: "thai",
    name: "วัฒนธรรมไทย & ป๊อป",
    desc: "ของกิน วิถีชีวิต และเรื่องไวรัลไทย",
  },
  {
    id: "places",
    name: "สถานที่ & ปรากฏการณ์",
    desc: "เมือง เวลา และเหตุการณ์",
  },
  {
    id: "black",
    name: "แฟ้มดำ (ระดับยาก)",
    desc: "นามธรรมล้ำลึก จับพิรุธมันส์สุด",
    obsidian: true,
  },
];

function getDeckCount(deckId: DeckId): number {
  if (deckId === "all") return WORD_BANK.length;
  return WORD_BANK.filter((w) => w.deck === deckId).length;
}

export function LobbyTabletop({
  room,
  currentPlayerId,
  nowMs,
  isHost,
  busyAction,
  soundEnabled,
  voiceEnabled = true,
  hapticsEnabled = true,
  tableAudioOnly = false,
  trainingEnabled,
  error,
  onToggleSound,
  onToggleVoice,
  onToggleHaptics,
  onToggleTableAudio,
  onToggleTraining,
  onAction,
  onLeaveLobby,
}: LobbyTabletopProps) {
  const [copiedToast, setCopiedToast] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [lobbyMenuOpen, setLobbyMenuOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [modalCopied, setModalCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<ThaiVoiceStatus>({
    supported: true,
    available: false,
    voiceName: null,
  });

  useEffect(() => {
    setVoiceStatus(getThaiVoiceStatus());
    return subscribeThaiVoices(() => setVoiceStatus(getThaiVoiceStatus()));
  }, []);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modalCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/room/${room.code}`;
    setInviteUrl(url);
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );

    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: { dark: "#1C1917", light: "#FAF6EE" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [room.code]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (modalCopyTimerRef.current) clearTimeout(modalCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (rulesOpen) setRulesOpen(false);
      else if (shareModalOpen) setShareModalOpen(false);
      else if (lobbyMenuOpen) setLobbyMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rulesOpen, shareModalOpen, lobbyMenuOpen]);

  const timerSec = room.phase1DurationSec || 300;
  const phase2Mode: Phase2Mode = room.phase2Mode ?? "fixed";
  const phase2ConfigSec = room.phase2ConfigSec ?? 120;
  const voteDurationSec = room.voteDurationSec ?? 60;
  const masterMode: MasterMode = room.masterMode ?? "rotate";
  const slots = Array.from({ length: 8 }, (_, idx) => room.players[idx] ?? null);
  const playerCount = room.players.length;
  const pendingCount = room.pendingPlayers?.length ?? 0;
  const isReady = playerCount >= 4;
  const needed = Math.max(0, 4 - playerCount);

  const humanPlayers = room.players.filter((p) => !p.isBot);
  const nextMasterPreview =
    masterMode === "rotate" && humanPlayers.length > 0
      ? humanPlayers[0]
      : null;

  const selectedDeckMeta =
    LOBBY_DECKS.find((d) => d.id === room.deck) ?? LOBBY_DECKS[0];
  const selectedDeckCount = getDeckCount(selectedDeckMeta.id);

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

  function copyInviteLink(fromModal = false) {
    const url = inviteUrl || `${window.location.origin}/room/${room.code}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    playTactileSound("stamp", soundEnabled);
    vibrate(15, hapticsEnabled);
    if (fromModal) {
      setModalCopied(true);
      if (modalCopyTimerRef.current) clearTimeout(modalCopyTimerRef.current);
      modalCopyTimerRef.current = setTimeout(() => setModalCopied(false), 1800);
    } else {
      setCopiedToast(true);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setCopiedToast(false), 1800);
    }
  }

  async function handleNativeShare() {
    const url = inviteUrl || `${window.location.origin}/room/${room.code}`;
    if (!navigator.share) {
      copyInviteLink(true);
      return;
    }
    try {
      await navigator.share({
        title: `INSIDER — ห้อง ${room.code}`,
        text: `มาเล่นบอร์ดเกม INSIDER ด้วยกัน! เข้าร่วมห้อง ${room.code}`,
        url,
      });
    } catch {
      // Dismissed share sheet
    }
  }

  function handleSelectDeck(deckId: DeckId) {
    if (!isHost || busyAction) return;
    playTactileSound("card", soundEnabled);
    vibrate(10, hapticsEnabled);
    onAction("set_deck", { deck: deckId });
  }

  function handleSelectTimer(sec: 180 | 300 | 420) {
    if (!isHost || busyAction || timerSec === sec) return;
    playTactileSound("rustle", soundEnabled);
    vibrate(10, hapticsEnabled);
    onAction("set_settings", { phase1DurationSec: sec });
  }

  function handleSelectPhase2(mode: Phase2Mode, sec?: 120 | 180) {
    if (!isHost || busyAction) return;
    playTactileSound("rustle", soundEnabled);
    vibrate(10, hapticsEnabled);
    onAction("set_settings", {
      phase2Mode: mode,
      ...(sec ? { phase2ConfigSec: sec } : {}),
    });
  }

  function handleSelectVoteTimer(sec: 45 | 60 | 90) {
    if (!isHost || busyAction || voteDurationSec === sec) return;
    playTactileSound("rustle", soundEnabled);
    vibrate(10, hapticsEnabled);
    onAction("set_settings", { voteDurationSec: sec });
  }

  function handleSelectMasterMode(mode: MasterMode) {
    if (!isHost || busyAction || masterMode === mode) return;
    playTactileSound("rustle", soundEnabled);
    vibrate(10, hapticsEnabled);
    onAction("set_settings", { masterMode: mode });
  }

  function handleStartRound() {
    if (!isHost || !isReady || busyAction) return;
    playTactileSound("shuffle", soundEnabled);
    vibrate(20, hapticsEnabled);
    onAction("start_round");
  }

  function renderCtaButton(isMobile = false) {
    if (!isHost) {
      return (
        <button
          type="button"
          disabled
          className="w-full min-h-[54px] rounded-xl px-4 py-2.5 flex flex-col items-center justify-center font-heading bg-[#2C1418] text-ivory/55 border border-dashed border-brass/30 cursor-not-allowed"
        >
          <span className={isMobile ? "text-sm font-bold" : "text-base font-bold"}>
            รอ Host กดแจกไพ่บทบาท &amp; เริ่มเกม...
          </span>
          <span className="font-mono text-[10px] opacity-85">
            {isReady
              ? `พร้อมเริ่มเกม • ${playerCount} / 8 คน`
              : `ต้องการอีก ${needed} คน (ขั้นต่ำ 4 คน)`}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled={!isReady || busyAction}
        onClick={handleStartRound}
        className={`w-full min-h-[54px] rounded-xl px-4 py-2.5 flex flex-col items-center justify-center font-heading transition ${
          isReady
            ? "bg-gradient-to-b from-[#E23443] to-[#BA1D2B] text-ivory border border-brass-light/50 shadow-[0_5px_0_#700F18,0_12px_24px_rgba(0,0,0,0.5)] active:translate-y-0.5 cursor-pointer disabled:opacity-70"
            : "bg-[#2C1418] text-ivory/50 border border-dashed border-brass/30 cursor-not-allowed"
        }`}
      >
        <span className="text-base font-bold">
          {busyAction
            ? "กำลังแจกไพ่บทบาท..."
            : isReady
            ? "แจกไพ่บทบาท & เริ่มเกม"
            : `รอเพื่อนอีก ${needed} คน...`}
        </span>
        <span className="font-mono text-[10px] opacity-85">
          {isReady
            ? `พร้อมเริ่มเกม • ${playerCount} / 8 คน`
            : "ต้องการขั้นต่ำ 4 คนเพื่อเริ่มเกม"}
        </span>
      </button>
    );
  }

  return (
    <div className="relative w-full min-h-[100dvh] desk:h-[100dvh] desk:overflow-hidden table-felt text-ivory font-body flex flex-col">
      <div className="w-full flex-1 max-w-7xl mx-auto px-3.5 desk:px-6 pt-safe flex flex-col gap-3.5 min-h-0">
        {/* TOP HEADER */}
        <header className="flex items-center justify-between gap-2 pb-2 border-b border-brass/25 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => {
                playTactileSound("rustle", soundEnabled);
                onLeaveLobby();
              }}
              className="min-h-[40px] desk:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-xl bg-black/45 border border-brass/35 text-xs font-heading font-bold text-ivory hover:border-brass hover:text-brass-light transition disabled:opacity-50 shrink-0"
              title="ออกจากโต๊ะและกลับไปหน้าหลัก"
              aria-label="กลับหน้าหลัก"
            >
              <span>←</span>
              <span className="hidden sm:inline">หน้าหลัก</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <h1 className="font-heading text-base sm:text-lg desk:text-xl font-bold text-ivory flex items-center gap-1.5 truncate">
                <span className="tracking-wide">INSIDER</span>
                <span className="hidden sm:inline font-mono text-brass/80 text-sm">
                  //
                </span>
                <span className="hidden sm:inline text-brass-light">
                  โต๊ะเตรียมเกม
                </span>
              </h1>
              <span className="hidden md:inline-block px-2 py-0.5 rounded-md bg-black/40 border border-brass/25 font-mono text-[10.5px] text-brass/90 shrink-0">
                Case #{String(room.caseNumber).padStart(3, "0")}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 desk:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setRulesOpen(true);
              }}
              className="hidden desk:inline-flex min-h-[36px] items-center gap-1 px-3 py-1 rounded-xl bg-black/45 border border-brass/35 text-xs font-heading font-semibold text-ivory hover:border-brass transition"
            >
              📖 กติกา
            </button>

            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setLobbyMenuOpen(true);
              }}
              aria-label="ตั้งค่าและเมนู"
              title="ตั้งค่าเสียง / สั่น / โหมดฝึกสอน / กติกา"
              className="min-w-[40px] min-h-[40px] desk:min-w-[36px] desk:min-h-[36px] px-2.5 rounded-xl bg-black/45 border border-brass/35 text-xs font-heading font-bold text-ivory hover:border-brass flex items-center justify-center gap-1 transition"
            >
              <span>⚙</span>
              <span className="hidden desk:inline">ตั้งค่า</span>
            </button>
          </div>
        </header>

        {/* HERO TABLE TICKET — Speakeasy Room Code Banner (Easy to read across the table) */}
        <section
          aria-label="รหัสห้องสำหรับชวนเพื่อน"
          className="shrink-0 relative overflow-hidden rounded-2xl border border-brass/65 border-b-[4px] border-b-[#9E782B] bg-gradient-to-br from-[#FAF5EA] via-[#F2E9D6] to-[#E5D8BD] text-ink shadow-[0_12px_28px_rgba(0,0,0,0.48)] px-4 py-3 desk:px-6 desk:py-3.5"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-2 bottom-2 rounded-xl border border-dashed border-ink/15"
          />
          <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <div className="flex flex-col">
                <span className="font-mono text-[10px] font-bold tracking-[0.22em] text-[#7A5311] uppercase">
                  TABLE CODE • รหัสโต๊ะ
                </span>
                <span className="font-mono text-3xl sm:text-4xl font-bold tracking-[0.26em] text-crimson leading-none mt-1 select-all">
                  {room.code}
                </span>
              </div>
              <span className="sm:hidden inline-flex items-center px-2.5 py-1 rounded-full bg-[#2B1015] text-brass-light font-mono text-[11px] font-bold">
                {playerCount}/8
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyInviteLink(false)}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-[#2B1015] hover:bg-[#3B171D] text-ivory font-heading text-xs font-bold border border-brass/50 shadow active:translate-y-0.5 transition"
                title="คลิกเพื่อคัดลอกลิงก์เชิญเข้าห้อง"
              >
                {copiedToast ? "✓ คัดลอกแล้ว" : "คัดลอกลิงก์"}
              </button>
              <button
                type="button"
                onClick={() => {
                  playTactileSound("card", soundEnabled);
                  setShareModalOpen(true);
                }}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-gradient-to-b from-[#E6B856] to-[#C8942E] hover:brightness-105 text-[#1A1108] font-heading text-xs font-bold border border-[#8A641E] shadow active:translate-y-0.5 transition"
                title="แชร์ลิงก์ห้องและ QR Code"
                aria-label="แชร์ลิงก์ห้องและ QR Code"
              >
                QR Code
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="min-h-[40px] px-3 rounded-xl bg-ink/10 hover:bg-ink/15 text-ink font-heading text-xs font-bold border border-ink/20 transition"
                >
                  แชร์
                </button>
              )}
            </div>
          </div>
          {copiedToast && (
            <span className="sr-only">
              ✓ คัดลอกลิงก์ห้อง {room.code} แล้ว!
            </span>
          )}
        </section>

        {/* BANNERS */}
        {error && (
          <div
            role="alert"
            className="px-3 py-2 rounded-lg bg-crimson/20 border border-crimson text-red-200 text-xs font-semibold text-center shrink-0"
          >
            {error}
          </div>
        )}

        {showSystemNotice && (
          <div
            role="status"
            className="px-3.5 py-2 rounded-xl bg-brass/15 border border-brass/55 text-amber-200 text-xs font-semibold shrink-0"
          >
            📣 {room.systemNotice}
          </div>
        )}

        {pendingCount > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 text-xs font-semibold shrink-0">
            ⏳ เพื่อนที่รอคิวเข้ารอบถัดไป ({pendingCount} คน):{" "}
            {room.pendingPlayers?.map((p) => p.name).join(", ")}
          </div>
        )}

        {activeKickVote && (
          <div
            role="dialog"
            aria-label="โหวตเตะผู้เล่น"
            className="px-3.5 py-2.5 rounded-xl bg-gradient-to-br from-red-950/90 to-[#2C0F14]/95 border border-crimson/75 text-ivory text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shadow-lg shrink-0"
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
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-crimson text-ivory font-heading font-bold text-xs"
                  >
                    ✓ เห็นด้วยเตะ
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("rustle", soundEnabled);
                      onAction("cast_kick_vote", { approve: false });
                    }}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-white/15 border border-white/25 text-ivory font-heading font-bold text-xs"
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

        {/* MAIN CONTENT */}
        <div className="flex-1 desk:min-h-0 grid grid-cols-1 desk:grid-cols-12 gap-4 items-stretch pb-28 desk:pb-5">
          {/* LEFT: PLAYERS TABLE */}
          <section className="desk:col-span-7 flex flex-col justify-between gap-3 rounded-2xl p-3.5 desk:p-4 border border-brass/35 bg-black/35 shadow-2xl desk:min-h-0">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-brass/20 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-heading text-sm font-bold">
                  <span className="w-2 h-2 rounded-full bg-brass shrink-0" />
                  <span>
                    ผู้เล่นในโต๊ะ{" "}
                    <span className="font-mono text-brass-light">
                      {playerCount}/8
                    </span>
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-0.5 pl-4 ${
                    isReady ? "text-emerald-300/85" : "text-brass-light/85"
                  }`}
                >
                  {isReady
                    ? `1 Master · 1 Insider · ${playerCount - 2} ชาวบ้าน${
                        nextMasterPreview
                          ? ` • Master คนแรก: ${nextMasterPreview.name}`
                          : ""
                      }`
                    : `ต้องการอีก ${needed} คนเพื่อเริ่มเกม`}
                </p>
              </div>

              {isHost && playerCount < 8 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    playTactileSound("card", soundEnabled);
                    vibrate(10, hapticsEnabled);
                    onAction("add_bot");
                  }}
                  className="min-h-[38px] px-3 py-1 rounded-full border border-brass/50 bg-brass/15 hover:bg-brass/30 text-brass-light font-heading text-xs font-bold transition disabled:opacity-45 shrink-0"
                  title="เพิ่มบอทอัตโนมัติในที่นั่งว่าง"
                >
                  + เพิ่มบอท
                </button>
              )}
            </div>

            <div className="desk:flex-1 desk:min-h-0 desk:overflow-y-auto pr-0.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {slots.map((player, idx) => {
                  const seatNum = idx + 1;
                  if (player) {
                    const initial = Array.from(player.name)[0] ?? "?";
                    const isSlotHost = player.id === room.hostId;
                    const isYou = player.id === currentPlayerId;
                    const isBot = Boolean(player.isBot);
                    const subLabel = isBot
                      ? "บอทอัตโนมัติ (ช่วยทาย/โหวต)"
                      : isSlotHost
                      ? "เจ้าโต๊ะ (Host)"
                      : `ที่นั่ง #${seatNum} • พร้อมเล่น`;

                    return (
                      <div
                        key={player.id}
                        className="rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-[#F8F3EA] to-[#EFE7D8] text-ink border border-ink/15 border-b-4 border-b-[#D5CAB8] shadow-lg min-w-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div
                            className={`relative w-9 h-9 rounded-full shrink-0 flex items-center justify-center font-heading font-bold text-sm border ${
                              isBot
                                ? "bg-slate-900 border-slate-400/55 text-slate-200"
                                : "bg-[#2C1217] border-brass/50 text-brass-light"
                            }`}
                          >
                            <span>{isBot ? "🤖" : initial}</span>
                            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emeraldInk border-2 border-ivory" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-heading text-sm font-bold text-ink truncate">
                                {player.name}
                              </span>
                              {isBot && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-800 text-blue-300 font-mono text-[9px] font-bold leading-none">
                                  BOT
                                </span>
                              )}
                              {isSlotHost && (
                                <span className="px-1.5 py-0.5 rounded bg-brass text-[#1A1108] font-mono text-[9px] font-bold leading-none">
                                  👑 HOST
                                </span>
                              )}
                              {isYou && (
                                <span className="px-1.5 py-0.5 rounded bg-ink/10 text-ink font-mono text-[9px] font-bold leading-none">
                                  คุณ
                                </span>
                              )}
                            </div>
                            <span className="block mt-0.5 text-[11px] text-ink-soft">
                              {subLabel}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {isHost && playerCount > 1 && (
                            <div className="flex items-center gap-0.5">
                              {idx > 0 && (
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() =>
                                    onAction("move_seat", {
                                      targetId: player.id,
                                      direction: -1,
                                    })
                                  }
                                  className="min-w-[28px] min-h-[34px] rounded border border-ink/15 bg-ink/5 hover:bg-brass/25 text-ink font-mono text-[11px] font-bold"
                                  title={`เลื่อน ${player.name} ขึ้นลำดับที่นั่ง`}
                                  aria-label={`เลื่อนที่นั่ง ${player.name} ขึ้น`}
                                >
                                  ↑
                                </button>
                              )}
                              {idx < playerCount - 1 && (
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() =>
                                    onAction("move_seat", {
                                      targetId: player.id,
                                      direction: 1,
                                    })
                                  }
                                  className="min-w-[28px] min-h-[34px] rounded border border-ink/15 bg-ink/5 hover:bg-brass/25 text-ink font-mono text-[11px] font-bold"
                                  title={`เลื่อน ${player.name} ลงลำดับที่นั่ง`}
                                  aria-label={`เลื่อนที่นั่ง ${player.name} ลง`}
                                >
                                  ↓
                                </button>
                              )}
                            </div>
                          )}

                          {isHost && !isBot && !isSlotHost && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                playTactileSound("card", soundEnabled);
                                onAction("transfer_host", { targetId: player.id });
                              }}
                              className="min-h-[34px] px-1.5 rounded-lg border border-brass/50 bg-brass/15 hover:bg-brass/30 text-[#7A5311] font-heading text-[11px] font-bold transition"
                              title={`โอนสิทธิ์ Host ให้ ${player.name}`}
                            >
                              👑
                            </button>
                          )}

                          {isBot && isHost ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                playTactileSound("rustle", soundEnabled);
                                onAction("remove_bot", { targetId: player.id });
                              }}
                              className="min-w-[40px] min-h-[34px] px-2 rounded-lg border border-ink/20 bg-ink/5 hover:bg-crimson/15 hover:text-red-700 text-ink-soft font-heading text-xs font-bold transition"
                              title={`นำ ${player.name} ออกจากโต๊ะ`}
                            >
                              ✕ ลบ
                            </button>
                          ) : !isYou && !isSlotHost ? (
                            (() => {
                              const kickValidation = validateKickTarget(
                                room.players,
                                currentPlayerId,
                                player.id,
                                room.hostId
                              );
                              return (
                                <button
                                  type="button"
                                  disabled={
                                    busyAction ||
                                    Boolean(activeKickVote) ||
                                    !kickValidation.ok
                                  }
                                  onClick={() => {
                                    playTactileSound("stamp", soundEnabled);
                                    onAction("start_kick_vote", {
                                      targetId: player.id,
                                    });
                                  }}
                                  className="min-h-[34px] px-2 rounded-lg border border-ink/20 bg-ink/5 hover:bg-crimson/15 hover:text-red-700 text-ink-soft font-heading text-xs font-bold transition disabled:opacity-45"
                                  title={
                                    kickValidation.ok
                                      ? `เสนอโหวตเตะ ${player.name} (ต้องการ ${kickValidation.majorityNeeded}/${kickValidation.eligibleVoterIds.length} เสียง)`
                                      : kickValidation.error
                                  }
                                >
                                  👢 เตะ
                                </button>
                              );
                            })()
                          ) : null}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`empty-${seatNum}`}
                      className="rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 border border-dashed border-brass/35 bg-black/25 hover:bg-brass/10 hover:border-brass/60 text-ivory/65 transition"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playTactileSound("card", soundEnabled);
                          setShareModalOpen(true);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        title="แตะเพื่อเปิด QR ชวนเพื่อนมานั่งที่นั่งนี้"
                      >
                        <div className="w-9 h-9 rounded-full border border-dashed border-brass/45 flex items-center justify-center font-mono text-xs text-brass/80 shrink-0">
                          +
                        </div>
                        <div className="min-w-0">
                          <span className="block text-xs font-heading font-bold text-ivory/80">
                            ว่าง #{seatNum} • แตะเชิญ
                          </span>
                          <span className="block text-[10.5px] text-brass-light/65">
                            {isHost ? "เปิด QR หรือเพิ่มบอท" : "เปิด QR ชวนเพื่อน"}
                          </span>
                        </div>
                      </button>
                      {isHost && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => {
                            playTactileSound("card", soundEnabled);
                            onAction("add_bot");
                          }}
                          className="min-h-[38px] px-2.5 py-1 rounded-lg border border-brass/45 bg-brass/15 hover:bg-brass/25 text-brass-light font-heading text-xs font-bold shrink-0 transition"
                        >
                          + บอท
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SUMMARY STRIP */}
            <div className="rounded-xl border border-brass/30 bg-black/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="text-xs font-bold">
                <span className="block font-mono text-[10px] text-brass">
                  สำรับที่วางบนโต๊ะ
                </span>
                {selectedDeckMeta.name} ({selectedDeckCount} ใบ)
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-1 rounded-lg bg-black/50 border border-brass/25 font-mono text-[11px] font-bold text-brass-light">
                  ทาย {Math.round(timerSec / 60)}:00
                </span>
                <span className="px-2 py-1 rounded-lg bg-black/50 border border-brass/25 font-mono text-[11px] font-bold text-brass-light">
                  คุย{" "}
                  {phase2Mode === "elapsed"
                    ? "เท่าที่ทาย"
                    : `${Math.round(phase2ConfigSec / 60)}:00`}
                </span>
                <span className="px-2 py-1 rounded-lg bg-black/50 border border-brass/25 font-mono text-[11px] font-bold text-brass-light">
                  โหวต {voteDurationSec}s
                </span>
                <span className="px-2 py-1 rounded-lg bg-black/50 border border-brass/25 font-heading text-[11px] font-semibold text-ivory/90">
                  {masterMode === "random" ? "สุ่ม Master" : "สลับวน"}
                </span>
              </div>
            </div>
          </section>

          {/* RIGHT: DECKS & SETTINGS */}
          <section className="desk:col-span-5 flex flex-col justify-between gap-3 rounded-2xl p-3.5 desk:p-4 border border-brass/25 bg-black/45 shadow-2xl desk:min-h-0">
            <div className="flex items-center justify-between shrink-0">
              <h2 className="font-heading text-sm font-bold">
                <span className="text-brass">✦</span> เลือกสำรับ &amp; ตั้งเวลา
              </h2>
              <span className="font-mono text-[10px] text-brass/80">
                {isHost ? `5 DECKS (${WORD_BANK.length} คำ)` : "HOST เป็นผู้เลือก"}
              </span>
            </div>

            <div className="desk:flex-1 desk:min-h-0 desk:overflow-y-auto flex flex-col gap-2.5 pr-0.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {LOBBY_DECKS.map((deckOpt) => {
                  const sel = room.deck === deckOpt.id;
                  const count = getDeckCount(deckOpt.id);
                  const base = deckOpt.obsidian
                    ? "bg-gradient-to-br from-[#272221] via-[#1E1B1A] to-[#131010] text-ivory border-brass/40 border-b-[#0E0B0B]"
                    : "bg-gradient-to-b from-[#F8F3EA] to-[#ECE4D6] text-ink border-ink/15 border-b-[#D5CAB8]";
                  const selRing = sel
                    ? deckOpt.obsidian
                      ? "ring-2 ring-brass border-brass"
                      : "ring-2 ring-crimson border-crimson"
                    : "";
                  return (
                    <button
                      key={deckOpt.id}
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectDeck(deckOpt.id)}
                      aria-pressed={sel}
                      className={`text-left rounded-xl p-3 border border-b-4 flex flex-col justify-between gap-1.5 transition disabled:cursor-default ${
                        deckOpt.featured ? "sm:col-span-2" : ""
                      } ${base} ${selRing}`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-heading font-bold text-sm">
                          {deckOpt.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {sel && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold border ${
                                deckOpt.obsidian
                                  ? "bg-brass/20 text-brass-light border-brass/65"
                                  : "bg-crimson/10 text-crimson border-crimson/70"
                              }`}
                            >
                              ✓
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                              deckOpt.obsidian
                                ? "bg-crimson/85 text-ivory border border-brass/50"
                                : "bg-ink text-ivory"
                            }`}
                          >
                            {count} ใบ
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] opacity-80 leading-snug">
                        {deckOpt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* SETTINGS PANEL */}
              <div className="rounded-xl bg-black/40 border border-brass/25 p-3 flex flex-col gap-2 shrink-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ivory/90">
                    ⏳ เวลาทาย (Phase 1):
                  </span>
                  <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-brass/20">
                    {(
                      [
                        [180, "03:00"],
                        [300, "05:00"],
                        [420, "07:00"],
                      ] as const
                    ).map(([sec, lbl]) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={!isHost || busyAction}
                        onClick={() => handleSelectTimer(sec)}
                        className={`min-h-[34px] px-2.5 rounded-md font-mono text-xs font-bold transition ${
                          timerSec === sec
                            ? "bg-ivory text-ink shadow"
                            : "text-ivory/65"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ivory/90">
                    🗣️ เวลาเจรจา (Phase 2):
                  </span>
                  <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-brass/20">
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectPhase2("fixed", 120)}
                      className={`min-h-[34px] px-2.5 rounded-md font-mono text-xs font-bold transition ${
                        phase2Mode === "fixed" && phase2ConfigSec === 120
                          ? "bg-ivory text-ink shadow"
                          : "text-ivory/65"
                      }`}
                    >
                      02:00
                    </button>
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectPhase2("fixed", 180)}
                      className={`min-h-[34px] px-2.5 rounded-md font-mono text-xs font-bold transition ${
                        phase2Mode === "fixed" && phase2ConfigSec === 180
                          ? "bg-ivory text-ink shadow"
                          : "text-ivory/65"
                      }`}
                    >
                      03:00
                    </button>
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectPhase2("elapsed")}
                      className={`min-h-[34px] px-2 rounded-md font-heading text-[11px] font-bold transition ${
                        phase2Mode === "elapsed"
                          ? "bg-ivory text-ink shadow"
                          : "text-ivory/65"
                      }`}
                    >
                      เท่าเวลาทาย
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ivory/90">
                    🗳️ เวลาโหวต (คงที่):
                  </span>
                  <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-brass/20">
                    {([45, 60, 90] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={!isHost || busyAction}
                        onClick={() => handleSelectVoteTimer(sec)}
                        className={`min-h-[34px] px-2.5 rounded-md font-mono text-xs font-bold transition ${
                          voteDurationSec === sec
                            ? "bg-ivory text-ink shadow"
                            : "text-ivory/65"
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ivory/90">
                    👑 การสลับ Master:
                  </span>
                  <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-brass/20">
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectMasterMode("rotate")}
                      className={`min-h-[34px] px-2.5 rounded-md font-heading text-xs font-bold transition ${
                        masterMode === "rotate"
                          ? "bg-ivory text-ink shadow"
                          : "text-ivory/65"
                      }`}
                    >
                      สลับวน
                    </button>
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectMasterMode("random")}
                      className={`min-h-[34px] px-2.5 rounded-md font-heading text-xs font-bold transition ${
                        masterMode === "random"
                          ? "bg-ivory text-ink shadow"
                          : "text-ivory/65"
                      }`}
                    >
                      สุ่มจากคนในโต๊ะ
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* DESKTOP INLINE CTA */}
            <div className="hidden desk:block shrink-0">{renderCtaButton(false)}</div>
          </section>
        </div>
      </div>

      {/* MOBILE STICKY BOTTOM CTA DOCK */}
      <div className="desk:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#14070A]/95 border-t border-brass/35 px-3.5 pt-2.5 pb-safe shadow-[0_-10px_24px_rgba(0,0,0,0.65)]">
        {renderCtaButton(true)}
      </div>

      {/* SHARE ROOM MODAL */}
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
          <div className="w-full max-w-sm rounded-2xl bg-gradient-to-b from-[#F8F3EA] to-[#ECE2D0] text-ink border-2 border-brass shadow-2xl p-5 flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-dashed border-ink/20">
              <div>
                <span className="block font-mono text-[10px] font-bold tracking-wider text-[#966C20]">
                  INVITE PLAYERS • ROOM {room.code}
                </span>
                <h3 className="font-heading text-lg font-bold text-ink">
                  เชิญเพื่อนเข้าร่วมโต๊ะ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                aria-label="ปิดหน้าต่างแชร์"
                className="min-w-[40px] min-h-[40px] rounded-full bg-ink/10 hover:bg-crimson/15 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 p-3.5 rounded-xl bg-ivory-light border border-brass/55">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code สำหรับเข้าห้อง ${room.code}`}
                  className="w-44 h-44 rounded-lg border border-ink/10"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center font-mono text-xs text-ink-soft">
                  กำลังสร้าง QR...
                </div>
              )}
              <div className="px-3 py-1 rounded-full bg-[#230E12] text-brass-light font-mono text-xs tracking-wider">
                รหัสห้อง: <strong>{room.code}</strong>
              </div>
              <span className="text-xs text-ink-soft text-center">
                สแกน QR Code ด้วยกล้องมือถือเพื่อเข้าห้องทันที
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="shareRoomUrlInput"
                className="font-mono text-[10px] font-bold text-ink-soft"
              >
                ลิงก์เชิญเข้าห้อง (URL)
              </label>
              <div className="flex gap-1.5">
                <input
                  id="shareRoomUrlInput"
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-ink/20 bg-white text-ink font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => copyInviteLink(true)}
                  className="px-3 rounded-lg bg-[#230E12] text-brass-light font-heading text-xs font-bold shrink-0"
                >
                  {modalCopied ? "✓ คัดลอกแล้ว" : "📋 คัดลอก"}
                </button>
              </div>
            </div>

            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="w-full min-h-[46px] rounded-xl bg-crimson text-ivory font-heading text-sm font-bold flex items-center justify-center gap-2 shadow"
              >
                <span>📤</span>
                <span>แชร์ลิงก์ผ่านแอปอื่น</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* LOBBY SETTINGS & MENU MODAL */}
      {lobbyMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ตั้งค่าโต๊ะเกม"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLobbyMenuOpen(false);
          }}
          className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xs rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl flex flex-col gap-2.5">
            <div className="flex items-center justify-between border-b border-ink/15 pb-2">
              <div>
                <span className="block font-mono text-[10px] font-bold text-[#966C20]">
                  CASE #{String(room.caseNumber).padStart(3, "0")} • ROOM {room.code}
                </span>
                <h3 className="font-heading text-lg font-bold">⚙ ตั้งค่า &amp; เมนู</h3>
              </div>
              <button
                type="button"
                onClick={() => setLobbyMenuOpen(false)}
                aria-label="ปิดเมนู"
                className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 hover:bg-ink/20 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                playTactileSound("rustle", !soundEnabled);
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
                      setVoiceStatus(getThaiVoiceStatus());
                      speakThaiAnnouncement(
                        "ทดสอบเสียงพากษ์ภาษาไทย พร้อมเริ่มเกมครับ",
                        true
                      );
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
                <span>สั่นเตือนเวลา (Haptics)</span>
                <span>{hapticsEnabled ? "📳 ON" : "OFF"}</span>
              </button>
            )}

            {onToggleTableAudio && (
              <button
                type="button"
                onClick={onToggleTableAudio}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
                title="ลดเสียงเอฟเฟกต์ซ้อนกันเมื่อตั้งวงด้วยกัน (ให้ดังเฉพาะเครื่อง Host/Master)"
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
                setLobbyMenuOpen(false);
                playTactileSound("card", soundEnabled);
                setRulesOpen(true);
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>📖 กติกาการเล่น</span>
              <span>→</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLobbyMenuOpen(false);
                playTactileSound("card", soundEnabled);
                setShareModalOpen(true);
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-ink/15 font-heading text-sm font-bold flex items-center justify-between"
            >
              <span>📤 แชร์ลิงก์ &amp; QR Code</span>
              <span>→</span>
            </button>
          </div>
        </div>
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
      <LandscapeGuard />
    </div>
  );
}
