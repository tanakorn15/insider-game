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
            <line x1="25" y1="20" x2="175" y2="20" stroke="#F2EDE3" strokeWidth="4" />
            <line x1="25" y1="280" x2="175" y2="280" stroke="#F2EDE3" strokeWidth="4" />
            <path d="M40 20 L160 20 L106 146 L94 146 Z" stroke="#F2EDE3" strokeWidth="3" />
            <path d="M40 280 L160 280 L106 154 L94 154 Z" stroke="#F2EDE3" strokeWidth="3" />
            <path d="M62 72 L138 72 L102 142 L98 142 Z" fill="#E31B2D" />
            <path d="M54 276 L146 276 L100 226 Z" fill="#E31B2D" />
          </svg>
        </div>

        <div className="ib-inner">
          {/* Minimal Top Bar */}
          <header className="ib-topbar">
            <button
              type="button"
              className="ib-nav-btn"
              onClick={toggleSound}
              aria-label={soundEnabled ? "ปิดเสียงเอฟเฟกต์" : "เปิดเสียงเอฟเฟกต์"}
              title="เปิด/ปิดเสียงเอฟเฟกต์"
            >
              {soundEnabled ? "SFX ON" : "SFX OFF"}
            </button>
            <span className="ib-top-title">
              <b>INSIDER</b> // BLACK EDITION
            </span>
            <button
              type="button"
              className="ib-nav-btn"
              onClick={() => {
                playTactileSound("card", soundEnabled);
                setRulesOpen(true);
              }}
              aria-label="เปิดกติกาเกม"
            >
              กติกา
            </button>
          </header>

          {/* Main 1:1 Mockup Split */}
          <main className="ib-split">
            <div className="flex flex-col items-center text-center py-2">
              <EyeKeyholeIcon width={104} className="mb-2" />
              <h1 className="ib-brand-title">
                IN<span>SI</span>DER
              </h1>
              <p className="font-mono text-[10px] tracking-[0.22em] text-ivory/55 mt-2">
                ใครกำลังชักใยคำตอบอยู่ในวงนี้?
              </p>

              {lastRoomCode && (
                <button
                  type="button"
                  onClick={() => router.push(`/room/${lastRoomCode}`)}
                  className="mt-5 px-4 py-2 border border-ivory/25 hover:border-crimson bg-black/45 font-mono text-[11px] tracking-[0.12em] text-ivory transition"
                >
                  กลับเข้าวงล่าสุด ({lastRoomCode}) →
                </button>
              )}
            </div>

            <div className="ib-card-dark p-5 flex flex-col gap-3.5 w-full max-w-md mx-auto">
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
                  className="ib-card-kicker block mb-1.5"
                >
                  ชื่อเล่นของคุณในวง
                </label>
                <input
                  ref={nicknameInputRef}
                  id="homeNickname"
                  type="text"
                  maxLength={20}
                  className="ib-input"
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
                  <p role="alert" className="text-xs text-crimson-bright font-semibold mt-1.5">
                    {nicknameError}
                  </p>
                )}
              </div>

              {activeTab === "join" ? (
                <div>
                  <span className="ib-card-kicker block mb-1.5">TABLE CODE</span>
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
                    <p role="alert" className="text-xs text-crimson-bright font-semibold mt-1.5">
                      {codeError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="border-t border-ivory/15 pt-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="ib-card-kicker">
                      สำรับคำศัพท์ ({getWordCountForDecks(selectedDecks)} คำ)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDecks([...SPECIFIC_DECK_IDS]);
                        playTactileSound("card", soundEnabled);
                      }}
                      className={`font-mono text-[10px] px-2 py-0.5 border transition ${
                        selectedDecks.length === SPECIFIC_DECK_IDS.length
                          ? "border-crimson bg-crimson text-white"
                          : "border-ivory/25 text-ivory/75 hover:border-crimson"
                      }`}
                    >
                      เลือกทั้งหมด
                    </button>
                  </div>
                  <div
                    className="grid grid-cols-2 gap-1.5"
                    role="group"
                    aria-label="เลือกหมวดคำศัพท์"
                  >
                    {DECK_OPTIONS.map((opt) => {
                      const active = selectedDecks.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDeck(opt.id)}
                          className={`px-2.5 py-2 text-left border text-xs font-heading font-bold transition ${
                            active
                              ? "bg-crimson border-crimson text-white"
                              : "bg-black border-ivory/15 text-ivory/75 hover:border-crimson/60"
                          }`}
                        >
                          <span className="block truncate">{opt.name}</span>
                          <span className="block font-mono text-[10px] font-normal opacity-80">
                            {getDeckCount(opt.id)} คำ
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="font-mono text-[10px] text-ivory/55 mt-1.5">
                    ที่เลือก: {formatDeckSummary("all", selectedDecks)}
                  </p>
                </div>
              )}

              {apiError && (
                <p role="alert" className="text-xs text-crimson-bright font-semibold bg-crimson/15 border border-crimson/50 px-3 py-2">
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
