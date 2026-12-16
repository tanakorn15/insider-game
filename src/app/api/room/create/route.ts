import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import {
  PHASE1_DURATION_SEC,
  PHASE2_DEFAULT_SEC,
  VOTE_DEFAULT_SEC,
  generateId,
  generateRoomCode,
  generateSecretToken,
} from "@/lib/gameEngine";
import { sanitizePlayerName } from "@/lib/roomRules";
import type { DeckId, PublicRoomState, SecretRoomState } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const playerName = sanitizePlayerName(String(body?.playerName ?? ""));
    const deck = (body?.deck ?? "all") as DeckId;

    if (!playerName) {
      return NextResponse.json(
        { error: "กรุณากรอกชื่อเล่นก่อนสร้างห้อง" },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    let roomCode = generateRoomCode(4);
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await db.collection("rooms").doc(roomCode).get();
      if (!existing.exists) break;
      roomCode = generateRoomCode(4);
    }

    const playerId = generateId("p");
    const playerToken = generateSecretToken();
    const now = Date.now();

    const publicRoom: PublicRoomState = {
      code: roomCode,
      status: "lobby",
      hostId: playerId,
      deck,
      caseNumber: 1,
      masterRotationIndex: 0,
      masterMode: "rotate",
      players: [
        {
          id: playerId,
          name: playerName,
          seatIndex: 0,
          joinedAt: now,
          isBot: false,
        },
      ],
      pendingPlayers: [],
      masterId: null,
      guesserId: null,
      pingedPlayerId: null,
      pingExpiresAt: 0,
      phase1DurationSec: PHASE1_DURATION_SEC,
      phase1PausedAt: null,
      phase1PausedRemainingSec: null,
      phase2Mode: "fixed",
      phase2ConfigSec: PHASE2_DEFAULT_SEC,
      phase2BaseDurationSec: 0,
      phase2ExtendCount: 0,
      phaseStartedAt: 0,
      phase2DurationSec: 0,
      phase2PausedAt: null,
      phase2PausedRemainingSec: null,
      voteDurationSec: VOTE_DEFAULT_SEC,
      voteSubmittedIds: [],
      voteCounts: null,
      voteTimedOut: false,
      wordVersion: 1,
      roleReadyIds: [],
      readyToVoteIds: [],
      skipUsed: false,
      signals: [],
      lastSignal: null,
      sealedVerdict: null,
      verdict: null,
      scoreboard: { citizens: 0, insider: 0, timeout: 0 },
      usedWords: [],
      kickVote: null,
      systemNotice: null,
      systemNoticeAt: 0,
      updatedAt: now,
    };

    const secretRoom: SecretRoomState = {
      word: "",
      category: "",
      masterId: "",
      insiderId: "",
      playerTokens: { [playerId]: playerToken },
      votes: {},
      pendingVerdict: null,
    };

    const batch = db.batch();
    const roomRef = db.collection("rooms").doc(roomCode);
    batch.set(roomRef, publicRoom);
    batch.set(roomRef.collection("secrets").doc("current"), secretRoom);
    await batch.commit();

    return NextResponse.json({ roomCode, playerId, playerToken });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create room";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
