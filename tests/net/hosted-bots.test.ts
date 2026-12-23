/**
 * The bots of a hosted game follow the host's Settings → Bots rows, because
 * the host's browser runs them. A bot that takes over a player's seat isn't
 * one of those rows: it is Normal, with the style of the deck it was left.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchAgent } from "../../src/ai/search.ts";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback } from "../../src/net/protocol.ts";
import { difficultyOf, playstyleOf } from "../../src/ui/botagent.ts";
import { botSeats, defaultTable, type DeckSource } from "../../src/ui/newgame.ts";
import type { LocalTransport } from "../../src/ui/transport.ts";

const TOREADOR: DeckSource = { kind: "precon", set: "Fifth Edition", name: "Toreador" };

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A started game: the host, Bob on a Toreador deck, and bots on the same. */
async function hosted(settings: object) {
  store.set("vtes-ui-settings", JSON.stringify({ aiDelayMs: 0, ...settings }));
  const table = defaultTable("Aaron");
  table.privateGame = false;
  Object.assign(table.seats[1]!, { kind: "open", name: "Open seat 1", deck: null });
  for (const s of table.seats) if (s.kind === "ai") s.deck = TOREADOR;
  const bots = botSeats(table);
  expect(bots.length).toBeGreaterThanOrEqual(2);

  const lobby = new LobbyHost("K7M2QP", table, () => {});
  const wire = loopback();
  lobby.accept(wire.host);
  let guest: PeerTransport | null = null;
  const joining: LobbyPeer = new LobbyPeer(wire.peer, "Bob", () => {
    joining.detach();
    guest = new PeerTransport(wire.peer, joining.gameSeat, "Bob");
  });
  await settle();
  joining.setDeck(TOREADOR);
  await settle();
  const started = lobby.start();
  expect(started).not.toBeNull();
  await settle();
  expect(guest).not.toBeNull();
  return { host: started!.transport, guest: guest! as PeerTransport, bots };
}

/** What a seat's agent is, or null for a person. */
const kind = (t: LocalTransport, seat: string) => {
  const agent = t.agentAt(seat);
  return agent ? [playstyleOf(agent), difficultyOf(agent)] : null;
};

describe("a hosted game's bots", () => {
  it("are built from the host's rows, in order", async () => {
    const { host, bots } = await hosted({
      botPlaystyles: ["default", "turtle"],
      botDifficulties: ["normal", "hard"],
    });
    expect(kind(host, bots[0]!)).toEqual(["politician", "normal"]);
    expect(kind(host, bots[1]!)).toEqual(["turtle", "hard"]);
    expect(host.agentAt(bots[1]!)).toBeInstanceOf(SearchAgent);
    expect(kind(host, "Aaron")).toBeNull();
    expect(kind(host, "Bob")).toBeNull();
  });

  it("are Normal, with their deck's style, when the host chose nothing", async () => {
    const { host, bots } = await hosted({});
    for (const seat of bots) expect(kind(host, seat)).toEqual(["politician", "normal"]);
  });

  it("doesn't use a row for a player who leaves", async () => {
    const { host, guest } = await hosted({
      botPlaystyles: ["turtle", "turtle", "turtle", "turtle", "turtle"],
      botDifficulties: ["hard", "hard", "hard", "hard", "hard"],
    });
    guest.close();
    await settle();
    expect(host.botNames()["Bob"]).toBe("Bob Bot");
    expect(kind(host, "Bob")).toEqual(["politician", "normal"]);
  });

  it("play Hard with a guest at the table, who sees the same board", async () => {
    // The bots wait for the opening pause, so the clock is moved by hand.
    vi.useFakeTimers();
    const { host, guest, bots } = await hosted({ botDifficulties: ["hard"] });
    const hard = host.agentAt(bots[0]!)!;
    const decide = vi.spyOn(hard, "decide");
    for (let i = 0; i < 400 && decide.mock.calls.length < 25; i++) {
      await vi.advanceTimersByTimeAsync(3000);
      const dp = host.decision();
      if (!dp) break;
      expect(bots, "a person is asked").not.toContain(dp.seat);
      const at = dp.seat === "Bob" ? guest : host;
      const options = at.decision()!.options;
      const pick = options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? options[0]!;
      await at.choose(pick.id);
      await settle();
    }
    expect(decide.mock.calls.length).toBeGreaterThanOrEqual(25);
    expect(guest.view().eventLog.length).toBe(host.view().eventLog.length);
  });
});
