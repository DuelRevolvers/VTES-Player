/**
 * The Hint button over the wire (docs/meialua-ideas-design.md §7.3): the
 * host's table setting reaches every guest in each sync, and is off
 * unless the host allowed it.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = config.decks;
const REMOTE = decks.map((d) => d.seat).slice(1);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

async function table(hints: boolean | undefined) {
  const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
  const host = new LocalTransport({ setup });
  const session = new HostSession(host, REMOTE, hints === undefined ? {} : { hints });
  const peers = REMOTE.map((seat) => {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    return new PeerTransport(p, seat, seat);
  });
  await settle();
  return { host, session, peers };
}

describe("hints at a shared table (§7.3)", () => {
  it("every guest is told when the host allows them", async () => {
    const t = await table(true);
    expect(t.session.hints).toBe(true);
    expect(REMOTE.length).toBeGreaterThan(0);
    for (const p of t.peers) expect(p.hintsAllowed()).toBe(true);
    t.session.close();
    t.host.close();
  });

  it("off when the host said no, and when the host said nothing", async () => {
    for (const hints of [false, undefined]) {
      const t = await table(hints);
      expect(t.session.hints).toBe(false);
      for (const p of t.peers) expect(p.hintsAllowed()).toBe(false);
      t.session.close();
      t.host.close();
    }
  });
});
