/**
 * Any card tables, step 6: political actions that put themselves in play
 * when their referendum passes, by hand (docs/hand-play-design.md §9.8,
 * built 0.12.61).
 *
 * The engine plays the card's OUTSIDE through the built political path:
 * the referendum, the card held aside until it resolves, and where it goes
 * on a pass: on the calling vampire or into the caller's region (the built
 * `refPutInPlay`), or on the vampire the terms name (`refAttachToChosen`).
 * A Crusade or a Praxis Seizure compiles to the built factories' spec, so
 * its title and city contest as theirs do (p. 39). "<Who> may call a
 * referendum to burn this card" is the built `vulnerableTo`. The engine
 * defs are made up, so no test changes the day a real card of the same
 * shape is built; the reader cases use the catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  expect(c.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c;
};

function def(name: string, extra: Partial<HandCardDef>): HandCardDef {
  return {
    name,
    types: ["Political Action"],
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

const CRUSADE = "Hand Crusade";
const EDICT = "Hand Edict";
const WARD = "Hand Ward";
const DEFS: HandCardDef[] = [
  def(CRUSADE, {
    unique: true,
    staysInPlay: { tags: [], onActor: true, title: { title: "archbishop", city: "Testville" } },
  }),
  def(EDICT, {
    ability: "Lock this card to move 1 blood from the blood bank to a vampire you control.",
    staysInPlay: { tags: [], burnable: {} },
  }),
  // No ability: the reader refuses one on a chosen vampire (below).
  def(WARD, { staysInPlay: { tags: [], chosen: { ready: true } } }),
];

function game(hand: string[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.hand = hand.map((n, i) => ({ id: `h${i}`, name: n }));
  // A title, so the caller's votes can carry the referendum (p. 28).
  Object.assign(state.seats[0]!.minions[0]!, { title: "innerCircle", sect: "camarilla" });
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const on = (state: GameState, minion: string, name: string): PermanentInPlay | undefined =>
  findMinion(state, minion)?.attached.find((p) => p.card.name === name);
const inAshHeap = (state: GameState, name: string): boolean => (state.seats[0]!.ashHeap ?? []).some((c) => c.name === name);

/** Call the referendum with V1 and answer it: Alice votes for it when
 *  `pass`, nobody votes when not (a tie fails, p. 28). Every other
 *  decision is passed, or picks `terms` when the terms are asked. */
function call(engine: VtesEngine, name: string, pass: boolean, terms?: string): void {
  const play = ids(engine.decision()).find((id) => id.startsWith(`play:${name}:`) && id.includes(":V1:"));
  expect(play, `${name} offered to V1`).toBeDefined();
  engine.choose(play!);
  for (let i = 0; i < 400; i++) {
    if (engine.state.frames.every((f) => f.kind === "turn")) return;
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    const o = ids(dp);
    const answer =
      (terms !== undefined ? o.find((id) => id === `terms:${terms}`) : undefined) ??
      (pass ? o.find((id) => id === "vote:V1:for") : undefined) ??
      o.find((id) => id === "pass");
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${o.join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("the referendum never ended");
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals a political action that stays in play by its outside", () => {
  it("a Crusade: the title, its city and the clan's unlock, with nothing left to use by hand", () => {
    const v = handCardDef(card("Crusade: Geneva"));
    expect("def" in v && v.def.staysInPlay).toEqual({
      tags: [],
      onActor: true,
      title: { title: "archbishop", city: "Geneva" },
      unlockIfClan: "Malkavian antitribu",
    });
    expect("def" in v && v.def.unique).toBe(true);
    expect("def" in v && v.def.ability).toBeUndefined();
  });

  it("a city with a full stop in it ('Washington, D.C.') ends its own sentence", () => {
    const v = handCardDef(card("Crusade: Washington, D.C."));
    expect("def" in v && v.def.staysInPlay?.title).toEqual({ title: "archbishop", city: "Washington, D.C." });
  });

  it("a Praxis Seizure: the prince's city and Istanbul's clan rider, both halves one clan", () => {
    const v = handCardDef(card("Praxis Seizure: Venice"));
    expect("def" in v && v.def.staysInPlay).toEqual({
      tags: [],
      onActor: true,
      title: { title: "prince", city: "Venice" },
      clanRider: "Giovanni",
    });
  });

  it("the clans the riders name are clans the catalogue's vampires have (a misspelled one matches nobody)", () => {
    const clans = new Set(catalog.cards.filter((c) => c.kind === "crypt").flatMap((c) => c.clans));
    const named = catalog.cards
      .filter((c) => c.status !== "playable" && c.types.includes("Political Action"))
      .map((c) => handCardDef(c))
      .flatMap((v) => ("def" in v ? [v.def.staysInPlay?.unlockIfClan, v.def.staysInPlay?.clanRider] : []))
      .filter((c): c is string => c !== undefined);
    expect(named.length).toBeGreaterThan(5);
    for (const c of named) expect(clans.has(c), c).toBe(true);
  });

  // Each refusal names its sentence. The last three were found reading the
  // cards this reader first dealt, and are refused for every reader that
  // shares the list.
  it.each([
    ["Crusade: Aragon", /^a card placed this way .*"If Lucita is in play/],
    ["Imperator", /^a clause of the referendum itself .*"Choose a Camarilla vampire with capacity 8 or more\."/],
    ["Gangrel Justicar", /^a clause of the referendum itself .*"In this referendum, each Gangrel gets an extra vote\."/],
    ["Fanfare for Elysium", /^a political action with Discipline lines/],
    ["Giovanni Acceptance", /^sect changes are out of scope/],
    // Since 0.12.92 (§12.7) its burn "during his or her unlock phase" is
    // reported first; the test below keeps the older reader covered.
    ["First Tradition: The Masquerade", /^its player is asked nothing in another Methuselah's unlock.*"Each Methuselah must burn 2 pool during his or her unlock phase"/],
    ["Hierophant", /^a toll on another Methuselah's blocker .*"the blocking vampire burns"/],
  ])("NEGATIVE: %s is refused with its sentence", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  // Anathema was this row's card until Bundle D wave D4 built it
  // (docs/brujah-camarilla-design.md §9), and it is the only card that
  // prints the sentence. The reader's rule still guards a dealt card, so it
  // is asked of Anathema's own text, given an unbuilt card's status.
  it("NEGATIVE: \"blood is reduced to 0\" is refused with its sentence (Anathema's text, unbuilt)", () => {
    const anathema = catalog.cards.find((x) => x.name === "Anathema");
    if (!anathema) throw new Error("no Anathema in the catalogue");
    const unbuilt = card("Hierophant").status;
    const v = handCardDef({ ...anathema, status: unbuilt });
    expect("refused" in v && v.refused).toMatch(/^a replacement for going to torpor .*"blood is reduced to 0"/);
  });

  it("NEGATIVE: a rule every Methuselah keeps is refused for that, with no phase clause to report first", () => {
    const ft = card("First Tradition: The Masquerade");
    const text = ft.text.replace(" during his or her unlock phase", "");
    expect(text).not.toMatch(/phase/);
    const v = handCardDef({ ...ft, text });
    expect("refused" in v && v.refused).toMatch(/^a rule every Methuselah keeps .*"Each Methuselah must"/);
  });
});

// ---------------------------------------------------------------------------
// The spec: the built factories' shape
// ---------------------------------------------------------------------------

describe("a title card compiles to the built factory's spec", () => {
  const built = (name: string) => {
    const s = cardSpecs.find((x) => x.name === name);
    if (!s) throw new Error(`no built ${name}`);
    return s;
  };

  it("a Crusade is the built Crusade, city and all", () => {
    const hand = handSpecFor(
      def("Crusade: Chicago", { unique: true, staysInPlay: { tags: [], onActor: true, title: { title: "archbishop", city: "Chicago" } } }),
    );
    const b = built("Crusade: Chicago");
    expect(hand.modes.map((m) => m.effects)).toEqual(b.modes.map((m) => m.effects));
    expect(hand.permanent).toEqual(b.permanent);
    expect(hand.unique).toBe(true);
  });

  it("a Praxis Seizure with a clan rider is the built Istanbul: the lock and the vote bonus", () => {
    const hand = handSpecFor(
      def("Praxis Seizure: Istanbul", {
        unique: true,
        staysInPlay: { tags: [], onActor: true, title: { title: "prince", city: "Istanbul" }, clanRider: "Banu Haqim" },
      }),
    );
    const b = built("Praxis Seizure: Istanbul");
    expect(hand.modes.map((m) => m.effects)).toEqual(b.modes.map((m) => m.effects));
    expect(hand.permanent).toEqual(b.permanent);
    expect(hand.referendumRiders).toEqual(b.referendumRiders);
  });

  it("the unlock rider is the built one", () => {
    const hand = handSpecFor(
      def("Crusade: X", { staysInPlay: { tags: [], onActor: true, title: { title: "archbishop", city: "X" }, unlockIfClan: "Pander" } }),
    );
    expect(hand.permanent?.unlockBearerAtNextDiscardIfClan).toBe("Pander");
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("on the calling vampire, with a title", () => {
  it("a passed referendum puts it on the caller, who holds the title of its city", () => {
    const state = game([CRUSADE]);
    call(engineFor(state), CRUSADE, true);
    const entry = on(state, "V1", CRUSADE);
    expect(entry?.tags).toEqual(expect.arrayContaining(["Archbishop of Testville", "title"]));
    expect(state.eventLog.some((e) => e.type === "TitleGranted" && e.minion === "V1" && e.city === "Testville")).toBe(true);
    expect(inAshHeap(state, CRUSADE)).toBe(false);
  });

  it("NEGATIVE: a failed referendum puts it nowhere: it goes to the ash heap, and no title is granted", () => {
    const state = game([CRUSADE]);
    call(engineFor(state), CRUSADE, false);
    expect(on(state, "V1", CRUSADE)).toBeUndefined();
    expect(inAshHeap(state, CRUSADE)).toBe(true);
    expect(state.eventLog.some((e) => e.type === "TitleGranted")).toBe(false);
  });
});

describe("on a chosen vampire (the built refAttachToChosen)", () => {
  it("the terms name any Methuselah's ready vampire, and the card answers to the caller (p. 16)", () => {
    const state = game([WARD]);
    const engine = engineFor(state);
    call(engine, WARD, true, "N");
    const entry = on(state, "N", WARD);
    expect(entry?.controller).toBe("Alice");
    expect(inAshHeap(state, WARD)).toBe(false);
  });

  it("NEGATIVE: the reader refuses one with text to use, which its caller couldn't reach on a rival's vampire", () => {
    const base = card("Hierophant");
    const v = handCardDef({ ...base, text: base.text.replace(/ If a vampire blocks[^.]*\./, "") });
    expect("refused" in v && v.refused).toMatch(/^a card put on a vampire another Methuselah may control/);
  });

  it("NEGATIVE: a vampire in torpor isn't among the terms, as 'ready' is printed", () => {
    const state = game([WARD]);
    findMinion(state, "N")!.inTorpor = true;
    const engine = engineFor(state);
    expect(() => call(engine, WARD, true, "N")).toThrow();
  });
});

describe("in the region, and burned by a referendum (the built vulnerableTo)", () => {
  const placed = (burnable: { sect?: "sabbat" }): GameState => {
    const state = game([]);
    state.handPlay!.cards[EDICT] = def(EDICT, { staysInPlay: { tags: [], burnable } });
    state.seats[2]!.permanents.push({
      card: { id: "e0", name: EDICT },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [],
    });
    return state;
  };

  it("a passed referendum puts it in the caller's region", () => {
    const state = game([EDICT]);
    call(engineFor(state), EDICT, true);
    expect(state.seats[0]!.permanents.some((p) => p.card.name === EDICT)).toBe(true);
  });

  it("another Methuselah's vampire may call a referendum to burn it", () => {
    const engine = engineFor(placed({}));
    expect(ids(engine.decision()).some((id) => id.startsWith(`act:${EDICT}:e0:vote:`) && id.endsWith(":V1"))).toBe(true);
  });

  it("NEGATIVE: 'Sabbat vampires can' leaves a Camarilla vampire out", () => {
    const engine = engineFor(placed({ sect: "sabbat" }));
    expect(ids(engine.decision()).some((id) => id.startsWith(`act:${EDICT}:e0:`))).toBe(false);
  });
});
