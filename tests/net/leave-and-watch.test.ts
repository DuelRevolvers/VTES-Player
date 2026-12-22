/**
 * Leaving a table on purpose, and arriving at one that has started
 * (docs/meialua-ideas-design.md §6.1 and §6.2).
 *
 *  - Leave says so, so a bot takes the seat at once: no clock, no vote.
 *  - Somebody who comes to WATCH a game in progress is given the table, and
 *    never a seat, whatever name they come under.
 *  - The host announces an arrival when it arrives, not when it knocks, and
 *    forgets a connection that closed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostSession } from "../../src/net/host.ts";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { CLOSE_GRACE_MS, wrap } from "../../src/net/peerjs.ts";
import { loopback } from "../../src/net/protocol.ts";
import { Rejoiner } from "../../src/net/rejoin.ts";
import { chatLines, clearChat } from "../../src/ui/chat.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import { defaultTable } from "../../src/ui/newgame.ts";
import type { LocalTransport } from "../../src/ui/transport.ts";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const playable = supportedPrecons().filter((p) => p.playable);
const deckFor = (i: number): { kind: "precon"; set: string; name: string } => {
  const p = playable[i % playable.length]!;
  return { kind: "precon", set: p.set, name: p.name };
};

type Pair = ReturnType<typeof loopback>;

interface Table {
  lobby: LobbyHost;
  host: LocalTransport;
  session: HostSession;
  bob: PeerTransport;
  bobLine: Pair;
  carol: PeerTransport;
}

/** Aaron hosts, Bob and Carol sit down, and the game is dealt. */
async function table(): Promise<Table> {
  const config = defaultTable("Aaron");
  for (const i of [1, 2]) {
    const seat = config.seats[i]!;
    seat.kind = "open";
    seat.name = `Open seat ${i}`;
    seat.deck = null;
  }
  config.privateGame = false;
  const lobby = new LobbyHost("K7M2QP", config, () => {});
  const seated: Array<{ line: Pair; peer: LobbyPeer }> = [];
  for (const [i, name] of ["Bob", "Carol"].entries()) {
    const line = loopback();
    lobby.accept(line.host);
    const peer = new LobbyPeer(line.peer, name, () => {});
    await settle();
    peer.setDeck(deckFor(i + 1));
    seated.push({ line, peer });
  }
  await settle();
  const game = lobby.start();
  if (!game) throw new Error("the fixture's table would not start");
  await settle();
  const [bob, carol] = seated.map(({ line, peer }) => {
    peer.detach();
    return new PeerTransport(line.peer, peer.gameSeat, peer.gameSeat ?? undefined);
  });
  await settle();
  return {
    lobby,
    host: game.transport,
    session: game.session,
    bob: bob!,
    bobLine: seated[0]!.line,
    carol: carol!,
  };
}

/** Arrive at a game in progress as the join screen does, and take what the
 *  host gives: null when it never said the game had started. */
async function arrive(
  t: Table,
  name: string,
  spectate: boolean,
): Promise<{ transport: PeerTransport | null; line: Pair; lobby: LobbyPeer }> {
  const line = loopback();
  t.lobby.accept(line.host);
  let transport: PeerTransport | null = null;
  const lobby: LobbyPeer = new LobbyPeer(
    line.peer,
    name,
    () => {
      lobby.detach();
      transport = new PeerTransport(line.peer, lobby.gameSeat, name);
    },
    spectate,
  );
  await settle();
  return { transport, line, lobby };
}

const notes = (host: LocalTransport): string[] => host.notices().map((n) => n.text);
const said = (): string[] => chatLines().map((l) => l.text);
/** One line, said once. The host, Carol and the arrival share this process's
 *  chat store, so each of their screens adds its own copy. */
const onThreeScreens = (line: string): string[] => [line, line, line];
/** The lobby's list of connections, which nothing public counts. */
const held = (lobby: LobbyHost): number => (lobby as unknown as { guests: unknown[] }).guests.length;

beforeEach(() => clearChat());
afterEach(() => vi.useRealTimers());

describe("leaving the table", () => {
  it("gives the seat to a bot at once, with no clock and no vote", async () => {
    const t = await table();
    t.bob.close();
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");
    expect(t.session.dropViews()).toEqual([]);
    expect(notes(t.host).some((n) => n.startsWith("Bob left"))).toBe(true);
    expect(notes(t.host).some((n) => n.includes("lost connection"))).toBe(false);
    // Only Bob's seat changed hands.
    expect(t.host.botNames()["Carol"]).toBeUndefined();
    expect(t.session.roster.map((r) => r.seat)).toEqual(["Carol"]);
  });

  it("is still told apart from a line that drops, which waits", async () => {
    const t = await table();
    t.bobLine.peer.close();
    await settle();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
  });

  it("leaves the seat to come back to", async () => {
    const t = await table();
    t.bob.close();
    await settle();
    const back = await arrive(t, "Bob", false);
    expect(back.transport?.seat).toBe("Bob");
    expect(t.host.botNames()["Bob"]).toBeUndefined();
  });

  it("seats no bot, and starts no clock, once the game is over", async () => {
    const t = await table();
    const real = t.host.spectatorState.bind(t.host);
    vi.spyOn(t.host, "spectatorState").mockImplementation(() => {
      const s = real();
      return { ...s, eventLog: [...s.eventLog, { type: "GameEnded" } as never] };
    });
    t.bob.close();
    t.carol.close();
    await settle();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.session.dropViews()).toEqual([]);
    expect(notes(t.host)).toContain("Bob left.");
    expect(t.session.roster).toEqual([]);
  });

  it("starts no clock for a line that drops once the game is over", async () => {
    const t = await table();
    const real = t.host.spectatorState.bind(t.host);
    vi.spyOn(t.host, "spectatorState").mockImplementation(() => {
      const s = real();
      return { ...s, eventLog: [...s.eventLog, { type: "GameEnded" } as never] };
    });
    t.bobLine.peer.close();
    await settle();
    expect(t.session.dropViews()).toEqual([]);
    expect(notes(t.host)).toContain("Bob left.");
  });
});

describe("watching a game that has started", () => {
  it("is given the table, with no seat and every hand face down", async () => {
    const t = await table();
    const nosy = await arrive(t, "Nosy", true);
    expect(nosy.transport).not.toBeNull();
    expect(nosy.transport!.connected).toBe(true);
    expect(nosy.transport!.spectating).toBe(true);
    expect(nosy.transport!.seat).toBeNull();
    expect(nosy.transport!.decision()).toBeNull();
    const seats = nosy.transport!.view().seats;
    expect(seats.some((s) => s.hand.length > 0)).toBe(true);
    for (const s of seats) expect(s.hand.every((c) => c.name === "")).toBe(true);
    expect(t.session.spectatorCount).toBe(1);
    expect(said()).toContain("Nosy is watching this game.");
  });

  it("watches too when they came to play and there is no seat for them", async () => {
    const t = await table();
    const dave = await arrive(t, "Dave", false);
    expect(dave.lobby.gameSeat).toBeNull();
    expect(dave.transport!.connected).toBe(true);
    expect(dave.transport!.spectating).toBe(true);
  });

  it("never takes a dropped player's seat, even under their name", async () => {
    const t = await table();
    t.bobLine.peer.close();
    await settle();
    const other = await arrive(t, "Bob", true);
    expect(other.transport!.spectating).toBe(true);
    expect(other.transport!.seat).toBeNull();
    // The seat still waits for the player.
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
    expect(said()).not.toContain("Bob has rejoined the table.");
  });

  it("rejoins as a spectator, even under a dropped player's name", async () => {
    const t = await table();
    const other = await arrive(t, "Bob", true);
    t.bobLine.peer.close();
    other.line.host.close();
    await settle();
    expect(other.transport!.lost).toBe(true);
    clearChat();
    const rejoiner = new Rejoiner(
      other.transport!,
      async () => {
        const line = loopback();
        t.lobby.accept(line.host);
        return line.peer;
      },
      () => ({ name: "Bob", avatar: null, chatColor: null }),
    );
    await expect(rejoiner.start()).resolves.toBe(true);
    expect(other.transport!.spectating).toBe(true);
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
    expect(said()).toEqual(onThreeScreens("Bob is watching this game."));
  });

  it("names a spectator who gave no name", async () => {
    const t = await table();
    await arrive(t, "  ", true);
    expect(said()).toContain("Spectator is watching this game.");
  });
});

describe("a rejoin the host refuses", () => {
  it("says nothing in chat and leaves no entry behind, however many times", async () => {
    const t = await table();
    const before = held(t.lobby);
    expect(before).toBe(2);
    for (let i = 0; i < 3; i++) {
      // What a refused rejoin does: join, hear no seat, hang up.
      const line = loopback();
      t.lobby.accept(line.host);
      const peer = new LobbyPeer(line.peer, "Bob", () => line.peer.close());
      await settle();
      expect(peer.gameSeat).toBeNull();
    }
    expect(said()).toEqual([]);
    expect(held(t.lobby)).toBe(before);
  });

  it("says so once when the player does come back, and keeps one entry for them", async () => {
    const t = await table();
    t.bobLine.peer.close();
    await settle();
    expect(held(t.lobby)).toBe(1);
    const back = await arrive(t, "Bob", false);
    expect(back.transport!.seat).toBe("Bob");
    expect(said()).toEqual(onThreeScreens("Bob has rejoined the table."));
    expect(held(t.lobby)).toBe(2);
  });
});

describe("a guest whose line dies in the lobby", () => {
  /** Aaron's lobby with one open seat, and Bob in it with his deck chosen. */
  async function room(): Promise<{ lobby: LobbyHost; line: Pair; peer: LobbyPeer }> {
    const config = defaultTable("Aaron");
    const seat = config.seats[1]!;
    seat.kind = "open";
    seat.name = "Open seat 1";
    seat.deck = null;
    config.privateGame = false;
    const lobby = new LobbyHost("K7M2QP", config, () => {});
    const line = loopback();
    lobby.accept(line.host);
    const peer = new LobbyPeer(line.peer, "Bob", () => {});
    await settle();
    peer.setDeck(deckFor(1));
    peer.setShare(false);
    await settle();
    expect(lobby.canStart).toBe(true);
    return { lobby, line, peer };
  }

  it("opens the seat again, tells the host's screen, and will not deal", async () => {
    const { lobby, line } = await room();
    let painted = 0;
    lobby.onChanged(() => painted++);
    line.peer.close();
    await settle();
    const seat = lobby.seats[1]!;
    expect(seat.kind).toBe("open");
    expect(seat.deck).toBeNull();
    expect(painted).toBeGreaterThan(0);
    expect(held(lobby)).toBe(0);
    expect(lobby.canStart).toBe(false);
    expect(lobby.start()).toBeNull();
  });

  it("lets them, or anyone, sit down again as a fresh arrival", async () => {
    const { lobby, line } = await room();
    line.peer.close();
    await settle();
    const again = loopback();
    lobby.accept(again.host);
    const peer = new LobbyPeer(again.peer, "Bob", () => {});
    await settle();
    // Their own name, not "Bob 2": nobody is left holding it.
    expect(peer.gameSeat).toBe("Bob");
    // The last player's answer about their deck list is not this one's.
    expect(peer.state!.seats[1]!.share).toBe(true);
  });

  it("opens the seat once for a Leave, which closes the line as well", async () => {
    const { lobby, peer } = await room();
    let painted = 0;
    lobby.onChanged(() => painted++);
    peer.leave();
    await settle();
    expect(lobby.seats[1]!.kind).toBe("open");
    expect(painted).toBe(1);
  });

  it("forgets a watcher, and leaves the seats alone", async () => {
    const { lobby } = await room();
    const line = loopback();
    lobby.accept(line.host);
    new LobbyPeer(line.peer, "Nosy", () => {}, true);
    await settle();
    expect(held(lobby)).toBe(2);
    line.peer.close();
    await settle();
    expect(held(lobby)).toBe(1);
    expect(lobby.seats[1]!.name).toBe("Bob");
  });

  it("says goodbye to every guest when the host closes the lobby", async () => {
    const { lobby, line, peer } = await room();
    const others = ["Nosy", "Pry"].map((name) => {
      const l = loopback();
      lobby.accept(l.host);
      return { l, p: new LobbyPeer(l.peer, name, () => {}, true) };
    });
    await settle();
    // A real connection tells its listeners the moment it is closed, where
    // the loopback waits a tick: make these close the way that one does.
    const guests = (lobby as unknown as { guests: Array<{ channel: Pair["host"] }> }).guests;
    for (const g of guests) {
      const real = g.channel;
      g.channel = {
        send: (m) => real.send(m),
        onMessage: (cb) => real.onMessage(cb),
        get open() {
          return real.open;
        },
        close: () => {
          real.close();
          (lobby as unknown as { onLeave(c: unknown): void }).onLeave(g.channel);
        },
      };
    }
    lobby.close("the host closed the table");
    await settle();
    for (const p of [peer, ...others.map((o) => o.p)]) {
      expect(p.closedReason).toBe("the host closed the table");
    }
    for (const l of [line, ...others.map((o) => o.l)]) expect(l.peer.open).toBe(false);
  });

  it("waits for a player who was gone before their table came", async () => {
    // The host deals to a line that is already dead and has not been
    // noticed: Bob never says hello, so the session never seated him.
    const { lobby, line } = await room();
    const game = lobby.start()!;
    await settle();
    expect(game.session.dropViews()).toEqual([]);
    line.host.close();
    await settle();
    expect(game.session.dropViews().map((d) => d.seat)).toEqual(["Bob"]);
    // …and the seat is his to come back to.
    const back = loopback();
    lobby.accept(back.host);
    const peer = new LobbyPeer(back.peer, "Bob", () => {});
    await settle();
    expect(peer.gameSeat).toBe("Bob");
    const transport = new PeerTransport(back.peer, "Bob", "Bob");
    await settle();
    expect(transport.connected).toBe(true);
    expect(game.session.dropViews()).toEqual([]);
  });

  it("does not wait for them if they came back on a new line first", async () => {
    const { lobby, line } = await room();
    const game = lobby.start()!;
    const back = loopback();
    lobby.accept(back.host);
    new LobbyPeer(back.peer, "Bob", () => {});
    await settle();
    new PeerTransport(back.peer, "Bob", "Bob");
    await settle();
    line.host.close();
    await settle();
    expect(game.session.dropViews()).toEqual([]);
    expect(game.session.roster.map((r) => r.seat)).toEqual(["Bob"]);
  });
});

describe("closing a PeerJS connection", () => {
  /** The parts of a DataConnection the adapter touches. */
  function fake() {
    const on = new Map<string, Array<(x?: unknown) => void>>();
    const calls: string[] = [];
    const conn = {
      open: true,
      on: (ev: string, cb: (x?: unknown) => void) => void on.set(ev, [...(on.get(ev) ?? []), cb]),
      send: (m: { type: string }) => void calls.push(`send ${m.type}`),
      close: (o?: { flush?: boolean }) => {
        calls.push(o?.flush ? "flush" : "close");
        if (!o?.flush) conn.open = false;
      },
    };
    return { conn, calls, fire: (ev: string) => on.get(ev)?.forEach((cb) => cb()) };
  }

  it("lets the last message out before the connection is torn down", () => {
    vi.useFakeTimers();
    const f = fake();
    const channel = wrap(f.conn as never);
    let closed = 0;
    channel.onClose?.(() => closed++);
    channel.send({ type: "leave" } as never);
    channel.close();
    // Shut on this side at once; torn down only after the other end has had
    // its chance to hear "leave".
    expect(channel.open).toBe(false);
    expect(closed).toBe(1);
    expect(f.calls).toEqual(["send leave", "flush"]);
    // The other end never answered: let go anyway.
    vi.advanceTimersByTime(CLOSE_GRACE_MS);
    expect(f.calls).toEqual(["send leave", "flush", "close"]);
    // A second close asks for nothing more.
    channel.close();
    vi.advanceTimersByTime(CLOSE_GRACE_MS);
    expect(f.calls.filter((c) => c === "flush")).toHaveLength(1);
  });

  it("hears a line that died without a word, which PeerJS does not report", () => {
    const f = fake();
    const pc = Object.assign(new EventTarget(), { connectionState: "connected" });
    const channel = wrap(Object.assign(f.conn, { peerConnection: pc }) as never);
    let closed = 0;
    channel.onClose?.(() => closed++);
    const become = (state: string): void => {
      pc.connectionState = state;
      pc.dispatchEvent(new Event("connectionstatechange"));
    };
    // A blip that may still mend is not the end.
    become("disconnected");
    expect(channel.open).toBe(true);
    become("connected");
    expect(closed).toBe(0);
    become("failed");
    expect(channel.open).toBe(false);
    expect(closed).toBe(1);
    expect(f.calls).toEqual(["close"]);
  });

  it("does not wait on a connection that is already gone", () => {
    const f = fake();
    f.conn.open = false;
    wrap(f.conn as never).close();
    expect(f.calls).toEqual(["close"]);
  });
});
