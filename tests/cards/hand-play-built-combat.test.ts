/**
 * Built combat cards, and cards with two types, played by hand
 * (docs/hand-play-built-cards-design.md, step 5 of §11): one scenario for
 * each family, the limits that both versions share (§6), the switch going
 * off in the middle of a combat (§7), and saves, replays, and undo. The loop
 * over every such card is in `hand-play-built-registry.test.ts`.
 *
 * Alice's A1 rushes Bob's B1, both with strength 1 and 6 blood, unless a
 * test says otherwise. "X" is the card that a test is about.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameEvent, GameState, MinionState, PermanentInPlay, VtesEngine } from "../../src/engine/index.ts";
import { HAND_PLAY_OFF, HAND_PLAY_ON, currentStealth, playedByHand } from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import type { PlayOption, Walk } from "./by-hand-fixture.ts";
import { builtOf, byHandOf, engineOf, fork, stepUntil, tableFor, walkTo, whereIs, windowOf } from "./by-hand-fixture.ts";

const minion = (s: GameState, id: string): MinionState => {
  const m = s.seats.flatMap((x) => x.minions).find((y) => y.id === id);
  if (!m) throw new Error(`no ${id}`);
  return m;
};
const seatOf = (s: GameState, id: string) => s.seats.find((x) => x.id === id)!;
const combat = (e: VtesEngine): CombatFrame => {
  const f = e.state.frames.find((x) => x.kind === "combat");
  if (f?.kind !== "combat") throw new Error("no combat");
  return f;
};
const inCombat = (e: VtesEngine): boolean => e.state.frames.some((f) => f.kind === "combat");
const ids = (e: VtesEngine): string[] => (e.decision()?.options ?? []).map((o) => o.id);
const offers = (e: VtesEngine, want: RegExp): boolean => ids(e).some((x) => want.test(x));
const events = <T extends GameEvent["type"]>(e: VtesEngine, type: T) =>
  e.state.eventLog.filter((x): x is Extract<GameEvent, { type: T }> => x.type === type);

/** Which ways of playing `name` the decision has. */
const versions = (e: VtesEngine, name: string): string[] => [
  ...(builtOf(e.decision(), name).length > 0 ? ["built"] : []),
  ...(byHandOf(e.decision(), name).length > 0 ? ["byHand"] : []),
];

type Side = "Alice" | "Bob";
interface Fight {
  holder?: Side;
  alice?: string[];
  bob?: string[];
  moves?: RegExp[];
  fix?: (s: GameState) => void;
}

/** The first decision of that combat where `found` holds. */
function fight(name: string, found: (e: VtesEngine) => boolean, { holder = "Alice", alice = [], bob = [], moves = [], fix }: Fight = {}): VtesEngine {
  const walk: Walk = {
    holder,
    start: /^play:Bum's Rush:\w+:A1:B1:/,
    also: "Bum's Rush",
    extra: { Alice: alice, Bob: bob },
    moves,
    ...(fix ? { fix } : {}),
  };
  const at = walkTo(name, walk, (dp) => found({ decision: () => dp } as VtesEngine));
  if (!at) throw new Error(`${name}: the combat never gets there`);
  return fork(at);
}

/** …where `name` is offered by hand, by the option that `want` takes. */
const offered = (name: string, want: (o: PlayOption) => boolean = () => true, more: Fight = {}): VtesEngine =>
  fight(name, (e) => byHandOf(e.decision(), name).some(want), more);

function choose(e: VtesEngine, want: RegExp): void {
  const id = ids(e).find((x) => want.test(x));
  if (!id) throw new Error(`${want} isn't offered: ${ids(e).join(", ")}`);
  e.choose(id);
}
/** Choose each as it's offered, with quiet answers until then. */
function go(e: VtesEngine, ...wants: RegExp[]): void {
  for (const want of wants) {
    if (!stepUntil(e, () => offers(e, want))) throw new Error(`never offered ${want}: ${ids(e).join(", ")}`);
    choose(e, want);
  }
}
/** Play `name` by hand, up to its window. */
function open(e: VtesEngine, name: string, want: (o: PlayOption) => boolean = () => true): void {
  const o = byHandOf(e.decision(), name).find(want);
  if (!o) throw new Error(`${name} isn't offered by hand: ${ids(e).join(", ")}`);
  e.choose(o.id);
  expect(stepUntil(e, () => windowOf(e, name) !== null), `${name}: no window`).toBe(true);
}
const escape = (s: string): string => s.replace(/[+]/g, "\\+");
const tool = (e: VtesEngine, ...tools: string[]): void => tools.forEach((t) => choose(e, new RegExp(`:hand:${escape(t)}$`)));
const hasTool = (e: VtesEngine, t: string): boolean => offers(e, new RegExp(`:hand:${escape(t)}$`));
const settle = (e: VtesEngine): void => {
  expect(stepUntil(e, () => e.state.frames.length === 1), ids(e).join(", ")).toBe(true);
};
const blood = (e: VtesEngine, id: string): number => minion(e.state, id).blood;
const superior = (o: PlayOption): boolean => o.mode === "superior";
const basic = (o: PlayOption): boolean => o.mode !== "superior";

const wear = (to: string, id: string, name: string) => (s: GameState): void => {
  const h = testRegistry[name]!;
  const p: PermanentInPlay = { card: { id, name }, locked: false, usedThisPhase: false, statics: h.permanentStatics ?? {}, tags: h.permanentTags ?? [] };
  minion(s, to).attached.push(p);
};
const SHOOT = /^ability:\.44 Magnum:gun:.*strike$/;

describe("strikes", () => {
  it("the strike is what its player shapes, once, at the printed cost, and nothing built with it", () => {
    const e = offered("Roundhouse", superior);
    expect(combat(e).step).toBe("chooseStrike");
    open(e, "Roundhouse", superior);
    expect(combat(e).strikes.acting).toBeNull();
    // The combat waits for Done.
    expect(e.decision()!.seat).toBe("Alice");
    expect(offers(e, /^(pass|strike:hand)$/)).toBe(false);
    tool(e, "strike:amount:+1", "strike:amount:+1", "done");
    expect(combat(e).strikes.acting).toMatchObject({ source: "card", name: "Roundhouse", handBonus: 2 });
    settle(e);
    // 1 strength + 2, as the player said; B1 struck back for 1.
    expect(blood(e, "B1")).toBe(3);
    expect(blood(e, "A1")).toBe(5);
    expect(whereIs(e.state, "X")).toEqual(["ashHeap Alice"]);
  });

  it("isn't offered once that side has chosen, or to the other side", () => {
    const e = offered("Roundhouse", superior);
    choose(e, /^strike:hand$/);
    expect(e.decision()!.seat).toBe("Bob");
    expect(versions(e, "Roundhouse")).toEqual([]);
    let seen = false;
    stepUntil(e, () => {
      seen ||= versions(e, "Roundhouse").length > 0;
      return !inCombat(e);
    });
    expect(seen).toBe(false);
  });

  it("only a hand strike under Immortal Grapple: for the card, and for the tool", () => {
    const more: Fight = { bob: ["Immortal Grapple"], moves: [/^play:Immortal Grapple:basic:B1:Bx0$/] };
    const at = (e: VtesEngine): boolean => e.decision()!.window === "combat.chooseStrike" && e.decision()!.seat === "Alice";
    // Neither version of a strike that isn't a hand strike.
    expect(versions(fight("Body Flare", at, more), "Body Flare")).toEqual([]);
    expect(versions(fight("Body Flare", at), "Body Flare")).toEqual(["built", "byHand"]);
    const e = fight("Roundhouse", at, more);
    expect(versions(e, "Roundhouse")).toEqual(["built", "byHand"]);
    open(e, "Roundhouse");
    for (const k of ["damage", "dodge", "ends", "steal"]) expect(hasTool(e, `strike:kind:${k}`), k).toBe(false);
  });

  it("a dodge by hand dodges", () => {
    const e = offered("Dodge");
    open(e, "Dodge");
    tool(e, "strike:kind:dodge", "done");
    settle(e);
    expect([blood(e, "A1"), blood(e, "B1")]).toEqual([6, 6]);
  });

  it("names the part of the line that no tool does, and only that line's", () => {
    const e = offered("Scorpion Sting", superior);
    const other = fork(e);
    open(e, "Scorpion Sting", superior);
    expect(windowOf(e, "Scorpion Sting")!.params["cantDo"]).toBe("As above, and this strike cannot be dodged.");
    open(other, "Scorpion Sting", basic);
    expect(windowOf(other, "Scorpion Sting")!.params["cantDo"]).toBeUndefined();
  });
});

describe("a strike card played for its maneuver", () => {
  const atRange = (o: PlayOption): boolean => o.mode === "basic";

  it("is held from Done, makes the maneuver, and is the only strike left to choose", () => {
    const e = offered("Thrown Gate", atRange);
    expect(combat(e).step).toBe("range");
    open(e, "Thrown Gate", atRange);
    tool(e, "strike:kind:damage", "strike:ranged");
    // The combat hasn't moved yet.
    expect(combat(e).range).toBe("close");
    tool(e, "done");
    expect(combat(e).range).toBe("long");
    expect(combat(e).strikes.acting).toBeNull();
    expect(combat(e).committedStrike.acting).toBe("X");
    // Bob answers the maneuver before anything else.
    expect(e.decision()!.seat).toBe("Bob");
    expect(stepUntil(e, () => e.decision()!.window === "combat.chooseStrike")).toBe(true);
    expect(ids(e).filter((x) => x.startsWith("strike:"))).toEqual(["strike:card"]);
    settle(e);
    // B1's hand strike doesn't reach.
    expect([blood(e, "A1"), blood(e, "B1")]).toEqual([6, 5]);
    expect(events(e, "CardPlayed").filter((x) => x.cardId === "X")).toHaveLength(1);
  });

  it("bars a second one that round, whichever version either is", () => {
    for (const of of [builtOf, byHandOf]) {
      const e = offered("Thrown Gate", atRange, { alice: ["Mercury's Arrow"], bob: ["Fake Out"] });
      // The control: it's there now.
      expect(versions(e, "Mercury's Arrow")).toEqual(["built", "byHand"]);
      e.choose(of(e.decision(), "Thrown Gate").find(atRange)!.id);
      if (of === byHandOf) go(e, /:hand:done$/);
      go(e, /^play:Fake Out:basic:B1:Bx0$/);
      expect(stepUntil(e, () => e.decision()!.seat === "Alice" && e.decision()!.window === "combat.range")).toBe(true);
      expect(versions(e, "Mercury's Arrow")).toEqual([]);
    }
  });

  it("makes no maneuver if the combat ends first", () => {
    const e = offered("Thrown Gate", atRange);
    open(e, "Thrown Gate", atRange);
    tool(e, "endcombat");
    if (windowOf(e, "Thrown Gate")) {
      expect(hasTool(e, "strike:kind:dodge")).toBe(false);
      tool(e, "done");
    }
    settle(e);
    expect(events(e, "StrikeChosen")).toEqual([]);
    expect([blood(e, "A1"), blood(e, "B1")]).toEqual([6, 6]);
  });
});

describe("maneuvers and presses", () => {
  it("a maneuver by hand is a credit, which its player still spends", () => {
    const e = offered("Fake Out", undefined, { fix: () => {} });
    const before = structuredClone(combat(e).maneuverCredits);
    open(e, "Fake Out");
    expect(combat(e).maneuverCredits).toEqual(before);
    tool(e, "maneuver:A1", "done");
    expect(combat(e).maneuverCredits.acting).toBe(before.acting + 1);
    expect(combat(e).range).toBe("close");
    go(e, /^maneuver:credit$/);
    expect(combat(e).range).toBe("long");
  });

  it("a maneuver that only goes one way isn't offered the other way", () => {
    const LONG: Fight = { alice: ["Fake Out"], moves: [/^play:Fake Out:basic:A1:Ax0$/] };
    const mine = (e: VtesEngine): boolean => e.decision()!.window === "combat.range" && e.decision()!.seat === "Alice";
    expect(versions(fight("Backstep", mine), "Backstep")).toEqual(["built", "byHand"]);
    const e = fight("Backstep", mine, { ...LONG, bob: [] });
    go(e, /^play:Fake Out:basic:A1:Ax0$/);
    expect(stepUntil(e, () => mine(e))).toBe(true);
    expect(combat(e).range).toBe("long");
    expect(versions(e, "Backstep")).toEqual([]);
  });

  it("a press by hand: one option, a credit, and another round when it's spent", () => {
    const e = offered("Boxed In");
    expect(byHandOf(e.decision(), "Boxed In")).toHaveLength(1);
    open(e, "Boxed In");
    tool(e, "press:A1", "done");
    expect(combat(e).willContinue).not.toBe(true);
    go(e, /^press:continue/);
    expect(stepUntil(e, () => !inCombat(e) || combat(e).round === 2)).toBe(true);
    expect(combat(e).round).toBe(2);
  });

  it("a press that only ends combat waits for one that continues it", () => {
    const mine = (e: VtesEngine): boolean => e.decision()!.window === "combat.press" && e.decision()!.seat === "Alice";
    expect(versions(fight("Open Grate", mine), "Open Grate")).toEqual([]);
    const e = offered("Open Grate", undefined, { bob: ["Boxed In"], moves: [/^play:Boxed In:basic:B1:continue:Bx0$/] });
    expect(versions(e, "Open Grate")).toEqual(["built", "byHand"]);
    open(e, "Open Grate");
    tool(e, "press:A1", "done");
    choose(e, /^press:end/);
    settle(e);
    expect(events(e, "CombatBegan")).toHaveLength(1);
    expect(events(e, "StrikeChosen")).toHaveLength(2);
  });
});

describe("prevention", () => {
  it("prevents what its player says, for the minion taking the damage only", () => {
    const e = offered("Skin of Rock", superior);
    expect(combat(e).pendingDamage[0]!.minion).toBe("A1");
    const early = fight("Skin of Rock", (x) => x.decision()!.window === "combat.chooseStrike");
    expect(versions(early, "Skin of Rock")).toEqual([]);
    open(e, "Skin of Rock", superior);
    expect(combat(e).pendingDamage[0]!.amount).toBe(1);
    tool(e, "prevent:A1:+1");
    expect(hasTool(e, "prevent:B1:+1")).toBe(false);
    go(e, /:hand:done$/);
    settle(e);
    expect(blood(e, "A1")).toBe(6);
    expect(blood(e, "B1")).toBe(5);
  });

  it("Hidden Strength: X is the card's cost, so it's chosen and paid as it's played", () => {
    const e = offered("Hidden Strength", basic);
    const xs = byHandOf(e.decision(), "Hidden Strength").filter(basic);
    expect(new Set(xs.map((o) => o.params["x"])).size).toBe(xs.length);
    expect(Math.max(...xs.map((o) => Number(o.params["x"])))).toBe(6);
    open(e, "Hidden Strength", (o) => basic(o) && o.params["x"] === "2");
    expect(blood(e, "A1")).toBe(4);
    expect(combat(e).pendingDamage[0]!.amount).toBe(1);
  });

  it("a card that can't prevent this damage isn't offered in either version", () => {
    // "Damage from this strike cannot be prevented by cards requiring
    // Fortitude": the by-hand version of a Fortitude card is one.
    const e = fight("Skin of Rock", (x) => x.decision()!.window === "combat.damageResolution" && x.decision()!.seat === "Alice", {
      bob: ["Soul Burn"],
      moves: [/^play:Soul Burn:basic:B1:Bx0$/],
    });
    expect(versions(e, "Skin of Rock")).toEqual([]);
  });

  it("by a vampire outside the combat: the tool is for the minion that was chosen", () => {
    const e = offered("Martyr's Resilience", (o) => o.params["victim"] === "A1");
    open(e, "Martyr's Resilience", (o) => o.minion === "A2" && o.params["victim"] === "A1");
    expect(windowOf(e, "Martyr's Resilience")!.params["combatant"]).toBe("A1");
    tool(e, "prevent:A1:+1");
    if (windowOf(e, "Martyr's Resilience")) tool(e, "done");
    settle(e);
    expect(blood(e, "A1")).toBe(6);
  });
});

describe("additional strikes", () => {
  it("one limited source each round, counted across both versions", () => {
    const mine = (e: VtesEngine): boolean => e.decision()!.window === "combat.chooseStrike" && e.decision()!.seat === "Alice";
    // Built first, then by hand.
    const a = fight("Blur", mine, { alice: ["Side Strike"] });
    expect(versions(a, "Blur")).toEqual(["built", "byHand"]);
    go(a, /^play:Side Strike:superior:A1:Ax0$/);
    expect(stepUntil(a, () => mine(a))).toBe(true);
    expect(versions(a, "Blur")).toEqual([]);
    // By hand first, then built.
    const b = fight("Blur", mine, { alice: ["Side Strike"] });
    open(b, "Blur", superior);
    tool(b, "strikes:A1:+1:limited");
    expect(hasTool(b, "strikes:A1:+1:limited")).toBe(false);
    tool(b, "strikes:A1:+1", "done");
    expect(mine(b)).toBe(true);
    expect(builtOf(b.decision(), "Side Strike").filter(superior)).toEqual([]);
    expect(byHandOf(b.decision(), "Side Strike").filter(superior)).toEqual([]);
    expect(builtOf(b.decision(), "Side Strike").filter(basic)).toHaveLength(1);
    settle(b);
    // Its own strike, and 2 more.
    expect(blood(b, "B1")).toBe(3);
  });
});

describe("the end of combat", () => {
  it("strike: combat ends, before the other strike", () => {
    const e = offered("Majesty", basic);
    open(e, "Majesty", basic);
    tool(e, "strike:kind:ends", "done");
    settle(e);
    // Its cost, and no damage to either.
    expect([blood(e, "A1"), blood(e, "B1")]).toEqual([5, 6]);
    expect(events(e, "DamageInflicted")).toEqual([]);
    // "…and unlock this vampire" is the superior line, and isn't done here.
    expect(minion(e.state, "A1").locked).toBe(true);
  });

  it("Torrent: the action continues as if unblocked, only if its player says so", () => {
    for (const on of [true, false]) {
      const at = walkTo("Torrent", { holder: "Alice", start: "bleed:A1", block: true }, (dp) => byHandOf(dp, "Torrent").some(superior))!;
      const e = fork(at);
      const pool = seatOf(e.state, "Bob").pool;
      open(e, "Torrent", superior);
      expect(hasTool(e, "asifunblocked")).toBe(false);
      tool(e, "strike:kind:ends");
      if (on) tool(e, "asifunblocked");
      tool(e, "done");
      settle(e);
      expect(seatOf(e.state, "Bob").pool).toBe(on ? pool - 1 : pool);
    }
  });

  it("Oubliette: the opposing minion burns 1 after combat ends, in a window that only does that", () => {
    const e = offered("Oubliette", superior);
    open(e, "Oubliette", superior);
    tool(e, "strike:kind:ends", "done");
    expect(stepUntil(e, () => windowOf(e, "Oubliette") !== null)).toBe(true);
    expect(blood(e, "B1")).toBe(6);
    const tools = ids(e);
    expect(tools).toHaveLength(2);
    choose(e, /:hand:blood:B1:-1$/);
    // Up to 1, so only Done is left.
    if (windowOf(e, "Oubliette")) {
      expect(ids(e)).toHaveLength(1);
      tool(e, "done");
    }
    settle(e);
    expect(blood(e, "B1")).toBe(5);
  });

  it("a card with a price in blood is offered without it: the burn is its player's", () => {
    // "Strike: this vampire burns 1 blood to end combat." Its cost is 0.
    const e = offered("Preternatural Evasion", superior, { fix: (s) => void (minion(s, "A1").blood = 1) });
    expect(builtOf(e.decision(), "Preternatural Evasion").some(superior)).toBe(true);
    open(e, "Preternatural Evasion", superior);
    expect(blood(e, "A1")).toBe(1);
    tool(e, "blood:A1:-1", "strike:kind:ends", "done");
    expect(blood(e, "A1")).toBe(0);
  });
});

describe("guns and range", () => {
  const armed: Fight = { fix: wear("A1", "gun", ".44 Magnum"), moves: [SHOOT] };

  it("one ammo card on a gun each combat, across both versions, and the by-hand one adds nothing", () => {
    for (const of of [builtOf, byHandOf]) {
      const e = offered("Manstopper Rounds", undefined, { ...armed, alice: ["Scattershot", "Boxed In"], moves: [SHOOT] });
      expect(combat(e).step).toBe("beforeResolution");
      expect(versions(e, "Scattershot")).toEqual(["built", "byHand"]);
      e.choose(of(e.decision(), "Manstopper Rounds")[0]!.id);
      if (of === byHandOf) go(e, /:hand:done$/);
      expect(stepUntil(e, () => combat(e).ammo["gun"] !== undefined), of.name).toBe(true);
      expect(stepUntil(e, () => e.decision()!.seat === "Alice" && e.decision()!.window !== "card.asPlayed")).toBe(true);
      expect(versions(e, "Scattershot")).toEqual([]);
      // …nor in the next round.
      go(e, /^play:Boxed In:basic:A1:continue:Ax1$/, SHOOT);
      let again = false;
      stepUntil(e, () => {
        again ||= versions(e, "Scattershot").length > 0;
        return !inCombat(e);
      });
      expect(again).toBe(false);
      // 2 damage from the gun, twice; the built card's +1 is only its own.
      const shots = events(e, "DamageInflicted").filter((x) => x.minion === "B1").map((x) => x.amount);
      expect(shots).toEqual(of === byHandOf ? [2, 2] : [3, 3]);
    }
  });

  it("no gun strike, no ammo card; and not the first time for Glaser Rounds", () => {
    const seen = (name: string, more: Fight): boolean => {
      try {
        offered(name, undefined, more);
        return true;
      } catch {
        return false;
      }
    };
    expect(seen("Manstopper Rounds", { fix: wear("A1", "gun", ".44 Magnum") })).toBe(false);
    expect(seen("Glaser Rounds", armed)).toBe(false);
    expect(seen("Glaser Rounds", { ...armed, alice: ["Boxed In"], moves: [SHOOT, /^play:Boxed In:basic:A1:continue:Ax0$/, SHOOT] })).toBe(true);
  });

  it("only usable at long range, in either version", () => {
    const mine = (e: VtesEngine): boolean => e.decision()!.window === "combat.chooseStrike" && e.decision()!.seat === "Alice";
    expect(versions(fight("Thrown Sewer Lid", mine), "Thrown Sewer Lid")).toEqual([]);
    const e = fight("Thrown Sewer Lid", mine, { alice: ["Fake Out"], moves: [/^play:Fake Out:basic:A1:Ax0$/] });
    expect(versions(e, "Thrown Sewer Lid")).toEqual(["built", "byHand"]);
  });

  it("not in the first round, in either version", () => {
    const mine = (e: VtesEngine): boolean => e.decision()!.window === "combat.chooseStrike" && e.decision()!.seat === "Alice";
    const e = fight("Walk of Flame", mine, { alice: ["Boxed In"] });
    expect(versions(e, "Walk of Flame")).toEqual([]);
    choose(e, /^strike:hand$/);
    go(e, /^play:Boxed In:basic:A1:continue:Ax0$/);
    expect(stepUntil(e, () => mine(e))).toBe(true);
    expect(combat(e).round).toBe(2);
    expect(versions(e, "Walk of Flame")).toEqual(["built", "byHand"]);
  });
});

describe("limits that both versions share", () => {
  /** Play X one way, then ask how the second copy can be played. */
  function second(name: string, of: typeof builtOf, want: (o: PlayOption) => boolean, more: Fight = {}): { e: VtesEngine; seen: () => string[] } {
    const e = offered(name, want, { ...more, fix: (s) => {
      seatOf(s, "Alice").hand.push({ id: "X2", name });
      more.fix?.(s);
    } });
    const first = of(e.decision(), name).find((o) => want(o) && o.card === "X");
    e.choose(first!.id);
    if (of === byHandOf) go(e, /:hand:done$/);
    return {
      e,
      seen: () => {
        const found = new Set<string>();
        stepUntil(e, () => {
          for (const o of e.decision()?.options ?? []) if (o.kind === "playCard" && o.name === name && want(o)) found.add(playedByHand(o.params) ? "byHand" : "built");
          return !inCombat(e) || combat(e).round > 1;
        });
        return [...found].sort();
      },
    };
  }

  it.each([
    ["Carrion Crows", "each combat"],
    ["Immortal Grapple", "each round"],
    ["Quickness", "each round"],
  ] as const)("%s: one %s", (name, _limit) => {
    for (const of of [builtOf, byHandOf]) expect(second(name, of, basic).seen(), of.name).toEqual([]);
  });

  it("each round is each round: the next one offers it again", () => {
    for (const of of [builtOf, byHandOf]) {
      const { e } = second("Immortal Grapple", of, basic, { alice: ["Boxed In"] });
      go(e, /^play:Boxed In:basic:A1:continue:Ax0$/);
      expect(stepUntil(e, () => combat(e).round === 2 && versions(e, "Immortal Grapple").length > 0)).toBe(true);
      expect(versions(e, "Immortal Grapple")).toEqual(["built", "byHand"]);
    }
  });

  it("a limit at superior counts superior plays of both versions, and no basic ones", () => {
    for (const of of [builtOf, byHandOf]) {
      expect(second("Sideslip", of, superior, { bob: ["Pursuit"], moves: [] }).seen(), of.name).toEqual([]);
      expect(second("Aura Reading", of, superior).seen(), of.name).toEqual([]);
      expect(second("Aura Reading", of, basic).seen(), of.name).toEqual(["built", "byHand"]);
    }
  });

  it("one aim each strike, of any name, and the by-hand one does nothing to the strike", () => {
    for (const of of [builtOf, byHandOf]) {
      const e = offered("Target Head", undefined, { alice: ["Target Vitals"] });
      expect(versions(e, "Target Vitals")).toEqual(["built", "byHand"]);
      e.choose(of(e.decision(), "Target Head")[0]!.id);
      if (of === byHandOf) go(e, /:hand:done$/);
      expect(stepUntil(e, () => e.decision()!.window === "combat.chooseStrike" && e.decision()!.seat === "Alice")).toBe(true);
      expect(versions(e, "Target Vitals")).toEqual([]);
      settle(e);
      expect(blood(e, "B1"), of.name).toBe(of === byHandOf ? 5 : 3);
    }
  });

  it("the opposing minion can still pay the printed price to cancel an aim played by hand", () => {
    const e = offered("Target Head", undefined, { bob: ["Boxed In"] });
    e.choose(byHandOf(e.decision(), "Target Head")[0]!.id);
    expect(stepUntil(e, () => e.decision()!.seat === "Bob")).toBe(true);
    expect(ids(e).length).toBeGreaterThan(1);
    choose(e, /^(?!pass$)(?!play:)/);
    // The price is a combat card from Bob's hand.
    expect(whereIs(e.state, "Bx0")).toEqual(["ashHeap Bob"]);
    settle(e);
    expect(windowOf(e, "Target Head")).toBeNull();
    expect(events(e, "HandToolUsed")).toEqual([]);
    expect(blood(e, "B1")).toBe(5);
  });
});

describe("the end of a round, and of combat", () => {
  it("Taste of Vitae: at the end of a round, once each round, and its player gains the blood", () => {
    const e = offered("Taste of Vitae");
    expect(combat(e).step).toBe("endOfRound");
    open(e, "Taste of Vitae");
    const now = blood(e, "A1");
    // The combat tools are gone: nothing is left to strike or prevent.
    expect(hasTool(e, "endcombat")).toBe(false);
    expect(hasTool(e, "maneuver:A1")).toBe(false);
    tool(e, "blood:A1:+1", "done");
    expect(blood(e, "A1")).toBe(now + 1);
    settle(e);
    expect(events(e, "CombatEnded")).toHaveLength(1);
  });

  it("Disarm enters as built: on the loser, who goes to torpor", () => {
    const strong: Fight = { fix: (s) => void (minion(s, "A1").strength = 3) };
    const e = offered("Disarm", basic, strong);
    e.choose(byHandOf(e.decision(), "Disarm").find(basic)!.id);
    settle(e);
    expect(whereIs(e.state, "X")).toEqual(["on B1"]);
    expect(minion(e.state, "B1").inTorpor).toBe(true);
    expect(events(e, "HandToolUsed")).toEqual([]);
    // Not by the vampire that inflicted less, in either version.
    expect(() => offered("Disarm", basic, { holder: "Bob", ...strong })).toThrow();
  });

  it("Psyche!: no combat is queued by itself, and the window says what's left", () => {
    const e = offered("Psyche!", superior);
    open(e, "Psyche!", superior);
    expect(windowOf(e, "Psyche!")!.params["cantDo"]).toContain("Queue a combat with the opposing minion.");
    tool(e, "done");
    settle(e);
    expect(events(e, "CombatBegan")).toHaveLength(1);
  });

  it("Telepathic Tracking: no new round by itself, and not after a press to continue", () => {
    const e = offered("Telepathic Tracking", superior);
    expect(combat(e).willContinue).not.toBe(true);
    open(e, "Telepathic Tracking", superior);
    tool(e, "done");
    settle(e);
    expect(events(e, "StrikeChosen")).toHaveLength(2);
  });

  it("an about-to-end card played by hand bars a would-end card, as the built one does", () => {
    // "Effects that are played when a combat 'would end' cannot be played
    // afterwards" [ANK 20191219].
    for (const of of [builtOf, byHandOf]) {
      const e = offered("Hunting the Quarry", basic, { alice: ["Telepathic Tracking"] });
      expect(builtOf(e.decision(), "Telepathic Tracking").some(superior)).toBe(true);
      e.choose(of(e.decision(), "Hunting the Quarry").find(basic)!.id);
      let seen = false;
      stepUntil(e, () => {
        seen ||= versions(e, "Telepathic Tracking").length > 0;
        return !inCombat(e);
      });
      expect(seen, of.name).toBe(false);
      expect(whereIs(e.state, "X")).toEqual(["on B1"]);
    }
  });
});

describe("combat cards that stay in play", () => {
  it("Darkness Within: it takes blood as built, and the maneuver is its player's", () => {
    const e = offered("Darkness Within", superior);
    const credits = combat(e).maneuverCredits.acting;
    open(e, "Darkness Within", superior);
    expect(whereIs(e.state, "X")).toHaveLength(1);
    expect(whereIs(e.state, "X")[0]).not.toMatch(/ashHeap/);
    expect(combat(e).maneuverCredits.acting).toBe(credits);
    tool(e, "maneuver:A1", "done");
    expect(combat(e).maneuverCredits.acting).toBe(credits + 1);
    settle(e);
    expect(whereIs(e.state, "X")).toEqual(["ashHeap Alice"]);
    // 1 from the hand strike, and 1 drained.
    expect(blood(e, "B1")).toBe(4);
  });

  it("Wall of Filth: a second one is barred, and the one in play works", () => {
    const e = offered("Wall of Filth", basic, { fix: (s) => void seatOf(s, "Alice").hand.push({ id: "X2", name: "Wall of Filth" }) });
    e.choose(byHandOf(e.decision(), "Wall of Filth").find((o) => basic(o) && o.card === "X")!.id);
    expect(stepUntil(e, () => e.decision()!.window !== "card.asPlayed" && e.decision()!.seat === "Alice")).toBe(true);
    expect(whereIs(e.state, "X")).toEqual(["on A1"]);
    expect(versions(e, "Wall of Filth")).toEqual([]);
    go(e, /^ability:Wall of Filth:X/);
    settle(e);
    // B1's strike is prevented, and A1's isn't.
    expect([blood(e, "A1"), blood(e, "B1")]).toEqual([6, 5]);
    expect(whereIs(e.state, "X")).toEqual(["ashHeap Alice"]);
  });

  it("Zip Gun strikes as the built one, and Bonecraft lands on the opposing minion", () => {
    const e = offered("Zip Gun");
    e.choose(byHandOf(e.decision(), "Zip Gun")[0]!.id);
    go(e, /^ability:Zip Gun:X:.*strike/);
    settle(e);
    expect(whereIs(e.state, "X")).toEqual(["on A1"]);
    const b = offered("Bonecraft", basic);
    b.choose(byHandOf(b.decision(), "Bonecraft").find(basic)!.id);
    settle(b);
    expect(whereIs(b.state, "X")).toEqual(["on B1"]);
    expect(events(b, "HandToolUsed")).toEqual([]);
  });
});

describe("cancels as a card is played", () => {
  /** Bob plays `theirs`, built or by hand, and Alice holds `name`. */
  const answer = (name: string, theirs: string, byHand: boolean, want?: (o: PlayOption) => boolean): VtesEngine =>
    offered(name, want, { bob: [theirs], moves: [new RegExp(`^play:${theirs}:basic:B1:${byHand ? "hand:" : ""}Bx0$`)] });

  it("[REFLEX]: a frenzy card played on this vampire, built or by hand, and no other card", () => {
    const reflex = (o: PlayOption): boolean => o.params["variant"] === "hand-reflex";
    for (const byHand of [false, true]) {
      const e = answer("Devil-Channel: Hands", "Drawing Out the Beast", byHand, reflex);
      expect(e.decision()!.window).toBe("card.asPlayed");
      open(e, "Devil-Channel: Hands", reflex);
      expect(windowOf(e, "Devil-Channel: Hands")!.params["cantDo"]).toBeUndefined();
      tool(e, "cancel", "done");
      expect(stepUntil(e, () => !e.state.frames.some((f) => f.kind === "cardPlay"))).toBe(true);
      expect(windowOf(e, "Drawing Out the Beast"), "the canceled card has a window").toBeNull();
      expect(minion(e.state, "A1").strength).toBe(1);
      settle(e);
      expect(events(e, "HandToolUsed").map((x) => x.tool)).toEqual(["cancel"]);
      expect(blood(e, "B1")).toBe(5);
    }
    expect(() => answer("Devil-Channel: Hands", "Immortal Grapple", false, reflex)).toThrow();
  });

  it("[REFLEX] on a card that isn't a combat card", () => {
    const reflex = (o: PlayOption): boolean => o.params["variant"] === "hand-reflex";
    for (const name of ["Devil-Channel: Throat", "Predator's Mastery", "Unseen Hibernation"]) {
      const e = answer(name, "Drawing Out the Beast", false, reflex);
      open(e, name, reflex);
      expect(hasTool(e, "cancel"), name).toBe(true);
      tool(e, "done");
      settle(e);
    }
  });

  it("nothing is canceled if its player doesn't", () => {
    const e = answer("Death Seeker", "Carrion Crows", false);
    open(e, "Death Seeker");
    tool(e, "done");
    settle(e);
    // The crows' 1R, and B1's strike.
    expect(events(e, "DamageInflicted").filter((x) => x.minion === "A1").reduce((n, x) => n + x.amount, 0)).toBe(2);
  });

  it("a card by hand is what its line prints, to the cards that answer it", () => {
    for (const byHand of [false, true]) {
      // "Cancel a grapple card", "a combat card … that would restrict this
      // anarch's choice of strikes", and "the opposing minion's strike card".
      for (const [name, theirs, want] of [
        ["Disengage", "Immortal Grapple", (o: PlayOption) => o.params["variant"] === "hand-cancel"],
        ["Groundfighting", "Immortal Grapple", (o: PlayOption) => o.params["variant"] === "hand-cancel"],
        ["Anticipation", "Roundhouse", superior],
      ] as const) {
        const e = answer(name, theirs, byHand, want);
        expect(builtOf(e.decision(), name).length, `${name}, ${byHand}`).toBeGreaterThan(0);
        open(e, name, want);
        tool(e, "cancel", "done");
        settle(e);
        expect(windowOf(e, theirs)).toBeNull();
        expect(events(e, "StrikeChosen"), name).toHaveLength(2);
      }
      // …and not to a card that isn't one.
      expect(() => answer("Disengage", "Carrion Crows", byHand, (o) => o.params["variant"] === "hand-cancel")).toThrow();
      expect(() => answer("Anticipation", "Immortal Grapple", byHand, superior)).toThrow();
    }
  });
});

describe("a block and its combat, canceled", () => {
  const blocked = (name: string, fix?: (s: GameState) => void): VtesEngine | null =>
    walkTo(name, { holder: "Alice", start: "bleed:A1", block: true, ...(fix ? { fix } : {}) }, (dp) => byHandOf(dp, name).length > 0);
  const clans = (a: string, b: string) => (s: GameState): void => {
    minion(s, "A1").clan = a;
    minion(s, "B1").clan = b;
  };

  it("Clan Loyalty: only when blocked by the same clan, in the first window of that combat", () => {
    const e = fork(blocked("Clan Loyalty", clans("Brujah", "Brujah"))!);
    expect(combat(e)).toMatchObject({ step: "beforeRange", round: 1, fromBlock: true });
    expect(versions(e, "Clan Loyalty")).toEqual(["built", "byHand"]);
    expect(blocked("Clan Loyalty", clans("Brujah", "Toreador"))).toBeNull();
    // Not in the combat of a rush.
    expect(() => offered("Clan Loyalty", undefined, { fix: clans("Brujah", "Brujah") })).toThrow();
    open(e, "Clan Loyalty");
    expect(windowOf(e, "Clan Loyalty")!.params["cantDo"]).toMatch(/^Cancel the block and combat\. The action continues as normal/);
    expect(inCombat(e)).toBe(true);
    tool(e, "endcombat");
    if (windowOf(e, "Clan Loyalty")) tool(e, "done");
    settle(e);
    expect(events(e, "StrikeChosen")).toEqual([]);
    expect(events(e, "CombatCancelled")).toEqual([]);
  });

  it("Horrific Countenance: the blocker is unlocked by the tool, not by the card", () => {
    const e = fork(blocked("Horrific Countenance")!);
    open(e, "Horrific Countenance");
    expect(minion(e.state, "B1").locked).toBe(true);
    tool(e, "unlock:B1", "done");
    expect(minion(e.state, "B1").locked).toBe(false);
    expect(inCombat(e)).toBe(true);
    settle(e);
  });

  it("Blood Brother Ambush becomes the ally, as built, and leaves after the combat", () => {
    const e = fork(blocked("Blood Brother Ambush")!);
    e.choose(byHandOf(e.decision(), "Blood Brother Ambush")[0]!.id);
    expect(stepUntil(e, () => inCombat(e) && combat(e).acting === "X")).toBe(true);
    expect(combat(e).opposing).toBe("B1");
    settle(e);
    expect(whereIs(e.state, "X")).toEqual(["ashHeap Alice"]);
  });
});

describe("cards with two types", () => {
  it("each type in its own window: Deny presses in combat, and gives stealth to an action", () => {
    const press = offered("Deny", basic);
    expect(press.decision()!.window).toBe("combat.press");
    expect(byHandOf(press.decision(), "Deny").every(basic)).toBe(true);
    open(press, "Deny");
    expect(hasTool(press, "press:A1")).toBe(true);
    tool(press, "done");
    settle(press);

    // The built one waits until stealth is needed, and so does the tool.
    const at = walkTo("Deny", { holder: "Alice", start: "bleed:A1", block: true }, (dp) => builtOf(dp, "Deny").length > 0)!;
    expect(builtOf(at.decision(), "Deny").every(superior)).toBe(true);
    const e = fork(at);
    expect(byHandOf(e.decision(), "Deny").map((o) => o.mode)).toContain("superior");
    expect(byHandOf(e.decision(), "Deny").some(basic)).toBe(false);
    open(e, "Deny", superior);
    const af = e.state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    const before = currentStealth(e.state, af.actionId);
    expect(hasTool(e, "strike:kind:dodge")).toBe(false);
    tool(e, "stealth:+1");
    expect(currentStealth(e.state, af.actionId)).toBe(before + 1);
  });

  it("Swift Cover: a dodge, whose text names no icon for its type", () => {
    const e = offered("Swift Cover", basic);
    expect(byHandOf(e.decision(), "Swift Cover").some(superior)).toBe(false);
    open(e, "Swift Cover", basic);
    tool(e, "strike:kind:dodge", "done");
    settle(e);
    expect(blood(e, "A1")).toBeGreaterThanOrEqual(5);
    expect(events(e, "DamageInflicted")).toEqual([]);
  });

  it("Murmur of the False Will: a modifier for the one, a reaction for the other", () => {
    const mine = walkTo("Murmur of the False Will", { holder: "Alice", start: "bleed:A1" }, (dp) => byHandOf(dp, "Murmur of the False Will").length > 0)!;
    expect(byHandOf(mine.decision()).every((o) => o.mode === "basic")).toBe(true);
    const theirs = walkTo(
      "Murmur of the False Will",
      { holder: "Bob", start: "bleed:A1", fix: (s) => void Object.assign(minion(s, "A1"), { capacity: 3, blood: 2, title: null }) },
      (dp) => byHandOf(dp, "Murmur of the False Will").length > 0,
    )!;
    const e = fork(theirs);
    expect(byHandOf(e.decision()).every((o) => o.mode === "superior" && o.minion!.startsWith("B"))).toBe(true);
    open(e, "Murmur of the False Will", superior);
    expect(windowOf(e, "Murmur of the False Will")!.params["cantDo"]).toMatch(/^Change the target of the bleed/);
  });
});

describe("the cards left out", () => {
  it("Touch of Valeren and Monstrous Form: built, the combat line is free, and the card is nowhere", () => {
    // The fault that `misfiled` (byhand.ts) names. When this fails, both
    // cards can have their by-hand version.
    for (const [name, want] of [
      ["Touch of Valeren", (o: PlayOption) => o.params["variant"] === "combat" && o.mode === "basic"],
      ["Monstrous Form", basic],
    ] as const) {
      const e = fight(name, (x) => builtOf(x.decision(), name).some(want) && x.decision()!.window.startsWith("combat"));
      expect(byHandOf(e.decision(), name), name).toEqual([]);
      const before = blood(e, "A1");
      e.choose(builtOf(e.decision(), name).find(want)!.id);
      expect(blood(e, "A1"), name).toBe(before);
      settle(e);
      expect(whereIs(e.state, "X"), name).toEqual([]);
    }
  });
});

describe("the switch going off in the middle of a combat", () => {
  it("an open window, a held strike, and a credit all finish, and no more is offered", () => {
    const e = offered("Thrown Gate", basic, { alice: ["Boxed In", "Roundhouse"] });
    open(e, "Thrown Gate", basic);
    e.choose(HAND_PLAY_OFF);
    tool(e, "strike:kind:damage", "strike:amount:+1", "strike:ranged", "press:A1", "done");
    expect(combat(e).range).toBe("long");
    let offeredByHand = 0;
    const watch = (until: () => boolean): boolean =>
      stepUntil(e, () => {
        offeredByHand += byHandOf(e.decision()).length;
        return until();
      });
    expect(watch(() => offers(e, /^strike:card$/))).toBe(true);
    expect(watch(() => offers(e, /^press:continue/))).toBe(true);
    choose(e, /^press:continue/);
    expect(watch(() => combat(e).round === 2)).toBe(true);
    expect(watch(() => e.state.frames.length === 1)).toBe(true);
    expect(offeredByHand).toBe(0);
    expect(events(e, "DamageInflicted").filter((x) => x.minion === "B1")).not.toEqual([]);
  });
});

describe("saves, replays, and undo", () => {
  const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

  function start(): GameState {
    const state = tableFor("Thrown Gate", "Alice", null);
    seatOf(state, "Alice").hand.push(
      { id: "rush", name: "Bum's Rush" }, { id: "press", name: "Boxed In" }, { id: "wall", name: "Wall of Filth" },
      { id: "head", name: "Target Head" }, { id: "reflex", name: "Devil-Channel: Hands" },
    );
    seatOf(state, "Bob").hand.push(
      { id: "frenzy", name: "Drawing Out the Beast" }, { id: "skin", name: "Skin of Rock" }, { id: "dodge", name: "Dodge" },
    );
    return state;
  }

  it("a combat of by-hand and built cards replays to the same state from any step, and goes on from any save", () => {
    const engine = engineOf(start());
    engine.choose(HAND_PLAY_ON);
    const states: unknown[] = [];
    const keep = (): void => {
      engine.decision();
      states[engine.state.commandLog.length] = plain(engine.state);
    };
    const pick = (want: RegExp): void => {
      for (let i = 0; i < 100; i++) {
        keep();
        const id = ids(engine).find((x) => want.test(x));
        engine.choose(id ?? ids(engine).find((x) => x === "pass" || x === "strike:card" || x === "strike:hand") ?? ids(engine)[0]!);
        if (id) return;
      }
      throw new Error(`never offered ${want}`);
    };
    for (const want of [
      /^play:Bum's Rush:\w+:A1:B1:rush$/,
      /^play:Wall of Filth:basic:A1:hand:wall$/,
      /^play:Drawing Out the Beast:basic:B1:hand:frenzy$/,
      /^play:Devil-Channel: Hands:basic:A1:hand-reflex:reflex$/,
      /:hand:cancel$/, /:hand:done$/,
      /^play:Thrown Gate:basic:A1:hand:X$/,
      /:hand:strike:kind:damage$/, /:hand:strike:amount:\+1$/, /:hand:strike:ranged$/, /:hand:done$/,
      /^play:Skin of Rock:superior:B1:hand:skin$/, /:hand:prevent:B1:\+1$/,
    ]) pick(want);
    if (offers(engine, /:hand:done$/)) pick(/:hand:done$/);
    pick(/^play:Boxed In:basic:A1:hand:press$/);
    pick(/:hand:press:A1$/);
    pick(/:hand:done$/);
    engine.choose(HAND_PLAY_OFF);
    pick(/^press:continue/);
    pick(/^play:Dodge:basic:B1:dodge$/);
    for (let i = 0; i < 30 && inCombat(engine); i++) {
      keep();
      engine.choose(ids(engine).find((x) => x === "pass" || x === "strike:hand") ?? ids(engine)[0]!);
    }
    keep();
    expect(inCombat(engine)).toBe(false);

    const log = engine.state.commandLog.map((c) => c.option);
    const again = engineOf(start());
    let compared = 0;
    for (const [i, option] of log.entries()) {
      if (states[i]) {
        again.decision();
        // A replay of the first `i` commands is what an undo gives back.
        expect(plain(again.state), `after ${i} commands`).toEqual(states[i]);
        const saved = engineOf(JSON.parse(JSON.stringify(again.state)) as GameState);
        expect(ids(saved), `a save after ${i}`).toEqual(ids(again));
        for (const later of log.slice(i)) saved.choose(later);
        saved.decision();
        expect(plain(saved.state), `on from ${i}`).toEqual(states[log.length]);
        compared++;
      }
      again.choose(option);
    }
    again.decision();
    expect(plain(again.state)).toEqual(states[log.length]);
    expect(compared).toBeGreaterThan(30);
    expect(events(engine, "CardPlayed").filter((x) => x.byHand)).toHaveLength(6);
  });

  it("a table that never used the switch has no trace of it", () => {
    const engine = engineOf(start());
    expect(engine.registry).toBe(testRegistry);
    choose(engine, /^play:Bum's Rush:\w+:A1:B1:rush$/);
    let combatPlays = 0;
    for (let i = 0; i < 60 && engine.state.frames.length > 1; i++) {
      expect(byHandOf(engine.decision())).toEqual([]);
      const own = engine.decision()!.options.find((o) => o.kind === "playCard");
      if (own && inCombat(engine)) combatPlays++;
      engine.choose((own ?? engine.decision()!.options.find((o) => o.id === "pass") ?? engine.decision()!.options[0]!).id);
    }
    expect(combatPlays).toBeGreaterThan(2);
    expect(engine.state.handPlayBuilt).toBeUndefined();
    expect(JSON.stringify(engine.state)).not.toMatch(/byHand|forManeuver/);
  });
});
