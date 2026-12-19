import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import {
  SPECIFIC_DECK_IDS,
  deriveLegacyDeckId,
  normalizeDecks,
  pickRandomWord,
} from "@/data/words";
import { getAdminDb } from "@/lib/firebaseAdmin";
import {
  PHASE1_DURATION_SEC,
  PHASE2_DEFAULT_SEC,
  VOTE_DEFAULT_SEC,
  assignRoles,
  buildBotVotes,
  buildRolesMap,
  computePhaseRemaining,
  formatMMSS,
  incrementScoreboard,
  materializeVerdict,
  pickNextBotName,
  resolveSingleVoteToSealed,
} from "@/lib/gameEngine";
import {
  KICK_VOTE_DURATION_MS,
  getEligibleKickVoterIds,
  getKickMajorityCount,
  validateKickTarget,
} from "@/lib/roomRules";
import type {
  AnswerType,
  DeckId,
  MasterMode,
  Phase2Mode,
  PublicPlayer,
  PublicRoomState,
  SecretRoomState,
} from "@/lib/types";

function mergePendingPlayers(
  players: PublicPlayer[],
  pending: PublicPlayer[] | undefined
): { mergedPlayers: PublicPlayer[]; remainingPending: PublicPlayer[] } {
  const queue = pending ?? [];
  if (queue.length === 0) {
    return { mergedPlayers: players, remainingPending: [] };
  }
  const availableSlots = Math.max(0, 8 - players.length);
  const toAdd = queue.slice(0, availableSlots);
  const remaining = queue.slice(availableSlots);
  const mergedPlayers = [...players, ...toAdd].map((p, idx) => ({
    ...p,
    seatIndex: idx,
  }));
  return { mergedPlayers, remainingPending: remaining };
}

function buildRoundStartData(
  room: PublicRoomState,
  players: PublicPlayer[],
  hostId: string,
  now: number,
  notice: string | null = null,
  remainingPending: PublicPlayer[] = room.pendingPlayers ?? []
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  const nextRotation =
    room.status === "lobby" ? 0 : room.masterRotationIndex + 1;
  const masterMode = room.masterMode ?? "rotate";
  const { masterId, insiderId } = assignRoles(
    players,
    nextRotation,
    masterMode
  );
  const picked = pickRandomWord(
    room.decks?.length ? room.decks : room.deck,
    room.usedWords
  );
  const nextUsed = [...room.usedWords, picked.word].slice(-80);
  const nextCase =
    room.status === "lobby" ? room.caseNumber : room.caseNumber + 1;
  const roundDuration = room.phase1DurationSec || PHASE1_DURATION_SEC;
  const initialBotReadyIds = players.filter((p) => p.isBot).map((p) => p.id);

  return {
    roomPatch: {
      status: "roleReveal",
      hostId,
      players,
      pendingPlayers: remainingPending,
      caseNumber: nextCase,
      masterRotationIndex: nextRotation,
      masterId,
      guesserId: null,
      pingedPlayerId: null,
      pingExpiresAt: 0,
      phase1DurationSec: roundDuration,
      phase1PausedAt: null,
      phase1PausedRemainingSec: null,
      phase2BaseDurationSec: 0,
      phase2ExtendCount: 0,
      phaseStartedAt: 0,
      phase2DurationSec: 0,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      voteSubmittedIds: [],
      voteCounts: null,
      voteTimedOut: false,
      wordVersion: (room.wordVersion ?? 1) + 1,
      roleReadyIds: initialBotReadyIds,
      readyToVoteIds: [],
      skipUsed: false,
      signals: [],
      lastSignal: null,
      sealedVerdict: null,
      verdict: null,
      usedWords: nextUsed,
      kickVote: null,
      systemNotice: notice,
      systemNoticeAt: notice ? now : 0,
      updatedAt: now,
    },
    secretPatch: {
      word: picked.word,
      category: picked.category,
      masterId,
      insiderId,
      votes: {},
      pendingVerdict: null,
    },
  };
}

function buildLobbyResetData(
  players: PublicPlayer[],
  hostId: string,
  now: number,
  notice: string | null = null,
  remainingPending: PublicPlayer[] = []
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  return {
    roomPatch: {
      status: "lobby",
      hostId,
      players,
      pendingPlayers: remainingPending,
      masterId: null,
      guesserId: null,
      pingedPlayerId: null,
      pingExpiresAt: 0,
      phase1PausedAt: null,
      phase1PausedRemainingSec: null,
      phase2BaseDurationSec: 0,
      phase2ExtendCount: 0,
      phaseStartedAt: 0,
      phase2DurationSec: 0,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      voteSubmittedIds: [],
      voteCounts: null,
      voteTimedOut: false,
      roleReadyIds: [],
      readyToVoteIds: [],
      skipUsed: false,
      signals: [],
      lastSignal: null,
      sealedVerdict: null,
      verdict: null,
      kickVote: null,
      systemNotice: notice,
      systemNoticeAt: notice ? now : 0,
      updatedAt: now,
    },
    secretPatch: {
      word: "",
      category: "",
      masterId: "",
      insiderId: "",
      votes: {},
      pendingVerdict: null,
    },
  };
}

function enterVoteState(
  room: PublicRoomState,
  secret: SecretRoomState,
  now: number
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  const botVotes = buildBotVotes(room, secret.masterId, secret.insiderId);
  const botSubmittedIds = Object.keys(botVotes);

  if (botSubmittedIds.length >= room.players.length && room.players.length > 0) {
    const sealed = resolveSingleVoteToSealed(room, secret, botVotes);
    return {
      roomPatch: {
        // Tie vote skips verdictSealed so players immediately see "Tie — Insider wins!" while keeping Insider sealed.
        status: sealed.sealedVerdict.isTie ? "verdictChecked" : "verdictSealed",
        phase2PausedAt: null,
        phase2PausedRemainingSec: null,
        voteSubmittedIds: botSubmittedIds,
        voteCounts: sealed.voteCounts,
        voteTimedOut: false,
        sealedVerdict: sealed.sealedVerdict,
        verdict: null,
        updatedAt: now,
      },
      secretPatch: {
        votes: botVotes,
        pendingVerdict: sealed.pendingVerdict,
      },
    };
  }

  return {
    roomPatch: {
      status: "vote",
      phaseStartedAt: now,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      voteSubmittedIds: botSubmittedIds,
      voteCounts: null,
      voteTimedOut: false,
      sealedVerdict: null,
      verdict: null,
      updatedAt: now,
    },
    secretPatch: {
      votes: botVotes,
      pendingVerdict: null,
    },
  };
}

function advanceVoteIfReady(
  room: PublicRoomState,
  secret: SecretRoomState,
  votes: Record<string, string>,
  submittedIds: string[],
  now: number,
  forceSeal = false
): {
  roomPatch: Partial<PublicRoomState>;
  pendingVerdict?: SecretRoomState["pendingVerdict"];
} {
  if (!forceSeal && submittedIds.length < room.players.length) {
    return {
      roomPatch: {
        voteSubmittedIds: submittedIds,
        updatedAt: now,
      },
    };
  }

  const sealed = resolveSingleVoteToSealed(room, secret, votes);
  return {
    roomPatch: {
      // Tie vote skips verdictSealed so players immediately see "Tie — Insider wins!" while keeping Insider sealed.
      status: sealed.sealedVerdict.isTie ? "verdictChecked" : "verdictSealed",
      voteSubmittedIds: submittedIds,
      voteCounts: sealed.voteCounts,
      sealedVerdict: sealed.sealedVerdict,
      verdict: null,
      updatedAt: now,
    },
    pendingVerdict: sealed.pendingVerdict,
  };
}

function removePlayersAndReconcile(
  room: PublicRoomState,
  secret: SecretRoomState,
  removeIds: string[],
  baseNotice: string,
  now: number
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  const removeSet = new Set(removeIds);
  const remainingPlayers: PublicPlayer[] = room.players
    .filter((p) => !removeSet.has(p.id))
    .map((p, idx) => ({ ...p, seatIndex: idx }));

  const remainingPending = (room.pendingPlayers ?? []).filter(
    (p) => !removeSet.has(p.id)
  );

  const nextTokens: Record<string, string> = {};
  for (const [id, token] of Object.entries(secret.playerTokens)) {
    if (!removeSet.has(id)) {
      nextTokens[id] = token;
    }
  }

  // If the removed player was only in the next-round waitlist, don't disrupt active game
  if (remainingPlayers.length === room.players.length) {
    return {
      roomPatch: {
        pendingPlayers: remainingPending,
        systemNotice: baseNotice,
        systemNoticeAt: now,
        updatedAt: now,
      },
      secretPatch: {
        playerTokens: nextTokens,
      },
    };
  }

  const remainingHumans = remainingPlayers.filter((p) => !p.isBot);
  const nextHostId = removeSet.has(room.hostId)
    ? remainingHumans[0]?.id ?? remainingPlayers[0]?.id ?? ""
    : room.hostId;

  const isActiveMatch =
    room.status === "roleReveal" ||
    room.status === "phase1" ||
    room.status === "phase2" ||
    room.status === "vote" ||
    room.status === "verdictSealed" ||
    room.status === "verdictChecked";

  if (remainingHumans.length === 0 || (isActiveMatch && remainingPlayers.length < 4)) {
    const resetNotice =
      isActiveMatch && remainingPlayers.length < 4
        ? `${baseNotice} — ผู้เล่นเหลือต่ำกว่า 4 คน กลับสู่ Lobby`
        : baseNotice;
    const { mergedPlayers, remainingPending: nextPending } = mergePendingPlayers(
      remainingPlayers,
      remainingPending
    );
    const reset = buildLobbyResetData(
      mergedPlayers,
      nextHostId,
      now,
      resetNotice,
      nextPending
    );
    return {
      roomPatch: reset.roomPatch,
      secretPatch: {
        ...reset.secretPatch,
        playerTokens: nextTokens,
      },
    };
  }

  const removedImportantRole =
    isActiveMatch &&
    (removeSet.has(secret.masterId) ||
      removeSet.has(secret.insiderId) ||
      (room.guesserId !== null && removeSet.has(room.guesserId)));

  if (removedImportantRole) {
    const nextCase = room.caseNumber + 1;
    const { mergedPlayers, remainingPending: nextPending } = mergePendingPlayers(
      remainingPlayers,
      remainingPending
    );
    const restarted = buildRoundStartData(
      room,
      mergedPlayers,
      nextHostId,
      now,
      `${baseNotice} (ถือบทบาทสำคัญ) — เริ่มเกมรอบใหม่ #${String(nextCase).padStart(3, "0")}!`,
      nextPending
    );
    return {
      roomPatch: restarted.roomPatch,
      secretPatch: {
        ...restarted.secretPatch,
        playerTokens: nextTokens,
      },
    };
  }

  const cleanedVotes: Record<string, string> = {};
  for (const [id, targetId] of Object.entries(secret.votes ?? {})) {
    if (!removeSet.has(id) && !removeSet.has(targetId)) {
      cleanedVotes[id] = targetId;
    }
  }

  const nextRoleReadyIds = (room.roleReadyIds ?? []).filter(
    (id) => !removeSet.has(id)
  );
  const nextReadyToVoteIds = (room.readyToVoteIds ?? []).filter(
    (id) => !removeSet.has(id)
  );
  const nextVoteSubmittedIds = room.voteSubmittedIds.filter(
    (id) => !removeSet.has(id) && cleanedVotes[id] !== undefined
  );

  const pingReset =
    room.pingedPlayerId && removeSet.has(room.pingedPlayerId)
      ? { pingedPlayerId: null, pingExpiresAt: 0 }
      : {};

  const workingRoom: PublicRoomState = {
    ...room,
    hostId: nextHostId,
    players: remainingPlayers,
    readyToVoteIds: nextReadyToVoteIds,
    voteSubmittedIds: nextVoteSubmittedIds,
  };
  const workingSecret: SecretRoomState = {
    ...secret,
    playerTokens: nextTokens,
    votes: cleanedVotes,
  };

  let extraRoomPatch: Partial<PublicRoomState> = {};
  let extraPendingVerdict: SecretRoomState["pendingVerdict"] | undefined =
    secret.pendingVerdict;

  if (room.status === "roleReveal") {
    if (nextRoleReadyIds.length >= remainingPlayers.length) {
      extraRoomPatch = {
        status: "phase1",
        phaseStartedAt: now,
      };
    }
  } else if (room.status === "vote") {
    const res = advanceVoteIfReady(
      workingRoom,
      workingSecret,
      cleanedVotes,
      nextVoteSubmittedIds,
      now,
      Boolean(room.voteTimedOut && nextVoteSubmittedIds.length >= 1)
    );
    extraRoomPatch = res.roomPatch;
    if (res.pendingVerdict !== undefined) {
      extraPendingVerdict = res.pendingVerdict;
    }
  }

  return {
    roomPatch: {
      players: remainingPlayers,
      pendingPlayers: remainingPending,
      hostId: nextHostId,
      roleReadyIds: nextRoleReadyIds,
      readyToVoteIds: nextReadyToVoteIds,
      voteSubmittedIds: nextVoteSubmittedIds,
      ...pingReset,
      ...extraRoomPatch,
      kickVote: null,
      systemNotice: baseNotice,
      systemNoticeAt: now,
      updatedAt: now,
    },
    secretPatch: {
      playerTokens: nextTokens,
      votes: cleanedVotes,
      pendingVerdict: extraPendingVerdict ?? null,
    },
  };
}

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const OFFLINE_THRESHOLD_MS = 45_000;
const MAX_RECENT_REQUEST_IDS = 20;

function isPlayerOffline(
  room: PublicRoomState,
  targetPlayerId: string | null,
  now: number
): boolean {
  if (!targetPlayerId) return false;
  const target = room.players.find((p) => p.id === targetPlayerId);
  if (!target) return true;
  if (target.isBot) return false;
  const lastSeen = room.lastSeenByPlayerId?.[targetPlayerId];
  // If no heartbeat has ever been recorded for this player, treat as online so fresh games are never hijacked.
  if (typeof lastSeen !== "number") return false;
  return now - lastSeen > OFFLINE_THRESHOLD_MS;
}

export const preferredRegion = "sin1";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomCode = String(body?.roomCode ?? "").trim().toUpperCase();
    const playerId = String(body?.playerId ?? "");
    const playerToken = String(body?.playerToken ?? "");
    const action = String(body?.action ?? "");
    const requestId =
      typeof body?.requestId === "string" && body.requestId.trim().length > 0
        ? body.requestId.trim().slice(0, 64)
        : null;

    if (!roomCode || !playerId || !playerToken || !action) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
    }

    const db = getAdminDb();
    const roomRef = db.collection("rooms").doc(roomCode);
    const secretRef = roomRef.collection("secrets").doc("current");

    const result = await db.runTransaction(async (tx) => {
      const [roomSnap, secretSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(secretRef),
      ]);

      if (!roomSnap.exists || !secretSnap.exists) {
        return { status: 404, payload: { error: "Room not found" } };
      }

      const room = roomSnap.data() as PublicRoomState;
      const secret = secretSnap.data() as SecretRoomState;

      if (secret.playerTokens[playerId] !== playerToken) {
        return { status: 403, payload: { error: "Unauthorized" } };
      }

      const now = Date.now();
      const recentIds = secret.recentRequestIds ?? [];
      if (requestId && recentIds.includes(requestId)) {
        return { status: 200, payload: { ok: true, deduplicated: true } };
      }

      const markRequestHandled = () => {
        if (!requestId || action === "heartbeat") return;
        const nextIds = [...recentIds, requestId].slice(-MAX_RECENT_REQUEST_IDS);
        tx.update(secretRef, { recentRequestIds: nextIds });
      };

      const markSeen = () => {
        const isMember =
          room.players.some((p) => p.id === playerId) ||
          (room.pendingPlayers ?? []).some((p) => p.id === playerId);
        if (!isMember) return;
        tx.update(roomRef, { [`lastSeenByPlayerId.${playerId}`]: now });
      };

      const expiredKickClear =
        room.kickVote && now >= room.kickVote.expiresAt
          ? { kickVote: null }
          : {};

      switch (action) {
        case "heartbeat": {
          markSeen();
          return { status: 200, payload: { ok: true } };
        }

        case "claim_host": {
          const caller = room.players.find((p) => p.id === playerId);
          if (!caller || caller.isBot) {
            return {
              status: 403,
              payload: { error: "เฉพาะผู้เล่นในโต๊ะเท่านั้นที่รับช่วง Host ได้" },
            };
          }
          if (playerId === room.hostId) {
            return { status: 200, payload: { ok: true } };
          }
          if (!isPlayerOffline(room, room.hostId, now)) {
            return {
              status: 409,
              payload: { error: "Host ปัจจุบันยังออนไลน์อยู่" },
            };
          }
          const prevHost = room.players.find((p) => p.id === room.hostId);
          tx.update(roomRef, {
            hostId: playerId,
            [`lastSeenByPlayerId.${playerId}`]: now,
            systemNotice: `${caller.name} รับช่วงเป็น Host แทน ${prevHost?.name ?? "Host เดิม"} (ขาดการเชื่อมต่อ)`,
            systemNoticeAt: now,
            updatedAt: now,
          });
          markRequestHandled();
          return { status: 200, payload: { ok: true } };
        }
        case "add_bot": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้นที่เพิ่มบอทได้" },
            };
          }
          const totalSeats =
            room.players.length + (room.pendingPlayers?.length ?? 0);
          if (totalSeats >= 8) {
            return {
              status: 409,
              payload: { error: "โต๊ะเต็มแล้ว (สูงสุด 8 ที่นั่ง)" },
            };
          }
          const botName = pickNextBotName([
            ...room.players,
            ...(room.pendingPlayers ?? []),
          ]);
          const nextPlayers: PublicPlayer[] = [
            ...room.players,
            {
              id: `bot_${now.toString(36)}_${room.players.length}`,
              name: botName,
              seatIndex: room.players.length,
              joinedAt: now,
              isBot: true,
            },
          ];
          tx.update(roomRef, {
            players: nextPlayers,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "remove_bot": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้นที่ลบบอทได้" },
            };
          }
          const targetId = String(body?.targetId ?? "");
          const target = room.players.find((p) => p.id === targetId);
          if (!target || !target.isBot) {
            return { status: 400, payload: { error: "ไม่พบบอทที่เลือก" } };
          }
          const nextPlayers = room.players
            .filter((p) => p.id !== targetId)
            .map((p, idx) => ({ ...p, seatIndex: idx }));
          const clearTargetVote =
            room.kickVote?.targetId === targetId
              ? { kickVote: null }
              : expiredKickClear;
          tx.update(roomRef, {
            players: nextPlayers,
            ...clearTargetVote,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "move_seat": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้นที่สลับที่นั่งได้" },
            };
          }
          const targetId = String(body?.targetId ?? "");
          const direction = Number(body?.direction);
          const idx = room.players.findIndex((p) => p.id === targetId);
          const swapIdx = idx + (direction < 0 ? -1 : 1);
          if (idx < 0 || swapIdx < 0 || swapIdx >= room.players.length) {
            return { status: 200, payload: { ok: true } };
          }
          const copy = [...room.players];
          const temp = copy[idx];
          copy[idx] = copy[swapIdx];
          copy[swapIdx] = temp;
          const reindexed = copy.map((p, i) => ({ ...p, seatIndex: i }));
          tx.update(roomRef, {
            players: reindexed,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "transfer_host": {
          if (playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host เท่านั้นที่โอนสิทธิ์ได้" },
            };
          }
          const targetId = String(body?.targetId ?? "");
          const target = room.players.find(
            (p) => p.id === targetId && !p.isBot && p.id !== room.hostId
          );
          if (!target) {
            return {
              status: 400,
              payload: { error: "เลือกผู้เล่นคนจริงที่จะรับสิทธิ์ Host" },
            };
          }
          tx.update(roomRef, {
            hostId: target.id,
            systemNotice: `👑 โอนสิทธิ์ Host ให้ ${target.name} แล้ว`,
            systemNoticeAt: now,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "start_kick_vote": {
          if (room.kickVote && now < room.kickVote.expiresAt) {
            return {
              status: 409,
              payload: {
                error: `กำลังโหวตเตะ ${room.kickVote.targetName} อยู่`,
              },
            };
          }

          const targetId = String(body?.targetId ?? "");
          const validation = validateKickTarget(
            room.players,
            playerId,
            targetId,
            room.hostId
          );
          if (!validation.ok) {
            return {
              status: validation.status,
              payload: { error: validation.error },
            };
          }

          const sender = room.players.find((p) => p.id === playerId)!;
          const { target, eligibleVoterIds, majorityNeeded } = validation;
          const yesIds = [playerId];

          if (yesIds.length >= majorityNeeded) {
            const reconciled = removePlayersAndReconcile(
              room,
              secret,
              [targetId],
              `โหวตนำ ${target.name} ออกจากห้อง (${yesIds.length}/${eligibleVoterIds.length} เสียง)`,
              now
            );
            tx.update(roomRef, reconciled.roomPatch);
            tx.update(secretRef, reconciled.secretPatch);
            return { status: 200, payload: { ok: true, kicked: true } };
          }

          tx.update(roomRef, {
            kickVote: {
              targetId,
              targetName: target.name,
              initiatedById: playerId,
              initiatedByName: sender.name,
              yesIds,
              noIds: [],
              createdAt: now,
              expiresAt: now + KICK_VOTE_DURATION_MS,
            },
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "cast_kick_vote": {
          const kv = room.kickVote;
          if (!kv || now >= kv.expiresAt) {
            return {
              status: 409,
              payload: { error: "ไม่มีการโหวตเตะที่กำลังเปิดอยู่" },
            };
          }
          if (kv.targetId === room.hostId) {
            return {
              status: 403,
              payload: { error: "ไม่สามารถโหวตเตะ Host (เจ้าของห้อง) ได้" },
            };
          }
          const sender = room.players.find((p) => p.id === playerId);
          if (!sender || sender.isBot || playerId === kv.targetId) {
            return {
              status: 403,
              payload: { error: "คุณไม่มีสิทธิ์โหวตในรอบนี้" },
            };
          }
          if (kv.yesIds.includes(playerId) || kv.noIds.includes(playerId)) {
            return { status: 200, payload: { ok: true } };
          }

          const approve = Boolean(body?.approve);
          const nextYes = approve ? [...kv.yesIds, playerId] : kv.yesIds;
          const nextNo = approve ? kv.noIds : [...kv.noIds, playerId];

          const eligibleVoterIds = getEligibleKickVoterIds(
            room.players,
            kv.targetId
          );
          const majorityNeeded = getKickMajorityCount(eligibleVoterIds.length);

          if (nextYes.length >= majorityNeeded) {
            const reconciled = removePlayersAndReconcile(
              room,
              secret,
              [kv.targetId],
              `โหวตนำ ${kv.targetName} ออกจากห้องสำเร็จ (${nextYes.length}/${eligibleVoterIds.length} เสียง)`,
              now
            );
            tx.update(roomRef, reconciled.roomPatch);
            tx.update(secretRef, reconciled.secretPatch);
            return { status: 200, payload: { ok: true, kicked: true } };
          }

          const maxPossibleYes = eligibleVoterIds.length - nextNo.length;
          if (
            maxPossibleYes < majorityNeeded ||
            nextYes.length + nextNo.length >= eligibleVoterIds.length
          ) {
            tx.update(roomRef, {
              kickVote: null,
              systemNotice: `ผลโหวตเตะ ${kv.targetName} ไม่ผ่าน (${nextYes.length} เห็นด้วย / ${nextNo.length} ไม่เห็นด้วย)`,
              systemNoticeAt: now,
              updatedAt: now,
            });
            return { status: 200, payload: { ok: true, rejected: true } };
          }

          tx.update(roomRef, {
            kickVote: {
              ...kv,
              yesIds: nextYes,
              noIds: nextNo,
            },
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "resolve_expired_kick_vote": {
          if (room.kickVote && now >= room.kickVote.expiresAt) {
            tx.update(roomRef, {
              kickVote: null,
              systemNotice: `หมดเวลาโหวตเตะ ${room.kickVote.targetName} (คะแนนไม่ถึงเกณฑ์)`,
              systemNoticeAt: now,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "leave_room": {
          const sender =
            room.players.find((p) => p.id === playerId) ??
            (room.pendingPlayers ?? []).find((p) => p.id === playerId);
          if (!sender) {
            return { status: 200, payload: { ok: true } };
          }
          const remainingHumans = [
            ...room.players.filter((p) => p.id !== playerId && !p.isBot),
            ...(room.pendingPlayers ?? []).filter((p) => p.id !== playerId && !p.isBot),
          ];
          if (remainingHumans.length === 0) {
            tx.delete(secretRef);
            tx.delete(roomRef);
            return { status: 200, payload: { ok: true, roomDeleted: true } };
          }
          const reconciled = removePlayersAndReconcile(
            room,
            secret,
            [playerId],
            `${sender.name} ออกจากโต๊ะแล้ว`,
            now
          );
          tx.update(roomRef, reconciled.roomPatch);
          tx.update(secretRef, reconciled.secretPatch);
          return { status: 200, payload: { ok: true } };
        }

        case "set_deck": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้น" },
            };
          }
          if (Array.isArray(body?.decks)) {
            const nextDecks = normalizeDecks(null, body.decks);
            const hasValid = body.decks.some(
              (id: unknown) =>
                typeof id === "string" &&
                (SPECIFIC_DECK_IDS as string[]).includes(id)
            );
            if (!hasValid) {
              return { status: 400, payload: { error: "กรุณาเลือกอย่างน้อย 1 หมวดคำศัพท์" } };
            }
            tx.update(roomRef, {
              deck: deriveLegacyDeckId(nextDecks),
              decks: nextDecks,
              ...expiredKickClear,
              updatedAt: now,
            });
            return { status: 200, payload: { ok: true } };
          }
          const deck = body?.deck as DeckId;
          if (!["all", "everyday", "thai", "places", "black"].includes(deck)) {
            return { status: 400, payload: { error: "หมวดหมู่ไม่ถูกต้อง" } };
          }
          tx.update(roomRef, {
            deck,
            decks: normalizeDecks(deck),
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "set_settings": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้น" },
            };
          }
          const patch: Partial<PublicRoomState> = {
            ...expiredKickClear,
            updatedAt: now,
          };
          if (body?.phase1DurationSec !== undefined) {
            const dur = Number(body.phase1DurationSec);
            if (![180, 300, 420].includes(dur)) {
              return { status: 400, payload: { error: "เวลา Phase 1 ไม่ถูกต้อง" } };
            }
            patch.phase1DurationSec = dur;
          }
          if (body?.phase2Mode !== undefined) {
            const p2Mode = body.phase2Mode as Phase2Mode;
            if (p2Mode !== "fixed" && p2Mode !== "elapsed") {
              return { status: 400, payload: { error: "โหมดเวลา Phase 2 ไม่ถูกต้อง" } };
            }
            patch.phase2Mode = p2Mode;
          }
          if (body?.phase2ConfigSec !== undefined) {
            const p2Dur = Number(body.phase2ConfigSec);
            if (![60, 120, 180].includes(p2Dur)) {
              return { status: 400, payload: { error: "เวลาเจรจาไม่ถูกต้อง" } };
            }
            patch.phase2ConfigSec = p2Dur;
          }
          if (body?.voteDurationSec !== undefined) {
            const vDur = Number(body.voteDurationSec);
            if (![45, 60, 90].includes(vDur)) {
              return { status: 400, payload: { error: "เวลาโหวตไม่ถูกต้อง" } };
            }
            patch.voteDurationSec = vDur;
          }
          if (body?.masterMode !== undefined) {
            const mode = body.masterMode as MasterMode;
            if (mode !== "random" && mode !== "rotate") {
              return {
                status: 400,
                payload: { error: "โหมด Master ไม่ถูกต้อง" },
              };
            }
            patch.masterMode = mode;
          }
          tx.update(roomRef, patch);
          return { status: 200, payload: { ok: true } };
        }

        case "start_round": {
          const canStart =
            (room.status === "lobby" ||
              room.status === "verdict" ||
              room.status === "timeout") &&
            playerId === room.hostId;
          if (!canStart) {
            return {
              status: 403,
              payload: {
                error: "เฉพาะ Host เท่านั้นที่เริ่มรอบถัดไปได้",
              },
            };
          }
          const { mergedPlayers, remainingPending } = mergePendingPlayers(
            room.players,
            room.pendingPlayers
          );
          if (mergedPlayers.length < 4) {
            return {
              status: 400,
              payload: { error: "ต้องมีผู้เล่นอย่างน้อย 4 คนจึงจะเริ่มเกมได้" },
            };
          }

          const started = buildRoundStartData(
            room,
            mergedPlayers,
            room.hostId,
            now,
            null,
            remainingPending
          );
          const expiresAt = Timestamp.fromMillis(now + ROOM_TTL_MS);
          tx.update(roomRef, {
            ...started.roomPatch,
            [`lastSeenByPlayerId.${playerId}`]: now,
            expiresAt,
          });
          tx.update(secretRef, {
            ...started.secretPatch,
            expiresAt,
            ...(requestId ? { recentRequestIds: [...recentIds, requestId].slice(-MAX_RECENT_REQUEST_IDS) } : {}),
          });
          return { status: 200, payload: { ok: true } };
        }

        case "confirm_role_ready": {
          if (room.status === "phase1") {
            return { status: 200, payload: { ok: true } };
          }
          if (room.status !== "roleReveal") {
            return {
              status: 409,
              payload: { error: "ไม่อยู่ในช่วงเปิดไพ่บทบาท" },
            };
          }
          const botIds = room.players.filter((p) => p.isBot).map((p) => p.id);
          const nextRoleReadyIds = Array.from(
            new Set([...(room.roleReadyIds ?? []), ...botIds, playerId])
          );
          if (nextRoleReadyIds.length >= room.players.length) {
            tx.update(roomRef, {
              status: "phase1",
              phaseStartedAt: now,
              roleReadyIds: nextRoleReadyIds,
              ...expiredKickClear,
              updatedAt: now,
            });
          } else {
            tx.update(roomRef, {
              roleReadyIds: nextRoleReadyIds,
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "skip_word": {
          if (playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          if (room.status !== "roleReveal") {
            return {
              status: 409,
              payload: {
                error: "เปลี่ยนคำลับได้เฉพาะช่วงเปิดไพ่บทบาท (ก่อนเริ่มเล่น) เท่านั้น",
              },
            };
          }
          if (room.skipUsed) {
            return {
              status: 409,
              payload: { error: "ใช้สิทธิ์เปลี่ยนคำลับ 1 ครั้งไปแล้ว" },
            };
          }
          const picked = pickRandomWord(
    room.decks?.length ? room.decks : room.deck,
    room.usedWords
  );
          const nextUsed = [...room.usedWords, picked.word].slice(-80);

          tx.update(roomRef, {
            skipUsed: true,
            wordVersion: (room.wordVersion ?? 1) + 1,
            usedWords: nextUsed,
            systemNotice: "↻ Master เปลี่ยนคำลับใหม่แล้ว (Insider แง้มดูคำใหม่ด้วย!)",
            systemNoticeAt: now,
            ...expiredKickClear,
            updatedAt: now,
          });
          tx.update(secretRef, {
            word: picked.word,
            category: picked.category,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "set_phase1_pause": {
          if (room.status !== "phase1" || playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          const paused = Boolean(body?.paused);
          if (paused && room.phase1PausedAt == null) {
            const rem = computePhaseRemaining(room, now);
            tx.update(roomRef, {
              phase1PausedAt: now,
              phase1PausedRemainingSec: rem,
              ...expiredKickClear,
              updatedAt: now,
            });
          } else if (!paused && room.phase1PausedAt != null) {
            const rem = Math.max(
              0,
              room.phase1PausedRemainingSec ?? room.phase1DurationSec
            );
            tx.update(roomRef, {
              phaseStartedAt: now - (room.phase1DurationSec - rem) * 1000,
              phase1PausedAt: null,
              phase1PausedRemainingSec: null,
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "stamp": {
          if (room.status !== "phase1" || playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          const answer = body?.answer as AnswerType;
          if (!["yes", "no", "maybe"].includes(answer)) {
            return { status: 400, payload: { error: "Invalid answer" } };
          }

          const rem = computePhaseRemaining(room, now);
          if (rem <= 0 && room.phase1PausedAt == null) {
            const mins = Math.round(
              (room.phase1DurationSec || PHASE1_DURATION_SEC) / 60
            );
            tx.update(roomRef, {
              status: "timeout",
              verdict: {
                winners: "none",
                title: `หมดเวลา ${mins} นาที — แพ้ร่วมกันทั้งหมด!`,
                detail: `ไม่มีใครทายคำลับ "${secret.word}" ทันเวลา ทุกคนแพ้ร่วมกัน`,
                word: secret.word,
                category: secret.category,
                accusedId: null,
                rolesByPlayerId: buildRolesMap(
                  room.players,
                  secret.masterId,
                  secret.insiderId
                ),
              },
              scoreboard: incrementScoreboard(room.scoreboard, "none"),
              ...expiredKickClear,
              updatedAt: now,
            });
            return { status: 200, payload: { ok: true, timedOut: true } };
          }

          const entry = {
            num: room.signals.length + 1,
            answer,
            timeStr: formatMMSS(rem),
          };
          tx.update(roomRef, {
            signals: [...room.signals, entry],
            lastSignal: entry,
            [`lastSeenByPlayerId.${playerId}`]: now,
            ...expiredKickClear,
            updatedAt: now,
          });
          markRequestHandled();
          return { status: 200, payload: { ok: true } };
        }

        case "undo_stamp": {
          if (room.status !== "phase1" || playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          if (room.signals.length === 0) {
            return { status: 200, payload: { ok: true } };
          }
          const nextSignals = room.signals.slice(0, -1);
          tx.update(roomRef, {
            signals: nextSignals,
            lastSignal: nextSignals[nextSignals.length - 1] ?? null,
            [`lastSeenByPlayerId.${playerId}`]: now,
            ...expiredKickClear,
            updatedAt: now,
          });
          markRequestHandled();
          return { status: 200, payload: { ok: true } };
        }

        case "ping_hand": {
          if (room.status !== "phase1" && room.status !== "phase2") {
            return {
              status: 409,
              payload: { error: "Not in active discussion" },
            };
          }
          tx.update(roomRef, {
            pingedPlayerId: playerId,
            pingExpiresAt: now + 3400,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "word_found": {
          if (room.status !== "phase1" || playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          const guesserId = String(body?.guesserId ?? "");
          const validGuesser = room.players.some(
            (p) => p.id === guesserId && p.id !== secret.masterId
          );
          if (!validGuesser) {
            return { status: 400, payload: { error: "ผู้ทายถูกไม่ถูกต้อง" } };
          }

          const rem = computePhaseRemaining(room, now);
          const elapsedSec = Math.max(
            10,
            Math.min(
              room.phase1DurationSec,
              Math.round(room.phase1DurationSec - rem)
            )
          );
          const p2Mode: Phase2Mode = room.phase2Mode ?? "fixed";
          const phase2Dur =
            p2Mode === "elapsed"
              ? elapsedSec
              : room.phase2ConfigSec ?? PHASE2_DEFAULT_SEC;

          const entry = {
            num: room.signals.length + 1,
            answer: "yes" as AnswerType,
            timeStr: formatMMSS(rem),
          };

          tx.update(roomRef, {
            status: "phase2",
            guesserId,
            phase1PausedAt: null,
            phase1PausedRemainingSec: null,
            phase2DurationSec: phase2Dur,
            phase2BaseDurationSec: phase2Dur,
            phase2ExtendCount: 0,
            phaseStartedAt: now,
            phase2PausedAt: null,
            phase2PausedRemainingSec: null,
            readyToVoteIds: [],
            signals: [...room.signals, entry],
            lastSignal: entry,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "toggle_phase2_pause": {
          if (room.status !== "phase2") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วงเจรจา" } };
          }
          if (playerId !== secret.masterId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Master เท่านั้น" },
            };
          }
          if (room.phase2PausedAt != null) {
            const rem = Math.max(
              0,
              room.phase2PausedRemainingSec ?? room.phase2DurationSec
            );
            tx.update(roomRef, {
              phaseStartedAt: now - (room.phase2DurationSec - rem) * 1000,
              phase2PausedAt: null,
              phase2PausedRemainingSec: null,
              ...expiredKickClear,
              updatedAt: now,
            });
          } else {
            const rem = computePhaseRemaining(room, now);
            tx.update(roomRef, {
              phase2PausedAt: now,
              phase2PausedRemainingSec: rem,
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "extend_phase2": {
          if (room.status !== "phase2") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วงเจรจา" } };
          }
          if (playerId !== secret.masterId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Master เท่านั้นที่เพิ่มเวลาเจรจาได้" },
            };
          }
          const addSec = Number(body?.seconds ?? 60);
          if (addSec !== 30 && addSec !== 60) {
            return { status: 400, payload: { error: "เพิ่มเวลาได้ครั้งละ 30 หรือ 60 วินาที" } };
          }
          const rem = computePhaseRemaining(room, now);
          const nextCount = (room.phase2ExtendCount ?? 0) + 1;
          const prevBase = room.phase2BaseDurationSec ?? room.phase2DurationSec;

          if (room.phase2PausedAt != null) {
            const newRem = rem + addSec;
            const newDur = Math.max(room.phase2DurationSec + addSec, newRem);
            tx.update(roomRef, {
              phase2PausedRemainingSec: newRem,
              phase2DurationSec: newDur,
              phase2BaseDurationSec: Math.max(prevBase, newDur),
              phase2ExtendCount: nextCount,
              systemNotice: `⏳ Master ต่อเวลาเจรจา +${addSec} วินาที (ครั้งที่ ${nextCount})`,
              systemNoticeAt: now,
              ...expiredKickClear,
              updatedAt: now,
            });
          } else if (rem <= 0) {
            // Timer already hit 00:00 — restart countdown cleanly with the granted extra time
            tx.update(roomRef, {
              phaseStartedAt: now,
              phase2DurationSec: addSec,
              phase2BaseDurationSec: Math.max(prevBase, addSec),
              phase2ExtendCount: nextCount,
              systemNotice: `⏳ หมดเวลาแล้ว แต่ Master ขอต่อเวลาเจรจาอีก +${addSec} วินาที!`,
              systemNoticeAt: now,
              [`lastSeenByPlayerId.${playerId}`]: now,
              ...expiredKickClear,
              updatedAt: now,
            });
          } else {
            const newDur = room.phase2DurationSec + addSec;
            tx.update(roomRef, {
              phase2DurationSec: newDur,
              phase2BaseDurationSec: Math.max(prevBase, newDur),
              phase2ExtendCount: nextCount,
              systemNotice: `⏳ Master เพิ่มเวลาเจรจา +${addSec} วินาที (ครั้งที่ ${nextCount})`,
              systemNoticeAt: now,
              [`lastSeenByPlayerId.${playerId}`]: now,
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          markRequestHandled();
          return { status: 200, payload: { ok: true } };
        }

        case "toggle_ready_vote": {
          if (room.status !== "phase2") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วงเจรจา" } };
          }
          if (playerId === secret.masterId) {
            return { status: 200, payload: { ok: true } };
          }
          const currentReady = room.readyToVoteIds ?? [];
          const nextReady = currentReady.includes(playerId)
            ? currentReady.filter((id) => id !== playerId)
            : [...currentReady, playerId];
          tx.update(roomRef, {
            readyToVoteIds: nextReady,
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "timeout_phase1": {
          if (room.status !== "phase1") {
            return { status: 200, payload: { ok: true } };
          }
          if (room.phase1PausedAt != null) {
            return { status: 409, payload: { error: "กำลังพักเวลาเลือกผู้ทายถูก" } };
          }
          const rem = computePhaseRemaining(room, now);
          if (rem > 0) {
            return { status: 409, payload: { error: "ยังไม่หมดเวลา" } };
          }
          const mins = Math.round(
            (room.phase1DurationSec || PHASE1_DURATION_SEC) / 60
          );
          tx.update(roomRef, {
            status: "timeout",
            verdict: {
              winners: "none",
              title: `หมดเวลา ${mins} นาที — แพ้ร่วมกันทั้งหมด!`,
              detail: `ไม่มีใครทายคำลับ "${secret.word}" ทันเวลา ทุกคนแพ้ร่วมกัน`,
              word: secret.word,
              category: secret.category,
              accusedId: null,
              rolesByPlayerId: buildRolesMap(
                room.players,
                secret.masterId,
                secret.insiderId
              ),
            },
            scoreboard: incrementScoreboard(room.scoreboard, "none"),
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "start_vote": {
          if (room.status !== "phase2") {
            return { status: 200, payload: { ok: true } };
          }
          const masterOffline = isPlayerOffline(room, secret.masterId, now);
          const canOverride = playerId === room.hostId && masterOffline;
          if (playerId !== secret.masterId && !canOverride) {
            return {
              status: 403,
              payload: {
                error: "เฉพาะ Master เท่านั้นที่ยืนยันเข้าสู่ Phase Vote ได้",
              },
            };
          }
          const enterV = enterVoteState(room, secret, now);
          tx.update(roomRef, {
            ...enterV.roomPatch,
            [`lastSeenByPlayerId.${playerId}`]: now,
            ...(canOverride
              ? {
                  systemNotice: "Host เริ่มช่วงโหวตแทน Master (ขาดการเชื่อมต่อ)",
                  systemNoticeAt: now,
                }
              : {}),
            ...expiredKickClear,
          });
          tx.update(secretRef, enterV.secretPatch);
          markRequestHandled();
          return { status: 200, payload: { ok: true } };
        }

        case "cast_vote": {
          if (room.status !== "vote") {
            return {
              status: 409,
              payload: { error: "ไม่อยู่ในช่วงโหวต" },
            };
          }
          if (room.voteSubmittedIds.includes(playerId)) {
            return { status: 200, payload: { ok: true } };
          }
          const targetId = String(body?.targetId ?? "");
          const validTarget = room.players.some(
            (p) =>
              p.id === targetId &&
              p.id !== playerId &&
              p.id !== secret.masterId
          );
          if (!validTarget) {
            return { status: 400, payload: { error: "เป้าหมายโหวตไม่ถูกต้อง" } };
          }

          const nextVotes = { ...(secret.votes ?? {}), [playerId]: targetId };
          const nextSubmitted = [...room.voteSubmittedIds, playerId];
          const res = advanceVoteIfReady(
            room,
            secret,
            nextVotes,
            nextSubmitted,
            now
          );

          tx.update(roomRef, {
            ...res.roomPatch,
            ...expiredKickClear,
          });
          tx.update(secretRef, {
            [`votes.${playerId}`]: targetId,
            ...(res.pendingVerdict !== undefined
              ? { pendingVerdict: res.pendingVerdict }
              : {}),
          });
          return { status: 200, payload: { ok: true } };
        }

        case "timeout_vote": {
          if (room.status !== "vote") {
            return { status: 200, payload: { ok: true } };
          }
          const rem = computePhaseRemaining(room, now);
          if (rem > 0) {
            return { status: 409, payload: { error: "ยังไม่หมดเวลาโหวต" } };
          }

          if (room.voteSubmittedIds.length >= 1) {
            const res = advanceVoteIfReady(
              room,
              secret,
              secret.votes ?? {},
              room.voteSubmittedIds,
              now,
              true
            );
            tx.update(roomRef, {
              ...res.roomPatch,
              voteTimedOut: true,
              systemNotice: "⏰ หมดเวลาโหวตแล้ว! ปิดรับคะแนนและสรุปผลโหวต",
              systemNoticeAt: now,
              ...expiredKickClear,
            });
            if (res.pendingVerdict !== undefined) {
              tx.update(secretRef, { pendingVerdict: res.pendingVerdict });
            }
          } else if (!room.voteTimedOut) {
            tx.update(roomRef, {
              voteTimedOut: true,
              systemNotice:
                "⏰ เวลาโหวตสิ้นสุดแล้ว! กรุณาเลือกผู้ต้องสงสัยอย่างน้อย 1 เสียงเพื่อสรุปผล",
              systemNoticeAt: now,
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "reveal_verdict": {
          if (room.status === "verdictChecked" || room.status === "verdict") {
            return { status: 200, payload: { ok: true } };
          }
          if (room.status !== "verdictSealed") {
            return {
              status: 409,
              payload: { error: "ยังไม่ถึงขั้นตอนตรวจผู้ถูกโหวต" },
            };
          }
          const masterOfflineForVerdict = isPlayerOffline(room, secret.masterId, now);
          const canOverrideVerdict = playerId === room.hostId && masterOfflineForVerdict;
          if (playerId !== secret.masterId && !canOverrideVerdict) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Master เท่านั้นที่อนุญาตเปิดเฉลยได้" },
            };
          }
          if (!room.sealedVerdict || !secret.pendingVerdict) {
            return { status: 500, payload: { error: "ไม่พบข้อมูลผลตัดสิน" } };
          }

          // Smart branching:
          // - If citizens caught the Insider -> reveal final verdict directly
          // - If wrong guess OR tie -> pause at "verdictChecked" (missed/Insider won) keeping Insider identity sealed
          if (secret.pendingVerdict.winners === "citizens") {
            const verdict = materializeVerdict(
              room.sealedVerdict,
              secret.pendingVerdict
            );
            tx.update(roomRef, {
              status: "verdict",
              verdict,
              scoreboard: incrementScoreboard(room.scoreboard, verdict.winners),
              ...expiredKickClear,
              updatedAt: now,
            });
            tx.update(secretRef, {
              pendingVerdict: null,
            });
          } else {
            tx.update(roomRef, {
              status: "verdictChecked",
              ...expiredKickClear,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "reveal_insider": {
          if (room.status === "verdict") {
            return { status: 200, payload: { ok: true } };
          }
          if (room.status !== "verdictChecked") {
            return {
              status: 409,
              payload: { error: "ยังไม่ถึงขั้นตอนเฉลย Insider ตัวจริง" },
            };
          }
          const masterOfflineForVerdict = isPlayerOffline(room, secret.masterId, now);
          const canOverrideVerdict = playerId === room.hostId && masterOfflineForVerdict;
          if (playerId !== secret.masterId && !canOverrideVerdict) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Master เท่านั้นที่อนุญาตเปิดเฉลยได้" },
            };
          }
          if (!room.sealedVerdict || !secret.pendingVerdict) {
            return { status: 500, payload: { error: "ไม่พบข้อมูลผลตัดสิน" } };
          }

          const verdict = materializeVerdict(
            room.sealedVerdict,
            secret.pendingVerdict
          );
          tx.update(roomRef, {
            status: "verdict",
            verdict,
            scoreboard: incrementScoreboard(room.scoreboard, verdict.winners),
            ...expiredKickClear,
            updatedAt: now,
          });
          tx.update(secretRef, {
            pendingVerdict: null,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "return_lobby": {
          if (
            (room.status !== "verdict" && room.status !== "timeout") ||
            playerId !== room.hostId
          ) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host เมื่อจบเกมแล้วเท่านั้น" },
            };
          }
          const { mergedPlayers, remainingPending } = mergePendingPlayers(
            room.players,
            room.pendingPlayers
          );
          const reset = buildLobbyResetData(
            mergedPlayers,
            room.hostId,
            now,
            null,
            remainingPending
          );
          tx.update(roomRef, {
            ...reset.roomPatch,
            [`lastSeenByPlayerId.${playerId}`]: now,
            expiresAt: Timestamp.fromMillis(now + ROOM_TTL_MS),
          });
          tx.update(secretRef, {
            ...reset.secretPatch,
            expiresAt: Timestamp.fromMillis(now + ROOM_TTL_MS),
            ...(requestId ? { recentRequestIds: [...recentIds, requestId].slice(-MAX_RECENT_REQUEST_IDS) } : {}),
          });
          return { status: 200, payload: { ok: true } };
        }

        default:
          return { status: 400, payload: { error: `Unknown action: ${action}` } };
      }
    });

    return NextResponse.json(
      { ...result.payload, serverNow: Date.now() },
      { status: result.status }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
