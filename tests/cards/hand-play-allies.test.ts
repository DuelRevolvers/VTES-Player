/**
 * Any card tables, §14.2 (0.13.47): allies played by hand.
 *
 * The engine plays an ally's outside, as for a built one: the recruit-ally
 * action (p. 22), its cost and requirement, and its printed life, strength
 * and bleed through `allyEntry`. "Can play cards requiring basic X as a
 * vampire" is the built `playsAsVampire`. The rest of its text goes
 * through the hand-vampire reader (§7) and is used by hand from the ally.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, HandlerRegistry } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { registryWithout, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => catalog.cards.find((x) => x.name === name)!;
const defOf = (name: string): HandCardDef => {
  const v = handCardDef(card(name));
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};
const refusal = (name: string): string => {
  const v = handCardDef(card(name));
  return "refused" in v ? v.refused : "accepted";
};

const MYLAN = "Mylan Horseed";
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

/** Mylan and Jake are built since Bundle G, so a game that deals them by hand
 *  starts from the registry as it was before. */
const baseFor = (name: string): HandlerRegistry => (testRegistry[name] ? registryWithout(name) : testRegistry);

/** Alice's turn, with `name` in her hand and dealt by hand. */
function game(name: string): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [name]: defOf(name) } };
  state.seats[0]!.hand = [{ id: "h0", name }];
  return { state, engine: new VtesEngine(state, registryFor(state, baseFor(name))) };
}

/** Pass or Done until only the turn frame is left. */
function resolve(engine: VtesEngine): void {
  for (let i = 0; i < 400; i++) {
    if (engine.state.frames.every((f) => f.kind === "turn")) return;
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("the action never ended");
}

describe("the ally reader (§14.2)", () => {
  it("reads Mylan Horseed's stats, kind and uniqueness, and keeps his text for the hand window", () => {
    const d = defOf(MYLAN);
    expect(d.types).toEqual(["Ally"]);
    expect(d.life).toBe(1);
    expect(d.ally).toEqual({ strength: 0, bleed: 1 });
    expect(d.kinds).toEqual(["changeling"]);
    expect(d.unique).toBe(true);
    expect(d.poolCost).toBe(1);
    expect(d.ability).toContain("Mylan can strike: dodge");
    expect(d.action).toBeDefined();
  });

  it("reads Marijava Thuggee's 'as a vampire' sentence as the built rule, and her Black Hand requirement", () => {
    const d = defOf("Marijava Thuggee");
    expect(d.life).toBe(3);
    expect(d.ally).toEqual({ strength: 1, bleed: 1, playsAsVampire: ["obf"] });
    expect(d.requiresBlackHand).toBe(true);
    expect(d.ability).not.toContain("as a vampire");
  });

  it("NEGATIVE: each ally the tools can't carry keeps its own reason", () => {
    expect(refusal("Rock Cat")).toMatch(/enter combat action/);
    // Nocturn's self-burn comes first; without it, its "non-ally cards"
    // variant is still refused (§14.9, question 2).
    expect(refusal("Nocturn")).toMatch(/burn at a set moment or on a condition .*"Burn Nocturn during your unlock phase\."/);
    const nocturn = card("Nocturn");
    const noBurn = handCardDef({ ...nocturn, text: nocturn.text.replace("Burn Nocturn during your unlock phase.", "") });
    expect("refused" in noBurn && noBurn.refused).toMatch(/non-ally cards requiring basic Obtenebration/);
    // Courier was refused here for its look until §14.15 (0.13.51) read it;
    // tests/cards/hand-play-courier.test.ts covers it now.
    expect(refusal("Reanimated Corpse")).toMatch(/X cost/);
    expect(refusal("Shambling Hordes")).toMatch(/life differs by version/);
    // The vampire reader has no reason to refuse a self-burn on a
    // condition; the ally reader does, as the retainer scan does.
    expect(refusal("Abyssal Hunter")).toMatch(
      /a burn at a set moment or on a condition is one the engine would have to make by itself: "Burn Abyssal Hunter if any ranged aggravated damage/,
    );
  });

  it("NEGATIVE: an ally is a card in play, so what no card in play can honour by hand is refused", () => {
    // The retainer scan's list.
    expect(refusal("Ponticulus")).toMatch(/immunity/);
    expect(refusal("Impundulu")).toMatch(/flight/);
    // The ally list (§14.10), each with its sentence.
    expect(refusal("Werewolf Pack")).toMatch(/immunity is one the engine would have to apply by itself: "not affected by"/);
    expect(refusal("Hexaped")).toMatch(/removing a card from the game can't be played by hand yet/);
    expect(refusal("Shadow Court Satyr")).toMatch(/no move tool puts a card on a card in play yet/);
    expect(refusal("Draeven Softfoot")).toMatch(/restricts an opponent/);
    expect(refusal("Giulia Giovanni Abruzzina")).toMatch(/setting the range has no tool yet/);
    expect(refusal("Brigitte Gebauer")).toMatch(/later moment of the action has no window/);
    // Positive controls: an ally with only a plain action, and one with
    // its own unlock-phase clause.
    expect(refusal("Leonardo, Mortician")).toBe("accepted");
    expect(refusal("Harzomatuili")).toBe("accepted");
    expect(refusal("Courier")).toBe("accepted");
  });

  it("compiles to a built ally: printed stats, kind tag, uniqueness and 'as a vampire' Disciplines", () => {
    const spec = handSpecFor(defOf("Marijava Thuggee"));
    expect(spec.cardType).toBe("ally");
    expect(spec.ally).toEqual({ life: 3, strength: 1, bleed: 1, playsAsVampire: { obf: "basic" } });
    expect(spec.permanent?.tags).toEqual(["ghoul"]);
    const state = threeSeatGame();
    state.handPlay = { cards: { "Marijava Thuggee": defOf("Marijava Thuggee") } };
    const entry = registryFor(state, baseFor("Marijava Thuggee"))["Marijava Thuggee"]!.allyEntry!("basic");
    expect(entry).toMatchObject({ life: 3, strength: 1, bleed: 1, disciplines: { obf: "basic" }, tags: ["ghoul"] });
    expect(handSpecFor(defOf(MYLAN)).unique).toBe(true);
  });
});

describe("an ally at the table (§14.2)", () => {
  it("is recruited by the built action, enters play with its printed stats, and its player uses its text by hand", () => {
    const { state, engine } = game(MYLAN);
    const play = ids(engine.decision()).find((id) => id.startsWith(`play:${MYLAN}:`));
    expect(play).toBeDefined();
    const pool = state.seats[0]!.pool;
    engine.choose(play!);
    resolve(engine);
    const mylan = findMinion(state, "h0")!;
    // An ally's life is its blood counters (p. 22).
    expect(mylan).toMatchObject({ kind: "ally", controller: state.seats[0]!.id, blood: 1, strength: 0, bleedAmount: 1 });
    expect(state.seats[0]!.pool).toBe(pool - 1);
    expect(mylan.attached.map((p) => p.card.name)).toEqual([MYLAN]);
    expect(state.eventLog.some((e) => e.type === "AllyEnteredPlay" && e.minion === "h0")).toBe(true);
    // His text is his player's to use, from him.
    const uses = ids(engine.decision()).filter((id) => id.startsWith(`ability:${MYLAN}:h0:hand`));
    expect(uses).toEqual([`ability:${MYLAN}:h0:hand`]);
  });

  it("takes its printed action by hand, but not the turn it was recruited (p. 22)", () => {
    const { state, engine } = game(MYLAN);
    engine.choose(ids(engine.decision()).find((id) => id.startsWith(`play:${MYLAN}:`))!);
    resolve(engine);
    const acts = (): string[] => ids(engine.decision()).filter((id) => id.startsWith(`act:${MYLAN}:h0:hand:h0`));
    expect(findMinion(state, "h0")!.cannotActThisTurn).toBe(true);
    expect(acts()).toEqual([]);
    // A later turn: the p. 22 bar is gone.
    findMinion(state, "h0")!.cannotActThisTurn = false;
    // "Unlock a ready non-Camarilla vampire" names no controller, so it's
    // undirected or aimed at another Methuselah's (p. 25, §9.9).
    expect(acts()).toEqual(["", ":Bob", ":Carol"].map((at) => `act:${MYLAN}:h0:hand:h0${at}`));
  });

  it("Jake Washington, a master, enters play as a unique mortal ally with no recruit, and his text is his", () => {
    const JAKE = "Jake Washington";
    const d = defOf(JAKE);
    expect(d.types).toEqual(["Master"]);
    expect(d).toMatchObject({ life: 1, ally: { strength: 0, bleed: 0 }, kinds: ["mortal"], unique: true });
    expect(d.staysInPlay).toBeUndefined();
    const { state, engine } = game(JAKE);
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind !== "turn") throw new Error("no turn");
    Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
    const play = ids(engine.decision()).find((id) => id.startsWith(`play:${JAKE}:`));
    expect(play).toBeDefined();
    engine.choose(play!);
    resolve(engine);
    const jake = findMinion(state, "h0")!;
    expect(jake).toMatchObject({ kind: "ally", blood: 1, strength: 0, bleedAmount: 0, cannotActThisTurn: false });
    expect(registryFor(state, baseFor(JAKE))[JAKE]!.permanentTags).toEqual(["mortal"]);
    expect((state.seats[0]!.ashHeap ?? []).some((c) => c.name === JAKE)).toBe(false);
    expect(ids(engine.decision())).toContain(`ability:${JAKE}:h0:hand`);
  });

  it("NEGATIVE: Marijava Thuggee isn't offered without a Black Hand vampire to recruit her", () => {
    const { engine } = game("Marijava Thuggee");
    expect(ids(engine.decision()).filter((id) => id.startsWith("play:Marijava Thuggee:"))).toEqual([]);
    const control = game(MYLAN);
    expect(ids(control.engine.decision()).some((id) => id.startsWith(`play:${MYLAN}:`))).toBe(true);
  });
});
