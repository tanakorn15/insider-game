import type { PublicPlayer, PublicRoomState, SecretRevealResponse } from "@/lib/types";

export function makePlayers(count = 4, withBot = false): PublicPlayer[] {
  const names = ["มายด์", "ต้น", "ก้อง", "แพรว", "เจ", "เบลล์", "นัท", "ภูมิ"];
  return Array.from({ length: count }, (_, idx) => {
    const isBot = withBot && idx === count - 1;
    return {
      id: isBot ? `bot_${idx + 1}` : `p${idx + 1}`,
      name: isBot ? `บอท โมจิ` : names[idx] ?? `ผู้เล่น ${idx + 1}`,
      seatIndex: idx,
      joinedAt: 1_700_000_000_000 + idx * 1000,
      isBot,
    };
  });
}

export function makeRoom(overrides: Partial<PublicRoomState> = {}): PublicRoomState {
  const players = overrides.players ?? makePlayers(4);
  return {
    code: "AB12",
    status: "lobby",
    hostId: players[0]?.id ?? "p1",
    deck: "all",
    caseNumber: 1,
    masterRotationIndex: 0,
    masterMode: "rotate",
    players,
    pendingPlayers: [],
    masterId: null,
    guesserId: null,
    pingedPlayerId: null,
    pingExpiresAt: 0,
    phase1DurationSec: 300,
    phase1PausedAt: null,
    phase1PausedRemainingSec: null,
    phase2Mode: "fixed",
    phase2ConfigSec: 120,
    phase2BaseDurationSec: 120,
    phase2ExtendCount: 0,
    phaseStartedAt: 0,
    phase2DurationSec: 120,
    phase2PausedAt: null,
    phase2PausedRemainingSec: null,
    voteDurationSec: 60,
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
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function makeSecret(
  overrides: Partial<SecretRevealResponse> = {}
): SecretRevealResponse {
  return {
    playerId: "p1",
    role: "master",
    word: "หมูกระทะ",
    category: "อาหารไทย",
    wordVersion: 1,
    ...overrides,
  };
}
