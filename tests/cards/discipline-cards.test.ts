/**
 * Derived traits + the six Discipline master cards
 * (docs/derived-traits-design.md): "+1 level of <D> and +1 capacity".
 *
 * Capacity and Disciplines used to be plain stored fields. These tests pin
 * the derived behaviour, because a card that raises either must change what
 * the card compiler, the blood ceiling and the influence phase all see.
 */

import { describe, expect, it } from "vitest";
import registry from "../../src/cards/registry.json";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { capacityOf, disciplinesOf, VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

/** Alice holds the named Discipline card, with a master phase action to
 *  spend (the shared fixture starts mid-turn, in the minion phase). */
function game(card: string, disc: Record<string, "basic" | "superior"> = {}): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind === "turn") {
    tf.phase = "master";
    tf.masterActionsLeft = 1;
  }
  Object.assign(state.seats[0]!.minions[0]!, { disciplines: disc });
  state.seats[0]!.hand = [{ id: "c", name: card }];
  return state;
}

/** Play the master card and let its as-played window close. */
function playMaster(engine: VtesEngine, optionPrefix: string): void {
  runTrace(engine, [
    ["Alice", optionPrefix],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // as played
  ]);
}

describe("derived traits", () => {
  it("capacityOf and disciplinesOf pass through an untouched vampire", () => {
    const m = makeMinion("X", "Alice", { capacity: 5, disciplines: { dom: "basic" } });
    expect(capacityOf(m)).toBe(5);
    // The same object, not a copy — the common case allocates nothing.
    expect(disciplinesOf(m)).toBe(m.disciplines);
  });

  it("raises none → basic → superior, and stops at superior", () => {
    const boost = (code: string) => ({
      card: { id: `d-${code}`, name: "Celerity" },
      locked: false,
      usedThisPhase: false,
      statics: { disciplineBoost: code, capacityBonus: 1 },
      tags: [],
    });
    const m = makeMinion("X", "Alice", { capacity: 4, disciplines: { pot: "basic" } });

    m.attached.push(boost("cel"));
    expect(disciplinesOf(m)["cel"]).toBe("basic"); // had none
    expect(capacityOf(m)).toBe(5);

    m.attached.push(boost("cel"));
    expect(disciplinesOf(m)["cel"]).toBe("superior"); // two copies stack
    expect(capacityOf(m)).toBe(6);

    m.attached.push(boost("pot"));
    expect(disciplinesOf(m)["pot"]).toBe("superior"); // basic → superior
    m.attached.push(boost("pot"));
    expect(disciplinesOf(m)["pot"]).toBe("superior"); // ceiling holds
  });
});

describe("Discipline master cards", () => {
  it("puts Celerity on a vampire and grants the level and the capacity", () => {
    const state = game("Celerity");
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Celerity");

    const v1 = find(state, "V1");
    expect(v1.attached.map((p) => p.card.name)).toContain("Celerity");
    expect(disciplinesOf(v1)["cel"]).toBe("basic");
    expect(capacityOf(v1)).toBe(v1.capacity + 1);
  });

  it("is not playable on a vampire who already has the superior Discipline", () => {
    const state = game("Celerity", { cel: "superior" });
    const engine = new VtesEngine(state, testRegistry);
    expect(
      engine.decision()!.options.some((o) => o.id.includes("Celerity")),
    ).toBe(false);
  });

  it("IS playable on a vampire with only the basic Discipline", () => {
    const state = game("Dominate", { dom: "basic" });
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Dominate");
    expect(disciplinesOf(find(state, "V1"))["dom"]).toBe("superior");
  });

  it("unlocks a card the vampire could not otherwise play", () => {
    // The integration that matters: the card compiler's discipline gate has
    // to read disciplinesOf, not the printed record. Lost in Crowds needs
    // Obfuscate, and V1 has none of its own.
    const offered = (withCard: boolean): boolean => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      v1.disciplines = {};
      if (withCard) {
        v1.attached.push({
          card: { id: "obf1", name: "Obfuscate" },
          locked: false,
          usedThisPhase: false,
          statics: { disciplineBoost: "obf", capacityBonus: 1 },
          tags: ["discipline"],
        });
      }
      state.seats[0]!.hand = [{ id: "lic", name: "Lost in Crowds" }];
      const engine = new VtesEngine(state, testRegistry);
      // Bleed, then let Bob block so the +1 stealth is "needed" (p. 26).
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
        ["Alice", "pass"],
        ["Bob", "block:M"],
      ]);
      return engine.decision()!.options.some((o) => o.id.includes("Lost in Crowds"));
    };

    expect(offered(false)).toBe(false); // no Obfuscate of its own
    expect(offered(true)).toBe(true); // the master card supplies it
  });

  it("raises the blood ceiling — the vampire can hold the extra point", () => {
    const state = game("Potence");
    const v1 = state.seats[0]!.minions[0]!;
    v1.capacity = 4;
    v1.blood = 4; // already full at the PRINTED capacity
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Potence");

    expect(capacityOf(find(state, "V1"))).toBe(5);
    // A hunt now has somewhere to put a point that would otherwise have
    // drained straight back to the blood bank (p. 11).
    runTrace(engine, [
      ["Alice", "pass"], // end the master phase
      ["Alice", "hunt:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // effects
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(find(state, "V1").blood).toBe(5);
  });

  it("covers all eighteen Disciplines, each with its capacity", () => {
    for (const [name, code] of [
      // WAVE D1 (docs/data-cards-plan.md §6.2).
      ["Dementation", "dem"],
      ["Vicissitude", "vic"],
      ["Obtenebration", "obt"],
      ["Serpentis", "ser"],
      ["Quietus", "qui"],
      // Owner ruling 2026-12-03: masters are never left out as inert.
      ["Chimerstry", "chi"],
      ["Necromancy", "nec"],
      ["Celerity", "cel"],
      ["Dominate", "dom"],
      ["Obfuscate", "obf"],
      ["Potence", "pot"],
      ["Protean", "pro"],
      ["Oblivion", "obl"],
      ["Animalism", "ani"],
      ["Auspex", "aus"],
      ["Fortitude", "for"],
      ["Presence", "pre"],
      ["Thaumaturgy", "tha"],
    ] as const) {
      const state = game(name);
      const printed = state.seats[0]!.minions[0]!.capacity;
      const engine = new VtesEngine(state, testRegistry);
      playMaster(engine, `play:${name}`);
      expect(disciplinesOf(find(state, "V1"))[code], name).toBe("basic");
      expect(capacityOf(find(state, "V1")), name).toBe(printed + 1);
    }
  });

  it("wave D1: refused on superior, taken on basic, for each of the five", () => {
    for (const [name, code] of [
      ["Dementation", "dem"],
      ["Vicissitude", "vic"],
      ["Obtenebration", "obt"],
      ["Serpentis", "ser"],
      ["Quietus", "qui"],
    ] as const) {
      // Superior already: not offered at all (the card's last sentence).
      const sup = new VtesEngine(game(name, { [code]: "superior" }), testRegistry);
      expect(sup.decision()!.options.some((o) => o.id.includes(name)), name).toBe(false);
      // Basic: offered, and raises it to superior.
      const state = game(name, { [code]: "basic" });
      playMaster(new VtesEngine(state, testRegistry), `play:${name}`);
      expect(disciplinesOf(find(state, "V1"))[code], name).toBe("superior");
    }
  });

  it("wave D1: Dementation makes a [dem] card playable that was not", () => {
    // Eyes of Chaos (wave D2) is a Dementation bleed modifier. V1 has no
    // Dementation of its own, so the master is the only way it plays.
    const offered = (withCard: boolean): boolean => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      v1.disciplines = {};
      v1.blood = 4;
      if (withCard) {
        v1.attached.push({
          card: { id: "dem1", name: "Dementation" },
          locked: false,
          usedThisPhase: false,
          statics: { disciplineBoost: "dem", capacityBonus: 1 },
          tags: ["discipline"],
        });
      }
      state.seats[0]!.hand = [{ id: "eoc", name: "Eyes of Chaos" }];
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
      ]);
      expect(engine.decision()!.seat).toBe("Alice");
      return engine.decision()!.options.some((o) => o.id.startsWith("play:Eyes of Chaos:basic:V1"));
    };
    expect(offered(false)).toBe(false);
    expect(offered(true)).toBe(true);
  });

  /**
   * §0, pinned as a REASON rather than as a number.
   *
   * Which Discipline masters belong in the pool is not a preference: a
   * card granting a Discipline that no card in the pool requires is whole
   * and INERT, which is the Tradition Upheld shape. So the set of
   * Discipline masters must be exactly the set of Disciplines the library
   * asks for — and when the library widens into a clan whose Discipline
   * nothing yet requires, this fails and names the card to add.
   * docs/discipline-masters-design.md
   */
  it("§0: exactly the Disciplines the pool actually requires", () => {
    // LIBRARY cards only. A crypt card's Disciplines are levels it HAS,
    // not a requirement it makes — the distinction the clan-vocabulary
    // test had to learn the hard way.
    const entries = (Object.values(registry.entries) as Array<{
      supported: boolean;
      card: { kind: string; disciplines?: string[]; cardText: string; name: string };
    }>).filter((e) => e.supported && e.card.kind === "library");
    const required = new Set<string>();
    for (const e of entries) {
      for (const d of e.card.disciplines ?? []) required.add(d.toLowerCase());
    }
    const granted = new Set<string>();
    for (const e of entries) {
      // "+1 level of", "1 level of" or Abombwe's "ONE level of".
      const m = /(?:\+?1|one) level of [^[]*\[([a-z]+)\]/.exec(e.card.cardText);
      if (/^(Master: )?Discipline\./.test(e.card.cardText) && m) granted.add(m[1]!);
    }
    // A master MAY grant a Discipline nothing requires yet: the owner ruled
    // on 2026-12-03 that Discipline masters are never left out as inert.
    // Pinned by reason: each such Discipline is one no admitted library
    // card asks for today. When a card requiring one is admitted, this
    // list shrinks and the test names it.
    expect([...granted].filter((d) => !required.has(d)).sort()).toEqual(["abo", "chi", "nec"]);
    // No Discipline the library asks for is left without its master: wave
    // D2 made five more required and wave D1 admitted their masters
    // (docs/data-cards-plan.md §6.2). A clan opening that adds a required
    // Discipline fails here and names it.
    //
    // Except Mytherceria, which Stone Travel asks for (Bundle G, wave G3):
    // no "Master: Discipline" card was ever printed for it, so there is none
    // to admit (docs/lasombra-design.md §0.1).
    expect([...required].filter((d) => !granted.has(d)).sort()).toEqual(["myt"]);
  });
});

// ---------------------------------------------------------------------------
// Abombwe and Agent of Power (docs/data-cards-plan.md §7.2)
// ---------------------------------------------------------------------------

/** Step, preferring to do nothing, until it is no longer Alice's turn. */
function finishAlicesTurn(engine: VtesEngine, state: GameState, limit = 200): void {
  for (let i = 0; i < limit; i++) {
    const tf = state.frames[0];
    if (tf?.kind === "turn" && tf.seat !== "Alice") return;
    const dp = engine.decision();
    if (!dp) return;
    const pick =
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "end") ??
      dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  throw new Error("Alice's turn never ended");
}

function masterActionsLeft(state: GameState): number {
  const tf = state.frames[0];
  return tf?.kind === "turn" ? tf.masterActionsLeft : -1;
}

describe("Abombwe (100009) — a Laibon or a vampire with Protean", () => {
  it("goes on a vampire with Protean: +1 Abombwe, +1 capacity, and it is a trifle", () => {
    const state = game("Abombwe", { pro: "basic" });
    const printed = find(state, "V1").capacity;
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Abombwe");
    const v1 = find(state, "V1");
    expect(v1.attached.map((p) => p.card.name)).toContain("Abombwe");
    expect(disciplinesOf(v1)["abo"]).toBe("basic");
    expect(capacityOf(v1)).toBe(printed + 1);
    // A trifle gives the master phase action back.
    expect(masterActionsLeft(state)).toBe(1);
  });

  it("goes on a Laibon without Protean — the other half of the union", () => {
    const state = game("Abombwe");
    find(state, "V1").sect = "laibon";
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Abombwe");
    expect(disciplinesOf(find(state, "V1"))["abo"]).toBe("basic");
  });

  it("NEGATIVE SPACE: not on a vampire that is neither, nor on superior Abombwe", () => {
    const neither = new VtesEngine(game("Abombwe", { dom: "basic" }), testRegistry);
    expect(neither.decision()!.options.some((o) => o.id.includes("Abombwe"))).toBe(false);
    const sup = new VtesEngine(game("Abombwe", { pro: "basic", abo: "superior" }), testRegistry);
    expect(sup.decision()!.options.some((o) => o.id.includes("Abombwe"))).toBe(false);
  });
});

describe("Agent of Power (100025) — a chosen Discipline until your discard phase", () => {
  function played(disc: string) {
    const state = game("Agent of Power");
    const engine = new VtesEngine(state, testRegistry);
    playMaster(engine, "play:Agent of Power");
    const ids = engine.decision()?.options.map((o) => o.id) ?? [];
    // Every Discipline in the game, pool or not (Infernal Pact's reading).
    expect(ids).toContain("choice:Agent of Power:c:discipline:abo");
    expect(ids).toContain(`choice:Agent of Power:c:discipline:${disc}`);
    runTrace(engine, [["Alice", `choice:Agent of Power:c:discipline:${disc}`]]);
    return { state, engine };
  }

  it("grants a level of the chosen Discipline and nothing else, as a trifle", () => {
    const { state } = played("obt");
    const v1 = find(state, "V1");
    const before = v1.capacity;
    expect(disciplinesOf(v1)["obt"]).toBe("basic");
    expect(disciplinesOf(v1)["dom"]).toBeUndefined();
    expect(capacityOf(v1)).toBe(before);
    expect(masterActionsLeft(state)).toBe(1);
  });

  it("the choice lives on THIS copy's entry, not on the shared spec", () => {
    played("obt");
    const { state } = played("ser");
    expect(disciplinesOf(find(state, "V1"))["ser"]).toBe("basic");
    expect(disciplinesOf(find(state, "V1"))["obt"]).toBeUndefined();
  });

  it("burns during its controller's discard phase", () => {
    const { state, engine } = played("obt");
    finishAlicesTurn(engine, state);
    const v1 = find(state, "V1");
    expect(v1.attached.some((p) => p.card.name === "Agent of Power")).toBe(false);
    expect(disciplinesOf(v1)["obt"]).toBeUndefined();
  });

  it("NEGATIVE SPACE: not in another Methuselah's discard phase", () => {
    const state = threeSeatGame();
    find(state, "W").attached.push({
      card: { id: "aop", name: "Agent of Power" },
      controller: "Bob",
      owner: "Bob",
      locked: false,
      usedThisPhase: false,
      statics: { disciplineBoost: "obt" },
      tags: ["Agent of Power", "discipline"],
    });
    const engine = new VtesEngine(state, testRegistry);
    finishAlicesTurn(engine, state);
    expect(find(state, "W").attached.some((p) => p.card.id === "aop")).toBe(true);
  });
});
