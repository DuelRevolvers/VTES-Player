/**
 * THE ONE PLACE A BOT IS BUILT (docs/ai-playstyles-design.md §6).
 *
 * `new HeuristicAgent({ seed: seatSeed(seat) })` appeared in **five**
 * places before this — three in `loop.ts`, two in `shell.ts` — each
 * spelling out the same thing. Adding a two-branch playstyle rule to
 * five copies is five chances to drift, which is the lesson this project
 * has paid for more than once; so the rule lives here and the five sites
 * call it.
 *
 * The seed is unchanged and still comes from the seat id: a playstyle
 * changes WEIGHTS, never the RNG. Two agents with the same seed and the
 * same style make identical choices, and switching style must not change
 * how many numbers are drawn — a style that perturbed the stream would
 * make a replay a lie (architecture principle 2).
 */

import { HeuristicAgent } from "../ai/heuristic.ts";
import { PLAYSTYLES, isPlaystyle, type Playstyle } from "../ai/playstyles.ts";
import { SearchAgent } from "../ai/search.ts";
import { buildHandlerRegistry } from "../cards/effects/cards.ts";
import type { Agent } from "../engine/agent.ts";
import type { HandlerRegistry } from "../engine/handlers.ts";
import deckPlaystyles from "../../config/deck-playstyles.json" with { type: "json" };
import type { SavedGame } from "./history.ts";
import { botSeats, type DeckSource, type TableConfig } from "./newgame.ts";
import {
  botDifficultyFor,
  botPlaystyleFor,
  isDifficulty,
  seatSeed,
  type Difficulty,
  type UiSettings,
} from "./settings.ts";

const STYLES = (deckPlaystyles as { styles: Record<string, string> }).styles;

/** The shared card registry a Hard bot simulates with, built on first use.
 *  An Any card game's own registry is read off the masked state. */
let registry: HandlerRegistry | null = null;

/**
 * The style a DECK plays, or null when nothing says.
 *
 * TOTAL over every deck source by construction: a pasted or imported
 * deck has no precon identity at all, and an unknown precon key is
 * equally possible the day a set is added. Both mean "no opinion", never
 * an error — the caller falls back to balanced.
 */
export function deckPlaystyle(deck: DeckSource | null | undefined): Playstyle | null {
  if (!deck || deck.kind !== "precon") return null;
  const found = STYLES[`${deck.set}|${deck.name}`];
  return isPlaystyle(found) ? found : null;
}

/**
 * Which style this bot seat actually plays.
 *
 * The owner's rule, in order: the Profile OVERRIDE if one is set, else
 * the DECK's style, else balanced. `botIndex` is 1-based and positional,
 * matching the "Bot 1…5" boxes.
 */
export function playstyleFor(
  settings: UiSettings,
  botIndex: number,
  deck: DeckSource | null | undefined,
): Playstyle {
  return botPlaystyleFor(settings, botIndex) ?? deckPlaystyle(deck) ?? "balanced";
}

export interface BotAgentOptions {
  /** Explicit style, when the caller already knows it — a saved game
   *  restoring the bots it was saved with (§9.1). */
  playstyle?: Playstyle;
  /** Explicit difficulty, for the same caller. */
  difficulty?: Difficulty;
  settings?: UiSettings;
  /** 1-based bot seat index, for the positional Profile override. */
  botIndex?: number;
  deck?: DeckSource | null;
}

/**
 * A bot that remembers which style it was built with.
 *
 * The style is stamped on the agent rather than tracked beside it,
 * because the one place that needs to read it back is the SAVE
 * (`SavedGame.botPlaystyles`, §9.1) and the transport already holds the
 * agents. A parallel map keyed by seat would be a second thing to keep
 * in step with `setAgent`, and it would get out of step the first time a
 * seat was handed back to a human.
 */
export type StyledAgent = Agent & {
  readonly playstyle: Playstyle;
  /** Stamped and saved the same way (`SavedGame.botDifficulties`). */
  readonly difficulty: Difficulty;
};

/** The style an agent was built with, or null for one that was not built
 *  here (a test's bare `HeuristicAgent`, or a human seat). */
export function playstyleOf(agent: unknown): Playstyle | null {
  const found = (agent as { playstyle?: unknown } | null)?.playstyle;
  return isPlaystyle(found) ? found : null;
}

/** The difficulty an agent was built with, or null like `playstyleOf`. */
export function difficultyOf(agent: unknown): Difficulty | null {
  const found = (agent as { difficulty?: unknown } | null)?.difficulty;
  return isDifficulty(found) ? found : null;
}

/** The bot a save had at `seat`. A field it lacks gets the usual default:
 *  balanced, and Normal. */
export function savedBotAgent(
  seat: string,
  save: Pick<SavedGame, "botPlaystyles" | "botDifficulties">,
): StyledAgent {
  const playstyle = playstyleOf({ playstyle: save.botPlaystyles?.[seat] });
  const difficulty = difficultyOf({ difficulty: save.botDifficulties?.[seat] });
  return botAgentFor(seat, {
    ...(playstyle ? { playstyle } : {}),
    ...(difficulty ? { difficulty } : {}),
  });
}

/** What the helpers below need of a transport. */
export interface BotSeats {
  agentAt(seat: string): Agent | null;
  setAgent(seat: string, agent: Agent | null): void;
}

/** A new table's bots, as the Settings → Bots rows ask. */
export function attachNewBots(transport: BotSeats, table: TableConfig, settings: UiSettings): void {
  botSeats(table).forEach((seat, i) => {
    transport.setAgent(
      seat,
      botAgentFor(seat, {
        settings,
        // 1-based and positional, matching the "Bot 1…5" boxes.
        botIndex: i + 1,
        deck: table.seats.find((s) => s.name === seat)?.deck ?? null,
      }),
    );
  });
}

/** Every seat of a saved game: the bot it had, for each of `bots`, and
 *  nobody for the rest (an agent left from the game before must go). */
export function attachSavedBots(transport: BotSeats, save: SavedGame, bots: readonly string[]): void {
  for (const { seat } of save.setup.decks) {
    transport.setAgent(seat, bots.includes(seat) ? savedBotAgent(seat, save) : null);
  }
}

/** The handed-over seats that have no bot yet. One that does keeps it, with
 *  its style and difficulty. */
export function seatsToHandOver(
  aiSeats: Record<string, boolean>,
  attached: Record<string, boolean>,
): string[] {
  return Object.keys(aiSeats).filter((seat) => aiSeats[seat] && !attached[seat]);
}

/** How each seat handed back to a person had been playing. */
export type RememberedBots = Map<string, Pick<StyledAgent, "playstyle" | "difficulty">>;

/** The table's "AI" box: hand `seat` to a bot, or take it back. A seat that
 *  was a bot before gets the same kind; otherwise it is Normal, with its
 *  deck's style. */
export function handSeat(
  transport: BotSeats,
  remembered: RememberedBots,
  seat: string,
  on: boolean,
  deck: DeckSource | null,
): void {
  if (on) {
    transport.setAgent(seat, botAgentFor(seat, { deck, ...remembered.get(seat) }));
    return;
  }
  const agent = transport.agentAt(seat);
  const playstyle = playstyleOf(agent);
  const difficulty = difficultyOf(agent);
  if (playstyle && difficulty) remembered.set(seat, { playstyle, difficulty });
  transport.setAgent(seat, null);
}

/** A bot for `seat`, with the weights its style calls for. */
export function botAgentFor(seat: string, opts: BotAgentOptions = {}): StyledAgent {
  const style =
    opts.playstyle ??
    (opts.settings && opts.botIndex !== undefined
      ? playstyleFor(opts.settings, opts.botIndex, opts.deck)
      : (deckPlaystyle(opts.deck) ?? "balanced"));
  const difficulty =
    opts.difficulty ??
    (opts.settings && opts.botIndex !== undefined
      ? botDifficultyFor(opts.settings, opts.botIndex)
      : "normal");
  const seed = seatSeed(seat);
  // `balanced` is `{}`, so this is the tuned default and the object is
  // passed anyway — one path, not two.
  const weights = PLAYSTYLES[style];
  const agent =
    difficulty === "hard"
      ? new SearchAgent({
          registry: (registry ??= buildHandlerRegistry()),
          seed,
          policyWeights: weights,
        })
      : new HeuristicAgent({ seed, weights });
  return Object.assign(agent, { playstyle: style, difficulty });
}
