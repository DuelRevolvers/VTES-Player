/**
 * Sound (docs/meialua-ideas-design.md §11).
 *
 * The pure half: which cues a pair of views earns, which take and pitch a
 * cue plays at, and the Sound and Volume settings. The Web Audio half has
 * no Node equivalent and is exercised by hand.
 */

import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { alertFor } from "../../src/ui/alert.ts";
import { DEFAULT_SETTINGS, loadSettings } from "../../src/ui/settings.ts";
import { cuesBetween, pickTake, soundSnap, TAKES, type Cue } from "../../src/ui/sound.ts";

interface SeatOpts {
  id: string;
  pool?: number;
  library?: number;
  ash?: number;
  ousted?: boolean;
  minions?: Array<{ id: string; blood: number; attached?: string[] }>;
  permanents?: string[];
}

function seat(o: SeatOpts) {
  const card = (id: string) => ({ id, name: id });
  return {
    id: o.id,
    pool: o.pool ?? 30,
    library: Array.from({ length: o.library ?? 50 }, (_, i) => card(`${o.id}-lib${i}`)),
    ashHeap: Array.from({ length: o.ash ?? 0 }, (_, i) => card(`${o.id}-ash${i}`)),
    ousted: o.ousted ?? false,
    permanents: (o.permanents ?? []).map((id) => ({ card: card(id) })),
    minions: (o.minions ?? []).map((m) => ({
      id: m.id,
      blood: m.blood,
      attached: (m.attached ?? []).map((id) => ({ card: card(id) })),
    })),
  };
}

function game(seats: SeatOpts[], opts: { combat?: boolean; turns?: number } = {}): GameState {
  return {
    seats: seats.map(seat),
    frames: opts.combat ? [{ kind: "combat" }] : [{ kind: "turn" }],
    eventLog: Array.from({ length: opts.turns ?? 3 }, (_, i) => ({
      type: "TurnBegan",
      seat: "A",
      turnNumber: i + 1,
    })),
  } as unknown as GameState;
}

const A = { id: "A", minions: [{ id: "a1", blood: 4 }] };
const B = { id: "B", minions: [{ id: "b1", blood: 3 }] };

function cues(before: GameState, after: GameState, view: string | null = "A"): Cue[] {
  return cuesBetween(soundSnap(before, view), soundSnap(after, view));
}

describe("the cues two views earn (§11.2)", () => {
  it("is silent when nothing a sound follows changed", () => {
    expect(cues(game([A, B]), game([A, B]))).toEqual([]);
  });

  it("plays nothing on a first paint, except the shuffle in the first turn", () => {
    expect(cuesBetween(null, soundSnap(game([A, B], { turns: 5 }), "A"))).toEqual([]);
    expect(cuesBetween(null, soundSnap(game([A, B], { turns: 1 }), "A"))).toEqual(["shuffle"]);
    expect(cuesBetween(null, soundSnap(game([A, B], { turns: 0 }), "A"))).toEqual(["shuffle"]);
  });

  it("plays a draw for the viewing seat's library only", () => {
    expect(cues(game([A, B]), game([{ ...A, library: 49 }, B]))).toEqual(["draw"]);
    // Another seat's draw, and a draw with no viewing seat, are silent.
    expect(cues(game([A, B]), game([A, { ...B, library: 49 }]))).toEqual([]);
    expect(cues(game([A, B]), game([{ ...A, library: 49 }, B]), null)).toEqual([]);
    // A library that grew (a card shuffled back) is not a draw.
    expect(cues(game([A, B]), game([{ ...A, library: 51 }, B]))).toEqual([]);
  });

  it("plays a place for a new card in play or a growing ash heap, at any seat", () => {
    const placedMinion = { ...B, minions: [...B.minions, { id: "b2", blood: 2 }] };
    expect(cues(game([A, B]), game([A, placedMinion]))).toEqual(["place"]);
    expect(cues(game([A, B]), game([{ ...A, permanents: ["p1"] }, B]))).toEqual(["place"]);
    const equipped = { ...A, minions: [{ id: "a1", blood: 4, attached: ["gun"] }] };
    expect(cues(game([A, B]), game([equipped, B]))).toEqual(["place"]);
    expect(cues(game([A, B]), game([A, { ...B, ash: 1 }]))).toEqual(["place"]);
    // A card LEAVING play is not a place on its own.
    expect(cues(game([{ ...A, permanents: ["p1"] }, B]), game([A, B]))).toEqual([]);
  });

  it("plays lose, gain or move for pool and blood outside combat", () => {
    expect(cues(game([A, B]), game([{ ...A, pool: 29 }, B]))).toEqual(["lose"]);
    expect(cues(game([A, B]), game([A, { ...B, minions: [{ id: "b1", blood: 5 }] }]))).toEqual([
      "gain",
    ]);
    // Pool into blood: both at once.
    const transfer = { ...A, pool: 28, minions: [{ id: "a1", blood: 6 }] };
    expect(cues(game([A, B]), game([transfer, B]))).toEqual(["move"]);
  });

  it("plays a hit, not chips, when blood falls with a combat open in either view", () => {
    const hurt = { ...B, minions: [{ id: "b1", blood: 1 }] };
    expect(cues(game([A, B], { combat: true }), game([A, hurt], { combat: true }))).toEqual(["hit"]);
    expect(cues(game([A, B], { combat: true }), game([A, hurt]))).toEqual(["hit"]);
    // A pool loss in combat is not a hit: only blood or life is damage.
    expect(cues(game([A, B], { combat: true }), game([{ ...A, pool: 29 }, B], { combat: true }))).toEqual([
      "lose",
    ]);
    // The same fall outside combat is chips.
    expect(cues(game([A, B]), game([A, hurt]))).toEqual(["lose"]);
  });

  it("does not count a minion entering or leaving play as blood changing", () => {
    expect(cues(game([A, B]), game([A, { ...B, minions: [] }]))).toEqual([]);
  });

  it("plays an oust once, however many seats were ousted", () => {
    const C = { id: "C" };
    expect(cues(game([A, B, C]), game([A, { ...B, ousted: true }, { ...C, ousted: true }]))).toEqual([
      "oust",
    ]);
    // A seat ousted in both views is old news.
    expect(cues(game([A, { ...B, ousted: true }]), game([A, { ...B, ousted: true }]))).toEqual([]);
  });

  it("plays each kind once, in a fixed order, when several change in one paint", () => {
    const after = game([
      { ...A, library: 49, pool: 29, permanents: ["p1"] },
      { ...B, ousted: true },
    ]);
    expect(cues(game([A, B]), after)).toEqual(["draw", "place", "lose", "oust"]);
  });
});

describe("takes and pitch", () => {
  const SOUNDS = new URL("../../src/ui/sounds/", import.meta.url);
  const files = new Set(readdirSync(SOUNDS));

  it("names only files that are on disk, for every take of every cue", () => {
    for (const [cue, n] of Object.entries(TAKES) as Array<[Cue, number]>) {
      for (let i = 0; i < n; i++) {
        const { file } = pickTake(cue, i / n, 0.5);
        expect(files.has(file), file).toBe(true);
      }
      // The top of the range stays on the last take, never one past it.
      expect(files.has(pickTake(cue, 0.999999, 0).file)).toBe(true);
      expect(pickTake(cue, 0.999999, 0).file).toBe(`${cue}-${n}.ogg`);
    }
  });

  it("keeps the pitch between 0.94 and 1.06", () => {
    expect(pickTake("draw", 0, 0).rate).toBeCloseTo(0.94);
    expect(pickTake("draw", 0, 0.999999).rate).toBeLessThan(1.06);
    expect(pickTake("draw", 0, 0.5).rate).toBeCloseTo(1);
  });

  it("credits every file it ships", async () => {
    const { readFileSync } = await import("node:fs");
    const credits = readFileSync(new URL("CREDITS.md", SOUNDS), "utf8");
    for (const f of files) if (f.endsWith(".ogg")) expect(credits, f).toContain(`| ${f} |`);
  });
});

describe("the Sound and Volume settings", () => {
  const map = new Map<string, string>();
  beforeEach(() => {
    map.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is off at 60% until the player turns it on", () => {
    expect(DEFAULT_SETTINGS.sound).toBe(false);
    expect(loadSettings().sound).toBe(false);
    expect(loadSettings().volume).toBe(0.6);
  });

  it("does not read the old alert-sound switch as Sound on", () => {
    map.set("vtes-ui-settings", JSON.stringify({ alertSound: true }));
    expect(loadSettings().sound).toBe(false);
  });

  it("keeps a stored volume in range and refuses one out of it", () => {
    map.set("vtes-ui-settings", JSON.stringify({ sound: true, volume: 0.25 }));
    expect(loadSettings()).toMatchObject({ sound: true, volume: 0.25 });
    map.set("vtes-ui-settings", JSON.stringify({ volume: 4 }));
    expect(loadSettings().volume).toBe(0.6);
    map.set("vtes-ui-settings", JSON.stringify({ volume: "loud" }));
    expect(loadSettings().volume).toBe(0.6);
  });
});

describe("the alert chime is folded into Sound (§11.1)", () => {
  const dp = { seq: 6, seat: "Bob", window: "combat.range", options: [] } as never;

  it("adds no tone unless Sound is on", () => {
    expect(alertFor(5, dp, true, { turnSeat: "Alice" })).toEqual(["title"]);
    expect(alertFor(5, dp, true, { turnSeat: "Alice", sound: true })).toEqual(["title", "tone"]);
  });
});
