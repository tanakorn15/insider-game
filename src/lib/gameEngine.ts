import crypto from "node:crypto";
import type {
  MasterMode,
  PublicPlayer,
  PublicRoomState,
  Role,
  SecretRoomState,
  VerdictVoteEntry,
} from "@/lib/types";

export const PHASE1_DURATION_SEC = 300;
const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const BOT_PERSONAS = [
  "บอท โมจิ",
  "บอท คิริน",
  "บอท ลูน่า",
  "บอท อัตลาส",
  "บอท เนโกะ",
  "บอท ไคโตะ",
  "บอท มิร่า",
  "บอท เซน",
];

export function pickNextBotName(players: PublicPlayer[]): string {
  const existing = new Set(players.map((p) => p.name.toLowerCase()));
  for (const name of BOT_PERSONAS) {
    if (!existing.has(name.toLowerCase())) return name;
  }
  for (let i = 1; i <= 20; i++) {
    const candidate = `บอท #${i}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `บอท ${crypto.randomInt(100, 999)}`;
}

export function generateRoomCode(length = 4): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += ROOM_CHARS[crypto.randomInt(0, ROOM_CHARS.length)];
  }
  return code;
}

export function generateId(prefix = "p"): string {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

export function generateSecretToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function assignRoles(
  players: PublicPlayer[],
  masterRotationIndex: number,
  masterMode: MasterMode = "rotate"
): { masterId: string; insiderId: string } {
  const humanPlayers = players.filter((p) => !p.isBot);
  const masterPool = humanPlayers.length > 0 ? humanPlayers : players;
  const poolCount = masterPool.length;
  const masterIdx =
    masterMode === "random"
      ? crypto.randomInt(0, poolCount)
      : ((masterRotationIndex % poolCount) + poolCount) % poolCount;
  const masterId = masterPool[masterIdx].id;

  const others = players.filter((p) => p.id !== masterId);
  const insider = others[crypto.randomInt(0, others.length)];
  return { masterId, insiderId: insider.id };
}

export function buildBotVotesA(
  room: PublicRoomState,
  insiderId: string
): Record<string, boolean> {
  const votes: Record<string, boolean> = {};
  const fastGuess = room.phase2DurationSec > 0 && room.phase2DurationSec <= 60;

  for (const p of room.players) {
    if (!p.isBot) continue;
    if (p.id === room.guesserId) {
      votes[p.id] = false;
      continue;
    }
    if (p.id === insiderId) {
      votes[p.id] = crypto.randomInt(0, 100) < 60;
    } else {
      const suspectChance = fastGuess ? 45 : 28;
      votes[p.id] = crypto.randomInt(0, 100) < suspectChance;
    }
  }
  return votes;
}

export function buildBotVotesB(
  room: PublicRoomState,
  masterId: string,
  insiderId: string
): Record<string, string> {
  const eligibleTargets = room.players.filter(
    (p) => p.id !== masterId && p.id !== room.guesserId
  );
  if (eligibleTargets.length === 0) return {};

  const votes: Record<string, string> = {};
  const insiderEligible = eligibleTargets.some((t) => t.id === insiderId);

  for (const p of room.players) {
    if (!p.isBot) continue;
    const otherTargets = eligibleTargets.filter((t) => t.id !== p.id);
    const pool = otherTargets.length > 0 ? otherTargets : eligibleTargets;

    if (p.id === insiderId) {
      const chosen = pool[crypto.randomInt(0, pool.length)];
      votes[p.id] = chosen.id;
    } else if (insiderEligible && crypto.randomInt(0, 100) < 42) {
      votes[p.id] = insiderId;
    } else {
      const chosen = pool[crypto.randomInt(0, pool.length)];
      votes[p.id] = chosen.id;
    }
  }
  return votes;
}

export function buildRolesMap(
  players: PublicPlayer[],
  masterId: string,
  insiderId: string
): Record<string, Role> {
  const map: Record<string, Role> = {};
  for (const p of players) {
    if (p.id === masterId) map[p.id] = "master";
    else if (p.id === insiderId) map[p.id] = "insider";
    else map[p.id] = "commoner";
  }
  return map;
}

export function computePhaseRemaining(room: PublicRoomState, nowMs: number): number {
  const elapsedSec = Math.max(0, (nowMs - room.phaseStartedAt) / 1000);
  if (room.status === "phase1") {
    return Math.max(0, room.phase1DurationSec - elapsedSec);
  }
  if (room.status === "phase2") {
    return Math.max(0, room.phase2DurationSec - elapsedSec);
  }
  return 0;
}

export function resolveVoteA(
  room: PublicRoomState,
  secret: SecretRoomState
): Partial<PublicRoomState> {
  const values = Object.values(secret.votesA);
  const yesCount = values.filter(Boolean).length;
  const noCount = values.length - yesCount;
  const majorityYes = yesCount > values.length / 2;

  const guesser = room.players.find((p) => p.id === room.guesserId);
  const insider = room.players.find((p) => p.id === secret.insiderId);

  if (majorityYes && guesser) {
    const caught = guesser.id === secret.insiderId;
    const voteBreakdown: VerdictVoteEntry[] = room.players.map((p) => {
      const suspect = Boolean(secret.votesA[p.id]);
      return {
        voterName: p.name,
        targetName: suspect ? guesser.name : "ปล่อยผ่าน",
        hit: suspect && caught,
      };
    });

    return {
      status: "verdict",
      voteAResult: { yesCount, noCount, majorityYes: true },
      verdict: {
        winners: caught ? "citizens" : "insider",
        title: caught ? "จับตัว INSIDER ได้สำเร็จ!" : "จับผิดตัว! INSIDER ชนะ",
        detail: caught
          ? `เสียงส่วนใหญ่โหวตสงสัย ${guesser.name} (ผู้ทายคำถูก) และเป็น Insider ตัวจริง!`
          : `เสียงส่วนใหญ่โหวต ${guesser.name} แต่ความจริงแล้ว ${insider?.name ?? ""} คือ Insider ตัวจริง!`,
        word: secret.word,
        category: secret.category,
        accusedId: guesser.id,
        rolesByPlayerId: buildRolesMap(room.players, secret.masterId, secret.insiderId),
        voteBreakdown,
      },
    };
  }

  return {
    status: "voteB",
    voteAResult: { yesCount, noCount, majorityYes: false },
  };
}

export function resolveVoteB(
  room: PublicRoomState,
  secret: SecretRoomState
): Partial<PublicRoomState> {
  const counts: Record<string, number> = {};
  for (const p of room.players) {
    if (p.id !== secret.masterId && p.id !== room.guesserId) {
      counts[p.id] = 0;
    }
  }

  for (const targetId of Object.values(secret.votesB)) {
    if (counts[targetId] !== undefined) {
      counts[targetId] += 1;
    }
  }

  let maxVotes = -1;
  for (const v of Object.values(counts)) {
    if (v > maxVotes) maxVotes = v;
  }

  const topIds = Object.entries(counts)
    .filter(([, v]) => v === maxVotes)
    .map(([id]) => id);

  if (topIds.length > 1) {
    const guesser = room.players.find((p) => p.id === room.guesserId);
    if (guesser?.isBot) {
      const nonSelf = topIds.filter((id) => id !== guesser.id);
      const pool =
        guesser.id === secret.insiderId && nonSelf.length > 0 ? nonSelf : topIds;
      const pickedId = pool[crypto.randomInt(0, pool.length)];
      return finalizeAccusation(room, secret, pickedId, counts, maxVotes);
    }
    // Official Insider rule: the Guesser breaks the tie!
    return {
      voteBCounts: counts,
      tieCandidates: topIds,
    };
  }

  const accusedId = topIds[0];
  return finalizeAccusation(room, secret, accusedId, counts, maxVotes);
}

export function finalizeAccusation(
  room: PublicRoomState,
  secret: SecretRoomState,
  accusedId: string,
  counts: Record<string, number>,
  voteCount?: number
): Partial<PublicRoomState> {
  const accused = room.players.find((p) => p.id === accusedId);
  const insider = room.players.find((p) => p.id === secret.insiderId);
  const caught = accusedId === secret.insiderId;

  const voteBreakdown: VerdictVoteEntry[] = room.players
    .filter((p) => secret.votesB[p.id])
    .map((p) => {
      const targetId = secret.votesB[p.id];
      const target = room.players.find((t) => t.id === targetId);
      return {
        voterName: p.name,
        targetName: target?.name ?? "-",
        hit: targetId === secret.insiderId,
      };
    });

  return {
    status: "verdict",
    voteBCounts: counts,
    tieCandidates: null,
    verdict: {
      winners: caught ? "citizens" : "insider",
      title: caught ? "ปิดคดี! ชาวบ้าน & Master ชนะ" : "INSIDER หลบหนีสำเร็จ!",
      detail: caught
        ? `ผลโหวตชี้ตัว ${accused?.name ?? ""}${voteCount !== undefined ? ` (${voteCount} เสียง)` : ""} ซึ่งเป็น Insider ตัวจริง!`
        : `ผลโหวตชี้ตัว ${accused?.name ?? ""}${voteCount !== undefined ? ` (${voteCount} เสียง)` : ""} แต่ Insider ตัวจริงคือ ${insider?.name ?? ""}!`,
      word: secret.word,
      category: secret.category,
      accusedId,
      rolesByPlayerId: buildRolesMap(room.players, secret.masterId, secret.insiderId),
      voteBreakdown,
    },
  };
}
