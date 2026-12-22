/**
 * Coming back after the connection to the host drops
 * (docs/meialua-ideas-design.md §6.2).
 *
 * The owner's rule: the table says the connection was lost and offers a
 * Rejoin button; nothing retries by itself. These run the real thing over
 * in-memory channels: a real `LobbyHost` and `HostSession` on one end, a
 * real `PeerTransport` and `Rejoiner` on the other. What they pin:
 *
 *  - a drop is told apart from a goodbye and from our own leaving;
 *  - the seat, the decision and a working answer come back, in the same
 *    transport, under the seat's own (numbered) name;
 *  - a rejoin the host cannot honour is never made a spectator;
 *  - nothing hangs, and nothing from a called-off attempt reaches the table.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { DecisionPoint } from "../../src/engine/index.ts";
import type { HostSession } from "../../src/net/host.ts";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import {
  DROPPED_AGAIN,
  joinAgain,
  Rejoiner,
  STILL_OPEN,
  TIMED_OUT,
  type RejoinIdentity,
} from "../../src/net/rejoin.ts";
import { LOST_SENTENCE } from "../../src/ui/connection.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import type { TableConfig } from "../../src/ui/newgame.ts";
import { defaultTable } from "../../src/ui/newgame.ts";
import { NO_PASS_SWITCHES } from "../../src/ui/passswitches.ts";
import type { LocalTransport } from "../../src/ui/transport.ts";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const playable = supportedPrecons().filter((p) => p.playable);
const deckFor = (i: number): { kind: "precon"; set: string; name: string } => {
  const p = playable[i % playable.length]!;
  return { kind: "precon", set: p.set, name: p.name };
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * A guest's end of a connection that can die the way a network does. `cut()`
 * is the line going dead: this end hears a close, the host's end hears
 * nothing (it still thinks the connection is open). `hostNotices()` is the
 * host's end giving up on it later. `hold()` makes the host's replies slow.
 * `inject` and `ring` deliver by hand after a swap, as a stale channel might.
 */
interface Wire extends PeerChannel {
  cut(): void;
  hostNotices(): void;
  hold(on: boolean): void;
  inject(msg: HostMessage): void;
  ring(): void;
  readonly inner: PeerChannel;
}

function wire(inner: PeerChannel): Wire {
  let dead = false;
  let fired = false;
  let held: HostMessage[] | null = null;
  const subs = new Set<(m: HostMessage) => void>();
  const closers: Array<() => void> = [];
  const everClosers: Array<() => void> = [];
  const fire = (): void => {
    if (fired) return;
    fired = true;
    for (const cb of closers.splice(0)) cb();
  };
  inner.onMessage((m) => {
    if (dead) return;
    if (held) held.push(m);
    else for (const cb of [...subs]) cb(m);
  });
  inner.onClose?.(() => fire());
  return {
    inner,
    send: (m) => {
      if (!dead && inner.open) inner.send(m);
    },
    onMessage: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    close: () => {
      if (!dead) inner.close();
      fire();
    },
    onClose: (cb) => {
      closers.push(cb);
      everClosers.push(cb);
    },
    get open() {
      return !dead && !fired && inner.open;
    },
    cut: () => {
      dead = true;
      fire();
    },
    hostNotices: () => inner.close(),
    hold: (on) => {
      if (on) held = [];
      else {
        const queued = held ?? [];
        held = null;
        for (const m of queued) for (const cb of [...subs]) cb(m);
      }
    },
    inject: (m) => {
      for (const cb of [...subs]) cb(m);
    },
    ring: () => {
      for (const cb of everClosers) cb();
    },
  };
}

/** A table with `open` seats for guests to take. */
function hostingTable(openSeats: number, dropWaitMs?: number): TableConfig {
  const config = defaultTable("Aaron");
  for (let i = 1; i <= openSeats; i++) {
    const seat = config.seats[i];
    if (seat) {
      seat.kind = "open";
      seat.name = `Open seat ${i}`;
      seat.deck = null;
    }
  }
  config.privateGame = false;
  if (dropWaitMs !== undefined) config.dropWaitMs = dropWaitMs;
  return config;
}

interface Guest {
  /** The name the player typed, which the host may have numbered. */
  name: string;
  transport: PeerTransport;
  wire: Wire;
}

interface Table {
  lobby: LobbyHost;
  host: LocalTransport;
  session: HostSession;
  guests: Guest[];
  /** Every channel dialled into the lobby since the game began. */
  dialled: Array<ReturnType<typeof loopback>>;
  /** A fresh connection to the lobby, as `joinRoom` would make. */
  dial: () => Promise<PeerChannel>;
}

/** Players join, the host deals, and each one's channel carries the game.
 *  `spectators` watch from the lobby on. */
async function table(
  names: string[],
  opts: { spectators?: string[]; dropWaitMs?: number } = {},
): Promise<Table> {
  const lobby = new LobbyHost("K7M2QP", hostingTable(names.length, opts.dropWaitMs), () => {});
  const joined: Array<{ name: string; peer: LobbyPeer; ch: ReturnType<typeof loopback> }> = [];
  for (const [i, name] of names.entries()) {
    const ch = loopback();
    lobby.accept(ch.host);
    const peer = new LobbyPeer(ch.peer, name, () => {});
    await settle();
    peer.setDeck(deckFor(i + 1));
    joined.push({ name, peer, ch });
  }
  const watchers: Array<{ name: string; peer: LobbyPeer; ch: ReturnType<typeof loopback> }> = [];
  for (const name of opts.spectators ?? []) {
    const ch = loopback();
    lobby.accept(ch.host);
    watchers.push({ name, peer: new LobbyPeer(ch.peer, name, () => {}, true), ch });
  }
  await settle();
  const game = lobby.start();
  if (!game) throw new Error("the fixture's table would not start");
  await settle();
  const guests: Guest[] = [];
  for (const j of joined) {
    j.peer.detach();
    const w = wire(j.ch.peer);
    const seat = j.peer.state!.you;
    if (!seat) throw new Error(`${j.name} was given no seat`);
    guests.push({ name: j.name, wire: w, transport: new PeerTransport(w, seat, j.name) });
  }
  for (const s of watchers) {
    s.peer.detach();
    const w = wire(s.ch.peer);
    guests.push({ name: s.name, wire: w, transport: new PeerTransport(w, null, s.name) });
  }
  await settle();
  const dialled: Table["dialled"] = [];
  return {
    lobby,
    host: game.transport,
    session: game.session,
    guests,
    dialled,
    dial: async () => {
      const ch = loopback();
      lobby.accept(ch.host);
      dialled.push(ch);
      return ch.peer;
    },
  };
}

const identity = (name: string): RejoinIdentity => ({ name, avatar: null, chatColor: null });

/** The way back for `guest`, over a fresh connection to the same lobby. */
function rejoinerFor(t: Table, guest: Guest, timeoutMs?: number): Rejoiner {
  return new Rejoiner(
    guest.transport,
    () => t.dial(),
    () => identity(guest.name),
    () => {},
    timeoutMs,
  );
}

/** Play the host's game on until `seat` is asked, then let the table hear. */
async function toDecisionOf(t: Table, seat: string): Promise<DecisionPoint> {
  for (let i = 0; i < 600; i++) {
    const dp = t.host.decision();
    if (!dp) break;
    if (dp.seat === seat) {
      await settle();
      return dp;
    }
    const pick =
      dp.options.find((o) => o.kind === "pass") ??
      dp.options.find((o) => o.kind === "endMinionPhase") ??
      dp.options[0]!;
    await t.host.choose(pick.id);
  }
  throw new Error(`the game never asked ${seat}`);
}

const notes = (host: LocalTransport): string[] => host.notices().map((n) => n.text);

describe("a connection that closes under a guest", () => {
  it("is lost: the table stays readable, nothing can be answered, and an answer in flight is rejected", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    const dp = await toDecisionOf(t, "Bob");
    expect(bob.transport.decision()).not.toBeNull();
    expect(bob.transport.lost).toBe(false);
    const seatsBefore = bob.transport.view().seats.length;

    // The answer is on its way when the line dies.
    const inFlight = bob.transport.choose(dp.options[0]!.id);
    expect(bob.transport.awaitingSince()).not.toBeNull();
    let heard = 0;
    bob.transport.onChanged(() => heard++);
    bob.wire.cut();

    await expect(inFlight).rejects.toThrow("the connection to the host was lost");
    expect(heard).toBeGreaterThan(0);
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.connected).toBe(false);
    // A drop is not the host saying goodbye.
    expect(bob.transport.closedReason).toBeNull();
    // What was on the screen is still there to read…
    expect(bob.transport.view().seats).toHaveLength(seatsBefore);
    // …and everything that offered an answer or counted down is gone.
    expect(bob.transport.decision()).toBeNull();
    expect(bob.transport.passClockMs()).toBeNull();
    expect(bob.transport.passWaitOpen()).toBe(false);
    expect(bob.transport.awaitingSince()).toBeNull();
    expect(bob.transport.nudgeView()).toBeNull();
    expect(bob.transport.rewindView()).toBeNull();
    expect(bob.transport.drawView()).toBeNull();
    expect(bob.transport.dropViews()).toEqual([]);
    expect(bob.transport.canOfferDraw()).toBe(false);
    expect(bob.transport.concedeTargets()).toEqual([]);
    // A later answer rejects at once rather than waiting on a wire that is gone.
    await expect(bob.transport.choose("pass")).rejects.toThrow("the connection to the host was lost");
  });

  it("is lost whichever end closed it, and only once", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    let heard = 0;
    bob.transport.onChanged(() => heard++);
    // The host's end goes (a router, a closed tab on the host's side).
    bob.wire.hostNotices();
    await settle();
    expect(bob.transport.lost).toBe(true);
    const once = heard;
    bob.wire.ring();
    await settle();
    expect(heard).toBe(once);
  });

  it("is NOT lost when the host says goodbye first", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    t.session.kick("Bob", "behave");
    await settle();
    await new Promise((r) => setTimeout(r, 5));
    await settle();
    expect(bob.transport.closedReason).toBe("behave");
    expect(bob.transport.lost).toBe(false);
    // Carol, who was not removed, is still connected.
    expect(t.guests[1]!.transport.lost).toBe(false);
  });

  it("is NOT lost when the guest closes it", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.transport.close();
    await settle();
    expect(bob.transport.lost).toBe(false);
    // Nothing is left to answer a click, and the click does not hang.
    await expect(bob.transport.choose("pass")).rejects.toThrow();
  });

  it("rejects an answer on a channel that has closed but not yet been heard to", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    const dp = await toDecisionOf(t, "Bob");
    // `close` on the loopback tells its listeners a tick later.
    bob.wire.inner.close();
    await expect(bob.transport.choose(dp.options[0]!.id)).rejects.toThrow(
      "the connection to the host was lost",
    );
  });
});

describe("rejoining", () => {
  it("gives the player their seat, their decision and a working answer, in the same transport", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    const dp = await toDecisionOf(t, "Bob");
    const same = bob.transport;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    // The host holds the seat on its clock, with no bot.
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
    expect(t.host.botNames()["Bob"]).toBeUndefined();

    const rejoiner = rejoinerFor(t, bob);
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
    const back = rejoiner.start();
    expect(rejoiner.view()).toEqual({ trying: true, error: null });
    await expect(back).resolves.toBe(true);

    expect(rejoiner.view()).toEqual({ trying: false, error: null });
    expect(bob.transport).toBe(same);
    expect(same.lost).toBe(false);
    expect(same.connected).toBe(true);
    expect(same.seat).toBe("Bob");
    expect(same.closedReason).toBeNull();
    // The host stopped its clock, and says so.
    expect(t.session.dropViews()).toEqual([]);
    expect(notes(t.host)).toContain("Bob is back.");
    // The decision came back, with its options.
    const again = same.decision();
    expect(again?.seq).toBe(dp.seq);
    expect(again?.options.length).toBe(dp.options.length);

    // …and an answer from it is the host's answer.
    const pick = again!.options.find((o) => o.kind === "pass") ?? again!.options[0]!;
    await same.choose(pick.id);
    await settle();
    expect(t.host.decision()?.seq).not.toBe(dp.seq);
    // One new connection was made, and nothing more.
    expect(t.dialled).toHaveLength(1);
  });

  it("is told apart from the old connection: nothing from it is heard after the swap", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    await expect(rejoinerFor(t, bob).start()).resolves.toBe(true);
    expect(bob.transport.lost).toBe(false);

    // The old connection speaks, and closes again: neither is this table's.
    bob.wire.inject({ type: "bye", reason: "from the dead" });
    bob.wire.ring();
    await settle();
    expect(bob.transport.closedReason).toBeNull();
    expect(bob.transport.lost).toBe(false);
    expect(bob.transport.connected).toBe(true);
  });

  it("gives a numbered seat back under its own name, and leaves the other player alone", async () => {
    // Two players typed "Bob": the host numbered the second one's seat.
    const t = await table(["Bob", "Bob"]);
    const [first, second] = [t.guests[0]!, t.guests[1]!];
    expect(first.transport.seat).toBe("Bob");
    expect(second.transport.seat).toBe("Bob 2");
    second.wire.cut();
    second.wire.hostNotices();
    await settle();

    // The profile name is "Bob"; the seat to ask for is "Bob 2".
    await expect(rejoinerFor(t, second).start()).resolves.toBe(true);
    expect(second.transport.seat).toBe("Bob 2");
    expect(second.transport.lost).toBe(false);
    expect(t.session.dropViews()).toEqual([]);
    // Bob was never touched, and never became anyone else.
    expect(first.transport.lost).toBe(false);
    expect(first.transport.seat).toBe("Bob");
    expect(t.session.roster.map((r) => r.seat).sort()).toEqual(["Bob", "Bob 2"]);
  });

  it("writes a numbered player under their seat, never the other player's name", async () => {
    const t = await table(["Bob", "Bob"]);
    const second = t.guests[1]!;
    expect(t.session.roster.map((r) => r.name).sort()).toEqual(["Bob", "Bob 2"]);
    second.wire.cut();
    second.wire.hostNotices();
    await settle();
    expect(t.session.dropViews().map((d) => d.name)).toEqual(["Bob 2"]);
    expect(notes(t.host).some((n) => n.startsWith("Bob 2 lost connection"))).toBe(true);

    await expect(rejoinerFor(t, second).start()).resolves.toBe(true);
    expect(notes(t.host)).toContain("Bob 2 is back.");
    // Nothing about this was ever said of Bob.
    expect(notes(t.host).filter((n) => /^Bob (lost|is back)/.test(n))).toEqual([]);
  });

  it("will not make a player a spectator when the host still holds their old connection", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    // The line died; the host has not noticed.
    bob.wire.cut();
    await settle();
    expect(t.session.dropViews()).toEqual([]);

    const rejoiner = rejoinerFor(t, bob);
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view()).toEqual({ trying: false, error: STILL_OPEN });
    expect(STILL_OPEN).toBe(
      "The host still has your old connection open. Wait a few seconds, then try again.",
    );
    // Still lost, still the same seat to come back to, and nobody's spectator.
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
    expect(bob.transport.spectating).toBe(false);
    expect(bob.transport.rejoinSeat).toBe("Bob");
    expect(t.session.spectatorCount).toBe(0);
    // The attempt's own connection was let go, not left open.
    expect(t.dialled).toHaveLength(1);
    expect(t.dialled[0]!.peer.open).toBe(false);
    // The seat itself is untouched on the host: no drop, no bot.
    await settle();
    expect(t.session.dropViews()).toEqual([]);
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.session.roster.map((r) => r.seat)).toContain("Bob");

    // Once the host notices the old connection, the same button works.
    bob.wire.hostNotices();
    await settle();
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
    await expect(rejoiner.start()).resolves.toBe(true);
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
    expect(bob.transport.lost).toBe(false);
    expect(t.session.dropViews()).toEqual([]);
  });

  it("gives a seat back that a bot took while the player was gone", async () => {
    const t = await table(["Bob", "Carol"], { dropWaitMs: 60_000 });
    const [bob, carol] = [t.guests[0]!, t.guests[1]!];
    vi.useFakeTimers();
    bob.wire.cut();
    bob.wire.hostNotices();
    await vi.advanceTimersByTimeAsync(60_001);
    await settle();
    // The clock ran out, and the table votes to give the seat to a bot.
    t.session.voteDrop("Bob", true);
    carol.transport.voteDrop("Bob", true);
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");

    await expect(rejoinerFor(t, bob).start()).resolves.toBe(true);
    await settle();
    expect(bob.transport.lost).toBe(false);
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.host.agentSeats["Bob"]).toBeUndefined();
    expect(notes(t.host).some((n) => n.startsWith("Bob is back — Bob is theirs again"))).toBe(true);
  });

  it("says the last auto-pass again, including what was changed while the line was down", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.transport.sendAutoPass(true, { ...NO_PASS_SWITCHES, undirected: true });
    await settle();
    expect(t.host.autoPassSeats["Bob"]).toBe(true);

    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    // Changed with nobody to hear it, and the host's copy knocked out of
    // step, as if it had forgotten.
    bob.transport.sendAutoPass(false, { ...NO_PASS_SWITCHES, endPhase: true });
    t.host.setAutoPass("Bob", true);
    t.host.setPassSwitches("Bob", { ...NO_PASS_SWITCHES, undirected: true });
    expect(t.host.passSwitchesFor("Bob").endPhase).toBe(false);

    await expect(rejoinerFor(t, bob).start()).resolves.toBe(true);
    await settle();
    expect(t.host.autoPassSeats["Bob"]).toBe(false);
    expect(t.host.passSwitchesFor("Bob").endPhase).toBe(true);
    expect(t.host.passSwitchesFor("Bob").undirected).toBe(false);
  });

  it("sends nothing about auto-pass when none was ever set", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    expect(bob.transport.autoPassSent).toBeNull();
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    await expect(rejoinerFor(t, bob).start()).resolves.toBe(true);
    expect(bob.transport.autoPassSent).toBeNull();
    expect(t.host.autoPassSeats["Bob"]).toBeFalsy();
  });

  it("puts a spectator back as a spectator, with no seat", async () => {
    const t = await table(["Bob", "Carol"], { spectators: ["Nosy"] });
    const nosy = t.guests[2]!;
    expect(nosy.transport.spectating).toBe(true);
    expect(t.session.spectatorCount).toBe(1);
    const seatsBefore = t.session.roster.map((r) => r.seat).sort();
    nosy.wire.cut();
    nosy.wire.hostNotices();
    await settle();
    expect(nosy.transport.lost).toBe(true);
    expect(t.session.spectatorCount).toBe(0);

    await expect(rejoinerFor(t, nosy).start()).resolves.toBe(true);
    expect(nosy.transport.lost).toBe(false);
    expect(nosy.transport.spectating).toBe(true);
    expect(nosy.transport.seat).toBeNull();
    expect(nosy.transport.decision()).toBeNull();
    expect(t.session.spectatorCount).toBe(1);
    // They sit nowhere, and every hand they are sent is face down.
    expect(t.session.roster.map((r) => r.seat).sort()).toEqual(seatsBefore);
    for (const s of nosy.transport.view().seats) {
      expect(s.hand.every((c) => c.name === "")).toBe(true);
    }
  });

  it("is lost again if the new connection closes after the table came back", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const rejoiner = rejoinerFor(t, bob);
    await expect(rejoiner.start()).resolves.toBe(true);
    // The new connection is the second one dialled.
    t.dialled[0]!.host.close();
    await settle();
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
    // And the same button works again.
    await settle();
    await expect(rejoiner.start()).resolves.toBe(true);
    expect(bob.transport.lost).toBe(false);
    expect(t.dialled).toHaveLength(2);
  });

  it("allows one attempt at a time, and answers a second press with the first", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const rejoiner = rejoinerFor(t, bob);
    const first = rejoiner.start();
    const second = rejoiner.start();
    expect(second).toBe(first);
    await first;
    expect(t.dialled).toHaveLength(1);
    // With nothing lost, a press does nothing at all.
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(t.dialled).toHaveLength(1);
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
  });

  it("tells the table when an attempt starts and when it ends", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    const rejoiner = rejoinerFor(t, bob);
    const seen: string[] = [];
    rejoiner.onChanged(() => seen.push(JSON.stringify(rejoiner.view())));
    await rejoiner.start();
    expect(seen).toEqual([
      JSON.stringify({ trying: true, error: null }),
      JSON.stringify({ trying: false, error: STILL_OPEN }),
    ]);
  });
});

describe("an attempt that goes wrong", () => {
  /** A dial that answers when told to. */
  function deferred(): {
    dial: (signal: AbortSignal) => Promise<PeerChannel>;
    arrive: (ch: PeerChannel) => void;
    signal: () => AbortSignal | null;
  } {
    let resolve: (ch: PeerChannel) => void = () => {};
    let seen: AbortSignal | null = null;
    return {
      dial: (signal) => {
        seen = signal;
        return new Promise<PeerChannel>((r) => (resolve = r));
      },
      arrive: (ch) => resolve(ch),
      signal: () => seen,
    };
  }

  it("gives up after its time, calls off the dial, and ignores a channel that arrives late", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const slow = deferred();
    const rejoiner = new Rejoiner(bob.transport, slow.dial, () => identity("Bob"), () => {}, 30);
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view()).toEqual({ trying: false, error: TIMED_OUT });
    expect(slow.signal()?.aborted).toBe(true);

    // The channel turns up afterwards: closed on arrival, and the table is
    // exactly as it was.
    const late = loopback();
    t.lobby.accept(late.host);
    slow.arrive(late.peer);
    await settle();
    expect(late.peer.open).toBe(false);
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
  });

  it("counts the join as part of the time: a host that never answers is let go", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    // Dialled fine, then nobody on the far end answers the join.
    const silent = loopback();
    const rejoiner = new Rejoiner(
      bob.transport,
      async () => silent.peer,
      () => identity("Bob"),
      () => {},
      30,
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view().error).toBe(TIMED_OUT);
    expect(silent.peer.open).toBe(false);
    expect(bob.transport.resuming).toBe(false);
    expect(bob.transport.lost).toBe(true);
  });

  it("is called off cleanly: a channel that arrives afterwards never reaches the table", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const slow = deferred();
    const rejoiner = new Rejoiner(bob.transport, slow.dial, () => identity("Bob"));
    const run = rejoiner.start();
    expect(rejoiner.view().trying).toBe(true);
    rejoiner.cancel();
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
    await expect(run).resolves.toBe(false);

    const late = loopback();
    t.lobby.accept(late.host);
    slow.arrive(late.peer);
    await settle();
    expect(late.peer.open).toBe(false);
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
  });

  it("does not let a called-off attempt spoil the next one", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const slow = deferred();
    let calls = 0;
    const rejoiner = new Rejoiner(
      bob.transport,
      (signal) => (++calls === 1 ? slow.dial(signal) : t.dial()),
      () => identity("Bob"),
    );
    const first = rejoiner.start();
    rejoiner.cancel();
    await first;
    await expect(rejoiner.start()).resolves.toBe(true);
    expect(bob.transport.lost).toBe(false);

    // The first attempt's channel turns up now: shut, and not the table's.
    const late = loopback();
    t.lobby.accept(late.host);
    slow.arrive(late.peer);
    await settle();
    expect(late.peer.open).toBe(false);
    expect(bob.transport.lost).toBe(false);
    expect(bob.transport.connected).toBe(true);
    expect(rejoiner.view()).toEqual({ trying: false, error: null });
  });

  it("reports a dial that fails, as a sentence", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    const rejoiner = new Rejoiner(
      bob.transport,
      () => Promise.reject(new Error("nobody is hosting room K7M2QP")),
      () => identity("Bob"),
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view()).toEqual({ trying: false, error: "Nobody is hosting room K7M2QP." });
    expect(bob.transport.lost).toBe(true);
  });

  /** A host that answers a join by saying `say`, and nothing else. */
  function fakeHost(seat: string, say: (ch: ReturnType<typeof loopback>) => void): () => Promise<PeerChannel> {
    return async () => {
      const ch = loopback();
      ch.host.onMessage((m) => {
        if (m.type === "join") {
          ch.host.send({
            type: "lobby",
            code: "K7M2QP",
            seats: [],
            you: seat,
            problems: [],
            canStart: false,
          });
          say(ch);
        }
      });
      return ch.peer;
    };
  }

  it("fails with the host's reason when it says goodbye mid-join", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    const rejoiner = new Rejoiner(
      bob.transport,
      fakeHost("Bob", (ch) => {
        ch.host.send({ type: "bye", reason: "this table speaks protocol 99, you speak 5" });
        ch.host.close();
      }),
      () => identity("Bob"),
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view().error).toBe("This table speaks protocol 99, you speak 5.");
    expect(bob.transport.resuming).toBe(false);
    expect(bob.transport.lost).toBe(true);
  });

  it("fails when the channel closes mid-join, with no goodbye", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    const rejoiner = new Rejoiner(
      bob.transport,
      fakeHost("Bob", (ch) => ch.host.close()),
      () => identity("Bob"),
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view().error).toBe(LOST_SENTENCE);
    expect(bob.transport.resuming).toBe(false);
  });

  it("fails if the new connection drops before the table is sent", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    // The host seats them and says started, and then the line goes.
    const rejoiner = new Rejoiner(
      bob.transport,
      fakeHost("Bob", (ch) => {
        ch.host.send({ type: "started" });
        setTimeout(() => ch.host.close(), 5);
      }),
      () => identity("Bob"),
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view().error).toBe(DROPPED_AGAIN);
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
    expect(bob.transport.closedReason).toBeNull();
  });

  it("fails with the host's goodbye if it comes after the hello", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    const rejoiner = new Rejoiner(
      bob.transport,
      async () => {
        const ch = loopback();
        ch.host.onMessage((m) => {
          if (m.type === "join") {
            ch.host.send({
              type: "lobby",
              code: "K7M2QP",
              seats: [],
              you: "Bob",
              problems: [],
              canStart: false,
            });
            ch.host.send({ type: "started" });
          } else if (m.type === "hello") {
            ch.host.send({ type: "bye", reason: "the host removed you from this table" });
            ch.host.close();
          }
        });
        return ch.peer;
      },
      () => identity("Bob"),
    );
    await expect(rejoiner.start()).resolves.toBe(false);
    expect(rejoiner.view().error).toBe("The host removed you from this table.");
    // The host's word, not a loss: the shell takes the player to the menu.
    expect(bob.transport.closedReason).toBe("the host removed you from this table");
  });

  it("will not resume a transport whose player has left", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    bob.transport.close();
    const ch = loopback();
    expect(bob.transport.resume(ch.peer)).toBe(false);
    // Nor one that is not lost.
    const carol = t.guests[1]!;
    expect(carol.transport.resume(ch.peer)).toBe(false);
    expect(carol.transport.lost).toBe(false);
  });
});

describe("the host's side of an abandoned connection", () => {
  it("does not take the closing of a refused rejoin for the seated player leaving", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    await settle();
    await rejoinerFor(t, bob).start();
    // The refused attempt's connection, and its close, are nobody's seat.
    t.dialled[0]!.host.close();
    await settle();
    expect(t.session.dropViews()).toEqual([]);
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.host.botNames()["Carol"]).toBeUndefined();
    expect(t.session.roster.map((r) => r.seat).sort()).toEqual(["Bob", "Carol"]);
  });

  it("runs the join alone, for a connection the caller dialled", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const channel = await t.dial();
    await joinAgain(channel, bob.transport, identity("Bob"));
    await settle();
    expect(bob.transport.lost).toBe(false);
    expect(channel.open).toBe(true);
  });

  it("refuses to hand over a channel when the attempt was called off before the host answered", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    bob.wire.cut();
    bob.wire.hostNotices();
    await settle();
    const channel = await t.dial();
    await expect(joinAgain(channel, bob.transport, identity("Bob"), () => false)).rejects.toThrow();
    await settle();
    expect(channel.open).toBe(false);
    expect(bob.transport.lost).toBe(true);
    expect(bob.transport.resuming).toBe(false);
  });
});

describe("a connection that dies in the lobby", () => {
  async function lobbyGuest(): Promise<{
    peer: LobbyPeer;
    ch: ReturnType<typeof loopback>;
    seen: () => number;
  }> {
    const lobby = new LobbyHost("K7M2QP", hostingTable(1), () => {});
    const ch = loopback();
    lobby.accept(ch.host);
    const peer = new LobbyPeer(ch.peer, "Bob", () => {});
    let n = 0;
    peer.onChanged(() => n++);
    await settle();
    return { peer, ch, seen: () => n };
  }

  it("says the connection was lost, and tells the screen", async () => {
    const { peer, ch, seen } = await lobbyGuest();
    expect(peer.closedReason).toBeNull();
    const before = seen();
    ch.host.close();
    await settle();
    expect(peer.closedReason).toBe(LOST_SENTENCE);
    expect(seen()).toBeGreaterThan(before);
  });

  it("keeps the host's own reason when it said goodbye first", async () => {
    const lobby = new LobbyHost("K7M2QP", hostingTable(0), () => {});
    const ch = loopback();
    lobby.accept(ch.host);
    const peer = new LobbyPeer(ch.peer, "Bob", () => {});
    await settle();
    expect(peer.closedReason).toContain("full");
  });

  it("says nothing about a close it caused, or one after the table took the channel", async () => {
    const left = await lobbyGuest();
    left.peer.leave();
    await settle();
    expect(left.peer.closedReason).toBeNull();

    const taken = await lobbyGuest();
    taken.peer.detach();
    taken.ch.host.close();
    await settle();
    expect(taken.peer.closedReason).toBeNull();
  });

  it("reports a channel that was already closed when it was joined on", async () => {
    const ch = loopback();
    ch.host.close();
    await settle();
    const peer = new LobbyPeer(ch.peer, "Bob", () => {});
    expect(peer.closedReason).toBeNull();
    await settle();
    // `loopback` tells a close later, as a real network does; a channel that
    // reports straight away (PeerJS's does) is reported at once.
    expect(peer.closedReason === null || peer.closedReason === LOST_SENTENCE).toBe(true);
    const direct: PeerChannel = {
      send: () => {},
      onMessage: () => () => {},
      close: () => {},
      onClose: (cb) => cb(),
      open: false,
    };
    expect(new LobbyPeer(direct, "Bob", () => {}).closedReason).toBe(LOST_SENTENCE);
  });
});

describe("an answer that the host has not acknowledged", () => {
  it("is 'awaiting' only while it is out, and not while another player thinks", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    const dp = await toDecisionOf(t, "Bob");
    // Another player's long think is silence, not a fault: nothing of Bob's
    // is out, so there is nothing to measure.
    vi.useFakeTimers();
    vi.setSystemTime(Date.now());
    vi.advanceTimersByTime(60_000);
    expect(bob.transport.awaitingSince()).toBeNull();

    // Bob's own answer, with the host's reply held up.
    bob.wire.hold(true);
    const sentAt = Date.now();
    const answer = bob.transport.choose(dp.options.find((o) => o.kind === "pass")?.id ?? dp.options[0]!.id);
    await settle();
    expect(bob.transport.awaitingSince()).toBe(sentAt);
    vi.advanceTimersByTime(2000);
    expect(bob.transport.awaitingSince()).toBe(sentAt);

    let heard = 0;
    bob.transport.onChanged(() => heard++);
    bob.wire.hold(false);
    await answer;
    expect(bob.transport.awaitingSince()).toBeNull();
    // The answer's end repaints the table, so a banner that went up comes down.
    expect(heard).toBeGreaterThan(0);
  });

  it("is dropped when the answer is refused, not left waiting", async () => {
    const t = await table(["Bob", "Carol"]);
    const bob = t.guests[0]!;
    await toDecisionOf(t, "Bob");
    await expect(bob.transport.choose("play:Nonesuch:-:x:y:z")).rejects.toThrow();
    expect(bob.transport.awaitingSince()).toBeNull();
  });
});
