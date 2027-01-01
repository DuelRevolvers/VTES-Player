/**
 * Learn to play (docs/meialua-ideas-design.md §8.3).
 *
 * THE WHOLE SCRIPT IS PLAYED HERE, through the same transport, bots and
 * runner the app uses. If a card wave or a bot change alters the deal,
 * this file fails, not the tutorial.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionPoint, GameState } from "../../src/engine/index.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import {
  TUTORIAL,
  TUTORIAL_BOTS,
  TUTORIAL_CHECKS,
  TUTORIAL_SEAT,
  TutorialRunner,
  checkHolds,
  fill,
  readTable,
  tutorialAgents,
  tutorialSeat,
  tutorialSetup,
} from "../../src/ui/tutorial.ts";

/** The tutorial's table, as the shell deals it: auto-pass on for you, so
 *  only real choices reach the panel; no waits, because this is a test. */
function table(you: string, autoPassMs = 0): LocalTransport {
  const t = new LocalTransport({
    setup: tutorialSetup(you),
    agents: tutorialAgents(),
    autoPass: { [you]: true },
    autoPassDelayMs: [autoPassMs, autoPassMs],
  });
  t.setLocalSeat(you);
  return t;
}

interface Played {
  /** The option each step sent, by step index; null for Next. */
  sent: Array<string | null>;
  state: GameState;
  /** The decision on the table each time a step was shown, and its step. */
  seen: Array<{ step: number; dp: DecisionPoint }>;
  /** The window each step was FIRST shown on, by step index. */
  windows: string[];
  /** How many lone passes the loop waited out. */
  waits: number;
}

/**
 * Press every step's button in order, as a player would, as soon as it
 * is enabled. With `autoPassMs`, the one-option passes wait as they do
 * in the app, and the loop presses through the wait if it can.
 */
async function playScript(you: string, autoPassMs = 0): Promise<Played> {
  const t = table(you, autoPassMs);
  const runner = new TutorialRunner(you);
  const sent: Array<string | null> = TUTORIAL.steps.map(() => null);
  const seen: Played["seen"] = [];
  const windows: string[] = [];
  let waits = 0;
  for (let guard = 0; !runner.ended; guard++) {
    if (guard > 400) throw new Error(`stuck on step ${runner.index + 1}`);
    const dp = t.decision();
    const view = runner.view(dp, false)!;
    // A lone pass the transport will answer: the button waits for it.
    if (dp?.options.length === 1 && dp.options[0]!.kind === "pass") {
      expect(view.button.enabled, `step ${view.step}`).toBe(false);
      expect(view.lost).toBe(false);
      waits++;
      await new Promise((r) => setTimeout(r, autoPassMs + 5));
      continue;
    }
    const where = `step ${view.step}: "${view.text.slice(0, 50)}…" on ${dp?.window} [${dp?.options.map((o) => o.id).join(", ")}]`;
    // The game always waits on you while a step is up: the bots play
    // through to your next decision on their own.
    expect(dp?.seat, where).toBe(you);
    expect(view.lost, where).toBe(false);
    expect(view.button.enabled, where).toBe(true);
    seen.push({ step: runner.index, dp: dp! });
    windows[runner.index] ??= dp!.window;
    if (view.pointAt !== null) {
      expect(dp!.options.some((o) => o.id === view.pointAt), where).toBe(true);
      sent[runner.index] = view.pointAt;
      await t.choose(view.pointAt);
    }
    runner.pressed();
    runner.sync(t.view());
  }
  return { sent, state: t.view(), seen, windows, waits };
}

// Names before and after the bots' in sort order, and one with a space:
// the deal must not depend on what you're called.
describe.each(["You", "Alice", "Zed Q"])("the tutorial script, seated as %s", (you) => {
  it("plays from the first step to the last, every step's option offered when its step comes", async () => {
    const { sent, state } = await playScript(you);
    // Every option step sent something; every Next step sent nothing.
    TUTORIAL.steps.forEach((step, i) => {
      if (step.option === undefined) expect(sent[i], `step ${i + 1}`).toBeNull();
      else expect(sent[i]?.startsWith(fill(step.option, you)), `step ${i + 1}`).toBe(true);
    });
    // What the script SAYS happened, happened.
    expect(state.seats.find((s) => s.id === you)!.minions.map((m) => m.name).sort()).toEqual([
      "Massimo Falconi (G6)",
      "Nik Sikko (G6)",
    ]);
    expect(state.eventLog.map((e) => e.type)).toContain("CombatEnded");
    const bled = state.eventLog.find((e) => e.type === "ActionAnnounced" && e.seat === you && e.actionKind === "bleed");
    expect(bled && bled.type === "ActionAnnounced" ? bled.target : null).toBe("Bot 1");
    const blocked = state.eventLog.find((e) => e.type === "BlockDeclared");
    expect(blocked && blocked.type === "BlockDeclared" ? blocked.blocker : null).toBe(`${you}-c6`);
  });

  it("shows each step on the decision its text describes", async () => {
    // A `pass` step matches any decision that offers Pass, so the window
    // is what proves a step landed where the script means it to.
    const { windows } = await playScript(you);
    expect(windows).toEqual([
      "turn.master", // welcome (Next)
      "turn.master", // skip the master phase
      "turn.minion", // no vampires: end
      "turn.influence", // 3 transfers onto Nik Sikko
      "turn.influence", // bring him out
      "turn.discard", // keep your hand
      "turn.master", // the bots took their turns (Next)
      "turn.master", // skip the master phase
      "turn.minion", // bleed Bot 1
      "turn.minion", // the Edge (Next)
      "turn.minion", // end the minion phase
      "turn.influence", // 4 transfers onto Massimo Falconi
      "turn.influence", // bring him out
      "turn.discard", // end the discard phase
      "action.effects", // Bot 2 bleeds you (Next)
      "action.effects", // block
      "combat.range", // no maneuver
      "combat.chooseStrike", // hand strike
      "combat.press", // no press
      "turn.unlock", // the hand-over, with the Edge's pool on offer
    ]);
  });
});

describe("the tutorial script's steps", () => {
  it("waits out the app's auto-pass delay instead of spending a step on it", async () => {
    // The app answers a lone pass after 1 to 3 seconds (owner ruling
    // 2026-12-04). A quick click during that wait once spent a `pass`
    // step on the wrong decision: found playing the tutorial in a browser.
    const quick = await playScript(TUTORIAL_SEAT);
    const slow = await playScript(TUTORIAL_SEAT, 2);
    expect(slow.waits).toBeGreaterThan(0);
    expect(slow.windows).toEqual(quick.windows);
    expect(slow.sent).toEqual(quick.sent);
  });

  it("sends a repeated transfer until its check holds, and no further", async () => {
    const { sent, seen } = await playScript(TUTORIAL_SEAT);
    const i = TUTORIAL.steps.findIndex((s) => s.doneWhen === "counters:{you}-c10:3");
    expect(i).toBeGreaterThan(0);
    // Three decisions on that step, one per transfer; the button left the
    // moment the third made Nik Sikko's 3, with transfers still offered
    // for other vampires on the next decision.
    expect(seen.filter((s) => s.step === i)).toHaveLength(3);
    expect(sent[i]).toBe("inf:add:You-c10");
    const next = seen.find((s) => s.step === i + 1)!;
    expect(next.dp.options.some((o) => o.id === "inf:out:You-c10")).toBe(true);
  });

  it("gives you the Edge when the bleed succeeds, as the step after it says", async () => {
    const t = table(TUTORIAL_SEAT);
    const runner = new TutorialRunner(TUTORIAL_SEAT);
    const bleedStep = TUTORIAL.steps.findIndex((s) => s.option === "bleed:{you}-c10");
    while (runner.index <= bleedStep) {
      const view = runner.view(t.decision(), false)!;
      if (view.pointAt) await t.choose(view.pointAt);
      runner.pressed();
      runner.sync(t.view());
    }
    expect(t.view().edge).toBe(TUTORIAL_SEAT);
  });
});

describe("the runner", () => {
  const dp = (seat: string, ids: string[]): DecisionPoint =>
    ({ seq: 1, seat, window: "turn.master", options: ids.map((id) => ({ id, kind: "pass", label: id })) }) as DecisionPoint;
  const runner = (steps: TutorialRunner["script"]["steps"]): TutorialRunner =>
    new TutorialRunner(TUTORIAL_SEAT, { ...TUTORIAL, steps });

  it("offers no button on a bot's decision, or while a move is in flight", () => {
    const r = runner([{ text: "x", option: "pass" }, { text: "end" }]);
    const choice = ["pass", "discard:x"];
    expect(r.view(dp(TUTORIAL_BOTS[0], choice), false)!.button.enabled).toBe(false);
    expect(r.view(dp(TUTORIAL_SEAT, choice), true)!.button.enabled).toBe(false);
    expect(r.view(dp(TUTORIAL_SEAT, choice), false)!.button.enabled).toBe(true);
    // Waiting on a bot is not being lost.
    expect(r.view(dp(TUTORIAL_BOTS[0], ["end"]), false)!.lost).toBe(false);
  });

  it("never offers a step's Pass on a decision whose only option is Pass", () => {
    const r = runner([{ text: "x", option: "pass" }, { text: "end" }]);
    const lone = r.view(dp(TUTORIAL_SEAT, ["pass"]), false)!;
    expect(lone.button.enabled).toBe(false);
    expect(lone.lost).toBe(false);
    expect(lone.pointAt).toBeNull();
    // With a real choice beside it, the same Pass is offered.
    expect(r.view(dp(TUTORIAL_SEAT, ["pass", "discard:x"]), false)!.pointAt).toBe("pass");
  });

  it("says it lost its place when your decision lacks the step's option", () => {
    const r = runner([{ text: "x", option: "bleed:{you}-c10" }, { text: "end" }]);
    const v = r.view(dp(TUTORIAL_SEAT, ["pass", "end"]), false)!;
    expect(v.lost).toBe(true);
    expect(v.button.enabled).toBe(false);
    expect(v.pointAt).toBeNull();
  });

  it("puts your seat's name into the option, and prefers an exact id", () => {
    const r = new TutorialRunner("Ann", { ...TUTORIAL, steps: [{ text: "x", option: "inf:add:{you}-c1" }] });
    expect(r.optionFor(dp("Ann", ["inf:add:Ann-c10", "inf:add:Ann-c1"]))?.id).toBe("inf:add:Ann-c1");
    // Another seat's decision is never yours, whatever it offers.
    expect(r.optionFor(dp(TUTORIAL_SEAT, ["inf:add:Ann-c1"]))).toBeNull();
  });

  it("holds a Next step, and Play on, until your decision; Play on also closes an ended game", () => {
    const r = runner([{ text: "a" }, { text: "b" }]);
    expect(r.view(dp(TUTORIAL_BOTS[1], ["pass"]), false)!.button).toEqual({ label: "Next", enabled: false });
    r.pressed();
    expect(r.view(dp(TUTORIAL_SEAT, ["pass"]), false)!.button).toEqual({ label: "Play on", enabled: false });
    expect(r.view(dp(TUTORIAL_SEAT, ["pass", "edge:gain"]), false)!.button).toEqual({ label: "Play on", enabled: true });
    expect(r.view(null, true)!.button).toEqual({ label: "Play on", enabled: true });
    r.pressed();
    expect(r.ended).toBe(true);
    expect(r.view(null, false)).toBeNull();
  });

  it("ends early when asked, and stays ended", () => {
    const r = new TutorialRunner();
    r.end();
    expect(r.step).toBeNull();
    r.pressed();
    expect(r.view(null, false)).toBeNull();
  });
});

describe("skipping the script while a bot's move is on the timer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Play the script to the `nth` pause on a bot's move, and stop there. */
  async function atPause(nth: number): Promise<{ t: LocalTransport; r: TutorialRunner }> {
    const t = table(TUTORIAL_SEAT);
    const r = new TutorialRunner(TUTORIAL_SEAT);
    t.setAiDelay(1000);
    for (let guard = 0, pauses = 0; guard < 400; guard++) {
      if (t.isThinking) {
        if (++pauses === nth) return { t, r };
        vi.advanceTimersByTime(1000);
        continue;
      }
      const view = r.view(t.decision(), false)!;
      if (!view.button.enabled) {
        vi.runOnlyPendingTimers();
        continue;
      }
      if (view.pointAt !== null) await t.choose(view.pointAt);
      r.pressed();
      r.sync(t.view());
    }
    throw new Error(`never reached pause ${nth}`);
  }

  it("draws the decision the game has moved on to, not the bot's old one", async () => {
    const landedOn = new Set<string | undefined>();
    // The bots' first round: the 13th pause is Bot 2's last before your turn.
    for (let nth = 1; nth <= 13; nth++) {
      const { t, r } = await atPause(nth);
      const old = t.decision()!;
      expect(TUTORIAL_BOTS, `pause ${nth}`).toContain(old.seat);
      r.end();
      // What the loop's `endTutorial` does to the transport.
      const { dp, state } = readTable(t, r, () => t.setAutoPass(TUTORIAL_SEAT, false));
      expect(dp!.seq, `pause ${nth}`).toBeGreaterThan(old.seq);
      expect(dp, `pause ${nth}`).toEqual(t.decision());
      expect(state, `pause ${nth}`).toEqual(t.view());
      landedOn.add(dp!.seat);
    }
    // The reported case: the skip hands the turn straight to you.
    expect(landedOn).toContain(TUTORIAL_SEAT);
  });

  it("leaves the game alone while the script runs", async () => {
    const { t, r } = await atPause(1);
    const old = t.decision()!;
    const { dp } = readTable(t, r, () => expect.unreachable("the script hasn't ended"));
    expect(dp!.seq).toBe(old.seq);
    expect(t.isThinking).toBe(true);
  });
});

describe("your seat's name", () => {
  it("is your profile's, unless that is empty or a bot's", () => {
    expect(tutorialSeat("Aaron")).toBe("Aaron");
    expect(tutorialSeat("  ")).toBe(TUTORIAL_SEAT);
    expect(tutorialSeat(null)).toBe(TUTORIAL_SEAT);
    expect(tutorialSeat("Bot 2")).toBe(TUTORIAL_SEAT);
  });
});

describe("the script file", () => {
  it("names only checks that exist, and every step says something", () => {
    for (const [i, step] of TUTORIAL.steps.entries()) {
      expect(step.text.trim().length, `step ${i + 1}`).toBeGreaterThan(0);
      if (step.doneWhen) expect(Object.keys(TUTORIAL_CHECKS), `step ${i + 1}`).toContain(step.doneWhen.split(":")[0]);
      // A seat's name written into the script would break for every
      // other name: ids say {you}.
      expect(`${step.option ?? ""} ${step.doneWhen ?? ""}`, `step ${i + 1}`).not.toMatch(/\bYou-/);
    }
    // The last step is the hand-over, so it sends nothing.
    expect(TUTORIAL.steps.at(-1)!.option).toBeUndefined();
  });

  it("refuses a check name it doesn't know", () => {
    expect(() => checkHolds(table(TUTORIAL_SEAT).view(), "nosuch:x")).toThrow(/no check named "nosuch"/);
  });
});
