/**
 * The window between two actions (docs/red-list-design.md §8, wave J7) at a
 * hosted table: a remote seat with Heidelberg Castle is asked there in
 * another player's turn, answers from what it was sent, and the game that
 * comes of it replays from its command log.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DecisionPoint } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const CASTLE = "Heidelberg Castle, Germany";
const BETWEEN = "turn.betweenActions";
const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };

/** The playtest table, with Bob on a library of castles or without one. */
const setup = (castles: boolean): GameSetup => ({
  decks: config.decks.map((d) => ({ ...d, library: Array(60).fill(d.seat === "Bob" && castles ? CASTLE : "Raven Spy") as string[] })),
  seed: config.seed,
  maxTurns: 6,
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** Hunt with everybody, get the castle out, and use it between actions. */
const LIKES = [`play:${CASTLE}`, `ability:${CASTLE}`, `choice:${CASTLE}`, "hunt:"];
const answer = (dp: DecisionPoint): string =>
  (LIKES.filter((p) => !p.startsWith("ability:") || dp.window === BETWEEN)
    .map((p) => dp.options.find((o) => o.id.startsWith(p)))
    .find((o) => o !== undefined) ??
    dp.options.find((o) => o.id === "pass" || o.id === "end") ??
    dp.options[0]!).id;

async function play(castles: boolean) {
  const host = new LocalTransport({ setup: setup(castles) });
  const session = new HostSession(host);
  const { host: h, peer: p } = loopback();
  session.accept(h);
  const bob = new PeerTransport(p, "Bob", "Bob");
  await settle();
  const windows: string[] = [];
  for (let i = 0; i < 5000; i++) {
    const dp = host.decision();
    if (!dp) break;
    windows.push(`${dp.seat} ${dp.window}`);
    if (dp.seat !== "Bob") {
      await host.choose(answer(dp));
      continue;
    }
    await settle();
    const sent = bob.decision()!;
    // Card ids are stand-ins on the wire, so the labels are compared.
    expect([sent.seq, sent.window, sent.options.map((o) => o.label)]).toEqual([dp.seq, dp.window, dp.options.map((o) => o.label)]);
    await bob.choose(answer(sent));
    await settle();
  }
  expect(host.decision()).toBeNull();
  return { host, windows };
}

describe("the window between actions, over the network", () => {
  it("asks the remote seat with the castle, and the game replays from its log", async () => {
    const { host, windows } = await play(true);
    expect(new Set(windows.filter((w) => w.endsWith(BETWEEN)))).toEqual(new Set([`Bob ${BETWEEN}`]));
    const commands = host.view().commandLog;
    // Stop in the window, as a saved game would, and then play it out.
    const at = commands.findIndex((c, i) => i > 0 && windows[i] === `Bob ${BETWEEN}`);
    const saved = new LocalTransport({ setup: setup(true), commands: commands.slice(0, at) });
    expect([saved.decision()!.seat, saved.decision()!.window]).toEqual(["Bob", BETWEEN]);
    for (const c of commands.slice(at)) await saved.choose(c.option);
    expect(saved.view().eventLog).toEqual(host.view().eventLog);
  });

  it("asks nobody at a table without one", async () => {
    const { windows } = await play(false);
    expect(windows.length).toBeGreaterThan(100);
    expect(windows.some((w) => w.endsWith(BETWEEN))).toBe(false);
  });
});
