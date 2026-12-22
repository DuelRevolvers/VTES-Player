/**
 * Coming back to a table after the connection to the host dropped
 * (docs/meialua-ideas-design.md §6.2).
 *
 * The owner's rule: the table says the connection was lost and offers a
 * **Rejoin** button; nothing retries by itself. This is what the button
 * does, kept out of the shell so tests can run it over in-memory channels.
 *
 * WHAT A REJOIN IS. The host hands a mid-game arrival the same two things a
 * first arrival gets (`LobbyHost.onLateJoin`): a lobby snapshot saying which
 * seat is theirs, then `started`. The channel is then the session's, which
 * expects a `hello`. So this runs the lobby join on the new channel and, on
 * `started`, gives the channel to the `PeerTransport` already on the screen
 * (`resume`), which says hello. The table is not rebuilt: the player keeps
 * their screen as it was.
 *
 * NO HOST CHANGE. The host gives the seat back only when the name matches a
 * seat that a person was playing and nobody holds it now, so a seated
 * player joins under their SEAT name (the host may have numbered it, "Aaron
 * 2"), never their profile name.
 */

import type { RejoinView } from "../ui/connection.ts";
import { sentence } from "../ui/connection.ts";
import { LobbyPeer } from "./lobby.ts";
import type { PeerTransport } from "./peer.ts";
import type { PeerChannel } from "./protocol.ts";

/** How long a whole attempt may take, dialling included. */
export const REJOIN_TIMEOUT_MS = 15_000;

/** The seat did not come back with the arrival: the host still sees the old
 *  connection as open, or the seat is barred to us. Said as something the
 *  player can act on, because it is almost always the first. */
export const STILL_OPEN =
  "The host still has your old connection open. Wait a few seconds, then try again.";

export const TIMED_OUT = "The host did not answer in time. Try again.";
export const DROPPED_AGAIN = "The new connection dropped before the table came back. Try again.";
const CANCELLED = "Cancelled.";

/** What the join says about this player. The seat's own name is used for a
 *  seated player; the profile name only for a spectator. */
export interface RejoinIdentity {
  name: string;
  avatar: string | null;
  chatColor: string | null;
}

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * Run the lobby join on a freshly dialled channel and, on `started`, give
 * the channel to `transport`.
 *
 * Resolves once the transport holds the channel. Rejects, with a sentence,
 * when it cannot: the host closed or said goodbye, the connection dropped,
 * or the seat did not come back. Whatever the way, a channel that did not
 * reach the transport is closed here. `live` is asked just before the
 * handover, so an attempt that was called off, or timed out, never touches
 * the transport.
 *
 * A seated player who is not given their seat is NOT made a spectator: the
 * host seats a rejoin it cannot honour as one, and the table would then
 * show a game they believe they are in as a game they only watch.
 *
 * A SPECTATOR joins as a plain player under their profile name. The host
 * answers a join that says "spectate" before it looks at whether the game
 * has started, and never sends `started` for it; a plain join of a name
 * that holds no seat is handed the table face down all the same.
 */
export function joinAgain(
  channel: PeerChannel,
  transport: PeerTransport,
  identity: RejoinIdentity,
  live: () => boolean = () => true,
): Promise<void> {
  const seat = transport.rejoinSeat;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    // Named before it is made so the callbacks can use it; they only run
    // once a message arrives, which is after it exists.
    let lobby: LobbyPeer;
    const fail = (reason: string): void => {
      if (settled) return;
      settled = true;
      lobby.detach();
      channel.close();
      reject(new Error(reason));
    };
    lobby = new LobbyPeer(
      channel,
      seat ?? identity.name,
      () => {
        if (settled) return;
        if (!live()) return fail(CANCELLED);
        if (seat !== null && lobby.state?.you !== seat) return fail(STILL_OPEN);
        settled = true;
        lobby.detach();
        if (!transport.resume(channel)) {
          channel.close();
          reject(new Error("You have left this table."));
          return;
        }
        resolve();
      },
      false,
      identity.avatar,
      identity.chatColor,
    );
    // A goodbye (a version mismatch, a removal) or a channel that closed
    // mid-join both arrive as the lobby's `closedReason`.
    lobby.onChanged(() => {
      if (lobby.closedReason !== null) fail(lobby.closedReason);
    });
    if (lobby.closedReason !== null) fail(lobby.closedReason);
  });
}

/**
 * One rejoin at a time, with the state the banner draws.
 *
 * The whole attempt has `timeoutMs` (dial included). A channel that arrives
 * after the attempt is over is closed on arrival, a dial still going is
 * called off, and nothing from an attempt that was called off ever reaches
 * the transport.
 */
export class Rejoiner {
  /** Which attempt is the current one; a cancelled or finished one is not. */
  private token = 0;
  private trying = false;
  private failure: string | null = null;
  private running: Promise<boolean> | null = null;
  private abort: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly transport: PeerTransport,
    /** Dial the room afresh. `signal` fires when the attempt no longer
     *  wants the answer, so the dial can let go of what it opened. */
    private readonly dial: (signal: AbortSignal) => Promise<PeerChannel>,
    /** Read at each attempt: a name colour changed mid-game is the one sent. */
    private readonly identity: () => RejoinIdentity,
    /** The transport now holds this channel (the shell keeps its own copy). */
    private readonly onResumed: (channel: PeerChannel) => void = () => {},
    private readonly timeoutMs: number = REJOIN_TIMEOUT_MS,
  ) {}

  /** What the banner draws. */
  view(): RejoinView {
    return { trying: this.trying, error: this.failure };
  }

  onChanged(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /**
   * Try to come back. A press while an attempt runs gets that attempt's own
   * answer rather than starting a second. Resolves to whether the table is
   * back; never rejects, because the reason is in `view()`.
   */
  start(): Promise<boolean> {
    if (this.running) return this.running;
    if (!this.transport.lost) return Promise.resolve(false);
    const token = ++this.token;
    this.trying = true;
    this.failure = null;
    this.emit();
    const run = this.attempt(token).then((reason) => {
      // Called off while it ran: whoever called it off has moved on.
      if (token !== this.token) return false;
      this.running = null;
      this.abort = null;
      this.trying = false;
      this.failure = reason === null ? null : sentence(reason);
      this.emit();
      return reason === null;
    });
    this.running = run;
    return run;
  }

  /** The player left the table: call off whatever is running. Silent, since
   *  the screen this would repaint is going away. */
  cancel(): void {
    this.token++;
    this.abort?.();
    this.abort = null;
    this.running = null;
    this.trying = false;
    this.failure = null;
  }

  /** One attempt. Resolves null when the table is back, or why not. */
  private attempt(token: number): Promise<string | null> {
    return new Promise((resolve) => {
      const dialling = new AbortController();
      let done = false;
      let channel: PeerChannel | null = null;
      let offTransport: (() => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (reason: string | null): void => {
        if (done) return;
        done = true;
        if (timer !== null) clearTimeout(timer);
        offTransport?.();
        dialling.abort();
        // A channel that never made it into the transport is ours to close;
        // one that did, and then did not get its table, closing is what
        // tells the transport it is lost again.
        if (reason !== null) channel?.close();
        resolve(reason);
      };
      this.abort = () => finish(CANCELLED);
      timer = setTimeout(() => finish(TIMED_OUT), this.timeoutMs);
      const live = (): boolean => !done && token === this.token;

      // Resumed, and waiting for the table. The first sync clears `lost`;
      // a goodbye or another close ends it.
      const awaitTable = (): void => {
        const check = (): void => {
          if (!this.transport.lost) finish(null);
          else if (this.transport.closedReason !== null) finish(this.transport.closedReason);
          else if (!this.transport.resuming) finish(DROPPED_AGAIN);
        };
        offTransport = this.transport.onChanged(check);
        check();
      };

      this.dial(dialling.signal).then(
        (arrived) => {
          // Too late: the attempt ended while it was being dialled.
          if (!live()) {
            arrived.close();
            return;
          }
          channel = arrived;
          joinAgain(arrived, this.transport, this.identity(), live).then(
            () => {
              this.onResumed(arrived);
              awaitTable();
            },
            (err: unknown) => finish(reasonOf(err)),
          );
        },
        (err: unknown) => finish(reasonOf(err)),
      );
    });
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb();
  }
}
