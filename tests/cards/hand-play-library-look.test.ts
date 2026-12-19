/**
 * Any card tables, §13.3 (0.13.43): looking at the top of a library by hand.
 *
 * `readLook` reads a fixed look ("the top card of your library", "the top
 * three cards in your prey's library") into `HandLook`; the window offers
 * the `lookLibrary` tool for it, which records the cards as seen
 * (`CardsRevealed`) and names them in a `handLook` choice only the looking
 * seat is asked. Two move pairs come with it: the top of your own library
 * to its bottom (Kurt Densch), and the top of any library revealed to the
 * table (Reliquary: Biague).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { redactFor } from "../../src/engine/agent.ts";
import type { GameState, HandCardDef, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef, readLook } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => catalog.cards.find((x) => x.name.startsWith(name))!;

/** A one-shot master printing only `text`, read as a hand card. */
const master = (name: string, text: string): HandCardDef => {
  const v = handCardDef({ ...card("Blind Spot"), name, printedName: name, text: `Master.\n${text}` });
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};

const turnOf = (state: GameState): TurnFrame => {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};

/** Alice in her master phase with `def` in hand. Every library has four
 *  cards with names no other zone uses. */
function game(def: HandCardDef): { engine: VtesEngine; state: GameState } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [def.name]: def } };
  Object.assign(turnOf(state), { phase: "master", masterActionsLeft: 1 });
  state.seats[0]!.hand = [{ id: "pk", name: def.name }];
  for (const s of state.seats) {
    s.library = [1, 2, 3, 4].map((i) => ({ id: `${s.id}-L${i}`, name: `${s.id} Card ${i}` }));
  }
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  return { engine, state };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];

/** The `delta` param of the option `id`: the count a look shows. */
const deltaOf = (engine: VtesEngine, id: string): string | undefined => {
  const o = engine.decision()?.options.find((x) => x.id === id);
  return o && "params" in o ? (o.params as Record<string, string>)["delta"] : undefined;
};

/** Play the master; the window's option ids. */
function openWindow(engine: VtesEngine, name: string): string[] {
  engine.choose(`play:${name}:-:pk`);
  for (let i = 0; i < 10; i++) {
    const o = ids(engine);
    if (o.some((x) => x.startsWith(`choice:${name}:pk:hand:`))) return o;
    engine.choose("pass");
  }
  throw new Error(`${name}'s window never opened`);
}

describe("readLook (§13.3)", () => {
  it("reads the four cards' looks", () => {
    const kurt = handVampireDef(card("Kurt Densch"));
    expect("def" in kurt && kurt.def.look).toEqual({ count: 1, whose: "own" });
    const looks = ["Steam Tunnels", "Reliquary: Biague", "Scrying of Secrets"].map((n) => {
      const v = handCardDef(card(n));
      return "def" in v ? v.def.look : v.refused;
    });
    expect(looks).toEqual([
      { count: 3, whose: "prey" },
      { count: 1, whose: "any" },
      { count: 7, whose: "any" },
    ]);
  });

  it("refuses a look it doesn't carry, with its words", () => {
    expect(readLook("Look at up to 3 cards from the top of your library.").refused).toMatch(
      /^no tool shows one player a card in a library yet: "look at up to 3 cards from the top"/i,
    );
    expect(readLook("Look at the top card of his or her library.").refused).toMatch(/^no tool shows one player/);
    // Two different looks on one card.
    expect(
      readLook("Look at the top card of your library. Look at the top three cards of your prey's library.").refused,
    ).toMatch(/^no tool shows one player/);
    expect(readLook("Draw a card.")).toEqual({});
  });
});

describe("the lookLibrary tool (§13.3)", () => {
  it("offers the prey's library only, the printed count, and names it to the looker alone", () => {
    const def = master("Test Peek", "Look at the top three cards in your prey's library.");
    const { engine, state } = game(def);
    const window = openWindow(engine, def.name);
    const looks = window.filter((x) => x.includes(":hand:looklib:"));
    expect(looks).toEqual(["choice:Test Peek:pk:hand:looklib:Bob"]);
    expect(deltaOf(engine, looks[0]!)).toBe("3");

    engine.choose(looks[0]!);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => o.id)).toEqual(["choice:Test Peek:pk:handLook:ok"]);
    expect(dp.options[0]!.label).toContain("Bob Card 1, Bob Card 2, Bob Card 3");
    expect(dp.options[0]!.label).not.toContain("Bob Card 4");
    expect(state.knowledge?.["Alice"]).toEqual(["Bob-L1", "Bob-L2", "Bob-L3"]);
    // No other seat's view carries the names. Bob knows his library's
    // composition (`ownPiles`), never its order: his cards stay unnamed.
    expect(JSON.stringify(redactFor(state, "Carol"))).not.toMatch(/Bob Card [123]/);
    const bobs = redactFor(state, "Bob");
    expect(bobs.seats[1]!.library.map((c) => c.name)).toEqual(["", "", "", ""]);
    expect(JSON.stringify(bobs.frames)).not.toMatch(/Bob Card/);
    // The cards stay where they were.
    engine.choose("choice:Test Peek:pk:handLook:ok");
    expect(state.seats[1]!.library.map((c) => c.id)).toEqual(["Bob-L1", "Bob-L2", "Bob-L3", "Bob-L4"]);
    // Back in the window, the look is not offered again.
    expect(ids(engine).some((x) => x.includes(":hand:looklib:"))).toBe(false);
    expect(ids(engine)).toContain("choice:Test Peek:pk:hand:done");
  });

  it("never shows more cards than the library holds", () => {
    const def = master("Test Peek", "Look at the top three cards in your prey's library.");
    const { engine, state } = game(def);
    state.seats[1]!.library = state.seats[1]!.library.slice(0, 2);
    const window = openWindow(engine, def.name);
    expect(window).toContain("choice:Test Peek:pk:hand:looklib:Bob");
    expect(deltaOf(engine, "choice:Test Peek:pk:hand:looklib:Bob")).toBe("2");
  });

  it("a card with no look offers none", () => {
    const def = master("Test Plain", "Draw a card.");
    const { engine } = game(def);
    expect(openWindow(engine, def.name).some((x) => x.includes(":hand:looklib:"))).toBe(false);
  });

  it("forgets a looked-at card when its library is shuffled", () => {
    const def = master("Test Peek", "Look at the top three cards in your prey's library.");
    const { engine, state } = game(def);
    openWindow(engine, def.name);
    engine.choose("choice:Test Peek:pk:hand:looklib:Bob");
    expect(state.knowledge?.["Alice"]).toHaveLength(3);
    state.knowledge!["Alice"]!.push("d1"); // A hand card she saw stays known.
    (engine as unknown as { emit(e: unknown): void }).emit({ type: "LibraryShuffled", seat: "Bob" });
    expect(state.knowledge?.["Alice"]).toEqual(["d1"]);
  });
});

describe("the library move pairs (§13.3)", () => {
  it("puts the top card of your own library on the bottom, and only yours", () => {
    const def = master("Test Plain", "Draw a card.");
    const { engine, state } = game(def);
    const window = openWindow(engine, def.name);
    const bottoms = window.filter((x) => x.endsWith(":libraryBottom") && x.includes(":move:top:"));
    expect(bottoms).toEqual(["choice:Test Plain:pk:hand:move:top:Alice:libraryBottom"]);
    const [top, ...rest] = state.seats[0]!.library.map((c) => c.id);
    engine.choose(bottoms[0]!);
    expect(state.seats[0]!.library.map((c) => c.id)).toEqual([...rest, top]);
  });

  it("isn't offered when it would change nothing", () => {
    const def = master("Test Plain", "Draw a card.");
    const { engine, state } = game(def);
    state.seats[0]!.library = state.seats[0]!.library.slice(0, 1);
    expect(openWindow(engine, def.name).some((x) => x.endsWith(":move:top:Alice:libraryBottom"))).toBe(false);
  });

  it("reveals the top card of any library to the table, where it is", () => {
    const def = master("Test Plain", "Draw a card.");
    const { engine, state } = game(def);
    const window = openWindow(engine, def.name);
    const reveals = window.filter((x) => x.includes(":move:top:") && x.endsWith(":libraryTop")).sort();
    expect(reveals).toEqual([
      "choice:Test Plain:pk:hand:move:top:Alice:libraryTop",
      "choice:Test Plain:pk:hand:move:top:Bob:libraryTop",
      "choice:Test Plain:pk:hand:move:top:Carol:libraryTop",
    ]);
    engine.choose("choice:Test Plain:pk:hand:move:top:Carol:libraryTop");
    const ev = state.eventLog.at(-1)!;
    expect(ev).toMatchObject({ type: "LibraryTopRevealed", seat: "Carol", name: "Carol Card 1" });
    expect(state.seats[2]!.library[0]!.id).toBe("Carol-L1");
  });
});
