/**
 * Bots' reasons in a shared game (docs/meialua-ideas-design.md §7.1): the
 * host runs the bots, so the host's setting decides, and every guest reads
 * the lines the host posts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { Agent } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback } from "../../src/net/protocol.ts";
import { botAgentFor } from "../../src/ui/botagent.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { defaultTable } from "../../src/ui/newgame.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const [HOST, GUEST, BOT] = config.decks.map((d) => d.seat) as [string, string, string];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

describe("a table with a bot, a guest and a watcher", () => {
  async function played(explainBots: boolean) {
    const agents: Record<string, Agent> = { [BOT]: botAgentFor(BOT) };
    const host = new LocalTransport({ setup, agents, explainBots });
    const session = new HostSession(host);
    const join = (seat: string | null, name: string): PeerTransport => {
      const { host: h, peer: p } = loopback();
      session.accept(h);
      return new PeerTransport(p, seat, name);
    };
    const guest = join(GUEST, GUEST);
    const watcher = join(null, "Nosy");
    await settle();
    for (let i = 0; i < 3000; i++) {
      const dp = host.decision();
      if (!dp) break;
      const at = dp.seat === GUEST ? guest : host;
      const own = at.decision()!;
      const pick = own.options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? own.options[0]!;
      await at.choose(pick.id);
      await settle();
    }
    expect(host.decision(), "the game ended").toBeNull();
    return { host, guest, watcher };
  }

  it("everybody reads the same lines at the same places", async () => {
    const { host, guest, watcher } = await played(true);
    const lines = host.notices().filter((n) => n.text.startsWith(`${BOT}: `));
    expect(lines.length).toBeGreaterThan(0);
    for (const peer of [guest, watcher]) {
      expect(peer.notices()).toEqual(host.notices());
      for (const n of lines) expect(n.afterEvent).toBeLessThanOrEqual(peer.view().eventLog.length);
    }
    // Only the bot explains itself.
    for (const n of host.notices()) {
      expect(n.text).not.toMatch(new RegExp(`^(${HOST}|${GUEST}): (Bleeds|Tries|Votes|Sets)`));
    }
  });

  it("nobody reads any with the host's switch off", async () => {
    const { host, guest, watcher } = await played(false);
    for (const t of [host, guest, watcher]) {
      expect(t.notices().filter((n) => / (Bleeds|Tries to block|Votes|Sets the terms) /.test(n.text))).toEqual([]);
    }
  });
});

describe("the lobby deals with the host's setting", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function dealt(settings: object | null): Promise<LocalTransport> {
    if (settings) store.set("vtes-ui-settings", JSON.stringify(settings));
    const table = defaultTable("Aaron");
    table.privateGame = false;
    Object.assign(table.seats[1]!, { kind: "open", name: "Open seat 1", deck: null });
    const started: LocalTransport[] = [];
    const lobby = new LobbyHost("K7M2QP", table, (t) => started.push(t));
    const wire = loopback();
    lobby.accept(wire.host);
    const peer = new LobbyPeer(wire.peer, "Bob", () => {});
    await settle();
    const p = supportedPrecons().filter((x) => x.playable)[1]!;
    peer.setDeck({ kind: "precon", set: p.set, name: p.name });
    await settle();
    expect(lobby.start()).not.toBeNull();
    return started[0]!;
  }

  it("on by default, on for an old blob, off when the host turned it off", async () => {
    expect((await dealt(null)).explainsBots).toBe(true);
    expect((await dealt({ aiDelayMs: 0 })).explainsBots).toBe(true);
    expect((await dealt({ explainBots: false })).explainsBots).toBe(false);
  });
});
