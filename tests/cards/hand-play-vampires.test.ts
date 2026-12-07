/**
 * Any card tables, step 5: vampires the registry lacks, dealt with their
 * printed stats and their ability played by hand (docs/hand-play-design.md
 * §7, §9.5 step 5, built 0.12.46).
 *
 * The reader's verdicts read real vampires from the catalogue; the engine
 * cases use made-up defs, so no test changes the day a real vampire of the
 * same shape is built.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import registry from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, handSizeOf, redactFor } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { importDeck } from "../../src/ui/deckimport.ts";
import { buildGame, validateDecks, type DeckList } from "../../src/ui/decks.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const reg = registry as unknown as CardRegistry;
const unbuilt = catalog.cards.filter((c) => c.kind === "crypt" && reg.entries[c.id] === undefined);

/** The first unbuilt vampire that fits, asserted to exist. */
function vampire(pick: (c: CatalogCard) => boolean, what: string): CatalogCard {
  const c = unbuilt.find(pick);
  if (!c) throw new Error(`no unbuilt vampire is ${what}`);
  return c;
}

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
 *  puts on it, as the deal does. */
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

const USE = (name: string): string => `ability:${name}:V1:hand`;

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("which vampires an Any card table deals", () => {
  it("refuses a Laibon vampire and a votes title, and says why", () => {
    const laibon = handVampireDef(vampire((c) => c.sect === "Laibon", "Laibon"));
    expect("refused" in laibon && laibon.refused).toMatch(/Laibon/);
    const votes = handVampireDef(vampire((c) => c.title === "2 votes", "a 2 votes title"));
    expect("refused" in votes && votes.refused).toMatch(/2 votes/);
  });

  it("reads a prince's title and city through the one clause parse", () => {
    const card = vampire(
      (c) => c.title === "Prince" && c.sect === "Camarilla" && "def" in handVampireDef(c),
      "a dealable prince",
    );
    const v = handVampireDef(card);
    if (!("def" in v)) throw new Error("refused");
    expect(v.def.title).toBe("prince");
    expect(v.def.titleCity).toBeTruthy();
    expect(v.def.sect).toBe("camarilla");
  });

  it("reads 'While … is ready, you get +1 hand size' into an enforced static", () => {
    const card = vampire(
      (c) =>
        /(?:While|If) \S+ is ready, (?:you get \+1 hand size|your hand size is increased by (?:1|one))\./.test(c.text) &&
        "def" in handVampireDef(c),
      "a dealable +1 hand size vampire",
    );
    const v = handVampireDef(card);
    expect("def" in v && v.def.handSize).toEqual({ amount: 1, whileReady: true });
  });

  it("refuses a vampire whose ability loosens a rule no engine rule applies", () => {
    const card = vampire((c) => /each Methuselah gets \+1 hand size/.test(c.text), "a table-wide hand size");
    const v = handVampireDef(card);
    expect("refused" in v && v.refused).toMatch(/loosens a rule/);
  });

  it("reads the hand-size shape under an accented name (André the Manipulator)", () => {
    const card = vampire((c) => c.name.startsWith("André the Manipulator"), "André the Manipulator");
    const v = handVampireDef(card);
    expect("def" in v && v.def.handSize).toEqual({ amount: 2, whileReady: true });
  });

  it("refuses a clause the engine applies by itself, and a 'cannot' that binds an opponent", () => {
    const hagar = handVampireDef(vampire((c) => c.name.startsWith("Hagar Stone"), "Hagar Stone"));
    expect("refused" in hagar && hagar.refused).toMatch(/do not replace/);
    const ellison = handVampireDef(vampire((c) => c.name.startsWith("Ellison Humboldt"), "Ellison Humboldt"));
    expect("refused" in ellison && ellison.refused).toMatch(/restricts an opponent/);
  });

  it("deals a vampire whose 'cannot' only tightens itself: the table declines the move", () => {
    const card = vampire((c) => /\bGillian cannot perform political actions\./.test(c.text), "Gillian Krader");
    expect("def" in handVampireDef(card)).toBe(true);
  });

  it("reads a printed action's stealth, direction and cost", () => {
    const card = vampire(
      (c) => /as a Ⓓ action that costs 1 pool/.test(c.text) && "def" in handVampireDef(c),
      "a dealable Ⓓ action that costs 1 pool",
    );
    const v = handVampireDef(card);
    expect("def" in v && v.def.action).toEqual({ directed: true, cost: { pool: 1 } });
  });

  it("a vampire with no ability text has no ability to use", () => {
    const card = vampire((c) => /^(?:Camarilla|Sabbat|Independent)\.$/.test(c.text.trim()), "a bare vampire");
    const v = handVampireDef(card);
    expect("def" in v && v.def.ability).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The deck and the deal
// ---------------------------------------------------------------------------

describe("dealing a hand vampire", () => {
  const card = vampire((c) => c.title === "Prince" && "def" in handVampireDef(c), "a dealable prince");
  const deckText = `12 ${card.name}\n60 Deflection`;
  const { byName } = indexCatalog(catalog);

  it("an Any card table imports it with its def; a Whole cards only table refuses it", () => {
    const any = importDeck(deckText, "Alice", { byName });
    expect(any.report.ok, JSON.stringify(any.report.unknown)).toBe(true);
    expect(any.deck?.handVampires?.map((d) => d.id)).toEqual([card.id]);
    const whole = importDeck(deckText, "Alice");
    expect(whole.report.ok).toBe(false);
    expect(validateDecks([any.deck!], new Set(), false).badCryptIds).toEqual([card.id]);
    expect(validateDecks([any.deck!], new Set(), true).ok).toBe(true);
  });

  it("deals it with its printed stats, title and city", () => {
    const deck = importDeck(deckText, "Alice", { byName }).deck!;
    const state = buildGame({ decks: [deck, { ...deck, seat: "Bob" }], seed: 3, maxTurns: null, handPlay: true });
    const def = deck.handVampires![0]!;
    const dealt = [...state.seats[0]!.crypt, ...state.seats[0]!.uncontrolled.map((u) => u.card)][0]!;
    expect(dealt.name).toBe(def.name);
    expect(dealt.capacity).toBe(def.capacity);
    expect(dealt.title).toBe("prince");
    expect(dealt.titleCity).toBe(def.titleCity);
    expect(state.handPlay?.vampires?.[String(card.id)]?.name).toBe(def.name);
  });

  it("a vampire whose id is in the registry is read from the registry, never from a def", () => {
    const built = Object.values(reg.entries).find((e) => e.card.kind === "crypt")!.card;
    const deck: DeckList = {
      kind: "deck",
      seat: "Alice",
      crypt: Array.from({ length: 12 }, () => ({ id: built.id })),
      library: [],
      handVampires: [vdef("Impostor", { id: built.id, capacity: 11 })],
    };
    const state = buildGame({ decks: [deck], seed: 1, maxTurns: null, handPlay: true });
    const dealt = state.seats[0]!.crypt[0] ?? state.seats[0]!.uncontrolled[0]!.card;
    expect(dealt.name).toBe(built.name);
    expect(dealt.capacity).not.toBe(11);
  });
});

// ---------------------------------------------------------------------------
// The ability and the action
// ---------------------------------------------------------------------------

describe("a hand vampire's ability", () => {
  it("is offered to its controller once in a window, and opens its hand window", () => {
    const def = vdef("Hand Vampire", { ability: "Once each turn, gain 1 pool." });
    const { engine } = handVampireGame(def);
    const dp = engine.decision();
    expect(dp?.seat).toBe("Alice");
    expect(ids(dp)).toContain(USE(def.name));
    engine.choose(USE(def.name));
    const w = engine.decision();
    expect(ids(w)).toContain(`choice:${def.name}:V1:hand:done`);
    expect(ids(w)).toContain(`choice:${def.name}:V1:hand:pool:Alice:+1`);
    engine.choose(`choice:${def.name}:V1:hand:done`);
    // The same window: not again (§2, the Shilmulo Tarot bug).
    expect(ids(engine.decision())).not.toContain(USE(def.name));
    const line = engine.state.eventLog.find((e) => e.type === "HandToolUsed" && e.tool === "use");
    expect(line).toMatchObject({ seat: "Alice", card: def.name, target: "V1" });
  });

  it("is not offered for a vampire with no ability text, nor to another seat", () => {
    const { engine } = handVampireGame(vdef("Bare Vampire"));
    expect(ids(engine.decision()).some((id) => id.includes(":hand"))).toBe(false);
    const { state } = handVampireGame(vdef("Hand Vampire", { ability: "Gain 1 pool." }));
    state.seats[0]!.minions[0]!.controller = "Bob";
    const e2 = new VtesEngine(state, registryFor(state, testRegistry));
    expect(ids(e2.decision())).not.toContain(USE("Hand Vampire"));
  });

  it("a vampire with no printed action gets no act: option", () => {
    const { engine } = handVampireGame(vdef("Hand Vampire", { ability: "+1 bleed." }));
    expect(ids(engine.decision()).some((id) => id.startsWith("act:Hand Vampire:"))).toBe(false);
  });

  it("a printed Ⓓ action is offered at each other seat, announced directed with its stealth, and opens the window on success", () => {
    const def = vdef("Acting Vampire", {
      ability: "Acting Vampire can burn 1 pool from a Methuselah as a +1 stealth Ⓓ action.",
      action: { directed: true, stealth: 1 },
    });
    const { engine } = handVampireGame(def);
    const base = `act:${def.name}:V1:hand:V1`;
    const acts = ids(engine.decision()).filter((id) => id.startsWith(base));
    expect(acts.sort()).toEqual([`${base}:Bob`, `${base}:Carol`]);
    engine.choose(`${base}:Carol`);
    const af = engine.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && [af.target, af.directed, af.acting]).toEqual(["Carol", true, "V1"]);
    expect(engine.state.eventLog.some((e) => e.type === "StealthModified" && e.delta === 1)).toBe(true);
    // Nobody blocks: walk to the window.
    for (let i = 0; i < 50; i++) {
      const dp = engine.decision();
      if (dp && ids(dp).includes(`choice:${def.name}:V1:hand:done`)) {
        expect(dp.seat).toBe("Alice");
        return;
      }
      engine.choose(dp!.options.some((o) => o.id === "pass") ? "pass" : dp!.options[0]!.id);
    }
    throw new Error("the window never opened");
  });

  it("its printed cost must be payable", () => {
    const def = vdef("Costly Vampire", {
      ability: "Costly Vampire can gain 1 pool as an action that costs 3 blood.",
      action: { directed: false, cost: { blood: 3 } },
    });
    const { engine } = handVampireGame(def, { blood: 2 });
    expect(ids(engine.decision()).some((id) => id.startsWith("act:Costly Vampire:"))).toBe(false);
    const rich = handVampireGame(def, { blood: 3 });
    expect(ids(rich.engine.decision())).toContain("act:Costly Vampire:V1:hand:V1");
  });

  it("'+1 hand size while ready' is enforced, and lifts in torpor", () => {
    const def = vdef("Wise Vampire", { ability: "", handSize: { amount: 1, whileReady: true } });
    const { state } = handVampireGame(def);
    expect(handSizeOf(state, "Alice")).toBe(8);
    state.seats[0]!.minions[0]!.inTorpor = true;
    expect(handSizeOf(state, "Alice")).toBe(7);
  });

  it("a bot is never offered the ability or the action", () => {
    const def = vdef("Acting Vampire", { ability: "Gain 1 pool as an action.", action: { directed: false } });
    const { state, engine } = handVampireGame(def);
    const dp = engine.decision()!;
    expect(ids(dp)).toContain(USE(def.name));
    const kept = botOptions(state, engine.registry, dp.options).map((o) => o.id);
    expect(kept.some((id) => id.includes(":hand"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The wire
// ---------------------------------------------------------------------------

describe("who is sent a hand vampire's def", () => {
  it("not while it is face down in another seat's crypt or uncontrolled region; once it is in play", () => {
    const def = vdef("Secret Vampire", { ability: "Gain 1 pool." });
    const state = threeSeatGame();
    state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
    const hidden = makeMinion("B9", "Bob", { name: def.name, blood: 0 });
    state.seats[1]!.uncontrolled = [{ card: hidden, counters: 0 }];
    const book = new AliasBook();
    const sent = (seat: string): GameState => book.state(redactFor(state, seat), seat);
    expect(sent("Alice").handPlay?.vampires?.[String(def.id)]).toBeUndefined();
    expect(JSON.stringify(sent("Alice"))).not.toContain("Secret Vampire");
    expect(sent("Bob").handPlay?.vampires?.[String(def.id)]?.name).toBe(def.name);
    state.seats[1]!.uncontrolled = [];
    state.seats[1]!.minions.push({ ...hidden, blood: 5 });
    expect(sent("Alice").handPlay?.vampires?.[String(def.id)]?.name).toBe(def.name);
  });
});
