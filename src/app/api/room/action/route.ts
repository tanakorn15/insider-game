import { NextResponse } from "next/server";
import { pickRandomWord } from "@/data/words";
import { getAdminDb } from "@/lib/firebaseAdmin";
import {
  PHASE1_DURATION_SEC,
  assignRoles,
  buildBotVotesA,
  buildBotVotesB,
  buildRolesMap,
  computePhaseRemaining,
  finalizeAccusation,
  formatMMSS,
  pickNextBotName,
  resolveVoteA,
  resolveVoteB,
} from "@/lib/gameEngine";
import {
  KICK_VOTE_DURATION_MS,
  getEligibleKickVoterIds,
  getKickMajorityCount,
} from "@/lib/roomRules";
import type {
  AnswerType,
  DeckId,
  MasterMode,
  PublicPlayer,
  PublicRoomState,
  SecretRoomState,
} from "@/lib/types";

function buildRoundStartData(
  room: PublicRoomState,
  players: PublicPlayer[],
  hostId: string,
  now: number,
  notice: string | null = null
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
  const picked = pickRandomWord(room.deck, room.usedWords);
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
      caseNumber: nextCase,
      masterRotationIndex: nextRotation,
      masterId,
      guesserId: null,
      pingedPlayerId: null,
      pingExpiresAt: 0,
      phase1DurationSec: roundDuration,
      phaseStartedAt: 0,
      phase2DurationSec: 0,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      roleReadyIds: initialBotReadyIds,
      readyToVoteIds: [],
      skipUsed: false,
      signals: [],
      lastSignal: null,
      voteASubmittedIds: [],
      voteAResult: null,
      voteBSubmittedIds: [],
      voteBCounts: null,
      tieCandidates: null,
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
      votesA: {},
      votesB: {},
    },
  };
}

function buildLobbyResetData(
  players: PublicPlayer[],
  hostId: string,
  now: number,
  notice: string | null = null
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  return {
    roomPatch: {
      status: "lobby",
      hostId,
      players,
      masterId: null,
      guesserId: null,
      pingedPlayerId: null,
      pingExpiresAt: 0,
      phaseStartedAt: 0,
      phase2DurationSec: 0,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      roleReadyIds: [],
      readyToVoteIds: [],
      skipUsed: false,
      signals: [],
      lastSignal: null,
      voteASubmittedIds: [],
      voteAResult: null,
      voteBSubmittedIds: [],
      voteBCounts: null,
      tieCandidates: null,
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
      votesA: {},
      votesB: {},
    },
  };
}

function enterVoteAState(
  room: PublicRoomState,
  secret: SecretRoomState,
  now: number
): {
  roomPatch: Partial<PublicRoomState>;
  secretPatch: Partial<SecretRoomState>;
} {
  const botVotesA = buildBotVotesA(room, secret.insiderId);
  const botSubmittedIds = Object.keys(botVotesA);

  if (botSubmittedIds.length >= room.players.length && room.players.length > 0) {
    const patch = resolveVoteA(room, { ...secret, votesA: botVotesA });
    if (patch.status === "voteB") {
      const enterB = enterVoteBState(room, secret, now);
      return {
        roomPatch: {
          ...patch,
          ...enterB.roomPatch,
          phase2PausedAt: null,
          phase2PausedRemainingSec: null,
          voteASubmittedIds: botSubmittedIds,
          updatedAt: now,
        },
        secretPatch: {
          votesA: botVotesA,
          votesB: enterB.secretVotesB,
        },
      };
    }
    return {
      roomPatch: {
        ...patch,
        phase2PausedAt: null,
        phase2PausedRemainingSec: null,
        voteASubmittedIds: botSubmittedIds,
        updatedAt: now,
      },
      secretPatch: {
        votesA: botVotesA,
        votesB: {},
      },
    };
  }

  return {
    roomPatch: {
      status: "voteA",
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      voteASubmittedIds: botSubmittedIds,
      voteAResult: null,
      voteBSubmittedIds: [],
      voteBCounts: null,
      tieCandidates: null,
      updatedAt: now,
    },
    secretPatch: {
      votesA: botVotesA,
      votesB: {},
    },
  };
}

function enterVoteBState(
  room: PublicRoomState,
  secret: SecretRoomState,
  now: number
): {
  roomPatch: Partial<PublicRoomState>;
  secretVotesB: Record<string, string>;
} {
  const botVotesB = buildBotVotesB(room, secret.masterId, secret.insiderId);
  const botSubmittedIds = Object.keys(botVotesB);

  if (botSubmittedIds.length >= room.players.length && room.players.length > 0) {
    const patch = resolveVoteB(room, { ...secret, votesB: botVotesB });
    return {
      roomPatch: {
        ...patch,
        voteBSubmittedIds: botSubmittedIds,
        updatedAt: now,
      },
      secretVotesB: botVotesB,
    };
  }

  return {
    roomPatch: {
      status: "voteB",
      voteBSubmittedIds: botSubmittedIds,
      voteBCounts: null,
      tieCandidates: null,
      updatedAt: now,
    },
    secretVotesB: botVotesB,
  };
}

function advanceVoteAIfReady(
  room: PublicRoomState,
  secret: SecretRoomState,
  votesA: Record<string, boolean>,
  submittedIds: string[],
  now: number
): {
  roomPatch: Partial<PublicRoomState>;
  secretVotesB?: Record<string, string>;
} {
  if (submittedIds.length < room.players.length) {
    return {
      roomPatch: {
        voteASubmittedIds: submittedIds,
        updatedAt: now,
      },
    };
  }

  const patch = resolveVoteA(room, { ...secret, votesA });
  if (patch.status === "voteB") {
    const enterB = enterVoteBState(room, secret, now);
    return {
      roomPatch: {
        ...patch,
        ...enterB.roomPatch,
        voteASubmittedIds: submittedIds,
        updatedAt: now,
      },
      secretVotesB: enterB.secretVotesB,
    };
  }

  return {
    roomPatch: {
      ...patch,
      voteASubmittedIds: submittedIds,
      updatedAt: now,
    },
  };
}

function advanceVoteBIfReady(
  room: PublicRoomState,
  secret: SecretRoomState,
  votesB: Record<string, string>,
  submittedIds: string[],
  now: number
): Partial<PublicRoomState> {
  if (submittedIds.length < room.players.length) {
    return {
      voteBSubmittedIds: submittedIds,
      updatedAt: now,
    };
  }

  const patch = resolveVoteB(room, { ...secret, votesB });
  return {
    ...patch,
    voteBSubmittedIds: submittedIds,
    updatedAt: now,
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

  const nextTokens: Record<string, string> = {};
  for (const [id, token] of Object.entries(secret.playerTokens)) {
    if (!removeSet.has(id)) {
      nextTokens[id] = token;
    }
  }

  const remainingHumans = remainingPlayers.filter((p) => !p.isBot);
  const nextHostId = removeSet.has(room.hostId)
    ? remainingHumans[0]?.id ?? remainingPlayers[0]?.id ?? ""
    : room.hostId;

  const isActiveMatch =
    room.status === "roleReveal" ||
    room.status === "phase1" ||
    room.status === "phase2" ||
    room.status === "voteA" ||
    room.status === "voteB";

  if (remainingHumans.length === 0 || (isActiveMatch && remainingPlayers.length < 4)) {
    const resetNotice =
      isActiveMatch && remainingPlayers.length < 4
        ? `${baseNotice} — ผู้เล่นเหลือต่ำกว่า 4 คน กลับสู่ Lobby`
        : baseNotice;
    const reset = buildLobbyResetData(
      remainingPlayers,
      nextHostId,
      now,
      resetNotice
    );
    return {
      roomPatch: reset.roomPatch,
      secretPatch: {
        ...reset.secretPatch,
        playerTokens: nextTokens,
      },
    };
  }

  const kickedImportantRole =
    isActiveMatch &&
    (removeSet.has(secret.masterId) ||
      removeSet.has(secret.insiderId) ||
      (room.guesserId !== null && removeSet.has(room.guesserId)));

  if (kickedImportantRole) {
    const nextCase = room.caseNumber + 1;
    const restarted = buildRoundStartData(
      room,
      remainingPlayers,
      nextHostId,
      now,
      `${baseNotice} (ถือบทบาทสำคัญ) — เริ่มเกมรอบใหม่ #${String(nextCase).padStart(3, "0")}!`
    );
    return {
      roomPatch: restarted.roomPatch,
      secretPatch: {
        ...restarted.secretPatch,
        playerTokens: nextTokens,
      },
    };
  }

  // Non-critical player removed or non-active phase
  const cleanedVotesA: Record<string, boolean> = {};
  for (const [id, v] of Object.entries(secret.votesA)) {
    if (!removeSet.has(id)) cleanedVotesA[id] = v;
  }

  const cleanedVotesB: Record<string, string> = {};
  for (const [id, targetId] of Object.entries(secret.votesB)) {
    if (!removeSet.has(id) && !removeSet.has(targetId)) {
      cleanedVotesB[id] = targetId;
    }
  }

  const nextRoleReadyIds = (room.roleReadyIds ?? []).filter(
    (id) => !removeSet.has(id)
  );
  const nextReadyToVoteIds = (room.readyToVoteIds ?? []).filter(
    (id) => !removeSet.has(id)
  );
  const nextVoteASubmittedIds = room.voteASubmittedIds.filter(
    (id) => !removeSet.has(id)
  );
  const nextVoteBSubmittedIds = room.voteBSubmittedIds.filter(
    (id) => !removeSet.has(id) && cleanedVotesB[id] !== undefined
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
    voteASubmittedIds: nextVoteASubmittedIds,
    voteBSubmittedIds: nextVoteBSubmittedIds,
  };
  const workingSecret: SecretRoomState = {
    ...secret,
    playerTokens: nextTokens,
    votesA: cleanedVotesA,
    votesB: cleanedVotesB,
  };

  let extraRoomPatch: Partial<PublicRoomState> = {};
  let extraVotesB: Record<string, string> | undefined;

  if (room.status === "roleReveal") {
    if (nextRoleReadyIds.length >= remainingPlayers.length) {
      extraRoomPatch = {
        status: "phase1",
        phaseStartedAt: now,
      };
    }
  } else if (room.status === "voteA") {
    const res = advanceVoteAIfReady(
      workingRoom,
      workingSecret,
      cleanedVotesA,
      nextVoteASubmittedIds,
      now
    );
    extraRoomPatch = res.roomPatch;
    extraVotesB = res.secretVotesB;
  } else if (room.status === "voteB") {
    if (room.tieCandidates) {
      const nextTie = room.tieCandidates.filter((id) => !removeSet.has(id));
      if (nextTie.length === 1) {
        extraRoomPatch = finalizeAccusation(
          workingRoom,
          workingSecret,
          nextTie[0],
          room.voteBCounts ?? {}
        );
      } else if (nextTie.length === 0) {
        extraRoomPatch = resolveVoteB(workingRoom, workingSecret);
      } else {
        extraRoomPatch = { tieCandidates: nextTie };
      }
    } else {
      extraRoomPatch = advanceVoteBIfReady(
        workingRoom,
        workingSecret,
        cleanedVotesB,
        nextVoteBSubmittedIds,
        now
      );
    }
  }

  return {
    roomPatch: {
      players: remainingPlayers,
      hostId: nextHostId,
      roleReadyIds: nextRoleReadyIds,
      readyToVoteIds: nextReadyToVoteIds,
      voteASubmittedIds: nextVoteASubmittedIds,
      voteBSubmittedIds: nextVoteBSubmittedIds,
      ...pingReset,
      ...extraRoomPatch,
      kickVote: null,
      systemNotice: baseNotice,
      systemNoticeAt: now,
      updatedAt: now,
    },
    secretPatch: {
      playerTokens: nextTokens,
      votesA: cleanedVotesA,
      votesB: extraVotesB ?? cleanedVotesB,
    },
  };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomCode = String(body?.roomCode ?? "").trim().toUpperCase();
    const playerId = String(body?.playerId ?? "");
    const playerToken = String(body?.playerToken ?? "");
    const action = String(body?.action ?? "");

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
      const expiredKickClear =
        room.kickVote && now >= room.kickVote.expiresAt
          ? { kickVote: null }
          : {};

      switch (action) {
        case "add_bot": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Host ใน Lobby เท่านั้นที่เพิ่มบอทได้" },
            };
          }
          if (room.players.length >= 8) {
            return {
              status: 409,
              payload: { error: "โต๊ะเต็มแล้ว (สูงสุด 8 ที่นั่ง)" },
            };
          }
          const botName = pickNextBotName(room.players);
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

        case "start_kick_vote": {
          const sender = room.players.find((p) => p.id === playerId);
          if (!sender || sender.isBot) {
            return { status: 403, payload: { error: "ไม่สามารถโหวตเตะได้" } };
          }
          const targetId = String(body?.targetId ?? "");
          if (!targetId || targetId === playerId) {
            return {
              status: 400,
              payload: { error: "ไม่สามารถเสนอโหวตเตะตัวเองได้" },
            };
          }
          const target = room.players.find((p) => p.id === targetId);
          if (!target) {
            return { status: 404, payload: { error: "ไม่พบผู้เล่นในห้อง" } };
          }
          if (room.kickVote && now < room.kickVote.expiresAt) {
            return {
              status: 409,
              payload: {
                error: `กำลังโหวตเตะ ${room.kickVote.targetName} อยู่`,
              },
            };
          }

          const eligibleVoterIds = getEligibleKickVoterIds(
            room.players,
            targetId
          );
          const majorityNeeded = getKickMajorityCount(eligibleVoterIds.length);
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
          if (room.status !== "lobby") {
            return {
              status: 409,
              payload: { error: "ออกจากห้องได้เฉพาะตอนอยู่ใน Lobby เท่านั้น" },
            };
          }
          const sender = room.players.find((p) => p.id === playerId);
          if (!sender) {
            return { status: 200, payload: { ok: true } };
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
          const deck = body?.deck as DeckId;
          if (!["all", "everyday", "thai", "places", "black"].includes(deck)) {
            return { status: 400, payload: { error: "หมวดหมู่ไม่ถูกต้อง" } };
          }
          tx.update(roomRef, {
            deck,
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
            if (dur !== 180 && dur !== 300) {
              return { status: 400, payload: { error: "เวลาไม่ถูกต้อง" } };
            }
            patch.phase1DurationSec = dur;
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
            (room.status === "lobby" && playerId === room.hostId) ||
            room.status === "verdict" ||
            room.status === "timeout";
          if (!canStart) {
            return {
              status: 409,
              payload: { error: "ไม่สามารถเริ่มรอบใหม่ในตอนนี้ได้" },
            };
          }
          if (room.players.length < 4) {
            return {
              status: 400,
              payload: { error: "ต้องมีผู้เล่นอย่างน้อย 4 คนจึงจะเริ่มเกมได้" },
            };
          }

          const started = buildRoundStartData(
            room,
            room.players,
            room.hostId,
            now
          );
          tx.update(roomRef, started.roomPatch);
          tx.update(secretRef, started.secretPatch);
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
          if (room.status !== "phase1" || playerId !== secret.masterId) {
            return { status: 403, payload: { error: "เฉพาะ Master เท่านั้น" } };
          }
          if (room.skipUsed || room.signals.length > 0) {
            return {
              status: 409,
              payload: { error: "ข้ามคำได้ 1 ครั้งก่อนเริ่มตอบคำถามเท่านั้น" },
            };
          }
          const picked = pickRandomWord(room.deck, room.usedWords);
          const nextUsed = [...room.usedWords, picked.word].slice(-80);

          tx.update(roomRef, {
            skipUsed: true,
            phaseStartedAt: now,
            usedWords: nextUsed,
            ...expiredKickClear,
            updatedAt: now,
          });
          tx.update(secretRef, {
            word: picked.word,
            category: picked.category,
          });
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
          if (rem <= 0) {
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
            ...expiredKickClear,
            updatedAt: now,
          });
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

          const elapsedSec = Math.max(
            10,
            Math.min(
              room.phase1DurationSec,
              Math.round((now - room.phaseStartedAt) / 1000)
            )
          );
          const rem = computePhaseRemaining(room, now);
          const entry = {
            num: room.signals.length + 1,
            answer: "yes" as AnswerType,
            timeStr: formatMMSS(rem),
          };

          tx.update(roomRef, {
            status: "phase2",
            guesserId,
            phase2DurationSec: elapsedSec,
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
            return { status: 409, payload: { error: "ไม่อยู่ในช่วง Phase II" } };
          }
          if (playerId !== secret.masterId && playerId !== room.hostId) {
            return {
              status: 403,
              payload: { error: "เฉพาะ Master หรือ Host เท่านั้น" },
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

        case "toggle_ready_vote": {
          if (room.status !== "phase2") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วง Phase II" } };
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
            ...expiredKickClear,
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "start_vote": {
          if (room.status !== "phase2") {
            return { status: 200, payload: { ok: true } };
          }
          const rem =
            room.phase2PausedAt != null && room.phase2PausedRemainingSec != null
              ? room.phase2PausedRemainingSec
              : computePhaseRemaining(room, now);
          const isLeader =
            playerId === secret.masterId || playerId === room.hostId;
          if (rem > 0 && !isLeader) {
            return {
              status: 403,
              payload: { error: "รอเวลาหมด หรือให้ Master กดข้ามไปโหวต" },
            };
          }
          const enterA = enterVoteAState(room, secret, now);
          tx.update(roomRef, {
            ...enterA.roomPatch,
            ...expiredKickClear,
          });
          tx.update(secretRef, enterA.secretPatch);
          return { status: 200, payload: { ok: true } };
        }

        case "vote_a": {
          if (room.status !== "voteA") {
            return {
              status: 409,
              payload: { error: "ไม่อยู่ในช่วงโหวตขั้นที่ 1" },
            };
          }
          if (room.voteASubmittedIds.includes(playerId)) {
            return { status: 200, payload: { ok: true } };
          }
          const suspect = Boolean(body?.suspect);
          const nextVotesA = { ...secret.votesA, [playerId]: suspect };
          const nextSubmitted = [...room.voteASubmittedIds, playerId];

          const res = advanceVoteAIfReady(
            room,
            secret,
            nextVotesA,
            nextSubmitted,
            now
          );

          tx.update(roomRef, {
            ...res.roomPatch,
            ...expiredKickClear,
          });
          tx.update(secretRef, {
            [`votesA.${playerId}`]: suspect,
            ...(res.secretVotesB ? { votesB: res.secretVotesB } : {}),
          });
          return { status: 200, payload: { ok: true } };
        }

        case "vote_b": {
          if (room.status !== "voteB" || room.tieCandidates) {
            return {
              status: 409,
              payload: { error: "ไม่อยู่ในช่วงโหวตขั้นที่ 2" },
            };
          }
          if (room.voteBSubmittedIds.includes(playerId)) {
            return { status: 200, payload: { ok: true } };
          }
          const targetId = String(body?.targetId ?? "");
          const validTarget = room.players.some(
            (p) =>
              p.id === targetId &&
              p.id !== secret.masterId &&
              p.id !== room.guesserId
          );
          if (!validTarget) {
            return { status: 400, payload: { error: "เป้าหมายโหวตไม่ถูกต้อง" } };
          }

          const nextVotesB = { ...secret.votesB, [playerId]: targetId };
          const nextSubmitted = [...room.voteBSubmittedIds, playerId];
          const patch = advanceVoteBIfReady(
            room,
            secret,
            nextVotesB,
            nextSubmitted,
            now
          );

          tx.update(roomRef, {
            ...patch,
            ...expiredKickClear,
          });
          tx.update(secretRef, {
            [`votesB.${playerId}`]: targetId,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "tie_break": {
          if (
            room.status !== "voteB" ||
            !room.tieCandidates ||
            playerId !== room.guesserId
          ) {
            return {
              status: 403,
              payload: {
                error: "เฉพาะผู้ทายคำถูกเท่านั้นที่ตัดสินคะแนนเสมอได้",
              },
            };
          }
          const targetId = String(body?.targetId ?? "");
          if (!room.tieCandidates.includes(targetId)) {
            return {
              status: 400,
              payload: { error: "รายชื่อไม่ตรงกับผู้คะแนนเท่ากัน" },
            };
          }
          const patch = finalizeAccusation(
            room,
            secret,
            targetId,
            room.voteBCounts ?? {}
          );
          tx.update(roomRef, {
            ...patch,
            ...expiredKickClear,
            updatedAt: now,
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
          const reset = buildLobbyResetData(room.players, room.hostId, now, null);
          tx.update(roomRef, reset.roomPatch);
          tx.update(secretRef, reset.secretPatch);
          return { status: 200, payload: { ok: true } };
        }

        default:
          return { status: 400, payload: { error: `Unknown action: ${action}` } };
      }
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
