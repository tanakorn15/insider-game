"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import type { DeckId } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [deck, setDeck] = useState<DeckId>("all");
  const [loading, setLoading] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setPlayerName(savedName);

    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get("join");
    if (joinCode) {
      setRoomCode(joinCode.toUpperCase().slice(0, 6));
    }
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanName = playerName.trim();
    if (!cleanName) {
      setError("กรุณากรอกชื่อเล่นก่อนสร้างห้อง");
      return;
    }

    setLoading("create");
    try {
      localStorage.setItem("insider_player_name", cleanName);
      const res = await fetch("/api/room/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: cleanName, deck }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "สร้างห้องไม่สำเร็จ");

      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({
          playerId: data.playerId,
          playerToken: data.playerToken,
        })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      setLoading(null);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanName = playerName.trim();
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode) {
      setError("กรุณากรอกรหัสห้อง");
      return;
    }

    setLoading("join");
    try {
      if (cleanName) localStorage.setItem("insider_player_name", cleanName);

      const savedRaw = localStorage.getItem(`insider_session_${cleanCode}`);
      const saved = savedRaw ? JSON.parse(savedRaw) : null;

      const res = await fetch("/api/room/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: cleanCode,
          playerName: cleanName,
          playerId: saved?.playerId,
          playerToken: saved?.playerToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เข้าห้องไม่สำเร็จ");

      localStorage.setItem(
        `insider_session_${data.roomCode}`,
        JSON.stringify({
          playerId: data.playerId,
          playerToken: data.playerToken,
        })
      );
      router.push(`/room/${data.roomCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      setLoading(null);
    }
  }

  return (
    <main className="tabletop-stage">
      <div className="table-overhead-lamp" aria-hidden="true" />
      <section className="lobby-table">
        <div className="lobby-playmat lobby-playmat--compact">
          <header className="lobby-header">
            <div>
              <span className="case-seal mono">DISCORD VOICE TABLETOP</span>
              <h1>INSIDER // TABLETOP BRIEFING</h1>
              <p className="lobby-sub">
                บอร์ดเกมจับไส้ศึกสำหรับคุยเสียงผ่าน Discord — ไร้จอกลาง
              </p>
            </div>
          </header>

          {error && <div className="error-banner">{error}</div>}

          <div className="entry-row">
            <div className="field-group">
              <label className="field-label mono" htmlFor="playerNameInput">
                ชื่อเล่นของคุณ
              </label>
              <input
                id="playerNameInput"
                type="text"
                className="text-input"
                placeholder="เช่น มายด์, ต้น, ก้อง..."
                maxLength={20}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
              />
            </div>

            <form onSubmit={handleJoin} className="join-inline-form">
              <div className="field-group">
                <label className="field-label mono" htmlFor="roomCodeInput">
                  รหัสห้องจากเพื่อน
                </label>
                <input
                  id="roomCodeInput"
                  type="text"
                  className="text-input text-input--code"
                  placeholder="XJ49"
                  maxLength={6}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                />
              </div>
              <button
                type="submit"
                className="join-btn"
                disabled={loading !== null}
              >
                {loading === "join" ? "กำลังเข้า..." : "เข้าร่วม"}
              </button>
            </form>
          </div>

          <form onSubmit={handleCreate} className="deck-shelf">
            <span className="shelf-label mono">
              เลือกซองคำศัพท์เพื่อเปิดโต๊ะใหม่ (PHYSICAL DECKS)
            </span>
            <div className="deck-pack-row">
              {(Object.keys(DECK_LABELS) as DeckId[]).map((key) => {
                const count =
                  key === "all"
                    ? WORD_BANK.length
                    : WORD_BANK.filter((w) => w.deck === key).length;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`deck-pack ${deck === key ? "is-selected" : ""}`}
                    onClick={() => setDeck(key)}
                  >
                    <div className="deck-pack-top">
                      <strong>{DECK_LABELS[key].name}</strong>
                      <span className="deck-count-badge">{count} ใบ</span>
                    </div>
                    <small>{DECK_LABELS[key].desc}</small>
                  </button>
                );
              })}
            </div>

            <div className="lobby-bottom-pack" style={{ marginTop: 6 }}>
              <button
                type="submit"
                className="play-primary-btn"
                disabled={loading !== null}
              >
                <span>
                  {loading === "create"
                    ? "กำลังจัดเตรียมโต๊ะ..."
                    : "เปิดโต๊ะใหม่ (4–8 คน)"}
                </span>
                <small className="mono">
                  CREATE ROOM &amp; INVITE VIA DISCORD
                </small>
              </button>
            </div>
          </form>
        </div>
      </section>
    </main>
  );
}
