/**
 * Path 3a: hand vampires whose sentence names a recruit, employ or equip
 * action (docs/hand-play-design.md §12.5, "Path 3 design", 0.13.02).
 *
 * The sentence puts nothing in play itself. Three shapes become a built
 * rule; four are refused with their own reason:
 *
 * - "+1 stealth during recruit and employ actions" (Guillaume Giovanni,
 *   Sébastien Goulet): Jibade's ally/retainer stealth static.
 * - "If Enkidu successfully performs an action to employ a retainer, he
 *   unlocks at the end of the turn": NRA PAC's promise, made by the actor.
 * - "She can recruit a werewolf ally as if she met the requirements of
 *   playing that card" (Petaniqua; Winterlich's changeling): a waiver read
 *   by `requirementRefusal`.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandVampireDef, HandlerRegistry, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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
const refusal = (c: CatalogCard, text = c.text): string => {
  const v = handVampireDef({ ...c, text });
  return "refused" in v ? v.refused : "dealt";
};

const GUILLAUME = card("Guillaume Giovanni (G4)");
const SEBASTIEN = card("Sébastien Goulet (G3 ADV)");
const ENKIDU = card("Enkidu, The Noah (G4)");
const PETANIQUA = card("Petaniqua (G4 ADV)");
const WINTERLICH = card("Winterlich (G6)");

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const alice = (state: GameState) => state.seats.find((s) => s.id === "Alice")!;

/** Alice's V1 (Toreador, 5 blood) as the hand vampire `hand`, or as
 *  herself; `play` is in Alice's hand. */
function board(play: string, hand?: HandVampireDef) {
  const state = threeSeatGame();
  let registry: HandlerRegistry = testRegistry;
  if (hand) {
    state.handPlay = { cards: {}, vampires: { [String(hand.id)]: hand } };
    registry = registryFor(state, testRegistry);
  }
  const v1 = find(state, "V1");
  Object.assign(v1, { capacity: 6, blood: 5, clan: "Toreador", sect: "camarilla", sterile: false });
  if (hand) {
    const entry = registry[hand.name]?.cryptEntry?.();
    if (!entry) throw new Error(`no crypt entry for ${hand.name}`);
    v1.name = hand.name;
    v1.attached.push({
      card: { id: "V1", name: hand.name },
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

/** Walk to Alice's minion phase; V1's `play:<card>` option ids there. */
function playOptions(engine: VtesEngine, play: string): string[] {
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision();
    if (!dp) return [];
    const hits = dp.options.map((o) => o.id).filter((id) => id.startsWith(`play:${play}:`) && id.includes(":V1:"));
    if (hits.length > 0 || dp.window === "turn.minion") return hits;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  return [];
}

/** Announce `play` with V1 and let it resolve unblocked: its stealth, and
 *  V1 after it. */
function announce(play: string, hand?: HandVampireDef) {
  const { state, engine } = board(play, hand);
  const id = playOptions(engine, play)[0];
  if (!id) throw new Error(`V1 isn't offered ${play}`);
  runTrace(engine, [["Alice", id]]);
  for (let i = 0; i < 20 && !state.eventLog.some((e) => e.type === "ActionAnnounced"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  const ann = state.eventLog.find((e) => e.type === "ActionAnnounced");
  if (!ann || ann.type !== "ActionAnnounced") throw new Error(`${play} wasn't announced`);
  const stealth = currentStealth(state, ann.actionId);
  for (let i = 0; i < 30 && state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay"); i++) {
    const dp = engine.decision();
    if (!dp || dp.window === "choice") break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  return { stealth, v1: find(state, "V1"), state };
}

describe("+1 stealth during recruit and employ actions (Guillaume, Sébastien)", () => {
  it("the reader takes the sentence; Guillaume keeps his built hand-size static", () => {
    const g = dealt(GUILLAUME);
    expect(g.recruitEmployStealth).toBe(1);
    expect(g.handSizeAura).toMatchObject({ perLocation: true, whileReady: true });
    expect(g.ability).toBeUndefined();
    expect(dealt(SEBASTIEN).recruitEmployStealth).toBe(1);
  });

  it("+1 recruiting an ally and employing a retainer", () => {
    for (const play of ["Carlton Van Wyk", "Robert Carter"]) {
      expect(announce(play, dealt(GUILLAUME)).stealth, play).toBe(announce(play).stealth + 1);
      expect(announce(play, dealt(SEBASTIEN)).stealth, play).toBe(announce(play).stealth + 1);
    }
  });

  it("NEGATIVE: nothing on an action card that is neither (Aranthebes, The Embrace)", () => {
    for (const play of ["Aranthebes, The Immortal", "The Embrace"]) {
      expect(announce(play, dealt(GUILLAUME)).stealth, play).toBe(announce(play).stealth);
    }
  });
});

describe("Enkidu: unlocks at the end of the turn after a successful employ", () => {
  it("the reader takes the sentence and leaves the rest for the table", () => {
    const e = dealt(ENKIDU);
    expect(e.unlockAfterSuccessfulPlay).toEqual(["retainer"]);
    expect(e.ability).not.toContain("employ");
  });

  it("the promise is made when the retainer enters play", () => {
    const { v1 } = announce("Robert Carter", dealt(ENKIDU));
    expect(v1.attached.some((p) => p.card.name === "Robert Carter")).toBe(true);
    expect(v1.unlocksAtEndOfTurn).toBe(true);
  });

  it("NEGATIVE: not after recruiting an ally, and not for a vampire without the ability", () => {
    expect(announce("Carlton Van Wyk", dealt(ENKIDU)).v1.unlocksAtEndOfTurn).not.toBe(true);
    expect(announce("Robert Carter").v1.unlocksAtEndOfTurn).not.toBe(true);
  });
});

describe("Petaniqua and Winterlich: recruit as if meeting the requirements", () => {
  it("the reader takes the sentence into the waived tag", () => {
    expect(dealt(PETANIQUA).recruitsAsThoughRequired).toEqual(["werewolf"]);
    expect(dealt(WINTERLICH).recruitsAsThoughRequired).toEqual(["changeling"]);
  });

  it("Petaniqua, a Toreador here, is offered Double Deuce (requires a Gangrel)", () => {
    expect(playOptions(board("Double Deuce").engine, "Double Deuce")).toEqual([]);
    expect(playOptions(board("Double Deuce", dealt(PETANIQUA)).engine, "Double Deuce")).not.toEqual([]);
  });

  it("NEGATIVE: Winterlich's changeling waiver doesn't reach a werewolf", () => {
    expect(playOptions(board("Double Deuce", dealt(WINTERLICH)).engine, "Double Deuce")).toEqual([]);
  });

  it("NEGATIVE: Petaniqua isn't offered a Gangrel ally that isn't a werewolf (Gypsies)", () => {
    expect(playOptions(board("Gypsies", dealt(PETANIQUA)).engine, "Gypsies")).toEqual([]);
  });
});

describe("the four that stay refused, each with its own reason", () => {
  it.each([
    ["Adhiambo (G4)", /^its stealth on actions to enter combat has no built rule yet: /],
    ["Baba Yaga, the Iron Hag (G5)", /^its unlock when a recruit or employ action succeeds has no built rule yet: /],
    ["Szechenyi Jolán, Mother of Horrors (G3)", /^its free unlock in the discard phase has no built rule yet /],
    ["Yusuf, Scribe of Alamut (G2)", /^its free unlock in the discard phase has no built rule yet /],
  ])("%s", (name, why) => {
    expect(refusal(card(name))).toMatch(why);
  });

  it("positive control: Idalia's 'successful equip action' is dealt, as it was before 0.13.02", () => {
    expect(refusal(card("Idalia, Prophet of Guadalajara (G2)"))).toBe("dealt");
  });
});

describe("NEGATIVE: a changed wording keeps a refusal", () => {
  it("Guillaume, with stealth on recruit and equip actions", () => {
    const text = GUILLAUME.text.replace("recruit and employ", "recruit and equip");
    expect(text).not.toBe(GUILLAUME.text);
    expect(refusal(GUILLAUME, text)).toMatch(/^putting a card into play needs a hand tool that isn.t built yet/);
  });

  it("Enkidu, unlocking after a recruit", () => {
    const text = ENKIDU.text.replace("employ a retainer", "recruit an ally");
    expect(text).not.toBe(ENKIDU.text);
    expect(refusal(ENKIDU, text)).not.toBe("dealt");
  });

  it("Petaniqua, with a vampire's requirements waived", () => {
    const text = PETANIQUA.text.replace("a werewolf ally", "a werewolf vampire");
    expect(text).not.toBe(PETANIQUA.text);
    expect(refusal(PETANIQUA, text)).not.toBe("dealt");
  });
});
