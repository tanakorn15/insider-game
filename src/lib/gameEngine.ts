import crypto from "node:crypto";
import { normalizePlayerNameKey } from "@/lib/roomRules";
import type {
  MasterMode,
  PendingVerdictSecret,
  PublicPlayer,
  PublicRoomState,
  Role,
  Scoreboard,
  SealedVerdictSummary,
  SecretRoomState,
  VerdictData,
  VerdictVoteEntry,
} from "@/lib/types";

export const PHASE1_DURATION_SEC = 300;
export const PHASE2_DEFAULT_SEC = 120;
export const VOTE_DEFAULT_SEC = 60;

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
  const existing = new Set(players.map((p) => normalizePlayerNameKey(p.name)));
  for (const name of BOT_PERSONAS) {
    if (!existing.has(normalizePlayerNameKey(name))) return name;
  }
  for (let i = 1; i <= 20; i++) {
    const candidate = `บอท #${i}`;
    if (!existing.has(normalizePlayerNameKey(candidate))) return candidate;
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
  const s = Math.max(0, Math.ceil(sec));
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

/**
 * Generates automated votes for bots in the single-phase Vote.
 * Bots can vote for any non-Master player (including the Guesser), never themselves.
 */
export function buildBotVotes(
  room: PublicRoomState,
  masterId: string,
  insiderId: string
): Record<string, string> {
  const eligibleTargets = room.players.filter((p) => p.id !== masterId);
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
    } else if (
      insiderEligible &&
      insiderId !== p.id &&
      crypto.randomInt(0, 100) < 42
    ) {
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
    if (room.phase1PausedAt != null && room.phase1PausedRemainingSec != null) {
      return Math.max(0, room.phase1PausedRemainingSec);
    }
    return Math.max(0, room.phase1DurationSec - elapsedSec);
  }
  if (room.status === "phase2") {
    if (room.phase2PausedAt != null && room.phase2PausedRemainingSec != null) {
      return Math.max(0, room.phase2PausedRemainingSec);
    }
    return Math.max(0, room.phase2DurationSec - elapsedSec);
  }
  if (room.status === "vote") {
    const dur = room.voteDurationSec ?? VOTE_DEFAULT_SEC;
    return Math.max(0, dur - elapsedSec);
  }
  return 0;
}

export function incrementScoreboard(
  current: Scoreboard | undefined,
  winner: "citizens" | "insider" | "none"
): Scoreboard {
  const base: Scoreboard = {
    citizens: current?.citizens ?? 0,
    insider: current?.insider ?? 0,
    timeout: current?.timeout ?? 0,
  };
  if (winner === "citizens") return { ...base, citizens: base.citizens + 1 };
  if (winner === "insider") return { ...base, insider: base.insider + 1 };
  return { ...base, timeout: base.timeout + 1 };
}

/**
 * Resolves single-phase voting into a SEALED summary (`verdictSealed`).
 * Public state receives vote tally and accused/tie summary WITHOUT leaking
 * who the Insider is or who won until Master authorizes `reveal_verdict`.
 * Tie rule: if top votes tie among 2+ candidates, Insider wins!
 */
export function resolveSingleVoteToSealed(
  room: PublicRoomState,
  secret: SecretRoomState,
  votes: Record<string, string>
): {
  sealedVerdict: SealedVerdictSummary;
  pendingVerdict: PendingVerdictSecret;
  voteCounts: Record<string, number>;
} {
  const counts: Record<string, number> = {};
  for (const p of room.players) {
    if (p.id !== secret.masterId) {
      counts[p.id] = 0;
    }
  }

  for (const targetId of Object.values(votes)) {
    if (counts[targetId] !== undefined) {
      counts[targetId] += 1;
    }
  }

  let maxVotes = 0;
  for (const v of Object.values(counts)) {
    if (v > maxVotes) maxVotes = v;
  }

  const topIds =
    maxVotes > 0
      ? Object.entries(counts)
          .filter(([, v]) => v === maxVotes)
          .map(([id]) => id)
      : [];

  const isTie = topIds.length !== 1;
  const accusedId = topIds.length === 1 ? topIds[0] : null;
  const accused = accusedId
    ? room.players.find((p) => p.id === accusedId) ?? null
    : null;
  const insider = room.players.find((p) => p.id === secret.insiderId) ?? null;

  const tiedNames = topIds
    .map((id) => room.players.find((p) => p.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  // Public vote breakdown omits `hit` so Insider identity stays sealed until Master reveals
  const publicBreakdown: VerdictVoteEntry[] = room.players.map((p) => {
    const targetId = votes[p.id];
    const target = targetId
      ? room.players.find((t) => t.id === targetId)
      : null;
    return {
      voterName: p.name,
      targetName: target?.name ?? "งดออกเสียง",
    };
  });

  const secretBreakdown: VerdictVoteEntry[] = room.players.map((p) => {
    const targetId = votes[p.id];
    const target = targetId
      ? room.players.find((t) => t.id === targetId)
      : null;
    return {
      voterName: p.name,
      targetName: target?.name ?? "งดออกเสียง",
      hit: targetId === secret.insiderId,
    };
  });

  const caught = !isTie && accusedId === secret.insiderId;
  const winners: "citizens" | "insider" = caught ? "citizens" : "insider";

  const title = isTie
    ? "คะแนนเสมอกัน! INSIDER ชนะ"
    : caught
    ? "ปิดคดี! ชาวบ้าน & Master ชนะ"
    : "ชี้ตัวผิดคน! INSIDER ชนะ";

  const detail = isTie
    ? `ผลโหวตสูงสุดเสมอกัน (${tiedNames.join(", ")} ได้คนละ ${maxVotes} เสียง) — ไม่สามารถชี้ตัวเด็ดขาดได้ INSIDER (${insider?.name ?? ""}) หลบหนีสำเร็จ!`
    : caught
    ? `ผลโหวตชี้ตัว ${accused?.name ?? ""} (${maxVotes} เสียง) ซึ่งเป็น Insider ตัวจริง!`
    : `ผลโหวตชี้ตัว ${accused?.name ?? ""} (${maxVotes} เสียง) แต่ Insider ตัวจริงคือ ${insider?.name ?? ""}!`;

  return {
    voteCounts: counts,
    sealedVerdict: {
      word: secret.word,
      category: secret.category,
      accusedId,
      accusedName: accused?.name ?? null,
      isTie,
      tiedNames,
      maxVotes,
      voteCounts: counts,
      voteBreakdown: publicBreakdown,
    },
    pendingVerdict: {
      winners,
      title,
      detail,
      accusedId,
      accusedName: accused?.name ?? null,
      isTie,
      tiedNames,
      maxVotes,
      rolesByPlayerId: buildRolesMap(
        room.players,
        secret.masterId,
        secret.insiderId
      ),
      voteBreakdown: secretBreakdown,
    },
  };
}

export function materializeVerdict(
  sealed: SealedVerdictSummary,
  pending: PendingVerdictSecret
): VerdictData {
  return {
    winners: pending.winners,
    title: pending.title,
    detail: pending.detail,
    word: sealed.word,
    category: sealed.category,
    accusedId: pending.accusedId,
    accusedName: pending.accusedName ?? sealed.accusedName ?? null,
    isTie: pending.isTie,
    tiedNames: pending.tiedNames ?? sealed.tiedNames ?? [],
    maxVotes: pending.maxVotes ?? sealed.maxVotes ?? 0,
    voteCounts: sealed.voteCounts,
    rolesByPlayerId: pending.rolesByPlayerId,
    voteBreakdown: pending.voteBreakdown,
  };
}
