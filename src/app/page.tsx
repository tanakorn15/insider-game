"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DECK_LABELS } from "@/data/words";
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
    <main className="app-shell">
      <section className="pager-frame">
        <header className="pager-topbar">
          <div>
            <span className="stamp-mini">DISCORD VOICE EDITION</span>
            <h1 className="masthead-title">INSIDER // DOSSIER</h1>
            <p className="masthead-sub">
              บอร์ดเกมจับไส้ศึกสำหรับเล่นผ่านเสียง Discord — ไร้จอกลาง
            </p>
          </div>
        </header>

        {error && <div className="error-banner">{error}</div>}

        <div className="field-group">
          <label className="field-label" htmlFor="playerNameInput">
            ชื่อเล่นของคุณ (แสดงให้เพื่อนในวงเห็น)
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

        <form onSubmit={handleJoin} className="stamp-pad-stack">
          <div className="field-group">
            <label className="field-label" htmlFor="roomCodeInput">
              เข้าห้องที่มีอยู่แล้ว (ใส่รหัสห้องจากเพื่อน)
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
            className="tactile-key tactile-key--ping"
            disabled={loading !== null}
          >
            <span>{loading === "join" ? "กำลังเข้าห้อง..." : "เข้าร่วมห้อง"}</span>
          </button>
        </form>

        <div className="divider-rule">หรือสร้างห้องใหม่</div>

        <form onSubmit={handleCreate} className="stamp-pad-stack">
          <div className="field-group">
            <span className="field-label">เลือกหมวดคำศัพท์</span>
            <div className="deck-grid">
              {(Object.keys(DECK_LABELS) as DeckId[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`deck-chip ${deck === key ? "is-selected" : ""}`}
                  onClick={() => setDeck(key)}
                >
                  <strong>{DECK_LABELS[key].name}</strong>
                  <small>{DECK_LABELS[key].desc}</small>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="tactile-key tactile-key--found"
            disabled={loading !== null}
          >
            <span>
              {loading === "create" ? "กำลังสร้างแฟ้มคดี..." : "สร้างห้องใหม่ (4–8 คน)"}
            </span>
            <small>สร้างรหัสห้องและลิงก์ส่งเข้า Discord</small>
          </button>
        </form>
      </section>
    </main>
  );
}
