/**
 * What the bots learn from Pulse of the Canaille and Scrying of Secrets
 * (docs/tzimisce-design.md §8.9): the seat that looks may use what it saw, and
 * no other seat's agent is handed any of it. The Hard bot's search is asked
 * twice, of two games that differ only in cards its seat can't see.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { at, board, can, drive, give, ids, must, pick, seat, stock } from "../cards/block-combat.ts";
import { testRegistry } from "../engine/fixtures.ts";

/** Keeps the last copy that it searched. */
class Watched extends SearchAgent {
  world: GameState | null = null;
  override determinize(masked: GameState, who: string): GameState {
    this.world = super.determinize(masked, who);
    return this.world;
  }
}

/** The Hard bot's answer to the open decision, and the copy it searched. */
function search(state: GameState, engine: VtesEngine): { answer: string; world: GameState | null } {
  const dp = engine.decision()!;
  const agent = new Watched({ registry: testRegistry, seed: 5 });
  const answer = agent.decide(dp, dp.options, viewFor(state, dp.seat), redactFor(state, dp.seat));
  expect(dp.options.map((o) => o.id)).toContain(answer);
  return { answer, world: agent.world };
}
const policy = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
};

describe("Pulse of the Canaille", () => {
  /** Alice looks at every hand, then bleeds. Bob, who holds a card he can
   *  play, decides while the hands are open to her. */
  function looked(carols: string) {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: "basic" };
      must(s, "M").disciplines = { aus: "basic" };
      s.seats[0]!.minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
      give(s, "Alice", "Pulse of the Canaille");
      give(s, "Bob", "Telepathic Misdirection");
      give(s, "Carol", carols);
      for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 3);
    });
    pick(engine, "play:Pulse of the Canaille:basic:V1");
    drive(engine, at(engine, "Alice", "turn.minion"));
    return { state, engine };
  }

  it("lets the seat that looked search with the names", () => {
    const { state, engine } = looked("Majesty");
    const { world } = search(state, engine);
    expect(world!.seats.find((s) => s.id === "Carol")!.hand.map((c) => c.name)).toEqual(["Majesty"]);
    expect(viewFor(state, "Alice").seats.find((s) => s.id === "Carol")!.hand).toEqual([{ id: "Carol-h0", name: "Majesty" }]);
  });

  it("gives the target's search nothing: another hand for Carol changes neither copy nor answer", () => {
    const asked = ["Majesty", "Blur"].map((carols) => {
      const { state, engine } = looked(carols);
      pick(engine, "bleed:V2");
      drive(engine, () => engine.decision()?.seat === "Bob" && ids(engine).length > 1);
      const { answer, world } = search(state, engine);
      expect(world).not.toBeNull();
      expect(JSON.stringify(world)).not.toContain(carols);
      return { answer, world: JSON.stringify(world), policy: policy(state, engine) };
    });
    expect(asked[0]).toEqual(asked[1]);
  });
});

describe("Scrying of Secrets", () => {
  const LOOK = "choice:Scrying of Secrets:Alice-h0:libraryLook:";
  function scry(library: string[]) {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: "superior" };
      give(s, "Alice", "Scrying of Secrets");
      seat(s, "Bob").library = library.map((name, i) => ({ id: `Bob-l${i}`, name }));
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Scrying of Secrets:superior"));
    pick(engine, "play:Scrying of Secrets:superior");
    drive(engine, can(engine, LOOK));
    return { state, engine };
  }

  it("the bots answer it, whether or not a card must go", () => {
    for (const library of [["Computer Hacking", "Social Charm", "Blur"], ["Blur", "Dodge"]]) {
      const { state, engine } = scry(library);
      expect(policy(state, engine)).toContain(LOOK);
      const { answer } = search(state, engine);
      expect(answer).toContain(LOOK);
      engine.choose(answer);
      expect(ids(engine).some((o) => o.startsWith(LOOK))).toBe(false);
    }
  });

  it("the prey's and the third seat's search get none of the names afterward", () => {
    const LIBRARIES = [["Computer Hacking", "Majesty", "Dodge"], ["Computer Hacking", "Blur", "Dodge"]];
    for (const who of ["Bob", "Carol"]) {
      const asked = LIBRARIES.map((library) => {
        const { state, engine } = scry(library);
        pick(engine, `${LOOK}Bob-l0`);
        const start = (): boolean => engine.decision()?.seat === who && ids(engine).length > 1;
        drive(engine, start, ["end"]);
        const masked = redactFor(state, who);
        const bobs = masked.seats.find((s) => s.id === "Bob")!.library;
        expect(bobs.every((c) => c.name === "")).toBe(true);
        const { answer, world } = search(state, engine);
        // Bob's own bot fills his library from a deck list, and has none here.
        expect(world!.seats.find((s) => s.id === "Bob")!.library.every((c) => c.name === "")).toBe(true);
        return answer;
      });
      expect(asked[0]).toBe(asked[1]);
    }
  });
});
