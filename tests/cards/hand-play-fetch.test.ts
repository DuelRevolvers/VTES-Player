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
 *
 * Path 3b (0.13.03, group E): the built `playFromHand`, with a new cost
 * cut for Jack of Both Sides, and as a before-range ability for White
 * Lily, Fatima al-Faqadi and Castiel.
 *
 * Path 3c (0.13.04): the built `searchEquip`, asked at resolution, for
 * The Summoning's superior and Children of Stone's [vis] lines, and the
 * hand-fetch cost cut for Children of Stone's [tha] line.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandCardDef, HandVampireDef, HandlerRegistry, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { registryWithout, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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
/** Winterlich is refused for "While he is ready, changelings cost you 1
 *  fewer pool" (§12.10.1, 0.13.06), so his waiver is pinned on his text
 *  without that sentence. */
const WINTERLICH_COST = "While he is ready, changelings cost you 1 fewer pool.";
const WINTERLICH_FULL = card("Winterlich (G6)");
const WINTERLICH: CatalogCard = { ...WINTERLICH_FULL, text: WINTERLICH_FULL.text.replace(WINTERLICH_COST, "").trim() };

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
    registry = registryFor(state, testRegistry[hand.name] ? registryWithout(hand.name) : testRegistry);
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
    expect(WINTERLICH.text).not.toBe(WINTERLICH_FULL.text);
    expect(dealt(WINTERLICH).recruitsAsThoughRequired).toEqual(["changeling"]);
  });

  it("NEGATIVE: Winterlich as printed is refused for his cost sentence, not his waiver", () => {
    const v = handVampireDef(WINTERLICH_FULL);
    expect("refused" in v ? v.refused : "dealt").toBe(
      `a cost that holds only while a vampire is ready has no built rule yet: "${WINTERLICH_COST}"`,
    );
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

// ---------------------------------------------------------------------------
// Path 3b (0.13.03): an effect plays a card from your hand (group E)
// ---------------------------------------------------------------------------

const JACK = card("Jack of Both Sides");
const LILY = card("White Lily (G4)");
const FATIMA = card("Fatima al-Faqadi (G2)");
const CASTIEL = card("Castiel (G3)");

const cardDealt = (c: CatalogCard): HandCardDef => {
  const v = handCardDef(c);
  if ("refused" in v) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const cardRefusal = (c: CatalogCard, text = c.text): string => {
  const v = handCardDef({ ...c, text });
  return "refused" in v ? v.refused : "dealt";
};

/** Alice holds Jack of Both Sides and `targets`, one id each (`t0`, `t1`…). */
function jackBoard(targets: string[]) {
  const state = threeSeatGame();
  const jack = cardDealt(JACK);
  state.handPlay = { cards: { [jack.name]: jack } };
  Object.assign(find(state, "V1"), { capacity: 6, blood: 5 });
  alice(state).hand = [{ id: "jk", name: JACK.name }, ...targets.map((n, i) => ({ id: `t${i}`, name: n }))];
  alice(state).library = [{ id: "filler", name: "Conditioning" }];
  return { state, engine: new VtesEngine(state, registryFor(state, testRegistry)) };
}

/** Announce `id` and pass until the action is over. */
function resolve(engine: VtesEngine, state: GameState, id: string): void {
  runTrace(engine, [["Alice", id]]);
  for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
}

describe("Jack of Both Sides: equip or employ from hand, 1 pool or up to 2 blood less", () => {
  it("the reader takes the line into the built playFromHand, at +2 stealth", () => {
    const def = cardDealt(JACK);
    expect(def.modes).toHaveLength(1);
    expect(def.modes[0]!.fetch).toEqual({ types: ["equipment", "retainer"], costCut: { pool: 1, blood: 2 } });
    expect(def.modes[0]!.stealth).toBe(2);
    expect(def.requiresVampire).toBe(true);
  });

  it("a 1-pool equipment costs nothing, and goes on the acting vampire", () => {
    const { state, engine } = jackBoard(["Kevlar Vest"]);
    const ids = playOptions(engine, JACK.name);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toContain(":pool1:");
    resolve(engine, state, ids[0]!);
    expect(find(state, "V1").attached.map((p) => p.card.name)).toContain("Kevlar Vest");
    expect(alice(state).pool).toBe(10);
  });

  it("Ravnos Cache pays for the equipment once, not for Jack as well", () => {
    // The payment's param was also read as the ACTION's own payment, which
    // locked the Cache before the equipment could use it.
    const { state } = jackBoard([".44 Magnum"]);
    alice(state).permanents.push({
      card: { id: "cache", name: "Ravnos Cache" },
      controller: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location", "Ravnos Cache"],
      counters: 2,
      costSource: { for: "equipment", pays: ["blood", "pool"], locks: true },
    });
    alice(state).pool = 1;
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    const paid = playOptions(engine, JACK.name).find((o) => o.includes("cache/0/1"));
    expect(paid).toBeDefined();
    resolve(engine, state, paid!);
    expect(alice(state).pool).toBe(1);
    expect(alice(state).permanents[0]).toMatchObject({ counters: 1, locked: true });
    expect(find(state, "V1").attached.map((p) => p.card.name)).toContain(".44 Magnum");
  });

  it("a 2-pool weapon costs 1 pool; a 2-blood retainer costs no blood; a 1-blood one, none either", () => {
    const rifle = jackBoard(["Sniper Rifle"]);
    resolve(rifle.engine, rifle.state, playOptions(rifle.engine, JACK.name)[0]!);
    expect(alice(rifle.state).pool).toBe(9);

    const servant = jackBoard(["Faithful Servant"]);
    const ids = playOptions(servant.engine, JACK.name);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toContain(":blood2:");
    resolve(servant.engine, servant.state, ids[0]!);
    expect(find(servant.state, "V1").attached.map((p) => p.card.name)).toContain("Faithful Servant");
    // 5, less Jack's own printed 1 blood; the Servant's 2 are cut away.
    expect(find(servant.state, "V1").blood).toBe(4);

    // "Up to 2": capped at the cost, so never below 0.
    const teller = jackBoard(["Robert Carter"]);
    const one = playOptions(teller.engine, JACK.name);
    expect(one).toHaveLength(1);
    expect(one[0]).toContain(":blood1:");
    expect(one[0]).not.toContain(":blood2:");
  });

  it("NEGATIVE: no cut on the resource a card doesn't cost", () => {
    const { engine } = jackBoard(["Kevlar Vest"]);
    expect(playOptions(engine, JACK.name).some((id) => id.includes(":blood"))).toBe(false);
  });

  it("NEGATIVE: not offered with no equipment or retainer in hand", () => {
    const { engine } = jackBoard(["Conditioning"]);
    expect(playOptions(engine, JACK.name)).toEqual([]);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = JACK.text.replace("by up to 2 blood", "by up to 3 blood");
    expect(text).not.toBe(JACK.text);
    expect(cardRefusal(JACK, text)).toMatch(/^putting a card into play needs a hand tool that isn.t built yet/);
  });
});

/** Alice bleeds with V1 (the hand vampire `hand`), W blocks; V1 holds
 *  `attached`; Alice's hand is `inHand`. Walks to Alice's first
 *  `combat.beforeRange` decision. */
function lilyCombat(hand: HandVampireDef, inHand: string[], attached: string[] = []) {
  const { state, engine } = board("Conditioning", hand);
  alice(state).hand = inHand.map((n, i) => ({ id: `h${i}`, name: n }));
  const v1 = find(state, "V1");
  for (const [i, n] of attached.entries()) {
    const h = testRegistry[n]!;
    v1.attached.push({
      card: { id: `a${i}`, name: n },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: h.permanentStatics ?? {},
      tags: h.permanentTags ?? [],
    });
  }
  runTrace(engine, [["Alice", "bleed:V1"]]);
  const step = (until: (dp: NonNullable<ReturnType<VtesEngine["decision"]>>) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const dp = engine.decision();
      if (!dp) throw new Error("no decision");
      if (until(dp)) return dp;
      const pick = ["block:W", "pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id));
      engine.choose(pick ?? dp.options[0]!.id);
    }
    throw new Error("never reached");
  };
  return { state, engine, step };
}
const equips = (dp: { options: Array<{ id: string }> }, name: string): string[] =>
  dp.options.map((o) => o.id).filter((id) => id.startsWith(`ability:${name}:V1:equip:`));
const atRange = (dp: { seat: string; window: string }) => dp.seat === "Alice" && dp.window === "combat.beforeRange";

describe("White Lily, Fatima, Castiel: equip a weapon from hand before range", () => {
  it("the reader takes each sentence", () => {
    expect(dealt(LILY).combatEquip).toEqual({ tags: ["weapon"], once: true });
    expect(dealt(FATIMA).combatEquip).toEqual({ tags: ["weapon"], once: true });
    expect(dealt(FATIMA).bloodCursed).toBe(true);
    expect(dealt(CASTIEL).combatEquip).toEqual({ tags: ["melee"], unlessHolding: ["melee"] });
  });

  it("White Lily is offered each weapon, not a non-weapon, and pays as normal", () => {
    const { state, engine, step } = lilyCombat(dealt(LILY), ["Bastard Sword", "Desert Eagle", "Kevlar Vest"]);
    const dp = step(atRange);
    const offered = equips(dp, LILY.name);
    expect(offered).toHaveLength(2);
    expect(offered.some((id) => id.includes(":h2:"))).toBe(false);
    engine.choose(offered.find((id) => id.includes(":h0:"))!);
    expect(find(state, "V1").attached.map((p) => p.card.name)).toContain("Bastard Sword");
    expect(alice(state).pool).toBe(9);
  });

  it("NEGATIVE: once each combat, and not after range is determined", () => {
    const { engine, step } = lilyCombat(dealt(LILY), ["Bastard Sword", "Desert Eagle"]);
    const first = step(atRange);
    engine.choose(equips(first, LILY.name)[0]!);
    const seen: string[] = [];
    step((dp) => {
      seen.push(...equips(dp, LILY.name));
      return dp.window === "combat.chooseStrike" || dp.window.startsWith("turn.");
    });
    expect(seen).toEqual([]);
  });

  it("NEGATIVE: not for a vampire without the ability (Petaniqua)", () => {
    const { step } = lilyCombat(dealt(PETANIQUA), ["Bastard Sword"]);
    expect(equips(step(atRange), PETANIQUA.name)).toEqual([]);
  });

  it("Castiel is offered a melee weapon only, while he holds no melee weapon", () => {
    const bare = lilyCombat(dealt(CASTIEL), ["Bastard Sword", "Desert Eagle"]);
    const offered = equips(bare.step(atRange), CASTIEL.name);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toContain(":h0:");

    // Positive control: a non-melee item in hand to his name doesn't bar it.
    const vest = lilyCombat(dealt(CASTIEL), ["Bastard Sword"], ["Kevlar Vest"]);
    expect(equips(vest.step(atRange), CASTIEL.name)).toHaveLength(1);

    const armed = lilyCombat(dealt(CASTIEL), ["Bastard Sword"], ["Meat Cleaver"]);
    expect(equips(armed.step(atRange), CASTIEL.name)).toEqual([]);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = LILY.text.replace("Once each combat", "Once each round");
    expect(text).not.toBe(LILY.text);
    expect(refusal(LILY, text)).not.toBe("dealt");
  });
});

// ---------------------------------------------------------------------------
// Path 3c: searches into play (The Summoning, Children of Stone)
// ---------------------------------------------------------------------------

const SUMMONING = card("The Summoning");
const STONE = card("Children of Stone");
const RAZOR_BAT = card("Razor Bat");

/** Alice's V1 holds `play`, with `disciplines` and `clan`; `hand` and
 *  `library` are named cards (`h0`…, `l0`…). Hand-dealt cards are the
 *  played card and Razor Bat. */
function searchBoard(
  play: CatalogCard,
  disciplines: Record<string, "basic" | "superior">,
  hand: string[],
  library: string[],
  clan = "Toreador",
) {
  const state = threeSeatGame();
  const defs = [cardDealt(play), cardDealt(RAZOR_BAT)];
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  Object.assign(find(state, "V1"), { capacity: 6, blood: 5, clan, sect: "camarilla", sterile: false, disciplines });
  alice(state).hand = [{ id: "pv1", name: play.name }, ...hand.map((n, i) => ({ id: `h${i}`, name: n }))];
  // Fillers on top: the played card's replacement draws one (p. 7).
  alice(state).library = [
    { id: "f0", name: "Conditioning" },
    { id: "f1", name: "Conditioning" },
    ...library.map((n, i) => ({ id: `l${i}`, name: n })),
  ];
  // Goblinism has been built since, and a built handler wins over a def.
  const base = play === GOBLINISM ? registryWithout(play.name) : testRegistry;
  return { state, engine: new VtesEngine(state, registryFor(state, base)) };
}

/** Announce the `level` play of `play` with V1, let it succeed, and return
 *  the search's answers once Alice is asked. */
function toSearch(engine: VtesEngine, play: CatalogCard, level: string): string[] {
  const id = playOptions(engine, play.name).find((x) => x.includes(`:${level}:`));
  if (!id) throw new Error(`V1 isn't offered ${play.name} at ${level}`);
  runTrace(engine, [["Alice", id]]);
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hits = dp.options.map((o) => o.id).filter((x) => x.includes(":searchEquip:"));
    if (hits.length > 0) return hits;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  throw new Error("the search was never asked");
}

/** Answer the search with `answer` and pass until the action is over. */
function answer(engine: VtesEngine, state: GameState, id: string): void {
  engine.choose(id);
  for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
}

describe("The Summoning superior: recruit an ally from the library", () => {
  it("the reader takes the [PRE] line into the built search; [pre] stays a hand-window search", () => {
    const def = cardDealt(SUMMONING);
    expect(def.modes.map((m) => m.level)).toEqual(["basic", "superior"]);
    expect(def.modes[1]!.search).toEqual({ types: ["ally"] });
    expect(def.modes[1]!.stealth).toBe(1);
    expect(def.modes[0]!.search).toBeUndefined();
    expect(def.modes[0]!.fetch).toBeUndefined();
  });

  it("offers each ally V1 could recruit, and Find nothing; the ally enters play, paid as normal", () => {
    const lib = ["Carlton Van Wyk", "Faithful Servant", "Gypsies", "Kevlar Vest"];
    const a = searchBoard(SUMMONING, { pre: "superior" }, ["Carlton Van Wyk"], lib);
    const ids = toSearch(a.engine, SUMMONING, "superior");
    // The library's Carlton (l0) only: not the hand's copy (h0), not a
    // retainer or equipment, and not Gypsies, which requires a Gangrel.
    expect(ids).toEqual([`choice:${SUMMONING.name}:pv1:searchEquip:l0`, `choice:${SUMMONING.name}:pv1:searchEquip:none`]);
    answer(a.engine, a.state, ids[0]!);
    expect(alice(a.state).minions.some((m) => m.id === "l0" && m.kind === "ally")).toBe(true);
    expect(alice(a.state).library.some((c) => c.id === "l0")).toBe(false);

    const b = searchBoard(SUMMONING, { pre: "superior" }, ["Carlton Van Wyk"], lib);
    answer(b.engine, b.state, toSearch(b.engine, SUMMONING, "superior").at(-1)!);
    expect(alice(b.state).minions.some((m) => m.kind === "ally")).toBe(false);
    // Carlton's 2 pool, against finding nothing.
    expect(alice(b.state).pool - alice(a.state).pool).toBe(2);
  });

  it("NEGATIVE: the basic play is not offered the search", () => {
    const { engine } = searchBoard(SUMMONING, { pre: "superior" }, [], ["Carlton Van Wyk"]);
    expect(playOptions(engine, SUMMONING.name).some((x) => x.includes(":basic:"))).toBe(true);
    const def = cardDealt(SUMMONING);
    expect(def.modes.filter((m) => m.search)).toHaveLength(1);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = SUMMONING.text.replace("This vampire recruits that ally", "This vampire recruits that ally or retainer");
    expect(text).not.toBe(SUMMONING.text);
    expect(cardRefusal(SUMMONING, text)).not.toBe("dealt");
  });
});

describe("Children of Stone: equip from hand, or find a gargoyle creature retainer", () => {
  it("the reader takes all three lines, at +2 stealth", () => {
    const def = cardDealt(STONE);
    expect(def.modes.map((m) => [m.level, m.disciplines.join()])).toEqual([
      ["basic", "tha"],
      ["basic", "vis"],
      ["superior", "vis"],
    ]);
    expect(def.modes[0]!.fetch).toEqual({ types: ["equipment"], costCut: { pool: 1, blood: 1 } });
    expect(def.modes[1]!.search).toEqual({ types: ["retainer"], tags: ["gargoyle"], alsoHand: true });
    expect(def.modes[2]!.search).toEqual({
      types: ["retainer"],
      tags: ["gargoyle"],
      alsoHand: true,
      costCut: { pool: 1, blood: 1 },
    });
    expect(def.modes.every((m) => m.stealth === 2)).toBe(true);
  });

  it("a hand retainer carries its printed kind: Razor Bat is a gargoyle creature", () => {
    expect(cardDealt(RAZOR_BAT).kinds).toEqual(["gargoyle", "creature"]);
    expect(cardDealt(card("Faithful Servant")).kinds).toEqual(["mortal"]);
  });

  it("[vis] finds a Razor Bat in the library or the hand, and no other retainer", () => {
    const lib = ["Razor Bat", "Faithful Servant"];
    const a = searchBoard(STONE, { vis: "basic" }, ["Razor Bat"], lib, "Gargoyle");
    const ids = toSearch(a.engine, STONE, "basic");
    expect(ids).toEqual([
      `choice:${STONE.name}:pv1:searchEquip:l0`,
      `choice:${STONE.name}:pv1:searchEquip:h0`,
      `choice:${STONE.name}:pv1:searchEquip:none`,
    ]);
    answer(a.engine, a.state, ids[1]!);
    expect(find(a.state, "V1").attached.map((p) => p.card.id)).toContain("h0");
    expect(alice(a.state).hand.some((c) => c.id === "h0")).toBe(false);

    const b = searchBoard(STONE, { vis: "basic" }, ["Razor Bat"], lib, "Gargoyle");
    answer(b.engine, b.state, toSearch(b.engine, STONE, "basic").at(-1)!);
    // Razor Bat's 2 pool, as normal.
    expect(alice(b.state).pool - alice(a.state).pool).toBe(2);
  });

  it("[VIS] takes 1 pool off a pool-cost retainer, and offers no blood cut", () => {
    const a = searchBoard(STONE, { vis: "superior" }, [], ["Razor Bat"], "Gargoyle");
    const ids = toSearch(a.engine, STONE, "superior");
    expect(ids).toEqual([`choice:${STONE.name}:pv1:searchEquip:l0:pool1`, `choice:${STONE.name}:pv1:searchEquip:none`]);
    answer(a.engine, a.state, ids[0]!);
    expect(find(a.state, "V1").attached.map((p) => p.card.id)).toContain("l0");

    const b = searchBoard(STONE, { vis: "superior" }, [], ["Razor Bat"], "Gargoyle");
    answer(b.engine, b.state, toSearch(b.engine, STONE, "superior").at(-1)!);
    expect(alice(b.state).pool - alice(a.state).pool).toBe(1);
  });

  it("NEGATIVE: Razor Bat isn't found for a vampire that isn't a Gargoyle", () => {
    const { engine } = searchBoard(STONE, { vis: "basic" }, ["Razor Bat"], ["Razor Bat"], "Toreador");
    expect(toSearch(engine, STONE, "basic")).toEqual([`choice:${STONE.name}:pv1:searchEquip:none`]);
  });

  it("[tha] equips from hand with 1 pool off, and isn't offered with no equipment in hand", () => {
    const { engine } = searchBoard(STONE, { tha: "basic" }, ["Kevlar Vest"], []);
    const ids = playOptions(engine, STONE.name);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toContain(":pool1:");
    const none = searchBoard(STONE, { tha: "basic" }, ["Faithful Servant"], []);
    expect(playOptions(none.engine, STONE.name)).toEqual([]);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = STONE.text.replace("gargoyle creature retainer", "creature retainer");
    expect(text).not.toBe(STONE.text);
    expect(cardRefusal(STONE, text)).not.toBe("dealt");
  });
});

// ---------------------------------------------------------------------------
// Question 11: a master from a library (Bindusara, Goblinism superior)
// ---------------------------------------------------------------------------

const BINDUSARA = card("Bindusara, Historian of the Kindred (G2)");
const GOBLINISM = card("Goblinism");

/** A plain master in play under `seat`, by name. */
function masterInPlay(state: GameState, seat: string, id: string, name: string): void {
  state.seats.find((s) => s.id === seat)!.permanents.push({
    card: { id, name },
    controller: seat,
    owner: seat,
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["location"],
  });
}

/** V1 as Bindusara, with `library` (`l0`…) under two fillers; walk to his
 *  action, take it, and return the search's answers once Alice is asked. */
function bindusaraSearch(library: string[], setup?: (state: GameState) => void) {
  const { state, engine } = board("Conditioning", dealt(BINDUSARA));
  alice(state).library = [
    { id: "f0", name: "Conditioning" },
    { id: "f1", name: "Conditioning" },
    ...library.map((n, i) => ({ id: `l${i}`, name: n })),
  ];
  setup?.(state);
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const act = dp.options.find((o) => o.id.startsWith(`act:${BINDUSARA.name}:V1:hand:V1`));
    if (act) {
      engine.choose(act.id);
      break;
    }
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hits = dp.options.map((o) => o.id).filter((x) => x.includes(":searchEquip:"));
    if (hits.length > 0) return { state, engine, ids: hits };
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
  throw new Error("Bindusara's search was never asked");
}

describe("question 11: the plain-master entry", () => {
  it("a plain location has it; a location with counters has its tags and no entry", () => {
    const reg = testRegistry;
    expect(reg["Elder Library"]!.masterEntry).toBeDefined();
    expect(reg["Secure Haven"]!.masterTags?.()).toEqual(["Secure Haven", "location", "haven"]);
    expect(reg["Powerbase: Chicago"]!.masterTags).toBeDefined();
    expect(reg["Powerbase: Chicago"]!.masterEntry).toBeUndefined();
  });
});

describe("Bindusara: search for a named library and put it in play", () => {
  it("the reader takes the sentence into his action's search, and keeps +1 bleed", () => {
    const def = dealt(BINDUSARA);
    expect(def.actionSearch).toEqual({ names: ["Arcane Library", "Elder Library", "Fragment of the Book of Nod"] });
    expect(def.action).toEqual({ directed: false });
    expect(def.ability).toBe("+1 bleed.");
  });

  it("offers each named master, and no other location; it enters play under Alice, paid as normal", () => {
    const lib = ["Elder Library", "Information Highway", "Arcane Library", "Fragment of the Book of Nod"];
    const a = bindusaraSearch(lib);
    const id = (x: string) => `choice:${BINDUSARA.name}:V1:searchEquip:${x}`;
    expect(a.ids).toEqual([id("l0"), id("l2"), id("l3"), id("none")]);
    a.engine.choose(id("l2"));
    expect(alice(a.state).permanents.some((p) => p.card.id === "l2" && p.card.name === "Arcane Library")).toBe(true);
    expect(alice(a.state).library.some((c) => c.id === "l2")).toBe(false);

    const b = bindusaraSearch(lib);
    b.engine.choose(id("none"));
    // Arcane Library's 2 pool, against finding nothing.
    expect(alice(b.state).pool - alice(a.state).pool).toBe(2);
  });

  it("NEGATIVE: not a copy Alice already controls (p. 17); another seat's copy is contested", () => {
    const own = bindusaraSearch(["Elder Library"], (s) => masterInPlay(s, "Alice", "el", "Elder Library"));
    expect(own.ids).toEqual([`choice:${BINDUSARA.name}:V1:searchEquip:none`]);

    const theirs = bindusaraSearch(["Elder Library"], (s) => masterInPlay(s, "Bob", "el", "Elder Library"));
    expect(theirs.ids[0]).toBe(`choice:${BINDUSARA.name}:V1:searchEquip:l0`);
    theirs.engine.choose(theirs.ids[0]!);
    expect(theirs.state.eventLog.some((e) => e.type === "ContestBegan")).toBe(true);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = BINDUSARA.text.replace("or Fragment of the Book of Nod", "or any location");
    expect(text).not.toBe(BINDUSARA.text);
    expect(refusal(BINDUSARA, text)).not.toBe("dealt");
  });
});

describe("Goblinism superior: a location to hand, or a haven on this vampire", () => {
  it("the reader takes [MYT] into the search, at [myt]'s +1 stealth; [myt] stays a hand-window search", () => {
    const def = cardDealt(GOBLINISM);
    expect(def.modes.map((m) => [m.level, m.disciplines.join()])).toEqual([
      ["basic", "pot"],
      ["basic", "myt"],
      ["superior", "myt"],
    ]);
    expect(def.modes[2]!.search).toEqual({
      types: ["master", "equipment"],
      tags: ["location"],
      toHand: { intoPlayTags: ["haven"] },
    });
    expect(def.modes[2]!.stealth).toBe(1);
    expect(def.modes[1]!.search).toBeUndefined();
  });

  it("a haven may go on V1 or to the hand; a location only to the hand; equipment not at all", () => {
    const lib = ["Secure Haven", "Elder Library", "Kevlar Vest"];
    const id = (x: string) => `choice:${GOBLINISM.name}:pv1:searchEquip:${x}`;
    const a = searchBoard(GOBLINISM, { myt: "superior" }, [], lib);
    const ids = toSearch(a.engine, GOBLINISM, "superior");
    expect(ids).toEqual([id("l0"), id("l0:hand"), id("l1:hand"), id("none")]);
    answer(a.engine, a.state, id("l0"));
    expect(find(a.state, "V1").attached.map((p) => p.card.name)).toContain("Secure Haven");

    const b = searchBoard(GOBLINISM, { myt: "superior" }, [], lib);
    toSearch(b.engine, GOBLINISM, "superior");
    answer(b.engine, b.state, id("l1:hand"));
    expect(alice(b.state).hand.some((c) => c.id === "l1")).toBe(true);
    const shown = b.state.eventLog.find((e) => e.type === "CardSearchedToHand");
    expect(shown && "hidden" in shown ? shown.hidden : undefined).toBeUndefined();
    // Secure Haven's 1 pool, against a card taken to the hand.
    expect(alice(b.state).pool - alice(a.state).pool).toBe(1);
  });

  it("NEGATIVE: the haven isn't put on V1 when Alice already controls one; it can still go to the hand", () => {
    const a = searchBoard(GOBLINISM, { myt: "superior" }, [], ["Secure Haven"]);
    masterInPlay(a.state, "Alice", "sh", "Secure Haven");
    const id = (x: string) => `choice:${GOBLINISM.name}:pv1:searchEquip:${x}`;
    expect(toSearch(a.engine, GOBLINISM, "superior")).toEqual([id("l0:hand"), id("none")]);
  });

  it("NEGATIVE: a changed wording is refused", () => {
    const text = GOBLINISM.text.replace("is a haven", "is a location");
    expect(text).not.toBe(GOBLINISM.text);
    expect(cardRefusal(GOBLINISM, text)).not.toBe("dealt");
  });
});
