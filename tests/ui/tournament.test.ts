/**
 * Tournament rules outside the engine (docs/meialua-ideas-design.md §9.4):
 * the clock, ½ VP, tournament points (VEKN 3.7.3), the draw offer's rules
 * (3.6), the lobby's deck check (4.1, 6.2) and the transport's clock.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { CatalogCard } from "../../src/cards/catalog.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import type { DeckDef, DeckList, GameSetup } from "../../src/ui/decks.ts";
import type { HandPlayCatalog } from "../../src/ui/deckimport.ts";
import { bannedCards, buildTable, defaultTable, TIME_LIMITS } from "../../src/ui/newgame.ts";
import { concedeDialog, drawBannerMarkup, timeLimitChip } from "../../src/ui/render.ts";
import {
  answerDraw,
  clockFace,
  concedeAsks,
  concedeTargets,
  drawAsks,
  drawNote,
  drawVerdict,
  openDraw,
  timeLeftOf,
  TimeLimitClock,
  tournamentEnding,
  tournamentPoints,
  vpText,
} from "../../src/ui/tournament.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

describe("the clock and VP text", () => {
  it("writes hours only when there are some", () => {
    expect(clockFace(2 * 3_600_000)).toBe("2:00:00");
    expect(clockFace(59 * 60_000 + 1)).toBe("59:01");
    expect(clockFace(0)).toBe("0:00");
  });

  it("writes ½ VP as a table does", () => {
    expect(vpText(0.5)).toBe("½");
    expect(vpText(2.5)).toBe("2½");
    expect(vpText(3)).toBe("3");
    expect(vpText(0)).toBe("0");
  });

  it("pauses and resumes the time used", () => {
    const clock = new TimeLimitClock(1000, 0);
    expect(clock.used(500)).toBe(1500);
    clock.pause(500);
    expect(clock.used(9000)).toBe(1500);
    expect(clock.running).toBe(false);
    clock.resume(9000);
    expect(clock.used(9100)).toBe(1600);
  });

  it("refuses a time left that isn't one", () => {
    expect(timeLeftOf({ ms: 5, running: true })).toEqual({ ms: 5, running: true });
    expect(timeLeftOf({ ms: -1, running: true })).toBeNull();
    expect(timeLeftOf({ ms: "5" })).toBeNull();
    expect(timeLeftOf(null)).toBeNull();
  });
});

describe("tournament points (VEKN 3.7.3)", () => {
  it("scores a five-player table 60, 48, 36, 24, 12 by VP", () => {
    expect(tournamentPoints([0, 3, 1, 0.5, 2])).toEqual([12, 60, 36, 24, 48]);
  });

  it("skips third place at four players: 60, 48, 24, 12", () => {
    expect(tournamentPoints([2, 1, 0.5, 0])).toEqual([60, 48, 24, 12]);
  });

  it("shares the average of the places a tie takes", () => {
    // Two tied for second at five: (48 + 36) / 2 each.
    expect(tournamentPoints([3, 1, 1, 0, 0])).toEqual([60, 42, 42, 18, 18]);
  });

  it("doesn't score a table VEKN doesn't seat", () => {
    expect(tournamentPoints([1, 0, 0])).toBeNull();
    expect(tournamentPoints([1, 0, 0, 0, 0, 0])).toBeNull();
  });

  it("names a time-out and a draw, and neither for an ordinary ending", () => {
    const seats = [
      { id: "A", victoryPoints: 1 },
      { id: "B", victoryPoints: 0 },
    ];
    expect(tournamentEnding({ seats, eventLog: [{ type: "TimeCalled" }] }).ending).toBe("time");
    expect(tournamentEnding({ seats, eventLog: [{ type: "DrawAgreed" }] }).ending).toBe("draw");
    expect(tournamentEnding({ seats, eventLog: [{ type: "GameEnded" }] })).toEqual({
      ending: null,
      points: null,
    });
  });
});

describe("a draw offer's rules (VEKN 3.6, 4.8)", () => {
  const seats = ["A", "B", "C", "D"].map((id) => ({ id, ousted: id === "D" }));
  const opts = { tournament: true, over: false, isPerson: () => true };

  it("asks every seat still in but the offerer", () => {
    expect(drawAsks(seats, "A", opts)).toEqual(["B", "C"]);
  });

  it("can't be offered with a bot still in, without tournament rules, once over, or by a seat out", () => {
    expect(drawAsks(seats, "A", { ...opts, isPerson: (s) => s !== "C" })).toBeNull();
    // An ousted bot doesn't matter: only seats still in are asked.
    expect(drawAsks(seats, "A", { ...opts, isPerson: (s) => s !== "D" })).toEqual(["B", "C"]);
    expect(drawAsks(seats, "A", { ...opts, tournament: false })).toBeNull();
    expect(drawAsks(seats, "A", { ...opts, over: true })).toBeNull();
    expect(drawAsks(seats, "D", opts)).toBeNull();
  });

  it("is agreed only when everyone accepts; silence and one refusal refuse", () => {
    let offer = openDraw(1, "A", ["B", "C"], 0, 100);
    offer = answerDraw(offer, "B", true);
    expect(drawVerdict(offer, 50)).toBe("pending");
    expect(drawVerdict(offer, 100)).toBe("expired");
    expect(drawVerdict(answerDraw(offer, "C", false), 50)).toBe("refused");
    expect(drawVerdict(answerDraw(offer, "C", true), 50)).toBe("agreed");
  });

  it("ignores an answer from a seat that wasn't asked, or a second answer", () => {
    const offer = answerDraw(openDraw(1, "A", ["B"], 0), "B", true);
    expect(answerDraw(offer, "B", false)).toBe(offer);
    expect(answerDraw(offer, "A", false)).toBe(offer);
  });

  it("draws Accept and Refuse only for a seat still to answer", () => {
    const view = { winner: null, from: "Bob", mine: false, canAnswer: true, answered: null, waiting: 2, expiresAt: 0 };
    expect(drawBannerMarkup(view)).toContain('id="draw-accept"');
    expect(drawBannerMarkup({ ...view, canAnswer: false, answered: true })).not.toContain("draw-accept");
    expect(drawBannerMarkup(null)).toBe("");
  });
});

describe("a concession offer's rules (VEKN 3.5, 4.8, §9.4.9)", () => {
  const seats = ["A", "B", "C", "D"].map((id) => ({ id, ousted: id === "D" }));
  const opts = { tournament: true, over: false, isPerson: () => true };

  it("asks every seat still in but the offerer and the remaining player", () => {
    expect(concedeAsks(seats, "A", "B", opts)).toEqual(["C"]);
    expect(concedeTargets(seats, "A", opts)).toEqual(["B", "C"]);
  });

  it("asks nobody with two left", () => {
    const two = seats.map((s) => ({ ...s, ousted: s.id !== "A" && s.id !== "B" }));
    expect(concedeAsks(two, "A", "B", opts)).toEqual([]);
  });

  it("can be made to a bot, but never asks a bot to concede", () => {
    const botC = { ...opts, isPerson: (s: string) => s !== "C" };
    expect(concedeAsks(seats, "A", "C", botC)).toEqual(["B"]);
    expect(concedeAsks(seats, "A", "B", botC)).toBeNull();
    expect(concedeTargets(seats, "A", botC)).toEqual(["C"]);
  });

  it("can't be made to yourself, to a seat out, by a seat out, without tournament rules, or once over", () => {
    expect(concedeAsks(seats, "A", "A", opts)).toBeNull();
    expect(concedeAsks(seats, "A", "D", opts)).toBeNull();
    expect(concedeAsks(seats, "D", "A", opts)).toBeNull();
    expect(concedeAsks(seats, "A", "B", { ...opts, tournament: false })).toBeNull();
    expect(concedeAsks(seats, "A", "B", { ...opts, over: true })).toBeNull();
    expect(concedeTargets(seats, "D", opts)).toEqual([]);
  });

  it("says how an offer ended; an agreed one is the engine's line", () => {
    expect(drawNote("refused", "Ann", "Bea", "Carl")).toBe("Bea refused Ann's offer to concede to Carl.");
    expect(drawNote("expired", "Ann", null, "Carl")).toContain("offer to concede to Carl lapsed");
    expect(drawNote("agreed", "Ann", null, "Carl")).toBeNull();
    expect(drawNote("agreed", "Ann", null)).toBe("Everyone agreed to Ann's offer of a draw.");
  });

  it("names the remaining player on the banner, and scores as an oust, not ½ VP", () => {
    const view = { winner: "Carl", from: "Ann", mine: false, canAnswer: true, answered: null, waiting: 1, expiresAt: 0 };
    const html = drawBannerMarkup(view);
    expect(html).toContain("Ann offers to concede to Carl.");
    expect(html).toContain("Everyone else still in must agree");
    expect(html).not.toContain("½ VP");
  });

  it("lists only the allowed seats in the picker, and hides it while an offer is open", () => {
    const html = concedeDialog({ concedeTo: ["Bob", "Dave"], concedeOpen: true });
    expect(html).toContain('data-concede="Bob"');
    expect(html).toContain('data-concede="Dave"');
    expect(html).not.toContain('data-concede="Carol"');
    expect(html).toContain("They win as if they had ousted you all.");
    expect(concedeDialog({ concedeTo: ["Bob"], concedeOpen: false })).toBe("");
    expect(concedeDialog({ concedeTo: [], concedeOpen: true })).toBe("");
    const draw = { winner: null, from: "Ann", mine: false, canAnswer: false, answered: null, waiting: 1, expiresAt: 0 };
    expect(concedeDialog({ concedeTo: ["Bob"], concedeOpen: true, draw })).toBe("");
  });

  it("is checked before a time call as the game's ending", () => {
    const s = [{ id: "A", victoryPoints: 0 }];
    const log = [{ type: "TimeCalled" }, { type: "ConcessionAgreed", winner: "A" }];
    expect(tournamentEnding({ seats: s, eventLog: log })).toMatchObject({ ending: "concession", concededTo: "A" });
  });
});

describe("the time limit chip", () => {
  it("shows what is left, says when it is paused, and is absent without a limit", () => {
    expect(timeLimitChip({ ms: 3_600_000, running: true })).toContain("1:00:00");
    expect(timeLimitChip({ ms: 3_600_000, running: false })).toContain("(paused)");
    expect(timeLimitChip({ ms: 0, running: false })).toContain("Time");
    expect(timeLimitChip({ ms: 0, running: false })).not.toContain("(paused)");
    expect(timeLimitChip(null)).toBe("");
  });
});

describe("the lobby (VEKN 3.1.1, 4.1, 6.2)", () => {
  it("offers only VEKN lengths, plus Off and No time limit", () => {
    expect(TIME_LIMITS.map((t) => t.ms)).toEqual([undefined, null, 7_200_000, 9_000_000, 10_800_000]);
    expect(TIME_LIMITS.filter((t) => typeof t.ms === "number").every((t) => t.ms! >= 7_200_000)).toBe(true);
  });

  it("deals tournament rules into the setup, and nothing when Off", () => {
    const on = buildTable({ ...defaultTable("Aaron"), seed: 1, tournament: { timeLimitMs: null } });
    expect(on.setup?.tournament).toEqual({ timeLimitMs: null });
    const off = buildTable({ ...defaultTable("Aaron"), seed: 1, tournament: null });
    expect(off.setup).not.toBeNull();
    expect(off.setup!.tournament).toBeUndefined();
  });

  const card = (id: number, name: string, banned: string | null): CatalogCard =>
    ({ id, name, banned }) as unknown as CatalogCard;
  const catalog: HandPlayCatalog = {
    byName: new Map([
      ["temptation of greater power", card(101955, "Temptation of Greater Power", "2016-02-16")],
      ["blood doll", card(100199, "Blood Doll", null)],
      ["tarbaby jack (g3)", card(201343, "Tarbaby Jack (G3)", "2020-08-01")],
    ]),
  };

  it("finds banned cards by the catalogue's dates, crypt by id and library by name", () => {
    const deck = {
      kind: "deck",
      seat: "A",
      crypt: [{ id: 201343 }, { id: 201343 }],
      library: ["Blood Doll", "Temptation of Greater Power"],
    } as unknown as DeckList;
    expect(bannedCards(deck, catalog).sort()).toEqual(["Tarbaby Jack (G3)", "Temptation of Greater Power"]);
    const clean = { ...deck, crypt: [], library: ["Blood Doll"] } as unknown as DeckList;
    expect(bannedCards(clean, catalog)).toEqual([]);
  });

  it("refuses a half deck at a tournament-legal table, and waits for the catalogue", () => {
    const half = supportedPrecons().find((p) => p.halfDeck)!;
    const config = { ...defaultTable("Aaron"), seed: 1 };
    config.seats[1]!.deck = { kind: "precon", set: half.set, name: half.name };
    // The control: an ordinary table deals it.
    expect(buildTable(config, catalog).problems).toEqual([]);
    const legal = buildTable({ ...config, legalDecks: true }, catalog);
    expect(legal.setup).toBeNull();
    expect(legal.problems.some((p) => p.seat === config.seats[1]!.name && /crypt has/.test(p.problem))).toBe(true);
    const loading = buildTable({ ...config, legalDecks: true });
    expect(loading.problems.map((p) => p.problem)).toContain("loading the card list for tournament-legal decks");
  });
});

describe("the transport's time limit (§9.4.4)", () => {
  afterEach(() => vi.useRealTimers());
  const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };

  it("calls time once at zero, through the table command, and a save keeps the time used", () => {
    vi.useFakeTimers();
    const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40, tournament: { timeLimitMs: 60_000 } };
    const t = new LocalTransport({ setup });
    expect(t.timeLeft()).toEqual({ ms: 60_000, running: true });
    vi.advanceTimersByTime(20_000);
    expect(t.history.snapshot().timeUsedMs).toBe(20_000);
    vi.advanceTimersByTime(40_000);
    expect(t.view().eventLog.some((e) => e.type === "TimeCalled")).toBe(true);
    expect(t.view().commandLog.filter((c) => c.option === "table:timeUp")).toHaveLength(1);
    expect(t.timeLeft()).toEqual({ ms: 0, running: false });
    t.close();
  });

  it("resumes a save's clock where it was", () => {
    vi.useFakeTimers();
    const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40, tournament: { timeLimitMs: 60_000 } };
    const t = new LocalTransport({ setup, timeUsedMs: 59_000 });
    expect(t.timeLeft()?.ms).toBe(1_000);
    vi.advanceTimersByTime(1_000);
    expect(t.view().eventLog.some((e) => e.type === "TimeCalled")).toBe(true);
    t.close();
  });

  it("fires nothing once the table is closed", () => {
    vi.useFakeTimers();
    const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40, tournament: { timeLimitMs: 1_000 } };
    const t = new LocalTransport({ setup });
    t.close();
    vi.advanceTimersByTime(5_000);
    expect(t.view().eventLog.some((e) => e.type === "TimeCalled")).toBe(false);
  });

  it("has no clock and saves no time without a limit", () => {
    const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
    const t = new LocalTransport({ setup });
    expect(t.timeLeft()).toBeNull();
    expect(t.history.snapshot().timeUsedMs).toBeUndefined();
  });
});
