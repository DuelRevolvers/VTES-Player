/**
 * Shared fixture for combat card tests: Alice's V1 bleeds and Bob's M
 * blocks. Both have 7 blood and strength 1, both hands are empty, and
 * Carol sits out. Used by the wave D8 tests
 * (docs/brujah-camarilla-design.md §14).
 */
import { expect } from "vitest";
import type {
  CardPlayFrame,
  CombatFrame,
  GameEvent,
  GameState,
  MinionState,
  PermanentInPlay,
} from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

export type Seat = GameState["seats"][number];

export const seat = (state: GameState, id: string): Seat => state.seats.find((s) => s.id === id)!;

export function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

export function combat(state: GameState): CombatFrame | undefined {
  const f = [...state.frames].reverse().find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}

export const ids = (engine: VtesEngine): string[] =>
  engine.decision()?.options.map((o) => o.id) ?? [];
export const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));

/** A card in play on `minion`, as its own handler declares it. */
export function attach(
  state: GameState,
  minion: string,
  id: string,
  name: string,
  over: Partial<PermanentInPlay> = {},
): PermanentInPlay {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
    ...over,
  };
  must(state, minion).attached.push(p);
  return p;
}

/** Whoever is asked takes the first option with this prefix. */
export function pick(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision();
  if (!dp) throw new Error(`no decision for ${prefix}`);
  const id = dp.options.map((o) => o.id).find((x) => x.startsWith(prefix));
  if (!id) {
    throw new Error(
      `no ${prefix} for ${dp.seat} in ${dp.window}: ${dp.options.map((o) => o.id).join(", ")}`,
    );
  }
  runTrace(engine, [[dp.seat, id]]);
}

/** Pass (or strike by hand) until the condition holds, taking `prefer`ed
 *  options on the way. Throws if it never does. */
export function drive(
  engine: VtesEngine,
  until: () => boolean,
  prefer: string[] = [],
  limit = 300,
): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id =
      prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "strike:hand") ??
      o[0];
    if (!id) throw new Error(`${dp.seat} has no options at ${dp.window}`);
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}

/** The board, at Alice's minion phase, before anyone acts. */
export function board(tweak: (s: GameState) => void = () => {}): {
  state: GameState;
  engine: VtesEngine;
} {
  const state = threeSeatGame();
  seat(state, "Alice").hand = [];
  seat(state, "Bob").hand = [];
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 7, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 7, capacity: 8, strength: 1 });
  tweak(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

/** Alice's V1 bleeds and Bob's M blocks, up to the first combat decision. */
export function intoCombat(tweak: (s: GameState) => void = () => {}): {
  state: GameState;
  engine: VtesEngine;
} {
  const { state, engine } = board(tweak);
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => combat(state) !== undefined, ["block:M"]);
  return { state, engine };
}

export const at = (engine: VtesEngine, who: string, window: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === window;
export const strikeTime = (engine: VtesEngine, who: string) =>
  at(engine, who, "combat.chooseStrike");
export const combatOver = (state: GameState) => (): boolean => combat(state) === undefined;
export const can = (engine: VtesEngine, prefix: string) => (): boolean => offered(engine, prefix);

export const give = (s: GameState, who: string, ...names: string[]): void => {
  const { hand } = seat(s, who);
  for (const name of names) hand.push({ id: `${who}-h${hand.length}`, name });
};
/** A library of `n` copies of a card nobody in these tests can play, ids
 *  `${who}-l0` (the top) on. */
export const stock = (s: GameState, who: string, n: number, name = "Conditioning"): void => {
  for (let i = 0; i < n; i++) seat(s, who).library.push({ id: `${who}-l${i}`, name });
};

/** Every packet of damage inflicted on `minion`, before prevention:
 *  [amount, aggravated]. */
export const taken = (state: GameState, minion: string): [number, boolean][] =>
  state.eventLog.flatMap((e): [number, boolean][] =>
    e.type === "DamageInflicted" && e.minion === minion ? [[e.amount, e.aggravated === true]] : [],
  );
/** Is the damage at the head of the queue on `minion`? */
export const hurt = (state: GameState, minion: string) => (): boolean =>
  combat(state)?.step === "damageResolution" && combat(state)!.pendingDamage[0]?.minion === minion;
export const blood = (state: GameState, minion: string): number => must(state, minion).blood;
export const events = <T extends GameEvent["type"]>(
  state: GameState,
  type: T,
): Extract<GameEvent, { type: T }>[] =>
  state.eventLog.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
/** The card whose as-played period is open. */
export const pending = (state: GameState): CardPlayFrame | undefined => {
  const f = state.frames.at(-1);
  return f?.kind === "cardPlay" ? f : undefined;
};
/** Give `minion` a crypt card's ability, as the setup does: the compiled
 *  entry, with the vampire's own card id. */
export function asVampire(state: GameState, minion: string, cryptName: string): void {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  const m = must(state, minion);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
    ...(entry.aura ? { aura: entry.aura } : {}),
  });
}
