/**
 * Event playback (docs/meialua-ideas-design.md §3.2): the events since the
 * last paint become scenes, in event order, in the log's own words.
 */

import { describe, expect, it } from "vitest";
import type { GameEvent, GameState } from "../../src/engine/index.ts";
import { PLACEHOLDER } from "../../src/engine/wire.ts";
import { threeSeatGame } from "../engine/fixtures.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { catchUp, sceneMs, scenesFrom, SCENE_MS } from "../../src/ui/playback.ts";

function withLog(events: GameEvent[]): GameState {
  const state = threeSeatGame();
  state.eventLog.push(...events);
  return state;
}

const COMBAT: GameEvent[] = [
  { type: "CardPlayed", cardId: "c1", name: "Torn Signpost", seat: "Alice", minion: "V1", mode: null },
  { type: "PoolBurned", seat: "Bob", amount: 2 },
  { type: "CardDrawn", seat: "Alice", cardId: "c9" },
];

describe("scenesFrom", () => {
  it("gives one scene per narrated line, in event order, in the log's words", () => {
    const state = withLog(COMBAT);
    const scenes = scenesFrom(state.eventLog, 0, state);
    const lines = COMBAT.map((e) => narrate(e, state)).filter((l) => l && l.weight !== "minor");
    expect(scenes.map((s) => s.line.text)).toEqual(lines.map((l) => l!.text));
    expect(scenes.map((s) => s.firstEvent)).toEqual([...scenes.map((s) => s.firstEvent)].sort((a, b) => a - b));
    expect(scenes[0]?.card).toBe("Torn Signpost");
    for (const s of scenes) expect(s.ms).toBe(SCENE_MS[s.line.weight]);
  });

  it("a minor line joins the scene before it", () => {
    const state = withLog(COMBAT);
    const minorAt = COMBAT.findIndex((e) => narrate(e, state)?.weight === "minor");
    // The fixture must hold a minor line after a scene, or this proves nothing.
    expect(minorAt).toBeGreaterThan(0);
    const scenes = scenesFrom(state.eventLog, 0, state);
    expect(scenes.some((s) => s.minor.includes(narrate(COMBAT[minorAt]!, state)!.text))).toBe(true);
  });

  it("a masked log gives masked lines: the scenes read only the state they are given", () => {
    // A guest's log arrives with hidden card ids replaced (wire.ts).
    const masked = withLog(
      COMBAT.map((e) => (e.type === "CardDrawn" ? { ...e, cardId: PLACEHOLDER } : e)),
    );
    const scenes = scenesFrom(masked.eventLog, 0, masked);
    const want = masked.eventLog
      .map((e) => narrate(e, masked))
      .filter((l) => l !== null && l.weight !== "minor")
      .map((l) => l!.text);
    expect(scenes.map((s) => s.line.text)).toEqual(want);
    expect(scenes.flatMap((s) => [s.line.text, ...s.minor]).join(" ")).not.toContain("c9");
  });
});

describe("catchUp", () => {
  it("a first paint queues nothing", () => {
    const state = withLog(COMBAT);
    const pb = catchUp(null, state);
    expect(pb.queue).toEqual([]);
    expect(pb.seen).toBe(state.eventLog.length);
  });

  it("queues only the events since the last paint", () => {
    const state = withLog([]);
    let pb = catchUp(null, state);
    state.eventLog.push(...COMBAT);
    pb = catchUp(pb, state);
    expect(pb.queue.length).toBe(scenesFrom(COMBAT, 0, state).length);
    expect(pb.queue.length).toBeGreaterThan(0);
  });

  it("a rewound log drops the queue", () => {
    const state = withLog([]);
    let pb = catchUp(null, state);
    state.eventLog.push(...COMBAT);
    pb = catchUp(pb, state);
    state.eventLog.length = 0;
    pb = catchUp(pb, state);
    expect(pb).toEqual({ seen: 0, queue: [] });
  });
});

describe("sceneMs", () => {
  it("plays at full length with a short queue, faster with a long one", () => {
    const scene = { firstEvent: 0, line: { text: "x", weight: "major" as const }, minor: [], ms: 3000 };
    expect(sceneMs(scene, 0)).toBe(3000);
    expect(sceneMs(scene, 2)).toBe(3000);
    expect(sceneMs(scene, 6)).toBe(1000);
    expect(sceneMs(scene, 100)).toBe(400);
  });
});
