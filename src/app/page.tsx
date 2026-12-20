"use client";

import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  SPECIFIC_DECK_IDS,
  WORD_BANK,
  deriveLegacyDeckId,
  formatDeckSummary,
  getWordCountForDecks,
} from "@/data/words";
import { EyeKeyholeIcon } from "@/components/InsiderIcons";
import { RulesModal } from "@/components/RulesModal";
import { fetchWithTimeout, isAbortError } from "@/lib/http";
import { sanitizePlayerName } from "@/lib/roomRules";
import { playTactileSound } from "@/lib/sound";
import type { SpecificDeckId } from "@/lib/types";

type HomeTab = "create" | "join";

const DECK_OPTIONS: { id: SpecificDeckId; name: string }[] = [
  { id: "everyday", name: "ข้าวของในชีวิต" },
  { id: "thai", name: "วัฒนธรรมไทย & ป๊อป" },
  { id: "places", name: "สถานที่ & ปรากฏการณ์" },
  { id: "black", name: "แฟ้มดำ (ระดับยาก)" },
];

function getDeckCount(deckId: SpecificDeckId): number {
  return WORD_BANK.filter((entry) => entry.deck === deckId).length;
}

export default function HomePage() {
  const router = useRouter();
  const nicknameInputRef = useRef<HTMLInputElement>(null);
  const codeBoxRefs = useRef<(HTMLInputElement | null)[]>([]);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [playerName, setPlayerName] = useState("");
  const [nicknameError, setNicknameError] = useState("");

  const [activeTab, setActiveTab] = useState<HomeTab>("create");
  const [selectedDecks, setSelectedDecks] = useState<SpecificDeckId[]>([
    ...SPECIFIC_DECK_IDS,
  ]);

  function toggleDeck(deckId: SpecificDeckId) {
    setSelectedDecks((prev) => {
      if (prev.includes(deckId)) {
        if (prev.length === 1) return prev; // Keep at least 1 deck selected
        return prev.filter((id) => id !== deckId);
      }
      return [...prev, deckId];
    });
    playTactileSound("card", soundEnabled);
  }

  const [codeChars, setCodeChars] = useState<string[]>(["", "", "", ""]);
  const [codeError, setCodeError] = useState("");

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

  const roomCodeValue = codeChars.join("");

  function toggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem("insider_sfx", next ? "on" : "off");
    if (next) playTactileSound("card", true);
  }

  function validateNickname(): string | null {
    const clean = sanitizePlayerName(playerName);
    if (!clean) {
      setNicknameError("กรุณาระบุชื่อเล่นของคุณก่อนเปิดโต๊ะหรือเข้าร่วมห้อง");
      nicknameInputRef.current?.focus();
      playTactileSound("error", soundEnabled);
      return null;
    }
    setNicknameError("");
    return clean;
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
        body: JSON.stringify({
          playerName: cleanName,
          deck: deriveLegacyDeckId(selectedDecks),
          decks: selectedDecks,
        }),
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
          {/* Minimal Top Bar */}
          <header className="ib-topbar">
            <button
              type="button"
              className="ib-nav-btn mono"
              onClick={toggleSound}
              aria-label={soundEnabled ? "ปิดเสียงเอฟเฟกต์" : "เปิดเสียงเอฟเฟกต์"}
              title="เปิด/ปิดเสียงเอฟเฟกต์"
            >
              {soundEnabled ? "SFX ON" : "SFX OFF"}
            </button>
            <span className="ib-top-title">
              INSIDER
            </span>
            <button
              type="button"
              className="ib-nav-btn ib-nav-btn--paper"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setRulesOpen(true);
              }}
              aria-label="เปิดกติกาเกม"
            >
              กติกา
            </button>
          </header>

          {/* Main Game Box & Table Entry Slip */}
          <main className="ib-split">
            <div className="flex flex-col items-center text-center py-2">
              <EyeKeyholeIcon width={104} className="mb-3" />
              <h1 className="ib-brand-title">
                IN<span>SI</span>DER
              </h1>
              <p className="font-body text-sm text-ivory/80 mt-2.5">
                ใครกำลังชักใยคำตอบอยู่ในวงนี้?
              </p>

              {lastRoomCode && (
                <button
                  type="button"
                  onClick={() => router.push(`/room/${lastRoomCode}`)}
                  className="mt-5 px-4 py-2.5 border border-ivory/35 hover:border-ivory bg-felt-edge/70 font-heading text-xs font-bold text-ivory transition"
                >
                  กลับเข้าวงล่าสุด (<span className="mono">{lastRoomCode}</span>) →
                </button>
              )}
            </div>

            <div className="op-slip p-5 sm:p-6 flex flex-col gap-4 w-full max-w-md mx-auto md:-rotate-[0.6deg]">
              <div className="flex items-baseline justify-between border-b-2 border-ink pb-2">
                <span className="font-heading text-sm font-extrabold text-ink">
                  ลงชื่อเข้าวง
                </span>
                <span className="mono text-[11px] font-bold tracking-wider text-crimson">
                  TABLE ENTRY
                </span>
              </div>

              <div className="ib-tabs" role="tablist" aria-label="โหมดเข้าห้อง">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "create"}
                  className={`ib-tab ${activeTab === "create" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("create");
                    setCodeError("");
                    setApiError("");
                    playTactileSound("rustle", soundEnabled);
                  }}
                >
                  สร้างโต๊ะ
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "join"}
                  className={`ib-tab ${activeTab === "join" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("join");
                    setCodeError("");
                    setApiError("");
                    playTactileSound("rustle", soundEnabled);
                  }}
                >
                  ใส่รหัส 4 ตัว
                </button>
              </div>

              <div>
                <label
                  htmlFor="homeNickname"
                  className="font-heading text-xs font-bold text-ink-soft block mb-1"
                >
                  ชื่อเล่นของคุณในวง
                </label>
                <input
                  ref={nicknameInputRef}
                  id="homeNickname"
                  type="text"
                  maxLength={20}
                  className="op-line-input"
                  placeholder="เช่น มายด์, ต้น, แพรว..."
                  value={playerName}
                  onChange={(e) => {
                    setPlayerName(e.target.value);
                    if (nicknameError) setNicknameError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (activeTab === "create") void handleCreateTable();
                      else void handleJoinTable();
                    }
                  }}
                />
                {nicknameError && (
                  <p role="alert" className="text-xs text-crimson-dark font-semibold mt-1.5">
                    {nicknameError}
                  </p>
                )}
              </div>

              {activeTab === "join" ? (
                <div>
                  <span className="font-heading text-xs font-bold text-ink-soft block mb-1.5">
                    รหัสห้อง 4 หลัก
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {codeChars.map((ch, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          codeBoxRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="text"
                        autoCapitalize="characters"
                        maxLength={4}
                        aria-label={`รหัสห้องตัวที่ ${idx + 1}`}
                        className="ib-code-box"
                        value={ch}
                        placeholder={["Y", "4", "E", "H"][idx]}
                        onChange={(e) => handleCodeChange(idx, e.target.value)}
                        onKeyDown={(e) => handleCodeKeyDown(idx, e)}
                        onPaste={handleCodePaste}
                      />
                    ))}
                  </div>
                  {codeError && (
                    <p role="alert" className="text-xs text-crimson-dark font-semibold mt-1.5">
                      {codeError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="border-t border-ink/15 pt-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-heading text-xs font-bold text-ink">
                      เลือกกองการ์ดคำศัพท์ ({getWordCountForDecks(selectedDecks)} คำ)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDecks([...SPECIFIC_DECK_IDS]);
                        playTactileSound("card", soundEnabled);
                      }}
                      className={`font-heading text-xs font-bold px-2.5 py-1 border-2 transition ${
                        selectedDecks.length === SPECIFIC_DECK_IDS.length
                          ? "border-ink bg-crimson text-white"
                          : "border-ink/40 text-ink hover:border-ink"
                      }`}
                    >
                      ทั้งหมด
                    </button>
                  </div>
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="group"
                    aria-label="เลือกหมวดคำศัพท์"
                  >
                    {DECK_OPTIONS.map((opt, idx) => {
                      const active = selectedDecks.includes(opt.id);
                      const deckNum = String(idx + 1).padStart(2, "0");
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDeck(opt.id)}
                          className={`px-3 py-2 text-left border-2 transition ${
                            active
                              ? "bg-ink border-ink text-ivory shadow-[2px_2px_0_#D93829]"
                              : "bg-white border-ink text-ink shadow-[2px_2px_0_#D8CFC0] hover:bg-ivory-mid"
                          }`}
                        >
                          <span className="flex items-center justify-between gap-1">
                            <span
                              className={`mono text-[10px] font-bold ${
                                active ? "text-crimson-bright" : "text-ink-soft"
                              }`}
                            >
                              {deckNum}
                            </span>
                            <span className="mono text-[10px] opacity-75">
                              {getDeckCount(opt.id)}
                            </span>
                          </span>
                          <span className="block font-heading text-xs font-bold truncate mt-0.5">
                            {opt.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="font-body text-xs text-ink-soft mt-2">
                    ที่เลือก: {formatDeckSummary("all", selectedDecks)}
                  </p>
                </div>
              )}

              {apiError && (
                <p role="alert" className="text-xs text-crimson-dark font-semibold bg-[#FDECEA] border border-crimson px-3 py-2">
                  {apiError}
                </p>
              )}
            </div>
          </main>

          {/* Bottom Thumb-Zone CTA */}
          <footer className="ib-dock">
            <button
              type="button"
              disabled={loading !== null}
              className="ib-primary-btn"
              onClick={() => {
                if (activeTab === "create") void handleCreateTable();
                else void handleJoinTable();
              }}
            >
              {loading === "create"
                ? "กำลังเปิดโต๊ะ..."
                : loading === "join"
                ? "กำลังเข้าโต๊ะ..."
                : activeTab === "create"
                ? "สร้างโต๊ะเล่นเลย →"
                : roomCodeValue.length === 4
                ? `เข้าโต๊ะ ${roomCodeValue} →`
                : "เข้าโต๊ะด้วยรหัส →"}
            </button>
          </footer>
        </div>
      </div>

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
