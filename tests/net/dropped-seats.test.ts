/**
 * Dropped seats (docs/meialua-ideas-design.md §6.1).
 *
 * A seated peer whose connection closes WITHOUT Leave is waited for on a
 * clock every table shows; coming back stops it. When it runs out, every
 * connected player votes Give the seat to a bot or Wait longer: most votes
 * win, the host breaks a tie, and waiting starts the clock again. A bot
 * takes the seat by Leave's path, and a returning player gets it back.
 * Every vote goes over the wire.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import {
  castDropVote,
  dropBanner,
  dropVerdict,
  dropVoter,
  dropWaitOf,
  DROP_WAIT_MS,
  HOST_VOTER,
  openDropVote,
} from "../../src/ui/dropseat.ts";
import { dropBannerMarkup } from "../../src/ui/render.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
/** The clock in these tests. Long enough that a check made just after the
 *  clock restarts can't race it: a broadcast to four tables builds the
 *  decision for each, and 30 ms was not always enough. */
const WAIT_MS = 150;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const notes = (host: LocalTransport): string[] => host.notices().map((n) => n.text);

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  wires: Record<string, PeerChannel>;
}

/** Alice at the host's screen; `remote` seats over the wire, and a
 *  spectator watching. */
async function table(remote: string[] = SEATS.slice(1)): Promise<Table> {
  const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
  const host = new LocalTransport({ setup });
  const session = new HostSession(host, remote, { dropWaitMs: WAIT_MS });
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  for (const key of [...remote, "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers, wires };
}

/** Bob comes back on a new connection. */
async function rejoin(t: Table, seat: string): Promise<PeerTransport> {
  const { host: h, peer: p } = loopback();
  t.session.accept(h);
  const again = new PeerTransport(p, seat, seat);
  await settle();
  return again;
}

describe("the vote's counting rules", () => {
  it("decides on more than half, and only then", () => {
    let v = openDropVote(1, [HOST_VOTER, "Carol", "Dave"]);
    v = castDropVote(v, "Carol", true);
    expect(dropVerdict(v)).toBe("pending");
    expect(dropVerdict(castDropVote(v, "Dave", true))).toBe("bot");
    expect(dropVerdict(castDropVote(v, HOST_VOTER, false))).toBe("pending");
    expect(dropVerdict(castDropVote(castDropVote(v, "Dave", false), HOST_VOTER, false))).toBe("wait");
  });

  it("lets the host break a tie, and only once everybody is in", () => {
    let v = openDropVote(1, [HOST_VOTER, "Carol"]);
    v = castDropVote(v, "Carol", true);
    expect(dropVerdict(v)).toBe("pending");
    expect(dropVerdict(castDropVote(v, HOST_VOTER, false))).toBe("wait");
    const w = castDropVote(openDropVote(2, [HOST_VOTER, "Carol"]), "Carol", false);
    expect(dropVerdict(castDropVote(w, HOST_VOTER, true))).toBe("bot");
  });

  it("keeps the first vote, ignores a non-voter, and counts a departed voter out", () => {
    let v = openDropVote(1, [HOST_VOTER, "Carol", "Dave"]);
    v = castDropVote(v, "Carol", true);
    expect(castDropVote(v, "Carol", false).votes["Carol"]).toBe(true);
    expect(castDropVote(v, "Eve", true)).toBe(v);
    v = dropVoter(castDropVote(v, "Dave", false), "Dave");
    expect(v.voters).toEqual([HOST_VOTER, "Carol"]);
    expect(v.votes).toEqual({ Carol: true });
  });

  it("only takes a wait the lobby offers", () => {
    expect(dropWaitOf(300_000)).toBe(300_000);
    expect(dropWaitOf(7)).toBe(DROP_WAIT_MS);
    expect(dropWaitOf("120000")).toBe(DROP_WAIT_MS);
    expect(DROP_WAIT_MS).toBe(120_000);
  });
});

describe("a dropped seat", () => {
  it("1. starts a clock every table shows, with no bot", async () => {
    const t = await table();
    t.wires["Bob"]!.close();
    await settle();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    const [mine] = t.session.dropViews();
    expect(mine).toMatchObject({ seat: "Bob", voteId: null, canVote: false });
    expect(mine!.endsAt).not.toBeNull();
    for (const key of ["Carol", "Dave", "spectator"]) {
      const [theirs] = t.peers[key]!.dropViews();
      expect(theirs).toMatchObject({ seat: "Bob", name: "Bob", voteId: null });
      expect(theirs!.endsAt).not.toBeNull();
    }
    expect(notes(t.host).some((n) => n.startsWith("Bob lost connection."))).toBe(true);
  });

  it("2. stops the clock when the player comes back, and asks nobody", async () => {
    const t = await table();
    t.wires["Bob"]!.close();
    await settle();
    const bob = await rejoin(t, "Bob");
    expect(bob.connected).toBe(true);
    expect(t.session.dropViews()).toEqual([]);
    expect(t.peers["Carol"]!.dropViews()).toEqual([]);
    expect(notes(t.host)).toContain("Bob is back.");
    // The old clock is gone: no vote opens when it would have run out.
    await wait(WAIT_MS * 2);
    await settle();
    expect(t.session.dropViews()).toEqual([]);
    expect(t.host.botNames()["Bob"]).toBeUndefined();
  });

  it("3. opens a vote when the clock runs out, and seats a bot on a majority", async () => {
    const t = await table();
    t.wires["Bob"]!.close();
    await wait(WAIT_MS * 2);
    await settle();
    const [view] = t.peers["Carol"]!.dropViews();
    expect(view!.voteId).not.toBeNull();
    expect(view!.canVote).toBe(true);
    // The spectator watches the vote.
    expect(t.peers["spectator"]!.dropViews()[0]!.canVote).toBe(false);

    t.peers["Carol"]!.voteDrop("Bob", true);
    await settle();
    // One of three: not yet.
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.peers["Carol"]!.dropViews()[0]!.mine).toBe(true);
    t.peers["Dave"]!.voteDrop("Bob", true);
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");
    expect(t.session.dropViews()).toEqual([]);
    expect(t.peers["Carol"]!.dropViews()).toEqual([]);
    expect(
      notes(t.host).some((n) => n.includes("table voted for a bot") && n.includes("Bob Bot")),
    ).toBe(true);
  });

  it("4. starts the clock again when the table votes to wait", async () => {
    const t = await table();
    t.wires["Bob"]!.close();
    await wait(WAIT_MS * 2);
    await settle();
    t.session.voteDrop("Bob", false);
    t.peers["Carol"]!.voteDrop("Bob", false);
    await settle();
    const [view] = t.session.dropViews();
    expect(view).toMatchObject({ seat: "Bob", voteId: null });
    expect(view!.endsAt).not.toBeNull();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(notes(t.host).some((n) => n.startsWith("The table voted to wait"))).toBe(true);
    // And the next run-out asks again, with a new vote.
    await wait(WAIT_MS * 2);
    await settle();
    expect(t.session.dropViews()[0]!.voteId).not.toBeNull();
  });

  it("5. lets the host break a tie", async () => {
    const t = await table(["Bob", "Carol"]);
    t.wires["Bob"]!.close();
    await wait(WAIT_MS * 2);
    await settle();
    t.peers["Carol"]!.voteDrop("Bob", true);
    await settle();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    t.session.voteDrop("Bob", false);
    await settle();
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(t.session.dropViews()[0]!.voteId).toBeNull();
  });

  it("6. counts a voter whose own connection drops out of the vote", async () => {
    const t = await table();
    t.wires["Bob"]!.close();
    await wait(WAIT_MS * 2);
    await settle();
    t.session.voteDrop("Bob", true);
    t.wires["Dave"]!.close();
    await settle();
    // Host and Carol are left: one for a bot is a tie-in-waiting, not yet.
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    t.peers["Carol"]!.voteDrop("Bob", true);
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");
    // Dave's own seat is now on its clock.
    expect(t.session.dropViews().map((d) => d.seat)).toEqual(["Dave"]);
  });

  it("7. gives the seat back to a player who returns after a bot took it", async () => {
    const t = await table(["Bob", "Carol"]);
    t.wires["Bob"]!.close();
    await wait(WAIT_MS * 2);
    await settle();
    t.session.voteDrop("Bob", true);
    t.peers["Carol"]!.voteDrop("Bob", true);
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");
    const bob = await rejoin(t, "Bob");
    expect(bob.connected).toBe(true);
    expect(t.host.botNames()["Bob"]).toBeUndefined();
    expect(notes(t.host).some((n) => n.startsWith("Bob is back — Bob is theirs again"))).toBe(true);
  });

  it("8. still hands the seat over at once when the player clicks Leave", async () => {
    const t = await table();
    t.peers["Bob"]!.close();
    await settle();
    expect(t.host.botNames()["Bob"]).toBe("Bob Bot");
    expect(t.session.dropViews()).toEqual([]);
  });
});

describe("the banner", () => {
  const view = {
    seat: "Bob",
    name: "Bob",
    endsAt: null,
    voteId: 4,
    mine: null,
    canVote: true,
  };

  it("draws the clock while the table waits, with no buttons", () => {
    const html = dropBannerMarkup([dropBanner({ ...view, voteId: null, endsAt: Date.now() + 90_000 })]);
    expect(html).toContain("Bob lost connection.");
    expect(html).toContain("dropclock");
    expect(html).not.toContain("dropvote");
  });

  it("draws the two buttons for a voter who hasn't voted, and not after", () => {
    const open = dropBannerMarkup([dropBanner(view)]);
    expect(open).toContain("Give the seat to a bot");
    expect(open).toContain("Wait longer");
    const done = dropBannerMarkup([dropBanner({ ...view, mine: true })]);
    expect(done).not.toContain("dropvote");
    expect(done).toContain("You voted to give the seat to a bot.");
    const watching = dropBannerMarkup([dropBanner({ ...view, canVote: false })]);
    expect(watching).not.toContain("dropvote");
  });
});
