/**
 * Any card tables, §14.17 Option B (docs/hand-play-design.md §14.17.4,
 * built 0.13.56, §14.17.11): Carolina Vález (G5), "Carolina is immune to
 * damage from allies and retainers."
 *
 * Immune means "damage is not inflicted, even if non-preventable or outside
 * combat" [LSJ 20010627] [LSJ 20010629] [LSJ 20090304-1], unlock damage
 * included [ANK 20210228]; it is "inflicted unsuccessfully" (p. 32). The
 * reader lifts her exact sentence into the `immuneToDamageFrom` static on
 * her crypt entry, and one helper, `immuneToDamage`, is asked wherever the
 * engine makes damage: `pushPendingDamage` (combat), `applyDamageOutsideCombat`
 * and the after-combat `damage` rider.
 *
 * Every engine case runs twice: on Carolina, and on the same vampire
 * without the static (the control), so the only difference is the
 * immunity. Carolina's printed Disciplines have no Fortitude; her minion is
 * given basic Fortitude and a Skin of Rock, so a prevention window, where
 * one opens, has something in it.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameEvent, GameState, HandCardDef, HandVampireDef, MinionState, PendingDamage, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { handPrecons } from "../../src/ui/handprecons.ts";
import { makeAlly, makeMinion, registryWithout, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { asHalfBuilt } from "./hand-precon-fixture.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const CAROLINA = "Carolina Vález (G5)";
const SENTENCE = "Carolina is immune to damage from allies and retainers.";
const carolina = (): HandVampireDef => {
  const v = handVampireDef(card(CAROLINA));
  if (!("def" in v)) throw new Error(`${CAROLINA} refused: ${v.refused}`);
  return v.def;
};
const why = (c: CatalogCard): string => {
  const v = handVampireDef(c);
  return "refused" in v ? v.refused : "DEALT";
};
const withText = (text: string): CatalogCard => ({ ...card(CAROLINA), text: `Sabbat Archbishop of Montreal: ${text}` });
const IMMUNITY_REFUSED = /^an immunity is one the engine would have to apply by itself: "immune to"/;

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
type Ev<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;
const events = <T extends GameEvent["type"]>(state: GameState, type: T): Ev<T>[] =>
  state.eventLog.filter((e): e is Ev<T> => e.type === type);
const inflictedOn = (state: GameState, minion: string) => events(state, "DamageInflicted").filter((e) => e.minion === minion);
const immuneOn = (state: GameState, minion: string) => events(state, "DamageImmune").filter((e) => e.minion === minion);

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

/**
 * Carolina, dealt by hand, as `id` at `seat`'s minion slot `slot`, with the
 * crypt entry her handler puts on her, as the deal does. `immune: false`
 * is the control: the same vampire with no static on that entry.
 */
function seatCarolina(state: GameState, seat: number, slot: number, id: string, immune: boolean, over: Partial<MinionState> = {}): void {
  const def = carolina();
  const entry = registryFor(state, testRegistry)[def.name]!.cryptEntry!();
  const seatId = state.seats[seat]!.id;
  state.seats[seat]!.minions[slot] = makeMinion(id, seatId, {
    name: def.name,
    blood: 4,
    capacity: 9,
    attached: [
      {
        card: { id, name: def.name },
        controller: seatId,
        owner: seatId,
        locked: false,
        usedThisPhase: false,
        statics: immune ? entry.statics : {},
        tags: entry.tags,
      },
    ],
    ...over,
  });
}

/** A table with Carolina's def, and any hand cards, dealt by hand. */
function table(cards: HandCardDef[] = []): GameState {
  const state = threeSeatGame();
  const def = carolina();
  state.handPlay = { cards: Object.fromEntries(cards.map((c) => [c.name, c])), vampires: { [String(def.id)]: def } };
  return state;
}

/** A built ally in play with its own entry, as `plain-allies.test.ts` puts it. */
function allyInPlay(state: GameState, seat: string, id: string, name: string, life: number): MinionState {
  const stats = testRegistry[name]?.allyEntry?.(null);
  const self: PermanentInPlay = { card: { id, name }, locked: false, usedThisPhase: false, statics: stats?.statics ?? {}, tags: stats?.tags ?? [] };
  const m = makeAlly(id, seat, life, { name, strength: stats?.strength ?? 0, attached: [self] });
  state.seats.find((s) => s.id === seat)!.minions.push(m);
  return m;
}

/** Alice's V1 bleeds Bob; Bob's `blocker` blocks; the combat begins. */
function blockedBy(state: GameState, blocker: string): VtesEngine {
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", `block:${blocker}`],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(true);
  return engine;
}

interface Seen {
  options: string[];
  pending: PendingDamage[];
}

/**
 * Walk the combat to its end, taking `pick`'s answer where it has one, then
 * a strike, pass, or end of combat. Records every option offered and every
 * pending damage item seen.
 */
function fight(engine: VtesEngine, pick: (dp: DecisionPoint, o: string[]) => string | undefined = () => undefined): Seen {
  const seen: Seen = { options: [], pending: [] };
  for (let i = 0; i < 300; i++) {
    const cf = engine.state.frames.find((f) => f.kind === "combat");
    if (!cf) return seen;
    if (cf.kind === "combat") seen.pending.push(...cf.pendingDamage.map((p) => ({ ...p })));
    const dp = engine.decision();
    if (!dp) return seen;
    const o = ids(dp);
    seen.options.push(...o);
    const answer =
      pick(dp, o) ?? ["strike:hand", "pass", "press:end"].find((x) => o.includes(x)) ?? o.find((x) => x.endsWith(":hand:done"));
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${o.join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("the combat never ended");
}

/** Carolina (or the control) as Alice's V1, with Fortitude and Skin of Rock. */
function carolinaBleeds(immune: boolean): GameState {
  const state = table();
  seatCarolina(state, 0, 0, "V1", immune, { disciplines: { for: "basic" } });
  state.seats[0]!.hand = [{ id: "sr", name: "Skin of Rock" }];
  return state;
}
const OM_STRIKE = "ability:Outcast Mage:om:strike";
const preventionOffered = (seen: Seen): boolean => seen.options.some((id) => id.startsWith("play:Skin of Rock"));

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader lifts her exact sentence (§14.17.4)", () => {
  it("Carolina is dealt with the static, and nothing is left for her player to apply by hand", () => {
    expect(card(CAROLINA).text).toBe(`Sabbat Archbishop of Montreal: ${SENTENCE}`);
    const def = carolina();
    expect(def.immuneToDamageFrom).toEqual(["ally", "retainer"]);
    expect(def.ability).toBeUndefined();
    const state = table();
    expect(registryFor(state, testRegistry)[def.name]!.cryptEntry!().statics.immuneToDamageFrom).toEqual(["ally", "retainer"]);
  });

  it.each([
    ["allies alone", "Carolina is immune to damage from allies."],
    ["retainers alone", "Carolina is immune to damage from retainers."],
    // (Weapons was here until 0.13.61: "<Name> is immune to damage from
    // weapons." is Mictlantecuhtli's sentence, read since §14.17.16, so the
    // negative is a weapon immunity in other words.)
    ["melee weapons", "Carolina is immune to damage from melee weapons."],
    ["another subject", "She is immune to damage from allies and retainers."],
    ["a qualified immunity", "Carolina is immune to damage from allies and retainers during combat."],
  ])("NEGATIVE: an immunity from %s is still refused by the immunity's reason", (_label, text) => {
    expect(why(withText(text))).toMatch(IMMUNITY_REFUSED);
  });

  it("Mictlantecuhtli's \"immune to damage from weapons\" is read since §14.17.16, as weapons only", () => {
    const v = handVampireDef(card("Mictlantecuhtli (G5)"));
    expect("def" in v && v.def.immuneToDamageFrom).toEqual(["weapon"]);
  });
});

describe("Sabbat Preconstructed / Parliament of Shadows", () => {
  // Every card in it is built (Bundle G wave G8), so the registry deals it.
  // These tests ask whether hand play carries it with Carolina unbuilt.
  const deckOf = (file: CatalogFile) => handPrecons(asHalfBuilt(file, "Sabbat Preconstructed", "Parliament of Shadows", [CAROLINA]))[0];

  it("is dealable at Any card tables: Carolina was its only blocker (§14.16)", () => {
    const deck = deckOf(catalog);
    expect(deck).toBeDefined();
    expect(deck!.byHand).toBeGreaterThan(0);
    expect(deck!.blocked).toEqual([]);
    expect(deck!.problems).toEqual([]);
    expect(deck!.dealable).toBe(true);
  });

  it("NEGATIVE control: with her immunity in other words, Carolina blocks it again", () => {
    // She's built (Bundle G wave G1), and a built card never blocks a deck,
    // so the control puts her back outside the pool as well.
    const other: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === CAROLINA ? { ...withText("Carolina is immune to damage from allies."), status: "absent" as const } : c,
      ),
    };
    const deck = deckOf(other);
    expect(deck!.dealable).toBe(false);
    expect(deck!.blocked.map((b) => b.name)).toEqual([CAROLINA]);
    expect(deck!.blocked[0]!.reason).toMatch(IMMUNITY_REFUSED);
  });
});

// ---------------------------------------------------------------------------
// In combat: `pushPendingDamage`
// ---------------------------------------------------------------------------

describe("an ally's strike (Outcast Mage, 2R)", () => {
  const run = (immune: boolean) => {
    const state = carolinaBleeds(immune);
    allyInPlay(state, "Bob", "om", "Outcast Mage", 2);
    const engine = blockedBy(state, "om");
    const seen = fight(engine, (dp, o) => (dp.seat === "Bob" ? o.find((x) => x.startsWith(OM_STRIKE)) : undefined));
    return { state, seen };
  };

  it("on Carolina: not inflicted, no pending item, no prevention offered, no blood lost", () => {
    const { state, seen } = run(true);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 2, source: "om" }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(seen.pending.filter((p) => p.minion === "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(false);
    expect(findMinion(state, "V1")!.blood).toBe(4);
    // Her own hand strike still lands on the ally: the immunity is hers only.
    expect(inflictedOn(state, "om")).toHaveLength(1);
  });

  it("CONTROL: on the same vampire without the static, it is inflicted and Skin of Rock is offered", () => {
    const { state, seen } = run(false);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 2, source: "om", aggravated: false }]);
    expect(immuneOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(true);
  });
});

describe("\"successfully inflicts\": Backstep's press for the striker (p. 32)", () => {
  // Carolina plays Backstep to go to long range; the mage's 2R strike still
  // reaches her. "If the opposing minion's strike successfully inflicts any
  // damage on this minion this round, the opposing minion gets an optional
  // press."
  const run = (immune: boolean) => {
    const state = carolinaBleeds(immune);
    state.seats[0]!.hand.push({ id: "bs", name: "Backstep" });
    allyInPlay(state, "Bob", "om", "Outcast Mage", 2);
    const engine = blockedBy(state, "om");
    let played = false;
    fight(engine, (dp, o) => {
      if (dp.seat === "Bob") return o.find((x) => x.startsWith(OM_STRIKE));
      const bs = o.find((x) => x.startsWith("play:Backstep"));
      if (bs && !played) {
        played = true;
        return bs;
      }
      return undefined;
    });
    expect(played).toBe(true);
    return state;
  };

  it("on Carolina: the damage is inflicted unsuccessfully, so the ally gets no press", () => {
    const state = run(true);
    expect(immuneOn(state, "V1")).toHaveLength(1);
    expect(events(state, "PressGranted").filter((e) => e.minion === "om")).toEqual([]);
  });

  it("CONTROL: without the static, the ally's hit pays it the press", () => {
    const state = run(false);
    expect(inflictedOn(state, "V1")).toHaveLength(1);
    expect(events(state, "PressGranted").filter((e) => e.minion === "om")).toHaveLength(1);
  });
});

describe("an ally's aggravated strike (Succubus)", () => {
  const run = (immune: boolean) => {
    const state = carolinaBleeds(immune);
    allyInPlay(state, "Bob", "sb", "Succubus", 3);
    findMinion(state, "sb")!.strength = 1;
    return { state, engine: blockedBy(state, "sb") };
  };

  it("on Carolina: not inflicted, not a wound, no torpor", () => {
    const { state, engine } = run(true);
    fight(engine);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 1, source: "sb" }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    const v1 = findMinion(state, "V1")!;
    expect(v1.inTorpor || v1.torporPending).toBeFalsy();
  });

  it("CONTROL: without the static, it lands aggravated", () => {
    const { state, engine } = run(false);
    fight(engine);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 1, source: "sb", aggravated: true }]);
  });
});

describe("unpreventable ally damage on the combatants (Alejandro's path, an ally's source)", () => {
  it("is not inflicted on Carolina, and is on the other combatant (the control)", () => {
    const state = carolinaBleeds(true);
    allyInPlay(state, "Carol", "ca", "Outcast Mage", 2);
    const engine = blockedBy(state, "W");
    engine.damageCombatantsFromOutside("ca", 1);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 1, source: "ca" }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(inflictedOn(state, "W")).toEqual([{ type: "DamageInflicted", minion: "W", amount: 1, source: "ca", aggravated: false }]);
  });
});

describe("a retainer's combat output (Zombie, 1 damage a round at close range)", () => {
  const run = (immune: boolean) => {
    const state = carolinaBleeds(immune);
    const zombie = testRegistry["Zombie"]!;
    findMinion(state, "W")!.attached.push({
      card: { id: "z1", name: "Zombie" },
      locked: false,
      usedThisPhase: false,
      statics: zombie.permanentStatics ?? {},
      tags: zombie.permanentTags ?? [],
      life: 2,
    });
    const engine = blockedBy(state, "W");
    return { state, seen: fight(engine) };
  };

  it("on Carolina: the retainer's damage is not inflicted; the vampire's own strike is, and may be prevented", () => {
    const { state, seen } = run(true);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 1, source: null }]);
    // CONTROL in the same combat: W is a vampire, so its strike lands.
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 1, source: "W", aggravated: false }]);
    expect(seen.pending.filter((p) => p.minion === "V1" && p.fromRetainer)).toEqual([]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.source === "W")).toBe(true);
    expect(preventionOffered(seen)).toBe(true);
  });

  it("CONTROL: without the static, the retainer's damage is inflicted too, marked as a retainer's", () => {
    const { state, seen } = run(false);
    expect(inflictedOn(state, "V1").map((e) => e.source).sort()).toEqual(["W", null].sort());
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromRetainer === true && p.source === null)).toBe(true);
    expect(immuneOn(state, "V1")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// After combat: the `damage` rider
// ---------------------------------------------------------------------------

describe("the after-combat damage rider from an ally", () => {
  // Catatonic Fear's rider ("…after combat ends, inflict 1 damage"), queued
  // on the ally's behalf. The mage strikes by hand for 0, so the rider is
  // the only damage that could reach V1.
  const run = (immune: boolean) => {
    const state = carolinaBleeds(immune);
    allyInPlay(state, "Bob", "om", "Outcast Mage", 2);
    const engine = blockedBy(state, "om");
    engine.addAfterCombatRider({ kind: "damage", source: "om", amount: 1, closeRangeOnly: false });
    fight(engine);
    return state;
  };

  it("on Carolina: not inflicted, and her blood is untouched", () => {
    const state = run(true);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 1, source: "om" }]);
    expect(findMinion(state, "V1")!.blood).toBe(4);
  });

  it("CONTROL: without the static, she mends it with 1 blood", () => {
    const state = run(false);
    expect(immuneOn(state, "V1")).toEqual([]);
    expect(findMinion(state, "V1")!.blood).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Outside combat: `applyDamageOutsideCombat`
// ---------------------------------------------------------------------------

describe("an ally's damage outside combat (Marijava Thuggee by hand)", () => {
  // "He can inflict 1 damage on a ready vampire as a Ⓓ action": the hand
  // damage tool, with the ally as its source (§12.2).
  const MARI = "Marijava Thuggee";
  const mari = (): HandCardDef => {
    const v = handCardDef(card(MARI));
    if (!("def" in v)) throw new Error(`${MARI} refused: ${v.refused}`);
    return v.def;
  };
  const run = (target: "W" | "M") => {
    const state = table([mari()]);
    seatCarolina(state, 1, 0, "W", true);
    // He is built since Bundle I wave I7; here he stays the hand card.
    const reg = registryFor(state, registryWithout(MARI));
    const entry = reg[MARI]!.allyEntry!("basic");
    state.seats[0]!.minions.push(
      makeAlly("A", "Alice", 3, {
        name: MARI,
        strength: 1,
        attached: [{ card: { id: "A", name: MARI }, locked: false, usedThisPhase: false, statics: entry.statics, tags: entry.tags }],
      }),
    );
    const engine = new VtesEngine(state, reg);
    engine.choose(`act:${MARI}:A:hand:A:Bob`);
    for (let i = 0; i < 100; i++) {
      const o = ids(engine.decision());
      const dmg = o.find((x) => x === `choice:${MARI}:A:hand:damage:${target}`);
      if (dmg) {
        engine.choose(dmg);
        return state;
      }
      const answer = o.find((x) => x === "pass") ?? o.find((x) => x.endsWith(":hand:done"));
      if (!answer) throw new Error(o.join(", "));
      engine.choose(answer);
    }
    throw new Error("no damage tool");
  };

  it("on Carolina: not inflicted", () => {
    const state = run("W");
    expect(immuneOn(state, "W")).toEqual([{ type: "DamageImmune", minion: "W", amount: 1, source: "A" }]);
    expect(inflictedOn(state, "W")).toEqual([]);
    expect(findMinion(state, "W")!.blood).toBe(4);
  });

  it("CONTROL: the same ally's damage on another vampire is inflicted", () => {
    const state = run("M");
    expect(inflictedOn(state, "M")).toEqual([{ type: "DamageInflicted", minion: "M", amount: 1, source: "A", aggravated: false }]);
    expect(immuneOn(state, "M")).toEqual([]);
  });
});

describe("a retainer's unlock damage (Charnas the Imp on its employer)", () => {
  // "Charnas inflicts 1 damage on the employer during their unlock phase":
  // retainer damage with no minion as its source [ANK 20210228].
  const run = (on: "W" | "M") => {
    const state = table();
    seatCarolina(state, 1, 0, "W", true);
    findMinion(state, on)!.attached.push({
      card: { id: "ch", name: "Charnas the Imp" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: { immuneToEmployerDamage: true },
      tags: ["demon"],
      life: 1,
    });
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    const before = findMinion(state, on)!.blood;
    for (let i = 0; i < 300; i++) {
      const tf = state.frames[0];
      if (tf?.kind === "turn" && tf.seat === "Bob" && tf.phase === "master") break;
      const o = ids(engine.decision());
      engine.choose(o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!);
    }
    return { state, before };
  };

  it("on Carolina (W): not inflicted in Bob's unlock phase", () => {
    const { state, before } = run("W");
    expect(immuneOn(state, "W")).toEqual([{ type: "DamageImmune", minion: "W", amount: 1, source: null }]);
    expect(inflictedOn(state, "W")).toEqual([]);
    expect(findMinion(state, "W")!.blood).toBe(before);
  });

  it("CONTROL: on Bob's other vampire, it is inflicted and mended", () => {
    const { state, before } = run("M");
    expect(inflictedOn(state, "M")).toEqual([{ type: "DamageInflicted", minion: "M", amount: 1, source: null, aggravated: false }]);
    expect(findMinion(state, "M")!.blood).toBe(before - 1);
  });
});

describe("NEGATIVE: environmental damage is nobody's, so it still lands on her", () => {
  it("Daring the Dawn's path (`applyEnvironmentalDamage`) is inflicted", () => {
    const state = table();
    seatCarolina(state, 0, 0, "V1", true);
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    engine.applyEnvironmentalDamage("V1", 1, false);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 1, source: null, aggravated: false }]);
    expect(immuneOn(state, "V1")).toEqual([]);
  });
});
