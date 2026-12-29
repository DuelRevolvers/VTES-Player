/**
 * Stand-in card IDs on the wire (docs/stand-in-ids-design.md §5).
 *
 * A dealt card's ID is its place in the deck list (`Bob-lib-37`), so a
 * real ID on the wire is a face-down card a peer can name. These tests
 * play real four-seat games through `HostSession`, three seats remote and
 * a spectator watching, and read every message the way an attacker with
 * the browser's developer tools would.
 *
 * Every check reads what was SENT, never what the UI draws.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { GameState, HandCardDef } from "../../src/engine/index.ts";
import { currentIntercept, currentStealth, redactFor } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, SyncMsg } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
// FOUR seats: the playtest table plus a second copy of Bob's deck, so two
// seats hold the same card names and only an ID could tell them apart.
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
const REMOTE = SEATS.slice(1);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** Every card ID the deal made. Read off the REAL initial state by its own
 *  walk, not by `wire.ts`'s, so the two cannot share a blind spot. */
function dealtIds(state: GameState): string[] {
  const out: string[] = [];
  for (const s of state.seats) {
    for (const c of [...s.hand, ...s.library, ...s.crypt, ...s.minions]) out.push(c.id);
    for (const u of s.uncontrolled) out.push(u.card.id);
  }
  return out;
}

/** One pattern for every real ID, so a message is scanned once. Bounded,
 *  so `Bob-lib-3` does not fire inside `Bob-lib-37` — which would be a
 *  leak anyway, but of a different card. */
function idPattern(ids: string[]): RegExp {
  const esc = [...ids]
    .sort((a, b) => b.length - a.length)
    .map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\w-])(?:${esc.join("|")})(?![\\w-])`);
}

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  /** Every `sync` each remote seat and the spectator was sent, in order. */
  inbox: Record<string, SyncMsg[]>;
  real: string[];
}

async function table(seed = config.seed): Promise<Table> {
  const setup: GameSetup = { decks, seed, maxTurns: 40 };
  const host = new LocalTransport({ setup });
  const real = dealtIds(host.view());
  const session = new HostSession(host);
  const peers: Record<string, PeerTransport> = {};
  const inbox: Record<string, SyncMsg[]> = {};
  const listen = (key: string) => (m: HostMessage) => {
    if (m.type === "sync") inbox[key]!.push(m);
  };
  for (const seat of REMOTE) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    inbox[seat] = [];
    p.onMessage(listen(seat));
    peers[seat] = new PeerTransport(p, seat, seat);
  }
  const { host: h, peer: p } = loopback();
  session.accept(h);
  inbox["spectator"] = [];
  p.onMessage(listen("spectator"));
  peers["spectator"] = new PeerTransport(p, null, "Nosy");
  await settle();
  return { host, session, peers, inbox, real };
}

/** A seeded pick, so a game explores rather than circling `options[0]`. */
function picker(seed: number): (n: number) => number {
  let x = seed;
  return (n) => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x % n;
  };
}

/**
 * Play `steps` decisions. Alice answers at the host's screen; the remote
 * seats answer from the decision they were SENT, in stand-ins, so every
 * answer goes through the host's way back. `after` runs at every point
 * where all messages have arrived.
 */
async function play(t: Table, steps: number, after: () => void, seed = 7): Promise<number> {
  const pick = picker(seed);
  let done = 0;
  for (; done < steps; done++) {
    const dp = t.host.decision();
    if (!dp) break;
    if (dp.seat === "Alice") {
      await t.host.choose(dp.options[pick(dp.options.length)]!.id);
    } else {
      const mine = t.peers[dp.seat]!.decision();
      expect(mine, `${dp.seat} was not sent its own decision`).not.toBeNull();
      await t.peers[dp.seat]!.choose(mine!.options[pick(mine!.options.length)]!.id);
    }
    await settle();
    after();
  }
  return done;
}

const lastSync = (t: Table, key: string): SyncMsg => t.inbox[key]!.at(-1)!;
const seatOf = (s: GameState, id: string) => s.seats.find((x) => x.id === id)!;
const positional = (seat: string, zone: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) => `p:${seat}:${zone}:${i}`);

describe("stand-in card IDs on the wire", () => {
  it("1. puts no real card ID in any message, whole or inside another string", async () => {
    const t = await table();
    await play(t, 400, () => {});
    const re = idPattern(t.real);
    let scanned = 0;
    for (const key of Object.keys(t.inbox)) {
      for (const msg of t.inbox[key]!) {
        const json = JSON.stringify(msg);
        const hit = re.exec(json);
        expect(hit?.[0], `${key} was sent a real ID`).toBeUndefined();
        scanned += 1;
      }
    }
    // Four inboxes and 400 decisions: a scan of nothing proves nothing.
    expect(scanned).toBeGreaterThan(400);
  });

  it("2. defeats the precon attack: no other seat's card resolves to a deck-list slot", async () => {
    const t = await table();
    await play(t, 150, () => {});
    // The attack reads `<seat>-lib-<n>` and looks up slot n in the public
    // list. Nothing of that shape may arrive at all.
    const dealShape = /[A-Za-z]+-(lib-\d+|[cvu]\d+)(?![\w-])/;
    const json = JSON.stringify(lastSync(t, "Bob"));
    expect(dealShape.exec(json)?.[0]).toBeUndefined();
    // …and what does arrive for another seat's hidden cards is only a place.
    const state = lastSync(t, "Bob").state;
    for (const other of SEATS.filter((s) => s !== "Bob")) {
      const seat = seatOf(state, other);
      expect(seat.hand.length).toBeGreaterThan(0);
      expect(seat.hand.map((c) => c.id)).toEqual(positional(other, "hand", seat.hand.length));
      expect(seat.uncontrolled.map((u) => u.card.id)).toEqual(
        positional(other, "unc", seat.uncontrolled.length),
      );
    }
  });

  it("3. sends a seat its own library as places, in order, whatever the shuffle did", async () => {
    const t = await table();
    await play(t, 60, () => {});
    const bob = seatOf(lastSync(t, "Bob").state, "Bob");
    expect(bob.library.length).toBeGreaterThan(0);
    expect(bob.library.map((c) => c.id)).toEqual(positional("Bob", "lib", bob.library.length));
    expect(bob.crypt.map((c) => c.id)).toEqual(positional("Bob", "crypt", bob.crypt.length));
  });

  it("4. does not say which slot a discarded card left", async () => {
    // Drive every seat from the host, deterministically, to Alice's first
    // decision that offers several discards; then branch on each.
    const prefer = (ids: string[]): string =>
      ids.find((id) => id === "pass") ?? ids.find((id) => id === "end") ?? ids[0]!;
    const reach = async (t: Table): Promise<string[]> => {
      for (let i = 0; i < 400; i++) {
        const dp = t.host.decision()!;
        const discards = dp.options.map((o) => o.id).filter((id) => id.startsWith("discard:"));
        if (dp.seat === "Alice" && discards.length >= 2) return discards;
        await t.host.choose(prefer(dp.options.map((o) => o.id)));
      }
      throw new Error("Alice was never offered a choice of discards");
    };
    const first = await table();
    const discards = await reach(first);
    const views: string[] = [];
    for (const option of discards.slice(0, 4)) {
      const t = await table();
      await reach(t);
      await t.host.choose(option);
      await settle();
      const alice = seatOf(lastSync(t, "Bob").state, "Alice");
      views.push(JSON.stringify(alice.hand));
      expect(alice.hand.map((c) => c.id)).toEqual(positional("Alice", "hand", alice.hand.length));
    }
    // Different cards left; the watcher was sent the same thing every time.
    expect(new Set(discards.slice(0, 4)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(views).size).toBe(1);
  });

  it("5. keeps a seat's own cards under the same alias from one sync to the next", async () => {
    const t = await table();
    let prev = new Map<string, string>();
    let compared = 0;
    await play(t, 300, () => {
      const real = seatOf(t.host.view(), "Bob");
      const wire = seatOf(lastSync(t, "Bob").state, "Bob");
      const now = new Map<string, string>();
      real.hand.forEach((c, i) => now.set(c.id, wire.hand[i]!.id));
      real.minions.forEach((m, i) => now.set(m.id, wire.minions[i]!.id));
      for (const [id, alias] of now) {
        const before = prev.get(id);
        if (before === undefined) continue;
        expect(alias, `${id} changed alias while it stayed put`).toBe(before);
        compared += 1;
      }
      prev = now;
    });
    expect(compared).toBeGreaterThan(100);
  });

  it("6. sends unique answers that each map back, and refuses any other", async () => {
    const t = await table();
    let decisions = 0;
    await play(t, 300, () => {
      const dp = t.host.decision();
      if (!dp || dp.seat === "Alice") return;
      const mine = lastSync(t, dp.seat).decision!;
      const ids = mine.options.map((o) => o.id);
      expect(new Set(ids).size).toBe(ids.length);
      // One sent option per real one, in the same order and of the same kind.
      expect(mine.options.map((o) => o.kind)).toEqual(dp.options.map((o) => o.kind));
      decisions += 1;
    });
    expect(decisions).toBeGreaterThan(50);

    // A REAL option ID, which the peer could only have guessed, is refused
    // and the game does not move.
    const re = idPattern(t.real);
    const namesACard = (o: { id: string }): boolean => re.test(o.id);
    let dp = t.host.decision()!;
    for (let i = 0; i < 400 && (dp.seat === "Alice" || !dp.options.some(namesACard)); i++) {
      await t.host.choose(dp.options[0]!.id);
      await settle();
      dp = t.host.decision()!;
    }
    const guessed = dp.options.find(namesACard);
    expect(guessed, "no option names a card to guess at").toBeDefined();
    await expect(t.peers[dp.seat]!.choose(guessed!.id)).rejects.toThrow(/illegal option/i);
    expect(t.host.decision()!.seq).toBe(dp.seq);
  });

  it("7. lets a peer compute the stealth and intercept the host computes, from a log as long", async () => {
    const t = await table();
    let checked = 0;
    await play(t, 600, () => {
      const real = t.host.view();
      const action = [...real.frames].reverse().find((f) => f.kind === "action");
      for (const key of Object.keys(t.inbox)) {
        const wire = lastSync(t, key).state;
        expect(wire.eventLog.length).toBe(real.eventLog.length);
        if (!action || action.kind !== "action") continue;
        const redacted = redactFor(real, key === "spectator" ? "\u0000" : key);
        const wireAction = [...wire.frames].reverse().find((f) => f.kind === "action");
        if (!wireAction || wireAction.kind !== "action") throw new Error("the action frame was not sent");
        expect(currentStealth(wire, wireAction.actionId)).toBe(
          currentStealth(redacted, action.actionId),
        );
        // Every minion in play, paired by position: the wire renamed them.
        real.seats.forEach((s, si) => {
          s.minions.forEach((m, mi) => {
            const alias = wire.seats[si]!.minions[mi]!.id;
            expect(currentIntercept(wire, wireAction.actionId, alias)).toBe(
              currentIntercept(redacted, action.actionId, m.id),
            );
          });
        });
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(20);
  });

  it("8. never sends the command log, the random state or anybody's knowledge", async () => {
    const t = await table();
    await play(t, 120, () => {});
    let seen = 0;
    for (const key of Object.keys(t.inbox)) {
      for (const msg of t.inbox[key]!) {
        expect(msg.state.commandLog).toEqual([]);
        expect("rngState" in msg.state).toBe(false);
        expect("knowledge" in msg.state).toBe(false);
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it("9. keys a seat's unplayable cards by the stand-ins of its own hand", async () => {
    // `unplayable` is keyed BY card ID, so the rewrite must reach object
    // keys, not only values (docs/meialua-ideas-design.md §4.6 point 4).
    const t = await table();
    const re = idPattern(t.real);
    let keyed = 0;
    await play(t, 200, () => {
      for (const seat of REMOTE) {
        const mine = t.peers[seat]!.decision();
        if (!mine?.unplayable || mine.seat !== seat) continue;
        const hand = new Set(seatOf(t.peers[seat]!.view(), seat).hand.map((c) => c.id));
        for (const k of Object.keys(mine.unplayable)) {
          expect(re.exec(k)?.[0], `${seat} was sent a real ID as a key`).toBeUndefined();
          expect(hand.has(k), `${seat}'s unplayable ${k} is not in its hand`).toBe(true);
          keyed += 1;
        }
      }
    });
    // A check over no keys proves nothing.
    expect(keyed).toBeGreaterThan(0);
  });

  it("10. sends why a version can't be played only to the seat that holds the card", async () => {
    const t = await table();
    const re = idPattern(t.real);
    let sent = 0;
    await play(t, 400, () => {
      const real = t.host.decision();
      const expected = Object.values(real?.modeRefusals ?? {});
      for (const seat of [...REMOTE, "spectator"]) {
        const msg = lastSync(t, seat);
        if (!real || real.seat !== seat) {
          expect(JSON.stringify(msg), `${seat} on ${real?.seat}'s decision`).not.toContain("modeRefusals");
          continue;
        }
        const mine = msg.decision?.modeRefusals ?? {};
        const hand = new Set(seatOf(msg.state, seat).hand.map((c) => c.id));
        for (const k of Object.keys(mine)) {
          expect(re.exec(k)?.[0], `${seat} was sent a real ID as a key`).toBeUndefined();
          expect(hand.has(k), `${seat}'s ${k} is not in its hand`).toBe(true);
          sent += 1;
        }
        expect(Object.values(mine)).toEqual(expected);
      }
    });
    expect(sent).toBeGreaterThan(0);
  });
});

describe("traits on face-down cards (stand-in-ids-design §10)", () => {
  it("sends a face-down vampire's city and path to its owner, and to nobody else", () => {
    const state = buildGame({ decks, seed: config.seed, maxTurns: null });
    const [alice, bob] = state.seats;
    expect(alice!.uncontrolled.length).toBeGreaterThan(0);
    Object.assign(alice!.uncontrolled[0]!.card, { titleCity: "Alice's City", path: "Alice's Path" });
    // A crypt is face down to its owner too (p. 14).
    Object.assign(bob!.crypt[0]!, { titleCity: "Bob's City", path: "Bob's Path" });
    const sentTo = (seat: string): string[] => {
      const sent = JSON.stringify(new AliasBook().state(redactFor(state, seat), seat));
      return ["Alice's City", "Alice's Path", "Bob's City", "Bob's Path"].filter((s) => sent.includes(s));
    };
    expect(sentTo(SEATS[0]!)).toEqual(["Alice's City", "Alice's Path"]);
    expect(sentTo(SEATS[1]!)).toEqual([]);
    // A seat nobody has is what a spectator is sent.
    expect(sentTo("nobody")).toEqual([]);
  });
});

describe("hand-card defs on the wire (hand-play-design §9.3)", () => {
  const def = (name: string): HandCardDef => ({
    name,
    types: ["Action"],
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
  });

  it("sends a viewer only the defs of the cards it can see", () => {
    const real = buildGame({ decks, seed: config.seed, maxTurns: null });
    const [alice, bob] = real.seats;
    const inHand = "Hand Card In Alice's Hand";
    const inLibrary = "Hand Card In Bob's Library";
    alice!.hand[0] = { ...alice!.hand[0]!, name: inHand };
    bob!.library[0] = { ...bob!.library[0]!, name: inLibrary };
    const state: GameState = {
      ...real,
      handPlay: { cards: { [inHand]: def(inHand), [inLibrary]: def(inLibrary) } },
    };
    const sentTo = (seat: string): string[] =>
      Object.keys(new AliasBook().state(redactFor(state, seat), seat).handPlay?.cards ?? {});
    // Each seat gets the defs of its own cards (a player knows their own
    // deck, p. 14) and never another seat's hidden ones.
    expect(sentTo(SEATS[0]!)).toEqual([inHand]);
    expect(sentTo(SEATS[1]!)).toEqual([inLibrary]);
    expect(sentTo(SEATS[2]!)).toEqual([]);
    // NEGATIVE: the host's own state still holds both.
    expect(Object.keys(state.handPlay!.cards).sort()).toEqual([inLibrary, inHand].sort());
  });
});
