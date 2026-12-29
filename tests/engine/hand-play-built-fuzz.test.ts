/**
 * Random games with the "Play cards by hand" switch
 * (docs/hand-play-built-cards-design.md, steps 3 to 6 of §11).
 *
 *  - never used, or used and then off: the same decisions and the same
 *    state all the way;
 *  - on, with random plays by hand and random tools: the options are never
 *    empty and their IDs never repeat, blood stays in bounds, no card is in
 *    two places, cards that stay in play do enter play by hand, combat cards
 *    are played by hand in every step of a combat, and a replay of the log
 *    gives the same game;
 *  - a bot is never offered a play by hand, and never makes one.
 */
import { describe, expect, it } from "vitest";
import { runGame } from "../../src/ai/batch.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { BY_HAND_CARDS } from "../../src/cards/effects/byhand-cards.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { HAND_PLAY_OFF, HAND_PLAY_ON, VtesEngine, capacityOf, playedByHand, rngInt } from "../../src/engine/index.ts";
import { EVERY_DISCIPLINE, LIBRARY, ONE_SHOTS as ALL_ONE_SHOTS, STAYS as ALL_STAYS, whereIs } from "../cards/by-hand-fixture.ts";
import { testRegistry } from "./fixtures.ts";
import { fourSeatGame } from "./fuzz-game.ts";

const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));
const engineOf = (state: GameState): VtesEngine =>
  new VtesEngine(state, registryFor(state, testRegistry), (s) => registryFor(s, testRegistry));
const isByHand = (o: LegalOption): boolean => o.kind === "playCard" && playedByHand(o.params);
const picker = (seed: number) => {
  const rng = { rngState: seed };
  return (n: number): number => rngInt(rng, n);
};

/** Combat cards, two-type ones included, have deals of their own. */
const isCombat = (name: string): boolean => LIBRARY.get(name)!.types.includes("Combat");
const ONE_SHOTS = ALL_ONE_SHOTS.filter((n) => !isCombat(n));
const STAYS = ALL_STAYS.filter((n) => !isCombat(n));
const COMBAT = [...ALL_ONE_SHOTS, ...ALL_STAYS].filter(isCombat);

/** The fuzz table with hands and libraries of cards that can be played by
 *  hand, and vampires with every Discipline: on the fuzz decks alone, a
 *  random game plays a handful of cards. One-shot cards and cards that stay
 *  in play have a deal each: most of the second kind open no window, so one
 *  deal of both would try too few windows. */
function denseGame(seed: number, cards: readonly string[] = ONE_SHOTS): GameState {
  const state = fourSeatGame(seed);
  const pick = picker(seed * 31 + 5);
  for (const s of state.seats) {
    const deal = (n: number, of: string) => Array.from({ length: n }, (_, i) => ({ id: `${s.id}-${of}${i}`, name: cards[pick(cards.length)]! }));
    s.hand = deal(7, "hand");
    s.library = deal(60, "lib");
    // Six minions, not the fuzz table's 55, so that a target menu is short.
    const from = pick(s.minions.length - 6);
    s.minions = s.minions.slice(from, from + 6);
    for (const m of s.minions) if (m.kind === "vampire") m.disciplines = { ...EVERY_DISCIPLINE };
  }
  return state;
}

const permanentGame = (seed: number): GameState => denseGame(seed, STAYS);

/** Combat cards, with one card in five a way into a combat or a gun, or a
 *  random game would seldom have a combat to play them in. */
const WAYS_IN = ["Bum's Rush", "Bum's Rush", ".44 Magnum"];
const often = (cards: readonly string[]): string[] => {
  const n = Math.ceil(cards.length / 4);
  return [...cards, ...Array.from({ length: n }, (_, i) => WAYS_IN[i % WAYS_IN.length]!)];
};
const combatGame = (seed: number): GameState => denseGame(seed, often(COMBAT));

/** Everything at once: equal shares of one-shot cards, cards that stay in
 *  play, and combat cards, so each kind is played on top of the others. */
const share = (cards: readonly string[]): string[] => Array.from({ length: STAYS.length }, (_, i) => cards[i % cards.length]!);
const mixedGame = (seed: number): GameState => denseGame(seed, often([...share(ONE_SHOTS), ...share(STAYS), ...share(COMBAT)]));

/** What the switch itself leaves in the state. */
const withoutSwitch = (s: GameState): unknown => {
  const { handPlayBuilt: _on, ...rest } = s;
  return plain({
    ...rest,
    eventLog: s.eventLog.filter((e) => e.type !== "HandPlaySwitched"),
    commandLog: s.commandLog.filter((c) => !c.option.startsWith("table:")),
  });
};

/** A play when there is one, two times in three. */
function lively(dp: DecisionPoint, pick: (n: number) => number, plays: LegalOption[] = dp.options.filter((o) => o.kind === "playCard")): LegalOption {
  const from = plays.length > 0 && pick(3) > 0 ? plays : dp.options;
  return from[pick(from.length)]!;
}

describe("the switch off", () => {
  it.each([
    [1, "the fuzz decks", fourSeatGame],
    // Not seed 2: since the cards of Bundle K, wave K5 joined the decks, it
    // deals a game with only three plays.
    [11, "the fuzz decks", fourSeatGame],
    [3, "the cards played by hand", denseGame],
    [4, "the cards played by hand", denseGame],
    [5, "the cards that stay in play", permanentGame],
    [6, "the cards that stay in play", permanentGame],
    [7, "combat cards", combatGame],
    [8, "combat cards", combatGame],
    [9, "all of them", mixedGame],
    [10, "all of them", mixedGame],
  ] as const)("seed %i, %s: used and then off, the game is the one that never used it", (seed, _name, game) => {
    const never = new VtesEngine(game(seed), testRegistry);
    const off = engineOf(game(seed));
    expect(off.registry).toBe(testRegistry);
    off.choose(HAND_PLAY_ON);
    off.choose(HAND_PLAY_OFF);
    // The wrapper stays (§7), and still changes nothing.
    expect(off.registry).not.toBe(testRegistry);
    const pick = picker(seed * 7919 + 17);
    let offers = 0;
    let plays = 0;
    for (let i = 0; i < 1000; i++) {
      const a = never.decision();
      const b = off.decision();
      // Every option, its ID and params, and every reason for a refusal.
      if (JSON.stringify(a) !== JSON.stringify(b)) expect(plain(b), `decision ${i}`).toEqual(plain(a));
      if (!a) break;
      offers += a.options.filter((o) => o.kind === "playCard").length;
      const o = lively(a, pick);
      if (o.kind === "playCard") plays++;
      never.choose(o.id);
      off.choose(o.id);
    }
    // The game has to offer and play cards, or it proves nothing.
    expect(offers).toBeGreaterThan(30);
    expect(plays).toBeGreaterThan(3);
    expect(withoutSwitch(off.state)).toEqual(withoutSwitch(never.state));
  });
});

/** Play at random, by hand more often than not. */
function playOn(seed: number, decisions: number, watch: (dp: DecisionPoint, engine: VtesEngine) => void, game: (seed: number) => GameState = (n) => denseGame(n)): VtesEngine {
  const engine = engineOf(game(seed));
  engine.choose(HAND_PLAY_ON);
  const pick = picker(seed * 104729 + 7);
  for (let i = 0; i < decisions; i++) {
    const dp = engine.decision();
    if (!dp) break;
    watch(dp, engine);
    // A window is left after a tool or three, so the game goes on.
    const done = dp.options.find((o) => o.id.endsWith(":hand:done"));
    const o = done && pick(3) === 0 ? done : lively(dp, pick, dp.options.filter(isByHand));
    engine.choose(o.id);
  }
  return engine;
}

const GAMES = {
  "one-shot cards": (n: number) => denseGame(n),
  "cards that stay in play": permanentGame,
  "combat cards": combatGame,
  "all of them": mixedGame,
  // Half the cards of `byhand-cards.ts`, and half that give them something
  // to answer: masters, actions, votes, and ways into a combat.
  "cards with a version of their own": (n: number) => {
    const own = Object.keys(BY_HAND_CARDS);
    return denseGame(n, [...own, ...Array.from({ length: own.length }, (_, i) => TO_ANSWER[i % TO_ANSWER.length]!)]);
  },
};
const TO_ANSWER = ["The Barrens", "Ancient Influence", "Deflection", "Telepathic Misdirection", "Read Intentions", "Torpid Blood", "Bum's Rush", "Wolf Claws"];
/** The combat windows that a card was played by hand in, over every seed. */
const playedIn = new Map<string, number>();
/** The cards of `byhand-cards.ts` that were offered, and played, by hand. */
const ownOffered = new Set<string>();
const ownPlayed = new Set<string>();

describe("the switch on", () => {
  it.each([
    [1, "one-shot cards", 600],
    [2, "one-shot cards", 600],
    [3, "one-shot cards", 600],
    [4, "one-shot cards", 600],
    [5, "cards that stay in play", 1200],
    [6, "cards that stay in play", 1200],
    [7, "cards that stay in play", 1200],
    [8, "cards that stay in play", 1200],
    [9, "combat cards", 1200],
    [10, "combat cards", 1200],
    [11, "combat cards", 1200],
    [12, "combat cards", 1200],
    [13, "all of them", 1200],
    [14, "all of them", 1200],
    [15, "all of them", 1200],
    [16, "all of them", 1200],
    [17, "cards with a version of their own", 1200],
    [18, "cards with a version of their own", 1200],
    [19, "cards with a version of their own", 1200],
  ] as const)("seed %i, %s: sound options, sound blood, and an identical replay", (seed, kind, decisions) => {
    const stay = kind === "cards that stay in play";
    const game = GAMES[kind];
    let windows = 0;
    let onlyByHand = 0;
    // The step that each by-hand play in a combat was made in.
    let before: { window: string; byHand: Set<string> } | null = null;
    const engine = playOn(seed, decisions, (dp, e) => {
      const last = e.state.commandLog.at(-1)?.option;
      if (before && last !== undefined && before.byHand.has(last)) playedIn.set(before.window, (playedIn.get(before.window) ?? 0) + 1);
      before = { window: dp.window, byHand: new Set(dp.options.filter(isByHand).map((o) => o.id)) };
      const ids = dp.options.map((o) => o.id);
      expect(ids.length).toBeGreaterThan(0);
      if (new Set(ids).size !== ids.length) {
        throw new Error(`seed ${seed}: repeated in ${dp.window}: ${ids.filter((x, i) => ids.indexOf(x) !== i).join(", ")}`);
      }
      const hand = e.state.seats.find((s) => s.id === dp.seat)!.hand.map((c) => c.id);
      for (const o of dp.options) {
        if (o.kind !== "playCard") continue;
        const marked = isByHand(o);
        // Vox Senis's built play in a referendum has always had the variant
        // "hand" (`OWN_STEM`, byhand.ts).
        if (!marked && o.id === `play:Vox Senis:-:hand:${o.card}`) continue;
        // The mark, the variant, and the ID always go together.
        if ((o.params["variant"]?.startsWith("hand") ?? false) !== marked || /:hand(-[^:]*)?(:|$)/.test(o.id) !== marked) {
          throw new Error(`seed ${seed}: ${o.id} is half marked`);
        }
        if (marked && o.name in BY_HAND_CARDS) ownOffered.add(o.name);
        if (marked && !hand.includes(o.card)) throw new Error(`seed ${seed}: ${o.id} isn't in ${dp.seat}'s hand`);
      }
      // Each card in hand has a built play or the reason why not, and a
      // by-hand play doesn't hide the reason (§8).
      const named = new Set(dp.options.flatMap((o) => (!isByHand(o) && (o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard") ? [o.card] : [])));
      const reasons = dp.unplayable ?? {};
      for (const c of hand) if (named.has(c) === c in reasons) throw new Error(`seed ${seed}: ${c} in ${dp.window} is ${named.has(c) ? "both offered and refused" : "neither"}`);
      onlyByHand += new Set(dp.options.flatMap((o) => (isByHand(o) && "card" in o && o.card in reasons ? [o.card] : []))).size;
      if (ids.some((x) => x.endsWith(":hand:done"))) windows++;
      for (const m of e.state.seats.flatMap((s) => s.minions)) {
        if (m.blood < 0 || (m.kind === "vampire" && m.blood > capacityOf(m))) throw new Error(`seed ${seed}: ${m.id} has ${m.blood} blood`);
      }
    }, game);
    const played = engine.state.eventLog.flatMap((e) => (e.type === "CardPlayed" && e.byHand ? [e.name] : []));
    expect(new Set(played).size, played.join(", ")).toBeGreaterThan(10);
    if (!stay) expect(windows).toBeGreaterThan(10);
    // A card that stays in play has the option where its built play does.
    if (!stay) expect(onlyByHand, "cards with only by-hand plays").toBeGreaterThan(0);
    for (const n of played) if (n in BY_HAND_CARDS) ownPlayed.add(n);
    const combats = played.filter(isCombat);
    if (kind === "combat cards") expect(new Set(combats).size, played.join(", ")).toBeGreaterThan(10);
    if (kind === "all of them") {
      // One of each kind at least, or the deal isn't a mix.
      expect(combats.length, played.join(", ")).toBeGreaterThan(2);
      expect(played.filter((n) => STAYS.includes(n)).length).toBeGreaterThan(2);
      expect(played.filter((n) => ONE_SHOTS.includes(n)).length).toBeGreaterThan(2);
    }
    // The cards that stay in play did, and each is in one place at most.
    const permanents = new Set(
      engine.state.eventLog.flatMap((e) => (e.type === "CardPlayed" && e.byHand && ALL_STAYS.includes(e.name) ? [e.cardId] : [])),
    );
    const entered = new Set(engine.state.eventLog.flatMap((e) => (e.type === "PermanentEnteredPlay" && permanents.has(e.cardId) ? [e.cardId] : [])));
    if (stay) expect(entered.size, `of ${permanents.size} played`).toBeGreaterThan(5);
    for (const id of permanents) expect(whereIs(engine.state, id).length, id).toBeLessThanOrEqual(1);

    const again = engineOf(game(seed));
    for (const c of engine.state.commandLog) again.choose(c.option);
    expect(plain(again.state)).toEqual(plain(engine.state));
  });

  it("the combat cards were played in every step that has cards of its own", () => {
    const tally = JSON.stringify([...playedIn]);
    for (const w of ["beforeRange", "range", "chooseStrike", "damageResolution", "press"]) {
      expect(playedIn.get(`combat.${w}`) ?? 0, tally).toBeGreaterThan(2);
    }
  });

  it("the cards with a version of their own were offered and played, cancels included", () => {
    expect(ownOffered.size, [...ownOffered].join(", ")).toBeGreaterThan(20);
    expect(ownPlayed.size, [...ownPlayed].join(", ")).toBeGreaterThan(15);
    const cancels = ["Approximation of Loyalty", "Contingency Planning", "Dark Influences", "Direct Intervention", "Hide the Mind", "Not to Be", "Sudden Reversal", "Wash"];
    expect(cancels.filter((n) => ownPlayed.has(n)).length, [...ownPlayed].join(", ")).toBeGreaterThan(2);
  });
});

describe("a bot", () => {
  it("is never offered a play by hand, and in a hand window only Done", () => {
    let hidden = 0;
    let windows = 0;
    playOn(5, 600, (dp, e) => {
      const open = botOptions(e.state, e.registry, dp.options);
      expect(open.length).toBeGreaterThan(0);
      expect(open.filter(isByHand)).toEqual([]);
      const done = dp.options.find((o) => o.id.endsWith(":hand:done"));
      if (done) {
        windows++;
        expect(open).toEqual([done]);
      } else {
        // Everything else is still the bot's.
        const rest = dp.options.filter((o) => !isByHand(o));
        hidden += dp.options.length - rest.length;
        expect(open).toEqual(rest);
      }
    });
    expect(hidden).toBeGreaterThan(50);
    expect(windows).toBeGreaterThan(10);
  });

  it.each([
    ["a card that stays in play", permanentGame],
    ["a combat card", combatGame],
  ] as const)("is never offered %s by hand", (_name, game) => {
    let hidden = 0;
    playOn(9, 600, (dp, e) => {
      const open = botOptions(e.state, e.registry, dp.options);
      expect(open.length).toBeGreaterThan(0);
      expect(open.filter(isByHand)).toEqual([]);
      hidden += dp.options.filter(isByHand).length;
    }, game);
    expect(hidden).toBeGreaterThan(50);
  });

  it.each([
    ["heuristic", (seed: number) => new HeuristicAgent({ seed }), 500],
    ["search", (seed: number) => new SearchAgent({ registry: testRegistry, seed }), 900],
  ] as const)("the %s agent plays built cards as built", (_name, agent, decisions) => {
    const state = denseGame(6);
    state.handPlayBuilt = { on: true };
    const seats = Object.fromEntries(state.seats.map((s, i) => [s.id, agent(i + 1)]));
    let offered = 0;
    const result = runGame(6, state, seats, testRegistry, decisions, (dp) => {
      offered += dp.options.filter(isByHand).length;
    });
    if (result.error !== undefined) expect(result.error).toBe(`exceeded ${decisions} decisions`);
    // Nor did any simulated game break on a wrapped card.
    for (const a of Object.values(seats)) if (a instanceof SearchAgent) expect(a.simulationFailures).toBe(0);
    // The control: the option was there for a player to take.
    expect(offered).toBeGreaterThan(0);
    const cards = state.eventLog.filter((e) => e.type === "CardPlayed");
    expect(cards.length).toBeGreaterThan(2);
    expect(cards.filter((e) => e.type === "CardPlayed" && e.byHand)).toEqual([]);
    expect(state.eventLog.filter((e) => e.type === "HandToolUsed")).toEqual([]);
  });
});
