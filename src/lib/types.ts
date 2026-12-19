export type DeckId = "all" | "everyday" | "thai" | "places" | "black";

export type SpecificDeckId = Exclude<DeckId, "all">;

export type MasterMode = "random" | "rotate";

export type Phase2Mode = "fixed" | "elapsed";

export type Role = "master" | "insider" | "commoner";

export type GameStatus =
  | "lobby"
  | "roleReveal"
  | "phase1"
  | "phase2"
  | "vote"
  | "verdictSealed"
  | "verdictChecked"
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

export interface VerdictVoteEntry {
  voterName: string;
  targetName: string;
  hit?: boolean;
}

export interface Scoreboard {
  citizens: number;
  insider: number;
  timeout: number;
}

export interface SealedVerdictSummary {
  word: string;
  category: string;
  accusedId: string | null;
  accusedName: string | null;
  isTie: boolean;
  tiedNames: string[];
  maxVotes?: number;
  voteCounts: Record<string, number>;
  voteBreakdown: VerdictVoteEntry[];
}

export interface VerdictData {
  winners: "citizens" | "insider" | "none";
  title: string;
  detail: string;
  word: string;
  category: string;
  accusedId: string | null;
  accusedName?: string | null;
  isTie?: boolean;
  tiedNames?: string[];
  maxVotes?: number;
  voteCounts?: Record<string, number>;
  rolesByPlayerId: Record<string, Role>;
  voteBreakdown?: VerdictVoteEntry[];
}

export interface PendingVerdictSecret {
  winners: "citizens" | "insider";
  title: string;
  detail: string;
  accusedId: string | null;
  accusedName?: string | null;
  isTie: boolean;
  tiedNames?: string[];
  maxVotes?: number;
  rolesByPlayerId: Record<string, Role>;
  voteBreakdown: VerdictVoteEntry[];
}

export interface PublicRoomState {
  code: string;
  status: GameStatus;
  hostId: string;
  deck: DeckId;
  decks?: SpecificDeckId[];
  caseNumber: number;
  masterRotationIndex: number;
  masterMode?: MasterMode;
  players: PublicPlayer[];
  pendingPlayers?: PublicPlayer[];
  masterId: string | null;
  guesserId: string | null;
  pingedPlayerId: string | null;
  pingExpiresAt: number;
  phase1DurationSec: number;
  phase1PausedAt?: number | null;
  phase1PausedRemainingSec?: number | null;
  phase2Mode?: Phase2Mode;
  phase2ConfigSec?: number;
  phase2BaseDurationSec?: number;
  phase2ExtendCount?: number;
  phaseStartedAt: number;
  phase2DurationSec: number;
  phase2PausedAt?: number | null;
  phase2PausedRemainingSec?: number | null;
  voteDurationSec?: number;
  voteSubmittedIds: string[];
  voteCounts: Record<string, number> | null;
  voteTimedOut?: boolean;
  wordVersion?: number;
  roleReadyIds?: string[];
  readyToVoteIds?: string[];
  skipUsed: boolean;
  signals: SignalEntry[];
  lastSignal: SignalEntry | null;
  sealedVerdict?: SealedVerdictSummary | null;
  verdict: VerdictData | null;
  scoreboard?: Scoreboard;
  usedWords: string[];
  kickVote?: KickVoteState | null;
  lastSeenByPlayerId?: Record<string, number>;
  systemNotice?: string | null;
  systemNoticeAt?: number;
  expiresAt?: unknown;
  updatedAt: number;
}

export interface SecretRoomState {
  word: string;
  category: string;
  masterId: string;
  insiderId: string;
  playerTokens: Record<string, string>;
  votes: Record<string, string>;
  pendingVerdict?: PendingVerdictSecret | null;
  recentRequestIds?: string[];
  expiresAt?: unknown;
}

export interface SecretRevealResponse {
  playerId: string;
  role: Role;
  word: string | null;
  category: string | null;
  wordVersion?: number;
}
