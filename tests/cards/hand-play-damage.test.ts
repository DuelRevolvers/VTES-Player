/**
 * Any card tables, §12.2: damage outside a strike, by hand
 * (docs/hand-play-design.md §12.2, §12.9; built 0.12.93).
 *
 * Shape 1, outside combat: the reader stores the damage a line prints (its
 * amount, aggravated, and whether "this minion inflicts" it), and the hand
 * window's damage tool deals it one point at a time, never more than the
 * printed amount on any one minion, through
 * `ops.applyDamageOutsideCombat`. Shape 2, each round of a combat: Razor
 * Bat's sentence is the built `combatRoundDamage` static.
 *
 * The prevention guard: no built card prevents damage outside combat, so
 * preventable and unpreventable damage land alike (owner, §12.10 answer 2).
 * The guard fails, naming the card, the day one does.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import registryFile from "../../src/cards/registry.json";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameEvent, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const libraryDef = (c: CatalogCard): HandCardDef => {
  const v = handCardDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const refusal = (c: CatalogCard): string => {
  const v = c.kind === "crypt" ? handVampireDef(c) : handCardDef(c);
  if (!("refused" in v)) throw new Error(`${c.name} was dealt`);
  return v.refused;
};

function def(name: string, types: string[], extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

const TEMPLE = "Hand Temple";
const ACID = "Hand Acid Pit";
const PLAIN = "Hand Plain Haunt";
const BOLT = "Hand Bolt";
const DEFS: HandCardDef[] = [
  def(TEMPLE, ["Master"], {
    ability: "Lock to inflict 1 environmental damage on a minion.",
    damage: { amount: 1 },
    staysInPlay: { tags: ["location"] },
  }),
  def(ACID, ["Master"], {
    ability: "Lock to inflict 2 aggravated damage on a minion.",
    damage: { amount: 2, aggravated: true },
    staysInPlay: { tags: ["location"] },
  }),
  def(PLAIN, ["Master"], { ability: "Lock to gain 1 pool.", staysInPlay: { tags: ["location"] } }),
  def(BOLT, ["Action"], {
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false, damage: { amount: 1, byMinion: true } }],
    text: "This vampire inflicts 1 damage on a minion.",
  }),
];

function game(opts: { hand?: string[]; locations?: string[] } = {}): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.hand = (opts.hand ?? []).map((n, i) => ({ id: `h${i}`, name: n }));
  (opts.locations ?? []).forEach((name, i) => {
    state.seats[0]!.permanents.push({
      card: { id: `m${i + 1}`, name },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location"],
    });
  });
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const damageIds = (dp: DecisionPoint | null): string[] => ids(dp).filter((id) => id.includes(":hand:damage:"));
const damageEvents = (state: GameState): Extract<GameEvent, { type: "DamageInflicted" }>[] =>
  state.eventLog.filter((e): e is Extract<GameEvent, { type: "DamageInflicted" }> => e.type === "DamageInflicted");

/** Pass or Done until `until` holds. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 200; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Use the location's ability by hand and return its window. */
function openWindow(engine: VtesEngine, name: string, id = "m1"): DecisionPoint {
  engine.choose(`ability:${name}:${id}:hand`);
  return engine.decision()!;
}
const dmg = (name: string, id: string, minion: string): string => `choice:${name}:${id}:hand:damage:${minion}`;

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader stores the damage a card prints outside a strike", () => {
  it("Edged Illusion: 1 unpreventable damage on each line, environmental (an imperative)", () => {
    const d = libraryDef(card("Edged Illusion"));
    expect(d.modes.map((m) => m.damage)).toEqual([{ amount: 1 }, { amount: 1 }]);
  });

  it("Brick Laying: only the superior line deals it ('As above, and inflict 1 damage')", () => {
    // Built since Bundle I wave I9. No unbuilt card prints this, and only its
    // text is read here.
    const d = libraryDef(card("Brick Laying"));
    expect(d.modes.map((m) => m.level)).toEqual(["basic", "superior"]);
    expect(d.modes[0]!.damage).toBeUndefined();
    expect(d.modes[1]!.damage).toEqual({ amount: 1 });
  });

  it("Illegal Search and Seizure: 'The bearer of the weapon takes 1 damage' is environmental", () => {
    expect(libraryDef(card("Illegal Search and Seizure")).modes[0]!.damage).toEqual({ amount: 1 });
  });

  it("Bloodstorm of Chorazin: 'This Baali inflicts' is the reacting minion's own damage", () => {
    expect(libraryDef(card("Bloodstorm of Chorazin")).modes[0]!.damage).toEqual({ amount: 1, byMinion: true });
  });

  it("The Crocodile Temple: '…to inflict 1 environmental damage' on its ability", () => {
    expect(libraryDef(card("The Crocodile Temple")).damage).toEqual({ amount: 1 });
  });

  it("Jaroslav Pascek and Tanginé: 'He can inflict' / 'She may inflict' is the vampire's own", () => {
    for (const name of ["Jaroslav Pascek (G3)", "Tanginé (G4)"]) {
      const v = handVampireDef(card(name));
      expect("def" in v && v.def.damage).toEqual({ amount: 1, byMinion: true });
    }
  });

  it("Razor Bat: its each-round sentence is the built combatRoundDamage, at long or close range", () => {
    const d = libraryDef(card("Razor Bat"));
    expect(d.combatRoundDamage).toEqual({ amount: 1, ranged: true });
    expect(d.damage).toBeUndefined();
    // Compiled onto the retainer in play, as the built retainers carry it.
    const state = threeSeatGame();
    state.handPlay = { cards: { [d.name]: d } };
    expect(registryFor(state, testRegistry)[d.name]?.permanentStatics?.combatRoundDamage).toEqual({ amount: 1, ranged: true });
  });

  it("NEGATIVE: Elephant Guardian and Petaniqua stay refused, for damage in a combat", () => {
    for (const name of ["Elephant Guardian", "Petaniqua (G4)"]) {
      expect(refusal(card(name))).toMatch(/^damage in a combat outside a strike has no tool yet: /);
    }
  });

  it("NEGATIVE: an amount the card doesn't fix, and damage printed two ways, are refused", () => {
    const base = card("Edged Illusion");
    expect(refusal({ ...base, text: "[chi] Ⓓ Inflict X damage on a ready minion.\n[CHI] As above." })).toMatch(
      /^an amount of damage the card doesn't fix can't be dealt by hand: /,
    );
    expect(
      refusal({ ...base, text: "[chi] Ⓓ Inflict 1 damage on a ready minion, then inflict 1 aggravated damage on another.\n[CHI] As above." }),
    ).toBe("it prints damage in more than one way, which the damage tool can't bound yet");
    // POSITIVE control: each line may print its own amount.
    const two = libraryDef({ ...base, text: "[chi] Ⓓ Inflict 1 damage on a ready minion.\n[CHI] Ⓓ Inflict 2 damage on a ready minion." });
    expect(two.modes.map((m) => m.damage)).toEqual([{ amount: 1 }, { amount: 2 }]);
  });

  it("NEGATIVE: damage a card in play inflicts, or a minion inflicts from a card no minion uses, is refused", () => {
    const loc = card("The Crocodile Temple");
    expect(refusal({ ...loc, text: "Unique location.\nThis location inflicts 1 damage on a minion." })).toMatch(
      /^damage a card in play inflicts can't be dealt by hand yet: /,
    );
  });

  // §13.2 (0.13.44) gave Deploy the Hand's own unlock phase a window, so
  // the negative is the same clause in a phase no window reaches.
  it("NEGATIVE: Deploy the Hand's clause stays refused in a phase no window reaches", () => {
    const deploy = card("Deploy the Hand");
    const master = { ...deploy, text: deploy.text.replace("During his or her unlock phase", "During his or her master phase") };
    expect(refusal(master)).toMatch(/^its player is asked nothing in another Methuselah's unlock/);
  });
});

// ---------------------------------------------------------------------------
// The tool
// ---------------------------------------------------------------------------

describe("the damage tool deals exactly the printed amount, outside combat", () => {
  it("1 damage: offered on every minion, mended by a vampire with blood, and never twice on one minion", () => {
    const engine = engineFor(game({ locations: [TEMPLE] }));
    const win = openWindow(engine, TEMPLE);
    expect(damageIds(win).sort()).toEqual(["M", "N", "V1", "W"].map((m) => dmg(TEMPLE, "m1", m)).sort());
    // No dodge, no strike, no prevention: there is no combat (p. 31).
    expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(false);
    expect(ids(win).some((id) => /:hand:(?:strike|prevent|maneuver)/.test(id))).toBe(false);

    engine.choose(dmg(TEMPLE, "m1", "W"));
    expect(damageEvents(engine.state)).toEqual([
      { type: "DamageInflicted", minion: "W", amount: 1, source: null, aggravated: false },
    ]);
    expect(findMinion(engine.state, "W")!.blood).toBe(2); // mended with 1 blood (p. 31)
    expect(findMinion(engine.state, "W")!.inTorpor).toBe(false);
    // The bound: W has had its point; the others still may.
    const next = engine.decision();
    expect(damageIds(next)).not.toContain(dmg(TEMPLE, "m1", "W"));
    expect(damageIds(next)).toContain(dmg(TEMPLE, "m1", "M"));
  });

  it("a vampire that can't mend goes to torpor (p. 31, p. 34)", () => {
    const state = game({ locations: [TEMPLE] });
    findMinion(state, "M")!.blood = 0;
    const engine = engineFor(state);
    openWindow(engine, TEMPLE);
    engine.choose(dmg(TEMPLE, "m1", "M"));
    const m = findMinion(engine.state, "M")!;
    expect(m.inTorpor || m.torporPending).toBe(true);
  });

  it("aggravated damage can't be mended: the vampire goes to torpor though it has blood; 2 points are offered, not 3", () => {
    const engine = engineFor(game({ locations: [ACID] }));
    openWindow(engine, ACID);
    engine.choose(dmg(ACID, "m1", "N"));
    expect(damageEvents(engine.state).at(-1)).toMatchObject({ minion: "N", amount: 1, aggravated: true, source: null });
    const n = findMinion(engine.state, "N")!;
    expect(n.inTorpor || n.torporPending).toBe(true);
    const second = walk(engine, (d) => damageIds(d).length > 0);
    expect(damageIds(second)).toContain(dmg(ACID, "m1", "N"));
    engine.choose(dmg(ACID, "m1", "N"));
    expect(damageIds(walk(engine, (d) => damageIds(d).length > 0 || ids(d).some((id) => id.endsWith(":hand:done"))))).not.toContain(
      dmg(ACID, "m1", "N"),
    );
  });

  it("'this minion inflicts' carries the acting minion as its source", () => {
    const engine = engineFor(game({ hand: [BOLT] }));
    const dp = walk(engine, (d) => d.seat === "Alice" && ids(d).some((id) => id.startsWith(`play:${BOLT}:`)));
    engine.choose(ids(dp).find((id) => id.startsWith(`play:${BOLT}:`))!);
    const win = walk(engine, (d) => damageIds(d).length > 0);
    expect(win.seat).toBe("Alice");
    engine.choose(damageIds(win).find((id) => id.endsWith(":damage:W"))!);
    expect(damageEvents(engine.state).at(-1)).toEqual({
      type: "DamageInflicted",
      minion: "W",
      amount: 1,
      source: "V1",
      aggravated: false,
    });
  });

  it("NEGATIVE: a card that prints no damage has no damage tool", () => {
    const engine = engineFor(game({ locations: [PLAIN] }));
    expect(damageIds(openWindow(engine, PLAIN))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The prevention guard (§12.10 answer 2)
// ---------------------------------------------------------------------------

describe("the prevention guard", () => {
  it("no built card prevents damage outside combat, so preventable damage may land as unpreventable does", () => {
    const entries = Object.values(
      (registryFile as unknown as { entries: Record<string, { supported: boolean; card: { name: string; types?: string[]; cardText?: string } }> })
        .entries,
    );
    // POSITIVE control: the scan reads the prevention a built card prints.
    expect(entries.some((e) => e.supported && e.card.name === "Kevlar Vest" && /prevent/.test(e.card.cardText ?? ""))).toBe(true);
    const outside: string[] = [];
    for (const e of entries) {
      if (!e.supported || (e.card.types ?? []).includes("Combat")) continue;
      for (const s of (e.card.cardText ?? "").split(/(?<=\.)\s+|\n/)) {
        if (!/\bprevent/i.test(s) || !/\bdamage\b/i.test(s)) continue;
        if (/\bcannot be prevented\b|\bunpreventable\b/i.test(s) && !/\bcan prevent\b/i.test(s)) continue;
        if (/\b(?:combat|strikes?|round|opposing)\b/i.test(s)) continue;
        outside.push(`${e.card.name}: "${s.trim()}"`);
      }
    }
    // If this fails, the named card prevents damage outside combat, and the
    // damage tool must stop landing preventable damage as unpreventable
    // (docs/hand-play-design.md §12.2): give it a prevention window first.
    expect(outside, "a built card prevents damage outside combat").toEqual([]);
  });
});
