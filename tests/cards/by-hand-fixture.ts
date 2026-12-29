/**
 * A table where any built card can be played by hand
 * (docs/hand-play-built-cards-design.md, steps 3 to 6), and the walks that
 * reach its option. `hand-play-built*.test.ts` loop over every such card
 * with it.
 */
import { byHandVersion, staysInPlay } from "../../src/cards/effects/byhand.ts";
import { BY_HAND_CARDS } from "../../src/cards/effects/byhand-cards.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { HAND_WINDOW_KEY } from "../../src/cards/effects/compile.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { CardSpec } from "../../src/cards/effects/spec.ts";
import { handBuiltDef } from "../../src/cards/hand-built.ts";
import registryFile from "../../src/cards/registry.json" with { type: "json" };
import type { CardRegistry, LibraryCardDef } from "../../src/cards/types.ts";
import type { DecisionPoint, GameState, LegalOption, MinionState, PermanentInPlay, Sect } from "../../src/engine/index.ts";
import { TITLE_SECT, VtesEngine, playedByHand } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

export type PlayOption = Extract<LegalOption, { kind: "playCard" }>;

/** Every built library card, by name. */
export const LIBRARY: ReadonlyMap<string, LibraryCardDef> = new Map(
  Object.values((registryFile as unknown as CardRegistry).entries).flatMap((e) =>
    e.supported && e.card.kind === "library" ? [[e.card.name, e.card] as const] : [],
  ),
);

export const specNamed = (name: string): CardSpec | undefined => cardSpecs.find((s) => s.name === name);

/** The built cards that have a by-hand option. */
export const BY_HAND: string[] = [...LIBRARY.keys()].filter((n) => byHandVersion(n, testRegistry[n]!) !== null);

const DISCIPLINES = [
  "abo", "ani", "aus", "cel", "chi", "cha", "dai", "dem", "dom", "for", "mal", "mel", "myt", "nec", "obe", "obf", "obl",
  "obt", "pot", "pre", "pro", "qui", "san", "ser", "spi", "str", "tem", "tha", "thn", "val", "vic", "vis",
];
export const EVERY_DISCIPLINE =Object.fromEntries(DISCIPLINES.map((d) => [d, "superior" as const]));

/** A vampire who meets every requirement that `name` prints. */
export function playerOf(name: string, id: string, seat: string, over: Partial<MinionState> = {}): MinionState {
  const written = BY_HAND_CARDS[name];
  const s = typeof written === "object" && "spec" in written ? written.spec : specNamed(name);
  const d = handBuiltDef(LIBRARY.get(name)!);
  const clan = s?.requiresClan?.[0] ?? s?.requiresControlledClan?.[0] ?? d?.requiresClans[0] ?? null;
  const printed = s?.requiresTitle?.[0] ?? s?.requiresControlledTitle?.[0] ?? (d?.requiresTitles[0] as MinionState["title"]) ?? null;
  const sect = (s?.requiresSect?.[0] ??
    s?.requiresControlledSect?.[0] ??
    d?.requiresSects[0]?.toLowerCase() ??
    (printed && TITLE_SECT[printed]) ??
    (s?.requiresNotSect?.includes("camarilla") ? "sabbat" : "camarilla")) as Sect;
  const titled = printed ?? (s?.requiresTitled || d?.requiresTitled ? TITLE_OF[sect]! : null);
  const capacity = s?.requiresMaxCapacity ?? 9;
  return makeMinion(id, seat, {
    disciplines: { ...EVERY_DISCIPLINE },
    clan,
    sect,
    title: s?.requiresUntitled ? null : titled,
    capacity,
    blood: Math.min(6, capacity),
    ...(s?.requiresRedList ? { redList: true as const } : {}),
    ...(s?.requiresAttachedTag ? { attached: [carrying(`${id}tag`, s.requiresAttachedTag)] } : {}),
    ...over,
  });
}

const TITLE_OF: Partial<Record<Sect, NonNullable<MinionState["title"]>>> = {
  camarilla: "prince",
  sabbat: "archbishop",
  anarch: "baron",
};

const carrying = (id: string, tags: string[]): PermanentInPlay => ({
  card: { id, name: ".44 Magnum" },
  locked: false,
  usedThisPhase: false,
  statics: {},
  tags,
});

/** Alice, Bob, and Carol, each with two of those vampires and an ally, and
 *  `name` in `seat`'s hand. The switch is on unless `on` says otherwise. */
export function tableFor(name: string, seat: string, on: boolean | null = true): GameState {
  const state = threeSeatGame();
  for (const s of state.seats) {
    const i = s.id[0]!;
    s.pool = 20;
    s.hand = s.id === seat ? [{ id: "X", name }] : [];
    s.minions = [playerOf(name, `${i}1`, s.id), playerOf(name, `${i}2`, s.id), makeAlly(`${i}A`, s.id, 2)];
    s.library = Array.from({ length: 5 }, (_, n) => ({ id: `${i}lib${n}`, name: "Conditioning" }));
  }
  if (on !== null) state.handPlayBuilt = { on };
  return state;
}

export const engineOf = (state: GameState): VtesEngine =>
  new VtesEngine(state, registryFor(state, testRegistry), (s) => registryFor(s, testRegistry));

export const byHandOf = (dp: DecisionPoint | null, name?: string): PlayOption[] =>
  (dp?.options ?? []).filter(
    (o): o is PlayOption => o.kind === "playCard" && playedByHand(o.params) && (name === undefined || o.name === name),
  );
export const builtOf = (dp: DecisionPoint | null, name?: string): PlayOption[] =>
  (dp?.options ?? []).filter(
    (o): o is PlayOption => o.kind === "playCard" && !playedByHand(o.params) && (name === undefined || o.name === name),
  );

/** How a walk goes until the card's player gets the option. */
export interface Walk {
  /** Who holds the card. It's Alice's turn, and Bob is her prey. */
  holder: "Alice" | "Bob" | "Carol";
  /** What Alice does first: the start of an option's ID, or a pattern in
   *  it. Without one, the card itself is her action or her master. */
  start?: string | RegExp;
  /** Alice also holds this card. */
  also?: string;
  /** Bob tries to block. With no intercept, he succeeds against a bleed and
   *  fails against a hunt. */
  block?: true;
  /** More cards in hand, by name. */
  extra?: Partial<Record<"Alice" | "Bob", string[]>>;
  /** Taken one after the other once Alice has started, each as soon as
   *  whoever decides has it: a maneuver, a press, the card to cancel. */
  moves?: RegExp[];
  /** Changes to the table before the first decision. */
  fix?: (s: GameState) => void;
}

const minion = (s: GameState, id: string): MinionState => s.seats.flatMap((x) => x.minions).find((m) => m.id === id)!;
const bobLocked = (s: GameState): void => {
  minion(s, "B1").locked = true;
  minion(s, "B2").locked = true;
};
const smaller = (id: string) => (s: GameState): void => {
  Object.assign(minion(s, id), { capacity: 3, blood: 2, title: null });
};
const undead = (s: GameState): void => {
  // An ally's own tags are on its own entry.
  minion(s, "AA").attached = [carrying("AA", ["wraith"])];
};
const set = (id: string, over: Partial<MinionState>) => (s: GameState): void => void Object.assign(minion(s, id), over);

const location = (id: string, name: string): PermanentInPlay => ({
  card: { id, name },
  locked: false,
  usedThisPhase: false,
  statics: {},
  tags: ["location"],
});

/** A referendum with nothing to choose, for a card played in one. */
const VOTE = "Ancient Influence";

const ACTION_WALKS: Walk[] = [
  { holder: "Alice" },
  // "Enter combat with an older vampire", "with a locked minion", "who has 3
  // or fewer blood": a rush keeps whom it can be aimed at.
  {
    holder: "Alice",
    fix: (s) => {
      Object.assign(minion(s, "B1"), { capacity: 11, blood: 2, locked: true });
    },
  },
  { holder: "Alice", fix: (s) => void (minion(s, "A1").inTorpor = true) },
  { holder: "Alice", fix: (s) => void (minion(s, "A1").locked = true) },
];
const MASTER_WALKS: Walk[] = [
  {
    holder: "Alice",
    fix: (s) => {
      const turn = s.frames[0]!;
      if (turn.kind !== "turn") throw new Error("no turn");
      turn.phase = "master";
      turn.masterActionsLeft = 1;
    },
  },
];
const OTHER_WALKS: Walk[] = (["Alice", "Bob"] as const).flatMap((holder): Walk[] => [
  { holder, start: "bleed:A1" },
  { holder, start: "bleed:A1", block: true },
  { holder, start: "bleed:A1", block: true, fix: smaller("B1") },
  { holder, start: "bleed:A1", fix: smaller("A1") },
  { holder, start: "bleed:A1", block: true, fix: smaller("A1") },
  { holder, start: "bleed:AA", fix: undead },
  { holder, start: "bleed:A1", fix: bobLocked },
  { holder, start: "hunt:A1" },
  { holder, start: "hunt:A1", block: true },
  { holder, start: `play:${VOTE}:`, also: VOTE },
  { holder, start: `play:${VOTE}:`, also: VOTE, fix: set("A1", { sect: "camarilla", title: "prince" }) },
  { holder, start: "play:Screamer:", also: "Screamer", fix: (s) => void (minion(s, "A1").clan = "Hecata") },
]);

/** Alice's first vampire rushes Bob's. */
const RUSH = /^play:Bum's Rush:\w+:A1:B1:/;

/** `name` ready to use on a minion. */
const wearing = (id: string, name: string): PermanentInPlay => {
  const h = testRegistry[name]!;
  return { card: { id, name }, locked: false, usedThisPhase: false, statics: h.permanentStatics ?? {}, tags: h.permanentTags ?? [] };
};
const attach = (to: string, ...cards: PermanentInPlay[]) => (s: GameState): void => void minion(s, to).attached.push(...cards);

const LONG = /^play:Fake Out:basic:\w+:[AB]x\d$/;
const AGAIN = /^play:Boxed In:basic:\w+:continue:[AB]x\d$/;
const SHOOT = /^ability:\.44 Magnum:gun:.*strike$/;
const combatWalk = (holder: "Alice" | "Bob", more: Partial<Walk> = {}): Walk => ({ holder, start: RUSH, also: "Bum's Rush", ...more });

/**
 * One combat, A1 against B1, seen from both sides: at close range, at long
 * range, in a second round, in a second round at long range, with a gun, by
 * the stronger of the two, against somebody younger, and as the other side
 * plays a grapple, a frenzy, and a strike card.
 */
const COMBAT_WALKS: Walk[] = (["Alice", "Bob"] as const).flatMap((holder): Walk[] => {
  const [me, foe] = holder === "Alice" ? (["A1", "B1"] as const) : (["B1", "A1"] as const);
  const other = holder === "Alice" ? "Bob" : "Alice";
  const theirs = (n: string): Partial<Walk> => ({ extra: { [other]: [n] }, moves: [new RegExp(`^play:${n}:basic:${foe}:(?!hand)`)] });
  return [
    combatWalk(holder),
    combatWalk(holder, { extra: { Alice: ["Fake Out"] }, moves: [LONG] }),
    combatWalk(holder, { extra: { Alice: ["Boxed In"] }, moves: [AGAIN] }),
    combatWalk(holder, { extra: { Alice: ["Boxed In", "Fake Out"] }, moves: [AGAIN, LONG] }),
    combatWalk(holder, {
      extra: { Alice: ["Boxed In"] },
      fix: attach(me, wearing("gun", ".44 Magnum")),
      moves: [SHOOT, AGAIN, SHOOT],
    }),
    combatWalk(holder, { fix: set(me, { strength: 3 }) }),
    combatWalk(holder, { fix: smaller(foe) }),
    combatWalk(holder, theirs("Immortal Grapple")),
    combatWalk(holder, theirs("Drawing Out the Beast")),
    combatWalk(holder, theirs("Dodge")),
  ];
});

const masterPhase = MASTER_WALKS[0]!.fix!;
const together = (...fixes: Array<(s: GameState) => void>) => (s: GameState): void => fixes.forEach((f) => f(s));
const gehenna = (...names: string[]) => (s: GameState): void =>
  void s.seats[1]!.permanents.push(...names.map((n, i) => ({ ...location(`ge${i}`, n), tags: ["event", "gehenna"] })));
const discardPhase = (s: GameState): void => {
  const turn = s.frames[0]!;
  if (turn.kind !== "turn") throw new Error("no turn");
  turn.phase = "discard";
  turn.discardActionsLeft = 1;
};
/** What Alice plays, for the cards that cancel it. */
const MASTER: Partial<Walk> = { start: "play:The Barrens:", also: "The Barrens", fix: masterPhase };
const VOTES: Partial<Walk> = { start: `play:${VOTE}:`, also: VOTE };
const MISDIRECT = /^play:Telepathic Misdirection:superior:B1:(?!hand)/;

/** The cards whose printed timing needs a table of its own. */
const SPECIAL: Record<string, Walk[]> = {
  "Sudden Reversal": [{ holder: "Bob", ...MASTER }],
  Wash: [{ holder: "Bob", ...MASTER }],
  "Direct Intervention": [{ holder: "Bob", ...VOTES }],
  "Contingency Planning": [
    { holder: "Alice", start: "bleed:A1", extra: { Bob: ["Deflection"] }, moves: [/^play:Deflection:basic:B1:(?!hand)/] },
  ],
  "Hide the Mind": [
    combatWalk("Alice", { extra: { Bob: ["Read Intentions"] }, moves: [/^play:Read Intentions:superior:B1:(?!hand)/] }),
    { holder: "Alice", start: "bleed:A1", extra: { Bob: ["Telepathic Misdirection"] }, moves: [MISDIRECT] },
  ],
  "Approximation of Loyalty": [
    {
      holder: "Alice",
      start: "bleed:A1",
      fix: smaller("B1"),
      extra: { Bob: ["Telepathic Misdirection"] },
      moves: [MISDIRECT],
    },
  ],
  "Emergency Preparations": [
    { holder: "Bob", start: "play:Torpid Blood:", also: "Torpid Blood", fix: discardPhase },
    { holder: "Alice", fix: together(gehenna("Thirst", "The Rising"), set("A1", { locked: true })) },
  ],
  "Archon Investigation": [{ holder: "Bob", start: "bleed:A1", fix: set("A1", { bleedAmount: 4 }) }],
  "Special Report": [{ holder: "Bob", start: "bleed:A1" }],
  "Warning Sirens": [{ ...combatWalk("Bob"), block: true }, combatWalk("Bob")],
  "Vox Senis": [{ holder: "Bob", ...VOTES }],
  "Tribunal Judgment": [
    {
      holder: "Alice",
      fix: (s) => {
        const turn = s.frames[0]!;
        if (turn.kind !== "turn") throw new Error("no turn");
        s.lastReferendum = { turnNumber: turn.turnNumber, votesByMinion: { B1: 2 } };
      },
    },
  ],
  // One of them goes to torpor from the first strike, so the other can burn
  // them, or they can stay in the fight.
  Decapitate: [combatWalk("Alice", { fix: set("B1", { blood: 0 }) })],
  "Undead Persistence": [combatWalk("Bob", { fix: set("B1", { blood: 0 }) })],
  "Reform Body": [{ holder: "Bob", start: "diablerize:A1:B1", fix: set("B1", { inTorpor: true, blood: 1 }) }],
  "High Ground": [combatWalk("Alice", { fix: attach("A1", { ...carrying("wings", ["flight"]) }) })],
  "Nosferatu Putrescence": [combatWalk("Alice", { fix: set("B1", { clan: "Nosferatu" }) })],
  "Pack Alpha": [combatWalk("Alice", { fix: attach("A1", wearing("crow", "Raven Spy")) })],
  Magazine: [combatWalk("Alice", { extra: { Alice: ["Manstopper Rounds"] }, fix: attach("A1", wearing("gun", ".44 Magnum")) })],
  // "Successfully blocked by a vampire of the same clan."
  "Clan Loyalty": [{ holder: "Alice", start: "bleed:A1", block: true, fix: (s) => ["A1", "B1"].forEach((id) => set(id, { clan: "Brujah" })(s)) }],
  "Cardinal Sin: Insubordination": [
    { holder: "Bob", start: "bleed:A1", block: true, fix: set("A1", { sect: "sabbat", title: null }) },
  ],
  "Banner of Neutrality": [{ holder: "Bob", start: "bleed:A1", fix: set("A1", { sect: "camarilla", title: null }) }],
  "Circumspect Revelation": [{ holder: "Alice", start: "bleed:A1", block: true, fix: set("B1", { sect: "sabbat" }) }],
  "The Kiss of Ra": [{ holder: "Alice", start: "bleed:A1", block: true, fix: set("B1", { disciplines: {} }) }],
  "Mistaken Identity": [{ holder: "Bob", start: "hunt:A1", fix: set("A1", { clan: "Ventrue antitribu" }) }],
  Rebirth: [{ holder: "Alice", start: "diablerize:A1:B1", fix: set("B1", { inTorpor: true, blood: 1 }) }],
  Esteem: [{ holder: "Alice", start: RUSH, also: "Bum's Rush", fix: (s) => void (s.edge = "Bob") }],
  "Unseen Hibernation": [{ holder: "Bob", start: RUSH, also: "Bum's Rush", fix: smaller("A1") }],
  // Only a non-anarch minion's action, against locked and unlocked vampires,
  // and "bled by a younger vampire".
  "The Mole": [
    {
      holder: "Bob",
      start: "bleed:A1",
      fix: (s) => {
        bobLocked(s);
        set("A1", { sect: "camarilla", title: null })(s);
      },
    },
    { holder: "Bob", start: "bleed:A1", fix: set("A1", { sect: "camarilla", title: null, capacity: 3, blood: 2 }) },
  ],
  "Go-getter": [{ holder: "Alice", start: RUSH, also: "Bum's Rush", block: true, fix: (s) => void (minion(s, "B1").locked = false) }],
  // It calls the referendum of a card from the hand.
  "Charming Lobby": [{ holder: "Alice", extra: { Alice: [VOTE] } }],
  "Nest of Eagles": [{ holder: "Bob", start: "bleed:A1", fix: set("A1", { clan: null }) }],
};

// ---------------------------------------------------------------------------
// Cards that stay in play (step 4)
// ---------------------------------------------------------------------------

/** The built cards that stay in play, and those that don't. */
export const STAYS: string[] = BY_HAND.filter((n) => staysInPlay(n, testRegistry[n]!));
export const ONE_SHOTS: string[] = BY_HAND.filter((n) => !staysInPlay(n, testRegistry[n]!));

/** A vampire the card can be put on: what its `attach` asks for. */
function bearerFor(name: string): Partial<MinionState> {
  const s = specNamed(name);
  const a = s?.permanent?.attach;
  const clan = a?.clan ?? s?.permanent?.attachClan;
  const sect = a?.sect ?? a?.anyOf?.find((x) => x.sect)?.sect;
  const less = a?.notSuperiorDiscipline;
  const disciplines = { ...EVERY_DISCIPLINE };
  if (less) delete disciplines[less];
  return {
    ...(clan !== undefined ? { clan } : {}),
    ...(sect !== undefined ? { sect, title: null } : {}),
    ...(a?.path !== undefined ? { path: a.path } : {}),
    ...(a?.maxCapacity !== undefined ? { capacity: a.maxCapacity } : {}),
    ...(less ? { disciplines } : {}),
    ...(a?.blackHand ? { attached: [carrying("hand1", ["blackHand"])] } : {}),
    ...(a?.untitled ? { title: null } : {}),
  };
}

const young = set("B1", { capacity: 3, blood: 2, title: null });

/** The discard phase, where events are played, with the Gehenna events that
 *  some of them need. */
const EVENT_WALKS: Walk[] = [
  {
    holder: "Alice",
    fix: together(discardPhase, gehenna("Hunger Moon", "Torpid Blood", "Thirst", "The Rising", "Restricted Vitae")),
  },
];

/** That seat is being ousted. */
const noPool = (i: number) => (s: GameState): void => void (s.seats[i]!.pool = 0);

/** The staying cards whose entry needs something else on the table. */
const STAYS_SPECIAL: Record<string, Walk[]> = {
  "Dark Influences": [{ holder: "Bob", ...VOTES }],
  "Not to Be": [{ holder: "Bob", start: "play:Torpid Blood:", also: "Torpid Blood", fix: discardPhase }],
  "Tainted Vitae": [{ holder: "Bob", start: "hunt:A1", fix: set("B1", { clan: "Ministry" }) }],
  "Masquerade Endangered": [{ holder: "Bob", start: "hunt:A1" }],
  Rötschreck: [combatWalk("Bob", { extra: { Alice: ["Wolf Claws"] }, moves: [/^play:Wolf Claws:basic:A1:(?!hand)/] })],
  "Life Boon": [{ holder: "Bob", fix: noPool(2) }],
  "Extremis Boon": [{ holder: "Bob", fix: noPool(1) }],
  "Lesser Boon": [{ holder: "Bob", start: "bleed:A1", block: true }],
  "Major Boon": [{ holder: "Carol", start: "bleed:A1" }],
  "Minor Boon": [combatWalk("Bob", { fix: together(set("A1", { blood: 1 }), set("B1", { strength: 3 })) })],
  "Gambit Accepted": [{ holder: "Alice", fix: together(masterPhase, (s) => void (s.seats[0]!.victoryPoints = 1)) }],
  "Stealing Years": [
    { holder: "Alice", fix: together(set("A1", { capacity: 6 }), set("B1", { capacity: 11, inTorpor: true })) },
  ],
  Contract: [{ holder: "Alice", fix: together(masterPhase, set("B1", { clan: "Banu Haqim" })) }],
  "Priority Contract": [{ holder: "Alice", fix: together(masterPhase, set("A1", { clan: "Banu Haqim" })) }],
  "Toreador Grand Ball": [
    { holder: "Alice", fix: together(masterPhase, set("A1", { clan: "Toreador" }), set("A2", { clan: "Toreador" })) },
  ],
  "Momentum's Edge": [{ holder: "Alice", fix: together(masterPhase, (s) => void (s.seats[0]!.victoryPoints = 1)) }],
  "Political Seizure": [
    { holder: "Alice", fix: together(masterPhase, (s) => void s.seats[1]!.permanents.push(location("loc", "The Barrens"))) },
  ],
  "Privileged Position": [
    {
      holder: "Alice",
      fix: together(masterPhase, set("A1", { path: "Power and the Inner Voice" }), set("A2", { path: "Power and the Inner Voice" })),
    },
  ],
  Rogue: [{ holder: "Alice", fix: together(masterPhase, set("A1", { lastDiablerieTurn: 1 })) }],
  "New in Town": [
    { holder: "Alice", fix: together(masterPhase, set("A1", { capacity: 7, enteredInInfluence: { turn: 1, phaseOf: "Bob", region: "Alice" } })) },
  ],
  "Legendary Vampire": [
    {
      holder: "Alice",
      fix: together(masterPhase, set("A1", { enteredInInfluence: { turn: 0, phaseOf: "Alice", region: "Alice" } }), (s) => {
        s.seats[0]!.lastTurnEnded = 0;
      }),
    },
  ],
  "XTC-Laced Blood": [{ holder: "Bob", start: "hunt:A1" }],
  Vendetta: [{ holder: "Bob", start: "bleed:A1", fix: set("A1", { bleedAmount: 3 }) }],
  "Blood Hunt": [{ holder: "Alice", fix: young }],
  "War Party": [{ holder: "Alice", fix: young }],
  "Kaymakli Barrier": [{ holder: "Alice", fix: young }],
  "Puppet Master": [{ holder: "Alice", fix: young }],
  Warrant: [{ holder: "Alice", fix: young }],
  // Each of these is burned as it enters when it has nothing to hold.
  "Ravnos Carnival": [{ holder: "Alice", fix: together(masterPhase, set("A1", { clan: "Ravnos" })) }],
  "Ventrue Investment": [{ holder: "Alice", fix: together(masterPhase, set("A1", { clan: "Ventrue antitribu" })) }],
  "Black Market Cache": [{ holder: "Alice", fix: together(masterPhase, (s) => void (s.seats[0]!.library[1]!.name = ".44 Magnum")) }],
  "Gift of Proteus": [{ holder: "Alice", also: "Form of Mist" }],
  "Rotting Behemoth": [{ holder: "Alice", fix: (s) => void (s.seats[0]!.ashHeap = [{ id: "dead", name: "War Ghoul" }]) }],
};
/** "Choose a ready Brujah" (Brujah Justicar), and its seven siblings. */
for (const name of STAYS.filter((n) => n.endsWith(" Justicar"))) {
  STAYS_SPECIAL[name] = [{ holder: "Alice", fix: set("A2", { clan: name.slice(0, -" Justicar".length), title: null }) }];
}

/** The walks that can reach the window of `name`. */
export function walksOf(name: string): Walk[] {
  const { types } = LIBRARY.get(name)!;
  const type = types[0]!;
  if (type === "Event") return EVENT_WALKS;
  // Each type of a card has its own windows, and a frenzy card can be
  // played on a vampire in a combat.
  const reflex = specNamed(name)?.modes.some((m) => m.effects.some((e) => e.kind === "cancelFrenzyOnSelf"));
  const mine = [
    ...(type === "Master" ? MASTER_WALKS : []),
    ...(types.some(isAction) ? ACTION_WALKS : []),
    ...(types.some((t) => t === "Action Modifier" || t === "Reaction") ? OTHER_WALKS : []),
    ...(types.includes("Combat") || reflex ? COMBAT_WALKS : []),
  ];
  const suited =
    type === "Master" && specNamed(name)?.permanent
      ? [{ holder: "Alice" as const, fix: together(masterPhase, set("A1", bearerFor(name))) }]
      : [];
  return [...(STAYS_SPECIAL[name] ?? []), ...mine, ...suited, ...(SPECIAL[name] ?? [])];
}

/** The types that are played as an action. */
const isAction = (type: string): boolean => ["Action", "Political Action", "Equipment", "Retainer", "Ally"].includes(type);

/** Walk to the first decision where `found` holds, or null. Each seat
 *  passes, or ends its phase, except for what the walk says. */
export function walkTo(name: string, walk: Walk, found: (dp: DecisionPoint) => boolean): VtesEngine | null {
  const state = tableFor(name, walk.holder);
  if (walk.also) state.seats[0]!.hand.push({ id: "V", name: walk.also });
  for (const s of state.seats) {
    for (const [i, n] of (walk.extra?.[s.id as "Alice" | "Bob"] ?? []).entries()) s.hand.push({ id: `${s.id[0]}x${i}`, name: n });
  }
  walk.fix?.(state);
  const engine = engineOf(state);
  const moves = [...(walk.moves ?? [])];
  let acted = walk.start === undefined;
  let blocked = !walk.block;
  for (let i = 0; i < 200; i++) {
    const dp = engine.decision();
    if (!dp) return null;
    if (found(dp)) return engine;
    const ids = dp.options.map((o) => o.id);
    const first = (p: string): string | undefined => ids.find((x) => x.startsWith(p));
    let pick: string | undefined;
    if (!acted && dp.seat === "Alice") {
      const { start } = walk;
      pick = typeof start === "string" ? first(start) : ids.find((x) => start!.test(x));
      if (pick) acted = true;
    }
    if (!pick && !blocked && dp.seat === "Bob") {
      pick = first("block:B1");
      if (pick) blocked = true;
    }
    if (!pick && acted && moves.length > 0) {
      pick = ids.find((x) => moves[0]!.test(x));
      if (pick) moves.shift();
    }
    // Alice's side votes for, so her referendum passes.
    if (dp.seat === "Alice") pick ??= ids.find((x) => x.startsWith("vote:A") && x.endsWith(":for"));
    pick ??= first("pass") ?? first("end") ?? ids.find((x) => !x.startsWith("play:")) ?? ids[0]!;
    // Only the first turn: nothing new comes after it.
    if (pick.startsWith("end")) return null;
    engine.choose(pick);
  }
  throw new Error(`${name}: the walk never ended`);
}

/** One quiet answer for whoever is asked: Alice's votes are for, a strike is
 *  the one already chosen or a hand strike, and anything else is Pass. False
 *  when there's no Pass, so nothing is ever guessed. */
export function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const votes = dp.seat === "Alice" ? dp.options.find((x) => /^vote:(A.*|caller|card:.*):for$/.test(x.id)) : undefined;
  // The card whose referendum Charming Lobby calls is played as built.
  const version = dp.options.find((x) => x.kind === "answerChoice" && x.id.includes(":callVersion:") && !playedByHand(x.params));
  const pick = votes ?? version ?? ["pass", "strike:card", "strike:hand"].map((id) => dp.options.find((x) => x.id === id)).find((x) => x);
  if (!pick) return false;
  engine.choose(pick.id);
  return true;
}

/** Step until `until` holds. It says whether that ever happened. */
export function stepUntil(engine: VtesEngine, until: () => boolean): boolean {
  for (let i = 0; i < 200; i++) {
    if (until()) return true;
    if (!step(engine)) return until();
  }
  return false;
}

/** The first decision, in any walk, where `name` has a by-hand option. */
export function reach(name: string, found: (dp: DecisionPoint) => boolean = (dp) => byHandOf(dp, name).length > 0): VtesEngine {
  for (const w of walksOf(name)) {
    const engine = walkTo(name, w, found);
    if (engine) return engine;
  }
  throw new Error(`no walk reaches ${name}`);
}

/** A copy of the game that can go its own way. */
export const fork = (engine: VtesEngine): VtesEngine => engineOf(structuredClone(engine.state));

/** Every place that a card is in: "hand Alice", "ashHeap Alice", "seat Alice"
 *  for her region, "on A1", "minion Alice" for an ally or a vampire that it
 *  became, and "contested Alice". */
export function whereIs(state: GameState, id: string): string[] {
  const out: string[] = [];
  for (const s of state.seats) {
    for (const zone of ["hand", "library", "ashHeap"] as const) {
      for (const c of s[zone] ?? []) if (c.id === id) out.push(`${zone} ${s.id}`);
    }
    for (const p of s.permanents) if (p.card.id === id) out.push(`seat ${s.id}`);
    for (const p of s.contested ?? []) if (p.card.id === id) out.push(`contested ${s.id}`);
    for (const m of s.minions) {
      if (m.id === id) out.push(`minion ${s.id}`);
      else for (const p of m.attached) if (p.card.id === id) out.push(`on ${m.id}`);
    }
  }
  return out;
}

/** The card's own hand window, when it's what `dp` asks. */
export const windowOf = (engine: VtesEngine, name: string): Extract<GameState["frames"][number], { kind: "choice" }> | null => {
  const f = engine.state.frames.at(-1);
  return f?.kind === "choice" && f.key === HAND_WINDOW_KEY && f.cardName === name ? f : null;
};
