export type DeckId = "all" | "everyday" | "thai" | "places" | "black";

export type MasterMode = "random" | "rotate";

export type Role = "master" | "insider" | "commoner";

export type GameStatus =
  | "lobby"
  | "roleReveal"
  | "phase1"
  | "phase2"
  | "voteA"
  | "voteB"
  | "verdict"
  | "timeout";

export type AnswerType = "yes" | "no" | "maybe";

export interface WordEntry {
  word: string;
  deck: Exclude<DeckId, "all">;
  category: string;
}

export interface PublicPlayer {
  id: string;
  name: string;
  seatIndex: number;
  joinedAt: number;
  isBot?: boolean;
}

export interface KickVoteState {
  targetId: string;
  targetName: string;
  initiatedById: string;
  initiatedByName: string;
  yesIds: string[];
  noIds: string[];
  createdAt: number;
  expiresAt: number;
}

export interface SignalEntry {
  num: number;
  answer: AnswerType;
  timeStr: string;
}

export interface VoteAResult {
  yesCount: number;
  noCount: number;
  majorityYes: boolean;
}

export interface VerdictVoteEntry {
  voterName: string;
  targetName: string;
  hit: boolean;
}

export interface VerdictData {
  winners: "citizens" | "insider" | "none";
  title: string;
  detail: string;
  word: string;
  category: string;
  accusedId: string | null;
  rolesByPlayerId: Record<string, Role>;
  voteBreakdown?: VerdictVoteEntry[];
}

export interface PublicRoomState {
  code: string;
  status: GameStatus;
  hostId: string;
  deck: DeckId;
  caseNumber: number;
  masterRotationIndex: number;
  masterMode?: MasterMode;
  players: PublicPlayer[];
  masterId: string | null;
  guesserId: string | null;
  pingedPlayerId: string | null;
  pingExpiresAt: number;
  phase1DurationSec: number;
  phaseStartedAt: number;
  phase2DurationSec: number;
  phase2PausedAt?: number | null;
  phase2PausedRemainingSec?: number | null;
  roleReadyIds?: string[];
  readyToVoteIds?: string[];
  skipUsed: boolean;
  signals: SignalEntry[];
  lastSignal: SignalEntry | null;
  voteASubmittedIds: string[];
  voteAResult: VoteAResult | null;
  voteBSubmittedIds: string[];
  voteBCounts: Record<string, number> | null;
  tieCandidates: string[] | null;
  verdict: VerdictData | null;
  usedWords: string[];
  kickVote?: KickVoteState | null;
  systemNotice?: string | null;
  systemNoticeAt?: number;
  updatedAt: number;
}

export interface SecretRoomState {
  word: string;
  category: string;
  masterId: string;
  insiderId: string;
  playerTokens: Record<string, string>;
  votesA: Record<string, boolean>;
  votesB: Record<string, string>;
}

export interface SecretRevealResponse {
  playerId: string;
  role: Role;
  word: string | null;
  category: string | null;
}
