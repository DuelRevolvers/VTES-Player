/**
 * Derived values — never stored, always recomputed (design §7, §9.5).
 * Stealth, bleed, intercept, block eligibility, and sequencing order are
 * pure functions of the event log and current frame data, so effects like
 * Deflection's target change compose with zero bookkeeping.
 */

import type {
  VampireTitle,
  AshRevive,
  BlockSide,
  CastRecord,
  CardInstance,
  CardInstanceId,
  CardPlayFrame,
  ActionFrame,
  ActionId,
  ActionKind,
  CombatFrame,
  ConditionalStatic,
  DisciplineLevel,
  GameEvent,
  GameState,
  MergedLevel,
  MinionId,
  MinionState,
  PendingDamage,
  PermanentAura,
  PermanentInPlay,
  PermanentStatics,
  PlayCostCardType,
  PlayCostMod,
  ReferendumFrame,
  RushTargetFilter,
  CardRequirement,
  SeatId,
  SeatState,
  Sect,
} from "./state.ts";
import type { HandlerRegistry } from "./handlers.ts";
import type { LegalOption } from "./options.ts";
// No `getMinion` here on purpose: a derived read must be TOTAL. Everything
// in this module is asked about a minion that may have left play mid-action
// or mid-combat, and a throw from here surfaces as a game that cannot be
// answered rather than as an error anyone can act on.
import {
  PRISCI_BLOCK_VOTES,
  TITLE_BALLOTS,
  TITLE_VOTES,
  canAct,
  findMinion,
  getSeat,
  isReady,
  mustHunt,
} from "./state.ts";
import { isRedList } from "./redlist.ts";
import { effectiveTitle, titleFitsSect } from "./titles.ts";

export { effectiveTitle, titleFitsSect };
export { isRedList, RED_LIST_TAG } from "./redlist.ts";

/**
 * What the basic Become Anarch action would cost `m`, or null if `m` can't
 * take it: "Who can become Anarch: any ready untitled non-Anarch vampire.
 * Cost: 2 blood, or 1 blood if the controller controls at least 1 other
 * ready Anarch" (p. 24). Whether `m` is free to act, and whether it holds
 * the blood, is the caller's question. docs/anarchs-design.md §8.2
 */
export function becomeAnarchCost(state: GameState, m: MinionState): number | null {
  if (m.kind !== "vampire" || !isReady(m) || m.sect === "anarch" || effectiveTitle(m) !== null) return null;
  return controlsOtherReady(state, m, "anarch") ? 1 : 2;
}

/** Does `m`'s controller control another ready minion of `sect`? */
export function controlsOtherReady(state: GameState, m: MinionState, sect: Sect): boolean {
  const seat = state.seats.find((s) => s.id === m.controller);
  return seat?.minions.some((x) => x.id !== m.id && x.sect === sect && isReady(x)) ?? false;
}

/**
 * A vampire's capacity, including cards that raise it (the Discipline
 * master cards: "+1 level of Celerity and +1 capacity").
 *
 * Capacity is three things at once (p. 11): the blood maximum, the pool a
 * Methuselah must invest to gain control, and the older/younger comparison.
 * Every one of those must read THIS, not the printed `capacity` field —
 * which stays as the printed value, like `MinionState.strength` does.
 */
export function capacityOf(m: MinionState): number {
  let capacity = m.capacity;
  for (const p of m.attached) {
    capacity += p.statics.capacityBonus ?? 0;
    // "If the prince is Tremere, his or her capacity increases by 1" (the
    // Praxis Seizure riders) — conditional on the BEARER, so it is read here
    // where the bearer is in hand, never folded at entry. A contested title
    // card leaves `attached` entirely (p. 17), so a contest switches this off
    // with no code of its own. "The PRINCE" is read too: a title that is
    // lost or dormant takes the capacity with it (p. 39, [TOM 19960210]).
    // docs/title-riders-design.md §2
    const ifClan = p.statics.capacityBonusIfClan;
    if (
      ifClan !== undefined &&
      m.clan === ifClan.clan &&
      (ifClan.whileTitle === undefined || effectiveTitle(m) === ifClan.whileTitle)
    ) {
      capacity += ifClan.amount;
    }
  }
  // "…that vampire gets -1 capacity" (Violet Tremain): "a vampire's capacity
  // can never be reduced below one" [RTR 19990712].
  // docs/tzimisce-design.md §8.6
  if (m.capacityLoss) capacity = Math.max(1, capacity - m.capacityLoss);
  return capacity;
}

/**
 * What a named counter does to the minion that holds it, whoever put it
 * there and whether or not that card is still in play. "An ally with ANY
 * graft counters gets -1 stealth" (Dr. Morrow): one counter or several,
 * the same -1 [LSJ 20070306]. docs/tzimisce-design.md §8.6
 */
const COUNTER_STEALTH: Record<string, { stealth: number; kind: MinionState["kind"] }> = {
  graft: { stealth: -1, kind: "ally" },
};

function counterStealth(m: MinionState): number {
  let total = 0;
  for (const [name, n] of Object.entries(m.counters ?? {})) {
    const rule = COUNTER_STEALTH[name];
    if (rule && n > 0 && m.kind === rule.kind) total += rule.stealth;
  }
  return total;
}

/**
 * Is `m` Black Hand? A trait, not a title [LSJ 20070322], carried as a
 * `blackHand` tag on an attached entry: the vampire's own crypt entry
 * (Mosfair), or a card that makes them Black Hand (Trophy: Chosen). ONE
 * question, asked by Dominion's placement, `notBlackHand` and Shakar's rush
 * target (docs/hand-play-design.md §14.14).
 */
export function isBlackHand(m: MinionState): boolean {
  return m.attached.some((p) => p.tags.includes("blackHand") && !p.silenced);
}

/** Is this bearer one that the card in play works for (`onlyForBearer`)? */
export function bearerFits(
  m: Pick<MinionState, "clan" | "sect">,
  only: NonNullable<PermanentStatics["onlyForBearer"]>,
): boolean {
  return (only.clan === undefined || m.clan === only.clan) && (only.sect === undefined || m.sect === only.sect);
}

type TitleSeeks = NonNullable<PermanentStatics["titleSeeks"]>;

/** Is `m` "a ready Laibon X" (the kholo cards), whatever title they have? */
export function mayBearSought(m: MinionState, seeks: TitleSeeks): boolean {
  return m.kind === "vampire" && isReady(m) && bearerFits(m, seeks);
}

/**
 * "The oldest ready untitled Laibon X" (the kholo cards), whoever controls
 * them: every one of the greatest capacity, or none. `without` leaves out the
 * bearer, and the vampires who are leaving play.
 *
 * The one question for the play ("not usable if there are any older"), the
 * move, and the choice on a tie. A contested title (p. 18) and a dormant one
 * [ANK 20190211] count as no title. Older is of greater capacity, as
 * `capacityOf` derives it. docs/laibon-design.md §2, K7
 */
export function oldestForTitle(
  state: GameState,
  seeks: TitleSeeks,
  without: ReadonlySet<MinionId> = new Set(),
): MinionState[] {
  const fit = state.seats
    .filter((s) => !s.ousted)
    .flatMap((s) => s.minions)
    .filter((m) => !without.has(m.id) && mayBearSought(m, seeks) && effectiveTitle(m) === null);
  const age = Math.max(...fit.map(capacityOf));
  return fit.filter((m) => capacityOf(m) === age);
}

/**
 * Does `m` satisfy every term a rush card prints about its target?
 *
 * Asked twice — when the option is enumerated and again when the action
 * resolves unblocked — because blood, lock state and capacity all move in
 * between. A target that no longer qualifies makes the action fizzle: the
 * cost is paid and it counts as successful, but no combat occurs
 * [Ambush ruling] [LSJ 20070411]. One function, so the two readings
 * cannot drift. Readiness and untargetability are the caller's: they are
 * rules about any rush, not terms on the card. docs/hand-rush-design.md §4.1
 */
export function rushTargetOk(
  state: GameState,
  actor: MinionState,
  m: MinionState,
  f: RushTargetFilter,
): boolean {
  if (f.targets === "vampire" && m.kind !== "vampire") return false;
  if (f.targets === "ally" && m.kind !== "ally") return false;
  if (f.lockedOnly && !m.locked) return false;
  if (f.othersOnly && m.controller === actor.controller) return false;
  if (f.controlledBy === "prey" && m.controller !== preyOf(state, actor.controller)) return false;
  if (f.preyOfSeat !== undefined && m.controller !== preyOf(state, f.preyOfSeat)) return false;
  if (
    f.controlledBy === "predatorOrPrey" &&
    m.controller !== preyOf(state, actor.controller) &&
    m.controller !== predatorOf(state, actor.controller)
  ) {
    return false;
  }
  if (f.sect !== undefined && m.sect !== f.sect) return false;
  // "…a Lasombra OR Tzimisce" (Salinger): the union. An ally has no clan.
  if (f.clans !== undefined && (m.clan === null || !f.clans.includes(m.clan))) return false;
  if (f.notClan !== undefined && m.clan === f.notClan) return false;
  if (f.notSect !== undefined && m.sect === f.notSect) return false;
  // "…any younger NON-BLACK HAND vampire" (Shakar, by hand, §14.14).
  if (f.notBlackHand && isBlackHand(m)) return false;
  if (f.redList && !isRedList(m)) return false;
  // "He cannot … take actions to enter combat with them" (Reginald Moore,
  // hand play §12.10.4): a bar on the ACTOR, the mirror of Tyler McGill's
  // `cannotBlockClans`. An ally has no clan.
  if (m.clan !== null && actor.attached.some((p) => p.statics.cannotRushClans?.includes(m.clan!))) return false;
  // "…a vampire of capacity below 4" (Amelia): the bound is on vampires;
  // whether an ally may be the target at all is `targets`' question.
  if (
    f.vampireMaxCapacity !== undefined &&
    m.kind === "vampire" &&
    capacityOf(m) > f.vampireMaxCapacity
  ) {
    return false;
  }
  // "Older" is a higher capacity (p. 5) — the derived one.
  if (f.olderOnly && capacityOf(m) <= capacityOf(actor)) return false;
  if (f.youngerOnly && capacityOf(m) >= capacityOf(actor)) return false;
  // "…cannot be the target of cards requiring Malkavian" (Martinelli's
  // Ring): Muddled Vampire Hunter's rush is such a card.
  if (bearerBarsCard(m, f.sourceRequires)) return false;
  if (f.maxBlood !== undefined) {
    // "…a VAMPIRE who has 3 or fewer blood or a locked MINION": an ally's
    // life never counts as blood here, but a locked ally qualifies.
    const low = m.kind === "vampire" && m.blood <= f.maxBlood;
    if (!low && !(f.orAnyLocked && m.locked)) return false;
  }
  return true;
}

/**
 * Can this minion actually gain blood (or, for an ally, life)?
 *
 * p. 6: "A vampire cannot have more blood than their capacity; **if an
 * effect puts more blood on them than their capacity allows, the excess
 * is always moved to the blood bank immediately.**" So blood added to a
 * full minion is not stored anywhere — it is simply gone.
 *
 * THE POINT OF THE HELPER IS THE OPTION LIST. An effect whose whole
 * content is "gain N blood" does nothing at all for a full minion, and
 * offering it invites a player to spend a transfer, a lock, or a pool
 * counter for nothing — which is exactly what an owner playtest found
 * (docs/futile-options-design.md). Asked in one place so a seventh site
 * cannot quietly disagree with the other six.
 *
 * Deliberately NOT used to gate an action that merely *includes* a blood
 * gain (a hunt still triggers `onHuntSuccess` cards, so a full vampire
 * hunting is a legal if unusual play).
 */
export function canGainBlood(m: MinionState): boolean {
  return m.blood < capacityOf(m);
}

/**
 * "While \<this vampire\> is ready, zombies (allies and retainers) you
 * recruit or employ get +1 starting life" (Ashur-uballit).
 *
 * Read at the entry path from the tags of the card ARRIVING, because the
 * minion does not exist yet — its own self-attached entry, which is where
 * a printed sub-type lives, is emitted after `AllyEnteredPlay`.
 * docs/crypt-wave-6.md §4
 */
export function startingLifeBonus(
  state: GameState,
  seat: SeatId,
  tags: readonly string[],
): number {
  let bonus = 0;
  for (const m of getSeat(state, seat).minions) {
    if (!isReady(m)) continue;
    for (const p of m.attached) {
      const r = p.statics.recruitLifeBonus;
      // "…YOU recruit or employ": the card's controller, who is not
      // always the bearer's controller (p. 16).
      if (!r || (p.controller ?? m.controller) !== seat) continue;
      if (tags.includes(r.tag)) bonus += r.amount;
    }
  }
  return bonus;
}

/**
 * The same question for an UNCONTROLLED vampire, whose counters are
 * invested pool rather than blood (p. 6). Once the stack reaches capacity
 * the vampire can be influenced out, and every further counter "drains
 * back to the blood bank" the moment they enter play — so a transfer past
 * this point burns a pool counter for nothing.
 */
export function uncontrolledCanTakeCounters(u: {
  card: MinionState;
  counters: number;
}): boolean {
  return u.counters < capacityOf(u.card);
}

/**
 * A vampire's Disciplines, including cards that grant levels ("+1 level of
 * Celerity"): none → basic → superior, and superior is the ceiling.
 *
 * Returns the printed record untouched when nothing modifies it, so the
 * common case allocates nothing.
 */
export function disciplinesOf(m: MinionState): Record<string, DisciplineLevel> {
  const boosts = m.attached.flatMap((p) =>
    p.statics.disciplineBoost ? [p.statics.disciplineBoost] : [],
  );
  // "Each Master: Discipline card placed on him gives him the SUPERIOR
  // level of that Discipline" (Ian Forestal). `disciplineBoost` is only
  // ever a Master: Discipline card's, so each one is a superior grant here.
  // Copied BEFORE the Vial's boost joins the list below: that is equipment.
  const masterSuperior = m.attached.some((p) => p.statics.masterDisciplinesSuperior)
    ? [...boosts]
    : [];
  // The same +1 level, bought with a card that is now burnt, so it sits on
  // the minion until the controller's unlock sweep clears it
  // (docs/burn-the-equipment-design.md §3).
  if (m.disciplineBoostUntilUnlock) boosts.push(m.disciplineBoostUntilUnlock);
  // "…has an additional level of the CHOSEN Discipline" (Reliquary: Akunanse
  // Remains), for a bearer of the named clan. docs/laibon-design.md §2, K4
  for (const p of m.attached) {
    const chosen = p.statics.chosenDisciplineBoost;
    if (chosen && p.chosenDiscipline && m.clan === chosen.clan) boosts.push(p.chosenDiscipline);
  }
  // "…HAS superior Celerity [CEL]" — a grant at a level, not a step up
  // (docs/discipline-granting-equipment-design.md §1).
  const grants = m.attached.flatMap((p) => [
    ...(p.statics.disciplineGrant ? [p.statics.disciplineGrant] : []),
    ...(p.statics.disciplineGrants ?? []),
  ]);
  if (boosts.length === 0 && grants.length === 0) return m.disciplines;
  const out: Record<string, DisciplineLevel> = { ...m.disciplines };
  for (const d of boosts) {
    out[d] = out[d] === undefined ? "basic" : "superior";
  }
  for (const d of masterSuperior) out[d] = "superior";
  // Grants apply AFTER boosts and as a floor: "+1 level" on top of a
  // granted superior has nowhere to go, and a printed superior is never
  // pushed down to a granted basic.
  for (const g of grants) {
    if (out[g.discipline] !== "superior") out[g.discipline] = g.level;
  }
  return out;
}

/** One "plays as though" effect: the Disciplines it covers ("any" for
 *  Ian Forestal) and the level it plays them at. */
export interface AsThoughGrant {
  disciplines: string[] | "any";
  level: DisciplineLevel;
}

/**
 * Every effect that lets a minion PLAY cards requiring a Discipline it
 * does not have: an ally's "as a vampire" (p. 11), Ian Forestal's "as
 * though he has the basic level", Infernal Pact's chosen Discipline "as
 * though … superior". None of them gives the Discipline [LSJ 19980303],
 * so this is NOT folded into `disciplinesOf`, and the play gate
 * (`disciplineOk` in compile.ts) is its only reader — which is what keeps
 * a "vampire with Discipline X" filter from seeing them.
 * docs/tremere-antitribu-design.md §6.3
 */
export function asThoughGrants(m: MinionState): AsThoughGrant[] {
  const out: AsThoughGrant[] = [];
  // One effect, however many Disciplines it lists: Talaq's "basic Quietus
  // or basic Blood Sorcery" is one grant [LSJ 20011217].
  if (m.playsAsVampire) {
    const ds = Object.keys(m.playsAsVampire);
    if (ds.length > 0) {
      const sup = ds.every((d) => m.playsAsVampire![d] === "superior");
      out.push({ disciplines: ds, level: sup ? "superior" : "basic" });
    }
  }
  for (const p of m.attached) {
    const any = p.statics.playsAnyDisciplineAsThough;
    if (any) out.push({ disciplines: "any", level: any });
    const chosen = p.statics.playsChosenDisciplineAsThough;
    if (chosen && p.chosenDiscipline) {
      out.push({ disciplines: [p.chosenDiscipline], level: chosen });
    }
  }
  return out;
}

/** The seating the game STARTED with: today's order with every
 *  `SeatsSwitched` (Dramatic Upheaval) undone, newest first. Derived from
 *  the log rather than stored, so it can never disagree with it. Anything
 *  that must follow a Methuselah rather than a chair (a seat's colour)
 *  reads this. docs/malkavian-design.md §15.5 */
export function startingSeatOrder(state: GameState): SeatId[] {
  const order = state.seats.map((s) => s.id);
  for (let k = state.eventLog.length - 1; k >= 0; k--) {
    const ev = state.eventLog[k]!;
    if (ev.type !== "SeatsSwitched") continue;
    const i = order.indexOf(ev.a);
    const j = order.indexOf(ev.b);
    if (i < 0 || j < 0) continue;
    order[i] = ev.b;
    order[j] = ev.a;
  }
  return order;
}

export function seatIndex(state: GameState, seat: SeatId): number {
  const i = state.seats.findIndex((s) => s.id === seat);
  if (i < 0) throw new Error(`unknown seat: ${seat}`);
  return i;
}

/**
 * "A Methuselah who has received a victory point since your last turn"
 * (Lextalionis). "Since your last turn means between the end of your last
 * turn and now. Your last turn does not qualify, your current turn does"
 * [LSJ 20020429] — so a point stamped on a turn later than `since`'s last
 * ENDED turn counts, and before `since` has finished a turn, any point does.
 * One helper for the terms and the play gate. docs/victory-points-design.md §6
 */
export function receivedVictoryPointSinceLastTurn(
  state: GameState,
  seat: SeatId,
  since: SeatId,
): boolean {
  const got = getSeat(state, seat).lastVictoryPointTurn;
  if (got === undefined) return false;
  const last = getSeat(state, since).lastTurnEnded;
  return last === undefined || got > last;
}

/** "A vampire who has committed diablerie since your last turn" (Rogue):
 *  the same window as the victory-point test above — "your last turn does
 *  not qualify, your current turn does" [LSJ 20020429].
 *  docs/marked-vampires-design.md §3 */
export function committedDiablerieSinceLastTurn(
  state: GameState,
  m: MinionState,
  since: SeatId,
): boolean {
  const got = m.lastDiablerieTurn;
  if (got === undefined) return false;
  const last = getSeat(state, since).lastTurnEnded;
  return last === undefined || got > last;
}

/** "Any Methuselah who has attempted an unsuccessful bleeding action since
 *  your last turn" (Donatien): the same window again [LSJ 20020429], so a
 *  bleed that failed earlier this turn counts. */
export function bledUnsuccessfullySinceLastTurn(state: GameState, seat: SeatId, since: SeatId): boolean {
  const got = getSeat(state, seat).lastUnsuccessfulBleedTurn;
  if (got === undefined) return false;
  const last = getSeat(state, since).lastTurnEnded;
  return last === undefined || got > last;
}

/** The vampires in an ash heap. A library card that became a vampire (The
 *  Embrace) "is not a vampire in the ash heap" [LSJ 20020115]; the entry it
 *  put on itself says that it was one (docs/token-vampire-design.md §2). */
export function vampiresInAshHeap(seat: SeatState): CardInstance[] {
  return (seat.ashHeap ?? []).filter(
    (c) => c.crypt === true && !c.printed?.attached.some((p) => p.card.id === c.id && p.tags.includes("vampire")),
  );
}

/** "A vampire … that has been PUT INTO PLAY since your last turn" (Toy
 *  Chest Test): the third sibling on the same [LSJ 20020429] window.
 *  docs/brujah-antitribu-design.md §5.2 */
export function enteredPlaySinceLastTurn(
  state: GameState,
  m: MinionState,
  since: SeatId,
): boolean {
  const got = m.enteredPlayTurn;
  if (got === undefined) return false;
  const last = getSeat(state, since).lastTurnEnded;
  return last === undefined || got > last;
}

/**
 * "Any vampire who was moved to the ready region in ANY METHUSELAH'S
 * influence phase since your last turn" (New in Town), or "who entered YOUR
 * ready region during YOUR LAST influence phase" (Legendary Vampire), as
 * `since` sees it. The first is the [LSJ 20020429] window, which includes this
 * turn. The second is one phase exactly: the one in the turn that `since`
 * ended last. A master is played before its own turn's influence phase, so
 * that is always the last one. docs/laibon-design.md §2, K2
 */
export function enteredInInfluencePhase(
  state: GameState,
  m: MinionState,
  since: SeatId,
  which: "anySinceYourLastTurn" | "yourLast",
): boolean {
  const got = m.enteredInInfluence;
  if (!got) return false;
  const last = getSeat(state, since).lastTurnEnded;
  if (which === "anySinceYourLastTurn") return last === undefined || got.turn > last;
  return got.phaseOf === since && got.region === since && got.turn === last;
}

/**
 * The minion cards in ash heaps that a move to play can take (hand play
 * §12.10.4 build 2), with the seat whose heap each is in:
 * - `ownVampire`: a vampire in your ash heap (Possession).
 * - `burnedFromOthersControl`: a minion burned since your last turn while
 *   another Methuselah controlled it, in its owner's ash heap (Daemonic
 *   Possession). "Since your last turn" includes this one [LSJ 20020429].
 * - `ownBurnedFromPlay`: a vampire in your ash heap that was burned from
 *   play [ANK 20210813], with every Discipline in `superior` at superior
 *   (Blessed Resilience).
 * A vampire comes back from its `printed` record; an ally from its handler.
 * One that would be a second copy of a vampire the seat already has can't go
 * straight to the ready region (p. 17), but can wait in the uncontrolled one.
 */
export function ashReviveChoices(
  state: GameState,
  registry: HandlerRegistry,
  seat: SeatId,
  revive: AshRevive,
): Array<{ heap: SeatId; card: CardInstance }> {
  const out: Array<{ heap: SeatId; card: CardInstance }> = [];
  const last = getSeat(state, seat).lastTurnEnded;
  for (const s of state.seats) {
    if (s.ousted) continue;
    if (revive.from !== "burnedFromOthersControl" && s.id !== seat) continue;
    for (const card of s.ashHeap ?? []) {
      const vampire = card.crypt === true && card.printed !== undefined;
      const ally = !card.crypt && registry[card.name]?.allyEntry !== undefined;
      if (revive.from === "burnedFromOthersControl") {
        if (!vampire && !ally) continue;
        if (card.burnedController === undefined || card.burnedController === seat) continue;
        if (card.burnedTurn === undefined || (last !== undefined && card.burnedTurn <= last)) continue;
      } else {
        if (!vampire) continue;
        if (revive.from === "ownBurnedFromPlay" && !card.burnedFromPlay) continue;
        if ((revive.superior ?? []).some((d) => card.disciplines?.[d] !== "superior")) continue;
      }
      if (vampire && revive.region === "ready" && isSecondCopyFor(getSeat(state, seat), card.printed!)) continue;
      out.push({ heap: s.id, card });
    }
  }
  return out;
}

/** Next standing seat clockwise — "when your prey is ousted, the next
 *  Methuselah to your left becomes your new prey" (p. 15). */
export function preyOf(state: GameState, seat: SeatId): SeatId {
  const n = state.seats.length;
  const start = seatIndex(state, seat);
  for (let k = 1; k <= n; k++) {
    const s = state.seats[(start + k) % n];
    if (s && !s.ousted) return s.id;
  }
  return seat;
}

export function predatorOf(state: GameState, seat: SeatId): SeatId {
  const n = state.seats.length;
  const start = seatIndex(state, seat);
  for (let k = 1; k <= n; k++) {
    const s = state.seats[(start - k + n * n) % n];
    if (s && !s.ousted) return s.id;
  }
  return seat;
}

/**
 * The universal sequencing order (rulebook p. 8, design §2.1): the acting
 * Methuselah first, then the defender(s) in the given order, then every
 * other standing Methuselah clockwise from the acting seat.
 */
export function sequencingOrder(
  state: GameState,
  actingSeat: SeatId,
  defenders: SeatId[],
): SeatId[] {
  const order: SeatId[] = [actingSeat];
  for (const d of defenders) {
    if (!order.includes(d) && !getSeat(state, d).ousted) order.push(d);
  }
  const n = state.seats.length;
  const start = seatIndex(state, actingSeat);
  for (let k = 1; k < n; k++) {
    const seat = state.seats[(start + k) % n];
    if (seat && !seat.ousted && !order.includes(seat.id)) order.push(seat.id);
  }
  return order;
}

/**
 * Is this action directed at `seat`? "An action of one Methuselah's minion
 * that targets one or more other Methuselahs, or the minions or cards they
 * control" (glossary, p. 42; Who May Attempt to Block, p. 25). The
 * announcement already folds a targeted minion or card into its
 * CONTROLLER's seat (`target`, see `ActionFrame.targetMinion`), so the
 * question is the frame's two fields.
 *
 * THE ONE QUESTION. The "Only usable during an action directed at you"
 * rule, the "…directed at their controller" static and the standing
 * auto-pass switches (docs/meialua-ideas-design.md §4.4) all ask it here.
 * Takes the announcement event as well as the frame: both carry the pair.
 */
export function actionDirectedAt(
  af: { directed: boolean; target: SeatId | null; targetSeats?: SeatId[] },
  seat: SeatId,
): boolean {
  return actionTargets(af).includes(seat);
}

/** Every Methuselah a directed action is directed at, in the order they
 *  block (p. 25): one for almost every action, and several for "each other
 *  Methuselah…" (Border Skirmish). Empty for an undirected action. */
export function actionTargets(af: {
  directed: boolean;
  target: SeatId | null;
  targetSeats?: SeatId[];
}): SeatId[] {
  if (!af.directed) return [];
  return af.targetSeats ?? (af.target === null ? [] : [af.target]);
}

/** The minions a directed action is directed at: the ones it targets that
 *  aren't the acting Methuselah's own. An action on your own minion isn't
 *  directed (p. 25), so "an action directed at a minion you control" never
 *  means your own action. Takes the announcement event or the frame. */
export function minionsDirectedAt(
  state: GameState,
  af: {
    directed: boolean;
    targetMinion?: MinionId | null;
    targetMinions?: MinionId[];
  } & ({ actingSeat: SeatId } | { seat: SeatId }),
): MinionState[] {
  if (!af.directed) return [];
  const from = "actingSeat" in af ? af.actingSeat : af.seat;
  const ids = af.targetMinions ?? (af.targetMinion ? [af.targetMinion] : []);
  return ids
    .map((id) => findMinion(state, id))
    .filter((m): m is MinionState => m !== null && m.controller !== from);
}

/** Directed: only the targeted Methuselah(s) may block, clockwise if there
 *  are several; undirected: prey first, then predator (rulebook p. 25). */
export function defendersFor(state: GameState, af: ActionFrame): SeatId[] {
  if (af.directed) return actionTargets(af);
  return [preyOf(state, af.actingSeat), predatorOf(state, af.actingSeat)];
}

export function blockEligibleSeats(state: GameState, af: ActionFrame): SeatId[] {
  return defendersFor(state, af).filter(
    (s) => s !== af.actingSeat && !getSeat(state, s).ousted,
  );
}

/** Base bleed = acting minion's bleed amount, plus modifier events for
 *  this action ("all modifications … remain in effect for the duration of
 *  the action", p. 26). */
export function currentBleed(state: GameState, af: ActionFrame): number {
  // THE ACTING MINION CAN BE GONE. An ally's life is its blood (p. 11), so
  // one at 1 life that pays a card's blood cost pays with the last of
  // itself and `burnDepleted` removes it — in the middle of its own
  // action. Every other reader of `af.acting` in the engine already uses
  // `findMinion` for exactly this ("a minion can leave play at any point,
  // so read it with findMinion, not getMinion" — the lesson the combat
  // sweeps learned); this was the one that did not, and it threw out of
  // `settle`, which surfaced as a table with no buttons on it.
  //
  // A bleed with nobody doing the bleeding is worth NOTHING. The event-log
  // fold below is deliberately skipped with it: those modifiers are
  // bonuses TO a bleed, and there is no longer a bleed to add them to.
  const acting = findMinion(state, af.acting);
  if (!acting) return 0;
  return bleedOf(state, acting, af.actionKind, af.target, af.actionId);
}

/**
 * What a bleed by this minion WOULD be worth, announced right now.
 *
 * The same computation as `currentBleed`, against an announcement that has
 * not happened yet — so the option list can say what a bleed is actually
 * worth instead of leaving every reader to guess from the minion's printed
 * `bleedAmount` (docs/richer-options-design.md). The AI was doing exactly
 * that guessing, and a bleed is its most common real decision.
 *
 * Everything the calculation needs is fixed at announcement anyway (p. 25)
 * — the kind, the target, the actor — so synthesizing it is not a second
 * model. `actionId` is null, which correctly contributes nothing from the
 * event-log fold: no modifier has been played on an action that does not
 * exist.
 */
export function prospectiveBleed(
  state: GameState,
  minion: MinionState,
  target: SeatId | null,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
  /** What the action card that would announce the bleed requires. */
  cardDisciplines: readonly string[] = [],
): number {
  return bleedOf(state, minion, "bleed", target, null, auras, cardDisciplines);
}

function bleedOf(
  state: GameState,
  acting: MinionState,
  actionKind: ActionKind,
  target: SeatId | null,
  actionId: ActionId | null,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
  cardDisciplines: readonly string[] = [],
): number {
  const af = { actionKind, target } as const;
  let bleed = acting.bleedAmount;
  // Persistent +bleed statics from attached cards (Heart of the City).
  for (const p of acting.attached) bleed += p.statics.bleed ?? 0;
  // "If you control a locked minion, Elen must bleed WITH +1 BLEED" — the
  // compulsion and the bonus are one sentence, so this reads the same
  // condition the mandatory-action gate does. Applying it while she is
  // free would be inventing text.
  if (af.actionKind === "bleed") {
    // "If you control a LOCKED MINION" — never counting HERSELF. She
    // locked at announcement (p. 25), so a check that included her would
    // be true of every bleed she ever makes, and the condition would be
    // no condition at all. The gate in `minionPhaseOptions` reads the
    // board before she locks and so agrees by construction.
    const controlsLocked = getSeat(state, acting.controller).minions.some(
      (m) => m.id !== acting.id && m.locked,
    );
    for (const p of acting.attached) {
      const mb = p.statics.mustBleed;
      if (!mb) continue;
      if (mb.whileControlsLocked && !controlsLocked) continue;
      bleed += mb.bonus;
    }
  }
  // "+1 bleed for each unique equipment attached to him" (Hesha) — a
  // count over the bearer's OTHER attachments, matched by tag.
  for (const p of acting.attached) {
    const per = p.statics.bleedPerAttached;
    if (!per) continue;
    const n = acting.attached.filter(
      (q) => q.card.id !== p.card.id && per.tags.every((t) => q.tags.includes(t)),
    ).length;
    bleed += per.amount * n;
  }
  // "+N bleed AGAINST YOUR PREY" (Tier of Souls) — "your" is the card's
  // controller, which is not always the bearer's
  // (docs/action-attachments-design.md §3).
  if (af.actionKind === "bleed" && af.target !== null) {
    for (const p of acting.attached) {
      const n = p.statics.bleedAgainstPrey;
      if (!n) continue;
      if (af.target === preyOf(state, p.controller ?? acting.controller)) bleed += n;
    }
    // "+X bleed, where X is the number of vampires in the target
    // Methuselah's ash heap" (Yong-Sun, Harmonist ADV).
    const each = acting.attached.reduce((n, p) => n + (p.statics.bleedPerTargetAshVampire ?? 0), 0);
    if (each !== 0) bleed += each * vampiresInAshHeap(getSeat(state, af.target)).length;
  }
  // "Ravnos get +1 bleed" — a clan-wide aura from a card in play.
  bleed += auraBonus(state, acting, "bleed", auras);
  // "While your prey has 10 or fewer pool, Üresség gets +1 bleed" — a
  // crypt card's own conditional static, read against this action.
  //
  // For a PROSPECTIVE bleed there is no announcement to look up, so one is
  // synthesized from what announcing would fix (p. 25). A built-in bleed
  // plays no card, so it requires no card types, and a bleed is directed.
  // A bleed that an action card announces brings the card's Disciplines.
  bleed += conditionalStaticFor(
    state,
    actionId === null
      ? {
          type: "ActionAnnounced",
          actionId: "",
          seat: acting.controller,
          acting: acting.id,
          actionKind,
          target,
          directed: true,
          ...(cardDisciplines.length > 0 ? { cardDisciplines: [...cardDisciplines] } : {}),
        }
      : (announcementOf(state, actionId) ?? {
          type: "ActionAnnounced",
          actionId,
          seat: acting.controller,
          acting: acting.id,
          actionKind,
          target,
          directed: target !== null,
        }),
    acting,
    "bleed",
    auras,
  );
  // Only a real action has modifiers played on it.
  if (actionId !== null) {
    for (let i = actionLogStart(state, actionId); i < state.eventLog.length; i++) {
      const ev = state.eventLog[i]!;
      if (ev.type === "BleedAmountModified" && ev.actionId === actionId) {
        bleed += ev.delta;
      }
    }
  }
  // "Vampires with capacity 4 or less get -1 bleed against you".
  if (af.actionKind === "bleed" && af.target !== null && acting.kind === "vampire") {
    bleed += bleedAuraAgainst(state, acting, af.target);
  }
  return bleed;
}

/** "Vampires with capacity 4 or less get -1 bleed against you"
 *  (Aranthebes) — an aura on the bleed TARGET's cards in play, so it is
 *  resolved here rather than through auraBonus (which keys off the acting
 *  minion alone).
 *
 *  EVERY entry the target controls: its seat cards AND the cards on
 *  minions. This walked seat permanents only, so "Baali get +1 bleed when
 *  bleeding you" (Hektor) — a crypt card, attached to its own vampire —
 *  could never fire. docs/brujah-antitribu-design.md §7.3 */
export function bleedAuraAgainst(
  state: GameState,
  acting: MinionState,
  target: SeatId,
): number {
  let total = 0;
  const add = (p: PermanentInPlay, holder: SeatId): void => {
    const aura = p.aura;
    if (!aura?.bleedAgainstController) return;
    if (aura.requiresUnlocked && p.locked) return;
    if ((p.controller ?? holder) !== target) return;
    if (aura.clan !== undefined && acting.clan !== aura.clan) return;
    if (aura.sect !== undefined && acting.sect !== aura.sect) return;
    if (aura.maxCapacity !== undefined && capacityOf(acting) > aura.maxCapacity) return;
    total += aura.bleedAgainstController;
  };
  for (const s of state.seats) {
    for (const p of s.permanents) add(p, s.id);
    for (const m of s.minions) {
      for (const p of m.attached) add(p, s.id);
    }
  }
  return total;
}

/**
 * How many cards `seatId` is owed but hasn't drawn: "cards that are replaced
 * later reduce your hand size for the duration of the effect" (p. 7).
 *
 * It reads each place where a replacement waits, so a new kind of hold must be
 * added here too. docs/held-hand-size-design.md §3
 */
export function heldReplacements(state: GameState, seatId: SeatId): number {
  const seat = getSeat(state, seatId);
  const mine = (list: readonly { seat: SeatId }[] | undefined): number =>
    (list ?? []).filter((d) => d.seat === seatId).length;
  const times = (list: readonly SeatId[] | undefined): number =>
    (list ?? []).filter((s) => s === seatId).length;
  let held =
    seat.delayedDraws +
    (seat.delayedDrawsDiscard ?? 0) +
    (seat.delayedDrawsInfluence ?? 0) +
    mine(state.drawWhenCondition) +
    mine(state.drawWhenLeavesPlay) +
    mine(state.drawsDue);
  for (const f of state.frames) {
    if (f.kind === "action") held += times(f.drawAfter);
    else if (f.kind === "turn") held += times(f.drawAfterTurn);
    else if (f.kind === "combat") {
      held += times(f.drawAfterCombat) + mine(f.replaceExtraOwed?.filter((r) => r.waiting));
    } else if (f.kind === "cardPlay") {
      held += mine(f.owedDraws?.filter((d) => d.draw));
      // The other kinds are in one of the lists already.
      const kind = f.heldReplacement?.kind;
      if (f.seat === seatId && (kind === "afterResolve" || kind === "resolve" || kind === "ownAction")) {
        held += 1;
      }
    }
  }
  return held;
}

/**
 * The master phase actions that a Methuselah receives in their master phase,
 * before what is added or owed: 1 (p. 18), or what a card "INSTEAD OF ONE"
 * says for a Methuselah that it chose (Rumors of Gehenna). Such a card
 * replaces the number, so a second one adds nothing.
 * docs/laibon-design.md §5 question 12
 */
export function baseMasterActions(state: GameState, seatId: SeatId): number {
  let base = 1;
  for (const s of state.seats) {
    for (const p of s.permanents) {
      if (p.chosenSeats?.includes(seatId)) base = Math.max(base, p.statics.chosenSeatMasterActions ?? 1);
    }
  }
  return base;
}

/** How many cards this seat has in hand, for whatever compares that with
 *  `handSizeOf`. A card that Charming Lobby set aside "stays in hand"
 *  [ANK 20220704], so it counts. */
export function handCount(state: GameState, seatId: SeatId): number {
  const seat = getSeat(state, seatId);
  return seat.hand.length + (seat.setAside ? 1 : 0);
}

/** The whole hand, with a card that was set aside back in its place: for a
 *  look at the hand, never for a pick from it. */
export function handCards(seat: SeatState): CardInstance[] {
  if (!seat.setAside) return [...seat.hand];
  const out = [...seat.hand];
  out.splice(seat.setAside.at, 0, seat.setAside.card);
  return out;
}

/** Hand size = 7 + statics from cards in play − the cards replaced later
 *  (p. 7). */
export function handSizeOf(state: GameState, seatId: SeatId): number {
  let size = 7;
  for (const p of getSeat(state, seatId).permanents) {
    size += p.statics.handSize ?? 0;
    // "+1 hand size for each counter on this card" (Visit from the
    // Capuchin) — moves with the counters (docs/counter-sinks-design.md).
    if (p.statics.handSizePerCounter) size += p.counters ?? 0;
  }
  // "EACH Methuselah gets +2 hand size for each victory point he or she
  // has" (The Bitter and Sweet Story) — one card in play, read by every
  // seat, against THEIR OWN victory points. The loop above sees only this
  // seat's own permanents, which is right for every other hand-size
  // static and wrong for this one (docs/events-design.md §2).
  const vps = getSeat(state, seatId).victoryPoints;
  for (const s of state.seats) {
    for (const p of s.permanents) {
      if (vps > 0) size += (p.statics.handSizePerVictoryPointAll ?? 0) * vps;
      // "The CHOSEN Methuselah has −1 hand size" (Hand Intervention) — a
      // card controlled by the caller that pays out to the seats its
      // referendum named (docs/tremere-antitribu-design.md §10.3).
      if (p.chosenSeats?.includes(seatId)) size += p.statics.chosenSeatHandSize ?? 0;
    }
  }
  // "While Carmelita is ready, you get +1 hand size" — a crypt card's own
  // text, which rides on the MINION rather than at seat level, and is
  // conditional on board state that moves under it (Khin Aye's compares
  // the predator's ready minions to yours). Asked with no action, so a
  // static carrying an action condition correctly contributes nothing
  // (docs/crypt-wave-1.md §2).
  // "While ready" is the card's own condition (`whileReady`), not this
  // loop's: Khin Aye prints none, and works in torpor (§6.7).
  const auras = aurasInPlay(state);
  for (const m of getSeat(state, seatId).minions) {
    size += conditionalStaticNoAction(state, m, "handSize", auras);
  }
  // "While Aristotle is ready, EACH Methuselah gets +1 hand size" — any
  // seat's vampire pays every seat, so this walks the whole table.
  // docs/malkavian-design.md §6.2
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.inTorpor) continue;
      for (const p of m.attached) size += p.statics.handSizeEachSeatWhileReady ?? 0;
    }
  }
  // "While Tomaine is ready and your prey controls a ready Sabbat vampire,
  // your prey gets +1 hand size" — the same walk, paid only to the prey of
  // the vampire's controller. docs/brujah-camarilla-design.md §7
  for (const s of state.seats) {
    if (s.ousted || s.id === seatId || preyOf(state, s.id) !== seatId) continue;
    for (const m of s.minions) {
      if (m.inTorpor) continue;
      for (const p of m.attached) {
        const bonus = p.statics.preyHandSizeWhileReady;
        if (!bonus) continue;
        const has = getSeat(state, seatId).minions.some(
          (v) => v.kind === "vampire" && v.sect === bonus.preyControlsReadySect && isReady(v),
        );
        if (has) size += bonus.amount;
      }
    }
  }
  // "While the employer is in combat, the opposing minion's controller
  // gets −1 hand size" (Raptor superior) — DERIVED from the live combat,
  // never stored, so it lifts by itself whichever way the combat ended
  // (docs/retainer-wave-design.md §1).
  for (const s of opposingCombatStatics(state, seatId)) {
    size -= s.opposingHandSizePenalty ?? 0;
  }
  // "+2 hand size until the end of the turn" (Dreams of the Sphinx) and
  // "this combat, you get +1 hand size" (Rage of Apedemak): a bonus held
  // on the frame whose lifetime it shares, so the frame going away IS the
  // expiry — the same derivation, for the same reason
  // (docs/temporary-hand-size-design.md §2).
  for (const f of state.frames) {
    if (f.kind !== "turn" && f.kind !== "combat") continue;
    for (const g of f.handSizeBonus ?? []) {
      if (g.seat === seatId) size += g.amount;
    }
  }
  // "…until the end of the game" — held on the seat, since no frame lives
  // that long (docs/first-blood-nosferatu-design.md §3).
  for (const g of getSeat(state, seatId).handSizeBonus ?? []) size += g.amount;
  // A vampire's standing hand-size effect on a seat that may not be its
  // controller's: "each Methuselah gets", "your prey gets" (§9.7 group 4).
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const m of s.minions) {
      for (const p of m.attached) {
        const a = p.statics.handSizeAura;
        if (!a) continue;
        const reaches =
          a.who === "each" || (a.who === "you" ? s.id === seatId : preyOf(state, s.id) === seatId);
        if (!reaches) continue;
        if (a.whileMerged && !isMergedCard(m, p.card.id)) continue;
        if (a.whileReady && !isReady(m)) continue;
        if (a.whileInCombat && !state.frames.some((f) => f.kind === "combat" && (f.acting === m.id || f.opposing === m.id))) {
          continue;
        }
        const n = a.perLocation ? locationsOf(state, s.id).length : 1;
        size += a.amount * n;
      }
    }
  }
  // Never below 0, so that an empty hand is never asked to discard.
  return Math.max(0, size - heldReplacements(state, seatId));
}

/** "You and Gem can play cards requiring a Ventrue as if she were a
 *  Ventrue" (§9.7 group 4): does `m` meet a requirement for one of
 *  `clans`, as itself or, when `asController`, as the Methuselah's ready
 *  vampire a master asks for? */
export function meetsClanAsThough(m: MinionState, clans: readonly string[], asController = false): boolean {
  if (m.clan !== null && m.clan !== undefined && clans.includes(m.clan)) return true;
  return m.attached.some((p) => {
    const g = p.statics.playsAsClan;
    if (g !== undefined && (!asController || g.controllerToo === true) && g.clans.some((c) => clans.includes(c))) return true;
    const any = p.statics.playsAsAny;
    return any?.clan === true && (!asController || any.controllerToo === true);
  });
}

/** `meetsClanAsThough` for a sect: "… as if she were of that required sect"
 *  (Mata Hari). docs/red-list-design.md §8 */
export function meetsSectAsThough(m: MinionState, sects: readonly Sect[], asController = false): boolean {
  if (m.sect !== null && sects.includes(m.sect)) return true;
  return m.attached.some((p) => {
    const any = p.statics.playsAsAny;
    return any?.sect === true && (!asController || any.controllerToo === true);
  });
}

/**
 * Who is playing a card, and the sects and clans that the card requires: what
 * the card's own effects need to know who counts as what.
 *
 * "When meeting a requirement to play a card, the vampire is treated as such
 * for all the effects of the card, and only them, including duration effects",
 * and not "for effects the card has from being in play" [LSJ 20101013]
 * [RTR 20070707]. `minion` is null for a card that a Methuselah plays.
 */
export interface CardRequires {
  seat: SeatId;
  minion: MinionId | null;
  sects?: readonly Sect[];
  clans?: readonly string[];
}

const playsIt = (m: MinionState, play: CardRequires): boolean =>
  play.minion === null ? m.controller === play.seat : m.id === play.minion;

/** Is `m` of this sect, for an effect of the card in `play`? With no `play`,
 *  who the vampire really is. */
export function isOfSect(m: MinionState, sect: Sect, play?: CardRequires): boolean {
  if (m.sect === sect) return true;
  return play?.sects?.includes(sect) === true && playsIt(m, play) && meetsSectAsThough(m, [sect], play.minion === null);
}

/** `isOfSect` for a clan. */
export function isOfClan(m: MinionState, clan: string, play?: CardRequires): boolean {
  if (m.clan === clan) return true;
  return play?.clans?.includes(clan) === true && playsIt(m, play) && meetsClanAsThough(m, [clan], play.minion === null);
}

/** The vampires who count as `sect` only through the card in `play`, for a
 *  rule that outlives the play and can't ask it again: a referendum's bar on
 *  voters, or votes for "each anarch". */
export function countedAsSect(state: GameState, sect: Sect, play: CardRequires): MinionId[] {
  return state.seats
    .flatMap((s) => s.minions)
    .filter((m) => m.sect !== sect && isOfSect(m, sect, play))
    .map((m) => m.id);
}

/** "Karl can play cards requiring a justicar as if he were a justicar". */
export function meetsTitleAsThough(m: MinionState, titles: readonly VampireTitle[]): boolean {
  const title = effectiveTitle(m);
  if (title !== null && titles.includes(title)) return true;
  return m.attached.some((p) => (p.statics.playsAsTitle ?? []).some((t) => titles.includes(t)));
}

/**
 * The extra blood that lets `m` play an ACTION CARD requiring one of
 * `titles`: 0 when `m` meets it, a price ("may burn 1 additional blood to
 * play an action card that requires an archbishop or cardinal", Matteus), or
 * null when `m` can't. The gate (`requirementRefusal`) and the cost
 * (`playCostFor`) both ask here, so an offered card is always paid for.
 */
export function titleSurcharge(m: MinionState, titles: readonly VampireTitle[]): number | null {
  if (meetsTitleAsThough(m, titles)) return 0;
  const prices = m.attached.flatMap((p) => {
    const pays = p.statics.paysToMeetTitle;
    return pays?.titles.some((t) => titles.includes(t)) ? [pays.blood] : [];
  });
  return prices.length > 0 ? Math.min(...prices) : null;
}

/**
 * Statics radiated at `seatId` by a retainer on the OTHER combatant of a
 * live combat — the derivation both of §1's cards share.
 *
 * Nothing is stored and nothing is cleared: a combat can end by a strike,
 * by a card, by a combatant leaving play or by the frame popping from
 * three sites, and a flag that has to be cleaned up at all of them is a
 * flag that will one day survive one of them.
 */
/**
 * The minion on the other side of the live combat from `minionId`, or
 * null when they are not fighting.
 *
 * Read on demand rather than stored, for the reason
 * `docs/retainer-wave-design.md` §1 gives: a combat ends four different
 * ways, and anything that has to be cleaned up at all of them will one
 * day survive one of them.
 */
export function opposingCombatantOf(
  state: GameState,
  minionId: MinionId,
): MinionState | null {
  for (const f of state.frames) {
    if (f.kind !== "combat") continue;
    if (f.acting === minionId) return findMinion(state, f.opposing);
    if (f.opposing === minionId) return findMinion(state, f.acting);
  }
  return null;
}

/**
 * "\<Clan\> get +N strength in combat with \<this vampire\>" (Kevin
 * Jackson's second half) — a bonus a combatant grants to whoever is
 * fighting them, which is the mirror of every other static here.
 */
export function opposingGrantedStrength(state: GameState, m: MinionState): number {
  const foe = opposingCombatantOf(state, m.id);
  if (!foe) return 0;
  let total = 0;
  for (const p of foe.attached) {
    const g = p.statics.opposingStrengthBonus;
    if (!g) continue;
    if (g.clan !== undefined && m.clan !== g.clan) continue;
    total += g.amount;
  }
  return total;
}

export function opposingCombatStatics(
  state: GameState,
  seatId: SeatId,
): PermanentStatics[] {
  const out: PermanentStatics[] = [];
  for (const f of state.frames) {
    if (f.kind !== "combat") continue;
    for (const [me, foe] of [
      [f.acting, f.opposing],
      [f.opposing, f.acting],
    ] as const) {
      const victim = findMinion(state, me);
      const bearer = findMinion(state, foe);
      // "The OPPOSING minion's controller" — the seat, not the minion.
      if (!victim || !bearer || victim.controller !== seatId) continue;
      if (bearer.controller === seatId) continue; // both sides one seat: vacuous
      for (const p of bearer.attached) {
        if (p.statics.revealsOpposingHand || p.statics.opposingHandSizePenalty) {
          out.push(p.statics);
        }
      }
    }
  }
  return out;
}

/**
 * Whose hands `viewer` may read, beyond their own — "the opposing
 * minion's controller plays with an OPEN HAND" (Owl Companion).
 * docs/retainer-wave-design.md §1
 */
export function openHandsFor(state: GameState, viewer: SeatId): SeatId[] {
  const out: SeatId[] = [];
  // A viewer who holds no seat sees nobody's hand — which is not an edge
  // case but the SPECTATOR view (docs/lobby-design.md §10): `redactFor` is
  // asked to mask to nobody, and both rules below are keyed on the viewer
  // controlling something. Without this, masking to nobody throws in
  // `getSeat`, and "mask to nobody" is the one call that has to be total.
  if (!state.seats.some((s) => s.id === viewer)) return out;
  // "Your prey plays with an open hand" (Revelations superior) — a card in
  // play rather than a combat, so it is not bounded by a frame; but "prey"
  // is derived on every read, so an oust that changes who your prey is
  // moves the effect with no bookkeeping.
  // docs/last-buildable-design.md §2
  for (const p of getSeat(state, viewer).permanents) {
    if (p.statics.opensPreyHand) out.push(preyOf(state, viewer));
  }
  for (const s of state.seats) {
    if (s.id === viewer || s.ousted) continue;
    const open = opposingCombatStatics(state, s.id).some(
      (st) => st.revealsOpposingHand,
    );
    // …and an open hand is open to the WHOLE TABLE, not only to the
    // controller of the card that opened it (owner ruling 2026-11-10, Harold
    // Tanner and Owl Companion; docs/first-blood-nosferatu-design.md §2).
    // "…plays with an open hand for the remainder of combat" (Aura
    // Reading) — held on the COMBAT FRAME, so the frame ending is the
    // expiry, with nothing to clear. docs/tremere-antitribu-design.md §8
    const byFrame = state.frames.some(
      (f) =>
        (f.kind === "combat" && (f.openHands ?? []).includes(s.id)) ||
        // "…YOU may look at all Methuselahs' hands" (Pulse of the Canaille):
        // the one open hand here that is one viewer's, not the table's.
        (f.kind === "turn" && f.handsOpenTo === viewer),
    );
    if ((open || byFrame) && !out.includes(s.id)) out.push(s.id);
  }
  return out;
}

/** Every aura clause a card in play prints. A card may print more than one
 *  with different filters (New Carthage): `auras` is additive with the
 *  singular `aura`. Few cards have either, and these scans run over the
 *  whole table for every minion asked about, so callers skip a card with
 *  neither before asking. */
function aurasOf(entry: PermanentInPlay): PermanentAura[] {
  return [...(entry.aura ? [entry.aura] : []), ...(entry.auras ?? [])];
}

/**
 * Does an aura's MINION filter take this minion in? ONE place for the
 * clan / sect / title clauses, which used to be spelled twice — in
 * `auraBonus` and in `auraFlag` — so a new filter (`untitledOnly`,
 * Foundation Exhibit) cannot reach one reader and miss the other. Scope
 * (whose minions) is not here: the two readers find the controller
 * differently.
 */
function auraReaches(aura: PermanentAura, minion: MinionState): boolean {
  // "ALLIES get …" (The Unmasking).
  if (aura.kind !== undefined && minion.kind !== aura.kind) return false;
  if (aura.tag !== undefined && !minionHasTag(minion, aura.tag)) return false;
  if (aura.clan !== undefined && minion.clan !== aura.clan) return false;
  if (aura.sect !== undefined && minion.sect !== aura.sect) return false;
  if (aura.titledOnly && effectiveTitle(minion) === null) return false;
  if (aura.untitledOnly && effectiveTitle(minion) !== null) return false;
  // "PRIMOGEN … get one less vote" — one named title.
  if (aura.title !== undefined && effectiveTitle(minion) !== aura.title) return false;
  return true;
}

/** "Each strike or damaging effect made by the opposing minion against
 *  \<this minion\> inflicts N less damage" (Nephandus) — the total this
 *  minion's cards take off damage from the OTHER combatant. ONE read for
 *  both places that damage can come from the opposing minion: the combat
 *  chokepoint and the after-combat riders (Catatonic Fear, [LSJ 20080630]).
 *  docs/tremere-antitribu-design.md §4 */
export function opposingDamageReductionOf(m: MinionState): number {
  let cut = 0;
  for (const p of m.attached) cut += p.statics.opposingDamageReduction ?? 0;
  return cut;
}

/** "Damage inflicted on Selena by a werewolf is aggravated" — does the
 *  VICTIM's own text make damage from this source aggravated? ONE read for
 *  every place damage with a source is made (the combat chokepoint and
 *  the after-combat damage rider). A null source (environmental) never
 *  qualifies, and a source that has left play is read as nothing.
 *  docs/tremere-antitribu-design.md §8 */
export function damageAggravatedAgainst(
  state: GameState,
  victim: MinionState,
  source: MinionId | null,
): boolean {
  if (source === null) return false;
  const from = victim.attached.flatMap((p) => p.statics.aggravatedFrom ?? []);
  if (from.length === 0) return false;
  const striker = findMinion(state, source);
  return !!striker && minionHasTag(striker, ...from);
}

/**
 * "Carolina is immune to damage from allies and retainers", "Mictlantecuhtli
 * is immune to damage from weapons": is this damage inflicted
 * unsuccessfully on the VICTIM (p. 32)? Then it is not inflicted
 * at all, "even if non-preventable or outside combat" [LSJ 20010627]
 * [LSJ 20010629] [LSJ 20090304-1], unlock damage included [ANK 20210228].
 *
 * ONE read for every place damage is made: `pushPendingDamage` (combat),
 * `applyDamageOutsideCombat` and the after-combat `damage` rider. An ally's
 * damage names the ally as its `source`, so its kind is read off the
 * minion; a retainer is no minion, so its damage carries `fromRetainer`
 * instead. Environmental damage (a null source, not a retainer's) is
 * nobody's, and a source that has left play is read as nothing.
 * docs/hand-play-design.md §14.17.4
 *
 * "Mictlantecuhtli is immune to damage from weapons": a weapon is a card,
 * never a minion, so its damage carries `fromWeapon`, set where weapon
 * damage is made (§14.17.16). An ally striking with a weapon is both, and
 * either immunity takes it.
 */
export function immuneToDamage(
  state: GameState,
  victim: MinionState,
  source: MinionId | null,
  kind: { fromRetainer?: boolean; fromWeapon?: boolean } = {},
): boolean {
  const from = victim.attached.flatMap((p) => p.statics.immuneToDamageFrom ?? []);
  if (from.length === 0) return false;
  if (kind.fromWeapon === true && from.includes("weapon")) return true;
  if (kind.fromRetainer === true) return from.includes("retainer");
  if (source === null) return false;
  return findMinion(state, source)?.kind === "ally" && from.includes("ally");
}

/**
 * The conditional statics that cards in play radiate onto this minion
 * ("allies get +1 intercept against vampires" — The Unmasking). The same
 * scan and the same filters as `auraBonus`; the caller decides whether
 * each one holds, through the one `conditionHolds`.
 */
function auraConditionals(
  state: GameState,
  minion: MinionState,
  auras: readonly AuraInPlay[],
): ConditionalStatic[] {
  const out: ConditionalStatic[] = [];
  for (const a of auras) {
    if (a.aura.conditional && auraApplies(state, a, minion)) out.push(...a.aura.conditional);
  }
  return out;
}

/** One aura clause of a card in play: whose it is, and the minion bearing
 *  the card, if any. */
export interface AuraInPlay {
  aura: PermanentAura;
  controller: SeatId;
  bearer: MinionState | undefined;
  cardId: CardInstanceId;
}

/**
 * Every aura clause on the table, seat cards and attached cards alike. A
 * table can hold hundreds of cards and only a few auras, so an enumeration
 * that asks about every minion reads this ONCE and hands it to each
 * question. It is a snapshot: take it, ask, and drop it, all inside one
 * read-only pass. Never keep it across an event.
 */
export function aurasInPlay(state: GameState): AuraInPlay[] {
  const out: AuraInPlay[] = [];
  const take = (entry: PermanentInPlay, holder: SeatId, bearer?: MinionState): void => {
    if (!entry.aura && !entry.auras) return;
    const controller = entry.controller ?? holder;
    for (const aura of aurasOf(entry)) out.push({ aura, controller, bearer, cardId: entry.card.id });
  };
  for (const seat of state.seats) {
    for (const p of seat.permanents) take(p, seat.id);
    for (const m of seat.minions) {
      for (const p of m.attached) take(p, m.controller, m);
    }
  }
  return out;
}

/** Does this aura take this minion in right now: whose minions it covers,
 *  its filters, and the conditions on its holder? */
function auraApplies(state: GameState, a: AuraInPlay, minion: MinionState): boolean {
  if (a.aura.scope === "controller" && minion.controller !== a.controller) return false;
  if (!auraReaches(a.aura, minion)) return false;
  return auraHolderConditionsHold(state, a);
}

/**
 * The aura's conditions on its HOLDER and the board around it, as opposed
 * to its filters on the minion it reaches (`auraReaches`). One helper for
 * every aura reader: `auraConditionals` once skipped the ready check, which
 * no conditional aura needed until Vasilis (docs/brujah-camarilla-design.md
 * §7).
 */
function auraHolderConditionsHold(state: GameState, { aura, controller, bearer, cardId }: AuraInPlay): boolean {
  // "WHILE TRYPHOSA IS READY" (docs/malkavian-design.md §6.2). Each condition
  // on the holder fails without one, and a vampire on the way out of the
  // ready region isn't ready. docs/red-list-design.md §7, row 5
  if (aura.whileHolderReady && !(bearer && isReady(bearer))) return false;
  // "While Marcus is ready and A PRINCE" / "While he is … SABBAT". Merged,
  // he's Sabbat, so his Camarilla title is dormant (p. 39): the first of
  // his two auras is off exactly when the second is on.
  if (aura.whileHolderTitle && !(bearer && effectiveTitle(bearer) === aura.whileHolderTitle)) return false;
  if (aura.whileHolderSect && bearer?.sect !== aura.whileHolderSect) return false;
  if (aura.whileMerged && !(bearer && isMergedCard(bearer, cardId))) return false;
  // "WHILE your prey controls a vampire in torpor" (Raising the
  // Portcullis) — the first aura condition that reads another seat's
  // board, derived on every read so nothing has to notice when it
  // stops holding (docs/opposing-statics-design.md §3).
  if (aura.whilePreyHasTorporVampire) {
    const prey = getSeat(state, preyOf(state, controller));
    if (!prey.minions.some((m) => m.kind === "vampire" && m.inTorpor)) return false;
  }
  return true;
}

/**
 * Bonus a minion picks up from *other* cards in play that radiate onto it
 * ("Gangrel you control get +1 strength", "Assamites get +1 stealth when
 * bleeding") — as opposed to statics on cards attached to the minion
 * itself. Every seat's cards in play are scanned; a "controller"-scoped
 * aura only reaches minions of the seat controlling that card.
 */
export function auraBonus(
  state: GameState,
  minion: MinionState,
  key:
    | "strength"
    | "bleedStealth"
    | "huntStealth"
    | "directedStealth"
    | "maneuverPerCombat"
    | "bleed"
    | "hunt"
    | "votes",
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  let total = 0;
  for (const a of auras) {
    const n = a.aura[key];
    if (n && auraApplies(state, a, minion)) total += n;
  }
  return total;
}

/**
 * "While Tryphosa is ready, any Malkavian's bleed actions cost 1
 * additional blood" — the extra blood a bleed by `minion` costs, read at
 * announcement and paid only on success [PIB 20121031] (p. 27). The same
 * filters `auraBonus` applies, so the stealth and the cost on one aura
 * can't disagree about who they reach. docs/malkavian-design.md §6.2
 */
export function bleedSurchargeFor(
  state: GameState,
  minion: MinionState,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  let total = 0;
  for (const a of auras) {
    const n = a.aura.bleedBloodCost;
    if (n && auraApplies(state, a, minion)) total += n;
  }
  return total;
}

/**
 * The blood a minion must have to be OFFERED a bleed: what it burns at
 * announcement (Tainted Vitae) plus what it will owe on success
 * (Tryphosa). Gates only — `chargeBleedAnnounceTax` charges the first
 * alone, and `applySuccessEffects` pays the second.
 */
export function bleedGateBlood(
  state: GameState,
  m: MinionState,
  target: SeatId | null,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  return bleedAnnounceTax(m, target) + bleedSurchargeFor(state, m, auras);
}

/**
 * Blood gained by a successful hunt: 1 by default (p. 21), plus any
 * "+N hunt" aura ("Sabbat vampires you control get +1 hunt", The Hungry
 * Coyote). The bonus is a TRAIT of the minion, not of the action, so it
 * applies to every hunt they make. docs/blood-locations-design.md §4
 */
/**
 * How much a cost source can pay right now: its counters, or — for a FLAT
 * source (The Line) — its fixed amount, which no counter count limits.
 *
 * ONE read for the OFFER (`paymentSplits`) and the SPEND
 * (`spendCostCounters`): the two used to read `entry.counters` separately, and
 * a flat source makes that a question with two answers.
 * docs/stealable-locations-design.md §2
 */
export function costSourceAvailable(entry: PermanentInPlay): number {
  const src = entry.costSource;
  if (!src) return 0;
  return src.flat ?? entry.counters ?? 0;
}

export function huntAmountFor(state: GameState, minion: MinionState): number {
  // "…gain enough blood from the blood bank to reach FULL CAPACITY" (Festivo
  // dello Estinto). It answers the same question with a different shape, so
  // it is folded HERE rather than bolted onto the hunt payout: every reader
  // of the hunt amount — the option label, `huntGain`, the AI — gets the
  // right number without knowing this card exists.
  // docs/hunt-payouts-design.md §3
  //
  // Two sources for the BONUS, and they are different questions: an AURA
  // radiates onto other minions ("Sabbat vampires you control get +1 hunt"),
  // while a STATIC sits on a card attached to this minion and applies to it
  // alone (Aaron's Feeding Razor). Equipment cannot use the aura — an
  // unfiltered one would feed every minion at the table.
  const base = 1 + huntBonusOf(state, minion);
  // The fill and a "+N hunt" are two effects both saying "gains blood", so
  // the LARGER wins rather than one silently replacing the other.
  if (auraFillsHunt(state, minion)) {
    return Math.max(base, capacityOf(minion) - minion.blood);
  }
  return base;
}

/**
 * The minion's own "+N hunt" — aura plus attached statics — WITHOUT the
 * printed 1 and without Festivo's fill. `payHunt` adds it to whatever the
 * hunt prints (1 for the basic hunt, 3 for Psychophagia), because "the hunt
 * bonus applies to non-standard hunt actions" [RTR 20030519].
 * docs/hunt-success-design.md §1
 */
export function huntBonusOf(state: GameState, minion: MinionState): number {
  const attached = minion.attached.reduce((n, p) => n + (p.statics.hunt ?? 0), 0);
  return auraBonus(state, minion, "hunt") + attached;
}

/** "Vampires cannot hunt unless they must hunt" (Restricted Vitae) is in
 *  force — one Gehenna event, any play area. docs/hunt-success-design.md §5 */
export function huntingRestricted(state: GameState): boolean {
  return state.seats.some((s) => s.permanents.some((p) => p.statics.huntingRestricted === true));
}

/**
 * "Vampires who must hunt can steal 1 blood from a YOUNGER vampire as a Ⓓ
 * hunt action" (Restricted Vitae): who `m` may aim that hunt at.
 *
 * Ⓓ, so the target belongs to another Methuselah (p. 25); "a vampire", so
 * torpor does not exclude one; and "it can target a vampire with no blood"
 * [LSJ 20050720-2] — such a hunt simply steals nothing and fails. Once per
 * turn, as an action granted by a card in play [RBK]. §5
 */
export function stealHuntTargets(state: GameState, m: MinionState): MinionState[] {
  if (!huntingRestricted(state) || !mustHunt(m)) return [];
  if (!canRepeatAction(state, m, "stealHunt")) return [];
  // A hunt like any other (Pulled Fangs, Talbot's Chainsaw).
  if (bearerCannotHunt(m)) return [];
  return state.seats
    .filter((s) => s.id !== m.controller && !s.ousted)
    .flatMap((s) => s.minions)
    .filter(
      (v) =>
        v.kind === "vampire" &&
        capacityOf(v) < capacityOf(m) &&
        !untargetableBy(v, m.controller, m),
    );
}

/**
 * What announcing a bleed against `target` costs `m` in blood: "the attached
 * vampire must burn 1 additional blood to announce a bleed action against
 * you" (Tainted Vitae), where "you" is that card's controller. Charged at all
 * three announcements (basic, action card, granted) and asked by every
 * bleed's gate, so a vampire cannot announce a bleed it cannot pay for.
 * docs/hunt-success-design.md §3
 */
export function bleedAnnounceTax(m: MinionState, target: SeatId | null): number {
  if (target === null) return 0;
  // A BAR is a tax nobody can pay. "This vampire cannot bleed you" (Minor
  // Boon) rides this function because every bleed's gate already asks it —
  // the basic bleed, a bleed action card, a granted bleed — so one line
  // closes all three doors. docs/boons-design.md §4
  if (bleedBarred(m, target)) return Infinity;
  return m.attached.reduce(
    (n, p) =>
      p.controller === target ? n + (p.statics.bleedAgainstControllerBloodTax ?? 0) : n,
    0,
  );
}

/**
 * "This vampire cannot bleed you" (Minor Boon), where "you" is the card's
 * controller — and "a bleed from this vampire cannot be redirected to you
 * either" [PIB 20130711], which is why a redirect asks this too.
 * docs/boons-design.md §4
 */
export function bleedBarred(m: MinionState, target: SeatId | null): boolean {
  if (target === null) return false;
  return m.attached.some((p) => p.statics.cannotBleedController && p.controller === target);
}

/**
 * What a hunt would ACTUALLY put on this vampire — the hunt amount capped
 * by what they can still hold.
 *
 * p. 6 is the reason the cap belongs here: excess blood goes to the BLOOD
 * BANK, not to the Methuselah's pool, so hunting at capacity gains
 * nobody anything. **Zero is a real answer**, and the option stays legal
 * with it — a full vampire hunting still triggers cards that care about a
 * successful hunt, which is why the hunt is deliberately not gated by
 * `canGainBlood` (docs/futile-options-design.md).
 */
export function huntGain(state: GameState, minion: MinionState): number {
  return Math.max(0, Math.min(huntAmountFor(state, minion), capacityOf(minion) - minion.blood));
}

/**
 * The clans an action REQUIRES, for every "an action requiring <clan>"
 * reader (Cappadocian Crypt, "Mother" Anja Giovanni, Keegan). Announced
 * with a card: the card's requirement. GRANTED by a card in play: the
 * clans the grant's own sentence lists [LSJ 20080604], never the granting
 * card's icon. A built-in action requires nothing.
 * docs/granted-action-requirements-design.md §3.3
 */
export function actionRequiresClans(af: ActionFrame, registry: HandlerRegistry): string[] {
  if (af.card) return registry[af.card.instance.name]?.requiresClans?.() ?? [];
  return af.grantRequires?.clans ?? [];
}

/**
 * The card types an action counts as, for "a political action" and
 * "recruit and employ actions" readers: the announcing card's types, plus
 * `politicalAction` for ANY political action — a type of action whatever
 * provided it (p. 24), and a card in play grants one with no card
 * announced at all. docs/granted-action-requirements-design.md §4
 */
export function actionCardTypes(af: ActionFrame, registry: HandlerRegistry): PlayCostCardType[] {
  const card = af.card;
  const types = [
    ...(card
      ? (registry[card.instance.name]?.costTypes?.(card.mode, card.params["variant"]) ?? [])
      : []),
    // A granted action that prints its sort ("as an equip action",
    // Filchware's Pawn Shop, hand play §12.10.4), or the card that an action
    // card equips or employs (Jack of Both Sides).
    ...(af.grantedCardTypes ?? []),
  ];
  return af.political && !types.includes("politicalAction")
    ? [...types, "politicalAction"]
    : types;
}

/**
 * A crypt card's printed name: the registry's name without the group and
 * the advanced mark that it adds, so "Theo Bell (G2)", "Theo Bell (G6)" and
 * "Theo Bell (G2 ADV)" are all "Theo Bell". THE name that says which vampire
 * a card is: a contest is between unique cards "with the same name" (p. 17),
 * and an advanced vampire contests "other copies of the same vampire
 * (advanced or not)" (p. 37). docs/anarchs-design.md §8.1
 */
export function vampireNameOf(name: string): string {
  return name.replace(/ \((?:G\d+|ANY)(?: ADV)?\)$/, "");
}

/** Is this the vampire a card names between slashes ("/Ludmijla Rakoczy/")?
 *  Any printing of them is. */
export function isVampireNamed(m: MinionState, printed: string): boolean {
  return m.kind === "vampire" && vampireNameOf(m.name) === printed;
}

/**
 * Would this vampire be a second copy of a unique one that `seat` already
 * has? "You cannot control more than one of the same unique card at a time,
 * and you cannot voluntarily contest cards with yourself" (p. 17), so its
 * Methuselah can't bring it out [LSJ 20040722]. A copy of theirs that's face
 * down in a contest counts, because the new one would join that contest.
 *
 * Ask it only on behalf of the seat that owns the answer: about a vampire
 * in an uncontrolled region, it gives away who that is.
 * docs/anarchs-design.md §8.1
 */
export function isSecondCopyFor(
  seat: Pick<SeatState, "minions" | "contested">,
  vampire: Pick<MinionState, "name" | "nonUnique">,
): boolean {
  if (vampire.nonUnique === true) return false;
  const name = vampireNameOf(vampire.name);
  const same = (m: MinionState): boolean =>
    m.kind === "vampire" && m.nonUnique !== true && vampireNameOf(m.name) === name;
  return (
    seat.minions.some(same) ||
    (seat.contested ?? []).some((c) => c.minion !== undefined && same(c.minion))
  );
}

/** Is this name an ADVANCED version's? The registry marks it: "(G3 ADV)". */
export function isAdvancedName(name: string): boolean {
  return / \((?:G\d+|ANY) ADV\)$/.test(name);
}

/**
 * Is this card the minion itself, and not a card on it? A minion's own text
 * rides in `attached` under its own card's ID, and a merged vampire has two
 * cards (p. 37). THE one test for it: burning, contesting, stealing, and
 * drawing the cards on a minion all have to leave these alone.
 * docs/anarchs-design.md §8.8
 */
export function isOwnCard(m: Pick<MinionState, "id" | "merged">, cardId: CardInstanceId): boolean {
  return cardId === m.id || cardId === m.merged?.base.id || cardId === m.merged?.advanced.id;
}

/** Is this card the ADVANCED one of a merged vampire, so that its `[MERGED]`
 *  text applies (p. 37)? Always asked, never stored, so there is nothing to
 *  undo when the two cards come apart. docs/hand-play-merge-design.md §3 */
export function isMergedCard(m: Pick<MinionState, "merged">, cardId: CardInstanceId): boolean {
  return cardId === m.merged?.advanced.id;
}

/** The entries that carry a minion's own printed text: none for a vampire
 *  with no ability, and up to two for a merged one. */
export function ownEntries(m: MinionState): PermanentInPlay[] {
  return m.attached.filter((p) => isOwnCard(m, p.card.id));
}

/**
 * The vampire that this uncontrolled card could merge with, or null.
 *
 * "If you already control the advanced or the associated regular 'base'
 * vampire and the other version of the vampire is in your uncontrolled
 * region" (p. 37): controlled, so ready or in torpor, borrowed included,
 * and not face down in a contest. A base of a later group is a base too
 * [ANK 20220805-2]. Neither may be merged already, and two versions of the
 * same kind are only copies.
 *
 * `isBuilt` says whether an advanced card's merge can be played
 * (`CardHandler.merged`): a built one's, or a hand-played one's whose
 * `[MERGED]` line was read (docs/hand-play-merge-design.md §2).
 *
 * For the seat that owns the answer only, as `isSecondCopyFor` is.
 * docs/anarchs-design.md §8.8
 */
export function mergePartner(
  seat: Pick<SeatState, "minions">,
  card: MinionState,
  isBuilt: (advanced: string) => boolean,
): MinionState | null {
  if (card.merged || card.nonUnique === true) return null;
  const partner = seat.minions.find(
    (m) =>
      m.kind === "vampire" &&
      m.nonUnique !== true &&
      vampireNameOf(m.name) === vampireNameOf(card.name),
  );
  if (!partner || partner.merged) return null;
  if (isAdvancedName(partner.name) === isAdvancedName(card.name)) return null;
  const advanced = isAdvancedName(card.name) ? card.name : partner.name;
  return isBuilt(advanced) ? partner : null;
}

/** What merging `incoming` into `inPlay` makes of the vampire (p. 37). */
export interface MergeResult {
  base: string;
  advanced: string;
  /** The advanced card's printed one: it applies in full. */
  capacity: number;
  /** The sect that the merge gives, or null to leave the one it has. */
  sect: Sect | null;
  /** The title that the merge gives, and its city, or null to leave the
   *  one it has. */
  title: VampireTitle | null;
  city?: string;
  /** The Discipline levels that the [MERGED] line adds to the advanced
   *  card's and to those gained in play. */
  disciplines: Record<string, MergedLevel>;
}

/**
 * The printed title that this card still has, or null. A title that's lost
 * in play is gone "for the remainder of the game" (p. 18), or because the
 * vampire gained another (p. 39), and a vampire remembers it in the
 * uncontrolled region [LSJ 20010809-3]. One in a contest isn't lost yet.
 */
function printedTitleKept(m: MinionState): { title: VampireTitle; city?: string } | null {
  const printed = m.printedTitle ?? m;
  const now = m.titleContest ?? { title: m.title, city: m.titleCity };
  if (printed.title === null || now.title !== printed.title || now.city !== printed.titleCity) return null;
  return { title: printed.title, ...(printed.titleCity !== undefined ? { city: printed.titleCity } : {}) };
}

/**
 * The title that the card that joins brings with it, or null.
 *
 * An advanced card's applies in full (p. 37). A base card's is text that
 * "still applies" (p. 37), unless the advanced card prints a title, or the
 * vampire has one already (owner, 2026-12-24). A contested title doesn't
 * count as one (p. 18), and neither does a dormant one [ANK 20190211], but
 * only a title that fits the vampire's sect can replace either (p. 39).
 * docs/hand-play-merge-design.md §7
 */
function titleOfJoiner(
  inPlay: MinionState,
  incoming: MinionState,
  sect: Sect | null | undefined,
): { title: VampireTitle; city?: string } | null {
  const brings = printedTitleKept(incoming);
  if (!brings || isAdvancedName(incoming.name)) return brings;
  if ((inPlay.printedTitle ?? inPlay).title !== null) return null;
  const has = inPlay.titleContest?.title ?? inPlay.title;
  if (has === null) return brings;
  return effectiveTitle(inPlay) === null && titleFitsSect(sect, brings.title) ? brings : null;
}

/**
 * The one answer for the option, the event, and the bots. "If the advanced
 * card conflicts with the base card (a different sect, for example), the
 * advanced card has precedence", so the advanced card's sect applies when it
 * joins, even to a vampire that changed sects [ANK 20180524]. One already in
 * play keeps a sect it changed to. The [MERGED] line beats both, and for the
 * title too. docs/anarchs-design.md §8.8
 */
export function mergeResult(
  inPlay: MinionState,
  incoming: MinionState,
  registry: HandlerRegistry,
): MergeResult {
  const upgrade = isAdvancedName(incoming.name);
  const [base, advanced] = upgrade ? [inPlay, incoming] : [incoming, inPlay];
  const line = registry[advanced.name]?.merged ?? {};
  const sect = line.sect ?? (upgrade ? advanced.sect : null);
  const title = line.title !== undefined ? { title: line.title, city: line.city } : titleOfJoiner(inPlay, incoming, sect ?? inPlay.sect);
  return {
    base: base.name,
    advanced: advanced.name,
    capacity: advanced.capacity,
    sect,
    title: title?.title ?? null,
    ...(title?.city !== undefined ? { city: title.city } : {}),
    disciplines: { ...line.disciplines },
  };
}

/** Is a card of this name in play, under any controller, on the table or
 *  attached to a minion? (Radu Bistri, Mausoleum) */
export function cardNamedInPlay(state: GameState, name: string): boolean {
  return state.seats.some(
    (s) =>
      s.permanents.some((p) => p.card.name === name) ||
      s.minions.some((m) => m.attached.some((p) => p.card.name === name)),
  );
}

/** Inherent stealth (e.g. hunt's +1, p. 21) is emitted as a
 *  StealthModified event at announcement, so one fold covers everything.
 *  Stealth may go below 0 (p. 26). */
/**
 * Does a conditional static apply to this action, for a static sitting on
 * `bearer`? Every condition present must hold; an absent one does not
 * constrain (docs/conditional-statics-design.md §2).
 */
function conditionHolds(
  c: ConditionalStatic,
  announced: Extract<GameEvent, { type: "ActionAnnounced" }> | null,
  bearer: MinionState,
  state: GameState,
): boolean {
  // Every clause that talks about an ACTION cannot hold when there is no
  // action — `handSizeOf` asks with none. Absent clauses do not
  // constrain, so a purely board-conditioned static still applies.
  const needsAction =
    c.actionKinds !== undefined ||
    c.actionCardTypes !== undefined ||
    c.actionCardTags !== undefined ||
    c.actionCardDisciplines !== undefined ||
    c.directedAtController !== undefined ||
    c.actionDirected !== undefined ||
    c.actingMinion !== undefined ||
    c.targetMinion !== undefined ||
    c.controller?.targetControlsClan !== undefined ||
    c.controller?.targetControlsReadyClan !== undefined ||
    c.controller?.targetControlsReadyTitle !== undefined ||
    c.controller?.targetControlsReadySect !== undefined ||
    c.controller?.targetControlsTitled !== undefined;
  if (needsAction && !announced) return false;
  if (announced) {
    if (c.actionKinds && !c.actionKinds.includes(announced.actionKind)) return false;
    if (c.actionCardTypes) {
      const types = announced.cardTypes ?? [];
      if (!c.actionCardTypes.some((t) => types.includes(t))) return false;
    }
    // "…during actions to put vampires in play" (João Bilé): a sub-type
    // of the announcing card, the Paths in Two Worlds treatment.
    if (c.actionCardTags) {
      const tags = announced.cardTags ?? [];
      if (!c.actionCardTags.some((t) => tags.includes(t))) return false;
    }
    // "…an action card that requires Presence" (Shasa Abu Badr).
    if (c.actionCardDisciplines) {
      const required = announced.cardDisciplines ?? [];
      if (!c.actionCardDisciplines.some((d) => required.includes(d))) return false;
    }
    // "…directed at their controller" — the action names a seat (p. 25)
    // and that seat is the one this static's bearer answers to.
    if (c.directedAtController) {
      if (!actionDirectedAt(announced, bearer.controller)) return false;
    }
    // "…during directed / undirected actions": only whether the action
    // names a seat, not which one.
    if (c.actionDirected !== undefined && announced.directed !== c.actionDirected) {
      return false;
    }
    // A condition on the ACTING minion — "against titled vampires".
    if (c.actingMinion) {
      const a = findMinion(state, announced.acting);
      const f = c.actingMinion;
      if (!a) return false;
      if (f.titled === true && effectiveTitle(a) === null) return false;
      if (f.titled === false && effectiveTitle(a) !== null) return false;
      if (f.clan !== undefined) {
        const want = Array.isArray(f.clan) ? f.clan : [f.clan];
        if (a.clan === null || !want.includes(a.clan)) return false;
      }
      if (f.sect !== undefined && a.sect !== f.sect) return false;
      if (f.kind !== undefined && a.kind !== f.kind) return false;
      if (f.maxCapacity !== undefined && capacityOf(a) > f.maxCapacity) return false;
      // Relative to the BEARER's DERIVED capacity, so a granted point
      // counts on both sides.
      if (f.younger === true && capacityOf(a) >= capacityOf(bearer)) return false;
      if (f.older === true && capacityOf(a) <= capacityOf(bearer)) return false;
    }
    // A condition on the minion the action is directed at — "actions
    // directed against Sabbat vampires you control" (Communal Haven:
    // Temple). Derived on each read: control can change mid-action.
    if (c.targetMinion) {
      const f = c.targetMinion;
      const hit = minionsDirectedAt(state, announced).some(
        (t) =>
          (f.kind === undefined || t.kind === f.kind) &&
          (f.sect === undefined || t.sect === f.sect) &&
          (f.ownedByBearerController !== true || t.controller === bearer.controller),
      );
      if (!hit) return false;
    }
    for (const [clans, readyOnly] of [
      [c.controller?.targetControlsClan, false],
      [c.controller?.targetControlsReadyClan, true],
    ] as const) {
      if (!clans) continue;
      const targets = actionTargets(announced);
      const has = state.seats.filter((s) => targets.includes(s.id)).flatMap((s) => s.minions).some(
        (m) =>
          m.clan !== null &&
          clans.includes(m.clan) &&
          (!readyOnly || isReady(m)) &&
          (!c.controller?.targetClanYounger || capacityOf(m) < capacityOf(bearer)),
      );
      if (!has) return false;
    }
    const titles = c.controller?.targetControlsReadyTitle;
    if (titles) {
      const targets = actionTargets(announced);
      const has = state.seats.filter((s) => targets.includes(s.id)).flatMap((s) => s.minions).some((m) => {
        const title = effectiveTitle(m);
        return title !== null && titles.includes(title) && isReady(m);
      });
      if (!has) return false;
    }
    // "…a ready CAMARILLA VAMPIRE" (Marcus Vitel) and "…a TITLED
    // non-Independent, non-Anarch vampire" (Count Germaine ADV), who needn't
    // be ready. docs/red-list-design.md §8
    const sect = c.controller?.targetControlsReadySect;
    const titled = c.controller?.targetControlsTitled;
    if (sect !== undefined || titled !== undefined) {
      const targets = actionTargets(announced);
      const theirs = state.seats
        .filter((s) => targets.includes(s.id))
        .flatMap((s) => s.minions)
        .filter((m) => m.kind === "vampire");
      if (sect !== undefined && !theirs.some((m) => m.sect === sect && isReady(m))) return false;
      if (
        titled !== undefined &&
        !theirs.some((m) => effectiveTitle(m) !== null && !(m.sect !== null && titled.notSects.includes(m.sect)))
      ) {
        return false;
      }
    }
  }
  // "The bearer with (superior) Auspex …" (Bowl of Convergence). Derived,
  // not printed: a Discipline master grants the level while it is in play
  // and takes it away again when it leaves (§2).
  if (c.bearerDiscipline) {
    const have = disciplinesOf(bearer)[c.bearerDiscipline.discipline];
    if (!have) return false;
    if (c.bearerDiscipline.level === "superior" && have !== "superior") return false;
  }
  // "THIS RAVNOS gets +1 bleed" (Treasured Samadji): the equipment names
  // its bearer, and only that type of bearer uses it (p. 41).
  if (c.bearerClan !== undefined && bearer.clan !== c.bearerClan) return false;
  if (c.bearerSect !== undefined && bearer.sect !== c.bearerSect) return false;
  // "While /Ludmijla Rakoczy/ is ready" (Rurik): under any controller, so
  // every seat is read, and only the ready region is.
  const named = c.whileReadyNamed;
  if (
    named !== undefined &&
    !state.seats.some((s) => s.minions.some((m) => isReady(m) && isVampireNamed(m, named)))
  ) {
    return false;
  }
  // "…in combat with a Brujah" — read off the live combat frame, so it
  // is true exactly while the fight lasts and needs no cleanup.
  if (c.inCombatWith) {
    const foe = opposingCombatantOf(state, bearer.id);
    const f = c.inCombatWith;
    if (!foe) return false;
    if (f.titled === true && effectiveTitle(foe) === null) return false;
    if (f.clan !== undefined && foe.clan !== f.clan) return false;
    if (f.kind !== undefined && foe.kind !== f.kind) return false;
    if (f.younger === true && capacityOf(foe) >= capacityOf(bearer)) return false;
    if (f.tag !== undefined && !minionHasTag(foe, f.tag)) return false;
    if (f.redList === true && !isRedList(foe)) return false;
  }
  // Board conditions, every one derived on this read.
  const cc = c.controller;
  if (cc) {
    const seat = state.seats.find((s) => s.id === bearer.controller);
    if (!seat) return false;
    if (cc.poolAtMost !== undefined && seat.pool > cc.poolAtMost) return false;
    if (cc.hasEdge === true && state.edge !== bearer.controller) return false;
    if (cc.controlsReadyTitle) {
      const has = seat.minions.some((m) => {
        const title = effectiveTitle(m);
        return m.kind === "vampire" && isReady(m) && title !== null && cc.controlsReadyTitle!.includes(title);
      });
      if (!has) return false;
    }
    if (cc.locations !== undefined) {
      const n = locationsOf(state, seat.id).length;
      if (cc.locations === "none" && n > 0) return false;
      if (cc.locations === "some" && n === 0) return false;
    }
    if (cc.preyPoolAtMost !== undefined) {
      const prey = state.seats.find((s) => s.id === preyOf(state, bearer.controller));
      if (!prey || prey.pool > cc.preyPoolAtMost) return false;
    }
    if (cc.predatorHasMoreReadyMinions === true) {
      const pred = state.seats.find((s) => s.id === predatorOf(state, bearer.controller));
      if (!pred) return false;
      const mine = seat.minions.filter(isReady).length;
      if (pred.minions.filter(isReady).length <= mine) return false;
    }
  }
  return true;
}

/** Sum the conditional statics on `minion` that apply to this action. */
export function conditionalStatic(
  state: GameState,
  actionId: ActionId,
  minion: MinionState,
  field: "stealth" | "intercept" | "bleed" | "strength" | "votes",
): number {
  const announced = announcementOf(state, actionId);
  if (!announced) return 0;
  return conditionalStaticFor(state, announced, minion, field);
}

/**
 * The same sum against an announcement handed in rather than looked up.
 *
 * It exists so a PROSPECTIVE action can be priced — "what would this bleed
 * be worth if announced now" — without a second copy of these rules. The
 * caller synthesizes the announcement it is about to make, which is honest
 * because everything read here (kind, directedness, target, actor) is
 * fixed at announcement anyway (p. 25).
 */
export function conditionalStaticFor(
  state: GameState,
  announced: Extract<GameEvent, { type: "ActionAnnounced" }>,
  minion: MinionState,
  field: "stealth" | "intercept" | "bleed" | "strength" | "votes",
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  let total = 0;
  for (const c of conditionalsOn(state, minion, auras)) {
    if (c[field] === undefined) continue;
    if (conditionHolds(c, announced, minion, state)) total += c[field]!;
  }
  return total;
}

/** Every conditional static that applies to this minion: its own cards'
 *  and the auras that reach it. ONE list for both readers below, so an
 *  aura cannot reach the action read and miss the no-action one. */
function conditionalsOn(
  state: GameState,
  minion: MinionState,
  auras: readonly AuraInPlay[],
): ConditionalStatic[] {
  const out: ConditionalStatic[] = [];
  for (const p of minion.attached) {
    if (p.statics.conditional) out.push(...p.statics.conditional);
  }
  out.push(...auraConditionals(state, minion, auras));
  return out;
}

/**
 * The same sum with NO action in sight — for traits read outside one.
 * A static carrying any action condition correctly contributes nothing
 * here (docs/crypt-wave-1.md §2).
 */
export function conditionalStaticNoAction(
  state: GameState,
  minion: MinionState,
  field: "stealth" | "intercept" | "bleed" | "strength" | "votes" | "handSize" | "transfers",
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  let total = 0;
  for (const c of conditionalsOn(state, minion, auras)) {
    if (c[field] === undefined) continue;
    if (c.whileReady && !isReady(minion)) continue;
    if (conditionHolds(c, null, minion, state)) total += c[field]!;
  }
  return total;
}

/**
 * May `side` NOT strike "combat ends" now? The two bars every such strike
 * asks, from a card, a rider (Night Terrors, Shroud of Absence), or by hand
 * (docs/hand-play-design.md §9.5 step 4): a card on the opponent, and
 * Hunter's Mark's first round.
 */
export function combatEndsBarred(state: GameState, cf: CombatFrame, side: "acting" | "opposing"): boolean {
  const me = findMinion(state, side === "acting" ? cf.acting : cf.opposing);
  const foe = findMinion(state, side === "acting" ? cf.opposing : cf.acting);
  if (me && foe?.attached.some((p) => barsCombatEnds(p, me))) return true;
  return cf.noCombatEndsFirstRound[side] && cf.round === 1;
}

/**
 * Does this card on the OPPOSING minion bar `me` from striking "combat
 * ends"? Unconditional for Dog Pack; Faruq's form asks whether the card's
 * controller has corrupted the striker.
 *
 * "YOUR corruption counters" is the CARD's controller, which is not
 * always the bearer's (p. 16 — the `controllerOfEntry` reading).
 * docs/crypt-wave-5.md §3
 */
export function barsCombatEnds(entry: PermanentInPlay, me: MinionState): boolean {
  const bar = entry.statics.opposingCannotCombatEnds;
  if (bar === undefined || bar === false) return false;
  if (bar === true) return true;
  const owner = entry.controller;
  if (owner === undefined) return false;
  return (me.corruption?.[owner] ?? 0) > 0;
}

/** Does this block toll apply to `m`? "Minions without Oblivion", and
 *  "VAMPIRES must burn" (Stiff Contempt). */
export function owesBlockCost(
  c: Pick<ActionFrame["blockCosts"][number], "exemptDiscipline" | "kinds">,
  m: MinionState,
): boolean {
  if (c.exemptDiscipline && disciplinesOf(m)[c.exemptDiscipline]) return false;
  return !c.kinds || c.kinds.includes(m.kind);
}

export function currentStealth(state: GameState, actionId: ActionId): number {
  let stealth = 0;
  for (let i = actionLogStart(state, actionId); i < state.eventLog.length; i++) {
    const ev = state.eventLog[i]!;
    if (ev.type === "StealthModified" && ev.actionId === actionId) {
      stealth += ev.delta;
    }
  }
  // Statics on the acting minion's attached cards (an ally's own +1
  // stealth, Double Deuce) apply to its actions continuously.
  const announced = announcementOf(state, actionId);
  if (announced) {
    const acting = findMinion(state, announced.acting);
    if (acting) {
      for (const p of acting.attached) stealth += p.statics.stealth ?? 0;
      stealth += counterStealth(acting);
      // "…+1 stealth during diablerie actions" (Depravity), "−2 stealth
      // during bleed actions" (Codex) — signed, and conditioned on the
      // action (docs/conditional-statics-design.md §3).
      stealth += conditionalStatic(state, actionId, acting, "stealth");
      // "Assamites get +1 stealth when bleeding" (The Khabar: Community).
      if (announced.actionKind === "bleed") {
        stealth += auraBonus(state, acting, "bleedStealth");
        // "The attached minion gets -1 stealth when bleeding this reacting
        // vampire's controller" (Darksight). The bleed's target as it stands,
        // so a redirected bleed counts for the Methuselah it goes to.
        const af = state.frames.find((f) => f.kind === "action" && f.actionId === actionId);
        const target = af?.kind === "action" ? af.target : announced.target;
        for (const p of acting.attached) {
          const s = p.statics.stealthWhenBleeding;
          if (!s) continue;
          if (target === (findMinion(state, s.vampire)?.controller ?? s.seat)) stealth += s.amount;
        }
      }
      // "Sabbat vampires get −1 stealth during HUNT actions" (Festivo dello
      // Estinto) — written beside its sibling on purpose, and signed: this is
      // the first aura that makes an action EASIER to block.
      // docs/hunt-payouts-design.md §3
      if (announced.actionKind === "hunt") {
        stealth += auraBonus(state, acting, "huntStealth");
      }
      // "Minions get -1 stealth on directed actions" (National Guard
      // Support). Directedness as ANNOUNCED: a redirected bleed is still
      // directed. docs/keepers-of-tradition-design.md §2
      if (announced.directed) {
        stealth += auraBonus(state, acting, "directedStealth");
      }
    }
  }
  return stealth;
}

/** "Vampires with any hostage counters cannot be moved to the ready
 *  region or be diablerized" (Carver's Meat Packing). The counter is one
 *  card's, but the restriction is a general one the kernel has to ask
 *  about at the leave-torpor, rescue and diablerie option sites. */
/** "<clan> … do not hunt as normal" (Week of Nightmares) — an aura that
 *  takes the hunt action away rather than modifying it. */
export function auraBlocksHunt(state: GameState, minion: MinionState): boolean {
  // "The bearer cannot hunt" (Talbot's Chainsaw): a bar on a card ON the
  // minion, which `auraFlag` cannot see — it reads play areas only.
  // docs/equipment-rush-design.md §3
  if (bearerCannotHunt(minion)) return true;
  // "This vampire cannot hunt as normal" (Legacy of Caine): this hunt alone.
  if (minion.attached.some((p) => p.statics.cannotHuntAsNormal === true)) return true;
  return auraFlag(state, minion, "cannotHunt");
}

/** "The bearer cannot hunt" (Talbot's Chainsaw), "the attached vampire
 *  cannot hunt" (Pulled Fangs): a card ON the minion that bars EVERY hunt
 *  action — the basic one, a hunt action card (Psychophagia), a granted
 *  hunt (Week of Nightmares' steal) and Restricted Vitae's steal. Week of
 *  Nightmares' own aura says "do not hunt AS NORMAL" and keeps barring the
 *  basic hunt alone [LSJ 20090606], which is why the two are separate
 *  questions. Owner, 2026-12-13 (docs/brujah-antitribu-design.md §9.5 q. 1). */
export function bearerCannotHunt(minion: MinionState): boolean {
  return minion.attached.some((p) => p.statics.cannotHunt === true);
}

/** "Primogen cannot attempt political actions" (Beyond Reproach) — the
 *  political sibling of `auraBlocksHunt`. Written through the shared
 *  helper rather than beside it: the pair above and below this one drifted
 *  by exactly one filter the last time they were copied. */
export function auraBlocksPolitical(state: GameState, minion: MinionState): boolean {
  // "Bela cannot perform political actions": a bar on the minion's own
  // card, which `auraFlag` cannot see — `auraBlocksHunt`'s first line.
  // docs/malkavian-design.md §6.2
  if (minion.attached.some((p) => p.statics.cannotActPolitical === true)) return true;
  return auraFlag(state, minion, "cannotActPolitical");
}

/** "Sabbat vampires successfully hunting gain enough blood from the blood
 *  bank to reach full capacity" (Festivo dello Estinto) — the first POSITIVE
 *  reader of this helper, which is why it is no longer called `auraBlocks`:
 *  what it answers is "does a filtered aura set this flag for this minion",
 *  and the sect and clan filters are the whole point.
 *  docs/hunt-payouts-design.md §3 */
export function auraFillsHunt(state: GameState, minion: MinionState): boolean {
  return auraFlag(state, minion, "huntFill");
}

function auraFlag(
  state: GameState,
  minion: MinionState,
  key: "cannotHunt" | "cannotActPolitical" | "huntFill",
): boolean {
  for (const seat of state.seats) {
    for (const p of seat.permanents) {
      for (const aura of aurasOf(p)) {
        if (!aura[key]) continue;
        if (aura.scope === "controller" && minion.controller !== (p.controller ?? seat.id)) {
          continue;
        }
        if (!auraReaches(aura, minion)) continue;
        return true;
      }
    }
  }
  return false;
}

/**
 * "An action to enter combat": the test that starts a successful rush's
 * combat, and the exemption Enrage superior's toll grants. ONE predicate,
 * so the toll cannot exempt an action that never fights or charge one that
 * does. Only rush (a cardEffect with a minion target) enters combat; a
 * card that names a minion only for directedness says `noCombatOnSuccess`,
 * and a granted action with its own effect key resolves elsewhere.
 * docs/bearer-rush-grants-design.md §3
 */
export function entersCombat(a: {
  actionKind: ActionKind;
  targetMinion: MinionId | null;
  noCombatOnSuccess?: boolean;
  grantedEffect: { key: string } | null;
}): boolean {
  return (
    a.actionKind === "cardEffect" &&
    a.targetMinion !== null &&
    !a.noCombatOnSuccess &&
    (a.grantedEffect === null || a.grantedEffect.key === "enterCombat")
  );
}

/**
 * What "the same action" means for "…cannot perform the same action again
 * this turn" (Change of Target, Obedience, Delaying Tactics): the CARD's
 * name for an action a card announced, and the `ActionKind` otherwise.
 * Playing a different card is a different action; bleeding again is the
 * same one. docs/end-action-design.md §4
 */
export function actionKeyOf(af: ActionFrame): string {
  return af.card ? af.card.instance.name : af.actionKind;
}

/** May this minion perform an action with `key` right now? Reads both the
 *  per-minion bar and the seat-wide one (Delaying Tactics). */
export function canRepeatAction(
  state: GameState,
  m: MinionState,
  key: string,
): boolean {
  if ((m.cannotRepeat ?? []).includes(key)) return false;
  return !(getSeat(state, m.controller).cannotRepeat ?? []).includes(key);
}

/**
 * The windows an ability with NO PRINTED TIMING is offered in: the seat's
 * own master, minion and discard phases, plus any action's announce and
 * effects windows — the only ones a seat is asked in during somebody
 * else's turn (the Szczecin lesson). `turn.*` windows ask only the turn
 * seat, so the phases need no seat check here.
 *
 * Dreams of the Sphinx was the first to read it this way
 * (docs/temporary-hand-size-design.md §5); The Louvre and Hand
 * Intervention's Edge burn read the same list through this one helper
 * (docs/tremere-antitribu-design.md §10.3).
 */
export function noTimingWindow(window: string): boolean {
  return (
    window === "turn.master" ||
    window === "turn.minion" ||
    window === "turn.discard" ||
    window === "action.announce" ||
    window === "action.effects"
  );
}

/** Everything that has happened since the current turn began, oldest first:
 *  the record behind "each turn" limits and "after this turn ends". A query
 *  over the log, so there is nothing to reset. */
export function eventsThisTurn(state: GameState): GameEvent[] {
  const log = state.eventLog;
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i]!.type === "TurnBegan") return log.slice(i);
  }
  return [...log];
}

export function heldHostage(m: MinionState): boolean {
  return (m.counters?.["hostage"] ?? 0) > 0;
}

/** "Actions performed by vampires in torpor cost +N blood" (Torpid Blood),
 *  summed over the table's seat-level cards. The ONE read: the default
 *  leave-torpor's enumeration, the action cards' enumeration and the
 *  announcement stamp all ask here. docs/tremere-antitribu-design.md §9.3 */
export function torporActionTax(state: GameState): number {
  let n = 0;
  for (const s of state.seats) {
    for (const p of s.permanents) n += p.statics.torporActionTax ?? 0;
  }
  return n;
}

/** May take an action that is "only usable by a vampire in torpor"
 *  (Recure of the Homeland, Rapid Healing, Regeneration) — `canAct`'s twin
 *  for the one family of actions p. 34 lets a torpid vampire take. Unlocked
 *  unless the card prints "usable by a locked vampire"; `leavesTorpor` adds
 *  Carver's Meat Packing's bar on moving a hostage to the ready region.
 *  docs/tremere-antitribu-design.md §9.3 */
export function canActFromTorpor(
  m: MinionState,
  opts: { allowLocked: boolean; leavesTorpor: boolean },
): boolean {
  if (m.kind !== "vampire" || !m.inTorpor || m.cannotActThisTurn) return false;
  if (m.locked && !opts.allowLocked) return false;
  if (opts.leavesTorpor && heldHostage(m)) return false;
  return true;
}

/** "The attached vampire cannot commit diablerie" (Alastor) — asked at
 *  every site that OFFERS a diablerie: the built-in action, a card's
 *  diablerie action and the offer after a blocked leave-torpor. The
 *  options are gated, never the commit, so nothing is drawn that does
 *  nothing. docs/equipment-rush-design.md §3 */
export function cannotDiablerize(m: MinionState): boolean {
  return m.attached.some((p) => p.statics.cannotDiablerize === true);
}

/** "When any OLDER vampires are in torpor that \<this vampire\> may
 *  diablerize, he must attempt a diablerie action" (Phillipe Rigaud): is a
 *  diablerie of `victim` one that `m` owes? Whether he may take it is the
 *  option list's to say (`mandatoryDiableries`). The card excludes nobody's
 *  vampires, so his own controller's count (docs/sabbat-clans-design.md §5).
 *
 *  Only an older victim discharges it. The card says "a diablerie action"
 *  and could be read to allow a younger one, but the older vampire is what
 *  compels him, and "there is an opportunity for diablerie" until that one
 *  is taken [ANK 20211010]. */
export function owesDiablerie(m: MinionState, victim: MinionState): boolean {
  return m.attached.some((p) => p.statics.mustDiablerizeOlder === true) && capacityOf(victim) > capacityOf(m);
}

/** "Any vampire casting votes or ballots against this referendum burns N
 *  blood when the results are tallied": what a card played on it says
 *  (Cheval de Bataille), and what the calling vampire's own text says
 *  (Hartmut Stover). The tally charges it, and a vote's option names it. */
export function tallyTaxAgainst(state: GameState, rf: ReferendumFrame): number {
  const caller = rf.callingMinion ? findMinion(state, rf.callingMinion) : null;
  const own = caller?.attached.reduce((n, p) => n + (p.statics.tallyTaxAgainst?.blood ?? 0), 0) ?? 0;
  return (rf.againstBloodTaxAtTally ?? 0) + own;
}

/** The tag a slave's crypt entry carries: `slave:<clan>` ("Tremere
 *  slave.", p. 41). */
export const SLAVE_TAG_PREFIX = "slave:";

/** Every master trophy in play carries this tag (p. 9). */
export const TROPHY_TAG = "trophy";
/** A trophy on a vampire: "it cannot be awarded again" (p. 9). An
 *  unawarded one sits in its controller's play area with no effect. */
export const TROPHY_AWARDED_TAG = "trophyAwarded";

/** The clan a minion is a slave to (p. 41), or null for a free minion. */
export function slaveClanOf(m: MinionState): string | null {
  for (const p of m.attached) {
    const tag = p.tags.find((t) => t.startsWith(SLAVE_TAG_PREFIX));
    if (tag) return tag.slice(SLAVE_TAG_PREFIX.length);
  }
  return null;
}

/** "A slave cannot perform a directed action if their controller does not
 *  control a ready member of the specified clan" (p. 41). Derived on every
 *  read: a Tremere leaving play or going to torpor bars the slave at once.
 *  docs/hand-play-design.md §9.7 */
export function slaveBarred(state: GameState, m: MinionState): boolean {
  const clan = slaveClanOf(m);
  if (clan === null) return false;
  const seat = state.seats.find((s) => s.id === m.controller);
  return !(seat?.minions ?? []).some((x) => x.id !== m.id && x.clan === clan && isReady(x));
}

/** May this minion take no directed action now? A slave without a master, or
 *  "she cannot take directed actions" (Rabbat). THE one question, asked where
 *  the minion phase lists its actions. docs/red-list-design.md §8 */
export function directedActionsBarred(state: GameState, m: MinionState): boolean {
  return slaveBarred(state, m) || m.attached.some((p) => p.statics.cannotTakeDirectedActions === true);
}

/** "…pay half the cost rounded down of the equipment" (Alastor) — ONE
 *  place for the arithmetic, read where the fetch is offered and again
 *  where `playCardFromHand` pays it. docs/equipment-rush-design.md §3 */
export function halvedCost(c: { blood: number; pool: number }): { blood: number; pool: number } {
  return { blood: Math.floor(c.blood / 2), pool: Math.floor(c.pool / 2) };
}

/** "While the bearer is ready, this equipment cannot be moved or stolen"
 *  (Eye of Hazimel) — ONE question for the four paths that move equipment
 *  (a strike's steal, a granted steal, carrying gear, an auction), asked
 *  where each OFFERS the move. A bearer in torpor can lose it (§4).
 *  docs/equipment-rush-design.md §3 */
export function equipmentMovable(bearer: MinionState, p: PermanentInPlay): boolean {
  return !(p.statics.immovableWhileReady === true && isReady(bearer));
}

/**
 * May `to` take `p` off `from`? The one question for every move of
 * equipment between minions: the basic equip action (p. 20) and
 * Communal Haven: Cathedral (docs/brujah-camarilla-design.md §12).
 *
 * - It is EQUIPMENT in play: Living Manse and the other "does not count
 *   as equipment" locations carry no `equipment` tag.
 * - `from` may let it go (`equipmentMovable`, Eye of Hazimel).
 * - `to` can have equipment at all (`cannotBeEquipped`, Bone Shambler).
 * - "A minion can have only one": no second card with its key, counting
 *   `alsoKeys`, the keys of the other cards taken in the same action.
 *
 * The card's clan or Discipline requirement is NOT asked: it is for
 * playing the card, and moving it isn't playing it [ANK 20180719-3]
 * (owner, 2026-12-22). A card that names its bearer is used only by that
 * type of bearer (p. 41), which each card's own clauses ask.
 * docs/brujah-antitribu-design.md §10.6
 */
export function mayTakeEquipment(
  registry: HandlerRegistry,
  from: MinionState,
  p: PermanentInPlay,
  to: MinionState,
  alsoKeys: readonly string[] = [],
): boolean {
  if (!p.tags.includes("equipment") || !equipmentMovable(from, p)) return false;
  if (cannotBeEquipped(to, "equipment")) return false;
  const key = registry[p.card.name]?.exclusiveKey;
  if (key && (alsoKeys.includes(key) || to.attached.some((a) => a.tags.includes(key)))) return false;
  return true;
}

/**
 * "This ally cannot have or use equipment (or retainers)" (Bone Shambler,
 * Gravebound Drone). Read off the minion's OWN card text — an ally carries
 * it as a self-attached entry — so a piece of equipment already on some
 * other minion can never make this true by accident. A merged vampire's text
 * is on two cards (p. 37).
 *
 * `tags` are the incoming card's. He "can equip with an equipment that is a
 * location in play" (Beast, Enkidu) [LSJ 20050315]: such a card "does not
 * count as equipment while in play" (Living Manse).
 * docs/wraith-zombie-design.md §4, docs/sabbat-clans-design.md §8
 */
export function cannotBeEquipped(
  m: MinionState,
  kind: "equipment" | "retainer",
  tags: readonly string[] = [],
): boolean {
  if (kind === "equipment" && tags.includes("notEquipment")) return false;
  return m.attached.some((e) => {
    const st = isOwnCard(m, e.card.id) ? e.statics.cannotBeEquipped : undefined;
    return st !== undefined && (kind === "equipment" || st.retainers === true);
  });
}

/** The types that are "action cards": each is played as an action. */
const ACTION_CARD_TYPES: readonly PlayCostCardType[] = ["action", "politicalAction", "ally", "retainer", "equipment"];
export const playedAsAction = (types: readonly PlayCostCardType[]): boolean =>
  types.some((t) => ACTION_CARD_TYPES.includes(t));

/**
 * The card on this minion that stops it from playing a card of these types,
 * or null: "cannot recruit allies or employ retainers" (Depravity), "cannot
 * play action cards" (Beast). `types` are what the card is played as
 * (`CardHandler.costTypes` with a mode), so the combat half of an
 * Action/Combat card stays playable [PIB 20150924-2]. Asked once, where the
 * engine collects every play (`handlerOptions`), so a new card type or a
 * bespoke handler can't miss it. docs/sabbat-clans-design.md §8
 */
export function playBar(m: MinionState, types: readonly PlayCostCardType[]): PermanentInPlay | null {
  return (
    m.attached.find(
      (p) =>
        (p.statics.cannotPlayCardTypes ?? []).some((t) => types.includes(t)) ||
        (p.statics.cannotPlayActionCards === true && playedAsAction(types)),
    ) ?? null
  );
}

/** The minions `seat` may put a location on when they take control of it:
 *  any of theirs [RTR 19960112], but not one that would then have two of
 *  an "only one" card (Living Manse). */
export function locationBearers(
  state: GameState,
  registry: HandlerRegistry,
  p: PermanentInPlay,
  seat: SeatId,
): MinionState[] {
  const key = registry[p.card.name]?.exclusiveKey;
  return getSeat(state, seat).minions.filter(
    (m) => key === undefined || !m.attached.some((a) => a !== p && a.tags.includes(key)),
  );
}

/**
 * The master: Discipline cards that `side`'s strike could steal from the
 * opposing VAMPIRE (Absorb the Mind). Not one that couldn't be played on the
 * thief, such as one for a Discipline they have at superior
 * [LSJ 20011205-2]. Asked for the question, its options, and the move.
 * docs/lasombra-design.md §8.7
 */
export function stealableMasters(
  state: GameState,
  registry: HandlerRegistry,
  cf: CombatFrame,
  side: "acting" | "opposing",
): PermanentInPlay[] {
  const thief = findMinion(state, side === "acting" ? cf.acting : cf.opposing);
  const victim = findMinion(state, side === "acting" ? cf.opposing : cf.acting);
  if (!thief || victim?.kind !== "vampire") return [];
  return victim.attached.filter(
    (p) =>
      p.tags.includes("discipline") &&
      registry[p.card.name]?.couldBePutOn?.(state, thief.controller, thief.id) === true,
  );
}

/**
 * Every location a Methuselah controls: in their play area, and on a
 * minion (Palatial Estate, Pier 13: "represents a location and does not
 * count as equipment while in play"). One question, because the readers
 * that asked only `seat.permanents` could not steal, burn or count the
 * second kind [RTR 19960112]. docs/brujah-antitribu-design.md §10.6
 */
export function locationsOf(state: GameState, seatId: SeatId): PermanentInPlay[] {
  const out: PermanentInPlay[] = [];
  for (const s of state.seats) {
    for (const p of s.permanents) {
      if ((p.controller ?? s.id) === seatId && p.tags.includes("location")) out.push(p);
    }
    for (const m of s.minions) {
      for (const p of m.attached) {
        if (p.tags.includes("location") && (p.controller ?? s.id) === seatId) out.push(p);
      }
    }
  }
  return out;
}

/** "A minion with one or more stun counters does not unlock as normal at
 *  the beginning of their controller's unlock phase" (owner ruling
 *  2026-08-31, docs/stun-design.md). Read by the unlock sweep; nothing
 *  else needs it, because a stunned minion is locked and `canAct` /
 *  `canReact` already gate on that. */
export function stunned(m: MinionState): boolean {
  return (m.counters?.["stun"] ?? 0) > 0;
}

/**
 * The printed SUB-TYPE of a minion — "wraith", "zombie", "ghoul",
 * "mortal". An ally carries its own card text into play as a SELF-attached
 * entry (`card.id === minion.id`), so its tags live there.
 *
 * Reading every attached entry would be wrong: a ghoul RETAINER employed
 * by a wraith would make the wraith a ghoul. A vampire has no self entry
 * and so has no sub-type, which is what every "non-wraith non-zombie"
 * filter wants.
 *
 * "Wraith" and "zombie" appear NOWHERE in the rulebook — like "ghoul",
 * they are printed words other cards filter on, with no rules of their
 * own. docs/wraith-zombie-design.md §1
 *
 * A merged vampire has the text of both its cards (p. 37), so both count.
 */
export function minionTags(m: MinionState): string[] {
  return ownEntries(m).flatMap((e) => e.tags);
}

/** Does this minion print any of these sub-types? */
export function minionHasTag(m: MinionState, ...tags: string[]): boolean {
  const mine = minionTags(m);
  return tags.some((t) => mine.includes(t));
}

/** "a wraith or zombie ally you control" — the gate's whole vocabulary. */
export function isUndeadAlly(m: MinionState): boolean {
  return m.kind === "ally" && minionHasTag(m, "wraith", "zombie");
}

/**
 * The key two vampires must share for their titles to contest (p. 18),
 * or null for a title that is not unique.
 *
 * The rulebook names three different shapes of uniqueness and this is all
 * three, which is why it is a key rather than a boolean:
 *
 *  - **city titles** — "the title of prince is associated with a
 *    particular city and can be contested by another vampire who claims
 *    ANY title to the same city" (p. 39), and archbishop is ruled the
 *    same way (p. 41), with baron contested by "prince, archbishop, or
 *    baron of the same city" (p. 40). All three therefore key on the CITY
 *    alone, so a prince and a baron of one city do contest.
 *  - **justicar and Inner Circle** — "each clan's justicar and Inner
 *    Circle titles are unique … and can only be held by vampires of that
 *    clan" (p. 41): the key is the title plus the clan.
 *  - **regent** — "the title of regent is unique" (p. 42), full stop.
 *
 * "The title of primogen is not unique and cannot be contested" (p. 41),
 * and the same is said of bishop, cardinal, priscus and magaji (p. 42) —
 * those answer null and never contest.
 */
/**
 * The blood a vampire pays to keep contesting a title: "The cost to contest
 * a title is 1 blood, which is paid by the vampire" (p. 18), plus "+1 blood
 * unless you have the Edge" (Vasily). THE one price — the option that
 * offers to pay and the payment both read it, so they cannot disagree.
 * A vampire in torpor cannot contest at all — "Only ready vampires can
 * contest titles. Vampires in torpor must yield" (p. 18) — so the
 * surcharge is never asked of one. docs/first-blood-toreador-design.md §1
 */
export function titleContestBloodCost(state: GameState, m: MinionState): number {
  if (!isReady(m) || state.edge === m.controller) return 1;
  return 1 + m.attached.reduce((n, p) => n + (p.statics.contestSurchargeUnlessEdge ?? 0), 0);
}

/**
 * "Frenzy cards cannot be played on him" (Gotsdam) — THE one question every
 * frenzy-card target list asks: a combat card aimed at a combatant, an
 * action card put on a vampire, a minion chosen for Bloodlust, the vampire
 * Deep Song enters combat with. A passive vampire ability, so it applies
 * in torpor too [LSJ 20011022] (docs/ready-only-audit-design.md).
 * docs/keepers-of-tradition-design.md §1
 */
export function barsFrenzyCards(m: MinionState): boolean {
  return m.attached.some((p) => p.statics.noFrenzyCards === true);
}

/**
 * The minions that a frenzy card is being played on: "any frenzy card that
 * targets/selects/chooses/affects the minion when played, is considered being
 * played on the minion" [LSJ 20051113]. The one question that every "cancel a
 * frenzy card as it is played on …" asks. None for a card that isn't a frenzy
 * at the mode played, or that is canceled already.
 *
 * - An ACTION card names its minions as it's played: the vampire that Enrage
 *   goes on, the one that superior Deep Song enters combat with, any minion
 *   that Bloodlust chooses (owner ruling 2026-10-28,
 *   docs/bearer-rush-grants-design.md §5). All are fixed before the as-played
 *   window opens (p. 25).
 * - A MASTER has no playing minion, and names the vampire it's put on
 *   (Rötschreck, Frenzy). docs/commons-design.md §4.1
 * - Any other card is used on the opposing minion (Terror Frenzy) or on the
 *   one that plays it (Rage of Apedemak, Devil-Channel: Throat), as
 *   `frenzyOnOpponent` says. docs/round-recurring-combat-design.md §6
 */
export function frenzyPlayedOn(state: GameState, play: CardPlayFrame): MinionState[] {
  if (!play.isFrenzy || play.canceled) return [];
  let ids: MinionId[];
  if (play.asAction || play.minion === null) {
    ids = [play.params["target"] ?? "", ...(play.params["chosen"] ?? "").split(",")];
  } else if (play.frenzyOnOpponent) {
    const cf = [...state.frames].reverse().find((f) => f.kind === "combat");
    ids = cf?.kind === "combat" ? [play.minion === cf.acting ? cf.opposing : cf.acting] : [];
  } else {
    ids = [play.minion];
  }
  return [...new Set(ids)].map((id) => findMinion(state, id)).filter((m): m is MinionState => m !== null);
}

/**
 * "Contracts cannot be placed on Iliana": the one question that every
 * contract's target list asks. A passive vampire ability, so it applies in
 * torpor too [LSJ 20011022]. docs/anarchs-design.md §8.3
 */
export function barsContracts(m: MinionState): boolean {
  return m.attached.some((p) => p.statics.noContracts === true);
}

/**
 * "Any vampire contesting Rafael's title must yield during their unlock
 * phase" (Rafael de Corazon, Hardestadt): does some RIVAL claiming the same
 * title as `m` force `m` to yield? A passive vampire ability, so a torpid
 * Rafael still forces it [LSJ 20011022]. He still yields his OWN contest
 * in his own unlock phase (p. 18), so whichever unlock phase comes first
 * settles it. docs/keepers-of-tradition-design.md §3
 */
export function forcesTitleYield(state: GameState, m: MinionState): boolean {
  const key = titleContestKey(m);
  if (key === null) return false;
  return state.seats.some(
    (s) =>
      !s.ousted &&
      s.minions.some(
        (x) =>
          x.id !== m.id &&
          titleContestKey(x) === key &&
          x.attached.some((p) => p.statics.rivalsMustYieldTitle === true),
      ),
  );
}

/**
 * "The bearer cannot have or be the target of cards requiring Malkavian,
 * Malkavian antitribu, Dementation or Serpentis (any of these are burned)"
 * (Martinelli's Ring). THE one question: does a card in play on `m` bar a
 * card with these requirements? Equipment, not a vampire ability, so it
 * holds in torpor too. docs/keepers-of-tradition-design.md §3
 */
export function bearerBarsCard(m: MinionState, req: CardRequirement | undefined): boolean {
  if (!req || (req.clans.length === 0 && req.disciplines.length === 0)) return false;
  return m.attached.some((p) => {
    const bar = p.statics.barsCardsRequiring;
    if (!bar) return false;
    return (
      req.clans.some((c) => bar.clans.includes(c)) ||
      req.disciplines.some((d) => bar.disciplines.includes(d.toLowerCase()))
    );
  });
}

/** What makes this vampire's title unique, or null: the key of a title
 *  contest (p. 18). A dormant title claims nothing (p. 39). */
export function titleContestKey(m: MinionState): string | null {
  const title = effectiveTitle(m);
  return claimKey(m, m.titleContest ?? (title === null ? null : { title, city: m.titleCity }));
}

/** The key that a DORMANT title would claim, so that the contest sweep can
 *  see that somebody else claims it: "if their title is contested, they
 *  immediately yield the old title" (p. 39). Null for a title in force. */
export function dormantTitleKey(m: MinionState): string | null {
  if (m.titleContest !== undefined || m.title === null || effectiveTitle(m) !== null) return null;
  return claimKey(m, { title: m.title, city: m.titleCity });
}

/** Does `m`'s own Methuselah already have a vampire who claims `title`, if
 *  `m` gained it? Two of one Methuselah's vampires do contest a title
 *  (p. 18), so it's legal, and worth nothing. */
export function claimedAtHome(state: GameState, m: MinionState, title: VampireTitle): boolean {
  const key = claimKey(m, { title });
  return key !== null && getSeat(state, m.controller).minions.some((x) => titleContestKey(x) === key);
}

function claimKey(m: MinionState, claim: { title: VampireTitle; city?: string | undefined } | null): string | null {
  if (!claim) return null;
  switch (claim.title) {
    case "prince":
    case "baron":
    case "archbishop":
      // No city printed means nothing to contest OVER — the pool has no
      // such card, but a fixture can build one and it must not collide
      // with every other untitled-city claim.
      return claim.city ? `city:${claim.city.toLowerCase()}` : null;
    case "justicar":
    case "innerCircle":
    // "Clan kholo titles … each is unique to that clan" (p. 40).
    case "kholo":
      return m.clan ? `${claim.title}:${m.clan.toLowerCase()}` : null;
    case "regent":
      return "regent";
    default:
      return null;
  }
}

/**
 * "Another copy of this ally you control" (Bone Shambler, Gravebound
 * Drone). A minion already knows its own name, so this is a QUERY over
 * state that exists rather than a new field — the same shape as game-wide
 * uniqueness reading the event log. docs/wraith-zombie-design.md §3
 */
export function otherCopies(state: GameState, self: MinionState): MinionState[] {
  const seat = state.seats.find((s) => s.id === self.controller);
  if (!seat) return [];
  return seat.minions.filter((m) => m.name === self.name && m.id !== self.id);
}

/** Where this action's announcement sits in the log, or -1 (a blood hunt
 *  announces none). Read from the newest event back: the action asked about
 *  is nearly always the latest one, and the log only ever grows. An action
 *  id is minted once, so there is at most one match. */
function announcedAt(state: GameState, actionId: ActionId): number {
  for (let i = state.eventLog.length - 1; i >= 0; i--) {
    const ev = state.eventLog[i]!;
    if (ev.type === "ActionAnnounced" && ev.actionId === actionId) return i;
  }
  return -1;
}

/** This action's announcement event, or null if it has none. */
function announcementOf(
  state: GameState,
  actionId: ActionId,
): Extract<GameEvent, { type: "ActionAnnounced" }> | null {
  const ev = state.eventLog[announcedAt(state, actionId)];
  return ev?.type === "ActionAnnounced" ? ev : null;
}

/** The first log index that can name this action. The id is minted for the
 *  announcement and first reaches a frame after it, so nothing earlier in
 *  the log can carry it; with no announcement, the whole log is read. */
function actionLogStart(state: GameState, actionId: ActionId): number {
  return Math.max(0, announcedAt(state, actionId));
}

/** The minion performing this action, from the announcement event. */
export function actingMinionOf(state: GameState, actionId: ActionId): MinionState | null {
  const announced = announcementOf(state, actionId);
  return announced ? findMinion(state, announced.acting) : null;
}

/**
 * Does this blocker fall under an "allies and younger vampires" clause?
 *
 * **The English "and" is a UNION.** "Allies **and** younger vampires get
 * −1 intercept" names two sets and applies to both, so a minion qualifies
 * by matching `kinds` OR by being younger than `youngerThan` — reading it
 * as an intersection would make the clause mean "younger allies", which
 * is not what any of the three cards printing it say.
 * docs/opposing-statics-design.md §1
 */
export function blockerMatchesFilter(
  blocker: MinionState,
  actor: MinionState | null,
  filter: {
    kinds?: MinionState["kind"][];
    youngerThan?: MinionId;
    sects?: string[];
    clans?: string[];
    /** Narrows `youngerThan` rather than adding to the union: "younger
     *  SABBAT vampires" (Lucita). */
    youngerSects?: string[];
  },
): boolean {
  if ((filter.kinds ?? []).includes(blocker.kind)) return true;
  // "TZIMISCE get −1 intercept against Rutor" — a fourth arm.
  if (blocker.clan !== null && (filter.clans ?? []).includes(blocker.clan)) return true;
  // "ANARCHS get −1 intercept during this action" (Fiendish Tongue) — a
  // third arm of the same union.
  if (blocker.sect !== null && (filter.sects ?? []).includes(blocker.sect)) return true;
  if (filter.youngerThan !== undefined) {
    const older = actor && actor.id === filter.youngerThan ? actor : null;
    // "Younger" compares DERIVED capacity, so a granted point counts.
    const ofSect =
      !filter.youngerSects || (blocker.sect !== null && filter.youngerSects.includes(blocker.sect));
    if (older && ofSect && blocker.kind === "vampire" && capacityOf(blocker) < capacityOf(older)) {
      return true;
    }
  }
  return false;
}

/** What `currentIntercept` reads about the ACTION, the same for every
 *  blocker: its announcement, its acting minion, the intercept changes
 *  logged against it, and the auras on the table. `blockOptions` asks about
 *  every minion a seat has, so it reads this once. Like `aurasInPlay`, a
 *  snapshot for one read-only pass, never kept across an event. */
export interface ActionRead {
  announced: Extract<GameEvent, { type: "ActionAnnounced" }> | null;
  actor: MinionState | null;
  interceptEvents: ReadonlyArray<
    Extract<GameEvent, { type: "InterceptModified" | "ActionInterceptModified" }>
  >;
  auras: readonly AuraInPlay[];
}

export function readAction(state: GameState, actionId: ActionId): ActionRead {
  const announced = announcementOf(state, actionId);
  const interceptEvents: Array<ActionRead["interceptEvents"][number]> = [];
  for (let i = actionLogStart(state, actionId); i < state.eventLog.length; i++) {
    const ev = state.eventLog[i]!;
    if (
      (ev.type === "InterceptModified" || ev.type === "ActionInterceptModified") &&
      ev.actionId === actionId
    ) {
      interceptEvents.push(ev);
    }
  }
  return {
    announced,
    actor: announced ? findMinion(state, announced.acting) : null,
    interceptEvents,
    auras: aurasInPlay(state),
  };
}

export function currentIntercept(
  state: GameState,
  actionId: ActionId,
  minion: MinionId,
  read: ActionRead = readAction(state, actionId),
): number {
  let intercept = 0;
  // Statics from attached permanents (Sport Bike) apply continuously. The
  // minion can be gone (a blocker burned mid-action) — its attachments
  // went with it, and the event-log part below still holds.
  const holder = findMinion(state, minion);
  for (const p of holder?.attached ?? []) {
    intercept += p.statics.intercept ?? 0;
  }
  // "+1 intercept during actions directed at their controller" (Abbot),
  // "…during bleed actions directed at you" (Guardian Angel) — unlike the
  // unconditional statics above, these need to know what the action IS,
  // which this function did not previously ask (§3).
  if (holder && read.announced) {
    intercept += conditionalStaticFor(state, read.announced, holder, "intercept", read.auras);
  }
  // "Allies and younger vampires get −1 intercept against this Anarch"
  // (Stolen Police Cruiser) — a PERSISTENT penalty on the ACTING minion,
  // so it holds for every action they take. The action-scoped twin is
  // the event below; both go through `blockerMatchesFilter`.
  const actor = read.actor;
  if (holder && actor) {
    for (const p of actor.attached) {
      const pen = p.statics.opposingInterceptPenalty;
      if (!pen || (pen.bearerSect !== undefined && actor.sect !== pen.bearerSect)) continue;
      if (
        blockerMatchesFilter(holder, actor, {
          ...(pen.kinds ? { kinds: pen.kinds } : {}),
          ...(pen.younger ? { youngerThan: actor.id } : {}),
          ...(pen.clans ? { clans: pen.clans } : {}),
          ...(pen.youngerSects ? { youngerSects: pen.youngerSects } : {}),
        })
      ) {
        intercept -= pen.amount;
      }
    }
  }
  for (const ev of read.interceptEvents) {
    if (ev.type === "InterceptModified" && ev.minion === minion) {
      intercept += ev.delta;
    }
    // "Minions get -1 intercept" (Unthinkable Humiliation superior) — one
    // event covering every minion, rather than one per minion, so a minion
    // that enters the action later is covered too. `appliesTo` narrows it
    // to one kind ("ALLIES get -1 intercept", Obedient Flesh).
    if (ev.type === "ActionInterceptModified") {
      const kind = holder?.kind;
      if (ev.filter) {
        // "Allies AND younger vampires" — a union (see the event's note).
        //
        // The yardstick for "younger" is usually the acting minion, but
        // need not be: Zapaderin measures against the minion that PLAYED
        // it, who is explicitly not the actor. Resolve whoever the filter
        // names, falling back to the actor — `blockerMatchesFilter` only
        // compares, so it cannot look anyone up itself.
        const ref =
          ev.filter.youngerThan !== undefined
            ? (findMinion(state, ev.filter.youngerThan) ?? actor)
            : actor;
        if (holder && blockerMatchesFilter(holder, ref, ev.filter)) {
          intercept += ev.delta;
        }
      } else if (!ev.appliesTo || ev.appliesTo === kind) {
        // "Minions WITHOUT Necromancy or Obtenebration" (Acheron Vortex).
        const exempt =
          holder !== undefined &&
          holder !== null &&
          (ev.exemptDisciplines ?? []).some((disc) => disciplinesOf(holder)[disc]);
        if (!exempt) intercept += ev.delta;
      }
    }
  }
  return intercept;
}

/** What this minion must burn to attempt to block (docs/block-tax-design.md)
 *  — the sum of the action's block costs it is not exempt from. `null` means
 *  it cannot pay at all, and so cannot attempt the block: an ally facing a
 *  cost payable only in blood, or a minion without the counters. */
/**
 * "Rescuing a non-Tremere vampire from torpor costs this Salubri -N blood"
 * (Saulot's Healing Touch) — the discount an actor's cards in play give to
 * their share of the 2-blood rescue cost, and the blood the rescued
 * vampire gains on success.
 *
 * Read at BOTH the enumeration site (so an actor who could not otherwise
 * afford the split is offered it) and the payment site, which is why it
 * lives here rather than inline.
 */
export function rescueDiscountFor(
  actor: MinionState,
  victim: MinionState,
): { discount: number; bonusBlood: number } {
  let discount = 0;
  let bonusBlood = 0;
  for (const p of actor.attached) {
    const rd = p.statics.rescueDiscount;
    if (!rd) continue;
    if (rd.notClan !== undefined && victim.clan === rd.notClan) continue;
    discount += rd.amount;
    bonusBlood += rd.bonusBlood ?? 0;
  }
  return { discount, bonusBlood };
}

/**
 * The blood that rescuing `victim` costs before any discount: 2 for the
 * default action (p. 23), none for a card that says "rescue a vampire"
 * [ANK 20181017], plus what the victim's own ability adds ("Rescuing
 * Mitchell from torpor costs +1 blood"). For the default action, the two
 * vampires split this total as they like, because a change to the cost
 * "applies to the action, regardless of who pays" [PIB 20110918]. An
 * action card's cost is the acting vampire's alone. The one helper for the
 * offer, the gate, the announcement and the price on a card.
 * docs/lasombra-design.md §8.2
 */
export function rescuePrice(victim: MinionState, by: "default" | "card"): number {
  let n = by === "default" ? 2 : 0;
  for (const p of victim.attached) n += p.statics.rescueSurcharge ?? 0;
  return n;
}

/**
 * The blood a rescue costs its ACTOR: their share of `rescuePrice`, less
 * `rescueDiscountFor`, plus
 * "rescuing an older vampire from torpor costs +N blood" (Torpid Blood).
 * Older is greater capacity. Read by both enumerators, the action toll's
 * gate, and the payment. docs/tzimisce-design.md §8.7
 */
export function rescueActorPays(
  state: GameState,
  actor: MinionState,
  victim: MinionState,
  fromActor: number,
): number {
  let tax = 0;
  if (capacityOf(victim) > capacityOf(actor)) {
    for (const s of state.seats) for (const p of s.permanents) tax += p.statics.olderRescueTax ?? 0;
  }
  return Math.max(0, fromActor - rescueDiscountFor(actor, victim).discount) + tax;
}

/**
 * "While \<this vampire\> is ready, minions must burn the top card of
 * their library to attempt to block \<tagged\> allies" (Parijat) — how
 * many cards a blocker owes to attempt a block on `actor`.
 *
 * Unlike `PermanentStatics.blockToll`, which rides on the minion being
 * blocked, this is radiated at the WHOLE TABLE and conditioned on who is
 * ACTING — so it is found by scanning ready minions rather than by
 * reading the actor's own attachments. Derived on every read: "while
 * \<they\> are ready" stops holding the moment they go to torpor.
 * docs/crypt-wave-7.md §6
 */
export function libraryBlockToll(state: GameState, actor: MinionState): number {
  let n = 0;
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (!isReady(m)) continue;
      for (const p of m.attached) {
        const g = p.statics.globalBlockToll;
        if (!g) continue;
        if (g.actorTags.some((t) => minionHasTag(actor, t))) n += 1;
      }
    }
  }
  return n;
}

export function blockTollFor(
  af: ActionFrame,
  minion: MinionState,
  /** The acting minion, when the caller has it: "vampires attempting to
   *  block THE ATTACHED VAMPIRE burn 1 blood" (Archon) is a persistent
   *  toll carried by a card on the actor, not by this action.
   *  docs/opposing-statics-design.md §2 */
  actor?: MinionState | null,
  /** Needed only for a toll radiated at the WHOLE TABLE rather than
   *  carried by the minion being blocked (Parijat), which is the one kind
   *  that cannot be found from `af` and `actor` alone.
   *  docs/crypt-wave-7.md §6 */
  state?: GameState,
): number | null {
  // "While Parijat is ready, minions must BURN THE TOP CARD OF THEIR
  // LIBRARY to attempt to block <tagged> allies" — a third currency, and
  // a blocker with no library simply cannot pay it.
  if (
    state &&
    actor &&
    getSeat(state, minion.controller).library.length === 0 &&
    libraryBlockToll(state, actor) > 0
  ) {
    return null;
  }
  let toll = 0;
  const costs: ActionFrame["blockCosts"] = [
    ...af.blockCosts,
    ...(actor?.attached ?? []).flatMap((p) => {
      const t = p.statics.blockToll;
      if (!t) return [];
      // "Minions with 1 or more of YOUR corruption counters must burn 1
      // blood or life to attempt to block Sergio" — "your" is the CARD's
      // controller, which is not always the bearer's (p. 16).
      if (t.yourCorruption) {
        const owner = p.controller ?? actor?.controller;
        if (owner === undefined || (minion.corruption?.[owner] ?? 0) < 1) return [];
      }
      // "YOUNGER vampires must burn 1 blood" (Kamiri wa Itherero).
      if (t.younger && actor && capacityOf(minion) >= capacityOf(actor)) return [];
      return [{ ...t, source: p.card.name }];
    }),
  ];
  for (const c of costs) {
    // "VAMPIRES must burn 1 blood to attempt to block" — checked BEFORE
    // the allies-cannot-pay-blood rule below, or a vampires-only toll
    // would bar allies from blocking instead of leaving them alone.
    if (!owesBlockCost(c, minion)) continue;
    // Allies hold life, not blood (p. 22): a cost printed as "1 blood" is
    // one they cannot pay, which is what "allies cannot burn blood" on
    // Where the Veil Thins spells out.
    if (minion.kind === "ally" && c.payWith === "blood") return null;
    toll += c.amount;
  }
  return minion.blood >= toll ? toll : null;
}

// ---------------------------------------------------------------------------
// Play cost (docs/play-cost-design.md)
// ---------------------------------------------------------------------------

/** What `playCostFor` needs to know about the card being priced. All of
 *  it is denormalized onto the handler already, so this is a plain
 *  description rather than a registry lookup. */
export interface PricedCard {
  name: string;
  bloodCost: number;
  poolCost: number;
  /** Every printed type the card carries, plus "strike" when the chosen
   *  mode sets a strike. */
  types: PlayCostCardType[];
  /** Disciplines the chosen mode requires (`requiresDisciplines`). */
  requires: string[];
  /** Clans the card requires (`requiresClans`) and printed sub-type tags
   *  (`permanentTags`) — "a GHOUL ally requiring a TZIMISCE" (Szlachta
   *  Assistant). Optional, so every existing caller is untouched.
   *  docs/retainer-wave-design.md §4 */
  requiresClans?: string[];
  tags?: string[];
  /** The titles the card requires (`requiresTitles`), for a vampire that pays
   *  to meet them (Matteus). */
  requiresTitles?: VampireTitle[];
  /** "Minion cards that CHANGE THE TARGET OF A BLEED" (Narrow Minds) —
   *  what the card does, not what it is. docs/events-design.md §3 */
  redirectsBleed?: boolean;
  /** Does the CHOSEN MODE require a Discipline at the superior level?
   *  (The Slow Withering.) docs/gehenna-taxes-design.md §2 */
  requiresSuperior?: boolean;
}

/**
 * `costTypes` for a Modifier/Reaction card whose mode doesn't say which half
 * it is (Mob Rule): an action modifier when the acting minion plays it, and
 * a reaction when anyone else does (p. 12), never both [PIB 20150924-2]. In
 * a referendum the acting minion is its caller. With no minion, or outside
 * both, the types stand as they are. docs/tzimisce-design.md §1, wave E2
 *
 * A Combat/Reaction card (Reform Body) is a combat card while a combat is
 * under way, when nothing else can be played (p. 28), and a reaction
 * otherwise.
 */
export function typesAsPlayed(
  state: GameState,
  types: PlayCostCardType[],
  minion: MinionId | null,
): PlayCostCardType[] {
  if (types.includes("combat") && types.includes("reaction")) {
    const not = state.frames.some((f) => f.kind === "combat") ? "reaction" : "combat";
    return types.filter((t) => t !== not);
  }
  if (minion === null || !types.includes("actionModifier") || !types.includes("reaction")) return types;
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind !== "action" && f.kind !== "referendum") continue;
    const acting = f.kind === "action" ? f.acting : (f.callingMinion ?? null);
    const not = acting === minion ? "reaction" : "actionModifier";
    return types.filter((t) => t !== not);
  }
  return types;
}

/**
 * The combat as it prices a play that USES an optional reducer (Inner
 * Essence): the same frame with those modifiers in force. "Optional cost
 * reducers can be used when the card is played" (p. 8), so the player is
 * offered both prices. The one place that turns the option on, for the offer
 * and for the payment. docs/tzimisce-design.md §8.4
 */
export function withCostCredit(cf: CombatFrame): CombatFrame {
  return {
    ...cf,
    playCostMods: cf.playCostMods.map((mod) => {
      const { optional: _used, ...inForce } = mod;
      return inForce;
    }),
  };
}

/** Collect every play-cost modifier currently in force for `minion`. */
export function activePlayCostMods(
  state: GameState,
  minion: MinionState | null,
  af: ActionFrame | null,
  cf: CombatFrame | null,
  /** The minion the card being played TARGETS, if any — a different
   *  question from who pays (design §2). A list when the card names more
   *  than one (Blind Spot). */
  target?: MinionId | readonly MinionId[] | null,
  /** The Methuselah playing the card, for `controllerOnly` modifiers. */
  payerSeat?: SeatId | null,
): PlayCostMod[] {
  const targets = target == null ? [] : typeof target === "string" ? [target] : target;
  const mods: PlayCostMod[] = [...(af?.playCostMods ?? []), ...(cf?.playCostMods ?? [])].filter(
    // "…costs the OPPOSING vampire +1 blood" (Terror Frenzy superior):
    // a frame-scoped modifier can name exactly one payer. An optional one
    // prices nothing until the play uses it (`withCostCredit`).
    (mod) => mod.optional === undefined && (mod.minionId === undefined || mod.minionId === minion?.id),
  );
  /** "…while this Anarch is acting, attempting to block or in combat"
   *  (Libertas). */
  const engaged = (id: MinionId): boolean =>
    af?.acting === id ||
    af?.blockedBy === id ||
    cf?.acting === id ||
    cf?.opposing === id;
  // Cards in play radiate theirs. A modifier can name the bearer or
  // everyone BUT the bearer (Libertas charges "other minions"), so every
  // seat's cards are scanned, not just the playing minion's.
  for (const seat of state.seats) {
    // A modifier a Methuselah is holding, belonging to no frame and no
    // card in play — the card that granted it burned itself to do so
    // (Szlachta Assistant). It charges only its own seat.
    if (payerSeat === undefined || payerSeat === seat.id) {
      mods.push(...(seat.playCostMods ?? []));
    }
    for (const p of seat.permanents) {
      if (p.statics.playCostMod === undefined) continue;
      for (const mod of playCostModsOf(p.statics.playCostMod)) {
        // A seat-level location has no bearer, so a bearer-scoped modifier
        // can never come from one, and neither can a target-scoped one.
        if (mod.minions === "bearer" || mod.onTarget) continue;
        if (mod.controllerOnly && payerSeat !== undefined && payerSeat !== seat.id) continue;
        // "…cost LASOMBRA 1 fewer blood" (the Path masters): no "you", so
        // the clan's vampires under any Methuselah pay less.
        if (
          mod.payerClan !== undefined &&
          !(minion?.kind === "vampire" && minion.clan != null && mod.payerClan.includes(minion.clan))
        ) {
          continue;
        }
        mods.push(mod);
      }
    }
    for (const m of seat.minions) {
      if (!m.attached.some((p) => p.statics.playCostMod !== undefined)) continue;
      const attachedMods = m.attached.flatMap((p) => playCostModsOf(p.statics.playCostMod).map((mod) => ({ p, mod })));
      for (const { p, mod } of attachedMods) {
        if (mod.minions === "bearer" && m.id !== minion?.id) continue;
        if (mod.minions === "others" && m.id === minion?.id) continue;
        if (mod.whileBearerEngaged && !engaged(m.id)) continue;
        // "Strike cards cost THE OPPOSING MINION +1 blood" (Djeneba,
        // Algirdas) — the payer is whoever is fighting the bearer right
        // now, read off the live frame rather than stored.
        if (mod.opposingBearer) {
          if (!cf || !minion) continue;
          const other = cf.acting === m.id ? cf.opposing : cf.opposing === m.id ? cf.acting : null;
          if (other !== minion.id) continue;
          // "…opposing YOUNGER vampires": derived capacity on both sides,
          // so a granted point counts.
          if (mod.opposingBearer.youngerOnly) {
            if (minion.kind !== "vampire" || capacityOf(minion) >= capacityOf(m)) continue;
          }
        }
        // "…targeting THIS minion" (Secure Haven, Villein's self-clause):
        // keyed to what the card being played aims at, not to who pays.
        if (mod.onTarget && !targets.includes(m.id)) continue;
        // "…cost YOU +1 pool" (Villein) — the card's controller only.
        if (mod.controllerOnly && payerSeat !== undefined) {
          const owner = p.controller ?? m.controller;
          if (owner !== payerSeat) continue;
        }
        mods.push(mod);
      }
    }
  }
  return mods;
}

/** A card in play's cost modifiers: none, one, or a list when the card
 *  prints two (Izhim abd Azrael). The one reader of the static's shape. */
export function playCostModsOf(mod: PlayCostMod | PlayCostMod[] | undefined): PlayCostMod[] {
  return mod === undefined ? [] : Array.isArray(mod) ? mod : [mod];
}

/** Does this modifier apply to this card? Every filter that is present
 *  must match; an absent filter does not constrain. */
export function playCostModApplies(mod: PlayCostMod, card: PricedCard): boolean {
  if (mod.cardName !== undefined && mod.cardName !== card.name) return false;
  if (mod.cardTypes && !mod.cardTypes.some((t) => card.types.includes(t))) return false;
  if (mod.exceptCardTypes?.some((t) => card.types.includes(t))) return false;
  if (mod.redirectsBleed && card.redirectsBleed !== true) return false;
  // "Cards requiring 1 or more Disciplines AT THE SUPERIOR LEVEL" — the
  // superior half is a fact about the mode being played, so a card with a
  // superior printing charges nothing while its basic mode is chosen.
  if (mod.requiresSuperiorDiscipline && card.requiresSuperior !== true) return false;
  const byDiscipline =
    mod.requiresDiscipline !== undefined &&
    mod.requiresDiscipline.some((d) => card.requires.includes(d));
  const byClan =
    mod.requiresClan !== undefined &&
    mod.requiresClan.some((c) => (card.requiresClans ?? []).includes(c));
  // "Cards requiring Hecata AND/OR Oblivion cost Roger −1 blood" — the
  // printed "and/or" is a UNION of the two filters, where the default is
  // an intersection. Written as one modifier rather than two, because two
  // would charge −2 to a card matching both (docs/crypt-wave-4.md §2).
  if (mod.clanOrDiscipline) {
    if (!byDiscipline && !byClan) return false;
  } else {
    if (mod.requiresDiscipline && !byDiscipline) return false;
    if (mod.requiresClan && !byClan) return false;
  }
  if (mod.tags && !mod.tags.some((t) => (card.tags ?? []).includes(t))) return false;
  return true;
}

/**
 * What this card actually costs this minion to play, right now
 * (docs/play-cost-design.md §3). The printed cost plus every modifier in
 * force, clamped at zero — a cost never goes negative.
 *
 * Read at BOTH kinds of site, which is the lesson `rescueDiscountFor`
 * taught: at enumeration, or a discount is unreachable in exactly the
 * case it exists for and a surcharge lets a minion announce what it
 * cannot pay; and at payment, or the number on the table is a lie.
 */
export function playCostFor(
  state: GameState,
  card: PricedCard,
  minion: MinionState | null,
  af: ActionFrame | null,
  cf: CombatFrame | null,
  /** The minion this card TARGETS, and the seat paying — both needed for
   *  modifiers keyed to something other than the payer (design §2). */
  target?: MinionId | readonly MinionId[] | null,
  payerSeat?: SeatId | null,
): { blood: number; pool: number } {
  let blood = card.bloodCost;
  let pool = card.poolCost;
  let waived = false;
  const played = { ...card, types: typesAsPlayed(state, card.types, minion?.id ?? null) };
  for (const mod of activePlayCostMods(state, minion, af, cf, target, payerSeat)) {
    if (!playCostModApplies(mod, played)) continue;
    // "Vampires who commit diablerie IGNORE THIS EFFECT until a Gehenna
    // event is played" (The Slow Withering) — a per-minion exemption, so
    // it is asked here where the payer is known and not in
    // `playCostModApplies`, which only ever sees the card.
    if (mod.exemptDiablerists && minion?.ignoresGehennaTax === true) continue;
    if (mod.waivesBlood) waived = true;
    if (mod.pays === "pool") {
      pool += mod.amount;
    } else if (mod.pays === "bloodOrPool") {
      // "Costs −1 blood or pool" (Charisma): the change lands on
      // whichever resource the card actually charges, blood first when it
      // charges both (design doc §4).
      if (card.bloodCost > 0) blood += mod.amount;
      else pool += mod.amount;
    } else {
      // "blood" and "bloodOrLife" are the same field; the discriminant
      // exists for the ally pass, not for arithmetic (design doc §4).
      blood += mod.amount;
    }
  }
  // "…again this turn, with the cost increased by 1 blood (cumulative)"
  // (Nocturn). docs/lasombra-design.md §8.8
  blood += minion?.actionSurcharge?.[card.name] ?? 0;
  // "…may burn 1 additional blood to play an action card that requires an
  // archbishop or cardinal" (Matteus), when his own title doesn't meet it.
  if (minion && card.requiresTitles && card.requiresTitles.length > 0 && playedAsAction(played.types)) {
    blood += titleSurcharge(minion, card.requiresTitles) ?? 0;
  }
  // "Does not burn blood to pay the cost" (Dragos): after every other
  // modifier, so a surcharge is waived too. The pool part stands.
  return { blood: waived ? 0 : Math.max(0, blood), pool: Math.max(0, pool) };
}

/**
 * "This minion cannot be the target of OTHER Methuselahs' actions"
 * (Secure Haven). Asked wherever an action picks a minion target; a bleed
 * targets a seat rather than a minion, so a haven never stops one.
 * docs/granted-bleed-and-target-costs-design.md §3
 */
export function untargetableBy(
  target: MinionState,
  actorSeat: SeatId,
  /** The acting minion, when the caller has it: "minions WITHOUT Auspex
   *  cannot perform actions directed at this vampire" (Shadow Cloak) is a
   *  property of the actor, not of their Methuselah. */
  actor?: MinionState,
  /** The Disciplines the CARD being played requires, when a card is being
   *  played at all: "cannot be the target of directed actions requiring
   *  Dominate or Presence" (Aggressive Corpse) is a property of the card,
   *  not of the actor. A built-in action (a rush, a diablerie) requires no
   *  Discipline and so is never blocked by this. */
  cardDisciplines?: string[],
): boolean {
  if (target.controller === actorSeat) return false;
  if (target.attached.some((p) => p.statics.untargetableByOthers)) return true;
  if (isReady(target) && target.attached.some((p) => p.statics.untargetableByOthersWhileReady)) return true;
  if (cardDisciplines && cardDisciplines.length > 0) {
    const barred = target.attached.flatMap((p) => p.statics.untargetableByDisciplines ?? []);
    if (barred.some((d) => cardDisciplines.includes(d))) return true;
  }
  return target.attached.some((p) => {
    const except = p.statics.untargetableExceptDiscipline;
    if (except === undefined) return false;
    // No actor to ask (a seat-level target) means the escape hatch cannot
    // be satisfied, so the protection holds.
    const has = actor === undefined ? undefined : disciplinesOf(actor)[except.discipline];
    return except.level === "superior" ? has !== "superior" : has === undefined;
  });
}

/**
 * The minions of `controller` that an action may choose AS IT RESOLVES
 * (Break the Bonds, Propaganda, The Platinum Protocol). Choosing is
 * targeting, whoever chooses: Secure Haven's ruling names Propaganda, where
 * the minion's own controller picks [LSJ 20031010] [LSJ 20090319]
 * [ANK 20180907]. So the bar is always judged against the ACTING seat and
 * minion. What else the card asks ("ready", "unlocked") is the caller's.
 *
 * Not for a referendum's terms: a minion chosen there isn't a target
 * [ANK 20221019-3]. docs/secure-haven-design.md §1, §4
 */
export function choosableAsActionResolves(
  state: GameState,
  af: ActionFrame,
  controller: SeatId,
  /** The Disciplines the action card was played with. */
  cardDisciplines: string[],
): MinionState[] {
  const actor = findMinion(state, af.acting) ?? undefined;
  return getSeat(state, controller).minions.filter(
    (m) => !untargetableBy(m, af.actingSeat, actor, cardDisciplines),
  );
}

/** "The action is blocked if the blocker's intercept is equal to or
 *  greater than the acting minion's stealth" (p. 26). */
export function blockWouldSucceed(
  state: GameState,
  actionId: ActionId,
  blocker: MinionId,
): boolean {
  return (
    currentIntercept(state, actionId, blocker) >=
    currentStealth(state, actionId)
  );
}

/** "Does not unlock as normal" (Toreador Grand Ball's locked Toreador) —
 *  a card in play naming this minion suppresses its unlock for as long as
 *  the card is there. The one-shot form is `MinionState.skipNextUnlock`. */
export function unlockSuppressed(state: GameState, minion: MinionId): boolean {
  // "<Clan> do not unlock as normal" (Children of Osiris) — one Methuselah's
  // card, aimed at a clan across the whole table, so the clan is read off
  // the minion and every seat's play area is asked
  // (docs/pay-to-unlock-design.md §2).
  const who = findMinion(state, minion);
  // "…as long as he or she remains in torpor" (Wooden Stake), with or
  // without the Stake [LSJ 19980831].
  if (who?.noUnlockWhileInTorpor && who.inTorpor) return true;
  // The clan bar is compared FIELD-PRESENT first: a card with no
  // `clanDoesNotUnlock` and a minion with no clan are both `undefined`, and
  // `undefined === undefined` suppressed every clanless minion's unlock —
  // which stalls a game rather than misplaying a card
  // (docs/lock-as-price-design.md §5).
  const clanBarred = (p: { statics: { clanDoesNotUnlock?: string } }): boolean =>
    p.statics.clanDoesNotUnlock !== undefined &&
    who !== null &&
    who.clan !== null &&
    who.clan !== undefined &&
    p.statics.clanDoesNotUnlock === who.clan;
  for (const seat of state.seats) {
    for (const p of seat.permanents) {
      if (p.preventsUnlock === minion) return true;
      if (clanBarred(p)) return true;
    }
    for (const m of seat.minions) {
      for (const p of m.attached) {
        if (p.preventsUnlock === minion) return true;
        // "The vampire WITH THIS CARD does not unlock as normal" (Detection)
        // — the bearer's own attached cards only.
        if (m.id === minion && p.statics.bearerDoesNotUnlock === true) return true;
        if (clanBarred(p)) return true;
      }
    }
  }
  return false;
}

/** The blood a vampire must burn to unlock, summed over every seat's cards
 *  in play, attached ones too (Whispers of the Nictuku). */
export function unlockSurchargeFor(state: GameState, m: MinionState): number {
  if (m.kind !== "vampire") return 0;
  let n = 0;
  const add = (p: PermanentInPlay): void => {
    const s = p.statics.clanUnlockSurcharge;
    if (s && m.clan === s.clan) n += s.blood;
  };
  for (const seat of state.seats) {
    seat.permanents.forEach(add);
    for (const x of seat.minions) x.attached.forEach(add);
  }
  return n;
}

/** Will this minion be unlocked after its controller's next unlock phase, as
 *  the table stands? The unlock sweep's own tests, asked ahead of time. */
export function willBeUnlocked(state: GameState, m: MinionState): boolean {
  if (!m.locked) return true;
  if ((m.counters?.["stun"] ?? 0) > 0 || m.skipNextUnlock === true) return false;
  if (unlockSuppressed(state, m.id)) return false;
  // "Burns 1 counter from this card instead of unlocking" (Touch of Oblivion).
  if (m.attached.some((p) => p.counterSink?.instead === "unlock" && (p.counters ?? 0) > 0)) return false;
  return unlockSurchargeFor(state, m) <= m.blood;
}

/**
 * The predator's minions that will be able to bleed `seat`, and for how much.
 * During the predator's own turn, up to the end of its minion phase: those
 * that still can this turn. At any other time: those that can on its next
 * turn. Face-up facts only. docs/ai-keep-blocker-design.md §6
 */
export function predatorBleedsAt(state: GameState, seat: SeatId): Array<{ minion: MinionId; amount: number }> {
  const predator = predatorOf(state, seat);
  if (predator === seat) return [];
  const tf = state.frames[0];
  const thisTurn =
    tf?.kind === "turn" && tf.seat === predator && tf.phase !== "influence" && tf.phase !== "discard";
  // One bleed per minion per turn (p. 20).
  const canThisTurn = (m: MinionState): boolean =>
    canAct(m) && !m.bledThisTurn && !mustHunt(m) && canRepeatAction(state, m, "bleed");
  // A borrowed minion goes home first, unless its loan runs through that turn.
  // A vampire that must hunt can't bleed instead (p. 21).
  const canNextTurn = (m: MinionState): boolean =>
    isReady(m) &&
    (m.controlRevertsTo === undefined || m.controlRevertsAt === "borrowerNextTurnEnd") &&
    !mustHunt({ ...m, huntedThisPhase: false }) &&
    willBeUnlocked(state, m);
  const able = getSeat(state, predator).minions.filter(thisTurn ? canThisTurn : canNextTurn);
  if (able.length === 0) return [];
  const auras = aurasInPlay(state);
  return able.flatMap((m) => {
    // A bleed it can't announce, or can't pay for (Minor Boon, Tainted Vitae).
    if (m.blood < bleedGateBlood(state, m, seat, auras)) return [];
    const amount = prospectiveBleed(state, m, seat, auras);
    return amount > 0 ? [{ minion: m.id, amount }] : [];
  });
}

/** "Vampires do not get the normal +1 stealth when hunting" (Strained
 *  Vitae Supply) — any such card in play, on any seat. */
export function defaultHuntStealthRemoved(state: GameState): boolean {
  return state.seats.some(
    (s) => !s.ousted && s.permanents.some((p) => p.statics.noDefaultHuntStealth === true),
  );
}

/** Methuselahs still in the game — "the number of Methuselahs in the
 *  game" (Strained Vitae Supply). An ousted or withdrawn seat is out. */
export function methuselahsInGame(state: GameState): number {
  return state.seats.filter((s) => !s.ousted).length;
}

/** "That minion's (non-bleed) actions cannot be blocked" (Toreador Grand
 *  Ball) — a card in play makes the acting minion's action unblockable. */
export function actionUnblockable(state: GameState, af: ActionFrame): boolean {
  for (const seat of state.seats) {
    for (const p of seat.permanents) {
      const u = p.unblockable;
      if (!u || u.minion !== af.acting) continue;
      if (u.exceptBleed && af.actionKind === "bleed") continue;
      return true;
    }
  }
  return false;
}

/** Blind Spot's turn-long pair (hand play §12.10.4): is `minion` barred
 *  while `acting` acts? Read off the turn frame, which the bar dies with. */
export function turnBarred(state: GameState, acting: MinionId, minion: MinionId): boolean {
  const turn = state.frames.find((f) => f.kind === "turn") as
    | { minionBars?: Array<{ acting: MinionId; minion: MinionId }> }
    | undefined;
  return (turn?.minionBars ?? []).some((b) => b.acting === acting && b.minion === minion);
}

/** "…cannot play reaction cards": this action's bar (Unleashing the Bestial
 *  Soul's `noReactionsFrom`) or Blind Spot's turn-long one. The one
 *  question every reaction gate asks, so the two can't drift. */
export function reactionsBarred(state: GameState, af: ActionFrame, minion: MinionId): boolean {
  return af.noReactionsFrom.includes(minion) || turnBarred(state, af.acting, minion);
}

/** The damage that a strike resolution has still to apply: what is being
 *  prevented, the item in hand first, then what waits for the rest under
 *  Blood of Acid. For showing, not for resolving. */
export function damageToCome(cf: CombatFrame): PendingDamage[] {
  return [...cf.pendingDamage, ...(cf.strikeBatch?.held ?? [])];
}

/**
 * What a card that replaces a burn (Reform Body, "Combat / Reaction") would
 * be played as if this vampire were burned now, or null when the vampire
 * could play neither. In a combat only its combatants play cards, and only
 * combat cards (p. 28), on anyone's turn. Outside one it takes a reaction,
 * which answers "an action taken by a minion controlled by another
 * Methuselah" (p. 12): so not in its own controller's action, and not when
 * there is no action. "Usable by a vampire in torpor" and "by a locked
 * vampire" are the card's, so neither is asked. An ally that plays cards "as
 * a vampire" burns all the same [LSJ 20060409]. Public facts only: the
 * `burning` window opens on it. docs/tzimisce-design.md §8.10
 */
export function burnAnsweredAs(state: GameState, m: MinionState): "combat" | "reaction" | null {
  if (m.kind !== "vampire") return null;
  // Being asked already: the answer was read then.
  if (m.burnPending) return m.burnPending.as;
  const cf = [...state.frames].reverse().find((f) => f.kind === "combat");
  if (cf?.kind === "combat") return cf.acting === m.id || cf.opposing === m.id ? "combat" : null;
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  if (af?.kind !== "action" || af.actingSeat === m.controller) return null;
  // Expulsion: "cannot play reaction cards".
  if (m.expelledThisTurn || reactionsBarred(state, af, m.id)) return null;
  return "reaction";
}

/**
 * May this minion attempt to block this action, its lock state aside?
 * Every per-minion bar (`mayBlock`), and a toll it cannot pay.
 *
 * ONE predicate, because two doors open a block attempt: the declared
 * block (`blockOptions`) and the forced one an "unlock and attempt to
 * block" queues. The forced one read only the toll, so Under Siege could
 * push a minion that "cannot block" into an attempt. An unlock-and-block
 * "cannot be used if the vampire cannot attempt to block the action"
 * [LSJ 20010714-2]. Seat eligibility (prey, predator, target) is
 * `blockEligibleSeats`, asked separately. docs/master-intercept-design.md §1
 */
export function mayAttemptBlock(state: GameState, af: ActionFrame, m: MinionState): boolean {
  if (!mayBlock(state, af, m)) return false;
  // "Minions must burn 1 blood to attempt to block this action" — a minion
  // that cannot pay the toll cannot attempt at all (block-tax design).
  return blockTollFor(af, m, findMinion(state, af.acting), state) !== null;
}

/**
 * Does nothing bar this minion from blocking this action: the minion's own
 * "cannot block", the action's "X cannot block this action" (p. 26), the
 * acting minion's "cannot be blocked by", or a turn-long clan bar?
 *
 * Asked as an attempt begins, and of the attempt under way: "if the block
 * attempt becomes illegal, the block attempt fails" [LSJ 20080326] (Daring the
 * Dawn or Predator's Mastery, played while a minion attempts to block). So it
 * leaves out what is only asked of a new attempt:
 *
 *  - the toll, which was paid as the attempt began. One that arrives later is
 *    `imposeBlockCost`'s question [LSJ 20031121-2].
 *  - which Methuselahs may block (`blockEligibleSeats`), and the lock.
 *
 * docs/block-restrictions-design.md
 */
export function mayBlock(state: GameState, af: ActionFrame, m: MinionState): boolean {
  if (actionUnblockable(state, af)) return false;
  const actor = findMinion(state, af.acting);
  const br = af.blockRestrictions;
  // "Allies cannot block this Anarch" (Libertas) — the persistent form of
  // br.noAllies, carried by a card on the ACTING minion.
  const noAllies = br.noAllies || !!actor?.attached.some((p) => p.statics.alliesCannotBlock);
  // "This minion cannot block" (Pentex™ Subversion).
  if (m.attached.some((p) => p.statics.cannotBlock)) return false;
  // "…cannot block VAMPIRES" (Vagabond Mystic).
  if (actor && m.attached.some((p) => p.statics.cannotBlockKind === actor.kind)) return false;
  // "While João has no title, he cannot block titled vampires" (João Bilé)
  // — both titles read now, at block time.
  if (
    actor &&
    actor.kind === "vampire" &&
    effectiveTitle(actor) !== null &&
    effectiveTitle(m) === null &&
    m.attached.some((p) => p.statics.cannotBlockTitledWhileUntitled)
  ) {
    return false;
  }
  // "This vampire cannot block UNDIRECTED actions" (Kaymakli Barrier).
  if (!af.directed && m.attached.some((p) => p.statics.cannotBlockUndirected)) return false;
  // "She cannot … block actions that aren't directed at her or at a card on
  // her" (Rabbat). A bleed names a Methuselah, so it's neither.
  if (
    m.attached.some((p) => p.statics.blocksOnlyForSelf) &&
    !minionsDirectedAt(state, af).some((x) => x.id === m.id) &&
    !(af.directed && m.attached.some((p) => p.card.id === af.targetPermanent))
  ) {
    return false;
  }
  // "This minion cannot block YOUR minions" (Lesser Boon) — "your" is that
  // card's controller, so the bar follows the actor's controller, not the
  // bearer's. docs/boons-design.md §2
  if (
    actor &&
    m.attached.some(
      (p) => p.statics.cannotBlockControllersMinions && p.controller === actor.controller,
    )
  ) {
    return false;
  }
  // "While this card is in play, that acting vampire may not block this
  // Guruhi" (King's Favor): the card names both vampires, so the bar follows
  // them whoever controls them now, and it runs one way.
  if (
    state.seats.some((s) =>
      s.permanents.some((p) => p.statics.favorBarsBlock && p.favor?.by === m.id && p.favor.to === af.acting),
    )
  ) {
    return false;
  }
  // "Allies AND vampires with capacity 3 or less cannot block this vampire"
  // (Rexton), "Toreador and Toreador antitribu cannot block this minion"
  // (Cloak of the Abalone) — a bar carried by the ACTING minion. An ally
  // has no clan (`clan` is null), hence the field read.
  if (
    actor &&
    actor.attached.some((p) => {
      const bar = p.statics.cannotBeBlockedBy;
      if (!bar) return false;
      if ((bar.kinds ?? []).includes(m.kind)) return true;
      if (m.clan !== null && (bar.clans ?? []).includes(m.clan)) return true;
      if (bar.minCapacity !== undefined && m.kind === "vampire" && capacityOf(m) >= bar.minCapacity) {
        return true;
      }
      return bar.maxCapacity !== undefined && m.kind === "vampire" && capacityOf(m) <= bar.maxCapacity;
    })
  ) {
    return false;
  }
  if (noAllies && m.kind === "ally") return false;
  if (m.kind === "ally" && br.noAlliesExcept?.some((tag) => !minionHasTag(m, tag))) return false;
  if (br.noVampires && m.kind === "vampire") return false;
  if (br.noVampiresUpTo !== undefined && m.kind === "vampire" && capacityOf(m) <= br.noVampiresUpTo) return false;
  if (br.noTitled && m.kind === "vampire" && effectiveTitle(m) !== null) return false;
  if (br.cannotBlock.includes(m.id)) return false;
  // "…the blocking minion's controller cannot attempt to block this action
  // again" (Crocodile's Tongue).
  if (br.cannotBlockSeats?.includes(m.controller)) return false;
  // "He cannot block Nosferatu" (Tyler McGill). An ally has no clan.
  if (
    actor?.clan != null &&
    m.attached.some((p) => p.statics.cannotBlockClans?.includes(actor.clan!))
  ) {
    return false;
  }
  // "Volker cannot attempt to block primogen" — the same bar on the actor's
  // title. An ally has no title.
  const actorTitle = actor ? effectiveTitle(actor) : null;
  if (
    actorTitle !== null &&
    m.attached.some((p) => p.statics.cannotBlockTitles?.includes(actorTitle))
  ) {
    return false;
  }
  // "Minions without [superior] Celerity cannot block this action" (Speed
  // of Thought). `disciplinesOf` counts granted levels too.
  if (br.requiredDiscipline) {
    const level = disciplinesOf(m)[br.requiredDiscipline.discipline];
    if (!level) return false;
    if (br.requiredDiscipline.level === "superior" && level !== "superior") return false;
  }
  // "No vampires of that CLAN may block the acting vampire for the
  // remainder of the TURN" (Clan Loyalty) — read off the turn frame.
  const turn = state.frames.find((f) => f.kind === "turn") as
    | { clanBlockBars?: Array<{ acting: MinionId; clan: string }> }
    | undefined;
  if (
    m.kind === "vampire" &&
    m.clan !== null &&
    (turn?.clanBlockBars ?? []).some((b) => b.acting === af.acting && b.clan === m.clan)
  ) {
    return false;
  }
  // "While the first chosen vampire is acting this turn, the other chosen
  // minion cannot block" (Blind Spot, hand play §12.10.4).
  return !turnBarred(state, af.acting, m.id);
}

/**
 * May `m` use a card that prints "unlock and attempt to block" now, and what
 * would it do? ONE question for every such card (docs/tzimisce-design.md
 * §8.8):
 *
 *  - `"start"`: blocks are still open (state A) and no attempt is under way.
 *    The seat may block this action [ANK 20180623] and hasn't given up doing
 *    so ("that decision is final", p. 25), and nothing bars the minion
 *    [LSJ 20010714-2].
 *  - `"underWay"`: `m` is the minion attempting the block already, and is
 *    still locked (a wake let it attempt). It "can be used by a vampire who
 *    is already attempting to block" [ANK 20181122-2]: the vampire unlocks,
 *    and any intercept goes to the attempt in progress.
 *  - `null`: neither.
 *
 * A locked minion needs the unlock, so The Sleeping Mind's "minions cannot
 * unlock" (`noUnlock`) refuses it. `anySeat` drops only the prey, predator,
 * and target limits (Eagle's Sight): "prior decision not to block" is "not
 * circumvented" [RTR 20020501]. `evenUnlocked` lets an unlocked blocker use it
 * mid-attempt for its intercept (Under Siege [PIB 20150216]).
 */
export function unlockAndBlockUse(
  state: GameState,
  af: ActionFrame,
  attempt: { blocker: MinionId } | null,
  m: MinionState,
  opts: { anySeat?: boolean; evenUnlocked?: boolean } = {},
): "start" | "underWay" | null {
  if (!isReady(m)) return null;
  if (m.locked && af.noUnlock) return null;
  if (attempt) {
    return attempt.blocker === m.id && (m.locked || opts.evenUnlocked === true) ? "underWay" : null;
  }
  if (af.step !== "A" || af.pendingAutoBlock) return null;
  if (af.declinedBlocks.includes(m.controller)) return null;
  if (opts.anySeat !== true && !blockEligibleSeats(state, af).includes(m.controller)) return null;
  return mayAttemptBlock(state, af, m) ? "start" : null;
}

/**
 * "…cards REQUIRING Protean [pro]" — a card that requires one of
 * `disciplines` in ANY of its modes. The requirement is printed per mode (a
 * card requiring [pro] only at superior still "requires Protean"), and a
 * handler answers per mode, so all three are asked
 * (docs/store-plays-design.md §4). ONE function, because Gift of Proteus's
 * store and Powder of Rigidity's combat ban ask the same question
 * (docs/equip-unlocks-design.md §4).
 */
export function cardRequiresDiscipline(
  registry: HandlerRegistry,
  cardName: string,
  disciplines: string[],
): boolean {
  const h = registry[cardName];
  if (!h) return false;
  const modes: Array<DisciplineLevel | null> = [null, "basic", "superior"];
  return modes.some((m) =>
    (h.requiresDisciplines?.(m, undefined) ?? []).some((d) => disciplines.includes(d)),
  );
}

/**
 * What this vampire's title gives it: its votes (p. 39), less what its own
 * card takes off them. "If there are any OTHER justicars ready, Anastasz gets
 * 1 fewer vote from his justicar title": any Methuselah's, and only one whose
 * title counts now, so not a contested or a dormant one (`effectiveTitle`).
 * The one read of `TITLE_VOTES` for a vampire. docs/red-list-design.md §8
 */
function votesFromTitle(state: GameState, m: MinionState): number {
  const title = effectiveTitle(m);
  if (title === null) return 0;
  const fewer = m.attached.reduce((n, p) => {
    const f = p.statics.fewerTitleVotes;
    if (f === undefined || f.title !== title) return n;
    const another = state.seats.some((s) =>
      s.minions.some((x) => x.id !== m.id && isReady(x) && effectiveTitle(x) === title),
    );
    return another ? n + f.fewer : n;
  }, 0);
  return Math.max(0, TITLE_VOTES[title] - fewer);
}

/**
 * How many votes this vampire has in `rf` — THE count. `votes` may go
 * either way; `for` and `against` may go only that way (a directed grant,
 * Protected District; Jason Newberry's "+2 when casting against a blood
 * hunt"). It is not the vampire's MAY-vote: the bars are `vampireMayVote`.
 *
 * One function because the question was asked three ways and all three
 * disagreed: the polling step counted everything, the abstain enumerator
 * asked only the title and the grants, and Saulot's Guiding Wisdom only the
 * title and `statics.votes` — so a titleless vampire with a rider or an aura
 * vote could cast votes nobody could make it abstain from.
 * docs/vote-changing-design.md §3.1
 */
export function vampireVotes(
  state: GameState,
  rf: ReferendumFrame,
  m: MinionState,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): { votes: number; for: number; against: number } {
  // Votes come from a printed title AND from cards that grant them
  // (Saulot's Guiding Wisdom represents "a unique Independent title worth
  // 2 votes", which is not one of the eleven VampireTitles).
  const cardVotes = m.attached.reduce((n, p) => n + (p.statics.votes ?? 0), 0);
  const title = effectiveTitle(m);
  // Global vote statics ("titled Brujah get +1 vote, Ventrue get −1",
  // New Carthage). CLAMPED at zero: a negative subtracts a Ventrue's
  // votes, it never hands their opponents votes against
  // (docs/politics-locations-design.md §2).
  // "Vampires who do not follow the Path of X get −1 vote" (Absolute
  // Tyranny superior) — scoped to this referendum, and clamped by the
  // same Math.max: a negative takes votes away, it never hands the
  // other side votes against (docs/path-cards-design.md §4).
  const refMod = (rf.voteModifiers ?? []).reduce((n, v) => {
    if (v.exceptPath !== undefined && m.path === v.exceptPath) return n;
    // "Non-Anarch TITLES are worth -1 vote" (Fee Stake): a vampire
    // with no title has no title to devalue, and the clamp below is
    // what keeps a negative from handing anyone votes against.
    if (v.titledOnly && title === null) return n;
    if (v.notSect !== undefined && m.sect === v.notSect) return n;
    // "Each NON-PRISCUS titled vampire gets -1 vote" (Eat the Rich); the
    // priscus's half is `priscusBallotDelta`, read in `vampireBallots`.
    if (v.notTitle !== undefined && title === v.notTitle) return n;
    return n + v.amount;
  }, 0);
  // "While this Anarch is Toreador, they get +1 vote during
  // referendums THEY CALL" (Fee Stake: Boston/New York/Seattle) —
  // scoped to the calling vampire, which is a question only the
  // referendum frame can answer, so it cannot be a ConditionalStatic.
  const callerBonus =
    rf.callingMinion === m.id
      ? m.attached.reduce((n, p) => {
          const c = p.statics.votesWhenCalling;
          if (!c) return n;
          if (c.bearerClan && (m.clan === null || !c.bearerClan.includes(m.clan))) return n;
          // "…an additional vote FOR EACH COUNTER on this card" (Aura of
          // Invincibility), read now, so a counter added since counts.
          return n + c.amount * (c.perCounter ? (p.counters ?? 0) : 1);
        }, 0)
      : 0;
  // "In the resulting blood hunt referendum, this vampire gets an
  // additional 2 votes" / "each anarch gets an additional vote" (Cloak of
  // Blood, Stealing Years) — counted INTO the total, not added after it.
  // The skip in the polling step means "this vampire has no voice"; a
  // rider that GIVES a titleless vampire a voice has to be inside the sum,
  // or the skip throws it away first (docs/torpor-prey-design.md §4).
  const referendumRider = (rf.extraVotes ?? []).reduce((n, r) => {
    if (r.minion !== undefined && r.minion !== m.id) return n;
    if (r.sect !== undefined && m.sect !== r.sect && !r.alsoCounts?.includes(m.id)) return n;
    // "Each <clan> / each cardinal gets +1 vote" — read now, so a
    // vampire that left the ready region has lost it.
    if (r.clan !== undefined && (m.kind !== "vampire" || m.clan !== r.clan)) return n;
    if (r.title !== undefined && (m.kind !== "vampire" || title !== r.title)) return n;
    return n + r.amount;
  }, 0);
  // Votes a card gave THIS vampire are its own, cast with the rest of
  // its group [p. 47, Bewitching Oration]. docs/vampire-votes-design.md §4.3
  const granted = rf.minionVoteGrants?.[m.id];
  // "…gets +1 vote after a Methuselah burns the Edge for a vote" (Tyler
  // McGill) — any Methuselah's, read off the referendum each time, so a
  // group already cast keeps the count stamped on its votes.
  const afterEdge = (rf.usedSources ?? []).includes("edge")
    ? m.attached.reduce((n, p) => n + (p.statics.votesAfterEdgeBurned ?? 0), 0)
    : 0;
  const votes = Math.max(
    0,
    votesFromTitle(state, m) +
      cardVotes +
      // "…the acting vampire gets +X votes" (Political Struggle), kept after
      // the card that gave them has burned.
      (m.votesGained ?? 0) +
      auraBonus(state, m, "votes", auras) +
      // "While you control 1 or more locations, Neserian gets +1
      // vote" — a crypt card's conditional static, board-conditioned.
      conditionalStaticNoAction(state, m, "votes", auras) +
      refMod +
      callerBonus +
      referendumRider +
      afterEdge +
      (granted?.any ?? 0),
  );
  // Votes that may go only ONE way: a directed grant ("+3 votes
  // against", Protected District) and "+2 votes when casting votes
  // AGAINST blood hunt referendums" (Jason Newberry). Kept apart from the
  // count rather than folded in (docs/crypt-wave-6.md §1).
  const bonus = { for: granted?.for ?? 0, against: granted?.against ?? 0 };
  for (const p of m.attached) {
    const vb = p.statics.voteBonus;
    if (!vb) continue;
    if (vb.variant !== undefined && vb.variant !== rf.variant) continue;
    if (vb.direction !== "against") bonus.for += vb.amount;
    if (vb.direction !== "for") bonus.against += vb.amount;
  }
  return { votes, for: bonus.for, against: bonus.against };
}

/**
 * How many BALLOTS this vampire has in `rf`'s prisci sub-referendum — THE
 * count: "Each ready priscus provides 1 ballot" (p. 40). `vampireVotes`'s
 * twin, and like it not the vampire's MAY-vote (`vampireMayVote`, which bars
 * both).
 *
 * "Votes may not be used in this sub-referendum" (p. 40), so nothing that
 * grants or takes votes is read here: a vote modifier leaves the block alone
 * [ANK 20180307-1] [LSJ 20041202]. Clamped at zero, as votes are.
 * docs/ballots-design.md §2
 */
export function vampireBallots(rf: ReferendumFrame, m: MinionState): number {
  if (m.kind !== "vampire") return 0;
  const title = effectiveTitle(m);
  const fromTitle = title === null ? 0 : (TITLE_BALLOTS[title] ?? 0);
  // "+1 ballot" (Gratiano), with or without the title [LSJ 20040519].
  const fromCards = m.attached.reduce((n, p) => n + (p.statics.ballots ?? 0), 0);
  // "Each PRISCUS gets -1 ballot" (Eat the Rich).
  const delta = title === "priscus" ? (rf.priscusBallotDelta ?? 0) : 0;
  return Math.max(0, fromTitle + fromCards + delta);
}

/**
 * The votes `m` has with no referendum in sight: its title's, and those that
 * a card gives it for good. What "X is the number of non-contested votes this
 * vampire has" counts (Political Struggle): "Permanent bonuses given by cards
 * in play and abilities are included. But not the conditional bonuses" [ANK
 * 20211009], and no ballots [LSJ 20041025]. So nothing here reads a
 * referendum, a condition, or a one-way bonus.
 *
 * A contested title (p. 18) and a dormant one (p. 39) count for nothing:
 * `effectiveTitle` answers null for both.
 * docs/lasombra-design.md §8.9
 */
export function standingVotes(
  state: GameState,
  m: MinionState,
  auras: readonly AuraInPlay[] = aurasInPlay(state),
): number {
  if (m.kind !== "vampire") return 0;
  return Math.max(
    0,
    votesFromTitle(state, m) +
      m.attached.reduce((n, p) => n + (p.statics.votes ?? 0), 0) +
      (m.votesGained ?? 0) +
      auraBonus(state, m, "votes", auras),
  );
}

/** The source key of a vampire's ballots: a source of its own beside the
 *  vampire's votes, whose key is the minion id. */
export function ballotSource(minion: MinionId): string {
  return `ballot:${minion}`;
}

/** What this vampire could still cast from its own group in one direction:
 *  votes (title, cards) and ballots, less what it has cast. The votes it could
 *  buy are not counted, since buying is its controller's choice. Read by the
 *  cards that force a vampire to cast (Distant Friend, Mustafa). Not the bars,
 *  which are `vampireMayVoteThatWay`. */
export function leftToCast(
  state: GameState,
  rf: ReferendumFrame,
  m: MinionState,
  inFavor: boolean,
): { votes: number; ballots: number } {
  const own = vampireVotes(state, rf, m);
  const group = voteGroup(rf, m.id);
  return {
    votes: Math.max(0, own.votes + (inFavor ? own.for : own.against) - group.castFrom(m.id)),
    ballots: Math.max(0, vampireBallots(rf, m) - group.castFrom(ballotSource(m.id))),
  };
}

/** Everything cast in `rf`, votes and ballots alike: what a card that says
 *  "votes and ballots" or "votes or ballots" reads. `rf.votes` alone is the
 *  votes. Total over a state saved before ballots existed. */
export function castsIn(rf: ReferendumFrame): readonly CastRecord[] {
  return rf.ballots && rf.ballots.length > 0 ? [...rf.votes, ...rf.ballots] : rf.votes;
}

/** Does the tally count this cast? Not one in favor by a magaji on Overseer.
 *  The one spelling, read by whatever adds votes or ballots up. A card that
 *  asks who cast them doesn't read it. docs/laibon-design.md §5 question 8 */
export function castCounts(v: CastRecord): boolean {
  return !(v.inFavor && v.ignoredFor);
}

/** Would the tally ignore votes in favor that this vampire cast now? */
export function ignoredWhenFor(rf: ReferendumFrame, m: MinionState): boolean {
  return rf.ignoresVotesForBy !== undefined && effectiveTitle(m) === rf.ignoresVotesForBy;
}

/** The prisci block's votes on these ballots, as a signed margin: "Whichever
 *  side has the greater number of ballots … gains 3 votes", and a tie
 *  abstains (p. 40). The one spelling of that rule. */
export function blockMargin(ballots: { for: number; against: number }): number {
  return Math.sign(ballots.for - ballots.against) * PRISCI_BLOCK_VOTES;
}

/** The prisci sub-referendum as it stands (p. 40): the ballots cast, which
 *  way the block goes, and its votes. DERIVED from the ballots on every read,
 *  so the block shifts as they come in. docs/ballots-design.md §2 */
export function prisciBlock(rf: ReferendumFrame): {
  ballots: { for: number; against: number };
  side: BlockSide;
  votes: { for: number; against: number };
} {
  const ballots = { for: 0, against: 0 };
  for (const b of (rf.ballots ?? []).filter(castCounts)) {
    if (b.inFavor) ballots.for += b.count;
    else ballots.against += b.count;
  }
  const margin = blockMargin(ballots);
  return {
    ballots,
    side: margin > 0 ? "for" : margin < 0 ? "against" : "abstain",
    votes: { for: Math.max(0, margin), against: Math.max(0, -margin) },
  };
}

/** How many votes `count` more ballots one way would move toward that side:
 *  3 when they make or break a tie, 6 when they turn the block, 0 when it
 *  stays where it is. */
function ballotSwing(rf: ReferendumFrame, count: number, inFavor: boolean): number {
  const { ballots } = prisciBlock(rf);
  const after = {
    for: ballots.for + (inFavor ? count : 0),
    against: ballots.against + (inFavor ? 0 : count),
  };
  return Math.abs(blockMargin(after) - blockMargin(ballots));
}

/** May this vampire cast votes in `rf` at all? Every bar on a VAMPIRE
 *  casting, in one place, so its title votes, its ballots, the votes cards
 *  gave it and the votes it buys cannot disagree (p. 28: they are one group). Here
 *  rather than in the engine so a card offering to change a vampire's votes
 *  asks the same bars (docs/vote-changing-design.md §3.1).
 *  docs/vampire-votes-design.md §4.3 */
export function vampireMayVote(rf: ReferendumFrame, m: MinionState): boolean {
  // "A minion's votes and ballots can be used only when the minion is
  // ready" (p. 28).
  if (!isReady(m)) return false;
  // Forced to abstain this referendum (Scalpel Tongue, Telepathic Vote
  // Counting) — separate from usedSources, which means "spent".
  if (rf.abstaining?.includes(m.id)) return false;
  // "…or cast votes or ballots this turn" (Expulsion).
  if (m.expelledThisTurn) return false;
  // "This vampire cannot cast votes or ballots" (Detection) — the same
  // bar with no expiry, carried by a card on the vampire
  // (docs/pay-to-unlock-design.md §4).
  if (m.attached.some((p) => p.statics.cannotCastVotes)) return false;
  // "This vampire may not cast votes or ballots during a referendum to
  // call a blood hunt ON THIS VAMPIRE" (The Hunt Club) — the same bar,
  // scoped to one referendum, so it is read HERE where the frame is in
  // hand rather than as an unconditional static.
  // docs/blood-hunt-answers-design.md §3
  if (
    rf.variant === "bloodHunt" &&
    rf.bloodHuntTarget === m.id &&
    m.attached.some((p) => p.statics.cannotCastVotesInOwnBloodHunt)
  ) {
    return false;
  }
  // "Non-<sect> vampires cannot cast votes or ballots" (p. 28).
  if (
    rf.voteRestriction &&
    m.sect !== rf.voteRestriction.sect &&
    !rf.voteRestriction.alsoCounts?.includes(m.id)
  ) {
    return false;
  }
  // "CAMARILLA vampires cannot cast votes or ballots during this
  // referendum" (Investiture) — the inverse gate, beside its sibling.
  // Like it, it bars VAMPIRES casting; the Edge, the calling card and a
  // Methuselah's card-granted votes are untouched.
  if (rf.voteBan && m.sect === rf.voteBan.sect) return false;
  return true;
}

/** May this vampire cast votes in THIS DIRECTION? Every bar on
 *  `vampireMayVote`, plus the ones that name a direction: "Troius cannot
 *  cast votes or ballots AGAINST blood hunt referendums". The one helper
 *  both vote sources ask — title votes and blood-bought votes — so they
 *  cannot drift. docs/first-blood-tremere-design.md §1 */
export function vampireMayVoteThatWay(
  rf: ReferendumFrame,
  m: MinionState,
  inFavor: boolean,
): boolean {
  return vampireMayVote(rf, m) && votesMayTurn(rf, m, inFavor);
}

/** May this vampire buy votes from this blood-vote offer now (Mob Rule,
 *  Rant!)? The one spelling of the offer's own conditions, read by the
 *  polling step and by `hasVoice`. */
export function bloodVoteOfferFor(
  rf: ReferendumFrame,
  offer: NonNullable<ReferendumFrame["bloodVoteOffers"]>[number],
  m: MinionState,
): boolean {
  if (!isReady(m) || m.kind !== "vampire" || m.blood < 1) return false;
  if (offer.minCapacity !== undefined && capacityOf(m) <= offer.minCapacity) return false;
  if (offer.sect !== undefined && m.sect !== offer.sect && !offer.alsoCounts?.includes(m.id)) return false;
  const spent = rf.bloodVotesBought?.[m.id] ?? 0;
  return !(offer.maxBloodPerMinion !== undefined && spent >= offer.maxBloodPerMinion);
}

/** "Sundown can burn 1 blood to gain 1 vote", only once each referendum
 *  [ANK 20220705]: what `m`'s own text can still buy in `rf`, or null. Votes
 *  taken back by an abstention stay bought. This doesn't ask the bars, which are
 *  `vampireMayVote`. docs/anarchs-design.md §8.5 */
export function ownBloodVoteOf(
  rf: ReferendumFrame,
  m: MinionState,
): { source: string; blood: number; votes: number } | null {
  const sale = m.attached.find((p) => p.statics.ownBloodVote !== undefined)?.statics.ownBloodVote;
  if (!sale || !isReady(m) || m.blood < sale.blood) return null;
  const source = `ownblood:${m.id}`;
  return rf.usedSources.includes(source) ? null : { source, ...sale };
}

/** May a card make this vampire's votes go this way? "Troius cannot cast
 *  votes or ballots AGAINST blood hunt referendums", so none of his can be
 *  turned against one either. docs/first-blood-tremere-design.md §1 */
export function votesMayTurn(rf: ReferendumFrame, m: MinionState, inFavor: boolean): boolean {
  return (
    inFavor || rf.variant !== "bloodHunt" || !m.attached.some((p) => p.statics.cannotVoteAgainstBloodHunt)
  );
}

/** A vampire's votes so far in `rf`: the direction its first cast fixed
 *  for the whole group (p. 28; null before it casts, unless a card changed
 *  its votes), and how many it has
 *  cast from one source. Votes and ballots are ONE group: "a vampire must
 *  cast all of their votes and ballots in agreement" (p. 40)
 *  [LSJ 20051113-2]. DERIVED from what was cast, so an abstention that
 *  un-casts them frees the group again. docs/vampire-votes-design.md §4.5 */
export function voteGroup(
  rf: ReferendumFrame,
  minion: MinionId,
): { inFavor: boolean | null; castFrom(source: string): number } {
  const mine = castsIn(rf).filter((v) => v.minion === minion);
  return {
    // A card that changed this vampire's votes fixed the direction for
    // votes it has NOT cast yet as well [RTR 19991001] — so it is read
    // first. docs/vote-changing-design.md §2
    inFavor: rf.votesChangedTo?.[minion] ?? mine[0]?.inFavor ?? null,
    castFrom: (source) => mine.filter((v) => v.source === source).reduce((n, v) => n + v.count, 0),
  };
}

/** Votes that belong to no Methuselah. "Blood hunt referendums get an
 *  additional N votes AGAINST the referendum" (Urban Jungle), and "each
 *  counter represents a vote in favor of burning the card" (National
 *  Guard Support). ONE helper for the tally and `referendumDecided`:
 *  until wave 121 only the tally counted Urban Jungle's votes, so a blood
 *  hunt could be called settled while those votes still decided it.
 *  docs/keepers-of-tradition-design.md §4.2
 *
 *  "Blood hunt referendums called on Styles get +2 votes in favor" (Styles
 *  Margs) is read off the hunted vampire here too, so the referendum starts
 *  at 2 for. docs/hand-play-design.md §14.17.20 */
export function unownedVotesIn(
  state: GameState,
  rf: ReferendumFrame,
): { for: number; against: number } {
  const forBloodHunt =
    huntedVampire(state, rf)?.attached.reduce((n, p) => n + (p.statics.ownBloodHuntVotesFor ?? 0), 0) ?? 0;
  let againstBloodHunt = 0;
  if (rf.variant === "bloodHunt") {
    for (const s of state.seats) {
      for (const p of s.permanents) againstBloodHunt += p.statics.bloodHuntVotesAgainst ?? 0;
    }
  }
  return { for: (rf.unownedVotesFor ?? 0) + forBloodHunt, against: againstBloodHunt };
}

/** The vampire a blood hunt referendum would burn; null in any other
 *  referendum, or once that vampire has left play. */
function huntedVampire(state: GameState, rf: ReferendumFrame): MinionState | null {
  if (rf.variant !== "bloodHunt" || !rf.bloodHuntTarget) return null;
  return findMinion(state, rf.bloodHuntTarget) ?? null;
}

/** "You get 2 additional votes in any referendum to call a blood hunt on
 *  Ilyana" (Ilyana Ravidovich): the votes `seat` has as the hunted vampire's
 *  controller and hasn't cast, or null. They're the Methuselah's own (owner,
 *  2026-12-22), so no bar on the vampire is asked: she may be in torpor or
 *  barred from voting. The one spelling, read by `pollingOptionsFor` and the
 *  phase tip. docs/hand-play-design.md §14.17.20 */
export function huntedControllerVotes(
  state: GameState,
  rf: ReferendumFrame,
  seat: SeatId,
): { source: string; count: number; vampire: MinionState } | null {
  const vampire = huntedVampire(state, rf);
  if (!vampire || vampire.controller !== seat) return null;
  const count = vampire.attached.reduce((n, p) => n + (p.statics.ownBloodHuntControllerVotes ?? 0), 0);
  const source = `hunted:${vampire.id}`;
  return count > 0 && !rf.usedSources.includes(source) ? { source, count, vampire } : null;
}

/** The votes cast so far, with the prisci block's and the votes no
 *  Methuselah owns: THE tally `resolveReferendum` makes, and the one the
 *  referendum window reads (docs/meialua-ideas-design.md §3.11), so the two
 *  cannot disagree. */
export function referendumTally(
  state: GameState,
  rf: ReferendumFrame,
): { for: number; against: number } {
  const unowned = unownedVotesIn(state, rf);
  const block = prisciBlock(rf).votes;
  let votesFor = unowned.for + block.for;
  let votesAgainst = unowned.against + block.against;
  for (const v of rf.votes.filter(castCounts)) {
    if (v.inFavor) votesFor += v.count;
    else votesAgainst += v.count;
  }
  return { for: votesFor, against: votesAgainst };
}

/** "More for than against passes; ties FAIL" (p. 28). Yoruba Shrine
 *  forces a failure (`forcedFail`). The one pass test. */
export function referendumPasses(
  rf: ReferendumFrame,
  tally: { for: number; against: number },
): boolean {
  return !rf.forcedFail && tally.for > tally.against;
}

/** What the button of an ignored vote says (Overseer). */
const IGNORED_LABEL = ", ignored at the tally";

/** Vote sources available to `seat` right now (p. 28): each unused
 *  ready titled vampire (locked is fine), the Edge, the calling card
 *  (caller only), and one political action card from hand — at most
 *  one card vote per Methuselah per referendum. Plus the openly offered
 *  blood purchases and vote cancels.
 *
 *  `isPoliticalAction` answers for a card in hand. The engine passes its
 *  registry's answer; the referendum window passes "no", because a hand
 *  is hidden (docs/meialua-ideas-design.md §3.11). Moved here from the
 *  engine so the engine and the window walk ONE enumeration of what a
 *  vote source is. */
export function pollingOptionsFor(
  state: GameState,
  rf: ReferendumFrame,
  seat: SeatId,
  isPoliticalAction: (cardName: string) => boolean,
): LegalOption[] {
  const options: LegalOption[] = [];
  // "Vampires must burn 1 blood to cast votes AGAINST referendums called
  // by Alexander Silverson" — a toll carried by the CALLING minion, paid
  // by each voter. The block-tax shape one frame over: it gates the
  // option as well as being charged (docs/crypt-wave-6.md §2).
  const caller = rf.callingMinion ? findMinion(state, rf.callingMinion) : null;
  const againstToll =
    caller?.attached.reduce((n, p) => n + (p.statics.voteTollAgainst?.blood ?? 0), 0) ?? 0;
  // What a vampire burns once, at the tally, for casting against. Not asked
  // of the voter here: one with no blood casts freely.
  const tallyTax = tallyTaxAgainst(state, rf);
  const atTally = (voter: MinionState, toll: number): number =>
    castsIn(rf).some((v) => v.minion === voter.id && !v.inFavor)
      ? 0
      : Math.max(0, Math.min(tallyTax, voter.blood - toll));
  /** `voter` is the vampire casting, when the source is one — a toll is
   *  paid in BLOOD, so only a minion can pay it, and a card or Edge vote
   *  is untolled by construction. Once the voter has cast, its votes are
   *  one group (p. 28): only its direction is offered, less what it has
   *  already cast from this source. `ballot`: the count is ballots.
   *  `price`: blood that the votes themselves cost, paid with any toll. */
  const both = (
    source: string,
    count: number,
    label: string,
    voter?: MinionState,
    bonus?: { for: number; against: number },
    ballot = false,
    price = 0,
  ): void => {
    const group = voter ? voteGroup(rf, voter.id) : null;
    // One blood buys "votes and ballots" together, and the toll "applies only
    // to the first time a vampire casts" (De Sade, who prints the same
    // sentence) [ANK 20221019]. Votes bought with blood are untolled, so they
    // don't count as having paid.
    const tolled =
      voter !== undefined &&
      !castsIn(rf).some((v) => v.minion === voter.id && !v.source.startsWith("blood:"));
    const unit = ballot ? "ballot" : "vote";
    for (const inFavor of [true, false]) {
      if (group && group.inFavor !== null && group.inFavor !== inFavor) continue;
      // "Troius cannot cast votes or ballots AGAINST blood hunt
      // referendums" — the direction bar, from the one helper the blood
      // votes below ask too.
      if (voter && !vampireMayVoteThatWay(rf, voter, inFavor)) continue;
      const already = group ? group.castFrom(source) : 0;
      const n = count + (inFavor ? (bonus?.for ?? 0) : (bonus?.against ?? 0)) - already;
      if (n <= 0) continue;
      const toll = price + (!inFavor && tolled ? againstToll : 0);
      // A voter who cannot pay cannot vote that way — the option is not
      // offered, rather than offered and then failing.
      if (toll > 0 && voter!.blood < toll) continue;
      const later = voter && !inFavor ? atTally(voter, toll) : 0;
      const ignored = voter !== undefined && inFavor && ignoredWhenFor(rf, voter);
      options.push({
        id: `vote:${source}:${inFavor ? "for" : "against"}`,
        kind: "castVote",
        label:
          `${label}: ${n} ${unit}${n > 1 ? "s" : ""} ${inFavor ? "for" : "against"}` +
          (toll > 0 ? ` (burn ${toll} blood)` : "") +
          (ignored ? IGNORED_LABEL : ""),
        ...(ignored ? { ignored: true as const } : {}),
        ...(later > 0 ? { tallyTax: later } : {}),
        source,
        count: n,
        inFavor,
        ...(ballot ? { ballot: true as const, swing: ignored ? 0 : ballotSwing(rf, n, inFavor) } : {}),
        ...(voter ? { minion: voter.id } : {}),
        ...(toll > 0 ? { toll } : {}),
        // A ballot's source isn't a minion id, nor is a vote's that a
        // vampire's own text sells, so say who pays.
        ...(toll > 0 && voter && source !== voter.id ? { tollFrom: voter.id } : {}),
      });
    }
  };
  /** A source the card fixed the direction of. No `voter`, so no against
   *  toll — a card-granted vote is untolled by construction, exactly as
   *  the untolled branch of `both`. */
  const oneWay = (source: string, count: number, label: string, inFavor: boolean): void => {
    if (count <= 0) return;
    options.push({
      id: `vote:${source}:${inFavor ? "for" : "against"}`,
      kind: "castVote",
      label: `${label}: ${count} vote${count > 1 ? "s" : ""} ${inFavor ? "for" : "against"}`,
      source,
      count,
      inFavor,
    });
  };
  // "Each vampire with a capacity above N can burn blood to gain votes"
  // (Mob Rule, Rant!). Offered to EVERY Methuselah's vampires, not just
  // the card player's — and repeatable, so it does not spend a vote
  // source. docs/referendum-blood-design.md §1
  // The offer's INDEX rides in the option id. Two cards can each install a
  // blood-vote offer (Mob Rule and Rant! together), and the same vampire then
  // qualifies under both — which produced two options with the identical id
  // `vote:blood:<minion>:for` and broke the unique-id invariant (found by the
  // fuzz, wave 84). The id is what has to be unique; `source` stays
  // `blood:<minion>` because it is the BOOKKEEPING key that
  // `bloodVotesBought` and each offer's `maxBloodPerMinion` are counted
  // against, and widening it would silently stop those caps matching.
  // docs/conditional-reactions-design.md §5
  for (const [offerIndex, offer] of (rf.bloodVoteOffers ?? []).entries()) {
    for (const m of getSeat(state, seat).minions) {
      if (!bloodVoteOfferFor(rf, offer, m)) continue;
      // Bought votes are the vampire's own (owner ruling 2026-10-24): every
      // bar on it bars them, and they go its group's way.
      // docs/vampire-votes-design.md §4.5
      if (!vampireMayVote(rf, m)) continue;
      const direction = voteGroup(rf, m.id).inFavor;
      const n =
        offer.votesPerBlood +
        (offer.bigCapacity !== undefined && capacityOf(m) > offer.bigCapacity
          ? (offer.bigVotesPerBlood ?? 0)
          : 0);
      for (const inFavor of [true, false]) {
        if (direction !== null && direction !== inFavor) continue;
        if (!vampireMayVoteThatWay(rf, m, inFavor)) continue;
        const later = inFavor ? 0 : atTally(m, 1);
        const ignored = inFavor && ignoredWhenFor(rf, m);
        options.push({
          ...(later > 0 ? { tallyTax: later } : {}),
          ...(ignored ? { ignored: true as const } : {}),
          id: `vote:blood:${m.id}:${offerIndex}:${inFavor ? "for" : "against"}`,
          kind: "castVote",
          label: `${m.name}: burn 1 blood for ${n} vote${n > 1 ? "s" : ""} ${
            inFavor ? "for" : "against"
          }${ignored ? IGNORED_LABEL : ""}`,
          source: `blood:${m.id}`,
          count: n,
          inFavor,
          minion: m.id,
          toll: 1,
          tollFrom: m.id,
        });
      }
    }
  }
  const auras = aurasInPlay(state);
  for (const m of getSeat(state, seat).minions) {
    if (!vampireMayVote(rf, m)) continue;
    // THE count — the abstain cards and the forced cast read the same one
    // (docs/vote-changing-design.md §3.1).
    const { votes, ...bonus } = vampireVotes(state, rf, m, auras);
    const label = `${m.name} (${effectiveTitle(m) ?? "titled by a card"})`;
    if (votes + Math.max(bonus.for, bonus.against) > 0) both(m.id, votes, label, m, bonus);
    // Its ballots in the prisci sub-referendum, a source of their own: a
    // priscus with a vote from a card casts each when it likes, one way
    // (p. 28, p. 40). docs/ballots-design.md §2
    const ballots = vampireBallots(rf, m);
    if (ballots > 0) both(ballotSource(m.id), ballots, label, m, undefined, true);
    // Sundown's vote is his own too, so it goes his group's way.
    const own = ownBloodVoteOf(rf, m);
    if (own) both(own.source, own.votes, `${m.name}'s ability`, m, undefined, false, own.blood);
  }
  if (state.edge === seat && !rf.usedSources.includes("edge")) {
    // "…burning the Edge is worth 1 ADDITIONAL vote" (Eat the Rich) — the
    // count is the option's, so the tally reads it without knowing why.
    // docs/in-this-referendum-design.md §2
    //
    // "When you burn the Edge for a vote, you gain an additional vote"
    // (Vincent Day): his controller's, and part of the Edge's vote, so both
    // go one way. In torpor too [LSJ 20011022].
    // docs/sabbat-clans-design.md §8
    const own = getSeat(state, seat)
      .minions.flatMap((m) => m.attached)
      .reduce((n, p) => n + (p.statics.edgeVoteBonus ?? 0), 0);
    both("edge", 1 + (rf.edgeVoteBonus ?? 0) + own, "Burn the Edge");
  }
  // A Methuselah's card-granted votes ("you get +3 votes", Ventrue
  // Headquarters): one source per granting card (p. 28, "or other
  // source"), and per DIRECTION the card printed, each spent on its own.
  // A vampire's grants are not here — they are in its group above.
  // docs/vampire-votes-design.md §4.1
  for (const [cardId, g] of Object.entries(rf.voteGrants)) {
    if (g.seat !== seat) continue;
    if (g.any > 0 && !rf.usedSources.includes(`grant:${cardId}`)) {
      both(`grant:${cardId}`, g.any, g.name);
    }
    if (g.for > 0 && !rf.usedSources.includes(`grantFor:${cardId}`)) {
      oneWay(`grantFor:${cardId}`, g.for, g.name, true);
    }
    if (g.against > 0 && !rf.usedSources.includes(`grantAgainst:${cardId}`)) {
      oneWay(`grantAgainst:${cardId}`, g.against, g.name, false);
    }
  }
  // "Each Methuselah gets an additional vote during each referendum" (Vox
  // Senis): the Methuselah's own vote, like the Edge — no vampire needed —
  // DERIVED from the face-up card, so a card burned mid-referendum takes
  // its uncast votes with it. One source per card and seat: `voteGrants`
  // is keyed by card with one seat, and cannot hold it.
  // docs/malkavian-design.md §12.3
  //
  // "YOU get 1 additional vote during each POLITICAL ACTION" (City Gangrel
  // Connections): the same for its controller alone, and never in a blood
  // hunt, which "is not an action" (p. 35). docs/sabbat-clans-design.md §8
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const p of s.permanents) {
      const yours = s.id === seat && rf.variant === "political" ? (p.statics.controllerPoliticalVotes ?? 0) : 0;
      const n = (p.statics.votePerSeat ?? 0) + yours;
      const source = `table:${p.card.id}:${seat}`;
      if (n > 0 && !rf.usedSources.includes(source)) both(source, n, p.card.name);
    }
  }
  // Ilyana Ravidovich's votes go to her controller, not to her: no `voter`,
  // so they aren't in her group and may go the other way.
  const hunted = huntedControllerVotes(state, rf, seat);
  if (hunted) both(hunted.source, hunted.count, `${hunted.vampire.name}'s ability`);
  // "Any Camarilla vampire older than that anarch can lock to cancel that
  // anarch's votes and ballots" (Emissary) — open to every seat, paid by
  // locking, so only a ready unlocked vampire can take it.
  for (const offer of rf.cancelVoteOffers ?? []) {
    const target = findMinion(state, offer.target);
    if (!target || rf.abstaining?.includes(target.id)) continue;
    for (const m of getSeat(state, seat).minions) {
      if (m.id === target.id || m.kind !== "vampire" || !isReady(m) || m.locked) continue;
      if (m.sect !== offer.sect) continue;
      // "Older" is derived capacity, as "younger" is (`blockerMatches`).
      if (offer.olderOnly && capacityOf(m) <= capacityOf(target)) continue;
      options.push({
        id: `cancelvotes:${m.id}:${target.id}`,
        kind: "cancelVotes",
        label: `${m.name}: lock to cancel ${target.name}'s votes`,
        minion: m.id,
        target: target.id,
        targetSeat: target.controller,
      });
    }
  }
  const cardVoteSpent = rf.usedSources.includes(`cardvote:${seat}`);
  // A blood hunt has no calling card, so no caller vote (p. 35).
  if (
    rf.variant === "political" &&
    seat === rf.caller &&
    !rf.usedSources.includes("caller") &&
    !cardVoteSpent
  ) {
    both("caller", 1, `${rf.cardName} (calling card)`);
  }
  if (!cardVoteSpent) {
    for (const card of getSeat(state, seat).hand) {
      if (!isPoliticalAction(card.name)) continue;
      both(`card:${card.id}`, 1, `Burn ${card.name}`);
    }
  }
  return options;
}

/** One vote source that hasn't been cast, and how far it could go each
 *  way. A source that offers both directions counts on BOTH sides — it
 *  could go either way — and one a card fixed counts only on its own. */
export interface UncastSource {
  seat: SeatId;
  source: string;
  /** 0 for votes in favor that the tally would ignore (Overseer). */
  for: number;
  against: number;
  /** The counts are ballots (p. 40), so they aren't votes to add up. */
  ballot?: true;
}

/**
 * THE VOTES STILL TO COME — the one count, read by `referendumDecided`
 * and by the referendum window (docs/meialua-ideas-design.md §3.11).
 *
 * Counted by walking each standing seat's own polling options, so there
 * is ONE enumeration of what a vote source is. Per SOURCE, because a
 * flexible source is one vote block that could land on either side — not
 * two separate blocks.
 *
 * `include` picks sources: the engine counts them all; the window keeps
 * only what the whole table can see. Both pass an `isPoliticalAction`
 * that answers "no", since a hand is hidden; the engine adds the card
 * votes back by deck, never by hand (`cardVotesNotCast`, question 16 in
 * docs/meialua-ideas-design.md §12).
 *
 * BALLOTS move the prisci block rather than adding votes, so what they can
 * do isn't their number: `for` and `against` count how far the ballots still
 * to come could move the block's votes toward each side. That is up to 6,
 * because a block that changes sides leaves one and joins the other. With it
 * the settle test is exact: the least margin left is every flexible vote and
 * ballot going against, and the greatest every one going for.
 * docs/ballots-design.md §2
 */
export function votesNotCast(
  state: GameState,
  rf: ReferendumFrame,
  isPoliticalAction: (cardName: string) => boolean,
  include: (source: string) => boolean = () => true,
): { for: number; against: number; sources: UncastSource[] } {
  let couldSupport = 0;
  let couldOppose = 0;
  const sources: UncastSource[] = [];
  const ballots = { for: 0, against: 0 };
  for (const s of state.seats) {
    if (s.ousted) continue;
    const bySource = new Map<string, { for: number; against: number; ballot?: true }>();
    for (const o of pollingOptionsFor(state, rf, s.id, isPoliticalAction)) {
      if (o.kind !== "castVote" || !include(o.source)) continue;
      const seen = bySource.get(o.source) ?? { for: 0, against: 0, ...(o.ballot ? { ballot: o.ballot } : {}) };
      if (o.inFavor) seen.for = Math.max(seen.for, o.ignored ? 0 : o.count);
      else seen.against = Math.max(seen.against, o.count);
      bySource.set(o.source, seen);
    }
    for (const [source, seen] of bySource) {
      if (seen.ballot) {
        ballots.for += seen.for;
        ballots.against += seen.against;
      } else {
        couldSupport += seen.for;
        couldOppose += seen.against;
      }
      sources.push({ seat: s.id, source, ...seen });
    }
  }
  const cast = prisciBlock(rf).ballots;
  const now = blockMargin(cast);
  couldSupport += blockMargin({ for: cast.for + ballots.for, against: cast.against }) - now;
  couldOppose += now - blockMargin({ for: cast.for, against: cast.against + ballots.against });
  return { for: couldSupport, against: couldOppose, sources };
}

/** Settled whatever anyone does from here (p. 28: ties fail): **pass**
 *  when `for > against + everything that could oppose`, **fail** when
 *  `for + everything that could support <= against`. */
export function referendumSettled(
  tally: { for: number; against: number },
  notCast: { for: number; against: number },
): "pass" | "fail" | null {
  if (tally.for > tally.against + notCast.against) return "pass";
  if (tally.for + notCast.for <= tally.against) return "fail";
  return null;
}

/**
 * Can a card still be played INTO this referendum's polling step?
 *
 * "Cannot be used during a referendum that is automatically passing"
 * [PIB 20150105] [LSJ 19980107], and with `beforeVotes`, "only usable
 * during a referendum BEFORE votes and ballots are cast". A referendum whose
 * polling has ended (Vox Domini) takes nothing more either.
 *
 * ONE helper, because the rule was spelled at six sites and missing at
 * three: Elder Kindred Network, Bribes and Malkavian Rider Clause print
 * "before votes and ballots are cast" and were offered after them.
 * `settle` skips polling on an automatic pass, so that half is structural
 * today; it is kept so the guard does not depend on the loop.
 * docs/referendum-outcomes-design.md §3.3
 */
export function referendumOpenToPlay(
  rf: ReferendumFrame,
  opts: { beforeVotes?: boolean } = {},
): boolean {
  if (rf.autoPass || rf.pollingEnded) return false;
  return !opts.beforeVotes || castsIn(rf).length === 0;
}

/** Has this vampire anything to abstain FROM, or to change — votes or
 *  ballots it could cast, votes it could buy, or any it has cast? A vampire
 *  with none of these is a futile target (docs/futile-options-design.md).
 *  Not the bars: a vampire barred from voting may still have cast. A priscus's
 *  ballot is a voice: these cards apply "to Priscus votes and ballots"
 *  [LSJ 19971001]. */
export function hasVoice(state: GameState, rf: ReferendumFrame, m: MinionState): boolean {
  if (castsIn(rf).some((v) => v.minion === m.id)) return true;
  if (vampireBallots(rf, m) > 0) return true;
  const v = vampireVotes(state, rf, m);
  if (v.votes + Math.max(v.for, v.against) > 0 || ownBloodVoteOf(rf, m)) return true;
  return (rf.bloodVoteOffers ?? []).some((o) => bloodVoteOfferFor(rf, o, m));
}
