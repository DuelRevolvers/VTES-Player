/**
 * LEARN TO PLAY (docs/meialua-ideas-design.md §8.3).
 *
 * A fixed game — a fixed seed, fixed precons, you and two bots — led by a
 * script in `config/tutorial.json`. The game is deterministic, so the
 * script can name the exact option each step sends, and
 * `tests/ui/tutorial.test.ts` plays the whole script through the engine
 * with the real bots. A card wave or a bot change that alters the deal
 * fails that test rather than the tutorial.
 *
 * THE TUTORIAL NEVER INVENTS AN OPTION. The engine offers what it always
 * offers; a step's button sends one of those options, and the table under
 * the panel doesn't answer clicks while a script runs. No DOM here: the
 * loop draws the panel and wires its buttons.
 */
import type { Agent } from "../engine/agent.ts";
import type { DecisionPoint, GameState, LegalOption, SeatId } from "../engine/index.ts";
import { findMinion } from "../engine/state.ts";
import { botAgentFor } from "./botagent.ts";
import { preconDeck } from "./deckimport.ts";
import type { GameSetup } from "./decks.ts";
import script from "../../config/tutorial.json" with { type: "json" };

/** One step: what to do, and the option its button sends. */
export interface TutorialStep {
  /** What to do, in plain words. */
  text: string;
  /**
   * The id prefix of the option this step's button sends. Absent: a step
   * that only explains, whose button is Next.
   */
  option?: string;
  /**
   * A named check over the state that says the step is done
   * (`TUTORIAL_CHECKS`), as `name:arg:arg`. Absent: the step is done once
   * its button is pressed. With one, the button stays, so a step can send
   * the same option more than once — "move 3 pool onto this vampire".
   */
  doneWhen?: string;
}

export interface TutorialScript {
  seed: number;
  /** Your precon, and the one both bots play. */
  you: { set: string; name: string };
  bots: { set: string; name: string };
  steps: TutorialStep[];
}

/**
 * Your seat's name when there's no profile to take it from. The option
 * ids carry the seat's name (`inf:add:<seat>-c10`), so the script writes
 * `{you}` and `fill` puts your name in; the test plays the script under
 * more than one name to prove the deal doesn't depend on it.
 */
export const TUTORIAL_SEAT = "You";
export const TUTORIAL_BOTS = ["Bot 1", "Bot 2"] as const;

export const TUTORIAL: TutorialScript = script as TutorialScript;

/** Your seat's name for a profile name: the profile's, unless it is
 *  empty or is a bot's. */
export function tutorialSeat(profileName: string | null | undefined): string {
  const name = profileName?.trim() ?? "";
  return name === "" || (TUTORIAL_BOTS as readonly string[]).includes(name) ? TUTORIAL_SEAT : name;
}

/** A script string with your seat's name in it. */
export function fill(text: string, you: string): string {
  return text.replaceAll("{you}", you);
}

/** The game the script was written against. Seating is dealt by the seed,
 *  as at any table. */
export function tutorialSetup(you: string = TUTORIAL_SEAT, s: TutorialScript = TUTORIAL): GameSetup {
  const mine = preconDeck(s.you.set, s.you.name, you);
  const bots = TUTORIAL_BOTS.map((seat) => preconDeck(s.bots.set, s.bots.name, seat));
  const decks = [mine, ...bots];
  if (decks.some((d) => d === null)) {
    throw new Error(`tutorial: a precon is missing (${s.you.name}, ${s.bots.name})`);
  }
  return { decks: decks as NonNullable<(typeof decks)[number]>[], seed: s.seed, maxTurns: null, randomSeating: true };
}

/**
 * The bots, built ONE way for the app and the test. Balanced, with no deck
 * style and no settings: the script was written against exactly these
 * moves, and a style would change them.
 */
export function tutorialAgents(): Record<SeatId, Agent> {
  return Object.fromEntries(TUTORIAL_BOTS.map((seat) => [seat, botAgentFor(seat)]));
}

/** The named checks a step's `doneWhen` can use. Total over any state. */
export const TUTORIAL_CHECKS: Record<string, (state: GameState, args: string[]) => boolean> = {
  /** `counters:<vampire>:<n>`: an uncontrolled vampire has at least n blood. */
  counters: (state, [id, n]) =>
    state.seats.some((s) => s.uncontrolled.some((u) => u.card.id === id && u.counters >= Number(n))),
  /** `inPlay:<minion>`: the minion is in play. */
  inPlay: (state, [id]) => findMinion(state, id ?? "") !== null,
  /** `edge:<seat>`: the seat holds the Edge. */
  edge: (state, [seat]) => state.edge === seat,
};

/** Whether `doneWhen` holds. An unknown check name throws: a typo in the
 *  script is a test failure, never a step that can't finish. */
export function checkHolds(state: GameState, doneWhen: string): boolean {
  const [name, ...args] = doneWhen.split(":");
  const check = TUTORIAL_CHECKS[name ?? ""];
  if (!check) throw new Error(`tutorial: no check named "${name}"`);
  return check(state, args);
}

/** What the panel shows for this paint. */
export interface TutorialView {
  /** 1-based, for "Step 3 of 20". */
  step: number;
  total: number;
  text: string;
  /** The button: the option's label, or Next. Disabled while the game
   *  isn't waiting on you. */
  button: { label: string; enabled: boolean };
  /** The option the step sends, to outline on the table; null for Next. */
  pointAt: string | null;
  /** The script and the game disagree: the panel offers to play on. */
  lost: boolean;
}

/**
 * Where the script is. One per tutorial game, held by the loop; pure, so
 * the test drives the same object the app does.
 */
export class TutorialRunner {
  index = 0;
  ended = false;

  constructor(
    /** Your seat's name, which `{you}` in the script stands for. */
    readonly you: string = TUTORIAL_SEAT,
    readonly script: TutorialScript = TUTORIAL,
  ) {}

  get step(): TutorialStep | null {
    return this.ended ? null : (this.script.steps[this.index] ?? null);
  }

  /**
   * Whether `dp` is your seat's to answer.
   *
   * NOT A LONE PASS. Auto-pass is on while the script runs, and in the app
   * it waits 1 to 3 seconds before answering a decision whose only option
   * is Pass. A `pass` step's button matched that decision, so a quick
   * click spent the step on it and the script fell a step behind. The
   * transport answers those itself; a step is always a real choice.
   */
  private yours(dp: DecisionPoint | null, busy: boolean): dp is DecisionPoint {
    if (busy || dp === null || dp.seat !== this.you) return false;
    return !(dp.options.length === 1 && dp.options[0]!.kind === "pass");
  }

  /** The option this step's button sends on `dp`, or null. */
  optionFor(dp: DecisionPoint | null, busy = false): LegalOption | null {
    const raw = this.step?.option;
    if (raw === undefined || !this.yours(dp, busy)) return null;
    const prefix = fill(raw, this.you);
    // An exact id first, so `inf:add:You-c1` never sends `inf:add:You-c10`.
    return dp.options.find((o) => o.id === prefix) ?? dp.options.find((o) => o.id.startsWith(prefix)) ?? null;
  }

  /**
   * Move past a step whose check now holds. Called on every change, so a
   * step with `doneWhen` finishes when the game says so, not when the
   * button was last pressed.
   */
  sync(state: GameState): void {
    for (;;) {
      const step = this.step;
      if (!step || step.doneWhen === undefined || !this.pressedOnce) return;
      if (!checkHolds(state, fill(step.doneWhen, this.you))) return;
      this.advance();
    }
  }

  /** The button was pressed (and its option, if any, sent). */
  pressed(): void {
    const step = this.step;
    if (!step) return;
    if (step.doneWhen === undefined) this.advance();
    else this.pressedOnce = true;
  }

  /** Stop the script: the game carries on as a normal one. */
  end(): void {
    this.ended = true;
  }

  private pressedOnce = false;

  private advance(): void {
    this.index++;
    this.pressedOnce = false;
    if (this.index >= this.script.steps.length) this.ended = true;
  }

  /** The panel for this paint, or null once the script is over. */
  view(dp: DecisionPoint | null, busy: boolean): TutorialView | null {
    const step = this.step;
    if (!step) return null;
    const base = { step: this.index + 1, total: this.script.steps.length, text: step.text };
    const last = this.index === this.script.steps.length - 1;
    if (step.option === undefined) {
      return {
        ...base,
        // A Next waits for your decision, so its words describe the table
        // in front of you. The last step also finishes on a game that has
        // ended (no decision at all), so it can never be left unclosable.
        button: { label: last ? "Play on" : "Next", enabled: this.yours(dp, busy) || (last && dp === null) },
        pointAt: null,
        lost: false,
      };
    }
    const o = this.optionFor(dp, busy);
    return {
      ...base,
      button: { label: o?.label ?? "Waiting for the bots…", enabled: o !== null },
      pointAt: o?.id ?? null,
      // Your decision, nothing in flight, and the option isn't there: the
      // game has gone somewhere the script didn't. The test keeps this
      // from happening; the panel still has a way out.
      lost: this.yours(dp, busy) && o === null,
    };
  }
}

/**
 * The decision and the state a paint draws, with the script brought up to
 * date first: a step with a check finishes when the game says so, on
 * whichever paint first sees it.
 *
 * READ AGAIN AFTER `end`. It turns the script's auto-pass off, and the
 * transport steps the game forward at once when that changes, so a bot
 * whose move was on the timer plays there and then. The bar was drawn from
 * the decision read before that, and offered the bot's old choices on your
 * turn.
 */
export function readTable(
  table: { decision(): DecisionPoint | null; view(): GameState },
  tutor: TutorialRunner | null,
  end: () => void,
): { dp: DecisionPoint | null; state: GameState } {
  // In this order: `decision()` settles the game.
  const dp = table.decision();
  const state = table.view();
  tutor?.sync(state);
  if (!tutor?.ended) return { dp, state };
  end();
  return { dp: table.decision(), state: table.view() };
}
