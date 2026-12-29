/**
 * Debug table renderer (docs/debug-ui-design.md §4).
 *
 * The whole screen is a pure function of (GameState, DecisionPoint). Full
 * re-render on every step: there is at most one decision per few hundred
 * milliseconds of human time, so this is free, and it removes an entire
 * class of stale-view bugs.
 *
 * It renders whatever state the transport hands it, which is MASKED to the
 * deciding seat unless the debug "Show all" setting is on — so a card the
 * viewer may not see arrives already face down and renders as a card back.
 * The renderer is not the place hidden information is decided.
 */

import type {
  CardInstance,
  Frame,
  GameEvent,
  GameState,
  MinionState,
  PermanentInPlay,
  SeatState,
} from "../engine/index.ts";
import type { DecisionPoint, LegalOption } from "../engine/index.ts";
import { UNDIRECTED, isAdvancedName, isFaceDown, isOwnCard, isSecondCopyFor, mergePartner, prisciBlock, resolvePerSeat } from "../engine/index.ts";
import { OUST_POOL, baseMasterActions, capacityOf, effectiveTitle, findMinion, currentIntercept, currentStealth, damageToCome, predatorOf, preyOf } from "../engine/index.ts";
// The one reader of the `seat=N,seat=N` allocation format is the one that
// writes it (`allocToParams` beside it), so the picker below cannot drift
// from the option ids the engine enumerates.
import { disciplineName } from "../cards/catalog.ts";
import { parseAlloc } from "../cards/effects/compile.ts";
import { canMerge, cardNamePattern, cardText, imageFor, mergeRefusal, rememberHandCards } from "./cardinfo.ts";
import { scanUrl } from "./localcards.ts";
import { disciplineMarkup } from "./disciplinechoice.ts";
import { chatLines, MAX_CHAT_TEXT } from "./chat.ts";
import { minionName, narrate, owned } from "./narrate.ts";
import type { RuleSection } from "./rules.ts";
import { CREDITS, RULE_SECTIONS, RULES_INTRO, highlight, searchRules } from "./rules.ts";
import type { LogNotice } from "./transport.ts";
import type { PassSwitches } from "./passswitches.ts";
import type { ConnectionBanner } from "./connection.ts";
import type { DropBanner } from "./dropseat.ts";
import { clockText } from "./dropseat.ts";
import { nudgedMessage, type NudgeButton } from "./nudge.ts";
import type { RewindBanner } from "./rewindask.ts";
import { phaseBarFor, type Tracker } from "./steps.ts";
import { seatColorFor } from "./chain.ts";
import { askFor, exitLabel, exitOption, nowFor, playedFor, waitFor, type PlayedCard } from "./bars.ts";
import {
  stageWindowFor,
  type BlockVotes,
  type CombatSide,
  type SeatVotes,
  type StageWindow,
  type VoteSourceCount,
  type VoteTally,
} from "./stagewindow.ts";
import { AI_SPEEDS, CARD_SIZES, CARD_TEXT_SIZES, PASS_TIMEOUTS, type CardSize } from "./settings.ts";
import { minimizeLabel } from "./playfields.ts";
import { lookPane, type LookSettings } from "./looks.ts";
import { controlsPanel, DEFAULT_KEYBINDS, type KeyAction } from "./keybinds.ts";
import { isGuarded } from "./misclick.ts";
import { playRowFor, type RowCard } from "./playrow.ts";
import {
  livePlan,
  planButtons,
  planTransfers,
  transferRows,
  transfersLeft,
  type PlanButtons,
  type TransferPlan,
} from "./transferplan.ts";
import type { Scene } from "./playback.ts";
import { compactLines, type CompactRow, type LogRow } from "./compactlog.ts";
import { stackPermanents } from "./stacks.ts";
import { BADGE_LABEL, seatBadge } from "./seatbadge.ts";
import { glowingMinions } from "./glow.ts";
import { handMenu, handMenuMarkup, type HandMenuView } from "./handmenu.ts";
import { asByHandChoice, builtPlays, isByHand } from "./byhandplays.ts";
import { CALLS_ASIDE, CALLS_IN_PLAY, handCards, handPlayBuiltOn } from "../engine/index.ts";
import { phaseTipFor, type PhaseTip } from "./phasetips.ts";
import { refusalText, versionRefusalText } from "./refusal.ts";
import { versionOf, type Refusal } from "../engine/refusals.ts";
import { judgeDataNow, judgeMarkup, type HelpTab } from "./judge.ts";
import { groupByOwner, optionTargets, tableCardName, tableOwner } from "./pointers.ts";
import type { SeatStats } from "./stats.ts";
import { lengthText } from "./stats.ts";
import type { DrawView, TimeLeft, TournamentEnding } from "./tournament.ts";
import { clockFace, vpText } from "./tournament.ts";
import type { HintEntry } from "./hint.ts";
import { callText, groupCardMenu, groupChoices, type ChoiceTile } from "./choices.ts";
import type { TutorialView } from "./tutorial.ts";
import { PLATFORM_VERSION } from "../version.ts";

/**
 * Who is sitting in a seat, for the thumbnail on their mat.
 *
 * A player's picture comes from their own profile; a bot has none, and
 * gets its initial on a plain tile rather than a borrowed face — the
 * point of the thumbnail is telling people apart, and a bot that looked
 * like a player would defeat it.
 */
export interface SeatFace {
  avatar: string | null;
  bot: boolean;
  /**
   * What to CALL this seat, when that differs from its id.
   *
   * Display only. A seat's name IS the engine's identifier for it — every
   * option id, the command log and every saved game are written in terms
   * of it — so a seat a bot took over is relabelled here and nowhere else.
   */
  label?: string;
}

function seatThumb(seat: string, face: SeatFace | undefined): string {
  const initial = esc((seat.trim()[0] ?? "?").toUpperCase());
  const cls = face?.bot ? "seatface bot" : "seatface";
  if (face?.avatar) {
    return `<span class="${cls}"><img src="${esc(face.avatar)}" alt="" /></span>`;
  }
  return `<span class="${cls}">${face?.bot ? "🤖" : initial}</span>`;
}

/** A title badge in words where the engine's value isn't one: a printed
 *  vote count (p. 40) and the one two-word title. */
const TITLE_BADGE: Record<string, string> = {
  votes1: "1 vote",
  votes2: "2 votes",
  innerCircle: "Inner Circle",
};

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The official KRCG scan for a card, as an <img>, with the card name as a
 * text fallback baked into the same element: `onerror` swaps in the name,
 * so an offline session or a 404 degrades to the readable text tile rather
 * than an empty box.
 *
 * `data-zoom` marks it for the hover magnifier.
 *
 * NO `title` ATTRIBUTE. The browser's own tooltip is the card name, and it
 * sits over the table for as long as the pointer rests there — which on a
 * board made entirely of cards means a name permanently in the way (owner
 * request: it should fade away after a few seconds). The name is drawn by
 * the magnifier instead, where it can be told to go (see `.zoomname`), and
 * `alt` still carries it for a failed scan and for a screen reader.
 */
function cardImage(
  name: string,
  cls: string,
  locked = false,
  /** Which back a face-down card shows: the caller knows what is there. */
  back: "crypt" | "library" = "library",
): string {
  // A card this viewer may not see renders as a card BACK, the way it sits
  // on the table — not as a blank or a name they should not know. The "?"
  // behind the scan shows if the scan fails. Nothing here names the card.
  if (isFaceDown({ name })) {
    return `<div class="scanwrap cardback ${cls} ${locked ? "locked" : ""}">
    <span class="scanfallback">?</span>
    <img class="scan" src="${esc(scanUrl(`https://static.krcg.org/card/cardback${back}.jpg`))}" alt=""
         loading="lazy" onerror="this.classList.add('failed')" />
  </div>`;
  }
  const src = imageFor(name);
  const label = esc(name);
  // The name sits behind the image. If the scan fails to load, `failed`
  // hides the <img> and the name shows through — so an offline session
  // degrades to the readable text tile instead of an empty box.
  const fallback = `<span class="scanfallback">${label}</span>`;
  if (!src) {
    // A card with text but no scan (a hand card saved before its def held
    // one) still zooms: the panel shows its text with no picture.
    const zoom = cardText(name) !== null ? ` data-zoom="" data-name="${label}"` : "";
    return `<div class="scanwrap ${cls} ${locked ? "locked" : ""}"${zoom}>${fallback}</div>`;
  }
  return `<div class="scanwrap ${cls} ${locked ? "locked" : ""}">
    ${fallback}
    <img class="scan" src="${esc(src)}" alt="${label}"
         loading="lazy" data-zoom="${esc(src)}"
         onerror="this.classList.add('failed')" />
  </div>`;
}

/**
 * THE TABLE IS AN INTERFACE TOO — the hand's rule, applied to the board.
 *
 * A card in your hand with a legal play is lit, badged with how many plays
 * it has, and clicked. Everything a minion or a card in play could do sat
 * in a list of buttons at the bottom of the screen instead, named by ids
 * the player had to match up against the table by eye. Now it does not:
 * an option that is ABOUT a card on the table is offered ON that card.
 *
 * Which card an option is about needs no id parsing — `LegalOption`
 * already carries it structurally (`minion`, `source`, `castVote.source`),
 * which is the richer-options principle paying out a second time
 * (docs/richer-options-design.md).
 *
 * An option lights EVERY table card it names, so a granted rush appears
 * both on the card granting it and on the minion that would perform it,
 * and a diablerie appears on the diablerist and on their victim. The badge
 * means "things you can do involving this card", which is true of each.
 */
export interface TableCtx {
  /** Table entity id → the options about it. */
  actions: Map<string, LegalOption[]>;
  /** Card in play → the cards SET ASIDE on it that this viewer may read
   *  (`readableStores`). */
  stores: Map<string, CardInstance[]>;
  /** The card the player has clicked open, if it is on the table. */
  selected: string | null;
  state: GameState;
  /** Answers given so far in the open card's stepped menu (`playMenu`).
   *  Pure view state; it never reaches the engine. */
  narrow: Record<string, string>;
  /** Uncontrolled vampire → its transfer plan buttons (§4.2). Absent or
   *  empty when the decision offers no transfer. */
  plan?: Map<string, PlanButtons>;
  /** The first copies of the stacks the player has spread out (§3.4). */
  spread?: ReadonlySet<string>;
  /** Minions offered an action in your own minion phase (§3.8). */
  glow?: ReadonlySet<string>;
  /** The option a hint points at (§7.3): the table card that offers it
   *  is marked. Absent or null marks nothing. */
  hinted?: string | null;
  /** Whose "you" a card menu's groups speak to. */
  you?: string | null;
}

/** The +1 and −1 buttons under an uncontrolled vampire (§4.2). They carry
 *  `data-tplan`, never `data-opt`: pressing one plans, it sends nothing. */
function planButtonsMarkup(id: string, b: PlanButtons | undefined): string {
  if (!b) return "";
  const delta = b.delta === 0 ? "" : b.delta > 0 ? `+${b.delta}` : `−${-b.delta}`;
  return `<div class="tplan">
    <button class="tplanbtn" data-tplan="-1:${esc(id)}" ${b.down ? "" : "disabled"}
      title="plan one fewer counter on this vampire">−1</button>
    <span class="tplandelta">${delta}</span>
    <button class="tplanbtn" data-tplan="1:${esc(id)}" ${b.up ? "" : "disabled"}
      title="plan one more counter on this vampire">+1</button>
  </div>`;
}

/** The plan and its one Confirm, over the decision bar (§4.2). Empty when
 *  nothing is planned. */
function planBarMarkup(
  plan: TransferPlan | null,
  dp: DecisionPoint | null,
  state: GameState,
): string {
  const live = livePlan(plan, dp);
  if (!live) return "";
  const nameOf = (id: string): string => {
    for (const s of state.seats) for (const u of s.uncontrolled) if (u.card.id === id) return u.card.name;
    return id;
  };
  const rows = [...transferRows(dp, live).values()].filter((r) => r.delta !== 0);
  // A merge burns the counters on the card that joins (p. 37), and it needs
  // all 4 transfers, so say so before pool goes there.
  const wasted = rows.filter((r) => r.delta > 0 && r.add?.kind === "transferToVampire" && r.add.mergesWith);
  const used = planTransfers(live, dp);
  const left = transfersLeft(state);
  return `<div class="tplanbar" id="tplanbar">
    <b>Transfer plan</b>
    ${rows
      .map(
        (r) =>
          `<span class="tplanrow">${esc(nameOf(r.minion))} ${r.delta > 0 ? `+${r.delta}` : `−${-r.delta}`}</span>`,
      )
      .join("")}
    <span class="dim">uses ${used} of ${left} transfer${left === 1 ? "" : "s"}</span>
    ${wasted
      .map((r) => `<span class="tplannote">Counters on ${esc(nameOf(r.minion))} are burned when it merges.</span>`)
      .join("")}
    <button id="tplan-confirm" class="primary">Confirm transfers</button>
    <button id="tplan-clear">Clear</button>
  </div>`;
}

/**
 * CARDS HELD ASIDE ON A CARD IN PLAY, for the ones this viewer may look at.
 *
 * A card in play can hold cards out of play on it — neither hand, nor
 * library, nor in play (`PermanentInPlay.stored`, docs/library-search-
 * design.md §5). Six of them hold theirs FACE DOWN, and every one of the
 * six lets its owner look: five print it ("you can look at the cards at
 * any time" — Shilmulo Tarot, Gift of Proteus, Storage Annex, Delivery
 * Truck, The Erciyes Fragments) and Maabara's card is public anyway, since
 * "all other players can see which card is selected from the ash heap"
 * [ANK 20200523].
 *
 * WHICH IS WHY THIS ASKS NO QUESTION OF ITS OWN. The permission has
 * already been decided upstream, by `maskStore` in the redaction: a store
 * whose cards this viewer may read arrives with their names on, and one
 * they may not arrives face down. Reading the names back out is therefore
 * the same answer, and a second rule here would be a second chance to
 * leak. A partly-readable store cannot happen — the mask is per entry —
 * but it is tested for rather than assumed, because "some names" would
 * mean the rule above had changed.
 */
export function readableStores(state: GameState): Map<string, CardInstance[]> {
  const out = new Map<string, CardInstance[]>();
  const add = (p: PermanentInPlay): void => {
    const stored = p.stored ?? [];
    if (stored.length === 0 || stored.some((c) => isFaceDown(c))) return;
    out.set(p.card.id, stored);
  };
  for (const s of state.seats) {
    for (const p of s.permanents) add(p);
    for (const m of s.minions) for (const p of m.attached) add(p);
  }
  return out;
}

/** Every id that is DRAWN on the table — the only keys an option may be
 *  indexed under, so a vote from the Edge or a strike is not mistaken for
 *  a card and quietly dropped from the action bar. */
function tableEntityIds(state: GameState): Set<string> {
  const ids = new Set<string>();
  for (const s of state.seats) {
    for (const m of s.minions) {
      ids.add(m.id);
      for (const p of m.attached) ids.add(p.card.id);
    }
    for (const p of s.permanents) ids.add(p.card.id);
    for (const u of s.uncontrolled) ids.add(u.card.id);
  }
  return ids;
}

/** Every legal option, indexed by the table card it is about. */
export function actionsByTableCard(
  dp: DecisionPoint | null,
  state: GameState,
): Map<string, LegalOption[]> {
  const drawn = tableEntityIds(state);
  // A merged vampire is one card on the table, under one ID.
  const mergedInto = new Map<string, string>();
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.merged) for (const c of [m.merged.base, m.merged.advanced]) mergedInto.set(c.id, m.id);
    }
  }
  const by = new Map<string, LegalOption[]>();
  const add = (id: string | null | undefined, o: LegalOption): void => {
    const key = id ? (mergedInto.get(id) ?? id) : null;
    if (!key || !drawn.has(key)) return;
    const list = by.get(key) ?? [];
    if (!list.includes(o)) list.push(o);
    by.set(key, list);
  };
  for (const o of dp?.options ?? []) {
    switch (o.kind) {
      case "takeAction":
        // THE ACTOR'S CARD ONLY.
        //
        // Diablerie and rescue name a victim in somebody's torpor region,
        // and this used to index them under that victim as well, on the
        // theory that the victim's card is where a player looks for them.
        // What that actually drew was a torpor vampire lit up with an
        // eight-option menu of rescues and diableries — and "a vampire in
        // torpor can perform no action except the leave torpor action"
        // (p. 34), so the table was showing the opposite of the rule
        // (owner report). The engine was right all along: it offers a
        // torpor vampire nothing but `leave:<id>`.
        //
        // They are still reachable, on the READY vampire that would
        // perform them, which is whose action it is.
        add(o.minion, o);
        break;
      case "declareBlock":
      case "burnForIntercept":
      case "burnForPenalty":
      case "burnForBleed":
      case "burnForUnlock":
      case "markRedList":
      case "cancelBlock":
      case "cancelVotes":
      case "transferToVampire":
      case "transferToPool":
      case "influenceOut":
        add(o.minion, o);
        break;
      // On both cards: the player may look at either one.
      case "mergeVampires":
        add(o.minion, o);
        add(o.with, o);
        break;
      case "useAbility":
        add(o.source, o);
        break;
      case "useEntryAction":
        add(o.source, o);
        add(o.minion, o);
        break;
      case "castVote":
        // "edge" and "caller" are not cards; `add` drops them, and they
        // stay on the bar where they belong. A ballot is drawn on its
        // vampire, as that vampire's votes are.
        add(o.ballot && o.minion ? o.minion : o.source.startsWith("card:") ? o.source.slice(5) : o.source, o);
        break;
      default:
        break;
    }
  }
  return by;
}

/**
 * The lit-and-badged treatment, for any card on the table.
 *
 * "Look at the cards set aside on this" counts as one of the entries: it
 * is not an engine option — nothing in the game changes — but it is one of
 * the things clicking this card can do, and giving it its own gesture
 * would be a second way to open a card (owner request, 2026-09-20).
 */
function tableActionMarks(id: string, ctx: TableCtx | null): { cls: string; body: string } {
  const opts = ctx?.actions.get(id) ?? [];
  const stored = ctx?.stores.get(id) ?? [];
  const count = opts.length + (stored.length > 0 ? 1 : 0);
  if (count === 0) return { cls: "", body: "" };
  const open = ctx!.selected === id;
  const hinted = ctx!.hinted != null && opts.some((o) => o.id === ctx!.hinted);
  return {
    cls: `actionable${open ? " selected" : ""}${hinted ? " hinted" : ""}`,
    body:
      `<span class="playdot" title="${count} action(s)">${count}</span>` +
      (open
        ? playMenu(
            opts,
            ctx!.state,
            "down",
            stored.length > 0 ? { id, count: stored.length } : null,
            ctx!.narrow,
            { name: tableCardName(ctx!.state, id), you: ctx!.you ?? null },
          )
        : ""),
  };
}

/**
 * The cards set aside on a card in play, as teal pips over its scan.
 *
 * The same treatment counters get, and deliberately the same colour
 * (owner request): what is on a card that is not blood reads teal at this
 * table. Bottom RIGHT, because `counterOverlay` holds the bottom left and
 * one card can carry both.
 */
function storeOverlay(n: number): string {
  if (n <= 0) return "";
  return `<div class="store-overlay" title="${n} card(s) set aside">${pips(n, "counters")}</div>`;
}

/** Who owes this boon (Life Boon) — otherwise invisible on the table, and a
 *  feature that cannot be seen reads as one that is absent. */
function boonOverlay(debtor: string | undefined, creditor?: string): string {
  if (debtor) {
    return `<div class="store-overlay" title="Owed by ${esc(debtor)}">→ ${esc(debtor)}</div>`;
  }
  // The other direction: this card's controller owes (Extremis Boon).
  if (creditor) {
    return `<div class="store-overlay" title="Owed to ${esc(creditor)}">← ${esc(creditor)}</div>`;
  }
  return "";
}

/** The Methuselahs whom a card gives two master phase actions (Rumors of
 *  Gehenna). The scan can't say whom its caller chose.
 *  docs/laibon-design.md §4 */
function chosenSeatsBadge(p: PermanentInPlay): string {
  const n = p.statics.chosenSeatMasterActions;
  if (n === undefined || !p.chosenSeats?.length) return "";
  const who = esc(p.chosenSeats.join(", "));
  return `<span class="badge named" title="${who}: ${n} master phase actions each turn, instead of 1">${n} master actions: ${who}</span>`;
}

/** Between which two vampires a favor is (King's Favor), on the card itself,
 *  or that it does nothing any more. */
function favorBadge(p: PermanentInPlay, state: GameState | undefined): string {
  if (!p.statics.favorBarsBlock || !state) return "";
  const pair = favorNames(p, state);
  return pair
    ? `<span class="badge named" title="${pair.by} can't block ${pair.to}">${pair.by} owes ${pair.to}</span>`
    : `<span class="badge silenced" title="One of its two vampires has left play">Does nothing</span>`;
}

/** Both vampires' names, ready to draw, while both are in play. */
function favorNames(p: PermanentInPlay, state: GameState): { to: string; by: string } | null {
  if (!p.favor || !findMinion(state, p.favor.to) || !findMinion(state, p.favor.by)) return null;
  return { to: esc(minionName(state, p.favor.to)), by: esc(minionName(state, p.favor.by)) };
}

/** The favors that a vampire owes or is owed, on the vampire, because the card
 *  is on its controller's side of the table. */
function favorsOf(m: MinionState, state: GameState | undefined): string {
  return (state?.seats ?? [])
    .flatMap((s) => s.permanents)
    .map((p) => {
      const pair = p.statics.favorBarsBlock ? favorNames(p, state!) : null;
      if (!pair) return "";
      const card = esc(p.card.name);
      if (p.favor!.by === m.id) {
        return `<span class="badge named" title="${card}: ${pair.by} can't block ${pair.to}">Owes ${pair.to} a favor</span>`;
      }
      return p.favor!.to === m.id
        ? `<span class="badge named" title="${card}: ${pair.by} can't block ${pair.to}">Owed a favor by ${pair.by}</span>`
        : "";
    })
    .join("");
}

/** Blood/life as pips, with the number for anything above a handful. */
function pips(n: number, extra = ""): string {
  const cls = extra ? `pips ${extra}` : "pips";
  if (n <= 0) return `<span class="${cls} empty">—</span>`;
  if (n > 6) return `<span class="${cls}">●×${n}</span>`;
  return `<span class="${cls}">${"●".repeat(n)}</span>`;
}

/**
 * The counters on a card in play, laid over its scan the way blood sits
 * over a vampire's.
 *
 * They used to be a number in a corner badge the size of the card's border,
 * which is not something a player tracking The Gate of Acheron's clock can
 * read across the table. Same pips as blood, teal rather than red: counters
 * on a card are not blood, and telling the two apart at a glance is the
 * whole reason the colour differs.
 */
function counterOverlay(n: number | undefined): string {
  if (!n || n <= 0) return "";
  return `<div class="counter-overlay" title="${n} counter(s)">${pips(n, "counters")}</div>`;
}

function disciplineList(m: MinionState): string {
  const entries = Object.entries(m.disciplines);
  // An ally's "as a vampire" levels are not Disciplines it has
  // [LSJ 19980303], so they are drawn apart and labelled
  // (docs/tremere-antitribu-design.md §6.3).
  const asVampire = Object.entries(m.playsAsVampire ?? {});
  const chip = ([d, lvl]: [string, string]): string =>
    `<span class="disc ${lvl}">${esc(d)}${lvl === "superior" ? "◆" : "▪"}</span>`;
  const playsAs =
    asVampire.length > 0
      ? `<span class="dim">plays as a vampire:</span> ${asVampire.map(chip).join(" ")}`
      : "";
  if (entries.length === 0) return playsAs || `<span class="dim">no disciplines</span>`;
  return [entries.map(chip).join(" "), playsAs].filter(Boolean).join(" ");
}

/**
 * The card a minion's OWN text rides in on, which must never be drawn.
 *
 * A crypt card's ability, an ally's card text and a token vampire's card
 * all reach play as a SELF-ATTACHED entry — that is what lets the whole
 * `permanent` vocabulary reach them without a second set of rules
 * (docs/crypt-plan.md §2). The engine's own test for one is that its card
 * id IS the minion's id (`minionTags` in derived.ts), and that identity is
 * what makes hiding it safe: an option about it is indexed under the same
 * key as the minion, so `minionTile` already lights and badges it. Nothing
 * becomes unreachable — which is the property to preserve, since a missing
 * option looks exactly like an illegal one. A merged vampire's other card
 * has an ID of its own, so `actionsByTableCard` files it under the minion.
 */
function isSelfEntry(m: MinionState, p: PermanentInPlay): boolean {
  return isOwnCard(m, p.card.id);
}

/** The base card under a merged vampire's advanced one, which is how the
 *  two lie on a table (p. 37): its text still applies, so it has to be there
 *  to read. No `data-tcard`, because the options are on the vampire.
 *  docs/anarchs-design.md §8.8 */
function baseCardUnder(m: MinionState): string {
  return m.merged
    ? `<div class="attached-card basecard" title="The base card: its text still applies, and nothing else on it (p. 37)">
        ${cardImage(m.merged.base.name, "tiny", false, "crypt")}
      </div>`
    : "";
}

/** The merged badge, on the table and in the uncontrolled region. */
function mergedBadge(m: MinionState): string {
  return m.merged
    ? `<span class="badge merged" title="Merged: ${esc(m.merged.advanced.name)} on ${esc(m.merged.base.name)}. Everything on the advanced card applies, and the text on the base card (p. 37)">merged</span>`
    : "";
}

/** Why an uncontrolled vampire that this seat already has can't come out,
 *  and what to do with it instead. Asked only of a card that the viewer can
 *  read. docs/anarchs-design.md §8.1, §8.8 */
function secondCopyBadge(seat: SeatState, card: MinionState): string {
  if (isFaceDown(card) || !isSecondCopyFor(seat, card)) return "";
  if (mergePartner(seat, card, canMerge)) {
    return `<span class="badge merged" title="You control the ${isAdvancedName(card.name) ? "base" : "advanced"} version of this vampire, so this card can't come out. In your influence phase, 4 transfers and 1 pool merge the two into one vampire (p. 37)">merges: 4 transfers + 1 pool</span>`;
  }
  // The other version, whose [MERGED] line can't be played: say why.
  const other = mergePartner(seat, card, () => true);
  const why = other ? mergeRefusal(isAdvancedName(card.name) ? card.name : other.name) : null;
  return `<span class="badge copy" title="You already have this vampire, so this copy can't come out while that one stays (p. 17)${
    why === null ? "" : `. These two can't merge here, because ${esc(why)}`
  }">already in play</span>`;
}

function attachedList(m: MinionState, ctx: TableCtx | null): string {
  const attached = m.attached.filter((p) => !isSelfEntry(m, p));
  const under = baseCardUnder(m);
  if (attached.length === 0 && under === "" && !m.turnedDown?.length) return "";
  // Equipment, retainers and attached masters render as their own (small)
  // scans, tucked under the minion they sit on. So does a card that is out of
  // play until the end of the action (Kerrie), which everybody saw there, or
  // while its title is contested (Guruhi Kholo).
  return `<div class="attached-cards">${under}${attached
    .map((p) => {
      const mark = tableActionMarks(p.card.id, ctx);
      return `<div class="attached-card ${mark.cls}" data-tcard="${esc(p.card.id)}">
        ${cardImage(p.card.name, "tiny", p.locked)}
        ${counterOverlay(p.counters)}
        ${storeOverlay((p.stored ?? []).length)}
        ${silencedBadge(p)}
        ${namedCounterBadges(p)}
        ${chosenDisciplineBadge(p)}
        ${mark.body}
      </div>`;
    })
    .join("")}${(m.turnedDown ?? [])
    .map(
      (p) => `<div class="attached-card" data-tcard="${esc(p.card.id)}">
        ${cardImage(p.card.name, "tiny", p.locked)}
        <span class="badge silenced" title="${esc(p.card.name)} is face down, out of play">${p.tags.includes("title") ? "Out of play while its title is contested" : "Out of play until the end of the action"}</span>
      </div>`,
    )
    .join("")}</div>`;
}

/** The Discipline that a card gives a level of because its controller chose
 *  it (Reliquary: Akunanse Remains). Nothing on the scan says which.
 *  docs/laibon-design.md §4 */
function chosenDisciplineBadge(p: PermanentInPlay): string {
  const clan = p.statics.chosenDisciplineBoost?.clan;
  if (clan === undefined || !p.chosenDiscipline) return "";
  const name = esc(disciplineName(p.chosenDiscipline));
  return `<span class="badge named" title="An ${esc(clan)} with ${esc(p.card.name)} has an additional level of ${name}">+1 ${name}</span>`;
}

/** Counters that another card put on this one (Dominique's vandal counters),
 *  by name, because the pips are the card's own. A player has to see how
 *  close the location is to burning. docs/sabbat-clans-design.md §8 */
function namedCounterBadges(p: PermanentInPlay): string {
  return Object.entries(p.namedCounters ?? {})
    .filter(([, n]) => n > 0)
    .map(
      ([kind, n]) =>
        `<span class="badge named" title="${n} ${esc(kind)} counter(s) on ${esc(p.card.name)}">${esc(kind)} ${n}</span>`,
    )
    .join("");
}

/** A card that does nothing for now: a retainer that has lost its abilities
 *  until this combat ends (Stanislava), or a card for a sect or clan its
 *  bearer isn't of. The scan still prints them, so the table has to say it.
 *  docs/anarchs-design.md §8.3, docs/red-list-design.md §8 */
function silencedBadge(p: PermanentInPlay): string {
  if (!p.silenced) return "";
  const only = p.silenced.statics.onlyForBearer;
  const why = only
    ? `works only for ${only.clan ?? (only.sect === "anarch" ? "an Anarch" : `a ${only.sect!.charAt(0).toUpperCase()}${only.sect!.slice(1)} vampire`)}`
    : "has lost its abilities until this combat ends";
  return `<span class="badge silenced" title="${esc(p.card.name)} ${esc(why)}">no abilities</span>`;
}

/** The title badge. A title that doesn't fit the vampire's sect is still on
 *  the vampire but gives nothing (p. 39), so the badge says so. */
function titleBadge(m: MinionState): string {
  if (!m.title) return "";
  const name = esc(TITLE_BADGE[m.title] ?? m.title);
  return effectiveTitle(m) !== null
    ? `<span class="badge title">${name}</span>`
    : `<span class="badge title dormant" title="No benefit from this title while ${esc(m.name)} is ${esc(m.sect ?? "of no sect")}">${name} (dormant)</span>`;
}

/**
 * A minion: the actual card scan, with the state that a physical table
 * would show with counters and card orientation laid over it — blood pips,
 * named counters, and a 90° turn for locked, the way a locked card really
 * sits on the table.
 */
function minionTile(m: MinionState, highlight: boolean, ctx: TableCtx | null): string {
  const mark = tableActionMarks(m.id, ctx);
  const badges = [
    m.inTorpor ? `<span class="badge torpor">torpor</span>` : "",
    // Rowan Ring's and Wooden Stake's mark, which no card has to be there for
    // any more [LSJ 19980831].
    m.inTorpor && m.noUnlockWhileInTorpor
      ? `<span class="badge torpor" title="${esc(m.name)} doesn't unlock as normal while in torpor">Doesn't unlock in torpor</span>`
      : "",
    m.awake ? `<span class="badge awake">awake</span>` : "",
    titleBadge(m),
    mergedBadge(m),
    // The scan shows the printed sect, and nothing else on the table says
    // that a vampire changed it: the Become Anarch action leaves no card.
    m.printedSect !== undefined && m.sect !== null && m.sect !== m.printedSect
      ? `<span class="badge sect" title="${esc(m.name)}'s sect is now ${esc(m.sect)}">${esc(m.sect)}</span>`
      : "",
    // Red List leaves no card on the minion that it makes Red List either.
    m.redList
      ? `<span class="badge sect" title="${esc(m.name)} became Red List: any Methuselah can mark it and enter combat with it (p. 41)">Red List</span>`
      : "",
    // Political Struggle's, which no card in play shows any more.
    m.votesGained ? `<span class="badge title">+${m.votesGained} votes</span>` : "",
    favorsOf(m, ctx?.state),
  ].join("");
  const counters = m.counters
    ? Object.entries(m.counters)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `<span class="chip counter">${esc(k)} ${v}</span>`)
        .join("")
    : "";
  const corruption = m.corruption
    ? Object.entries(m.corruption)
        .filter(([, v]) => v > 0)
        .map(([seat, v]) => `<span class="chip counter">corr ${esc(seat)} ${v}</span>`)
        .join("")
    : "";
  return `
    <div class="minion ${m.kind} ${m.inTorpor ? "in-torpor" : ""} ${highlight ? "acting" : ""} ${mark.cls}${
      ctx?.glow?.has(m.id) ? " glow" : ""
    }"
         data-minion="${esc(m.id)}" data-tcard="${esc(m.id)}">
      <div class="cardslot">
        ${cardImage(m.name, "minion-scan", m.locked, m.kind === "vampire" ? "crypt" : "library")}
        <div class="blood-overlay" data-flow="blood:${esc(m.id)}">${pips(m.blood)}</div>
        ${m.kind === "vampire" ? `<div class="cap-overlay">${capacityOf(m)}</div>` : ""}
        ${mark.body}
        ${
          // The turned card shows it; this says it to a screen reader.
          m.locked ? `<span class="sr">locked</span>` : ""
        }
      </div>
      <div class="mline">
        ${badges}
      </div>
      <div class="mdisc">${disciplineList(m)}</div>
      ${counters || corruption ? `<div class="attached">${counters}${corruption}</div>` : ""}
      ${attachedList(m, ctx)}
    </div>`;
}

function permanentTile(p: PermanentInPlay, ctx: TableCtx | null, copies = 1): string {
  const mark = tableActionMarks(p.card.id, ctx);
  // A STACK (§3.4) carries `data-stack`; clicking it spreads it out until
  // the next decision. It never has an option on it, by construction.
  return `<div class="perm-card ${mark.cls}${copies > 1 ? " stacked" : ""}" data-tcard="${esc(p.card.id)}"${
    copies > 1 ? ` data-stack="${esc(p.card.id)}" title="${copies} copies: click to spread them out"` : ""
  }>
    ${cardImage(p.card.name, "small", p.locked)}
    ${copies > 1 ? `<span class="stackcount">×${copies}</span>` : ""}
    ${counterOverlay(p.counters)}
    ${storeOverlay((p.stored ?? []).length)}
    ${boonOverlay(p.boonTarget, p.boonCreditor)}
    ${namedCounterBadges(p)}
    ${chosenSeatsBadge(p)}
    ${favorBadge(p, ctx?.state)}
    ${mark.body}
  </div>`;
}

/**
 * The seats in TABLE ORDER STARTING FROM YOU — you, your prey, their prey,
 * … round to your predator.
 *
 * The array order is the table order already (prey is the next seat), so
 * this is a rotation and nothing more. What it fixes is that the mats used
 * to be drawn in raw array order, which put your prey and your predator
 * wherever the deal happened to leave them: you had to read the "prey ·
 * predator" line on each mat to work out which way round the table went.
 * Rotated, the direction of play is the direction you read in, and your
 * own mat is always first.
 *
 * A spectator has no seat, so they get the array as dealt.
 */
function seatsAroundTable(state: GameState, localSeat: string | null): Array<SeatState | null> {
  const at = localSeat === null ? -1 : state.seats.findIndex((s) => s.id === localSeat);
  const order =
    at < 0 ? state.seats : [...state.seats.slice(at), ...state.seats.slice(0, at)];
  const cols = seatColumns(order.length);
  const rows = Math.ceil(order.length / cols);
  // One row or one column IS a ring already — there is no second axis to
  // go round.
  if (rows < 2 || cols < 2) return order;

  // The grid cells, walked CLOCKWISE round the perimeter from the top
  // left: across the top, down the right, back along the bottom, up the
  // left. Row-major placement would instead read left-to-right on BOTH
  // rows, which is why a four-seat table put the predator diagonally
  // opposite and the seat below you was your prey's prey (owner report).
  const cells: Array<[number, number]> = [];
  for (let c = 0; c < cols; c++) cells.push([0, c]);
  for (let r = 1; r < rows; r++) cells.push([r, cols - 1]);
  for (let c = cols - 2; c >= 0; c--) cells.push([rows - 1, c]);
  for (let r = rows - 2; r >= 1; r--) cells.push([r, 0]);

  // Placed into the grid, then read back row-major. HOLES ARE KEPT as
  // nulls: dropping them here would shift the next mat into another column
  // and undo the placement.
  const grid: Array<SeatState | null> = new Array(rows * cols).fill(null);
  order.forEach((s, i) => {
    const cell = cells[i];
    if (cell) grid[cell[0] * cols + cell[1]] = s;
  });
  return grid;
}

/** The mats by column: the grid of `seatsAroundTable` read down instead of
 *  across, so that a short mat leaves no gap under it. Holes are dropped. */
function tableColumns(state: GameState, localSeat: string | null): SeatState[][] {
  const columns: SeatState[][] = Array.from({ length: seatColumns(state.seats.length) }, () => []);
  seatsAroundTable(state, localSeat).forEach((s, i) => {
    if (s) columns[i % columns.length]!.push(s);
  });
  return columns;
}

/**
 * Nudge on the asked seat's mat (docs/meialua-ideas-design.md §5.2).
 * Drawn HIDDEN until the decision has been open 20 seconds — `data-due` is
 * when, and the table shows it then without a repaint. Once this player
 * has nudged, it says so and can't be pressed again.
 */
export function nudgeMarkup(b: NudgeButton, now = Date.now()): string {
  if (b.sent) {
    return `<button class="nudge" data-due="${b.dueAt}" disabled title="You nudged this player">Nudged</button>`;
  }
  return `<button class="nudge" data-due="${b.dueAt}"${now < b.dueAt ? " hidden" : ""} title="Play an alert on this player's screen">Nudge</button>`;
}

/** One player mat, with every zone the physical table has (design §4). */
function seatMat(
  state: GameState,
  seat: SeatState,
  dp: DecisionPoint | null,
  face: SeatFace | undefined,
  ctx: TableCtx | null,
  /** This viewer's own seat — the only one whose decks open. */
  localSeat: string | null,
  /** The Nudge button (§5.2), drawn on this mat when it is the asked seat's. */
  nudge: NudgeButton | null = null,
  /** Whether the mat is minimized; null draws no button to do it. */
  minimized: boolean | null = null,
): string {
  const ready = seat.minions.filter((m) => !m.inTorpor);
  const torpor = seat.minions.filter((m) => m.inTorpor);
  const acting = state.frames.find((f) => f.kind === "action");
  const actingId = acting && acting.kind === "action" ? acting.acting : null;

  // Empty sections share one line instead of taking a group each.
  const groups: string[] = [];
  const none: string[] = [];
  const zone = (label: string, body: string): void => {
    if (body === "") {
      none.push(label.toLowerCase());
      return;
    }
    groups.push(
      `<div class="pfgroup${label === "Ready" ? "" : " ctl"}" title="${label}"><div class="pflabel">${label}</div><div class="zbody">${body}</div></div>`,
    );
  };

  zone("Ready", ready.map((m) => minionTile(m, m.id === actingId, ctx)).join(""));
  zone("Torpor", torpor.map((m) => minionTile(m, false, ctx)).join(""));
  zone(
    "Uncontrolled",
    seat.uncontrolled
      .map((u) => {
        const mark = tableActionMarks(u.card.id, ctx);
        return `<div class="minion uncontrolled ${mark.cls}" data-tcard="${esc(u.card.id)}">
                  <div class="cardslot">
                    ${cardImage(u.card.name, "minion-scan", false, "crypt")}
                    ${mark.body}
                    <div class="blood-overlay" data-flow="unc:${esc(u.card.id)}">${pips(u.counters)}</div>
                    ${isFaceDown(u.card) ? "" : `<div class="cap-overlay">${capacityOf(u.card)}</div>`}
                  </div>
                  ${
                    // A face-down card shows only the counters stacked on it
                    // — its capacity and Disciplines are unreadable (p. 14).
                    isFaceDown(u.card)
                      ? `<div class="mline"><span class="mid">${u.counters} counters</span></div>`
                      : `<div class="mline"><span class="mid">${u.counters}/${capacityOf(u.card)} to control</span></div>
                         <div class="mdisc">${disciplineList(u.card)}</div>
                         ${mergedBadge(u.card)}${secondCopyBadge(seat, u.card)}
                         ${u.card.merged ? `<div class="attached-cards">${baseCardUnder(u.card)}</div>` : ""}`
                  }
                  ${planButtonsMarkup(u.card.id, ctx?.plan?.get(u.card.id))}
                </div>`;
      })
      .join(""),
  );
  zone(
    "Cards in play",
    // STACKED COPIES (§3.4): identical plain copies are one tile.
    stackPermanents(
      seat.permanents,
      (id) => (ctx?.actions.has(id) ?? false) || (ctx?.stores.has(id) ?? false) || ctx?.selected === id,
      ctx?.spread,
    )
      .map((s) => permanentTile(s.entry, ctx, s.ids.length))
      .join(""),
  );

  // Who they bleed and who bleeds them. Read through `preyOf`/`predatorOf`
  // rather than the seat array, so an OUST moves it (p. 15). A one-seat
  // table names nobody.
  const rel =
    seat.ousted || state.seats.filter((s) => !s.ousted).length < 2
      ? ""
      : `prey ${esc(preyOf(state, seat.id))} &middot; predator ${esc(predatorOf(state, seat.id))}`;
  const min = minimized === null ? null : minimizeLabel(minimized);

  return `
    <section class="mat ${seat.ousted ? "ousted" : ""} ${dp?.seat === seat.id ? "deciding" : ""}${
      minimized ? " mini" : ""
    }${localSeat === seat.id ? " own" : ""}" data-seat="${esc(seat.id)}">
      <header>
        ${seatThumb(seat.id, face)}
        <span class="seatname" data-matview="${esc(seat.id)}" title="Show this player's area full width${
          // A narrow mat hides `.rel` and can cut a long name short.
          `\n${esc(face?.label ?? seat.id)}${rel ? `: ${rel}` : ""}`
        }">${esc(face?.label ?? seat.id)}</span>
        ${(() => {
          // THE SEAT'S RELATION TO YOU (§3.7); none for a spectator.
          const b = seatBadge(state, localSeat, seat.id);
          return b ? `<span class="relbadge ${b}">${BADGE_LABEL[b]}</span>` : "";
        })()}
        ${rel ? `<span class="rel">${rel}</span>` : ""}
        ${state.edge === seat.id ? `<span class="badge edge">EDGE</span>` : ""}
        ${Object.entries(seat.counters ?? {})
          .map(([name, c]) => `<span class="badge" title="${esc(`${name} counter (${c.card})`)}">${esc(name)}</span>`)
          .join("")}
        ${
          // Rumors of Gehenna's: the card can be on anybody's side.
          !seat.ousted && baseMasterActions(state, seat.id) > 1
            ? `<span class="badge" title="A card in play gives ${esc(seat.id)} ${baseMasterActions(state, seat.id)} master phase actions each turn, instead of 1">${baseMasterActions(state, seat.id)} master actions</span>`
            : ""
        }
        ${seat.ousted ? `<span class="badge out">ousted</span>` : ""}
        ${nudge?.seat === seat.id ? nudgeMarkup(nudge) : ""}
        <span class="spacer"></span>
        <span class="pool" title="pool" data-flow="pool:${esc(seat.id)}">🩸 ${seat.pool}</span>
        <span class="vp" title="victory points">VP ${seat.victoryPoints}</span>
        ${
          // Temptation of Greater Power's credit: owed, and paid 1 a turn.
          (seat.poolDebt ?? 0) > 0
            ? `<span class="badge debt" title="pool owed to the blood bank: 1 is paid in each discard phase">owes ${seat.poolDebt}</span>`
            : ""
        }
        ${
          min
            ? `<button class="pfmin" data-pfmin="${esc(seat.id)}" title="${min.title}" aria-label="${min.title}" aria-expanded="${!minimized}">${min.text}</button>`
            : ""
        }
      </header>

      <div class="pfbody">${groups.join("")}</div>
      ${
        none.length
          ? `<div class="pfempty" title="Empty: ${none.join(", ")}">Empty: ${none.join(", ")}</div>`
          : ""
      }

      <footer class="piles">
        ${
          // YOUR OWN decks open; nobody else's. p. 14 keeps a library face
          // down even to its owner, and this does not break that: the list
          // is sorted ALPHABETICALLY, so it shows composition and never
          // order — the same line the AI is held to
          // ("knows its own deck: composition, never order").
          localSeat === seat.id
            ? `<button class="pile crypt opens" data-deck="${esc(seat.id)}:crypt"
                       title="your crypt, alphabetically">Crypt <b>${seat.crypt.length}</b></button>
               <button class="pile library opens" data-deck="${esc(seat.id)}:library"
                       title="your library, alphabetically">Library <b>${seat.library.length}</b></button>`
            : `<span class="pile crypt" title="crypt draw pile">Crypt <b>${seat.crypt.length}</b></span>
               <span class="pile library" title="library draw pile">Library <b>${seat.library.length}</b></span>`
        }
        ${
          // An opponent's hand opens only when this viewer can read a card
          // in it. `state` is the viewer's own redacted view.
          seat.id !== (localSeat ?? dp?.seat ?? null) && seat.hand.some((c) => !isFaceDown(c))
            ? `<button class="pile inhand opens" data-handview="${esc(seat.id)}"
                       title="look at the cards you know in this hand">Hand <b>${handCards(seat).length}</b></button>`
            : `<span class="pile inhand" title="cards in hand">Hand <b>${handCards(seat).length}</b></span>`
        }
        ${
          // The ash heap "can be examined by any Methuselah at any time"
          // (p. 16) — the one fully public zone in the game — so EVERY
          // seat's pile opens, not just your own.
          //
          // The count is `seat.ashHeap`, the real zone. It used to be the
          // burn events divided by the number of seats, which is why it
          // read 0 all game: `CardBurned` is one of four ways into the
          // heap, and the commonest ones (a discard, a card in play
          // burning, an action card resolving) are not it.
          `<button class="pile ash opens" data-ash="${esc(seat.id)}"
                   title="ash heap — public, click to look">Ash <b>${
                     (seat.ashHeap ?? []).length
                   }</b></button>`
        }
        ${
          // Cards held face down and out of play in a contest (p. 17).
          // Shown because everyone watched them go down — the face-down
          // turn marks them out of play, it does not hide which card it
          // is — and because a pile that costs its holder 1 pool every
          // unlock phase should be visible to the table.
          (seat.contested ?? []).length > 0
            ? `<button class="pile contested opens" data-contested="${esc(seat.id)}"
                     title="contested — face down and out of play; 1 pool each unlock phase (p. 17). Click to look">Contested <b>${
                       (seat.contested ?? []).length
                     }</b></button>`
            : ""
        }
      </footer>
    </section>`;
}

/**
 * WHAT THE REFERENDUM ACTUALLY SAYS, in words, for the vote window.
 *
 * A player deciding how to vote on Kine Resources Contested needs to
 * know who the 4 points were allocated to, and the bar used to name only
 * the card (owner request, 2026-09-20). Two readings, in order:
 *
 *  1. THE POOL, BY SEAT, when the card declared a seat map. This is the
 *     engine's own `resolvePerSeat`, the function the terms decision and
 *     the AI's vote scorer already use — signed, so "Bob −3" and
 *     "Alice +1" come out right on cards that move pool in opposite
 *     directions through the same terms key. A generic parse here would
 *     get Parity Shift backwards (docs/ai-referendum-view-design.md §5.1).
 *  2. Otherwise the caller's own chosen sentence (`termsLabel`) — a clan,
 *     a minion, a title, a location: terms that name no Methuselah.
 *
 * Nothing is leaked. Terms are announced before the vote (p. 27); this
 * is the announcement, written down where everyone is already looking.
 */
function termsSummary(rf: Extract<Frame, { kind: "referendum" }>): string {
  if (rf.step === "terms") return ""; // not chosen yet
  if (rf.seatMap) {
    const perSeat = resolvePerSeat(rf.terms, rf.seatMap);
    const parts = Object.entries(perSeat)
      .filter(([, n]) => n !== 0)
      .map(
        ([seat, n]) =>
          `<span class="vterm ${n < 0 ? "loses" : "gains"}">${esc(seat)} ${
            n < 0 ? "−" : "+"
          }${Math.abs(n)}</span>`,
      );
    if (parts.length > 0) return parts.join(`<span class="dim">·</span>`);
  }
  return rf.termsLabel ? `<span class="vterm">${esc(rf.termsLabel)}</span>` : "";
}

/** The button a minimized window leaves on the top bar (§3.10). One id for
 *  both windows: only one window is ever open, and the key presses it. */
const RESTORE_BUTTON = `<button id="stagewin-restore" class="gear swrestore"
  title="Open the window over the table again">Restore</button>`;

/** One card of the top bar's **Cards played** (docs/table-bars-design.md §1). */
function playedCardMarkup(c: PlayedCard, state: GameState): string {
  const src = imageFor(c.name);
  const rest = [
    c.canceled ? "canceled" : "",
    c.mode ?? "",
    c.chose.length > 0 ? `chose ${c.chose.join(", ")}` : "",
    c.inCombat ? "in combat" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const tip = [c.name, `played by ${c.by}`, rest].filter(Boolean).join("\n");
  return `<div class="pcard${c.resolving ? " latest" : ""}${c.canceled ? " canceled" : ""}"
      style="--seat-color:${seatColorFor(state, c.seat)}" title="${esc(tip)}" data-name="${esc(c.name)}"${
        src ? ` data-zoom="${esc(src)}"` : ""
      }>
      ${cardImage(c.name, "pc-scan")}
      <div class="pcinfo"><b>${esc(c.name)}</b><span>${esc(c.by)}</span>${rest ? `<span>${esc(rest)}</span>` : ""}</div>
    </div>`;
}

/**
 * THE HEADER'S MENU: everything in the header but Undo, Undo action and
 * Leave. THE PANEL IS DRAWN EVEN WHILE CLOSED, only hidden, so each button
 * keeps its handler and its shortcut key (keybinds.ts presses buttons), and
 * a group with nothing in it is left out. A key is shown only beside a
 * button that `KEY_BUTTONS` presses.
 */
function tableMenuMarkup(input: RenderInput): string {
  const binds = input.keybinds ?? DEFAULT_KEYBINDS;
  const item = (id: string, label: string, attrs = "", action: KeyAction | null = null): string => {
    const key = action ? binds[action] : "";
    return `<button id="${id}" ${attrs} class="mi"><span>${label}</span>${key ? `<kbd>${esc(key)}</kbd>` : ""}</button>`;
  };
  const off = (on: unknown): string => (on ? "disabled" : "");
  const asks = input.shared ? `title="asks the other players first"` : "";
  const group = (name: string, items: string[]): string => {
    const shown = items.filter(Boolean).join("");
    return shown ? `<div class="tmgroup" role="group" aria-label="${name}"><h4>${name}</h4>${shown}</div>` : "";
  };
  const thisGame = [
    input.canRewind ? item("save", "Save", "", "save") : "",
    // HIDDEN WHILE SHARED (owner ruling 2026-12-04): a save can deal a
    // different table from the one the other players sat down at.
    input.canRewind && !input.shared ? item("load", "Load", "", "load") : "",
    input.canRewind ? item("restart", "Restart", `${off(input.rewind)} ${asks}`) : "",
    input.canOfferDraw
      ? item("offer-draw", "Offer a draw",
          `${off(input.draw)} title="VEKN 3.6: if everyone still in agrees, the game ends and each of you scores ½ VP"`)
      : "",
    (input.concedeTo?.length ?? 0) > 0
      ? item("concede-open", "Concede to…",
          `${off(input.draw)} title="VEKN 3.5: you and everyone else still in concede to one player"`)
      : "",
  ];
  const table = [
    item("settings-btn", "Settings", "", "settings"),
    input.canModerate ? item("mod-btn", "Moderation", "", "moderation") : "",
  ];
  const help = [
    item("help-btn", "How to Play", "", "help"),
    // A guest has no history and can still report what their seat saw. Not
    // on a report's own table (§8.5): it is already a report.
    input.replay
      ? ""
      : item("report", "Report a problem", `title="send a report about this game"`),
  ];
  const open = input.menuOpen === true;
  const size = input.cardSize ?? "auto";
  const sizes = `<div class="pfsize">${CARD_SIZES.map(
    (c) => `<button id="pfsize-${c.id}" data-pfsize="${c.id}" aria-pressed="${c.id === size}">${c.label}</button>`,
  ).join("")}</div>`;
  return `<div class="tmwrap">
    <button id="menu-btn" class="gear" aria-haspopup="true" aria-expanded="${open}" aria-controls="tmenu">☰ Menu</button>
    <div class="tmenu" id="tmenu"${open ? "" : " hidden"}>${group("This game", thisGame)}${group("Table", table)}${group("Card size", [sizes])}${group("Help", help)}</div>
  </div>`;
}

/**
 * THE TOP BAR (docs/table-bars-design.md §1): **Now**, **Cards played** and
 * **Latest event**, at one height in every state, so the table never moves.
 * The loop fills `#playback` with each scene (`sceneBannerMarkup`).
 */
function nowBarMarkup(
  state: GameState,
  dp: DecisionPoint | null,
  you: string | null,
  windowOpen: boolean,
  minimized: boolean,
  eventsOff: boolean,
): string {
  const now = nowFor(state, dp, you, windowOpen);
  const played = playedFor(state);
  return `
    <div class="nowbar">
      <section class="nb-now" title="${esc(now.detail)}">
        <div class="eyebrow">Now${minimized ? RESTORE_BUTTON : ""}</div>
        <div class="nowline">${esc(now.title)}</div>
        <div class="nowrow">${now.tracker ? trackerMarkup(now.tracker, "steps") : ""}${
          now.facts.length > 0 ? `<span class="facts">${esc(now.facts.join(" · "))}</span>` : ""
        }</div>
      </section>
      <section class="nb-played">
        <div class="eyebrow">Cards played</div>
        <div class="played">${
          played.length > 0
            ? played.map((c) => playedCardMarkup(c, state)).join("")
            : `<span class="none">No cards played yet</span>`
        }</div>
      </section>
      <section id="playback" class="playback">
        <div class="eyebrow">Latest event</div>
        <div class="none">${eventsOff ? "Events are off" : "Nothing yet"}</div>
      </section>
    </div>`;
}

/** Blood as pips against capacity: filled for blood, hollow for the room
 *  left. An ally has no capacity, so it gets plain pips. */
function bloodAgainst(blood: number, capacity: number | null): string {
  if (capacity === null || capacity > 12) {
    return `${pips(blood)}<span class="dim"> ${blood}${capacity === null ? "" : ` / ${capacity}`}</span>`;
  }
  const room = Math.max(0, capacity - blood);
  return `<span class="pips">${"●".repeat(blood)}<span class="pipempty">${"○".repeat(room)}</span></span>
    <span class="dim"> ${blood} / ${capacity}</span>`;
}

/**
 * One combatant in the combat window: its whole card, and its text beside
 * it. Scans carry `data-zoom` (from `cardImage`) and never `data-id`. Its
 * options are in the footer's decision bar, under its name.
 *
 * NOTHING HERE IS TURNED ON ITS SIDE. A locked card is upright and says
 * "Locked", because a rotated one takes its text's room.
 */
function combatSideMarkup(s: CombatSide): string {
  const head = `<div class="swrole dim">${s.role === "acting" ? "Acting" : "Opposing"} · ${esc(s.seat)}</div>`;
  const m = s.minion;
  if (!m) {
    return `<div class="swside gone">${head}<b>${esc(s.name)}</b>
      <span class="dim">left combat</span></div>`;
  }
  const attached =
    s.attached.length === 0
      ? ""
      : `<div class="swattached">${s.attached
          .map(
            (p) =>
              `<span class="swatt${p.locked ? " islocked" : ""}"${p.locked ? ` title="Locked"` : ""}>${cardImage(
                p.card.name,
                "swatt-img",
              )}${p.locked ? `<span class="swlock">Locked</span>` : ""}${silencedBadge(p)}</span>`,
          )
          .join("")}</div>`;
  const damage = s.damage
    .map(
      (d) =>
        `<div class="swdamage">${d.amount} damage waiting${d.aggravated ? ` <b class="agg">agg</b>` : ""}</div>`,
    )
    .join("");
  return `<div class="swside">
    <div class="swscan">${cardImage(m.name, "swscan-img", false, m.kind === "vampire" ? "crypt" : "library")}</div>
    <div class="swinfo">
      ${head}
      <div class="swname"><b>${esc(m.name)}</b>${m.locked ? ` <span class="swlock">Locked</span>` : ""}</div>
      <div class="swblood">${bloodAgainst(m.blood, s.capacity)}</div>
      <div class="swstrike">Strike: ${s.strike ? `<b>${esc(s.strike)}</b>` : `<span class="dim">not chosen</span>`}</div>
      ${damage}
      ${attached}
    </div>
  </div>`;
}

/**
 * THE WINDOW OVER THE TABLE (§3.10, §3.11). A sibling of the table
 * scroller, so it stays put while the table scrolls, and not modal: the
 * hand, the log and the chat stay usable.
 *
 * `slot` is the decision bar and its companions (`decisionSlot` in
 * `render`): the window's footer while it's open, so the buttons are beside
 * what they answer. The body scrolls and the footer doesn't.
 */
function stageWindowMarkup(win: StageWindow, state: GameState, slot: string): string {
  const head = `<div class="swhead"><b>${esc(win.header)}</b><span class="spacer"></span>
    <button id="stagewin-min" class="gear" title="Close the window; Restore is in the top bar">Minimize</button></div>`;
  if (win.kind === "combat") {
    const chain =
      win.chain.length === 0
        ? ""
        : `<div class="swchain"><span class="clabel">PLAYED IN THIS COMBAT</span>${win.chain
            .map((l) => {
              const src = imageFor(l.card);
              return `<span class="chainlink${l.canceled ? " canceled" : ""}"
                style="--seat-color:${seatColorFor(state, l.seat)}"
                title="${esc(`played by ${l.seat}${l.canceled ? ", cancelled" : ""}`)}"
                ${src ? `data-zoom="${esc(src)}"` : ""}>${esc(l.card)}</span>`;
            })
            .join("")}</div>`;
    return `<section class="stagewin combatwin" aria-label="Combat">
      ${head}
      <div class="swbody" id="stagewin-body">
        <div class="swsides">
          ${combatSideMarkup(win.sides[0])}
          <div class="swvs">⚔</div>
          ${combatSideMarkup(win.sides[1])}
        </div>
        ${chain}
      </div>
      <div class="swfoot">${slot}</div>
    </section>`;
  }
  return `<section class="stagewin votewin" aria-label="Referendum">
    ${head}
    <div class="swbody" id="stagewin-body">
      <div class="swvote">
        ${voteCardMarkup(win.frame)}
        <div class="swinfo">
          ${voteTermsMarkup(win.frame)}${voteTallyMarkup(win.tally)}
          ${voteSeatsMarkup(win.seats)}${blockMarkup(win.tally.block)}
        </div>
      </div>
    </div>
    <div class="swfoot">${slot}</div>
  </section>`;
}

/** The prisci block (p. 40): its ballots each way, and where they send its 3
 *  votes. Ballots aren't votes, so it isn't a row of the seats' table. */
function blockMarkup(b: BlockVotes | null): string {
  if (!b) return "";
  const list = (l: VoteSourceCount[]): string =>
    l.length === 0 ? "none" : l.map((e) => `${esc(e.label)} ${e.count}`).join(", ");
  return `<div class="swblock" title="Each ready priscus has 1 ballot. The side with more ballots gets the block's 3 votes, and a tie abstains.">
    <b>Prisci block:</b> ${b.side === "abstain" ? "abstains" : `3 votes ${b.side}`}
    <span class="dim">Ballots for: ${list(b.ballots.for)} · against: ${list(b.ballots.against)} · not cast: ${list(b.ballots.notCast)}</span>
  </div>`;
}

/** The calling card's scan, beside its terms and the tally (§3.11). A blood
 *  hunt has no calling card (p. 35). */
function voteCardMarkup(rf: Extract<Frame, { kind: "referendum" }>): string {
  return rf.variant !== "bloodHunt" && rf.cardName
    ? `<div class="swscan">${cardImage(rf.cardName, "swscan-img")}</div>`
    : "";
}

/** The terms, written out. */
function voteTermsMarkup(rf: Extract<Frame, { kind: "referendum" }>): string {
  const terms = termsSummary(rf);
  return `<div class="swterms">${
    terms || `<span class="dim">${rf.step === "terms" ? "terms not chosen yet" : "no terms to choose"}</span>`
  }</div>`;
}

const NOT_CAST_TIP =
  "Votes the whole table can see that haven't been cast yet. Cards in hand, " +
  "and votes bought with blood, can add more.";

/** For, Against and Not cast, as a bar and as numbers, with the reading
 *  `resolveReferendum` would make now (ties fail, p. 28). */
function voteTallyMarkup(t: VoteTally): string {
  const unowned = t.unowned.for + t.unowned.against;
  const note =
    unowned === 0
      ? ""
      : `<div class="dim">Includes ${[
          t.unowned.for > 0 ? `${t.unowned.for} for` : "",
          t.unowned.against > 0 ? `${t.unowned.against} against` : "",
        ]
          .filter(Boolean)
          .join(" and ")} that no Methuselah casts, added at the tally.</div>`;
  return `<div class="swtally ${t.wouldPass ? "passing" : "failing"}">
    <div class="swbar" aria-hidden="true">
      <span class="bfor" style="flex:${t.for}"></span>
      <span class="bagainst" style="flex:${t.against}"></span>
      <span class="bnot" style="flex:${t.notCast}"></span>
    </div>
    <div class="swnums">
      <b class="vfor">${t.for}</b> for <span class="dim">·</span>
      <b class="vagainst">${t.against}</b> against <span class="dim">·</span>
      <span title="${esc(NOT_CAST_TIP)}">${t.notCast} not cast (on the table)</span>
      <span class="dim">—</span> <b>${t.wouldPass ? "Would pass" : "Would fail"}</b>
    </div>
    ${note}
  </div>`;
}

/** A row for each seat still in the game, each direction split by source. */
function voteSeatsMarkup(seats: SeatVotes[]): string {
  const cell = (list: VoteSourceCount[], total: number): string =>
    total === 0 && list.length === 0
      ? `<span class="dim">0</span>`
      : `<b>${total}</b> <span class="dim">${list
          .map((e) => `${esc(e.label)} ${e.count}`)
          .join(", ")}</span>`;
  return `<table class="swseats">
    <tr><th>Seat</th><th>For</th><th>Against</th><th title="${esc(NOT_CAST_TIP)}">Not cast</th></tr>
    ${seats
      .map(
        (s) => `<tr><td>${esc(s.seat)}</td>
          <td>${cell(s.for, s.totals.for)}</td>
          <td>${cell(s.against, s.totals.against)}</td>
          <td>${cell(s.notCast, s.totals.notCast)}</td></tr>`,
      )
      .join("")}
  </table>`;
}

function frameLine(f: Frame): string {
  switch (f.kind) {
    case "turn":
      return `<b>turn</b> ${esc(f.seat)} · ${esc(f.phase)} · #${f.turnNumber}` +
        (f.phase === "influence" ? ` · transfers ${f.transfersLeft}` : "") +
        (f.phase === "master" ? ` · MPA ${f.masterActionsLeft}` : "");
    case "action":
      return `<b>action</b> ${esc(f.actionKind)} ${esc(f.acting)}` +
        (f.target || f.targetSeats ? ` → ${esc((f.targetSeats ?? [f.target]).join(", "))}` : "") +
        ` · step ${esc(f.step)}` +
        (f.blockCosts.length ? ` · toll ${f.blockCosts.reduce((a, c) => a + c.amount, 0)}` : "") +
        (f.noUnlock ? " · no-unlock" : "");
    case "blockAttempt":
      return `<b>blockAttempt</b> ${esc(f.blocker)}${f.forceFail ? " · forced fail" : ""}`;
    case "combat":
      return `<b>combat</b> r${f.round} ${esc(f.range)} ${esc(f.step)}`;
    case "cardPlay":
      return `<b>cardPlay</b> ${esc(f.card.name)}${f.mode ? ` (${esc(f.mode)})` : ""}`;
    case "referendum":
      return `<b>referendum</b> ${esc(f.variant)} · ${esc(f.step)}`;
    case "diablerieOffer":
      return `<b>diablerieOffer</b>`;
    case "choice":
      return `<b>choice</b> ${esc(f.cardName)} · ${esc(f.key)} · asks ${esc(f.seat)}`;
    default:
      return `<b>${esc((f as { kind: string }).kind)}</b>`;
  }
}

/** One log line in plain English (src/ui/narrate.ts). A debug tag is the
 *  engine's own event name, for when you are debugging rather than
 *  playing; ×N marks a run of identical lines (§7.2). */
function logRowMarkup(r: CompactRow): string {
  if (r.kind === "note") return `<div class="ev notice">${esc(r.text)}</div>`;
  const tag = r.tag ? ` <span class="evtype">${esc(r.tag)}</span>` : "";
  const times = r.count > 1 ? ` <span class="times">×${r.count}</span>` : "";
  const line = `<div class="ev ${r.weight}">${linkifyCards(r.text)}${tag}${times}</div>`;
  return r.undoing ? `<div class="undoing">${line}</div>` : line;
}

/**
 * Card names in a log line become HOVER TARGETS for the magnifier.
 *
 * The log is where you read what happened, and "what was that card?" is
 * the question it raises most — but the scan is on the table, or already
 * in an ash heap, or was never yours to see. So the names carry
 * `data-zoom` exactly as a scan does, and one handler serves both.
 *
 * ESCAPING FIRST, then matching: the pattern is built from card names,
 * which contain apostrophes and accents but no HTML, so a match inside
 * escaped text is still a card name and no tag can be forged by one.
 */
function linkifyCards(text: string): string {
  return esc(text).replace(cardNamePattern(), (name) => {
    const src = imageFor(name);
    // A hand card with no scan still has text to zoom.
    if (!src && cardText(name) === null) return name;
    return `<span class="cardref" data-zoom="${esc(src ?? "")}" data-name="${esc(name)}">${name}</span>`;
  });
}

/**
 * ONE ALLOCATION QUESTION, gathered from the options that answer it.
 *
 * "Allocate 5 points among two or more Methuselahs" (Kine Resources
 * Contested) is enumerated by the legal-move generator as every legal
 * split — which is correct, and is what makes the AI and the host
 * validator work, but as a column of buttons it is dozens of rows of
 * `Allocate: Methuselah 2=3,Methuselah 4=2` that a player has to read
 * like a spreadsheet (owner request). The numbers are what the player is
 * choosing; the options are how the engine spells them.
 *
 * So the picker is built FROM the options and answers WITH one of them.
 * It never constructs an option id: `byAlloc` maps a normalised
 * allocation back to the id the engine offered, so a split the player
 * assembles that is not legal simply has no id and cannot be sent. That
 * is what enforces "the exact number of points" and the card's
 * "two or more" at once, without this file knowing either rule.
 *
 * `key` is everything the option chose BESIDES the split — the
 * beneficiary (Reckless Agitation). That is a separate question and gets a
 * separate control; the spinners are only ever the split. Revolutionary
 * Council asks its choices one at a time and never opens this dialog.
 */
export interface AllocChoice {
  /** The non-allocation half of these options' params, normalised. */
  key: string;
  /** What that half says, for the selector. Empty when the split is the
   *  whole question. */
  label: string;
  points: number;
  /** Recipients in the order the engine listed them, which is target
   *  order — seats first, then locations and equipment. */
  recipients: string[];
  /** Per-recipient ceiling. A location is BURNED by one point, so the
   *  engine never offers it two; the spinner must not either. */
  caps: Record<string, number>;
  /** Normalised split → the option id that is that split. */
  byAlloc: Map<string, string>;
}

/** Order-independent identity of a split, so a draft assembled by hand
 *  and an option enumerated by the engine compare equal. */
export function allocKey(alloc: Record<string, number>): string {
  return Object.entries(alloc)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([who, n]) => `${who}=${n}`)
    .join(",");
}

export function allocationChoices(dp: DecisionPoint | null): AllocChoice[] {
  const out: AllocChoice[] = [];
  const byKey = new Map<string, AllocChoice>();
  for (const o of dp?.options ?? []) {
    if (o.kind !== "chooseTerms") continue;
    const spelled = o.params["alloc"];
    if (spelled === undefined || spelled === "") continue;
    const rest = Object.entries(o.params)
      .filter(([k]) => k !== "alloc")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const key = rest.map(([k, v]) => `${k}=${v}`).join(";");
    let choice = byKey.get(key);
    if (!choice) {
      choice = {
        key,
        // The option's own words for the other half of the choice —
        // "Alice gains", "Lock Lucita, Anson" — which is everything its
        // label says before it starts spelling out the split.
        label: rest.length === 0 ? "" : o.label.replace(/;?\s*[Aa]llocate.*$/, "").trim(),
        points: 0,
        recipients: [],
        caps: {},
        byAlloc: new Map(),
      };
      byKey.set(key, choice);
      out.push(choice);
    }
    const entries = parseAlloc(spelled);
    let total = 0;
    const draft: Record<string, number> = {};
    for (const [who, n] of entries) {
      total += n;
      draft[who] = n;
      if (!choice.recipients.includes(who)) choice.recipients.push(who);
      choice.caps[who] = Math.max(choice.caps[who] ?? 0, n);
    }
    // Every option for one context spends the same points — the card says
    // how many — so this is a read, not a max.
    choice.points = total;
    choice.byAlloc.set(allocKey(draft), o.id);
  }
  return out;
}

/**
 * The allocation dialog: how many points are going, who may have them,
 * and a box per recipient.
 *
 * The boxes are plain number inputs and NOTHING HERE REPAINTS while they
 * are being typed in — a repaint is `innerHTML =`, which would take the
 * caret out of the box mid-number. The running total and the Confirm
 * button are updated in place by the wiring in loop.ts instead.
 */
function allocPanel(
  choices: AllocChoice[],
  contextKey: string | null,
  draft: Record<string, number>,
): string {
  const choice = choices.find((c) => c.key === contextKey) ?? choices[0];
  if (!choice) return "";
  const spent = choice.recipients.reduce((a, who) => a + (draft[who] ?? 0), 0);
  const legal = choice.byAlloc.has(allocKey(draft));
  return `
    <div class="scrim" id="alloc-scrim"></div>
    <div class="modal allocmodal" role="dialog" aria-label="Allocate points">
      <div class="modalcard">
        <h2>Allocate ${choice.points} point${choice.points === 1 ? "" : "s"}</h2>
        ${
          // The other half of the choice, when the card asks one. A
          // selector rather than a second dialog: the two halves are one
          // option in the engine, and answering them in one place is what
          // keeps the picker honest about which splits are legal for
          // which beneficiary.
          choices.length > 1
            ? `<label class="field">
                 <span>…for</span>
                 <select id="alloc-ctx">
                   ${choices
                     .map(
                       (c) =>
                         `<option value="${esc(c.key)}" ${c.key === choice.key ? "selected" : ""}>${esc(
                           c.label || "this split",
                         )}</option>`,
                     )
                     .join("")}
                 </select>
               </label>`
            : choice.label
              ? `<p class="note">${esc(choice.label)}</p>`
              : ""
        }
        <div class="alloclist">
          ${choice.recipients
            .map(
              (who) => `
            <div class="allocrow">
              <span class="allocwho">${esc(who)}</span>
              <input class="allocnum" type="number" inputmode="numeric"
                     data-who="${esc(who)}" min="0" max="${choice.caps[who] ?? choice.points}"
                     value="${draft[who] ?? 0}" />
            </div>`,
            )
            .join("")}
        </div>
        <p class="note alloctotal" id="alloc-total">
          ${spent} of ${choice.points} allocated${
            legal ? "" : spent === choice.points ? " — not a legal split" : ""
          }
        </p>
        <div class="row">
          <button id="alloc-ok" class="primary" ${legal ? "" : "disabled"}>Confirm</button>
          <button id="alloc-cancel">Cancel</button>
        </div>
      </div>
    </div>`;
}

/**
 * The pass clock, as a chip in the decision bar.
 *
 * SECONDS, ROUNDED UP, so the last second shown is "1s" and not "0s" —
 * a countdown that sits on zero while the buttons still work reads as
 * broken. `id` is fixed because the ticker updates this one node's text
 * between repaints rather than re-rendering the screen every second
 * (docs/pass-timeout-design.md §5); `.urgent` at five seconds is the only
 * thing about it that changes appearance, and the ticker sets that too.
 *
 * Empty when no clock is running, which is the ordinary case: the setting
 * is off by default.
 */
export function passClockChip(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "";
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `<span class="passclock${seconds <= 5 ? " urgent" : ""}" id="passclock"
                title="the table will pass for this seat when the clock runs out">
            ⏳ <b>${seconds}s</b>
          </span>`;
}

/**
 * The Wait button beside the pass clock's chip (docs/meialua-ideas-design.md
 * §4.7): one more interval, once per decision.
 *
 * Drawn only with a running clock to extend (`ms` set) and only where the
 * transport said the press is still open (`open`), so it is absent when the
 * clock is off, once it has been pressed, and on every screen but the one
 * being waited on: the two bars that draw it are the deciding seat's own,
 * and `decisionBar` draws a watcher's chip without it. Pressing it answers
 * nothing; it is wired in `DebugApp.wire`.
 */
export function passWaitButton(ms: number | null | undefined, open: boolean | undefined): string {
  if (ms === null || ms === undefined || !open) return "";
  return `<button id="passwait" class="passwait"
                title="Ask the table for one more full interval on the clock — once for this decision">Wait</button>`;
}

/**
 * The banner while the host asks the table to rewind
 * (docs/meialua-ideas-design.md §2.1). Every client draws it: the host
 * waiting, a seated player with Accept and Refuse, a spectator with
 * neither. The words and the buttons are decided in `rewindBanner`; this
 * only draws them. The countdown's `id` is fixed so the table's ticker
 * can update its text between repaints, as it does the pass clock's.
 */
export function rewindBannerMarkup(banner: RewindBanner | null): string {
  if (!banner) return "";
  return `
    <div class="rewindask" id="rewindask" role="status">
      <b>${esc(banner.text)}</b>
      <span class="dim">${esc(banner.status)}</span>
      <span class="passclock" id="rewindclock" title="time left to refuse">
        ⏳ <b>${banner.secondsLeft}s</b>
      </span>
      ${
        banner.canAnswer
          ? `<button id="rewind-accept">Accept</button>
      <button id="rewind-refuse">Refuse</button>`
          : ""
      }
    </div>`;
}

/**
 * A tournament table's clock (docs/meialua-ideas-design.md §9.4.4), in
 * the header. Its `id` is fixed so the table's ticker can update the time
 * between repaints. Empty on a table without a time limit.
 */
export function timeLimitChip(left: TimeLeft | null): string {
  if (!left) return "";
  const urgent = left.ms <= 10 * 60_000;
  const title =
    left.ms === 0
      ? "Time is up: the game ends at the end of this minion action or phase (VEKN 3.1.1)"
      : left.running
        ? "Time left in this tournament game (VEKN 3.1.1)"
        : "The clock is paused while a player is disconnected";
  return `<span class="timelimit${urgent ? " urgent" : ""}${left.running ? "" : " paused"}"
            id="timelimit" title="${title}">
            ⌛ <b>${left.ms === 0 ? "Time" : clockFace(left.ms)}</b>${left.running || left.ms === 0 ? "" : " (paused)"}
          </span>`;
}

/**
 * The banner while a draw is offered (§9.4.5). Every client draws it;
 * a player still to answer gets Accept and Refuse. The countdown's `id`
 * is fixed for the table's ticker, as the rewind banner's is.
 */
export function drawBannerMarkup(draw: DrawView | null): string {
  if (!draw) return "";
  const winner = draw.winner;
  const who = winner
    ? draw.mine
      ? `You offered to concede to ${esc(winner)}.`
      : `${esc(draw.from)} offers to concede to ${esc(winner)}.`
    : draw.mine
      ? "You offered a draw."
      : `${esc(draw.from)} offers a draw.`;
  const status =
    draw.answered === true
      ? "You accepted. Waiting for the rest of the table."
      : draw.answered === false
        ? "You refused."
        : `Everyone ${winner ? "else " : ""}still in must agree; silence refuses. Waiting for ${draw.waiting} ${draw.waiting === 1 ? "player" : "players"}.`;
  const score = winner
    ? `${winner} wins as if they had ousted everyone who concedes (VEKN 3.5).`
    : "Each player still in scores ½ VP (VEKN 3.6).";
  const seconds = Math.max(0, Math.ceil((draw.expiresAt - Date.now()) / 1000));
  return `
    <div class="rewindask drawask" id="drawask" role="status">
      <b>${who}</b>
      <span class="dim">${esc(status)} ${esc(score)}</span>
      <span class="passclock" id="drawclock" data-ends="${draw.expiresAt}" title="time left to answer">
        ⏳ <b>${seconds}s</b>
      </span>
      ${
        draw.canAnswer
          ? `<button id="draw-accept">Accept</button>
      <button id="draw-refuse">Refuse</button>`
          : ""
      }
    </div>`;
}

/**
 * One banner per dropped seat (docs/meialua-ideas-design.md §6.1). Every
 * client draws it: the clock while the table waits, then the vote, with
 * the two buttons for a player who hasn't voted. The words are decided in
 * `dropBanner`; the clock's `data-ends` lets the table's ticker count it
 * down between repaints.
 */
export function dropBannerMarkup(banners: readonly DropBanner[]): string {
  return banners
    .map(
      (b) => `
    <div class="rewindask dropask" role="status" data-seat="${esc(b.seat)}">
      <b>${esc(b.text)}</b>
      <span class="dim">${esc(b.status)}</span>
      ${
        b.endsAt !== null
          ? `<span class="passclock dropclock" data-ends="${b.endsAt}" title="time left to come back">
        ⏳ <b>${clockText(b.endsAt - Date.now())}</b>
      </span>`
          : ""
      }
      ${
        b.canVote
          ? `<button class="dropvote" data-seat="${esc(b.seat)}" data-bot="1">Give the seat to a bot</button>
      <button class="dropvote" data-seat="${esc(b.seat)}" data-bot="0">Wait longer</button>`
          : ""
      }
    </div>`,
    )
    .join("");
}

/**
 * The banner about the link to the host (docs/meialua-ideas-design.md §6.2),
 * drawn at the top of a guest's table. Plain and not modal: it sits above
 * the table like the rewind and drop banners, so Leave and the end-of-game
 * prompt stay reachable. The words are decided in `connectionBanner`; the
 * status line can be a host's own goodbye, so it is escaped.
 *
 * A fault is an alert; waiting is a status. Rejoin is wired in
 * `DebugApp.wire`, and is disabled while an attempt runs.
 */
export function connectionBannerMarkup(banner: ConnectionBanner | null): string {
  if (!banner) return "";
  const role = banner.kind === "lost" || banner.kind === "failed" ? "alert" : "status";
  return `
    <div class="rewindask connask" id="connask" role="${role}">
      <b>${esc(banner.text)}</b>
      ${banner.status ? `<span class="dim">${esc(banner.status)}</span>` : ""}
      ${
        banner.button === "none"
          ? ""
          : `<button id="rejoin" ${banner.button === "disabled" ? "disabled" : ""}>Rejoin</button>`
      }
    </div>`;
}

/** The bar's group for §4.1's row of playable cards. */
const ROW_LABEL = "Cards you can play now";

/** A hand card's name, by instance id, from the asked seat's hand. */
function handCardName(state: GameState, seat: string | null, id: string): string | null {
  const from = state.seats.find((s) => s.id === seat);
  return (from && handCards(from).find((c) => c.id === id)?.name) ?? null;
}

/** What the bottom bar says beside its choices: the label on the left, a
 *  plain question, and one short reason. */
interface BarStatus {
  /** The game waits for this client: the gold top line and label. */
  yours: boolean;
  label: string;
  q: string;
  why: string;
}

/**
 * THE BOTTOM BAR (docs/table-bars-design.md §2): one height and three parts
 * in every state. `id` is false while a window is open, when `#decision` is
 * the window's footer. `over` opens above the hand.
 */
function barMarkup(
  status: BarStatus,
  parts: { id?: boolean; middle?: string; grid?: boolean; right?: string; over?: string } = {},
): string {
  return `
    <div class="decision askbar${status.yours ? " yours" : ""}"${parts.id === false ? "" : ` id="decision"`}>
      ${parts.over ? `<div class="overstack">${parts.over}</div>` : ""}
      <div class="ask">
        <div class="eyebrow"><span class="who">${esc(status.label)}</span></div>
        <div class="q" title="${esc(status.q)}">${esc(status.q)}</div>
        ${status.why ? `<div class="why" title="${esc(status.why)}">${esc(status.why)}</div>` : ""}
      </div>
      <div class="picks${parts.grid ? " grid" : ""}"${parts.id === false ? "" : ` id="picks"`}>${parts.middle ?? ""}</div>
      <div class="pass">${parts.right ?? ""}</div>
    </div>`;
}

/** A lone group's label says nothing when it is a catch-all, or when the
 *  question already has its words ("Choose your strike"). */
export function repeatsQuestion(label: string, q: string): boolean {
  if (label === "Your answer" || label === "Your choices") return true;
  const words = (s: string): string[] =>
    (s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !["a", "the", "your", "choose"].includes(w));
  const asked = new Set(words(q));
  const said = words(label);
  return said.length > 0 && said.every((w) => asked.has(w));
}

/** Choices in the bar: three across, two down (§2a). */
const BAR_SPOTS = 6;
/** A card with more choices than this gets one tile in a list. */
const CARD_TILE_OVER = 8;

/** The bar for a decision this client may answer: the footer of the open
 *  window (§3.10), or the three parts under the hand. */
function decisionBar(a: {
  dp: DecisionPoint;
  state: GameState;
  status: BarStatus;
  onTable: Set<LegalOption>;
  /** The options drawn on each table card. */
  actions: ReadonlyMap<string, readonly LegalOption[]>;
  /** Whose "you" the groups speak to. */
  you: string | null;
  /** The player left the full list of choices open (§2a). */
  listOpen: boolean;
  passClockMs: number | null | undefined;
  /** The misclick guard in force on this decision, if any (§4.3). */
  guard: { remainingMs: number; totalMs: number } | null;
  /** Cards you can play now (§4.1), and the hand card that is open. */
  row: RowCard[];
  selectedCard: string | null;
  /** The Hint button (§7.3), or null where hints aren't on. `picked` is
   *  the option a hint points at; `cards`, the hand cards that offer it. */
  hint: { picked: string | null; cards: ReadonlySet<string>; button?: boolean } | null;
  /** The Wait button is still open on this decision (§4.7). */
  passWait: boolean;
  /** The open window this bar is the footer of (§3.10), or null in its
   *  usual place under the hand. */
  win: StageWindow | null;
  /** What the hand play menu has open, or null for its first category. */
  handView: HandMenuView | null;
  /** The transfer plan and the Hint panel, already drawn, or "". */
  plan: string;
  hintPanel: string;
}): string {
  const { dp, state, status, onTable, guard, hint, win } = a;
  const hinted = (id: string): string => (hint?.picked === id ? " hinted" : "");
  // `button: false` outlines the option without the Hint button: the
  // tutorial points at what its step sends (§8.3).
  const hintButton = hint && hint.button !== false
    ? `<button id="hint-btn" class="hintbtn" title="How a bot would play this decision">💡 Hint</button>`
    : "";
  const aux = `${hintButton}${passClockChip(a.passClockMs)}${passWaitButton(a.passClockMs, a.passWait)}`;
  const button = (o: LegalOption, cls = "", text = esc(o.label), title = o.label): string => {
    // A block the engine says would FAIL is marked, not hidden: p. 25 makes
    // the attempt legal and either side may still play a card, so it is the
    // player's call (docs/richer-options-design.md §1).
    const fails = o.kind === "declareBlock" && !o.wouldSucceed;
    const held = guard !== null && isGuarded(o);
    return `<button class="opt ${o.kind}${cls}${fails ? " wouldfail" : ""}${hinted(o.id)}" data-opt="${esc(
      o.id,
    )}" title="${esc(title)}"${targetsAttr(o, state)}${held ? " disabled data-guard" : ""}>${text}${
      // THE MISCLICK GUARD (§4.3): held, with a bar that fills over what is
      // LEFT of the guard, starting from how far it has already run — a
      // repaint mid-guard redraws the bar where it was, not from empty.
      held
        ? `<span class="guardbar" style="animation-duration:${Math.round(
            guard.remainingMs,
          )}ms;--from:${(1 - guard.remainingMs / guard.totalMs).toFixed(3)}"></span>`
        : ""
    }</button>`;
  };

  // PLAYING A CARD BY HAND has its own menu. Asked before the card grid,
  // which takes any answer that names a card: it would draw these as one
  // long list, and it drew the cards in another player's hand.
  const byHand = handMenu(dp, state);
  // A choice that picks a CARD is shown as cards. Looking through a
  // library or an ash heap is exactly the moment a player needs to read
  // what they are choosing between, and a column of names is the one
  // thing a physical table never makes you do.
  const picks = byHand ? [] : dp.options.filter((o) => o.kind === "answerChoice" && o.card);
  const picker =
    picks.length === 0
      ? ""
      : `<div class="cardgrid picker" id="picker-grid">
          ${picks
            .map(
              (o) => `<button class="opt gridcard${hinted(o.id)}" data-opt="${esc(o.id)}" title="${esc(o.label)}">
                ${cardImage(o.kind === "answerChoice" ? (o.card ?? "") : "", "small")}
                <span class="gcname">${esc(o.label)}</span>
              </button>`,
            )
            .join("")}
        </div>`;

  // THE ONE OPTION THAT MOVES ON sits apart, and nowhere else.
  const exit = byHand ? byHand.done : picks.length > 0 ? null : exitOption(dp);
  const exitButton = exit ? button(exit, " go", byHand ? "Done" : esc(exitLabel(exit, dp, state))) : "";

  // Every legal split of an allocation is an option, and there are dozens
  // of them. They are answered in a dialog with a box per recipient
  // instead (owner request) — so they are taken out of the bar here and
  // replaced by the one button that opens it.
  const allocs = allocationChoices(dp);
  const skip = new Set<string>();
  for (const c of allocs) for (const id of c.byAlloc.values()) skip.add(id);
  if (exit) skip.add(exit.id);
  for (const o of picks) skip.add(o.id);
  const alloc = allocs[0]
    ? `<button id="alloc-open" class="opt chooseTerms primary">
         Allocate ${allocs[0].points} point${allocs[0].points === 1 ? "" : "s"}…
       </button>`
    : "";
  // WHAT IS LISTED (docs/table-bars-design.md §2a). Card plays live on the
  // lit cards in hand, and in the minion phase an action stays on its
  // minion. Everything else is a tile. The hand play menu draws every one
  // of its options itself.
  const listed: LegalOption[] = [];
  const handCards = new Set<string>();
  const handIds: string[] = [];
  let onCards = 0;
  for (const o of byHand ? [] : dp.options) {
    if (skip.has(o.id) || isByHand(o)) continue;
    if (o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard") {
      handCards.add(o.card);
      handIds.push(o.id);
      continue;
    }
    if (onTable.has(o)) {
      onCards += 1;
      if (!win && dp.window === "turn.minion") continue;
    }
    listed.push(o);
  }
  // A card with only by-hand options isn't counted or lit
  // (docs/hand-play-built-cards-design.md §8).
  const inHand = handCards.size;

  // A card with more than eight choices gets one tile, which opens its
  // menu. Not under a window, which covers the card.
  const crowded: Array<{ card: string; ids: string[] }> = [];
  if (!win) {
    for (const [card, opts] of a.actions) {
      const ids = opts.filter((o) => listed.includes(o)).map((o) => o.id);
      if (ids.length <= CARD_TILE_OVER) continue;
      crowded.push({ card, ids });
      for (let i = listed.length - 1; i >= 0; i--) if (ids.includes(listed[i]!.id)) listed.splice(i, 1);
    }
  }
  const groups = groupChoices(state, dp, listed, a.you);
  const optionTile = (t: ChoiceTile, shape: "cell" | "tile"): string => {
    const detail = t.detail ? `<small>${esc(t.detail)}</small>` : "";
    return button(
      t.option,
      ` ${shape}`,
      shape === "cell"
        ? `<span class="ct">${disciplineMarkup(t.option, state, t.title)}</span>${detail}`
        : `${t.card ? cardImage(t.card, "tile-scan") : ""}<span class="tt"><b>${disciplineMarkup(
            t.option,
            state,
            t.title,
          )}</b>${detail}</span>`,
      t.detail ? `${t.title} — ${t.detail}` : t.title,
    );
  };

  if (!win) {
    const main = byHand
      ? `<div class="overpanel byhandpanel">${handMenuMarkup(byHand, a.handView, state, { esc, cardImage }, hint?.picked ?? null, false)}</div>`
      : picker
        ? `<div class="overpanel">${picker}</div>`
        : "";

    // Every tile, as a bar cell and as a full-list tile.
    interface Item { group: string; ids: string[]; cell: string; tile: string }
    const items: Item[] = groups.flatMap((g) =>
      g.tiles.map((t) => ({
        group: g.key,
        ids: [t.option.id],
        cell: optionTile(t, "cell"),
        tile: optionTile(t, "tile"),
      })),
    );
    const special = (attr: string, ids: string[], name: string, detail: string, scan: string | null): void => {
      const cls = hint?.picked != null && ids.includes(hint.picked) ? " hinted" : "";
      items.push({
        group: "cards",
        ids,
        cell: `<button class="cell${cls}" ${attr}><span class="ct">${esc(name)}</span><small>${esc(detail)}</small></button>`,
        tile: `<button class="tile${cls}" ${attr}>${scan ? cardImage(scan, "tile-scan") : ""}<span class="tt"><b>${esc(
          name,
        )}</b><small>${esc(detail)}</small></span></button>`,
      });
    };
    for (const c of crowded) {
      const name = tableCardName(state, c.card);
      special(`data-cardmenu="${esc(c.card)}"`, c.ids, name ?? "A card on the table", `${c.ids.length} choices`, name);
    }
    // With nothing else to list, a line says where the lit cards are.
    if (inHand > 0 && (items.length > 0 || alloc !== "")) {
      special(`data-list="hand"`, handIds, "Play from your hand", `${inHand} card${inHand === 1 ? "" : "s"} lit`, null);
    }
    if (alloc) items.push({ group: "terms", ids: [], cell: alloc.replace('class="', 'class="cell '), tile: alloc });

    const lit = dp.window === "turn.minion" && onCards > 0;
    const say = byHand
      ? "Pick each effect in the menu over the table."
      : picker
        ? "Choose a card in the list over the table."
        : items.length > 0
          ? lit
            ? "Click a lit card on the table."
            : ""
          : inHand > 0 && onCards > 0
            ? "Click a lit card on the table or in your hand."
            : inHand > 0
              ? "Click or drag a lit card in your hand."
              : onCards > 0
                ? "Click a lit card on the table."
                : "";
    // The line takes one of the six spots when there are tiles beside it.
    const spots = BAR_SPOTS - (say && items.length > 0 ? 1 : 0);
    const long = items.length > spots;
    const shown = long ? items.slice(0, spots - 1) : items;
    const picked = hint?.picked ?? null;
    // A transfer plan takes the middle, so it hides every tile however few.
    const planned = a.plan !== "";
    const more = long || (planned && items.length > 0);
    const unseen =
      more && picked !== null && items.slice(planned ? 0 : spots - 1).some((i) => i.ids.includes(picked));
    // Learn to play (no Hint button) points at its option, so the list
    // opens when that option would be hidden.
    const open = more && (a.listOpen || (unseen && hint?.button === false));
    const showAll = more
      ? `<button class="cell more${unseen ? " hinted" : ""}" data-list="show">Show all ${items.length} choice${
          items.length === 1 ? "" : "s"
        }</button>`
      : "";

    const sayHtml = say ? `<span class="say">${say}</span>` : "";
    const grid = !open && !a.plan && !picker && !byHand && items.length > 0;
    const middle = open
      ? `${a.plan}<div class="openlist"><span class="say">All ${items.length} choices are open over the table.</span><button class="listbtn" data-list="hide">Hide list</button></div>`
      : a.plan
        ? `${a.plan}${sayHtml}${showAll}`
        : grid
          ? `${sayHtml}${shown.map((i) => i.cell).join("")}${showAll}`
          : `${items.map((i) => i.cell).join("")}${sayHtml}`;

    let sheet = "";
    if (open) {
      const headings = new Map<string, { label: string; note: string | null }>(
        groups.map((g) => [g.key, { label: g.label, note: g.note }]),
      );
      headings.set("cards", headings.get("cards") ?? { label: "Play or use a card", note: null });
      headings.set("terms", headings.get("terms") ?? { label: "Referendum terms", note: null });
      const keys = [...new Set(items.map((i) => i.group))];
      sheet = `<div class="overpanel sheet">
          <header><b>${esc(status.q)}</b><span class="dim">${items.length} choices</span><button class="listbtn" data-list="hide">Hide list</button></header>
          <div class="sheetgroups" id="choice-list">${keys
            .map((k) => {
              const h = headings.get(k)!;
              const bare = keys.length === 1 && !h.note && repeatsQuestion(h.label, status.q);
              return `<section>${
                bare ? "" : `<h4>${esc(h.label)}${h.note ? `<small>${esc(h.note)}</small>` : ""}</h4>`
              }<div class="tiles">${items
                .filter((i) => i.group === k)
                .map((i) => i.tile)
                .join("")}</div></section>`;
            })
            .join("")}</div>
        </div>`;
    }
    return barMarkup(status, {
      middle,
      grid,
      right: `${exitButton}${aux ? `<div class="row">${aux}</div>` : ""}`,
      over: a.hintPanel + sheet + main,
    });
  }

  // IN A WINDOW: the choices stay beside what they answer, all of them, in
  // the same groups and tiles.
  const ogroup = (label: string, inner: string, cls = "", note: string | null = null): string => `
      <div class="ogroup${cls}">
        ${label ? `<div class="olabel">${esc(label)}${note ? ` <small>${esc(note)}</small>` : ""}</div>` : ""}
        <div class="obuttons">${inner}</div>
      </div>`;
  // CARDS YOU CAN PLAY NOW (§4.1): in combat, a block or a vote, the
  // playable cards themselves, in place of the "From hand" signpost. Each
  // is a scan that selects its hand card, so the play menu that opens is
  // the hand card's own — one menu, not a copy of it.
  const fromHand =
    inHand === 0
      ? ""
      : a.row.length > 0
        ? ogroup(
            ROW_LABEL,
            a.row
              .map(
                (r) => `<button class="rowcard${r.card === a.selectedCard ? " selected" : ""}${
                  hint?.cards.has(r.card) ? " hinted" : ""
                }"
                     data-rowcard="${esc(r.card)}" data-name="${esc(r.name)}"
                     title="${esc(r.name)}: ${r.plays} legal play${r.plays === 1 ? "" : "s"}">${cardImage(
                       r.name,
                       "small",
                     )}</button>`,
              )
              .join(""),
            " playrow",
          )
        : ogroup("From hand", `<span class="hint">click or drag a lit card in your hand ↓</span>`);
  const alone = groups.length === 1 && !fromHand && !alloc && !picker;
  const body =
    groups
      .map((g) =>
        ogroup(
          alone && !g.note && repeatsQuestion(g.label, status.q) ? "" : g.label,
          g.tiles.map((t) => optionTile(t, "tile")).join(""),
          "",
          g.note,
        ),
      )
      .join("") + fromHand;
  // The hand play menu has its own Done in its header.
  return `${a.hintPanel}${a.plan}
    <div class="decision${byHand ? " byhand" : ""}" id="decision">
      <div class="dhead">
        <b class="q" title="${esc(status.why)}">${esc(status.q)}</b>
        ${aux}${byHand ? "" : exitButton}
      </div>
      ${byHand ? handMenuMarkup(byHand, a.handView, state, { esc, cardImage }, hint?.picked ?? null) : ""}
      ${alloc ? `<div class="ogroup"><div class="olabel">Terms</div><div class="obuttons">${alloc}</div></div>` : ""}
      ${picker}
      ${body}
    </div>`;
}

/** Every legal play, indexed by the hand card it would play. */
export function playsByCard(dp: DecisionPoint | null): Map<string, LegalOption[]> {
  const byCard = new Map<string, LegalOption[]>();
  for (const o of dp?.options ?? []) {
    if (o.kind !== "playCard" && o.kind !== "discard" && o.kind !== "burnOptionDiscard") continue;
    const list = byCard.get(o.card) ?? [];
    list.push(o);
    byCard.set(o.card, list);
  }
  return byCard;
}

/**
 * Does the decision on the table still offer anything about this card?
 *
 * The question a SELECTION asks, and the reason it lives here beside the
 * two indexes rather than in the screen that keeps the selection: a card
 * is selected to ask "what can this do now?", and "now" is the decision.
 * When the decision moves on and the card is no longer in either index,
 * the menu on it is showing the LAST decision's options, which is not
 * stale so much as wrong.
 */
export function stillOffered(
  id: string | null,
  dp: DecisionPoint | null,
  state: GameState,
): boolean {
  if (!id) return false;
  // "Look at the cards set aside on this" is one of the things a card can
  // do now — `tableActionMarks` has counted it as a menu entry since the
  // store panel landed, and this did not. The two disagreeing is why the
  // Shilmulo Tarot menu snapped shut on every bot decision: the selection
  // was pruned as "nothing offered here" while the menu drawn on it said
  // otherwise (owner-reported, 2026-09-22).
  return (
    playsByCard(dp).has(id) ||
    actionsByTableCard(dp, state).has(id) ||
    readableStores(state).has(id)
  );
}

/**
 * Apply the player's own hand order to the hand the engine reports.
 *
 * The engine owns what is IN your hand; the order you keep it in is a
 * purely cosmetic client preference, so it lives in the UI and never
 * touches game state (a reorder must not become a command in the log —
 * that would make an undo of it a game rewind).
 *
 * Reconciliation is total in both directions: ids no longer in hand fall
 * out of the order, and a card the order has never seen (a fresh draw)
 * lands right AFTER the last copy of the same name already shown
 * (docs/meialua-ideas-design.md §4.5), wherever the player dragged the
 * copies; with no copy in hand it lands at the end, where a real player
 * would put it. Fresh cards are placed one at a time in the engine's
 * order, so two new copies of one card also end up together.
 */
export function orderHand<T extends { id: string; name: string }>(
  hand: T[],
  order: string[],
): T[] {
  if (order.length === 0) return hand;
  const rank = new Map(order.map((id, i) => [id, i]));
  const known = hand.filter((c) => rank.has(c.id));
  known.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const shown = [...known];
  for (const c of hand) {
    if (rank.has(c.id)) continue;
    let after = shown.length - 1;
    while (after >= 0 && shown[after]!.name !== c.name) after--;
    // `after` is the last copy's slot, or -1 for no copy: slot 0 would be
    // wrong, so a missing copy goes to the end instead.
    shown.splice(after < 0 ? shown.length : after + 1, 0, c);
  }
  return shown;
}

/**
 * Fold the hand as it is ON SCREEN back into the remembered order, so a
 * card that landed after its copies stays where it landed.
 *
 * Without it a fresh card is re-placed on every paint, and it would jump
 * to the end the moment its copy was played; and a player who never drags
 * anything has no order at all, so nothing would ever land by its copies.
 * Ids no longer in hand stay put (an undo that brings a card back finds
 * its old place), and each id the order lacks goes in right after the
 * card shown before it. Pure, so it is tested without a screen.
 */
export function rememberHandOrder(order: string[], shown: string[]): string[] {
  const next = [...order];
  const have = new Set(next);
  shown.forEach((id, i) => {
    if (have.has(id)) return;
    // The card shown before it is already in `next`: either it was known,
    // or this loop put it there a step ago. The first card has none.
    const prev = i > 0 ? next.indexOf(shown[i - 1]!) : -1;
    next.splice(prev + 1, 0, id);
    have.add(id);
  });
  return next;
}

/**
 * The hand: real cards you click, not buttons in a list. A card with at
 * least one legal play is lit and clickable; clicking selects it and its
 * plays appear on the card itself.
 *
 * EVERY card is draggable, playable or not, because dragging means two
 * different things depending on where it lands: onto a minion or a player
 * mat it plays the card, onto another hand card it just reorders your
 * hand. Sorting your hand is something a player does constantly and at any
 * time, including on a decision where nothing is playable at all.
 */
function handStrip(
  state: GameState,
  dp: DecisionPoint | null,
  selected: string | null,
  handOrder: string[],
  thinking = false,
  localSeat: string | null = null,
  narrow: Record<string, string> = {},
  /** The option a hint points at (§7.3): the hand card that offers it is
   *  marked. */
  hinted: string | null = null,
): string {
  // WHOSE HAND. With one human at this client (playing bots, or online)
  // the answer is always theirs: a player wants to read their own hand
  // while somebody else is thinking, and swapping the strip to whoever is
  // deciding took it away exactly when there was time to look at it.
  //
  // Falling back to the deciding seat keeps HOTSEAT right, where there is
  // no single local player and the hand on screen must follow the turn.
  const owner = localSeat ?? dp?.seat ?? null;
  if (!owner) return "";
  const seat = state.seats.find((s) => s.id === owner);
  if (!seat) return "";
  // Plays are only ever lit for the seat actually being asked. While an
  // AI's move is paused, or on another seat's decision, the hand is there
  // to be READ, not played.
  const mine = !thinking && dp?.seat === owner;
  const byCard = mine ? playsByCard(dp) : new Map<string, LegalOption[]>();
  const hand = orderHand(seat.hand, handOrder);

  const card = (c: { id: string; name: string }, i: number): string => {
    const plays = byCard.get(c.id) ?? [];
    // Lit and counted by the built plays alone. A card with only by-hand
    // options gets a hand mark instead, and still has a menu
    // (docs/hand-play-built-cards-design.md §8).
    const built = builtPlays(plays);
    const playable = built.length > 0;
    const handOnly = !playable && plays.length > 0;
    // A card that is no longer playable goes back to its default state.
    // Without this a card clicked open stayed "selected" — lit and lifted
    // — after the decision moved on and greyed it out, so the table showed
    // a highlighted card with nothing behind it.
    const isSelected = playable && selected === c.id;
    // A greyed card clicked open says why it can't be played
    // (docs/meialua-ideas-design.md §4.6). The engine gives reasons only
    // for the deciding seat's own hand.
    const why = !playable && mine && selected === c.id ? dp?.unplayable?.[c.id] : undefined;
    const open = (isSelected || (handOnly && selected === c.id)) && plays.length > 0;
    return `
      <div class="handslot ${playable ? "playable" : "unplayable"} ${isSelected ? "selected" : ""}${
        why || (handOnly && open) ? " noted" : ""
      }${handOnly ? " byhandonly" : ""}${hinted !== null && plays.some((o) => o.id === hinted) ? " hinted" : ""}"
           data-card="${esc(c.id)}" data-hand-index="${i}" draggable="true">
        ${cardImage(c.name, "hand-card")}
        ${playable ? `<span class="playdot" title="${built.length} legal play(s)">${built.length}</span>` : ""}
        ${handOnly ? `<span class="handmark" role="img" aria-label="Can be played by hand" title="Can be played by hand">✋</span>` : ""}
        ${open ? playMenu(plays, state, "up", null, narrow, { name: c.name, you: localSeat ?? dp!.seat }, dp?.modeRefusals?.[c.id], why) : ""}
        ${why && !open ? `<div class="refusalnote" role="status">${esc(refusalText(why))}</div>` : ""}
      </div>`;
  };

  return `
    <div class="${mine ? "hand" : "hand watching"}" id="hand">
      <!--
        SORTING WORKS OFF-TURN and always did (the slots are draggable
        whichever seat is being asked, and hand order is a client
        preference that never reaches the command log). What did not work
        was SAYING so:
        the label read "not your decision", which reads as "hands off".
        Reported twice as a missing feature — the same shape as the
        auto-pass report, where a feature that cannot be discovered is
        indistinguishable from one that is absent.
      -->
      <!--
        The hint sits UNDER the name rather than beside it, and without
        the em dash (owner request): the label is two lines of different
        weight, not one sentence, and next to the name it pushed the first
        card along.
      -->
      <span class="hlabel"><span class="hname">${esc(seat.id)}'s hand</span>
        <span class="dim hhint">drag to sort</span>
        <span class="dim hnote"${mine ? ` aria-hidden="true"` : ""}>(not your decision)</span></span>
      ${hand.map(card).join("")}
      ${
        // Still one of the hand, and only its own player sees which it is
        // (Charming Lobby). There's nothing to do with it until it's played.
        seat.setAside
          ? `<div class="handslot unplayable setaside" title="Set aside: it's played if the action succeeds, and it comes back if not.">
               ${cardImage(seat.setAside.card.name, "hand-card")}
               <div class="refusalnote" role="status">Set aside</div>
             </div>`
          : ""
      }
      ${hand.length === 0 && !seat.setAside ? `<span class="dim">empty</span>` : ""}
    </div>`;
}

/**
 * The ash heap, as cards.
 *
 * p. 16: the ash heap "can be examined by any Methuselah at any time" —
 * the one fully public zone in the game — so this opens for any seat and
 * `redactFor` deliberately never masks it.
 */
/**
 * A LARGE VIEW OF ONE PLAYER'S AREA (§3.9): their mat, drawn at full width
 * in a dialog. For reading only, so it carries no moves: an option on a
 * card stays on the table, where its menu opens.
 */
function matPanel(input: RenderInput): string {
  const seatId = input.matOpen ?? null;
  const seat = seatId ? input.state.seats.find((s) => s.id === seatId) : undefined;
  if (!seat) return "";
  const face = input.seatFaces[seat.id];
  const viewOnly: TableCtx = {
    actions: new Map(),
    stores: new Map(),
    selected: null,
    state: input.state,
    narrow: {},
  };
  return `
    <div class="scrim" id="matview-scrim"></div>
    <div class="settings matview" id="matview" role="dialog" aria-label="Player area">
      <header>
        <h3>${esc(face?.label ?? seat.id)}'s area</h3>
        <button id="matview-close" title="Close">✕</button>
      </header>
      <section>${seatMat(input.state, seat, input.dp, face, viewOnly, input.localSeat)}</section>
    </div>`;
}

function ashPanel(state: GameState, seatId: string | null): string {
  if (!seatId) return "";
  const seat = state.seats.find((s) => s.id === seatId);
  if (!seat) return "";
  const cards = seat.ashHeap ?? [];
  return `
    <div class="scrim" id="ash-scrim"></div>
    <div class="settings ashheap" id="ashheap" role="dialog" aria-label="Ash heap">
      <header>
        <h3>${esc(seat.id)}'s ash heap — ${cards.length} card${cards.length === 1 ? "" : "s"}</h3>
        <button id="ash-close" title="Close">✕</button>
      </header>
      <section>
        <p class="setnote">
          Burned and discarded cards. Any Methuselah may look through any
          ash heap at any time (p. 16) — it is the only fully public zone
          in the game.
        </p>
        ${
          cards.length === 0
            ? `<p class="dim">Nothing here yet.</p>`
            : `<div class="cardgrid">${cards
                .map(
                  (c) => `<div class="gridcard">${cardImage(c.name, "small")}
                    <span class="gcname">${esc(c.name)}</span></div>`,
                )
                .join("")}</div>`
        }
      </section>
    </div>`;
}

/**
 * ANOTHER PLAYER'S HAND, as far as this viewer knows it (an open hand, or
 * cards they were shown). The known cards are sorted by name and the rest
 * are backs after them, so no unknown card's position shows.
 */
function handViewPanel(state: GameState, seatId: string | null): string {
  const seat = seatId ? state.seats.find((s) => s.id === seatId) : undefined;
  if (!seat) return "";
  const known = seat.hand.filter((c) => !isFaceDown(c)).sort((a, b) => a.name.localeCompare(b.name));
  if (known.length === 0) return "";
  const unknown = seat.hand.length - known.length;
  return `
    <div class="scrim" id="handview-scrim"></div>
    <div class="settings ashheap" id="handview" role="dialog" aria-label="Hand">
      <header>
        <h3>${esc(seat.id)}'s hand — ${known.length} of ${seat.hand.length} card${
          seat.hand.length === 1 ? "" : "s"
        } known</h3>
        <button id="handview-close" title="Close">✕</button>
      </header>
      <section>
        <div class="cardgrid">${known
          .map(
            (c) => `<div class="gridcard">${cardImage(c.name, "small")}
              <span class="gcname">${esc(c.name)}</span></div>`,
          )
          .join("")}${`<div class="gridcard">${cardImage("", "small")}
              <span class="gcname">Unknown</span></div>`.repeat(unknown)}</div>
      </section>
    </div>`;
}

/**
 * A seat's CONTESTED cards, as cards — the ash heap panel's shape.
 *
 * Public for the reason the pile's count is: everyone watched them go
 * face down, and turning them over marks them out of play rather than
 * hiding which card each is (p. 17).
 */
function contestedPanel(state: GameState, seatId: string | null): string {
  if (!seatId) return "";
  const seat = state.seats.find((s) => s.id === seatId);
  if (!seat) return "";
  // Political Seizure contests a location that isn't its own copy, so its
  // name alone wouldn't say what is contested.
  const cards = (seat.contested ?? []).map((c) => ({
    name: c.card.name,
    label: c.contests ? `${c.card.name} (contests ${c.contests.name})` : c.card.name,
  }));
  return `
    <div class="scrim" id="contested-scrim"></div>
    <div class="settings ashheap" id="contestedview" role="dialog" aria-label="Contested cards">
      <header>
        <h3>${esc(seat.id)}'s contested cards — ${cards.length} card${cards.length === 1 ? "" : "s"}</h3>
        <button id="contested-close" title="Close">✕</button>
      </header>
      <section>
        <p class="setnote">
          Face down and <b>out of play</b> while the contest lasts. Their
          controller pays 1 pool each unlock phase to keep contesting, or
          yields (p. 17).
        </p>
        ${
          cards.length === 0
            ? `<p class="dim">Nothing contested.</p>`
            : `<div class="cardgrid">${cards
                .map(
                  (c) => `<div class="gridcard">${cardImage(c.name, "small")}
                    <span class="gcname">${esc(c.label)}</span></div>`,
                )
                .join("")}</div>`
        }
      </section>
    </div>`;
}

/**
 * THE CARDS SET ASIDE ON ONE CARD IN PLAY (owner request, 2026-09-20).
 *
 * Shilmulo Tarot holds two cards out of play and says "you can look at
 * the cards at any time", and until now there was no at-any-time to do
 * it in: the count was invisible and the names were only ever seen at the
 * moment the engine offered to draw one of them.
 *
 * Same shape as the ash heap panel next door on purpose — scrim, header,
 * card grid. It opens on a card id rather than a seat, and it renders
 * ONLY what `readableStores` admits, so a store the viewer may not look
 * at has no way in: the panel is opened from a menu entry that is not
 * drawn, and it re-checks here rather than trusting the click.
 */
function storePanel(state: GameState, openId: string | null): string {
  if (!openId) return "";
  const entry = [...state.seats.flatMap((s) => s.permanents), ...state.seats
    .flatMap((s) => s.minions)
    .flatMap((m) => m.attached)].find((p) => p.card.id === openId);
  const cards = readableStores(state).get(openId);
  if (!entry || !cards) return "";
  return `
    <div class="scrim" id="store-scrim"></div>
    <div class="settings ashheap" id="storeview" role="dialog" aria-label="Cards set aside">
      <header>
        <h3>${esc(entry.card.name)} — ${cards.length} card${cards.length === 1 ? "" : "s"} set aside</h3>
        <button id="store-close" title="Close">✕</button>
      </header>
      <section>
        <p class="setnote">
          Held on this card and <b>out of play</b> — not in your hand, not
          in your library, not in play. Looking at them changes nothing and
          costs nothing.
        </p>
        <div class="cardgrid">${cards
          .map(
            (c) => `<div class="gridcard">${cardImage(c.name, "small")}
              <span class="gcname">${esc(c.name)}</span></div>`,
          )
          .join("")}</div>
      </section>
    </div>`;
}

/**
 * YOUR OWN crypt or library, as a list — **alphabetical, with counts**.
 *
 * Alphabetical is not a presentation choice, it is the whole reason this
 * is allowed to exist. p. 14 keeps the library face down even to its
 * owner, so showing it in DECK ORDER would hand you your next draws. What
 * a player legitimately knows is what they built: composition, never
 * order. Sorting destroys the order and leaves exactly that — the same
 * line the AI is held to (CLAUDE.md, "The AI knows its own deck").
 *
 * Counts rather than one row per copy, because "how many Villeins are
 * left" is the question being asked.
 */
function deckPanel(state: GameState, open: string | null): string {
  if (!open) return "";
  const [seatId, which] = open.split(":");
  const seat = state.seats.find((s) => s.id === seatId);
  if (!seat || (which !== "crypt" && which !== "library")) return "";
  // NOT `seat.library` — the piles are masked to face-down cards for
  // everyone including their owner (p. 14), so reading them showed one
  // row of nothing. `ownPiles` is the redaction's own answer to "what is
  // in there", sorted there so no order reaches this client.
  const names = (which === "crypt" ? seat.ownPiles?.crypt : seat.ownPiles?.library) ?? [];
  const cards = which === "crypt" ? seat.crypt : seat.library;
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return `
    <div class="scrim" id="deck-scrim"></div>
    <div class="settings ashheap" id="deckview" role="dialog" aria-label="Your deck">
      <header>
        <h3>Your ${which} — ${cards.length} card${cards.length === 1 ? "" : "s"}</h3>
        <button id="deck-close" title="Close">✕</button>
      </header>
      <section>
        <p class="setnote">
          What is still in the pile, <b>alphabetically</b> — never in deck
          order. A library stays face down even to its owner (p. 16), so
          this shows you what you built and not what you are about to draw.
        </p>
        ${
          rows.length === 0
            ? `<p class="dim">Empty.</p>`
            : `<div class="decklist">${rows
                .map(
                  ([name, n]) =>
                    `<div class="deckrow">
                       <span class="dqty">${n}×</span>
                       <span class="cardref" data-zoom="${esc(imageFor(name) ?? "")}"
                             data-name="${esc(name)}">${esc(name)}</span>
                     </div>`,
                )
                .join("")}</div>`
        }
      </section>
    </div>`;
}

/**
 * The chooser that opens on a selected card: one row per legal play.
 *
 * The engine's own label is built for a log and an option id — it names
 * the card again (you clicked it), says "(superior)" in Discipline jargon,
 * and prints its targets as raw ids: "Aire of Elation (superior) — Muhsin
 * Samir → V3, Bob". Nobody can read that at speed. So the row is REBUILT
 * from the option's structured fields, with ids resolved to names against
 * the same redacted state the table is drawn from — exactly what the game
 * log already does (narrate.ts), and it cannot leak for the same reason.
 *
 * A card with a hand-written label keeps it: those are already prose, and
 * they say things the structured fields cannot ("fill Muhsin Samir to
 * capacity"). Only the repeated card name is trimmed off the front.
 */
/**
 * SEQUENTIAL PICKERS FOR A CARD WITH TOO MANY PLAYS
 * (docs/play-menu-steps-design.md; owner request 2026-09-21).
 *
 * A long menu is almost never a long LIST — it is a CROSS PRODUCT. Vessel
 * enumerates every minion at the table × (nothing, or each Blood Doll in
 * play), so a busy table offers it forty-odd ways and the menu runs off
 * the screen. A grid would make forty cells instead of forty rows; what
 * actually shrinks it is asking one question at a time, because 12 + 4 is
 * not 48.
 *
 * `cheap-tail-design.md` §1 is the precedent and the licence: a
 * cross-product menu becomes sequential pickers FOR FREE, and the
 * sequencing is unobservable — nothing here reaches the engine, nobody
 * else is asked anything between the steps, and the final click submits
 * exactly the option id that was always there. The engine, the AI, the
 * transport and every option-id test are untouched.
 *
 * (That doc's caveat — it does not work where the params are fixed at
 * announcement, p. 25 — does not bite here, because this is narrowing a
 * list of whole options that already exist rather than assembling one.)
 */
const PLAY_MENU_FLAT_MAX = 8;

/**
 * One option's value on one axis, or null if it has none.
 *
 * TOTAL over the union on purpose: the table menu carries `useAbility`
 * and `useEntryAction` options, which have `params` but no `minion` or
 * `mode`, and a narrowing that threw those away would hide a legal play.
 */
function axisValue(o: LegalOption, axis: string): string | null {
  if (axis === "mode") return "mode" in o ? (o.mode ?? null) : null;
  if (axis === "minion") return "minion" in o ? (o.minion ?? null) : null;
  return ("params" in o ? o.params : undefined)?.[axis] ?? null;
}

/**
 * The axes this set of plays could be split on, in the order to ask them.
 *
 * ORDER IS THE CARD AUTHOR'S, not a heuristic: `mode` and `minion` first
 * because they are the frame of the play ("at which level, played by
 * whom"), then the params in the order the enumerator wrote them — which
 * on Vessel is target, then Blood Doll, which is the order a player would
 * say it out loud. Sorting by how many values an axis has would read as
 * arbitrary and would change between turns.
 *
 * AN AXIS ONLY QUALIFIES IF EVERY PLAY HAS A VALUE FOR IT. An option
 * missing the param could not be reached by any of that axis's buttons,
 * so narrowing on it would silently make a legal play unclickable.
 */
export function playAxes(plays: LegalOption[]): string[] {
  const keys: string[] = ["mode", "minion"];
  for (const o of plays) {
    if (!("params" in o)) continue;
    for (const k of Object.keys(o.params)) if (!keys.includes(k)) keys.push(k);
  }
  return keys.filter((k) => {
    const values = new Set<string>();
    for (const o of plays) {
      const v = axisValue(o, k);
      if (v === null) return false;
      values.add(v);
    }
    return values.size > 1;
  });
}

/** The plays still reachable under the answers given so far. Falls back to
 *  the whole list if the narrowing matches nothing, so a stale answer can
 *  never present an empty menu. */
export function narrowPlays(
  plays: LegalOption[],
  narrow: Record<string, string>,
): LegalOption[] {
  const entries = Object.entries(narrow);
  if (entries.length === 0) return plays;
  const kept = plays.filter((o) => entries.every(([k, v]) => axisValue(o, k) === v));
  return kept.length > 0 ? kept : plays;
}

/** What each axis is asking, as a question. Falls back to the key, which
 *  is still a word rather than an id. */
const AXIS_QUESTION: Record<string, string> = {
  mode: "At which level?",
  minion: "Played by whom?",
  target: "On whom?",
  targetSeat: "At which Methuselah?",
  seat: "At which Methuselah?",
  victim: "At whom?",
  recipient: "To whom?",
  permanent: "On which card?",
  equipment: "On which equipment?",
  card: "On which card?",
  clan: "Naming which clan?",
  x: "How much?",
  amount: "How much?",
  n: "How much?",
  blood: "How much blood?",
  xBlood: "X is how much blood?",
  xVotes: "X is how much blood?",
  from: "With which card?",
  fcut: "Which discount?",
  calls: "Call which referendum?",
};

/** One axis value, as a person would say it. */
function axisLabel(axis: string, value: string, state: GameState): string {
  if (axis === "mode") return value === "superior" ? "Superior" : "Basic";
  if (axis === "minion") return owned(state, value);
  if (axis === "fcut") return cutWord(value);
  // A by-hand play of the card's one unnamed line, beside named ones.
  if (axis === "variant" && value === "") return "Standard";
  if (axis === "seat" && value === UNDIRECTED) return "Nobody else (undirected)";
  // A card that spells "no second thing" as a literal — Vessel's `bd`.
  if (value === "none") return "None";
  return resolveId(state, value);
}

function playMenu(
  plays: LegalOption[],
  state: GameState,
  // A hand card sits at the bottom of the screen, so its menu grows UP; a
  // card on the table has room below it.
  grow: "up" | "down" = "up",
  /** "Look at the cards set aside on this", when there are any to look
   *  at. It carries `data-peek` and NOT `data-opt`: the one handler that
   *  submits an id reads `data-opt`, so an entry without one cannot be
   *  mistaken for a move. */
  peek: { id: string; count: number } | null = null,
  /** The answers given so far, when this menu is being asked one question
   *  at a time. View state — it never reaches the engine. */
  narrow: Record<string, string> = {},
  /** The card the menu is on, for its header, and who is reading it. */
  on: { name: string | null; you: string | null } = { name: null, you: null },
  /** Why the card's other versions aren't here (`DecisionPoint.modeRefusals`). */
  refusedModes?: Record<string, Refusal>,
  /** Why the built card can't be played, when its only options are by hand. */
  unplayable?: Refusal,
): string {
  // PLAYING A BUILT CARD BY HAND (docs/hand-play-built-cards-design.md §8):
  // the built plays first, as they are without it, and one button last that
  // opens the by-hand versions as a group. The group is the answer
  // `byHand=1` in `narrow`, so the way back is the menu's own.
  const byHand = plays.filter(isByHand);
  if (byHand.length > 0) {
    const { byHand: group, ...answers } = narrow;
    if (group === undefined) {
      const built = builtPlays(plays);
      const reason = unplayable ? `<div class="pcant" role="status">${esc(refusalText(unplayable))}</div>` : "";
      const button = `<button class="opt byhandopen" data-byhand="1">✋ Play by hand</button>`;
      const menu =
        built.length > 0 || peek
          ? playMenu(built, state, grow, peek, answers, on, refusedModes)
          : `<div class="playmenu ${grow} tiled">${reason}${refusedVersions(refusedModes)}</div>`;
      // Inside the menu, after everything else in it.
      return menu.replace(/<\/div>\s*$/, () => `${button}</div>`);
    }
    return menuOf(byHand.map(asByHandChoice), state, grow, null, answers, on, undefined, true);
  }
  return menuOf(plays, state, grow, peek, narrow, on, refusedModes);
}

/** `playMenu` for one set of plays: the built ones, or (`handGroup`) the
 *  by-hand ones. */
function menuOf(
  plays: LegalOption[],
  state: GameState,
  grow: "up" | "down",
  peek: { id: string; count: number } | null,
  narrow: Record<string, string>,
  on: { name: string | null; you: string | null },
  refusedModes?: Record<string, Refusal>,
  handGroup = false,
): string {
  const cant = refusedVersions(refusedModes);
  const peekItem = peek
    ? `<button class="opt peek" data-peek="${esc(peek.id)}"
               title="Cards set aside on this card, out of play">
        <span class="pmain">Look at the ${peek.count} card${peek.count === 1 ? "" : "s"} set aside on this</span>
        <span class="pdetail">Out of play — looking at them changes nothing</span>
      </button>`
    : "";

  const remaining = narrowPlays(plays, narrow);
  // The answers already given, and the way back. Drawn whenever anything
  // has been narrowed, INCLUDING on the final flat list — a player who
  // has picked a target must be able to change their mind without
  // closing the card and opening it again.
  // Only the answers that mean something HERE. A card on the table can
  // have no plays at all and still open its menu to show the cards set
  // aside on it, so `remaining` may be empty — and an answer left over
  // from a different card must not be drawn as this one's.
  const sample = remaining[0];
  const chosen = sample
    ? Object.entries(narrow).filter(([k]) => axisValue(sample, k) !== null)
    : [];
  // The by-hand group always says it is one, and always has the way back.
  const trail =
    chosen.length === 0 && !handGroup
      ? ""
      : `<div class="pcrumbs">
          ${handGroup ? `<span class="pcrumb">Play by hand</span>` : ""}
          ${chosen
            .map((e) => `<span class="pcrumb">${esc(axisLabel(e[0], e[1], state))}</span>`)
            .join("")}
          <button class="opt pback" data-narrow-reset="1">${chosen.length === 0 ? "← Back" : "⟲ Start over"}</button>
        </div>`;

  // TOO MANY TO READ: ask the next question instead of listing the cross
  // product. `axes[0]` is the frame of the play before its details — see
  // `playAxes` on why the order is the enumerator's and not a heuristic.
  const axes = remaining.length > PLAY_MENU_FLAT_MAX ? playAxes(remaining) : [];
  const axis = axes.find((a) => !(a in narrow));
  if (axis) {
    const byValue = new Map<string, number>();
    for (const o of remaining) {
      const v = axisValue(o, axis)!;
      byValue.set(v, (byValue.get(v) ?? 0) + 1);
    }
    // TARGETS GROUPED BY OWNER (§3.9), each previewing its card on hover.
    const groups = groupByOwner([...byValue.entries()], ([value]) => value, state);
    const valueButton = ([value, count]: [string, number]): string => {
      const name = tableCardName(state, value);
      const src = name ? imageFor(name) : null;
      return `<button class="opt narrow" data-narrow="${esc(axis)}=${esc(value)}"
                     title="${count} play${count === 1 ? "" : "s"}"${
                       src ? ` data-zoom="${esc(src)}" data-name="${esc(name ?? "")}"` : ""
                     }${tableOwner(state, value) ? ` data-targets="${esc(value)}"` : ""}>
              <span class="pmain">${esc(axisLabel(axis, value, state))}</span>
              ${count > 1 ? `<span class="pdetail">${count} ways</span>` : ""}
            </button>`;
    };
    return `<div class="playmenu ${grow} stepped">${peekItem}${trail}
      <div class="pstep">${esc(AXIS_QUESTION[axis] ?? axis)}</div>
      ${groups
        .map(
          (g) =>
            `${groups.length > 1 ? `<div class="pgroup">${g.seat === null ? "Other" : esc(g.seat)}</div>` : ""}${g.items
              .map(valueButton)
              .join("")}`,
        )
        .join("")}
      ${cant}
    </div>`;
  }

  // The flat list: the same tiles and group labels as the bar (§2a).
  const head =
    remaining.length > 0
      ? `<div class="phead"><b>${esc(on.name ?? "This card")}</b><span class="dim">${remaining.length} choice${
          remaining.length === 1 ? "" : "s"
        }</span></div>`
      : "";
  return `<div class="playmenu ${grow} tiled">${peekItem}${trail}${head}${groupCardMenu(state, remaining, on.you)
    .map(
      (g) => `<h4>${esc(g.label)}</h4><div class="ptiles">${g.tiles
        .map((t) => {
          // A card play says who plays it, on whom and for what, which the
          // one-line tile words don't carry.
          const p = t.option.kind === "playCard" ? describePlay(t.option, state) : null;
          const title = p ? p.main : t.title;
          const detail = p ? p.detail : (t.detail ?? "");
          return `<button class="opt ${t.option.kind}" data-opt="${esc(t.option.id)}" title="${esc(
            t.option.id,
          )}"${targetsAttr(t.option, state)}>
        <span class="pmain">${disciplineMarkup(t.option, state, title)}</span>
        ${detail ? `<span class="pdetail">${esc(detail)}</span>` : ""}${costTag(t.option)}
      </button>`;
        })
        .join("")}</div>`,
    )
    .join("")}${cant}</div>`;
}

/** ` data-targets="…"`: the table cards an option names, outlined while
 *  its button is hovered (§3.9). Empty when it names none. */
function targetsAttr(o: LegalOption, state: GameState | null): string {
  if (!state) return "";
  const ids = optionTargets(o, state);
  return ids.length > 0 ? ` data-targets="${esc(ids.join(" "))}"` : "";
}

/** How each param reads in front of its value. An unlisted one falls back
 *  to its own key, which is still a word rather than an id. */
const PARAM_WORD: Record<string, string> = {
  target: "at",
  targetSeat: "at",
  seat: "at",
  victim: "at",
  blocker: "at",
  minion: "at",
  permanent: "on",
  equipment: "on",
  bearer: "on",
  card: "on",
  recipient: "to",
  payer: "paid by",
  from: "using",
  costCredit: "using",
  payFrom: "paying from",
  handPay: "paying from",
  clan: "naming",
  x: "for",
  amount: "for",
  n: "for",
  blood: "for",
  xBlood: "X =",
  xVotes: "X =",
};

/** Params that are plumbing, not a choice the player is making. */
const PARAM_HIDDEN = new Set(["variant", "fmode", "mode", "act", "do"]);

/** A printed version of a card, as its button and its refusal both name it. */
function versionName(level: string | null, variant?: string): string {
  const word = level === "superior" ? "Superior" : level === "basic" ? "Basic" : "Play";
  return variant ? `${word} — ${variant}` : word;
}

/**
 * The versions of a card that aren't on offer while another one is, each with
 * its reason (docs/meialua-ideas-design.md §4.6.2). Plain text, not a button,
 * and never `.opt` or `data-opt`: a button would claim that the card can do it.
 */
function refusedVersions(why: Record<string, Refusal> | undefined): string {
  return Object.entries(why ?? {})
    .map(([key, r]) => {
      const text = versionRefusalText(r);
      if (text === null) return "";
      const { level, variant } = versionOf(key);
      return `<div class="pcant"><b>${esc(versionName(level, variant))}</b> ${esc(text)}</div>`;
    })
    .join("");
}

/**
 * One play, in plain language: what it does on top, who and what it
 * touches underneath.
 */
export function describePlay(
  o: LegalOption,
  state: GameState,
): { main: string; detail: string } {
  if (o.kind !== "playCard") return { main: o.label, detail: "" };

  // A hand-written label is prose already; keep it, minus the card name
  // the player just clicked. The generic one always opens "<name> (".
  const generic = o.label.startsWith(`${o.name} (`);
  if (!generic) {
    const stripped = o.label
      .replace(new RegExp(`^${o.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[—:-]\\s*`), "")
      .trim();
    return { main: stripped || o.label, detail: whoPlays(o, state) };
  }

  const variant = o.params["variant"];
  // An action that calls another card's referendum (Charming Lobby) says
  // which, first: that's the choice.
  if (o.calls) return { main: `${versionName(o.mode)}: ${callText(o.calls)}`, detail: whoPlays(o, state) };
  const main = versionName(o.mode, variant);

  const bits: string[] = [];
  const who = whoPlays(o, state);
  if (who) bits.push(who);
  for (const [key, value] of Object.entries(o.params)) {
    if (PARAM_HIDDEN.has(key)) continue;
    // "pool1": which of the two cuts, and how much (Jack of Both Sides).
    if (key === "fcut") {
      bits.push(cutWord(value));
      continue;
    }
    // An action played by hand, aimed at no other Methuselah.
    if (key === "seat" && value === UNDIRECTED) {
      bits.push(UNDIRECTED);
      continue;
    }
    bits.push(`${PARAM_WORD[key] ?? key} ${resolveId(state, value)}`);
  }
  return { main, detail: bits.join(", ") };
}

/** `pool1` as a person would say it: "1 pool less". */
function cutWord(value: string): string {
  const m = /^(pool|blood)(\d+)$/.exec(value);
  return m ? `${m[2]} ${m[1]} less` : value;
}

/** "played by Bob's Muhsin Samir" — omitted when the card plays itself. */
function whoPlays(o: Extract<LegalOption, { kind: "playCard" }>, state: GameState): string {
  return o.minion ? `played by ${owned(state, o.minion)}` : "";
}

/**
 * A raw option-id value as a person would say it: a minion by name and
 * controller, a Methuselah by their own name, a card by its name — and
 * anything else (a number, a clan, a discipline) unchanged, because it is
 * already a word.
 */
function resolveId(state: GameState, value: string): string {
  // Which referendum an action calls: of a card in hand, or of one in play.
  for (const kind of [CALLS_ASIDE, CALLS_IN_PLAY]) {
    if (value.startsWith(kind)) return resolveId(state, value.slice(kind.length));
  }
  for (const s of state.seats) {
    if (s.setAside?.card.id === value) return s.setAside.card.name;
    if (s.id === value) return s.id;
    if (s.minions.some((m) => m.id === value)) return owned(state, value);
    for (const c of s.hand) if (c.id === value) return c.name || "a card in hand";
    for (const p of s.permanents) if (p.card.id === value) return p.card.name;
    for (const m of s.minions) {
      for (const p of m.attached) if (p.card.id === value) return p.card.name;
    }
    for (const u of s.uncontrolled) if (u.card.id === value) return minionName(state, value);
  }
  return value;
}

/**
 * What a play costs, on the button.
 *
 * The LIVE cost, not the printed one, because that is what the option
 * reports — a discount or surcharge in force right now is already in the
 * number (docs/play-cost-design.md). A free play shows nothing rather
 * than "0", which would be noise on most cards.
 */
function costTag(o: LegalOption): string {
  if (o.kind !== "playCard" || !o.cost) return "";
  const parts: string[] = [];
  // The card an action equips or employs is part of the price, and so is a
  // surcharge on directed actions.
  const blood = o.cost.blood + (o.more?.blood ?? 0) + (o.surcharge ?? 0);
  const pool = o.cost.pool + (o.more?.pool ?? 0);
  if (blood > 0) parts.push(`${blood}🩸`);
  if (pool > 0) parts.push(`${pool}◈`);
  return parts.length > 0 ? ` <span class="ocost">${parts.join(" ")}</span>` : "";
}

/**
 * A row of step cells (src/ui/steps.ts): the phase bar in the header and
 * the step trackers on the stage, one markup and one set of styles. Each
 * cell carries its first letter too, which only a narrow header shows
 * (docs/meialua-ideas-design.md §3.12), with the full name in the tooltip.
 */
export function trackerMarkup(t: Tracker, cls: string): string {
  return `<span class="tracker ${cls}">${t.cells
    .map(
      (c) => `<span class="tcell ${c.state}"
        title="${esc(c.label)}${c.count !== undefined ? ` (${c.count} left)` : ""}"
        ><span class="tfull">${esc(c.label)}</span><span class="tshort">${esc(
          c.label.charAt(0),
        )}</span>${c.count !== undefined ? `<b class="tcount">${c.count}</b>` : ""}</span>`,
    )
    .join("")}</span>`;
}

/** The header's turn readout: the phase bar, and whose turn it is under it
 *  (docs/meialua-ideas-design.md §3.12). */
function turnStatus(state: GameState, you: string | null): string {
  const bar = phaseBarFor(state, you);
  if (!bar) return `<span class="dim">No turn in progress</span>`;
  return `${trackerMarkup(bar, "phasebar")}
    <span class="tline">${esc(bar.line)}${
      bar.yours ? ` <b class="yourturn">Your turn</b>` : ""
    }</span>`;
}

/** Drawn, because the ⏻ character shows as an empty box on Windows. */
const POWER_ICON =
  `<svg class="powericon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" ` +
  `stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 1.5v6"/><path d="M4.6 3.8a5.6 5.6 0 1 0 6.8 0"/></svg>`;

/**
 * The settings menu. Auto-pass is PER SEAT and off by default: the standing
 * rule is that a player is never skipped, so each seat opts in, and even
 * then only when Pass is genuinely the sole legal option.
 */
function settingsPanel(input: RenderInput): string {
  if (!input.settingsOpen) return "";
  // WHAT A GUEST MAY SET, and why it is a shorter list.
  //
  // `canModerate` is this client being the AUTHORITY — a private table or
  // the host of an online one. Everything cut here is something a guest
  // has no business with rather than something merely unhelpful: auto-pass
  // for ANOTHER seat would answer for a person who is sitting right there;
  // the debug reveal would show them every hand at the table, which is the
  // one setting that must never be reachable from a seat in a real game.
  // The AI section is not cut but MOVED — it is in Moderation now, beside
  // the other things the host does to seats (owner request).
  const authority = input.canModerate;
  const seats = authority
    ? input.state.seats.map((s) => s.id)
    : input.state.seats.map((s) => s.id).filter((id) => id === input.localSeat);
  const allOn = seats.length > 0 && seats.every((id) => input.autoPass[id]);
  // Marking your OWN seat matters: auto-pass is per seat and off by
  // default (nobody is ever skipped without asking), so a player looking
  // for "stop asking me to pass" has to be able to find which row is
  // theirs among four names.
  const you = (id: string): string =>
    id === input.localSeat ? ` <span class="dim">(you)</span>` : "";
  const seatRow = (id: string): string => `
    <label class="toggle">
      <input type="checkbox" class="autopass-seat" data-seat="${esc(id)}"
             ${input.autoPass[id] ? "checked" : ""} /> ${esc(id)}${you(id)}
    </label>`;
  const tabs = { general: "General", look: "Look", controls: "Controls" } as const;
  const tab = input.settingsTab ?? "general";
  // On the Look tab the dialog moves over the log and the scrim stops
  // dimming, so the table shows what is being chosen.
  const looking = tab === "look" ? " looking" : "";
  return `
    <div class="scrim${looking}" id="settings-scrim"></div>
    <div class="settings${looking}" id="settings" role="dialog" aria-label="Settings">
      <header>
        <h3>Settings</h3>
        <button id="settings-close" title="Close">✕</button>
      </header>
      <div class="dbtabs" role="tablist">
        ${Object.entries(tabs)
          .map(
            ([t, label]) =>
              `<button class="dbtab settab${tab === t ? " on" : ""}" role="tab"
                       aria-selected="${tab === t}" data-settab="${t}">${label}</button>`,
          )
          .join("")}
      </div>
      ${
        tab === "controls"
          ? `<section>${controlsPanel(input.keybinds ?? DEFAULT_KEYBINDS, input.keyCapturing ?? null, input.misclickGuard !== false)}</section>`
          : tab === "look"
            ? lookPane(input.lookSettings ?? { look: "classic", lookColors: {}, lookFonts: {} })
            : generalSettings(input, authority, allOn, seats, seatRow)
      }
    </div>`;
}

/**
 * The standing auto-pass switches for YOUR OWN seat
 * (docs/meialua-ideas-design.md §4.4), under the auto-pass rows: one box
 * each, and for the two that name things, a box per minion you control and
 * per card in your hand. Everything here is off until ticked. A marked
 * minion or card that leaves play or hand is simply not listed any more.
 */
function standingSwitches(input: RenderInput): string {
  const sw = input.passSwitches;
  const you = input.localSeat;
  if (!sw || !you) return "";
  const seat = input.state.seats.find((s) => s.id === you);
  if (!seat) return "";
  const minions = seat.minions.filter((m) => m.controller === you);
  const blockersOn = sw.onlyBlockers !== null;
  const seen = new Map<string, number>();
  const hand = seat.hand
    .filter((c) => !isFaceDown(c))
    .map((c) => {
      const n = (seen.get(c.name) ?? 0) + 1;
      seen.set(c.name, n);
      return { id: c.id, label: n > 1 ? `${c.name} (${n})` : c.name };
    });
  const box = (cls: string, attr: string, id: string, on: boolean, label: string, off = false): string => `
    <label class="toggle">
      <input type="checkbox" class="${cls}" data-${attr}="${esc(id)}"
             ${on ? "checked" : ""} ${off ? "disabled" : ""} /> ${esc(label)}
    </label>`;
  return `
        <div class="sethead">Standing auto-pass (your seat)</div>
        <p class="setnote">
          Questions you have answered in advance. Your seat is passed for,
          after the same short wait as any auto-pass, only when
          <b>every</b> choice it has is one you ticked off here. Anything
          else is still asked.
        </p>
        <label class="toggle">
          <input type="checkbox" id="pass-undirected" ${sw.undirected ? "checked" : ""} />
          Don't ask me to block undirected actions
        </label>
        <p class="setnote">An action directed at you, or at a minion or card you control, still asks.</p>
        <label class="toggle">
          <input type="checkbox" id="pass-onlyblock" ${blockersOn ? "checked" : ""} />
          Only these minions block
        </label>
        <div class="setseats">${
          minions.length > 0
            ? minions
                .map((m) =>
                  box("pass-blocker", "minion", m.id, blockersOn && sw.onlyBlockers!.includes(m.id), m.name, !blockersOn),
                )
                .join("")
            : `<span class="dim">No minions in play.</span>`
        }</div>
        <p class="setnote"><b>Don't wait on these cards</b> — a question whose only plays are ticked cards is passed:</p>
        <div class="setseats">${
          hand.length > 0
            ? hand.map((c) => box("pass-card", "card", c.id, sw.skipCards.includes(c.id), c.label)).join("")
            : `<span class="dim">No cards in hand.</span>`
        }</div>
        <label class="toggle">
          <input type="checkbox" id="pass-endphase" ${sw.endPhase ? "checked" : ""} />
          End my phase when there's nothing to do
        </label>
        <p class="setnote">
          On your own turn, a minion phase whose only choice is
          <b>End minion phase</b> is ended for you, after the same short wait.
          A phase with any action to take, or a hunt you must make, still
          asks.
        </p>`;
}

/**
 * The host's "Play cards by hand" switch
 * (docs/hand-play-built-cards-design.md §8). It shows the game's own state,
 * never a stored preference, and says why when this client can't change it.
 */
function handPlaySetting(input: RenderInput): string {
  const locked = input.replay
    ? "A report can't be changed."
    : input.handPlaySwitch !== true
      ? "The host controls this."
      : !input.dp && !input.waitingFor
        ? "The game is over."
        : null;
  return `
      <section>
        <div class="sethead">This table</div>
        <label class="toggle">
          <input type="checkbox" id="handplay-built" ${handPlayBuiltOn(input.state) ? "checked" : ""} ${
            locked ? "disabled" : ""
          } />
          Play cards by hand
        </label>
        <p class="setnote">
          Adds Play by hand to each card you can play. You apply the effect
          yourself. The whole table sees each use.
        </p>
        ${locked ? `<p class="setnote" id="handplay-locked">${esc(locked)}</p>` : ""}
      </section>`;
}

function generalSettings(
  input: RenderInput,
  authority: boolean,
  allOn: boolean,
  seats: string[],
  seatRow: (id: string) => string,
): string {
  return `
      ${handPlaySetting(input)}
      <section>
        <div class="sethead">Auto-pass</div>
        <p class="setnote">
          Answer for a seat automatically when <b>Pass</b> is its only legal
          option. A seat with any real choice is always asked — nobody is
          ever skipped past a decision they could have made.
          <b>This works for your own seat too</b>, not just for bots: tick
          your name to stop being asked to pass when there is nothing you
          could do.
        </p>
        ${
          authority
            ? `<label class="toggle strong">
                 <input type="checkbox" id="autopass-all" ${allOn ? "checked" : ""} />
                 All seats
               </label>`
            : ""
        }
        <div class="setseats">${seats.map(seatRow).join("")}</div>
        ${standingSwitches(input)}
      </section>

      <section>
        <div class="sethead">Reading cards</div>
        <label class="setrow">
          <span>Card text size</span>
          <select id="cardtext">
            ${CARD_TEXT_SIZES.map(
              (s) =>
                `<option value="${s.px}" ${s.px === input.cardTextPx ? "selected" : ""}>${esc(
                  s.label,
                )} — ${s.px}px</option>`,
            ).join("")}
          </select>
        </label>
        <p class="setnote">
          The size of the rules text under a magnified card. The scan is
          read at a glance; the text is read word by word.
        </p>
      </section>

      <section>
        <div class="sethead">Alerts</div>
        <label class="toggle">
          <input type="checkbox" id="alerts" ${input.alerts === false ? "" : "checked"} />
          Alerts
        </label>
        <p class="setnote">
          Tells you when the table is waiting for you to block, vote, or
          choose in combat. The tab title blinks while you're in another tab.
          With Sound on, a soft chime plays too.
        </p>
      </section>

      <section>
        <div class="sethead">Sound</div>
        <label class="toggle">
          <input type="checkbox" id="sound" ${input.sound === true ? "checked" : ""} />
          Sound
        </label>
        <label class="toggle">
          Volume
          <input type="range" id="volume" min="0" max="100" step="5"
                 value="${Math.round((input.volume ?? 0.6) * 100)}"
                 aria-label="Volume" ${input.sound === true ? "" : "disabled"} />
        </label>
        <p class="setnote">
          Cards drawn and played, blood and pool, combat hits, ousts and the
          alert chime. Off until you turn it on. Sounds by Kenney (CC0).
        </p>
      </section>

      <section>
        <div class="sethead">Events</div>
        <label class="toggle">
          <input type="checkbox" id="show-events" ${input.showEvents === false ? "" : "checked"} />
          Show events one at a time
        </label>
        <label class="toggle" title="This holds only your own screen. If the table has a pass clock, it keeps running while the events play, so waiting spends your clock time.">
          <input type="checkbox" id="wait-events" ${input.waitForEvents === true ? "checked" : ""} />
          Wait for events before my decision
        </label>
        <p class="setnote">
          Plays what just happened as a banner over the table, one event at a
          time; Continue skips to the end. Waiting holds your buttons until
          the banner has played. With a pass clock, waiting spends your clock
          time.
        </p>
      </section>

      <section>
        <div class="sethead">Motion</div>
        <label class="toggle">
          <input type="checkbox" id="motion" ${input.motion === false ? "" : "checked"} />
          Motion
        </label>
        <p class="setnote">
          Slides cards that move, and shows blood and pool moving between
          cards. Your system's reduce-motion setting also turns it off.
        </p>
        <label class="toggle">
          <input type="checkbox" id="glow" ${input.glow === true ? "checked" : ""} />
          Glow
        </label>
        <p class="setnote">
          In your minion phase, lights up each minion that has an action it
          can take now.
        </p>
        <label class="toggle">
          <input type="checkbox" id="tips" ${input.tips === true ? "checked" : ""} />
          Tips
        </label>
        <p class="setnote">
          Shows a line under the header saying what the current step is for,
          and what at the table involves you on other players' turns.
        </p>
        <label class="toggle">
          <input type="checkbox" id="hints" ${input.hintsSetting === true ? "checked" : ""} />
          Hints
        </label>
        <p class="setnote">
          Shows a 💡 Hint button on your decisions: the five options a bot
          would rate best. In a shared game, only when the host allows hints.
        </p>
      </section>

      ${
        authority
          ? `<section>
        <div class="sethead">Debug</div>
        ${
          // GONE WHILE ANYBODY ELSE IS SEATED: it would read their hands
          // (docs/meialua-ideas-design.md §2.1). Said, not just removed — a
          // switch that vanishes without a word reads as a bug.
          input.shared
            ? `<p class="setnote" id="omni-off">
          Show all hidden cards is off while another player is seated at
          this table, because it would show you their hands.
        </p>`
            : `<label class="toggle">
          <input type="checkbox" id="omni" ${input.omniscient ? "checked" : ""} />
          Show all hidden cards
        </label>
        <p class="setnote">
          Reveals every seat's hand, crypt and uncontrolled region, tags each
          log line with the engine event behind it, and shows the frame
          stack. For debugging the engine — not for playing. Off while
          another player is seated at this table.
        </p>`
        }
      </section>`
          : ""
      }`;
}

/**
 * How to Play: the rules of the game, straight from the rulebook summary in
 * `rules.ts`. Sections are `<details>`, so the panel opens short and the
 * player expands what they need — a wall of rules helps nobody.
 */
function helpPanel(input: RenderInput): string {
  if (!input.helpOpen) return "";
  const tab = input.helpTab ?? "rules";
  const judge =
    tab === "judge"
      ? judgeMarkup(input.judgeQuery ?? "", judgeDataNow(), judgeHandNotes(input), input.judgeCanGoBack ?? false)
      : "";
  return howToPlayPanel(input.helpQuery, input.helpOpenSections, tab, judge);
}

/**
 * For the Judge (§8.2): a sentence per card name in this client's hand,
 * saying whether it can be played now, with the §4.6 reason if not.
 * The hand is the one the hand strip shows.
 */
export function judgeHandNotes(
  input: Pick<RenderInput, "state" | "dp" | "localSeat" | "thinking" | "waitingFor">,
): Map<string, string> {
  const owner = input.localSeat ?? input.dp?.seat ?? null;
  const seat = owner ? input.state.seats.find((s) => s.id === owner) : undefined;
  const out = new Map<string, string>();
  if (!seat) return out;
  const mine = !input.thinking && !input.waitingFor && input.dp?.seat === owner;
  const byCard = mine ? playsByCard(input.dp) : new Map<string, LegalOption[]>();
  // PLAYED, not discarded: a card the decision only lets you discard
  // can't be played now, whatever the hand strip lights.
  const playable = new Set<string>();
  for (const c of seat.hand) {
    if (builtPlays(byCard.get(c.id) ?? []).some((o) => o.kind === "playCard")) playable.add(c.name);
  }
  for (const c of seat.hand) {
    if (out.has(c.name) && !playable.has(c.name)) continue;
    if (playable.has(c.name)) {
      out.set(c.name, "In your hand: you can play it now.");
    } else if (!mine) {
      out.set(c.name, "In your hand: you can't play it now, because the decision isn't yours.");
    } else {
      const why = input.dp?.unplayable?.[c.id];
      out.set(c.name, `In your hand: you can't play it now.${why ? ` ${refusalText(why)}` : ""}`);
    }
  }
  return out;
}


/**
 * The How to Play panel itself — ONE renderer for the table's ❔ button
 * and the main menu's How to Play button (owner request, 2026-09-22).
 *
 * It takes only what it reads — the search text and which sections are
 * open — rather than the table's whole render input, which is what lets
 * the menu draw it at all: the menu has no game, and a second copy of
 * the panel for it would be the one that fell behind when a rule section
 * was added.
 */
export function howToPlayPanel(
  helpQuery: string,
  openSections: readonly string[],
  tab: HelpTab = "rules",
  /** The Judge tab's body, from `judgeMarkup`; read only on that tab. */
  judgeBody = "",
): string {
  const tabs = `
      <div class="dbtabs" role="tablist">
        ${(["rules", "judge"] as const)
          .map(
            (t) =>
              `<button class="dbtab helptab${tab === t ? " on" : ""}" role="tab"
                       aria-selected="${tab === t}" data-helptab="${t}">${t === "rules" ? "Rules" : "Judge"}</button>`,
          )
          .join("")}
      </div>`;
  // Which sections are expanded is remembered by the caller: the screen
  // fully re-renders on every state change, and an agent or auto-passing
  // seat can step while the panel is open, which would otherwise collapse
  // whatever the player was reading.
  const query = helpQuery.trim();
  const matches = searchRules(query);
  // While searching, every hit opens: the player is looking for a phrase,
  // not a heading, and making them click each result would defeat the
  // point. With no query the remembered open/closed state applies.
  const searching = query.length > 0;
  const section = (s: RuleSection): string => `
    <details class="rulesec" data-rule="${esc(s.id)}"
             ${searching || openSections.includes(s.id) ? "open" : ""}>
      <summary>
        ${esc(s.title)}
        ${s.pages ? `<span class="rulepage">${esc(s.pages)}</span>` : ""}
      </summary>
      <div class="rulebody">${searching ? highlight(s.body, query) : s.body}</div>
    </details>`;

  return `
    <div class="scrim" id="help-scrim"></div>
    <div class="settings help" id="help" role="dialog" aria-label="How to play">
      <header>
        <h3>How to Play</h3>
        <button id="help-close" title="Close">✕</button>
      </header>
      ${tabs}
      ${tab === "judge" ? `<section class="judge">${judgeBody}</section>` : `<section>
        <p class="setnote">
          ${RULES_INTRO}
        </p>
        <input id="help-search" class="helpsearch" type="search"
               placeholder="Search the rules — e.g. block, torpor, bleed"
               value="${esc(helpQuery)}" />
        ${
          searching
            ? `<p class="setnote">${matches.length === 0
                ? `Nothing matches <b>${esc(query)}</b>.`
                : `${matches.length} of ${RULE_SECTIONS.length} sections match <b>${esc(query)}</b>.`}</p>`
            : ""
        }
        ${matches.map(section).join("")}
      </section>`}
      <section class="credits">${CREDITS}</section>
    </div>`;
}

/** The report viewer's bar (§8.5), from `ReplayTransport` in replay.ts. */
export interface ReplayBarView {
  /** Decisions applied, and how many the report holds. */
  position: number;
  total: number;
  /** A guest's report: a still picture, with no step buttons. */
  still: boolean;
  /** The next decision in the report, or null at End. */
  next: { seat: string; label: string } | null;
  /** The first command that would not replay, or null. */
  failure: { at: number; reason: string } | null;
  /** What the player wrote, and the platform and time that wrote it. */
  description: string;
  /** The kind of problem, when the report has one. */
  category?: string;
  platformVersion: string;
  createdAt: string;
  /** The seats whose hand can be opened, and the one that is. */
  seats: string[];
  handSeat: string | null;
}

export interface RenderInput {
  state: GameState;
  dp: DecisionPoint | null;
  /** The report viewer (§8.5). Present only on a report's table: the
   *  buttons that act on a game go, and the viewer's bar is drawn. */
  replay?: ReplayBarView | null;
  /** Whose hand the strip shows, when that is not `localSeat` — the
   *  viewer's pick. */
  handSeat?: string | null;
  /** Substring filter for the event log. */
  eventFilter: string;
  canUndo: boolean;
  /** False for a client that may not rewind (a peer, phase 6) — the whole
   *  history control group is hidden rather than shown disabled. */
  canRewind: boolean;
  /** Debug view: show hidden information and tag each log line with the
   *  engine event name behind it. */
  omniscient: boolean;
  /**
   * Another player is seated at this table (docs/meialua-ideas-design.md
   * §2.1). Load is hidden and the debug switch with it; the rewind buttons
   * ask the table. Optional, so the existing fixtures keep their shape;
   * absent reads as not shared.
   */
  shared?: boolean;
  /** The open request to rewind, as this client's banner draws it, or
   *  null. The pure half is `rewindBanner` in rewindask.ts. */
  rewind?: RewindBanner | null;
  /** Dropped seats' banners (§6.1), from `dropBanner` in dropseat.ts. */
  drops?: DropBanner[];
  /** The banner about the link to the host (§6.2), from `connectionBanner`
   *  in connection.ts, or null for none. */
  connection?: ConnectionBanner | null;
  /** A tournament table's time limit (§9.4.4), or null without one. */
  timeLeft?: TimeLeft | null;
  /** The open draw offer (§9.4.5), and whether this client may offer one. */
  draw?: DrawView | null;
  canOfferDraw?: boolean;
  /** The seats this client may concede to (§9.4.9), and whether the
   *  picker is open. */
  concedeTo?: string[];
  concedeOpen?: boolean;
  /** The Nudge button (§5.2), from `nudgeButton` in nudge.ts. */
  nudge?: NudgeButton | null;
  /** The hand card the player has clicked, if any — its legal plays are
   *  shown on the card itself. */
  selectedCard: string | null;
  /** The deciding seat's preferred hand order, as card ids. Cosmetic and
   *  client-side; see orderHand(). */
  handOrder: string[];
  /** Whether the settings dialog is open. */
  settingsOpen: boolean;
  /** Which tab of it is showing; General when absent. */
  settingsTab?: "general" | "look" | "controls";
  /** The look, colors and fonts its Look tab shows; Classic when absent. */
  lookSettings?: LookSettings;
  /** The keyboard shortcuts (the defaults when absent), and the one
   *  waiting for a new key. */
  keybinds?: Record<KeyAction, string>;
  keyCapturing?: KeyAction | null;
  /** Whether the How to Play dialog is open. */
  helpOpen: boolean;
  /** Ids of the rule sections the player has expanded. */
  helpOpenSections: string[];
  /** The How to Play search box contents. View state, like the rest of
   *  the panel: it never reaches the command log. */
  helpQuery: string;
  /** Which tab of How to Play is showing; Rules when absent. */
  helpTab?: HelpTab;
  /** The Judge tab's question (§8.2), and whether Back has somewhere to go. */
  judgeQuery?: string;
  judgeCanGoBack?: boolean;
  /** Seat id → auto-pass when Pass is the only option. */
  autoPass: Record<string, boolean>;
  /** Your own seat's standing auto-pass switches
   *  (docs/meialua-ideas-design.md §4.4); absent with no seat of your own. */
  passSwitches?: PassSwitches;
  /** This client is the authority on a live game, so it may change "Play
   *  cards by hand". Absent reads as no. */
  handPlaySwitch?: boolean;
  /** Seats an AI is playing (phase 5). */
  aiSeats: Record<string, boolean>;
  /** True while an AI's move is being held back so it can be watched. The
   *  decision on the table belongs to that AI, so nothing on screen may
   *  offer to answer it (docs/debug-ui-design.md §10). */
  thinking: boolean;
  /**
   * A seat this client may NOT answer for is being asked — a remote
   * player's seat on the host's screen, or anybody else's seat on a
   * peer's. Null when the decision (if there is one) is ours to make.
   * Suppresses every button, exactly as `thinking` does.
   */
  waitingFor: string | null;
  /** Log lines that are not engine events (a seat changing hands). Drawn
   *  under the event log, which is where players look for them. */
  notices: LogNotice[];
  /**
   * The finished game, when it is over and this client has somewhere to
   * go afterwards — the leaderboard prompt. Null while the game runs, and
   * on a table with no shell behind it (the playtest snapshot).
   */
  finished: FinishedView | null;
  /** The pause after each visible AI move, in ms — the Settings control. */
  aiDelayMs: number;
  /**
   * The pass clock's interval, in ms — the Moderation control. 0 is off.
   *
   * Optional so every existing render fixture keeps its shape; absent
   * reads as off, which is also the default.
   */
  passTimeoutMs?: number;
  /**
   * Milliseconds left before the table passes for the seat being asked,
   * or null/absent when no clock is running.
   *
   * DRAWN, not merely enforced. A feature that cannot be seen is
   * indistinguishable from one that is absent, and a clock nobody can see
   * is worse than that — the pass would arrive as the table answering for
   * you out of nowhere. The number is the authority's (the transport's),
   * never counted up in here.
   */
  passClockMs?: number | null;
  /**
   * The Wait button on that clock is still open (docs/meialua-ideas-design.md
   * §4.7): the transport says so, and only for this client's own decision.
   * Drawn beside the chip in the deciding seat's bar, never in a watcher's.
   */
  passWait?: boolean;
  /** The full list of choices is open (§2a). View state; it shows only when
   *  there are more choices than the bar holds. */
  listOpen?: boolean;
  /** Point size for the rules text under a magnified card. */
  cardTextPx: number;
  /** Seat id → the face on their mat. A bot has none by design. */
  seatFaces: Record<string, SeatFace>;
  /**
   * The seat this client's player holds, when there is exactly one — the
   * hand strip always shows THEIR hand, so a player can read it while
   * somebody else is thinking. Null in hotseat, where the hand must follow
   * whoever is being asked.
   */
  localSeat: string | null;
  /**
   * The answers given so far in the open card's STEPPED play menu.
   *
   * View state, like the selection it hangs off: a card with more plays
   * than fit on screen is asked one question at a time (`playMenu`), and
   * these are the answers so far. Nothing here reaches the engine — the
   * final click submits an option id that existed all along. Optional so
   * the existing render fixtures keep their shape.
   */
  playNarrow?: Record<string, string>;
  /** Whose ash heap is open, if any. View state — the zone is public. */
  ashOpen: string | null;
  /** "<seat>:crypt" or "<seat>:library" while your own deck list is open.
   *  Optional so the existing render tests keep their fixtures. */
  deckOpen?: string | null;
  /** The card in play whose SET-ASIDE cards are open, if any. View state:
   *  looking at them is not a move and never reaches the command log. */
  storeOpen?: string | null;
  /** Whose CONTESTED cards are open, if any. View state, like `ashOpen`. */
  contestedOpen?: string | null;
  /** Whose hand the viewer is looking at, if any. View state. */
  handViewOpen?: string | null;
  /** Whether to offer Leave — false when there is nowhere to go back to. */
  canLeave: boolean;
  /** Whether to show the table chat — false when there is nobody to talk to
   *  and nothing relaying it. */
  canChat: boolean;
  /** Whether to offer moderation — the HOST only. A guest cannot kick or
   *  ban anybody, so the button is not drawn rather than drawn and
   *  refused. */
  canModerate: boolean;
  /** This player's own name colour, `#rrggbb`. */
  chatColor: string;
  /** Whether the chat's gear panel and emoji pad are open. View state. */
  chatSettingsOpen: boolean;
  emojiOpen: boolean;
  /** Which emoji category tab is showing. View state, like the rest of
   *  the panel: it never reaches the command log. */
  emojiCategory: string;
  /** The moderation panel, when it is open: who is here and who is
   *  chat-banned. Null when closed. */
  moderation: ModerationView | null;
  /**
   * The allocation dialog (Kine Resources Contested and its family).
   *
   * Pure view state, like every other panel: the draft is a split the
   * player is assembling and has not chosen, so it never reaches the
   * command log. Optional so the existing render fixtures keep their
   * shape.
   */
  allocOpen?: boolean;
  /** Recipient → points, as the boxes currently read. */
  allocDraft?: Record<string, number>;
  /** Which half-of-the-choice context is selected, when the card asks
   *  one. Null means the first. */
  allocContext?: string | null;
  /** The alert switch, as stored (§5.1). Optional so the existing render
   *  fixtures keep their shape; absent reads as on. */
  alerts?: boolean;
  /** The Sound switch and volume (§11). Absent reads as off and 0.6. */
  sound?: boolean;
  volume?: number;
  /** The misclick guard switch, as stored (§4.3), for the Controls tab. */
  misclickGuard?: boolean;
  /** The guard in force on the decision on screen, worked out by the loop
   *  (`guardNow`), or null. View state: it never reaches the engine. */
  guard?: { remainingMs: number; totalMs: number } | null;
  /** The header's Menu is open. View state, kept by the loop. */
  menuOpen?: boolean;
  /** The mats' card size, and which seats' mats are minimized. */
  cardSize?: CardSize;
  minimizedSeats?: readonly string[];
  /** Who nudged this player about the decision on screen (§5.2), or null.
   *  View state, kept by the loop. */
  nudgedFrom?: string | null;
  /** The key of the window this client minimized (`StageWindow.key`), or
   *  null. View state, kept by the loop: no message, nothing saved. */
  stageWindowMin?: string | null;
  /** The hand play menu's open category and search, or null. View state,
   *  kept by the loop from tool to tool of one card. */
  handMenuView?: HandMenuView | null;
  /** The transfer plan being made (§4.2), or null. View state, kept by
   *  the loop; dropped by `livePlan` once the decision moves on. */
  transferPlan?: TransferPlan | null;
  /** The two event switches, as stored (§3.2), for the General tab.
   *  Optional so the existing render fixtures keep their shape. */
  showEvents?: boolean;
  waitForEvents?: boolean;
  /** Events are playing and this player asked to wait for them (§3.2):
   *  the decision bar says so instead of drawing its buttons. */
  holdDecision?: boolean;
  /** The stacks spread out by a click (§3.4), as their first copies' ids.
   *  View state, kept by the loop until the next decision. */
  spreadStacks?: string[];
  /** The **Motion** switch, as stored (§3.5), for the General tab. */
  motion?: boolean;
  /** Whose area is open full width (§3.9), or null. View state. */
  matOpen?: string | null;
  /** The **Glow** switch, as stored (§3.8). The loop always passes the
   *  stored value, which defaults to on; absent reads as off. */
  glow?: boolean;
  /** The **Tips** switch, as stored (§8.4). Absent reads as off, so the
   *  existing render fixtures draw no tip. */
  tips?: boolean;
  /**
   * The Hint button (§7.3), when this client may show one: the Hints
   * switch is on and the table allows them. Absent or null hides it.
   * `entries` are the hints for the open panel (`hintsFor`), or null
   * while it's closed; `picked` is the option a hint points at, or null.
   * The panel never names the bot's style: nothing labels a deck with
   * its style (owner rule; docs/meialua-ideas-design.md §7.3).
   */
  hint?: { entries: HintEntry[] | null; picked: string | null } | null;
  /** The **Hints** switch, as stored (§7.3), for the Settings box. Apart
   *  from `hint`, which is null when the table doesn't allow hints. */
  hintsSetting?: boolean;
  /**
   * Learn to play (§8.3): the step on screen, or absent/null once the
   * script is over. While it's up, the table is veiled — only the panel's
   * buttons answer — and the option the step sends is outlined, as a
   * hint's is. The phase tip moves into the panel.
   */
  tutorial?: TutorialView | null;
}

/**
 * The Learn to play panel and the veil under it (§8.3). The veil takes
 * every click meant for the table: only `#tut-go` and `#tut-skip` act.
 */
export function tutorialMarkup(view: TutorialView, tip: PhaseTip | null): string {
  const go = view.lost
    ? `<button id="tut-skip" class="primary">Play on your own</button>`
    : `<button id="tut-go" class="primary"${view.button.enabled ? "" : " disabled"}>${esc(view.button.label)}</button>`;
  return `<div class="tutveil" id="tut-veil"></div>
    <div class="tutpanel" id="tut-panel" role="dialog" aria-label="Learn to play">
      <div class="tuthead"><b>Learn to play</b> <span class="dim">Step ${view.step} of ${view.total}</span></div>
      <p class="tuttext">${
        view.lost
          ? "The tutorial lost its place in this game. The game carries on as a normal one."
          : esc(view.text)
      }</p>
      ${tip && !view.lost ? `<p class="tuttip"><span class="tipmark">Tip</span> ${esc(tip.text)}</p>` : ""}
      <div class="tutbuttons">
        ${go}
        ${view.lost || view.step === view.total ? "" : `<button id="tut-skip" class="tutskip">Skip tutorial</button>`}
      </div>
    </div>`;
}

/**
 * The Hint panel (§7.3): the bot's best options for `dp`, best first, each
 * with a bar and where on the screen it is. A row carries `data-hint`,
 * never `data-opt`: clicking one points at the option, it never plays it.
 */
export function hintPanelMarkup(
  dp: DecisionPoint,
  entries: readonly HintEntry[],
  picked: string | null,
  onTable: ReadonlySet<LegalOption>,
): string {
  const allocIds = new Set<string>();
  for (const c of allocationChoices(dp)) for (const id of c.byAlloc.values()) allocIds.add(id);
  const where = (id: string): string => {
    const o = dp.options.find((x) => x.id === id);
    if (!o) return "";
    if (o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard") return "a card in your hand";
    if (onTable.has(o)) return "a card on the table";
    if (allocIds.has(id)) return "Allocate…";
    return "the decision bar";
  };
  const rows = entries
    .map(
      (e) => `<li><button class="hintrow${e.id === picked ? " picked" : ""}" data-hint="${esc(e.id)}"
          title="Show where this is">
        <span class="hintlabel">${esc(e.label)}</span>
        <span class="hintwhere">${esc(where(e.id))}</span>
        <span class="hintbar"><i style="width:${Math.max(2, Math.round(e.bar * 100))}%"></i></span>
      </button></li>`,
    )
    .join("");
  return `<div class="hintpanel" id="hint-panel">
      <div class="hinthead">
        <b>How a bot would play this</b>
        <span class="dim">A bot's opinion, not a way to win.</span>
        <button id="hint-close" class="hintclose" title="Close the hint">×</button>
      </div>
      <ol>${rows}</ol>
    </div>`;
}

/**
 * The top bar's **Latest event** for one scene (§3.2). The loop fills
 * `#playback` with it on each scene, without repainting the table. `skip`:
 * more scenes wait, or a decision is held for them.
 */
export function sceneBannerMarkup(scene: Scene, waiting: number, skip = waiting > 0): string {
  // A turn heading is ruled off with dashes in the log; alone here it isn't.
  const plain = (t: string): string => linkifyCards(t.replace(/^— (.*) —$/, "$1"));
  return `<div class="eyebrow">Latest event${waiting > 0 ? `<span>${waiting} more</span>` : ""}${
      skip ? `<button id="pb-continue" class="pbskip" title="skip to the end (key C)">Skip</button>` : ""
    }</div>
    <div class="pbline ${scene.line.weight}">${plain(scene.line.text)}</div>
    ${
      scene.minor.length > 0
        ? `<div class="pbminor">${scene.minor.map(plain).join(" · ")}</div>`
        : ""
    }`;
}

/**
 * THE REPORT VIEWER'S BAR (§8.5): what the player wrote, where the replay
 * stands, the four step buttons, and whose hand is open. A guest's report
 * is a still picture, so it gets the words and no buttons.
 */
export function replayBarMarkup(v: ReplayBarView): string {
  const made = v.createdAt.slice(0, 16).replace("T", " ");
  const category = v.category ? `<div class="rv-words"><b>Category:</b> ${esc(v.category)}</div>` : "";
  const words = category + (v.description.trim()
    ? `<div class="rv-words"><b>What went wrong:</b> ${esc(v.description.trim())}</div>`
    : `<div class="rv-words dim">The player wrote nothing about the problem.</div>`);
  const version =
    v.platformVersion === PLATFORM_VERSION
      ? ""
      : `<div class="rv-note">Made with platform v${esc(v.platformVersion)}; this is v${esc(PLATFORM_VERSION)}, so the replay may not match the game as it was played.</div>`;
  const failed = v.failure
    ? `<div class="rv-note">The replay stops at decision ${v.total}: decision ${v.failure.at + 1} would not replay (${esc(v.failure.reason)}).</div>`
    : "";
  if (v.still) {
    return `<div class="replaybar" id="replaybar">
      <div class="rv-head"><b>Report</b> <span class="dim">from a guest's seat, ${esc(made)}</span></div>
      ${words}${version}
      <div class="rv-note dim">A guest's report holds only what their seat could see, so it can't be stepped through.</div>
    </div>`;
  }
  const atStart = v.position === 0;
  const atEnd = v.position >= v.total;
  const next = v.next
    ? `<span class="rv-next">Next: <b>${esc(v.next.seat)}</b> — ${esc(v.next.label)}</span>`
    : `<span class="rv-next dim">This is where the report was made.</span>`;
  const hands = v.seats
    .map(
      (s) =>
        `<button class="rv-hand ${s === v.handSeat ? "on" : ""}" data-seat="${esc(s)}" title="show ${esc(s)}'s hand">${esc(s)}</button>`,
    )
    .join("");
  return `<div class="replaybar" id="replaybar">
    <div class="rv-head"><b>Report</b> <span class="dim">${esc(made)}</span></div>
    ${words}${version}${failed}
    <div class="rv-row">
      <button id="rv-start" ${atStart ? "disabled" : ""} title="the deal">⏮ Start</button>
      <button id="rv-back" ${atStart ? "disabled" : ""} title="one decision back">◀ Back</button>
      <span class="rv-count">Decision ${v.position} of ${v.total}</span>
      <button id="rv-fwd" ${atEnd ? "disabled" : ""} title="one decision forward">Forward ▶</button>
      <button id="rv-end" ${atEnd ? "disabled" : ""} title="where the report was made">End ⏭</button>
      ${next}
    </div>
    <div class="rv-row"><span class="dim">Hand shown:</span> ${hands}</div>
  </div>`;
}

export function render(input: RenderInput): string {
  const { state, dp } = input;
  // A card played by hand has no registry entry: its scan and text ride in
  // the state, read before anything below asks for them (hand-play §9).
  rememberHandCards(state.handPlay);

  // While an AI's move is paced — or while the seat being asked belongs to
  // somebody else entirely — the decision on the table is THEIRS, and
  // nothing on screen may offer to answer it, the table included.
  //
  // BUT THE MOVES ARE ALL THAT GOES. The context used to be dropped whole,
  // and the set-aside cards went with it: Shilmulo Tarot prints "you can
  // look at the cards AT ANY TIME", and on a table with bots that was
  // "only on your own decisions", a fraction of the game (owner-reported,
  // 2026-09-22). Looking changes nothing and asks the engine nothing, so
  // it has no business waiting for a turn — only `actions` is emptied.
  const deciding = !(input.thinking || input.waitingFor);
  // THE HINT (§7.3): only over a decision this client may answer, and
  // never while the events banner holds the bar back.
  const hint =
    deciding && dp && dp.options.length > 0 && input.hint && !input.holdDecision ? input.hint : null;
  // LEARN TO PLAY (§8.3): the step's option is outlined the way a hint's
  // is, and while a script runs it is the only thing that is.
  const tut = input.tutorial ?? null;
  const picked = tut ? (deciding ? tut.pointAt : null) : (hint?.picked ?? null);
  const hintCards = new Set<string>();
  if (picked) {
    for (const [card, plays] of playsByCard(dp)) if (plays.some((o) => o.id === picked)) hintCards.add(card);
  }
  const ctx: TableCtx = {
    actions: deciding ? actionsByTableCard(dp, state) : new Map(),
    stores: readableStores(state),
    selected: input.selectedCard,
    state,
    narrow: input.playNarrow ?? {},
    plan: deciding
      ? planButtons(input.transferPlan ?? null, dp, transfersLeft(state))
      : new Map(),
    spread: new Set(input.spreadStacks ?? []),
    // Only over a decision this client may answer (§3.8). ABSENT reads as
    // off, so the existing render fixtures draw no glow.
    glow: deciding && input.glow === true ? glowingMinions(dp, state) : new Set(),
    hinted: picked,
    you: input.localSeat ?? dp?.seat ?? null,
  };
  const onTable = new Set<LegalOption>();
  for (const list of ctx?.actions.values() ?? []) for (const o of list) onTable.add(o);
  // THE WINDOW OVER THE TABLE (§3.10, §3.11): derived from the stack on
  // every paint, so it closes the moment its frame does.
  const win = stageWindowFor(state, ctx.actions);
  const winMin = win !== null && input.stageWindowMin === win.key;
  const openWin = winMin ? null : win;
  // The window covers the card a hint points at, so the outline is on its
  // button in the footer instead.
  if (openWin) ctx.hinted = null;

  // THE DECISION BAR AND WHAT RIDES WITH IT. `#decision` is the open
  // window's footer, or the bar under the hand. Never both, so there is one
  // for the keys, the clock and the handlers.
  //
  // `held` is a state with no decision of this client's to draw: its words,
  // and one line for the middle of the bar.
  const dots = `<span class="tdots"><i></i><i></i><i></i></span>`;
  const held = ((): { status: BarStatus; note: string; clock: string; cls: string } | null => {
    const quiet = (label: string, q: string, why: string, note: string, cls = "thinking", clock = "") => ({
      status: { yours: false, label, q, why },
      note,
      clock,
      cls,
    });
    // A REPORT (§8.5) has no decision on purpose; "Game over" would be
    // wrong about a game that is still going in it.
    if (input.replay) {
      return quiet("Report", "Nobody plays here", "", input.replay.still
        ? "A report from a guest's seat. Nobody plays here."
        : "A report. Step through it with the bar at the top; nobody plays here.", "");
    }
    // THE LINK IS DOWN (§6.2): there is no decision to show, and "Game
    // over" would be wrong about a game that is going on.
    if (input.connection && input.connection.kind !== "connecting") {
      return quiet("Waiting", "The link is down", "", "Not connected to the host. The table is as you last saw it.");
    }
    // WAIT FOR EVENTS (§3.2): this player asked to see the events through
    // before their buttons appear. Still `#decision`, so the keys keep
    // working, Skip included.
    if (deciding && dp && input.holdDecision) {
      return quiet("Waiting", "Your decision is next", "It appears when the events finish.",
        `${esc(dp.seat)}: your decision appears when the events finish. Skip jumps ahead.`);
    }
    // SOMEBODY ELSE IS BEING ASKED, and this client may not answer for
    // them: a remote player (a peer is sent no DecisionPoint for it, and
    // the host must not draw its buttons), or an AI whose move is held back
    // so it can be watched.
    const other = input.waitingFor ?? (input.thinking ? (dp?.seat ?? null) : null);
    if (other) {
      const w = waitFor(state, other, input.localSeat);
      // THE CLOCK BELONGS TO THE DECISION, not to the viewer, so the rest
      // of the table can see how long they are waiting for.
      return quiet("Waiting", w.q, input.tips === true ? w.why : "", dots, "thinking",
        input.waitingFor ? passClockChip(input.passClockMs) : "");
    }
    if (!dp) return quiet("Game over", "Game over", "No decision pending.", "", "over");
    return null;
  })();
  const status: BarStatus =
    held?.status ??
    (() => {
      const ask = askFor(state, dp!);
      // A NUDGE takes the reason's line, whatever Tips says: a person sent it.
      const why = input.nudgedFrom ? nudgedMessage(input.nudgedFrom) : input.tips === true ? ask.why : "";
      return { yours: true, label: "Your decision", q: ask.q, why };
    })();
  const plan = deciding ? planBarMarkup(input.transferPlan ?? null, dp, state) : "";
  // In a window, a table card's option is a button in this bar.
  const hintPanel =
    hint?.entries && dp ? hintPanelMarkup(dp, hint.entries, hint.picked, openWin ? new Set() : onTable) : "";
  const decisionSlot = held
    ? openWin
      ? `<div class="decision ${held.cls}" id="decision">
           <b>${esc(held.status.q)}</b> ${held.note}${held.clock}
         </div>`
      : barMarkup(held.status, {
          middle: `<span class="say">${held.note}</span>`,
          right: held.clock ? `<div class="row">${held.clock}</div>` : "",
        })
    : decisionBar({
        dp: dp!,
        state,
        status,
        onTable,
        actions: ctx.actions,
        you: input.localSeat ?? dp!.seat,
        listOpen: input.listOpen === true,
        passClockMs: input.passClockMs,
        guard: input.guard ?? null,
        row: playRowFor(dp, playsByCard(dp), (id) => handCardName(state, dp?.seat ?? null, id)),
        selectedCard: input.selectedCard,
        hint: hint
          ? { picked, cards: hintCards }
          : tut && picked
            ? { picked, cards: hintCards, button: false }
            : null,
        passWait: input.passWait ?? false,
        win: openWin,
        handView: input.handMenuView ?? null,
        plan,
        hintPanel,
      });
  // While a window is open, the bar under the hand keeps its place and says
  // where the choices are.
  const underWindow = openWin
    ? barMarkup(status, {
        id: false,
        middle: `<span class="say">${
          held
            ? held.note
            : `The choices are in the ${openWin.kind === "combat" ? "combat" : "vote"} window over the table.`
        }</span>`,
      })
    : "";

  // THE LOG IS EVENTS AND NOTICES, IN ORDER. A notice is not an engine
  // event — a seat changing hands changes nothing in the game — but it
  // happened at a point in the game, and appending them after everything
  // left them piled at the foot of the log with newer events above
  // (owner: "stuck at the bottom"). Each carries the event count at the
  // time it was written, which is exactly where it goes back.
  //
  // The window is applied AFTER interleaving, so a notice cannot be
  // dropped by the 400-event trim while the events around it survive.
  const noticeAt = new Map<number, string[]>();
  for (const n of input.notices) {
    noticeAt.set(n.afterEvent, [...(noticeAt.get(n.afterEvent) ?? []), n.text]);
  }
  const rows: LogRow[] = [];
  const noticeRows = (afterEvent: number): void => {
    for (const text of noticeAt.get(afterEvent) ?? []) rows.push({ kind: "note", text });
  };
  // Anything written before the first event still belongs at the top.
  noticeRows(0);
  // THE LINES A REWIND WOULD UNDO are marked while the table is asked: the
  // request names an event count, and this log is as long as the host's,
  // so the same lines are marked on every screen (§2.1).
  const undoFrom = input.rewind ? input.rewind.toEvent : Infinity;
  state.eventLog.forEach((ev, i) => {
    const line = narrate(ev, state);
    if (line) {
      rows.push({
        kind: "event",
        text: line.text,
        weight: line.weight,
        ...(input.omniscient ? { tag: ev.type } : {}),
        ...(i >= undoFrom ? { undoing: true } : {}),
      });
    }
    noticeRows(i + 1);
  });
  // THE COMPACT LOG (§7.2): a run of identical lines is one line, ×N.
  const events = compactLines(rows)
    .map(logRowMarkup)
    .slice(-400)
    .filter((line) =>
      input.eventFilter
        ? line.toLowerCase().includes(input.eventFilter.toLowerCase())
        : true,
    )
    .join("");

  // Layout, top to bottom: a slim header, the table, then YOUR half of the
  // screen — your hand with the action bar directly beneath it, so the
  // cards and the buttons that act on them sit together under your cursor
  // rather than at opposite ends of the window. While a combat or a vote is
  // in the window over the table, the action bar is that window's footer.
  return `
    <div class="top">
      <div class="turnstatus">${turnStatus(state, input.localSeat)}</div>
      ${
        // Nobody plays an Any card table by surprise (hand-play-design §3).
        // Read from the state, because a peer never receives the setup.
        state.handPlay
          ? `<span class="tablekind" title="Cards that aren't built yet are played by hand at this table.">Any card table</span>`
          : ""
      }
      ${
        // Everybody at the table knows while the switch is on, guests too.
        handPlayBuiltOn(state)
          ? `<span class="tablekind handon" title="The host turned on Play cards by hand. Built cards can be played by hand at this table.">✋ By hand on</span>`
          : ""
      }
      ${
        // Political Flux's number, which no card in play shows.
        state.nextOustPool !== undefined
          ? `<span class="tablekind" title="Political Flux: the next predator to be paid for an oust gains ${state.nextOustPool} pool, instead of ${OUST_POOL}.">The next oust pays ${state.nextOustPool} pool</span>`
          : ""
      }
      ${
        // Charming Lobby's, which no card in play shows either.
        state.nextReferendumAutoPasses
          ? `<span class="tablekind" title="Charming Lobby: the next referendum that any vampire calls passes, with no votes cast. A blood hunt doesn't use this up.">The next referendum passes automatically</span>`
          : ""
      }
      ${timeLimitChip(input.timeLeft ?? null)}
      <span class="spacer"></span>
      ${
        // A client without history (a peer, phase 6) cannot rewind a shared
        // game, so these are absent rather than shown disabled.
        input.canRewind
          ? `<div class="controls">
        <button id="undo" ${input.canUndo && !input.rewind ? "" : "disabled"}
          ${input.shared ? `title="asks the other players first"` : ""}>Undo</button>
        <button id="undo-action" ${input.canUndo && !input.rewind ? "" : "disabled"}
          ${input.shared ? `title="asks the other players first"` : ""}>Undo action</button>
      </div>`
          : ""
      }
      ${tableMenuMarkup(input)}
      ${
        input.replay
          ? `<button id="rv-close" class="gear leave" title="Close the report">✕ Close</button>`
          : input.canLeave
            ? `<button id="leave-btn" class="gear leave" title="Leave this game">${POWER_ICON} Leave</button>`
            : ""
      }
    </div>
    ${input.replay ? replayBarMarkup(input.replay) : ""}
    ${connectionBannerMarkup(input.connection ?? null)}
    ${rewindBannerMarkup(input.rewind ?? null)}
    ${dropBannerMarkup(input.drops ?? [])}
    ${drawBannerMarkup(input.draw ?? null)}
    ${tut ? tutorialMarkup(tut, phaseTipFor(state, dp, input.localSeat, deciding)) : ""}
    ${nowBarMarkup(state, dp, input.localSeat, openWin !== null, winMin, input.showEvents === false)}
    <!--
      THE SIDE COLUMN RUNS THE FULL HEIGHT, and the hand and action bar
      sit beside it rather than under it (owner request 2026-09-06:
      "extend the Table Chat down to the bottom, pushing aside the bar for
      player hand and action bar. Keep the top of the table chat where
      it's at"). So the table and the bottom bar are one column, and the
      log and the chat are the other — which also means the chat gets the
      height, not the log: the log keeps its size and the chat grows into
      what used to be nothing.
    -->
    <div class="lower">
      <div class="leftcol">
        <div class="main">
          <div class="table" id="table">
            ${tableColumns(state, input.localSeat)
              .map(
                (column) =>
                  `<div class="pfcol">${column
                    .map((s) =>
                      seatMat(
                        state,
                        s,
                        dp,
                        input.seatFaces[s.id],
                        ctx,
                        input.localSeat,
                        input.nudge ?? null,
                        input.minimizedSeats?.includes(s.id) ?? false,
                      ),
                    )
                    .join("")}</div>`,
              )
              .join("")}
          </div>
          ${openWin ? stageWindowMarkup(openWin, state, decisionSlot) : ""}
        </div>
        <div class="bottom">
          ${handStrip(
            state,
            dp,
            input.selectedCard,
            input.handOrder,
            input.thinking || input.waitingFor !== null,
            input.handSeat ?? input.localSeat,
            input.playNarrow ?? {},
            picked,
          )}
          ${openWin ? underWindow : decisionSlot}
        </div>
      </div>
      <aside class="side">
        ${
          // Debug only. Not rendered at all otherwise: a `hidden` attribute
          // lost to `.panel { display: flex }`, and the frames are not the
          // seat's to see.
          input.omniscient
            ? `<div class="panel">
          <h3>Frame stack <span class="dim">(debug)</span></h3>
          <div class="frames">
            ${state.frames.map((f) => `<div class="frame">${frameLine(f)}</div>`).join("")}
          </div>
        </div>`
            : ""
        }
        <div class="panel log">
          <h3>Game log <input id="evfilter" placeholder="filter…" value="${esc(input.eventFilter)}" /></h3>
          <!-- Events and notices are interleaved above, in order. -->
          <div class="events" id="events">${events}</div>
        </div>
        ${input.canChat ? chatPanel(input.chatColor, input.chatSettingsOpen, input.emojiOpen, input.emojiCategory) : ""}
      </aside>
    </div>
    ${moderationPanel(input)}
    ${settingsPanel(input)}
    ${helpPanel(input)}
    ${ashPanel(state, input.ashOpen)}
    ${matPanel(input)}
    ${deckPanel(state, input.deckOpen ?? null)}
    ${storePanel(state, input.storeOpen ?? null)}
    ${contestedPanel(state, input.contestedOpen ?? null)}
    ${handViewPanel(state, input.handViewOpen ?? null)}
    ${
      // Only ever over a decision this client may actually answer: the
      // same gate the buttons are behind, since the dialog IS a button.
      input.allocOpen && !input.thinking && input.waitingFor === null
        ? allocPanel(allocationChoices(dp), input.allocContext ?? null, input.allocDraft ?? {})
        : ""
    }
    <div id="zoom" class="zoom" hidden style="--cardtext:${input.cardTextPx}px">
      <!-- The card's name, which FADES (owner request): it is what you
           need in the first second of a hover and clutter after that. The
           scan below it says the same thing permanently. -->
      <div class="zoomname"></div>
      <img alt="" /><div class="zoomtext"></div><div class="zoomrulings"></div>
    </div>
    ${gameOverDialog(input)}
    ${concedeDialog(input)}
  `;
}

/**
 * How many mats sit across the table.
 *
 * "3 on top, 3 on the bottom" — the seats wrap into two rows so the table
 * reads like people sitting round one, rather than a single line that runs
 * off the side of the screen. Two rows means half the seats each, capped
 * at three across so a mat never gets too narrow to read.
 */
/**
 * The finished game, as the end-of-game prompt needs it.
 *
 * Built by the table from the state it already has, so a peer and the
 * host draw the same dialog from their own copy of the result rather than
 * one of them being told.
 */
export interface FinishedView {
  /** The seat that won, or null for a draw (the engine's turn cap). */
  winner: string | null;
  /** Every seat, best first, for the final tally. */
  standings: Array<{ seat: string; victoryPoints: number; ousted: boolean }>;
  /** Each seat's numbers from the log (`statsFrom`, §9.1). */
  stats: SeatStats[];
  /** How many turns the game ran (`turnsPlayed`, §9.2). */
  turns: number;
  /** How long it was played, from the table's `PlayClock` (§9.2). */
  playedMs: number;
  /** The seats whose deck this client may copy to My decks (§9.3). */
  copyable: string[];
  /**
   * Under tournament scoring (§9.4.6): whether time ran out or a draw was
   * agreed, and each seat's tournament points at a four- or five-player
   * table (null at any other size). Absent on every other game, whose
   * `winner` is the last seat standing; here it is the game win.
   */
  tournament?: { ending: TournamentEnding; points: Record<string, number> | null; concededTo?: string };
}

/**
 * The Concede to… picker (VEKN 3.5, §9.4.9). It lists only the seats the
 * table could agree to, and picking one is the offerer's confirmation.
 */
export function concedeDialog(
  input: Pick<RenderInput, "concedeTo" | "concedeOpen" | "draw"> & Partial<Pick<RenderInput, "finished">>,
): string {
  const seats = input.concedeTo ?? [];
  if (!input.concedeOpen || seats.length === 0 || input.draw || input.finished) return "";
  return `
    <div class="scrim" id="concede-scrim"></div>
    <div class="modal" role="dialog" aria-label="Concede to">
      <div class="modalcard">
        <h2>Concede to…</h2>
        <p>You and every other player except them concede. They win as if they had ousted you all.</p>
        <div class="row">
          ${seats.map((s) => `<button data-concede="${esc(s)}">${esc(s)}</button>`).join("")}
          <button id="concede-cancel">Cancel</button>
        </div>
      </div>
    </div>`;
}

/**
 * "The game is over — keep it?" (owner request.)
 *
 * ONE DIALOG, BOTH ANSWERS LEAVE. Saving is the only choice on offer: the
 * leaderboard is per device (docs/shell-design.md §6), so this is the one
 * moment the person at this screen decides whether this game counts, and
 * either way there is nothing left to do at a finished table. It is modal
 * because a table nobody can act on that still looks playable is the
 * worse of the two failures.
 */
function gameOverDialog(input: RenderInput): string {
  const f = input.finished;
  if (!f) return "";
  const statOf = new Map(f.stats.map((s) => [s.seat, s]));
  const copyable = new Set(f.copyable);
  const points = f.tournament?.points ?? null;
  // Under tournament scoring the winner is the game win (VEKN 3.7.1), and
  // a game can end with none; otherwise no winner is the engine's cap.
  const ending =
    f.tournament?.ending === "time"
      ? "Time ran out. "
      : f.tournament?.ending === "draw"
        ? "A draw by agreement. "
        : "";
  const heading =
    f.tournament?.ending === "concession"
      ? f.winner && f.winner === f.tournament.concededTo
        ? `${f.winner} wins by concession`
        : f.winner
          ? `A concession to ${f.tournament.concededTo ?? "a player"}. ${f.winner} wins`
          : "A concession. No game win"
      : f.winner
        ? `${ending}${f.winner} wins`
        : f.tournament
          ? `${ending}No game win`
          : "A draw";
  // `data-copy`, not `data-seat`: the table's pointer handlers read every
  // `[data-seat]` as a mat.
  const copyCell = (seat: string): string =>
    copyable.has(seat)
      ? `<td><button class="copydeck" data-copy="${esc(seat)}" title="Save ${esc(seat)}'s deck list to My decks">Copy deck</button></td>`
      : `<td class="dim" title="This deck list wasn't shared">—</td>`;
  const rows = f.standings
    .map((s) => {
      const st = statOf.get(s.seat);
      const out = !st?.left
        ? ""
        : `${st.left === "withdrew" ? "withdrew" : "ousted"}${st.leftOnTurn ? `, turn ${st.leftOnTurn}` : ""}`;
      return `<tr class="${s.seat === f.winner ? "won" : ""}">
        <td>${esc(s.seat)}</td>
        <td>${vpText(s.victoryPoints)} VP</td>
        ${points ? `<td>${points[s.seat] ?? 0}</td>` : ""}
        <td>${st?.poolBled ?? 0}</td>
        <td>${st?.biggestBleed ?? 0}</td>
        <td>${st?.preyOusted ?? 0}</td>
        <td>${st?.blocks ?? 0}</td>
        <td>${st?.votesCast ?? 0}</td>
        <td>${st?.referendumsPassed ?? 0} / ${st?.referendumsCalled ?? 0}</td>
        <td>${st?.diableries ?? 0}</td>
        <td class="dim">${out}</td>
        ${copyCell(s.seat)}
      </tr>`;
    })
    .join("");
  return `
    <div class="scrim" id="over-scrim"></div>
    <div class="modal overmodal" role="dialog" aria-label="The game is over">
      <div class="modalcard">
        <h2>${esc(heading)}</h2>
        <p class="overlength dim">${esc(lengthText(f.turns, f.playedMs))}</p>
        <table class="lbtable overstats">
          <thead><tr>
            <th>Player</th><th>VP</th>
            ${points ? `<th title="Tournament points, by VP at the table (VEKN 3.7.3)">TP</th>` : ""}
            <th title="All the pool this player's successful bleeds burned">Pool bled</th>
            <th title="The most pool one successful bleed burned">Best bleed</th>
            <th title="Prey ousted while this player was their predator (p. 37)">Prey ousted</th>
            <th title="Block attempts that succeeded">Blocks</th>
            <th title="Every vote cast, for or against">Votes</th>
            <th title="Referendums passed / called">Referendums</th>
            <th>Diableries</th>
            <th></th>
            <th title="Save a player's deck list to My decks">Deck</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="row overshare">
          <button id="over-image" title="Download this result as a 1200 × 630 picture, to share">Save image</button>
        </div>
        <p class="note">
          Add this game to your leaderboard? It is kept
          <b>in this browser only</b> — there is no server to share it
          with. Either way, this takes you back to the main menu.
        </p>
        <div class="row">
          <button id="over-save" class="primary">Save to my leaderboard</button>
          <button id="over-discard">Don't save</button>
        </div>
      </div>
    </div>`;
}

export function seatColumns(seats: number): number {
  return Math.max(1, Math.min(3, Math.ceil(seats / 2)));
}

/**
 * The table's chat panel — the lobby's, in the side column.
 *
 * Deliberately the same markup and the same store (src/ui/chat.ts): the
 * conversation is one conversation, and a player who agreed a house rule
 * in the lobby should still be able to read it three turns in.
 */
function chatPanel(
  color: string,
  settingsOpen: boolean,
  emojiOpen: boolean,
  emojiCategory: string,
): string {
  return `
    <div class="panel chatbox tablechat">
      <h3>Table chat
        <button id="chat-gear" class="chatgear" title="Chat settings">⚙</button>
      </h3>
      ${chatSettings(color, settingsOpen)}
      ${chatLinesMarkup()}
      ${chatComposer(emojiOpen, emojiCategory)}
    </div>`;
}

/** The conversation itself. Shared by the table and the lobby, so a name
 *  is drawn in its owner's colour in both. */
export function chatLinesMarkup(): string {
  const lines = chatLines();
  return `
    <div class="chatlines" id="chatlines">
      ${
        lines.length === 0
          ? `<p class="note dim">Nothing said yet.</p>`
          : lines
              .map((l) =>
                l.system
                  ? `<div class="chatline system">${esc(l.text)}</div>`
                  : // The colour was validated as `#rrggbb` on the way into
                    // the store (src/ui/chat.ts), which is why it can go in
                    // a style attribute at all.
                    //
                    // CARD NAMES LINK, as in the log (§6.4): the same
                    // `linkifyCards`, which escapes first and matches after,
                    // so a chat line can name a card but never forge a tag.
                    `<div class="chatline"><b${
                      l.color ? ` style="color:${esc(l.color)}"` : ""
                    }>${esc(l.from)}</b> ${linkifyCards(l.text)}</div>`,
              )
              .join("")
      }
    </div>`;
}

/**
 * A palette of emoji, and the box to type in.
 *
 * A fixed list rather than a picker library: it is one grid of buttons
 * that inserts a character at the caret, which is the whole of what was
 * asked for, and it adds no dependency to a project that has exactly one.
 */
/**
 * The emoji picker, by category (owner request 2026-09-07).
 *
 * WRITTEN OUT RATHER THAN GENERATED FROM UNICODE RANGES. A range is the
 * obvious way to get "all of them" and it is the wrong way: the blocks are
 * not contiguous, they carry unassigned codepoints and modifier bases that
 * render as tofu or as a stray skin tone, and the result is a grid with
 * holes in it that looks broken rather than complete. Every character
 * here is one that draws.
 *
 * The VTES row comes first because it is the one a player at this table
 * actually reaches for; the rest follow the order every other picker uses,
 * so the tabs are where the hand expects them.
 */
export const EMOJI_CATEGORIES: Array<{ id: string; tab: string; name: string; emoji: string[] }> = [
  {
    id: "vtes",
    tab: "🩸",
    name: "Vampire",
    emoji: [
      "🩸", "🧛", "🧛‍♂️", "🧛‍♀️", "🦇", "⚰️", "💀", "☠️", "👻", "🧟", "🧟‍♂️", "🧟‍♀️",
      "🧙", "🧝", "👹", "👺", "😈", "👿", "🕯️", "🔮", "⛧", "🕸️", "🕷️", "🐺",
      "🌙", "🌚", "🌑", "🦉", "🗝️", "⛓️", "🏰", "⚱️", "🪦", "🥀", "🌹", "🍷",
      "⚔️", "🗡️", "🛡️", "🏹", "🔥", "💥", "👑", "🃏", "🎲", "💰", "⏳", "📜",
    ],
  },
  {
    id: "smileys",
    tab: "🙂",
    name: "Smileys",
    emoji: [
      "😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "🙃", "😉", "😊",
      "😇", "🥰", "😍", "🤩", "😘", "😗", "😚", "😙", "🥲", "😋", "😛", "😜",
      "🤪", "😝", "🤑", "🤗", "🤭", "🤫", "🤔", "🤐", "🤨", "😐", "😑", "😶",
      "😏", "😒", "🙄", "😬", "🤥", "😌", "😔", "😪", "🤤", "😴", "😷", "🤒",
      "🤕", "🤢", "🤮", "🤧", "🥵", "🥶", "🥴", "😵", "🤯", "🤠", "🥳", "😎",
      "🤓", "🧐", "😕", "😟", "🙁", "😮", "😯", "😲", "😳", "🥺", "😦", "😧",
      "😨", "😰", "😥", "😢", "😭", "😱", "😖", "😣", "😞", "😓", "😩", "😫",
      "🥱", "😤", "😡", "😠", "🤬", "😈", "💩", "🤡", "👽", "🤖", "🎃", "😺",
    ],
  },
  {
    id: "people",
    tab: "👍",
    name: "People",
    emoji: [
      "👍", "👎", "👌", "🤌", "🤏", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉",
      "👆", "👇", "☝️", "✋", "🤚", "🖐️", "🖖", "👋", "🤝", "👏", "🙌", "👐",
      "🤲", "🙏", "✍️", "💅", "💪", "🦾", "🦵", "🦶", "👂", "👃", "🧠", "🦷",
      "👀", "👁️", "👅", "👄", "💋", "🧑", "👶", "🧒", "👦", "👧", "👨", "👩",
      "🧓", "👴", "👵", "🙅", "🙆", "💁", "🙋", "🧏", "🙇", "🤦", "🤷", "👮",
      "🕵️", "💂", "👷", "🤴", "👸", "👳", "👲", "🧕", "🤵", "👰", "🤰", "🎅",
      "🦸", "🦹", "🧚", "🧜", "🧞", "💃", "🕺", "👯", "🧖", "🧘", "🛌", "👥",
    ],
  },
  {
    id: "nature",
    tab: "🐺",
    name: "Nature",
    emoji: [
      "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁", "🐮",
      "🐷", "🐸", "🐵", "🙈", "🙉", "🙊", "🐔", "🐧", "🐦", "🐤", "🦆", "🦅",
      "🦇", "🐺", "🐗", "🐴", "🦄", "🐝", "🐛", "🦋", "🐌", "🐞", "🐜", "🦂",
      "🕷️", "🐢", "🐍", "🦎", "🦖", "🐙", "🦑", "🦐", "🦀", "🐡", "🐠", "🐟",
      "🐬", "🐳", "🦈", "🐊", "🐅", "🐆", "🦓", "🦍", "🐘", "🦏", "🐪", "🦒",
      "🐃", "🐎", "🐖", "🐑", "🐐", "🦌", "🐕", "🐈", "🐓", "🕊️", "🐇", "🐁",
      "🌵", "🎄", "🌲", "🌳", "🌴", "🌱", "🌿", "☘️", "🍀", "🎍", "🍃", "🍂",
      "🍁", "🌺", "🌻", "🌹", "🥀", "🌷", "🌸", "💐", "🍄", "🌰", "🌍", "🌕",
    ],
  },
  {
    id: "food",
    tab: "🍷",
    name: "Food",
    emoji: [
      "🍏", "🍎", "🍐", "🍊", "🍋", "🍌", "🍉", "🍇", "🍓", "🫐", "🍈", "🍒",
      "🍑", "🥭", "🍍", "🥥", "🥝", "🍅", "🍆", "🥑", "🥦", "🥬", "🥒", "🌶️",
      "🌽", "🥕", "🧄", "🧅", "🥔", "🍠", "🥐", "🥯", "🍞", "🥖", "🧀", "🥚",
      "🍳", "🥞", "🥓", "🍔", "🍟", "🍕", "🌭", "🥪", "🌮", "🌯", "🥗", "🍝",
      "🍜", "🍲", "🍛", "🍣", "🍱", "🥟", "🍤", "🍙", "🍚", "🍥", "🥠", "🍢",
      "🍡", "🍦", "🍰", "🎂", "🧁", "🥧", "🍫", "🍬", "🍭", "🍯", "🍼", "🥛",
      "☕", "🍵", "🍶", "🍾", "🍷", "🍸", "🍹", "🍺", "🍻", "🥂", "🥃", "🧊",
    ],
  },
  {
    id: "activity",
    tab: "🎲",
    name: "Activity",
    emoji: [
      "⚽", "🏀", "🏈", "⚾", "🥎", "🎾", "🏐", "🏉", "🥏", "🎱", "🪀", "🏓",
      "🏸", "🏒", "🏑", "🥍", "🏏", "🥅", "⛳", "🪁", "🏹", "🎣", "🤿", "🥊",
      "🥋", "🎽", "🛹", "🛷", "⛸️", "🥌", "🎿", "⛷️", "🏂", "🏋️", "🤼", "🤸",
      "⛹️", "🤺", "🤾", "🏌️", "🏇", "🧗", "🏊", "🚴", "🚵", "🏆", "🥇", "🥈",
      "🥉", "🏅", "🎖️", "🎫", "🎪", "🎭", "🎨", "🎬", "🎤", "🎧", "🎼", "🎹",
      "🥁", "🎷", "🎺", "🎸", "🎻", "🎲", "♟️", "🎯", "🎳", "🎮", "🕹️", "🎰",
      "🃏", "🀄", "🎴", "🧩", "🪄", "🎁", "🎉", "🎊", "🎈", "✨", "🎇", "🎆",
    ],
  },
  {
    id: "travel",
    tab: "🏰",
    name: "Places",
    emoji: [
      "🚗", "🚕", "🚙", "🚌", "🚎", "🏎️", "🚓", "🚑", "🚒", "🚐", "🚚", "🚛",
      "🚜", "🛵", "🏍️", "🚲", "🛴", "🚨", "🚔", "🚍", "🚝", "🚄", "🚅", "🚈",
      "🚂", "🚆", "🚇", "🚊", "🚉", "✈️", "🛫", "🛬", "🚀", "🛸", "🚁", "⛵",
      "🚤", "🛥️", "🛳️", "⚓", "⛽", "🚧", "🗺️", "🗿", "🗽", "🗼", "🏰", "🏯",
      "🏟️", "🎡", "🎢", "🎠", "⛲", "⛱️", "🏖️", "🏝️", "🏜️", "🌋", "⛰️", "🏔️",
      "🗻", "🏕️", "⛺", "🏠", "🏡", "🏘️", "🏚️", "🏗️", "🏭", "🏢", "🏬", "🏣",
      "🏥", "🏦", "🏨", "🏪", "🏫", "🏩", "💒", "⛪", "🕌", "🕍", "🛕", "⛩️",
      "🌃", "🌆", "🌇", "🌉", "🌌", "🌁", "🌫️", "🌊", "🔥", "❄️", "⭐", "🌟",
    ],
  },
  {
    id: "objects",
    tab: "💡",
    name: "Objects",
    emoji: [
      "⌚", "📱", "💻", "⌨️", "🖥️", "🖨️", "🖱️", "💽", "💾", "💿", "📀", "📷",
      "📸", "📹", "🎥", "📽️", "📺", "📻", "🎙️", "⏱️", "⏲️", "⏰", "🕰️", "⌛",
      "⏳", "📡", "🔋", "🔌", "💡", "🔦", "🕯️", "🪔", "🧯", "🛢️", "💸", "💵",
      "💴", "💶", "💷", "🪙", "💰", "💳", "💎", "⚖️", "🪜", "🧰", "🔧", "🔨",
      "⚒️", "🛠️", "⛏️", "🔩", "⚙️", "🧱", "⛓️", "🧲", "🔫", "💣", "🧨", "🪓",
      "🔪", "🗡️", "⚔️", "🛡️", "🚬", "⚰️", "🪦", "⚱️", "🏺", "🔮", "📿", "🧿",
      "💈", "⚗️", "🔭", "🔬", "🕳️", "💊", "💉", "🩸", "🩹", "🩺", "🚪", "🪞",
      "🪟", "🛏️", "🛋️", "🪑", "🚽", "🧹", "🧺", "🔑", "🗝️", "🗄️", "📋", "📌",
      "📎", "✂️", "🖊️", "✏️", "📝", "📖", "📚", "📕", "📜", "📄", "📰", "🔖",
    ],
  },
  {
    id: "symbols",
    tab: "❤️",
    name: "Symbols",
    emoji: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕",
      "💞", "💓", "💗", "💖", "💘", "💝", "☮️", "✝️", "☪️", "🕉️", "☸️", "✡️",
      "🔯", "🕎", "☯️", "☦️", "⛎", "♈", "♉", "♊", "♋", "♌", "♍", "♎",
      "♏", "♐", "♑", "♒", "♓", "🆔", "⚛️", "🉑", "☢️", "☣️", "📴", "📳",
      "🈶", "🈚", "🈸", "🈺", "🈷️", "✴️", "🆚", "💮", "🉐", "㊙️", "㊗️", "🈴",
      "❗", "❓", "❕", "❔", "‼️", "⁉️", "💯", "🔅", "🔆", "〽️", "⚠️", "🚸",
      "🔱", "⚜️", "🔰", "♻️", "✅", "🈯", "💹", "❇️", "✳️", "❎", "🌐", "💠",
      "Ⓜ️", "🌀", "💤", "🏧", "🚾", "♿", "🅿️", "🈳", "🈂️", "🛂", "🛃", "🛄",
      "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪", "🟤", "🔶", "🔷", "🔺",
    ],
  },
  {
    id: "flags",
    tab: "🏁",
    name: "Flags",
    emoji: [
      "🏁", "🚩", "🎌", "🏴", "🏳️", "🏳️‍🌈", "🏳️‍⚧️", "🏴‍☠️", "🇦🇷", "🇦🇺", "🇦🇹", "🇧🇪",
      "🇧🇷", "🇨🇦", "🇨🇱", "🇨🇳", "🇨🇿", "🇩🇰", "🇪🇬", "🇫🇮", "🇫🇷", "🇩🇪", "🇬🇷", "🇭🇰",
      "🇭🇺", "🇮🇸", "🇮🇳", "🇮🇩", "🇮🇪", "🇮🇱", "🇮🇹", "🇯🇵", "🇰🇷", "🇲🇽", "🇳🇱", "🇳🇿",
      "🇳🇴", "🇵🇭", "🇵🇱", "🇵🇹", "🇷🇴", "🇷🇺", "🇸🇦", "🇷🇸", "🇸🇬", "🇸🇰", "🇿🇦", "🇪🇸",
      "🇸🇪", "🇨🇭", "🇹🇭", "🇹🇷", "🇺🇦", "🇦🇪", "🇬🇧", "🇺🇸", "🇻🇪", "🇻🇳", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    ],
  },
];

/** The tab shown when nobody has picked one. */
export const DEFAULT_EMOJI_CATEGORY = EMOJI_CATEGORIES[0]!.id;

/**
 * Every emoji the picker offers, flattened.
 *
 * Kept because "what can be inserted" is one question and the answer must
 * not depend on which tab happens to be open — the click handler validates
 * against this, not against the visible grid.
 */
export const CHAT_EMOJI: string[] = [
  // DEDUPED, because the categories deliberately overlap: the Vampire tab
  // is a shortcut to the ones a player at this table actually reaches for,
  // and several of those live in Objects or Symbols as well. That is right
  // for the tabs and wrong for a set of "what may be inserted".
  ...new Set(EMOJI_CATEGORIES.flatMap((c) => c.emoji)),
];

/**
 * The pad: one category's grid, with the tabs UNDER it (owner request).
 *
 * Shared by the lobby and the table rather than copied into each. The two
 * had their own inline copies of the old flat list, which is how a picker
 * ends up different in two places nobody compares side by side.
 */
export function emojiPad(active: string): string {
  const cat = EMOJI_CATEGORIES.find((c) => c.id === active) ?? EMOJI_CATEGORIES[0]!;
  return `
    <div class="emojipad" id="emojipad">
      <div class="emojigrid">
        ${cat.emoji
          .map((e) => `<button class="emoji" data-emoji="${esc(e)}" title="${esc(e)}">${e}</button>`)
          .join("")}
      </div>
      <div class="emojitabs" role="tablist">
        ${EMOJI_CATEGORIES.map(
          (c) => `<button class="emojitab ${c.id === cat.id ? "on" : ""}"
                          data-emojicat="${esc(c.id)}" role="tab"
                          aria-selected="${c.id === cat.id}"
                          title="${esc(c.name)}">${c.tab}</button>`,
        ).join("")}
      </div>
    </div>`;
}

function chatComposer(emojiOpen: boolean, emojiCategory: string): string {
  return `
    ${emojiOpen ? emojiPad(emojiCategory) : ""}
    <div class="row">
      <input id="chatinput" maxlength="${MAX_CHAT_TEXT}" placeholder="Say something…" />
      <button id="chatemoji" title="Emoji">🙂</button>
      <button id="chatsend">Send</button>
    </div>`;
}

/**
 * This player's own chat settings, behind the gear.
 *
 * The colour lives on the PROFILE, not in `settings.ts`, because it is
 * something about the person rather than about this screen: it travels
 * with them to a table and everyone sees them in it. That is why the same
 * control appears on the profile page — one value, two ways in.
 */
/**
 * The chat's colour control — OK and Cancel, and NOTHING that repaints
 * while it is open (owner report 2026-09-07: "the color picker on Chrome
 * closes when I click on it").
 *
 * Chrome's colour well is a native popover ANCHORED TO THE INPUT ELEMENT.
 * The screen re-renders whole on every change, so listening for `input`
 * — which fires as the player drags around the colour field — tore that
 * element out from under the popover and Chrome closed it. The value is
 * therefore held in the input until the player commits it, which is what
 * the two buttons are for: nothing here calls back into the app until OK.
 *
 * Shared by the lobby and the table so the control cannot end up
 * different in two places (see `emojiPad`).
 */
export function chatSettings(color: string, open: boolean): string {
  if (!open) return "";
  return `
    <div class="chatsettings">
      <label class="setrow">
        <span>Your name colour</span>
        <input type="color" id="chatcolor" value="${esc(color)}" />
      </label>
      <p class="setnote">
        Saved to your profile, so it follows you to every table — and
        everyone at the table sees you in it.
      </p>
      <div class="row setbuttons">
        <button id="chatcolor-ok" class="primary">OK</button>
        <button id="chatcolor-cancel">Cancel</button>
      </div>
    </div>`;
}

/**
 * The host's moderation panel: who is at the table, and what can be done
 * about them.
 *
 * HOST ONLY, and not merely hidden from everyone else — a guest's client
 * has nothing to kick anybody WITH. The host is the authority for the
 * game already (it validates every intent against the legal-move
 * generator), so it is the authority for the room too; there is no second
 * mechanism here, only a second use of the one that exists.
 *
 * A kick and a chat ban are deliberately different. Kicking removes a
 * PLAYER, and their seat is handed to a bot rather than left empty — a
 * game of VTES cannot skip a Methuselah's turn. Banning silences someone
 * who is still playing, which is the lighter thing to reach for and does
 * not touch the game at all.
 */
export interface ModerationView {
  people: Array<{ seat: string; name: string; remote: boolean; banned: boolean }>;
}

function moderationPanel(input: RenderInput): string {
  const view = input.moderation;
  if (!view) return "";
  // ONE ROW PER SEAT AT THE TABLE (owner request), not one per connected
  // peer. The seat list is the state's — every Methuselah in the game,
  // bot or person — and `moderation.people` only adds what the network
  // knows about them. Listing connections instead left the host and every
  // bot off a panel whose whole subject is who answers for each seat.
  const byId = new Map(view.people.map((p) => [p.seat, p]));
  const row = (id: string): string => {
    const p = byId.get(id);
    const remote = p?.remote ?? false;
    const you = id === input.localSeat;
    // A bot cannot be handed to a bot, and neither can a seat somebody is
    // sitting in: kick them first, which hands the seat over anyway. The
    // box is DISABLED rather than absent so the row still lines up and
    // still says what is true of that seat.
    const aiLocked = remote || you;
    const kind = you ? "you" : remote ? "player" : "bot";
    return `
      <div class="modrow">
        <span class="lname">${esc(p?.name ?? id)}</span>
        <span class="dim kind">${kind}</span>
        <label class="toggle ${aiLocked ? "off" : ""}"
               title="${
                 you
                   ? "your own seat — use Settings if you want to hand it over"
                   : remote
                     ? "somebody is playing this seat; kick them to hand it to a bot"
                     : "hand this seat to the computer"
               }">
          <input type="checkbox" class="ai-seat" data-seat="${esc(id)}"
                 ${input.aiSeats[id] ? "checked" : ""} ${aiLocked ? "disabled" : ""} /> AI
        </label>
        ${
          remote
            ? `<button class="mod-ban" data-seat="${esc(id)}">${
                p?.banned ? "Unban" : "Ban"
              }</button>
               <button class="mod-kick danger" data-seat="${esc(id)}">Kick</button>`
            : `<span class="dim">&mdash;</span>`
        }
      </div>`;
  };

  return `
    <div class="modal" id="mod-panel">
      <div class="modalcard">
        <h2>Moderation</h2>
        <p class="note">
          Everything here is about WHO ANSWERS FOR A SEAT — a person, a
          bot, or a person who is no longer welcome. Kicking a player hands
          their seat to a bot, because a game of VTES cannot skip a
          Methuselah's turn. A chat ban only silences them; they keep
          playing. A bot sees only what its seat may legitimately see and
          plays from the same list of legal moves a human does.
        </p>

        <div class="modrows">${input.state.seats.map((s) => row(s.id)).join("")}</div>

        <label class="setrow">
          <span>AI pace</span>
          <select id="aispeed">
            ${AI_SPEEDS.map(
              (s) =>
                `<option value="${s.ms}" ${s.ms === input.aiDelayMs ? "selected" : ""}>${esc(
                  s.label,
                )}${s.ms > 0 ? ` — ${(s.ms / 1000).toFixed(1)}s` : ""}</option>`,
            ).join("")}
          </select>
        </label>
        <p class="note">
          How long the table holds after each AI move you can see, so there
          is time to read what happened. Passes are never paced. Pacing
          changes no decision: the same game replays identically at any
          speed.
        </p>

        <label class="setrow">
          <span>Pass clock</span>
          <select id="passclock-set">
            ${PASS_TIMEOUTS.map(
              (t) =>
                `<option value="${t.ms}" ${
                  t.ms === (input.passTimeoutMs ?? 0) ? "selected" : ""
                }>${esc(t.label)}</option>`,
            ).join("")}
          </select>
        </label>
        <p class="note">
          How long a player may sit on a decision <b>during somebody
          else's turn</b> before the table passes for them. It applies to
          every person at the table, yourself included, and to no bot. It
          never runs on your own turn, and it can only ever take an answer
          the rules already offer — a pass. A decision you <i>must</i>
          answer (a strike, a discard) has no pass to take and is never
          timed out.
        </p>

        <div class="row"><button id="mod-close" class="primary">Close</button></div>
      </div>
    </div>`;
}
