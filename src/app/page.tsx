"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import { playTactileSound } from "@/lib/sound";
import type { DeckId } from "@/lib/types";
import "./home.css";

type HeroRole = "master" | "insider" | "commoner";

const HERO_ROLE_INFO: Record<
  HeroRole,
  { badge: string; badgeClass: string; text: string }
> = {
  master: {
    badge: "MASTER",
    badgeClass: "role-caption-badge--master",
    text: "มาสเตอร์: ผู้กุมคำลับและตอบ ใช่ / ไม่ใช่",
  },
  insider: {
    badge: "INSIDER",
    badgeClass: "role-caption-badge--insider",
    text: "อินไซเดอร์: แฝงตัวรู้คำตอบ แต่ห้ามให้ใครจับได้",
  },
  commoner: {
    badge: "COMMONER",
    badgeClass: "role-caption-badge--commoner",
    text: "ชาวบ้าน: ช่วยกันถามหาคำลับ แล้วโหวตจับผิด",
  },
};

function getDeckCount(deckId: DeckId): number {
  if (deckId === "all") return WORD_BANK.length;
  return WORD_BANK.filter((entry) => entry.deck === deckId).length;
}

export default function HomePage() {
  const router = useRouter();
  const nicknameInputRef = useRef<HTMLInputElement>(null);

  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [deck, setDeck] = useState<DeckId>("all");
  const [activeRole, setActiveRole] = useState<HeroRole>("insider");
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [nicknameError, setNicknameError] = useState(false);
  const [shakeIdentity, setShakeIdentity] = useState(false);
  const [apiError, setApiError] = useState("");
  const [loading, setLoading] = useState<"create" | "join" | null>(null);

  useEffect(() => {
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setPlayerName(savedName);

    const savedSound = localStorage.getItem("insider_sfx");
    if (savedSound === "off") setSoundEnabled(false);

    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get("join");
    if (joinParam) {
      setRoomCode(joinParam.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
    }
  }, []);

  const trimmedName = playerName.trim();
  const previewInitial =
    trimmedName.length > 0 ? Array.from(trimmedName)[0].toUpperCase() : "?";
  const previewLabel = trimmedName.length > 0 ? trimmedName : "ผู้เล่นใหม่";

  const selectedDeckMeta = DECK_LABELS[deck];
  const selectedDeckCount = getDeckCount(deck);
  const roleInfo = HERO_ROLE_INFO[activeRole];

  function toggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem("insider_sfx", next ? "on" : "off");
    if (next) playTactileSound("card", true);
  }

  function selectHeroRole(role: HeroRole, withSound: boolean) {
    setActiveRole(role);
    if (withSound) playTactileSound("card", soundEnabled);
  }

  function selectDeck(deckId: DeckId) {
    setDeck(deckId);
    setApiError("");
    playTactileSound("card", soundEnabled);
  }

  function validateNickname(): string | null {
    const clean = playerName.trim();
    if (!clean) {
      setNicknameError(true);
      setShakeIdentity(false);
      requestAnimationFrame(() => setShakeIdentity(true));
      playTactileSound("error", soundEnabled);
      nicknameInputRef.current?.focus();
      return null;
    }
    setNicknameError(false);
    return clean;
  }

  async function handleCreate() {
    setApiError("");
    const cleanName = validateNickname();
    if (!cleanName) return;

    playTactileSound("stamp", soundEnabled);
    setLoading("create");
    try {
      const res = await fetch("/api/room/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: cleanName, deck }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "สร้างห้องไม่สำเร็จ");

      localStorage.setItem("insider_player_name", cleanName);
      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({ playerId: data.playerId, playerToken: data.playerToken })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      playTactileSound("error", soundEnabled);
      setLoading(null);
    }
  }

  async function handleJoin() {
    setApiError("");
    const cleanName = validateNickname();
    if (!cleanName) return;

    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode) {
      setApiError("กรุณากรอกรหัสห้องจากเพื่อนก่อนเข้าร่วม");
      playTactileSound("error", soundEnabled);
      return;
    }

    playTactileSound("stamp", soundEnabled);
    setLoading("join");
    try {
      const existingRaw = localStorage.getItem(`insider_session_${cleanCode}`);
      const existing = existingRaw ? JSON.parse(existingRaw) : null;

      const res = await fetch("/api/room/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: cleanCode,
          playerName: cleanName,
          playerId: existing?.playerId,
          playerToken: existing?.playerToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เข้าห้องไม่สำเร็จ");

      localStorage.setItem("insider_player_name", cleanName);
      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({ playerId: data.playerId, playerToken: data.playerToken })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      playTactileSound("error", soundEnabled);
      setLoading(null);
    }
  }

  return (
    <div className="home-surface">
      <div className="felt-grain" aria-hidden="true" />
      <div className="home-vignette" aria-hidden="true" />

      <main className="playmat-frame">
        {/* Decorative Brass Corner Brackets */}
        <span className="corner-bracket corner-tl" aria-hidden="true" />
        <span className="corner-bracket corner-tr" aria-hidden="true" />
        <span className="corner-bracket corner-bl" aria-hidden="true" />
        <span className="corner-bracket corner-br" aria-hidden="true" />

        {/* ==================== TOP PLAYMAT HEADER BAR ==================== */}
        <header className="home-header">
          <div style={{ minWidth: 0 }}>
            <div className="home-status-row">
              <span className="brass-dot" />
              <span className="home-kicker font-mono-jb">
                DISCORD VOICE TABLETOP
              </span>
            </div>
            <h1 className="home-title font-display">
              INSIDER{" "}
              <span className="home-title-slash font-mono-jb">//</span>{" "}
              TABLETOP BRIEFING
            </h1>
            <p className="home-subtitle">
              บอร์ดเกมจับไต๋สำหรับคุยเสียงผ่าน Discord — ไร้จอกลาง
            </p>
          </div>

          <button
            type="button"
            onClick={toggleSound}
            className="sfx-btn font-mono-jb"
            title="เปิด/ปิดเสียงเอฟเฟกต์ไพ่และตราประทับ"
          >
            {soundEnabled ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#D9A441"
                strokeWidth="2"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path
                  d="M19.07 4.93a10 10 0 0 1 0 14.14"
                  strokeOpacity="0.55"
                />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="rgba(244,239,230,0.45)"
                strokeWidth="2"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            )}
            <span>{soundEnabled ? "SFX: ON" : "SFX: OFF"}</span>
          </button>
        </header>

        {/* ==================== 2-COLUMN TABLETOP SPREAD ==================== */}
        <div className="home-spread-grid">
          {/* LEFT COLUMN: VISUAL STORYTELLING + IDENTITY + JOIN TICKET */}
          <section className="home-col-left">
            {/* 1. HERO ILLUSTRATED CENTERPIECE */}
            <div className="home-hero-box">
              <div className="hero-top-meta font-mono-jb">
                <span>3 ROLES • 1 SECRET WORD</span>
                <span className="hero-hint-desktop">แตะไพ่เพื่อดูบทบาท</span>
              </div>

              <svg
                viewBox="0 0 460 255"
                className="hero-svg"
                role="img"
                aria-label="ภาพประกอบโต๊ะบอร์ดเกม Insider แสดงไพ่บทบาท 3 ใบ ได้แก่ Master, Insider และ Commoner พร้อมนาฬิกาทรายทองเหลือง"
              >
                <defs>
                  <filter
                    id="cardShadow"
                    x="-20%"
                    y="-15%"
                    width="145%"
                    height="145%"
                  >
                    <feDropShadow
                      dx="0"
                      dy="10"
                      stdDeviation="7"
                      floodColor="#050102"
                      floodOpacity="0.72"
                    />
                  </filter>
                  <linearGradient
                    id="ivoryGrad"
                    x1="0%"
                    y1="0%"
                    x2="0%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor="#FAF6EE" />
                    <stop offset="100%" stopColor="#E7DEC9" />
                  </linearGradient>
                  <linearGradient
                    id="insiderGrad"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor="#C82230" />
                    <stop offset="52%" stopColor="#89131E" />
                    <stop offset="100%" stopColor="#211618" />
                  </linearGradient>
                  <linearGradient
                    id="brassGrad"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="0%"
                  >
                    <stop offset="0%" stopColor="#9A6D1F" />
                    <stop offset="35%" stopColor="#F2CA74" />
                    <stop offset="65%" stopColor="#D9A441" />
                    <stop offset="100%" stopColor="#875D18" />
                  </linearGradient>
                  <radialGradient id="lampPool" cx="50%" cy="55%" r="50%">
                    <stop offset="0%" stopColor="#D9A441" stopOpacity="0.22" />
                    <stop offset="65%" stopColor="#D92B3A" stopOpacity="0.06" />
                    <stop offset="100%" stopColor="#100507" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="waxSealGrad" cx="35%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#F04352" />
                    <stop offset="65%" stopColor="#B01825" />
                    <stop offset="100%" stopColor="#690B13" />
                  </radialGradient>
                </defs>

                {/* Playmat Elliptical Markings & Warm Overhead Spotlight Pool */}
                <ellipse cx="220" cy="145" rx="205" ry="96" fill="url(#lampPool)" />
                <ellipse
                  cx="220"
                  cy="148"
                  rx="194"
                  ry="86"
                  fill="none"
                  stroke="#D9A441"
                  strokeOpacity="0.18"
                  strokeWidth="1"
                  strokeDasharray="4 6"
                />
                <ellipse
                  cx="220"
                  cy="148"
                  rx="176"
                  ry="74"
                  fill="none"
                  stroke="#D9A441"
                  strokeOpacity="0.1"
                  strokeWidth="1"
                />

                {/* Peeking CLASSIFIED Secret Word Slip tucked bottom-left */}
                <g
                  transform="translate(26, 178) rotate(-11)"
                  filter="url(#cardShadow)"
                >
                  <rect
                    x="0"
                    y="0"
                    width="94"
                    height="52"
                    rx="4"
                    fill="#EFE7D6"
                    stroke="#CBBFA9"
                    strokeWidth="1"
                  />
                  <line
                    x1="10"
                    y1="14"
                    x2="54"
                    y2="14"
                    stroke="#1C1917"
                    strokeOpacity="0.2"
                    strokeWidth="2"
                  />
                  <line
                    x1="10"
                    y1="22"
                    x2="72"
                    y2="22"
                    stroke="#1C1917"
                    strokeOpacity="0.15"
                    strokeWidth="1.5"
                  />
                  <line
                    x1="10"
                    y1="30"
                    x2="62"
                    y2="30"
                    stroke="#1C1917"
                    strokeOpacity="0.15"
                    strokeWidth="1.5"
                  />
                  <g transform="translate(12, 26) rotate(-5)">
                    <rect
                      x="0"
                      y="0"
                      width="66"
                      height="17"
                      rx="2"
                      fill="none"
                      stroke="#D92B3A"
                      strokeWidth="1.5"
                      strokeOpacity="0.85"
                    />
                    <text
                      x="33"
                      y="12"
                      textAnchor="middle"
                      fill="#D92B3A"
                      fontFamily="var(--font-jetbrains), monospace"
                      fontSize="8.5"
                      fontWeight="700"
                      letterSpacing="1.2"
                    >
                      CLASSIFIED
                    </text>
                  </g>
                </g>

                {/* Vintage Brass Hourglass on Coaster */}
                <g transform="translate(332, 66)">
                  <ellipse
                    cx="52"
                    cy="136"
                    rx="46"
                    ry="15"
                    fill="#050102"
                    fillOpacity="0.65"
                  />
                  <ellipse
                    cx="52"
                    cy="131"
                    rx="44"
                    ry="14"
                    fill="#1C0C10"
                    stroke="url(#brassGrad)"
                    strokeWidth="2"
                  />
                  <ellipse
                    cx="52"
                    cy="131"
                    rx="36"
                    ry="10.5"
                    fill="none"
                    stroke="#D9A441"
                    strokeOpacity="0.4"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx="52"
                    cy="70"
                    r="34"
                    fill="#D9A441"
                    fillOpacity="0.12"
                    className="hourglass-ambient"
                  />
                  <rect
                    x="24"
                    y="16"
                    width="3.5"
                    height="108"
                    rx="1.5"
                    fill="url(#brassGrad)"
                  />
                  <rect
                    x="76.5"
                    y="16"
                    width="3.5"
                    height="108"
                    rx="1.5"
                    fill="url(#brassGrad)"
                  />
                  <path
                    d="M31 19 H73 C73 45 55 61 55 70 C55 79 73 95 73 121 H31 C31 95 49 79 49 70 C49 61 31 45 31 19 Z"
                    fill="#1D0F12"
                    fillOpacity="0.58"
                    stroke="#F4EFE6"
                    strokeOpacity="0.45"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M36 37 Q52 41 68 37 C66 50 54 60 52 67 C50 60 38 50 36 37 Z"
                    fill="#E3B354"
                    fillOpacity="0.92"
                  />
                  <path
                    d="M34 120 C38 106 46 98 52 96 C58 98 66 106 70 120 Z"
                    fill="#D9A441"
                    fillOpacity="0.94"
                  />
                  <line
                    x1="52"
                    y1="68"
                    x2="52"
                    y2="102"
                    stroke="#F2CA74"
                    strokeOpacity="0.35"
                    strokeWidth="1.2"
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx="52"
                    cy="70"
                    r="1.4"
                    fill="#F2CA74"
                    className="sand-grain-1"
                  />
                  <circle
                    cx="51.5"
                    cy="70"
                    r="1.1"
                    fill="#D9A441"
                    className="sand-grain-2"
                  />
                  <circle
                    cx="52.5"
                    cy="70"
                    r="1.3"
                    fill="#FFF1C2"
                    className="sand-grain-3"
                  />
                  <path
                    d="M37 25 C37 40 45 51 48 58"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity="0.35"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M37 115 C37 101 44 90 48 82"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity="0.25"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                  <rect
                    x="20"
                    y="10"
                    width="64"
                    height="7"
                    rx="3"
                    fill="url(#brassGrad)"
                  />
                  <rect
                    x="25"
                    y="17"
                    width="54"
                    height="3"
                    rx="1"
                    fill="#7D5615"
                  />
                  <rect
                    x="25"
                    y="120"
                    width="54"
                    height="3"
                    rx="1"
                    fill="#7D5615"
                  />
                  <rect
                    x="20"
                    y="123"
                    width="64"
                    height="8"
                    rx="3"
                    fill="url(#brassGrad)"
                  />
                  <circle cx="52" cy="8" r="3" fill="#F2CA74" />
                </g>

                {/* LEFT CARD: MASTER */}
                <g
                  id="roleCardMaster"
                  className={`hero-card-group ${
                    activeRole === "master" ? "is-active" : ""
                  }`}
                  tabIndex={0}
                  role="button"
                  aria-label="ไพ่บทบาท Master: ผู้กุมคำลับและตอบ ใช่ หรือ ไม่ใช่"
                  filter="url(#cardShadow)"
                  onMouseEnter={() => selectHeroRole("master", false)}
                  onClick={() => selectHeroRole("master", true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      selectHeroRole("master", true);
                    }
                  }}
                >
                  <g transform="translate(56, 48) rotate(-13 56 82)">
                    <rect
                      className="card-active-ring"
                      x="-4"
                      y="-4"
                      width="118"
                      height="168"
                      rx="13"
                      fill="none"
                      stroke="#D9A441"
                      strokeWidth="2.5"
                    />
                    <rect
                      x="0"
                      y="0"
                      width="110"
                      height="160"
                      rx="10"
                      fill="url(#ivoryGrad)"
                      stroke="#C9BEA9"
                      strokeWidth="1.5"
                    />
                    <rect
                      x="7"
                      y="7"
                      width="96"
                      height="146"
                      rx="6"
                      fill="none"
                      stroke="#B68731"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="10.5"
                      y="10.5"
                      width="89"
                      height="139"
                      rx="4"
                      fill="none"
                      stroke="#B68731"
                      strokeOpacity="0.4"
                      strokeWidth="0.8"
                      strokeDasharray="2 2"
                    />
                    <text
                      x="16"
                      y="24"
                      fill="#966C20"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      M
                    </text>
                    <text
                      x="94"
                      y="143"
                      textAnchor="end"
                      fill="#966C20"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      M
                    </text>
                    <g transform="translate(55, 76)">
                      <circle
                        cx="0"
                        cy="0"
                        r="28"
                        fill="#1C1917"
                        fillOpacity="0.06"
                        stroke="#B68731"
                        strokeWidth="1.2"
                      />
                      <path
                        d="M-16 -4 L-12 -18 L-4 -9 L0 -21 L4 -9 L12 -18 L16 -4 Z"
                        fill="#D9A441"
                        stroke="#7A5311"
                        strokeWidth="1.2"
                        strokeLinejoin="round"
                      />
                      <rect
                        x="-16"
                        y="-2"
                        width="32"
                        height="3.5"
                        rx="1.5"
                        fill="#966C20"
                      />
                      <circle cx="0" cy="11" r="4.5" fill="#1C1917" />
                      <path
                        d="M-2.2 14 L-3.8 22 H3.8 L2.2 14 Z"
                        fill="#1C1917"
                      />
                    </g>
                    <text
                      x="55"
                      y="128"
                      textAnchor="middle"
                      fill="#1C1917"
                      fontFamily="var(--font-display), serif"
                      fontSize="12"
                      fontWeight="700"
                      letterSpacing="1.6"
                    >
                      MASTER
                    </text>
                    <text
                      x="55"
                      y="140"
                      textAnchor="middle"
                      fill="#7A5311"
                      fontFamily="var(--font-sans), sans-serif"
                      fontSize="8.5"
                      fontWeight="600"
                    >
                      ผู้กุมคำลับ
                    </text>
                  </g>
                </g>

                {/* RIGHT CARD: COMMONER */}
                <g
                  id="roleCardCommoner"
                  className={`hero-card-group ${
                    activeRole === "commoner" ? "is-active" : ""
                  }`}
                  tabIndex={0}
                  role="button"
                  aria-label="ไพ่บทบาท Commoner: ชาวบ้าน ช่วยกันถามหาคำลับแล้วโหวตจับผิด"
                  filter="url(#cardShadow)"
                  onMouseEnter={() => selectHeroRole("commoner", false)}
                  onClick={() => selectHeroRole("commoner", true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      selectHeroRole("commoner", true);
                    }
                  }}
                >
                  <g transform="translate(212, 50) rotate(13 55 82)">
                    <rect
                      className="card-active-ring"
                      x="-4"
                      y="-4"
                      width="118"
                      height="168"
                      rx="13"
                      fill="none"
                      stroke="#D9A441"
                      strokeWidth="2.5"
                    />
                    <rect
                      x="0"
                      y="0"
                      width="110"
                      height="160"
                      rx="10"
                      fill="url(#ivoryGrad)"
                      stroke="#C9BEA9"
                      strokeWidth="1.5"
                    />
                    <rect
                      x="7"
                      y="7"
                      width="96"
                      height="146"
                      rx="6"
                      fill="none"
                      stroke="#57504B"
                      strokeOpacity="0.55"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="10.5"
                      y="10.5"
                      width="89"
                      height="139"
                      rx="4"
                      fill="none"
                      stroke="#57504B"
                      strokeOpacity="0.3"
                      strokeWidth="0.8"
                      strokeDasharray="2 2"
                    />
                    <text
                      x="16"
                      y="24"
                      fill="#57504B"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      C
                    </text>
                    <text
                      x="94"
                      y="143"
                      textAnchor="end"
                      fill="#57504B"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      C
                    </text>
                    <g transform="translate(55, 75)">
                      <circle
                        cx="0"
                        cy="0"
                        r="28"
                        fill="#1C1917"
                        fillOpacity="0.06"
                        stroke="#57504B"
                        strokeOpacity="0.55"
                        strokeWidth="1.2"
                      />
                      <circle
                        cx="-3"
                        cy="-4"
                        r="14"
                        fill="#FAF6EE"
                        stroke="#1C1917"
                        strokeWidth="2.5"
                      />
                      <path
                        d="M-12 -4 Q-3 -11 6 -4 Q-3 3 -12 -4 Z"
                        fill="none"
                        stroke="#D92B3A"
                        strokeWidth="1.5"
                      />
                      <circle cx="-3" cy="-4" r="2.6" fill="#1C1917" />
                      <line
                        x1="7"
                        y1="7"
                        x2="18"
                        y2="18"
                        stroke="#966C20"
                        strokeWidth="4.2"
                        strokeLinecap="round"
                      />
                      <line
                        x1="7"
                        y1="7"
                        x2="18"
                        y2="18"
                        stroke="#F2CA74"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    </g>
                    <text
                      x="55"
                      y="128"
                      textAnchor="middle"
                      fill="#1C1917"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                      letterSpacing="1.2"
                    >
                      COMMONER
                    </text>
                    <text
                      x="55"
                      y="140"
                      textAnchor="middle"
                      fill="#57504B"
                      fontFamily="var(--font-sans), sans-serif"
                      fontSize="8.5"
                      fontWeight="600"
                    >
                      ชาวบ้านผู้สืบสวน
                    </text>
                  </g>
                </g>

                {/* CENTER FOREGROUND CARD: INSIDER */}
                <g
                  id="roleCardInsider"
                  className={`hero-card-group ${
                    activeRole === "insider" ? "is-active" : ""
                  }`}
                  tabIndex={0}
                  role="button"
                  aria-label="ไพ่บทบาท Insider: แฝงตัวรู้คำตอบ แต่ห้ามให้ใครจับได้"
                  filter="url(#cardShadow)"
                  onMouseEnter={() => selectHeroRole("insider", false)}
                  onClick={() => selectHeroRole("insider", true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      selectHeroRole("insider", true);
                    }
                  }}
                >
                  <g transform="translate(132, 34)">
                    <rect
                      className="card-active-ring"
                      x="-4"
                      y="-4"
                      width="124"
                      height="178"
                      rx="14"
                      fill="none"
                      stroke="#F2CA74"
                      strokeWidth="2.4"
                    />
                    <rect
                      x="0"
                      y="0"
                      width="116"
                      height="170"
                      rx="11"
                      fill="#F4EFE6"
                    />
                    <rect
                      x="4"
                      y="4"
                      width="108"
                      height="162"
                      rx="8"
                      fill="url(#insiderGrad)"
                    />
                    <rect
                      x="9"
                      y="9"
                      width="98"
                      height="152"
                      rx="5"
                      fill="none"
                      stroke="#D9A441"
                      strokeOpacity="0.7"
                      strokeWidth="1.2"
                    />
                    <polygon
                      points="58,20 96,80 58,140 20,80"
                      fill="none"
                      stroke="#D9A441"
                      strokeOpacity="0.26"
                      strokeWidth="1"
                    />
                    <text
                      x="16"
                      y="24"
                      fill="#F2CA74"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      ✦
                    </text>
                    <text
                      x="100"
                      y="153"
                      textAnchor="end"
                      fill="#F2CA74"
                      fontFamily="var(--font-display), serif"
                      fontSize="11"
                      fontWeight="700"
                    >
                      ✦
                    </text>
                    <g transform="translate(58, 76)">
                      <line
                        x1="0"
                        y1="-34"
                        x2="0"
                        y2="-24"
                        stroke="#F2CA74"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                      />
                      <line
                        x1="-22"
                        y1="-26"
                        x2="-15"
                        y2="-19"
                        stroke="#F2CA74"
                        strokeOpacity="0.7"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <line
                        x1="22"
                        y1="-26"
                        x2="15"
                        y2="-19"
                        stroke="#F2CA74"
                        strokeOpacity="0.7"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M-12 22 Q0 28 12 22"
                        fill="none"
                        stroke="#F2CA74"
                        strokeOpacity="0.75"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                      />
                      <path
                        d="M-7 28 Q0 32 7 28"
                        fill="none"
                        stroke="#F2CA74"
                        strokeOpacity="0.5"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <polygon
                        points="0,-24 27,16 -27,16"
                        fill="#1A090D"
                        fillOpacity="0.55"
                        stroke="#F2CA74"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M-17 4 Q0 -9 17 4 Q0 17 -17 4 Z"
                        fill="#F4EFE6"
                        stroke="#1C1917"
                        strokeWidth="1.4"
                      />
                      <circle cx="0" cy="4" r="6" fill="#D92B3A" />
                      <circle cx="0" cy="4" r="2.8" fill="#1C1917" />
                      <circle cx="2" cy="2" r="1.2" fill="#FFFFFF" />
                    </g>
                    <text
                      x="58"
                      y="135"
                      textAnchor="middle"
                      fill="#F4EFE6"
                      fontFamily="var(--font-display), serif"
                      fontSize="13.5"
                      fontWeight="700"
                      letterSpacing="2"
                    >
                      INSIDER
                    </text>
                    <text
                      x="58"
                      y="148"
                      textAnchor="middle"
                      fill="#F2CA74"
                      fontFamily="var(--font-sans), sans-serif"
                      fontSize="9"
                      fontWeight="600"
                    >
                      จอมบงการแฝงตัว
                    </text>
                    <g transform="translate(96, 146)">
                      <circle
                        cx="0"
                        cy="0"
                        r="11"
                        fill="url(#waxSealGrad)"
                        stroke="#F2CA74"
                        strokeWidth="1"
                      />
                      <circle
                        cx="0"
                        cy="0"
                        r="7.5"
                        fill="none"
                        stroke="#F4EFE6"
                        strokeOpacity="0.45"
                        strokeWidth="0.9"
                        strokeDasharray="2 1.5"
                      />
                      <text
                        x="0"
                        y="3"
                        textAnchor="middle"
                        fill="#F4EFE6"
                        fontFamily="var(--font-display), serif"
                        fontSize="8"
                        fontWeight="700"
                      >
                        I
                      </text>
                    </g>
                  </g>
                </g>
              </svg>

              {/* Dynamic 1-Line Role Tooltip Caption */}
              <div className="role-caption-box">
                <span
                  className={`role-caption-badge font-mono-jb ${roleInfo.badgeClass}`}
                >
                  {roleInfo.badge}
                </span>
                <p className="role-caption-text">{roleInfo.text}</p>
              </div>
            </div>

            {/* 2. PLAYER IDENTITY DOSSIER SLIP ("ชื่อเล่นของคุณ") */}
            <div
              className={`ivory-slip-card ${
                shakeIdentity ? "animate-shake" : ""
              }`}
              onAnimationEnd={() => setShakeIdentity(false)}
            >
              {/* Brass Paperclip SVG pinned top-right */}
              <svg
                className="slip-paperclip"
                viewBox="0 0 32 52"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M23 14V36C23 41.5228 18.5228 46 13 46C7.47715 46 3 41.5228 3 36V12C3 7.58172 6.58172 4 11 4C15.4183 4 19 7.58172 19 12V33C19 36.3137 16.3137 39 13 39C9.68629 39 7 36.3137 7 33V15"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </svg>

              <div className="slip-head-row">
                <label htmlFor="nicknameInput" className="slip-label">
                  <span className="slip-dot" />
                  ชื่อเล่นของคุณ
                </label>
                <span className="slip-tag font-mono-jb">DOSSIER SLIP</span>
              </div>

              <input
                ref={nicknameInputRef}
                id="nicknameInput"
                type="text"
                maxLength={18}
                autoComplete="off"
                placeholder="เช่น มายด์, ต้น, ก้อง..."
                value={playerName}
                onChange={(e) => {
                  setPlayerName(e.target.value);
                  if (e.target.value.trim()) setNicknameError(false);
                  setApiError("");
                }}
                className="slip-input"
              />

              {nicknameError && (
                <p className="slip-error" role="alert">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>กรุณาระบุชื่อเล่นของคุณก่อนเปิดโต๊ะหรือเข้าร่วมห้อง</span>
                </p>
              )}

              {/* Live Seat Preview Strip */}
              <div className="seat-preview-strip">
                <div className="preview-meta">
                  <p className="preview-kicker font-mono-jb">
                    LIVE SEAT PREVIEW
                  </p>
                  <p className="preview-sub">
                    ที่นั่งและไพ่บทบาทของคุณบนโต๊ะ
                  </p>
                </div>

                <div className="preview-token-group">
                  <div className="preview-pill">
                    <span className="preview-initial">{previewInitial}</span>
                    <span className="preview-name">{previewLabel}</span>
                  </div>
                  <div
                    className="preview-mini-card"
                    title="ไพ่บทบาทคว่ำหน้า"
                    aria-hidden="true"
                  >
                    ✦
                  </div>
                </div>
              </div>
            </div>

            {/* 3. JOIN ROOM PERFORATED TICKET ("รหัสห้องจากเพื่อน") */}
            <div className="invite-ticket">
              <span className="ticket-notch-left" aria-hidden="true" />
              <span className="ticket-notch-right" aria-hidden="true" />

              <div className="ticket-head">
                <label htmlFor="roomCodeInput" className="ticket-label">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#D9A441"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
                    <path d="M13 5v2M13 17v2M13 11v2" />
                  </svg>
                  รหัสห้องจากเพื่อน
                </label>
                <span className="ticket-tag font-mono-jb">
                  ADMISSION TICKET
                </span>
              </div>

              <div className="ticket-input-row">
                <input
                  id="roomCodeInput"
                  type="text"
                  maxLength={6}
                  placeholder="XJ49"
                  value={roomCode}
                  onChange={(e) => {
                    setRoomCode(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")
                    );
                    setApiError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleJoin();
                    }
                  }}
                  className="ticket-code-input font-mono-jb"
                />
                <button
                  type="button"
                  onClick={handleJoin}
                  disabled={loading !== null}
                  className="btn-brass-3d"
                >
                  {loading === "join" ? "กำลังเข้า..." : "เข้าร่วม"}
                </button>
              </div>
            </div>
          </section>

          {/* RIGHT COLUMN: ILLUSTRATED DECKS & CREATE TABLE */}
          <section className="home-col-right">
            <div className="decks-heading-row">
              <h2 className="decks-heading">
                เลือกกองคำศัพท์เพื่อเปิดโต๊ะใหม่
                <span className="decks-heading-sub font-mono-jb">
                  (PHYSICAL DECKS)
                </span>
              </h2>
              <span className="decks-hint">
                แตะกล่องสำรับเพื่อเลือกหมวดคำลับ
              </span>
            </div>

            {/* 1. FEATURED WIDE MASTER DECK: รวมทุกหมวด */}
            <button
              type="button"
              onClick={() => selectDeck("all")}
              aria-pressed={deck === "all"}
              className={`deck-option deck-card-ivory ${
                deck === "all" ? "is-selected" : ""
              }`}
            >
              <div className="featured-deck-layout">
                <div className="featured-deck-left">
                  <div className="featured-deck-icon">
                    <svg
                      width="100%"
                      height="100%"
                      viewBox="0 0 56 56"
                      fill="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="8"
                        y="13"
                        width="20"
                        height="28"
                        rx="3"
                        transform="rotate(-14 18 27)"
                        fill="#F4EFE6"
                        fillOpacity="0.14"
                        stroke="#D9A441"
                        strokeWidth="1.4"
                      />
                      <rect
                        x="28"
                        y="13"
                        width="20"
                        height="28"
                        rx="3"
                        transform="rotate(14 38 27)"
                        fill="#F4EFE6"
                        fillOpacity="0.14"
                        stroke="#D9A441"
                        strokeWidth="1.4"
                      />
                      <rect
                        x="18"
                        y="10"
                        width="20"
                        height="30"
                        rx="3"
                        fill="#2A1116"
                        stroke="#F2CA74"
                        strokeWidth="1.6"
                      />
                      <circle
                        cx="28"
                        cy="25"
                        r="7"
                        stroke="#D9A441"
                        strokeWidth="1"
                        strokeDasharray="2 1.5"
                      />
                      <polygon
                        points="28,16 30,23 37,25 30,27 28,34 26,27 19,25 26,23"
                        fill="#F2CA74"
                      />
                      <circle cx="28" cy="25" r="1.8" fill="#2A1116" />
                    </svg>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div className="featured-deck-title-row">
                      <span className="featured-deck-title">
                        {DECK_LABELS.all.name}
                      </span>
                      <span className="recommended-pill">★ แนะนำ</span>
                    </div>
                    <p className="featured-deck-desc">
                      {DECK_LABELS.all.desc} — ครบเครื่องสำหรับเปิดวงใหม่
                    </p>
                  </div>
                </div>

                <div className="featured-deck-right">
                  <span className="count-pill-dark font-mono-jb">
                    {getDeckCount("all")} ใบ
                  </span>
                  {deck === "all" && (
                    <span className="selected-stamp font-mono-jb">
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      เลือกแล้ว
                    </span>
                  )}
                </div>
              </div>
            </button>

            {/* 2. BALANCED 2x2 GRID FOR THE 4 SPECIALTY DECKS */}
            <div className="deck-specialty-grid">
              {/* Deck 2: ข้าวของในชีวิต */}
              <button
                type="button"
                onClick={() => selectDeck("everyday")}
                aria-pressed={deck === "everyday"}
                className={`deck-option deck-card-ivory specialty-deck-card ${
                  deck === "everyday" ? "is-selected" : ""
                }`}
              >
                <div className="specialty-top">
                  <div className="specialty-left">
                    <div className="specialty-icon-box">
                      <svg
                        width="100%"
                        height="100%"
                        viewBox="0 0 48 48"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 22 L17 11 H28 L33 22 Z"
                          fill="#D9A441"
                          fillOpacity="0.22"
                          stroke="#1C1917"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M22.5 22 V35"
                          stroke="#1C1917"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                        <path
                          d="M15 38 H30"
                          stroke="#1C1917"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M18 35 H27 L29 38 H16 Z"
                          fill="#1C1917"
                          fillOpacity="0.15"
                          stroke="#1C1917"
                          strokeWidth="1.3"
                        />
                        <line
                          x1="27"
                          y1="22"
                          x2="27"
                          y2="27"
                          stroke="#966C20"
                          strokeWidth="1.2"
                        />
                        <circle cx="27" cy="28.5" r="1.4" fill="#966C20" />
                        <circle
                          cx="37"
                          cy="18"
                          r="4"
                          stroke="#966C20"
                          strokeWidth="1.5"
                        />
                        <path
                          d="M37 22 V36 M37 31 H41 M37 35 H40"
                          stroke="#966C20"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <span className="specialty-title">
                        {DECK_LABELS.everyday.name}
                      </span>
                      <span className="specialty-code font-mono-jb">
                        EVERYDAY
                      </span>
                    </div>
                  </div>
                  <span className="count-pill-dark font-mono-jb">
                    {getDeckCount("everyday")} ใบ
                  </span>
                </div>

                <div className="specialty-bottom">
                  <p className="specialty-desc">{DECK_LABELS.everyday.desc}</p>
                  {deck === "everyday" && (
                    <span className="selected-stamp font-mono-jb">
                      ✓ เลือกแล้ว
                    </span>
                  )}
                </div>
              </button>

              {/* Deck 3: วัฒนธรรมไทย & ป๊อป */}
              <button
                type="button"
                onClick={() => selectDeck("thai")}
                aria-pressed={deck === "thai"}
                className={`deck-option deck-card-ivory specialty-deck-card ${
                  deck === "thai" ? "is-selected" : ""
                }`}
              >
                <div className="specialty-top">
                  <div className="specialty-left">
                    <div className="specialty-icon-box">
                      <svg
                        width="100%"
                        height="100%"
                        viewBox="0 0 48 48"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path d="M21 8 L23 16 H19 Z" fill="#966C20" />
                        <path
                          d="M16 21 L21 15 L26 21 Z"
                          fill="#D9A441"
                          fillOpacity="0.3"
                          stroke="#1C1917"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M12 29 L21 20 L30 29 Z"
                          fill="#D9A441"
                          fillOpacity="0.2"
                          stroke="#1C1917"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M9 28 Q12 29 14 27 M33 28 Q30 29 28 27"
                          stroke="#966C20"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                        <rect
                          x="14"
                          y="29"
                          width="14"
                          height="9"
                          fill="#1C1917"
                          fillOpacity="0.08"
                          stroke="#1C1917"
                          strokeWidth="1.5"
                        />
                        <line
                          x1="10"
                          y1="38"
                          x2="32"
                          y2="38"
                          stroke="#1C1917"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                        <polygon
                          points="37,10 38.5,14 42.5,15.5 38.5,17 37,21 35.5,17 31.5,15.5 35.5,14"
                          fill="#D92B3A"
                        />
                        <circle cx="11" cy="14" r="1.5" fill="#966C20" />
                      </svg>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <span className="specialty-title">
                        {DECK_LABELS.thai.name}
                      </span>
                      <span className="specialty-code font-mono-jb">
                        THAI &amp; POP
                      </span>
                    </div>
                  </div>
                  <span className="count-pill-dark font-mono-jb">
                    {getDeckCount("thai")} ใบ
                  </span>
                </div>

                <div className="specialty-bottom">
                  <p className="specialty-desc">{DECK_LABELS.thai.desc}</p>
                  {deck === "thai" && (
                    <span className="selected-stamp font-mono-jb">
                      ✓ เลือกแล้ว
                    </span>
                  )}
                </div>
              </button>

              {/* Deck 4: สถานที่ & ปรากฏการณ์ */}
              <button
                type="button"
                onClick={() => selectDeck("places")}
                aria-pressed={deck === "places"}
                className={`deck-option deck-card-ivory specialty-deck-card ${
                  deck === "places" ? "is-selected" : ""
                }`}
              >
                <div className="specialty-top">
                  <div className="specialty-left">
                    <div className="specialty-icon-box">
                      <svg
                        width="100%"
                        height="100%"
                        viewBox="0 0 48 48"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          cx="22"
                          cy="25"
                          r="12"
                          fill="#D9A441"
                          fillOpacity="0.16"
                          stroke="#1C1917"
                          strokeWidth="1.6"
                        />
                        <ellipse
                          cx="22"
                          cy="25"
                          rx="5.5"
                          ry="12"
                          stroke="#1C1917"
                          strokeOpacity="0.7"
                          strokeWidth="1.2"
                        />
                        <line
                          x1="10"
                          y1="25"
                          x2="34"
                          y2="25"
                          stroke="#1C1917"
                          strokeOpacity="0.7"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M13 19 Q22 22 31 19"
                          stroke="#1C1917"
                          strokeOpacity="0.45"
                          strokeWidth="1"
                        />
                        <path
                          d="M13 31 Q22 28 31 31"
                          stroke="#1C1917"
                          strokeOpacity="0.45"
                          strokeWidth="1"
                        />
                        <path
                          d="M36 9 A5.5 5.5 0 1 0 41 16 A4.2 4.2 0 1 1 36 9 Z"
                          fill="#966C20"
                        />
                        <polygon
                          points="11,11 12.2,13.5 14.8,14.5 12.2,15.5 11,18 9.8,15.5 7.2,14.5 9.8,13.5"
                          fill="#D92B3A"
                        />
                      </svg>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <span className="specialty-title">
                        {DECK_LABELS.places.name}
                      </span>
                      <span className="specialty-code font-mono-jb">
                        WORLD &amp; TIME
                      </span>
                    </div>
                  </div>
                  <span className="count-pill-dark font-mono-jb">
                    {getDeckCount("places")} ใบ
                  </span>
                </div>

                <div className="specialty-bottom">
                  <p className="specialty-desc">{DECK_LABELS.places.desc}</p>
                  {deck === "places" && (
                    <span className="selected-stamp font-mono-jb">
                      ✓ เลือกแล้ว
                    </span>
                  )}
                </div>
              </button>

              {/* Deck 5: แฟ้มดำ (ระดับยาก) — OBSIDIAN BLACK CARDSTOCK */}
              <button
                type="button"
                onClick={() => selectDeck("black")}
                aria-pressed={deck === "black"}
                className={`deck-option deck-card-obsidian specialty-deck-card ${
                  deck === "black" ? "is-selected" : ""
                }`}
              >
                <span className="obsidian-wax-corner" aria-hidden="true" />

                <div className="specialty-top">
                  <div className="specialty-left">
                    <div className="specialty-icon-box specialty-icon-box--obsidian">
                      <svg
                        width="100%"
                        height="100%"
                        viewBox="0 0 48 48"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          cx="24"
                          cy="24"
                          r="19"
                          stroke="#D9A441"
                          strokeOpacity="0.45"
                          strokeWidth="1.4"
                          strokeDasharray="18 5 10 5"
                        />
                        <circle
                          cx="24"
                          cy="24"
                          r="14"
                          stroke="#D9A441"
                          strokeOpacity="0.7"
                          strokeWidth="1.3"
                          strokeDasharray="14 6 12 4"
                        />
                        <line
                          x1="24"
                          y1="5"
                          x2="24"
                          y2="10"
                          stroke="#D9A441"
                          strokeWidth="1.3"
                        />
                        <line
                          x1="24"
                          y1="38"
                          x2="24"
                          y2="43"
                          stroke="#D9A441"
                          strokeWidth="1.3"
                        />
                        <path
                          d="M13 24 Q24 15 35 24 Q24 33 13 24 Z"
                          fill="#1B1718"
                          stroke="#F2CA74"
                          strokeWidth="1.5"
                        />
                        <circle cx="24" cy="24" r="4" fill="#D92B3A" />
                        <circle cx="24" cy="24" r="1.7" fill="#F4EFE6" />
                      </svg>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <span className="specialty-title">
                        {DECK_LABELS.black.name}
                      </span>
                      <span className="specialty-code specialty-code--hard font-mono-jb">
                        BLACK FILE • HARD
                      </span>
                    </div>
                  </div>
                  <span className="count-pill-brass font-mono-jb">
                    {getDeckCount("black")} ใบ
                  </span>
                </div>

                <div className="specialty-bottom">
                  <p className="specialty-desc">{DECK_LABELS.black.desc}</p>
                  {deck === "black" && (
                    <span className="selected-stamp selected-stamp--brass font-mono-jb">
                      ✓ เลือกแล้ว
                    </span>
                  )}
                </div>
              </button>
            </div>

            {apiError && (
              <div className="error-banner" role="alert">
                {apiError}
              </div>
            )}

            {/* 3. SELECTED DECK SUMMARY + PRIMARY 3D CTA */}
            <div className="cta-block">
              <div className="cta-summary-bar">
                <span>
                  สำรับที่เลือก:{" "}
                  <strong>
                    {selectedDeckMeta.name} ({selectedDeckCount} ใบ)
                  </strong>
                </span>
                <span className="hero-hint-desktop font-mono-jb">
                  READY TO DEAL
                </span>
              </div>

              <button
                type="button"
                onClick={handleCreate}
                disabled={loading !== null}
                className="btn-crimson-3d"
              >
                <span className="cta-seal-badge" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <circle cx="12" cy="12" r="7" />
                    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M19.07 4.93l-2.12 2.12M7.05 16.95l-2.12 2.12" />
                    <circle cx="12" cy="12" r="2.2" fill="currentColor" />
                  </svg>
                </span>

                <span className="cta-text-stack">
                  <span className="cta-main-label">
                    {loading === "create"
                      ? "กำลังเปิดโต๊ะใหม่..."
                      : "เปิดโต๊ะใหม่ (4–8 คน)"}
                  </span>
                  <span className="cta-sub-label font-mono-jb">
                    CREATE ROOM &amp; INVITE VIA DISCORD
                  </span>
                </span>
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
