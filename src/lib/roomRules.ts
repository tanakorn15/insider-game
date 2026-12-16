import type { PublicPlayer, VerdictVoteEntry } from "@/lib/types";

export const KICK_VOTE_DURATION_MS = 30_000;
export const MIN_ELIGIBLE_KICK_VOTERS_FOR_HUMAN = 2;

export function sanitizePlayerName(raw: string): string {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20);
}

export function normalizePlayerNameKey(name: string): string {
  return sanitizePlayerName(name).toLowerCase();
}

export function isDuplicatePlayerName(
  players: PublicPlayer[],
  candidateName: string,
  excludePlayerId?: string
): boolean {
  const key = normalizePlayerNameKey(candidateName);
  if (!key) return false;
  return players.some(
    (p) => p.id !== excludePlayerId && normalizePlayerNameKey(p.name) === key
  );
}

export function getEligibleKickVoterIds(
  players: PublicPlayer[],
  targetId: string
): string[] {
  return players
    .filter((p) => !p.isBot && p.id !== targetId)
    .map((p) => p.id);
}

export function getKickMajorityCount(eligibleVoterCount: number): number {
  return Math.max(1, Math.floor(eligibleVoterCount / 2) + 1);
}

export type KickTargetValidation =
  | {
      ok: true;
      target: PublicPlayer;
      eligibleVoterIds: string[];
      majorityNeeded: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Validates whether a player can initiate a vote-kick against `targetId`.
 * Hosts can never be vote-kicked, and kicking a human player requires at least
 * 2 eligible voters (3+ humans total) so a single vote never triggers a kick.
 */
export function validateKickTarget(
  players: PublicPlayer[],
  initiatorId: string,
  targetId: string,
  hostId: string
): KickTargetValidation {
  const sender = players.find((p) => p.id === initiatorId);
  if (!sender || sender.isBot) {
    return { ok: false, status: 403, error: "ไม่สามารถโหวตเตะได้" };
  }
  if (!targetId || targetId === initiatorId) {
    return {
      ok: false,
      status: 400,
      error: "ไม่สามารถเสนอโหวตเตะตัวเองได้",
    };
  }
  if (targetId === hostId) {
    return {
      ok: false,
      status: 403,
      error: "ไม่สามารถโหวตเตะ Host (เจ้าของห้อง) ได้",
    };
  }
  const target = players.find((p) => p.id === targetId);
  if (!target) {
    return { ok: false, status: 404, error: "ไม่พบผู้เล่นในห้อง" };
  }

  const eligibleVoterIds = getEligibleKickVoterIds(players, targetId);
  if (!target.isBot && eligibleVoterIds.length < MIN_ELIGIBLE_KICK_VOTERS_FOR_HUMAN) {
    return {
      ok: false,
      status: 400,
      error: "ต้องมีผู้เล่นคนจริงอย่างน้อย 3 คนจึงจะโหวตเตะได้ (ต้องได้เสียงเกิน 50%)",
    };
  }

  const majorityNeeded = getKickMajorityCount(eligibleVoterIds.length);
  return {
    ok: true,
    target,
    eligibleVoterIds,
    majorityNeeded,
  };
}

export interface GroupedVoteTarget {
  targetName: string;
  count: number;
  voters: Array<{ voterName: string; hit?: boolean }>;
  isAbstain: boolean;
  hasHit: boolean;
}

/**
 * Groups vote breakdown rows by target player, sorted highest vote count first
 * (with abstentions placed last) for instant tabletop readability.
 */
export function groupVotesByTarget(
  voteBreakdown: VerdictVoteEntry[] | undefined
): GroupedVoteTarget[] {
  if (!voteBreakdown || voteBreakdown.length === 0) return [];
  const map = new Map<string, GroupedVoteTarget>();

  for (const entry of voteBreakdown) {
    const isAbstain = entry.targetName === "งดออกเสียง";
    const existing = map.get(entry.targetName);
    if (existing) {
      existing.count += 1;
      existing.voters.push({ voterName: entry.voterName, hit: entry.hit });
      if (entry.hit) existing.hasHit = true;
    } else {
      map.set(entry.targetName, {
        targetName: entry.targetName,
        count: 1,
        voters: [{ voterName: entry.voterName, hit: entry.hit }],
        isAbstain,
        hasHit: Boolean(entry.hit),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isAbstain !== b.isAbstain) return a.isAbstain ? 1 : -1;
    return b.count - a.count;
  });
}
