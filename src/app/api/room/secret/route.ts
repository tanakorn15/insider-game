import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import type { PublicRoomState, Role, SecretRoomState } from "@/lib/types";

export const preferredRegion = "sin1";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomCode = String(body?.roomCode ?? "").trim().toUpperCase();
    const playerId = String(body?.playerId ?? "");
    const playerToken = String(body?.playerToken ?? "");

    if (!roomCode || !playerId || !playerToken) {
      return NextResponse.json({ error: "Missing credentials" }, { status: 400 });
    }

    const db = getAdminDb();
    const roomRef = db.collection("rooms").doc(roomCode);
    const [roomSnap, secretSnap] = await Promise.all([
      roomRef.get(),
      roomRef.collection("secrets").doc("current").get(),
    ]);

    if (!roomSnap.exists || !secretSnap.exists) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    const room = roomSnap.data() as PublicRoomState;
    const secret = secretSnap.data() as SecretRoomState;

    if (secret.playerTokens[playerId] !== playerToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    if (room.status === "lobby") {
      return NextResponse.json({
        playerId,
        role: "commoner" as Role,
        word: null,
        category: null,
        wordVersion: room.wordVersion ?? 1,
        serverNow: Date.now(),
      });
    }

    let role: Role = "commoner";
    if (playerId === secret.masterId) role = "master";
    else if (playerId === secret.insiderId) role = "insider";

    const isPostGuessPhase =
      room.status === "phase2" ||
      room.status === "vote" ||
      room.status === "verdictSealed" ||
      room.status === "verdictChecked" ||
      room.status === "verdict" ||
      room.status === "timeout";
    const canSeeWord = role === "master" || role === "insider" || isPostGuessPhase;

    return NextResponse.json({
      playerId,
      role,
      word: canSeeWord ? secret.word : null,
      category: canSeeWord ? secret.category : null,
      wordVersion: room.wordVersion ?? 1,
      serverNow: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch secret";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
