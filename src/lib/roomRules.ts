import type { PublicPlayer } from "@/lib/types";

export const KICK_VOTE_DURATION_MS = 30_000;
export const MIN_ELIGIBLE_KICK_VOTERS_FOR_HUMAN = 2;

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
