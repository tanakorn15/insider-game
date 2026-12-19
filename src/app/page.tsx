"use client";

import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { WORD_BANK } from "@/data/words";
import { sanitizePlayerName } from "@/lib/roomRules";
import { fetchWithTimeout, isAbortError } from "@/lib/http";
import { playTactileSound } from "@/lib/sound";
import type { DeckId } from "@/lib/types";
import "./home.css";

type HeroRole = "master" | "insider" | "commoner";
type PortraitTab = "create" | "join";
type DeckLayoutMode = "carousel" | "grid";

const ROLE_INFO: Record<
  HeroRole,
  { badge: string; badgeClass: string; text: string }
> = {
  master: {
    badge: "MASTER",
    badgeClass: "is-master",
    text: "ผู้รู้คำลับ ตอบได้แค่ ใช่ / ไม่ใช่ / ไม่รู้",
  },
  insider: {
    badge: "INSIDER",
    badgeClass: "is-insider",
    text: "แฝงตัวรู้คำลับ คอยชี้นำอย่างแนบเนียน",
  },
  commoner: {
    badge: "COMMONER",
    badgeClass: "is-commoner",
    text: "ชาวบ้านช่วยกันทายคำและจับผิดไส้ศึก",
  },
};

const DECK_OPTIONS: {
  index: number;
  id: DeckId;
  name: string;
  subtitle: string;
  desc: string;
  featured?: boolean;
  obsidian?: boolean;
}[] = [
  {
    index: 0,
    id: "all",
    name: "รวมทุกหมวด",
    subtitle: "ALL DECKS MIX",
    desc: "ผสมคำศัพท์ทุกหมวด (แนะนำ)",
    featured: true,
  },
  {
    index: 1,
    id: "everyday",
    name: "ข้าวของในชีวิต",
    subtitle: "EVERYDAY",
    desc: "สิ่งของจับต้องได้ ลายเส้น วัตถุ",
  },
  {
    index: 2,
    id: "thai",
    name: "วัฒนธรรมไทย & ป๊อป",
    subtitle: "THAI & POP",
    desc: "ของกิน วิถีชีวิต และเรื่องใกล้ตัว",
  },
  {
    index: 3,
    id: "places",
    name: "สถานที่ & ปรากฏการณ์",
    subtitle: "WORLD & TIME",
    desc: "เมือง เวลา และเหตุการณ์",
  },
  {
    index: 4,
    id: "black",
    name: "แฟ้มดำ (ระดับยาก)",
    subtitle: "BLACK FILE • HARD",
    desc: "นามธรรม-คำลึก จับพิรุธมันส์สุด",
    obsidian: true,
  },
];

const CODE_PLACEHOLDERS = ["X", "J", "4", "9"];

function getDeckCount(deckId: DeckId): number {
  if (deckId === "all") return WORD_BANK.length;
  return WORD_BANK.filter((entry) => entry.deck === deckId).length;
}

function DeckIcon({ id }: { id: DeckId }) {
  if (id === "all") {
    return (
      <svg viewBox="0 0 56 56" width="100%" height="100%" fill="none" aria-hidden="true">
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
        <polygon points="28,17 30,23 36,25 30,27 28,33 26,27 20,25 26,23" fill="#F2CA74" />
      </svg>
    );
  }
  if (id === "everyday") {
    return (
      <svg viewBox="0 0 48 48" width="100%" height="100%" fill="none" aria-hidden="true">
        <path
          d="M12 22 L17 11 H28 L33 22 Z"
          fill="#D9A441"
          fillOpacity="0.24"
          stroke="#1C1917"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M22.5 22 V35 M15 38 H30"
          stroke="#1C1917"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="37" cy="18" r="4" stroke="#966C20" strokeWidth="1.5" />
        <path
          d="M37 22 V35 M37 31 H41"
          stroke="#966C20"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (id === "thai") {
    return (
      <svg viewBox="0 0 48 48" width="100%" height="100%" fill="none" aria-hidden="true">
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
        <rect x="14" y="29" width="14" height="9" stroke="#1C1917" strokeWidth="1.5" />
        <polygon
          points="37,10 38.5,14 42.5,15.5 38.5,17 37,21 35.5,17 31.5,15.5 35.5,14"
          fill="#D92B3A"
        />
      </svg>
    );
  }
  if (id === "places") {
    return (
      <svg viewBox="0 0 48 48" width="100%" height="100%" fill="none" aria-hidden="true">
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
        <path d="M36 9 A5.5 5.5 0 1 0 41 16 A4.2 4.2 0 1 1 36 9 Z" fill="#966C20" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" width="100%" height="100%" fill="none" aria-hidden="true">
      <circle
        cx="24"
        cy="24"
        r="18"
        stroke="#D9A441"
        strokeOpacity="0.5"
        strokeWidth="1.3"
        strokeDasharray="16 5 10 5"
      />
      <circle
        cx="24"
        cy="24"
        r="13"
        stroke="#D9A441"
        strokeOpacity="0.75"
        strokeWidth="1.2"
        strokeDasharray="12 6 10 4"
      />
      <path
        d="M13 24 Q24 15 35 24 Q24 33 13 24 Z"
        fill="#181315"
        stroke="#F2CA74"
        strokeWidth="1.5"
      />
      <circle cx="24" cy="24" r="3.8" fill="#D92B3A" />
      <circle cx="24" cy="24" r="1.5" fill="#F4EFE6" />
    </svg>
  );
}

export default function HomePage() {
  const router = useRouter();
  const nicknameInputRef = useRef<HTMLInputElement>(null);
  const codeBoxRefs = useRef<(HTMLInputElement | null)[]>([]);
  const deckButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const deckCollectionRef = useRef<HTMLDivElement>(null);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [activeRole, setActiveRole] = useState<HeroRole>("insider");

  const [playerName, setPlayerName] = useState("");
  const [nicknameError, setNicknameError] = useState(false);
  const [shakeIdentity, setShakeIdentity] = useState(false);

  const [activeTab, setActiveTab] = useState<PortraitTab>("create");
  const [portraitDeckMode, setPortraitDeckMode] =
    useState<DeckLayoutMode>("carousel");
  const [selectedDeck, setSelectedDeck] = useState<DeckId>("all");
  const [activeDot, setActiveDot] = useState(0);

  const [codeChars, setCodeChars] = useState<string[]>(["", "", "", ""]);
  const [codeError, setCodeError] = useState("");
  const [shakeTicket, setShakeTicket] = useState(false);

  const [apiError, setApiError] = useState("");
  const [loading, setLoading] = useState<"create" | "join" | null>(null);
  const [lastRoomCode, setLastRoomCode] = useState<string | null>(null);

  useEffect(() => {
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setPlayerName(savedName);

    const savedSound = localStorage.getItem("insider_sfx");
    if (savedSound === "off") setSoundEnabled(false);

    const savedLastRoom = localStorage.getItem("insider_last_room");
    if (savedLastRoom && localStorage.getItem(`insider_session_${savedLastRoom}`)) {
      setLastRoomCode(savedLastRoom);
    }

    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get("join");
    if (joinParam) {
      const cleaned = joinParam
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 4);
      if (cleaned) {
        const nextChars = ["", "", "", ""];
        cleaned.split("").forEach((ch, idx) => {
          nextChars[idx] = ch;
        });
        setCodeChars(nextChars);
        setActiveTab("join");
      }
    }
  }, []);

  const trimmedName = playerName.trim();
  const previewInitial =
    trimmedName.length > 0 ? Array.from(trimmedName)[0].toUpperCase() : "?";
  const previewName = trimmedName.length > 0 ? trimmedName : "ผู้เล่นใหม่";

  const selectedDeckMeta =
    DECK_OPTIONS.find((d) => d.id === selectedDeck) ?? DECK_OPTIONS[0];
  const selectedDeckCount = getDeckCount(selectedDeckMeta.id);
  const roomCodeValue = codeChars.join("");
  const roleInfo = ROLE_INFO[activeRole];

  function toggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem("insider_sfx", next ? "on" : "off");
    if (next) playTactileSound("card", true);
  }

  function activateRoleCard(role: HeroRole, withSound: boolean) {
    setActiveRole(role);
    if (withSound) playTactileSound("card", soundEnabled);
  }

  function handleNicknameChange(value: string) {
    setPlayerName(value);
    if (value.trim().length > 0) {
      setNicknameError(false);
    }
  }

  function validateNickname(): string | null {
    const clean = sanitizePlayerName(playerName);
    if (!clean) {
      setNicknameError(true);
      setShakeIdentity(false);
      requestAnimationFrame(() => setShakeIdentity(true));
      nicknameInputRef.current?.focus();
      playTactileSound("error", soundEnabled);
      return null;
    }
    setNicknameError(false);
    return clean;
  }

  function switchPortraitTab(tab: PortraitTab) {
    setActiveTab(tab);
    setApiError("");
    setCodeError("");
    playTactileSound("rustle", soundEnabled);
  }

  function selectDeck(deckId: DeckId, index: number) {
    setSelectedDeck(deckId);
    setActiveDot(index);
    setApiError("");
    playTactileSound("card", soundEnabled);
  }

  function handleDotClick(idx: number) {
    const card = deckButtonRefs.current[idx];
    if (card) {
      card.scrollIntoView({
        behavior: "smooth",
        inline: "start",
        block: "nearest",
      });
    }
    setActiveDot(idx);
    playTactileSound("card", soundEnabled);
  }

  function handleDeckScroll() {
    if (portraitDeckMode !== "carousel") return;
    const container = deckCollectionRef.current;
    if (!container) return;
    const scrollLeft = container.scrollLeft;
    let closestIdx = 0;
    let minDiff = Infinity;
    deckButtonRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      const diff = Math.abs(btn.offsetLeft - container.offsetLeft - scrollLeft);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });
    if (closestIdx !== activeDot) {
      setActiveDot(closestIdx);
    }
  }

  function toggleDeckLayout() {
    setPortraitDeckMode((prev) => (prev === "carousel" ? "grid" : "carousel"));
    playTactileSound("rustle", soundEnabled);
  }

  function handleCodeChange(idx: number, raw: string) {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (cleaned.length > 1) {
      const next = [...codeChars];
      const chars = cleaned.slice(0, 4 - idx).split("");
      chars.forEach((ch, offset) => {
        next[idx + offset] = ch;
      });
      setCodeChars(next);
      setCodeError("");
      setApiError("");
      const focusIdx = Math.min(idx + chars.length, 3);
      codeBoxRefs.current[focusIdx]?.focus();
      return;
    }
    const nextChar = cleaned.slice(0, 1);
    const next = [...codeChars];
    next[idx] = nextChar;
    setCodeChars(next);
    setCodeError("");
    setApiError("");

    if (nextChar && idx < 3) {
      codeBoxRefs.current[idx + 1]?.focus();
    }
  }

  function handleCodeKeyDown(idx: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !codeChars[idx] && idx > 0) {
      codeBoxRefs.current[idx - 1]?.focus();
    } else if (e.key === "Enter") {
      void handleJoinTable();
    }
  }

  function handleCodePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData("text")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 4);
    if (!pasted) return;
    const next = ["", "", "", ""];
    pasted.split("").forEach((ch, i) => {
      next[i] = ch;
    });
    setCodeChars(next);
    setCodeError("");
    setApiError("");
    const focusIdx = Math.min(pasted.length, 3);
    codeBoxRefs.current[focusIdx]?.focus();
  }

  async function handleCreateTable() {
    setApiError("");
    const cleanName = validateNickname();
    if (!cleanName) return;

    playTactileSound("stamp", soundEnabled);
    setLoading("create");
    try {
      const res = await fetchWithTimeout("/api/room/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: cleanName, deck: selectedDeck }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "สร้างห้องไม่สำเร็จ");

      localStorage.setItem("insider_player_name", cleanName);
      localStorage.setItem("insider_last_room", data.roomCode);
      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({ playerId: data.playerId, playerToken: data.playerToken })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setApiError(
        isAbortError(err)
          ? "การเชื่อมต่อหมดเวลา กรุณาลองใหม่อีกครั้ง"
          : err instanceof Error
          ? err.message
          : "เกิดข้อผิดพลาด"
      );
      playTactileSound("error", soundEnabled);
      setLoading(null);
    }
  }

  async function handleJoinTable() {
    setApiError("");
    setCodeError("");
    const cleanName = validateNickname();
    if (!cleanName) return;

    if (roomCodeValue.length < 4) {
      setCodeError("กรุณากรอกรหัสห้องให้ครบ 4 หลัก");
      setShakeTicket(false);
      requestAnimationFrame(() => setShakeTicket(true));
      const firstEmpty = codeChars.findIndex((c) => !c);
      codeBoxRefs.current[firstEmpty >= 0 ? firstEmpty : 0]?.focus();
      playTactileSound("error", soundEnabled);
      return;
    }

    playTactileSound("stamp", soundEnabled);
    setLoading("join");
    try {
      const existingRaw = localStorage.getItem(
        `insider_session_${roomCodeValue}`
      );
      const existing = existingRaw ? JSON.parse(existingRaw) : null;

      const res = await fetchWithTimeout("/api/room/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: roomCodeValue,
          playerName: cleanName,
          playerId: existing?.playerId,
          playerToken: existing?.playerToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เข้าห้องไม่สำเร็จ");

      localStorage.setItem("insider_player_name", cleanName);
      localStorage.setItem("insider_last_room", data.roomCode);
      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({ playerId: data.playerId, playerToken: data.playerToken })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setApiError(
        isAbortError(err)
          ? "การเชื่อมต่อหมดเวลา กรุณาลองใหม่อีกครั้ง"
          : err instanceof Error
          ? err.message
          : "เกิดข้อผิดพลาด"
      );
      playTactileSound("error", soundEnabled);
      setLoading(null);
    }
  }

  return (
    <div className="landing-root">
      {/* ====================================================================
           VIEWPORT HOST & CONTAINER-QUERY STAGE
           ==================================================================== */}
      <div className="viewport-host">
        <div className="stage-container">
          <div className="felt-grain" aria-hidden="true" />

          <div className="stage-inner">
            <main className="playmat-shell">
              {/* Brass Corner Brackets (Desktop) */}
              <span className="corner-bracket corner-tl" aria-hidden="true" />
              <span className="corner-bracket corner-tr" aria-hidden="true" />
              <span className="corner-bracket corner-bl" aria-hidden="true" />
              <span className="corner-bracket corner-br" aria-hidden="true" />

              <div className="tabletop-grid">
                {/* ==========================================================
                     LAYER 1 (PORTRAIT CREST) / TOP-LEFT (DESKTOP):
                     INTERACTIVE 3-CARD FAN + HOURGLASS + TITLE
                     ========================================================== */}
                <section id="heroCrestSection" className="hero-crest-card">
                  <div className="hero-top-meta font-mono-jb">
                    <span className="hero-top-badge">
                      <span className="hero-brass-dot" />
                      CIRCLE &amp; VOICE TABLETOP
                    </span>
                    <div className="hero-meta-right">
                      <button
                        id="soundToggleBtn"
                        type="button"
                        onClick={toggleSound}
                        className="sfx-toggle-btn font-mono-jb"
                        title="เปิด/ปิดเสียงเอฟเฟกต์"
                      >
                        {soundEnabled ? (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="#D9A441"
                            strokeWidth="2"
                            aria-hidden="true"
                          >
                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                          </svg>
                        ) : (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="rgba(244, 239, 230, 0.4)"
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
                    </div>
                  </div>

                  {/* Bespoke Inline SVG: 3 Fanned Role Cards + Brass Hourglass + Classified Slip */}
                  <div className="hero-svg-wrap">
                    <svg
                      viewBox="0 0 460 236"
                      aria-label="ภาพประกอบโต๊ะบอร์ดเกม Insider แสดงไพ่บทบาท Master, Insider, Commoner และนาฬิกาทรายทองเหลือง"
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
                            dy="9"
                            stdDeviation="6.5"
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
                          <stop offset="100%" stopColor="#1E1416" />
                        </linearGradient>
                        <linearGradient
                          id="brassGrad"
                          x1="0%"
                          y1="0%"
                          x2="100%"
                          y2="0%"
                        >
                          <stop offset="0%" stopColor="#9A6D1F" />
                          <stop offset="38%" stopColor="#F2CA74" />
                          <stop offset="68%" stopColor="#D9A441" />
                          <stop offset="100%" stopColor="#875D18" />
                        </linearGradient>
                        <radialGradient
                          id="lampPool"
                          cx="50%"
                          cy="52%"
                          r="50%"
                        >
                          <stop
                            offset="0%"
                            stopColor="#D9A441"
                            stopOpacity="0.22"
                          />
                          <stop
                            offset="65%"
                            stopColor="#D92B3A"
                            stopOpacity="0.07"
                          />
                          <stop
                            offset="100%"
                            stopColor="#110508"
                            stopOpacity="0"
                          />
                        </radialGradient>
                        <radialGradient
                          id="waxSealGrad"
                          cx="35%"
                          cy="35%"
                          r="65%"
                        >
                          <stop offset="0%" stopColor="#F04352" />
                          <stop offset="65%" stopColor="#B01825" />
                          <stop offset="100%" stopColor="#690B13" />
                        </radialGradient>
                      </defs>

                      {/* Spotlight & Playmat Rings */}
                      <ellipse
                        cx="225"
                        cy="130"
                        rx="205"
                        ry="90"
                        fill="url(#lampPool)"
                      />
                      <ellipse
                        cx="225"
                        cy="134"
                        rx="192"
                        ry="80"
                        fill="none"
                        stroke="#D9A441"
                        strokeOpacity="0.18"
                        strokeWidth="1"
                        strokeDasharray="4 6"
                      />

                      {/* Peeking CLASSIFIED Dossier Slip */}
                      <g
                        transform="translate(24, 162) rotate(-11)"
                        filter="url(#cardShadow)"
                      >
                        <rect
                          x="0"
                          y="0"
                          width="90"
                          height="48"
                          rx="4"
                          fill="#EFE7D6"
                          stroke="#CBBFA9"
                          strokeWidth="1"
                        />
                        <line
                          x1="9"
                          y1="12"
                          x2="50"
                          y2="12"
                          stroke="#1C1917"
                          strokeOpacity="0.2"
                          strokeWidth="2"
                        />
                        <line
                          x1="9"
                          y1="20"
                          x2="68"
                          y2="20"
                          stroke="#1C1917"
                          strokeOpacity="0.15"
                          strokeWidth="1.5"
                        />
                        <g transform="translate(11, 24) rotate(-5)">
                          <rect
                            x="0"
                            y="0"
                            width="64"
                            height="16"
                            rx="2"
                            fill="none"
                            stroke="#D92B3A"
                            strokeWidth="1.4"
                            strokeOpacity="0.85"
                          />
                          <text
                            x="32"
                            y="11"
                            textAnchor="middle"
                            fill="#D92B3A"
                            fontFamily="var(--font-jetbrains), monospace"
                            fontSize="8"
                            fontWeight="700"
                            letterSpacing="1.2"
                          >
                            CLASSIFIED
                          </text>
                        </g>
                      </g>

                      {/* Animated Vintage Brass Hourglass (Right) */}
                      <g transform="translate(334, 52)">
                        <ellipse
                          cx="52"
                          cy="134"
                          rx="44"
                          ry="14"
                          fill="#050102"
                          fillOpacity="0.65"
                        />
                        <ellipse
                          cx="52"
                          cy="129"
                          rx="42"
                          ry="13"
                          fill="#1C0C10"
                          stroke="url(#brassGrad)"
                          strokeWidth="2"
                        />
                        <ellipse
                          cx="52"
                          cy="129"
                          rx="34"
                          ry="9.5"
                          fill="none"
                          stroke="#D9A441"
                          strokeOpacity="0.4"
                          strokeWidth="1"
                          strokeDasharray="3 3"
                        />
                        <rect
                          x="25"
                          y="16"
                          width="3.5"
                          height="106"
                          rx="1.5"
                          fill="url(#brassGrad)"
                        />
                        <rect
                          x="75.5"
                          y="16"
                          width="3.5"
                          height="106"
                          rx="1.5"
                          fill="url(#brassGrad)"
                        />
                        <path
                          d="M32 19 H72 C72 44 55 60 55 69 C55 78 72 94 72 119 H32 C32 94 49 78 49 69 C49 60 32 44 32 19 Z"
                          fill="#1D0F12"
                          fillOpacity="0.58"
                          stroke="#F4EFE6"
                          strokeOpacity="0.45"
                          strokeWidth="1.4"
                        />
                        <path
                          d="M37 36 Q52 40 67 36 C65 49 54 59 52 66 C50 59 39 49 37 36 Z"
                          fill="#E3B354"
                          fillOpacity="0.92"
                        />
                        <path
                          d="M35 118 C39 104 46 96 52 94 C58 96 65 104 69 118 Z"
                          fill="#D9A441"
                          fillOpacity="0.94"
                        />
                        <line
                          x1="52"
                          y1="67"
                          x2="52"
                          y2="100"
                          stroke="#F2CA74"
                          strokeOpacity="0.35"
                          strokeWidth="1.2"
                          strokeDasharray="2 3"
                        />
                        <circle
                          cx="52"
                          cy="69"
                          r="1.4"
                          fill="#F2CA74"
                          className="sand-grain-1"
                        />
                        <circle
                          cx="51.5"
                          cy="69"
                          r="1.1"
                          fill="#D9A441"
                          className="sand-grain-2"
                        />
                        <circle
                          cx="52.5"
                          cy="69"
                          r="1.3"
                          fill="#FFF1C2"
                          className="sand-grain-3"
                        />
                        <rect
                          x="21"
                          y="10"
                          width="62"
                          height="7"
                          rx="3"
                          fill="url(#brassGrad)"
                        />
                        <rect
                          x="21"
                          y="121"
                          width="62"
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
                        aria-pressed={activeRole === "master"}
                        aria-label="ไพ่บทบาท Master"
                        onMouseEnter={() => activateRoleCard("master", false)}
                        onClick={() => activateRoleCard("master", true)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            activateRoleCard("master", true);
                          }
                        }}
                      >
                        <g transform="translate(58, 36) rotate(-13 55 80)">
                          <rect
                            className="card-active-ring"
                            x="-4"
                            y="-4"
                            width="116"
                            height="164"
                            rx="13"
                            fill="none"
                            stroke="#D9A441"
                            strokeWidth="2.5"
                          />
                          <rect
                            x="0"
                            y="0"
                            width="108"
                            height="156"
                            rx="10"
                            fill="url(#ivoryGrad)"
                            stroke="#C9BEA9"
                            strokeWidth="1.5"
                            filter="url(#cardShadow)"
                          />
                          <rect
                            x="7"
                            y="7"
                            width="94"
                            height="142"
                            rx="6"
                            fill="none"
                            stroke="#B68731"
                            strokeWidth="1.2"
                          />
                          <text
                            x="15"
                            y="23"
                            fill="#966C20"
                            fontFamily="var(--font-display), serif"
                            fontSize="11"
                            fontWeight="700"
                          >
                            M
                          </text>
                          <g transform="translate(54, 74)">
                            <circle
                              cx="0"
                              cy="0"
                              r="27"
                              fill="#1C1917"
                              fillOpacity="0.06"
                              stroke="#B68731"
                              strokeWidth="1.2"
                            />
                            <path
                              d="M-15 -4 L-11 -17 L-4 -9 L0 -20 L4 -9 L11 -17 L15 -4 Z"
                              fill="#D9A441"
                              stroke="#7A5311"
                              strokeWidth="1.2"
                              strokeLinejoin="round"
                            />
                            <rect
                              x="-15"
                              y="-2"
                              width="30"
                              height="3.2"
                              rx="1.5"
                              fill="#966C20"
                            />
                            <circle cx="0" cy="11" r="4.2" fill="#1C1917" />
                            <path
                              d="M-2 14 L-3.6 21 H3.6 L2 14 Z"
                              fill="#1C1917"
                            />
                          </g>
                          <text
                            x="54"
                            y="125"
                            textAnchor="middle"
                            fill="#1C1917"
                            fontFamily="var(--font-display), serif"
                            fontSize="11.5"
                            fontWeight="700"
                            letterSpacing="1.5"
                          >
                            MASTER
                          </text>
                          <text
                            x="54"
                            y="137"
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
                        aria-pressed={activeRole === "commoner"}
                        aria-label="ไพ่บทบาท Commoner"
                        onMouseEnter={() => activateRoleCard("commoner", false)}
                        onClick={() => activateRoleCard("commoner", true)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            activateRoleCard("commoner", true);
                          }
                        }}
                      >
                        <g transform="translate(212, 38) rotate(13 54 80)">
                          <rect
                            className="card-active-ring"
                            x="-4"
                            y="-4"
                            width="116"
                            height="164"
                            rx="13"
                            fill="none"
                            stroke="#D9A441"
                            strokeWidth="2.5"
                          />
                          <rect
                            x="0"
                            y="0"
                            width="108"
                            height="156"
                            rx="10"
                            fill="url(#ivoryGrad)"
                            stroke="#C9BEA9"
                            strokeWidth="1.5"
                            filter="url(#cardShadow)"
                          />
                          <rect
                            x="7"
                            y="7"
                            width="94"
                            height="142"
                            rx="6"
                            fill="none"
                            stroke="#57504B"
                            strokeOpacity="0.55"
                            strokeWidth="1.2"
                          />
                          <text
                            x="15"
                            y="23"
                            fill="#57504B"
                            fontFamily="var(--font-display), serif"
                            fontSize="11"
                            fontWeight="700"
                          >
                            C
                          </text>
                          <g transform="translate(54, 73)">
                            <circle
                              cx="0"
                              cy="0"
                              r="27"
                              fill="#1C1917"
                              fillOpacity="0.06"
                              stroke="#57504B"
                              strokeOpacity="0.55"
                              strokeWidth="1.2"
                            />
                            <circle
                              cx="-3"
                              cy="-4"
                              r="13.5"
                              fill="#FAF6EE"
                              stroke="#1C1917"
                              strokeWidth="2.4"
                            />
                            <path
                              d="M-12 -4 Q-3 -10 6 -4 Q-3 2 -12 -4 Z"
                              fill="none"
                              stroke="#D92B3A"
                              strokeWidth="1.4"
                            />
                            <circle cx="-3" cy="-4" r="2.5" fill="#1C1917" />
                            <line
                              x1="7"
                              y1="7"
                              x2="17"
                              y2="17"
                              stroke="#966C20"
                              strokeWidth="4"
                              strokeLinecap="round"
                            />
                          </g>
                          <text
                            x="54"
                            y="125"
                            textAnchor="middle"
                            fill="#1C1917"
                            fontFamily="var(--font-display), serif"
                            fontSize="10.5"
                            fontWeight="700"
                            letterSpacing="1.2"
                          >
                            COMMONER
                          </text>
                          <text
                            x="54"
                            y="137"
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

                      {/* CENTER CARD: INSIDER */}
                      <g
                        id="roleCardInsider"
                        className={`hero-card-group ${
                          activeRole === "insider" ? "is-active" : ""
                        }`}
                        tabIndex={0}
                        role="button"
                        aria-pressed={activeRole === "insider"}
                        aria-label="ไพ่บทบาท Insider"
                        onMouseEnter={() => activateRoleCard("insider", false)}
                        onClick={() => activateRoleCard("insider", true)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            activateRoleCard("insider", true);
                          }
                        }}
                      >
                        <g transform="translate(133, 22)">
                          <rect
                            className="card-active-ring"
                            x="-4"
                            y="-4"
                            width="122"
                            height="174"
                            rx="14"
                            fill="none"
                            stroke="#F2CA74"
                            strokeWidth="2.4"
                          />
                          <rect
                            x="0"
                            y="0"
                            width="114"
                            height="166"
                            rx="11"
                            fill="#F4EFE6"
                            filter="url(#cardShadow)"
                          />
                          <rect
                            x="4"
                            y="4"
                            width="106"
                            height="158"
                            rx="8"
                            fill="url(#insiderGrad)"
                          />
                          <rect
                            x="9"
                            y="9"
                            width="96"
                            height="148"
                            rx="5"
                            fill="none"
                            stroke="#D9A441"
                            strokeOpacity="0.7"
                            strokeWidth="1.2"
                          />
                          <polygon
                            points="57,19 94,78 57,137 20,78"
                            fill="none"
                            stroke="#D9A441"
                            strokeOpacity="0.25"
                            strokeWidth="1"
                          />
                          <g transform="translate(57, 74)">
                            <line
                              x1="0"
                              y1="-32"
                              x2="0"
                              y2="-23"
                              stroke="#F2CA74"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                            />
                            <line
                              x1="-20"
                              y1="-24"
                              x2="-14"
                              y2="-18"
                              stroke="#F2CA74"
                              strokeOpacity="0.7"
                              strokeWidth="1.2"
                              strokeLinecap="round"
                            />
                            <line
                              x1="20"
                              y1="-24"
                              x2="14"
                              y2="-18"
                              stroke="#F2CA74"
                              strokeOpacity="0.7"
                              strokeWidth="1.2"
                              strokeLinecap="round"
                            />
                            <polygon
                              points="0,-23 26,15 -26,15"
                              fill="#1A090D"
                              fillOpacity="0.55"
                              stroke="#F2CA74"
                              strokeWidth="1.5"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M-16 4 Q0 -8 16 4 Q0 16 -16 4 Z"
                              fill="#F4EFE6"
                              stroke="#1C1917"
                              strokeWidth="1.3"
                            />
                            <circle cx="0" cy="4" r="5.8" fill="#D92B3A" />
                            <circle cx="0" cy="4" r="2.6" fill="#1C1917" />
                            <circle cx="2" cy="2" r="1.1" fill="#FFFFFF" />
                          </g>
                          <text
                            x="57"
                            y="132"
                            textAnchor="middle"
                            fill="#F4EFE6"
                            fontFamily="var(--font-display), serif"
                            fontSize="13"
                            fontWeight="700"
                            letterSpacing="2"
                          >
                            INSIDER
                          </text>
                          <text
                            x="57"
                            y="145"
                            textAnchor="middle"
                            fill="#F2CA74"
                            fontFamily="var(--font-sans), sans-serif"
                            fontSize="8.8"
                            fontWeight="600"
                          >
                            จอมบงการแฝงตัว
                          </text>
                          <g transform="translate(22, 22)">
                            <circle
                              cx="0"
                              cy="0"
                              r="9"
                              fill="url(#waxSealGrad)"
                              stroke="#F2CA74"
                              strokeWidth="1"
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
                  </div>

                  <p className="hero-hint-text font-mono-jb">แตะไพ่ดูบทบาท</p>

                  {/* Title Overlaid Neatly Along Bottom Edge of Crest */}
                  <div className="hero-title-block">
                    <h1 className="hero-title-heading font-display">
                      INSIDER{" "}
                      <span className="hero-title-slash font-mono-jb">
                        //
                      </span>{" "}
                      TABLETOP BRIEFING
                    </h1>
                    <p className="hero-title-sub">
                      บอร์ดเกมจับไต๋สำหรับตั้งวงเล่นด้วยกันหรือคุยเสียง — ไร้จอกลาง
                    </p>
                    {lastRoomCode && (
                      <button
                        type="button"
                        onClick={() => router.push(`/room/${lastRoomCode}`)}
                        style={{
                          marginTop: "6px",
                          padding: "4px 12px",
                          borderRadius: "999px",
                          border: "1px solid rgba(217,164,65,0.65)",
                          background: "rgba(217,164,65,0.16)",
                          color: "#F2CA74",
                          fontSize: "11px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        ↩ กลับเข้าวงล่าสุด ({lastRoomCode})
                      </button>
                    )}
                  </div>

                  {/* Interactive Role Tooltip Bar */}
                  <div className="role-tooltip-bar">
                    <span
                      className={`role-caption-badge font-mono-jb ${roleInfo.badgeClass}`}
                    >
                      {roleInfo.badge}
                    </span>
                    <p className="role-caption-text">{roleInfo.text}</p>
                  </div>
                </section>

                {/* ==========================================================
                     LAYER 2 (PORTRAIT SHARED) / MID-LEFT (DESKTOP):
                     PLAYER IDENTITY PAPER SLIP + LIVE SEAT PREVIEW
                     ========================================================== */}
                <section
                  id="identityCard"
                  className={`ivory-card ${shakeIdentity ? "animate-shake" : ""}`}
                >
                  {/* Brass Paperclip */}
                  <svg
                    className="brass-paperclip"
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

                  <div className="identity-head-row">
                    <label htmlFor="nicknameInput" className="identity-label">
                      <span className="identity-dot" />
                      ชื่อเล่นของคุณ
                    </label>

                    {/* Compact Live Mini Seat Preview */}
                    <div className="mini-seat-preview">
                      <div className="seat-pill-badge">
                        <span className="seat-initial">{previewInitial}</span>
                        <span className="seat-preview-name">{previewName}</span>
                      </div>
                      <div
                        className="mini-role-card"
                        title="ไพ่บทบาทคว่ำหน้า"
                      >
                        <span>✦</span>
                      </div>
                    </div>
                  </div>

                  <input
                    ref={nicknameInputRef}
                    id="nicknameInput"
                    type="text"
                    maxLength={18}
                    autoComplete="off"
                    value={playerName}
                    onChange={(e) => handleNicknameChange(e.target.value)}
                    placeholder="เช่น มายด์, ต้น, ก้อง..."
                    className="nickname-input"
                  />

                  {nicknameError && (
                    <p className="nickname-error-msg" role="alert">
                      <span>
                        ⚠ กรุณาระบุชื่อเล่นของคุณก่อนเปิดโต๊ะหรือเข้าร่วมห้อง
                      </span>
                    </p>
                  )}
                </section>

                {/* ==========================================================
                     LAYER 3 HEADER (PORTRAIT ONLY): DOSSIER FOLDER TABS
                     ========================================================== */}
                <div id="portraitTabsBar" className="portrait-only">
                  <div
                    className="dossier-tabs"
                    role="tablist"
                    aria-label="เลือกโหมดเข้าเล่น"
                  >
                    <button
                      id="tabBtnCreate"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "create"}
                      onClick={() => switchPortraitTab("create")}
                      className={`dossier-tab-btn ${
                        activeTab === "create" ? "is-active" : ""
                      }`}
                    >
                      <span>🃏</span>
                      <span>เปิดโต๊ะใหม่</span>
                    </button>
                    <button
                      id="tabBtnJoin"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "join"}
                      onClick={() => switchPortraitTab("join")}
                      className={`dossier-tab-btn ${
                        activeTab === "join" ? "is-active" : ""
                      }`}
                    >
                      <span>🎟️</span>
                      <span>เข้าห้องเพื่อน</span>
                    </button>
                  </div>
                </div>

                {/* ==========================================================
                     TAB 1 (PORTRAIT) / RIGHT COLUMN (DESKTOP):
                     DECK SELECTION (CAROUSEL ON PORTRAIT, FEATURED + 2x2 ON DESKTOP)
                     ========================================================== */}
                <section
                  id="panelCreate"
                  className={`panel-create ${
                    activeTab !== "create" ? "tab-panel-hidden-portrait" : ""
                  }`}
                >
                  <div className="decks-header-row">
                    <h2 className="decks-heading-title">
                      เลือกกองคำศัพท์
                      <span className="decks-heading-code font-mono-jb">
                        (PHYSICAL DECKS)
                      </span>
                    </h2>

                    <button
                      id="deckLayoutToggle"
                      type="button"
                      onClick={toggleDeckLayout}
                      className="portrait-only deck-layout-toggle font-mono-jb"
                    >
                      <span>
                        {portraitDeckMode === "carousel"
                          ? "มุมมองกริด"
                          : "มุมมองปัดซ้าย-ขวา"}
                      </span>
                    </button>
                  </div>

                  {/* 5 Physical Deck Boxes */}
                  <div
                    ref={deckCollectionRef}
                    onScroll={handleDeckScroll}
                    className={`deck-collection ${
                      portraitDeckMode === "carousel"
                        ? "mode-carousel"
                        : "mode-grid"
                    }`}
                  >
                    {DECK_OPTIONS.map((deckOpt) => {
                      const isSelected = selectedDeck === deckOpt.id;
                      const count = getDeckCount(deckOpt.id);
                      const cardClass = [
                        "deck-option",
                        deckOpt.featured ? "deck-featured" : "",
                        deckOpt.obsidian
                          ? "deck-card-obsidian"
                          : "deck-card-ivory",
                        isSelected ? "is-selected" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");

                      return (
                        <button
                          key={deckOpt.id}
                          ref={(el) => {
                            deckButtonRefs.current[deckOpt.index] = el;
                          }}
                          type="button"
                          onClick={() => selectDeck(deckOpt.id, deckOpt.index)}
                          aria-pressed={isSelected}
                          className={cardClass}
                        >
                          {deckOpt.obsidian && (
                            <span
                              className="obsidian-wax-orb"
                              aria-hidden="true"
                            />
                          )}

                          <div
                            className={`deck-card-top ${
                              deckOpt.featured ? "deck-card-top-featured" : ""
                            }`}
                          >
                            <div
                              className={`deck-card-meta-row ${
                                deckOpt.featured
                                  ? "deck-card-meta-row-featured"
                                  : ""
                              }`}
                            >
                              <div
                                className={
                                  deckOpt.featured
                                    ? "deck-icon-featured"
                                    : deckOpt.obsidian
                                    ? "deck-icon-obsidian"
                                    : "deck-icon-std"
                                }
                              >
                                <DeckIcon id={deckOpt.id} />
                              </div>

                              <div className="deck-title-group">
                                {deckOpt.featured ? (
                                  <div className="deck-title-wrap">
                                    <span className="deck-title-featured font-heading">
                                      {deckOpt.name}
                                    </span>
                                    <span className="deck-rec-badge">
                                      ★ แนะนำ
                                    </span>
                                  </div>
                                ) : (
                                  <span
                                    className={`font-heading ${
                                      deckOpt.obsidian
                                        ? "deck-title-obsidian"
                                        : "deck-title-std"
                                    }`}
                                  >
                                    {deckOpt.name}
                                  </span>
                                )}
                                <span
                                  className={`font-mono-jb ${
                                    deckOpt.obsidian
                                      ? "deck-subtitle-obsidian"
                                      : "deck-subtitle-code"
                                  }`}
                                >
                                  {deckOpt.subtitle}
                                </span>
                              </div>
                            </div>

                            <span
                              className={`font-mono-jb ${
                                deckOpt.obsidian
                                  ? "deck-count-pill-obsidian"
                                  : "deck-count-pill"
                              }`}
                            >
                              {count} ใบ
                            </span>
                          </div>

                          <div className="deck-card-bottom">
                            <p
                              className={
                                deckOpt.obsidian
                                  ? "deck-desc-obsidian"
                                  : "deck-desc-muted"
                              }
                            >
                              {deckOpt.desc}
                            </p>
                            {isSelected && (
                              <span
                                className={`selected-badge font-mono-jb animate-stamp ${
                                  deckOpt.obsidian ? "is-brass" : ""
                                }`}
                              >
                                ✓ เลือกแล้ว
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Carousel Dot Indicators (Portrait Carousel Mode Only) */}
                  {portraitDeckMode === "carousel" && (
                    <div className="portrait-only carousel-dots">
                      {DECK_OPTIONS.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => handleDotClick(d.index)}
                          className={`carousel-dot ${
                            activeDot === d.index ? "is-active" : ""
                          }`}
                          aria-label={`สำรับ ${d.index + 1}`}
                        />
                      ))}
                    </div>
                  )}

                  {apiError && (
                    <div className="api-error-banner" role="alert">
                      {apiError}
                    </div>
                  )}

                  {/* Desktop-Only Primary CTA ("เปิดโต๊ะใหม่") */}
                  <div className="desktop-only desktop-cta-wrap">
                    <div className="desktop-summary-row">
                      <span className="desktop-summary-label">
                        สำรับที่เลือก:{" "}
                        <strong className="desktop-summary-value">
                          {selectedDeckMeta.name} ({selectedDeckCount} ใบ)
                        </strong>
                      </span>
                      <span className="desktop-ready-tag font-mono-jb">
                        READY TO DEAL
                      </span>
                    </div>
                    <button
                      id="desktopCreateBtn"
                      type="button"
                      onClick={() => void handleCreateTable()}
                      disabled={loading !== null}
                      className="btn-crimson-3d desktop-create-btn"
                    >
                      <span className="desktop-create-icon" aria-hidden="true">
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <circle cx="12" cy="12" r="7" />
                          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
                        </svg>
                      </span>
                      <span className="desktop-create-text">
                        <span className="desktop-create-title font-heading">
                          {loading === "create"
                            ? "กำลังเปิดโต๊ะใหม่..."
                            : "เปิดโต๊ะใหม่ (4–8 คน)"}
                        </span>
                        <span className="desktop-create-sub font-mono-jb">
                          CREATE ROOM &amp; INVITE VIA QR OR LINK
                        </span>
                      </span>
                    </button>
                  </div>
                </section>

                {/* ==========================================================
                     TAB 2 (PORTRAIT) / BOTTOM-LEFT (DESKTOP):
                     PERFORATED IVORY INVITE TICKET WITH 4-BOX CODE INPUT
                     ========================================================== */}
                <section
                  id="panelJoin"
                  className={`panel-join ${
                    activeTab !== "join" ? "tab-panel-hidden-portrait" : ""
                  }`}
                >
                  <div
                    className={`invite-ticket ${
                      shakeTicket ? "animate-shake" : ""
                    }`}
                  >
                    <span className="ticket-notch-left" aria-hidden="true" />
                    <span className="ticket-notch-right" aria-hidden="true" />

                    <div className="ticket-head-row">
                      <span className="ticket-head-label">
                        <span>🎟️</span>
                        <span>รหัสห้องจากเพื่อน (4 หลัก)</span>
                      </span>
                      <span className="ticket-admission-tag font-mono-jb">
                        ADMISSION
                      </span>
                    </div>

                    {/* 4 Individual Monospace Code Boxes */}
                    <div id="codeBoxesGroup" className="code-boxes-grid">
                      {codeChars.map((ch, idx) => (
                        <input
                          key={idx}
                          ref={(el) => {
                            codeBoxRefs.current[idx] = el;
                          }}
                          type="text"
                          maxLength={1}
                          inputMode="text"
                          autoComplete="off"
                          placeholder={CODE_PLACEHOLDERS[idx]}
                          value={ch}
                          onChange={(e) => handleCodeChange(idx, e.target.value)}
                          onKeyDown={(e) => handleCodeKeyDown(idx, e)}
                          onPaste={handleCodePaste}
                          className="code-box"
                          aria-label={`รหัสห้องตัวที่ ${idx + 1}`}
                        />
                      ))}
                    </div>

                    <p className="ticket-helper-text">
                      พิมพ์หรือวางรหัส 4 หลักจากเพื่อนในวง หรือสแกน QR เพื่อเข้าร่วมทันที
                    </p>

                    {codeError && (
                      <p className="ticket-join-error" role="alert">
                        {codeError}
                      </p>
                    )}

                    {/* Desktop-Only Inline Join Button */}
                    <div className="desktop-only desktop-join-wrap">
                      <button
                        id="desktopJoinBtn"
                        type="button"
                        onClick={() => void handleJoinTable()}
                        disabled={loading !== null}
                        className="btn-brass-3d desktop-join-btn font-heading"
                      >
                        {loading === "join"
                          ? "กำลังเข้าร่วมโต๊ะ..."
                          : "เข้าร่วมโต๊ะด้วยรหัสนี้"}
                      </button>
                    </div>
                  </div>

                  {apiError && activeTab === "join" && (
                    <div className="portrait-only api-error-banner" role="alert">
                      {apiError}
                    </div>
                  )}
                </section>
              </div>
            </main>

            {/* ==============================================================
                 LAYER 4 (PORTRAIT ONLY): STICKY THUMB-ZONE BOTTOM TRAY
                 ============================================================== */}
            <footer
              id="portraitStickyTray"
              className="sticky-thumb-tray portrait-only"
            >
              {activeTab === "create" ? (
                <button
                  id="portraitPrimaryBtn"
                  type="button"
                  onClick={() => void handleCreateTable()}
                  disabled={loading !== null}
                  className="btn-crimson-3d portrait-primary-btn"
                >
                  <span className="portrait-cta-title font-heading">
                    {loading === "create"
                      ? "กำลังเปิดโต๊ะใหม่..."
                      : "เปิดโต๊ะใหม่ (4–8 คน)"}
                  </span>
                  <span className="portrait-cta-sub">
                    สำรับ: {selectedDeckMeta.name} ({selectedDeckCount} ใบ)
                  </span>
                </button>
              ) : (
                <button
                  id="portraitPrimaryBtn"
                  type="button"
                  onClick={() => void handleJoinTable()}
                  disabled={loading !== null}
                  className="btn-brass-3d portrait-primary-btn"
                >
                  <span className="portrait-cta-title font-heading">
                    {loading === "join" ? "กำลังเข้าร่วมโต๊ะ..." : "เข้าร่วมโต๊ะ"}
                  </span>
                  <span className="portrait-cta-sub is-brass-sub">
                    {roomCodeValue.length === 4
                      ? `รหัสห้อง: ${roomCodeValue} • พร้อมเข้าร่วม`
                      : "กรอกรหัสห้องให้ครบ 4 หลัก"}
                  </span>
                </button>
              )}
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}
