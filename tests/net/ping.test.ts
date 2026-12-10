/**
 * Ping a card (docs/meialua-ideas-design.md §6.3).
 *
 * Alt-clicking a face-up card or a mat sends a ping to the host, which
 * checks it and sends every table the card under the id THAT table knows
 * it by. Face-down cards can't be pinged; one ping per second per player;
 * spectators can't ping; pings aren't logged.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel } from "../../src/net/protocol.ts";
import { PROTOCOL_VERSION, loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { Ping } from "../../src/ui/ping.ts";
import {
  PING_GAP_MS,
  PING_MS,
  isPingTarget,
  pingColor,
  pingRefusal,
  pingSelector,
  pingTargetOf,
} from "../../src/ui/ping.ts";
import { DEFAULT_CHAT_COLOR } from "../../src/ui/profile.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
/** The gap between pings in these tests. */
const GAP_MS = 40;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Play the game at the host until a vampire is in play: every seat puts
 * its transfers on one vampire and brings it out. A walker, not a bot, so
 * the game it reaches is the same every run.
 */
async function withMinionInPlay(): Promise<LocalTransport> {
  const host = new LocalTransport({ setup });
  for (let step = 0; step < 2_000; step++) {
    if (host.view().seats.some((s) => s.minions.length > 0)) return host;
    const dp = host.decision();
    if (!dp) break;
    const ids = dp.options.map((o) => o.id);
    const pick =
      ids.find((id) => id.startsWith("inf:out:")) ??
      ids.find((id) => id.startsWith("inf:add:")) ??
      ids.find((id) => id === "pass") ??
      ids.find((id) => id === "end") ??
      ids[0]!;
    await host.choose(pick);
  }
  throw new Error("no vampire came into play");
}

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  wires: Record<string, PeerChannel>;
  /** The pings the host's own screen was given. */
  hostPings: Ping[];
  /** The pings each table was given. */
  pings: Record<string, Ping[]>;
  /** Every message each connection was sent. */
  inbox: Record<string, HostMessage[]>;
}

/** `remote` seats over the wire, the rest at the host's screen, and a
 *  spectator watching. */
async function table(host: LocalTransport, remote: string[]): Promise<Table> {
  const session = new HostSession(host, remote, { pingGapMs: GAP_MS });
  const hostPings: Ping[] = [];
  session.onPinged((p) => hostPings.push(p));
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  const pings: Record<string, Ping[]> = {};
  const inbox: Record<string, HostMessage[]> = {};
  for (const key of [...remote, "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    inbox[key] = [];
    p.onMessage((m) => inbox[key]!.push(m));
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
    pings[key] = [];
    peers[key]!.onPinged((ping) => pings[key]!.push(ping));
  }
  await settle();
  return { host, session, peers, wires, hostPings, pings, inbox };
}

/** The first vampire in play, as the real state and one table name it. */
function minionIn(t: Table, key: string): { real: string; seen: string } {
  const realSeat = t.host.view().seats.findIndex((s) => s.minions.length > 0);
  const real = t.host.view().seats[realSeat]!.minions[0]!.id;
  const seen = t.peers[key]!.view().seats[realSeat]!.minions[0]!.id;
  return { real, seen };
}

describe("the ping rules", () => {
  const check = {
    lastAt: null,
    now: 10_000,
    seats: ["Alice", "Bob"],
    isPublic: (id: string) => id === "k:up",
  };

  it("plays a ping on a face-up card or a seat's mat, once a second", () => {
    expect(PING_MS).toBe(1_500);
    expect(PING_GAP_MS).toBe(1_000);
    expect(pingRefusal({ card: "k:up" }, check)).toBeNull();
    expect(pingRefusal({ seat: "Bob" }, check)).toBeNull();
    expect(pingRefusal({ card: "p:Bob:hand:0" }, check)).toMatch(/face up/);
    expect(pingRefusal({ seat: "Zed" }, check)).toMatch(/no such seat/);
    expect(pingRefusal({ card: "k:up" }, { ...check, lastAt: 9_001 })).toMatch(/a second/);
    expect(pingRefusal({ card: "k:up" }, { ...check, lastAt: 9_000 })).toBeNull();
    // The gap is asked before anything else: a seat ping is no way round it.
    expect(pingRefusal({ seat: "Bob" }, { ...check, lastAt: 9_500 })).toMatch(/a second/);
  });

  it("reads a click's target as the innermost card, else the mat", () => {
    expect(pingTargetOf("k:a", "Bob")).toEqual({ card: "k:a" });
    expect(pingTargetOf(undefined, "Bob")).toEqual({ seat: "Bob" });
    expect(pingTargetOf(undefined, undefined)).toBeNull();
    expect(pingTargetOf("", "")).toBeNull();
  });

  it("finds a card by its id and a mat by its seat's name", () => {
    const id = (s: string): string => s;
    expect(pingSelector({ card: "k:a" }, id)).toBe('[data-tcard="k:a"]');
    expect(pingSelector({ seat: "Bob" }, id)).toBe('section.mat[data-seat="Bob"] .seatname');
  });

  it("colours a ripple with the pinger's name colour, or the default", () => {
    expect(pingColor("#123456")).toBe("#123456");
    expect(pingColor(null)).toBe(DEFAULT_CHAT_COLOR);
  });

  it("accepts only a well-formed target off the wire", () => {
    expect(isPingTarget({ card: "k:a" })).toBe(true);
    expect(isPingTarget({ seat: "Bob" })).toBe(true);
    expect(isPingTarget({ card: 3 })).toBe(false);
    expect(isPingTarget({ card: "k:a", seat: "Bob" })).toBe(false);
    expect(isPingTarget({})).toBe(false);
    expect(isPingTarget(null)).toBe(false);
    expect(isPingTarget("k:a")).toBe(false);
  });
});

describe("pinging over the wire", () => {
  it("is protocol version 5", () => {
    expect(PROTOCOL_VERSION).toBe(5);
  });

  it("sends a guest's ping on a face-up card to every table under that table's id", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    const { real, seen } = minionIn(t, a!);
    // A face-up card goes out under one alias, and never its real id.
    expect(seen).not.toBe(real);
    expect(minionIn(t, b!).seen).toBe(seen);
    t.wires[a!]!.send({ type: "setColor", color: "#112233" });
    t.peers[a!]!.ping({ card: seen });
    await settle();
    for (const key of [a!, b!, "spectator"]) {
      expect(t.pings[key]).toEqual([{ target: { card: seen }, from: a, color: "#112233" }]);
    }
    expect(t.hostPings).toEqual([{ target: { card: real }, from: a, color: "#112233" }]);
  });

  it("sends the host's own ping by alias to the guests and by real id to itself", async () => {
    const host = await withMinionInPlay();
    const [a, b, c] = SEATS;
    const t = await table(host, [a!, b!]);
    const { real, seen } = minionIn(t, a!);
    t.session.ping({ card: real }, c!, null);
    await settle();
    expect(t.pings[a!]).toEqual([{ target: { card: seen }, from: c, color: DEFAULT_CHAT_COLOR }]);
    expect(t.hostPings).toEqual([{ target: { card: real }, from: c, color: DEFAULT_CHAT_COLOR }]);
    // A string that names no card is not given an alias, and plays nothing.
    await wait(GAP_MS + 5);
    t.session.ping({ card: "not-a-card" }, c!, null);
    await settle();
    expect(t.hostPings).toHaveLength(1);
  });

  it("pings a mat by its seat", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    t.peers[a!]!.ping({ seat: b! });
    await settle();
    expect(t.pings[b!]).toEqual([{ target: { seat: b }, from: a, color: DEFAULT_CHAT_COLOR }]);
    expect(t.hostPings.map((p) => p.target)).toEqual([{ seat: b }]);
  });

  it("refuses a card that is face down to anyone: a hand card, an uncontrolled vampire", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    const mine = t.peers[a!]!.view().seats.find((s) => s.id === a)!;
    // Face up to its owner, so it has a stable alias there…
    const hand = mine.hand[0]!.id;
    expect(hand.startsWith("k:")).toBe(true);
    // …and the owner's own uncontrolled vampire too.
    const unc = mine.uncontrolled[0]!.card.id;
    expect(unc.startsWith("k:")).toBe(true);
    // Somebody else's uncontrolled vampire is a placeholder in its pile.
    const theirs = t.peers[a!]!.view().seats.find((s) => s.id === b)!.uncontrolled[0]!.card.id;
    expect(theirs.startsWith("k:")).toBe(false);
    // Straight onto the wire, so it is the HOST that refuses each one, not
    // the guest's own one-second wait.
    for (const card of [hand, unc, theirs]) {
      t.wires[a!]!.send({ type: "ping", target: { card } });
      await settle();
      await wait(GAP_MS + 5);
    }
    for (const key of [a!, b!, "spectator"]) expect(t.pings[key]).toEqual([]);
    expect(t.hostPings).toEqual([]);
    // The control: a face-up card from the same seat, the same way, plays.
    t.wires[a!]!.send({ type: "ping", target: { card: minionIn(t, a!).seen } });
    await settle();
    expect(t.hostPings).toHaveLength(1);
  });

  it("plays one ping per second per player, at the host as well as the guest", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    t.peers[a!]!.ping({ seat: b! });
    t.peers[a!]!.ping({ seat: a! });
    // Past the guest's own one-second wait, straight onto the wire.
    t.wires[a!]!.send({ type: "ping", target: { seat: a! } });
    // Another player has a gap of their own.
    t.peers[b!]!.ping({ seat: a! });
    await settle();
    expect(t.hostPings.map((p) => [p.from, p.target])).toEqual([
      [a, { seat: b }],
      [b, { seat: a }],
    ]);
    await wait(GAP_MS + 5);
    t.wires[a!]!.send({ type: "ping", target: { seat: a! } });
    await settle();
    expect(t.hostPings).toHaveLength(3);
  });

  it("ignores a spectator's ping and a malformed one", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    t.peers["spectator"]!.ping({ seat: a! });
    t.wires["spectator"]!.send({ type: "ping", target: { seat: a! } });
    t.wires[a!]!.send({ type: "ping", target: { seat: 7 } } as never);
    t.wires[a!]!.send({ type: "ping", target: { card: "k:x", seat: b! } } as never);
    await settle();
    expect(t.hostPings).toEqual([]);
    for (const key of [a!, b!, "spectator"]) expect(t.pings[key]).toEqual([]);
  });

  it("writes nothing in the log and changes no state", async () => {
    const host = await withMinionInPlay();
    const [a, b] = SEATS;
    const t = await table(host, [a!, b!]);
    const events = host.view().eventLog.length;
    const notes = host.notices().length;
    const syncs = t.inbox[b!]!.filter((m) => m.type === "sync").length;
    t.peers[a!]!.ping({ seat: b! });
    await settle();
    expect(t.hostPings).toHaveLength(1);
    expect(host.view().eventLog.length).toBe(events);
    expect(host.notices().length).toBe(notes);
    // A ping is its own message: no table is sent the state again.
    expect(t.inbox[b!]!.filter((m) => m.type === "sync").length).toBe(syncs);
  });
});
