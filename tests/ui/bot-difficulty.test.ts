/**
 * Bot difficulty: the Hard bot is the search agent, chosen per bot seat,
 * separate from playstyle, and saves remember it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { PLAYSTYLES } from "../../src/ai/playstyles.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import {
  botAgentFor,
  difficultyOf,
  playstyleOf,
  savedBotAgent,
} from "../../src/ui/botagent.ts";
import { isSavedGame, toSave, type SavedGame } from "../../src/ui/history.ts";
import playtestDecks from "../../config/playtest-decks.json";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import {
  botDifficultyFor,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type UiSettings,
} from "../../src/ui/settings.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const withStored = (blob?: unknown): void => {
  const store = new Map<string, string>();
  if (blob !== undefined) store.set("vtes-ui-settings", JSON.stringify(blob));
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
};

afterEach(() => vi.unstubAllGlobals());

const chosen = (botDifficulties: string[], botPlaystyles: string[] = []): UiSettings => ({
  ...DEFAULT_SETTINGS,
  botDifficulties,
  botPlaystyles,
});

describe("the setting", () => {
  it("is Normal for every seat until chosen", () => {
    withStored();
    expect(loadSettings().botDifficulties).toEqual([]);
    for (let i = 1; i <= 5; i++) expect(botDifficultyFor(loadSettings(), i)).toBe("normal");
    withStored({ botPlaystyles: ["turtle"] });
    expect(botDifficultyFor(loadSettings(), 1)).toBe("normal");
  });

  it("round-trips, positionally", () => {
    withStored();
    saveSettings({ ...loadSettings(), botDifficulties: ["normal", "hard"] });
    expect(loadSettings().botDifficulties).toEqual(["normal", "hard"]);
    expect(botDifficultyFor(loadSettings(), 2)).toBe("hard");
  });

  it("cleans what it did not write", () => {
    withStored({ botDifficulties: ["brutal", "hard", 7, null, "hard", "hard", "hard"] });
    expect(loadSettings().botDifficulties).toEqual(["normal", "hard", "normal", "normal", "hard"]);
    withStored({ botDifficulties: "hard" });
    expect(loadSettings().botDifficulties).toEqual([]);
  });
});

describe("the agent the factory builds", () => {
  it("is the policy bot unless Hard is chosen", () => {
    const agent = botAgentFor("Alice", { settings: chosen([]), botIndex: 1 });
    expect(agent).toBeInstanceOf(HeuristicAgent);
    expect(difficultyOf(agent)).toBe("normal");
    // A seat taken over mid-game and the tutorial pass no settings.
    expect(botAgentFor("Alice")).toBeInstanceOf(HeuristicAgent);
    expect(difficultyOf(botAgentFor("Alice", { deck: null }))).toBe("normal");
  });

  it("is a SearchAgent carrying the style's weights when Hard", () => {
    const agent = botAgentFor("Alice", { settings: chosen(["hard"], ["turtle"]), botIndex: 1 });
    expect(agent).toBeInstanceOf(SearchAgent);
    expect(difficultyOf(agent)).toBe("hard");
    expect(playstyleOf(agent)).toBe("turtle");
    // Private fields, read on purpose: the weights have no other outlet.
    const inner = (a: unknown): unknown => (a as { policy: { w: unknown } }).policy.w;
    const weights = (playstyle: "turtle" | "balanced"): unknown =>
      (new HeuristicAgent({ weights: PLAYSTYLES[playstyle] }) as unknown as { w: unknown }).w;
    expect(inner(agent)).toEqual(weights("turtle"));
    expect(inner(agent)).not.toEqual(weights("balanced"));
  });

  it("reports no difficulty for an agent built elsewhere", () => {
    expect(difficultyOf(new HeuristicAgent({ seed: 1 }))).toBeNull();
    expect(difficultyOf(null)).toBeNull();
  });
});

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const dealt = (): GameSetup => ({ decks: config.decks, seed: config.seed, maxTurns: 40 });

describe("in a real transport", () => {
  it("searches, and the save keeps Hard and the playstyle apart", () => {
    const setup = dealt();
    const [first, second] = setup.decks.map((d) => d.seat) as [string, string];
    const transport = new LocalTransport({ setup });
    const hard = botAgentFor(first, { difficulty: "hard", playstyle: "turtle" });
    const normal = botAgentFor(second, { playstyle: "politician" });
    transport.setAgent(second, normal);
    transport.setAgent(first, hard);

    // The bot was given the masked state: without it, nothing is simulated.
    expect((hard as unknown as SearchAgent).simulationsRun).toBeGreaterThan(0);

    const save = JSON.parse(JSON.stringify(transport.history.snapshot())) as SavedGame;
    expect(isSavedGame(save)).toBe(true);
    expect(save.botDifficulties).toEqual({ [first]: "hard" });
    expect(save.botPlaystyles).toEqual({ [first]: "turtle", [second]: "politician" });

    const restored = savedBotAgent(first, save);
    expect(restored).toBeInstanceOf(SearchAgent);
    expect(playstyleOf(restored)).toBe("turtle");
    const other = savedBotAgent(second, save);
    expect(other).toBeInstanceOf(HeuristicAgent);
    expect(playstyleOf(other)).toBe("politician");
  });

  it("writes no difficulty field for a table of Normal bots", () => {
    const setup = dealt();
    const seat = setup.decks[0]!.seat;
    const transport = new LocalTransport({ setup });
    transport.setAgent(seat, botAgentFor(seat));
    expect(transport.history.snapshot()).not.toHaveProperty("botDifficulties");
  });
});

describe("the save", () => {
  const base = (): SavedGame => toSave(dealt(), [], ["Bea"]);

  it("loads a save from before the field as Normal", () => {
    const old = { ...base(), botPlaystyles: { Bea: "bruiser" } };
    expect(isSavedGame(old)).toBe(true);
    const agent = savedBotAgent("Bea", old);
    expect(agent).toBeInstanceOf(HeuristicAgent);
    expect(difficultyOf(agent)).toBe("normal");
    expect(playstyleOf(agent)).toBe("bruiser");
  });

  it("keeps Hard without a playstyle", () => {
    const save = toSave(dealt(), [], ["Bea"], undefined, { Bea: "hard" });
    expect(save.botDifficulties).toEqual({ Bea: "hard" });
    expect(difficultyOf(savedBotAgent("Bea", save))).toBe("hard");
    expect(playstyleOf(savedBotAgent("Bea", save))).toBe("balanced");
  });

  it("rejects bad stored values", () => {
    for (const bad of [{ Bea: "brutal" }, { Bea: 1 }, ["hard"], "hard", null]) {
      expect(isSavedGame({ ...base(), botDifficulties: bad }), JSON.stringify(bad)).toBe(false);
    }
  });
});
