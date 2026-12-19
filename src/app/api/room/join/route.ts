import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { generateId, generateSecretToken } from "@/lib/gameEngine";
import { isDuplicatePlayerName, sanitizePlayerName } from "@/lib/roomRules";
import type { PublicRoomState, SecretRoomState } from "@/lib/types";

export const preferredRegion = "sin1";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomCode = String(body?.roomCode ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const playerName = sanitizePlayerName(String(body?.playerName ?? ""));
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
      const pendingPlayers = room.pendingPlayers ?? [];

      // Seamless reconnect if matching playerToken exists in active or pending seats
      if (
        prevPlayerId &&
        prevToken &&
        secret.playerTokens[prevPlayerId] === prevToken &&
        (room.players.some((p) => p.id === prevPlayerId) ||
          pendingPlayers.some((p) => p.id === prevPlayerId))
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

      const totalSeats = room.players.length + pendingPlayers.length;
      if (totalSeats >= 8) {
        return {
          status: 409,
          payload: { error: "ห้องเต็มแล้ว (รองรับสูงสุด 8 คน)" },
        };
      }

      const duplicateName = isDuplicatePlayerName(
        [...room.players, ...pendingPlayers],
        playerName
      );
      if (duplicateName) {
        return {
          status: 409,
          payload: { error: `ชื่อ "${playerName}" มีคนใช้ในห้องนี้แล้ว กรุณาใช้ชื่ออื่น` },
        };
      }

      const newId = generateId("p");
      const newToken = generateSecretToken();
      const now = Date.now();

      const canSitImmediately =
        room.status === "lobby" ||
        room.status === "verdict" ||
        room.status === "timeout";

      if (canSitImmediately) {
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
      }

      // Mid-game: place friend in next-round waitlist instead of rejecting
      const updatedPending = [
        ...pendingPlayers,
        {
          id: newId,
          name: playerName,
          seatIndex: totalSeats,
          joinedAt: now,
          isBot: false,
        },
      ];

      tx.update(roomRef, {
        pendingPlayers: updatedPending,
        systemNotice: `${playerName} เข้ามารอคิวเล่นรอบถัดไปแล้ว`,
        systemNoticeAt: now,
        updatedAt: now,
      });
      tx.update(secretRef, {
        [`playerTokens.${newId}`]: newToken,
      });

      return {
        status: 200,
        payload: {
          roomCode,
          playerId: newId,
          playerToken: newToken,
          queued: true,
        },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to join room";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
