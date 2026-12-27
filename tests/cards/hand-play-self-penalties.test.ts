/**
 * Any card tables, §14.17.14 (docs/hand-play-design.md, built 0.13.59):
 * the 18 dealt vampires that print a lasting penalty on themselves.
 *
 * Owner, 2026-12-21: each is read into the built conditional static that
 * fits it, so the engine applies it by itself; the rest are refused. None
 * is left for its player to apply by hand against themselves.
 *
 * `readOwnPenalty` lifts the exact sentence into `HandVampireDef.ownPenalties`
 * and `handVampireHandler` puts it on the vampire's crypt entry, where the
 * engine's readers find it: `currentStealth`, `currentIntercept` and
 * `bleedOf` through `conditionalStatic`, combat strength through
 * `conditionalStaticNoAction`. Every built case is checked under its
 * condition, outside it, and on the same vampire without the static.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { ActionKind, ConditionalStatic, DecisionPoint, GameState, HandVampireDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, conditionalStaticNoAction, currentIntercept, currentStealth, findMinion } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const dealt = (c: CatalogCard): HandVampireDef => {
  const v = handVampireDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const why = (c: CatalogCard): string => {
  const v = handVampireDef(c);
  return "refused" in v ? v.refused : "DEALT";
};
/** `name` with its ability replaced, its sect and title clause kept. */
const withAbility = (name: string, ability: string): CatalogCard => {
  const c = card(name);
  return { ...c, text: `${c.text.slice(0, c.text.indexOf(":") + 1)} ${ability}`.trim() };
};

const OWN_WHY = "its own penalty has a condition no built static checks, so the engine can't apply it by itself";
const NOT_BLEED: ActionKind[] = ["hunt", "leaveTorpor", "diablerize", "rescue", "equip", "becomeAnarch", "cardEffect"];
const NOT_HUNT: ActionKind[] = ["bleed", "leaveTorpor", "diablerize", "rescue", "equip", "becomeAnarch", "cardEffect"];

const ALFRED = "Alfred Benezri (G3)";
const BLYTHE = "Blythe Candeleria (G2)";
const CELESTE = "Céleste, The Voice of a Secret (G2)";
const CHRISTINE = "Christine Boscacci (G2)";
const DELILAH = "Delilah Monroe (G2)";
const ERINYI = "Erinyi (G2)";
const HARLAN = "Harlan Graves (G6)";
const JAYNE = "Jayne Jonestown (G4)";
const KISHA = "Kisha Bhimji (G3)";
const OZZY = 'J. Oswald "Ozzy" Hyde-White (G3)';
const MARCH = "March Halcyon (G2)";
const HARLAN_PENALTY = "He gets -1 intercept during non-bleed actions.";
const BLOOD_HUNT = "If Harlan is diablerized, no blood hunt can be called.";
/** Harlan's penalty alone: the shape is read, though Harlan himself is
 *  refused for his blood hunt sentence. */
const harlanPenaltyOnly = (): CatalogCard => withAbility(HARLAN, HARLAN_PENALTY);
const MALDAVIS = "Maldavis (G3)";
const RICHARD = "Richard Tauber, Ayelea's Puppet (G2)";
const ROYCE = "Royce (G2)";
const VOLO = "Volo (G5)";

/** The twelve built: the printed sentence, its statics, and what is left
 *  of the ability for its player (undefined: nothing, so no window). */
const BUILT: Array<[string, string, ConditionalStatic[], string | undefined]> = [
  [ALFRED, "Alfred gets -1 strength in combat with an ally.", [{ strength: -1, inCombatWith: { kind: "ally" } }], undefined],
  [BLYTHE, "Blythe gets -1 strength when in combat with a Malkavian.", [{ strength: -1, inCombatWith: { clan: "Malkavian" } }], undefined],
  [
    CELESTE,
    "She gets -1 intercept during bleed actions.",
    [{ intercept: -1, actionKinds: ["bleed"] }],
    "Céleste gets +1 bleed against Methuselahs who control a ready Toreador.",
  ],
  [CHRISTINE, "Christine gets -1 intercept during bleed actions.", [{ intercept: -1, actionKinds: ["bleed"] }], undefined],
  [DELILAH, "Delilah gets -1 intercept against older vampires.", [{ intercept: -1, actingMinion: { kind: "vampire", older: true } }], undefined],
  [ERINYI, "Erinyi gets -1 strength in combat with a Gangrel antitribu.", [{ strength: -1, inCombatWith: { clan: "Gangrel antitribu" } }], undefined],
  [
    JAYNE,
    "Jayne gets an additional +1 stealth when hunting, but -1 stealth on any other actions.",
    [
      { stealth: 1, actionKinds: ["hunt"] },
      { stealth: -1, actionKinds: NOT_HUNT },
    ],
    "If Jayne is ready during your unlock phase and the Society of Leopold is in play, you may move the Society to any ready vampire.",
  ],
  [KISHA, "Kisha gets -1 stealth on non-hunt actions.", [{ stealth: -1, actionKinds: NOT_HUNT }], undefined],
  [
    MALDAVIS,
    "Maldavis gets -1 bleed when bleeding a Methuselah who controls a ready primogen.",
    [{ bleed: -1, actionKinds: ["bleed"], controller: { targetControlsReadyTitle: ["primogen"] } }],
    "Any ready primogen can burn 1 blood from Maldavis as a +1 stealth Ⓓ action.",
  ],
  [
    RICHARD,
    "Richard gets -1 intercept when attempting to block Lasombra and Tzimisce.",
    [{ intercept: -1, actingMinion: { clan: ["Lasombra", "Tzimisce"] } }],
    undefined,
  ],
  [ROYCE, "Royce gets -1 stealth when bleeding.", [{ stealth: -1, actionKinds: ["bleed"] }], undefined],
  [VOLO, "Volo gets -1 stealth when hunting.", [{ stealth: -1, actionKinds: ["hunt"] }], undefined],
];

const BLOOD_HUNT_WHY = "a bar on the blood hunt for diablerizing this vampire can't be read yet";
const DIE_WHY = "a die roll's lasting result on this vampire has no built tool, so the engine can't apply it by itself";
const OZZY_ROLL =
  "During your unlock phase, roll a 6-sided die. On a 1 or 2, Ozzy gets +1 stealth, on a 5 or 6, Ozzy gets -1 bleed and +1 strength. This effect lasts until your next unlock phase.";

/** The nine refused: the printed sentence and the whole refusal. */
const REFUSED: Array<[string, string, string]> = [
  ["Arriette Sylla (G4)", "If Arriette has no Orun, she gets -1 bleed.", `${OWN_WHY}: "she gets -1 bleed"`],
  ["Fabrizia Contreraz (G4)", "While your prey controls no ready Camarilla vampires, Fabrizia gets -2 votes.", `${OWN_WHY}: "Fabrizia gets -2 votes"`],
  ["Fairuza (G5)", "She gets -1 bleed when bleeding a Methuselah who controls a ready minion.", `${OWN_WHY}: "She gets -1 bleed"`],
  [HARLAN, BLOOD_HUNT, `${BLOOD_HUNT_WHY}: "no blood hunt can be called"`],
  ["Hillanvale (G6)", "She gets -1 intercept against non-Independent, non-Anarch vampires.", `${OWN_WHY}: "She gets -1 intercept"`],
  [OZZY, OZZY_ROLL, `${DIE_WHY}: "roll a 6-sided die"`],
  ["Lisa Noble (G3)", "Lisa gets -1 strength on the first round of combat.", `${OWN_WHY}: "Lisa gets -1 strength"`],
  // March Halcyon prints Harlan's blood hunt sentence alone. Bundle I's wave
  // I8 built him, so his text is only a fixture for the reader here.
  [MARCH, "If March is diablerized, no blood hunt can be called.", `${BLOOD_HUNT_WHY}: "no blood hunt can be called"`],
  [
    "Martin Franckel (G3)",
    "Martin gets -1 bleed when bleeding a Methuselah who controls neither a ready Tremere nor a ready Tremere antitribu.",
    `${OWN_WHY}: "Martin gets -1 bleed"`,
  ],
];

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the twelve that fit a built static (§14.17.14)", () => {
  it.each(BUILT)("%s: the sentence is the static on its def and its crypt entry", (name, sentence, expected, left) => {
    expect(card(name).text).toContain(sentence);
    const def = dealt(card(name));
    expect(def.ownPenalties).toEqual(expected);
    expect(def.ability).toBe(left);
    const state = threeSeatGame();
    state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
    expect(registryFor(state, testRegistry)[def.name]!.cryptEntry!().statics.conditional).toEqual(expected);
  });

  it("Harlan's penalty is read into the static too, alone (he is refused for his blood hunt sentence)", () => {
    expect(card(HARLAN).text).toContain(HARLAN_PENALTY);
    const def = dealt(harlanPenaltyOnly());
    expect(def.ownPenalties).toEqual([{ intercept: -1, actionKinds: NOT_BLEED }]);
    expect(def.ability).toBeUndefined();
  });

  it.each([
    ["Royce", ROYCE, "Royce gets -1 stealth when recruiting.", "Royce gets -1 stealth"],
    ["Royce", ROYCE, "Royce gets -1 stealth.", "Royce gets -1 stealth"],
    ["Christine", CHRISTINE, "Christine gets -1 intercept during political actions.", "Christine gets -1 intercept"],
    ["Delilah", DELILAH, "Delilah gets -1 intercept against younger vampires.", "Delilah gets -1 intercept"],
    ["Richard", RICHARD, "Richard gets -1 intercept when attempting to block Lasombra and Fishmongers.", "Richard gets -1 intercept"],
    ["Blythe", BLYTHE, "Blythe gets -1 strength when in combat with a Plumber.", "Blythe gets -1 strength"],
    ["Alfred", ALFRED, "Alfred gets -1 strength in combat with a retainer.", "Alfred gets -1 strength"],
    ["Maldavis", MALDAVIS, "Maldavis gets -1 bleed when bleeding a Methuselah who controls a ready senator.", "Maldavis gets -1 bleed"],
    ["Volo", VOLO, "Volo gets -1 stealth when hunting a Methuselah.", "Volo gets -1 stealth"],
    ["Jayne", JAYNE, "Jayne gets -1 stealth on any other actions.", "Jayne gets -1 stealth"],
  ])("NEGATIVE: %s's penalty in other words is refused by the reason: %s", (_who, name, ability, hit) => {
    expect(why(withAbility(name, ability))).toBe(`${OWN_WHY}: "${hit}"`);
  });

  it("NEGATIVE: a bonus in the same shape is no penalty, so it is not read into a static", () => {
    const def = dealt(withAbility(ROYCE, "Royce gets +1 stealth when bleeding."));
    expect(def.ownPenalties).toBeUndefined();
    expect(def.ability).toBe("Royce gets +1 stealth when bleeding.");
  });

  it("NEGATIVE: Jayne's sentence with another kind in its second half is not read into a static", () => {
    const def = dealt(withAbility(JAYNE, "Jayne gets an additional +1 stealth when hunting, but -1 stealth on bleed actions."));
    expect(def.ownPenalties).toBeUndefined();
  });

  it("\"non-\" and \"any other\" are every other action kind the engine announces", () => {
    const [harlan] = dealt(harlanPenaltyOnly()).ownPenalties!;
    expect(harlan!.actionKinds).not.toContain("bleed");
    expect([...harlan!.actionKinds!, "bleed"].sort()).toEqual([...NOT_BLEED, "bleed"].sort());
    const [kisha] = dealt(card(KISHA)).ownPenalties!;
    expect(kisha!.actionKinds).not.toContain("hunt");
    const [, jayne] = dealt(card(JAYNE)).ownPenalties!;
    expect(jayne!.actionKinds).toEqual(kisha!.actionKinds);
  });
});

describe("the nine refused (§14.17.14)", () => {
  it.each(REFUSED)("%s is refused, its sentence quoted", (name, sentence, reason) => {
    expect(card(name).text).toContain(sentence);
    expect(why(card(name))).toBe(reason);
  });

  it("Harlan's reason is his blood hunt sentence, which no built bar on the diablerized vampire carries", () => {
    // Taking out his penalty changes nothing: the blood hunt still refuses him.
    expect(why(withAbility(HARLAN, BLOOD_HUNT))).toBe(`${BLOOD_HUNT_WHY}: "no blood hunt can be called"`);
  });

  it.each(REFUSED)("POSITIVE CONTROL: %s is dealt once that sentence is taken out", (name, sentence) => {
    const c = card(name);
    expect(why({ ...c, text: c.text.replace(sentence, "").trim() })).toBe("DEALT");
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

/** `name` dealt as `seatId`'s minion `id`, with the crypt entry its handler
 *  puts on it, as the deal does. `bare`: the control, the same vampire with
 *  its penalty taken off its def. */
function dealAs(state: GameState, name: string | CatalogCard, seatId: string, id: string, bare = false, over: Partial<MinionState> = {}): void {
  const def = dealt(typeof name === "string" ? card(name) : name);
  if (bare) delete def.ownPenalties;
  state.handPlay = { cards: {}, vampires: { ...(state.handPlay?.vampires ?? {}), [String(def.id)]: def } };
  const entry = registryFor(state, testRegistry)[def.name]!.cryptEntry!();
  const s = state.seats.find((x) => x.id === seatId)!;
  const i = s.minions.findIndex((m) => m.id === id);
  s.minions[i] = makeMinion(id, seatId, {
    ...s.minions[i],
    name: def.name,
    clan: def.clan,
    capacity: def.capacity,
    ...over,
    attached: [
      { card: { id, name: def.name }, controller: seatId, owner: seatId, locked: false, usedThisPhase: false, statics: entry.statics, tags: entry.tags },
    ],
  });
}
const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
/** `announce` on Alice's turn; the id of the action it puts on the stack. */
function announce(engine: VtesEngine, option: string): string {
  expect(ids(engine.decision())).toContain(option);
  engine.choose(option);
  const af = engine.state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action");
  return af.actionId;
}

describe("stealth: Royce, Volo, Kisha and Jayne as Alice's V1", () => {
  // Bundle J's wave J6 built Jayne, the only vampire with this sentence, so
  // the hand-dealt one is her text under another name.
  const unbuiltJayne: CatalogCard = { ...card(JAYNE), name: "Jayne Unbuilt (G4)" };
  const stealthOn = (name: string | CatalogCard, kind: "bleed" | "hunt", bare = false): number => {
    const state = threeSeatGame();
    dealAs(state, name, "Alice", "V1", bare);
    const engine = engineFor(state);
    return currentStealth(engine.state, announce(engine, `${kind}:V1`));
  };

  it("Royce bleeds at -1 stealth and hunts at the hunt's +1", () => {
    expect(stealthOn(ROYCE, "bleed")).toBe(-1);
    expect(stealthOn(ROYCE, "hunt")).toBe(1);
  });

  it("Volo hunts at 0 (the hunt's +1, less 1) and bleeds at 0", () => {
    expect(stealthOn(VOLO, "hunt")).toBe(0);
    expect(stealthOn(VOLO, "bleed")).toBe(0);
  });

  it("Kisha is -1 on a bleed (a non-hunt action) and untouched on a hunt", () => {
    expect(stealthOn(KISHA, "bleed")).toBe(-1);
    expect(stealthOn(KISHA, "hunt")).toBe(1);
  });

  it("Jayne hunts at +2 (the hunt's +1 and her additional +1) and bleeds at -1", () => {
    expect(stealthOn(unbuiltJayne, "hunt")).toBe(2);
    expect(stealthOn(unbuiltJayne, "bleed")).toBe(-1);
  });

  it("CONTROL: the same vampires without the static bleed at 0 and hunt at +1", () => {
    for (const name of [ROYCE, VOLO, KISHA, unbuiltJayne]) {
      expect(stealthOn(name, "bleed", true)).toBe(0);
      expect(stealthOn(name, "hunt", true)).toBe(1);
    }
  });
});

describe("intercept: Christine, Céleste, Harlan's penalty, Delilah and Richard as Bob's W", () => {
  /** Alice's V1 (with `actor`'s fields) or her ally takes `kind`; W's
   *  intercept, and M's (a plain vampire, the control on the same action). */
  const interceptOf = (
    name: string | CatalogCard,
    kind: "bleed" | "hunt",
    actor: Partial<MinionState> | "ally" = {},
    bare = false,
  ): { w: number; m: number } => {
    const state = threeSeatGame();
    dealAs(state, name, "Bob", "W", bare);
    if (actor === "ally") state.seats[0]!.minions = [makeAlly("V1", "Alice", 2, { bleedAmount: 1 })];
    else Object.assign(state.seats[0]!.minions[0]!, actor);
    const engine = engineFor(state);
    const actionId = announce(engine, `${kind}:V1`);
    return { w: currentIntercept(engine.state, actionId, "W"), m: currentIntercept(engine.state, actionId, "M") };
  };

  it("Christine and Céleste are -1 against a bleed, and untouched against a hunt", () => {
    for (const name of [CHRISTINE, CELESTE]) {
      expect(interceptOf(name, "bleed")).toEqual({ w: -1, m: 0 });
      expect(interceptOf(name, "hunt")).toEqual({ w: 0, m: 0 });
    }
  });

  it("Harlan's penalty alone is -1 against a hunt (a non-bleed action), and untouched against a bleed", () => {
    expect(interceptOf(harlanPenaltyOnly(), "hunt")).toEqual({ w: -1, m: 0 });
    expect(interceptOf(harlanPenaltyOnly(), "bleed")).toEqual({ w: 0, m: 0 });
  });

  it("Delilah (capacity 4) is -1 against an older vampire only", () => {
    expect(dealt(card(DELILAH)).capacity).toBe(4);
    expect(interceptOf(DELILAH, "bleed", { capacity: 5 })).toEqual({ w: -1, m: 0 });
    // NEGATIVE: the same capacity, a younger vampire, and an ally.
    expect(interceptOf(DELILAH, "bleed", { capacity: 4 })).toEqual({ w: 0, m: 0 });
    expect(interceptOf(DELILAH, "bleed", { capacity: 3 })).toEqual({ w: 0, m: 0 });
    expect(interceptOf(DELILAH, "bleed", "ally")).toEqual({ w: 0, m: 0 });
  });

  it("Richard is -1 against a Lasombra and a Tzimisce, and untouched against a Brujah or an ally", () => {
    expect(interceptOf(RICHARD, "bleed", { clan: "Lasombra" })).toEqual({ w: -1, m: 0 });
    expect(interceptOf(RICHARD, "hunt", { clan: "Tzimisce" })).toEqual({ w: -1, m: 0 });
    expect(interceptOf(RICHARD, "bleed", { clan: "Brujah" })).toEqual({ w: 0, m: 0 });
    expect(interceptOf(RICHARD, "bleed", "ally")).toEqual({ w: 0, m: 0 });
  });

  it("CONTROL: each without the static is untouched under its condition", () => {
    expect(interceptOf(CHRISTINE, "bleed", {}, true).w).toBe(0);
    expect(interceptOf(CELESTE, "bleed", {}, true).w).toBe(0);
    expect(interceptOf(harlanPenaltyOnly(), "hunt", {}, true).w).toBe(0);
    expect(interceptOf(DELILAH, "bleed", { capacity: 5 }, true).w).toBe(0);
    expect(interceptOf(RICHARD, "bleed", { clan: "Lasombra" }, true).w).toBe(0);
  });
});

describe("strength: Alfred, Blythe and Erinyi as Bob's W, blocking Alice's V1", () => {
  /** Alice's actor (V1 of `clan`, or an ally) bleeds Bob and W blocks; the
   *  engine, once the combat has begun. */
  function blocked(name: string, foe: { clan: string } | "ally", bare = false, wOver: Partial<MinionState> = {}): VtesEngine {
    const state = threeSeatGame();
    dealAs(state, name, "Bob", "W", bare, wOver);
    if (foe === "ally") state.seats[0]!.minions = [makeAlly("V1", "Alice", 3, { bleedAmount: 1 })];
    else Object.assign(state.seats[0]!.minions[0]!, { clan: foe.clan, blood: 4, capacity: 6 });
    const engine = engineFor(state);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:W"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(true);
    return engine;
  }
  const strengthMod = (engine: VtesEngine): number => conditionalStaticNoAction(engine.state, findMinion(engine.state, "W")!, "strength");

  it("Alfred is -1 in combat with an ally, and untouched in combat with a vampire", () => {
    expect(strengthMod(blocked(ALFRED, "ally"))).toBe(-1);
    expect(strengthMod(blocked(ALFRED, { clan: "Brujah" }))).toBe(0);
  });

  it("Blythe is -1 in combat with a Malkavian, and untouched with a Malkavian antitribu", () => {
    expect(strengthMod(blocked(BLYTHE, { clan: "Malkavian" }))).toBe(-1);
    expect(strengthMod(blocked(BLYTHE, { clan: "Malkavian antitribu" }))).toBe(0);
  });

  it("Erinyi is -1 in combat with a Gangrel antitribu, and untouched with a Gangrel", () => {
    expect(strengthMod(blocked(ERINYI, { clan: "Gangrel antitribu" }))).toBe(-1);
    expect(strengthMod(blocked(ERINYI, { clan: "Gangrel" }))).toBe(0);
  });

  it("NEGATIVE: outside combat, and on each without the static, there is no penalty", () => {
    const state = threeSeatGame();
    dealAs(state, BLYTHE, "Bob", "W");
    state.seats[0]!.minions[0]!.clan = "Malkavian";
    expect(conditionalStaticNoAction(state, findMinion(state, "W")!, "strength")).toBe(0);
    expect(strengthMod(blocked(ALFRED, "ally", true))).toBe(0);
    expect(strengthMod(blocked(BLYTHE, { clan: "Malkavian" }, true))).toBe(0);
    expect(strengthMod(blocked(ERINYI, { clan: "Gangrel antitribu" }, true))).toBe(0);
  });

  /** Fight to the end with hand strikes; the damage V1 took. */
  function damageToV1(engine: VtesEngine): number {
    const before = findMinion(engine.state, "V1")!.blood;
    for (let i = 0; i < 200 && engine.state.frames.some((f) => f.kind === "combat"); i++) {
      const o = ids(engine.decision());
      const pick = ["strike:hand", "pass", "press:end"].find((x) => o.includes(x)) ?? o.find((x) => x.endsWith(":hand:done"));
      if (!pick) throw new Error(o.join(", "));
      engine.choose(pick);
    }
    return before - findMinion(engine.state, "V1")!.blood;
  }

  it("the strike lands it: Blythe at strength 2 hits a Malkavian for 1; without the static, for 2", () => {
    expect(damageToV1(blocked(BLYTHE, { clan: "Malkavian" }, false, { strength: 2, blood: 5 }))).toBe(1);
    expect(damageToV1(blocked(BLYTHE, { clan: "Malkavian antitribu" }, false, { strength: 2, blood: 5 }))).toBe(2);
    expect(damageToV1(blocked(BLYTHE, { clan: "Malkavian" }, true, { strength: 2, blood: 5 }))).toBe(2);
  });
});

describe("bleed: Maldavis as Alice's V1, bleeding Bob", () => {
  /** The pool Bob loses to Maldavis's unblocked bleed. `primogen`: Bob's M
   *  is a primogen, `ready` or in torpor. */
  function bobLoses(primogen: "ready" | "torpor" | "none", bare = false): number {
    const state = threeSeatGame();
    dealAs(state, MALDAVIS, "Alice", "V1", bare);
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    if (primogen !== "none") Object.assign(m, { title: "primogen", inTorpor: primogen === "torpor" });
    const engine = engineFor(state);
    announce(engine, "bleed:V1");
    for (let i = 0; i < 200 && !engine.state.frames.every((f) => f.kind === "turn"); i++) {
      const o = ids(engine.decision());
      const pick = o.find((x) => x === "pass") ?? o.find((x) => x.endsWith(":hand:done"));
      if (!pick) throw new Error(o.join(", "));
      engine.choose(pick);
    }
    return 10 - engine.state.seats[1]!.pool;
  }

  it("bleeds for 0 when Bob controls a ready primogen", () => {
    expect(bobLoses("ready")).toBe(0);
  });

  it("NEGATIVE: bleeds for 1 when Bob's primogen is in torpor, or Bob has none", () => {
    expect(bobLoses("torpor")).toBe(1);
    expect(bobLoses("none")).toBe(1);
  });

  it("CONTROL: without the static, bleeds for 1 against a ready primogen", () => {
    expect(bobLoses("ready", true)).toBe(1);
  });
});
