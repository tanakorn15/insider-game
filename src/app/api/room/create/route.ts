import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { deriveLegacyDeckId, normalizeDecks } from "@/data/words";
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

export const preferredRegion = "sin1";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const playerName = sanitizePlayerName(String(body?.playerName ?? ""));
    const rawDeck = (body?.deck ?? "all") as DeckId;
    const decks = normalizeDecks(rawDeck, body?.decks);
    const deck = deriveLegacyDeckId(decks);

    if (!playerName) {
      return NextResponse.json(
        { error: "กรุณากรอกชื่อเล่นก่อนสร้างห้อง" },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const now = Date.now();
    const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
    let roomCode = generateRoomCode(4);
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await db.collection("rooms").doc(roomCode).get();
      if (!existing.exists) break;
      const data = existing.data() as PublicRoomState | undefined;
      const exp = data?.expiresAt as { toMillis?: () => number } | undefined;
      const isExpired =
        (exp && typeof exp.toMillis === "function" && exp.toMillis() <= now) ||
        (typeof data?.updatedAt === "number" && data.updatedAt <= now - ROOM_TTL_MS);
      if (isExpired) break;
      roomCode = generateRoomCode(4);
    }

    const playerId = generateId("p");
    const playerToken = generateSecretToken();
    const expiresAt = Timestamp.fromMillis(now + ROOM_TTL_MS);

    const publicRoom: PublicRoomState = {
      code: roomCode,
      status: "lobby",
      hostId: playerId,
      deck,
      decks,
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
      lastSeenByPlayerId: { [playerId]: now },
      systemNotice: null,
      systemNoticeAt: 0,
      expiresAt,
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
      recentRequestIds: [],
      expiresAt,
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
