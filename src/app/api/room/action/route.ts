import { NextResponse } from "next/server";
import { pickRandomWord } from "@/data/words";
import { getAdminDb } from "@/lib/firebaseAdmin";
import {
  PHASE1_DURATION_SEC,
  assignRoles,
  buildRolesMap,
  computePhaseRemaining,
  finalizeAccusation,
  formatMMSS,
  resolveVoteA,
  resolveVoteB,
} from "@/lib/gameEngine";
import type {
  AnswerType,
  DeckId,
  MasterMode,
  PublicRoomState,
  SecretRoomState,
} from "@/lib/types";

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

      switch (action) {
        case "set_deck": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return { status: 403, payload: { error: "เฉพาะ Host ใน Lobby เท่านั้น" } };
          }
          const deck = body?.deck as DeckId;
          if (!["all", "everyday", "thai", "places", "black"].includes(deck)) {
            return { status: 400, payload: { error: "หมวดหมู่ไม่ถูกต้อง" } };
          }
          tx.update(roomRef, { deck, updatedAt: now });
          return { status: 200, payload: { ok: true } };
        }

        case "set_settings": {
          if (room.status !== "lobby" || playerId !== room.hostId) {
            return { status: 403, payload: { error: "เฉพาะ Host ใน Lobby เท่านั้น" } };
          }
          const patch: Partial<PublicRoomState> = { updatedAt: now };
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
              return { status: 400, payload: { error: "โหมด Master ไม่ถูกต้อง" } };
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
            return { status: 409, payload: { error: "ไม่สามารถเริ่มรอบใหม่ในตอนนี้ได้" } };
          }
          if (room.players.length < 4) {
            return {
              status: 400,
              payload: { error: "ต้องมีผู้เล่นอย่างน้อย 4 คนจึงจะเริ่มเกมได้" },
            };
          }

          const nextRotation =
            room.status === "lobby" ? 0 : room.masterRotationIndex + 1;
          const masterMode = room.masterMode ?? "rotate";
          const { masterId, insiderId } = assignRoles(
            room.players,
            nextRotation,
            masterMode
          );
          const picked = pickRandomWord(room.deck, room.usedWords);
          const nextUsed = [...room.usedWords, picked.word].slice(-80);
          const nextCase =
            room.status === "lobby" ? room.caseNumber : room.caseNumber + 1;
          const roundDuration = room.phase1DurationSec || PHASE1_DURATION_SEC;

          tx.update(roomRef, {
            status: "phase1",
            caseNumber: nextCase,
            masterRotationIndex: nextRotation,
            masterId,
            guesserId: null,
            pingedPlayerId: null,
            pingExpiresAt: 0,
            phase1DurationSec: roundDuration,
            phaseStartedAt: now,
            phase2DurationSec: 0,
            phase2PausedAt: null,
            phase2PausedRemainingSec: null,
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
            updatedAt: now,
          });

          tx.update(secretRef, {
            word: picked.word,
            category: picked.category,
            masterId,
            insiderId,
            votesA: {},
            votesB: {},
          });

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
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "ping_hand": {
          if (room.status !== "phase1" && room.status !== "phase2") {
            return { status: 409, payload: { error: "Not in active discussion" } };
          }
          tx.update(roomRef, {
            pingedPlayerId: playerId,
            pingExpiresAt: now + 3400,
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
            updatedAt: now,
          });
          return { status: 200, payload: { ok: true } };
        }

        case "toggle_phase2_pause": {
          if (room.status !== "phase2") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วง Phase II" } };
          }
          if (playerId !== secret.masterId && playerId !== room.hostId) {
            return { status: 403, payload: { error: "เฉพาะ Master หรือ Host เท่านั้น" } };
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
              updatedAt: now,
            });
          } else {
            const rem = computePhaseRemaining(room, now);
            tx.update(roomRef, {
              phase2PausedAt: now,
              phase2PausedRemainingSec: rem,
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
          tx.update(roomRef, {
            status: "voteA",
            phase2PausedAt: null,
            phase2PausedRemainingSec: null,
            voteASubmittedIds: [],
            voteAResult: null,
            voteBSubmittedIds: [],
            voteBCounts: null,
            tieCandidates: null,
            updatedAt: now,
          });
          tx.update(secretRef, {
            votesA: {},
            votesB: {},
          });
          return { status: 200, payload: { ok: true } };
        }

        case "vote_a": {
          if (room.status !== "voteA") {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วงโหวตขั้นที่ 1" } };
          }
          if (room.voteASubmittedIds.includes(playerId)) {
            return { status: 200, payload: { ok: true } };
          }
          const suspect = Boolean(body?.suspect);
          const nextVotesA = { ...secret.votesA, [playerId]: suspect };
          const nextSubmitted = [...room.voteASubmittedIds, playerId];

          tx.update(secretRef, {
            [`votesA.${playerId}`]: suspect,
          });

          if (nextSubmitted.length >= room.players.length) {
            const patch = resolveVoteA(room, { ...secret, votesA: nextVotesA });
            tx.update(roomRef, {
              ...patch,
              voteASubmittedIds: nextSubmitted,
              updatedAt: now,
            });
          } else {
            tx.update(roomRef, {
              voteASubmittedIds: nextSubmitted,
              updatedAt: now,
            });
          }
          return { status: 200, payload: { ok: true } };
        }

        case "vote_b": {
          if (room.status !== "voteB" || room.tieCandidates) {
            return { status: 409, payload: { error: "ไม่อยู่ในช่วงโหวตขั้นที่ 2" } };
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

          tx.update(secretRef, {
            [`votesB.${playerId}`]: targetId,
          });

          if (nextSubmitted.length >= room.players.length) {
            const patch = resolveVoteB(room, { ...secret, votesB: nextVotesB });
            tx.update(roomRef, {
              ...patch,
              voteBSubmittedIds: nextSubmitted,
              updatedAt: now,
            });
          } else {
            tx.update(roomRef, {
              voteBSubmittedIds: nextSubmitted,
              updatedAt: now,
            });
          }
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
              payload: { error: "เฉพาะผู้ทายคำถูกเท่านั้นที่ตัดสินคะแนนเสมอได้" },
            };
          }
          const targetId = String(body?.targetId ?? "");
          if (!room.tieCandidates.includes(targetId)) {
            return { status: 400, payload: { error: "รายชื่อไม่ตรงกับผู้คะแนนเท่ากัน" } };
          }
          const patch = finalizeAccusation(
            room,
            secret,
            targetId,
            room.voteBCounts ?? {}
          );
          tx.update(roomRef, {
            ...patch,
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
          tx.update(roomRef, {
            status: "lobby",
            masterId: null,
            guesserId: null,
            pingedPlayerId: null,
            pingExpiresAt: 0,
            phaseStartedAt: 0,
            phase2DurationSec: 0,
            phase2PausedAt: null,
            phase2PausedRemainingSec: null,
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
            updatedAt: now,
          });
          tx.update(secretRef, {
            word: "",
            category: "",
            masterId: "",
            insiderId: "",
            votesA: {},
            votesB: {},
          });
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
