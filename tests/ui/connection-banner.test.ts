/**
 * The connection banner (docs/meialua-ideas-design.md §6.2).
 *
 * Three states about a lost connection (lost, rejoining, failed), plus
 * "Connecting to the host…" for an answer that has gone unanswered. The
 * words and the button are decided by pure functions, so these tests read
 * them straight; the timing runs on a real `PeerTransport` against a real
 * host, with the clock under the test's control.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { LobbyHost, LobbyPeer } from "../../src/net/lobby.ts";
import { PeerTransport } from "../../src/net/peer.ts";
import type { HostMessage, PeerChannel } from "../../src/net/protocol.ts";
import { loopback } from "../../src/net/protocol.ts";
import {
  CONNECT_AFTER_MS,
  connectionBanner,
  gameOver,
  LOST_HEADLINE,
  sentence,
  type ConnectionInput,
} from "../../src/ui/connection.ts";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import { defaultTable } from "../../src/ui/newgame.ts";
import { connectionBannerMarkup } from "../../src/ui/render.ts";

afterEach(() => {
  vi.useRealTimers();
});

/** A banner input with everything quiet; each test changes what it is about. */
const quiet = (over: Partial<ConnectionInput> = {}): ConnectionInput => ({
  lost: false,
  rejoin: null,
  awaitingSince: null,
  now: 1_000_000,
  over: false,
  ...over,
});

const canRejoin = { trying: false, error: null };

describe("the banner's three states for a lost connection", () => {
  it("says the connection was lost, and offers Rejoin", () => {
    const banner = connectionBanner(quiet({ lost: true, rejoin: canRejoin }));
    expect(banner).toEqual({
      kind: "lost",
      text: "Connection to the host was lost.",
      status: "Rejoin to carry on.",
      button: "enabled",
    });
    expect(LOST_HEADLINE).toBe("Connection to the host was lost.");
  });

  it("says Rejoining… with the button disabled while an attempt runs", () => {
    const banner = connectionBanner(quiet({ lost: true, rejoin: { trying: true, error: null } }));
    expect(banner).toEqual({ kind: "rejoining", text: "Rejoining…", status: "", button: "disabled" });
  });

  it("gives the reason after a failed attempt, with Rejoin enabled again", () => {
    const banner = connectionBanner(
      quiet({ lost: true, rejoin: { trying: false, error: "The host did not answer in time. Try again." } }),
    );
    expect(banner).toEqual({
      kind: "failed",
      text: "Connection to the host was lost.",
      status: "The host did not answer in time. Try again.",
      button: "enabled",
    });
  });

  it("draws no Rejoin where the table has no way to rejoin", () => {
    const banner = connectionBanner(quiet({ lost: true, rejoin: null }));
    expect(banner?.kind).toBe("lost");
    expect(banner?.button).toBe("none");
    expect(banner?.status).toBe("");
  });

  it("is a different banner in each state, so a change is always a repaint", () => {
    const kinds = [
      connectionBanner(quiet({ lost: true, rejoin: canRejoin })),
      connectionBanner(quiet({ lost: true, rejoin: { trying: true, error: null } })),
      connectionBanner(quiet({ lost: true, rejoin: { trying: false, error: "No." } })),
    ].map((b) => b?.kind);
    expect(new Set(kinds).size).toBe(3);
  });

  it("goes away when the connection is back", () => {
    expect(connectionBanner(quiet({ lost: false, rejoin: canRejoin }))).toBeNull();
    // Even with a failure left over from an earlier attempt.
    expect(connectionBanner(quiet({ lost: false, rejoin: { trying: false, error: "Old." } }))).toBeNull();
  });
});

describe("no banner at game over", () => {
  it("shows none for any state once the game has ended", () => {
    const inputs: Array<Partial<ConnectionInput>> = [
      { lost: true, rejoin: canRejoin },
      { lost: true, rejoin: { trying: true, error: null } },
      { lost: true, rejoin: { trying: false, error: "No." } },
      { awaitingSince: 0, now: 99_999 },
    ];
    for (const input of inputs) {
      expect(connectionBanner(quiet({ ...input, over: true }))).toBeNull();
      // The same input with the game still on does show one, so the null
      // above is about the game ending and not about the input.
      expect(connectionBanner(quiet({ ...input, over: false }))).not.toBeNull();
    }
  });

  it("reads the end of the game off the event log", () => {
    expect(gameOver({ eventLog: [] })).toBe(false);
    expect(gameOver({ eventLog: [{ type: "TurnStarted" }, { type: "PoolChanged" }] })).toBe(false);
    expect(gameOver({ eventLog: [{ type: "TurnStarted" }, { type: "GameEnded" }] })).toBe(true);
    // It need not be the last event: anything can follow it.
    expect(gameOver({ eventLog: [{ type: "GameEnded" }, { type: "ChatSaid" }] })).toBe(true);
  });
});

describe("Connecting to the host…", () => {
  const since = 500_000;

  it("shows after 1.5 s of an unanswered answer, and not before", () => {
    expect(CONNECT_AFTER_MS).toBe(1500);
    const at = (ms: number) => connectionBanner(quiet({ awaitingSince: since, now: since + ms }));
    expect(at(0)).toBeNull();
    expect(at(1000)).toBeNull();
    expect(at(1500)).toBeNull();
    expect(at(1501)).toEqual({
      kind: "connecting",
      text: "Connecting to the host…",
      status: "",
      button: "none",
    });
    expect(at(60_000)?.kind).toBe("connecting");
  });

  it("is never shown for silence: with nothing of ours out, no wait is long enough", () => {
    for (const ms of [2000, 30_000, 600_000]) {
      expect(connectionBanner(quiet({ awaitingSince: null, now: since + ms }))).toBeNull();
    }
  });

  it("never shows together with the lost banner", () => {
    const both = connectionBanner(quiet({ lost: true, rejoin: canRejoin, awaitingSince: since, now: since + 9000 }));
    expect(both?.kind).toBe("lost");
    expect(both?.text).not.toContain("Connecting");
  });
});

describe("the banner's markup", () => {
  it("is a plain alert with a Rejoin button when the connection is lost", () => {
    const html = connectionBannerMarkup(connectionBanner(quiet({ lost: true, rejoin: canRejoin })));
    expect(html).toContain('id="connask"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Connection to the host was lost.");
    expect(html).toContain('<button id="rejoin" >Rejoin</button>');
    expect(html).not.toContain("disabled");
    // Not modal: a banner in the table, not a dialog.
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("aria-modal");
  });

  it("disables the button while rejoining, as a status", () => {
    const html = connectionBannerMarkup(
      connectionBanner(quiet({ lost: true, rejoin: { trying: true, error: null } })),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("Rejoining…");
    expect(html).toContain('<button id="rejoin" disabled>Rejoin</button>');
    expect(html).not.toContain("Connection to the host was lost.");
  });

  it("shows the failure's reason and an enabled button, as an alert", () => {
    const html = connectionBannerMarkup(
      connectionBanner(
        quiet({
          lost: true,
          rejoin: {
            trying: false,
            error: "The host still has your old connection open. Wait a few seconds, then try again.",
          },
        }),
      ),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("The host still has your old connection open.");
    expect(html).toContain('<button id="rejoin" >Rejoin</button>');
    expect(html).not.toContain("disabled");
  });

  it("is a status with no button while connecting", () => {
    const html = connectionBannerMarkup(connectionBanner(quiet({ awaitingSince: 0, now: 5000 })));
    expect(html).toContain('role="status"');
    expect(html).toContain("Connecting to the host…");
    expect(html).not.toContain("<button");
    expect(html).not.toContain('role="alert"');
  });

  it("escapes a reason that came off the wire", () => {
    const html = connectionBannerMarkup(
      connectionBanner(
        quiet({
          lost: true,
          rejoin: { trying: false, error: '<img src=x onerror="alert(1)"> & "quoted"' },
        }),
      ),
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&amp;");
  });

  it("draws nothing for no banner", () => {
    expect(connectionBannerMarkup(null)).toBe("");
  });
});

describe("turning a reason into a sentence", () => {
  it("starts with a capital and ends with a full stop", () => {
    expect(sentence("the host removed you from this table")).toBe("The host removed you from this table.");
    expect(sentence("  nobody is hosting room K7M2QP ")).toBe("Nobody is hosting room K7M2QP.");
  });

  it("leaves a sentence alone", () => {
    expect(sentence("The host did not answer in time. Try again.")).toBe(
      "The host did not answer in time. Try again.",
    );
    expect(sentence("Is anyone there?")).toBe("Is anyone there?");
  });

  it("never gives the player an empty line", () => {
    expect(sentence("")).toBe("Something went wrong. Try again.");
    expect(sentence("   ")).toBe("Something went wrong. Try again.");
  });
});

// ---- the timing, on a real transport -------------------------------------

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** A guest whose host's replies can be held back, as a slow network would. */
function slowChannel(inner: PeerChannel): PeerChannel & { hold(on: boolean): void } {
  let held: HostMessage[] | null = null;
  const subs = new Set<(m: HostMessage) => void>();
  inner.onMessage((m) => {
    if (held) held.push(m);
    else for (const cb of [...subs]) cb(m);
  });
  return {
    send: (m) => inner.send(m),
    onMessage: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    close: () => inner.close(),
    ...(inner.onClose ? { onClose: (cb: () => void) => inner.onClose?.(cb) } : {}),
    get open() {
      return inner.open;
    },
    hold: (on) => {
      if (on) held = [];
      else {
        const queued = held ?? [];
        held = null;
        for (const m of queued) for (const cb of [...subs]) cb(m);
      }
    },
  };
}

async function twoPlayers(): Promise<{
  bob: PeerTransport;
  slow: ReturnType<typeof slowChannel>;
  hostPlays: () => Promise<void>;
}> {
  const config = defaultTable("Aaron");
  const seat = config.seats[1];
  if (!seat) throw new Error("the default table has no second seat");
  seat.kind = "open";
  seat.name = "Open seat 1";
  seat.deck = null;
  config.privateGame = false;
  const lobby = new LobbyHost("K7M2QP", config, () => {});
  const ch = loopback();
  lobby.accept(ch.host);
  const peer = new LobbyPeer(ch.peer, "Bob", () => {});
  await settle();
  const playable = supportedPrecons().filter((p) => p.playable);
  const p = playable[1 % playable.length]!;
  peer.setDeck({ kind: "precon", set: p.set, name: p.name });
  await settle();
  const game = lobby.start();
  if (!game) throw new Error("the fixture's table would not start");
  await settle();
  peer.detach();
  const slow = slowChannel(ch.peer);
  const bob = new PeerTransport(slow, peer.state!.you, "Bob");
  await settle();
  // Play the host's side on until it is Bob's turn to answer.
  for (let i = 0; i < 600; i++) {
    const dp = game.transport.decision();
    if (!dp || dp.seat === "Bob") break;
    const pick = dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!;
    await game.transport.choose(pick.id);
  }
  await settle();
  return { bob, slow, hostPlays: settle };
}

describe("the timing, on a real guest", () => {
  it("says Connecting after 1.5 s of its own unanswered answer, and clears when it is answered", async () => {
    const { bob, slow } = await twoPlayers();
    const dp = bob.decision();
    expect(dp).not.toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000);
    const banner = (): string | undefined =>
      connectionBanner({
        lost: bob.lost,
        rejoin: null,
        awaitingSince: bob.awaitingSince(),
        now: Date.now(),
        over: false,
      })?.kind;

    // Nothing sent: no banner, however long the host is quiet.
    vi.advanceTimersByTime(120_000);
    expect(banner()).toBeUndefined();

    // The answer goes out and the host's reply is slow.
    slow.hold(true);
    const choice = dp!.options.find((o) => o.kind === "pass") ?? dp!.options[0]!;
    const answered = bob.choose(choice.id);
    await settle();
    expect(bob.awaitingSince()).toBe(Date.now());
    vi.advanceTimersByTime(1400);
    expect(banner()).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(banner()).toBe("connecting");

    // The reply comes: the banner is gone with it.
    slow.hold(false);
    await answered;
    expect(bob.awaitingSince()).toBeNull();
    expect(banner()).toBeUndefined();
  });

  it("says nothing while another player takes a long time", async () => {
    const { bob } = await twoPlayers();
    expect(bob.decision()).not.toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(3_000_000);
    // Bob has not answered: the table is waiting on Bob, and nothing of his
    // is out. A silent host is not a fault.
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(30_000);
      expect(bob.awaitingSince()).toBeNull();
      expect(
        connectionBanner({
          lost: bob.lost,
          rejoin: null,
          awaitingSince: bob.awaitingSince(),
          now: Date.now(),
          over: false,
        }),
      ).toBeNull();
    }
  });

  it("is not 'connecting' once the connection is lost: the lost banner replaces it", async () => {
    const { bob, slow } = await twoPlayers();
    const dp = bob.decision()!;
    vi.useFakeTimers();
    vi.setSystemTime(4_000_000);
    slow.hold(true);
    const answered = bob.choose(dp.options[0]!.id);
    const failed = expect(answered).rejects.toThrow("the connection to the host was lost");
    await settle();
    vi.advanceTimersByTime(5000);
    slow.close();
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await failed;
    expect(bob.lost).toBe(true);
    expect(bob.awaitingSince()).toBeNull();
    const banner = connectionBanner({
      lost: bob.lost,
      rejoin: canRejoin,
      awaitingSince: bob.awaitingSince(),
      now: Date.now(),
      over: false,
    });
    expect(banner?.kind).toBe("lost");
  });
});
