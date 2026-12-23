/**
 * The log says ballots, not votes, and where the prisci block goes
 * (docs/ballots-design.md §4, p. 40).
 */

import { describe, expect, it } from "vitest";
import type { GameEvent } from "../../src/engine/index.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { statsFrom } from "../../src/ui/stats.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

const say = (ev: object): string | undefined =>
  narrate({ seq: 1, actionId: "a1", ...ev } as unknown as GameEvent, threeSeatGame())?.text;

describe("the prisci block in the log", () => {
  it("a ballot, with the block's side after it", () => {
    const cast = { type: "VoteCast", seat: "Bob", source: "ballot:W", minion: "W", count: 1, ballot: true };
    expect(say({ ...cast, inFavor: true, block: "for" })).toBe(
      "Bob casts 1 ballot for. The prisci block's 3 votes go for.",
    );
    expect(say({ ...cast, inFavor: false, block: "abstain" })).toBe(
      "Bob casts 1 ballot against. The prisci block abstains.",
    );
  });

  it("a vote says nothing about the block", () => {
    expect(say({ type: "VoteCast", seat: "Bob", source: "W", minion: "W", count: 2, inFavor: true })).toBe(
      "Bob casts 2 votes for.",
    );
  });

  it("an abstention and a change, with both counts", () => {
    expect(
      say({ type: "VampireAbstained", minion: "W", votesCancelled: 1, ballotsCancelled: 1, block: "abstain" }),
    ).toMatch(/abstains \(1 vote and 1 ballot cancelled\)\. The prisci block abstains\.$/);
    expect(say({ type: "VampireAbstained", minion: "W", votesCancelled: 0 })).toMatch(/abstains\.$/);
    expect(
      say({ type: "VotesChanged", minion: "W", inFavor: false, votesChanged: 0, ballotsChanged: 1, block: "against" }),
    ).toMatch(/votes and ballots now go against \(1 ballot changed\)\. The prisci block's 3 votes go against\.$/);
  });

  it("the end-of-game votes cast don't count a ballot", () => {
    const vote = { type: "VoteCast", actionId: "r1", seat: "A", inFavor: true };
    const log = [
      { seq: 1, ...vote, source: "m1", count: 2 },
      { seq: 2, ...vote, source: "ballot:m2", count: 1, ballot: true, block: "for" },
    ] as unknown as Parameters<typeof statsFrom>[0];
    expect(statsFrom(log, ["A"])).toMatchObject([{ seat: "A", votesCast: 2 }]);
  });
});
