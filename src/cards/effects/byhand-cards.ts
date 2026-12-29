/**
 * The by-hand versions that neither the hand readers nor a built spec gives
 * (docs/hand-play-built-cards-design.md §3, "As built (step 6)"): cards whose
 * rules are in a handler of their own, and the short list of cards that have
 * no by-hand version. `byhand.ts` reads this file, and nothing else does.
 *
 * Each checks what its card prints: type, window, timing, cost,
 * requirements, and limits (§2). Where the built card's own options check
 * that and no more, or can't be played without a card or a vampire to name,
 * they're used as they are. Its effect is its player's hand window.
 */

import type {
  CardHandler,
  CardInstance,
  CardPlayFrame,
  DisciplineLevel,
  EngineOps,
  LegalOption,
  MinionId,
  PlayContext,
} from "../../engine/index.ts";
import { blockEligibleSeats, findMinion, getSeat, minionsDirectedAt, playOptionId } from "../../engine/index.ts";
import { approximationActor, gehennaCardsInPlay, outOfTurnOpen, putMasterInPlay } from "./cards.ts";
import { asAnnouncedOpen, raiseHandWindow } from "./compile.ts";
import type { CardSpec } from "./spec.ts";

/**
 * The cards that no by-hand play could do, each with the reason, in a plain
 * sentence for the owner. A card belongs here only when no hand tool can do
 * what the card is for.
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  "Absolution of the Diabolist": "No hand tool cancels a blood hunt.",
  Amaranth: "No hand tool commits diablerie.",
  Banishment: "No hand tool moves a vampire in play to the uncontrolled region.",
  "Disarming Presence": "It locks each vampire as they vote, and its hand window closes before anybody votes.",
  Frenzy: "No hand tool stops a vampire from using equipment or presses.",
  "Golconda: Inner Peace": "No hand tool removes a vampire in play from the game, and burning the vampire isn't the same.",
  "Hostile Takeover": "No hand tool gives a Methuselah control of another's vampire.",
  "Kindred Coercion": "No hand tool makes a vampire abstain or changes their votes.",
  "Lay Low": "No hand tool moves a vampire in play to the uncontrolled region.",
  "Malkavian Time Auction": "No hand tool gives a Methuselah control of another's card.",
  "On the Qui Vive": "No hand tool wakes a minion.",
  "Telepathic Vote Counting": "No hand tool cancels a referendum or makes a vampire abstain.",
  "Two Wrongs": "No hand tool changes the target of a bleed.",
  "Vox Domini": "No hand tool makes a referendum fail.",
};

type PlayOption = Extract<LegalOption, { kind: "playCard" }>;

/** A by-hand version in code. */
export interface WrittenPlay {
  /** Its lines, as the built card's level and variant. */
  lines: ReadonlyArray<{ level: DisciplineLevel; variant?: string }>;
  /** The level that comes from the built spec instead. The card's own code
   *  is only for its other line. */
  fromSpec?: DisciplineLevel;
  /** The options now, each with the variant of its built line, if it has
   *  one. `byhand.ts` adds the mark. Without it, they're the built ones. */
  options?(built: CardHandler, card: CardInstance, ctx: PlayContext): LegalOption[];
  /** `play` has the built line's variant. */
  resolve(play: CardPlayFrame, ops: EngineOps, built: CardHandler): void;
}

export type ByHandCard =
  /** Its play is the built one, whole: it only puts the card in play, or
   *  what it does besides is how the card gets there (§5). */
  | "entersAsBuilt"
  /** Its built spec has every check that it prints. Its own code is only
   *  about its effect. */
  | "builtSpec"
  /** A by-hand spec, written out. */
  | { spec: CardSpec }
  | WrittenPlay;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

type Window = Omit<Parameters<typeof raiseHandWindow>[1], "seat" | "cardName" | "cardId">;

/** Open the hand window of the card that just resolved. */
function open(play: CardPlayFrame, ops: EngineOps, more: Window = {}): void {
  raiseHandWindow(ops, { seat: play.seat, cardName: play.card.name, cardId: play.card.id, actor: play.minion, ...more });
}

/** The window of a cancel: it names the card being played, whose play is
 *  right under it, for the cancel tool. */
function openOnPending(play: CardPlayFrame, ops: EngineOps, more: Window = {}): void {
  const top = ops.state.frames.at(-1);
  open(play, ops, { ...(top?.kind === "cardPlay" && !top.canceled ? { pending: top.card.id } : {}), ...more });
}

function option(
  card: CardInstance,
  by: { minion?: MinionId; mode?: DisciplineLevel; variant?: string } = {},
): LegalOption {
  const { minion = null, mode = null, variant } = by;
  return {
    id: playOptionId(card.name, mode, ...(minion ? [minion] : []), ...(variant ? [variant] : []), card.id),
    kind: "playCard",
    label: variant ? `${card.name} (${variant})` : card.name,
    card: card.id,
    name: card.name,
    minion,
    mode,
    params: variant ? { variant } : {},
  };
}

const plays = (options: LegalOption[]): PlayOption[] => options.filter((o): o is PlayOption => o.kind === "playCard");

/** "A minion can't play the same action modifier more than once during an
 *  action" (p. 12). */
const playedThisAction = (ctx: PlayContext, minion: MinionId | null, name: string): boolean =>
  ctx.action?.played.some((p) => p.minion === minion && p.card === name) === true;

/** "Cancel … as it is played": the built card's window, target, and price,
 *  and the cancel tool. `cantDo` is the text that no tool does. */
const cancel = (cantDo?: string): WrittenPlay => ({
  lines: [{ level: "basic" }],
  resolve: (play, ops) => openOnPending(play, ops, cantDo ? { cantDo } : {}),
});

/** The same, by a card that stays in play. */
const cancelAndEnter = (cantDo?: string): WrittenPlay => ({
  lines: [{ level: "basic" }],
  resolve(play, ops) {
    openOnPending(play, ops, cantDo ? { cantDo } : {});
    ops.putPermanentInPlay({ card: play.card, seat: play.seat, attachTo: null, statics: {}, tags: [] });
  },
});

const handWindow = (cantDo: string, more: { beforeBurn?: true } = {}) =>
  ({ kind: "handWindow", ...more, builtCard: { cantDo } }) as const;

// ---------------------------------------------------------------------------
// The cards
// ---------------------------------------------------------------------------

export const BY_HAND_CARDS: Readonly<Record<string, ByHandCard>> = {
  Alamut: "entersAsBuilt",
  "Carver's Meat Packing and Storage": "entersAsBuilt",
  "The Coven": "entersAsBuilt",
  "Dead Pool": "entersAsBuilt",
  "Dreams of the Sphinx": "entersAsBuilt",
  "Dummy Corporation": "entersAsBuilt",
  "Gambit Accepted": "entersAsBuilt",
  "Powerbase: Madrid": "entersAsBuilt",
  "Ravnos Cache": "entersAsBuilt",
  Vessel: "entersAsBuilt",
  "Visit from the Capuchin": "entersAsBuilt",
  "Wasserschloss Anif, Austria": "entersAsBuilt",
  "Week of Nightmares": "entersAsBuilt",
  // The bids decide whether the card enters play.
  "Extremis Boon": "entersAsBuilt",
  // Each enters play as the price, or the mark, of what it stops: a block, a
  // bleed's pool, a trip to torpor, a hunt's blood.
  "Lesser Boon": "entersAsBuilt",
  "Major Boon": "entersAsBuilt",
  "Minor Boon": "entersAsBuilt",
  "Masquerade Endangered": "entersAsBuilt",
  // "Diablerize an older vampire in torpor and put this card on the acting
  // anarch."
  "Stealing Years": "entersAsBuilt",

  // "Choose a vampire who cast any votes in the most recent referendum": the
  // choice is the player's, with the damage.
  "Tribunal Judgment": "builtSpec",

  // "Requires a baron. Usable by a locked baron."
  "Organized Resistance": {
    spec: {
      krcgId: 102230,
      name: "Organized Resistance",
      cardType: "reaction",
      bloodCost: 0,
      requiresTitle: ["baron"],
      usable: ["alsoByLockedMinion"],
      modes: [
        {
          level: "basic",
          discipline: null,
          effects: [
            handWindow(
              "Also usable to unlock a locked Anarch you control; that Anarch attempts to block with +1 intercept, even if intercept is not yet needed.",
            ),
          ],
        },
      ],
    },
  },

  // "More than one Discipline can be used to play this card." Obfuscate's
  // stealth is part of the announcement, so it has a line of its own. Any of
  // the three plays the card, and the window is the same.
  "The Platinum Protocol": {
    spec: {
      krcgId: 102232,
      name: "The Platinum Protocol",
      cardType: "action",
      bloodCost: 0,
      requiresSect: ["anarch"],
      usable: [],
      modes: ([
        { discipline: "obf", stealth: true },
        { discipline: ["pre", "pro"], stealth: false },
      ] as const).map(({ discipline, stealth }) => ({
        level: "basic" as const,
        ...(stealth ? { variant: "stealth" } : {}),
        discipline: typeof discipline === "string" ? discipline : [...discipline],
        effects: [
          { kind: "actionBleed" as const, bonus: 0 },
          ...(stealth ? [{ kind: "actionStealth" as const, amount: 1 }] : []),
          handWindow("Put 1 corruption counter on a minion controlled by the target Methuselah if the bleed is successful (for 1 or more).", {
            beforeBurn: true,
          }),
        ],
      })),
    },
  },

  "Sudden Reversal": cancel(),
  "Direct Intervention": cancel(),
  Wash: cancel(
    "That Methuselah gets +1 master phase action immediately, or at the start of their next master phase if the canceled card is an out-of-turn master.",
  ),
  "Contingency Planning": cancel("If more than 1 pool is bled in this action, ignore the excess."),
  "Dark Influences": cancelAndEnter("That card cannot be played again this turn."),
  "Not to Be": cancelAndEnter(),

  "Hide the Mind": {
    lines: [{ level: "basic" }, { level: "superior" }],
    // The superior line is an action modifier.
    options: (built, card, ctx) =>
      plays(built.options(card, ctx)).filter((o) => o.mode !== "superior" || !playedThisAction(ctx, o.minion, card.name)),
    resolve: (play, ops) => openOnPending(play, ops),
  },

  "Emergency Preparations": {
    lines: [{ level: "basic" }, { level: "basic", variant: "unlock" }],
    options(built, card, ctx) {
      if (ctx.window !== "turn.minion") return built.options(card, ctx);
      // "If there are at least two Gehenna cards in play, you may play this
      // card during your minion phase."
      if (ctx.turnSeat !== ctx.seat || !outOfTurnOpen(ctx, { ownTurn: true }) || gehennaCardsInPlay(ctx.state) < 2) return [];
      return [option(card, { variant: "unlock" })];
    },
    resolve(play, ops) {
      if (play.params["variant"] === "unlock") open(play, ops);
      else openOnPending(play, ops);
    },
  },

  "Approximation of Loyalty": {
    lines: [{ level: "basic" }, { level: "superior" }],
    options(built, card, ctx) {
      const af = ctx.action;
      if (!af || playedThisAction(ctx, af.acting, card.name)) return [];
      if (ctx.window !== "action.effects") return built.options(card, ctx);
      // "Only usable as the action is announced."
      const m = asAnnouncedOpen(ctx, af) ? approximationActor(ctx, false, built) : null;
      return m ? [option(card, { minion: m.id, mode: "basic" })] : [];
    },
    resolve(play, ops) {
      if (play.mode === "superior") {
        openOnPending(play, ops, { cantDo: "No more action modifiers can be played on this action." });
      } else {
        open(play, ops, { actionId: ops.action()?.actionId ?? null, cantDo: "That minion cannot block this action." });
      }
    },
  },

  // "Burn the acting minion. (The action is not successful.)"
  "Archon Investigation": {
    lines: [{ level: "basic" }],
    resolve: (play, ops) => open(play, ops, { actionId: ops.action()?.actionId ?? null }),
  },

  "Special Report": {
    lines: [{ level: "basic" }],
    options(_built, card, ctx) {
      const af = ctx.action;
      if (ctx.window !== "action.effects" || !af || !outOfTurnOpen(ctx)) return [];
      // Before a block, or during one of your own [ANK 20181122-2].
      const ba = ctx.blockAttempt;
      const yours = ba
        ? ba.blockerSeat === ctx.seat
        : af.step === "A" &&
          !af.pendingAutoBlock &&
          blockEligibleSeats(ctx.state, af).includes(ctx.seat) &&
          !af.declinedBlocks.includes(ctx.seat);
      return yours ? [option(card)] : [];
    },
    resolve: (play, ops) =>
      open(play, ops, {
        actionId: ops.action()?.actionId ?? null,
        cantDo: "Once this action you may burn 1 pool to give that vampire +1 intercept.",
      }),
  },

  "Warning Sirens": {
    lines: [
      { level: "basic", variant: "intercept" },
      { level: "basic", variant: "dodge" },
    ],
    options(_built, card, ctx) {
      if (!outOfTurnOpen(ctx)) return [];
      if (ctx.window === "combat.beforeRange" || ctx.window === "combat.beforeStrikes") {
        return ctx.combat ? [option(card, { variant: "dodge" })] : [];
      }
      // Intercept is for a block that's being attempted (p. 26), by "a
      // minion targeted by a directed action".
      const { action: af, blockAttempt: ba } = ctx;
      const targeted =
        ctx.window === "action.effects" && af && ba && minionsDirectedAt(ctx.state, af).some((t) => t.id === ba.blocker);
      return targeted ? [option(card, { variant: "intercept" })] : [];
    },
    resolve(play, ops) {
      if (play.params["variant"] === "dodge") open(play, ops, { cantDo: "That minion gets an optional strike: dodge this round." });
      else open(play, ops, { actionId: ops.action()?.actionId ?? null });
    },
  },

  // The votes are the chosen anarch's own, so the play names the anarch.
  Emissary: {
    lines: [{ level: "basic" }],
    resolve(play, ops) {
      const voter = play.params["target"];
      open(play, ops, {
        ...(voter ? { voter } : {}),
        cantDo: "Any Camarilla vampire older than that anarch can lock to cancel that anarch's votes and ballots.",
      });
    },
  },

  // "Play this card from your hand to your ash heap as an out-of-turn master
  // to gain 3 votes in that referendum." Its other play only enters.
  "Vox Senis": {
    lines: [{ level: "basic" }, { level: "basic", variant: "hand" }],
    resolve(play, ops, built) {
      if (play.params["variant"] === "hand") open(play, ops, { ownVotes: true });
      else built.resolve(play, ops);
    },
  },

  // "Give pool to a Methuselah with no pool to keep them in the game, and
  // put this card in play."
  "Life Boon": {
    lines: [{ level: "basic" }],
    options(_built, card, ctx) {
      if (ctx.window !== "oust" || !outOfTurnOpen(ctx)) return [];
      return ctx.state.seats
        .filter((s) => !s.ousted && s.pool <= 0 && s.id !== ctx.seat)
        .map((s): LegalOption => ({
          ...(option(card) as PlayOption),
          id: playOptionId(card.name, null, s.id, card.id),
          label: `${card.name} — ${s.id}`,
          params: { seat: s.id },
        }));
    },
    resolve(play, ops) {
      const target = play.params["seat"];
      if (!target || getSeat(ops.state, target).ousted) return;
      open(play, ops);
      putMasterInPlay(play, ops);
      const entry = getSeat(ops.state, play.seat).permanents.find((p) => p.card.id === play.card.id);
      if (entry) entry.boonTarget = target;
    },
  },

  // "Put this card on a vampire … Combat ends. This vampire is locked and
  // sent to torpor."
  Rötschreck: {
    lines: [{ level: "basic" }],
    resolve(play, ops) {
      const m = findMinion(ops.state, play.params["target"] ?? "");
      if (!m) return;
      open(play, ops);
      ops.putPermanentInPlay({
        card: play.card,
        seat: m.controller,
        attachTo: m.id,
        statics: { bearerDoesNotUnlock: true },
        tags: [play.card.name],
        controller: play.seat,
      });
    },
  },

  // "The hunting vampire gets +2 hunt this action and put this card on them."
  "Tainted Vitae": {
    lines: [{ level: "basic" }],
    resolve(play, ops) {
      const af = ops.action();
      const hunter = af && findMinion(ops.state, af.acting);
      if (!af || !hunter) return;
      open(play, ops, { actionId: af.actionId });
      ops.putPermanentInPlay({
        card: play.card,
        seat: hunter.controller,
        attachTo: hunter.id,
        statics: { bleedAgainstControllerBloodTax: 1 },
        tags: [play.card.name],
        controller: play.seat,
      });
    },
  },

  // The strike comes from the built spec. "Burn the opposing vampire instead
  // of sending that vampire to torpor."
  Decapitate: {
    lines: [{ level: "superior" }],
    fromSpec: "basic",
    options: (built, card, ctx) => plays(built.options(card, ctx)).filter((o) => o.mode === "superior"),
    resolve: (play, ops) => open(play, ops),
  },

  // The prevention comes from the built spec.
  "Undead Persistence": {
    lines: [{ level: "basic" }],
    fromSpec: "superior",
    options: (built, card, ctx) => plays(built.options(card, ctx)).filter((o) => o.mode === "basic"),
    resolve: (play, ops) =>
      open(play, ops, {
        cantDo:
          "Instead, this vampire gets an optional press,  will not go to torpor until combat ends but is still considered wounded and can be burned as normal. If three rounds of combat pass with no cards played, combat ends. This vampire is sent into torpor after combat.",
      }),
  },

  // "Instead, this vampire goes to torpor." "…and this vampire gains 2 blood."
  "Reform Body": {
    lines: [{ level: "basic" }, { level: "superior" }],
    resolve: (play, ops) => open(play, ops, play.minion ? { burning: play.minion } : {}),
  },
};
