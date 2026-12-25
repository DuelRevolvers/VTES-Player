/**
 * Any card tables, step 6: equipment and retainers by hand
 * (docs/hand-play-design.md §9.8, built 0.12.55).
 *
 * The engine plays a permanent's OUTSIDE through the built compilers: an
 * equip or employ action (pp. 20–22: undirected, +1 stealth, by a ready
 * unlocked minion that then carries the card), its cost paid on success,
 * its requirements, a retainer's life and a weapon's tags. Its text is used
 * by hand from play (`hand:use`, latched once per window), a printed action
 * is its carrier's to take, and a weapon strikes as itself. Each case has
 * its negative space. The engine defs are made up, so no test changes the
 * day a real card of the same shape is built; the reader cases use the
 * catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { CombatFrame, DecisionPoint, GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};

function def(name: string, types: string[], modes: Array<Partial<HandMode>>, extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

const GEAR = "Hand Gear";
const GHOUL = "Hand Ghoul";
const GUN = "Hand Gun";
const CLUB = "Hand Club";
const DEFS: HandCardDef[] = [
  def(GEAR, ["Equipment"], [{}], {
    poolCost: 1,
    ability: "The minion with this equipment gets +1 stealth.",
    action: { directed: true, stealth: 1 },
  }),
  def(GHOUL, ["Retainer"], [{}], { life: 2, ability: "The employer gets +1 intercept." }),
  def(GUN, ["Equipment"], [{}], { weapon: { gun: true }, ability: "Strike: 2R damage." }),
  def(CLUB, ["Equipment"], [{}], { weapon: { melee: true }, ability: "Strike: strength+1 damage." }),
];

function game(hand: string[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.hand = hand.map((n, i) => ({ id: `h${i}`, name: n }));
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const combat = (state: GameState): CombatFrame | undefined =>
  state.frames.find((f): f is CombatFrame => f.kind === "combat");
const entry = (state: GameState, minion: string, name: string): PermanentInPlay | undefined =>
  findMinion(state, minion)?.attached.find((p) => p.card.name === name);

/** Pass, a hand strike, end the press or Done, until `until` holds. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Alice plays `name` (hand card `id`) with V1 and the action resolves. */
function putInPlay(engine: VtesEngine, name: string, id: string): void {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(`play:${name}:`) && x.id.endsWith(`:${id}`));
  expect(o, `${name} offered`).toBeDefined();
  engine.choose(o!.id);
  walk(engine, () => entry(engine.state, "V1", name) !== undefined);
}

/** A permanent already on V1, as a resolved equip action leaves it. */
function carried(state: GameState, name: string, id: string, extra: Partial<PermanentInPlay> = {}): void {
  findMinion(state, "V1")!.attached.push({
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals an equipment card or retainer by its outside", () => {
  it("a plain equipment card: the equip action, and its text used by hand", () => {
    const v = handCardDef(card("The Ancestor's Talisman"));
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.types).toEqual(["Equipment"]);
    expect(v.def.weapon).toBeUndefined();
    expect(v.def.life).toBeUndefined();
    expect(v.def.ability).toBe("The bearer gets +1 intercept during actions requiring Dominate [dom] or Presence [pre].");
  });

  it("a retainer's life comes from its header (p. 22)", () => {
    const v = handCardDef(card("Marijava Ghoul"));
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.life).toBe(2);
  });

  it("a weapon's header gives its tags: a gun, a melee weapon", () => {
    const gun = handCardDef(card("Kpist m/45"));
    // Built since Bundle I wave I9. Hand play refuses each melee weapon that's
    // still unbuilt, and only the header is read here.
    const club = handCardDef(card("Poker"));
    if (!("def" in gun) || !("def" in club)) throw new Error("refused");
    expect(gun.def.weapon).toEqual({ gun: true });
    expect(club.def.weapon).toEqual({ melee: true });
  });

  it.each([
    ["Catacombs", "location in play"],
    ["Bloodstone", "a minion other than the acting one"],
    ["Sire's Index Finger", "immunity"],
    ["Masquer", "life differs by version"],
    ["Garrote", "replacement"],
    ["Karavalanisha Vrana", "what a card costs"],
    ["Duma Rafiki", "damage in a combat outside a strike"],
    ["Infernal Familiar", "loosens a rule"],
    ["Writ of Acceptance", "sect changes"],
    ["Rowan Ring", "weapon strike no strike tool shapes"],
    ["Camera Phone", "bleed action"],
  ])("NEGATIVE: %s is refused (%s)", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toContain(why);
  });

  it("damage outside a strike is dealt on a one-shot card and a vampire too since 0.12.93 (§12.2)", () => {
    const lib = handCardDef(card("Shattering"));
    if ("refused" in lib) throw new Error(lib.refused);
    expect(lib.def.modes.map((m) => m.damage)).toEqual([undefined, undefined, { amount: 2 }]);
    const vamp = handVampireDef(card("Nostoket (G4)"));
    if ("refused" in vamp) throw new Error(vamp.refused);
    expect(vamp.def.damage).toEqual({ amount: 2, byMinion: true });
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("an equipment card by hand is an equip action (p. 20)", () => {
  it("is offered to a ready unlocked minion in the minion phase, and goes on the actor at +1 stealth", () => {
    const state = game([GEAR]);
    const engine = engineFor(state);
    expect(ids(engine.decision()).some((id) => id.startsWith(`play:${GEAR}:`))).toBe(true);
    putInPlay(engine, GEAR, "h0");
    const announced = state.eventLog.find((e) => e.type === "ActionAnnounced");
    expect(announced).toBeDefined();
    expect(state.seats[0]!.pool).toBe(9);
    expect(state.seats[0]!.hand.some((c) => c.name === GEAR)).toBe(false);
  });

  it("NEGATIVE: not by a locked minion", () => {
    const state = game([GEAR]);
    findMinion(state, "V1")!.locked = true;
    const engine = engineFor(state);
    expect(ids(engine.decision()).some((id) => id.startsWith(`play:${GEAR}:`))).toBe(false);
  });

  it("NEGATIVE: and not by a bot, however it got the seat", () => {
    const state = game([GEAR]);
    const engine = engineFor(state);
    const dp = engine.decision()!;
    const kept = botOptions(state, registryFor(state, testRegistry), dp.options);
    expect(kept.some((o) => o.id.startsWith(`play:${GEAR}:`))).toBe(false);
  });
});

describe("a retainer by hand is an employ action with its printed life (p. 22)", () => {
  it("goes on the actor with 2 life, and the life tool burns it at 0", () => {
    const state = game([GHOUL]);
    const engine = engineFor(state);
    putInPlay(engine, GHOUL, "h0");
    expect(entry(state, "V1", GHOUL)?.life).toBe(2);
    // Its own window, from play: the life tool, twice.
    const use = `ability:${GHOUL}:h0:hand`;
    walk(engine, (dp) => dp.seat === "Alice" && ids(dp).includes(use));
    engine.choose(use);
    const life = `choice:${GHOUL}:h0:hand:life:h0:-1`;
    expect(ids(engine.decision())).toContain(life);
    engine.choose(life);
    expect(entry(state, "V1", GHOUL)?.life).toBe(1);
    engine.choose(life);
    expect(entry(state, "V1", GHOUL)).toBeUndefined();
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "h0")).toBe(true);
  });
});

describe("hand:use, from the minion carrying the card", () => {
  it("is offered to its controller once per window (the Shilmulo Tarot bug), and opens the window", () => {
    const state = game([]);
    carried(state, GEAR, "g1");
    const engine = engineFor(state);
    const use = `ability:${GEAR}:g1:hand`;
    expect(ids(engine.decision())).toContain(use);
    engine.choose(use);
    const done = `choice:${GEAR}:g1:hand:done`;
    expect(ids(engine.decision())).toContain(done);
    engine.choose(done);
    expect(ids(engine.decision())).not.toContain(use);
  });

  it("its printed action is its carrier's: directed, at each other Methuselah", () => {
    const state = game([]);
    carried(state, GEAR, "g1");
    const engine = engineFor(state);
    const acts = ids(engine.decision()).filter((id) => id.startsWith(`act:${GEAR}:g1:hand:`));
    expect(acts.sort()).toEqual([`act:${GEAR}:g1:hand:V1:Bob`, `act:${GEAR}:g1:hand:V1:Carol`]);
  });

  it("NEGATIVE: a card with no text offers no hand:use", () => {
    const state = game([]);
    const { ability: _a, action: _b, ...bare } = state.handPlay!.cards[GEAR]!;
    state.handPlay!.cards[GEAR] = bare;
    carried(state, GEAR, "g1");
    const engine = engineFor(state);
    expect(ids(engine.decision()).some((id) => id.includes(`${GEAR}:g1`))).toBe(false);
  });

  it("NEGATIVE: a bot is offered neither", () => {
    const state = game([]);
    carried(state, GEAR, "g1");
    const engine = engineFor(state);
    const kept = botOptions(state, registryFor(state, testRegistry), engine.decision()!.options);
    expect(kept.some((o) => o.id.includes(`${GEAR}:g1`))).toBe(false);
  });
});

describe("a weapon by hand strikes as itself", () => {
  /** Alice bleeds with V1 (who carries `name`), W blocks: the strike step. */
  function toStrike(name: string, tags: string[]): VtesEngine {
    const state = game([]);
    carried(state, name, "w1", { tags });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walk(engine, (d) => d.seat === "Alice" && ids(d).includes(`ability:${name}:w1:strike`));
    return engine;
  }

  it("a gun's strike, shaped by hand, is a weapon strike made with that card", () => {
    const engine = toStrike(GUN, ["weapon", "gun"]);
    engine.choose(`ability:${GUN}:w1:strike`);
    const t = (a: string): string => `choice:${GUN}:w1:hand:${a}`;
    engine.choose(t("strike:kind:damage"));
    engine.choose(t("strike:amount:+1"));
    expect(ids(engine.decision())).toContain(t("strike:ranged"));
    engine.choose(t("strike:ranged"));
    engine.choose(t("done"));
    const s = combat(engine.state)!.strikes.acting!;
    expect(s.source).toBe("weapon");
    expect(s.weaponCard).toBe("w1");
    expect(s.damage).toBe(2);
    expect(s.ranged).toBe(true);
    // NEGATIVE: the strike is chosen, so it is not offered again.
    expect(ids(engine.decision())).not.toContain(`ability:${GUN}:w1:strike`);
  });

  it("NEGATIVE: a melee weapon's strike can't be made ranged (p. 29)", () => {
    const engine = toStrike(CLUB, ["weapon", "melee"]);
    engine.choose(`ability:${CLUB}:w1:strike`);
    engine.choose(`choice:${CLUB}:w1:hand:strike:kind:damage`);
    expect(ids(engine.decision())).not.toContain(`choice:${CLUB}:w1:hand:strike:ranged`);
  });
});
