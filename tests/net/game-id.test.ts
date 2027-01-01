/**
 * The game's id over the wire (docs/play-stats-design.md §3): a guest's play
 * stats use the host's id, so that leaving and rejoining is one game. A peer
 * on an older version still plays, in both directions.
 */

import { beforeEach, describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback, type HostMessage, type PeerChannel } from "../../src/net/protocol.ts";
import { clearChat } from "../../src/ui/chat.ts";
import type { DeckDef } from "../../src/ui/decks.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import { isGameId } from "../../src/ui/history.ts";
import { defaultTable } from "../../src/ui/newgame.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const SEAT = config.decks[1]!.seat;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

/** A guest at a table whose game has this id. `change` edits what it hears. */
async function guest(gameId: string | undefined, change: (m: HostMessage) => HostMessage = (m) => m) {
  const host = new LocalTransport({
    setup: { decks: config.decks, seed: config.seed, maxTurns: 40 },
    ...(gameId === undefined ? {} : { gameId }),
  });
  const session = new HostSession(host, [SEAT]);
  const sit = async (): Promise<PeerTransport> => {
    const line = loopback();
    session.accept(line.host);
    const channel: PeerChannel = {
      send: (m) => line.peer.send(m),
      onMessage: (cb) => line.peer.onMessage((m) => cb(change(m))),
      close: () => line.peer.close(),
      onClose: (cb) => line.peer.onClose?.(cb),
      get open() {
        return line.peer.open;
      },
    };
    const peer = new PeerTransport(channel, SEAT, SEAT);
    await settle();
    return peer;
  };
  return { host, session, peer: await sit(), sit };
}

beforeEach(() => clearChat());

describe("the game's id at a shared table", () => {
  it("reaches a guest, and is the same after leaving and rejoining", async () => {
    const t = await guest("g1");
    expect(t.peer.gameId()).toBe("g1");
    t.peer.close();
    await settle();
    expect((await t.sit()).gameId()).toBe("g1");
    t.session.close();
    t.host.close();
  });

  it("is null from an older host, and the guest still plays", async () => {
    const t = await guest(undefined);
    expect(t.peer.connected).toBe(true);
    expect(t.peer.gameId()).toBeNull();
    t.session.close();
    t.host.close();
  });

  it("is ignored when it isn't one", async () => {
    const t = await guest("g1", (m) => (m.type === "sync" ? { ...m, gameId: 7 as unknown as string } : m));
    expect(t.peer.connected).toBe(true);
    expect(t.peer.gameId()).toBeNull();
    t.session.close();
    t.host.close();
  });

  it("is made by the lobby, new for each game, and sent to its guests", async () => {
    const start = async (): Promise<string> => {
      const table = defaultTable("Aaron");
      const seat = table.seats[1]!;
      seat.kind = "open";
      seat.name = "Open seat 1";
      seat.deck = null;
      table.privateGame = false;
      const lobby = new LobbyHost("K7M2QP", table, () => {});
      const line = loopback();
      lobby.accept(line.host);
      const waiting = new LobbyPeer(line.peer, "Bob", () => {});
      await settle();
      const deck = supportedPrecons().find((p) => p.playable)!;
      waiting.setDeck({ kind: "precon", set: deck.set, name: deck.name });
      await settle();
      const game = lobby.start();
      if (!game) throw new Error("the fixture's table would not start");
      await settle();
      waiting.detach();
      const bob = new PeerTransport(line.peer, waiting.gameSeat, "Bob");
      await settle();
      const id = game.transport.gameId();
      expect(isGameId(id)).toBe(true);
      expect(bob.gameId()).toBe(id);
      lobby.close();
      game.transport.close();
      return id!;
    };
    expect(await start()).not.toBe(await start());
  });
});
