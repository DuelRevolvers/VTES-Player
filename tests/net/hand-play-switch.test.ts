/**
 * The host's "Play cards by hand" switch at a shared table
 * (docs/hand-play-built-cards-design.md §7): everybody is told, only the
 * host can use it, and a rewind the table agreed to keeps it.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HAND_PLAY_OFF, HAND_PLAY_ON, handPlayBuiltOn, playedByHand } from "../../src/engine/index.ts";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { decisionsIn } from "../../src/ui/history.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const HOST = "Alice";
const REMOTE = setup.decks.map((d) => d.seat).filter((s) => s !== HOST);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
}

async function table(): Promise<Table> {
  const host = new LocalTransport({ setup });
  host.setLocalSeat(HOST);
  const session = new HostSession(host, [], { rewindAskMs: 60_000 });
  const peers: Record<string, PeerTransport> = {};
  for (const key of [...REMOTE, "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    peers[key] = key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers };
}

/** One quiet move by whoever is asked, over the wire if they are remote. */
async function move(t: Table): Promise<void> {
  const at = t.host.decision()!;
  const by = at.seat === HOST ? t.host : t.peers[at.seat]!;
  const dp = by.decision()!;
  const quiet = dp.options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? dp.options[0]!;
  await by.choose(quiet.id);
  await settle();
}

/** Play on until a guest is asked something. */
async function guestAsked(t: Table): Promise<string> {
  for (let i = 0; i < 400; i++) {
    const seat = t.host.decision()!.seat;
    if (seat !== HOST) return seat;
    await move(t);
  }
  throw new Error("no guest was ever asked anything");
}

const decisions = (t: Table): number => decisionsIn(t.host.history.snapshot().commands);

describe("the switch at a shared table", () => {
  it("reaches every guest and the spectator, in the state and in the log", async () => {
    const t = await table();
    for (const p of Object.values(t.peers)) expect("handPlayBuilt" in p.view()).toBe(false);
    for (const on of [true, false]) {
      t.host.setHandPlay(on);
      await settle();
      for (const p of Object.values(t.peers)) {
        expect(p.view().handPlayBuilt).toEqual({ on });
        expect(p.view().eventLog.at(-1)).toEqual({ type: "HandPlaySwitched", on });
      }
    }
  });

  it("leaves a guest's open question answerable", async () => {
    const t = await table();
    const seat = await guestAsked(t);
    const before = t.peers[seat]!.decision()!;
    t.host.setHandPlay(true);
    await settle();
    const after = t.peers[seat]!.decision()!;
    expect(after.seq).toBe(before.seq);
    // Every option it had, and nothing new but the by-hand play of the
    // guest's own Week of Nightmares.
    const byHand = after.options.filter((o) => o.kind === "playCard" && playedByHand(o.params));
    expect(byHand.map((o) => o.kind === "playCard" && o.name)).toEqual(["Week of Nightmares"]);
    expect(after.options.filter((o) => !byHand.includes(o)).map((o) => o.id)).toEqual(before.options.map((o) => o.id));
    const n = decisions(t);
    await t.peers[seat]!.choose(before.options[0]!.id);
    expect(decisions(t)).toBe(n + 1);
  });

  it("is not a guest's: no method, and a forged command is refused", async () => {
    const t = await table();
    const seat = await guestAsked(t);
    expect("setHandPlay" in t.peers[seat]!).toBe(false);
    const log = JSON.stringify(t.host.history.snapshot().commands);
    // It is their decision, so the only thing wrong is the option.
    await expect(t.peers[seat]!.choose(HAND_PLAY_ON)).rejects.toThrow(/illegal option/i);
    expect("handPlayBuilt" in t.host.view()).toBe(false);
    t.host.setHandPlay(true);
    await settle();
    await expect(t.peers[seat]!.choose(HAND_PLAY_OFF)).rejects.toThrow(/illegal option/i);
    expect(handPlayBuiltOn(t.host.view())).toBe(true);
    expect(t.host.history.snapshot().commands).toHaveLength((JSON.parse(log) as unknown[]).length + 1);
  });

  it("keeps its setting through a rewind the table agreed to, used before and during the ask", async () => {
    const t = await table();
    for (let i = 0; i < 15; i++) await move(t);
    const events = t.host.view().eventLog.length;
    await move(t);
    t.host.setHandPlay(true);
    await t.session.askRewind("undo");
    await settle();
    expect(t.session.rewindView()?.toEvent).toBe(events);
    // The host changes its mind twice while the table is answering.
    t.host.setHandPlay(false);
    t.host.setHandPlay(true);
    for (const seat of REMOTE) t.peers[seat]!.answerRewind(true);
    await settle();
    expect(decisions(t)).toBe(15);
    expect(handPlayBuiltOn(t.host.view())).toBe(true);
    for (const p of Object.values(t.peers)) expect(p.view().handPlayBuilt).toEqual({ on: true });
  });
});
