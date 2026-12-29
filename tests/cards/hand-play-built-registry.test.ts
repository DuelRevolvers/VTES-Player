/**
 * Every built card that can be played by hand
 * (docs/hand-play-built-cards-design.md, steps 3 to 6 of §11): which cards
 * those are, that each printed line is offered when its timing and
 * requirements are met, that playing a one-shot card changes nothing until
 * its player uses a tool, and that a card that stays in play enters as the
 * built one does. A card built later joins these loops by itself.
 */
import { describe, expect, it } from "vitest";
import { HOOKS, builtHandDef, byHandVersion, noHandPlay } from "../../src/cards/effects/byhand.ts";
import { BY_HAND_CARDS, LEFT_OUT } from "../../src/cards/effects/byhand-cards.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import { handBuiltCantDo } from "../../src/cards/hand-built.ts";
import type { CardHandler, CombatFrame, GameEvent, GameState } from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import type { PlayOption } from "./by-hand-fixture.ts";
import { BY_HAND, LIBRARY, ONE_SHOTS, STAYS, builtOf, byHandOf, fork, specNamed, stepUntil, walkTo, walksOf, whereIs, windowOf } from "./by-hand-fixture.ts";

const typeOf = (name: string): string => LIBRARY.get(name)!.types.join("/");
const IN_STEP_3 = ["Action", "Action Modifier", "Reaction", "Master", "Political Action"];
/** Combat cards, and cards with two types (step 5). */
const IN_STEP_5 = ["Combat", "Action Modifier/Reaction", "Action Modifier/Combat", "Combat/Reaction"];
const PERMANENT = ["Equipment", "Ally", "Retainer", "Event"];
const versionOf = (name: string) => byHandVersion(name, testRegistry[name]!)!;
const lineOf = (o: PlayOption): string => `${o.mode ?? "basic"}|${o.params["variant"]}`;

describe("which cards", () => {
  const why = (name: string) => noHandPlay(name, testRegistry[name]!);

  it("gives every built library card a by-hand version, or a reason", () => {
    for (const name of LIBRARY.keys()) {
      const no = why(name);
      expect(no, name).toBeDefined();
      expect(byHandVersion(name, testRegistry[name]!) === null, name).toBe(no !== null);
      if (no === null) expect([...IN_STEP_3, ...IN_STEP_5, ...PERMANENT], name).toContain(typeOf(name));
    }
    expect(ONE_SHOTS.length).toBeGreaterThan(500);
    expect(STAYS.length).toBeGreaterThan(590);
    // Not a library card at all.
    expect(noHandPlay("No Such Card", testRegistry["Bonding"]!)).toBeUndefined();
  });

  /**
   * THE LIST of §10, in the design doc too. A card that's built later and
   * joins it needs a by-hand version in `byhand-cards.ts`, or the owner has
   * to be told the reason.
   */
  it("leaves out exactly these cards, for these reasons", () => {
    const out = Object.fromEntries([...LIBRARY.keys()].filter((n) => why(n) !== null).map((n) => [n, why(n)]));
    const loses = "Played in combat, the built card costs nothing and disappears from the game, and a by-hand play would do the same.";
    expect(out).toEqual({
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
      "Monstrous Form": loses,
      "On the Qui Vive": "No hand tool wakes a minion.",
      "Telepathic Vote Counting": "No hand tool cancels a referendum or makes a vampire abstain.",
      "Touch of Valeren": loses,
      "Two Wrongs": "No hand tool changes the target of a bleed.",
      "Vox Domini": "No hand tool makes a referendum fail.",
    });
  });

  it("has no card in byhand-cards.ts that isn't built, or that's in both of its lists", () => {
    for (const n of [...Object.keys(BY_HAND_CARDS), ...Object.keys(LEFT_OUT)]) expect(LIBRARY.has(n), n).toBe(true);
    expect(Object.keys(BY_HAND_CARDS).filter((n) => n in LEFT_OUT)).toEqual([]);
    // Bespoke combat cards that stay in play have their own code for it.
    for (const n of ["Pass Through Shadow", "Weighted Walking Stick", "Blood Brother Ambush"]) expect(STAYS).toContain(n);
  });

  it("wraps those cards and no others, and never writes on the shared registry", () => {
    const state = { handPlayBuilt: { on: true } } as GameState;
    const keys = Object.keys(testRegistry);
    const registry = registryFor(state, testRegistry);
    expect(registry).not.toBe(testRegistry);
    expect(Object.keys(registry)).toEqual(keys);
    expect(keys.filter((n) => registry[n] !== testRegistry[n]).sort()).toEqual([...BY_HAND].sort());
    expect(keys.filter((n) => testRegistry[n]!.byHand !== undefined)).toEqual([]);
    // One registry for each setting, however often it's asked for.
    expect(registryFor({ handPlayBuilt: { on: true } } as GameState, testRegistry)).toBe(registry);
    expect(registryFor({} as GameState, testRegistry)).toBe(testRegistry);
  });

  it("lists every hook that a handler has", () => {
    const known = new Set(Object.keys(HOOKS));
    const used = new Set(Object.values(testRegistry).flatMap((h) => Object.keys(h)));
    expect([...used].filter((k) => !known.has(k))).toEqual([]);
  });

  it("answers for a by-hand line as the card prints it: Disciplines, cost, type, and redirect", () => {
    const state = { handPlayBuilt: { on: true } } as GameState;
    const registry = registryFor(state, testRegistry);
    let lines = 0;
    for (const name of BY_HAND) {
      const [built, both] = [testRegistry[name]!, registry[name]!];
      for (const [key, line] of versionOf(name).builtLine) {
        const [level, variant] = key.split("|") as ["basic" | "superior", string];
        for (const hook of ["requiresDisciplines", "costTypes", "requiresSuperiorDiscipline", "redirectsBleed", "isFrenzy", "frenzyTargetsOpponent", "outOfTurnMasterIn", "isStrikeCard", "setsStrike", "restrictsStrikeChoice", "cancelsAsPlayed"] as const) {
          const ask = (h: CardHandler, l: typeof level, v: string | undefined) => {
            const x = (h[hook] as ((m: string, v?: string) => unknown) | undefined)?.(l, v) ?? null;
            // A yes or no, where not having the hook is no (Vox Senis,
            // Organized Resistance).
            return hook === "outOfTurnMasterIn" || hook === "requiresSuperiorDiscipline" ? x === true : x;
          };
          expect(ask(both, level, variant), `${name} ${key} ${hook}`).toEqual(ask(built, line.level, line.variant));
          // …and a built play is still answered by the built handler.
          expect(ask(both, line.level, line.variant)).toEqual(ask(built, line.level, line.variant));
        }
        lines++;
      }
      for (const [k, hook] of Object.entries(HOOKS)) {
        if (hook.of !== "printedCard" && hook.of !== "cardInPlay" && hook.of !== "playedVersion") continue;
        expect(both[k as keyof CardHandler], `${name} ${k}`).toBe(built[k as keyof CardHandler]);
      }
    }
    expect(lines).toBeGreaterThan(400);
  });

  it("shares a limit on one line through the built rule, which only Veil the Legions needs", () => {
    const leveled = BY_HAND.filter((n) => builtHandDef(n)?.limits?.some((l) => l.level !== undefined || l.disciplines !== undefined));
    expect(leveled).toEqual(["Veil the Legions"]);
    expect(specNamed("Veil the Legions")!.usable).toContain("oncePerTurnAtSuperior");
  });
});

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------

/** What an announced action, or any card play, does by itself. */
const PLAY: ReadonlyArray<GameEvent["type"]> = ["CardPlayed", "CardDrawn", "CardResolved", "CardToAshHeap", "BloodBurned", "PoolBurned"];
const ACTION: ReadonlyArray<GameEvent["type"]> = ["MinionLocked", "ActionAnnounced", "BlocksDeclined", "CardBurned", "CardRemovedFromGame", "ActionResolved", "StealthModified"];
const REFERENDUM: ReadonlyArray<GameEvent["type"]> = ["ReferendumCalled", "VoteCast", "ReferendumResolved"];

/** The two cards whose lines are combined ("More than one Discipline can be
 *  used to play this card"), so none of them is an option of its own. */
const COMBINED = ["Break the Bonds", "Make the Misere"];

/** The one line with no window: "Ⓓ Enter combat with a minion", and the
 *  combat is all of it. */
const NO_WINDOW = "Line Brawl basic|hand-pot";

/** What the window of a one-shot card in `byhand-cards.ts` names, line by
 *  line: nothing where the tools do it all. */
const NAMED: Record<string, string> = {
  "Approximation of Loyalty basic|hand": "That minion cannot block this action.",
  "Approximation of Loyalty superior|hand": "No more action modifiers can be played on this action.",
  "Archon Investigation basic|hand": "",
  "Contingency Planning basic|hand": "If more than 1 pool is bled in this action, ignore the excess.",
  "Decapitate superior|hand": "",
  "Direct Intervention basic|hand": "",
  "Emergency Preparations basic|hand": "",
  "Emergency Preparations basic|hand-unlock": "",
  "Emissary basic|hand": "Any Camarilla vampire older than that anarch can lock to cancel that anarch's votes and ballots.",
  "Hide the Mind basic|hand": "",
  "Hide the Mind superior|hand": "",
  "Reform Body basic|hand": "",
  "Reform Body superior|hand": "",
  "Special Report basic|hand": "Once this action you may burn 1 pool to give that vampire +1 intercept.",
  "Sudden Reversal basic|hand": "",
  "Undead Persistence basic|hand":
    "Instead, this vampire gets an optional press,  will not go to torpor until combat ends but is still considered wounded and can be burned as normal. If three rounds of combat pass with no cards played, combat ends. This vampire is sent into torpor after combat.",
  "Warning Sirens basic|hand-dodge": "That minion gets an optional strike: dodge this round.",
  "Warning Sirens basic|hand-intercept": "",
  "Wash basic|hand":
    "That Methuselah gets +1 master phase action immediately, or at the start of their next master phase if the canceled card is an out-of-turn master.",
};

const burned = (log: readonly GameEvent[], type: "BloodBurned" | "PoolBurned"): number =>
  log.reduce((n, e) => n + (e.type === type ? e.amount : 0), 0);

const combatOf = (s: GameState): CombatFrame | undefined => s.frames.find((f): f is CombatFrame => f.kind === "combat");

/** What two looks at a combat don't have in common. */
const changed = (a: CombatFrame, b: CombatFrame): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => JSON.stringify(a[k as keyof CombatFrame]) !== JSON.stringify(b[k as keyof CombatFrame]),
  );

/** What any card played in a combat leaves on it: that it was played, by
 *  whom, and what it gave its strike so far; when it's replaced; the gun that
 *  has its one ammo card, and the strike that has its one aim. */
const COUNTED: ReadonlySet<string> = new Set([
  "cycle", "awaiting", "declines", "playedHistory", "playedThisRound", "playedThisCombat", "cardPlayedThisRound", "quietRounds", "strikeGiftsFrom",
  "drawAfterCombat", "drawAfterCombatBy", "aboutToEndPlayed",
]);
const CHOSEN: ReadonlySet<string> = new Set(["strikes", "strikeGiftsFrom"]);
const MOVED: ReadonlySet<string> = new Set(["strikeGiftsFrom", "range", "awaiting", "declines", "committedStrike", "heldStrike"]);

describe("every one-shot built card, played by hand", () => {
  const offered = new Map<string, Set<string>>();
  const problems: string[] = [];
  let windows = 0;
  let strikes = 0;
  let maneuvers = 0;

  for (const type of [...IN_STEP_3, ...IN_STEP_5]) {
    it(`${type}: each line opens a window, and nothing else happens`, () => {
      const names = ONE_SHOTS.filter((n) => typeOf(n) === type);
      expect(names.length).toBeGreaterThan(IN_STEP_3.includes(type) ? 20 : type === "Combat" ? 150 : type === "Combat/Reaction" ? 0 : 8);
      for (const name of names) {
        const seen = new Set<string>();
        offered.set(name, seen);
        for (const walk of walksOf(name)) {
          // Wherever the built card is offered, so is the by-hand one.
          walkTo(name, walk, (dp) => {
            const hand = byHandOf(dp, name);
            for (const o of builtOf(dp, name)) {
              if (!hand.some((h) => h.mode === o.mode && h.minion === o.minion)) problems.push(`${name}: ${o.id} has no by-hand twin in ${dp.window}`);
            }
            return false;
          });
          for (;;) {
            const at = walkTo(name, walk, (dp) => byHandOf(dp, name).some((o) => !seen.has(lineOf(o))));
            if (!at) break;
            const o = byHandOf(at.decision(), name).find((x) => !seen.has(lineOf(x)))!;
            seen.add(lineOf(o));
            check(name, o, fork(at));
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  function check(name: string, o: PlayOption, engine: ReturnType<typeof fork>): void {
    const label = `${name} ${lineOf(o)}`;
    const { state } = engine;
    expect(o.params["byHand"], label).toBe("1");
    expect(o.params["variant"], label).toMatch(/^hand(-|$)/);
    const all = engine.decision()!.options.map((x) => x.id);
    expect(new Set(all).size, `${label}: IDs`).toBe(all.length);

    const from = state.eventLog.length;
    const combat = structuredClone(combatOf(state));
    engine.choose(o.id);
    const opened = stepUntil(engine, () => windowOf(engine, name) !== null);
    const upTo = state.eventLog.slice(from);
    if (label === NO_WINDOW) {
      expect(opened).toBe(false);
      expect(upTo.map((e) => e.type)).toContain("CombatBegan");
      return;
    }
    expect(opened, `${label}: no window`).toBe(true);
    windows++;

    const played = upTo.find((e) => e.type === "CardPlayed" && e.name === name);
    expect(played, label).toMatchObject({ byHand: true });

    // Nothing but the play itself.
    const isAction = typeOf(name) === "Action" || typeOf(name) === "Political Action";
    const rush = isAction && specNamed(name)?.modes.some((m) => m.effects.some((e) => e.kind === "actionEnterCombat"));
    // An action that calls another card's referendum (Charming Lobby).
    const calls = specNamed(name)?.modes.some((m) => m.effects.some((e) => e.kind === "callChosenReferendum"));
    const allowed: ReadonlySet<string> = new Set([
      ...PLAY,
      ...(isAction ? ACTION : []),
      ...(typeOf(name) === "Political Action" || calls ? REFERENDUM : []),
      ...(calls ? ["CardSetAside"] : []),
      ...(rush ? ["CombatBegan"] : []),
    ]);
    // A modifier or a reaction can wait for the end of the action it's
    // played in, so only its own events count.
    const own = upTo.filter((e) => !allowed.has(e.type));
    expect(own.map((e) => e.type), `${label}: something happened by itself`).toEqual([]);

    // What's burned is the card's printed cost, in the end: a bleed's window
    // opens before its cost is paid.
    const card = LIBRARY.get(name)!;
    const late = isAction && burned(upTo, "BloodBurned") === 0;
    expect(burned(upTo, "PoolBurned"), `${label}: pool`).toBe(card.poolCost ?? 0);
    if (!late) expect(burned(upTo, "BloodBurned"), `${label}: blood`).toBe(card.bloodCost ?? 0);

    // The text the tools can't do is on the window, for this line.
    const lines = handBuiltCantDo(name);
    const cantDo = windowOf(engine, name)!.params["cantDo"] ?? "";
    // Text written out for one line of a card is what the card says.
    for (const s of cantDo.split("\n")) expect(card.cardText.replace(/\n/g, " "), label).toContain(s.split(/(?<=\.) /)[0]!);
    if (label in NAMED) expect(cantDo, label).toBe(NAMED[label]);
    else for (const l of lines.filter((x) => x.at === "")) expect(cantDo, label).toContain(l.text);
    if (lines.length === 0 && !(label in NAMED)) expect(cantDo, label).toBe("");
    if (combat) return inCombat(name, o, engine, combat, from);

    // …and Done leaves everything as it was.
    const before = state.eventLog.length;
    engine.choose(engine.decision()!.options.find((x) => x.id.endsWith(":hand:done"))!.id);
    const done = state.eventLog.slice(before).filter((e) => e.type !== "HandToolUsed");
    const quiet: ReadonlySet<string> = new Set([
      ...allowed, "EdgeTaken", "BlockSucceeded", "BlockFailed", "MinionLocked", "CombatBegan", "ActionResolved", "BlocksDeclined", "CardBurned",
      "ReferendumResolved", "VoteCast", "BloodGained",
    ]);
    expect(done.map((e) => e.type).filter((t) => !quiet.has(t)), `${label}: after Done`).toEqual([]);
  }

  /** The rest of a play in a combat: only the play is on the combat, Done
   *  chooses the strike when the line is one, and the combat goes on. */
  function inCombat(name: string, o: PlayOption, engine: ReturnType<typeof fork>, before: CombatFrame, from: number): void {
    const label = `${name} ${lineOf(o)}`;
    const { state } = engine;
    const line = versionOf(name).builtLine.get(lineOf(o))!;
    // A card with its own code has no spec, or an empty line there.
    const effects = specNamed(name)?.modes.find((m) => m.level === line.level && m.variant === line.variant)?.effects ?? [];
    const kinds = new Set<string>(effects.map((e) => e.kind));
    const open = structuredClone(combatOf(state)!);
    const marks = kinds.has("loadAmmo") ? ["ammo"] : kinds.has("aimRider") ? ["aimRiders", "aimsThisStrike"] : [];
    expect(changed(before, open).filter((k) => !COUNTED.has(k) && !marks.includes(k)), `${label}: on the combat`).toEqual([]);
    for (const k of marks) expect(changed(before, open), label).toContain(k);

    engine.choose(engine.decision()!.options.find((x) => x.id.endsWith(":hand:done"))!.id);
    const after = combatOf(state);
    const side = o.minion === before.acting ? "acting" : "opposing";
    if (testRegistry[name]!.setsStrike?.(line.level, line.variant)) {
      strikes++;
      expect(after!.strikes[before.step === "range" ? "acting" : side === "acting" ? "opposing" : "acting"], label).toEqual(
        open.strikes[before.step === "range" ? "acting" : side === "acting" ? "opposing" : "acting"],
      );
      // Played in the range step, it's held, and the maneuver is made.
      const mine = before.step === "range" ? after!.heldStrike?.[side] : after!.strikes[side];
      expect(mine, `${label}: no strike`).toMatchObject({ source: "card", name });
      if (before.step === "range") {
        maneuvers++;
        expect(after!.range, label).not.toBe(before.range);
      }
      const ok = before.step === "range" ? MOVED : CHOSEN;
      expect(changed(open, after!).filter((k) => !ok.has(k)), `${label}: after Done`).toEqual([]);
    } else {
      // The next step can have begun, but nothing of the card is in it.
      expect(after!.strikes[side], `${label}: a strike`).toEqual(open.strikes[side]);
    }

    // To the end: one combat, one play, one card in the ash heap.
    expect(stepUntil(engine, () => state.frames.length === 1), `${label}: the combat never ended`).toBe(true);
    const log = state.eventLog.slice(from);
    expect(log.filter((e) => e.type === "CombatEnded"), label).toHaveLength(1);
    expect(log.filter((e) => e.type === "CardPlayed" && e.cardId === "X"), label).toHaveLength(1);
    const holder = o.minion?.startsWith("A") ? "Alice" : "Bob";
    expect(whereIs(state, "X"), label).toEqual([`ashHeap ${holder}`]);
  }

  it("plays strike cards, some of them for their maneuver", () => {
    expect(strikes).toBeGreaterThan(100);
    expect(maneuvers).toBeGreaterThan(5);
  });

  it("reaches every line of every card", () => {
    const missed = ONE_SHOTS.flatMap((name) =>
      [...versionOf(name).builtLine.keys()].filter((k) => !offered.get(name)?.has(k)).map((k) => `${name} ${k}`),
    );
    expect(missed.filter((m) => !COMBINED.some((c) => m.startsWith(c)))).toEqual([]);
    for (const c of COMBINED) expect(offered.get(c)!.size, c).toBeGreaterThan(0);
    expect(windows).toBeGreaterThan(400);
  });
});

// ---------------------------------------------------------------------------
// Cards that stay in play (§5)
// ---------------------------------------------------------------------------

/** The lines that have something left for the player, and what their window
 *  names: the text that no tool can do, without the clauses about the card
 *  in play, which run as built. */
const WINDOWS: Record<string, string> = {
  "Biothaumaturgic Experiment basic|hand": "Employ an animal retainer from your hand ignoring requirements (pay cost as normal).",
  "Blooding basic|hand": "",
  "Darkness Within superior|hand": "",
  "Darksight basic|hand": "",
  "Darksight superior|hand": "",
  "Dark Influences basic|hand": "That card cannot be played again this turn.",
  "Life Boon basic|hand": "",
  "Not to Be basic|hand": "",
  "Rötschreck basic|hand": "",
  "Tainted Vitae basic|hand": "",
  "Vox Senis basic|hand-play-hand": "",
  "Dogged Pursuit basic|hand": "If this vampire does not block this action, lock them after action resolution.",
  "Fever Pitch basic|hand": "",
  "Fever Pitch superior|hand-bleed": "",
  "Hunting the Quarry superior|hand": "Instead, this vampire burns 1 blood to start a new round.",
  "King's Favor basic|hand": "",
  "King's Rising basic|hand": "",
  "Melange basic|hand": "",
  "Melange superior|hand": "",
  "Morbidity superior|hand": "As above, and combat cards cost the opposing vampire +1 blood.",
  "Pack Alpha basic|hand": "Employ an animal retainer from your hand (requirements and cost apply as normal).",
  "Pass Through Shadow basic|hand": "",
  "Pulse of the Canaille basic|hand": "",
  "Puppet Master basic|hand": "",
  "Revelations basic|hand": "",
  "Rutor's Hand basic|hand": "this vampire takes 1 unpreventable environmental aggravated damage.",
  "Rutor's Hand superior|hand": "this vampire takes 1 unpreventable environmental aggravated damage.",
  "Sculpt the Flesh basic|hand": "",
  "Shadow Cast basic|hand": "",
  "Shadow Cloak basic|hand": "",
  "Shadow Twin basic|hand": "Ⓓ Inflict 1 unpreventable damage on any minion or retainer.",
  "Shadow Twin superior|hand": "Ⓓ Inflict 1 unpreventable damage on any minion or retainer.",
  "Shattered Mirror basic|hand": "",
  "Shattered Mirror superior|hand": "",
  "Slaughtering the Herd basic|hand": "Allies cannot block this action.",
  "Spying Mission basic|hand": "",
  "Spying Mission superior|hand": "",
  "Tier of Souls basic|hand": "",
  "Tier of Souls superior|hand": "",
  "Touch of Oblivion superior|hand": "Strike: send the opposing vampire to torpor or burn the opposing ally.",
  "Zillah's Tears basic|hand": "",
};

/** The lines that put the card in play only by what happens next: the
 *  opposing vampire ends the combat or isn't ready after it, or the vampire
 *  doesn't block. `hand-play-built-permanents.test.ts` gets each there.
 *  Nobody bids for the first one here, and Stealing Years's walk ends
 *  before its diablerie does. `hand-play-built-cards.test.ts` has both. */
const LATER = [
  "Dogged Pursuit superior|hand", "Extremis Boon basic|hand", "Monomancy basic|hand", "Pillars Fall basic|hand", "Stealing Years basic|hand",
];
/** The lines whose card is burned as the combat ends, so it has come and
 *  gone when the turn is all there is. */
const FOR_THE_COMBAT = [
  "Blood Brother Ambush basic|hand", "Darkness Within basic|hand", "Molotov Cocktail basic|hand", "Morbidity basic|hand", "Trap basic|hand",
];

/** What only the entry of a line with a window adds to what a play does. */
const ENTRY: ReadonlyArray<GameEvent["type"]> = ["PermanentEnteredPlay", "PermanentLocked"];

describe("every built card that stays in play, played by hand", () => {
  const offered = new Map<string, Set<string>>();
  const opened: string[] = [];
  const later: string[] = [];

  /** Answer everything the same way until the turn is all there is: votes
   *  for, the first answer to a question, and otherwise Pass. */
  function run(engine: ReturnType<typeof fork>, name: string, id: string): string[] {
    const asked: string[] = [];
    engine.choose(id);
    for (let i = 0; i < 300 && windowOf(engine, name) === null; i++) {
      const dp = engine.decision();
      if (!dp || engine.state.frames.length === 1) return asked;
      const pick =
        dp.options.find((o) => (o.id.startsWith("choice:") && !o.id.endsWith(":none")) || (dp.seat === "Alice" && /^vote:(A.*|caller|card:.*):for$/.test(o.id))) ??
        dp.options.find((o) => o.id === "pass") ??
        dp.options[0]!;
      asked.push(`${dp.seat} ${dp.window}: ${dp.options.map((o) => o.id).join(" ")}`);
      engine.choose(pick.id);
    }
    return asked;
  }

  /** The state without what the mark leaves in it. */
  function unmarked(state: GameState): unknown {
    const { commandLog: _log, ...rest } = structuredClone(state);
    for (const e of rest.eventLog) {
      if (e.type !== "CardPlayed" || e.cardId !== "X") continue;
      delete e.byHand;
      delete e.variant;
    }
    return JSON.parse(JSON.stringify(rest));
  }

  const params = (o: PlayOption): string => {
    const { byHand: _mark, variant: _variant, ...rest } = o.params;
    return JSON.stringify(rest);
  };
  const spent = (state: GameState, from: number): number =>
    burned(state.eventLog.slice(from), "BloodBurned") + burned(state.eventLog.slice(from), "PoolBurned");

  for (const type of [...PERMANENT, ...IN_STEP_3, "Combat", "Action Modifier/Reaction"]) {
    it(`${type}: each line enters play as the built one does, once, at the same cost`, () => {
      const names = STAYS.filter((n) => typeOf(n) === type);
      // The only cards of two types that stay in play are the four kholos.
      expect(names.length).toBeGreaterThan(type === "Action Modifier/Reaction" ? 3 : 5);
      for (const name of names) {
        const seen = new Set<string>();
        offered.set(name, seen);
        for (const walk of walksOf(name)) {
          for (;;) {
            const fresh = (o: PlayOption): boolean => !seen.has(lineOf(o));
            const at = walkTo(name, walk, (dp) => byHandOf(dp, name).some(fresh));
            if (!at) break;
            const mine = byHandOf(at.decision(), name).filter(fresh);
            // "Burn an ally or retainer you control" (War Ghoul) and "2X
            // blood" (Secret Horde): something to burn, and an X above 0.
            const o = mine.find((x) => x.params["burn"] === "AA" || x.params["xPool"] === "2") ?? mine[0]!;
            seen.add(lineOf(o));
            if (`${name} ${lineOf(o)}` in WINDOWS) openedBy(name, o, at);
            else entersAsBuilt(name, o, at);
          }
        }
      }
    });
  }

  /** A line that only puts the card in play: its game is the built one's,
   *  decision by decision, and in the end. */
  function entersAsBuilt(name: string, o: PlayOption, at: ReturnType<typeof fork>): void {
    const label = `${name} ${lineOf(o)}`;
    const line = versionOf(name).builtLine.get(lineOf(o))!;
    const twin = builtOf(at.decision(), name).find(
      (b) => b.minion === o.minion && b.mode === o.mode && b.params["variant"] === line.variant && params(b) === params(o),
    );
    expect(twin, `${label}: no built twin of ${o.id}`).toBeDefined();
    const [hand, built] = [fork(at), fork(at)];
    const asked = run(hand, name, o.id);
    expect(windowOf(hand, name), `${label}: a window`).toBeNull();
    expect(asked, label).toEqual(run(built, name, twin!.id));
    expect(unmarked(hand.state), label).toEqual(unmarked(built.state));

    const plays = hand.state.eventLog.filter((e) => e.type === "CardPlayed" && e.cardId === "X");
    expect(plays, label).toHaveLength(1);
    expect(plays[0], label).toMatchObject({ byHand: true });
    const entered = hand.state.eventLog.filter((e) => (e.type === "PermanentEnteredPlay" || e.type === "ContestBegan") && e.cardId === "X");
    expect(entered.length, `${label}: entries`).toBeLessThanOrEqual(1);
    if (FOR_THE_COMBAT.includes(label)) expect(entered, label).toHaveLength(1);
    // In one place in the whole game, not in play and in an ash heap too.
    const at1 = whereIs(hand.state, "X");
    expect(at1, label).toHaveLength(1);
    if (!/^(seat|minion|on|contested) /.test(at1[0]!)) later.push(label);
  }

  /** A line with something left to do: the card enters, and the rest is its
   *  player's. */
  function openedBy(name: string, o: PlayOption, at: ReturnType<typeof fork>): void {
    const label = `${name} ${lineOf(o)}`;
    const card = LIBRARY.get(name)!;
    opened.push(label);
    const engine = fork(at);
    const { state } = engine;
    const from = state.eventLog.length;
    engine.choose(o.id);
    expect(stepUntil(engine, () => windowOf(engine, name) !== null), `${label}: no window`).toBe(true);
    const events = state.eventLog.slice(from);
    const allowed: ReadonlySet<string> = new Set([...PLAY, ...ENTRY, ...(typeOf(name) === "Action" ? ACTION : [])]);
    expect(events.map((e) => e.type).filter((t) => !allowed.has(t)), `${label}: something happened by itself`).toEqual([]);
    // A bleed's window opens before its cost is paid.
    if (events.some((e) => e.type === "ActionResolved") || typeOf(name) !== "Action") {
      expect(spent(state, from), `${label}: cost`).toBe((card.bloodCost ?? 0) + (card.poolCost ?? 0));
    }
    expect(windowOf(engine, name)!.params["cantDo"] ?? "", label).toBe(WINDOWS[label]);

    // The card is in play now if the built line puts it there now.
    const own = BY_HAND_CARDS[name] !== undefined;
    const placed = own
      ? { level: "basic" as const, variant: undefined, effects: [] }
      : specNamed(name)!.modes.find((m) => m.level === (o.mode ?? "basic") && handLine(m.variant) === o.params["variant"])!;
    // Vox Senis played from hand to the ash heap is the one that never does.
    const now =
      (own && name !== "Vox Senis") ||
      specNamed(name)?.cardType === "master" && !own ||
      placed.effects.some((e) => ["attachSelf", "afterResolutionAttach", "combatBloodDrain", "combatBloodStore"].includes(e.kind));
    const entries = events.filter((e) => e.type === "PermanentEnteredPlay" && e.cardId === "X");
    expect(entries, `${label}: entries`).toHaveLength(now ? 1 : 0);
    // …and it's the entry that the built play makes there.
    const twin = builtOf(at.decision(), name).find((b) => b.minion === o.minion && b.mode === o.mode && (params(b) === params(o) || name === "Tier of Souls"));
    if (now) {
      const built = fork(at);
      run(built, name, twin!.id);
      expect(built.state.eventLog.filter((e) => e.type === "PermanentEnteredPlay" && e.cardId === "X"), label).toEqual(entries);
    }

    // Done leaves the card where it is, and nothing more happens.
    const before = whereIs(state, "X");
    const mark = state.eventLog.length;
    engine.choose(engine.decision()!.options.find((x) => x.id.endsWith(":hand:done"))!.id);
    if (now) {
      expect(before, label).toHaveLength(1);
      expect(whereIs(state, "X"), label).toEqual(before);
    }
    const strike = testRegistry[name]!.setsStrike?.(placed.level, placed.variant) ? ["StrikeChosen"] : [];
    const quiet: ReadonlySet<string> = new Set([...strike, "HandToolUsed", "MinionLocked", "BlocksDeclined", "BlockSucceeded", "BlockFailed", "EdgeTaken", "BloodGained", "CombatBegan", ...PLAY, ...ACTION]);
    expect(state.eventLog.slice(mark).map((e) => e.type).filter((t) => !quiet.has(t)), `${label}: after Done`).toEqual([]);
  }
  const handLine = (variant: string | undefined): string => (variant === undefined ? "hand" : `hand-${variant}`);

  it("reaches every line of every card", () => {
    const missed = STAYS.flatMap((name) =>
      [...versionOf(name).builtLine.keys()].filter((k) => !offered.get(name)?.has(k)).map((k) => `${name} ${k}`),
    );
    expect(missed).toEqual([]);
    expect([...opened].sort()).toEqual(Object.keys(WINDOWS).sort());
    expect([...later].sort()).toEqual([...LATER, ...FOR_THE_COMBAT].sort());
  });

  it("a card whose target or actor leaves play first is in one place, whichever it is", () => {
    let runs = 0;
    const wrong: string[] = [];
    for (const name of STAYS.filter((n) => ["Action", "Political Action", "Equipment", "Retainer"].includes(typeOf(n)))) {
      const walk = walksOf(name).find((w) => walkTo(name, w, (dp) => byHandOf(dp, name).length > 0) !== null)!;
      const at = walkTo(name, walk, (dp) => byHandOf(dp, name).length > 0)!;
      const all = byHandOf(at.decision(), name);
      for (const o of [...new Map(all.map((x) => [lineOf(x), all.find((y) => lineOf(y) === lineOf(x) && y.params["target"] && y.params["target"] !== y.minion) ?? x])).values()]) {
        for (const who of ["target", "actor"] as const) {
          const engine = fork(at);
          let gone = false;
          engine.choose(o.id);
          for (let i = 0; i < 300 && engine.state.frames.length > 1; i++) {
            const dp = engine.decision();
            if (!dp) break;
            const poll = engine.state.frames.find((f) => f.kind === "referendum");
            const terms = poll?.kind === "referendum" ? poll.terms : undefined;
            const id = who === "actor" ? o.minion : terms ? terms["target"] : o.params["target"];
            const announced = !engine.state.frames.some((f) => f.kind === "cardPlay") && engine.state.frames.some((f) => f.kind === "action" || f.kind === "referendum");
            if (!gone && announced && id && engine.state.seats.some((s) => s.minions.some((m) => m.id === id))) {
              engine.burnMinion(id);
              gone = true;
              runs++;
              continue;
            }
            const pick =
              dp.options.find((x) => x.id.endsWith(":hand:done")) ??
              dp.options.find((x) => x.id.startsWith("choice:") || (dp.seat === "Alice" && /^vote:(A.*|caller|card:.*):for$/.test(x.id))) ??
              dp.options.find((x) => x.id === "pass") ??
              dp.options[0]!;
            engine.choose(pick.id);
          }
          const zones = whereIs(engine.state, "X");
          if (gone && zones.length !== 1) wrong.push(`${name} ${lineOf(o)}, no ${who}: ${zones.join(", ") || "nowhere"}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(runs).toBeGreaterThan(200);
  });

  it("the hand readers, where they read such a card, find the checks that its built spec has", () => {
    const CHECKS = [
      "bloodCost", "poolCost", "trifle", "unique", "requiresTitle", "requiresTitled", "requiresUntitled", "requiresSect", "requiresNotSect",
      "requiresClan", "requiresCapacity", "requiresMaxCapacity", "requiresControlledTitle", "requiresControlledSect", "requiresControlledClan",
      "usable",
    ] as const;
    const differ: string[] = [];
    let read = 0;
    for (const name of STAYS) {
      const def = builtHandDef(name);
      const spec = specNamed(name);
      if (!def || !spec) continue;
      read++;
      const hand = handSpecFor(def);
      for (const k of CHECKS) {
        if (JSON.stringify(hand[k] ?? 0) !== JSON.stringify(spec[k] ?? 0)) differ.push(`${name}: ${k}`);
      }
    }
    // A one-shot card's requirements. Its by-hand play uses what the readers
    // find, so one they miss lets the wrong vampire play it.
    const REQUIRES = CHECKS.filter((k) => k.startsWith("requires"));
    const oneShot: string[] = [];
    for (const name of ONE_SHOTS) {
      const def = builtHandDef(name);
      const spec = specNamed(name);
      if (!def || !spec || byHandVersion(name, testRegistry[name]!)?.from !== "readers") continue;
      const hand = handSpecFor(def);
      for (const k of REQUIRES) {
        if (JSON.stringify(hand[k] ?? 0) !== JSON.stringify(spec[k] ?? 0)) oneShot.push(`${name}: ${k}`);
      }
    }
    // Those with only a sect say the same: the titles are that sect's. The
    // readers are with the printed card on the other two, whose built version
    // asks for the title on any vampire you control (docs/status/cards.md).
    expect(oneShot.sort()).toEqual([
      "Blood Feast: requiresSect",
      "Corruption's Purge: requiresControlledTitle",
      "Corruption's Purge: requiresSect",
      "Corruption's Purge: requiresTitle",
      "Deploy the Hand: requiresSect",
      "Expulsion: requiresControlledTitle",
      "Expulsion: requiresSect",
      "Expulsion: requiresTitle",
      "Fifth Tradition: Hospitality: requiresSect",
      "Fourth Tradition: The Accounting: requiresSect",
      "Parity Shift: requiresSect",
      "Revolutionary Council: requiresSect",
      "Sabbat Threat: requiresSect",
      "Temptation of Greater Power: requiresControlledSect",
    ]);

    expect(read).toBeGreaterThan(150);
    // In each, the printed card is with the built spec, or the two say the
    // same: a cardinal or a regent is Sabbat, and a prince or a justicar
    // Camarilla.
    expect(differ.sort()).toEqual([
      "Carfax Abbey: unique",
      "Dabbler: trifle",
      "Gurchon Hall: requiresControlledSect",
      "Masquerade Enforcement: requiresSect",
      "Rebel: trifle",
      "Stolen Police Cruiser: requiresSect",
      "Traditionalist: trifle",
      "Wider View: trifle",
    ]);
  });
});
