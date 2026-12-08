"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
import { GameplayTabletop } from "@/components/GameplayTabletop";
import { LobbyTabletop } from "@/components/LobbyTabletop";
import { getClientDb } from "@/lib/firebaseClient";
import { playTactileSound, syncWakeLock, unlockAudio } from "@/lib/sound";
import type {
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
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [trainingEnabled, setTrainingEnabled] = useState(true);
  const [pickingGuesser, setPickingGuesser] = useState(false);
  const [depressedKey, setDepressedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kickedMessage, setKickedMessage] = useState<string | null>(null);

  const [privateMemos, setPrivateMemos] = useState<
    Record<string, "suspect" | "cleared">
  >({});

  const prevSigCountRef = useRef(0);
  const prevStatusRef = useRef<string | null>(null);
  const prevPingAtRef = useRef(0);
  const serverOffsetRef = useRef(0);
  const bestClockRttRef = useRef(Infinity);
  const lastTimeoutAttemptRef = useRef(0);
  const lastVoteAttemptRef = useRef(0);
  const timeoutInFlightRef = useRef(false);
  const voteInFlightRef = useRef(false);
  const wasJoinedRef = useRef(false);
  const lastKickExpireAttemptRef = useRef(0);

  const syncClockSample = useCallback(
    (t0: number, t1: number, serverNow: unknown) => {
      if (typeof serverNow !== "number" || !Number.isFinite(serverNow)) return;
      const rtt = Math.max(0, t1 - t0);
      if (rtt > 5000) return;
      const midpoint = t0 + rtt / 2;
      const nextOffset = serverNow - midpoint;
      if (rtt <= bestClockRttRef.current + 150) {
        bestClockRttRef.current = Math.min(bestClockRttRef.current, rtt);
        serverOffsetRef.current = nextOffset;
        setServerOffsetMs(nextOffset);
      }
    },
    []
  );

  // Load saved session, nickname & sound preference
  useEffect(() => {
    if (!roomCode) return;
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setJoinName(savedName);

    const savedSound = localStorage.getItem("insider_sfx");
    if (savedSound === "off") setSoundEnabled(false);

    const savedTraining = localStorage.getItem("insider_training_enabled");
    if (savedTraining === "false") setTrainingEnabled(false);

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

  // Unlock iOS Safari AudioContext on first user touch & keep Screen Wake Lock during timers
  useEffect(() => {
    document.addEventListener("pointerdown", unlockAudio, {
      once: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("pointerdown", unlockAudio);
      void syncWakeLock(false);
    };
  }, []);

  useEffect(() => {
    const activeTimer = room?.status === "phase1" || room?.status === "phase2";
    void syncWakeLock(Boolean(activeTimer));
    const onVis = () => {
      if (document.visibilityState === "visible" && activeTimer) {
        void syncWakeLock(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [room?.status]);

  // 250ms local clock tick for smooth diegetic ring & hourglass rendering
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Snap local clock immediately on phase transitions & recalibrate RTT baseline per round
  useEffect(() => {
    setNowMs(Date.now());
  }, [room?.status, room?.phaseStartedAt]);

  useEffect(() => {
    bestClockRttRef.current = Infinity;
  }, [room?.caseNumber]);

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
    const t0 = Date.now();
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
        if (cancelled) return;
        syncClockSample(t0, Date.now(), data?.serverNow);
        if (data?.role) {
          setSecret(data as SecretRevealResponse);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [secretFetchKey, roomCode, room, session, syncClockSample]);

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
    if (
      prevStatusRef.current !== room.status &&
      (room.status === "roleReveal" || room.status === "phase1")
    ) {
      setPrivateMemos({});
      setPickingGuesser(false);
      lastTimeoutAttemptRef.current = 0;
      lastVoteAttemptRef.current = 0;
    }
    prevStatusRef.current = room.status;

    if (
      room.pingExpiresAt > prevPingAtRef.current &&
      room.pingExpiresAt > Date.now() + serverOffsetRef.current
    ) {
      playTactileSound("ping", soundEnabled);
    }
    prevPingAtRef.current = room.pingExpiresAt;
  }, [room, soundEnabled]);

  const sendSilentAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}): Promise<boolean> => {
      if (!session) return false;
      const t0 = Date.now();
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
        const data = await res.json().catch(() => null);
        syncClockSample(t0, Date.now(), data?.serverNow);
        return res.ok;
      } catch {
        // Ignore silent background sync errors
        return false;
      }
    },
    [roomCode, session, syncClockSample]
  );

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!session) return;
      setError(null);
      setBusyAction(true);
      const t0 = Date.now();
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
        syncClockSample(t0, Date.now(), data?.serverNow);
        if (!res.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
      } catch (err) {
        setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
      } finally {
        setBusyAction(false);
      }
    },
    [roomCode, session, syncClockSample]
  );

  const syncedNowMs = nowMs + serverOffsetMs;

  const remainingSec = useMemo(() => {
    if (!room) return 0;
    const elapsed = Math.max(0, (syncedNowMs - room.phaseStartedAt) / 1000);
    if (room.status === "phase1") {
      return Math.max(0, room.phase1DurationSec - elapsed);
    }
    if (room.status === "phase2") {
      if (room.phase2PausedAt != null && room.phase2PausedRemainingSec != null) {
        return Math.max(0, room.phase2PausedRemainingSec);
      }
      return Math.max(0, room.phase2DurationSec - elapsed);
    }
    return 0;
  }, [room, syncedNowMs]);

  // Auto-notify server when Phase 1 or Phase 2 timer hits 0 (retry-safe with clock resync)
  useEffect(() => {
    if (!room || !session) return;
    if (
      room.status === "phase1" &&
      remainingSec <= 0 &&
      !timeoutInFlightRef.current &&
      nowMs - lastTimeoutAttemptRef.current >= 1_500
    ) {
      lastTimeoutAttemptRef.current = nowMs;
      timeoutInFlightRef.current = true;
      void sendSilentAction("timeout_phase1").finally(() => {
        timeoutInFlightRef.current = false;
      });
    }
    if (
      room.status === "phase2" &&
      room.phase2PausedAt == null &&
      remainingSec <= 0 &&
      !voteInFlightRef.current &&
      nowMs - lastVoteAttemptRef.current >= 1_500
    ) {
      lastVoteAttemptRef.current = nowMs;
      voteInFlightRef.current = true;
      void sendSilentAction("start_vote").finally(() => {
        voteInFlightRef.current = false;
      });
    }
  }, [room, session, remainingSec, nowMs, sendSilentAction]);

  const currentPlayer =
    room?.players.find((p) => p.id === session?.playerId) ?? null;
  const isMaster = Boolean(room && session && room.masterId === session.playerId);
  const isHost = Boolean(room && session && room.hostId === session.playerId);

  // Track if current player was voted out of the room
  useEffect(() => {
    if (!room || !sessionChecked) return;
    if (session && currentPlayer) {
      wasJoinedRef.current = true;
      setKickedMessage(null);
      return;
    }
    if (wasJoinedRef.current && session && !currentPlayer) {
      wasJoinedRef.current = false;
      localStorage.removeItem(`insider_session_${roomCode}`);
      setSession(null);
      setKickedMessage(
        room.systemNotice || "คุณถูกโหวตนำออกจากห้องแล้ว"
      );
    }
  }, [room, session, currentPlayer, sessionChecked, roomCode]);

  // Auto-expire kick votes at 30s
  useEffect(() => {
    if (!room || !session || !currentPlayer) return;

    if (
      room.kickVote &&
      syncedNowMs >= room.kickVote.expiresAt &&
      nowMs - lastKickExpireAttemptRef.current >= 4_000
    ) {
      lastKickExpireAttemptRef.current = nowMs;
      void sendSilentAction("resolve_expired_kick_vote");
    }
  }, [room, session, currentPlayer, nowMs, syncedNowMs, sendSilentAction]);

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
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (room.status === "phase1" && !pickingGuesser) {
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
      } else if (room.status === "phase2") {
        if (e.key === "h" || e.key === "H") {
          void sendAction("ping_hand");
        } else if (e.code === "Space" && tag !== "BUTTON") {
          e.preventDefault();
          if (isMaster || isHost) {
            void sendAction("toggle_phase2_pause");
          } else {
            void sendAction("ping_hand");
          }
        } else if (e.key === "Enter" && tag !== "BUTTON" && (isMaster || isHost)) {
          e.preventDefault();
          void sendAction("start_vote");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [room, session, isMaster, isHost, pickingGuesser, sendAction, triggerDepress]);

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

  async function handleLeaveLobby() {
    if (!session) {
      router.push("/");
      return;
    }
    wasJoinedRef.current = false;
    setBusyAction(true);
    try {
      await fetch("/api/room/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode,
          playerId: session.playerId,
          playerToken: session.playerToken,
          action: "leave_room",
        }),
      });
    } catch {
      // Navigate back home even if network request fails
    } finally {
      localStorage.removeItem(`insider_session_${roomCode}`);
      setBusyAction(false);
      router.push("/");
    }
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
            {kickedMessage && (
              <div className="error-banner" role="alert">
                {kickedMessage}
              </div>
            )}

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
    return (
      <LobbyTabletop
        room={room}
        currentPlayerId={currentPlayer.id}
        nowMs={syncedNowMs}
        isHost={isHost}
        busyAction={busyAction}
        soundEnabled={soundEnabled}
        trainingEnabled={trainingEnabled}
        error={error}
        onToggleSound={() => {
          setSoundEnabled((prev) => {
            const next = !prev;
            localStorage.setItem("insider_sfx", next ? "on" : "off");
            return next;
          });
        }}
        onToggleTraining={() => {
          setTrainingEnabled((prev) => {
            const next = !prev;
            localStorage.setItem("insider_training_enabled", String(next));
            return next;
          });
        }}
        onAction={(action, extra) => void sendAction(action, extra)}
        onLeaveLobby={() => void handleLeaveLobby()}
      />
    );
  }

  // ==================== ACTIVE MATCH (DIGITAL TABLETOP GAMEPLAY) ====================
  return (
    <GameplayTabletop
      room={room}
      currentPlayerId={currentPlayer.id}
      secret={secret}
      remainingSec={remainingSec}
      nowMs={syncedNowMs}
      isMaster={isMaster}
      isHost={isHost}
      busyAction={busyAction}
      soundEnabled={soundEnabled}
      trainingEnabled={trainingEnabled}
      pickingGuesser={pickingGuesser}
      depressedKey={depressedKey}
      privateMemos={privateMemos}
      error={error}
      onToggleSound={() => {
        setSoundEnabled((prev) => {
          const next = !prev;
          localStorage.setItem("insider_sfx", next ? "on" : "off");
          return next;
        });
      }}
      onToggleTraining={() => {
        setTrainingEnabled((prev) => {
          const next = !prev;
          localStorage.setItem("insider_training_enabled", String(next));
          return next;
        });
      }}
      onDisableTraining={() => {
        setTrainingEnabled(false);
        localStorage.setItem("insider_training_enabled", "false");
      }}
      onCycleMemo={cycleMemo}
      onSetPickingGuesser={setPickingGuesser}
      onAction={(action, extra) => void sendAction(action, extra)}
    />
  );
}
