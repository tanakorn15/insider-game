"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
import { DECK_LABELS } from "@/data/words";
import { HoldToPeek } from "@/components/HoldToPeek";
import { Hourglass } from "@/components/Hourglass";
import { getClientDb } from "@/lib/firebaseClient";
import { playTactileSound } from "@/lib/sound";
import type {
  AnswerType,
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
  const [showGuesserModal, setShowGuesserModal] = useState(false);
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

  // 250ms local clock tick for smooth hourglass & timer rendering
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Fetch player's private role & word when round starts or word skips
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

  const currentPlayer = room?.players.find((p) => p.id === session?.playerId) ?? null;
  const isMaster = Boolean(room && session && room.masterId === session.playerId);
  const isHost = Boolean(room && session && room.hostId === session.playerId);

  // PC Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!room || !session || showGuesserModal) return;
      if (room.status !== "phase1") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (isMaster) {
        if (e.key === "1") void sendAction("stamp", { answer: "yes" });
        else if (e.key === "2") void sendAction("stamp", { answer: "no" });
        else if (e.key === "3") void sendAction("stamp", { answer: "maybe" });
        else if (e.key === "Enter" && tag !== "BUTTON") setShowGuesserModal(true);
      } else if (e.code === "Space" && tag !== "BUTTON") {
        e.preventDefault();
        void sendAction("ping_hand");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [room, session, isMaster, showGuesserModal, sendAction]);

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
      <main className="app-shell">
        <section className="pager-frame">
          <span className="stamp-mini">NOT FOUND</span>
          <h1 className="masthead-title">ไม่พบห้อง {roomCode}</h1>
          <p className="masthead-sub">ห้องนี้อาจถูกปิดไปแล้ว หรือรหัสห้องไม่ถูกต้อง</p>
          <button
            type="button"
            className="tactile-key tactile-key--found"
            onClick={() => router.push("/")}
          >
            กลับหน้าหลัก
          </button>
        </section>
      </main>
    );
  }

  if (!sessionChecked || !room) {
    return (
      <main className="app-shell">
        <section className="pager-frame">
          <span className="mono room-ref">CONNECTING TO ROOM {roomCode}...</span>
          <p className="masthead-sub">กำลังเชื่อมต่อแฟ้มคดีจาก Google Firestore...</p>
        </section>
      </main>
    );
  }

  // Friend opened invite URL `/room/XXXX` without a session yet
  if (!session || !currentPlayer) {
    return (
      <main className="app-shell">
        <section className="pager-frame">
          <header className="pager-topbar">
            <div>
              <span className="stamp-mini">INVITATION</span>
              <h1 className="masthead-title">เข้าร่วมห้อง {room.code}</h1>
              <p className="masthead-sub">
                มีผู้เล่นในห้องแล้ว {room.players.length}/8 คน
              </p>
            </div>
          </header>

          {error && <div className="error-banner">{error}</div>}

          <form onSubmit={handleInlineJoin} className="stamp-pad-stack">
            <div className="field-group">
              <label className="field-label" htmlFor="inlineJoinName">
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
              className="tactile-key tactile-key--ping"
              disabled={joining}
            >
              <span>{joining ? "กำลังเข้าร่วม..." : `เข้าห้อง ${room.code}`}</span>
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={() => router.push("/")}
            >
              กลับหน้าสร้างห้อง
            </button>
          </form>
        </section>
      </main>
    );
  }

  // ==================== LOBBY VIEW ====================
  if (room.status === "lobby") {
    return (
      <main className="app-shell">
        <section className="pager-frame">
          <header className="pager-topbar">
            <div>
              <span className="mono room-ref">LOBBY • DISCORD VOICE</span>
              <div className="player-identity">
                คุณ: {currentPlayer.name} {isHost ? "(HOST)" : ""}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSoundEnabled((v) => !v)}
            >
              {soundEnabled ? "เสียง: เปิด" : "เสียง: ปิด"}
            </button>
          </header>

          {error && <div className="error-banner">{error}</div>}

          <div className="invite-box">
            <div>
              <span className="field-label">รหัสห้องสำหรับส่งใน Discord</span>
              <div className="invite-code mono">{room.code}</div>
            </div>
            <button
              type="button"
              className="btn-outline"
              onClick={handleCopyInvite}
            >
              {copiedInvite ? "คัดลอกลิงก์แล้ว!" : "คัดลอกลิงก์ชวนเพื่อน"}
            </button>
          </div>

          <div className="field-group">
            <div className="section-micro-head">
              <span>ผู้เล่นที่เข้ามาแล้ว ({room.players.length}/8 คน)</span>
              <span className="mono">ขั้นต่ำ 4 คน</span>
            </div>
            <div className="tablemates-grid">
              {room.players.map((p) => (
                <div key={p.id} className="mate-chip">
                  <div className="mate-top">
                    <span>{p.name}</span>
                    {p.id === room.hostId && (
                      <span className="mate-badge mate-badge--master">HOST</span>
                    )}
                  </div>
                  <span className="mate-sub">
                    {p.id === currentPlayer.id ? "ตัวคุณ" : "พร้อมเล่น"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">
              หมวดคำศัพท์ {isHost ? "(แตะเพื่อเปลี่ยน)" : "(Host เป็นผู้เลือก)"}
            </span>
            <div className="deck-grid">
              {(Object.keys(DECK_LABELS) as DeckId[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={!isHost || busyAction}
                  className={`deck-chip ${room.deck === key ? "is-selected" : ""}`}
                  onClick={() => void sendAction("set_deck", { deck: key })}
                >
                  <strong>{DECK_LABELS[key].name}</strong>
                  <small>{DECK_LABELS[key].desc}</small>
                </button>
              ))}
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              className="tactile-key tactile-key--found"
              disabled={room.players.length < 4 || busyAction}
              onClick={() => void sendAction("start_round")}
            >
              <span>
                {room.players.length < 4
                  ? `รอเพื่อนอีก ${4 - room.players.length} คน...`
                  : "เปิดแฟ้มคดี — เริ่มเกม!"}
              </span>
              <small>สุ่มแจกบทบาทและคำลับเข้าเครื่องแต่ละคน</small>
            </button>
          ) : (
            <div className="vote-prompt">
              รอ <strong>Host</strong> กดเริ่มเกมเมื่อเพื่อนเข้า Discord ครบแล้ว...
            </div>
          )}
        </section>
      </main>
    );
  }

  // ==================== ACTIVE GAME VIEW (PERSONAL PAGER) ====================
  const isPhase2 = room.status === "phase2";
  const isVoting = room.status === "voteA" || room.status === "voteB";
  const pingActive = Boolean(room.pingedPlayerId && nowMs < room.pingExpiresAt);

  const phaseTagLabel =
    room.status === "phase1"
      ? "PHASE I"
      : room.status === "phase2"
      ? "PHASE II // จับผิด!"
      : room.status === "voteA"
      ? "VOTE 1/2"
      : room.status === "voteB"
      ? "VOTE 2/2"
      : "VERDICT";

  const signalSymbol: Record<AnswerType, string> = {
    yes: "✓",
    no: "✕",
    maybe: "?",
  };
  const signalText: Record<AnswerType, string> = {
    yes: "✓ ใช่ (YES)",
    no: "✕ ไม่ใช่ (NO)",
    maybe: "? ไม่รู้ / ก้ำกึ่ง",
  };

  const guesser = room.players.find((p) => p.id === room.guesserId);
  const hasVotedA = room.voteASubmittedIds.includes(currentPlayer.id);
  const hasVotedB = room.voteBSubmittedIds.includes(currentPlayer.id);

  return (
    <main className="app-shell">
      <section
        className={`pager-frame pager-frame--game ${
          isPhase2 ? "is-phase2" : ""
        } ${isVoting || room.status === "verdict" || room.status === "timeout" ? "is-voting" : ""}`}
      >
        {/* Top Bar */}
        <header className="pager-topbar">
          <div>
            <span className="mono room-ref">
              ROOM {room.code} • CASE #{String(room.caseNumber).padStart(3, "0")}
            </span>
            <div className="player-identity">
              คุณ: {currentPlayer.name} ({(secret?.role ?? "commoner").toUpperCase()})
            </div>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSoundEnabled((v) => !v)}
            >
              {soundEnabled ? "เสียง: เปิด" : "เสียง: ปิด"}
            </button>
            <span className="phase-tag mono">{phaseTagLabel}</span>
          </div>
        </header>

        {/* Primary Pane (Sand + Hold-to-Peek + Signal Monitor) */}
        <div className="pager-pane pager-pane--primary">
          {error && <div className="error-banner">{error}</div>}

          <Hourglass
            status={room.status}
            remainingSec={remainingSec}
            phase1DurationSec={room.phase1DurationSec}
            phase2DurationSec={room.phase2DurationSec}
          />

          <HoldToPeek
            role={secret?.role ?? "commoner"}
            word={secret?.word ?? null}
            category={secret?.category ?? null}
            soundEnabled={soundEnabled}
          />

          <div className="signal-monitor">
            <div
              className={`signal-flash-row ${
                room.status === "phase2"
                  ? "is-phase2"
                  : room.status === "phase1" && room.lastSignal
                  ? `is-${room.lastSignal.answer}`
                  : ""
              }`}
            >
              <span className="mono flash-tag">SIGNAL</span>
              <strong className="flash-text">
                {room.status === "phase2"
                  ? `${guesser?.name ?? ""} ทายคำถูก! ถกจับผิดใน Discord`
                  : room.status !== "phase1"
                  ? "เข้าสู่ขั้นตอนตัดสินคดี"
                  : room.lastSignal
                  ? `Q#${room.lastSignal.num}: ${signalText[room.lastSignal.answer]}`
                  : "รอ Master ส่งสัญญาณคำตอบ..."}
              </strong>
            </div>

            {room.signals.length > 0 && (
              <div className="signal-pips-row">
                {room.signals.slice(-10).map((s) => (
                  <span
                    key={s.num}
                    className={`signal-pip signal-pip--${s.answer}`}
                    title={s.timeStr}
                  >
                    Q{s.num}
                    {signalSymbol[s.answer]}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Secondary Pane (Tablemates + Role Action Deck) */}
        <div className="pager-pane pager-pane--secondary">
          <div>
            <div className="section-micro-head">
              <span>เพื่อนร่วมวงใน Discord</span>
              <span className="mono">แตะชื่อเพื่อจดความสงสัยส่วนตัว</span>
            </div>
            <div className="tablemates-grid">
              {room.players.map((p) => {
                const isSelf = p.id === currentPlayer.id;
                const isPing = pingActive && p.id === room.pingedPlayerId;
                const isGuesser = p.id === room.guesserId;
                const memo = privateMemos[p.id];

                let sub = isSelf ? "ตัวคุณ" : "Discord";
                if (isPing) sub = "✋ ขอถาม!";
                else if (memo === "suspect") sub = "! สงสัย";
                else if (memo === "cleared") sub = "✓ เคลียร์";

                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`mate-chip ${isPing ? "is-pinging" : ""} ${
                      memo === "suspect"
                        ? "is-memo-suspect"
                        : memo === "cleared"
                        ? "is-memo-cleared"
                        : ""
                    }`}
                    onClick={() => cycleMemo(p.id)}
                  >
                    <div className="mate-top">
                      <span>{p.name}</span>
                      {p.id === room.masterId && (
                        <span className="mate-badge mate-badge--master">M</span>
                      )}
                      {isGuesser && (
                        <span className="mate-badge mate-badge--guesser">✓</span>
                      )}
                    </div>
                    <span className="mate-sub">{sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="action-deck">
            {room.status === "phase1" && isMaster && (
              <div className="stamp-pad-stack">
                <div className="stamp-pad-row">
                  <button
                    type="button"
                    className="tactile-key tactile-key--yes"
                    disabled={busyAction}
                    onClick={() => void sendAction("stamp", { answer: "yes" })}
                  >
                    <span>ใช่</span>
                    <small>[1] YES</small>
                  </button>
                  <button
                    type="button"
                    className="tactile-key tactile-key--no"
                    disabled={busyAction}
                    onClick={() => void sendAction("stamp", { answer: "no" })}
                  >
                    <span>ไม่ใช่</span>
                    <small>[2] NO</small>
                  </button>
                </div>
                <button
                  type="button"
                  className="tactile-key tactile-key--maybe"
                  disabled={busyAction}
                  onClick={() => void sendAction("stamp", { answer: "maybe" })}
                >
                  <span>ไม่รู้ / ก้ำกึ่ง</span>
                  <small>[3] UNKNOWN</small>
                </button>
                {!room.skipUsed && room.signals.length === 0 && (
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={busyAction}
                    onClick={() => void sendAction("skip_word")}
                  >
                    เปลี่ยนคำลับ (ใช้สิทธิ์ Skip 1 ครั้ง)
                  </button>
                )}
                <button
                  type="button"
                  className="tactile-key tactile-key--found"
                  disabled={busyAction}
                  onClick={() => setShowGuesserModal(true)}
                >
                  <span>ทายคำถูกแล้ว! ↻</span>
                  <small>[Enter] เลือกคนพูดถูกเพื่อพลิกนาฬิกา</small>
                </button>
              </div>
            )}

            {room.status === "phase1" && !isMaster && (
              <div className="stamp-pad-stack">
                <button
                  type="button"
                  className="tactile-key tactile-key--ping"
                  disabled={busyAction}
                  onClick={() => void sendAction("ping_hand")}
                >
                  <span>✋ ขอจังหวะถามบน Discord</span>
                  <small>[Space] กระพริบชื่อให้ทุกคนเห็น</small>
                </button>
              </div>
            )}

            {room.status === "phase2" && (
              <div className="stamp-pad-stack">
                <p className="vote-prompt">
                  <strong>{guesser?.name ?? ""}</strong> ทายคำถูก! ใช้เวลาที่เหลือถกเถียงใน
                  Discord เพื่อหาตัว <strong>INSIDER</strong>
                </p>
                {(isMaster || isHost) && (
                  <button
                    type="button"
                    className="tactile-key tactile-key--red"
                    disabled={busyAction}
                    onClick={() => void sendAction("start_vote")}
                  >
                    <span>สรุปผล — เข้าสู่การโหวตจับ INSIDER</span>
                    <small>ข้ามเวลาที่เหลือไปลงคะแนน</small>
                  </button>
                )}
              </div>
            )}

            {room.status === "voteA" && (
              <div className="stamp-pad-stack">
                <p className="vote-prompt">
                  <strong>โหวตขั้นที่ 1:</strong> คุณสงสัยว่า{" "}
                  <strong>{guesser?.name ?? ""}</strong> (ผู้ทายถูก) คือ INSIDER
                  ใช่หรือไม่? ({room.voteASubmittedIds.length}/{room.players.length} คน)
                </p>
                {hasVotedA ? (
                  <div className="vote-prompt">
                    ลงคะแนนแล้ว — รอเพื่อนที่เหลือลงคะแนน...
                  </div>
                ) : (
                  <div className="stamp-pad-row">
                    <button
                      type="button"
                      className="tactile-key tactile-key--no"
                      disabled={busyAction}
                      onClick={() => void sendAction("vote_a", { suspect: true })}
                    >
                      <span>ใช่ — สงสัย!</span>
                      <small>SUSPECT</small>
                    </button>
                    <button
                      type="button"
                      className="tactile-key tactile-key--yes"
                      disabled={busyAction}
                      onClick={() => void sendAction("vote_a", { suspect: false })}
                    >
                      <span>ไม่ใช่ — บริสุทธิ์</span>
                      <small>CLEAR</small>
                    </button>
                  </div>
                )}
              </div>
            )}

            {room.status === "voteB" && !room.tieCandidates && (
              <div className="stamp-pad-stack">
                <p className="vote-prompt">
                  <strong>โหวตขั้นที่ 2:</strong> {guesser?.name ?? ""} รอดแล้ว (ใช่{" "}
                  {room.voteAResult?.yesCount ?? 0} / ไม่ใช่{" "}
                  {room.voteAResult?.noCount ?? 0}) — ชี้ตัวผู้ต้องสงสัยที่เหลือ (
                  {room.voteBSubmittedIds.length}/{room.players.length} คน)
                </p>
                {hasVotedB ? (
                  <div className="vote-prompt">
                    ลงคะแนนแล้ว — รอเพื่อนที่เหลือชี้ตัว...
                  </div>
                ) : (
                  <div className="vote-grid">
                    {room.players
                      .filter(
                        (p) => p.id !== room.masterId && p.id !== room.guesserId
                      )
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="vote-card-btn"
                          disabled={busyAction}
                          onClick={() =>
                            void sendAction("vote_b", { targetId: p.id })
                          }
                        >
                          ชี้ตัว: {p.name}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {room.status === "voteB" && room.tieCandidates && (
              <div className="stamp-pad-stack">
                <p className="vote-prompt">
                  <strong>คะแนนโหวตเสมอกัน!</strong> ตามกติกา ให้ผู้ทายคำถูก (
                  <strong>{guesser?.name ?? ""}</strong>) เป็นผู้ชี้ขาด:
                </p>
                {currentPlayer.id === room.guesserId ? (
                  <div className="vote-grid">
                    {room.tieCandidates.map((cid) => {
                      const p = room.players.find((pl) => pl.id === cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          className="vote-card-btn"
                          disabled={busyAction}
                          onClick={() =>
                            void sendAction("tie_break", { targetId: cid })
                          }
                        >
                          ชี้ขาด: {p?.name ?? ""}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="vote-prompt">
                    กำลังรอ {guesser?.name ?? ""} ตัดสินชี้ขาด...
                  </div>
                )}
              </div>
            )}

            {(room.status === "verdict" || room.status === "timeout") &&
              room.verdict && (
                <div className="stamp-pad-stack">
                  <div className="verdict-box">
                    <div className="verdict-top">
                      <h3 className="verdict-title">{room.verdict.title}</h3>
                      <span
                        className={`verdict-badge ${
                          room.verdict.winners === "citizens"
                            ? "verdict-badge--win"
                            : "verdict-badge--lose"
                        }`}
                      >
                        {room.verdict.winners === "citizens"
                          ? "CASE CLOSED"
                          : room.verdict.winners === "insider"
                          ? "INSIDER WIN"
                          : "ALL LOSE"}
                      </span>
                    </div>
                    <p className="verdict-detail">{room.verdict.detail}</p>
                    <p className="verdict-detail mono">
                      คำลับ: <strong>{room.verdict.word}</strong> (
                      {room.verdict.category})
                    </p>
                    <div className="verdict-roles">
                      {room.players.map((p) => {
                        const r = room.verdict?.rolesByPlayerId[p.id] ?? "commoner";
                        return (
                          <div
                            key={p.id}
                            className={`verdict-role-cell ${
                              r === "insider" ? "is-insider" : ""
                            }`}
                          >
                            <small>{r.toUpperCase()}</small>
                            <strong>{p.name}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tactile-key tactile-key--found"
                    disabled={busyAction}
                    onClick={() => void sendAction("start_round")}
                  >
                    <span>เริ่มตารอบถัดไป (สลับ Master อัตโนมัติ)</span>
                    <small>สุ่มคำใหม่ + หมุนตำแหน่งผู้คุมเกม</small>
                  </button>
                </div>
              )}
          </div>
        </div>
      </section>

      {/* Guesser Selection Modal */}
      {showGuesserModal && (
        <div className="modal-backdrop">
          <div className="modal-dossier" role="dialog" aria-modal="true">
            <div className="modal-header">
              <span className="stamp-mini">VERIFICATION</span>
              <h2>ใครพูดคำลับถูกใน Discord?</h2>
              <p>เลือกชื่อผู้เล่นที่ตอบถูก เพื่อพลิกนาฬิกาทรายบนเครื่องทุกคนเข้า Phase II</p>
            </div>
            <div className="guesser-grid">
              {room.players
                .filter((p) => p.id !== room.masterId)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="vote-card-btn"
                    disabled={busyAction}
                    onClick={() => {
                      setShowGuesserModal(false);
                      void sendAction("word_found", { guesserId: p.id });
                    }}
                  >
                    {p.name}
                  </button>
                ))}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn-outline"
                onClick={() => setShowGuesserModal(false)}
              >
                ยกเลิก (ยังทายไม่ถูก)
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
