/**
 * "An action to put a vampire in play" (docs/hand-play-design.md §12.5
 * path 2, 0.12.99).
 *
 * The six actions whose card becomes a vampire carry the
 * `putsVampireInPlay` tag, derived by `actionTagsOf` (compile.ts). Three
 * vampires read it:
 *
 * - João Bilé (G4), in the pool: "He gets +1 stealth during actions to put
 *   vampires in play." No action carried the tag before 0.12.99, so it had
 *   never applied.
 * - Jibade el-Bahrawi (G4): "+1 stealth when recruiting, employing, or
 *   taking an action to put a vampire in play. Allies and retainers cost him
 *   1 less blood or pool." He's in the pool now, and
 *   `laibon-conditions-wave.test.ts` tests the built card. Here he shows what
 *   the hand-play reader makes of the same text.
 * - Azaneal (G4), by hand: "Actions to put vampires in play cost Azaneal -1
 *   blood or pool."
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandVampireDef, HandlerRegistry, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();
const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const dealt = (c: CatalogCard): HandVampireDef => {
  const v = handVampireDef(c);
  if ("refused" in v) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const JIBADE = card("Jibade el-Bahrawi (G4)");
const AZANEAL = card("Azaneal (G4)");
const jibade = dealt(JIBADE);
const azaneal = dealt(AZANEAL);

const EMBRACE_KIN = [
  "The Embrace",
  "Third Tradition: Progeny",
  "Creation Rites",
  "Tumnimos",
  "Waters of Duat",
  "Childe of the Revolution",
];

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const alice = (state: GameState) => state.seats.find((s) => s.id === "Alice")!;

/**
 * Alice's V1 (capacity 6, 5 blood, non-sterile Toreador) as `who`: a built
 * crypt card, a hand vampire, or nobody. `play` is in her hand.
 */
function board(play: string, who: { crypt?: string; hand?: HandVampireDef }, over: Partial<MinionState> = {}) {
  const state = threeSeatGame();
  let registry: HandlerRegistry = testRegistry;
  if (who.hand) {
    state.handPlay = { cards: {}, vampires: { [String(who.hand.id)]: who.hand } };
    registry = registryFor(state, testRegistry);
  }
  const v1 = find(state, "V1");
  Object.assign(v1, { capacity: 6, blood: 5, clan: "Toreador", sect: "camarilla", sterile: false, ...over });
  const name = who.hand?.name ?? who.crypt;
  if (name) {
    const entry = (who.hand ? registry : handlers)[name]?.cryptEntry?.();
    if (!entry) throw new Error(`no crypt entry for ${name}`);
    v1.name = name;
    v1.attached.push({
      card: { id: "V1", name },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: entry.statics,
      tags: entry.tags,
    });
  }
  alice(state).hand.push({ id: "pv1", name: play });
  alice(state).library = [{ id: "filler", name: "Conditioning" }];
  return { state, engine: new VtesEngine(state, registry) };
}

/** Walk to Alice's minion phase; the `play:<card>` option ids offered there. */
function playOptions(engine: VtesEngine, play: string): string[] {
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision();
    if (!dp) return [];
    const hits = dp.options.map((o) => o.id).filter((id) => id.startsWith(`play:${play}:`));
    if (hits.length > 0 || dp.window === "turn.minion") return hits;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  return [];
}

/** Announce `play` with V1: its stealth and what it cost. */
function announce(play: string, who: { crypt?: string; hand?: HandVampireDef }, over: Partial<MinionState> = {}) {
  const { state, engine } = board(play, who, over);
  const hits = playOptions(engine, play);
  const id = hits.find((x) => x.includes(":V1:"));
  if (!id) throw new Error(`V1 isn't offered ${play}: ${hits.join(", ")}`);
  const blood = find(state, "V1").blood;
  const pool = alice(state).pool;
  runTrace(engine, [["Alice", id]]);
  for (let i = 0; i < 20 && !state.eventLog.some((e) => e.type === "ActionAnnounced"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  const ann = state.eventLog.find((e) => e.type === "ActionAnnounced");
  if (!ann || ann.type !== "ActionAnnounced") throw new Error(`${play} wasn't announced`);
  const stealth = currentStealth(state, ann.actionId);
  // An action card's cost is paid as it resolves (p. 16): let it resolve
  // unblocked, stopping at any choice it raises.
  for (let i = 0; i < 30 && state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay"); i++) {
    const dp = engine.decision();
    if (!dp || dp.window === "choice") break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  return {
    stealth,
    blood: blood - find(state, "V1").blood,
    pool: pool - alice(state).pool,
  };
}

describe("the tag is derived for the six Embrace-style actions", () => {
  it("is on exactly those six handlers, and on no other", () => {
    const tagged = Object.entries(handlers)
      .filter(([, h]) => (h.permanentTags ?? []).includes("putsVampireInPlay"))
      .map(([n]) => n)
      .sort();
    expect(tagged).toEqual([...EMBRACE_KIN].sort());
  });

  it("NEGATIVE: Gather, whose vampire moves later in the influence phase, isn't tagged", () => {
    expect(handlers["Gather"]).toBeDefined();
    expect(handlers["Gather"]!.permanentTags ?? []).not.toContain("putsVampireInPlay");
  });
});

describe("João Bilé (pool): +1 stealth during actions to put vampires in play", () => {
  it("The Embrace gets its own +1 and João's +1", () => {
    expect(announce("The Embrace", { crypt: "João Bilé (G4)" }).stealth).toBe(2);
  });

  it("positive control: a vampire without his ability gets only the card's +1", () => {
    expect(announce("The Embrace", {}).stealth).toBe(1);
  });

  it("NEGATIVE: an action card that puts no vampire in play gets nothing from João", () => {
    // Aranthebes: "+1 stealth action. Unique. Put this card in play."
    expect(announce("Aranthebes, The Immortal", { crypt: "João Bilé (G4)" }).stealth).toBe(
      announce("Aranthebes, The Immortal", {}).stealth,
    );
  });
});

describe("Jibade el-Bahrawi (as the hand-play reader reads him)", () => {
  it("the reader takes both sentences into built statics and leaves no ability", () => {
    expect(jibade.recruitOrPutStealth).toBe(1);
    expect(jibade.costCut).toEqual({ amount: 1, on: "allyRetainer" });
    expect(jibade.ability).toBeUndefined();
  });

  it("gets +1 on The Embrace, never +2", () => {
    expect(announce("The Embrace", { hand: jibade }).stealth).toBe(2);
  });

  it("gets +1 recruiting an ally, which costs him 1 less", () => {
    const plain = announce("Carlton Van Wyk", {});
    const his = announce("Carlton Van Wyk", { hand: jibade });
    expect(his.stealth).toBe(plain.stealth + 1);
    expect(plain.pool).toBe(2);
    expect(his.pool).toBe(1);
  });

  it("NEGATIVE: The Embrace costs him its full 2 blood (his cut is allies and retainers)", () => {
    expect(announce("The Embrace", { hand: jibade }).blood).toBe(2);
  });

  it("NEGATIVE: nothing extra on an action card that puts no vampire in play", () => {
    expect(announce("Aranthebes, The Immortal", { hand: jibade }).stealth).toBe(
      announce("Aranthebes, The Immortal", {}).stealth,
    );
  });
});

describe("Azaneal (by hand): actions to put vampires in play cost -1 blood or pool", () => {
  it("the reader takes the sentence into a built cost cut and keeps Infernal", () => {
    expect(azaneal.costCut).toEqual({ amount: 1, on: "putsVampireInPlay" });
    expect(azaneal.infernal).toBe(true);
    expect(azaneal.ability).toBeUndefined();
  });

  it("pays 1 blood for The Embrace, against 2 without the ability", () => {
    expect(announce("The Embrace", {}).blood).toBe(2);
    expect(announce("The Embrace", { hand: azaneal }).blood).toBe(1);
  });

  it("can play The Embrace with 1 blood; a vampire without the ability can't", () => {
    expect(playOptions(board("The Embrace", { hand: azaneal }, { blood: 1 }).engine, "The Embrace")).not.toEqual([]);
    expect(playOptions(board("The Embrace", {}, { blood: 1 }).engine, "The Embrace")).toEqual([]);
  });

  it("NEGATIVE: full price for an action card without the tag, and for an ally", () => {
    expect(announce("Aranthebes, The Immortal", { hand: azaneal }).pool).toBe(1);
    expect(announce("Carlton Van Wyk", { hand: azaneal }).pool).toBe(2);
  });

  it("NEGATIVE: no stealth from her sentence", () => {
    expect(announce("The Embrace", { hand: azaneal }).stealth).toBe(1);
  });
});

describe("NEGATIVE: a changed wording keeps the refusal", () => {
  const refusal = (c: CatalogCard, text: string): string => {
    const v = handVampireDef({ ...c, text });
    return "refused" in v ? v.refused : "dealt";
  };

  it("Jibade, with a stealth bonus on fewer actions", () => {
    const text = JIBADE.text.replace("recruiting, employing, or taking", "recruiting or taking");
    expect(text).not.toBe(JIBADE.text);
    expect(refusal(JIBADE, text)).toMatch(/^putting a card into play needs a hand tool that isn.t built yet \(§12\.5 path 3\): /);
  });

  it("Azaneal, with a cut in blood only", () => {
    const text = AZANEAL.text.replace("-1 blood or pool", "-1 blood");
    expect(text).not.toBe(AZANEAL.text);
    expect(refusal(AZANEAL, text)).toMatch(/^putting a card into play needs a hand tool that isn.t built yet \(§12\.5 path 3\): /);
  });
});
