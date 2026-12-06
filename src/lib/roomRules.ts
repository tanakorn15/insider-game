import type { PublicPlayer } from "@/lib/types";

export const KICK_VOTE_DURATION_MS = 30_000;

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
