/**
 * Whose strike is it? One question, asked by the engine and by every
 * in-play strike source (`nextStriker`, src/engine/state.ts).
 *
 * Seven copies used to answer it. Most read "`strikes.acting === null`" as
 * "the acting side chooses", which is false in two places: an additional
 * sub-round where only the other side strikes (p. 32), and a round whose
 * order Rapid Thought (101544) swapped. The source then offered nothing to
 * the one minion choosing. docs/round-sequencing-design.md §2
 */

import { describe, expect, it } from "vitest";
import type {
  CombatFrame,
  GameState,
  MinionState,
  PermanentInPlay,
} from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function combat(state: GameState): CombatFrame {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (cf?.kind !== "combat") throw new Error("no combat frame");
  return cf;
}

interface Source {
  name: string;
  /** The option it must offer its bearer. */
  option: string;
  over?: Partial<PermanentInPlay>;
  bearer?: Partial<MinionState>;
}

/** One card for each of the places the question is asked. */
const SOURCES: Source[] = [
  { name: ".44 Magnum", option: "strike", over: { tags: ["weapon", "gun"] } },
  { name: "Ivory Bow", option: "strike", over: { tags: ["weapon"] } },
  { name: "Weighted Walking Stick", option: "strike", over: { tags: ["weapon", "melee"], counters: 5 } },
  { name: "Outcast Mage", option: "strike", bearer: { kind: "ally" } },
  { name: "Heroic Might", option: "rangedstrike", over: { statics: { rangedDamageStrike: { damage: 2, disciplines: ["pot"] } } } },
  { name: "Treasured Samadji", option: "grantstrike", bearer: { clan: "Ravnos" } },
];

/** Alice's V1 acts, Bob's M blocks holding `source`; at Choose Strike. */
function atChooseStrike(source: Source): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 6, capacity: 6 });
  Object.assign(find(state, "M"), { blood: 6, capacity: 6, ...source.bearer });
  find(state, "M").attached.push({
    card: { id: "s1", name: source.name },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
    ...source.over,
  });
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
  ]);
  for (let i = 0; i < 40; i++) {
    const dp = engine.decision()!;
    if (dp.window === "combat.chooseStrike") return { state, engine };
    runTrace(engine, [[dp.seat, "pass"]]);
  }
  throw new Error("never reached Choose Strike");
}

/** Who is asked now, and is the source among the options? */
function asked(engine: VtesEngine, source: Source): { seat: string; offered: boolean } {
  const dp = engine.decision()!;
  expect(dp.window).toBe("combat.chooseStrike");
  return {
    seat: dp.seat,
    offered: dp.options.some((o) => o.id === `ability:${source.name}:s1:${source.option}`),
  };
}

describe("an in-play strike is offered to whichever side is choosing", () => {
  for (const source of SOURCES) {
    it(`${source.name}: normal round, after the acting minion`, () => {
      const { engine } = atChooseStrike(source);
      expect(asked(engine, source)).toEqual({ seat: "Alice", offered: false });
      runTrace(engine, [["Alice", "strike:hand"]]);
      expect(asked(engine, source)).toEqual({ seat: "Bob", offered: true });
    });

    it(`${source.name}: an additional strike only the blocker has`, () => {
      const { state, engine } = atChooseStrike(source);
      const cf = combat(state);
      cf.strikeRound = "additional";
      cf.additionalStrikes = { acting: 0, opposing: 1 };
      expect(asked(engine, source)).toEqual({ seat: "Bob", offered: true });
      // The mirror: only the acting minion strikes, and it is not M's.
      cf.additionalStrikes = { acting: 1, opposing: 0 };
      expect(asked(engine, source)).toEqual({ seat: "Alice", offered: false });
    });

    it(`${source.name}: Rapid Thought makes the blocker choose first`, () => {
      const { state, engine } = atChooseStrike(source);
      combat(state).opposingChoosesFirst = true;
      expect(asked(engine, source)).toEqual({ seat: "Bob", offered: true });
    });
  }

  it("a strike committed to a weapon still has an answer when the order is swapped", () => {
    // The hand strike is barred by the commitment, so a weapon that offered
    // nothing left Bob no legal option at all.
    for (const source of SOURCES.slice(0, 2)) {
      const { state, engine } = atChooseStrike(source);
      const cf = combat(state);
      cf.opposingChoosesFirst = true;
      cf.committedStrike.opposing = "s1";
      expect(engine.decision()!.options.map((o) => o.id), source.name).toEqual([
        `ability:${source.name}:s1:strike`,
      ]);
    }
  });

  it("Immortal Grapple's \"hand strikes only\" bars Weighted Walking Stick like any weapon", () => {
    for (const source of SOURCES.slice(0, 3)) {
      const { state, engine } = atChooseStrike(source);
      combat(state).handStrikesOnly = true;
      runTrace(engine, [["Alice", "strike:hand"]]);
      expect(asked(engine, source), source.name).toEqual({ seat: "Bob", offered: false });
    }
  });
});
