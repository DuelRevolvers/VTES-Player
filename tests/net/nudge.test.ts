/**
 * Nudge a slow player (docs/meialua-ideas-design.md §5.2).
 *
 * Once a decision has been open for 20 seconds, the other players see
 * Nudge on the asked seat's mat. A press goes to the host, which plays the
 * alert on the asked player's table and notes it in the log. One nudge per
 * player per decision; bots and dropped seats can't be nudged; a nudge
 * does nothing else.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { Asking } from "../../src/ui/nudge.ts";
import {
  NUDGE_AFTER_MS,
  nudgeButton,
  nudgeRefusal,
  trackAsking,
  withNudge,
} from "../../src/ui/nudge.ts";
import { nudgeMarkup } from "../../src/ui/render.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
/** How long a decision must be open in these tests. */
const AFTER_MS = 30;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const nudgeNotes = (host: LocalTransport): string[] =>
  host.notices().map((n) => n.text).filter((t) => t.includes("nudged"));

/** The seat the game asks first. */
const FIRST = new LocalTransport({ setup }).decision()!.seat;

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  wires: Record<string, PeerChannel>;
  /** Who the host was told nudged its own seat. */
  hostNudged: string[];
  /** Who each peer was told nudged them. */
  nudged: Record<string, string[]>;
  /** Every message each connection was sent. */
  inbox: Record<string, HostMessage[]>;
}

/** `remote` seats over the wire, the rest at the host's screen, and a
 *  spectator watching. */
async function table(remote: string[], afterMs = AFTER_MS): Promise<Table> {
  const host = new LocalTransport({ setup });
  const session = new HostSession(host, remote, { nudgeAfterMs: afterMs });
  const hostNudged: string[] = [];
  session.onNudged((from) => hostNudged.push(from));
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  const nudged: Record<string, string[]> = {};
  const inbox: Record<string, HostMessage[]> = {};
  for (const key of [...remote, "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    inbox[key] = [];
    p.onMessage((m) => inbox[key]!.push(m));
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
    nudged[key] = [];
    peers[key]!.onNudged((from) => nudged[key]!.push(from));
  }
  await settle();
  return { host, session, peers, wires, hostNudged, nudged, inbox };
}

const others = (seat: string): string[] => SEATS.filter((s) => s !== seat);
const lastSync = (t: Table, key: string) =>
  [...t.inbox[key]!].reverse().find((m) => m.type === "sync") as
    | Extract<HostMessage, { type: "sync" }>
    | undefined;

describe("the nudge rules", () => {
  const open: Asking = { seq: 7, seat: "Bob", at: 1_000, nudgedBy: new Set() };
  const late = 1_000 + NUDGE_AFTER_MS;

  it("keeps a decision's clock and nudges until a new decision opens", () => {
    expect(trackAsking(null, null, 5)).toBeNull();
    const first = trackAsking(null, { seq: 7, seat: "Bob" }, 1_000)!;
    expect(first).toMatchObject({ seq: 7, seat: "Bob", at: 1_000 });
    const nudged = withNudge(first, "Carol");
    expect(trackAsking(nudged, { seq: 7, seat: "Bob" }, 9_000)).toBe(nudged);
    const next = trackAsking(nudged, { seq: 8, seat: "Bob" }, 9_000)!;
    expect(next.at).toBe(9_000);
    expect([...next.nudgedBy]).toEqual([]);
    expect(trackAsking(nudged, null, 9_000)).toBeNull();
  });

  it("plays a nudge only from another player, after 20 seconds, once", () => {
    expect(NUDGE_AFTER_MS).toBe(20_000);
    expect(nudgeRefusal(open, 7, "Carol", true, late)).toBeNull();
    expect(nudgeRefusal(null, 7, "Carol", true, late)).toMatch(/moved on/);
    expect(nudgeRefusal(open, 6, "Carol", true, late)).toMatch(/moved on/);
    expect(nudgeRefusal(open, 7, "Bob", true, late)).toMatch(/yourself/);
    expect(nudgeRefusal(open, 7, "Carol", false, late)).toMatch(/only a player/);
    expect(nudgeRefusal(open, 7, "Carol", true, late - 1)).toMatch(/long enough/);
    expect(nudgeRefusal(withNudge(open, "Carol"), 7, "Carol", true, late)).toMatch(/already/);
    expect(nudgeRefusal(withNudge(open, "Dave"), 7, "Carol", true, late)).toBeNull();
  });

  it("draws the button for every other player, never a spectator or the asked seat", () => {
    const view = { seat: "Bob", askedAt: 1_000, sent: false };
    expect(nudgeButton(view, "Carol")).toEqual({ seat: "Bob", dueAt: late, sent: false });
    expect(nudgeButton(view, "Bob")).toBeNull();
    expect(nudgeButton(view, null)).toBeNull();
    expect(nudgeButton(null, "Carol")).toBeNull();
  });

  it("hides the button until it is due, and disables it once sent", () => {
    const b = { seat: "Bob", dueAt: late, sent: false };
    expect(nudgeMarkup(b, late - 1)).toMatch(/<button class="nudge"[^>]* hidden[^>]*>Nudge</);
    expect(nudgeMarkup(b, late)).not.toMatch(/hidden/);
    expect(nudgeMarkup(b, late)).toContain(`data-due="${late}"`);
    const sent = nudgeMarkup({ ...b, sent: true }, late);
    expect(sent).toMatch(/disabled[^>]*>Nudged</);
    expect(sent).not.toMatch(/>Nudge</);
  });
});

describe("a nudge over the wire", () => {
  it("1. tells every table who is asked and for how long", async () => {
    const t = await table(others(SEATS[3]!));
    const seq = t.host.decision()!.seq;
    for (const key of [...others(SEATS[3]!), "spectator"]) {
      const asking = lastSync(t, key)?.asking;
      expect(asking).toMatchObject({ seq, seat: FIRST, nudged: false });
      expect(asking!.forMs).toBeGreaterThanOrEqual(0);
    }
    const view = t.peers[others(FIRST).find((s) => s !== SEATS[3])!]!.nudgeView();
    expect(view).toMatchObject({ seat: FIRST, sent: false });
  });

  it("2. plays the alert at a GUEST's table once per nudger, and logs each", async () => {
    // FIRST plays over the wire; the host's screen holds another seat.
    const hostSeat = others(FIRST)[0]!;
    const t = await table(others(hostSeat));
    const [carol, dave] = others(FIRST).filter((s) => s !== hostSeat);
    await wait(AFTER_MS + 5);
    t.peers[carol!]!.nudge();
    t.peers[carol!]!.nudge();
    await settle();
    expect(t.nudged[FIRST]).toEqual([carol]);
    expect(t.hostNudged).toEqual([]);
    expect(nudgeNotes(t.host)).toEqual([`${carol} nudged ${FIRST}.`]);
    expect(lastSync(t, carol!)?.asking?.nudged).toBe(true);
    expect(lastSync(t, dave!)?.asking?.nudged).toBe(false);
    expect(t.peers[carol!]!.nudgeView()?.sent).toBe(true);
    // The same player again, by hand, is still refused at the host.
    t.wires[carol!]!.send({ type: "nudge", seq: t.host.decision()!.seq });
    t.peers[dave!]!.nudge();
    t.session.nudge(t.host.decision()!.seq, hostSeat);
    await settle();
    // The host's own nudge lands at once; a guest's crosses the wire.
    expect([...t.nudged[FIRST]!].sort()).toEqual([carol!, dave!, hostSeat].sort());
    expect(nudgeNotes(t.host)).toHaveLength(3);
    // Only the asked player is told; nobody else is sent a `nudged`.
    for (const key of [carol!, dave!, "spectator"]) {
      expect(t.inbox[key]!.some((m) => m.type === "nudged")).toBe(false);
    }
    // A nudge does nothing else: the same decision is still open.
    expect(t.host.decision()!.seat).toBe(FIRST);
  });

  it("3. plays the alert at the HOST's table when the host is asked", async () => {
    const t = await table(others(FIRST));
    const bob = others(FIRST)[0]!;
    await wait(AFTER_MS + 5);
    t.peers[bob]!.nudge();
    await settle();
    expect(t.hostNudged).toEqual([bob]);
    expect(nudgeNotes(t.host)).toEqual([`${bob} nudged ${FIRST}.`]);
    // The host's own screen draws no button on its own decision.
    expect(nudgeButton(t.session.nudgeView(FIRST), FIRST)).toBeNull();
    expect(t.session.nudgeView(bob)?.sent).toBe(true);
  });

  it("4. refuses a nudge too soon, a stale one, one at yourself and a spectator's", async () => {
    const t = await table(others(FIRST), 60_000);
    const bob = others(FIRST)[0]!;
    t.peers[bob]!.nudge();
    await settle();
    expect(t.hostNudged).toEqual([]);
    const late = await table(others(FIRST));
    await wait(AFTER_MS + 5);
    const seq = late.host.decision()!.seq;
    late.wires[bob]!.send({ type: "nudge", seq: seq - 1 });
    late.wires["spectator"]!.send({ type: "nudge", seq });
    late.peers["spectator"]!.nudge();
    late.session.nudge(seq, FIRST);
    await settle();
    expect(late.hostNudged).toEqual([]);
    expect(nudgeNotes(late.host)).toEqual([]);
    // The control: the same table plays a good one.
    late.wires[bob]!.send({ type: "nudge", seq });
    await settle();
    expect(late.hostNudged).toEqual([bob]);
  });

  it("5. can't reach a dropped seat, and says nobody is asked", async () => {
    const hostSeat = others(FIRST)[0]!;
    const t = await table(others(hostSeat));
    const carol = others(FIRST).find((s) => s !== hostSeat)!;
    t.wires[FIRST]!.close();
    await settle();
    await wait(AFTER_MS + 5);
    expect(lastSync(t, carol)?.asking).toBeUndefined();
    expect(t.peers[carol]!.nudgeView()).toBeNull();
    t.wires[carol]!.send({ type: "nudge", seq: t.host.decision()!.seq });
    await settle();
    expect(nudgeNotes(t.host)).toEqual([]);
  });

  it("6. starts again on the next decision", async () => {
    const t = await table(others(FIRST));
    const bob = others(FIRST)[0]!;
    await wait(AFTER_MS + 5);
    t.peers[bob]!.nudge();
    await settle();
    const before = t.host.decision()!;
    await t.host.choose(before.options[0]!.id);
    await settle();
    const after = t.host.decision();
    expect(after && after.seq !== before.seq).toBe(true);
    // The fixture: somebody other than Bob is asked next.
    expect(after!.seat).not.toBe(bob);
    expect(lastSync(t, bob)?.asking).toMatchObject({ seq: after!.seq, nudged: false });
    expect(t.peers[bob]!.nudgeView()?.sent).toBe(false);
    // …and Bob may nudge this one too.
    await wait(AFTER_MS + 5);
    t.peers[bob]!.nudge();
    await settle();
    expect(nudgeNotes(t.host)).toEqual([
      `${bob} nudged ${FIRST}.`,
      `${bob} nudged ${after!.seat}.`,
    ]);
  });
});
