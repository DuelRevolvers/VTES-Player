/**
 * Undo asks the table (docs/meialua-ideas-design.md §2.1).
 *
 * In a shared game the host's rewind buttons become requests: every seated
 * peer is asked, one refusal cancels, every peer accepting rewinds at once,
 * and silence accepts when the countdown ends. Played on the four-seat
 * table `wire.test.ts` uses — Alice at the host's screen, three seats
 * remote, a spectator watching — with every answer going over the wire.
 */

import { describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HostSession } from "../../src/net/host.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import {
  answerRewind,
  openRewind,
  rewindBanner,
  rewindVerdict,
} from "../../src/ui/rewindask.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const decks: DeckDef[] = [...config.decks, { ...config.decks[1]!, seat: "Dave" }];
const SEATS = decks.map((d) => d.seat);
const REMOTE = SEATS.slice(1);
/** The countdown in the tests that wait for it. A replay of the game takes
 *  tens of milliseconds, so it has to outlast a few of them. */
const ASK_MS = 1_500;
/** The countdown in the tests that never reach it. */
const LONG_MS = 60_000;

/** Long enough for every message, answer and sync to land: a macrotask
 *  runs only after the whole microtask queue has drained. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};
/** Wait out the countdown, then for the rewind itself: it replays the game,
 *  and a fixed pause after the timer was too short on a busy machine. */
const rewound = (t: Table, commands: number): Promise<void> =>
  vi.waitFor(() => expect(commandsOf(t)).toBe(commands), { timeout: ASK_MS + 2_500, interval: 50 });

interface Table {
  host: LocalTransport;
  session: HostSession;
  peers: Record<string, PeerTransport>;
  /** Each remote seat's end of its channel, to drop it without a goodbye. */
  wires: Record<string, PeerChannel>;
  /** Every message each remote seat and the spectator was sent. */
  inbox: Record<string, HostMessage[]>;
}

async function table(opts: { omniscient?: boolean; askMs?: number } = {}): Promise<Table> {
  const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
  const host = new LocalTransport({ setup, omniscient: opts.omniscient ?? false });
  const session = new HostSession(host, [], { rewindAskMs: opts.askMs ?? LONG_MS });
  const peers: Record<string, PeerTransport> = {};
  const wires: Record<string, PeerChannel> = {};
  const inbox: Record<string, HostMessage[]> = {};
  for (const key of [...REMOTE, "spectator"]) {
    const { host: h, peer: p } = loopback();
    session.accept(h);
    inbox[key] = [];
    p.onMessage((m) => inbox[key]!.push(m));
    wires[key] = p;
    peers[key] =
      key === "spectator" ? new PeerTransport(p, null, "Nosy") : new PeerTransport(p, key, key);
  }
  await settle();
  return { host, session, peers, wires, inbox };
}

function picker(seed: number): (n: number) => number {
  let x = seed;
  return (n) => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x % n;
  };
}

/**
 * Play until Alice has just moved, so an undo goes back to HER decision:
 * nobody is a bot and nothing auto-passes, so the rewind lands exactly
 * there. Returns the event and command counts before her move.
 */
async function aliceJustMoved(t: Table): Promise<{ before: number; commands: number }> {
  const pick = picker(11);
  for (let i = 0; i < 600; i++) {
    const dp = t.host.decision();
    if (!dp) break;
    if (dp.seat === "Alice" && i > 12) {
      const before = t.host.view().eventLog.length;
      const commands = t.host.history.snapshot().commands.length;
      await t.host.choose(dp.options[pick(dp.options.length)]!.id);
      await settle();
      return { before, commands };
    }
    if (dp.seat === "Alice") await t.host.choose(dp.options[pick(dp.options.length)]!.id);
    else {
      const mine = t.peers[dp.seat]!.decision()!;
      await t.peers[dp.seat]!.choose(mine.options[pick(mine.options.length)]!.id);
    }
    await settle();
  }
  throw new Error("Alice was never asked anything");
}

const commandsOf = (t: Table): number => t.host.history.snapshot().commands.length;
const notesOf = (n: Array<{ text: string }> | undefined): string[] => (n ?? []).map((x) => x.text);

describe("undo asks the table", () => {
  it("1. rewinds to toEvent when every peer accepts, and every log holds the note", async () => {
    const t = await table();
    const { before, commands } = await aliceJustMoved(t);
    expect(commandsOf(t)).toBe(commands + 1);
    await t.session.askRewind("undo");
    await settle();

    // Nothing has moved yet: the host asked, it did not rewind.
    expect(commandsOf(t)).toBe(commands + 1);
    for (const seat of REMOTE) {
      expect(t.peers[seat]!.rewindView()).toMatchObject({
        kind: "undo",
        toEvent: before,
        role: "seated",
        mine: null,
      });
      // THE SAME LINES ARE MARKED ON EVERY SCREEN: each peer's log is as
      // long as the host's, so the event count means the same thing there.
      const peerBanner = rewindBanner(
        t.peers[seat]!.rewindView()!,
        Date.now(),
        t.peers[seat]!.view().eventLog.length,
      );
      expect(peerBanner.undoing).toBe(t.host.view().eventLog.length - before);
      expect(peerBanner.undoing).toBeGreaterThan(0);
      expect(peerBanner.canAnswer).toBe(true);
    }
    // A spectator sees it, without the buttons.
    const spect = t.peers["spectator"]!.rewindView()!;
    expect(spect.role).toBe("spectator");
    expect(rewindBanner(spect, Date.now(), 0).canAnswer).toBe(false);
    // The ask carries a count and a kind: no text that could leak.
    const ask = t.inbox[REMOTE[0]!]!.find((m) => m.type === "rewindAsk")!;
    expect(Object.keys(ask).sort()).toEqual(["expiresInMs", "id", "kind", "toEvent", "type"]);

    for (const seat of REMOTE) t.peers[seat]!.answerRewind(true);
    await settle();

    expect(commandsOf(t)).toBe(commands);
    expect(t.host.view().eventLog.length).toBe(before);
    const note = /Everyone agreed, so the host's request to undo the last move went through/;
    expect(notesOf(t.host.notices()).some((n) => note.test(n))).toBe(true);
    for (const key of [...REMOTE, "spectator"]) {
      expect(t.peers[key]!.rewindView()).toBeNull();
      expect(t.peers[key]!.view().eventLog.length).toBe(before);
      expect(notesOf(t.peers[key]!.notices()).some((n) => note.test(n))).toBe(true);
    }
    expect(t.session.rewindView()).toBeNull();
  });

  it("2. leaves the state and the command log as they were after one refusal", async () => {
    const t = await table();
    const { commands } = await aliceJustMoved(t);
    const events = t.host.view().eventLog.length;
    const log = JSON.stringify(t.host.history.snapshot().commands);
    await t.session.askRewind("undo");
    await settle();
    t.peers[REMOTE[0]!]!.answerRewind(true);
    t.peers[REMOTE[1]!]!.answerRewind(false);
    await settle();

    expect(commandsOf(t)).toBe(commands + 1);
    expect(JSON.stringify(t.host.history.snapshot().commands)).toBe(log);
    expect(t.host.view().eventLog.length).toBe(events);
    const note = `${REMOTE[1]} refused: the host's request to undo the last move is cancelled.`;
    expect(notesOf(t.host.notices())).toContain(note);
    for (const key of [...REMOTE, "spectator"]) {
      expect(t.peers[key]!.rewindView()).toBeNull();
      expect(notesOf(t.peers[key]!.notices())).toContain(note);
    }
    // The third seat never answered, and its late accept changes nothing.
    t.peers[REMOTE[2]!]!.answerRewind(true);
    await settle();
    expect(commandsOf(t)).toBe(commands + 1);
  });

  it("3. rewinds when the request expires with no refusal, as if everyone accepted", async () => {
    const t = await table({ askMs: ASK_MS });
    const { before, commands } = await aliceJustMoved(t);
    await t.session.askRewind("undo");
    await settle();
    t.peers[REMOTE[0]!]!.answerRewind(true);
    await settle();
    // One accept is not everyone: still waiting.
    expect(commandsOf(t)).toBe(commands + 1);
    expect(t.session.rewindView()).toMatchObject({ role: "host", waiting: 2, asked: 3 });

    await rewound(t, commands);
    await settle();
    expect(commandsOf(t)).toBe(commands);
    expect(t.host.view().eventLog.length).toBe(before);
    expect(notesOf(t.host.notices()).some((n) => n.startsWith("Nobody refused in time"))).toBe(true);
  });

  it("4. does not let a peer that drops during the ask stop the rewind at the countdown", async () => {
    const t = await table({ askMs: ASK_MS });
    const { before, commands } = await aliceJustMoved(t);
    await t.session.askRewind("undo");
    await settle();
    // Bob's connection drops — no goodbye — and the other two accept.
    const [bob, ...rest] = REMOTE;
    t.wires[bob!]!.close();
    for (const seat of rest) t.peers[seat]!.answerRewind(true);
    await settle();
    // Bob was asked and is silent, so it waits for the countdown.
    expect(t.session.rewindView()?.waiting).toBe(1);

    await rewound(t, commands);
    await settle();
    expect(commandsOf(t)).toBe(commands);
    expect(t.host.view().eventLog.length).toBe(before);
  });

  it("5. rewinds at once, with no ask, in a game with no peers", async () => {
    const setup: GameSetup = { decks, seed: config.seed, maxTurns: 40 };
    const host = new LocalTransport({ setup });
    const session = new HostSession(host, [], { rewindAskMs: ASK_MS });
    const pick = picker(3);
    for (let i = 0; i < 20; i++) {
      const dp = host.decision();
      if (!dp) break;
      await host.choose(dp.options[pick(dp.options.length)]!.id);
    }
    const commands = host.history.snapshot().commands.length;
    expect(session.shared).toBe(false);
    await session.askRewind("undo");
    expect(session.rewindView()).toBeNull();
    expect(host.history.snapshot().commands.length).toBeLessThan(commands);
  });

  it("6. turns Show all hidden cards off when a peer sits down, and says so in every log", async () => {
    const t = await table({ omniscient: true });
    expect(t.session.shared).toBe(true);
    expect(t.host.isOmniscient).toBe(false);
    const note = "Show all hidden cards is off: another player is seated at this table.";
    // Once, however many peers sat down.
    expect(notesOf(t.host.notices()).filter((n) => n === note)).toHaveLength(1);
    for (const key of [...REMOTE, "spectator"]) {
      expect(notesOf(t.peers[key]!.notices())).toContain(note);
    }
  });
});

describe("the table while a peer is seated", () => {
  const screen = (over: Partial<RenderInput>): string => {
    const t = new LocalTransport({ setup: { decks, seed: config.seed, maxTurns: 40 } });
    return render({
      cardTextPx: 15, seatFaces: {}, localSeat: null, ashOpen: null,
      canLeave: false, canChat: false, canModerate: true, moderation: null,
      chatColor: "#c9a227", chatSettingsOpen: false, emojiOpen: false, emojiCategory: "vtes",
      state: t.view(), dp: t.decision(), eventFilter: "", canUndo: true, canRewind: true,
      omniscient: false, selectedCard: null, handOrder: [], settingsOpen: true,
      helpOpen: false, helpOpenSections: [], helpQuery: "", autoPass: {},
      aiSeats: {}, thinking: false, waitingFor: null, notices: [], finished: null, aiDelayMs: 0,
      ...over,
    });
  };

  it("7. hides Load and the Show all hidden cards switch, and says why", () => {
    const alone = screen({});
    expect(alone).toContain(`id="load"`);
    expect(alone).toContain(`id="omni"`);
    const shared = screen({ shared: true });
    expect(shared).not.toContain(`id="load"`);
    expect(shared).not.toContain(`id="omni"`);
    expect(shared).toContain(`id="omni-off"`);
    // Undo stays, and says it asks.
    expect(shared).toContain(`id="undo"`);
    expect(shared).toContain("asks the other players first");
  });

  it("8. draws the banner, marks the lines it undoes, and disables the rewind buttons", () => {
    const view = {
      kind: "undo" as const,
      toEvent: 0,
      expiresAt: Date.now() + 20_000,
      role: "seated" as const,
      mine: null,
    };
    const html = screen({ shared: true, rewind: rewindBanner(view, Date.now(), 5) });
    expect(html).toContain(`id="rewindask"`);
    expect(html).toContain(`id="rewind-accept"`);
    expect(html).toContain(`id="rewind-refuse"`);
    expect(html).toMatch(/<button id="undo" disabled/);
    expect(html).toMatch(/<button id="restart" disabled/);
    // Marked only when the log has lines after `toEvent`.
    const state = new LocalTransport({ setup: { decks, seed: config.seed, maxTurns: 40 } }).view();
    expect(state.eventLog.length).toBeGreaterThan(0);
    expect(screen({ state, rewind: rewindBanner(view, Date.now(), state.eventLog.length) }))
      .toContain(`class="undoing"`);
    expect(screen({ state, rewind: null })).not.toContain(`class="undoing"`);
  });
});

describe("one request, counted", () => {
  const asked = ["Bob", "Carol"];

  it("9. one refusal cancels, every accept rewinds, silence accepts at the deadline", () => {
    const req = openRewind(1, "undo", 10, asked, 1000, 500);
    expect(rewindVerdict(req, 1000)).toBe("pending");
    expect(rewindVerdict(answerRewind(req, "Bob", false), 1000)).toBe("refused");
    const both = answerRewind(answerRewind(req, "Bob", true), "Carol", true);
    expect(rewindVerdict(both, 1000)).toBe("done");
    expect(rewindVerdict(answerRewind(req, "Bob", true), 1499)).toBe("pending");
    expect(rewindVerdict(answerRewind(req, "Bob", true), 1500)).toBe("expired");
    // A refusal still wins after the deadline.
    expect(rewindVerdict(answerRewind(req, "Carol", false), 9999)).toBe("refused");
  });

  it("10. counts only asked seats, and a first answer stands", () => {
    const req = openRewind(1, "restart", 0, asked, 0, 500);
    expect(answerRewind(req, "Dave", false)).toBe(req);
    const accepted = answerRewind(req, "Bob", true);
    expect(answerRewind(accepted, "Bob", false).answers).toEqual({ Bob: true });
  });
});
