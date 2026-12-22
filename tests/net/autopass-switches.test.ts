/**
 * A GUEST'S AUTO-PASS REACHES THE HOST (docs/meialua-ideas-design.md §4.4).
 *
 * Auto-pass is enforced by the authority, like the pass clock
 * (docs/pass-timeout-design.md §1). Before 0.13.66 a guest's toggle was
 * stored on its own screen and never sent, so it did nothing; now one
 * `setAutoPass` message carries the toggle and the three standing switches.
 *
 * What these pin: the guest's existing toggle now works; its switches work
 * under its stand-in ids; the seat is the connection's, never the
 * message's; malformed fields and ids that are not the seat's are ignored;
 * a spectator's message is ignored.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DecisionPoint } from "../../src/engine/index.ts";
import { turnSeatOf } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { NO_PASS_SWITCHES } from "../../src/ui/passswitches.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const SEATS = config.decks.map((d) => d.seat);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  wires: Record<string, PeerChannel>;
}

/** The first seat at the host's screen, the others over the wire, and a
 *  spectator. */
async function table(): Promise<Table> {
  const host = new LocalTransport({ setup });
  const session = new HostSession(host);
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  for (const key of [...SEATS.slice(1), "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers, wires };
}

/** Walk the host's game, preferring `prefer`'s action, to `stop`. */
async function walkTo(
  t: LocalTransport,
  prefer: string,
  stop: (dp: DecisionPoint) => boolean,
): Promise<DecisionPoint> {
  for (let i = 0; i < 4000; i++) {
    const dp = t.decision();
    if (!dp) break;
    if (stop(dp)) return dp;
    const pick =
      dp.options.find((o) => o.id.startsWith(prefer)) ??
      dp.options.find((o) => o.kind === "pass") ??
      dp.options.find((o) => o.kind === "endMinionPhase") ??
      dp.options[0]!;
    await t.choose(pick.id);
  }
  throw new Error("fixture never reached");
}

const remote = (dp: DecisionPoint): boolean => dp.seat !== SEATS[0];
const lonePass = (dp: DecisionPoint): boolean =>
  dp.options.length === 1 && dp.options[0]!.kind === "pass";
const huntBlock = (t: LocalTransport) => (dp: DecisionPoint): boolean => {
  const top = t.view().frames.at(-1) as unknown as { kind: string; directed: boolean };
  return remote(dp) && dp.options.some((o) => o.kind === "declareBlock") && top.kind === "action" && !top.directed;
};

const raw = (t: Table, key: string, msg: unknown): void =>
  (t.wires[key] as unknown as { send: (m: unknown) => void }).send(msg);

const OFF = { on: false, undirected: false, onlyBlockers: null, skipCards: [] };

describe("a guest's auto-pass, on the host", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0); // every wait exactly 1 s
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("the guest's EXISTING lone-pass toggle now reaches the host and works", async () => {
    const t = await table();
    const dp = await walkTo(t.host, "bleed:", (d) => remote(d) && lonePass(d));
    // Not set: the guest is waited on.
    vi.advanceTimersByTime(10_000);
    expect(t.host.decision()!.seq).toBe(dp.seq);
    expect(t.host.autoPassSeats[dp.seat]).toBeFalsy();

    t.peers[dp.seat]!.sendAutoPass(true, NO_PASS_SWITCHES);
    await settle();
    expect(t.host.autoPassSeats[dp.seat]).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(t.host.decision()?.seq).not.toBe(dp.seq);
    expect(t.host.view().commandLog.at(-1)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("the guest's undirected switch passes its undirected block question", async () => {
    const t = await table();
    const dp = await walkTo(t.host, "hunt:", huntBlock(t.host));
    t.peers[dp.seat]!.sendAutoPass(false, { ...NO_PASS_SWITCHES, undirected: true });
    await settle();
    expect(t.host.passSwitchesFor(dp.seat).undirected).toBe(true);
    // The lone-pass toggle was sent OFF, and stays off.
    expect(t.host.autoPassSeats[dp.seat]).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(t.host.view().commandLog.at(-1)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("maps a guest's stand-in ids back, and keeps only its own minions and hand cards", async () => {
    const t = await table();
    const seat = SEATS[1]!;
    const other = SEATS[2]!;
    const seen = t.peers[seat]!.view();
    const mine = seen.seats.find((s) => s.id === seat)!;
    const theirs = seen.seats.find((s) => s.id === other)!;
    const real = t.host.stateFor(seat).seats.find((s) => s.id === seat)!;
    expect(mine.minions.length).toBeGreaterThan(0);
    expect(mine.hand.length).toBeGreaterThan(0);
    // Stand-ins, not the host's ids.
    expect(mine.hand[0]!.id).not.toBe(real.hand[0]!.id);

    t.peers[seat]!.sendAutoPass(false, {
      undirected: false,
      // Its own minion, another seat's minion, a REAL id, and junk.
      onlyBlockers: [mine.minions[0]!.id, ...theirs.minions.map((m) => m.id), real.minions[0]!.id, "zzz"],
      skipCards: [mine.hand[0]!.id, real.hand[1]?.id ?? "nope"],
      endPhase: false,
    });
    await settle();
    expect(t.host.passSwitchesFor(seat)).toEqual({
      undirected: false,
      onlyBlockers: [real.minions[0]!.id],
      skipCards: [real.hand[0]!.id],
      endPhase: false,
    });
    // Nobody else's switches moved.
    for (const s of SEATS.filter((x) => x !== seat)) {
      expect(t.host.passSwitchesFor(s)).toEqual(NO_PASS_SWITCHES);
    }
  });

  it("the seat is the connection's: nothing in a message names another seat", async () => {
    const t = await table();
    const [, bob, carol] = SEATS as [string, string, string];
    raw(t, carol, { type: "setAutoPass", on: true, undirected: true, onlyBlockers: null, skipCards: [], seat: bob });
    await settle();
    expect(t.host.autoPassSeats[bob]).toBeFalsy();
    expect(t.host.passSwitchesFor(bob)).toEqual(NO_PASS_SWITCHES);
    expect(t.host.autoPassSeats[carol]).toBe(true);
    expect(t.host.passSwitchesFor(carol).undirected).toBe(true);
  });

  it("ignores a malformed message whole", async () => {
    const t = await table();
    const bob = SEATS[1]!;
    for (const bad of [
      { ...OFF, on: "yes" },
      { ...OFF, on: true, undirected: 1 },
      { ...OFF, on: true, onlyBlockers: "all" },
      { ...OFF, on: true, skipCards: null },
      { type: "setAutoPass" },
    ]) {
      raw(t, bob, { type: "setAutoPass", ...bad });
      await settle();
      expect(t.host.autoPassSeats[bob]).toBeFalsy();
      expect(t.host.passSwitchesFor(bob)).toEqual(NO_PASS_SWITCHES);
    }
  });

  it("ignores a spectator", async () => {
    const t = await table();
    raw(t, "spectator", { type: "setAutoPass", on: true, undirected: true, onlyBlockers: [], skipCards: [] });
    t.peers["spectator"]!.sendAutoPass(true, { ...NO_PASS_SWITCHES, undirected: true });
    await settle();
    for (const s of SEATS) {
      expect(t.host.autoPassSeats[s]).toBeFalsy();
      expect(t.host.passSwitchesFor(s)).toEqual(NO_PASS_SWITCHES);
    }
    expect(t.peers["spectator"]!.autoPassSent).toBeNull();
  });

  it("is re-sent whole by a guest that comes back", async () => {
    const t = await table();
    const bob = SEATS[1]!;
    t.peers[bob]!.sendAutoPass(true, { ...NO_PASS_SWITCHES, undirected: true });
    await settle();
    // The connection drops, and the player comes back on a new one.
    t.wires[bob]!.close();
    await settle();
    const { host: h, peer: p } = loopback();
    t.session.accept(h);
    const back = new PeerTransport(p, bob, bob);
    await settle();
    // The new table's first act is to send what it has (DebugApp does
    // this on construction): here, everything off.
    back.sendAutoPass(false, NO_PASS_SWITCHES);
    await settle();
    expect(t.host.autoPassSeats[bob]).toBe(false);
    expect(t.host.passSwitchesFor(bob)).toEqual(NO_PASS_SWITCHES);
    expect(back.autoPassSent).toMatchObject({ type: "setAutoPass", on: false });
  });
});

/**
 * "End my phase when there's nothing to do" (§4.8) rides in the same
 * `setAutoPass` message, as an OPTIONAL boolean: a guest on an older version
 * sends no such field, and its message must still apply, with the switch off.
 */
describe("a guest's end-my-phase switch, on the host", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0); // every wait exactly 1 s
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const END_ON = { ...NO_PASS_SWITCHES, endPhase: true };
  /** A guest's minion phase with nothing left to do but end it, on its turn. */
  const loneEndOwn =
    (t: LocalTransport) =>
    (dp: DecisionPoint): boolean =>
      remote(dp) &&
      dp.window === "turn.minion" &&
      dp.options.length === 1 &&
      dp.options[0]!.kind === "endMinionPhase" &&
      turnSeatOf(t.view()) === dp.seat;

  it("reaches the host and ends the guest's own empty minion phase, after the wait", async () => {
    const t = await table();
    const dp = await walkTo(t.host, "hunt:", loneEndOwn(t.host));
    // Off (the default): the guest is waited on.
    expect(t.host.passSwitchesFor(dp.seat).endPhase).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(t.host.decision()!.seq).toBe(dp.seq);

    t.peers[dp.seat]!.sendAutoPass(false, END_ON);
    await settle();
    expect(t.host.passSwitchesFor(dp.seat).endPhase).toBe(true);
    // Only that switch: the lone-pass toggle was sent off, and stays off.
    expect(t.host.autoPassSeats[dp.seat]).toBe(false);
    expect(t.host.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(999);
    expect(t.host.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(1);
    expect(t.host.decision()?.seq).not.toBe(dp.seq);
    expect(t.host.view().commandLog.at(-1)).toMatchObject({ seat: dp.seat, option: "end" });
  });

  it("is per seat: one guest's switch does not end another guest's phase", async () => {
    const t = await table();
    const [, bob, carol] = SEATS as [string, string, string];
    t.peers[bob]!.sendAutoPass(false, END_ON);
    await settle();
    const dp = await walkTo(t.host, "hunt:", (d) => loneEndOwn(t.host)(d) && d.seat === carol);
    expect(t.host.passSwitchesFor(carol).endPhase).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(t.host.decision()!.seq).toBe(dp.seq);
    // Positive control: her own switch ends it.
    t.peers[carol]!.sendAutoPass(false, END_ON);
    await settle();
    vi.advanceTimersByTime(1000);
    expect(t.host.view().commandLog.at(-1)).toMatchObject({ seat: carol, option: "end" });
  });

  it("puts the boolean on the wire, off included", async () => {
    const t = await table();
    const bob = SEATS[1]!;
    t.peers[bob]!.sendAutoPass(false, END_ON);
    expect(t.peers[bob]!.autoPassSent).toMatchObject({ type: "setAutoPass", endPhase: true });
    t.peers[bob]!.sendAutoPass(false, NO_PASS_SWITCHES);
    expect(t.peers[bob]!.autoPassSent).toMatchObject({ type: "setAutoPass", endPhase: false });
  });

  it("a message WITHOUT the field (an older guest) reads as off, and its other fields still apply", async () => {
    const t = await table();
    const [, bob, carol] = SEATS as [string, string, string];
    raw(t, carol, { type: "setAutoPass", on: true, undirected: true, onlyBlockers: [], skipCards: [] });
    await settle();
    expect(t.host.autoPassSeats[carol]).toBe(true);
    expect(t.host.passSwitchesFor(carol)).toEqual({
      undirected: true,
      onlyBlockers: [],
      skipCards: [],
      endPhase: false,
    });
    // A message carries the whole state: one without the field turns a
    // switch that was on back off, rather than leaving it as it was.
    t.peers[bob]!.sendAutoPass(false, END_ON);
    await settle();
    expect(t.host.passSwitchesFor(bob).endPhase).toBe(true);
    raw(t, bob, { type: "setAutoPass", ...OFF, undirected: true });
    await settle();
    expect(t.host.passSwitchesFor(bob)).toMatchObject({ undirected: true, endPhase: false });
  });

  it("a field that is present and not a boolean refuses the whole message, and changes nothing", async () => {
    const t = await table();
    const bob = SEATS[1]!;
    for (const bad of ["yes", "true", 1, 0, null, [], {}]) {
      raw(t, bob, { type: "setAutoPass", ...OFF, on: true, undirected: true, endPhase: bad });
      await settle();
      expect(t.host.autoPassSeats[bob]).toBeFalsy();
      expect(t.host.passSwitchesFor(bob)).toEqual(NO_PASS_SWITCHES);
    }
    // Positive control: the same message with a boolean is taken.
    raw(t, bob, { type: "setAutoPass", ...OFF, on: true, undirected: true, endPhase: true });
    await settle();
    expect(t.host.autoPassSeats[bob]).toBe(true);
    expect(t.host.passSwitchesFor(bob)).toMatchObject({ undirected: true, endPhase: true });
    // And a refused one leaves what was set alone.
    raw(t, bob, { type: "setAutoPass", ...OFF, on: false, endPhase: "off" });
    await settle();
    expect(t.host.autoPassSeats[bob]).toBe(true);
    expect(t.host.passSwitchesFor(bob).endPhase).toBe(true);
  });

  it("ignores a spectator's", async () => {
    const t = await table();
    raw(t, "spectator", { type: "setAutoPass", ...OFF, on: true, endPhase: true });
    await settle();
    for (const s of SEATS) expect(t.host.passSwitchesFor(s)).toEqual(NO_PASS_SWITCHES);
  });
});
