"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import { HandDock } from "@/components/HandDock";
import { OpponentRail } from "@/components/OpponentRail";
import { TabletopArena } from "@/components/TabletopArena";
import { getClientDb } from "@/lib/firebaseClient";
import { playTactileSound } from "@/lib/sound";
import type {
  DeckId,
  PublicRoomState,
  SecretRevealResponse,
} from "@/lib/types";

interface LocalSession {
  playerId: string;
  playerToken: string;
}

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = (params?.code ?? "").toUpperCase();

  const [session, setSession] = useState<LocalSession | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);

  const [joinName, setJoinName] = useState("");
  const [joining, setJoining] = useState(false);

  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [roomMissing, setRoomMissing] = useState(false);
  const [secret, setSecret] = useState<SecretRevealResponse | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [pickingGuesser, setPickingGuesser] = useState(false);
  const [depressedKey, setDepressedKey] = useState<string | null>(null);
  const [inspectInfo, setInspectInfo] = useState<{
    title: string;
    desc: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [privateMemos, setPrivateMemos] = useState<
    Record<string, "suspect" | "cleared">
  >({});

  const prevSigCountRef = useRef(0);
  const prevStatusRef = useRef<string | null>(null);
  const prevPingAtRef = useRef(0);
  const timeoutTriggeredRef = useRef(false);
  const voteTriggeredRef = useRef(false);

  // Load saved session & nickname
  useEffect(() => {
    if (!roomCode) return;
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setJoinName(savedName);

    const raw = localStorage.getItem(`insider_session_${roomCode}`);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as LocalSession;
        if (parsed.playerId && parsed.playerToken) {
          setSession(parsed);
        }
      } catch {
        // Ignore malformed local storage
      }
    }
    setSessionChecked(true);
  }, [roomCode]);

  // Real-time Firestore listener on `rooms/{roomCode}`
  useEffect(() => {
    if (!roomCode) return;
    const db = getClientDb();
    const roomRef = doc(db, "rooms", roomCode);

    const unsubscribe = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setRoomMissing(true);
          return;
        }
        setRoomMissing(false);
        setRoom(snap.data() as PublicRoomState);
      },
      (err) => {
        setError(err.message);
      }
    );

    return () => unsubscribe();
  }, [roomCode]);

  // 250ms local clock tick for smooth diegetic ring & hourglass rendering
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Fetch player's private role & word when round starts, skips, or reveals in Vote 1+
  const secretFetchKey = room
    ? `${room.status}:${room.caseNumber}:${room.skipUsed}:${session?.playerId ?? ""}`
    : "";

  useEffect(() => {
    if (!room || !session || room.status === "lobby") {
      setSecret(null);
      return;
    }

    let cancelled = false;
    fetch("/api/room/secret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode,
        playerId: session.playerId,
        playerToken: session.playerToken,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.role) {
          setSecret(data as SecretRevealResponse);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [secretFetchKey, roomCode, room, session]);

  // Reset local round memo & sound cues on room state changes
  useEffect(() => {
    if (!room) return;

    if (room.signals.length > prevSigCountRef.current && room.status === "phase1") {
      playTactileSound("stamp", soundEnabled);
    }
    prevSigCountRef.current = room.signals.length;

    if (prevStatusRef.current === "phase1" && room.status === "phase2") {
      playTactileSound("flip", soundEnabled);
    }
    if (prevStatusRef.current !== room.status && room.status === "phase1") {
      setPrivateMemos({});
      setPickingGuesser(false);
      timeoutTriggeredRef.current = false;
      voteTriggeredRef.current = false;
    }
    prevStatusRef.current = room.status;

    if (room.pingExpiresAt > prevPingAtRef.current && room.pingExpiresAt > Date.now()) {
      playTactileSound("ping", soundEnabled);
    }
    prevPingAtRef.current = room.pingExpiresAt;
  }, [room, soundEnabled]);

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!session) return;
      setError(null);
      setBusyAction(true);
      try {
        const res = await fetch("/api/room/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode,
            playerId: session.playerId,
            playerToken: session.playerToken,
            action,
            ...extra,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
      } catch (err) {
        setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      } finally {
        setBusyAction(false);
      }
    },
    [roomCode, session]
  );

  const remainingSec = useMemo(() => {
    if (!room) return 0;
    const elapsed = Math.max(0, (nowMs - room.phaseStartedAt) / 1000);
    if (room.status === "phase1") {
      return Math.max(0, room.phase1DurationSec - elapsed);
    }
    if (room.status === "phase2") {
      return Math.max(0, room.phase2DurationSec - elapsed);
    }
    return 0;
  }, [room, nowMs]);

  // Auto-notify server when Phase 1 or Phase 2 timer hits 0
  useEffect(() => {
    if (!room || !session) return;
    if (room.status === "phase1" && remainingSec <= 0 && !timeoutTriggeredRef.current) {
      timeoutTriggeredRef.current = true;
      void sendAction("timeout_phase1");
    }
    if (room.status === "phase2" && remainingSec <= 0 && !voteTriggeredRef.current) {
      voteTriggeredRef.current = true;
      void sendAction("start_vote");
    }
  }, [room, session, remainingSec, sendAction]);

  const currentPlayer =
    room?.players.find((p) => p.id === session?.playerId) ?? null;
  const isMaster = Boolean(room && session && room.masterId === session.playerId);
  const isHost = Boolean(room && session && room.hostId === session.playerId);

  const triggerDepress = useCallback((key: string) => {
    setDepressedKey(key);
    setTimeout(() => setDepressedKey(null), 150);
  }, []);

  // PC Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!room || !session) return;
      if (pickingGuesser && e.key === "Escape") {
        setPickingGuesser(false);
        return;
      }
      if (room.status !== "phase1" || pickingGuesser) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (isMaster) {
        if (e.key === "1") {
          triggerDepress("yes");
          void sendAction("stamp", { answer: "yes" });
        } else if (e.key === "2") {
          triggerDepress("no");
          void sendAction("stamp", { answer: "no" });
        } else if (e.key === "3") {
          triggerDepress("maybe");
          void sendAction("stamp", { answer: "maybe" });
        } else if (e.key === "Enter" && tag !== "BUTTON") {
          triggerDepress("found");
          setPickingGuesser(true);
        }
      } else if (e.code === "Space" && tag !== "BUTTON") {
        e.preventDefault();
        void sendAction("ping_hand");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [room, session, isMaster, pickingGuesser, sendAction, triggerDepress]);

  const handleToggleInspect = useCallback((title: string | null, desc = "") => {
    if (!title) {
      setInspectInfo(null);
      return;
    }
    setInspectInfo((prev) =>
      prev && prev.title === title ? null : { title, desc }
    );
  }, []);

  async function handleInlineJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = joinName.trim();
    if (!clean) {
      setError("กรุณากรอกชื่อเล่นก่อนเข้าห้อง");
      return;
    }
    setJoining(true);
    try {
      localStorage.setItem("insider_player_name", clean);
      const res = await fetch("/api/room/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode, playerName: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เข้าห้องไม่สำเร็จ");

      const newSession = {
        playerId: data.playerId,
        playerToken: data.playerToken,
      };
      localStorage.setItem(
        `insider_session_${roomCode}`,
        JSON.stringify(newSession)
      );
      setSession(newSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าห้องไม่สำเร็จ");
    } finally {
      setJoining(false);
    }
  }

  function handleCopyInvite() {
    const url = `${window.location.origin}/room/${roomCode}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    });
  }

  function cycleMemo(targetId: string) {
    setPrivateMemos((prev) => {
      const cur = prev[targetId];
      const next = { ...prev };
      if (!cur) next[targetId] = "suspect";
      else if (cur === "suspect") next[targetId] = "cleared";
      else delete next[targetId];
      return next;
    });
    playTactileSound("peek", soundEnabled);
  }

  if (roomMissing) {
    return (
      <main className="tabletop-stage">
        <div className="table-overhead-lamp" aria-hidden="true" />
        <section className="lobby-table">
          <div className="lobby-playmat lobby-playmat--compact">
            <header className="lobby-header">
              <div>
                <span className="case-seal mono">NOT FOUND</span>
                <h1>ไม่พบห้อง {roomCode}</h1>
                <p className="lobby-sub">
                  ห้องนี้อาจถูกปิดไปแล้ว หรือรหัสห้องไม่ถูกต้อง
                </p>
              </div>
            </header>
            <div className="lobby-bottom-pack">
              <button
                type="button"
                className="play-primary-btn"
                onClick={() => router.push("/")}
              >
                <span>กลับหน้าหลัก</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (!sessionChecked || !room) {
    return (
      <main className="tabletop-stage">
        <div className="table-overhead-lamp" aria-hidden="true" />
        <section className="lobby-table">
          <div className="lobby-playmat lobby-playmat--compact">
            <div>
              <span className="case-seal mono">
                CONNECTING TO ROOM {roomCode}...
              </span>
              <p className="lobby-sub">
                กำลังเชื่อมต่อแฟ้มคดีจาก Google Firestore...
              </p>
            </div>
          </div>
        </section>
      </main>
    );
  }

  // Friend opened invite URL `/room/XXXX` without a session yet
  if (!session || !currentPlayer) {
    return (
      <main className="tabletop-stage">
        <div className="table-overhead-lamp" aria-hidden="true" />
        <section className="lobby-table">
          <div className="lobby-playmat lobby-playmat--compact">
            <header className="lobby-header">
              <div>
                <span className="case-seal mono">INVITATION • ROOM {room.code}</span>
                <h1>เข้าร่วมวง {room.code}</h1>
                <p className="lobby-sub">
                  มีผู้เล่นนั่งรอแล้ว {room.players.length}/8 คน
                </p>
              </div>
            </header>

            {error && <div className="error-banner">{error}</div>}

            <form onSubmit={handleInlineJoin} className="lobby-bottom-pack">
              <div className="field-group" style={{ width: "100%" }}>
                <label className="field-label mono" htmlFor="inlineJoinName">
                  ตั้งชื่อเล่นของคุณสำหรับวง Discord นี้
                </label>
                <input
                  id="inlineJoinName"
                  type="text"
                  className="text-input"
                  placeholder="เช่น ต้น, แพรว..."
                  maxLength={20}
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="play-primary-btn"
                disabled={joining}
              >
                <span>
                  {joining ? "กำลังเข้าร่วม..." : `นั่งโต๊ะห้อง ${room.code}`}
                </span>
              </button>
              <button
                type="button"
                className="chip-action"
                onClick={() => router.push("/")}
              >
                กลับหน้าสร้างห้อง
              </button>
            </form>
          </div>
        </section>
      </main>
    );
  }

  // ==================== LOBBY TABLETOP VIEW ====================
  if (room.status === "lobby") {
    const slots = Array.from({ length: 8 }, (_, idx) => room.players[idx] ?? null);

    return (
      <main className="tabletop-stage">
        <div className="table-overhead-lamp" aria-hidden="true" />
        <section className="lobby-table">
          <div className="lobby-playmat">
            <header className="lobby-header">
              <div>
                <span className="case-seal mono">
                  CASE #{String(room.caseNumber).padStart(3, "0")} • ROOM{" "}
                  {room.code}
                </span>
                <h1>INSIDER // TABLETOP BRIEFING</h1>
              </div>
              <div className="lobby-header-actions">
                <button
                  type="button"
                  className="chip-action mono"
                  onClick={() => setSoundEnabled((v) => !v)}
                >
                  {soundEnabled ? "🔊" : "🔇"}
                </button>
                <button
                  type="button"
                  className="chip-action mono"
                  onClick={handleCopyInvite}
                >
                  {copiedInvite ? "คัดลอกลิงก์แล้ว!" : "คัดลอกลิงก์ Discord"}
                </button>
              </div>
            </header>

            {error && <div className="error-banner">{error}</div>}

            {/* 8 Table Seat Slots */}
            <div className="lobby-seats-wrap">
              <div className="shelf-label mono">
                ที่นั่งรอบโต๊ะ ({room.players.length} / 8 PLAYERS • ขั้นต่ำ 4 คน)
              </div>
              <div className="lobby-seats">
                {slots.map((p, idx) =>
                  p ? (
                    <div
                      key={p.id}
                      className="lobby-seat-slot"
                      data-slot={idx}
                    >
                      <span className="token-avatar">{p.name.charAt(0)}</span>
                      <span>{p.name}</span>
                      {p.id === room.hostId && (
                        <span className="host-crown-badge">👑 HOST</span>
                      )}
                    </div>
                  ) : (
                    <div
                      key={`empty-${idx}`}
                      className="lobby-seat-slot is-empty"
                      data-slot={idx}
                    >
                      <span>ที่นั่งว่าง</span>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Physical Deck Boxes */}
            <div className="deck-shelf">
              <div className="shelf-label mono">
                เลือกซองคำศัพท์{" "}
                {isHost ? "(PHYSICAL DECKS)" : "(HOST เป็นผู้เลือก)"}
              </div>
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
                      disabled={!isHost || busyAction}
                      className={`deck-pack ${
                        room.deck === key ? "is-selected" : ""
                      }`}
                      onClick={() =>
                        void sendAction("set_deck", { deck: key })
                      }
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
            </div>

            {/* Quick Game Settings + Start CTA */}
            <div className="lobby-bottom-pack">
              <div className="quick-settings-strip">
                <div className="setting-item">
                  <span className="mono setting-lbl">เวลา:</span>
                  <span className="setting-val mono">05:00</span>
                </div>
                <div className="setting-item">
                  <span className="mono setting-lbl">Master:</span>
                  <span className="setting-val">สลับวนรอบโต๊ะ</span>
                </div>
              </div>

              {isHost ? (
                <button
                  type="button"
                  className="play-primary-btn"
                  disabled={room.players.length < 4 || busyAction}
                  onClick={() => void sendAction("start_round")}
                >
                  <span>
                    {room.players.length < 4
                      ? `รอเพื่อนอีก ${4 - room.players.length} คน...`
                      : "แจกไพ่บทบาท & เริ่มเกม"}
                  </span>
                  <small className="mono">4–8 PLAYERS • DISCORD VOICE</small>
                </button>
              ) : (
                <div className="tray-prompt-pill">
                  รอ <strong>Host</strong> กดแจกไพ่เริ่มเกมเมื่อเพื่อนเข้า Discord ครบแล้ว...
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    );
  }

  // ==================== ACTIVE MATCH (3-ZONE 100dvh TABLETOP) ====================
  const isPhase2 = room.status === "phase2";
  const pingActive = Boolean(room.pingedPlayerId && nowMs < room.pingExpiresAt);

  const phaseChipLabel =
    room.status === "phase1"
      ? "PHASE I // INQUIRY"
      : room.status === "phase2"
      ? "PHASE II // INTERROGATION"
      : room.status === "voteA"
      ? "VOTE 1/2"
      : room.status === "voteB"
      ? "VOTE 2/2"
      : "CASE CLOSED";

  return (
    <main className={`tabletop-stage ${isPhase2 ? "is-phase2" : ""}`}>
      <div className="table-overhead-lamp" aria-hidden="true" />

      <div className="three-zone-grid">
        {/* ZONE 1: SEATED PLAYERS AROUND TOP RIM */}
        <header className="zone-top">
          <div className="top-meta-strip">
            <span className="mono room-chip">
              ROOM {room.code} • CASE #{String(room.caseNumber).padStart(3, "0")}
            </span>
            <div className="top-meta-right">
              <button
                type="button"
                className="chip-action mono"
                style={{ padding: "2px 7px", fontSize: "10px" }}
                onClick={() => setSoundEnabled((v) => !v)}
              >
                {soundEnabled ? "🔊" : "🔇"}
              </button>
              <span className="mono phase-chip">{phaseChipLabel}</span>
            </div>
          </div>

          {error && <div className="error-banner">{error}</div>}

          <OpponentRail
            players={room.players}
            currentPlayerId={currentPlayer.id}
            masterId={room.masterId}
            guesserId={room.guesserId}
            pingedPlayerId={room.pingedPlayerId}
            pingActive={pingActive}
            status={room.status}
            voteASubmittedIds={room.voteASubmittedIds}
            voteBSubmittedIds={room.voteBSubmittedIds}
            privateMemos={privateMemos}
            onCycleMemo={cycleMemo}
          />
        </header>

        {/* ZONE 2: UNIFIED CENTRAL PLAYMAT */}
        <TabletopArena
          room={room}
          secret={secret}
          remainingSec={remainingSec}
          soundEnabled={soundEnabled}
          canPassToVote={isMaster || isHost}
          onPassToVote={() => void sendAction("start_vote")}
          onToggleInspect={handleToggleInspect}
        />

        {/* ZONE 3: TABLE-RIM CARD TRAY */}
        <HandDock
          room={room}
          currentPlayerId={currentPlayer.id}
          isMaster={isMaster}
          isHost={isHost}
          busyAction={busyAction}
          pickingGuesser={pickingGuesser}
          depressedKey={depressedKey}
          onSetPickingGuesser={setPickingGuesser}
          onAction={(action, extra) => void sendAction(action, extra)}
          onToggleInspect={handleToggleInspect}
        />

        {inspectInfo && (
          <div className="inspect-drawer">
            <strong>{inspectInfo.title}</strong>
            <p>{inspectInfo.desc}</p>
          </div>
        )}
      </div>
    </main>
  );
}
