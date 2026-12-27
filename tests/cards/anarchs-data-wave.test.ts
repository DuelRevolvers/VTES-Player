/**
 * Bundle H, wave H1 — the openings and their data vampires
 * (docs/anarchs-design.md §0.2, §1, §8.1): Suzanne Kadim (201328), Antonino
 * (200115), Chandler Hungerford (200265), David Morgan (200326), Katarina
 * (200761) and Ingrid Rossler (200634).
 *
 * No new engine code: each card is one static, so each test measures it
 * against a vampire with no ability in the same place.
 *
 * In every fixture it is Alice's turn; her prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { ActionFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { currentBleed, currentIntercept, currentStealth } from "../../src/engine/derived.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

const SUZANNE = "Suzanne Kadim (G3)";
const ANTONINO = "Antonino (G3)";
const CHANDLER = "Chandler Hungerford (G2)";
const DAVID = "David Morgan, The Scourge (G3)";
const KATARINA = "Katarina (G2)";
const INGRID = "Ingrid Rossler (G2)";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}

/** Step, preferring to do nothing, until `until` holds. */
function drive(engine: VtesEngine, until: () => boolean, limit = 200): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!]]);
  }
  throw new Error("condition never held");
}

/** Alice takes the first option that starts with `option`; returns the
 *  action's frame, as announced. */
function announce(option: string, setup: (s: GameState) => void) {
  const state = threeSeatGame();
  setup(state);
  const engine = new VtesEngine(state, testRegistry);
  const id = engine.decision()!.options.map((o) => o.id).find((x) => x.startsWith(option));
  if (!id) throw new Error(`no ${option}: ${engine.decision()!.options.map((o) => o.id).join(", ")}`);
  engine.choose(id);
  // An action card is played before its action is announced.
  const frame = () => state.frames.find((f): f is ActionFrame => f.kind === "action");
  drive(engine, () => frame() !== undefined);
  return { state, engine, af: frame()! };
}

/** The pool that Bob loses to an unblocked bleed by Alice's V1. */
function bleedFor(cryptName: string | null, tweak: (s: GameState) => void = () => {}): number {
  const { state, engine } = announce("bleed:V1", (s) => {
    if (cryptName) asVampire(must(s, "V1"), cryptName);
    tweak(s);
  });
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return 10 - seat(state, "Bob").pool;
}

/** The intercept that Bob's W has, as `cryptName`, against `actor`'s bleed. */
function interceptAgainst(cryptName: string | null, actor: MinionState, tweak: (s: GameState) => void = () => {}): number {
  const { state, af } = announce(`bleed:${actor.id}`, (s) => {
    seat(s, "Alice").minions = [actor];
    if (cryptName) asVampire(must(s, "W"), cryptName);
    tweak(s);
  });
  return currentIntercept(state, af.actionId, "W");
}

// ---------------------------------------------------------------------------
// The openings
// ---------------------------------------------------------------------------

describe("the openings (§0.2)", () => {
  const entry = (id: number) => reg.entries[id];
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;

  it.each([
    ["Gangrel", [2, 3]],
    ["Malkavian", [3, 4, 5]],
    ["Nosferatu", [3, 4, 5]],
    ["Toreador", [3, 4, 5]],
    ["Tremere", [3, 4, 5]],
    ["Ventrue", [3, 4, 5]],
  ])("opens %s %j, in one row", (clan, groups) => {
    expect(open.filter((o) => o.clan === clan)).toEqual([{ clan, groups }]);
  });

  /** The vampires that print no ability, by clan. */
  const FREE: Record<string, number[]> = {
    // Bobby Lemon, Bothwell, Dr. Allan Woodstock, Gustavo Morales, Mirembe
    // Kabbada, Panagos Levidis, Sophia Watson.
    Gangrel: [200211, 200214, 200373, 200552, 200994, 201090, 201307],
    // Adelaide Davis, Dr. Douglas Netchurch, Evan Klein, Milo, Quentin King
    // III, Tony.
    Malkavian: [200012, 200374, 200444, 200990, 201141, 201381],
    // Clarissa Steinburgen, Darva Felispa, Krid, Mouse, Wolfgang.
    Nosferatu: [200276, 200324, 200794, 201014, 201474],
    // Antoinette, Emerson Wilkershire III, Sir Henry Johnson, Yvette.
    Toreador: [200110, 200420, 201289, 201496],
    // Almiro Suarez, Cohn Rose, Ehrich Weiss, Eugenio Estevez, Masika St.
    // John, Valois Sang.
    Tremere: [200058, 200285, 200406, 200442, 200952, 201424],
    // Catherine du Bois, Diana Vick, Earl, Elena Gutierrez, Lana Butcher.
    Ventrue: [200256, 200342, 200396, 200407, 200812],
  };
  const BUILT: Record<string, number[]> = {
    Gangrel: [200115, 200265, 200634, 200761],
    Malkavian: [200326],
    Toreador: [201328],
  };
  /** Built since, by a later wave of the bundle. */
  const LATER: Record<string, number[]> = {
    // Wave H3: Faruq, Iliana, Stanislava; Ruth McGinley; Hrothulf. Wave H4:
    // Beckett, Ramona; Gerard Rafin, Kurt Densch; Ira Rivers. Wave H5:
    // Sundown; Michael Luther; Ilyana Ravidovich. Wave H6: Xaviar. Wave H8:
    // Lord Ashton (Gengis and Jeremy are Brujah). Bundle J: Madame Guil (J1);
    // Lucinde, Marcus Vitel (J3); Lucas Halton (J4); Anastasz (J5).
    Gangrel: [200457, 200626, 201312, 200183, 201158, 201477, 200853],
    Malkavian: [201212],
    Nosferatu: [200510, 200795, 201325],
    Toreador: [200639, 200982, 200896],
    Tremere: [200868, 200078],
    Ventrue: [200608, 200629, 200873, 200915],
  };

  it("admits exactly the 33 that print no ability, the six built, and the later waves'", () => {
    expect(Object.values(FREE).flat()).toHaveLength(33);
    const legacy = (clan: string, groups: string[]) =>
      Object.values(reg.entries)
        .map((e) => e.card)
        .filter((c) => c.kind === "crypt" && c.clan === clan && groups.some((g) => c.name.includes(`(${g}`)))
        // "^": Ingrid's "Twenty-Fifth Anniversary" isn't a V5 set.
        .filter((c) => !c.sets.some((s) => /^Fifth|Sabbat V5|New Blood/.test(s)))
        .map((c) => c.id)
        .sort();
    for (const clan of Object.keys(FREE)) {
      const groups = clan === "Gangrel" ? ["G2", "G3"] : ["G3"];
      expect(legacy(clan, groups), clan).toEqual(
        [...FREE[clan]!, ...(BUILT[clan] ?? []), ...(LATER[clan] ?? [])].sort(),
      );
    }
  });

  it("the free ones print a sect and title, and nothing else", () => {
    for (const id of Object.values(FREE).flat()) {
      const c = entry(id)?.card;
      expect(c?.kind, String(id)).toBe("crypt");
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), String(id)).toBe(true);
    }
  });

  it("admits the six as supported", () => {
    for (const id of Object.values(BUILT).flat()) expect(entry(id)?.supported, String(id)).toBe(true);
  });

  // In no wave of this bundle, so it stays a fair example.
  it("keeps out a vampire in an open group whose ability isn't built (Sarah Raines, Gangrel G3)", () => {
    expect(entry(201239)).toBeUndefined();
  });

  // Ohanna prints "Camarilla." and nothing else.
  it("keeps out a vampire with no ability in a closed group (Ohanna, Malkavian G2)", () => {
    expect(entry(201073)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Suzanne Kadim
// ---------------------------------------------------------------------------

describe("Suzanne Kadim (201328) — +1 bleed", () => {
  it("bleeds for 2, and a plain vampire for 1", () => {
    expect(bleedFor(SUZANNE)).toBe(2);
    expect(bleedFor(null)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Antonino
// ---------------------------------------------------------------------------

describe("Antonino (200115) — +1 stealth on undirected actions", () => {
  const stealth = (option: string, cryptName: string | null): number => {
    const { state, af } = announce(option, (s) => {
      seat(s, "Alice").hand = [{ id: "r1", name: "Bum's Rush" }];
      must(s, "V1").blood = 1;
      if (cryptName) asVampire(must(s, "V1"), cryptName);
    });
    return currentStealth(state, af.actionId);
  };

  it("hunts at 2 stealth, and a plain vampire at 1", () => {
    expect(stealth("hunt:V1", ANTONINO)).toBe(2);
    expect(stealth("hunt:V1", null)).toBe(1);
  });

  it("NEGATIVE SPACE: adds nothing to a bleed or a rush, which are directed", () => {
    expect(stealth("bleed:V1", ANTONINO)).toBe(0);
    expect(stealth("play:Bum's Rush:basic:V1:W", ANTONINO)).toBe(stealth("play:Bum's Rush:basic:V1:W", null));
  });
});

// ---------------------------------------------------------------------------
// Chandler Hungerford
// ---------------------------------------------------------------------------

describe("Chandler Hungerford (200265) — +1 intercept against other Gangrel", () => {
  const actor = (clan: string) => makeMinion("A1", "Alice", { clan });

  it("has 1 intercept against a Gangrel, and a plain vampire has none", () => {
    expect(interceptAgainst(CHANDLER, actor("Gangrel"))).toBe(1);
    expect(interceptAgainst(null, actor("Gangrel"))).toBe(0);
  });

  it("NEGATIVE SPACE: none against a Gangrel antitribu, another clan, or an ally", () => {
    expect(interceptAgainst(CHANDLER, actor("Gangrel antitribu"))).toBe(0);
    expect(interceptAgainst(CHANDLER, actor("Ventrue"))).toBe(0);
    expect(interceptAgainst(CHANDLER, makeAlly("A1", "Alice", 2))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// David Morgan
// ---------------------------------------------------------------------------

describe("David Morgan (200326) — +1 intercept against a vampire of capacity 2 or less", () => {
  const actor = (capacity: number) => makeMinion("A1", "Alice", { capacity, blood: 1 });

  it("has 1 intercept against capacity 1 and 2, and a plain vampire has none", () => {
    expect(interceptAgainst(DAVID, actor(1))).toBe(1);
    expect(interceptAgainst(DAVID, actor(2))).toBe(1);
    expect(interceptAgainst(null, actor(2))).toBe(0);
  });

  it("NEGATIVE SPACE: none against capacity 3 or an ally", () => {
    expect(interceptAgainst(DAVID, actor(3))).toBe(0);
    expect(interceptAgainst(DAVID, makeAlly("A1", "Alice", 2))).toBe(0);
  });

  it("reads the capacity as it stands: a Discipline master takes a capacity 2 vampire to 3", () => {
    const { state, engine } = (() => {
      const s = threeSeatGame();
      seat(s, "Alice").minions = [actor(2)];
      seat(s, "Alice").hand = [{ id: "pot", name: "Potence" }];
      asVampire(must(s, "W"), DAVID);
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn frame");
      Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
      return { state: s, engine: new VtesEngine(s, testRegistry) };
    })();
    runTrace(engine, [["Alice", "play:Potence"]]);
    drive(engine, () => engine.decision()!.options.some((o) => o.id === "bleed:A1"));
    expect(must(state, "A1").attached.map((p) => p.card.name)).toEqual(["Potence"]);
    engine.choose("bleed:A1");
    const af = state.frames.find((f): f is ActionFrame => f.kind === "action")!;
    expect(currentIntercept(state, af.actionId, "W")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Katarina
// ---------------------------------------------------------------------------

describe("Katarina (200761) — +1 bleed against a Methuselah who controls a ready Ravnos", () => {
  const ravnos = (owner: string, over: Partial<MinionState> = {}) => (s: GameState) => {
    seat(s, owner).minions.push(makeMinion("RA", owner, { clan: "Ravnos", ...over }));
  };

  it("bleeds for 2 when her prey controls a ready Ravnos, and a plain vampire for 1", () => {
    expect(bleedFor(KATARINA, ravnos("Bob"))).toBe(2);
    expect(bleedFor(null, ravnos("Bob"))).toBe(1);
  });

  it("NEGATIVE SPACE: for 1 with no Ravnos, one in torpor, or one of her own or of a third Methuselah", () => {
    expect(bleedFor(KATARINA)).toBe(1);
    expect(bleedFor(KATARINA, ravnos("Bob", { inTorpor: true }))).toBe(1);
    expect(bleedFor(KATARINA, ravnos("Alice"))).toBe(1);
    expect(bleedFor(KATARINA, ravnos("Carol"))).toBe(1);
  });

  it("NEGATIVE SPACE: adds nothing to an action that isn't a bleed", () => {
    const { state, af } = announce("hunt:V1", (s) => {
      asVampire(must(s, "V1"), KATARINA).blood = 1;
      ravnos("Bob")(s);
    });
    const { state: plain, af: plainAf } = announce("hunt:V1", (s) => {
      must(s, "V1").blood = 1;
      ravnos("Bob")(s);
    });
    expect(currentBleed(state, af)).toBe(currentBleed(plain, plainAf));
  });
});

// ---------------------------------------------------------------------------
// Ingrid Rossler
// ---------------------------------------------------------------------------

describe("Ingrid Rossler (200634) — +2 transfers if ready at the start of your influence phase", () => {
  /** Turn 1 to Alice's influence phase; 1 transfer is the turn's own. */
  function influence(setup: (s: GameState) => void) {
    const state = threeSeatGame();
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("end");
    const left = (): number => {
      const tf = state.frames[0]!;
      if (tf.kind !== "turn" || tf.phase !== "influence") throw new Error("not in the influence phase");
      return tf.transfersLeft;
    };
    return { state, engine, left };
  }

  it("gives 2 more transfers, once", () => {
    expect(influence((s) => asVampire(must(s, "V1"), INGRID)).left()).toBe(3);
    expect(influence(() => {}).left()).toBe(1);
  });

  it("gives them when she's locked, which is still ready (p. 5)", () => {
    expect(influence((s) => (asVampire(must(s, "V1"), INGRID).locked = true)).left()).toBe(3);
  });

  it("NEGATIVE SPACE: none in torpor, and none for another Methuselah's phase", () => {
    expect(influence((s) => (asVampire(must(s, "V1"), INGRID).inTorpor = true)).left()).toBe(1);
    expect(influence((s) => asVampire(must(s, "W"), INGRID)).left()).toBe(1);
  });

  // [RTR 20180303]
  it("NEGATIVE SPACE: none in the phase that she comes out in, and 2 in the next one", () => {
    const { state, engine, left } = influence((s) => {
      const card = asVampire(makeMinion("IN", "Alice", { name: INGRID, capacity: 1, blood: 0 }), INGRID);
      seat(s, "Alice").uncontrolled = [{ card, counters: 1 }];
    });
    expect(left()).toBe(1);
    engine.choose("inf:out:IN");
    expect(seat(state, "Alice").minions.map((m) => m.name)).toContain(INGRID);
    expect(must(state, "IN").attached.map((p) => p.card.name)).toContain(INGRID);
    expect(left()).toBe(1);
    const turnOf = () => state.frames[0]!;
    drive(engine, () => {
      const tf = turnOf();
      return tf.kind === "turn" && tf.seat === "Alice" && tf.phase === "minion";
    });
    drive(engine, () => {
      const tf = turnOf();
      return tf.kind === "turn" && tf.seat === "Alice" && tf.phase === "influence";
    });
    const tf = turnOf();
    if (tf.kind !== "turn") throw new Error("no turn frame");
    expect(left()).toBe(Math.min(tf.turnNumber, 4) + 2);
  });
});

// ---------------------------------------------------------------------------
// Sect and title come from the printed line
// ---------------------------------------------------------------------------

describe("sect, title, and clan", () => {
  it.each([
    [201328, "Toreador", "camarilla", null],
    [200115, "Gangrel", "independent", null],
    [200265, "Gangrel", "camarilla", null],
    [200326, "Malkavian", "camarilla", null],
    [200761, "Gangrel", "camarilla", "prince"],
    [200634, "Gangrel", "camarilla", "prince"],
    [201141, "Malkavian", "camarilla", "prince"], // Quentin King III, free
    [200110, "Toreador", "camarilla", "primogen"], // Antoinette, free
  ])("%i is a %s, %s, title %s", (id, clan, sect, title) => {
    const c = importCryptCard(id);
    expect([c.clan, c.sect, c.title]).toEqual([clan, sect, title]);
    expect(c.hasUnimplementedAbility).toBe(false);
  });

  it("reads the cities", () => {
    expect([200761, 200634, 201141].map((id) => importCryptCard(id).titleCity)).toEqual(["Glasgow", "Geneva", "Boston"]);
  });
});
