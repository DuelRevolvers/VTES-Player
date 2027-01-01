/**
 * The debug hotseat UI shell (docs/debug-ui-design.md §2).
 *
 * It renders whatever a `GameTransport` reports and submits option ids back;
 * it has no reference to the engine at all. Hotseat, agent-driven testing
 * and the phase-6 host all use LocalTransport; a peer transport swaps in
 * with no change here (docs/cockatrice-lessons.md §2).
 *
 * `Agent.decide()` is SYNCHRONOUS — it returns an option id — so a human
 * seat cannot implement it. That is why the UI is a pull loop over the
 * transport rather than an Agent: render the decision, wait for a click,
 * submit, re-render. Agent-driven seats are stepped by the authority, on
 * the far side of the seam.
 */

import type { DecisionPoint, GameState, LegalOption, SeatId } from "../engine/index.ts";
import type { Playstyle } from "../ai/playstyles.ts";
import { hintsFor } from "./hint.ts";
import { handMenu, handMenuClick, resolveHandMenuView, type HandMenuView } from "./handmenu.ts";
import { TUTORIAL_SEAT, TutorialRunner, readTable } from "./tutorial.ts";
import type { DeckDef, GameSetup } from "./decks.ts";
import { validateDecks } from "./decks.ts";
import { cardText } from "./cardinfo.ts";
import { wireCardSuggest } from "./cardlinks.ts";
import { chatProblem, onChat } from "./chat.ts";
import { DevServerSink, GameLog } from "./gamelog.ts";
import { guestReport, hostReport } from "./report.ts";
import { openReportForm } from "./reportform.ts";
import { openLoadList, openSaveList } from "./savelist.ts";
import { autoSave, loadSaves } from "./savedgames.ts";
import { showSaved } from "./notice.ts";
import { copyDeck, type CopyableDeck } from "./deckcopy.ts";
import { alertFor, startTitleBlink } from "./alert.ts";
import { cuesBetween, loadSounds, playCues, soundSnap, wakeSound, type SoundSnap } from "./sound.ts";
import type { NudgeView } from "./nudge.ts";
import { nudgeButton } from "./nudge.ts";
import type { Ping, PingTarget } from "./ping.ts";
import { PING_MAX_PX, PING_MS, pingSelector, pingTargetOf } from "./ping.ts";
import { guardNow, type GuardKeep } from "./misclick.ts";
import { stageWindowKey } from "./stagewindow.ts";
import { menuHidesPreview, placeMenu } from "./menuplace.ts";
import { dropChoice, targetsOf } from "./dropchoice.ts";
import { builtPlays } from "./byhandplays.ts";
import { staleScrolls } from "./viewstate.ts";
import { livePlan, nudgePlan, runPlan, transfersLeft, type TransferPlan } from "./transferplan.ts";
import { catchUp, sceneMs, type Playback, type Scene } from "./playback.ts";
import {
  endMotion,
  flowsBetween,
  flowValues,
  motionAllowed,
  playFlows,
  playMoves,
  snapshotCards,
} from "./motion.ts";
import { askConfirm, askText, tell } from "./dialog.ts";
import { DEFAULT_CHAT_COLOR } from "./profile.ts";
import type { StatsLine } from "./playstats.ts";
import type { FinishedView, ModerationView, SeatFace } from "./render.ts";
import { DEFAULT_EMOJI_CATEGORY } from "./render.ts";
import { wireHelpTabs, zoomRulingsLine, type JudgeState } from "./judge.ts";
import { rulingsNow } from "../cards/rulings.ts";
import {
  orderHand,
  playsByCard,
  rememberHandOrder,
  render,
  sceneBannerMarkup,
  stillOffered,
} from "./render.ts";
import { changeDraft, optionFor, selectionsOf } from "./selection.ts";
import { openSelection, selectionView, type SelectionKeep, type SelectionView } from "./selectionpanel.ts";
import type { UiSettings } from "./settings.ts";
import { wireLookPane } from "./looks.ts";
import {
  attachSavedBots,
  botAgentFor,
  handSeat,
  seatsToHandOver,
  type RememberedBots,
} from "./botagent.ts";
import { CARD_SIZES, loadSettings, saveSettings, seatSeed, type CardSize } from "./settings.ts";
import { cardOf, fitPlayfields, minimizeLabel, revealCard, shownRect } from "./playfields.ts";
import type { Places } from "./places.ts";
import {
  actionForKey,
  KEY_BUTTONS,
  keyName,
  primaryOption,
  typingIn,
  wireControls,
  type KeyAction,
} from "./keybinds.ts";
import type { ConnectionBanner, RejoinView } from "./connection.ts";
import { CONNECT_AFTER_MS, connectionBanner, gameOver } from "./connection.ts";
import type { DropView } from "./dropseat.ts";
import { clockText, dropBanner } from "./dropseat.ts";
import type { RewindView } from "./rewindask.ts";
import { rewindBanner, runRewind } from "./rewindask.ts";
import type { GameTransport, RewindKind } from "./transport.ts";
import type { PassSwitches } from "./passswitches.ts";
import { LocalTransport } from "./transport.ts";
import { ReplayTransport } from "./replay.ts";
import { PLATFORM_VERSION } from "../version.ts";
import type { ReplayBarView } from "./render.ts";
import { statsFrom, turnsPlayed } from "./stats.ts";
import { PlayClock } from "./playclock.ts";
import type { DrawView } from "./tournament.ts";
import { clockFace, tournamentEnding } from "./tournament.ts";
import type { SavedGame } from "./history.ts";
import type { DeckSource } from "./newgame.ts";
import { saveShareImage, shareInputFrom } from "./shareimage.ts";

/**
 * Undo asks the table (docs/meialua-ideas-design.md §2.1), as the table
 * sees it. The shell builds one from the host's session or the guest's
 * transport; a private table has none, and rewinds at once as it always
 * has.
 */
/**
 * Draw by agreement on an online tournament table
 * (docs/meialua-ideas-design.md §9.4.5). The host's session or the
 * guest's transport answers; a private table has none, because a bot never
 * agrees to a draw.
 */
export interface TableDraw {
  /** This client's seat may offer one now. */
  canOffer(): boolean;
  offer(): void;
  /** The open offer as this client sees it, or null. */
  view(): DrawView | null;
  answer(accept: boolean): void;
  /** Repaint when the offer changes but the game does not. */
  onChanged?(cb: () => void): () => void;
}

/**
 * Concession on a tournament table (VEKN 3.5,
 * docs/meialua-ideas-design.md §9.4.9). Online, the offer goes through the
 * draw's agreement step (`TableDraw` shows it); on a private table it is
 * offered only when nobody need be asked, and ends the game at once.
 */
export interface TableConcession {
  /** The seats this client's player may concede to now. */
  targets(): string[];
  concede(winner: string): void;
}

/**
 * The Hint button (docs/meialua-ideas-design.md §7.3): whether this table
 * allows hints, and which bot style a seat's hint plays by. Absent: a
 * table with no say, where the Hints switch alone decides, and every
 * hint is Balanced.
 */
export interface TableHints {
  /** A private table always; a shared one when its host allows them. */
  allowed(): boolean;
  /** The seat's deck's style, or Balanced (`deckPlaystyle`). */
  style(seat: SeatId): Playstyle;
}

export interface TableRewind {
  /** Another player is seated here: the rewind buttons ask, and Load and
   *  the debug switch are hidden. */
  shared(): boolean;
  /** The open request as this client sees it, or null. */
  view(): RewindView | null;
  /** The host asks the table. Absent at a guest's table. */
  ask?(kind: RewindKind): void;
  /** A seated guest answers. Absent at the host's. */
  answer?(accept: boolean): void;
  /** Repaint when the request changes but the game does not — an answer
   *  arriving at the host. */
  onChanged?(cb: () => void): () => void;
}

/**
 * Dropped seats (docs/meialua-ideas-design.md §6.1), as the table sees
 * them. The shell builds one from the host's session or the guest's
 * transport; a private table has none.
 */
export interface TableDrops {
  views(): DropView[];
  vote(seat: string, bot: boolean): void;
  /** Repaint when a vote arrives but the game does not change. */
  onChanged?(cb: () => void): () => void;
}

/**
 * The way back after the connection to the host drops
 * (docs/meialua-ideas-design.md §6.2). The shell builds one for a guest's
 * table; a private table and the host's own have none, and cannot lose it.
 */
export interface TableConnection {
  /** The rejoin attempt, as the banner draws it. */
  view(): RejoinView;
  /** Press Rejoin. A press while an attempt runs does nothing more. */
  rejoin(): void;
  /** Repaint when an attempt starts or ends but the game does not change. */
  onChanged?(cb: () => void): () => void;
}

/**
 * Nudge a slow player (docs/meialua-ideas-design.md §5.2). The shell
 * builds one from the host's session or the guest's transport; a private
 * table has none.
 */
export interface TableNudge {
  /** The open decision, or null when no person is asked. */
  view(): NudgeView | null;
  /** Nudge the player deciding now. */
  nudge(): void;
  /** Somebody nudged THIS player; `from` is their name. */
  onNudged(cb: (from: string) => void): () => void;
}

/**
 * Ping a card (docs/meialua-ideas-design.md §6.3). The shell builds one
 * from the host's session or the guest's transport; a private table has
 * none, and a spectator's ignores `ping`.
 */
export interface TablePing {
  /** Ping a card, by the id this table draws it under, or a mat. */
  ping(target: PingTarget): void;
  /** Every ping on this table, the player's own included. */
  onPinged(cb: (p: Ping) => void): () => void;
}

/**
 * Who is at this table, as far as the SCREEN is concerned.
 *
 * None of it is game state — the engine knows seats by id and nothing
 * else — so it never reaches the command log and a save replays the same
 * game without it.
 */
export interface TableIdentity {
  /**
   * Seat id → the face on their mat.
   *
   * ASKED FOR ON EVERY REPAINT, not handed over once. A seat changes
   * hands mid-game — somebody is kicked, or leaves, and a bot takes over
   * — and the label on the mat has to change with it; a snapshot taken
   * when the table opened could not, which is why a kicked player's mat
   * never gained its "Bot" suffix.
   */
  faces?: () => Record<string, SeatFace>;
  /** A seat's deck source, so a seat handed to the AI plays its deck's
   *  style (docs/ai-playstyles-design.md §6). Null when nothing knows it:
   *  a loaded save holds only the resolved card lists. */
  deckOf?: (seat: string) => DeckSource | null;
  /**
   * The seats a REMOTE player is sitting in, from the host's side.
   *
   * The host runs the engine, so it holds the real DecisionPoint for
   * every seat including theirs — and drew live buttons for it, which
   * let the host play other people's turns (owner report). Absent for a
   * guest and for a private table, where there is nobody else here.
   */
  remoteSeats?: () => string[];
  /**
   * The game is over and the player has answered the leaderboard prompt.
   * `save` is their answer; either way the caller takes the screen back.
   * Absent for a table with no shell behind it (the playtest snapshot),
   * where there is nowhere to go and nothing to record.
   */
  onFinished?: (save: boolean) => void;
  /** Your play stats for this game (docs/play-stats-design.md). Both lines
   *  are null when it doesn't count. Absent for a replay. */
  playStats?: {
    /** The end screen's line, or null for none. */
    ending(): StatsLine | null;
    /** What "Leave this game?" says about them, or null for nothing. */
    leaving(): string | null;
    /** This save is about to take the table's place. */
    loading(save: SavedGame): void;
  };
  /**
   * The decks this client may copy to My decks, by seat (§9.3). The
   * shell decides who may see what; the end screen only draws a button
   * for each. Absent: nothing to copy.
   */
  decksToCopy?: () => Record<string, CopyableDeck>;
  /** The seat the person at this client holds, if exactly one. */
  localSeat?: string | null;
  /** Called when they leave the game, if there is anywhere to go back to. */
  onLeave?: () => void;
  /**
   * Say something to the table, if there is a table to say it to.
   *
   * The panel is the lobby's, reading the same store (src/ui/chat.ts), so
   * the conversation survives the handover. WHO relays it — a host
   * session, a peer channel, or nobody on a private game — is the shell's
   * business; the table is handed one function and does not ask.
   */
  say?: (text: string) => void;
  /**
   * The host's moderation surface: who is connected, and the two things
   * that can be done about them. Absent for a guest and for a private
   * game — a guest's client has nothing to kick anybody WITH, so the
   * button is not drawn rather than drawn and refused.
   */
  moderate?: () => ModerationView;
  kick?: (seat: string, reason: string) => void;
  setChatBan?: (seat: string, banned: boolean) => void;
  /** Read and write this player's chat name colour. The value lives on
   *  their profile, which the shell owns — the table only shows it. */
  chatColor?: () => string;
  setChatColor?: (color: string) => void;
  /**
   * Keep this game in the browser's automatic slot, once per turn.
   *
   * OPT-IN, and the shell is the only thing that opts in. The playtest
   * snapshot runs through this same class, and it is a hand-authored
   * mid-game position somebody is poking at a card in — autosaving it
   * would quietly overwrite the real game a player left half-finished,
   * which is the one thing an automatic save must never do.
   *
   * A guest has no `history` and cannot snapshot a game it does not run,
   * so this does nothing there even when set.
   */
  autosave?: boolean;
  /** Undo asks the table, when other players are here. See `TableRewind`. */
  rewind?: TableRewind;
  /** Dropped seats' clocks and votes. See `TableDrops`. */
  drops?: TableDrops;
  /** Rejoin after a lost connection. See `TableConnection`. */
  connection?: TableConnection;
  /** Nudge a slow player. See `TableNudge`. */
  nudge?: TableNudge;
  /** Ping a card or mat. See `TablePing`. */
  ping?: TablePing;
  /** Draw by agreement. See `TableDraw`. */
  draw?: TableDraw;
  /** Concede to another player. See `TableConcession`. */
  concession?: TableConcession;
  /** The Hint button. See `TableHints`. */
  hints?: TableHints;
  /** Learn to play (§8.3): this table is the tutorial's game, and the
   *  script in `config/tutorial.json` leads it. */
  tutorial?: boolean;
  /** Time already played, when this table resumes a saved game. The
   *  table's `PlayClock` starts from it (§9.2). */
  playedMs?: number;
  /** The report this table is showing (§8.5), with a `ReplayTransport`:
   *  what the player wrote, and the platform and time that wrote it. */
  report?: { description: string; category?: string; platformVersion: string; createdAt: string };
}

/** The decision on the table, or none. Named because `waitingFor` reads
 *  better with it than with the union spelled out. */
type LegalDecision = DecisionPoint | null;

/** A control whose native popup a repaint would close: a dropdown in the
 *  Settings or moderation dialog, or a color picker on the Look tab. */
const holdsPaint = (el: Element): boolean =>
  (el.tagName === "SELECT" && el.closest("#settings, #mod-panel") !== null) ||
  (el.tagName === "INPUT" && el.getAttribute("type") === "color" && el.closest(".lookpane") !== null);

const escapeText = (s: string): string =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** The table the keyboard belongs to — see the constructor. */
let activeTable: DebugApp | null = null;
let keyListening = false;

export class DebugApp {
  private eventFilter = "";
  /** The hand card the player has clicked; its plays show on the card. */
  private selectedCard: string | null = null;
  /**
   * Each seat's preferred hand order, as card ids. Purely cosmetic and
   * purely client-side: sorting your hand is not a game action, so it must
   * never reach the command log (an undo of a sort would rewind the game).
   * Reconciled against the real hand on every render by `orderHand`.
   */
  private handOrder: Record<string, string[]> = {};
  private settingsOpen = false;
  /** What each seat taken back from a bot was, for ticking "AI" again. */
  private readonly handedBack: RememberedBots = new Map();
  /** The Concede to… picker is open (§9.4.9). Picking a seat in it is
   *  the offerer's confirmation. */
  private concedeOpen = false;
  /** Which tab of the settings dialog is showing. View state. */
  private settingsTab: "general" | "look" | "controls" = "general";
  /** The shortcut waiting for its new key on the Controls tab. */
  private keyCapturing: KeyAction | null = null;
  /** Whether the How to Play panel is open. Pure view state, like
   *  `settingsOpen`: it never reaches the command log. */
  private helpOpen = false;
  /** The rule sections the player has expanded; kept across repaints. */
  private helpOpenSections = new Set<string>();
  /** The How to Play search box. View state like the rest of the panel. */
  private helpQuery = "";
  /** The How to Play tab and the Judge's question (§8.2). */
  private judge: JudgeState = { tab: "rules", query: "", back: [] };
  /** Whose ash heap is open. The zone is public (p. 16), so any seat's. */
  private ashOpen: string | null = null;
  /** The pointer is down on a card — the hover preview stays out of the
   *  way until it comes back up. */
  private holding = false;
  /**
   * The card the pointer is currently over, if any.
   *
   * THE PREVIEW HAS TO SURVIVE A REPAINT. Every repaint is `innerHTML =`,
   * which destroys the element the pointer was over — the browser fires
   * no fresh `mouseover` for an element that was replaced under a
   * stationary cursor, so the preview vanished on every tick of the game
   * and only came back when the pointer moved (owner report: "previews
   * disappear with every new little action"). Remembering what is under
   * the pointer is what lets `paint()` put it back.
   */
  private hovering: { zoom: string; name: string } | null = null;
  /** Where the pointer is, for the same reason: after a repaint the panel
   *  has to be re-placed, and no mouse event will say where to. */
  private pointer = { x: 0, y: 0 };
  /** Whose deck list is open, as "<seat>:crypt" / "<seat>:library". */
  private deckOpen: string | null = null;
  /** The card in play whose SET-ASIDE cards are open. View state: looking
   *  at cards a card says you may look at is not a move. */
  private storeOpen: string | null = null;
  /** Whose contested cards are open (p. 17), if any. View state. */
  private contestedOpen: string | null = null;
  /** Whose hand is open to look at, as far as it is known. View state. */
  private handViewOpen: string | null = null;
  /** The selection panel and the draft in it, once the player has touched
   *  it (docs/selection-panel-design.md §3). */
  private selection: SelectionKeep | null = null;
  /** The moderation panel is open. View state, like the settings panel. */
  private modOpen = false;
  private chatSettingsOpen = false;
  private emojiOpen = false;
  /** Which emoji tab is showing. View state, like the pad itself. */
  private emojiCategory: string = DEFAULT_EMOJI_CATEGORY;
  private settings: UiSettings;
  /** Learn to play's script (§8.3), while it runs; null at any other table
   *  and once it ends. */
  private tutor: TutorialRunner | null = null;
  /** How long this game has been played (§9.2). Runs while the table is
   *  open; `finished()` stops it. */
  private clock: PlayClock;

  constructor(
    private readonly root: HTMLElement,
    private readonly transport: GameTransport,
    /** Who is sitting where, for the thumbnails, and the one seat this
     *  client's player holds. Absent for the playtest snapshot, which is
     *  hotseat and has no profiles behind it. */
    private readonly table: TableIdentity = {},
  ) {
    this.settings = loadSettings();
    // LEARN TO PLAY (§8.3). The script was written against one exact game,
    // so the preferences that would change what reaches you are held for
    // it, IN MEMORY ONLY — nothing here is saved, and `endTutorial` puts
    // your own back. Auto-pass answers the one-option passes, so every
    // step is a real choice; no hints and no pass clock; no seat handed
    // to a bot, which would rebuild one mid-game.
    if (this.table.tutorial) {
      const you = this.table.localSeat ?? TUTORIAL_SEAT;
      this.tutor = new TutorialRunner(you);
      this.settings = {
        ...this.settings,
        autoPass: { [you]: true },
        passUndirected: {},
        // Like the switch above: nothing answers for you on the tutorial's
        // own turns (§4.8).
        passEndPhase: {},
        aiSeats: {},
        passTimeoutMs: 0,
        hints: false,
      };
    }
    this.clock = new PlayClock(this.table.playedMs ?? 0);
    // Preferences are stored by this client but ENFORCED by the authority,
    // so hand them to the transport rather than acting on them here.
    if (this.transport instanceof LocalTransport) {
      // Never while anybody else is seated: it would show the host their
      // hands (§2.1). The session turns it off when a player sits down
      // later; this covers a table built after they already had.
      this.transport.setOmniscient(this.settings.omniscient && !this.shared());
      // One human here means the view is masked to THEM, not to whoever is
      // being asked — so their hand stays readable while a bot thinks.
      this.transport.setLocalSeat(this.table.localSeat ?? null);
      // Hotseat and the playtest snapshot build their transport without a
      // delay, so this is where those get one. The SHELL sets it on the
      // transport it constructs instead: it attaches the bots before it
      // ever builds this table, so by the time we got here the opening
      // round had already been played at zero delay (owner report
      // 2026-09-07). Setting it twice is harmless — same value, and the
      // opening beat is latched until its timer fires.
      this.transport.setAiDelay(this.settings.aiDelayMs);
      // Bots' reasons in the log (§7.1), by the HOST's setting for the
      // same reason as the clock below: a guest has no bots to run.
      this.transport.setExplainBots(this.settings.explainBots);
      // The pass clock survives a reload like every other preference, and
      // it is the HOST's copy that decides for the whole table — a guest's
      // stored value never reaches the transport, because a guest has no
      // LocalTransport to put it on.
      this.transport.setPassTimeout(this.settings.passTimeoutMs);
      for (const [seat, on] of Object.entries(this.settings.autoPass)) {
        if (on) this.transport.setAutoPass(seat, true);
      }
      // A seat handed to the AI stays handed over across a reload.
      for (const seat of seatsToHandOver(this.settings.aiSeats, this.transport.agentSeats)) {
        // No "Bot N" slot, so no Profile override: the deck's style.
        this.transport.setAgent(seat, botAgentFor(seat, { deck: this.table.deckOf?.(seat) ?? null }));
      }
    }
    // Your own seat's auto-pass, to the authority: the standing switches
    // here, and for a guest the lone-pass toggle too, which before §4.4
    // never left its screen. A guest's table is built on its first sync, a
    // reconnect included, so this is the resend on (re)connect.
    this.pushAutoPass();
    // Once: these listeners live on the root, which survives every repaint.
    this.wireZoom();
    this.wireHeldSelects();
    // An open card menu follows its card when a playfield scrolls. On the
    // way down, because a scroll doesn't bubble.
    this.root.addEventListener(
      "scroll",
      (ev) => {
        if (ev.target instanceof Element && ev.target.matches("#table, #table .pfbody")) this.placeCardMenus();
      },
      true,
    );
    // The newest table owns the keyboard. One listener for the whole page,
    // pointed at whichever table was built last — a listener per table
    // would leave a left table pressing buttons on the next one.
    activeTable = this;
    if (!keyListening) {
      keyListening = true;
      document.addEventListener("keydown", (ev) => activeTable?.onKey(ev));
      // A click elsewhere closes the header's Menu. On the way down, so a
      // handler that stops the click can't leave it open.
      document.addEventListener("click", (ev) => activeTable?.onClickAway(ev), true);
      // The mats and an open card menu are sized by measurement, so
      // measure again.
      window.addEventListener("resize", () => activeTable?.refit());
    }
    // Any state change repaints, whoever caused it — our own click today, a
    // message from the host once a peer transport exists.
    this.transport.onChanged(() => {
      // BEFORE the paint, not after: a paint can throw (an engine error
      // surfaces there on purpose), and the turn that just ended is worth
      // keeping precisely when something has gone wrong with the next one.
      this.autosave();
      this.paint();
    });
    // A chat line changes nothing about the GAME, so it arrives on its own
    // channel and has to ask for its own repaint.
    if (this.table.say) onChat(() => this.paint());
    // Nor does an answer to the host's request to rewind.
    this.table.rewind?.onChanged?.(() => this.paint());
    // Nor does a vote on a dropped seat.
    this.table.drops?.onChanged?.(() => this.paint());
    // Nor does a rejoin starting or failing (§6.2).
    this.table.connection?.onChanged?.(() => this.paint());
    // Nor does a draw offer, until it is agreed (§9.4.5).
    this.table.draw?.onChanged?.(() => this.paint());
    // Somebody nudged this player (§5.2): the alert plays whatever the
    // alert settings say, because a person asked for it.
    this.table.nudge?.onNudged((from) => this.nudged(from));
    // Ping (§6.3): Alt-click a card or mat. Caught on the way DOWN, so the
    // card's own click (open its menu) never sees it; one listener on the
    // root, because every paint replaces what is inside it.
    const ping = this.table.ping;
    if (ping) {
      this.root.addEventListener(
        "click",
        (ev) => {
          if (!ev.altKey || !(ev.target instanceof Element)) return;
          const tcard = ev.target.closest<HTMLElement>("[data-tcard]");
          const mat = ev.target.closest<HTMLElement>("section.mat[data-seat]");
          const target = pingTargetOf(tcard?.dataset["tcard"], mat?.dataset["seat"]);
          if (!target) return;
          ev.preventDefault();
          ev.stopPropagation();
          ping.ping(target);
        },
        true,
      );
      ping.onPinged((p) => this.showPing(p));
    }
    this.paint();
  }

  /**
   * One ripple (§6.3), in a layer over the page rather than inside the
   * card: a repaint replaces the card, and the ripple has to outlive it.
   * A card this table doesn't show (another view, a closed window) draws
   * nothing.
   */
  private showPing(p: Ping): void {
    if (typeof document === "undefined" || !this.root.isConnected) return;
    const el = this.root.querySelector(pingSelector(p.target, (s) => CSS.escape(s)));
    if (!el) return;
    const r = shownRect(cardOf(el));
    const ring = document.createElement("div");
    ring.className = "ping-ripple";
    ring.setAttribute("aria-hidden", "true");
    ring.style.left = `${r.left + r.width / 2}px`;
    ring.style.top = `${r.top + r.height / 2}px`;
    ring.style.setProperty("--ping-color", p.color);
    ring.style.setProperty("--ping-size", `${Math.min(Math.max(r.width, r.height), PING_MAX_PX)}px`);
    ring.style.animationDuration = `${PING_MS}ms`;
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), PING_MS);
  }

  /** Another player is seated at this table (§2.1). */
  private shared(): boolean {
    return this.table.rewind?.shared() ?? false;
  }

  /** A rewind button: ask the table when it is shared, rewind at once when
   *  it is not — hotseat and bot games keep their instant rewind. */
  private rewindOrAsk(kind: RewindKind): void {
    const history = this.transport.history;
    if (!history) return;
    const ask = this.table.rewind?.ask;
    if (this.shared() && ask) ask(kind);
    else void runRewind(history, kind);
  }

  /**
   * AN OPEN DROPDOWN SURVIVES THE BOTS (owner report 2026-09-25).
   *
   * A repaint is `innerHTML =`, and a native `<select>` whose element is
   * replaced closes its list — so in the Settings or moderation dialog the
   * menu snapped shut on every bot move. While one of those selects has
   * focus the repaint is HELD, and caught up the moment it lets go. Only
   * the dialogs, not the table: a held table must never hide a decision.
   * The Look tab's color pickers are held the same way (`holdsPaint`).
   */
  private paintHeld = false;

  private selectHeld(): boolean {
    const el = typeof document === "undefined" ? null : document.activeElement;
    return (
      el !== null && holdsPaint(el) && this.root.contains(el)
    );
  }

  private wireHeldSelects(): void {
    const flush = (): void => {
      if (this.paintHeld && !this.selectHeld()) this.paint();
    };
    // A choice MADE lets go at once: blurring in the capture phase means
    // the select's own handler, which repaints, finds nothing held.
    this.root.addEventListener(
      "change",
      (e) => {
        const t = e.target as HTMLElement | null;
        if (t && holdsPaint(t)) t.blur();
      },
      true,
    );
    // Focus moving elsewhere lets go too — but after the click that moved
    // it has landed, or catching up would replace the button mid-click.
    this.root.addEventListener("focusout", (e) => {
      const t = e.target as HTMLElement | null;
      if (!this.paintHeld || !t || !holdsPaint(t)) return;
      window.addEventListener("click", () => setTimeout(flush, 0), { once: true });
      setTimeout(flush, 400);
    });
  }

  private paint(): void {
    if (this.selectHeld()) {
      this.paintHeld = true;
      return;
    }
    this.paintHeld = false;
    try {
      this.repaint();
      this.restorePreview();
    } catch (err) {
      // AN ENGINE ERROR MUST NOT LOOK LIKE A FROZEN TABLE. `decision()`
      // settles the game, so a throw from deep inside it leaves the old
      // markup on screen with its buttons already disabled — which reads
      // exactly like "the buttons disappeared and I can't do anything",
      // and that is how the ally-pays-its-last-life bug was reported.
      // Say what happened instead, and leave the log readable.
      this.root.innerHTML = `<div class="fatal">
        <h2>The game hit an error</h2>
        <p>This is a bug. The game cannot go on from here, but nothing is
           lost — the log file in <code>logs/</code> replays everything up
           to this point.</p>
        <pre>${escapeText((err as Error).stack ?? String(err))}</pre>
      </div>`;
      throw err;
    }
  }

  /**
   * Whose decision it is when this client may not answer it.
   *
   * Two ways that happens, and they are the same statement:
   *
   *  - A PEER is sent no DecisionPoint unless the decision is theirs, so
   *    `dp` is null through everybody else's turn. The host now names the
   *    seat in the sync, and without that the bar read "Game over".
   *  - The HOST holds the real decision for every seat, because it runs
   *    the engine. A seat a remote player is sitting in is not the host's
   *    to answer, however live the option list looks.
   *
   * A bot's seat is NOT here: it is nobody's to answer, and the existing
   * `thinking` pause already covers it.
   */
  private waitingFor(dp: LegalDecision): string | null {
    if (dp) {
      const remote = this.table.remoteSeats?.() ?? [];
      return remote.includes(dp.seat) ? dp.seat : null;
    }
    // No decision here. Either the game is over — and then the transport
    // names nobody — or it is somebody else's and we were not told the
    // options, only the name.
    return this.transport.decidingSeat?.() ?? null;
  }

  /**
   * The finished game, or null while it runs.
   *
   * `GameEnded` rather than "no decision pending": a peer between syncs
   * also has no decision, and the two must not look alike — that is the
   * whole of the bug this replaces.
   */
  private finished(): FinishedView | null {
    if (!this.table.onFinished || this.dismissedEnding) return null;
    const state = this.transport.view();
    const ended = [...state.eventLog].reverse().find((e) => e.type === "GameEnded");
    if (!ended || ended.type !== "GameEnded") return null;
    // The game is over, so its clock is too. Idempotent: this runs on
    // every paint of the finished table.
    this.clock.stop();
    return {
      winner: ended.winner,
      standings: [...state.seats]
        .map((s) => ({ seat: s.id, victoryPoints: s.victoryPoints, ousted: s.ousted }))
        .sort((a, b) => b.victoryPoints - a.victoryPoints || a.seat.localeCompare(b.seat)),
      stats: statsFrom(state.eventLog, state.seats.map((s) => s.id), state),
      turns: turnsPlayed(state.eventLog),
      playedMs: this.clock.ms(),
      copyable: Object.keys(this.table.decksToCopy?.() ?? {}),
      playStats: this.table.playStats?.ending() ?? null,
      ...(state.tournament ? { tournament: tournamentEnding(state) } : {}),
    };
  }

  /** The transport's save plus this table's clock (§9.2). The clock is the
   *  table's, not the transport's, because a guest's table has one too. */
  private snapshot(history: NonNullable<GameTransport["history"]>): SavedGame {
    return { ...history.snapshot(), playedMs: Math.round(this.clock.ms()) };
  }

  /** Answered once. Guards against a late repaint re-opening the prompt
   *  between the answer and the shell taking the screen back. */
  private dismissedEnding = false;

  /**
   * Put the magnifier back after a repaint, if the pointer never left.
   *
   * `innerHTML =` replaced the element the pointer was over, and the
   * browser fires no `mouseover` for a replacement under a cursor that
   * has not moved — so the preview stayed gone until the player moved the
   * mouse, which is what made it flicker off on every game tick.
   *
   * It re-asks the DOM what is under the pointer NOW rather than trusting
   * the remembered card: the repaint may have moved the table out from
   * under it (a card burned, a minion gone to torpor), and showing the
   * preview of a card that is no longer there would be worse than
   * showing none.
   */
  private restorePreview(): void {
    if (!this.hovering || this.holding) return;
    const under = document
      .elementFromPoint(this.pointer.x, this.pointer.y)
      ?.closest<HTMLElement>("[data-zoom]");
    const p = this.root.querySelector<HTMLDivElement>("#zoom");
    if (!under || !p || this.menuCovers(under)) {
      this.hovering = null;
      if (p) p.hidden = true;
      return;
    }
    const img = p.querySelector("img");
    const text = p.querySelector<HTMLDivElement>(".zoomtext");
    if (!img || !text) return;
    const name = under.dataset["name"] ?? (under as HTMLImageElement).alt ?? "";
    img.src = under.dataset["zoom"] ?? "";
    // A hand card may have text and no scan (hand-play §9, step 3).
    img.hidden = !under.dataset["zoom"];
    text.textContent = cardText(name) ?? "";
    const rulings = p.querySelector<HTMLDivElement>(".zoomrulings");
    if (rulings) rulings.textContent = zoomRulingsLine(name, rulingsNow());
    this.hovering = { zoom: under.dataset["zoom"] ?? "", name };
    // Deliberately NOT restarting the name's fade: the card has not
    // changed, so neither should its label — re-announcing it on every
    // repaint is the flicker in a different form.
    p.hidden = false;
    // AND PUT IT BACK WHERE IT WAS. The panel is a NEW element — the
    // repaint replaced the whole root — so it carries none of the inline
    // `left`/`top` the pointer-follow had set, and `.zoom` has no
    // position of its own in the stylesheet. Unhidden and unplaced, it
    // appears in the top-left corner and stays there until the player
    // moves the mouse. Positioned after `hidden = false`, so the panel
    // can be measured rather than falling back to its default size.
    this.positionPreview(p);
  }

  /**
   * A SELECTION IS A QUESTION ABOUT THE DECISION ON THE TABLE — "what can
   * this card do now?" — so it dies with that decision.
   *
   * `submit` cleared it for a play made FROM the menu, which covered only
   * one of the ways a decision ends. Passing, ending the phase, a bot
   * moving, a remote seat answering: each left the menu sitting open on a
   * card whose options had gone, and the list on it was the LAST
   * decision's, which is worse than a stale list — it is a wrong one.
   *
   * Checked against what is actually offered rather than against "the
   * decision changed", because that is the real question, and it answers
   * the awkward case for free: a decision that moves on but still offers
   * this card keeps its menu open, which is what a player mid-thought
   * wants.
   */
  private pruneSelection(dp: LegalDecision, state: GameState): void {
    // A greyed card clicked open asks the same question, and its answer is
    // the reason on the decision (docs/meialua-ideas-design.md §4.6).
    const noted = this.selectedCard !== null && dp?.unplayable?.[this.selectedCard] !== undefined;
    if (this.selectedCard && !noted && !stillOffered(this.selectedCard, dp, state)) {
      this.selectedCard = null;
    }
    // THE ANSWERS BELONG TO ONE CARD ON ONE DECISION. Half-answering
    // Vessel's target and then clicking a different card — or the game
    // moving on — must not leave that answer filtering the next menu,
    // which would show a short list and silently hide the rest.
    if (this.selectedCard !== this.narrowFor) {
      this.narrowFor = this.selectedCard;
      this.playNarrow = {};
    }
  }

  /**
   * Answers given so far in the open card's stepped play menu, and the
   * card they were given about.
   *
   * PURE VIEW STATE, like `selectedCard` and the selection draft: a card
   * with more plays than fit on screen asks one question at a time
   * (docs/play-menu-steps-design.md), and narrowing submits nothing. The
   * final click sends an option id the engine has been offering all
   * along.
   */
  private playNarrow: Record<string, string> = {};
  private narrowFor: string | null = null;

  private repaint(): void {
    // FIRST, because ending the tutorial's script plays the game on and
    // repaints from inside this call: anything read before it is stale.
    const { dp, state } = readTable(this.transport, this.tutor, () => this.endTutorial());
    // Read the scroll positions BEFORE the markup that holds them is
    // thrown away — see `saveScroll`.
    this.saveScroll();
    this.saveHandMenu();
    const menuFocus = this.menuFocus();
    const selectionFocus = this.selectionFocus();
    this.pruneSelection(dp, state);
    // A draft belongs to one decision.
    if (this.selection?.seq !== dp?.seq) this.selection = null;
    // A Minimize belongs to one window (§3.10): forget it once the stack
    // would open another, or none.
    const winKey = stageWindowKey(state);
    if (this.stageWindowMin !== winKey) this.stageWindowMin = null;
    if (this.stageWindowSeen !== winKey) {
      this.stageWindowSeen = winKey;
      delete this.scrollTops["stagewin-body"];
    }
    for (const id of staleScrolls(this.listSeq, dp?.seq ?? null)) delete this.scrollTops[id];
    this.listSeq = dp?.seq ?? null;
    // The Hint panel and its pointer belong to one decision (§7.3).
    if (this.hintSeq !== (dp?.seq ?? null)) this.hintSeq = null;
    if (this.hintPick && this.hintPick.seq !== dp?.seq) this.hintPick = null;
    const hintsOn = this.settings.hints && (this.table.hints?.allowed() ?? true);
    // Learn to play (§8.3). `readTable` has already moved the script on.
    const tutorial =
      this.tutor?.view(dp, this.busy || this.isThinking() || this.waitingFor(dp) !== null) ?? null;
    const guard = guardNow(this.guardKeep, dp, Date.now(), this.settings.misclickGuard);
    this.guardKeep = guard.keep;
    // EVENT PLAYBACK (§3.2): queue the scenes since the last paint. With
    // the switch off the count still moves, so turning it on later never
    // replays the past.
    // A log that got shorter is another point in the game: the scene on
    // show hasn't happened in it.
    if (this.playback && state.eventLog.length < this.playback.seen) this.lastScene = null;
    this.playback = catchUp(this.playback, state);
    if (!this.settings.showEvents) {
      this.playback.queue = [];
      this.lastScene = null;
    }
    // THE REPORT VIEWER (§8.5) plays one step forward as events; a jump
    // (Back, Start, End) would otherwise queue the whole game's scenes.
    if (this.transport instanceof ReplayTransport && this.transport.lastMove !== "forward") {
      this.playback.queue = [];
      this.lastScene = null;
    }
    // CARD MOVEMENT (§3.5): where every card was, before the markup that
    // holds them is thrown away. Any slide still running ends here.
    endMotion();
    const moving = motionAllowed(this.settings.motion);
    const cardsBefore = moving ? snapshotCards(this.root) : null;
    // BLOOD AND POOL FLOW (§3.6): from the difference between this view and
    // the last one. The values are kept with the switch off too, so turning
    // it on never shows a stale change.
    const valuesNow = flowValues(state);
    const flows = flowsBetween(this.flowBefore, valuesNow);
    this.flowBefore = valuesNow;
    // SOUND (§11): from the same two views.
    const soundNow = soundSnap(state, this.handSeat());
    const cues = cuesBetween(this.soundBefore, soundNow);
    this.soundBefore = soundNow;
    // A spread stack (§3.4) closes again at the next decision.
    const seq = dp?.seq ?? -1;
    if (seq !== this.spreadSeq) {
      this.spreadSeq = seq;
      this.spreadStacks.clear();
    }
    const replay = this.replayBar(state);
    this.rememberHand(state);
    // Closes once nothing in that hand is known, and doesn't reopen later.
    const viewed = state.seats.find((s) => s.id === this.handViewOpen);
    if (!viewed?.hand.some((c) => c.name !== "")) this.handViewOpen = null;
    this.root.innerHTML = render({
      state,
      dp,
      replay,
      handSeat: replay?.handSeat ?? null,
      eventFilter: this.eventFilter,
      canUndo: this.transport.history?.canUndo() ?? false,
      canRewind: this.transport.history !== null,
      omniscient: this.transport instanceof LocalTransport && this.transport.isOmniscient,
      shared: this.shared(),
      rewind: this.rewindBannerNow(state),
      drops: (this.table.drops?.views() ?? []).map(dropBanner),
      connection: this.connectionNow(state),
      timeLeft: this.transport.timeLeft?.() ?? null,
      draw: this.table.draw?.view() ?? null,
      canOfferDraw: this.table.draw?.canOffer() ?? false,
      concedeTo: this.table.concession?.targets() ?? [],
      concedeOpen: this.concedeOpen,
      nudge: nudgeButton(this.table.nudge?.view() ?? null, this.table.localSeat ?? null),
      selectedCard: this.selectedCard,
      playNarrow: this.playNarrow,
      handOrder: this.handOrder[this.handSeat() ?? ""] ?? [],
      settingsOpen: this.settingsOpen,
      settingsTab: this.settingsTab,
      lookSettings: this.settings,
      keybinds: this.settings.keybinds,
      keyCapturing: this.keyCapturing,
      helpOpen: this.helpOpen,
      helpOpenSections: [...this.helpOpenSections],
      helpQuery: this.helpQuery,
      helpTab: this.judge.tab,
      judgeQuery: this.judge.query,
      judgeCanGoBack: this.judge.back.length > 0,
      autoPass:
        this.transport instanceof LocalTransport
          ? this.transport.autoPassSeats
          : this.settings.autoPass,
      ...(this.table.localSeat && !(this.transport instanceof ReplayTransport)
        ? { passSwitches: this.ownSwitches() }
        : {}),
      // The host, or a local game: a guest's transport has no switch.
      handPlaySwitch: this.transport instanceof LocalTransport,
      aiSeats:
        this.transport instanceof LocalTransport
          ? this.transport.agentSeats
          : this.settings.aiSeats,
      thinking: this.isThinking(),
      waitingFor: this.waitingFor(dp),
      notices: this.transport.notices?.() ?? [],
      finished: this.finished(),
      aiDelayMs:
        this.transport instanceof LocalTransport
          ? this.transport.aiDelay
          : this.settings.aiDelayMs,
      // The CONTROL reads the transport's value where there is one, like
      // the pacing above it — the panel must show what is actually being
      // enforced, not what this client last stored.
      passTimeoutMs:
        this.transport instanceof LocalTransport
          ? this.transport.passTimeout
          : this.settings.passTimeoutMs,
      // …and the COUNTDOWN is whatever the authority says is left, on
      // either side of the wire: a peer is told, and never counts for
      // itself.
      passClockMs: this.transport.passClockMs?.() ?? null,
      // The Wait button on it (§4.7): the authority says whether it is
      // still open; the bar draws it only in the deciding seat's own.
      passWait: this.transport.passWaitOpen?.() ?? false,
      cardTextPx: this.settings.cardTextPx,
      seatFaces: this.table.faces?.() ?? {},
      localSeat: this.table.localSeat ?? null,
      ashOpen: this.ashOpen,
      deckOpen: this.deckOpen,
      storeOpen: this.storeOpen,
      contestedOpen: this.contestedOpen,
      handViewOpen: this.handViewOpen,
      selection: selectionView(this.selection, dp),
      canLeave: this.table.onLeave !== undefined,
      canChat: this.table.say !== undefined,
      canModerate: this.table.moderate !== undefined,
      chatColor: this.table.chatColor?.() ?? DEFAULT_CHAT_COLOR,
      chatSettingsOpen: this.chatSettingsOpen,
      emojiOpen: this.emojiOpen,
      emojiCategory: this.emojiCategory,
      moderation: this.modOpen ? (this.table.moderate?.() ?? null) : null,
      alerts: this.settings.alerts,
      sound: this.settings.sound,
      volume: this.settings.volume,
      misclickGuard: this.settings.misclickGuard,
      guard: guard.remainingMs > 0 ? guard : null,
      menuOpen: this.menuOpen,
      cardSize: this.settings.cardSize,
      minimizedSeats: [...this.minimized],
      places: this.places,
      nudgedFrom: this.nudge !== null && this.nudge.seq === dp?.seq ? this.nudge.from : null,
      stageWindowMin: this.stageWindowMin,
      handMenuView: this.handMenuView,
      transferPlan: this.transferPlan,
      showEvents: this.settings.showEvents,
      waitForEvents: this.settings.waitForEvents,
      holdDecision: this.settings.waitForEvents && this.playback.queue.length > 0,
      spreadStacks: [...this.spreadStacks],
      motion: this.settings.motion,
      glow: this.settings.glow,
      tips: this.settings.tips,
      hintsSetting: this.settings.hints,
      hint:
        hintsOn && dp
          ? {
              // Derived on every paint while open, so it can't describe a
              // decision that has moved on.
              entries:
                this.hintSeq !== null ? hintsFor(state, dp, this.table.hints?.style(dp.seat) ?? "balanced") : null,
              picked: this.hintPick?.id ?? null,
            }
          : null,
      matOpen: this.matOpen,
      tutorial,
      listOpen: this.listOpen,
    });
    this.wire();
    this.drawScene();
    this.numberOptions();
    // Before anything that measures where a card is; the decision bar is
    // complete by now, so the table has its height.
    fitPlayfields(this.root, this.settings.cardSize);
    this.restoreScroll();
    this.revealPointed();
    this.restoreHandMenu();
    if (menuFocus) this.root.querySelector<HTMLElement>(`#${menuFocus}`)?.focus({ preventScroll: true });
    if (selectionFocus) {
      this.root
        .querySelector<HTMLElement>(`[data-selfocus="${CSS.escape(selectionFocus)}"]`)
        ?.focus({ preventScroll: true });
    }
    this.placeCardMenus();
    // Keep the event log pinned to the newest entry, unless the reader had
    // scrolled up (see `saveScroll`).
    const log = this.root.querySelector("#events");
    if (log) log.scrollTop = this.logPinned ? log.scrollHeight : this.logTop;
    // After the scroll is back, so a card is measured where it is drawn.
    if (cardsBefore) playMoves(this.root, cardsBefore);
    if (moving) playFlows(this.root, flows);
    if (this.settings.sound) {
      loadSounds();
      playCues(cues, this.settings.volume);
    }
    this.startPassClock();
    this.startRewindClock();
    this.startTimeClock();
    this.armConnectTimer();
    this.armGuardRelease(guard.remainingMs);
    this.alertIfNew(dp, state);
  }

  /**
   * The banner about the link to the host (§6.2), or null. Lost, rejoining
   * or failed once the transport says the connection is gone; "Connecting"
   * only while this client's own answer has gone unanswered past the limit,
   * never because the host has been quiet. A game that is already over in
   * the last state has none: the end-of-game prompt is not to be blocked.
   */
  private connectionNow(state: GameState): ConnectionBanner | null {
    const lost = this.transport.lost === true;
    const awaitingSince = this.transport.awaitingSince?.() ?? null;
    if (!lost && awaitingSince === null) return null;
    return connectionBanner({
      lost,
      rejoin: this.table.connection?.view() ?? null,
      awaitingSince,
      now: Date.now(),
      over: gameOver(state),
    });
  }

  /**
   * The one timer behind "Connecting to the host…": set for the moment the
   * oldest unanswered answer turns 1.5 s old, replaced by every repaint and
   * cleared when the answer comes. It repaints once and only if the answer
   * is still out, so a table that was left in the meantime is not drawn
   * over.
   */
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  private armConnectTimer(): void {
    this.clearConnectTimer();
    const since = this.transport.awaitingSince?.() ?? null;
    if (since === null || this.transport.lost === true) return;
    const wait = since + CONNECT_AFTER_MS - Date.now();
    // Already past it: this paint drew the banner.
    if (wait < 0) return;
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if ((this.transport.awaitingSince?.() ?? null) !== null) this.paint();
    }, wait + 1);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  /** The window this client minimized (§3.10, `stageWindowKey`), or null.
   *  This client's alone: no message, nothing saved. Forgotten by the first
   *  paint whose stack would open a different window, or none, so the
   *  next combat or vote opens full size. */
  private stageWindowMin: string | null = null;

  /** What the table has seen of the log and the scenes still to play
   *  (§3.2). Null until the first paint, which queues nothing. */
  private playback: Playback | null = null;
  /** The timer showing the scene at the head of the queue, and which scene
   *  it is for: a repaint draws the banner again but must not restart the
   *  scene's time, or a busy table would never move past it. */
  private sceneTimer: ReturnType<typeof setTimeout> | null = null;
  private sceneTimerFor: Scene | null = null;

  /** Fill the banner with the scene at the head of the queue, without
   *  repainting the table, and time it. */
  private drawScene(): void {
    const el = this.root.querySelector<HTMLElement>("#playback");
    const queue = this.playback?.queue ?? [];
    const scene = queue[0];
    // The last scene stays on show, without Skip, once the queue is empty.
    if (scene) this.lastScene = scene;
    const shown = scene ?? this.lastScene;
    if (el && shown) {
      const waiting = Math.max(0, queue.length - 1);
      const skip = waiting > 0 || (scene !== undefined && this.settings.waitForEvents);
      el.innerHTML = sceneBannerMarkup(shown, waiting, skip);
      el.querySelector("#pb-continue")?.addEventListener("click", () => this.skipScenes());
    }
    if (!scene) {
      if (this.sceneTimer !== null) clearTimeout(this.sceneTimer);
      this.sceneTimer = null;
      this.sceneTimerFor = null;
      return;
    }
    if (this.sceneTimerFor === scene) return;
    if (this.sceneTimer !== null) clearTimeout(this.sceneTimer);
    this.sceneTimerFor = scene;
    this.sceneTimer = setTimeout(() => {
      this.sceneTimer = null;
      this.sceneTimerFor = null;
      this.playback?.queue.shift();
      this.afterScenes();
    }, sceneMs(scene, queue.length - 1));
  }

  /** The newest scene shown, kept after the queue empties. View state. */
  private lastScene: Scene | null = null;

  /** Skip: jump to the newest scene and end the queue. */
  private skipScenes(): void {
    if (this.playback) {
      this.lastScene = this.playback.queue.at(-1) ?? this.lastScene;
      this.playback.queue = [];
    }
    this.afterScenes();
  }

  /** Show the next scene, or, once the queue is empty and the decision was
   *  being held for it, repaint so the buttons appear. */
  private afterScenes(): void {
    if ((this.playback?.queue.length ?? 0) === 0 && this.settings.waitForEvents) this.paint();
    else this.drawScene();
  }

  /** Whose area is open full width (§3.9), or null. View state. */
  private matOpen: string | null = null;

  /**
   * The Hint panel (§7.3), as the decision `seq` it was opened on, and the
   * option a hint points at, on its `seq`. Keyed to the decision so both
   * close the moment it moves on: view state, never a stored answer.
   */
  private hintSeq: number | null = null;
  private hintPick: { seq: number; id: string } | null = null;

  /** The amounts at the last paint (§3.6), or null before the first. */
  private flowBefore: Map<string, number> | null = null;

  /** What the sounds follow, at the last paint (§11), or null before the
   *  first. Kept with Sound off too, so turning it on replays nothing. */
  private soundBefore: SoundSnap | null = null;

  /** Stacks of copies the player clicked open (§3.4), by first copy, and
   *  the decision they were opened on. View state only. */
  private readonly spreadStacks = new Set<string>();
  private spreadSeq = -1;

  /** The transfer plan being made (§4.2), or null. View state: nothing
   *  reaches the engine until Confirm sends its steps one by one. */
  private transferPlan: TransferPlan | null = null;

  /** Send the plan's steps, one `choose()` each, and say where it stopped
   *  if a step had stopped being offered. */
  private confirmPlan(): void {
    const plan = livePlan(this.transferPlan, this.transport.decision());
    this.transferPlan = null;
    if (!plan || this.isThinking()) {
      this.paint();
      return;
    }
    this.setBusy(true);
    void runPlan(plan.steps, plan.seat, this.transport)
      .then((r) => {
        if (r.stopped !== null) {
          const name = this.transport
            .view()
            .seats.flatMap((s) => s.uncontrolled)
            .find((u) => r.stopped?.endsWith(`:${u.card.id}`))?.card.name;
          void tell({
            title: "Not all transfers were sent",
            body: `Sent ${r.sent} of ${plan.steps.length} transfers. Stopped at ${
              name ?? r.stopped
            }: that transfer is no longer offered.`,
          });
        }
      })
      .catch((err: unknown) => {
        void tell({ title: "Rejected a planned transfer", body: (err as Error).message });
        this.paint();
      })
      .finally(() => this.setBusy(false));
  }

  /** When the misclick guard on the decision on screen started (§4.3).
   *  Kept across repaints, like scroll, so a repaint never restarts it. */
  private guardKeep: GuardKeep | null = null;
  private guardTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Hand the held button back when the guard runs out.
   *
   * IT DOES NOT REPAINT, for the pass clock's reason: a repaint throws
   * away a drag in progress and the open panels, and nothing about the
   * table changed. It touches only the buttons the guard marked, and
   * leaves them disabled if a submit is in flight.
   */
  private armGuardRelease(remainingMs: number): void {
    if (this.guardTimer !== null) clearTimeout(this.guardTimer);
    this.guardTimer = null;
    if (remainingMs <= 0) return;
    this.guardTimer = setTimeout(() => {
      this.guardTimer = null;
      for (const btn of Array.from(
        this.root.querySelectorAll<HTMLButtonElement>("#decision button[data-guard], #sel-confirm[data-guard]"),
      )) {
        delete btn.dataset["guard"];
        btn.disabled = this.busy;
        btn.querySelector(".guardbar")?.remove();
      }
    }, remainingMs);
  }

  /**
   * The seq of the last decision this client could answer, for §5.1's
   * alerts. NULL UNTIL THE FIRST PAINT: the decision on the table when the
   * screen opens is one the player is already looking at. After that it
   * is -1 while nothing of theirs has come yet.
   */
  private alertSeq: number | null = null;

  /**
   * Tell the player the table is waiting for them, if a NEW decision has
   * come to this client (docs/meialua-ideas-design.md §5.1).
   *
   * "This client may answer it" is the same test the decision bar uses:
   * not a bot's pause and not a remote player's seat. A peer is sent no
   * decision that is not theirs, and a spectator none at all, so neither
   * needs a rule of its own here.
   */
  private alertIfNew(dp: LegalDecision, state: GameState): void {
    const mine = dp && !this.isThinking() && this.waitingFor(dp) === null ? dp : null;
    const turn = state.frames.find((f) => f.kind === "turn");
    const kinds = alertFor(this.alertSeq, mine, typeof document !== "undefined" && document.hidden, {
      turnSeat: turn && turn.kind === "turn" ? turn.seat : null,
      alerts: this.settings.alerts,
      sound: this.settings.sound,
    });
    if (mine) this.alertSeq = mine.seq;
    else if (this.alertSeq === null) this.alertSeq = -1;
    if (kinds.includes("tone")) playCues(["decision"], this.settings.volume);
    if (kinds.includes("title")) startTitleBlink();
  }

  /** Who nudged this player, and about which decision (`dp.seq`): the
   *  bottom bar says so until that decision is answered. */
  private nudge: { from: string; seq: number } | null = null;

  /** Somebody nudged this player (§5.2): the bottom bar says who, and the
   *  §5.1 alert plays with the Alerts switch not asked — a person asked for
   *  it. The chime plays only while Sound is on (§11.2): every sound is
   *  under that one switch. */
  private nudged(from: string): void {
    const seq = this.transport.decision()?.seq;
    if (seq !== undefined) {
      this.nudge = { from, seq };
      this.paint();
    }
    if (this.settings.sound) playCues(["decision"], this.settings.volume);
    if (typeof document !== "undefined" && document.hidden) startTitleBlink();
  }

  /**
   * The Nudge button is drawn hidden until the decision has been open 20
   * seconds; this shows it then, without a repaint. Replaced on every
   * paint, which draws the button afresh.
   */
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null;

  private armNudge(): void {
    if (this.nudgeTimer !== null) clearTimeout(this.nudgeTimer);
    this.nudgeTimer = null;
    const btn = this.root.querySelector<HTMLButtonElement>("button.nudge[data-due]");
    if (!btn) return;
    btn.addEventListener("click", () => {
      btn.disabled = true;
      this.table.nudge?.nudge();
    });
    if (!btn.hidden) return;
    const show = (): void => {
      this.nudgeTimer = null;
      btn.hidden = false;
    };
    const wait = Number(btn.dataset.due) - Date.now();
    if (wait <= 0) show();
    else this.nudgeTimer = setTimeout(show, wait);
  }

  private rewindBannerNow(state: GameState) {
    const view = this.table.rewind?.view() ?? null;
    return view ? rewindBanner(view, Date.now(), state.eventLog.length) : null;
  }

  /**
   * The rewind request's countdown, ticking one text node as the pass
   * clock's does — never a repaint. Self-stopping when the banner goes.
   */
  private rewindTicker: ReturnType<typeof setInterval> | null = null;

  private startRewindClock(): void {
    if (this.rewindTicker !== null) {
      clearInterval(this.rewindTicker);
      this.rewindTicker = null;
    }
    const drops = this.root.querySelectorAll<HTMLElement>(".dropclock[data-ends]");
    if (!this.table.rewind?.view() && drops.length === 0) return;
    this.rewindTicker = setInterval(() => {
      const digits = this.root.querySelector<HTMLElement>("#rewindclock b");
      const view = this.table.rewind?.view() ?? null;
      // A dropped seat's clock (§6.1) ticks the same way, from the
      // deadline its banner was drawn with.
      const clocks = this.root.querySelectorAll<HTMLElement>(".dropclock[data-ends]");
      if ((!digits || !view) && clocks.length === 0) {
        if (this.rewindTicker !== null) clearInterval(this.rewindTicker);
        this.rewindTicker = null;
        return;
      }
      if (digits && view) {
        digits.textContent = `${Math.max(0, Math.ceil((view.expiresAt - Date.now()) / 1000))}s`;
      }
      clocks.forEach((clock) => {
        const b = clock.querySelector("b");
        if (b) b.textContent = clockText(Number(clock.dataset.ends) - Date.now());
      });
    }, 250);
  }

  /**
   * The time limit's chip and the draw offer's countdown (§9.4.4, §9.4.5),
   * ticked as the pass clock is: one text node each, never a repaint.
   * Self-stopping when neither is on the screen. Time running out repaints
   * on its own, because calling time changes the game.
   */
  private timeTicker: ReturnType<typeof setInterval> | null = null;

  private startTimeClock(): void {
    if (this.timeTicker !== null) clearInterval(this.timeTicker);
    this.timeTicker = null;
    const tick = (): void => {
      const chip = this.root.querySelector<HTMLElement>("#timelimit b");
      const draw = this.root.querySelector<HTMLElement>("#drawclock");
      const left = this.transport.timeLeft?.() ?? null;
      if ((!chip || !left) && !draw) {
        if (this.timeTicker !== null) clearInterval(this.timeTicker);
        this.timeTicker = null;
        return;
      }
      if (chip && left && left.running && left.ms > 0) chip.textContent = clockFace(left.ms);
      const b = draw?.querySelector("b");
      if (draw && b) {
        b.textContent = `${Math.max(0, Math.ceil((Number(draw.dataset.ends) - Date.now()) / 1000))}s`;
      }
    };
    if (!this.root.querySelector("#timelimit, #drawclock")) return;
    this.timeTicker = setInterval(tick, 250);
  }

  /**
   * The live pass countdown.
   *
   * IT DOES NOT REPAINT. A repaint is `innerHTML =` on the whole table and
   * throws away every scroll position, the magnified card and the panel
   * that is open — costs this screen already pays on a real change and
   * has machinery to undo, but paying them once a second for a number
   * ticking down would be a table that could not be read while the clock
   * ran. So this touches exactly one text node, and the markup around it
   * stays render.ts's (docs/pass-timeout-design.md §5).
   *
   * Self-stopping: when the chip is gone — a new decision, the clock
   * turned off, or the shell having replaced this whole screen — there is
   * nothing to tick and the interval clears itself. Nothing else has to
   * remember to tear it down.
   */
  private passTicker: ReturnType<typeof setInterval> | null = null;

  private startPassClock(): void {
    if (this.passTicker !== null) {
      clearInterval(this.passTicker);
      this.passTicker = null;
    }
    if (this.transport.passClockMs?.() == null) return;
    // Four times a second: fast enough that the seconds fall when they
    // should, slow enough to cost nothing.
    this.passTicker = setInterval(() => this.tickPassClock(), 250);
  }

  private tickPassClock(): void {
    const chip = this.root.querySelector<HTMLElement>("#passclock");
    const digits = chip?.querySelector("b");
    const ms = this.transport.passClockMs?.() ?? null;
    if (!chip || !digits || ms === null) {
      if (this.passTicker !== null) clearInterval(this.passTicker);
      this.passTicker = null;
      // The chip is stale markup from the last paint if the clock has
      // stopped but the node is still there — a repaint is coming (the
      // pass itself emits), so it is left alone rather than half-erased.
      return;
    }
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    digits.textContent = `${seconds}s`;
    chip.classList.toggle("urgent", seconds <= 5);
  }

  /**
   * WHERE EACH SCROLLING PANEL WAS, kept across a repaint.
   *
   * The screen is re-rendered whole on every change — that is the model,
   * and it is what removes stale-view bugs — but `innerHTML =` throws away
   * the elements and every scroll position with them. On a table taller
   * than the window that meant scrolling down, clicking anything at all,
   * and being thrown back to the top by the repaint the click caused
   * (owner report 2026-09-07).
   *
   * Keyed by element id, so a panel that is not on screen this time
   * simply keeps its last position for when it comes back. The event log
   * is deliberately NOT in here: it is pinned to the newest line, which is
   * a different rule and the one it already had.
   */
  private readonly scrollTops: Record<string, { top: number; left: number }> = {};
  private static readonly SCROLLED = [
    "table",
    "decision",
    "picks",
    "picker-grid",
    "choice-list",
    "sel-rows",
    "hint-panel",
    "stagewin-body",
    "chatlines",
  ];
  /** The window (`stageWindowKey`) the last paint was for: another combat
   *  or vote starts at the top, not where the last one was scrolled to. */
  private stageWindowSeen: string | null = null;
  /** The decision (`dp.seq`) the choice lists were last painted for. */
  private listSeq: number | null = null;

  private saveScroll(): void {
    for (const id of DebugApp.SCROLLED) {
      const el = this.root.querySelector<HTMLElement>(`#${id}`);
      if (el) this.scrollTops[id] = { top: el.scrollTop, left: el.scrollLeft };
    }
    for (const [seat, body] of this.playfieldBodies()) this.playfieldTops.set(seat, body.scrollTop);
    // THE LOG KEEPS ITS PLACE while you are scrolled up to read it (§7.2).
    // It used to be pinned to the newest line on every repaint, so a bot's
    // move threw a reader back to the bottom. Pinned only when it was
    // already at the bottom, within a few pixels.
    const log = this.root.querySelector<HTMLElement>("#events");
    if (log) {
      this.logPinned = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      this.logTop = log.scrollTop;
    }
  }

  /** Whether the log was at its newest line at the last repaint, and where
   *  it was scrolled to when it was not. */
  private logPinned = true;
  private logTop = 0;

  private restoreScroll(): void {
    for (const id of DebugApp.SCROLLED) {
      const el = this.root.querySelector<HTMLElement>(`#${id}`);
      const at = this.scrollTops[id];
      if (!el || !at) continue;
      el.scrollTop = at.top;
      el.scrollLeft = at.left;
    }
    for (const [seat, body] of this.playfieldBodies()) body.scrollTop = this.playfieldTops.get(seat) ?? 0;
  }

  /** How far each seat's playfield is scrolled. */
  private readonly playfieldTops = new Map<string, number>();

  private playfieldBodies(): Array<[string, HTMLElement]> {
    return Array.from(this.root.querySelectorAll<HTMLElement>("#table .mat[data-seat] > .pfbody")).map(
      (body) => [body.parentElement!.dataset["seat"]!, body],
    );
  }

  /** The table cards last scrolled to: the one that a hint or the tutorial
   *  points at, and the open one. */
  private revealed: { hinted?: string | undefined; selected?: string | undefined } = {};

  /** Scroll such a card into view once, so the player can still scroll away. */
  private revealPointed(): void {
    for (const mark of ["hinted", "selected"] as const) {
      const tile = this.root.querySelector<HTMLElement>(`#table [data-tcard].${mark}`);
      const id = tile?.dataset["tcard"];
      if (tile && id !== this.revealed[mark]) revealCard(tile);
      this.revealed[mark] = id;
    }
  }

  /**
   * Hover magnifier: any card scan shows full size, with its rules text.
   * Delegated from the root and attached ONCE in the constructor — `wire()`
   * runs on every repaint, and these listeners sit on the root element,
   * which survives `innerHTML =`, so wiring them there would stack up a new
   * set every render.
   */
  private wireZoom(): void {
    const panel = (): HTMLDivElement | null =>
      this.root.querySelector<HTMLDivElement>("#zoom");

    // THE PREVIEW GETS OUT OF THE WAY THE MOMENT YOU GRAB A CARD. It is
    // a full-size card that follows the pointer, so while dragging one it
    // covers the very targets being dragged at. `mousedown` rather than
    // `dragstart` because the panel is in the way from the press, not from
    // the moment the browser decides a drag has begun.
    const hide = (): void => {
      this.holding = true;
      const p = panel();
      if (p) p.hidden = true;
    };
    this.root.addEventListener("mousedown", hide);
    this.root.addEventListener("dragstart", hide);
    // Released: hovering shows the preview again.
    const release = (): void => {
      this.holding = false;
    };
    this.root.addEventListener("mouseup", release);
    this.root.addEventListener("dragend", release);
    this.root.addEventListener("drop", release);
    // THE BELT AND BRACES, and it is the one that actually fixed it.
    // After a hand card is dropped the element that was grabbed has been
    // re-rendered, so `dragend` fires on a node that is no longer in the
    // tree and never reaches this listener — leaving `holding` true and
    // the preview off until the next unrelated click (owner report:
    // "after I move a card in my hand, the previews don't show up until I
    // click somewhere else"). No button down means nothing is held,
    // whatever events did or did not arrive.
    this.root.addEventListener("mousemove", (ev) => {
      if (ev.buttons === 0) this.holding = false;
    });

    this.root.addEventListener("mouseover", (ev) => {
      // ANY element carrying `data-zoom`, not just a scan: card names in
      // the game log and in a deck list carry it too, so one handler
      // serves the table, the log and the lists.
      const target = (ev.target as HTMLElement).closest<HTMLElement>("[data-zoom]");
      const p = panel();
      if (!target || !p || this.holding) return;
      if (this.menuCovers(target)) {
        this.hovering = null;
        p.hidden = true;
        return;
      }
      const img = p.querySelector("img");
      const text = p.querySelector<HTMLDivElement>(".zoomtext");
      const name = p.querySelector<HTMLDivElement>(".zoomname");
      if (!img || !text) return;
      // A scan says its name in `alt`; a text reference in `data-name`.
      const cardName =
        target.dataset["name"] ?? (target as HTMLImageElement).alt ?? "";
      img.src = target.dataset["zoom"] ?? "";
      // A hand card may have text and no scan (hand-play §9, step 3).
      img.hidden = !target.dataset["zoom"];
      text.textContent = cardText(cardName) ?? "";
      // How many rulings it has (§8.1). The first hover starts the
      // download, so that card shows its count from the next hover.
      const rulings = p.querySelector<HTMLDivElement>(".zoomrulings");
      if (rulings) rulings.textContent = zoomRulingsLine(cardName, rulingsNow());
      this.hovering = { zoom: target.dataset["zoom"] ?? "", name: cardName };
      // THE NAME FADES (owner request). It answers "what is this?" in the
      // first second and is clutter after that — the scan underneath says
      // the same thing permanently. Removing and re-adding the class
      // restarts the CSS animation, which is what makes it fade again for
      // the NEXT card rather than only for the first one hovered; the
      // reflow read between the two is what forces that restart.
      if (name && name.textContent !== cardName) {
        name.textContent = cardName;
        name.classList.remove("fading");
        void name.offsetWidth;
        name.classList.add("fading");
      }
      p.hidden = false;
      // A repaint can put a card under a still pointer: no mousemove follows
      // to place the panel, and it would sit in the top-left corner.
      this.pointer = { x: ev.clientX, y: ev.clientY };
      this.positionPreview(p);
    });
    this.root.addEventListener("mouseout", (ev) => {
      const target = (ev.target as HTMLElement).closest("[data-zoom]");
      const p = panel();
      if (!target || !p) return;
      this.hovering = null;
      p.hidden = true;
      // Forget which card it was, so coming BACK to the same one shows
      // its name again rather than a label that has already faded.
      const name = p.querySelector<HTMLDivElement>(".zoomname");
      if (name) name.textContent = "";
    });
    // Follow the pointer, but keep the panel on screen.
    this.root.addEventListener("mousemove", (ev) => {
      this.pointer = { x: ev.clientX, y: ev.clientY };
      const p = panel();
      if (!p || p.hidden) return;
      if (this.holding) {
        p.hidden = true;
        return;
      }
      this.positionPreview(p);
    });
  }

  /** The preview would cover the menu open on this same card. */
  private menuCovers(target: HTMLElement): boolean {
    return menuHidesPreview<Node>(target, Array.from(this.root.querySelectorAll<HTMLElement>(".playmenu")));
  }

  /**
   * Where the magnifier sits for the pointer's CURRENT position.
   *
   * ONE PLACE, because the panel is positioned from two: the `mousemove`
   * that makes it follow the pointer, and the repaint that has to put it
   * back. `.zoom` is `position: fixed` with no `left`/`top` of its own, so
   * a panel that is shown without being placed lands in the top-left
   * corner of the window — which is exactly what a repaint did, on every
   * game tick, to a preview the player was reading (owner report,
   * 2026-09-17). `restorePreview` restored the CARD and not the PLACE.
   *
   * It reads `this.pointer` rather than taking coordinates, so there is
   * no call site that can pass the wrong ones.
   */
  private positionPreview(p: HTMLDivElement): void {
    const pad = 16;
    const w = p.offsetWidth || 300;
    const h = p.offsetHeight || 460;
    const x = Math.min(this.pointer.x + pad, window.innerWidth - w - pad);
    const y = Math.min(Math.max(pad, this.pointer.y - h / 2), window.innerHeight - h - pad);
    p.style.left = `${Math.max(pad, x)}px`;
    p.style.top = `${Math.max(pad, y)}px`;
  }

  /**
   * True while the authority is holding an AI's move back so it can be
   * watched. The decision on the table is that AI's, so the whole screen
   * goes read-only for the length of the pause.
   */
  /**
   * The action bar's option buttons, in the order they are drawn.
   *
   * A button the MISCLICK GUARD holds is still in the list (§4.3). The
   * numbers drawn on the buttons are fixed at paint, and the guard ends
   * without a repaint, so leaving it out would shift every number by one
   * the moment it came back — key 1 pressing No block where the button
   * said Block. And the primary key must still SEE the Pass it would
   * press, or with one block left it would press the block instead.
   * `onKey` refuses a disabled target, which is what makes keys wait.
   *
   * NONE while the hand play menu has a search box. Its buttons change with
   * the open category and the search, and a click on a result leaves the
   * box: the next word typed would press them, and Space would press Done
   * whenever a search matched nothing.
   */
  private optionButtons(): HTMLButtonElement[] {
    if (this.root.querySelector("#handmenu-search")) return [];
    return Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("#decision button.opt[data-opt]"),
    ).filter((b) => !b.disabled || b.dataset["guard"] !== undefined);
  }

  /**
   * A number on each of the first nine options when there is a real
   * choice between them — the keys `option1`…`option9` press. Added to the
   * DOM after the paint rather than in `render.ts`, because which key a
   * number means is this client's preference, not part of the table.
   */
  private numberOptions(): void {
    const buttons = this.optionButtons();
    if (buttons.length < 2) return;
    const binds = this.settings.keybinds;
    buttons.slice(0, 9).forEach((b, i) => {
      const key = binds[`option${i + 1}` as KeyAction];
      if (!key) return;
      const tag = document.createElement("span");
      tag.className = "kbdhint";
      tag.textContent = key;
      b.prepend(tag);
    });
  }

  /** The seats whose mats are minimized. View state, for this table only. */
  private readonly minimized = new Set<string>();

  /** Where each card sits in its section (docs/still-table-design.md §2).
   *  View state, for this table only. */
  private readonly places: Places = new Map();

  /** Size the mats again without a repaint. */
  refit(): void {
    fitPlayfields(this.root, this.settings.cardSize);
    this.placeCardMenus();
  }

  /** The minimize buttons and the card sizes. Both act in place, so the
   *  Menu stays open and sizes can be compared. */
  private wirePlayfields(): void {
    for (const button of Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-pfmin]"))) {
      button.addEventListener("click", (ev) => {
        const seat = button.dataset["pfmin"] ?? "";
        const mini = !this.minimized.has(seat);
        if (mini) this.minimized.add(seat);
        else this.minimized.delete(seat);
        button.closest(".mat")?.classList.toggle("mini", mini);
        const { text, title } = minimizeLabel(mini);
        button.textContent = text;
        button.title = title;
        button.setAttribute("aria-label", title);
        button.setAttribute("aria-expanded", String(!mini));
        // A mouse click leaves no focus, so the next Space still passes.
        if (ev.detail > 0) button.blur();
        this.refit();
      });
    }
    const sizes = Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-pfsize]"));
    for (const button of sizes) {
      button.addEventListener("click", (ev) => {
        const size: CardSize = CARD_SIZES.find((c) => c.id === button.dataset["pfsize"])?.id ?? "auto";
        this.settings.cardSize = size;
        // Over the stored blob, not this table's copy, which Learn to play
        // holds changed in memory.
        saveSettings({ ...loadSettings(), cardSize: size });
        for (const b of sizes) b.setAttribute("aria-pressed", String(b === button));
        if (ev.detail > 0) button.blur();
        this.refit();
      });
    }
  }

  /** The header's Menu is open. Kept here, so a repaint keeps it open. */
  private menuOpen = false;

  /** The id of the focused Menu button, or null: the repaint gives its new
   *  self the focus back. */
  private menuFocus(): string | null {
    const el = typeof document === "undefined" ? null : document.activeElement;
    return el && this.root.contains(el) && el.closest(".tmwrap") ? el.id : null;
  }

  /** Open or close the Menu in place: no repaint, which would replace the
   *  button being clicked. */
  private setMenu(open: boolean): void {
    this.menuOpen = open;
    const panel = this.root.querySelector<HTMLElement>("#tmenu");
    if (panel) panel.hidden = !open;
    this.root.querySelector("#menu-btn")?.setAttribute("aria-expanded", String(open));
  }

  /**
   * A pop-up opened from the Menu, which has closed under it. A keyboard
   * player was left on **Menu**; a repaint while the pop-up was up has
   * replaced that button, so the new one gets the focus.
   */
  private async overMenu<T>(open: () => Promise<T>): Promise<T> {
    const onMenu = typeof document !== "undefined" && document.activeElement?.id === "menu-btn";
    const answer = await open();
    if (onMenu) this.root.querySelector<HTMLElement>("#menu-btn")?.focus({ preventScroll: true });
    return answer;
  }

  /**
   * Menu and its items. A mouse click leaves no focus behind (`detail` is 0
   * for the keyboard), so the next Space still passes; a keyboard player
   * keeps their place, on **Menu** once they have chosen.
   */
  private wireMenu(): void {
    const button = this.root.querySelector<HTMLButtonElement>("#menu-btn");
    button?.addEventListener("click", (ev) => {
      this.setMenu(!this.menuOpen);
      if (ev.detail > 0) button.blur();
    });
    const panel = this.root.querySelector<HTMLElement>("#tmenu");
    // Capture: closed before the item's own handler runs, which may repaint.
    // A disabled item sends no click, so the Menu stays open on it.
    panel?.addEventListener(
      "click",
      (ev) => {
        const target = ev.target as Element;
        // A card size leaves the Menu open (`wirePlayfields`).
        if (!target.closest("button") || target.closest("[data-pfsize]")) return;
        const hadFocus = panel.contains(document.activeElement);
        this.setMenu(false);
        if (!hadFocus) return;
        if (ev.detail > 0) (document.activeElement as HTMLElement).blur();
        else button?.focus({ preventScroll: true });
      },
      true,
    );
  }

  /** A real click outside the Menu closes it. A shortcut's own click isn't
   *  trusted, so passing priority by key leaves the Menu as it was. */
  onClickAway(ev: Event): void {
    if (!this.menuOpen || !ev.isTrusted) return;
    if ((ev.target as Element | null)?.closest?.(".tmwrap")) return;
    this.setMenu(false);
  }

  /** Close the open hand, and put the focus back on the button for it. */
  private closeHandView(): void {
    const seat = this.handViewOpen;
    this.handViewOpen = null;
    this.paint();
    this.root
      .querySelector<HTMLElement>(`[data-handview="${CSS.escape(seat ?? "")}"]`)
      ?.focus({ preventScroll: true });
  }

  /**
   * A shortcut. It presses a button of this table and nothing else, so it
   * can never do what a click could not (keybinds.ts).
   */
  onKey(ev: KeyboardEvent): void {
    if (!this.root.isConnected) return;
    const inMenu = (ev.target as Element | null)?.closest?.(".tmwrap") != null;
    // Escape closes the Menu and does nothing else.
    if (this.menuOpen && ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      this.setMenu(false);
      if (inMenu) this.root.querySelector<HTMLElement>("#menu-btn")?.focus({ preventScroll: true });
      return;
    }
    // Escape closes a hand that is being looked at.
    if (this.handViewOpen !== null && ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeHandView();
      return;
    }
    // Space and Enter on a focused Menu button press that button, and so
    // on the button that opens or closes a hand, and in the selection panel.
    const pressesItself =
      (ev.target as Element | null)?.closest?.("[data-handview], #handview, [data-selfocus]") != null;
    if ((inMenu || pressesItself) && (ev.key === " " || ev.key === "Enter")) return;
    if (!this.root.querySelector("#decision")) return;
    if (ev.repeat || typingIn(ev.target)) return;
    // While the tutorial's script runs, only its panel answers (§8.3).
    if (this.tutor) return;
    const name = keyName(ev);
    if (name === null) return;
    const action = actionForKey(this.settings.keybinds, name);
    if (action === null) return;
    let target: HTMLElement | null = null;
    if (action === "primary") {
      const buttons = this.optionButtons();
      const id = primaryOption(buttons.map((b) => b.dataset["opt"] ?? ""));
      target = buttons.find((b) => b.dataset["opt"] === id) ?? null;
    } else if (action.startsWith("option")) {
      target = this.optionButtons()[Number(action.slice(6)) - 1] ?? null;
    } else {
      target = this.root.querySelector<HTMLButtonElement>(KEY_BUTTONS[action] ?? "");
    }
    if (!target || (target as HTMLButtonElement).disabled) return;
    // A handled key does not also scroll the page or type into anything.
    ev.preventDefault();
    target.click();
  }

  /**
   * The report viewer's bar (§8.5), or null on any other table. The hand
   * shown is the one the viewer picked; until they pick, it follows the
   * seat that decides next, as a hotseat table's strip follows the turn.
   */
  private replayBar(state: GameState): ReplayBarView | null {
    const t = this.transport;
    if (!(t instanceof ReplayTransport)) return null;
    const seats = state.seats.map((s) => s.id);
    const report = this.table.report;
    return {
      position: t.position,
      total: t.total,
      still: t.still,
      next: t.nextMove(),
      failure: t.failure,
      description: report?.description ?? "",
      platformVersion: report?.platformVersion ?? PLATFORM_VERSION,
      createdAt: report?.createdAt ?? "",
      ...(report?.category ? { category: report.category } : {}),
      seats: t.still ? [] : seats,
      handSeat: this.viewHand ?? t.nextSeat() ?? this.table.localSeat ?? seats[0] ?? null,
    };
  }

  /** The hand the report viewer picked to show, or null to follow the turn. */
  private viewHand: string | null = null;

  private isThinking(): boolean {
    return this.transport instanceof LocalTransport && this.transport.isThinking;
  }

  /** Submit an option id, with the in-flight guard and error surfacing. */
  private submit(id: string): void {
    if (this.isThinking()) return;
    this.selectedCard = null;
    this.transferPlan = null;
    this.setBusy(true);
    this.sendAnswer(id);
  }

  /**
   * Hand the answer to the transport and watch for it to come back. A guest's
   * answer that is still out after 1.5 s says "Connecting" (§6.2), and
   * nothing repaints in the meantime, so the timer is set here, not left to
   * the next sync.
   */
  private sendAnswer(id: string): void {
    void this.transport
      .choose(id)
      .catch((err: unknown) => this.answerFailed(id, err))
      .finally(() => this.answered());
    this.armConnectTimer();
  }

  /**
   * An answer the host refused, or that never got there. A lost connection
   * is on the banner already (§6.2); a dialog over it would only be in the
   * way, and its title blames the option.
   */
  private answerFailed(id: string, err: unknown): void {
    if (this.transport.lost !== true) {
      void tell({ title: `Rejected "${id}"`, body: (err as Error).message });
    }
    this.paint();
  }

  /** An answer came back, either way: nothing is in flight now. */
  private answered(): void {
    this.clearConnectTimer();
    this.setBusy(false);
  }

  /**
   * Cards in hand: click one to select it (its legal plays appear on the
   * card), or drag it. The menu opens for ONE legal play as readily as for
   * five: a click is "show me what this would do", never "do it".
   *
   * DRAGGING MEANS TWO THINGS, told apart by where the card lands: onto a
   * minion or a player mat it plays the card, onto another hand card it
   * sorts your hand. So every card is draggable, playable or not — sorting
   * is something a player does constantly, including on decisions where
   * nothing at all is playable.
   */
  private wireHand(): void {
    // The hand on screen during an AI's pause is the AI's, face down. It is
    // not the watcher's to play, and not theirs to sort either.
    if (this.isThinking()) return;
    const dp = this.transport.decision();
    const byCard = playsByCard(dp);
    const handIds = this.renderedHandIds();

    for (const slot of Array.from(this.root.querySelectorAll<HTMLElement>(".handslot"))) {
      const cardId = slot.dataset["card"];
      if (!cardId) continue;
      const plays = byCard.get(cardId) ?? [];

      if (plays.length > 0) {
        slot.addEventListener("click", (ev) => {
          // A click inside the open menu is the menu's business.
          if ((ev.target as HTMLElement).closest(".playmenu")) return;
          // ALWAYS the menu, even for a single play. Resolving a lone
          // option on the click saved a click and cost the player the
          // chance to read what they were about to do — and a card's one
          // legal play is often not the one they had in mind (a mode they
          // cannot afford, a target they did not expect). The click means
          // "show me", never "do it".
          this.selectedCard = this.selectedCard === cardId ? null : cardId;
          this.paint();
        });
      } else if (dp?.unplayable?.[cardId]) {
        // A greyed card says why it can't be played; a second click hides
        // the note (docs/meialua-ideas-design.md §4.6). Only the deciding
        // seat's hand has reasons, so another seat's card stays inert.
        slot.addEventListener("click", () => {
          this.selectedCard = this.selectedCard === cardId ? null : cardId;
          this.paint();
        });
      }

      slot.addEventListener("dragstart", (ev) => {
        const dt = (ev as DragEvent).dataTransfer;
        if (!dt) return;
        dt.setData("text/plain", cardId);
        dt.effectAllowed = "move";
        this.root.classList.add("dragging");
        slot.classList.add("dragsource");
        // Light up only the targets this card can legally be played at.
        // An unplayable card lights nothing, and can still be sorted.
        // By-hand options light nothing beside built ones; alone, their
        // targets open the menu.
        const built = builtPlays(plays);
        for (const t of this.dropTargetsFor(built.length > 0 ? built : plays)) t.classList.add("droptarget");
      });
      slot.addEventListener("dragend", () => this.clearDragMarks());

      // Sorting: drop a card on another hand card to put it there. The
      // pointer's side of the target decides before-or-after, so a card can
      // be dropped at either end of the hand.
      slot.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        const after = this.isAfter(ev as DragEvent, slot);
        slot.classList.toggle("insert-before", !after);
        slot.classList.toggle("insert-after", after);
      });
      slot.addEventListener("dragleave", () => {
        slot.classList.remove("insert-before", "insert-after");
      });
      slot.addEventListener("drop", (ev) => {
        ev.preventDefault();
        // Stop it reaching a play target underneath: within the hand, a
        // drop always means sort.
        ev.stopPropagation();
        const dragged = (ev as DragEvent).dataTransfer?.getData("text/plain");
        this.clearDragMarks();
        if (!dragged || dragged === cardId) return;
        this.reorderHand(handIds, dragged, cardId, this.isAfter(ev as DragEvent, slot));
      });
    }

    // Dropping a card on a target plays the option aimed at that target.
    for (const zone of Array.from(
      this.root.querySelectorAll<HTMLElement>("[data-minion], [data-seat]"),
    )) {
      zone.addEventListener("dragover", (ev) => {
        if (zone.classList.contains("droptarget")) ev.preventDefault();
      });
      zone.addEventListener("drop", (ev) => {
        ev.preventDefault();
        const cardId = (ev as DragEvent).dataTransfer?.getData("text/plain");
        if (!cardId) return;
        const legal = zone.classList.contains("droptarget");
        // A minion sits inside its player's area. The drop is answered
        // once, by the innermost of the two that was lit.
        if (!legal && zone.parentElement?.closest(".droptarget")) return;
        ev.stopPropagation();
        this.clearDragMarks();
        const target = zone.dataset["minion"] ?? zone.dataset["seat"] ?? "";
        const choice = dropChoice(byCard.get(cardId) ?? [], target, legal);
        if (!choice) return;
        if ("submit" in choice) {
          this.submit(choice.submit);
          return;
        }
        this.selectedCard = cardId;
        this.narrowFor = cardId;
        this.playNarrow = choice.menu;
        this.paint();
      });
    }
  }

  /** Is the pointer past the midpoint of this card (drop to its right)? */
  private isAfter(ev: DragEvent, slot: HTMLElement): boolean {
    const rect = slot.getBoundingClientRect();
    return ev.clientX > rect.left + rect.width / 2;
  }

  private clearDragMarks(): void {
    this.root.classList.remove("dragging");
    for (const el of Array.from(
      this.root.querySelectorAll(".droptarget, .insert-before, .insert-after, .dragsource"),
    )) {
      el.classList.remove("droptarget", "insert-before", "insert-after", "dragsource");
    }
  }

  /**
   * The standing auto-pass switches' per-game halves
   * (docs/meialua-ideas-design.md §4.4): the minions allowed to block (null
   * is off) and the hand cards not waited on, by the ids THIS client sees
   * (a guest's are stand-ins). In memory only, with the table: the ids
   * mean nothing in another game. The "undirected" switch is in settings,
   * and so is "end my phase when there's nothing to do" (§4.8).
   */
  private passBlockers: string[] | null = null;
  private passSkipCards: string[] = [];

  /** Your own seat's switches as they stand. */
  private ownSwitches(): PassSwitches {
    const you = this.table.localSeat ?? null;
    return {
      undirected: you !== null && this.settings.passUndirected?.[you] === true,
      onlyBlockers: this.passBlockers === null ? null : [...this.passBlockers],
      skipCards: [...this.passSkipCards],
      endPhase: you !== null && this.settings.passEndPhase?.[you] === true,
    };
  }

  /**
   * Tell the authority your own seat's auto-pass. ENFORCED THERE, never
   * here: the host's own screen sets its transport directly, and a guest
   * sends one `setAutoPass` message with the lone-pass toggle and the
   * switches together. No seat of your own (hotseat, spectating, a
   * report), nothing to send.
   */
  private pushAutoPass(): void {
    const you = this.table.localSeat ?? null;
    if (you === null) return;
    if (this.transport instanceof LocalTransport) {
      this.transport.setPassSwitches(you, this.ownSwitches());
    } else {
      this.transport.sendAutoPass?.(this.settings.autoPass[you] ?? false, this.ownSwitches());
    }
  }

  /** Whose hand the strip is showing — this client's player when there is
   *  one, otherwise whoever is being asked (hotseat). Must agree with
   *  `handStrip`, or a sort would be recorded against the wrong seat. */
  private handSeat(): string | null {
    return this.table.localSeat ?? this.transport.decision()?.seat ?? null;
  }

  /** The hand as it is currently ON SCREEN — the engine's hand put through
   *  the player's own order, which is what a sort has to be relative to. */
  private renderedHandIds(): string[] {
    const owner = this.handSeat();
    if (!owner) return [];
    const seat = this.transport.view().seats.find((s) => s.id === owner);
    if (!seat) return [];
    return orderHand(seat.hand, this.handOrder[owner] ?? []).map((c) => c.id);
  }

  /**
   * Keep the hand as it is about to be shown (§4.5 Hand copies together).
   * A card that landed after its copies stays there, and a player who has
   * never dragged anything still has an order for a later draw to land in.
   * In memory only, like the order it extends: a reload starts the hand
   * over in the engine's order.
   */
  private rememberHand(state: GameState): void {
    const owner = this.handSeat();
    if (!owner) return;
    const seat = state.seats.find((s) => s.id === owner);
    if (!seat || seat.hand.length === 0) return;
    const shown = orderHand(seat.hand, this.handOrder[owner] ?? []).map((c) => c.id);
    this.handOrder[owner] = rememberHandOrder(this.handOrder[owner] ?? [], shown);
  }

  /** Move `dragged` next to `target`, and remember the result for the seat. */
  private reorderHand(
    handIds: string[],
    dragged: string,
    target: string,
    after: boolean,
  ): void {
    const seat = this.handSeat();
    if (!seat) return;
    const next = handIds.filter((id) => id !== dragged);
    const at = next.indexOf(target);
    if (at < 0) return;
    next.splice(after ? at + 1 : at, 0, dragged);
    this.handOrder[seat] = next;
    this.paint();
  }

  private dropTargetsFor(plays: LegalOption[]): HTMLElement[] {
    const wanted = new Set(plays.flatMap(targetsOf));
    return Array.from(
      this.root.querySelectorAll<HTMLElement>("[data-minion], [data-seat]"),
    ).filter((el) => {
      const id = el.dataset["minion"] ?? el.dataset["seat"] ?? "";
      return wanted.has(id);
    });
  }

  /**
   * Cards on the TABLE, the same way as cards in hand: a minion or a card
   * in play with something it could do is lit and badged, and a click
   * opens a menu on the card — however few options it has.
   *
   * Deliberately click-only — a table card is not draggable. Dragging a
   * hand card ONTO these tiles already means "play this card here", and
   * one gesture cannot mean two things on the same element.
   */
  private wireTable(): void {
    // NO `isThinking()` BAIL-OUT HERE ANY MORE. It was the third of three
    // gates that kept Shilmulo Tarot's set-aside cards unreachable while
    // a bot was moving (owner-reported, 2026-09-22). It is not needed for
    // safety: while somebody else is deciding the renderer draws no moves
    // at all, so the only tile it can light is one holding cards you may
    // look at — and the class below is the whole answer, as it says.
    for (const tile of Array.from(this.root.querySelectorAll<HTMLElement>("[data-tcard]"))) {
      const id = tile.dataset["tcard"];
      if (!id) continue;
      // WHAT THE RENDERER DREW IS WHAT IS CLICKABLE. This used to
      // re-derive the option list and ask whether it was empty, which was
      // a second copy of a question `tableActionMarks` had already
      // answered — and stopped agreeing with it the moment a card could
      // be lit for something that is not an option (cards set aside on
      // it). The class it puts on the tile IS the answer.
      if (!tile.classList.contains("actionable")) continue;
      tile.addEventListener("click", (ev) => {
        // A click inside the open menu is the menu's business.
        if ((ev.target as HTMLElement).closest(".playmenu")) return;
        // ...and a click on an attached card is about THAT card, not the
        // minion under it — the tiles nest, so the inner one wins.
        if ((ev.target as HTMLElement).closest("[data-tcard]") !== tile) return;
        // The menu opens even for a single option — see wireHand: the
        // click means "show me what this would do", never "do it".
        this.selectedCard = this.selectedCard === id ? null : id;
        this.paint();
      });
    }
  }

  /**
   * ANSWER THE DECISION. One path, whether the id came from a button in
   * the bar, a card on the table or the selection panel — a second copy
   * of this would be a second place the busy latch and the rejection
   * alert have to be got right.
   */
  private submitOption(id: string): void {
    // Any other answer clears the transfer plan (§4.2): a crypt draw or a
    // vampire moved out changes what can be planned.
    this.transferPlan = null;
    // A card in play keeps its id, so its next use by hand would open on
    // this one's search.
    if (id.endsWith(":hand:done")) this.handMenuView = null;
    // Disable the whole bar while the submission is in flight: over a
    // network the answer does not come back on this tick, and a second
    // click would submit against a stale decision.
    this.setBusy(true);
    // A rejected option means an engine or UI bug (or that the host
    // disagreed). Surface it rather than swallowing it.
    this.sendAnswer(id);
  }

  /**
   * The selection panel (docs/selection-panel-design.md §3). Every button in
   * it changes the draft and repaints; only Confirm answers, with the id of
   * the option that is the draft.
   */
  private wireSelection(): void {
    const dp = this.transport.decision();
    const view = selectionView(this.selection, dp);
    const each = (sel: string, fn: (el: HTMLElement) => void): void => {
      for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(sel))) {
        el.addEventListener("click", (ev) => {
          if (!dp || this.busy || this.isThinking()) return;
          // A mouse click leaves no focus, so the next Space still passes.
          if (ev.detail > 0) el.blur();
          fn(el);
        });
      }
    };
    const show = (next: SelectionView): void => {
      this.selection = { seq: dp!.seq, view: next };
      this.paint();
    };
    each("[data-selopen]", (el) => {
      const byKey = document.activeElement === el;
      this.selectedCard = null;
      this.listOpen = false;
      show(openSelection(view, el.dataset["selopen"] ?? ""));
      // The button is gone or has turned into Hide panel, so a keyboard
      // player goes on to the first row.
      if (byKey) this.root.querySelector<HTMLElement>("#sel-panel [data-selfocus]")?.focus({ preventScroll: true });
    });
    if (!view) return;
    const selection = selectionsOf(dp).find((s) => s.key === view.key);
    const context = selection?.contexts.find((c) => c.key === view.context) ?? selection?.contexts[0];
    if (!context) return;

    each("[data-selhide]", () => show({ ...view, shown: false }));
    each("#sel-clear", () => show({ ...view, draft: {} }));
    const change = (id: string, by: 1 | -1): void =>
      show({ ...view, draft: changeDraft(context, view.draft, id, by) });
    each("[data-selrow]", (el) => {
      const id = el.dataset["selrow"] ?? "";
      change(id, view.draft[id] ? -1 : 1);
    });
    each("[data-selless]", (el) => change(el.dataset["selless"] ?? "", -1));
    each("[data-selmore]", (el) => change(el.dataset["selmore"] ?? "", 1));
    // Who gains changes which splits are legal, so the draft goes with it.
    this.root.querySelector<HTMLSelectElement>("#sel-ctx")?.addEventListener("change", (ev) =>
      show({ ...view, context: (ev.target as HTMLSelectElement).value, draft: {} }),
    );
    each("#sel-confirm", () => {
      const id = optionFor(context, view.draft);
      if (id !== null) this.submitOption(id);
    });
  }

  /** What in the panel has the focus, or null: a repaint gives its new self
   *  the focus back. */
  private selectionFocus(): string | null {
    const el = typeof document === "undefined" ? null : document.activeElement;
    return el && this.root.contains(el) ? ((el as HTMLElement).dataset["selfocus"] ?? null) : null;
  }

  /** The hand play menu's open category and search (`handmenu.ts`). This
   *  client's alone. Kept when no menu is up, because a tool can raise
   *  another window before the menu comes back; a new card starts fresh. */
  private handMenuView: HandMenuView | null = null;
  /** The rows' scroll, and the list it was for: another list starts at the top. */
  private handMenuScroll: { list: string; top: number } = { list: "", top: 0 };
  /** The caret in the search box, or null when it isn't being typed in. */
  private handMenuCaret: number | null = null;

  private saveHandMenu(): void {
    const rows = this.root.querySelector<HTMLElement>("#handmenu-rows");
    if (rows) this.handMenuScroll = { list: rows.dataset["hmList"] ?? "", top: rows.scrollTop };
    const box = this.root.querySelector<HTMLInputElement>("#handmenu-search");
    this.handMenuCaret = box && document.activeElement === box ? (box.selectionStart ?? box.value.length) : null;
  }

  /** Any repaint replaces the box, a bot's move included, so the caret goes
   *  back after every one of them, not only after a keystroke. */
  private restoreHandMenu(): void {
    const rows = this.root.querySelector<HTMLElement>("#handmenu-rows");
    if (rows && rows.dataset["hmList"] === this.handMenuScroll.list) rows.scrollTop = this.handMenuScroll.top;
    if (this.handMenuCaret === null) return;
    const box = this.root.querySelector<HTMLInputElement>("#handmenu-search");
    box?.focus({ preventScroll: true });
    box?.setSelectionRange(this.handMenuCaret, this.handMenuCaret);
  }

  private wireHandMenu(): void {
    if (!this.root.querySelector("#handmenu")) return;
    const menu = handMenu(this.transport.decision(), this.transport.view());
    if (!menu) return;
    const view = (): HandMenuView => resolveHandMenuView(menu, this.handMenuView);
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLElement>("[data-hm-cat], [data-hm-sub], [data-hm-clear]"),
    )) {
      btn.addEventListener("click", () => {
        const next = handMenuClick(view(), btn.dataset);
        if (!next) return;
        this.handMenuView = next;
        this.paint();
      });
    }
    const box = this.root.querySelector<HTMLInputElement>("#handmenu-search");
    box?.addEventListener("input", () => {
      this.handMenuView = { ...view(), query: box.value };
      this.paint();
    });
  }

  /** The player left the full list of choices open. View state, kept across
   *  repaints and decisions until they hide it (table-bars-design §2a). */
  private listOpen = false;

  private wireChoiceList(): void {
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-list]"))) {
      btn.addEventListener("click", () => {
        const what = btn.dataset["list"];
        this.listOpen = what === "show";
        this.paint();
        // Plays from the hand close the list and point out the lit cards.
        if (what !== "hand") return;
        for (const slot of Array.from(this.root.querySelectorAll(".handslot.playable"))) {
          slot.classList.add("pointed");
        }
      });
    }
    // The one tile for a card with many choices opens that card's menu.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-cardmenu]"))) {
      btn.addEventListener("click", () => {
        if (this.isThinking()) return;
        this.listOpen = false;
        this.selectedCard = btn.dataset["cardmenu"] ?? null;
        // Asked for again, so scrolled to again.
        this.revealed = {};
        this.paint();
      });
    }
  }

  /** Keep a clicked card's menu fully on screen: a table card's inside the
   *  table, a hand card's (which opens upward) inside the window. A table
   *  card's is fixed to the window, so its playfield can't cut it off. */
  placeCardMenus(): void {
    for (const menu of Array.from(this.root.querySelectorAll<HTMLElement>(".playmenu"))) {
      const table = menu.closest<HTMLElement>("#table");
      const anchor = table ? menu.parentElement : menu.offsetParent;
      if (!(anchor instanceof HTMLElement)) continue;
      // Measured from the corner, so an earlier placement can't narrow it.
      menu.style.left = "0px";
      menu.style.top = table ? "0px" : "";
      const card = shownRect(anchor);
      if (!table) {
        const width = menu.offsetWidth;
        const left = Math.max(4, Math.min((card.left + card.right - width) / 2, window.innerWidth - width - 4));
        menu.style.left = `${Math.round(left - card.left)}px`;
        menu.style.transform = "none";
        continue;
      }
      const t = table.getBoundingClientRect();
      const bounds = { left: t.left, top: t.top, right: t.left + table.clientWidth, bottom: t.top + table.clientHeight };
      menu.style.maxHeight = `${bounds.bottom - bounds.top}px`;
      menu.style.overflowY = "auto";
      const at = placeMenu({ width: menu.offsetWidth, height: menu.offsetHeight }, card, bounds);
      Object.assign(menu.style, {
        left: `${Math.round(at.left)}px`,
        top: `${Math.round(at.top)}px`,
      });
    }
  }

  private wire(): void {
    this.wireMenu();
    this.wirePlayfields();
    this.wireHand();
    this.wireTable();
    this.wireChoiceList();
    // MINIMIZE AND RESTORE the window over the table (§3.10). View state
    // only: neither asks the engine anything.
    this.root.querySelector("#stagewin-min")?.addEventListener("click", () => {
      this.stageWindowMin = stageWindowKey(this.transport.view());
      this.paint();
    });
    this.root.querySelector("#stagewin-restore")?.addEventListener("click", () => {
      this.stageWindowMin = null;
      this.paint();
    });
    // Array.from rather than for..of: the project's tsconfig lib list is
    // ["ES2022", "DOM"] without DOM.Iterable, so a NodeList is not iterable.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>("button.opt"))) {
      btn.addEventListener("click", () => {
        const id = btn.dataset["opt"];
        if (!id || this.isThinking()) return;
        this.submitOption(id);
      });
    }
    this.wireHandMenu();
    // ANSWERING ONE STEP OF A STEPPED MENU. These carry `data-narrow` and
    // NOT `data-opt`, so the handler above cannot mistake one for a move —
    // the same separation `data-peek` already relies on. Split on the
    // FIRST "=" only: the value is a card or minion id, which may not
    // contain one, but the key is ours and the value is not.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-narrow]"))) {
      btn.addEventListener("click", () => {
        const pair = btn.dataset["narrow"] ?? "";
        const at = pair.indexOf("=");
        if (at <= 0) return;
        this.playNarrow[pair.slice(0, at)] = pair.slice(at + 1);
        this.paint();
      });
    }
    // "Play by hand" opens that card's by-hand versions, in place of whatever
    // had been answered about the built ones.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-byhand]"))) {
      btn.addEventListener("click", () => {
        this.playNarrow = { byHand: "1" };
        this.paint();
      });
    }
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-narrow-reset]"))) {
      btn.addEventListener("click", () => {
        this.playNarrow = {};
        this.paint();
      });
    }
    // CARDS YOU CAN PLAY NOW (§4.1). A scan in the row selects its hand
    // card, exactly as clicking the hand card does, so the menu that opens
    // is that card's own. It carries `data-rowcard` and no `data-opt`: it
    // plays nothing, and no key number lands on it.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-rowcard]"))) {
      btn.addEventListener("click", () => {
        if (this.isThinking()) return;
        const id = btn.dataset["rowcard"] ?? null;
        this.selectedCard = this.selectedCard === id ? null : id;
        this.paint();
      });
    }
    // TRANSFER PLANNING (§4.2). +1 and −1 plan; they carry `data-tplan`
    // and no `data-opt`, so nothing is sent until Confirm. They sit inside
    // the vampire's tile, whose own click opens its menu, so the press
    // stops there.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-tplan]"))) {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (this.isThinking()) return;
        const raw = btn.dataset["tplan"] ?? "";
        const at = raw.indexOf(":");
        const dir = raw.slice(0, at) === "1" ? 1 : -1;
        this.transferPlan = nudgePlan(
          this.transferPlan,
          this.transport.decision(),
          raw.slice(at + 1),
          dir,
          transfersLeft(this.transport.view()),
        );
        this.paint();
      });
    }
    // A STACK OF COPIES (§3.4) spreads out when clicked. It carries no
    // option by construction, so this asks the engine nothing.
    for (const tile of Array.from(this.root.querySelectorAll<HTMLElement>("[data-stack]"))) {
      tile.addEventListener("click", () => {
        this.spreadStacks.add(tile.dataset["stack"] ?? "");
        this.paint();
      });
    }
    // A PLAYER'S AREA, FULL WIDTH (§3.9): their name opens it.
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>("[data-matview]"))) {
      el.addEventListener("click", () => {
        this.matOpen = el.dataset["matview"] ?? null;
        this.paint();
      });
    }
    for (const sel of ["#matview-close", "#matview-scrim"]) {
      this.root.querySelector(sel)?.addEventListener("click", () => {
        this.matOpen = null;
        this.paint();
      });
    }
    // THE CARDS A BUTTON NAMES (§3.9) are outlined while it is hovered.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLElement>("[data-targets]"))) {
      const ids = (btn.dataset["targets"] ?? "").split(" ").filter(Boolean);
      const mark = (on: boolean): void => {
        for (const id of ids) {
          for (const el of Array.from(this.root.querySelectorAll(`[data-tcard="${CSS.escape(id)}"]`))) {
            el.classList.toggle("pointed", on);
          }
        }
      };
      btn.addEventListener("mouseenter", () => mark(true));
      btn.addEventListener("mouseleave", () => mark(false));
    }
    this.root.querySelector("#tplan-confirm")?.addEventListener("click", () => this.confirmPlan());
    this.root.querySelector("#tplan-clear")?.addEventListener("click", () => {
      this.transferPlan = null;
      this.paint();
    });
    this.wireSelection();

    const history = this.transport.history;
    const on = (sel: string, fn: () => void): void => {
      this.root.querySelector<HTMLButtonElement>(sel)?.addEventListener("click", fn);
    };
    // A seated guest's answer to the host's request. Wired for every
    // transport: the buttons exist only where `rewindBanner` drew them.
    on("#rewind-accept", () => this.table.rewind?.answer?.(true));
    on("#rewind-refuse", () => this.table.rewind?.answer?.(false));
    // Rejoin (§6.2): drawn only while the connection is lost, and disabled
    // while an attempt runs.
    on("#rejoin", () => this.table.connection?.rejoin());
    // Draw by agreement (§9.4.5): drawn only where the table said so.
    on("#offer-draw", () => this.table.draw?.offer());
    // Concession (§9.4.9): the picker, then the offer.
    on("#concede-open", () => {
      this.concedeOpen = true;
      this.paint();
    });
    on("#concede-cancel", () => {
      this.concedeOpen = false;
      this.paint();
    });
    for (const b of Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-concede]"))) {
      b.addEventListener("click", () => {
        this.concedeOpen = false;
        this.table.concession?.concede(b.dataset.concede!);
        this.paint();
      });
    }
    // THE REPORT VIEWER (§8.5). The transport moves and says so; the
    // table repaints on its notice, as it does for any game.
    if (this.transport instanceof ReplayTransport) {
      const rv = this.transport;
      on("#rv-start", () => rv.start());
      on("#rv-back", () => rv.back());
      on("#rv-fwd", () => rv.forward());
      on("#rv-end", () => rv.end());
      on("#rv-close", () => this.table.onLeave?.());
      for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".rv-hand"))) {
        el.addEventListener("click", () => {
          this.viewHand = el.dataset["seat"] ?? null;
          this.paint();
        });
      }
    }
    // Report a problem (§8.5). THE GAME AS IT WAS AT THE CLICK, as with
    // Save: the form does not stop the table, so the report is of the
    // moment the player saw the problem, not of when they finished typing.
    on("#report", () => {
      const state = this.transport.view();
      const save = history ? this.snapshot(history) : null;
      const seat = this.table.localSeat ?? null;
      void this.overMenu(() =>
        openReportForm({
          host: save !== null,
          make: ({ description }) =>
            save ? hostReport(save, state, description) : guestReport(seat, state, description),
        }),
      );
    });
    // The Hint panel (§7.3). A row points at its option; it never plays it.
    on("#hint-btn", () => {
      const seq = this.transport.decision()?.seq ?? null;
      this.hintSeq = this.hintSeq === null ? seq : null;
      if (this.hintSeq === null) this.hintPick = null;
      this.paint();
    });
    on("#hint-close", () => {
      this.hintSeq = null;
      this.hintPick = null;
      this.paint();
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-hint]").forEach((row) => {
      row.addEventListener("click", () => {
        const seq = this.transport.decision()?.seq;
        const id = row.dataset["hint"]!;
        if (seq === undefined) return;
        this.hintPick = this.hintPick?.id === id ? null : { seq, id };
        this.paint();
      });
    });
    // Learn to play (§8.3). The button sends the step's option — one the
    // engine offered — or moves past a step that only explains.
    on("#tut-go", () => {
      const tutor = this.tutor;
      if (!tutor) return;
      const dp = this.transport.decision();
      const busy = this.busy || this.isThinking() || this.waitingFor(dp) !== null;
      const view = tutor.view(dp, busy);
      if (!view?.button.enabled) return;
      tutor.pressed();
      if (view.pointAt !== null) this.submit(view.pointAt);
      else this.paint();
    });
    on("#tut-skip", () => {
      this.tutor?.end();
      this.paint();
    });
    // Wait on the pass clock (§4.7): drawn only where `passWaitButton`
    // said so. It asks the authority for time; it answers nothing.
    on("#passwait", () => this.transport.passWait?.());
    on("#draw-accept", () => this.table.draw?.answer(true));
    on("#draw-refuse", () => this.table.draw?.answer(false));
    // A vote on a dropped seat (§6.1): the buttons exist only where
    // `dropBanner` drew them, one pair per seat.
    this.root.querySelectorAll<HTMLButtonElement>("button.dropvote").forEach((btn) => {
      btn.addEventListener("click", () =>
        this.table.drops?.vote(btn.dataset.seat ?? "", btn.dataset.bot === "1"),
      );
    });
    // Nudge (§5.2): drawn only where `nudgeButton` said so.
    this.armNudge();
    if (history) {
      on("#undo", () => this.rewindOrAsk("undo"));
      on("#undo-action", () => this.rewindOrAsk("undoAction"));
      on("#restart", () => this.rewindOrAsk("restart"));
      on("#save", async () => {
        // THE GAME AS IT WAS AT THE CLICK. The save list does not freeze
        // the table: bots go on playing while it is open, and the save is
        // of the moment you asked for.
        const snapshot = this.snapshot(history);
        const label = this.saveLabel();
        const saved = await this.overMenu(() => openSaveList({ snapshot, label }));
        // A save somebody asked for says so (owner request, 2026-11-28);
        // a refusal is said in the list. The Last game slot says nothing.
        if (saved) showSaved(`This game is saved as "${saved.savedAs}".`);
      });
      on("#load", async () => {
        // Hidden while shared; refused too, in case a repaint is behind.
        if (this.shared()) return;
        const choice = await this.overMenu(() => openLoadList());
        // Asked again: the table went on while the list was up.
        if (!choice || this.shared()) return;
        const save = choice.game;
        // Another game, so no gaps are left over from this one.
        this.places.clear();
        this.playfieldTops.clear();
        this.table.playStats?.loading(save);
        try {
          void history.load(save);
          // A different game, so its own clock (§9.2).
          this.clock = new PlayClock(save.playedMs ?? 0);
          // THE AGENTS DO NOT COME WITH IT. `load` replaces the engine
          // and leaves the transport's agents alone — which is right
          // when the seats are the same game's and wrong when they are
          // not, so a save that says who its bots were is honoured.
          // Without this, loading someone else's file at the table
          // leaves every seat waiting on a human who is not there.
          if (save.botSeats && this.transport instanceof LocalTransport) {
            // The save says how each bot was PLAYING, so a load resumes
            // the same game rather than the same board.
            attachSavedBots(this.transport, save, save.botSeats);
          }
          // Kinds remembered for the AI box belonged to the old game.
          this.handedBack.clear();
        } catch (err) {
          void tell({ title: "That game could not be loaded", body: (err as Error).message });
        }
      });
    }

    // LEAVING IS CONFIRMED — see `#leave-btn` below for what it costs.
    // Table chat. The same panel as the lobby's, over the same store, so
    // the conversation carries on rather than starting again.
    const chatBox = this.root.querySelector<HTMLInputElement>("#chatinput");
    // `/` suggests card names (§6.4). Wired before the Enter that sends, so
    // the Enter that picks a name is caught first.
    if (chatBox) wireCardSuggest(chatBox);
    const sayIt = (): void => {
      const say = this.table.say;
      if (!chatBox || !say || chatProblem(chatBox.value)) return;
      const text = chatBox.value;
      chatBox.value = "";
      // SENDING PUTS THE PICKER AWAY (owner request 2026-09-07). It is
      // open because you were composing; once the line has gone there is
      // nothing left to compose, and it was covering the conversation you
      // had just added to.
      this.emojiOpen = false;
      say(text);
      this.paint();
    };
    on("#chatsend", () => sayIt());

    // THE END OF THE GAME, answered once. Both answers leave the table —
    // there is nothing left to do at a finished one — and the difference
    // is only whether it goes on this device's leaderboard.
    const finish = (save: boolean): void => {
      if (this.dismissedEnding) return;
      this.dismissedEnding = true;
      this.table.onFinished?.(save);
    };
    on("#over-save", () => finish(true));
    on("#over-discard", () => finish(false));
    // The share image (§9.2). Not an answer: it saves a picture and leaves
    // the dialog up, so the player still chooses about the leaderboard.
    on("#over-image", () => {
      const f = this.finished();
      if (!f) return;
      void saveShareImage(shareInputFrom(this.transport.view(), f, new Date()))
        .then((kind) =>
          showSaved(
            kind === "scans"
              ? "The image is in your browser's downloads."
              : "The image is in your browser's downloads. It shows the vampires' names, because the card scans could not be used.",
          ),
        )
        .catch((err: unknown) => tell({ title: "The image was not saved", body: (err as Error).message }));
    });
    // Copy a deck (§9.3). Not an answer either: the dialog stays up.
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".copydeck"))) {
      el.addEventListener("click", () => {
        const seat = el.dataset["copy"] ?? "";
        const copy = this.table.decksToCopy?.()[seat];
        if (!copy) return;
        const r = copyDeck(seat, copy);
        if (r.ok) showSaved(`${seat}'s deck is in My decks as "${r.name}".`);
        else tell({ title: "The deck was not copied", body: r.problem });
      });
    }

    // Moderation — host only, and the buttons only exist there.
    on("#mod-btn", () => {
      this.modOpen = !this.modOpen;
      this.paint();
    });
    on("#mod-close", () => {
      this.modOpen = false;
      this.paint();
    });
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".mod-kick"))) {
      el.addEventListener("click", async () => {
        const seat = el.dataset["seat"] ?? "";
        // ASK FOR A REASON, and send it to the person it is about. Being
        // removed from a game with no explanation is the thing worth
        // avoiding; a null answer is a cancelled kick, which is different
        // from an empty reason.
        const reason = await askText({
          title: `Remove ${seat} from the game?`,
          body: "A bot will play their seat.\n\nWhy? (they will be told)",
          label: "Why? (they will be told)",
          ok: "Remove",
          danger: true,
        });
        if (reason === null) return;
        this.table.kick?.(seat, reason.trim() || "no reason given");
        this.paint();
      });
    }

    // Chat settings, and the emoji pad. Both are pure view state: they
    // never reach the command log, like every other client preference.
    on("#chat-gear", () => {
      this.chatSettingsOpen = !this.chatSettingsOpen;
      this.paint();
    });
    on("#chatemoji", () => {
      this.emojiOpen = !this.emojiOpen;
      this.paint();
    });
    // The category tabs under the grid. View state, like the pad itself.
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".emojitab"))) {
      el.addEventListener("click", () => {
        this.emojiCategory = el.dataset["emojicat"] ?? DEFAULT_EMOJI_CATEGORY;
        this.paint();
      });
    }
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".emoji"))) {
      el.addEventListener("click", () => {
        const box = this.root.querySelector<HTMLInputElement>("#chatinput");
        if (!box) return;
        // Insert AT THE CARET rather than appending: somebody adding a
        // face mid-sentence should not have it land at the end.
        const at = box.selectionStart ?? box.value.length;
        const end = box.selectionEnd ?? at;
        const emoji = el.dataset["emoji"] ?? "";
        box.value = box.value.slice(0, at) + emoji + box.value.slice(end);
        box.focus();
        box.setSelectionRange(at + emoji.length, at + emoji.length);
      });
    }
    // Committed by a button, and nothing repaints before it: Chrome's
    // colour well is a popover anchored to the input, and a repaint takes
    // that element away and closes it. See `chatSettings` in render.ts.
    const colorBox = this.root.querySelector<HTMLInputElement>("#chatcolor");
    on("#chatcolor-ok", () => {
      if (colorBox) this.table.setChatColor?.(colorBox.value);
      this.chatSettingsOpen = false;
      this.paint();
    });
    on("#chatcolor-cancel", () => {
      this.chatSettingsOpen = false;
      this.paint();
    });
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>(".mod-ban"))) {
      el.addEventListener("click", () => {
        const seat = el.dataset["seat"] ?? "";
        const banned = this.table.moderate?.().people.find((p) => p.seat === seat)?.banned ?? false;
        this.table.setChatBan?.(seat, !banned);
        this.paint();
      });
    }
    chatBox?.addEventListener("keydown", (ev) => {
      if ((ev as KeyboardEvent).key === "Enter") sayIt();
    });
    const chatLinesEl = this.root.querySelector<HTMLElement>("#chatlines");
    if (chatLinesEl) chatLinesEl.scrollTop = chatLinesEl.scrollHeight;

    on("#leave-btn", async () => {
      const leave = this.table.onLeave;
      if (!leave) return;
      // WHAT LEAVING COSTS depends on whether this client keeps the game.
      // With the automatic slot, walking out of a private game no longer
      // throws it away — it costs whatever has happened since the turn
      // began, and saying "anything since your last save is lost" would
      // now frighten a player out of a door that is safe to use.
      const kept = this.table.autosave === true && this.transport.history !== null;
      const rewindable = this.transport.history !== null;
      const cost = kept
        ? "It is kept under Load a game on the main menu — you can pick " +
          "it up from the start of this turn."
        : rewindable
          ? "Anything since your last save is lost."
          : "This game will not be kept.";
      const stats = this.table.playStats?.leaving();
      const sure = await askConfirm({
        title: "Leave this game?",
        body: stats ? `${cost}\n\n${stats}` : cost,
        ok: "Leave",
      });
      if (!sure) return;
      leave();
    });

    // The ash heap: public to every Methuselah at any time (p. 16), so
    // every seat's pile opens, not just your own.
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("button[data-ash]"),
    )) {
      btn.addEventListener("click", () => {
        this.ashOpen = btn.dataset["ash"] ?? null;
        this.paint();
      });
    }
    on("#ash-close", () => {
      this.ashOpen = null;
      this.paint();
    });

    // YOUR OWN crypt and library, alphabetically. Only your own piles are
    // drawn as buttons (render.ts), so there is nothing here to gate.
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("button[data-deck]"),
    )) {
      btn.addEventListener("click", () => {
        this.deckOpen = btn.dataset["deck"] ?? null;
        this.paint();
      });
    }
    on("#deck-close", () => {
      this.deckOpen = null;
      this.paint();
    });
    on("#deck-scrim", () => {
      this.deckOpen = null;
      this.paint();
    });
    on("#ash-scrim", () => {
      this.ashOpen = null;
      this.paint();
    });

    // Contested cards: public like the ash heap (p. 17), so every seat's.
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("button[data-contested]"),
    )) {
      btn.addEventListener("click", () => {
        this.contestedOpen = btn.dataset["contested"] ?? null;
        this.paint();
      });
    }
    on("#contested-close", () => {
      this.contestedOpen = null;
      this.paint();
    });
    on("#contested-scrim", () => {
      this.contestedOpen = null;
      this.paint();
    });

    // Another player's hand, as far as this viewer knows it.
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("button[data-handview]"),
    )) {
      btn.addEventListener("click", () => {
        this.handViewOpen = btn.dataset["handview"] ?? null;
        this.paint();
        this.root.querySelector<HTMLElement>("#handview-close")?.focus({ preventScroll: true });
      });
    }
    on("#handview-close", () => this.closeHandView());
    on("#handview-scrim", () => this.closeHandView());

    // "You can look at the cards at any time" — the menu entry on a card
    // that is holding cards set aside on it. It carries `data-peek` and
    // no `data-opt`, so the handler above that submits an option id has
    // already passed it over.
    for (const btn of Array.from(
      this.root.querySelectorAll<HTMLButtonElement>("button[data-peek]"),
    )) {
      btn.addEventListener("click", () => {
        this.storeOpen = btn.dataset["peek"] ?? null;
        // The card menu closes behind it: the panel IS the answer to the
        // click, and leaving the menu open under the scrim looks stuck.
        this.selectedCard = null;
        this.paint();
      });
    }
    on("#store-close", () => {
      this.storeOpen = null;
      this.paint();
    });
    on("#store-scrim", () => {
      this.storeOpen = null;
      this.paint();
    });

    this.wireSettings();
    this.wireHelp();

    const filter = this.root.querySelector<HTMLInputElement>("#evfilter");
    filter?.addEventListener("input", () => {
      this.eventFilter = filter.value;
      this.paint();
      // Re-focus after the full re-render, so typing is not interrupted.
      const next = this.root.querySelector<HTMLInputElement>("#evfilter");
      next?.focus();
      next?.setSelectionRange(next.value.length, next.value.length);
    });
  }

  /**
   * The How to Play dialog. Pure reference material — it reads no game
   * state and answers no decision, so nothing here touches the transport.
   * Which sections are expanded is held here rather than in the DOM,
   * because every repaint rebuilds the markup.
   */
  private wireHelp(): void {
    const on = (sel: string, fn: () => void): void => {
      this.root.querySelector<HTMLElement>(sel)?.addEventListener("click", fn);
    };
    on("#help-btn", () => {
      this.helpOpen = !this.helpOpen;
      this.paint();
    });
    on("#help-close", () => {
      this.helpOpen = false;
      this.paint();
    });
    on("#help-scrim", () => {
      this.helpOpen = false;
      this.paint();
    });

    // Searching the rules. Repaints on every keystroke — the panel is a
    // pure function of its query like everything else here — so the
    // caret has to be put back afterwards, or typing the second letter
    // would land at the start of the box.
    wireHelpTabs(this.root, this.judge, () => this.paint());
    const search = this.root.querySelector<HTMLInputElement>("#help-search");
    search?.addEventListener("input", () => {
      this.helpQuery = search.value;
      const caret = search.selectionStart;
      this.paint();
      const again = this.root.querySelector<HTMLInputElement>("#help-search");
      if (again) {
        again.focus();
        if (caret !== null) again.setSelectionRange(caret, caret);
      }
    });

    // `toggle` does not bubble, so it is wired per section. These elements
    // are recreated by every repaint, so the listeners cannot stack up.
    this.root.querySelectorAll<HTMLDetailsElement>(".rulesec").forEach((el) => {
      el.addEventListener("toggle", () => {
        const id = el.dataset.rule;
        if (!id) return;
        if (el.open) this.helpOpenSections.add(id);
        else this.helpOpenSections.delete(id);
        // No repaint: the browser has already done the only visible work,
        // and repainting here would fight the animation.
      });
    });
  }

  /**
   * The settings dialog. Every preference is applied through the transport
   * (the authority) and mirrored to localStorage, so it survives a reload
   * and — in phase 6 — a peer applies its own without touching the game.
   */
  private wireSettings(): void {
    const on = (sel: string, fn: () => void): void => {
      this.root.querySelector<HTMLElement>(sel)?.addEventListener("click", fn);
    };
    on("#settings-btn", () => {
      this.settingsOpen = !this.settingsOpen;
      this.paint();
    });
    on("#settings-close", () => {
      this.settingsOpen = false;
      this.keyCapturing = null;
      this.paint();
    });
    for (const tab of Array.from(this.root.querySelectorAll<HTMLElement>("[data-settab]"))) {
      tab.addEventListener("click", () => {
        const id = tab.dataset["settab"];
        this.settingsTab = id === "controls" || id === "look" ? id : "general";
        this.paint();
      });
    }
    // The repaint refits the mats too (`fitPlayfields`), which a title
    // font or a look can need.
    wireLookPane(this.root, {
      get: () => this.settings,
      set: (patch) => {
        Object.assign(this.settings, patch);
        // Over the stored blob, not this table's copy, which Learn to play
        // holds changed in memory.
        saveSettings({ ...loadSettings(), ...patch });
      },
      repaint: () => this.paint(),
    });
    wireControls(
      this.root,
      (a) => {
        this.keyCapturing = a;
        this.paint();
      },
      {
        get: () => this.settings.keybinds,
        set: (binds) => {
          this.settings.keybinds = binds;
          saveSettings(this.settings);
        },
        setGuard: (on) => {
          this.settings.misclickGuard = on;
          saveSettings(this.settings);
          this.paint();
        },
      },
    );
    on("#settings-scrim", () => {
      this.settingsOpen = false;
      this.paint();
    });

    // How large card text is read at. A pure display preference, so it is
    // wired for EVERY transport — a peer needs it as much as a host does.
    const cardtext = this.root.querySelector<HTMLSelectElement>("#cardtext");
    cardtext?.addEventListener("change", () => {
      this.settings.cardTextPx = Number(cardtext.value) || 15;
      saveSettings(this.settings);
      this.paint();
    });

    // The alert switches (§5.1): this client's own preference, so wired
    // for every transport, like the text size above.
    const alertSwitch = (sel: string, set: (on: boolean) => void): void => {
      const box = this.root.querySelector<HTMLInputElement>(sel);
      box?.addEventListener("change", () => {
        set(box.checked);
        saveSettings(this.settings);
      });
    };
    alertSwitch("#alerts", (on) => (this.settings.alerts = on));

    // Sound (§11): the switch is a click, which is what a browser needs
    // before it lets the page make sound. Repainted so the slider follows.
    const sound = this.root.querySelector<HTMLInputElement>("#sound");
    sound?.addEventListener("change", () => {
      this.settings.sound = sound.checked;
      saveSettings(this.settings);
      if (sound.checked) {
        wakeSound();
        loadSounds();
      }
      this.paint();
    });
    const volume = this.root.querySelector<HTMLInputElement>("#volume");
    volume?.addEventListener("change", () => {
      this.settings.volume = Math.max(0, Math.min(1, Number(volume.value) / 100));
      saveSettings(this.settings);
      // A sample at the new level, so the player hears what they chose.
      playCues(["decision"], this.settings.volume);
    });

    // The two event switches (§3.2), this client's own.
    const eventSwitch = (sel: string, set: (on: boolean) => void): void => {
      const box = this.root.querySelector<HTMLInputElement>(sel);
      box?.addEventListener("change", () => {
        set(box.checked);
        saveSettings(this.settings);
        this.paint();
      });
    };
    eventSwitch("#show-events", (on) => (this.settings.showEvents = on));
    eventSwitch("#wait-events", (on) => (this.settings.waitForEvents = on));
    eventSwitch("#motion", (on) => (this.settings.motion = on));
    eventSwitch("#glow", (on) => (this.settings.glow = on));
    eventSwitch("#tips", (on) => (this.settings.tips = on));
    eventSwitch("#hints", (on) => (this.settings.hints = on));

    // THE STANDING AUTO-PASS SWITCHES (§4.4), your own seat's, on the host's
    // screen and a guest's alike: `pushAutoPass` hands them to the
    // authority, which enforces them.
    const you = this.table.localSeat ?? null;
    if (you !== null) {
      const changed = (): void => {
        this.pushAutoPass();
        this.paint();
      };
      const undirected = this.root.querySelector<HTMLInputElement>("#pass-undirected");
      undirected?.addEventListener("change", () => {
        const on = undirected.checked;
        const stored = { ...(this.settings.passUndirected ?? {}) };
        if (on) stored[you] = true;
        else delete stored[you];
        this.settings.passUndirected = stored;
        saveSettings(this.settings);
        changed();
      });
      // END MY PHASE WHEN THERE'S NOTHING TO DO (§4.8): kept across games,
      // per seat, like the undirected switch.
      const endPhase = this.root.querySelector<HTMLInputElement>("#pass-endphase");
      endPhase?.addEventListener("change", () => {
        const on = endPhase.checked;
        const stored = { ...(this.settings.passEndPhase ?? {}) };
        if (on) stored[you] = true;
        else delete stored[you];
        this.settings.passEndPhase = stored;
        saveSettings(this.settings);
        changed();
      });
      const only = this.root.querySelector<HTMLInputElement>("#pass-onlyblock");
      only?.addEventListener("change", () => {
        this.passBlockers = only.checked ? [] : null;
        changed();
      });
      const toggleIn = (list: string[], id: string, on: boolean): string[] =>
        on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id);
      for (const box of Array.from(this.root.querySelectorAll<HTMLInputElement>(".pass-blocker"))) {
        box.addEventListener("change", () => {
          const id = box.dataset["minion"];
          if (!id || this.passBlockers === null) return;
          this.passBlockers = toggleIn(this.passBlockers, id, box.checked);
          changed();
        });
      }
      for (const box of Array.from(this.root.querySelectorAll<HTMLInputElement>(".pass-card"))) {
        box.addEventListener("change", () => {
          const id = box.dataset["card"];
          if (!id) return;
          this.passSkipCards = toggleIn(this.passSkipCards, id, box.checked);
          changed();
        });
      }
    }

    if (!(this.transport instanceof LocalTransport)) {
      // A GUEST'S OWN AUTO-PASS ROW. Before §4.4 it was stored here and
      // never reached the host, so ticking it did nothing; it now goes in
      // the same message as the switches. Only its own seat is drawn.
      for (const box of Array.from(
        this.root.querySelectorAll<HTMLInputElement>(".autopass-seat"),
      )) {
        box.addEventListener("change", () => {
          const seat = box.dataset["seat"];
          if (!seat || seat !== you) return;
          this.settings.autoPass[seat] = box.checked;
          saveSettings(this.settings);
          this.pushAutoPass();
          this.paint();
        });
      }
      return;
    }
    const t = this.transport;

    // "Play cards by hand" (docs/hand-play-built-cards-design.md §7). It is
    // the game's own state, so nothing is stored here.
    const handPlay = this.root.querySelector<HTMLInputElement>("#handplay-built");
    handPlay?.addEventListener("change", () => {
      t.setHandPlay(handPlay.checked);
      // A change the game refused puts the box back.
      this.paint();
    });

    // Debug reveal — only a local/host client can have one, since only it
    // holds the unredacted state to reveal.
    const omni = this.root.querySelector<HTMLInputElement>("#omni");
    omni?.addEventListener("change", () => {
      this.settings.omniscient = omni.checked;
      saveSettings(this.settings);
      // The switch is not drawn while the game is shared; this is the
      // second lock, for a click that races a player sitting down.
      t.setOmniscient(omni.checked && !this.shared());
    });

    const setSeat = (seat: string, value: boolean): void => {
      this.settings.autoPass[seat] = value;
      saveSettings(this.settings);
      t.setAutoPass(seat, value);
    };
    const all = this.root.querySelector<HTMLInputElement>("#autopass-all");
    all?.addEventListener("change", () => {
      // Read the box before the first setSeat: applying one repaints, which
      // detaches this element from the document.
      const value = all.checked;
      for (const s of t.view().seats) setSeat(s.id, value);
      this.paint();
    });
    for (const box of Array.from(
      this.root.querySelectorAll<HTMLInputElement>(".autopass-seat"),
    )) {
      box.addEventListener("change", () => {
        const seat = box.dataset["seat"];
        if (seat) setSeat(seat, box.checked);
        this.paint();
      });
    }

    // Hand a seat to the AI, or take it back (phase 5). Like auto-pass,
    // this is a client preference: it never enters the command log, so a
    // saved game replays identically whoever was playing the seat.
    for (const box of Array.from(
      this.root.querySelectorAll<HTMLInputElement>(".ai-seat"),
    )) {
      box.addEventListener("change", () => {
        const seat = box.dataset["seat"];
        if (!seat) return;
        const on = box.checked;
        this.settings.aiSeats[seat] = on;
        saveSettings(this.settings);
        // A fresh agent per seat, seeded from the seat name so two AI
        // seats do not make identical choices in identical spots.
        handSeat(t, this.handedBack, seat, on, this.table.deckOf?.(seat) ?? null);
        this.paint();
      });
    }

    // How long the table holds after each visible AI move. Applied through
    // the transport for the same reason as the rest: the authority runs the
    // agents, so the authority owns their pacing — a phase-6 peer will be
    // watching the host's clock, not its own.
    const speed = this.root.querySelector<HTMLSelectElement>("#aispeed");
    speed?.addEventListener("change", () => {
      this.settings.aiDelayMs = Number(speed.value) || 0;
      saveSettings(this.settings);
      t.setAiDelay(this.settings.aiDelayMs);
      this.paint();
    });

    // The pass clock (owner request 2026-09-21). On the transport for the
    // same reason as everything above it, and more strongly: this one
    // ANSWERS for seats on other machines, so it can only live on the side
    // that runs the engine (docs/pass-timeout-design.md §1).
    const clock = this.root.querySelector<HTMLSelectElement>("#passclock-set");
    clock?.addEventListener("change", () => {
      this.settings.passTimeoutMs = Number(clock.value) || 0;
      saveSettings(this.settings);
      t.setPassTimeout(this.settings.passTimeoutMs);
      this.paint();
    });
  }

  /**
   * Keep the game in the automatic slot, once per turn.
   *
   * ONCE PER TURN, not once per decision. A save is the setup plus every
   * command in the game, so writing it costs a full serialisation of both
   * — cheap next to a turn, wasteful next to a click, and there are
   * hundreds of clicks in a turn. A turn is also the unit a player thinks
   * in when they say where they got back to.
   *
   * `turnNumber` rather than a counter of our own: a game can be undone or
   * loaded underneath us, and a monotonic counter would then refuse to
   * write the turn it had already seen. Comparing the ACTUAL turn means a
   * rewind to turn 4 autosaves turn 4 again, which is right — the board
   * really is different.
   */
  private autosave(): void {
    const history = this.transport.history;
    if (!this.table.autosave || !history) return;
    const view = this.transport.view();
    const frame = view.frames.find((f) => f.kind === "turn");
    const turn = frame && frame.kind === "turn" ? frame.turnNumber : 0;
    if (turn === this.autosavedTurn) return;
    this.autosavedTurn = turn;
    autoSave(this.snapshot(history), { turn, seats: view.seats.map((s) => s.id) });
  }

  /** The turn already written to the automatic slot. -1 so turn 0 — a
   *  game with no turn frame yet — still counts as a change. */
  private autosavedTurn = -1;

  /** What a slot's row should say about this game. Read fresh from the
   *  view, so a named save taken mid-turn is labelled with the turn it
   *  was actually taken in. */
  private saveLabel(): { turn: number; seats: string[] } {
    const view = this.transport.view();
    const frame = view.frames.find((f) => f.kind === "turn");
    return {
      turn: frame && frame.kind === "turn" ? frame.turnNumber : 0,
      seats: view.seats.map((s) => s.id),
    };
  }

  /** A submit is in flight. Kept so the guard's release cannot enable a
   *  button `setBusy` has disabled. */
  private busy = false;

  /**
   * The script is over (finished or skipped): the game carries on as a
   * normal one, under YOUR preferences again. Auto-pass for the tutorial's
   * seat goes back to what you have stored for it, off unless you set it.
   */
  private endTutorial(): void {
    const you = this.tutor?.you ?? TUTORIAL_SEAT;
    this.tutor = null;
    this.settings = loadSettings();
    if (this.transport instanceof LocalTransport) {
      this.transport.setAutoPass(you, this.settings.autoPass[you] ?? false);
      this.transport.setPassTimeout(this.settings.passTimeoutMs);
    }
    this.pushAutoPass();
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    // The tutorial's button follows the same flag. Its label and state come
    // from the step, so the end of a move repaints rather than guessing.
    if (this.tutor) {
      if (busy) this.root.querySelector<HTMLButtonElement>("#tut-go")?.setAttribute("disabled", "");
      else this.paint();
    }
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>("button.opt, #sel-confirm"))) {
      // A button the misclick guard is holding stays held: the end of a
      // submit is often the paint of a block question, and enabling
      // everything here would hand its No block straight back (§4.3). So
      // does a Confirm whose draft is no option.
      btn.disabled = busy || btn.dataset["guard"] !== undefined || btn.dataset["off"] !== undefined;
    }
  }
}

/**
 * Boot straight into `config/playtest-decks.json`, refusing to start on a
 * bad deck.
 *
 * NO LONGER THE APP'S ENTRY POINT — `main.ts` boots the shell, which deals
 * a real game (docs/shell-design.md). This is kept because the playtest
 * snapshot is still the fastest way to reach a mid-game position for a
 * hands-on look at a card, which is what it was written for; a fresh deal
 * spends its first turns influencing, on purpose.
 */
export function startFromConfig(
  root: HTMLElement,
  config: { seed: number; maxTurns: number | null; decks: DeckDef[] },
  resume = true,
): void {
  const check = validateDecks(config.decks);
  if (!check.ok) {
    root.innerHTML = `
      <div class="fatal">
        <h2>Playtest decks failed validation</h2>
        <p>Fix <code>config/playtest-decks.json</code> — deck lists are never
           silently dropped.</p>
        ${check.unknown.length ? `<p><b>Not in the V5 registry:</b> ${check.unknown.join(", ")}</p>` : ""}
        ${check.unsupported.length ? `<p><b>In the pool but not implemented yet:</b> ${check.unsupported.join(", ")}</p>` : ""}
        ${check.badCryptIds.length ? `<p><b>Not a V5 crypt card id:</b> ${check.badCryptIds.join(", ")}</p>` : ""}
        ${
          check.illegalDecks.length
            ? `<p><b>Not a legal deck (rulebook p. 14):</b></p><ul>${check.illegalDecks
                .map((d) => `<li>${d.seat} — ${d.problem}</li>`)
                .join("")}</ul>`
            : ""
        }
      </div>`;
    return;
  }
  if (check.poolMismatches.length) {
    // Not fatal — a scenario may want an odd pool — but a mid-game
    // snapshot that never paid for its vampires is not a position any
    // sequence of legal plays could reach, and it silently distorts every
    // pool-economy card in the game.
    console.warn(
      "[vtes] starting pool does not match what these seats' vampires cost " +
        "to influence: " +
        check.poolMismatches
          .map((m) => `${m.seat} has ${m.configured}, expected ${m.expected}`)
          .join("; "),
    );
  }
  if (check.inertAbilities.length) {
    // Not fatal — the vampire is a real card with real stats — but a
    // playtester must not assume its printed ability is doing anything.
    console.warn(
      "[vtes] these vampires' printed ability is not implemented, so their " +
        `card text does nothing: ${check.inertAbilities.join(", ")}`,
    );
  }
  const setup: GameSetup = {
    decks: config.decks,
    seed: config.seed,
    maxTurns: config.maxTurns,
  };
  // Resume the last game saved in this browser, if there is one.
  //
  // The automatic slot, which is the same store the shell reads — there
  // is ONE answer to "what games are saved?" and this is not a second
  // one. Note that this path does not WRITE that slot (see
  // `TableIdentity.autosave`): a playtest snapshot may read the last real
  // game, but it must never overwrite it.
  const saved = resume ? (loadSaves().find((s) => s.auto)?.game ?? null) : null;
  // One log file per playthrough, written into `logs/` by the dev server
  // so a session can be read back afterwards (docs/game-log-design.md).
  // The logger belongs to the transport, not here: only the authority sees
  // the AI's moves and the auto-passes.
  const transport = new LocalTransport({
    setup: saved?.setup ?? setup,
    ...(saved ? { commands: saved.commands } : {}),
    log: new GameLog(new DevServerSink(), saved?.setup ?? setup),
  });
  new DebugApp(root, transport);
}
