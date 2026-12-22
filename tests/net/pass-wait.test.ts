/**
 * A WAIT BUTTON ON THE PASS CLOCK (docs/meialua-ideas-design.md §4.7).
 *
 * The pass clock runs on the host (docs/pass-timeout-design.md §1) and
 * passes for a player who sits on somebody else's decision. Wait gives that
 * player ONE more full interval, once per decision, and says so in the log.
 *
 * What these pin, in order of how badly it would hurt:
 *
 *  1. **A press never answers anything.** It moves the clock and nothing
 *     else: the decision is the same one, and the command log is untouched.
 *     The owner's rule is that nobody is ever skipped (CLAUDE.md), and a
 *     button that could pass or choose would be the opposite of it.
 *  2. **Arming stays idempotent on the decision.** One press adds one
 *     interval; a second does nothing; a press for a decision that has
 *     moved on does nothing, however it got here.
 *  3. **The host decides.** A guest's `wait` is data off the wire: checked
 *     against the connection's own seat and the open decision, and ignored
 *     quietly when malformed, stale, early, late or somebody else's.
 *  4. **The button is only where it can work**: not with the clock off, not
 *     once pressed, not on another seat's decision.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { DecisionPoint } from "../../src/engine/index.ts";
import { turnSeatOf } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel, PeerMessage } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as {
  seed: number;
  maxTurns: number | null;
  decks: DeckDef[];
};
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const SEATS = config.decks.map((d) => d.seat);
const INTERVAL = 10_000;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** The walker the pass clock's own tests use: bleed and block to reach the
 *  windows, pass otherwise. `options[0]` would play the board. */
function nextMove(dp: DecisionPoint): string {
  return (
    dp.options.find((o) => o.id.startsWith("block:")) ??
    dp.options.find((o) => o.id.startsWith("bleed:")) ??
    dp.options.find((o) => o.kind === "pass") ??
    dp.options.find((o) => o.kind === "endMinionPhase") ??
    dp.options[0]!
  ).id;
}

const hasPass = (dp: DecisionPoint): boolean => dp.options.some((o) => o.kind === "pass");

/** Walk to the first decision satisfying `want`, and fail if there is none:
 *  a fixture a test needs, the test BUILDS. */
async function playTo(
  t: LocalTransport,
  want: (dp: DecisionPoint, t: LocalTransport) => boolean,
  what: string,
): Promise<DecisionPoint> {
  for (let i = 0; i < 4000; i++) {
    const dp = t.decision();
    if (!dp) break;
    if (want(dp, t)) return dp;
    await t.choose(nextMove(dp));
  }
  throw new Error(`never reached ${what}`);
}

/** Off-turn, with a pass in it: where the clock runs. */
const playToClocked = (t: LocalTransport): Promise<DecisionPoint> =>
  playTo(t, (dp, x) => dp.seat !== turnSeatOf(x.view()) && hasPass(dp), "a clocked decision");

const waitNotes = (t: LocalTransport): string[] =>
  t.notices().map((n) => n.text).filter((x) => x.includes("asked for more time"));

describe("Wait on the host's own screen", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("adds exactly one interval to what is left, and answers nothing", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    vi.advanceTimersByTime(4000);
    expect(t.passClockMs()).toBe(6000);
    expect(t.passWaitOpen()).toBe(true);
    const commands = JSON.stringify(t.view().commandLog);

    t.passWait();

    // ONE interval ADDED to the six seconds left: a press can never take
    // time away from somebody, which resetting the count to a full interval
    // would do to a player with nine seconds still to go.
    expect(t.passClockMs()).toBe(6000 + INTERVAL);
    // IT ANSWERED NOTHING. Same decision, same command log: the press moved
    // the clock and nothing else (pass-timeout-design.md §0).
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(JSON.stringify(t.view().commandLog)).toBe(commands);

    // The old deadline passes with nothing happening…
    vi.advanceTimersByTime(6000);
    expect(t.decision()!.seq).toBe(dp.seq);
    // …and the new one is not a moment early.
    vi.advanceTimersByTime(INTERVAL - 1);
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(1);
    expect(t.decision()!.seq).not.toBe(dp.seq);
    const log = t.view().commandLog;
    expect(log[log.length - 1]!.option).toBe("pass");
  });

  it("says so in the log, as a note and not an engine event", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    const events = t.view().eventLog.length;

    t.passWait();

    expect(waitNotes(t)).toEqual([`${dp.seat} asked for more time.`]);
    // A line written beside the game, stamped with where it happened; no
    // engine event was added, so nothing in the wire's masking had to be
    // told who saw it.
    expect(t.notices().at(-1)!.afterEvent).toBe(events);
    expect(t.view().eventLog).toHaveLength(events);
  });

  it("is spent after one press: a second press does nothing", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    t.passWait();
    expect(t.passClockMs()).toBe(2 * INTERVAL);
    expect(t.passWaitOpen()).toBe(false);

    t.passWait();
    expect(t.extendPassClock(dp.seq, dp.seat)).toBe(false);
    vi.advanceTimersByTime(3000);
    t.passWait();

    // Still the one interval, counting down, and still one line in the log.
    expect(t.passClockMs()).toBe(2 * INTERVAL - 3000);
    expect(waitNotes(t)).toHaveLength(1);
  });

  it("does not hand the one press back when the table repaints or the host changes the interval", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    t.passWait();

    // Everything that re-enters the automatic loop must find the decision
    // already extended (pass-timeout-design.md §3).
    t.setOmniscient(true);
    t.setLocalSeat(dp.seat);
    t.note("something happened elsewhere");
    expect(t.passClockMs()).toBe(2 * INTERVAL);
    expect(t.passWaitOpen()).toBe(false);

    // A new interval restarts the clock whole, and the decision's one Wait
    // stays spent.
    t.setPassTimeout(30_000);
    expect(t.passClockMs()).toBe(30_000);
    expect(t.passWaitOpen()).toBe(false);
    expect(t.extendPassClock(dp.seq, dp.seat)).toBe(false);
  });

  it("ignores a press for a decision that has moved on, or for somebody else's", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    const other = SEATS.find((s) => s !== dp.seat)!;

    expect(t.extendPassClock(dp.seq - 1, dp.seat)).toBe(false);
    expect(t.extendPassClock(dp.seq + 1, dp.seat)).toBe(false);
    expect(t.extendPassClock(dp.seq, other)).toBe(false);
    expect(t.extendPassClock(Number.NaN, dp.seat)).toBe(false);
    expect(t.passClockMs()).toBe(INTERVAL);
    expect(waitNotes(t)).toEqual([]);

    // The decision moves on (the clock passes); the same press is stale now.
    vi.advanceTimersByTime(INTERVAL);
    expect(t.decision()!.seq).not.toBe(dp.seq);
    expect(t.extendPassClock(dp.seq, dp.seat)).toBe(false);
    // …and the next decision's clock was not extended by it.
    expect(t.passClockMs() ?? INTERVAL).toBe(INTERVAL);
    expect(waitNotes(t)).toEqual([]);
  });

  it("gives each decision its own Wait, and the seat that moved on is not owed one", async () => {
    const t = new LocalTransport({ setup });
    const first = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    t.passWait();
    expect(waitNotes(t)).toHaveLength(1);

    // Answer it by hand, then walk to the next clocked decision: a new
    // question, so a new clock, and a Wait that is open and works. (The
    // positive control: without it, "spent after one press" could be a
    // button that never opens.)
    await t.choose(first.options.find((o) => o.kind === "pass")!.id);
    const next = await playToClocked(t);
    expect(next.seq).not.toBe(first.seq);
    expect(t.passClockMs()).toBe(INTERVAL);
    expect(t.passWaitOpen()).toBe(true);
    t.passWait();
    expect(t.passClockMs()).toBe(2 * INTERVAL);
    expect(waitNotes(t)).toEqual([
      `${first.seat} asked for more time.`,
      `${next.seat} asked for more time.`,
    ]);
  });

  it("is refused once the clock has run out, whatever the timer has yet to do", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);

    // The deadline has passed but the timer has not been delivered: the
    // pass is on its way, and a press now would be arguing with it.
    vi.setSystemTime(Date.now() + INTERVAL + 1);
    expect(t.passWaitOpen()).toBe(false);
    expect(t.extendPassClock(dp.seq, dp.seat)).toBe(false);
    expect(waitNotes(t)).toEqual([]);
  });

  it("gives the Wait back with the clock when the host undoes the decision", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    t.passWait();
    await t.choose(dp.options.find((o) => o.kind === "pass")!.id);

    await t.history.undo(1);
    // An undo lands on a fresh engine: the same decision, whole clock, and
    // a Wait that has not been used on it.
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(t.passClockMs()).toBe(INTERVAL);
    expect(t.passWaitOpen()).toBe(true);
  });

  it("replays into the identical game, so a press changes no outcome", async () => {
    const t = new LocalTransport({ setup });
    await playToClocked(t);
    t.setPassTimeout(INTERVAL);
    t.passWait();
    vi.advanceTimersByTime(2 * INTERVAL);
    const save = t.history.snapshot();

    const replayed = new LocalTransport({ setup, commands: save.commands });
    expect(JSON.stringify(replayed.view())).toBe(JSON.stringify(t.view()));
  });
});

describe("where Wait is not offered", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Nothing opens, nothing is extended, nothing is written. */
  function expectNone(t: LocalTransport, dp: DecisionPoint): void {
    expect(t.passWaitOpen()).toBe(false);
    t.passWait();
    expect(t.extendPassClock(dp.seq, dp.seat)).toBe(false);
    expect(waitNotes(t)).toEqual([]);
  }

  it("is not offered when the clock is off, which is the default", async () => {
    const t = new LocalTransport({ setup });
    const dp = await playToClocked(t);
    expect(t.passClockMs()).toBeNull();
    expectNone(t, dp);
    // And a press did not arm a clock out of nothing.
    expect(t.passClockMs()).toBeNull();
    vi.advanceTimersByTime(3_600_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("is not offered on a seat's own turn", async () => {
    const t = new LocalTransport({ setup, passTimeoutMs: 5000 });
    const dp = await playTo(
      t,
      (d, x) => d.seat === turnSeatOf(x.view()) && hasPass(d),
      "an own-turn decision with a pass",
    );
    expect(t.passClockMs()).toBeNull();
    expectNone(t, dp);
  });

  it("is not offered where there is no pass to take", async () => {
    const t = new LocalTransport({ setup, passTimeoutMs: 5000 });
    const dp = await playTo(
      t,
      (d, x) => d.seat !== turnSeatOf(x.view()) && !hasPass(d),
      "an off-turn decision with no pass",
    );
    expect(t.passClockMs()).toBeNull();
    expectNone(t, dp);
  });

  it("is not offered to a bot", () => {
    const agents = Object.fromEntries(
      SEATS.map((s, i) => [s, new HeuristicAgent({ seed: 11 + i })]),
    );
    const t = new LocalTransport({ setup, agents, passTimeoutMs: 5000 });
    expect(t.decision()).toBeNull();
    expect(t.passWaitOpen()).toBe(false);
    t.passWait();
    expect(t.extendPassClock(0, SEATS[0]!)).toBe(false);
    expect(waitNotes(t)).toEqual([]);
  });
});

// --- over the wire -----------------------------------------------------------

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  /** The peers' own ends, for sending a message no transport would. */
  wires: Record<string, PeerChannel>;
  /** Every message each connection was sent. */
  inbox: Record<string, HostMessage[]>;
}

/** Alice at the host's screen, Bob and Carol over the wire, and a spectator. */
async function table(): Promise<Table> {
  const host = new LocalTransport({ setup });
  const session = new HostSession(host);
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  const inbox: Record<string, HostMessage[]> = {};
  for (const key of [...SEATS.slice(1), "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    inbox[key] = [];
    p.onMessage((m) => inbox[key]!.push(m));
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers, wires, inbox };
}

/** Walk the host to the first off-turn pass-able decision of a REMOTE seat. */
const playToRemote = (host: LocalTransport): Promise<DecisionPoint> =>
  playTo(
    host,
    (dp, x) => dp.seat !== SEATS[0] && dp.seat !== turnSeatOf(x.view()) && hasPass(dp),
    "an off-turn remote decision",
  );

/** …and of the host's own seat. */
const playToHostSeat = (host: LocalTransport): Promise<DecisionPoint> =>
  playTo(
    host,
    (dp, x) => dp.seat === SEATS[0] && dp.seat !== turnSeatOf(x.view()) && hasPass(dp),
    "an off-turn decision at the host's seat",
  );

const lastSync = (t: Table, key: string) =>
  [...t.inbox[key]!].reverse().find((m) => m.type === "sync") as
    | Extract<HostMessage, { type: "sync" }>
    | undefined;

describe("Wait over the wire", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tells the peer being waited on that Wait is theirs, and nobody else", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    t.host.setPassTimeout(20_000);
    await settle();

    expect(lastSync(t, dp.seat)!.mayWait).toBe(true);
    expect(t.peers[dp.seat]!.passWaitOpen()).toBe(true);
    // NEGATIVE SPACE: a Wait on a decision you cannot answer is a button
    // you can do nothing with, so it is not sent, as `passIn` is not.
    for (const key of [...SEATS.slice(1), "spectator"]) {
      if (key === dp.seat) continue;
      expect(lastSync(t, key)!.mayWait).toBeUndefined();
      expect(t.peers[key]!.passWaitOpen()).toBe(false);
    }
  });

  it("is told nothing while the clock is off", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    await settle();
    expect(lastSync(t, dp.seat)!.mayWait).toBeUndefined();
    expect(t.peers[dp.seat]!.passWaitOpen()).toBe(false);
  });

  it("adds one interval when the guest presses, and says so at every table", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    t.host.setPassTimeout(20_000);
    await settle();
    vi.advanceTimersByTime(5000);
    const guest = t.peers[dp.seat]!;
    const commands = JSON.stringify(t.host.view().commandLog);

    guest.passWait();
    // Gone at once on the guest's own screen, before the host has said a word.
    expect(guest.passWaitOpen()).toBe(false);
    await settle();

    expect(t.host.passClockMs()).toBe(15_000 + 20_000);
    // The new deadline reaches the guest, and the Wait is not offered again.
    expect(guest.passClockMs()).toBe(15_000 + 20_000);
    expect(guest.passWaitOpen()).toBe(false);
    expect(lastSync(t, dp.seat)!.mayWait).toBeUndefined();
    // IT ANSWERED NOTHING: still the guest's decision, command log as it was.
    expect(guest.decision()?.seq).toBe(dp.seq);
    expect(JSON.stringify(t.host.view().commandLog)).toBe(commands);
    // One line, in everybody's log, and the host's.
    const line = `${dp.seat} asked for more time.`;
    expect(waitNotes(t.host)).toEqual([line]);
    for (const p of Object.values(t.peers)) {
      expect(p.notices().map((n) => n.text).filter((x) => x.includes("more time"))).toEqual([line]);
    }

    // The old deadline passes with nothing happening; the new one passes for them.
    vi.advanceTimersByTime(19_999);
    expect(t.host.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(15_001);
    await settle();
    expect(t.host.decision()!.seq).not.toBe(dp.seq);
  });

  it("does nothing for a second press, however it is sent", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    t.host.setPassTimeout(20_000);
    await settle();

    // Raw messages, not the transport's own guard: the HOST must hold the
    // line, since a guest's browser has no reason to cooperate.
    const wire = t.wires[dp.seat]!;
    wire.send({ type: "wait", seq: dp.seq });
    wire.send({ type: "wait", seq: dp.seq });
    await settle();
    wire.send({ type: "wait", seq: dp.seq });
    t.peers[dp.seat]!.passWait();
    await settle();

    expect(t.host.passClockMs()).toBe(40_000);
    expect(waitNotes(t.host)).toHaveLength(1);
  });

  it("ignores a stale, early, malformed or borrowed press", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    const other = SEATS.slice(1).find((s) => s !== dp.seat)!;
    const asked = t.wires[dp.seat]!;
    const send = (w: PeerChannel, m: unknown): void => w.send(m as PeerMessage);

    // BEFORE the clock exists, so there is nothing to extend: not armed by
    // a press, and no line in the log.
    send(asked, { type: "wait", seq: dp.seq });
    await settle();
    expect(t.host.passClockMs()).toBeNull();
    expect(waitNotes(t.host)).toEqual([]);

    t.host.setPassTimeout(20_000);
    await settle();

    // Stale: a decision before this one, and one that does not exist yet.
    send(asked, { type: "wait", seq: dp.seq - 1 });
    send(asked, { type: "wait", seq: dp.seq + 1 });
    // Malformed: not a number, missing, not finite, not an integer's neighbour.
    send(asked, { type: "wait", seq: String(dp.seq) });
    send(asked, { type: "wait" });
    send(asked, { type: "wait", seq: null });
    send(asked, { type: "wait", seq: Number.NaN });
    send(asked, { type: "wait", seq: { valueOf: () => dp.seq } });
    send(asked, { type: "wait", seq: [dp.seq] });
    // Borrowed: another seat's player, and a spectator, naming this seat's
    // decision. The seat comes from the connection, never from the message.
    send(t.wires[other]!, { type: "wait", seq: dp.seq });
    send(t.wires["spectator"]!, { type: "wait", seq: dp.seq });
    send(t.wires[other]!, { type: "wait", seq: dp.seq, seat: dp.seat });
    await settle();

    expect(t.host.passClockMs()).toBe(20_000);
    expect(waitNotes(t.host)).toEqual([]);
    expect(t.host.decision()!.seq).toBe(dp.seq);

    // The control: the real press, on the same wire, is taken. Without it
    // every ignored case above could be a host that ignores everything.
    send(asked, { type: "wait", seq: dp.seq });
    await settle();
    expect(t.host.passClockMs()).toBe(40_000);
    expect(waitNotes(t.host)).toEqual([`${dp.seat} asked for more time.`]);
  });

  it("ignores a press that crossed the wire with the answer", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    t.host.setPassTimeout(20_000);
    await settle();

    // The decision is answered, and THEN the press arrives.
    await t.host.choose(dp.options.find((o) => o.kind === "pass")!.id);
    t.wires[dp.seat]!.send({ type: "wait", seq: dp.seq });
    await settle();

    expect(waitNotes(t.host)).toEqual([]);
    // Whatever clock the next decision has, it was not extended by it.
    expect(t.host.passClockMs() ?? 20_000).toBe(20_000);
  });

  it("lets the host's own seat press through the same path, with no message", async () => {
    const t = await table();
    const dp = await playToHostSeat(t.host);
    t.host.setPassTimeout(20_000);
    await settle();
    // The host's seat is nobody's guest: no guest is told it may press, and
    // the host's own transport is what says it can.
    for (const key of Object.keys(t.peers)) expect(t.peers[key]!.passWaitOpen()).toBe(false);
    expect(t.host.passWaitOpen()).toBe(true);

    t.host.passWait();
    await settle();

    expect(t.host.passClockMs()).toBe(40_000);
    expect(t.host.passWaitOpen()).toBe(false);
    const line = `${dp.seat} asked for more time.`;
    expect(waitNotes(t.host)).toEqual([line]);
    // The guests read it in their log, through the ordinary sync.
    for (const p of Object.values(t.peers)) {
      expect(p.notices().map((n) => n.text).filter((x) => x.includes("more time"))).toEqual([line]);
    }
    // …and a second press, from the same place, does nothing.
    t.host.passWait();
    await settle();
    expect(t.host.passClockMs()).toBe(40_000);
    expect(waitNotes(t.host)).toHaveLength(1);
  });

  it("is not pressable by a spectator or a seat that is not being asked", async () => {
    const t = await table();
    const dp = await playToRemote(t.host);
    t.host.setPassTimeout(20_000);
    await settle();

    for (const key of [...SEATS.slice(1), "spectator"]) {
      if (key === dp.seat) continue;
      t.peers[key]!.passWait();
    }
    await settle();
    expect(t.host.passClockMs()).toBe(20_000);
    expect(waitNotes(t.host)).toEqual([]);
  });
});
