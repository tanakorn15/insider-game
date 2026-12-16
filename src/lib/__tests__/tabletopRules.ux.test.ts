import { describe, expect, it } from "vitest";
import {
  assignRoles,
  buildBotVotes,
  computePhaseRemaining,
  formatMMSS,
  incrementScoreboard,
  materializeVerdict,
  pickNextBotName,
  resolveSingleVoteToSealed,
} from "@/lib/gameEngine";
import {
  getEligibleKickVoterIds,
  getKickMajorityCount,
  groupVotesByTarget,
  isDuplicatePlayerName,
  sanitizePlayerName,
  validateKickTarget,
} from "@/lib/roomRules";
import { makePlayers, makeRoom } from "@/test/fixtures";
import type { SecretRoomState } from "@/lib/types";

function makeSecretState(overrides: Partial<SecretRoomState> = {}): SecretRoomState {
  return {
    word: "หมูกระทะ",
    category: "อาหารไทย",
    masterId: "p1",
    insiderId: "p4",
    playerTokens: { p1: "t1", p2: "t2", p3: "t3", p4: "t4" },
    votes: {},
    pendingVerdict: null,
    ...overrides,
  };
}

describe("Tabletop Rules & Engine UX Invariants", () => {
  it("protects Host and small rooms from abusive single-voter kicks", () => {
    const players = makePlayers(4);
    expect(validateKickTarget(players, "p2", "p1", "p1")).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(validateKickTarget(players, "p2", "p2", "p1")).toMatchObject({
      ok: false,
      status: 400,
    });

    const twoHumansTwoBots = [
      ...makePlayers(2),
      { id: "bot_1", name: "บอท 1", seatIndex: 2, joinedAt: 1, isBot: true },
      { id: "bot_2", name: "บอท 2", seatIndex: 3, joinedAt: 2, isBot: true },
    ];
    expect(validateKickTarget(twoHumansTwoBots, "p1", "p2", "p1")).toMatchObject({
      ok: false,
      status: 400,
    });

    expect(getEligibleKickVoterIds(players, "p3")).toEqual(["p1", "p2", "p4"]);
    expect(getKickMajorityCount(3)).toBe(2);
  });

  it("rotates Master only across human players so bots never hold Master controls", () => {
    const playersWithBot = makePlayers(4, true);
    const seenMasters = new Set<string>();
    for (let idx = 0; idx < 6; idx++) {
      const { masterId, insiderId } = assignRoles(playersWithBot, idx, "rotate");
      seenMasters.add(masterId);
      expect(masterId).not.toBe("bot_4");
      expect(insiderId).not.toBe(masterId);
    }
    expect(seenMasters).toEqual(new Set(["p1", "p2", "p3"]));
  });

  it("seals single-phase Vote without leaking Insider/winner until Master reveals, and grants tie wins to Insider", () => {
    const players = makePlayers(4);
    const room = makeRoom({ players, masterId: "p1", guesserId: "p2" });

    // Tie: p3 gets 2 votes, p4 gets 2 votes -> Insider wins!
    const tied = resolveSingleVoteToSealed(
      room,
      makeSecretState({ insiderId: "p4" }),
      { p1: "p3", p2: "p4", p3: "p4", p4: "p3" }
    );
    expect(tied.sealedVerdict.isTie).toBe(true);
    expect(tied.sealedVerdict.accusedId).toBeNull();
    // Public sealed breakdown must NOT expose `hit`
    expect(tied.sealedVerdict.voteBreakdown.every((v) => v.hit === undefined)).toBe(
      true
    );
    expect(tied.pendingVerdict.winners).toBe("insider");

    const materialized = materializeVerdict(tied.sealedVerdict, tied.pendingVerdict);
    expect(materialized.winners).toBe("insider");
    expect(materialized.rolesByPlayerId.p4).toBe("insider");
    expect(materialized.voteBreakdown?.some((v) => v.hit === true)).toBe(true);
  });

  it("allows single-phase Vote to accuse the Guesser directly and lets bots vote for any non-Master", () => {
    const players = makePlayers(4, true); // p1 master, p2 guesser, p3, bot_4
    const room = makeRoom({ players, masterId: "p1", guesserId: "p2" });
    const botVotes = buildBotVotes(room, "p1", "p2");
    expect(botVotes.bot_4).not.toBe("p1");
    expect(botVotes.bot_4).not.toBe("bot_4");

    // Everyone accuses Guesser (p2) who is the Insider -> Citizens win
    const caughtGuesser = resolveSingleVoteToSealed(
      room,
      makeSecretState({ insiderId: "p2" }),
      { p1: "p2", p2: "p3", p3: "p2", bot_4: "p2" }
    );
    expect(caughtGuesser.sealedVerdict.accusedId).toBe("p2");
    expect(caughtGuesser.pendingVerdict.winners).toBe("citizens");
  });

  it("computes remaining seconds accurately for phase1, phase2, and vote and updates scoreboard", () => {
    const p1Room = makeRoom({
      status: "phase1",
      phase1DurationSec: 300,
      phaseStartedAt: 1_000_000,
    });
    expect(computePhaseRemaining(p1Room, 1_065_000)).toBe(235);
    expect(formatMMSS(235)).toBe("03:55");

    const voteRoom = makeRoom({
      status: "vote",
      voteDurationSec: 60,
      phaseStartedAt: 1_000_000,
    });
    expect(computePhaseRemaining(voteRoom, 1_045_000)).toBe(15);
    expect(computePhaseRemaining(voteRoom, 1_070_000)).toBe(0);

    const sb = incrementScoreboard(undefined, "citizens");
    expect(incrementScoreboard(sb, "insider")).toEqual({
      citizens: 1,
      insider: 1,
      timeout: 0,
    });
  });

  it("groups vote breakdown by target sorted highest votes first with abstentions last and preserves maxVotes in materializeVerdict", () => {
    const players = makePlayers(4);
    const room = makeRoom({ players, masterId: "p1", guesserId: "p2" });
    const res = resolveSingleVoteToSealed(
      room,
      makeSecretState({ insiderId: "p4" }),
      { p1: "p3", p2: "p3", p3: "p4" }
    );
    expect(res.sealedVerdict.maxVotes).toBe(2);
    expect(res.sealedVerdict.accusedName).toBe("ก้อง");

    const grouped = groupVotesByTarget(res.sealedVerdict.voteBreakdown);
    expect(grouped.map((g) => [g.targetName, g.count, g.isAbstain])).toEqual([
      ["ก้อง", 2, false],
      ["แพรว", 1, false],
      ["งดออกเสียง", 1, true],
    ]);

    const verdict = materializeVerdict(res.sealedVerdict, res.pendingVerdict);
    expect(verdict.accusedName).toBe("ก้อง");
    expect(verdict.maxVotes).toBe(2);
  });

  it("prevents duplicate player names across whitespace, zero-width chars, case, and bot naming", () => {
    expect(sanitizePlayerName("  บอท\u200B   โมจิ  ")).toBe("บอท โมจิ");
    const existing = [
      ...makePlayers(3),
      { id: "p4", name: "บอท โมจิ", seatIndex: 3, joinedAt: 4, isBot: false },
    ];
    expect(isDuplicatePlayerName(existing, "  มายด์\u200B ")).toBe(true);
    expect(isDuplicatePlayerName(existing, "บอท   โมจิ")).toBe(true);
    expect(isDuplicatePlayerName(existing, "ต้น", "p2")).toBe(false);
    expect(isDuplicatePlayerName(existing, "เจ")).toBe(false);

    // Bot naming skips human who already named themselves "บอท โมจิ"
    expect(pickNextBotName(existing)).toBe("บอท คิริน");
  });
});
