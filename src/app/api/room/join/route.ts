import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { generateId, generateSecretToken } from "@/lib/gameEngine";
import type { PublicRoomState, SecretRoomState } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomCode = String(body?.roomCode ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const playerName = String(body?.playerName ?? "").trim().slice(0, 20);
    const prevPlayerId = body?.playerId ? String(body.playerId) : null;
    const prevToken = body?.playerToken ? String(body.playerToken) : null;

    if (!roomCode) {
      return NextResponse.json({ error: "กรุณาระบุรหัสห้อง" }, { status: 400 });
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
        return { status: 404, payload: { error: `ไม่พบห้อง ${roomCode}` } };
      }

      const room = roomSnap.data() as PublicRoomState;
      const secret = secretSnap.data() as SecretRoomState;

      // Seamless reconnect if matching playerToken exists
      if (
        prevPlayerId &&
        prevToken &&
        secret.playerTokens[prevPlayerId] === prevToken &&
        room.players.some((p) => p.id === prevPlayerId)
      ) {
        return {
          status: 200,
          payload: {
            roomCode,
            playerId: prevPlayerId,
            playerToken: prevToken,
            reconnected: true,
          },
        };
      }

      if (!playerName) {
        return {
          status: 400,
          payload: { error: "กรุณากรอกชื่อเล่นก่อนเข้าห้อง" },
        };
      }

      if (room.status !== "lobby") {
        return {
          status: 409,
          payload: { error: "ห้องนี้เริ่มเกมไปแล้ว รอจบตาก่อนนะครับ" },
        };
      }

      if (room.players.length >= 8) {
        return {
          status: 409,
          payload: { error: "ห้องเต็มแล้ว (รองรับสูงสุด 8 คน)" },
        };
      }

      const duplicateName = room.players.some(
        (p) => p.name.toLowerCase() === playerName.toLowerCase()
      );
      if (duplicateName) {
        return {
          status: 409,
          payload: { error: `ชื่อ "${playerName}" มีคนใช้ในห้องนี้แล้ว` },
        };
      }

      const newId = generateId("p");
      const newToken = generateSecretToken();
      const now = Date.now();

      const updatedPlayers = [
        ...room.players,
        {
          id: newId,
          name: playerName,
          seatIndex: room.players.length,
          joinedAt: now,
          isBot: false,
        },
      ];

      tx.update(roomRef, {
        players: updatedPlayers,
        updatedAt: now,
      });
      tx.update(secretRef, {
        [`playerTokens.${newId}`]: newToken,
      });

      return {
        status: 200,
        payload: { roomCode, playerId: newId, playerToken: newToken },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to join room";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
