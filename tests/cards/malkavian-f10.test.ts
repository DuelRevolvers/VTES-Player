/**
 * Bundle F, wave F10 (docs/malkavian-design.md §13): Gem Ghastly (200498),
 * Aleister Crowley (200043) and Imogen (200631).
 *
 * In every fixture Alice's prey is Bob, and her predator is Carol.
 */

import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, meetsClanAsThough } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";
import registry from "../../src/cards/registry.json";

const GEM = "Gem Ghastly (G5)";
const ALEISTER = "Aleister Crowley (G5)";
const IMOGEN = "Imogen (G2)";

type Seen = { seat: string; window: string; ids: string[] };

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}

/** A vampire's own crypt card, so its handler is reached. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}

/**
 * Answer decisions until the stack is back to the turn. The script's head
 * is taken when it is for that seat and offered, else `pass`, then `end`,
 * then the first option. A script step never offered is a failure.
 */
function drive(engine: VtesEngine, state: GameState, script: Array<[string, string]>): Seen[] {
  const queue = [...script];
  const seen: Seen[] = [];
  let moved = false;
  for (let i = 0; i < 300; i++) {
    if (moved && queue.length === 0 && state.frames.every((f) => f.kind === "turn")) break;
    const dp = engine.decision();
    if (!dp) break;
    const o = dp.options.map((x) => x.id);
    seen.push({ seat: dp.seat, window: dp.window, ids: o });
    const head = queue[0];
    let pick = head && head[0] === dp.seat ? o.find((id) => id.startsWith(head[1])) : undefined;
    if (pick) queue.shift();
    else pick = o.find((id) => id === "pass") ?? o.find((id) => id === "end") ?? o[0];
    engine.choose(pick!);
    moved = true;
  }
  if (queue.length > 0) throw new Error(`never offered: ${JSON.stringify(queue)}`);
  return seen;
}
function offered(seen: Seen[], seatId: string, prefix: string): boolean {
  return seen.some((s) => s.seat === seatId && s.ids.some((id) => id.startsWith(prefix)));
}

// ---------------------------------------------------------------------------

describe("F10 admission", () => {
  it("all three are supported", () => {
    for (const id of ["200498", "200043", "200631"]) {
      expect((supported as Record<string, boolean>)[id]).toBe(true);
    }
  });

  it("Malkavian (Keepers of Tradition) is whole, so it joins the chooser: 12 crypt, 77 library", () => {
    const reg = registry as unknown as {
      precons: Array<{ set: string; name: string; cards: Array<{ id: number; copies: number }> }>;
      entries: Record<string, { card: { kind: string } }>;
    };
    const deck = reg.precons.find((p) => p.set === "Keepers of Tradition" && p.name === "Malkavian");
    expect(deck).toBeDefined();
    let crypt = 0;
    let library = 0;
    for (const c of deck!.cards) {
      const e = reg.entries[String(c.id)];
      expect(e).toBeDefined();
      if (e!.card.kind === "library") {
        library += c.copies;
        expect((supported as Record<string, boolean>)[String(c.id)]).toBe(true);
      } else crypt += c.copies;
    }
    expect([crypt, library]).toEqual([12, 77]);
  });
});

describe("Gem Ghastly (200498)", () => {
  function recruiters(withGem: boolean): string[] {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { clan: "Malkavian" });
    // A second Malkavian of Alice's, who is NOT Gem.
    seat(state, "Alice").minions.push(makeMinion("X", "Alice", { clan: "Malkavian" }));
    if (withGem) asVampire(must(state, "V1"), GEM);
    seat(state, "Alice").hand.push({ id: "pa1", name: "Political Ally" });
    const engine = new VtesEngine(state, testRegistry);
    return ids(engine).filter((o) => o.startsWith("play:Political Ally"));
  }

  it("plays a card requiring a Ventrue (Political Ally) as if she were one", () => {
    const opts = recruiters(true);
    expect(opts.some((o) => o.split(":").includes("V1"))).toBe(true);
  });

  it("NEGATIVE SPACE: without her ability no Malkavian can, and her other vampires still can't", () => {
    expect(recruiters(false)).toEqual([]);
    expect(recruiters(true).some((o) => o.split(":").includes("X"))).toBe(false);
  });

  it("counts for her Methuselah's masters too, and stays a Malkavian otherwise", () => {
    const state = threeSeatGame();
    const gem = asVampire(Object.assign(must(state, "V1"), { clan: "Malkavian" }), GEM);
    expect(meetsClanAsThough(gem, ["Ventrue"], true)).toBe(true);
    expect(meetsClanAsThough(gem, ["Ventrue"])).toBe(true);
    expect(meetsClanAsThough(gem, ["Tremere"], true)).toBe(false);
    expect(gem.clan).toBe("Malkavian");
  });
});

describe("Aleister Crowley (200043)", () => {
  /** Alice's V1 bleeds, Bob's M blocks; the combat is live at before-range. */
  function intoCombat(aleister: boolean) {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
    Object.assign(must(state, "M"), { disciplines: { ani: "basic" }, blood: 5, capacity: 8, strength: 1 });
    seat(state, "Bob").hand.push({ id: "b0", name: "Terror Frenzy" });
    if (aleister) asVampire(must(state, "V1"), ALEISTER);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(combat(state)).toBeDefined();
    for (let i = 0; i < 100 && !(engine.decision()?.seat === "Bob" && ids(engine).includes("pass")); i++) {
      const o = ids(engine);
      runTrace(engine, [[engine.decision()!.seat, o.find((x) => x === "pass") ?? o[0]!]]);
    }
    return ids(engine);
  }

  it("frenzy cards cannot be played on him: Terror Frenzy from his opponent", () => {
    expect(intoCombat(false).some((o) => o.startsWith("play:Terror Frenzy"))).toBe(true);
    expect(intoCombat(true).some((o) => o.startsWith("play:Terror Frenzy"))).toBe(false);
  });

  it("Enrage cannot be put on him, and still can on another vampire", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: { pre: "superior" }, blood: 5 });
    seat(state, "Alice").hand.push({ id: "e1", name: "Enrage" });
    asVampire(must(state, "W"), ALEISTER);
    const engine = new VtesEngine(state, testRegistry);
    const enrage = ids(engine).filter((x) => x.startsWith("play:Enrage:superior"));
    expect(enrage.some((x) => x.split(":").includes("W"))).toBe(false);
    expect(enrage.some((x) => x.split(":").includes("M"))).toBe(true);
  });
});

describe("Imogen (200631)", () => {
  const ACT = `act:${IMOGEN}:V1:granted:V1:swap:`;

  function setup(tweak: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), IMOGEN);
    seat(state, "Bob").ashHeap = [
      { id: "t1", name: "Deflection" },
      { id: "v9", name: "Alexa Draper (G6)", crypt: true },
    ];
    seat(state, "Bob").library.push({ id: "lib1", name: "Conditioning" });
    seat(state, "Alice").ashHeap = [{ id: "a1", name: "Conditioning" }];
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("is offered for each library card in her prey's ash heap", () => {
    const { engine } = setup();
    const opts = ids(engine).filter((o) => o.startsWith(ACT));
    expect(opts).toEqual([`${ACT}Bob:t1`]);
  });

  it("NEGATIVE SPACE: no burnt vampire, not her own ash heap, not a Methuselah with an empty hand", () => {
    // Carol (her predator) has an empty hand in this fixture, and a card
    // in her ash heap.
    const { engine } = setup((s) => void (seat(s, "Carol").ashHeap = [{ id: "c9", name: "Deflection" }]));
    const opts = ids(engine).filter((o) => o.startsWith(ACT));
    expect(opts.some((o) => o.endsWith(":v9"))).toBe(false);
    expect(opts.some((o) => o.includes(":Alice:"))).toBe(false);
    expect(opts.some((o) => o.includes(":Carol:"))).toBe(false);
  });

  it("reaches her predator too, once the predator holds a card", () => {
    const { engine } = setup((s) => {
      seat(s, "Carol").hand.push({ id: "ch", name: "Conditioning" });
      seat(s, "Carol").ashHeap = [{ id: "c9", name: "Deflection" }];
    });
    expect(ids(engine)).toContain(`${ACT}Carol:c9`);
  });

  it("swaps a random card from the hand for the named one: no draw, no pool, Imogen locks", () => {
    const { state, engine } = setup((s) => {
      seat(s, "Bob").hand.push({ id: "d2", name: "Conditioning" }, { id: "d3", name: "Conditioning" });
    });
    const before = seat(state, "Bob").hand.map((c) => c.id);
    drive(engine, state, [["Alice", `${ACT}Bob:t1`]]);
    const bob = seat(state, "Bob");
    expect(bob.hand.some((c) => c.id === "t1")).toBe(true);
    expect(bob.hand.length).toBe(before.length);
    const gone = before.filter((id) => !bob.hand.some((c) => c.id === id));
    expect(gone.length).toBe(1);
    expect((bob.ashHeap ?? []).some((c) => c.id === gone[0])).toBe(true);
    expect((bob.ashHeap ?? []).some((c) => c.id === "t1")).toBe(false);
    expect(bob.library.map((c) => c.id)).toEqual(["lib1"]);
    expect(seat(state, "Alice").pool).toBe(10);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("is Ⓓ at that Methuselah: Bob may block, Carol may not", () => {
    const { state, engine } = setup();
    const seen = drive(engine, state, [["Alice", `${ACT}Bob:t1`]]);
    expect(offered(seen, "Bob", "block:")).toBe(true);
    expect(offered(seen, "Carol", "block:")).toBe(false);
  });

  it("+1 stealth: a blocker with no intercept fails, and the exchange happens", () => {
    const { state, engine } = setup();
    drive(engine, state, [
      ["Alice", `${ACT}Bob:t1`],
      ["Bob", "block:W"],
    ]);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["t1"]);
  });

  it("blocked by 1 intercept: nothing moves", () => {
    const { state, engine } = setup((s) =>
      void must(s, "W").attached.push({
        card: { id: "scope-W", name: "Scope" },
        locked: false,
        usedThisPhase: false,
        statics: { intercept: 1 },
        tags: [],
      }),
    );
    drive(engine, state, [
      ["Alice", `${ACT}Bob:t1`],
      ["Bob", "block:W"],
    ]);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["d1"]);
    expect((seat(state, "Bob").ashHeap ?? []).some((c) => c.id === "t1")).toBe(true);
  });

  it("a named ash heap card gone by resolution: neither half happens", () => {
    const { state, engine } = setup();
    // Announce, then take t1 out of the ash heap before resolution.
    runTrace(engine, [["Alice", `${ACT}Bob:t1`]]);
    seat(state, "Bob").ashHeap = (seat(state, "Bob").ashHeap ?? []).filter((c) => c.id !== "t1");
    drive(engine, state, []);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["d1"]);
    expect((seat(state, "Bob").ashHeap ?? []).map((c) => c.id)).toEqual(["v9"]);
  });
});
