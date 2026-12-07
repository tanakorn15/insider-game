"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { WORD_BANK } from "@/data/words";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  validateKickTarget,
} from "@/lib/roomRules";
import { playTactileSound } from "@/lib/sound";
import type { DeckId, MasterMode, PublicRoomState } from "@/lib/types";
import "@/app/room/[code]/lobby.css";

interface LobbyTabletopProps {
  room: PublicRoomState;
  currentPlayerId: string;
  nowMs: number;
  isHost: boolean;
  busyAction: boolean;
  soundEnabled: boolean;
  error: string | null;
  onToggleSound: () => void;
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

function LobbyDeckIcon({ id }: { id: DeckId }) {
  if (id === "all") {
    return (
      <svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <rect
          x="6"
          y="10"
          width="14"
          height="20"
          rx="2.5"
          transform="rotate(-12 13 20)"
          stroke="#D9A441"
          strokeWidth="1.5"
        />
        <rect
          x="20"
          y="10"
          width="14"
          height="20"
          rx="2.5"
          transform="rotate(12 27 20)"
          stroke="#D9A441"
          strokeWidth="1.5"
        />
        <rect
          x="13"
          y="8"
          width="14"
          height="22"
          rx="2.5"
          fill="#2c1217"
          stroke="#F2CA74"
          strokeWidth="1.6"
        />
        <polygon points="20,14 21.8,18.2 26,20 21.8,21.8 20,26 18.2,21.8 14,20 18.2,18.2" fill="#F2CA74" />
      </svg>
    );
  }
  if (id === "everyday") {
    return (
      <svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path
          d="M10 19 L14 10 H24 L28 19 Z"
          fill="#D9A441"
          fillOpacity="0.28"
          stroke="#1C1917"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M19 19 V30 M13 32 H25" stroke="#1C1917" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="31" cy="15" r="3.2" stroke="#966C20" strokeWidth="1.5" />
        <path d="M31 18.5 V29 M31 26 H34" stroke="#966C20" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "thai") {
    return (
      <svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path d="M18 7 L19.8 13 H16.2 Z" fill="#966C20" />
        <path
          d="M13 18 L18 12 L23 18 Z"
          fill="#D9A441"
          fillOpacity="0.32"
          stroke="#1C1917"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path
          d="M10 25 L18 17 L26 25 Z"
          fill="#D9A441"
          fillOpacity="0.2"
          stroke="#1C1917"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <rect x="12" y="25" width="12" height="7" stroke="#1C1917" strokeWidth="1.4" />
        <polygon points="31,9 32.3,12.5 35.8,13.8 32.3,15.1 31,18.6 29.7,15.1 26.2,13.8 29.7,12.5" fill="#D92B3A" />
      </svg>
    );
  }
  if (id === "places") {
    return (
      <svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <circle
          cx="19"
          cy="21"
          r="10"
          fill="#D9A441"
          fillOpacity="0.18"
          stroke="#1C1917"
          strokeWidth="1.6"
        />
        <ellipse
          cx="19"
          cy="21"
          rx="4.5"
          ry="10"
          stroke="#1C1917"
          strokeOpacity="0.7"
          strokeWidth="1.2"
        />
        <line
          x1="9"
          y1="21"
          x2="29"
          y2="21"
          stroke="#1C1917"
          strokeOpacity="0.7"
          strokeWidth="1.2"
        />
        <path d="M30 8 A4.5 4.5 0 1 0 34 14 A3.5 3.5 0 1 1 30 8 Z" fill="#966C20" />
      </svg>
    );
  }
  return (
    <svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle
        cx="20"
        cy="20"
        r="14"
        stroke="#D9A441"
        strokeOpacity="0.6"
        strokeWidth="1.3"
        strokeDasharray="10 4"
      />
      <path d="M10 20 Q20 12 30 20 Q20 28 10 20 Z" fill="#1E1B1A" stroke="#F2CA74" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="3.4" fill="#D92B3A" />
      <circle cx="20" cy="20" r="1.3" fill="#F4EFE6" />
    </svg>
  );
}

export function LobbyTabletop({
  room,
  currentPlayerId,
  nowMs,
  isHost,
  busyAction,
  soundEnabled,
  error,
  onToggleSound,
  onAction,
  onLeaveLobby,
}: LobbyTabletopProps) {
  const [mobileTab, setMobileTab] = useState<"seats" | "setup">("seats");
  const [copiedToast, setCopiedToast] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [modalCopied, setModalCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [summaryPulseKey, setSummaryPulseKey] = useState(0);

  const prevPlayersCountRef = useRef(room.players.length);
  const [newlyAddedId, setNewlyAddedId] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modalCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSettingsKeyRef = useRef<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/room/${room.code}`;
    setInviteUrl(url);
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");

    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: {
        dark: "#1C1917",
        light: "#FAF6EE",
      },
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
      if (modalCopyTimerRef.current) clearTimeout(modalCopyTimerRef.current);
    };
  }, []);

  const timerSec = room.phase1DurationSec || 300;
  const timerLabel = timerSec === 180 ? "03:00" : "05:00";
  const masterMode: MasterMode = room.masterMode ?? "rotate";
  const masterModeLabel =
    masterMode === "random" ? "สุ่มจากคนในโต๊ะ" : "สลับวน";

  // Pulse summary strip whenever deck, timer, or master mode changes
  const settingsKey = `${room.deck}:${timerSec}:${masterMode}`;
  useEffect(() => {
    if (prevSettingsKeyRef.current && prevSettingsKeyRef.current !== settingsKey) {
      setSummaryPulseKey((k) => k + 1);
    }
    prevSettingsKeyRef.current = settingsKey;
  }, [settingsKey]);

  // Animate newly joined seat placard
  useEffect(() => {
    if (room.players.length > prevPlayersCountRef.current) {
      const latest = room.players[room.players.length - 1];
      if (latest) setNewlyAddedId(latest.id);
    }
    prevPlayersCountRef.current = room.players.length;
  }, [room.players]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const slots = Array.from({ length: 8 }, (_, idx) => room.players[idx] ?? null);
  const playerCount = room.players.length;
  const isReady = playerCount >= 4;
  const needed = Math.max(0, 4 - playerCount);

  const selectedDeckMeta =
    LOBBY_DECKS.find((d) => d.id === room.deck) ?? LOBBY_DECKS[0];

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
  const selectedDeckCount = getDeckCount(selectedDeckMeta.id);

  function copyInviteLink(fromModal = false) {
    const url = inviteUrl || `${window.location.origin}/room/${room.code}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    } else {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        // Ignore clipboard errors
      }
    }
    playTactileSound("stamp", soundEnabled);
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

  function handleCopyCode() {
    copyInviteLink(false);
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
      // User dismissed share sheet
    }
  }

  function handleSelectDeck(deckId: DeckId) {
    if (!isHost || busyAction) return;
    playTactileSound("card", soundEnabled);
    onAction("set_deck", { deck: deckId });
  }

  function handleSelectTimer(sec: 300 | 180) {
    if (!isHost || busyAction || timerSec === sec) return;
    playTactileSound("rustle", soundEnabled);
    onAction("set_settings", { phase1DurationSec: sec });
  }

  function handleSelectMasterMode(mode: MasterMode) {
    if (!isHost || busyAction || masterMode === mode) return;
    playTactileSound("rustle", soundEnabled);
    onAction("set_settings", { masterMode: mode });
  }

  function handleStartRound() {
    if (!isHost || !isReady || busyAction) return;
    playTactileSound("shuffle", soundEnabled);
    onAction("start_round");
  }

  function renderCtaButton() {
    if (!isHost) {
      return (
        <button
          type="button"
          disabled
          className="cta-btn-base btn-deal-locked"
        >
          <span className="cta-main-text font-heading">
            รอ Host กดแจกไพ่บทบาท &amp; เริ่มเกม...
          </span>
          <span className="cta-subtext font-mono-jb">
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
        className={`cta-btn-base ${
          isReady ? "btn-deal-ready" : "btn-deal-locked"
        }`}
      >
        <span className="cta-main-text font-heading">
          {busyAction
            ? "กำลังแจกไพ่บทบาท..."
            : isReady
            ? "แจกไพ่บทบาท & เริ่มเกม"
            : `รอเพื่อนอีก ${needed} คน...`}
        </span>
        <span className="cta-subtext font-mono-jb">
          {isReady
            ? `พร้อมเริ่มเกม • ${playerCount} / 8 คน`
            : "ต้องการขั้นต่ำ 4 คนเพื่อเริ่มเกม"}
        </span>
      </button>
    );
  }

  return (
    <main className="lobby-placards-root">
      <div className="lobby-felt-grain" aria-hidden="true" />

      <div className="lobby-shell">
        {/* ================================================================
             1. TOP HEADER BAR
             ================================================================ */}
        <header className="lobby-top-header">
          <div className="lobby-brand-left">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => {
                playTactileSound("rustle", soundEnabled);
                onLeaveLobby();
              }}
              className="lobby-back-btn"
              title="ออกจากโต๊ะและกลับไปหน้าหลัก"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
              <span>กลับหน้าหลัก</span>
            </button>

            <div className="lobby-brand-wrap">
              <h1 className="lobby-brand-title font-heading">
                <span>INSIDER</span>
                <span className="lobby-brand-slash font-mono-jb">//</span>
                <span className="lobby-brand-sub-title">โต๊ะเตรียมเกม</span>
              </h1>
              <p className="header-subtitle">
                บอร์ดเกมทายคำจับผิด • 4–8 คน • Case #{String(room.caseNumber).padStart(3, "0")}
              </p>
            </div>
          </div>

          <div className="lobby-header-tools">
            <button
              type="button"
              onClick={() => {
                playTactileSound("rustle", !soundEnabled);
                onToggleSound();
              }}
              className={`lobby-sfx-btn font-mono-jb ${
                soundEnabled ? "" : "is-muted"
              }`}
              title="เปิด/ปิดเสียงเอฟเฟกต์"
            >
              <span>{soundEnabled ? "เสียง ON" : "เสียง OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setShareModalOpen(true);
              }}
              className="lobby-share-btn"
              title="แชร์ลิงก์ห้องและ QR Code"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <path d="M14 14h3v3h-3zM17 17h4v4h-4zM14 20h1M20 14h1" />
              </svg>
              <span>แชร์ / QR</span>
            </button>

            <div className="room-ticket-wrap">
              <button
                type="button"
                onClick={handleCopyCode}
                className="room-ticket"
                title="คลิกเพื่อคัดลอกลิงก์เชิญเข้าห้อง"
              >
                <span className="room-ticket-label">รหัสห้อง:</span>
                <span className="room-ticket-code font-mono-jb">
                  {room.code}
                </span>
                <svg
                  className="room-ticket-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              </button>

              {copiedToast && (
                <span className="copied-toast font-mono-jb animate-stamp">
                  ✓ คัดลอกลิงก์ห้อง {room.code} แล้ว!
                </span>
              )}
            </div>
          </div>
        </header>

        {error && (
          <div className="lobby-error-banner" role="alert">
            {error}
          </div>
        )}

        {showSystemNotice && (
          <div className="lobby-status-banner is-notice" role="status">
            <span>📣 {room.systemNotice}</span>
          </div>
        )}

        {activeKickVote && (
          <div className="lobby-status-banner is-kick-vote" role="dialog" aria-label="โหวตเตะผู้เล่น">
            <div>
              <span>
                🚨 <strong>{activeKickVote.initiatedByName}</strong> เสนอโหวตเตะ{" "}
                <strong>{activeKickVote.targetName}</strong>{" "}
                <span className="font-mono-jb" style={{ color: "#F2CA74" }}>
                  ({activeKickVote.yesIds.length}/{kickMajority} เสียง •{" "}
                  {kickSecLeft}s)
                </span>
              </span>
            </div>
            <div className="banner-btn-group">
              {canVoteKickNow ? (
                <>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("stamp", soundEnabled);
                      onAction("cast_kick_vote", { approve: true });
                    }}
                    className="banner-btn is-yes"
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
                    className="banner-btn is-no"
                  >
                    ✗ ไม่เห็นด้วย
                  </button>
                </>
              ) : activeKickVote.targetId === currentPlayerId ? (
                <span className="font-mono-jb" style={{ fontSize: "11px", color: "#FECACA" }}>
                  กำลังโหวตเกี่ยวกับคุณ...
                </span>
              ) : (
                <span className="font-mono-jb" style={{ fontSize: "11px", color: "#FDE68A" }}>
                  ✓ คุณลงคะแนนแล้ว — รอเพื่อนที่เหลือ
                </span>
              )}
            </div>
          </div>
        )}

        {/* ================================================================
             MOBILE PORTRAIT ONLY: 2-TAB DOSSIER SWITCHER
             ================================================================ */}
        <div className="mp-only mp-tabs-bar">
          <button
            type="button"
            onClick={() => {
              setMobileTab("seats");
              playTactileSound("rustle", soundEnabled);
            }}
            className={`mp-tab-btn ${
              mobileTab === "seats" ? "is-active" : ""
            }`}
          >
            🪑 ที่นั่งในโต๊ะ ({playerCount}/8)
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileTab("setup");
              playTactileSound("rustle", soundEnabled);
            }}
            className={`mp-tab-btn ${
              mobileTab === "setup" ? "is-active" : ""
            }`}
          >
            🃏 กองไพ่ &amp; ตั้งค่า
          </button>
        </div>

        {/* ================================================================
             2. MAIN 2-COLUMN ARCHITECTURE (2x4 PLACARDS + WIDE SETUP)
             ================================================================ */}
        <div className="lobby-columns">
          {/* LEFT COLUMN: 2x4 LARGE SEAT PLACARDS + SUMMARY STRIP */}
          <section
            className={`col-seats ${
              mobileTab !== "seats" ? "mp-hidden" : ""
            }`}
          >
            <div className="seats-header-row">
              <div className="seats-count-group">
                <span className="seats-brass-dot" />
                <span className="seats-count-label">
                  ผู้เล่นในโต๊ะ:{" "}
                  <span className="seats-count-num font-mono-jb">
                    {playerCount} / 8 คน
                  </span>
                </span>
              </div>

              <div className="seats-header-actions">
                {isHost && playerCount < 8 && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      playTactileSound("card", soundEnabled);
                      onAction("add_bot");
                    }}
                    className="add-bot-header-btn"
                    title="เพิ่มบอทอัตโนมัติในที่นั่งว่าง"
                  >
                    + เพิ่มบอท
                  </button>
                )}

                <span
                  className={`role-dist-pill font-mono-jb ${
                    isReady ? "is-ready" : "is-waiting"
                  }`}
                >
                  {isReady
                    ? `1 Master · 1 Insider · ${playerCount - 2} ชาวบ้าน`
                    : `ต้องการอีก ${needed} คน`}
                </span>
              </div>
            </div>

            {/* 2x4 Grid of Large Tactile Seat Placards */}
            <div className="placards-scroll">
              <div className="placards-grid">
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
                      ? "เจ้าโต๊ะ"
                      : "พร้อมเล่น";

                    return (
                      <div
                        key={player.id}
                        className={`seat-placard ${
                          player.id === newlyAddedId ? "animate-seat-pop" : ""
                        }`}
                      >
                        <div className="placard-left">
                          <div
                            className={`placard-avatar font-heading ${
                              isBot ? "is-bot" : ""
                            }`}
                          >
                            <span>{isBot ? "🤖" : initial}</span>
                            <span
                              className="placard-ready-dot"
                              title="พร้อมเล่น"
                            />
                          </div>
                          <div className="placard-info">
                            <div className="placard-name-row">
                              <span className="placard-name font-heading">
                                {player.name}
                              </span>
                              {isBot && (
                                <span className="placard-bot-badge font-mono-jb">
                                  BOT
                                </span>
                              )}
                              {isSlotHost && (
                                <span className="placard-host-badge font-mono-jb">
                                  👑 HOST
                                </span>
                              )}
                              {isYou && (
                                <span className="placard-you-badge font-mono-jb">
                                  คุณ
                                </span>
                              )}
                            </div>
                            <span className="placard-sub">{subLabel}</span>
                          </div>
                        </div>

                        <div className="placard-right-tools">
                          {isBot && isHost ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                playTactileSound("rustle", soundEnabled);
                                onAction("remove_bot", { targetId: player.id });
                              }}
                              className="placard-icon-btn"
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
                                  className="placard-icon-btn"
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
                          ) : (
                            <div
                              className="placard-card-mini"
                              title={
                                isSlotHost
                                  ? "เจ้าโต๊ะ (ไม่สามารถเตะได้)"
                                  : "ไพ่บทบาทคว่ำหน้า"
                              }
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                style={{ position: "relative", zIndex: 1 }}
                                aria-hidden="true"
                              >
                                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
                                <circle cx="12" cy="12" r="2.5" fill="currentColor" />
                              </svg>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={`empty-${seatNum}`} className="seat-placard-empty">
                      <div className="placard-left">
                        <div className="placard-avatar-empty font-mono-jb">
                          #{seatNum}
                        </div>
                        <div className="placard-info">
                          <span className="placard-name-empty">
                            ที่นั่งว่าง #{seatNum}
                          </span>
                          <span className="placard-sub-empty">
                            {isHost ? "รอผู้เล่น หรือเพิ่มบอท" : "รอผู้เล่นเข้าร่วม"}
                          </span>
                        </div>
                      </div>
                      {isHost ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => {
                            playTactileSound("card", soundEnabled);
                            onAction("add_bot");
                          }}
                          className="add-bot-seat-btn"
                          title="เพิ่มบอทลงในที่นั่งนี้"
                        >
                          + บอท
                        </button>
                      ) : (
                        <div className="placard-card-mini-empty" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Compact Tabletop Summary Strip */}
            <div
              key={summaryPulseKey}
              className={`summary-strip ${
                summaryPulseKey > 0 ? "animate-summary-pulse" : ""
              }`}
            >
              <div className="summary-deck-left">
                <div className="summary-deck-icon">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <rect x="4" y="3" width="13" height="17" rx="2" />
                    <path d="M9 7h6M9 11h6" />
                  </svg>
                </div>
                <div style={{ minWidth: 0 }}>
                  <span className="summary-deck-kicker font-mono-jb">
                    สำรับที่วางบนโต๊ะ
                  </span>
                  <strong className="summary-deck-text">
                    {selectedDeckMeta.name} ({selectedDeckCount} ใบ)
                  </strong>
                </div>
              </div>

              <div className="summary-meta-right">
                <div className="summary-timer-chip">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M6 2h12M6 22h12M7 2v4a5 5 0 0 0 5 5 5 5 0 0 0 5-5V2M7 22v-4a5 5 0 0 1 5-5 5 5 0 0 1 5 5v4" />
                  </svg>
                  <span className="summary-timer-text font-mono-jb">
                    {timerLabel}
                  </span>
                </div>
                <span className="summary-master-badge">{masterModeLabel}</span>
              </div>
            </div>
          </section>

          {/* RIGHT COLUMN: DECK SELECTION + SETTINGS + CTA */}
          <section
            className={`col-setup ${
              mobileTab !== "setup" ? "mp-hidden" : ""
            }`}
          >
            <div className="setup-header-row">
              <h2 className="setup-heading font-heading">
                <span style={{ color: "#D9A441" }}>✦</span>
                <span>เลือกสำรับคำศัพท์</span>
              </h2>
              <span className="setup-kicker font-mono-jb">
                {isHost ? "5 PHYSICAL DECKS" : "HOST เป็นผู้เลือก"}
              </span>
            </div>

            <div className="setup-scroll">
              {/* 5 Physical Decks Grid */}
              <div className="decks-grid">
                {LOBBY_DECKS.map((deckOpt) => {
                  const isSelected = room.deck === deckOpt.id;
                  const count = getDeckCount(deckOpt.id);
                  const classes = [
                    "deck-card",
                    deckOpt.obsidian ? "deck-card-obsidian" : "deck-card-ivory",
                    deckOpt.featured ? "deck-featured" : "",
                    isSelected ? "is-selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  if (deckOpt.featured) {
                    return (
                      <button
                        key={deckOpt.id}
                        type="button"
                        disabled={!isHost || busyAction}
                        onClick={() => handleSelectDeck(deckOpt.id)}
                        aria-pressed={isSelected}
                        className={classes}
                      >
                        <div className="deck-featured-row">
                          <div className="deck-featured-left">
                            <div className="deck-icon-featured">
                              <LobbyDeckIcon id={deckOpt.id} />
                            </div>
                            <div>
                              <div className="deck-title-row">
                                <span className="deck-title-featured font-heading">
                                  {deckOpt.name}
                                </span>
                                {isSelected && (
                                  <span className="deck-active-stamp font-mono-jb">
                                    ✓ เลือกอยู่
                                  </span>
                                )}
                              </div>
                              <p className="deck-desc is-featured">
                                {deckOpt.desc}
                              </p>
                            </div>
                          </div>
                          <span className="deck-count-badge is-featured font-mono-jb">
                            {count} ใบ
                          </span>
                        </div>
                      </button>
                    );
                  }

                  return (
                    <button
                      key={deckOpt.id}
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectDeck(deckOpt.id)}
                      aria-pressed={isSelected}
                      className={classes}
                    >
                      <div className="deck-top-row">
                        <div
                          className={`deck-icon-box ${
                            deckOpt.obsidian ? "is-obsidian" : ""
                          }`}
                        >
                          <LobbyDeckIcon id={deckOpt.id} />
                        </div>
                        <div className="deck-badges-right">
                          {isSelected && (
                            <span
                              className={`deck-active-stamp font-mono-jb ${
                                deckOpt.obsidian ? "is-obsidian" : ""
                              }`}
                            >
                              ✓ เลือกอยู่
                            </span>
                          )}
                          <span
                            className={`deck-count-badge font-mono-jb ${
                              deckOpt.obsidian ? "is-obsidian" : ""
                            }`}
                          >
                            {count} ใบ
                          </span>
                        </div>
                      </div>
                      <div>
                        <span className="deck-title-std font-heading">
                          {deckOpt.name}
                        </span>
                        <p
                          className={`deck-desc ${
                            deckOpt.obsidian ? "is-obsidian" : ""
                          }`}
                        >
                          {deckOpt.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Settings Panel */}
              <div className="settings-panel">
                <div className="setting-row">
                  <span className="setting-row-label">
                    <span style={{ color: "#D9A441" }}>⏳</span> เวลาทาย:
                  </span>
                  <div className="setting-pills-group">
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectTimer(300)}
                      className={`setting-pill font-mono-jb ${
                        timerSec === 300 ? "is-active" : ""
                      }`}
                    >
                      05:00
                    </button>
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectTimer(180)}
                      className={`setting-pill font-mono-jb ${
                        timerSec === 180 ? "is-active" : ""
                      }`}
                    >
                      03:00
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span className="setting-row-label">
                    <span style={{ color: "#D9A441" }}>👑</span> Master:
                  </span>
                  <div className="setting-pills-group">
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectMasterMode("random")}
                      className={`setting-pill ${
                        masterMode === "random" ? "is-active" : ""
                      }`}
                    >
                      สุ่มจากคนในโต๊ะ
                    </button>
                    <button
                      type="button"
                      disabled={!isHost || busyAction}
                      onClick={() => handleSelectMasterMode("rotate")}
                      className={`setting-pill ${
                        masterMode === "rotate" ? "is-active" : ""
                      }`}
                    >
                      สลับวน
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Primary 3D Tabletop CTA Button (PC / Tablet / Mobile Landscape) */}
            <div className="desktop-cta-wrap">{renderCtaButton()}</div>
          </section>
        </div>
      </div>

      {/* ====================================================================
           MOBILE PORTRAIT ONLY: STICKY THUMB-ZONE BOTTOM TRAY
           ==================================================================== */}
      <footer className="mp-only mp-sticky-tray">{renderCtaButton()}</footer>

      {/* ====================================================================
           SHARE ROOM MODAL (URL + SCANNABLE QR CODE)
           ==================================================================== */}
      {shareModalOpen && (
        <div
          className="share-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="แชร์ลิงก์และ QR Code ห้องเกม"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareModalOpen(false);
          }}
        >
          <div className="share-modal-card">
            <div className="share-modal-head">
              <div>
                <span className="share-modal-kicker font-mono-jb">
                  INVITE PLAYERS • ROOM {room.code}
                </span>
                <h3 className="share-modal-title font-heading">
                  เชิญเพื่อนเข้าร่วมโต๊ะ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="share-modal-close"
                aria-label="ปิดหน้าต่างแชร์"
              >
                ✕
              </button>
            </div>

            <div className="share-qr-box">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code สำหรับเข้าห้อง ${room.code}`}
                  className="share-qr-img"
                />
              ) : (
                <div className="share-qr-loading font-mono-jb">
                  กำลังสร้าง QR...
                </div>
              )}
              <div className="share-room-code-pill font-mono-jb">
                รหัสห้อง: <strong>{room.code}</strong>
              </div>
              <span className="share-qr-hint">
                สแกน QR Code ด้วยกล้องมือถือเพื่อเข้าห้องทันที
              </span>
            </div>

            <div className="share-url-wrap">
              <label className="share-url-label font-mono-jb" htmlFor="shareRoomUrlInput">
                ลิงก์เชิญเข้าห้อง (URL)
              </label>
              <div className="share-url-row">
                <input
                  id="shareRoomUrlInput"
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="share-url-input font-mono-jb"
                />
                <button
                  type="button"
                  onClick={() => copyInviteLink(true)}
                  className={`share-copy-btn ${modalCopied ? "is-copied" : ""}`}
                >
                  {modalCopied ? "✓ คัดลอกแล้ว" : "📋 คัดลอก"}
                </button>
              </div>
            </div>

            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="share-native-btn font-heading"
              >
                <span>📤</span>
                <span>แชร์ลิงก์ผ่านแอปอื่น</span>
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
