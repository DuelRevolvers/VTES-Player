/**
 * Tournament rules over the wire (docs/meialua-ideas-design.md §9.4):
 * the host's time limit, which pauses while a seat is dropped and calls
 * time through the table command, and draw by agreement, where silence
 * refuses and a table with a bot still in has no draw.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import { botAgentFor } from "../../src/ui/botagent.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
const REMOTE = SEATS.slice(1);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const notes = (host: LocalTransport): string[] => host.notices().map((n) => n.text);
const types = (host: LocalTransport): string[] => host.view().eventLog.map((e) => e.type);

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  wires: Record<string, PeerChannel>;
}

async function table(
  tournament: GameSetup["tournament"],
  opts: { drawAskMs?: number; dropWaitMs?: number } = {},
): Promise<Table> {
  const setup: GameSetup = {
    decks,
    seed: config.seed,
    maxTurns: 40,
    ...(tournament ? { tournament } : {}),
  };
  const host = new LocalTransport({ setup });
  const session = new HostSession(host, REMOTE, {
    drawAskMs: opts.drawAskMs ?? 5_000,
    dropWaitMs: opts.dropWaitMs ?? 5_000,
  });
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  for (const key of REMOTE) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    wires[key] = p;
    peers[key] = new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers, wires };
}

function done(t: Table): void {
  t.session.close();
  t.host.close();
}

describe("draw by agreement (VEKN 3.6)", () => {
  it("ends the game when every seat still in accepts, over the wire", async () => {
    const t = await table({ timeLimitMs: null });
    expect(t.peers["Bob"]!.canOfferDraw()).toBe(true);
    t.session.offerDraw("Alice");
    await settle();
    for (const seat of REMOTE) {
      const view = t.peers[seat]!.drawView();
      expect(view?.canAnswer).toBe(true);
      expect(view?.from).toBe("Alice");
    }
    // The offerer is not asked, and may not offer twice.
    expect(t.session.drawView("Alice")?.canAnswer).toBe(false);
    expect(t.peers["Bob"]!.canOfferDraw()).toBe(false);

    for (const seat of REMOTE) t.peers[seat]!.answerDraw(true);
    await settle();
    expect(types(t.host)).toContain("DrawAgreed");
    expect(t.host.decision()).toBeNull();
    expect(t.host.view().seats.map((s) => s.victoryPoints)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(notes(t.host).some((n) => n.startsWith("Everyone agreed"))).toBe(true);
    done(t);
  });

  it("is cancelled by one refusal, and the game goes on", async () => {
    const t = await table({ timeLimitMs: null });
    t.peers["Carol"]!.offerDraw();
    await settle();
    expect(t.session.drawView("Alice")?.from).toBe("Carol");
    t.session.answerDraw("Alice", true);
    t.peers["Bob"]!.answerDraw(false);
    await settle();
    expect(types(t.host)).not.toContain("DrawAgreed");
    expect(t.host.decision()).not.toBeNull();
    expect(t.peers["Dave"]!.drawView()).toBeNull();
    expect(notes(t.host).some((n) => n.startsWith("Bob refused Carol's offer"))).toBe(true);
    done(t);
  });

  it("is refused by silence: a draw needs everyone's agreement", async () => {
    const t = await table({ timeLimitMs: null }, { drawAskMs: 60 });
    t.session.offerDraw("Alice");
    t.peers["Bob"]!.answerDraw(true);
    t.peers["Carol"]!.answerDraw(true);
    await wait(120);
    await settle();
    expect(types(t.host)).not.toContain("DrawAgreed");
    expect(notes(t.host).some((n) => n.includes("lapsed"))).toBe(true);
    done(t);
  });

  it("can't be offered with a bot still in, which never agrees (VEKN 4.8)", async () => {
    const t = await table({ timeLimitMs: null });
    t.host.setAgent("Dave", botAgentFor("Dave"));
    await settle();
    expect(t.session.drawAsksFor("Alice")).toBeNull();
    expect(t.peers["Bob"]!.canOfferDraw()).toBe(false);
    t.session.offerDraw("Alice");
    t.peers["Bob"]!.offerDraw();
    await settle();
    expect(t.session.drawView("Alice")).toBeNull();
    done(t);
  });

  it("can't be offered without tournament rules", async () => {
    const t = await table(undefined);
    expect(t.session.drawAsksFor("Alice")).toBeNull();
    expect(t.peers["Bob"]!.canOfferDraw()).toBe(false);
    t.peers["Bob"]!.offerDraw();
    await settle();
    expect(t.session.drawView("Alice")).toBeNull();
    done(t);
  });

  it("is called off when a player drops", async () => {
    const t = await table({ timeLimitMs: null });
    t.session.offerDraw("Alice");
    t.wires["Bob"]!.close();
    await settle();
    expect(t.session.drawView("Alice")).toBeNull();
    expect(types(t.host)).not.toContain("DrawAgreed");
    done(t);
  });
});

describe("the time limit (VEKN 3.1.1, §9.4.4)", () => {
  it("is told to every table, and calls time when it runs out", async () => {
    // A real clock: long enough that seating the table on a busy machine
    // (the full suite) can't use it all up before the first look.
    const t = await table({ timeLimitMs: 1500 });
    const left = t.peers["Bob"]!.timeLeft();
    expect(left?.running).toBe(true);
    expect(left!.ms).toBeGreaterThan(0);
    expect(left!.ms).toBeLessThanOrEqual(1500);
    await wait(1600);
    await settle();
    expect(types(t.host)).toContain("TimeCalled");
    expect(t.host.timeLeft()).toEqual({ ms: 0, running: false });
    expect(t.peers["Bob"]!.timeLeft()?.ms).toBe(0);
    // Once: the command log holds one time call.
    expect(t.host.view().commandLog.filter((c) => c.option === "table:timeUp")).toHaveLength(1);
    done(t);
  });

  it("pauses while a seat is dropped, and runs again when it's back", async () => {
    const t = await table({ timeLimitMs: 60_000 });
    t.wires["Bob"]!.close();
    await settle();
    expect(t.host.timeLeft()?.running).toBe(false);
    expect(t.peers["Carol"]!.timeLeft()?.running).toBe(false);
    const frozen = t.host.timeLeft()!.ms;
    await wait(40);
    expect(t.host.timeLeft()!.ms).toBe(frozen);

    const { host: h, peer: p } = loopback();
    t.session.accept(h);
    new PeerTransport(p, "Bob", "Bob");
    await settle();
    expect(t.host.timeLeft()?.running).toBe(true);
    done(t);
  });

  it("is absent without a limit, even with tournament scoring", async () => {
    const t = await table({ timeLimitMs: null });
    expect(t.host.timeLeft()).toBeNull();
    expect(t.peers["Bob"]!.timeLeft()).toBeNull();
    done(t);
  });
});

describe("concession (VEKN 3.5, §9.4.9)", () => {
  it("asks everyone else still in but the remaining player, and ends the game on agreement", async () => {
    const t = await table({ timeLimitMs: null });
    expect(t.peers["Bob"]!.concedeTargets()).toEqual(["Alice", "Carol", "Dave"]);
    t.session.offerConcession("Alice", "Bob");
    await settle();
    // The remaining player sees the offer but isn't asked.
    expect(t.peers["Bob"]!.drawView()).toMatchObject({ winner: "Bob", from: "Alice", canAnswer: false });
    expect(t.peers["Carol"]!.drawView()?.canAnswer).toBe(true);
    expect(t.peers["Dave"]!.drawView()?.canAnswer).toBe(true);
    // One offer at a time: no draw, no second concession.
    expect(t.peers["Carol"]!.canOfferDraw()).toBe(false);
    expect(t.peers["Carol"]!.concedeTargets()).toEqual([]);
    t.peers["Carol"]!.answerDraw(true);
    t.peers["Dave"]!.answerDraw(true);
    await settle();
    expect(types(t.host)).toContain("ConcessionAgreed");
    expect(types(t.host)).not.toContain("DrawAgreed");
    expect(t.host.decision()).toBeNull();
    expect(t.host.view().seats.map((s) => s.victoryPoints)).toEqual([0, 4, 0, 0]);
    done(t);
  });

  it("is cancelled by one refusal, and lapses in silence", async () => {
    // Long enough that a busy computer can't let the first offer lapse
    // before Alice refuses it.
    const t = await table({ timeLimitMs: null }, { drawAskMs: 1_000 });
    t.peers["Bob"]!.concede("Dave");
    await settle();
    expect(t.session.drawView("Alice")?.winner).toBe("Dave");
    t.session.answerDraw("Alice", false);
    await settle();
    expect(notes(t.host).some((n) => n.startsWith("Alice refused Bob's offer to concede to Dave"))).toBe(true);
    t.session.offerConcession("Alice", "Bob");
    t.peers["Carol"]!.answerDraw(true);
    await wait(1_100);
    await settle();
    expect(notes(t.host).some((n) => n.includes("offer to concede to Bob lapsed"))).toBe(true);
    expect(types(t.host)).not.toContain("ConcessionAgreed");
    expect(t.host.decision()).not.toBeNull();
    done(t);
  });

  it("can be made to a bot, but never by asking a bot to concede (VEKN 4.8)", async () => {
    const t = await table({ timeLimitMs: null });
    t.host.setAgent("Dave", botAgentFor("Dave"));
    await settle();
    // Dave still in as a bot: only Dave can be the remaining player.
    expect(t.session.concedeTargetsFor("Alice")).toEqual(["Dave"]);
    expect(t.peers["Bob"]!.concedeTargets()).toEqual(["Dave"]);
    t.peers["Bob"]!.concede("Carol");
    await settle();
    expect(t.session.drawView("Alice")).toBeNull();
    done(t);
  });

  it("can't be offered without tournament rules, or sent by a peer as a choice", async () => {
    const t = await table(undefined);
    expect(t.session.concedeTargetsFor("Alice")).toEqual([]);
    expect(t.peers["Bob"]!.concedeTargets()).toEqual([]);
    t.session.offerConcession("Alice", "Bob");
    await settle();
    expect(t.session.drawView("Alice")).toBeNull();
    const t2 = await table({ timeLimitMs: null });
    await t2.peers["Bob"]!.choose("table:concede:Bob").catch(() => {});
    await settle();
    expect(types(t2.host)).not.toContain("ConcessionAgreed");
    done(t);
    done(t2);
  });
});
