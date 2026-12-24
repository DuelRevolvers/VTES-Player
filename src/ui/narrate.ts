/**
 * The game log in plain English.
 *
 * `GameEvent` is the engine's internal record — precise, and unreadable to
 * a player ("BleedAmountModified actionId=action-12 delta=1"). This turns
 * each event into a sentence about what happened at the table.
 *
 * Two rules:
 *  - Names, not ids. A minion id means nothing to a human, so every event
 *    is rendered against the state to resolve `V1` to "Nikolaus Vermeulen".
 *  - Never leak. The log is rendered from the same redacted state the table
 *    is, so a card the viewer may not see is described as "a card".
 *
 * Anything without a sentence falls through to a readable last resort
 * rather than being hidden — an unnarrated event is a gap to fill, not a
 * thing to swallow.
 */

import type { BlockSide, GameEvent, GameState, HandZone, MinionId } from "../engine/index.ts";
import { isFaceDown, isOwnCard } from "../engine/index.ts";
import { PLACEHOLDER } from "../engine/wire.ts";

/** How important a line is — the log dims the routine bookkeeping. */
export type LogWeight = "major" | "normal" | "minor";

export interface LogLine {
  text: string;
  weight: LogWeight;
}

/** Resolve a minion id to its name, wherever it is on the table. */
export function minionName(state: GameState, id: MinionId | null | undefined): string {
  if (!id) return "someone";
  for (const seat of state.seats) {
    // `isOwnCard`: a line from before a merge names the card that joined.
    for (const m of seat.minions) if (isOwnCard(m, id)) return isFaceDown(m) ? "a vampire" : m.name;
    for (const u of seat.uncontrolled) {
      if (isOwnCard(u.card, id)) return isFaceDown(u.card) ? "a face-down vampire" : u.card.name;
    }
    for (const m of seat.crypt) if (m.id === id) return "a vampire in the crypt";
  }
  // Burned or otherwise gone: the log still has to name it. The log is
  // narrated against the CURRENT state, so a vampire that came into play
  // and has since burned is in its owner's ash heap — the one fully public
  // zone (p. 16) — and keeps its id there.
  for (const seat of state.seats) {
    for (const c of seat.ashHeap ?? []) if (c.id === id) return c.name;
  }
  for (const ev of state.eventLog) {
    if (ev.type === "AllyEnteredPlay" && ev.minion === id) return ev.name;
    if (ev.type === "VampireTokenEnteredPlay" && ev.minion === id) return ev.name;
  }
  return id;
}

/** "Alice's Nikolaus Vermeulen" — a minion with its controller. */
export function owned(state: GameState, id: MinionId | null | undefined): string {
  if (!id) return "someone";
  for (const seat of state.seats) {
    if (seat.minions.some((m) => m.id === id)) {
      return `${seat.id}'s ${minionName(state, id)}`;
    }
  }
  return minionName(state, id);
}

/** A card name the viewer is allowed to read, or a neutral placeholder. */
function cardName(state: GameState, cardId: string, known?: string): string {
  if (known && !isFaceDown({ name: known })) return known;
  for (const seat of state.seats) {
    for (const c of seat.hand) {
      if (c.id === cardId) return isFaceDown(c) ? "a card" : c.name;
    }
  }
  return known && known.length > 0 ? known : "a card";
}

/** A minion's owned name, or a card in play's name, for an id that may be
 *  either (a hand tool's lock and counter reach both). */
function inPlayName(state: GameState, id: string | undefined): string {
  if (!id) return "a card";
  for (const seat of state.seats) {
    if (seat.minions.some((x) => x.id === id)) return owned(state, id);
    const p =
      seat.permanents.find((x) => x.card.id === id) ??
      seat.minions.flatMap((x) => x.attached).find((x) => x.card.id === id);
    if (p) return isFaceDown(p.card) ? "a card" : p.card.name;
  }
  return "a card";
}

/** A name from an event, or "a card" when the wire masked it. */
const seen = (name: string): string =>
  name === PLACEHOLDER || isFaceDown({ name }) ? "a card" : name;

const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/** Where the prisci block stands after a ballot moved, or nothing when none
 *  did (p. 40). docs/ballots-design.md §2 */
const blockSays = (side: BlockSide | undefined): string =>
  side === undefined
    ? ""
    : side === "abstain"
      ? " The prisci block abstains."
      : ` The prisci block's 3 votes go ${side}.`;

/** " (2 votes and 1 ballot cancelled)", or nothing when none were. */
const castsMoved = (votes: number, ballots: number | undefined, verb: string): string => {
  const parts = [
    ...(votes > 0 ? [plural(votes, "vote")] : []),
    ...(ballots ? [plural(ballots, "ballot")] : []),
  ];
  return parts.length > 0 ? ` (${parts.join(" and ")} ${verb})` : "";
};

/** A hand tool's move, in words: which pile, where to, and the card only
 *  when the line names it (it came from a public ash heap). The move's own
 *  event names it to whoever saw it (docs/hand-play-design.md §9.4 gap 4). */
function handMove(ev: Extract<GameEvent, { type: "HandToolUsed" }>): string {
  const card = ev.name !== undefined ? seen(ev.name) : ev.random ? "a card at random" : "a card";
  const pile = ev.target ?? "someone";
  const from: Record<HandZone, string> = {
    hand: "hand",
    library: "library",
    libraryTop: "library",
    libraryBottom: "library",
    ashHeap: "ash heap",
    removed: "removed cards",
    crypt: "crypt",
    uncontrolled: "uncontrolled region",
  };
  const to: Record<HandZone, string> = {
    hand: "the hand",
    library: "shuffled into the library",
    libraryTop: "the top of the library",
    libraryBottom: "the bottom of the library",
    ashHeap: "the ash heap",
    removed: "out of the game",
    crypt: "the crypt",
    uncontrolled: "the uncontrolled region",
  };
  const where = ev.to === "library" ? to.library : `to ${to[ev.to ?? "ashHeap"]}`;
  return `move ${card} from ${pile}'s ${from[ev.from ?? "hand"]} ${where}`;
}

/**
 * One event as a sentence, or null to omit it — used only for events that
 * are pure internal bookkeeping with no table-visible effect.
 */
export function narrate(ev: GameEvent, state: GameState): LogLine | null {
  const M = (id: MinionId | null | undefined): string => owned(state, id);
  const m = (id: MinionId | null | undefined): string => minionName(state, id);

  switch (ev.type) {
    // -- turn structure ----------------------------------------------------
    case "TurnBegan":
      return { text: `— ${ev.seat}'s turn ${ev.turnNumber} —`, weight: "major" };

    // -- actions -----------------------------------------------------------
    case "ActionAnnounced": {
      const who = M(ev.acting);
      const seats = ev.targetSeats ?? (ev.target ? [ev.target] : []);
      const at = seats.length > 0 ? ` targeting ${seats.join(" and ")}` : "";
      const kind =
        ev.actionKind === "bleed"
          ? `bleeds ${ev.target ?? "their prey"}`
          : ev.actionKind === "hunt"
            ? "hunts"
            : ev.actionKind === "leaveTorpor"
              ? "tries to leave torpor"
              : ev.actionKind === "diablerize"
                ? "attempts diablerie"
                : ev.actionKind === "rescue"
                  ? "attempts a rescue"
                  : ev.actionKind === "equip"
                    ? "equips from another minion"
                    : ev.actionKind === "becomeAnarch"
                    ? "tries to become Anarch"
                    : // NAME THE ACTION. A card-driven action used to read
                    // "takes an action", which is the commonest line in
                    // the game saying the least of any of them; the card
                    // now travels on the event.
                    ev.cardName
                    ? `takes the ${ev.cardName} action${at}${ev.playsCard ? ` with ${ev.playsCard}` : ""}`
                    : `takes an action${at}`;
      return { text: `${who} ${kind}.`, weight: "major" };
    }
    case "ActionResolved":
      return {
        text: ev.success ? "The action succeeds." : "The action fails.",
        weight: "normal",
      };
    case "ActionCanceled":
      return { text: "The action is canceled.", weight: "normal" };
    case "CardPlayed":
      return {
        text: `${ev.minion ? M(ev.minion) : ev.seat} plays ${ev.name}${
          ev.mode === "superior" ? " (superior)" : ""
        }.`,
        weight: "normal",
      };
    case "CardCanceled":
      return { text: `${ev.name} is cancelled.`, weight: "major" };
    case "CardFailed":
      return { text: `${ev.name} fails: the minion playing it left play.`, weight: "major" };
    case "TargetChanged":
      return { text: `The action is redirected from ${ev.from} to ${ev.to}.`, weight: "major" };
    case "MinionBarredThisTurn":
      return {
        text: `${ev.name}: ${M(ev.minion)} can't block or play reaction cards while ${M(ev.acting)} acts this turn.`,
        weight: "major",
      };
    case "SeatCounterChanged":
      // The tool's own line (`HandToolUsed`) says who did it; this is the
      // count the table now sees.
      return {
        text: `${ev.seat} ${ev.delta > 0 ? "gets" : "loses"} ${Math.abs(ev.delta) === 1 ? `a ${ev.name} counter` : `${Math.abs(ev.delta)} ${ev.name} counters`} (${ev.card}).`,
        weight: "minor",
      };

    // -- blocking ----------------------------------------------------------
    case "BlockDeclared":
      return { text: `${M(ev.blocker)} attempts to block.`, weight: "normal" };
    case "BlockSucceeded":
      return { text: `${m(ev.blocker)} blocks!`, weight: "major" };
    case "BlockFailed":
      return { text: `${m(ev.blocker)} fails to block.`, weight: "normal" };
    case "BlockAttemptCancelled":
      // Withdrawing is a choice, not a failure — the log has to say which.
      return { text: `${M(ev.blocker)} withdraws from the block.`, weight: "normal" };
    case "StealthModified":
      return {
        text: `Stealth ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };
    case "InterceptModified":
      return {
        text: `${m(ev.minion)}: intercept ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };
    case "HandToolUsed": {
      // The line the table checks a hand-played card by
      // (docs/hand-play-design.md §2): who applied what, to whom.
      const d = ev.delta ?? 0;
      const n = `${d > 0 ? "+" : ""}${d}`;
      const to = d > 0 ? "to" : "from";
      const what = ((): string => {
        switch (ev.tool) {
          case "pool":
            return `${n} pool ${to} ${ev.target ?? "someone"}`;
          case "blood": {
            // §14.13 (0.13.49): the clause's own words, after combat ends.
            if (ev.afterCombat) return `after combat ends, ${M(ev.target)} burns ${-d} blood or life`;
            if (ev.pile === undefined) return `${n} blood ${to} ${M(ev.target)}`;
            // Face down to all but its owner (p. 14): named only to them.
            const nm = minionName(state, ev.target);
            const named = nm !== ev.target && nm !== "a face-down vampire" && nm !== PLACEHOLDER;
            return `${n} blood ${to} ${named ? nm : `a vampire in ${ev.pile}'s uncontrolled region`}`;
          }
          case "lock":
          case "unlock":
            return `${ev.tool} ${inPlayName(state, ev.target)}`;
          case "counter":
            return `${n} counter ${d > 0 ? "on" : "from"} ${inPlayName(state, ev.target)}`;
          case "draw":
            return `${ev.target ?? "someone"} draws a card`;
          case "stealth":
            return `${n} stealth`;
          case "intercept":
            return `${n} intercept to ${M(ev.target)}`;
          case "bleed":
            return `${n} bleed`;
          case "votes":
            return `${n} ${Math.abs(d) === 1 ? "vote" : "votes"} to ${M(ev.target)}`;
          // §9.4 gap 4 (0.12.36).
          case "endAction":
            return "the action ends";
          case "failAction":
            return "the action fails";
          case "blockFails":
            return `${M(ev.target)}'s block attempt fails`;
          case "unblocked":
            return "the action continues as if unblocked";
          case "cancel":
            return `cancel ${ev.name !== undefined ? seen(ev.name) : "a card"} as it is played`;
          case "takeEdge":
            return "take the Edge";
          case "burnEdge":
            return "burn the Edge";
          case "torpor":
            return `send ${M(ev.target)} to torpor`;
          case "burnMinion":
            return `burn ${ev.name !== undefined ? seen(ev.name) : M(ev.target)}`;
          case "burnCard":
            return `burn ${ev.name !== undefined ? seen(ev.name) : inPlayName(state, ev.target)}`;
          case "life":
            return `-1 life from ${ev.name !== undefined ? seen(ev.name) : inPlayName(state, ev.target)}`;
          case "damage":
            return `1 damage to ${M(ev.target)}`;
          case "skipUnlock":
            return `${M(ev.target)} does not unlock as normal next unlock phase`;
          case "spotBar":
            return `${M(ev.target)} is barred from blocking and reactions this turn`;
          case "move":
            return handMove(ev);
          case "look":
            return `look at ${ev.target ?? "someone"}'s hand`;
          // §13.3 (0.13.43): what was seen is named only in the looker's
          // own choice, never here.
          case "lookLibrary":
            return `look at the top ${d === 1 ? "card" : `${d} cards`} of ${ev.target ?? "someone"}'s library`;
          case "show":
            return `show a card from their hand to the table`;
          // §9.5 step 4 (0.12.37): the combat tools.
          case "strike": {
            const aspect = ev.target ?? "";
            if (aspect.startsWith("kind:")) return `the strike is ${aspect.slice("kind:".length)}`;
            if (aspect === "amount") return `${n} to the strike`;
            return `${d > 0 ? "" : "no longer "}${aspect === "first" ? "first strike" : aspect}`;
          }
          case "maneuver":
            return `an optional maneuver for ${M(ev.target)} this combat`;
          case "press":
            return `an optional press for ${M(ev.target)} this round`;
          case "pressCombat":
            return `an optional press for ${M(ev.target)} this combat`;
          case "additionalStrike":
            return `an additional strike${ev.limited ? " (limited)" : ""} for ${M(ev.target)}`;
          case "strength":
            return `${n} strength to ${M(ev.target)} ${ev.scope === "combat" ? "this combat" : "this round"}`;
          case "prevent":
            return `prevent ${d} damage to ${M(ev.target)}`;
          case "firstStrike":
            return `${M(ev.target)} gets first strike this round`;
          case "range":
            return `the range is ${ev.target ?? "set"}`;
          case "endCombat":
            return "combat ends";
          // §14.3 (0.13.48): queued with the combat-ends strike.
          case "asIfUnblocked":
            return `after combat ends, ${M(ev.target)}'s action continues as if unblocked`;
          // §9.5 step 5: a hand vampire's ability opens its window.
          case "use":
            // §13.2: a counter's clause, in its holder's own unlock phase.
            if (ev.target?.startsWith("seatCounter:")) {
              return `apply the ${ev.target.slice("seatCounter:".length)} counter's clause`;
            }
            return `use ${M(ev.target)}'s ability`;
          case "seatCounter":
            return `${n} ${ev.name ?? ""} counter ${to} ${ev.target ?? "someone"}`;
        }
      })();
      const behalf = ev.onBehalfOf !== undefined ? ` for ${ev.onBehalfOf}` : "";
      return { text: `${ev.seat} applied ${seen(ev.card)} by hand${behalf}: ${what}.`, weight: "normal" };
    }
    case "ActionInterceptModified":
      return {
        text: `All minions: intercept ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };
    case "BlockCostImposed":
      return {
        text: `Blocking this action now costs ${plural(ev.amount, "blood")} (${ev.source}).`,
        weight: "normal",
      };
    case "BleedAmountModified":
      return {
        text: `Bleed ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };

    // -- combat ------------------------------------------------------------
    case "CombatBegan":
      return { text: `Combat: ${m(ev.acting)} vs ${m(ev.opposing)}.`, weight: "major" };
    case "RangeSet":
      return { text: `Range is now ${ev.range}.`, weight: "minor" };
    case "StrikeChosen":
      return { text: `${m(ev.minion)} strikes: ${ev.strike}.`, weight: "normal" };
    case "DamageInflicted":
      return {
        text: `${m(ev.minion)} takes ${plural(ev.amount, "damage", "damage")}${
          ev.aggravated ? " (aggravated)" : ""
        }.`,
        weight: "normal",
      };
    case "DamagePrevented":
      return { text: `${m(ev.minion)} prevents ${plural(ev.amount, "damage", "damage")}.`, weight: "normal" };
    case "DamageMended":
      return { text: `${m(ev.minion)} mends ${plural(ev.amount, "damage", "damage")}.`, weight: "minor" };
    case "CapacityReduced":
      return { text: `${m(ev.minion)} loses ${ev.amount} capacity.`, weight: "normal" };
    case "DamageImmune":
      return {
        text: `${m(ev.minion)} is immune to ${plural(ev.amount, "damage", "damage")}${ev.source ? ` from ${m(ev.source)}` : ""}.`,
        weight: "normal",
      };
    case "WentToTorpor":
      return { text: `${M(ev.minion)} goes to torpor.`, weight: "major" };
    case "TorporPending":
      return { text: `${M(ev.minion)} is going to torpor.`, weight: "normal" };
    case "TorporPrevented":
      return { text: `${M(ev.minion)} is kept out of torpor.`, weight: "major" };
    case "BurnPending":
      return { text: `${M(ev.minion)} is about to be burned.`, weight: "normal" };
    case "BurnReplaced":
      return { text: `${M(ev.minion)} is saved from being burned.`, weight: "major" };
    case "CombatEnded":
      return { text: `Combat ends after ${plural(ev.rounds, "round")}.`, weight: "normal" };
    case "PressUsed":
      return {
        text: ev.toContinue ? `${ev.seat} presses to continue combat.` : `${ev.seat} cancels the press.`,
        weight: "normal",
      };
    case "StrengthSet":
      return { text: `${m(ev.minion)}: strength set to ${ev.value}.`, weight: "minor" };

    // -- counters ----------------------------------------------------------
    case "BloodGained":
      return { text: `${M(ev.minion)} gains ${plural(ev.amount, "blood")}.`, weight: "normal" };
    case "BloodBurned":
      return { text: `${M(ev.minion)} burns ${plural(ev.amount, "blood")}.`, weight: "normal" };
    case "PoolGained":
      return { text: `${ev.seat} gains ${plural(ev.amount, "pool")}.`, weight: "normal" };
    case "PoolBurned":
      return { text: `${ev.seat} burns ${plural(ev.amount, "pool")}.`, weight: "major" };
    case "EdgeTaken":
      return { text: `${ev.seat} takes the Edge.`, weight: "normal" };
    case "SecretPicked":
      return { text: `${ev.seat} chooses secretly.`, weight: "minor" };
    case "SecretRevealed": {
      const picks = Object.entries(ev.picks).map(([s, p]) => `${s} ${p}`).join(", ");
      return { text: `Revealed: ${picks}.`, weight: "major" };
    }
    case "SeatsSwitched":
      return { text: `${ev.a} and ${ev.b} switch places.`, weight: "major" };

    // -- minions in and out ------------------------------------------------
    case "MinionLocked":
      return { text: `${m(ev.minion)} locks.`, weight: "minor" };
    case "MinionUnlocked":
      return { text: `${m(ev.minion)} unlocks.`, weight: "minor" };
    // Nocturn at superior, and Political Struggle's payoff.
    case "ActionRepeatGranted":
      return {
        text: `${M(ev.minion)} can perform ${ev.cardName} again this turn, for ${ev.blood} more blood.`,
        weight: "minor",
      };
    case "VotesGained":
      return { text: `${M(ev.minion)} gains ${plural(ev.amount, "vote")} from ${ev.source}.`, weight: "major" };
    case "MinionWoke":
      return { text: `${m(ev.minion)} wakes.`, weight: "minor" };
    case "MinionBurned":
      return { text: `${M(ev.minion)} is burned.`, weight: "major" };
    case "MinionMovedFromAshHeap":
      return {
        text:
          ev.region === "uncontrolled"
            ? `${ev.seat} moves ${ev.name} from ${ev.heapSeat}'s ash heap to their uncontrolled region.`
            : `${ev.seat} moves ${ev.name} from ${ev.heapSeat}'s ash heap to their ready region with ${plural(ev.blood, "blood")}${ev.locked ? ", locked" : ""}.`,
        weight: "major",
      };
    case "VampireEnteredPlay":
      return {
        text: `${ev.seat} brings ${minionName(state, ev.minion)} into play with ${plural(ev.blood, "blood")}.`,
        weight: "major",
      };
    case "VampireMerged":
      return {
        text: `${ev.seat} merges ${ev.base} and ${ev.advanced} into one vampire.`,
        weight: "major",
      };
    case "AllyEnteredPlay":
      return { text: `${ev.seat} brings ${ev.name} into play.`, weight: "major" };
    case "VampireTokenEnteredPlay": {
      // "a capacity-1 anarch Brujah vampire" / "a capacity-1 vampire".
      const kind = [ev.sect, ev.clan, "vampire"].filter(Boolean).join(" ");
      return {
        text: `${ev.seat} creates ${ev.name}, a capacity-${ev.capacity} ${kind} with no blood.`,
        weight: "major",
      };
    }
    case "CardLeftZone":
      return {
        text: `${ev.seat} takes ${ev.name} from their ${
          ev.zone === "ashHeap" ? "ash heap" : ev.zone
        }.`,
        weight: "minor",
      };
    case "ControlChanged":
      return {
        text: `${ev.target === "minion" ? m(ev.id) : "A card"} now answers to ${ev.to}.`,
        weight: "major",
      };

    // -- cards in play -----------------------------------------------------
    case "PermanentEnteredPlay":
      return {
        text: `${ev.seat} puts ${ev.name} into play${
          // A minion's own card text rides in as a SELF-attached entry
          // (an ally, a token vampire), and `attachedTo` is then the card
          // itself — "puts War Ghoul into play on War Ghoul". Say it once.
          ev.attachedTo && ev.attachedTo !== ev.cardId ? ` on ${m(ev.attachedTo)}` : ""
        }.`,
        weight: "normal",
      };
    case "PermanentBurned":
      return { text: `${ev.name} is burned.`, weight: "normal" };

    // -- contests (p. 17-18) -----------------------------------------------
    case "ContestLapsed":
      return { text: `${ev.seat}'s ${ev.name} is burned: its contest is over.`, weight: "normal" };
    case "ContestSeized":
      return {
        text: `${ev.from} yields ${ev.name}, and ${ev.seat} takes control of it, face up.`,
        weight: "major",
      };
    case "ContestBegan":
      if (ev.contests) {
        return { text: `${ev.seat} contests ${ev.contests.name} with ${ev.name}.`, weight: "major" };
      }
      return {
        text: `${ev.name} is contested: ${ev.seat}'s copy goes face down, out of play.`,
        weight: "major",
      };
    case "ContestPaid":
      return {
        text: `${ev.seat} pays 1 pool to keep contesting ${ev.name}.`,
        weight: "normal",
      };
    case "ContestYielded":
      return { text: `${ev.seat} yields ${ev.name}; it is burned.`, weight: "major" };
    case "ContestWon":
      return {
        text: `${ev.seat} wins the contest for ${ev.name}; it returns, unlocked.`,
        weight: "major",
      };
    case "MinionSectChanged":
      return {
        text: `${m(ev.minion)} becomes ${ev.sect[0]!.toUpperCase()}${ev.sect.slice(1)}.`,
        weight: "major",
      };
    case "TitleContested":
      return {
        text: `${m(ev.minion)}'s claim to ${ev.title}${
          ev.city ? ` of ${ev.city}` : ""
        } is contested — no title until it is settled.`,
        weight: "major",
      };
    case "TitleYielded":
      return {
        text: `${m(ev.minion)} yields the title of ${ev.title}, for good.`,
        weight: "major",
      };
    case "PermanentLocked":
      return { text: `${cardName(state, ev.cardId)} is locked.`, weight: "minor" };
    case "CardBurned":
      return { text: `${ev.name} goes to the ash heap.`, weight: "minor" };

    // -- hidden zones (never name a card the viewer cannot see) ------------
    case "CardDrawn":
      return { text: `${ev.seat} draws ${cardName(state, ev.cardId)}.`, weight: "minor" };
    case "CardDiscarded":
      return { text: `${ev.seat} discards ${cardName(state, ev.cardId)}.`, weight: "minor" };
    case "CryptCardDrawn":
      return { text: `${ev.seat} draws a vampire from their crypt.`, weight: "minor" };
    case "CryptCardSearched":
      // Public by the card's own word: "show it to all players".
      return {
        text: `${ev.seat} finds ${ev.name} in their crypt and moves them to the uncontrolled region.`,
        weight: "minor",
      };
    case "CryptShuffled":
      return { text: `${ev.seat} shuffles their crypt.`, weight: "minor" };
    case "LibraryShuffled":
      return { text: `${ev.seat} shuffles their library.`, weight: "minor" };
    case "CardStored":
      // A face-DOWN store must not name the card: the log is rendered
      // against the same redacted state the table sees, and `cardName`
      // resolves a hidden card to a placeholder, but the event itself
      // carries the real name, so it is only used when it is public.
      return {
        text: ev.faceUp
          ? `${ev.seat} puts ${ev.name} on ${cardName(state, ev.holder)}, out of play.`
          : `${ev.seat} puts a card face down on ${cardName(state, ev.holder)}.`,
        weight: "minor",
      };
    case "StoredCardDrawn":
      return {
        text: `${ev.seat} draws from ${cardName(state, ev.holder)} instead of their library.`,
        weight: "minor",
      };

    // -- cards moving somewhere face down ----------------------------------
    // A peer is sent these MASKED (docs/stand-in-ids-design.md §3.4): the
    // card's ID is a placeholder and, where nobody was shown it, so is its
    // name. `seen` reads either; none of these lines needs the ID.
    case "CardBuried":
      return {
        text: `${ev.seat} puts ${seen(ev.name)} from their hand on the bottom of their library.`,
        weight: "minor",
      };
    case "LibraryCardMoved":
      return { text: `${ev.seat} rearranges their library.`, weight: "minor" };
    case "CardToLibraryBottom":
    case "AshHeapCardToLibrary":
      return {
        text: `${ev.seat} puts ${seen(ev.name)} from their ash heap into their library.`,
        weight: "minor",
      };
    case "StoredCardToLibrary":
      return {
        text: `${ev.seat} puts ${seen(ev.name)} from ${cardName(state, ev.holder)} into their library.`,
        weight: "minor",
      };
    case "PermanentShuffledIntoLibrary":
      return {
        text: `${ev.seat} shuffles ${seen(ev.name)} into their library.`,
        weight: "minor",
      };
    case "CardTakenFromAshHeap":
      return { text: `${ev.seat} takes a card from their ash heap into their hand.`, weight: "minor" };
    case "CardSearchedToHand":
      return {
        text: `${ev.seat} searches their library and takes ${seen(ev.name)} into their hand.`,
        weight: "minor",
      };
    case "CardReturnedToHand":
      return { text: `${seen(ev.name)} returns to ${ev.seat}'s hand.`, weight: "minor" };
    case "CryptCardBuried":
      return {
        text: `${ev.seat} puts a vampire from their uncontrolled region on the bottom of their crypt.`,
        weight: "minor",
      };
    case "UncontrolledBuried":
      return {
        text: `A card from ${ev.seat}'s uncontrolled region goes to the bottom of their crypt.`,
        weight: "normal",
      };
    case "UncontrolledRemovedFromGame":
      return {
        text: `${ev.seat} removes a vampire in their uncontrolled region from the game.`,
        weight: "minor",
      };
    case "MovedToUncontrolled":
      return { text: `A vampire returns to ${ev.seat}'s uncontrolled region.`, weight: "normal" };
    case "UncontrolledChosen":
      return { text: `${cardName(state, ev.cardId)} chooses a vampire in an uncontrolled region.`, weight: "minor" };
    case "UncontrolledBloodAdded":
    case "PoolMovedToUncontrolled":
      return {
        text: `${ev.seat} moves blood onto a vampire in their uncontrolled region.`,
        weight: "minor",
      };
    case "UncontrolledBloodBurned":
      return {
        text: `${ev.amount} blood is burned from a vampire in ${ev.seat}'s uncontrolled region.`,
        weight: "minor",
      };
    case "CounterMovedToPool":
      return {
        text: `${ev.seat} moves blood from a vampire in their uncontrolled region to their pool.`,
        weight: "minor",
      };

    // -- politics ----------------------------------------------------------
    case "ReferendumCalled":
      return { text: `${ev.seat} calls a referendum with ${ev.cardName}.`, weight: "major" };
    case "VoteCast":
      return {
        text:
          `${ev.seat} casts ${plural(ev.count, ev.ballot ? "ballot" : "vote")} ` +
          `${ev.inFavor ? "for" : "against"}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "VampireAbstained":
      return {
        text: `${M(ev.minion)} abstains${castsMoved(ev.votesCancelled, ev.ballotsCancelled, "cancelled")}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "VotesChanged":
      return {
        text:
          `${M(ev.minion)}'s ${ev.ballotsChanged ? "votes and ballots" : "votes"} now go ${ev.inFavor ? "for" : "against"}` +
          `${castsMoved(ev.votesChanged, ev.ballotsChanged, "changed")}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "ReferendumResolved":
      return {
        text: `The referendum ${ev.passed ? "PASSES" : "fails"} (${ev.votesFor} for, ${ev.votesAgainst} against).`,
        weight: "major",
      };

    // -- endgame -----------------------------------------------------------
    case "Ousted":
      return { text: `${ev.seat} is ousted!`, weight: "major" };
    case "WithdrawalAnnounced":
      return {
        text: `${ev.seat} announces a withdrawal from the game — it succeeds at their next unlock phase if they lose no blood or pool and fight nothing.`,
        weight: "major",
      };
    case "WithdrawalFailed":
      return { text: `${ev.seat}'s withdrawal fails: ${ev.why}.`, weight: "major" };
    case "Withdrew":
      return {
        text: `${ev.seat} withdraws from the game for ${ev.half ? "½ victory point" : "1 victory point"}. Their predator gets nothing.`,
        weight: "major",
      };
    case "TimeCalled":
      return {
        text:
          ev.phase === "minion"
            ? "Time is called. The game ends when the current minion action does."
            : `Time is called. The game ends at the end of the ${ev.phase} phase.`,
        weight: "major",
      };
    case "DrawAgreed":
      return { text: "Every Methuselah still in agrees to a draw.", weight: "major" };
    case "ConcessionAgreed": {
      // "Bea, Carl and Dee concede to Ann." (VEKN 3.5)
      const who =
        ev.conceded.length < 2
          ? ev.conceded.join("")
          : `${ev.conceded.slice(0, -1).join(", ")} and ${ev.conceded[ev.conceded.length - 1]}`;
      return { text: `${who} ${ev.conceded.length === 1 ? "concedes" : "concede"} to ${ev.winner}.`, weight: "major" };
    }
    case "CardsRevealed":
      // WHAT was seen is deliberately not named: the log is read by
      // whoever is at the screen, and the look is the actor's alone.
      return {
        text: `${ev.to} looks at ${ev.cards.length} card${ev.cards.length === 1 ? "" : "s"}.`,
        weight: "normal",
      };
    case "VictoryPointGained":
      return {
        text: ev.half ? `${ev.seat} gains ½ victory point.` : `${ev.seat} gains a victory point.`,
        weight: "major",
      };
    case "PoolDebtChanged":
      return {
        text:
          ev.debt > 0
            ? `${ev.seat} owes ${ev.debt} pool to the blood bank.`
            : `${ev.seat} has repaid their debt.`,
        weight: "normal",
      };

    default: {
      // Readable last resort: the event name spaced out, plus its scalar
      // fields. A gap to fill, not a thing to hide.
      const { type, ...rest } = ev as GameEvent & Record<string, unknown>;
      const words = type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      const detail = Object.entries(rest)
        .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
        .map(([, v]) => String(v))
        .join(" ");
      return { text: `${words}${detail ? ` (${detail})` : ""}.`, weight: "minor" };
    }
  }
}
