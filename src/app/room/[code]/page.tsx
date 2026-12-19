"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
import { GameplayTabletop } from "@/components/GameplayTabletop";
import { LobbyTabletop } from "@/components/LobbyTabletop";
import { getClientDb } from "@/lib/firebaseClient";
import { createRequestId, fetchWithTimeout, isAbortError } from "@/lib/http";
import { isDuplicatePlayerName, sanitizePlayerName } from "@/lib/roomRules";
import {
  playTactileSound,
  speakThaiAnnouncement,
  syncWakeLock,
  unlockAudio,
  vibrate,
  warmUpThaiVoices,
} from "@/lib/sound";
import type {
  PublicRoomState,
  SecretRevealResponse,
} from "@/lib/types";

interface LocalSession {
  playerId: string;
  playerToken: string;
}

type ConnectionStatus = "connecting" | "online" | "reconnecting" | "offline";

const SECRET_MAX_RETRIES = 3;
const CONNECT_SLOW_MS = 8_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const OFFLINE_THRESHOLD_MS = 45_000;

function getBackupDelayMs(playerId: string | undefined): number {
  if (!playerId) return 3_000;
  let hash = 0;
  for (let i = 0; i < playerId.length; i++) {
    hash = (hash * 31 + playerId.charCodeAt(i)) | 0;
  }
  return 1_800 + (Math.abs(hash) % 2_700);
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
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [tableAudioOnly, setTableAudioOnly] = useState(false);
  const [trainingEnabled, setTrainingEnabled] = useState(true);
  const [pickingGuesser, setPickingGuesser] = useState(false);
  const [depressedKey, setDepressedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kickedMessage, setKickedMessage] = useState<string | null>(null);
  const [timerAlertPulse, setTimerAlertPulse] = useState(false);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connecting");
  const [connectSlow, setConnectSlow] = useState(false);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const [privateMemos, setPrivateMemos] = useState<
    Record<string, "suspect" | "cleared">
  >({});

  const prevSigCountRef = useRef(0);
  const prevStatusRef = useRef<string | null>(null);
  const prevPingAtRef = useRef(0);
  const serverOffsetRef = useRef(0);
  const bestClockRttRef = useRef(Infinity);
  const lastTimeoutAttemptRef = useRef(0);
  const lastVoteTimeoutAttemptRef = useRef(0);
  const timeoutInFlightRef = useRef(false);
  const voteTimeoutInFlightRef = useRef(false);
  const wasJoinedRef = useRef(false);
  const lastKickExpireAttemptRef = useRef(0);
  const firedAlertThresholdsRef = useRef<Set<string>>(new Set());
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasRoomRef = useRef(false);
  const inFlightActionsRef = useRef<Set<string>>(new Set());

  const handleRetryConnection = useCallback(() => {
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setError(null);
    setConnectSlow(false);
    setConnectionStatus(hasRoomRef.current ? "reconnecting" : "connecting");
    setReconnectNonce((n) => n + 1);
  }, []);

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

  // Load saved session, nickname & preferences
  useEffect(() => {
    if (!roomCode) return;
    const savedName = localStorage.getItem("insider_player_name");
    if (savedName) setJoinName(savedName);

    const savedSound = localStorage.getItem("insider_sfx");
    if (savedSound === "off") setSoundEnabled(false);

    const savedVoice = localStorage.getItem("insider_voice");
    if (savedVoice === "off") setVoiceEnabled(false);

    const savedHaptics = localStorage.getItem("insider_haptics");
    if (savedHaptics === "off") setHapticsEnabled(false);

    const savedTableAudio = localStorage.getItem("insider_table_audio");
    if (savedTableAudio === "on") setTableAudioOnly(true);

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

  // Real-time Firestore listener on `rooms/{roomCode}` with auto-reconnect & network recovery
  useEffect(() => {
    if (!roomCode) return;
    let active = true;
    const db = getClientDb();
    const roomRef = doc(db, "rooms", roomCode);

    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    if (isOffline) {
      setConnectionStatus("offline");
    } else if (!hasRoomRef.current) {
      setConnectionStatus("connecting");
    }

    const slowTimer = hasRoomRef.current
      ? null
      : setTimeout(() => {
          if (active && !hasRoomRef.current) {
            setConnectSlow(true);
          }
        }, CONNECT_SLOW_MS);

    const unsubscribe = onSnapshot(
      roomRef,
      { includeMetadataChanges: true },
      (snap) => {
        if (!active) return;
        const fromCache = Boolean(snap.metadata?.fromCache);
        const browserOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;

        if (!snap.exists()) {
          if (fromCache && browserOffline) {
            setConnectionStatus("offline");
            return;
          }
          hasRoomRef.current = false;
          setConnectSlow(false);
          setConnectionStatus("online");
          setRoom(null);
          setRoomMissing(true);
          return;
        }

        hasRoomRef.current = true;
        setConnectSlow(false);
        setRoomMissing(false);
        setRoom(snap.data() as PublicRoomState);

        if (browserOffline) {
          setConnectionStatus("offline");
        } else if (fromCache) {
          setConnectionStatus("reconnecting");
        } else {
          reconnectAttemptRef.current = 0;
          setConnectionStatus("online");
        }
      },
      (err) => {
        if (!active) return;
        const browserOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        setConnectionStatus(browserOffline ? "offline" : "reconnecting");
        setError(err.message);

        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = Math.min(attempt + 1, 6);
        const delayMs = Math.min(1_000 * Math.pow(2, attempt), 15_000);
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = setTimeout(() => {
          if (active) {
            setReconnectNonce((n) => n + 1);
          }
        }, delayMs);
      }
    );

    return () => {
      active = false;
      if (slowTimer) clearTimeout(slowTimer);
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      unsubscribe();
    };
  }, [roomCode, reconnectNonce]);

  // Recover listener on browser online/offline or returning from background tab (iOS Safari)
  useEffect(() => {
    const onOffline = () => {
      setConnectionStatus("offline");
    };
    const onOnline = () => {
      handleRetryConnection();
    };
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        connectionStatus !== "online"
      ) {
        handleRetryConnection();
      }
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [connectionStatus, handleRetryConnection]);

  // Unlock iOS Safari AudioContext on first user touch & keep Screen Wake Lock during timers
  useEffect(() => {
    warmUpThaiVoices();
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
    const activeTimer =
      room?.status === "phase1" ||
      room?.status === "phase2" ||
      room?.status === "vote";
    void syncWakeLock(Boolean(activeTimer));
    const onVis = () => {
      if (document.visibilityState === "visible" && activeTimer) {
        void syncWakeLock(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [room?.status]);

  // 250ms local clock tick
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Snap local clock immediately on phase transitions & reset alert thresholds
  useEffect(() => {
    setNowMs(Date.now());
    firedAlertThresholdsRef.current.clear();
  }, [room?.status, room?.phaseStartedAt, room?.phase2ExtendCount]);

  useEffect(() => {
    bestClockRttRef.current = Infinity;
  }, [room?.caseNumber]);

  const currentPlayer =
    room?.players.find((p) => p.id === session?.playerId) ?? null;
  const pendingPlayer =
    room?.pendingPlayers?.find((p) => p.id === session?.playerId) ?? null;
  const isMaster = Boolean(room && session && room.masterId === session.playerId);
  const isHost = Boolean(room && session && room.hostId === session.playerId);

  const effectiveTableSound =
    soundEnabled && (!tableAudioOnly || isHost || isMaster);

  // Fetch player's private role & word ONLY when key fields change (avoids refetch storm)
  const isInActiveRoom = Boolean(room && currentPlayer && room.status !== "lobby");
  const secretFetchKey = isInActiveRoom && room
    ? `${room.status}:${room.caseNumber}:${room.skipUsed}:${room.wordVersion ?? 1}:${session?.playerId ?? ""}`
    : "";
  const sessionPlayerId = session?.playerId ?? "";
  const sessionPlayerToken = session?.playerToken ?? "";

  useEffect(() => {
    if (!secretFetchKey || !sessionPlayerId || !sessionPlayerToken) {
      setSecret(null);
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const loadSecret = async (attempt: number) => {
      const t0 = Date.now();
      try {
        const res = await fetchWithTimeout(
          "/api/room/secret",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode,
              playerId: sessionPlayerId,
              playerToken: sessionPlayerToken,
            }),
          },
          8_000
        );
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        syncClockSample(t0, Date.now(), data?.serverNow);
        if (res.ok && data?.role) {
          setSecret(data as SecretRevealResponse);
          return;
        }
        if (res.status >= 400 && res.status < 500) {
          return;
        }
        throw new Error(data?.error || "Failed to load secret");
      } catch {
        if (cancelled) return;
        if (attempt < SECRET_MAX_RETRIES) {
          const delayMs = 600 * Math.pow(2, attempt);
          retryTimer = setTimeout(() => {
            void loadSecret(attempt + 1);
          }, delayMs);
        }
      }
    };

    void loadSecret(0);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [
    secretFetchKey,
    roomCode,
    sessionPlayerId,
    sessionPlayerToken,
    reconnectNonce,
    syncClockSample,
  ]);

  // Reset local round memo & sound cues on room state changes
  useEffect(() => {
    if (!room) return;

    if (room.signals.length > prevSigCountRef.current && room.status === "phase1") {
      playTactileSound("stamp", effectiveTableSound);
    }
    prevSigCountRef.current = room.signals.length;

    if (
      prevStatusRef.current !== room.status &&
      (room.status === "roleReveal" || room.status === "phase1")
    ) {
      setPrivateMemos({});
      setPickingGuesser(false);
      lastTimeoutAttemptRef.current = 0;
      lastVoteTimeoutAttemptRef.current = 0;
    }
    prevStatusRef.current = room.status;

    if (
      room.pingExpiresAt > prevPingAtRef.current &&
      room.pingExpiresAt > Date.now() + serverOffsetRef.current
    ) {
      playTactileSound("ping", effectiveTableSound);
    }
    prevPingAtRef.current = room.pingExpiresAt;
  }, [room, effectiveTableSound]);

  const sendSilentAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}): Promise<boolean> => {
      if (!session) return false;
      const t0 = Date.now();
      try {
        const res = await fetchWithTimeout("/api/room/action", {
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
        return false;
      }
    },
    [roomCode, session, syncClockSample]
  );

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!session) return;
      if (inFlightActionsRef.current.has(action)) return;
      inFlightActionsRef.current.add(action);
      setError(null);
      setBusyAction(true);
      const t0 = Date.now();
      const requestId = createRequestId();
      try {
        const res = await fetchWithTimeout("/api/room/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode,
            playerId: session.playerId,
            playerToken: session.playerToken,
            action,
            requestId,
            ...extra,
          }),
        });
        const data = await res.json();
        syncClockSample(t0, Date.now(), data?.serverNow);
        if (!res.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
      } catch (err) {
        if (isAbortError(err)) {
          setError("การเชื่อมต่อหมดเวลา กรุณาลองใหม่อีกครั้ง");
        } else {
          setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
        }
      } finally {
        inFlightActionsRef.current.delete(action);
        setBusyAction(false);
      }
    },
    [roomCode, session, syncClockSample]
  );

  // Lightweight heartbeat every 30s while tab is visible (for Host/Master disconnect recovery)
  useEffect(() => {
    if (!room || !session || (!currentPlayer && !pendingPlayer)) return;
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      void sendSilentAction("heartbeat");
    };
    ping();
    const id = setInterval(ping, HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [Boolean(room), session?.playerId, Boolean(currentPlayer || pendingPlayer), sendSilentAction]);

  const syncedNowMs = nowMs + serverOffsetMs;

  const remainingSec = useMemo(() => {
    if (!room) return 0;
    const elapsed = Math.max(0, (syncedNowMs - room.phaseStartedAt) / 1000);
    if (room.status === "phase1") {
      if (room.phase1PausedAt != null && room.phase1PausedRemainingSec != null) {
        return Math.max(0, room.phase1PausedRemainingSec);
      }
      return Math.max(0, room.phase1DurationSec - elapsed);
    }
    if (room.status === "phase2") {
      if (room.phase2PausedAt != null && room.phase2PausedRemainingSec != null) {
        return Math.max(0, room.phase2PausedRemainingSec);
      }
      return Math.max(0, room.phase2DurationSec - elapsed);
    }
    if (room.status === "vote") {
      const voteDur = room.voteDurationSec ?? 60;
      return Math.max(0, voteDur - elapsed);
    }
    return 0;
  }, [room, syncedNowMs]);

  // 3-way Time Warning & Expiry Alerts (Vibration + Audio + Visual Pulse)
  useEffect(() => {
    if (!room || !currentPlayer) return;
    const isTimedPhase =
      room.status === "phase1" ||
      room.status === "phase2" ||
      room.status === "vote";
    if (!isTimedPhase) return;
    if (room.status === "phase1" && room.phase1PausedAt != null) return;
    if (room.status === "phase2" && room.phase2PausedAt != null) return;

    const ceilSec = Math.ceil(remainingSec);
    const total =
      room.status === "phase1"
        ? room.phase1DurationSec
        : room.status === "phase2"
        ? room.phase2DurationSec
        : room.voteDurationSec ?? 60;

    const checkpoints =
      room.status === "vote"
        ? [30, 10, 0]
        : [60, 30, 10, 0];

    for (const cp of checkpoints) {
      if (cp > 0 && total <= cp) continue;
      const key = `${room.status}:${room.phaseStartedAt}:${room.phase2ExtendCount ?? 0}:${cp}`;
      if (ceilSec <= cp && !firedAlertThresholdsRef.current.has(key)) {
        firedAlertThresholdsRef.current.add(key);
        setTimerAlertPulse(true);
        setTimeout(() => setTimerAlertPulse(false), 950);

        if (cp === 0) {
          playTactileSound("alarm", effectiveTableSound);
          vibrate([120, 60, 120, 60, 180], hapticsEnabled);
          if (room.status === "phase2" || room.status === "vote") {
            speakThaiAnnouncement(
              "หมดเวลาแล้วครับ!",
              voiceEnabled && effectiveTableSound
            );
          }
        } else if (cp === 10) {
          playTactileSound("warning", effectiveTableSound);
          vibrate([80, 45, 80], hapticsEnabled);
          speakThaiAnnouncement(
            "เหลือเวลา 10 วินาที!",
            voiceEnabled && effectiveTableSound
          );
        } else {
          playTactileSound("warning", effectiveTableSound);
          vibrate([50, 40, 50], hapticsEnabled);
          speakThaiAnnouncement(
            cp === 60 ? "เหลือเวลา 1 นาทีครับ" : "เหลือเวลา 30 วินาทีครับ",
            voiceEnabled && effectiveTableSound
          );
        }
        break;
      }
    }
  }, [
    room,
    currentPlayer,
    remainingSec,
    effectiveTableSound,
    voiceEnabled,
    hapticsEnabled,
  ]);

  // Auto-notify server on Phase 1 timeout and Vote timeout (NEVER auto-skip Phase 2!)
  // Host/Master notifies immediately; other clients wait a jittered backup delay to avoid transaction contention.
  const isAuthorityNotifier = isMaster || isHost;
  const backupTimeoutDelayMs = useMemo(
    () => (isAuthorityNotifier ? 0 : getBackupDelayMs(session?.playerId)),
    [isAuthorityNotifier, session?.playerId]
  );

  useEffect(() => {
    if (!room || !session || !currentPlayer) return;
    const overdueMs = remainingSec <= 0 ? Math.max(0, syncedNowMs - (
      room.status === "phase1"
        ? room.phaseStartedAt + room.phase1DurationSec * 1000
        : room.status === "vote"
        ? room.phaseStartedAt + (room.voteDurationSec ?? 60) * 1000
        : syncedNowMs
    )) : -1;

    if (
      room.status === "phase1" &&
      room.phase1PausedAt == null &&
      !pickingGuesser &&
      remainingSec <= 0 &&
      overdueMs >= backupTimeoutDelayMs &&
      !timeoutInFlightRef.current &&
      nowMs - lastTimeoutAttemptRef.current >= 2_000
    ) {
      lastTimeoutAttemptRef.current = nowMs;
      timeoutInFlightRef.current = true;
      void sendSilentAction("timeout_phase1").finally(() => {
        timeoutInFlightRef.current = false;
      });
    }

    if (
      room.status === "vote" &&
      remainingSec <= 0 &&
      overdueMs >= backupTimeoutDelayMs &&
      !voteTimeoutInFlightRef.current &&
      nowMs - lastVoteTimeoutAttemptRef.current >= 2_000 &&
      (!room.voteTimedOut || room.voteSubmittedIds.length >= 1)
    ) {
      lastVoteTimeoutAttemptRef.current = nowMs;
      voteTimeoutInFlightRef.current = true;
      void sendSilentAction("timeout_vote").finally(() => {
        voteTimeoutInFlightRef.current = false;
      });
    }
  }, [
    room,
    session,
    currentPlayer,
    pickingGuesser,
    remainingSec,
    nowMs,
    syncedNowMs,
    backupTimeoutDelayMs,
    sendSilentAction,
  ]);

  // Track if current player was voted out of the room
  useEffect(() => {
    if (!room || !sessionChecked) return;
    if (session && (currentPlayer || pendingPlayer)) {
      wasJoinedRef.current = true;
      setKickedMessage(null);
      return;
    }
    if (wasJoinedRef.current && session && !currentPlayer && !pendingPlayer) {
      wasJoinedRef.current = false;
      localStorage.removeItem(`insider_session_${roomCode}`);
      if (localStorage.getItem("insider_last_room") === roomCode) {
        localStorage.removeItem("insider_last_room");
      }
      setSession(null);
      setKickedMessage(
        room.systemNotice || "คุณถูกโหวตนำออกจากห้องแล้ว"
      );
    }
  }, [room, session, currentPlayer, pendingPlayer, sessionChecked, roomCode]);

  // Auto-expire kick votes at 30s (host/master first, jittered backup for others)
  useEffect(() => {
    if (!room || !session || !currentPlayer) return;

    if (
      room.kickVote &&
      syncedNowMs >= room.kickVote.expiresAt + backupTimeoutDelayMs &&
      nowMs - lastKickExpireAttemptRef.current >= 4_000
    ) {
      lastKickExpireAttemptRef.current = nowMs;
      void sendSilentAction("resolve_expired_kick_vote");
    }
  }, [room, session, currentPlayer, nowMs, syncedNowMs, backupTimeoutDelayMs, sendSilentAction]);

  const triggerDepress = useCallback((key: string) => {
    setDepressedKey(key);
    setTimeout(() => setDepressedKey(null), 150);
  }, []);

  const handleSetPickingGuesser = useCallback(
    (val: boolean) => {
      setPickingGuesser(val);
      if (room?.status === "phase1" && isMaster) {
        void sendSilentAction("set_phase1_pause", { paused: val });
      }
    },
    [room?.status, isMaster, sendSilentAction]
  );

  // PC Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!room || !session || !currentPlayer) return;
      if (pickingGuesser && e.key === "Escape") {
        handleSetPickingGuesser(false);
        return;
      }
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      const roleAttr = el?.getAttribute?.("role");
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const isInteractiveTarget = tag === "BUTTON" || roleAttr === "button";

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
          } else if (e.key === "Enter" && !isInteractiveTarget) {
            triggerDepress("found");
            handleSetPickingGuesser(true);
          }
        } else if (e.code === "Space" && !isInteractiveTarget) {
          e.preventDefault();
          void sendAction("ping_hand");
        }
      } else if (room.status === "phase2") {
        if (e.key === "h" || e.key === "H") {
          void sendAction("ping_hand");
        } else if (e.code === "Space" && !isInteractiveTarget) {
          e.preventDefault();
          if (isMaster) {
            void sendAction("toggle_phase2_pause");
          } else {
            void sendAction("ping_hand");
          }
        } else if (e.key === "Enter" && !isInteractiveTarget && isMaster) {
          e.preventDefault();
          void sendAction("start_vote");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    room,
    session,
    currentPlayer,
    isMaster,
    pickingGuesser,
    sendAction,
    triggerDepress,
    handleSetPickingGuesser,
  ]);

  async function handleInlineJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = sanitizePlayerName(joinName);
    if (!clean) {
      setError("กรุณากรอกชื่อเล่นก่อนเข้าห้อง");
      return;
    }
    if (
      room &&
      isDuplicatePlayerName(
        [...room.players, ...(room.pendingPlayers ?? [])],
        clean
      )
    ) {
      setError(`ชื่อ "${clean}" มีคนใช้ในห้องนี้แล้ว กรุณาใช้ชื่ออื่น`);
      return;
    }
    setJoining(true);
    try {
      localStorage.setItem("insider_player_name", clean);
      const res = await fetchWithTimeout("/api/room/join", {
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
      localStorage.setItem("insider_last_room", roomCode);
      localStorage.setItem(
        `insider_session_${roomCode}`,
        JSON.stringify(newSession)
      );
      setSession(newSession);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("การเชื่อมต่อหมดเวลา กรุณาลองเข้าห้องใหม่อีกครั้ง");
      } else {
        setError(err instanceof Error ? err.message : "เข้าห้องไม่สำเร็จ");
      }
    } finally {
      setJoining(false);
    }
  }

  async function handleLeaveRoom() {
    if (!session) {
      router.push("/");
      return;
    }
    setError(null);
    setBusyAction(true);
    try {
      const res = await fetchWithTimeout(
        "/api/room/action",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode,
            playerId: session.playerId,
            playerToken: session.playerToken,
            action: "leave_room",
          }),
        },
        8_000
      );
      const canClearSession =
        res.ok || res.status === 404 || res.status === 403;
      if (!canClearSession) {
        const data = await res.json().catch(() => null);
        throw new Error(
          data?.error || "ออกจากห้องไม่สำเร็จ กรุณาลองอีกครั้ง (กันชื่อค้างในห้อง)"
        );
      }

      wasJoinedRef.current = false;
      localStorage.removeItem(`insider_session_${roomCode}`);
      if (localStorage.getItem("insider_last_room") === roomCode) {
        localStorage.removeItem("insider_last_room");
      }
      router.push("/");
    } catch (err) {
      setError(
        isAbortError(err)
          ? "การเชื่อมต่อหมดเวลาขณะออกจากห้อง กรุณาลองอีกครั้ง"
          : err instanceof Error
          ? err.message
          : "ออกจากห้องไม่สำเร็จ กรุณาลองอีกครั้ง"
      );
    } finally {
      setBusyAction(false);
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

  const isHostOffline = useMemo(() => {
    if (!room || !currentPlayer || isHost) return false;
    const hostPlayer = room.players.find((p) => p.id === room.hostId);
    if (!hostPlayer || hostPlayer.isBot) return false;
    const lastSeen = room.lastSeenByPlayerId?.[room.hostId];
    if (typeof lastSeen !== "number") return false;
    return syncedNowMs - lastSeen > OFFLINE_THRESHOLD_MS;
  }, [room, currentPlayer, isHost, syncedNowMs]);

  const isMasterOffline = useMemo(() => {
    if (!room || !room.masterId || !isHost || isMaster) return false;
    const masterPlayer = room.players.find((p) => p.id === room.masterId);
    if (!masterPlayer || masterPlayer.isBot) return false;
    const lastSeen = room.lastSeenByPlayerId?.[room.masterId];
    if (typeof lastSeen !== "number") return false;
    return syncedNowMs - lastSeen > OFFLINE_THRESHOLD_MS;
  }, [room, isHost, isMaster, syncedNowMs]);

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
                {connectionStatus === "offline"
                  ? `OFFLINE • ROOM ${roomCode}`
                  : `CONNECTING TO ROOM ${roomCode}...`}
              </span>
              <p className="lobby-sub">
                {connectionStatus === "offline"
                  ? "ไม่พบการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบสัญญาณแล้วลองใหม่"
                  : connectSlow
                  ? "การเชื่อมต่อใช้เวลานานกว่าปกติ อาจเกิดจากสัญญาณเน็ตหรือไฟร์วอลล์"
                  : "กำลังเชื่อมต่อแฟ้มคดีจาก Google Firestore..."}
              </p>
            </div>
            {(connectSlow || connectionStatus === "offline" || error) && (
              <div className="lobby-bottom-pack" style={{ marginTop: 12 }}>
                {error && <div className="error-banner">{error}</div>}
                <button
                  type="button"
                  className="play-primary-btn"
                  onClick={handleRetryConnection}
                >
                  <span>ลองเชื่อมต่อใหม่</span>
                </button>
                <button
                  type="button"
                  className="chip-action"
                  onClick={() => router.push("/")}
                >
                  กลับหน้าหลัก
                </button>
              </div>
            )}
          </div>
        </section>
      </main>
    );
  }

  const connectionBanner =
    connectionStatus === "offline" || connectionStatus === "reconnecting" ? (
      <div
        role="status"
        aria-live="polite"
        style={{
          position: "fixed",
          top: 10,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9999,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "6px 14px",
          borderRadius: 999,
          background:
            connectionStatus === "offline"
              ? "rgba(120, 20, 28, 0.94)"
              : "rgba(38, 28, 12, 0.94)",
          border:
            connectionStatus === "offline"
              ? "1px solid rgba(255, 110, 120, 0.65)"
              : "1px solid rgba(217, 164, 65, 0.65)",
          color: "#FAF6EE",
          fontSize: 12,
          boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
          whiteSpace: "nowrap",
        }}
      >
        <span>
          {connectionStatus === "offline"
            ? "ออฟไลน์ — กำลังรอสัญญาณอินเทอร์เน็ต"
            : "สัญญาณไม่เสถียร — กำลังเชื่อมต่อใหม่..."}
        </span>
        <button
          type="button"
          onClick={handleRetryConnection}
          style={{
            background: "rgba(255,255,255,0.14)",
            border: "1px solid rgba(255,255,255,0.3)",
            color: "#FAF6EE",
            borderRadius: 999,
            padding: "2px 8px",
            fontSize: 11,
            cursor: "pointer",
          }}
        >
          ลองใหม่
        </button>
      </div>
    ) : null;

  // Friend opened invite URL `/room/XXXX` and is queued for the next round
  if (session && !currentPlayer && pendingPlayer) {
    return (
      <main className="tabletop-stage">
        <div className="table-overhead-lamp" aria-hidden="true" />
        <section className="lobby-table">
          <div className="lobby-playmat lobby-playmat--compact">
            <header className="lobby-header">
              <div>
                <span className="case-seal mono">WAITLIST • ROOM {room.code}</span>
                <h1>รอคิวเข้าวงรอบถัดไป</h1>
                <p className="lobby-sub">
                  สวัสดี {pendingPlayer.name}! ตานี้กำลังเล่นอยู่ ระบบจะดึงคุณเข้านั่งโต๊ะทันทีที่จบตานี้
                </p>
              </div>
            </header>
            <div className="lobby-bottom-pack">
              <div className="error-banner" style={{ borderColor: "#D9A441", background: "rgba(217,164,65,0.12)", color: "#F2CB78" }}>
                ผู้เล่นในวงตอนนี้: {room.players.length}/8 คน • สถานะ: {room.status}
              </div>
              <button
                type="button"
                disabled={busyAction}
                className="play-primary-btn"
                onClick={() => void handleLeaveRoom()}
              >
                <span>ออกจากคิวกลับหน้าหลัก</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  // Friend opened invite URL `/room/XXXX` without a session yet
  if (!session || !currentPlayer) {
    const isMidGame =
      room.status !== "lobby" &&
      room.status !== "verdict" &&
      room.status !== "timeout";
    const allCurrentMembers = [...room.players, ...(room.pendingPlayers ?? [])];
    const cleanInlineName = sanitizePlayerName(joinName);
    const inlineDuplicateName = Boolean(
      cleanInlineName && isDuplicatePlayerName(allCurrentMembers, cleanInlineName)
    );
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
                  {isMidGame ? " (เกมกำลังดำเนินอยู่ — เข้าคิวรอรอบถัดไปได้ทันที)" : ""}
                </p>
                {allCurrentMembers.length > 0 && (
                  <p className="lobby-sub" style={{ marginTop: 4 }}>
                    ชื่อในห้องตอนนี้: {allCurrentMembers.map((p) => p.name).join(", ")}
                  </p>
                )}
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
                  ตั้งชื่อเล่นของคุณสำหรับวงนี้
                </label>
                <input
                  id="inlineJoinName"
                  type="text"
                  className="text-input"
                  placeholder="เช่น ต้น, แพรว..."
                  maxLength={20}
                  value={joinName}
                  onChange={(e) => {
                    setJoinName(e.target.value);
                    if (error) setError(null);
                  }}
                />
                {inlineDuplicateName && (
                  <p
                    role="alert"
                    className="error-banner"
                    style={{ marginTop: 6 }}
                  >
                    ชื่อ “{cleanInlineName}” มีคนใช้ในห้องนี้แล้ว กรุณาตั้งชื่ออื่น
                  </p>
                )}
              </div>
              <button
                type="submit"
                className="play-primary-btn"
                disabled={joining || inlineDuplicateName}
              >
                <span>
                  {joining
                    ? "กำลังเข้าร่วม..."
                    : isMidGame
                    ? `เข้าคิวรอรอบถัดไป (${room.code})`
                    : `นั่งโต๊ะห้อง ${room.code}`}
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

  const masterRecoveryAction =
    isMasterOffline && room.status === "phase2"
      ? { action: "start_vote", label: "เริ่มโหวตแทน Master" }
      : isMasterOffline && room.status === "verdictSealed"
      ? { action: "reveal_verdict", label: "ตรวจโหวตแทน Master" }
      : isMasterOffline && room.status === "verdictChecked"
      ? { action: "reveal_insider", label: "เฉลย Insider แทน Master" }
      : null;

  const recoveryBanner =
    isHostOffline || masterRecoveryAction ? (
      <div
        role="status"
        style={{
          position: "fixed",
          bottom: 12,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9998,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "7px 14px",
          borderRadius: 999,
          background: "rgba(38, 28, 12, 0.95)",
          border: "1px solid rgba(217, 164, 65, 0.7)",
          color: "#FAF6EE",
          fontSize: 12,
          boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
          whiteSpace: "nowrap",
        }}
      >
        <span>
          {isHostOffline
            ? "Host ขาดการเชื่อมต่อชั่วคราว"
            : "Master ขาดการเชื่อมต่อชั่วคราว"}
        </span>
        {isHostOffline && (
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void sendAction("claim_host")}
            style={{
              background: "rgba(217,164,65,0.22)",
              border: "1px solid rgba(217,164,65,0.65)",
              color: "#F2CA74",
              borderRadius: 999,
              padding: "3px 10px",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            รับช่วงเป็น Host
          </button>
        )}
        {masterRecoveryAction && (
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void sendAction(masterRecoveryAction.action)}
            style={{
              background: "rgba(217,164,65,0.22)",
              border: "1px solid rgba(217,164,65,0.65)",
              color: "#F2CA74",
              borderRadius: 999,
              padding: "3px 10px",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {masterRecoveryAction.label}
          </button>
        )}
      </div>
    ) : null;

  // ==================== LOBBY TABLETOP VIEW ====================
  if (room.status === "lobby") {
    return (
      <>
        {connectionBanner}
        {recoveryBanner}
        <LobbyTabletop
        room={room}
        currentPlayerId={currentPlayer.id}
        nowMs={syncedNowMs}
        isHost={isHost}
        busyAction={busyAction}
        soundEnabled={soundEnabled}
        voiceEnabled={voiceEnabled}
        hapticsEnabled={hapticsEnabled}
        tableAudioOnly={tableAudioOnly}
        trainingEnabled={trainingEnabled}
        error={error}
        onToggleSound={() => {
          setSoundEnabled((prev) => {
            const next = !prev;
            localStorage.setItem("insider_sfx", next ? "on" : "off");
            return next;
          });
        }}
        onToggleVoice={() => {
          unlockAudio();
          setVoiceEnabled((prev) => {
            const next = !prev;
            localStorage.setItem("insider_voice", next ? "on" : "off");
            if (next) {
              speakThaiAnnouncement("เปิดเสียงพากษ์ภาษาไทยแล้วครับ", true);
            }
            return next;
          });
        }}
        onToggleHaptics={() => {
          setHapticsEnabled((prev) => {
            const next = !prev;
            localStorage.setItem("insider_haptics", next ? "on" : "off");
            if (next) vibrate(15, true);
            return next;
          });
        }}
        onToggleTableAudio={() => {
          setTableAudioOnly((prev) => {
            const next = !prev;
            localStorage.setItem("insider_table_audio", next ? "on" : "off");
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
        onLeaveLobby={() => void handleLeaveRoom()}
      />
      </>
    );
  }

  // ==================== ACTIVE MATCH (DIGITAL TABLETOP GAMEPLAY) ====================
  return (
    <>
      {connectionBanner}
      {recoveryBanner}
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
      voiceEnabled={voiceEnabled}
      hapticsEnabled={hapticsEnabled}
      tableAudioOnly={tableAudioOnly}
      trainingEnabled={trainingEnabled}
      pickingGuesser={pickingGuesser}
      depressedKey={depressedKey}
      privateMemos={privateMemos}
      timerAlertPulse={timerAlertPulse}
      error={error}
      onToggleSound={() => {
        setSoundEnabled((prev) => {
          const next = !prev;
          localStorage.setItem("insider_sfx", next ? "on" : "off");
          return next;
        });
      }}
      onToggleVoice={() => {
        unlockAudio();
        setVoiceEnabled((prev) => {
          const next = !prev;
          localStorage.setItem("insider_voice", next ? "on" : "off");
          if (next) {
            speakThaiAnnouncement("เปิดเสียงพากษ์ภาษาไทยแล้วครับ", true);
          }
          return next;
        });
      }}
      onToggleHaptics={() => {
        setHapticsEnabled((prev) => {
          const next = !prev;
          localStorage.setItem("insider_haptics", next ? "on" : "off");
          if (next) vibrate(15, true);
          return next;
        });
      }}
      onToggleTableAudio={() => {
        setTableAudioOnly((prev) => {
          const next = !prev;
          localStorage.setItem("insider_table_audio", next ? "on" : "off");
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
      onSetPickingGuesser={handleSetPickingGuesser}
      onAction={(action, extra) => void sendAction(action, extra)}
      onLeaveGame={() => void handleLeaveRoom()}
    />
    </>
  );
}
