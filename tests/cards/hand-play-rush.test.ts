/**
 * Any card tables, §12.4: vampires that start a combat
 * (docs/hand-play-design.md §12.4, 0.12.95).
 *
 * - A printed rush ("Theo can enter combat with a minion as a Ⓓ action")
 *   is the built crypt rush (`CardSpec.rush`, `rushGrant`): its target is
 *   chosen at announcement among the printed targets only (p. 25), and
 *   re-asked at resolution.
 * - "When Michael enters combat, you may draw 1 card" opens the vampire's
 *   window for its player as each combat it is in begins (the
 *   `onCombatBegan` hook). The window is a choice frame above the combat
 *   frame, not a combat step.
 * Every target term the built rush can't check, a rider no built credit
 * carries, and every other way of starting a combat stay refused.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const dealt = (name: string): HandVampireDef => {
  const v = handVampireDef(card(name));
  if ("refused" in v) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};
const refusal = (name: string): string => {
  const v = handVampireDef(card(name));
  if (!("refused" in v)) throw new Error(`${name} was dealt`);
  return v.refused;
};

function vdef(name: string, extra: Partial<HandVampireDef> = {}): HandVampireDef {
  return {
    id: 999001,
    name,
    clan: "Brujah",
    capacity: 5,
    group: 2,
    disciplines: { pot: "basic" },
    sect: "camarilla",
    title: null,
    text: "",
    ...extra,
  };
}

/** Alice's V1 becomes the hand vampire, with the crypt entry its handler
 *  puts on it, as the deal does (hand-play-vampires.test.ts). */
function handVampireGame(def: HandVampireDef, v1: Partial<MinionState> = {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registryNow = registryFor(state, testRegistry);
  const entry = registryNow[def.name]!.cryptEntry!();
  state.seats[0]!.minions[0] = makeMinion("V1", "Alice", {
    name: def.name,
    attached: [
      {
        card: { id: "V1", name: def.name },
        controller: "Alice",
        owner: "Alice",
        locked: false,
        usedThisPhase: false,
        statics: entry.statics,
        tags: entry.tags,
      },
    ],
    ...v1,
  });
  return { state, engine: new VtesEngine(state, registryNow) };
}

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const rushIds = (engine: VtesEngine, name: string): string[] =>
  ids(engine.decision()).filter((id) => id.startsWith(`act:${name}:V1:`));

/** Pass (or close a hand window) until `until` holds. */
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

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals a vampire's printed rush as the built crypt rush", () => {
  it("reads each target term the built rush checks", () => {
    expect(dealt("Langa (G4)").rush).toEqual({ targets: "vampire", othersOnly: true });
    expect(dealt("Glycon (G3)").rush).toEqual({ targets: "minion", lockedOnly: true });
    expect(dealt("Jeremy MacNeil (G3 ADV)").rush).toEqual({ targets: "vampire", youngerOnly: true, controlledBy: "predatorOrPrey" });
    // "Of capacity below 4" is 3 or less; "+1 stealth" is the rush's.
    expect(dealt("Amelia (G2)").rush).toEqual({ targets: "vampire", vampireMaxCapacity: 3, othersOnly: true, stealth: 1 });
    // The rush is taken out of the ability, so no plain action is left.
    expect(dealt("Glycon (G3)").action).toBeUndefined();
  });

  it("'When Michael enters combat, you may draw 1 card': the trigger, its effect left for the window", () => {
    const d = dealt("Michael Luther (G3)");
    expect(d.entersCombat).toBe(true);
    expect(d.ability).toContain("you may draw 1 card.");
    expect(d.ability).not.toMatch(/enters combat/);
    expect(dealt("Daliah (G4)").entersCombat).toBe(true);
  });

  it("NEGATIVE: a target term the built rush can't check is refused with its sentence", () => {
    for (const name of ["Faruq (G2)", "Adisa (G6)", "Fergus Alexander (G5)", "Ignazio Giovanni (G3)"]) {
      expect(refusal(name), name).toMatch(/^its rush target can't be checked yet: "/);
    }
  });

  it("NEGATIVE: a rider no built credit carries keeps the vampire refused (Massassi)", () => {
    expect(refusal("Massassi (G4)")).toBe(
      `a rider on its rush that no built credit carries can't be played by hand yet: "If that action is successful, she gets an optional maneuver in the first round of the resulting combat."`,
    );
  });

  it("NEGATIVE: another minion's rush at this vampire, and other ways to start a combat, stay refused", () => {
    // "Any Lasombra can enter combat with Giangaleazzo": not his own action.
    expect(refusal("Giangaleazzo, The Traitor (G4)")).toMatch(/^its enter combat action is played as a plain action/);
    expect(refusal("Michael diCarlo (G4)")).toMatch(/^a card that starts a combat is played by hand only as a plain rush/);
    // Reginald Moore is dealt since 0.13.09: his "take actions to enter combat
    // with them" is a bar on his own rushes (hand-play-restrictions.test.ts).
  });
});

// ---------------------------------------------------------------------------
// The rush
// ---------------------------------------------------------------------------

describe("a hand vampire's rush offers only its printed targets", () => {
  it("'a minion controlled by another Methuselah': every other seat's ready minion, never its own seat's", () => {
    const def = vdef("Rushing Vampire", { rush: { targets: "minion", othersOnly: true } });
    const { engine } = handVampireGame(def);
    expect(rushIds(engine, def.name).sort()).toEqual(["M", "N", "W"].map((t) => `act:${def.name}:V1:${t}`).sort());
  });

  it("'a locked vampire': only the locked one", () => {
    const def = vdef("Locked Hunter", { rush: { targets: "vampire", lockedOnly: true } });
    const { state, engine } = handVampireGame(def);
    state.seats[1]!.minions.find((m) => m.id === "W")!.locked = true;
    expect(rushIds(engine, def.name)).toEqual([`act:${def.name}:V1:W`]);
  });

  it("is a directed action at the chosen target, and its success starts the combat", () => {
    const def = vdef("Rushing Vampire", { rush: { targets: "minion", othersOnly: true } });
    const { engine } = handVampireGame(def);
    engine.choose(`act:${def.name}:V1:W`);
    const af = engine.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && [af.acting, af.targetMinion, af.directed]).toEqual(["V1", "W", true]);
    walk(engine, () => engine.state.frames.some((f) => f.kind === "combat"));
    const cf = engine.state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" && [cf.acting, cf.opposing]).toEqual(["V1", "W"]);
    // NEGATIVE: no enters-combat window for a vampire that prints none.
    expect(ids(engine.decision()).some((id) => id.startsWith(`choice:${def.name}:`))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The enters-combat trigger
// ---------------------------------------------------------------------------

describe("'when this vampire enters combat' opens its window as the combat begins", () => {
  it("its player is asked first, above the combat frame; Done lets the combat go on", () => {
    const def = vdef("Eager Vampire", {
      ability: "you may draw 1 card.",
      entersCombat: true,
      rush: { targets: "minion", othersOnly: true },
    });
    const { state, engine } = handVampireGame(def);
    state.seats[0]!.library = [{ id: "l1", name: "Deflection" }];
    engine.choose(`act:${def.name}:V1:W`);
    const win = walk(engine, (dp) => ids(dp).includes(`choice:${def.name}:V1:hand:done`));
    expect(win.seat).toBe("Alice");
    expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(true);
    expect(ids(win)).toContain(`choice:${def.name}:V1:hand:draw:Alice`);
    engine.choose(`choice:${def.name}:V1:hand:done`);
    // The combat goes on, and the window doesn't open again in it.
    expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(true);
    expect(ids(engine.decision())).not.toContain(`choice:${def.name}:V1:hand:done`);
  });
});
