"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  SPECIFIC_DECK_IDS,
  WORD_BANK,
  deriveLegacyDeckId,
  formatDeckSummary,
  getWordCountForDecks,
  normalizeDecks,
} from "@/data/words";
import { EyeKeyholeIcon } from "@/components/InsiderIcons";
import { LandscapeGuard } from "@/components/LandscapeGuard";
import { RulesModal } from "@/components/RulesModal";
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
import type {
  MasterMode,
  Phase2Mode,
  PublicRoomState,
  SpecificDeckId,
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

const LOBBY_DECKS: { id: SpecificDeckId; name: string; desc: string }[] = [
  { id: "everyday", name: "ข้าวของในชีวิต", desc: "สิ่งของจับต้องได้" },
  { id: "thai", name: "วัฒนธรรมไทย & ป๊อป", desc: "ของกิน วิถีชีวิตไทย" },
  { id: "places", name: "สถานที่ & ปรากฏการณ์", desc: "เมือง เวลา เหตุการณ์" },
  { id: "black", name: "แฟ้มดำ (ระดับยาก)", desc: "นามธรรมล้ำลึก" },
];

function getDeckCount(deckId: SpecificDeckId): number {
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
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setVoiceStatus(getThaiVoiceStatus());
    return subscribeThaiVoices(() => setVoiceStatus(getThaiVoiceStatus()));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/room/${room.code}`;
    setInviteUrl(url);
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, [room.code]);

  useEffect(() => {
    if (!shareModalOpen || !inviteUrl) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#1C1917", light: "#F5F0E6" },
    })
      .then((data) => {
        if (active) setQrDataUrl(data);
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
      else if (lobbyMenuOpen) setLobbyMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rulesOpen, shareModalOpen, lobbyMenuOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const playerCount = room.players.length;
  const needed = Math.max(0, 4 - playerCount);
  const isReady = playerCount >= 4;
  const slots = Array.from({ length: 8 }, (_, idx) => room.players[idx] ?? null);

  const activeDecks = normalizeDecks(room.deck, room.decks);
  const deckSummaryLabel = formatDeckSummary(room.deck, room.decks);
  const activeWordTotal = getWordCountForDecks(activeDecks);
  const allDecksSelected = activeDecks.length === SPECIFIC_DECK_IDS.length;

  function toggleLobbyDeck(deckId: SpecificDeckId) {
    if (!isHost || busyAction) return;
    const isSelected = activeDecks.includes(deckId);
    if (isSelected && activeDecks.length === 1) return; // Must keep >= 1 deck
    const nextDecks = isSelected
      ? activeDecks.filter((id) => id !== deckId)
      : [...activeDecks, deckId];
    playTactileSound("card", soundEnabled);
    onAction("set_deck", {
      deck: deriveLegacyDeckId(nextDecks),
      decks: nextDecks,
    });
  }
  const timerSec = room.phase1DurationSec || 300;
  const phase2Mode: Phase2Mode = room.phase2Mode ?? "fixed";
  const phase2ConfigSec = room.phase2ConfigSec ?? 180;
  const voteDurationSec = room.voteDurationSec ?? 60;
  const masterMode: MasterMode = room.masterMode ?? "rotate";
  const nextMasterPreview =
    masterMode === "rotate" && room.players.length > 0
      ? room.players[room.masterRotationIndex % room.players.length]
      : null;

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

  function copyInviteLink(fromModal = false) {
    const url = inviteUrl || `${window.location.origin}/room/${room.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    playTactileSound("stamp", soundEnabled);
    vibrate(12, hapticsEnabled);
    if (fromModal) {
      setModalCopied(true);
      setTimeout(() => setModalCopied(false), 1800);
    } else {
      setCopiedToast(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedToast(false), 1800);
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
        text: `มาร่วมวงเล่น INSIDER ด้วยกัน! รหัสห้อง: ${room.code}`,
        url,
      });
    } catch {
      // User cancelled share sheet
    }
  }

  return (
    <div className="ib-root">
      <div className="ib-canvas">
        {/* Subtle Giant Hourglass Watermark */}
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
          {/* Minimal Header matching Mockup */}
          <header className="ib-topbar">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => {
                playTactileSound("rustle", soundEnabled);
                onLeaveLobby();
              }}
              className="ib-nav-btn"
              title="ออกจากโต๊ะและกลับไปหน้าหลัก"
              aria-label="กลับหน้าหลัก"
            >
              ←
            </button>
            <span className="ib-top-title">
              <b>LOBBY</b> • {playerCount}/8 SEATED
            </span>
            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setLobbyMenuOpen(true);
              }}
              aria-label="ตั้งค่าและเมนู"
              title="ตั้งค่าโต๊ะ / เสียง / สั่น / กติกา"
              className="ib-nav-btn"
            >
              ⚙
            </button>
          </header>

          {/* Error / Kick Banners */}
          {error && (
            <div
              role="alert"
              className="px-3 py-2 bg-crimson/20 border border-crimson text-red-200 text-xs font-semibold text-center shrink-0"
            >
              {error}
            </div>
          )}

          {room.systemNotice && (
            <div
              role="status"
              className="px-3.5 py-2.5 bg-ivory text-ink border-2 border-ink border-l-4 border-l-crimson text-xs font-semibold shrink-0"
            >
              {room.systemNotice}
            </div>
          )}

          {activeKickVote && (
            <div
              role="dialog"
              aria-label="โหวตเตะผู้เล่น"
              className="px-3.5 py-2.5 bg-[#3A1916] border-2 border-crimson text-ivory text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shrink-0"
            >
              <span>
                {activeKickVote.initiatedByName} เสนอโหวตเตะ{" "}
                {activeKickVote.targetName} ({activeKickVote.yesIds.length}/
                {kickMajority} เสียง • {kickRemainingSec}s)
              </span>
              <div className="flex items-center gap-1.5">
                {canVoteKick ? (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("cast_kick_vote", { approve: true })}
                      className="px-3 py-1.5 bg-crimson text-white font-heading font-bold text-xs"
                    >
                      เห็นด้วยเตะ
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("cast_kick_vote", { approve: false })}
                      className="px-3 py-1.5 border border-ivory/30 text-ivory font-heading font-bold text-xs"
                    >
                      ไม่เห็นด้วย
                    </button>
                  </>
                ) : activeKickVote.targetId === currentPlayerId ? (
                  <span className="font-mono text-[11px] text-red-200">
                    กำลังโหวตเกี่ยวกับคุณ...
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-ivory/75">
                    ลงคะแนนแล้ว — รอเพื่อน
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Main 1:1 Mockup Wide Split */}
          <main className="ib-split">
            <div className="flex flex-col gap-3 min-h-0 flex-1 justify-center w-full">
              {/* Stark Bone Table Code Card */}
              <section
                aria-label="รหัสห้องสำหรับชวนเพื่อน"
                className="ib-card flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="ib-card-kicker">รหัสโต๊ะ • TABLE CODE</div>
                  <div className="font-mono text-4xl font-bold tracking-[0.22em] leading-none text-ink mt-1 select-all">
                    {room.code}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyInviteLink(false)}
                    className="h-10 px-3 border border-ink text-ink hover:bg-ink/5 font-mono text-xs font-bold transition"
                    title="คัดลอกลิงก์เชิญเข้าห้อง"
                  >
                    {copiedToast ? "✓ แล้ว" : "คัดลอก"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTactileSound("card", soundEnabled);
                      setShareModalOpen(true);
                    }}
                    className="h-10 px-3.5 bg-crimson hover:bg-crimson-bright text-white font-mono text-xs font-bold transition"
                    aria-label="แชร์ลิงก์ห้องและ QR Code"
                  >
                    QR
                  </button>
                </div>
              </section>

              {/* Sharp Numbered 8-Seat Roster */}
              <div className="ib-seat-grid">
                {slots.map((player, idx) => {
                  const seatNum = idx + 1;
                  if (player) {
                    const isSlotHost = player.id === room.hostId;
                    const isYou = player.id === currentPlayerId;
                    const isBot = Boolean(player.isBot);
                    const sub = isBot
                      ? "BOT"
                      : isSlotHost
                      ? "HOST"
                      : isYou
                      ? "YOU"
                      : "SEATED";
                    return (
                      <div key={player.id} className="ib-seat filled">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="mono text-[11px] font-bold text-crimson shrink-0">
                            {String(seatNum).padStart(2, "0")}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-ink leading-tight">
                              {player.name}
                            </div>
                            <div className="mono text-[9px] text-ink-soft tracking-wider">
                              {sub}
                            </div>
                          </div>
                        </div>

                        {isBot && isHost && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => onAction("remove_bot", { targetId: player.id })}
                            className="px-1.5 py-0.5 border border-ink/30 hover:border-crimson hover:text-crimson text-ink-soft text-[10px] font-bold shrink-0"
                            title={`ลบ ${player.name}`}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`empty-${seatNum}`}
                      className="ib-seat empty hover:border-crimson/60 transition"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playTactileSound("card", soundEnabled);
                          setShareModalOpen(true);
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        title="แตะเพื่อเปิด QR ชวนเพื่อน"
                      >
                        <span className="font-mono text-[11px] text-ivory/40 shrink-0">
                          {String(seatNum).padStart(2, "0")}
                        </span>
                        <span className="truncate">ว่าง • เชิญ</span>
                      </button>
                      {isHost && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => {
                            playTactileSound("card", soundEnabled);
                            vibrate(10, hapticsEnabled);
                            onAction("add_bot");
                          }}
                          className="px-2 py-1 border border-crimson/60 bg-crimson/15 hover:bg-crimson hover:text-white text-crimson-bright font-mono text-[10px] font-bold shrink-0 transition disabled:opacity-45"
                          title="เพิ่มบอทในที่นั่งว่าง"
                        >
                          + บอท
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Clean 1-line Room Config Summary */}
              <div className="text-center font-body text-xs text-ivory/78">
                {deckSummaryLabel} ({activeWordTotal} คำ) • ถาม{" "}
                <span className="mono">{Math.round(timerSec / 60)}:00</span> • จับผิด{" "}
                {phase2Mode === "elapsed" ? (
                  "เท่าเวลาทาย"
                ) : (
                  <span className="mono">{Math.round(phase2ConfigSec / 60)}:00</span>
                )}{" "}
                • โหวต <span className="mono">{voteDurationSec}s</span>
              </div>

              {!isReady && (
                <p className="text-center font-heading text-xs font-bold text-ivory bg-crimson/25 border border-crimson/60 px-3 py-1.5 mx-auto">
                  ต้องการอีก {needed} คนเพื่อเริ่มเกม
                </p>
              )}
            </div>

            {/* Wide-Screen Briefing Poster (Tablet & PC ONLY — zero mobile impact) */}
            <aside className="ib-wide-only ib-wide-poster">
              <EyeKeyholeIcon width={78} />
              <div className="ib-wide-kicker">BRIEFING // ROOM {room.code}</div>
              <h2 className="ib-wide-title">
                IN<span>SI</span>DER
                <br />
                TABLE
              </h2>
              <p className="text-xs text-ivory/65 leading-relaxed">
                {isReady ? (
                  <>
                    สัดส่วนบทบาท:{" "}
                    <strong className="text-white">
                      1 Master • 1 Insider • {playerCount - 2} ชาวบ้าน
                    </strong>
                    {nextMasterPreview && (
                      <>
                        <br />
                        Master คนแรก:{" "}
                        <strong className="text-white">{nextMasterPreview.name}</strong>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    ชวนเพื่อนครบ <strong className="text-white">4 คน</strong>{" "}
                    เพื่อแจกไพ่บทบาท
                    <br />
                    หรือกด <strong className="text-white">⚙</strong> เพื่อเพิ่มบอทและตั้งค่าโต๊ะ
                  </>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <span className="ib-meta-pill red">{playerCount} / 8 SEATED</span>
                <span className="ib-meta-pill">P1 0{Math.round(timerSec / 60)}:00</span>
                <span className="ib-meta-pill">
                  P2 {phase2Mode === "elapsed" ? "ELAPSED" : `0${Math.round(phase2ConfigSec / 60)}:00`}
                </span>
                <span className="ib-meta-pill">VOTE {voteDurationSec}S</span>
              </div>
            </aside>
          </main>

          {/* Bottom Thumb-Zone Start CTA */}
          <footer className="ib-dock">
            {isHost ? (
              <button
                type="button"
                disabled={!isReady || busyAction}
                onClick={() => {
                  playTactileSound("stamp", soundEnabled);
                  vibrate(20, hapticsEnabled);
                  onAction("start_round");
                }}
                className="ib-primary-btn"
              >
                {!isReady
                  ? `รอเพื่อนอีก ${needed} คน (${playerCount}/4)`
                  : `แจกไพ่บทบาท & เริ่มเกม (${playerCount}/8)`}
              </button>
            ) : (
              <button type="button" disabled className="ib-primary-btn">
                รอ Host กดแจกไพ่บทบาท...
              </button>
            )}
          </footer>
        </div>
      </div>

      {/* Unified Settings & Host Table Controls Modal */}
      {lobbyMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLobbyMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-label="ตั้งค่าโต๊ะเกม"
            onClick={(e) => e.stopPropagation()}
            className="op-paper w-full max-w-md max-h-[88dvh] overflow-y-auto p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b-2 border-ink pb-3">
              <div>
                <div className="ib-card-kicker">
                  ตั้งค่า • ห้อง <span className="mono">{room.code}</span>
                </div>
                <h2 className="font-heading text-lg font-extrabold text-ink">
                  ตั้งค่าโต๊ะเกม
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLobbyMenuOpen(false)}
                className="ib-nav-btn ib-nav-btn--paper"
                aria-label="ปิดตั้งค่า"
              >
                ✕
              </button>
            </div>

            {/* Multi-select Deck Selection */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="ib-card-kicker">
                  หมวดคำศัพท์ ({activeWordTotal} คำ • เลือกได้หลายหมวด)
                </span>
                {!isHost ? (
                  <span className="font-body text-[11px] font-semibold text-ink-soft">
                    HOST เป็นผู้เลือก
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("card", soundEnabled);
                      onAction("set_deck", {
                        deck: "all",
                        decks: [...SPECIFIC_DECK_IDS],
                      });
                    }}
                    className={`font-heading text-[11px] font-bold px-2.5 py-0.5 border-2 transition disabled:opacity-50 ${
                      allDecksSelected
                        ? "border-ink bg-crimson text-white"
                        : "border-ink/40 text-ink hover:border-ink"
                    }`}
                  >
                    เลือกทั้งหมด
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5" role="group" aria-label="เลือกหมวดคำศัพท์">
                {LOBBY_DECKS.map((d) => {
                  const selected = activeDecks.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={!isHost || busyAction}
                      onClick={() => toggleLobbyDeck(d.id)}
                      className={`px-3 py-2 text-left border-2 flex items-center justify-between text-xs font-heading font-bold transition disabled:opacity-55 ${
                        selected
                          ? "bg-ink border-ink text-ivory shadow-[2px_2px_0_#D93829]"
                          : "bg-white border-ink/35 text-ink hover:border-ink"
                      }`}
                    >
                      <span>
                        {selected ? "✓ " : ""}
                        {d.name}{" "}
                        <span className="font-normal opacity-75">({getDeckCount(d.id)})</span>
                      </span>
                      <span className="font-body text-[11px] font-normal opacity-80">{d.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Timers & Master Mode */}
            <div className="flex flex-col gap-3 border-t border-ink/15 pt-3">
              <div>
                <span className="ib-card-kicker block mb-1">เวลาทายคำ (Phase 1)</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { sec: 180, label: "03:00" },
                    { sec: 300, label: "05:00" },
                    { sec: 420, label: "07:00" },
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => onAction("set_settings", { phase1DurationSec: opt.sec })}
                      className={`py-2 mono text-xs font-bold border-2 disabled:opacity-55 ${
                        timerSec === opt.sec
                          ? "bg-crimson border-ink text-white"
                          : "bg-white border-ink/35 text-ink hover:border-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="ib-card-kicker block mb-1">เวลาจับผิด (Phase 2)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!isHost || busyAction}
                    onClick={() => onAction("set_settings", { phase2Mode: "fixed", phase2ConfigSec: 180 })}
                    className={`py-2 text-xs font-heading font-bold border-2 disabled:opacity-55 ${
                      phase2Mode === "fixed"
                        ? "bg-crimson border-ink text-white"
                        : "bg-white border-ink/35 text-ink hover:border-ink"
                    }`}
                  >
                    กำหนดคงที่ ({Math.round(phase2ConfigSec / 60)}:00)
                  </button>
                  <button
                    type="button"
                    disabled={!isHost || busyAction}
                    onClick={() => onAction("set_settings", { phase2Mode: "elapsed" })}
                    className={`py-2 text-xs font-heading font-bold border-2 disabled:opacity-55 ${
                      phase2Mode === "elapsed"
                        ? "bg-crimson border-ink text-white"
                        : "bg-white border-ink/35 text-ink hover:border-ink"
                    }`}
                  >
                    เท่าเวลาทาย
                  </button>
                </div>
              </div>

              <div>
                <span className="ib-card-kicker block mb-1">เวลาโหวต</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[45, 60, 90].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => onAction("set_settings", { voteDurationSec: sec })}
                      className={`py-2 mono text-xs font-bold border-2 disabled:opacity-55 ${
                        voteDurationSec === sec
                          ? "bg-crimson border-ink text-white"
                          : "bg-white border-ink/35 text-ink hover:border-ink"
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="ib-card-kicker block mb-1">การเลือก Master</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!isHost || busyAction}
                    onClick={() => onAction("set_settings", { masterMode: "rotate" })}
                    className={`py-2 text-xs font-heading font-bold border-2 disabled:opacity-55 ${
                      masterMode === "rotate"
                        ? "bg-crimson border-ink text-white"
                        : "bg-white border-ink/35 text-ink hover:border-ink"
                    }`}
                  >
                    วนตามที่นั่ง
                  </button>
                  <button
                    type="button"
                    disabled={!isHost || busyAction}
                    onClick={() => onAction("set_settings", { masterMode: "random" })}
                    className={`py-2 text-xs font-heading font-bold border-2 disabled:opacity-55 ${
                      masterMode === "random"
                        ? "bg-crimson border-ink text-white"
                        : "bg-white border-ink/35 text-ink hover:border-ink"
                    }`}
                  >
                    สุ่มจากคนในโต๊ะ
                  </button>
                </div>
              </div>
            </div>

            {/* Host Seat & Bot Controls */}
            {isHost && (
              <div className="border-t border-ink/15 pt-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="ib-card-kicker">จัดการผู้เล่น & บอท</span>
                  {playerCount < 8 && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onAction("add_bot")}
                      className="px-2.5 py-1 bg-crimson border-2 border-ink text-white text-xs font-heading font-bold"
                    >
                      + เพิ่มบอท
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  {room.players.map((p, idx) => {
                    const kickCheck = validateKickTarget(
                      room.players,
                      currentPlayerId,
                      p.id,
                      room.hostId
                    );
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 bg-white border border-ink/25 px-2.5 py-1.5 text-xs text-ink"
                      >
                        <span className="font-heading font-bold truncate">
                          {idx + 1}. {p.name}
                          {p.isBot ? " (BOT)" : ""}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {idx > 0 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                onAction("move_seat", { targetId: p.id, direction: -1 })
                              }
                              aria-label={`เลื่อนที่นั่ง ${p.name} ขึ้น`}
                              className="px-2 py-1 border border-ink/30 text-ink font-bold hover:bg-ivory-mid"
                            >
                              ↑
                            </button>
                          )}
                          {idx < room.players.length - 1 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                onAction("move_seat", { targetId: p.id, direction: 1 })
                              }
                              aria-label={`เลื่อนที่นั่ง ${p.name} ลง`}
                              className="px-2 py-1 border border-ink/30 text-ink font-bold hover:bg-ivory-mid"
                            >
                              ↓
                            </button>
                          )}
                          {!p.isBot && p.id !== room.hostId && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => onAction("transfer_host", { targetId: p.id })}
                              title={`โอนสิทธิ์ Host ให้ ${p.name}`}
                              className="px-2 py-1 border border-ink/30 text-ink text-[10px] font-bold hover:bg-ivory-mid"
                            >
                              โอน Host
                            </button>
                          )}
                          {p.isBot ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => onAction("remove_bot", { targetId: p.id })}
                              className="px-2 py-1 border border-crimson text-crimson font-bold hover:bg-[#FDECEA]"
                            >
                              ลบ
                            </button>
                          ) : (
                            p.id !== currentPlayerId &&
                            p.id !== room.hostId && (
                              <button
                                type="button"
                                disabled={busyAction || !kickCheck.ok}
                                onClick={() => onAction("start_kick_vote", { targetId: p.id })}
                                className="px-2 py-1 border border-ink/30 text-ink-soft disabled:opacity-40"
                              >
                                เตะ
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Sound, Voice, Haptics, Table Audio, Training */}
            <div className="border-t border-ink/15 pt-3 flex flex-col gap-1.5">
              <span className="ib-card-kicker mb-1">เสียง & การแจ้งเตือน</span>
              <button
                type="button"
                onClick={onToggleSound}
                className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold"
              >
                <span>เสียงเอฟเฟกต์ (SFX)</span>
                <span className={`mono ${soundEnabled ? "text-crimson" : "text-ink-soft"}`}>
                  {soundEnabled ? "ON" : "OFF"}
                </span>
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
                <span className={`mono ${voiceEnabled ? "text-crimson" : "text-ink-soft"}`}>
                  {voiceEnabled ? "ON" : "OFF"}
                </span>
              </button>
              {voiceStatus.available && voiceStatus.voiceName && (
                <div className="flex items-center justify-between text-[11px] text-ink-soft px-1">
                  <span>พบเสียงไทย: {voiceStatus.voiceName}</span>
                  <button
                    type="button"
                    onClick={() => speakThaiAnnouncement("ทดสอบเสียงภาษาไทยครับ", true)}
                    className="underline text-ink font-semibold"
                  >
                    ทดสอบเสียง
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onToggleHaptics}
                className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold"
              >
                <span>สั่นเตือนเวลา</span>
                <span className={`mono ${hapticsEnabled ? "text-crimson" : "text-ink-soft"}`}>
                  {hapticsEnabled ? "ON" : "OFF"}
                </span>
              </button>
              <button
                type="button"
                onClick={onToggleTableAudio}
                className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold"
              >
                <span>โหมดเสียงวงโต๊ะ (ดังเฉพาะ Host/Master)</span>
                <span className={`mono ${tableAudioOnly ? "text-crimson" : "text-ink-soft"}`}>
                  {tableAudioOnly ? "ON" : "OFF"}
                </span>
              </button>
              <button
                type="button"
                onClick={onToggleTraining}
                className="px-3 py-2 bg-white border border-ink/25 text-ink flex justify-between text-xs font-heading font-bold"
              >
                <span>โหมดฝึกสอน</span>
                <span className={`mono ${trainingEnabled ? "text-crimson" : "text-ink-soft"}`}>
                  {trainingEnabled ? "ON" : "OFF"}
                </span>
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setLobbyMenuOpen(false);
                  setRulesOpen(true);
                }}
                className="flex-1 py-2.5 bg-ink text-ivory border-2 border-ink font-heading text-xs font-bold"
              >
                กติกาเกม
              </button>
              <button
                type="button"
                onClick={onLeaveLobby}
                className="flex-1 py-2.5 bg-white border-2 border-crimson text-crimson font-heading text-xs font-bold"
              >
                ออกจากห้อง
              </button>
            </div>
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
            <h2 className="font-heading text-xl font-extrabold text-ink">
              สแกนเพื่อเข้าโต๊ะ
            </h2>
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
                aria-label="ลิงก์เชิญเข้าห้อง"
                value={inviteUrl}
                className="flex-1 min-w-0 px-2.5 py-2 border border-ink/30 bg-white text-ink font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => copyInviteLink(true)}
                className="px-3 bg-ink text-ivory font-heading text-xs font-bold shrink-0"
              >
                {modalCopied ? "✓ คัดลอกแล้ว" : "คัดลอก"}
              </button>
            </div>
            <div className="w-full flex gap-2">
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="flex-1 py-2.5 bg-crimson text-white font-heading text-xs font-bold"
                >
                  แชร์ให้เพื่อน
                </button>
              )}
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="flex-1 py-2.5 border-2 border-ink text-ink font-heading text-xs font-bold"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
      <LandscapeGuard />
    </div>
  );
}
