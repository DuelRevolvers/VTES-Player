/**
 * Any card tables, §14.17.16 (docs/hand-play-design.md, built 0.13.61):
 * Mictlantecuhtli (G5), "Mictlantecuhtli is immune to damage from weapons."
 *
 * The same static as Carolina Vález's (§14.17.11), naming weapons. Immune
 * means "damage is not inflicted, even if non-preventable or outside combat"
 * [LSJ 20010627] [LSJ 20010629] [LSJ 20090304-1]; it is "inflicted
 * unsuccessfully" (p. 32). Damage a weapon makes carries `fromWeapon`, set:
 * - at the push in strike resolution, for a strike made with a weapon CARD
 *   (`isWeaponStrike`: a weapon's own strike, or a card's "use a melee
 *   weapon strike at +N", whose bonus inherits the weapon's properties
 *   [TOM 19960225]);
 * - by Talbot's Chainsaw's unlock damage, "weapon damage … neither
 *   inflicted by the wearer nor environmental. Mictlantecuhtli can be
 *   chosen and would take no damage" [LSJ 20090304-1] [LSJ 20100514].
 *
 * Every engine case runs twice: on Mictlantecuhtli, and on the same vampire
 * without the static (the control). He is given basic Fortitude and a Skin
 * of Rock, so a prevention window, where one opens, has something in it.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameEvent, GameState, HandVampireDef, MinionState, PendingDamage, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const MICT = "Mictlantecuhtli (G5)";
const SENTENCE = "Mictlantecuhtli is immune to damage from weapons.";
const mict = (): HandVampireDef => {
  const v = handVampireDef(card(MICT));
  if (!("def" in v)) throw new Error(`${MICT} refused: ${v.refused}`);
  return v.def;
};
const why = (c: CatalogCard): string => {
  const v = handVampireDef(c);
  return "refused" in v ? v.refused : "DEALT";
};
const withText = (text: string): CatalogCard => ({ ...card(MICT), text: `Independent: ${text}` });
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

/** Mictlantecuhtli as `id` at `seat`'s slot `slot`, with the crypt entry his
 *  handler puts on him. `immune: false` is the control: no static. */
function seatMict(state: GameState, seat: number, slot: number, id: string, immune: boolean, over: Partial<MinionState> = {}): void {
  const def = mict();
  const entry = registryFor(state, testRegistry)[def.name]!.cryptEntry!();
  const seatId = state.seats[seat]!.id;
  state.seats[seat]!.minions[slot] = makeMinion(id, seatId, {
    name: def.name,
    blood: 4,
    capacity: 10,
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

function table(): GameState {
  const state = threeSeatGame();
  const def = mict();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  return state;
}

/** A built card in play on a minion, with its compiled statics and tags. */
function equip(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler ${name}`);
  const p: PermanentInPlay = { card: { id, name }, locked: false, usedThisPhase: false, statics: h.permanentStatics ?? {}, tags: h.permanentTags ?? [] };
  findMinion(state, minion)!.attached.push(p);
  return p;
}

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
  picked: string[];
}

/** Walk the combat to its end, taking `pick`'s answer where it has one. */
function fight(engine: VtesEngine, pick: (dp: DecisionPoint, o: string[]) => string | undefined = () => undefined): Seen {
  const seen: Seen = { options: [], pending: [], picked: [] };
  for (let i = 0; i < 300; i++) {
    const cf = engine.state.frames.find((f) => f.kind === "combat");
    if (!cf) return seen;
    if (cf.kind === "combat") seen.pending.push(...cf.pendingDamage.map((p) => ({ ...p })));
    const dp = engine.decision();
    if (!dp) return seen;
    const o = ids(dp);
    seen.options.push(...o);
    const chosen = pick(dp, o);
    if (chosen) seen.picked.push(chosen);
    const answer = chosen ?? ["strike:hand", "pass", "press:end"].find((x) => o.includes(x));
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${o.join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("the combat never ended");
}

/** Mictlantecuhtli (or the control) as Alice's V1, with Fortitude and Skin of Rock. */
function mictBleeds(immune: boolean): GameState {
  const state = table();
  seatMict(state, 0, 0, "V1", immune, { disciplines: { for: "basic" } });
  state.seats[0]!.hand = [{ id: "sr", name: "Skin of Rock" }];
  return state;
}
const preventionOffered = (seen: Seen): boolean => seen.options.some((id) => id.startsWith("play:Skin of Rock"));

/** Bob's W blocks Mictlantecuhtli, armed with a Bastard Sword, a .44 Magnum
 *  and a Brute Force in hand; `strike` picks Bob's strike. */
function wStrikes(immune: boolean, strike: (o: string[]) => string | undefined) {
  const state = mictBleeds(immune);
  Object.assign(findMinion(state, "W")!, { disciplines: { pot: "basic" }, blood: 6, capacity: 6 });
  equip(state, "W", "bs", "Bastard Sword");
  equip(state, "W", "gun", ".44 Magnum");
  state.seats[1]!.hand = [{ id: "bf", name: "Brute Force" }];
  const engine = blockedBy(state, "W");
  let done = false;
  const seen = fight(engine, (dp, o) => {
    if (dp.seat !== "Bob" || done) return undefined;
    const s = strike(o);
    if (s) done = true;
    return s;
  });
  expect(done).toBe(true);
  return { state, seen };
}
const SWORD = (o: string[]) => o.find((x) => x === "ability:Bastard Sword:bs:strike");
const GUN = (o: string[]) => o.find((x) => x === "ability:.44 Magnum:gun:strike");
const BRUTE_WEAPON = (o: string[]) => o.find((x) => x.startsWith("play:Brute Force:basic") && x.includes("bs"));
const BRUTE_HAND = (o: string[]) => o.find((x) => x.startsWith("play:Brute Force:basic") && !x.includes("bs") && !x.includes("gun"));
const HAND = (o: string[]) => o.find((x) => x === "strike:hand");

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader lifts his exact sentence (§14.17.16)", () => {
  it("Mictlantecuhtli is dealt with the static; his other two sentences are left for his player", () => {
    expect(card(MICT).text).toBe(
      `Independent: ${SENTENCE} Each of your other ready vampires gains 1 blood after he commits diablerie (before the blood hunt is called). +1 strength.`,
    );
    const def = mict();
    expect(def.immuneToDamageFrom).toEqual(["weapon"]);
    // The blood gain and the +1 strength are played by hand, as any dealt
    // vampire's one-time and lasting effects are (§7); the immunity is gone
    // from the ability, as nothing is left to apply.
    expect(def.ability).toBe("Each of your other ready vampires gains 1 blood after he commits diablerie (before the blood hunt is called). +1 strength.");
    expect(registryFor(table(), testRegistry)[def.name]!.cryptEntry!().statics.immuneToDamageFrom).toEqual(["weapon"]);
  });

  it.each([
    ["melee weapons", "Mictlantecuhtli is immune to damage from melee weapons."],
    ["guns", "Mictlantecuhtli is immune to damage from guns."],
    ["another subject", "He is immune to damage from weapons."],
    ["a qualified immunity", "Mictlantecuhtli is immune to damage from weapons during combat."],
    ["weapons and allies", "Mictlantecuhtli is immune to damage from weapons and allies."],
  ])("NEGATIVE: an immunity from %s is still refused by the immunity's reason", (_label, text) => {
    expect(why(withText(text))).toMatch(IMMUNITY_REFUSED);
  });
});

// ---------------------------------------------------------------------------
// In combat: `pushPendingDamage`
// ---------------------------------------------------------------------------

describe("a spec weapon's strike (Bastard Sword, strength+1)", () => {
  it("on Mictlantecuhtli: not inflicted, no pending item, no prevention offered, no blood lost", () => {
    const { state, seen } = wStrikes(true, SWORD);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 2, source: "W" }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(seen.pending.filter((p) => p.minion === "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(false);
    expect(findMinion(state, "V1")!.blood).toBe(4);
    // His own hand strike still lands on W: the immunity is his only.
    expect(inflictedOn(state, "W")).toHaveLength(1);
  });

  it("CONTROL: without the static it is inflicted, marked as a weapon's, and Skin of Rock is offered", () => {
    const { state, seen } = wStrikes(false, SWORD);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 2, source: "W", aggravated: false }]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromWeapon === true)).toBe(true);
    expect(immuneOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(true);
  });
});

describe("a bespoke weapon's strike (.44 Magnum, 2R)", () => {
  it("on Mictlantecuhtli: not inflicted, and no prevention offered", () => {
    const { state, seen } = wStrikes(true, GUN);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 2, source: "W" }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(false);
  });

  it("CONTROL: without the static it is inflicted, marked as a gun's and a weapon's", () => {
    const { state, seen } = wStrikes(false, GUN);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 2, source: "W", aggravated: false }]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromWeapon === true && p.fromGun === true)).toBe(true);
  });
});

describe("Brute Force: \"hand strike at +1 damage OR use a melee weapon strike at +2 damage\"", () => {
  it("the weapon strike at +2, bonus and all, is not inflicted on him [TOM 19960225]", () => {
    const { state, seen } = wStrikes(true, BRUTE_WEAPON);
    const immune = immuneOn(state, "V1");
    expect(immune).toHaveLength(1);
    expect(immune[0]!.amount).toBeGreaterThan(2);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(false);
  });

  it("CONTROL: the same weapon strike lands in full without the static", () => {
    const amount = immuneOn(wStrikes(true, BRUTE_WEAPON).state, "V1")[0]!.amount;
    const { state } = wStrikes(false, BRUTE_WEAPON);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount, source: "W", aggravated: false }]);
  });

  it("NEGATIVE: its hand strike is no weapon's, so it lands on him and may be prevented", () => {
    const { state, seen } = wStrikes(true, BRUTE_HAND);
    expect(seen.picked[0]).not.toContain("bs");
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 2, source: "W", aggravated: false }]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromWeapon === true)).toBe(false);
    expect(immuneOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(true);
  });
});

describe("NEGATIVE: a hand strike by a vampire carrying weapons", () => {
  it("lands on him, unmarked, and may be prevented", () => {
    const { state, seen } = wStrikes(true, HAND);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 1, source: "W", aggravated: false }]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromWeapon === true)).toBe(false);
    expect(immuneOn(state, "V1")).toEqual([]);
    expect(preventionOffered(seen)).toBe(true);
  });
});

describe("NEGATIVE: an ally's printed strike is no weapon (Outcast Mage, 2R)", () => {
  // The ally's own strike goes through the same op the weapons use
  // (`chooseWeaponStrike`), so `source` is "weapon"; its card carries no
  // "weapon" tag, and `isWeaponStrike` asks the card.
  it("lands on him, unmarked", () => {
    const state = mictBleeds(true);
    allyInPlay(state, "Bob", "om", "Outcast Mage", 2);
    const engine = blockedBy(state, "om");
    const seen = fight(engine, (dp, o) => (dp.seat === "Bob" ? o.find((x) => x.startsWith("ability:Outcast Mage:om:strike")) : undefined));
    expect(seen.picked.length).toBeGreaterThan(0);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 2, source: "om", aggravated: false }]);
    expect(seen.pending.some((p) => p.minion === "V1" && p.fromWeapon === true)).toBe(false);
    expect(immuneOn(state, "V1")).toEqual([]);
  });
});

describe("his own weapons", () => {
  it("his Bastard Sword's strike still lands on the other vampire", () => {
    const state = mictBleeds(true);
    equip(state, "V1", "ms", "Bastard Sword");
    Object.assign(findMinion(state, "W")!, { blood: 6, capacity: 6 });
    const engine = blockedBy(state, "W");
    const seen = fight(engine, (dp, o) => (dp.seat === "Alice" ? o.find((x) => x === "ability:Bastard Sword:ms:strike") : undefined));
    expect(seen.picked).toContain("ability:Bastard Sword:ms:strike");
    expect(inflictedOn(state, "W")).toEqual([{ type: "DamageInflicted", minion: "W", amount: 2, source: "V1", aggravated: false }]);
    expect(immuneOn(state, "W")).toEqual([]);
  });

  it("as built: his Grenade's 1 damage to its bearer is environmental [LSJ 19970801], so he takes it", () => {
    // "If Grenade is used at close range, the minion with this weapon takes
    // 1 damage": the card has the bearer TAKE it, where Talbot's Chainsaw
    // says "this weapon inflicts". Recorded in §14.17.16 for the owner.
    const state = mictBleeds(true);
    equip(state, "V1", "gr", "Grenade");
    Object.assign(findMinion(state, "W")!, { blood: 6, capacity: 6 });
    const engine = blockedBy(state, "W");
    const seen = fight(engine, (dp, o) => (dp.seat === "Alice" ? o.find((x) => x === "ability:Grenade:gr:strike") : undefined));
    expect(seen.picked).toContain("ability:Grenade:gr:strike");
    expect(inflictedOn(state, "W")).toEqual([{ type: "DamageInflicted", minion: "W", amount: 3, source: "V1", aggravated: false }]);
    expect(inflictedOn(state, "V1")).toContainEqual({ type: "DamageInflicted", minion: "V1", amount: 1, source: null, aggravated: false });
    expect(immuneOn(state, "V1")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Outside combat: Talbot's Chainsaw's unlock damage
// ---------------------------------------------------------------------------

describe("Talbot's Chainsaw: \"this weapon inflicts 3 unpreventable damage on a ready minion you control\"", () => {
  // "The damage inflicted during the unlock phase is weapon damage, it is
  // neither inflicted by the wearer nor environmental. Mictlantecuhtli can
  // be chosen and would take no damage." [LSJ 20090304-1] [LSJ 20100514]
  const run = (victim: "V1" | "V2", immune: boolean) => {
    const state = table();
    seatMict(state, 0, 0, "V1", immune);
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { blood: 4, capacity: 6 }));
    equip(state, "V2", "cs", "Talbot's Chainsaw");
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.seat = "Carol";
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    for (let i = 0; i < 60; i++) {
      const o = ids(engine.decision());
      const hit = `choice:Talbot's Chainsaw:cs:unlockDamage:${victim}`;
      if (o.includes(hit)) {
        // He is a legal choice: the card says "a ready minion you control".
        expect(o).toContain("choice:Talbot's Chainsaw:cs:unlockDamage:V1");
        engine.choose(hit);
        return state;
      }
      const pick = ["end", "pass"].find((p) => o.includes(p));
      if (!pick) throw new Error(o.join(", "));
      engine.choose(pick);
    }
    throw new Error("the Chainsaw never asked");
  };

  it("chosen on Mictlantecuhtli: no damage", () => {
    const state = run("V1", true);
    expect(immuneOn(state, "V1")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 3, source: null }]);
    expect(inflictedOn(state, "V1")).toEqual([]);
    expect(findMinion(state, "V1")!.blood).toBe(4);
  });

  it("CONTROL: on the same vampire without the static, the 3 damage lands", () => {
    const state = run("V1", false);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 3, source: null, aggravated: false }]);
    expect(findMinion(state, "V1")!.blood).toBe(1);
  });

  it("CONTROL: chosen on the bearer beside him, it lands", () => {
    const state = run("V2", true);
    expect(inflictedOn(state, "V2")).toEqual([{ type: "DamageInflicted", minion: "V2", amount: 3, source: null, aggravated: false }]);
    expect(immuneOn(state, "V2")).toEqual([]);
  });
});

describe("NEGATIVE: environmental damage is no weapon's, so it still lands on him", () => {
  it("Daring the Dawn's path (`applyEnvironmentalDamage`) is inflicted", () => {
    const state = table();
    seatMict(state, 0, 0, "V1", true);
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    engine.applyEnvironmentalDamage("V1", 1, false);
    expect(inflictedOn(state, "V1")).toEqual([{ type: "DamageInflicted", minion: "V1", amount: 1, source: null, aggravated: false }]);
    expect(immuneOn(state, "V1")).toEqual([]);
  });
});
