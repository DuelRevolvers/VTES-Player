/**
 * Any card tables, §13.12 (0.13.45): Go Anarch, played by hand.
 *
 * "+1 stealth action. Requires a ready non-titled, non-Anarch vampire. Put
 * this card on the acting vampire; they become Anarch and unlock. If this
 * vampire changes sects, burn this card."
 *
 * The reader reads "non-titled" and "non-Anarch" as two bars, and the
 * placement rider as the built `attachSelf` with `becomesSect`. The sect
 * change is real [LSJ 20100811]: `MinionSectChanged`, as Trophy: Chosen
 * makes it. It comes before the card lands, so only a LATER change burns
 * the card (`burnOnSectChange`, asked in `emit`).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { requirementRefusal } from "../../src/cards/effects/compile.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { registryWithout, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => catalog.cards.find((x) => x.name === name)!;
const GO = "Go Anarch";

const goDef = (): HandCardDef => {
  const v = handCardDef(card(GO));
  if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
  return v.def;
};

/** Alice's turn; V1 is a ready, untitled Camarilla vampire with Go Anarch
 *  in hand, changed by `edit`. */
function game(edit: (v1: MinionState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [GO]: goDef() } };
  state.seats[0]!.hand = [{ id: "h0", name: GO }];
  const v1 = findMinion(state, "V1")!;
  v1.sect = "camarilla";
  edit(v1);
  // Go Anarch is built now (docs/anarchs-design.md §8.2), and a built card
  // wins, so the by-hand version is asked of the registry without it.
  return { state, engine: new VtesEngine(state, registryFor(state, registryWithout(GO))) };
}

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const plays = (engine: VtesEngine): string[] => ids(engine.decision()).filter((id) => id.startsWith(`play:${GO}:`));
const onV1 = (state: GameState) => findMinion(state, "V1")?.attached.find((p) => p.card.name === GO);
const inAshHeap = (state: GameState): boolean => (state.seats[0]!.ashHeap ?? []).some((c) => c.name === GO);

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

describe("the reader (§13.12)", () => {
  it("reads Go Anarch's two bars and its rider, and leaves nothing to apply by hand", () => {
    const d = goDef();
    expect(d.requiresUntitled).toBe(true);
    expect(d.requiresNotSects).toEqual(["Anarch"]);
    expect(d.requiresVampire).toBe(true);
    expect(d.requiresSects).toEqual([]);
    expect(d.staysInPlay).toEqual({ tags: [], onActor: true, becomesSect: "anarch" });
    expect(d.modes.map((m) => m.stealth)).toEqual([1]);
    expect(d.ability).toBeUndefined();
    expect(d.text).toBe(card(GO).text);
  });

  it("compiles to the built attachSelf: sect change, unlock and the burn static", () => {
    const spec = handSpecFor(goDef());
    expect(spec.requiresUntitled).toBe(true);
    expect(spec.requiresNotSect).toEqual(["anarch"]);
    expect(spec.requiresSect).toBeUndefined();
    expect(spec.modes[0]!.effects).toContainEqual({
      kind: "attachSelf",
      becomesSect: "anarch",
      unlockActor: true,
      statics: { burnOnSectChange: true },
    });
  });

  it("NEGATIVE: a bar inside an 'or' is either half, so it's refused (Mozambique Allure)", () => {
    const v = handCardDef(card("Mozambique Allure"));
    expect("refused" in v && v.refused).toBe(`its requirement can't be checked yet: "Requires a Laibon or non-titled vampire."`);
  });

  it("NEGATIVE: a sect change in any other shape is still refused", () => {
    const c = card(GO);
    const noBurn = handCardDef({ ...c, text: c.text.replace(" If this vampire changes sects, burn this card.", "") });
    expect("refused" in noBurn && noBurn.refused).toBe("sect changes are out of scope");
    expect("refused" in handCardDef(card("Anarch Secession"))).toBe(true);
  });

  it("NEGATIVE: a master can't ask the two bars of its Methuselah's vampires", () => {
    const c = card(GO);
    const v = handCardDef({ ...c, types: ["Master"], text: "Requires a ready non-titled vampire.\nYou gain 1 pool." });
    expect("refused" in v && v.refused).toBe("its requirement can't be checked on a master yet");
  });
});

describe("requirementRefusal (§13.12)", () => {
  const spec = handSpecFor(goDef());
  const v1 = (edit: (m: MinionState) => void): MinionState => {
    const m = structuredClone(findMinion(threeSeatGame(), "V1")!);
    edit(m);
    return m;
  };

  it("passes an untitled vampire of another sect, and one with no sect", () => {
    expect(requirementRefusal(v1((m) => (m.sect = "sabbat")), spec)).toBeNull();
    expect(requirementRefusal(v1((m) => (m.sect = null)), spec)).toBeNull();
  });

  it("NEGATIVE: refuses an Anarch, and a titled vampire, each with its reason", () => {
    expect(requirementRefusal(v1((m) => (m.sect = "anarch")), spec)).toEqual({ code: "sect", detail: "not anarch" });
    expect(requirementRefusal(v1((m) => (m.title = "prince")), spec)).toEqual({ code: "title", detail: "no title" });
  });
});

describe("Go Anarch at the table (§13.12)", () => {
  it("on success goes on the actor, who becomes Anarch and unlocks; the card isn't burned by its own change", () => {
    const { state, engine } = game();
    const [play] = plays(engine);
    expect(play).toBeDefined();
    engine.choose(play!);
    resolve(engine);
    const v1 = findMinion(state, "V1")!;
    expect(v1.sect).toBe("anarch");
    expect(v1.locked).toBe(false);
    expect(onV1(state)?.statics.burnOnSectChange).toBe(true);
    expect(inAshHeap(state)).toBe(false);
    expect(state.eventLog.filter((e) => e.type === "MinionSectChanged")).toEqual([
      { type: "MinionSectChanged", minion: "V1", sect: "anarch" },
    ]);
  });

  it("NEGATIVE: not offered to an Anarch or to a titled vampire; offered to the untitled Camarilla control", () => {
    expect(plays(game().engine).length).toBeGreaterThan(0);
    expect(plays(game((m) => (m.sect = "anarch")).engine)).toEqual([]);
    expect(plays(game((m) => (m.title = "prince")).engine)).toEqual([]);
  });

  it("a later sect change burns it, and a card without the static stays", () => {
    const { state, engine } = game();
    engine.choose(plays(engine)[0]!);
    resolve(engine);
    const v1 = findMinion(state, "V1")!;
    v1.attached.push({ ...structuredClone(onV1(state)!), card: { id: "other", name: "Other Card" }, statics: {} });
    engine.emit({ type: "MinionSectChanged", minion: "V1", sect: "sabbat" });
    expect(findMinion(state, "V1")!.sect).toBe("sabbat");
    expect(onV1(state)).toBeUndefined();
    expect(inAshHeap(state)).toBe(true);
    expect(findMinion(state, "V1")!.attached.some((p) => p.card.id === "other")).toBe(true);
  });
});
