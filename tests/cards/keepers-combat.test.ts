/**
 * Wave 120 — Keepers of Tradition combat (docs/keepers-of-tradition-design.md §1).
 *
 * Eugene (200441), Gotsdam (200530), Psyche! (101507), Armor of Vitality
 * (100089), Beretta 9mm (100152). Every clause is tested in both
 * directions; each crypt ability is the REAL compiled entry (`cryptEntry`).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type {
  ActionFrame,
  AfterCombatRider,
  CombatFrame,
  GameState,
  HandCardDef,
  HandlerRegistry,
  MinionState,
  PermanentInPlay,
} from "../../src/engine/index.ts";
import { KEPT_BY_NEW_COMBAT, LOST_TO_NEW_COMBAT, VtesEngine, isReady } from "../../src/engine/index.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { DEFAULT_WEIGHTS, HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import type { Refusal } from "../../src/engine/refusals.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { registryWithout, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = handlers[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}
function equip(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
  must(state, minion).attached.push(p);
  return p;
}
/** Answer until `until` holds: the first `prefer` prefix offered, else
 *  pass, then end, then the first option. */
function drive(
  engine: VtesEngine,
  until: () => boolean,
  prefer: string[] = [],
  limit = 200,
): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id =
      prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "end") ??
      o[0]!;
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}
const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));

/** Alice's V1 bleeds, Bob's M blocks; the combat is live at before-range. */
function intoCombat(
  cards: Array<[seat: "Alice" | "Bob", name: string]>,
  tweak: (s: GameState) => void = () => {},
) {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  let a = 0;
  let b = 0;
  for (const [s, name] of cards) {
    if (s === "Alice") seat(state, "Alice").hand.push({ id: `a${a++}`, name });
    else seat(state, "Bob").hand.push({ id: `b${b++}`, name });
  }
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(combat(state)).toBeDefined();
  return { state, engine };
}

// ---------------------------------------------------------------------------

describe("Eugene (200441) — once each combat, strike: dodge", () => {
  it("offers the dodge at strike choice, and not to a plain vampire", () => {
    const { state, engine } = intoCombat([], (s) => void asVampire(must(s, "V1"), "Eugene (G4)"));
    drive(engine, () => offered(engine, "strike:hand") && engine.decision()?.seat === "Alice");
    expect(offered(engine, "ability:Eugene (G4)")).toBe(true);
    const plain = intoCombat([]);
    drive(plain.engine, () => offered(plain.engine, "strike:hand"));
    expect(ids(plain.engine).some((x) => x.includes("Eugene"))).toBe(false);
    expect(state).toBeDefined();
  });

  it("is spent for the combat once used", () => {
    const { state, engine } = intoCombat([], (s) => void asVampire(must(s, "V1"), "Eugene (G4)"));
    drive(engine, () => offered(engine, "ability:Eugene (G4)"));
    runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith("ability:Eugene (G4)"))!]]);
    expect(combat(state)!.usedThisCombat).toContain("V1");
    // Round 2: continue the combat with a press and come back to strikes.
    combat(state)!.presses.acting = 1;
    drive(engine, () => combat(state)!.round === 2 && offered(engine, "strike:hand"), ["press:continue"]);
    expect(offered(engine, "ability:Eugene (G4)")).toBe(false);
  });
});

describe("Gotsdam (200530)", () => {
  const G = "Gotsdam, The Tired Warrior (G4)";

  it("can burn 1 blood to strike: combat ends — not with no blood to burn", () => {
    // M hits for 0, so the only blood Gotsdam spends is the strike's price
    // (both strikes resolve together, so a real hit would cost a mend too).
    const { state, engine } = intoCombat([], (s) => {
      asVampire(must(s, "V1"), G);
      must(s, "M").strength = 0;
    });
    drive(engine, () => offered(engine, "strike:hand") && engine.decision()?.seat === "Alice");
    const id = ids(engine).find((x) => x.startsWith(`ability:${G}`));
    expect(id).toBeDefined();
    const before = must(state, "V1").blood;
    runTrace(engine, [["Alice", id!]]);
    drive(engine, () => !combat(state));
    expect(must(state, "V1").blood).toBe(before - 1);

    const broke = intoCombat([], (s) => {
      asVampire(must(s, "V1"), G);
    });
    must(broke.state, "V1").blood = 0;
    drive(broke.engine, () => offered(broke.engine, "strike:hand") && broke.engine.decision()?.seat === "Alice");
    expect(offered(broke.engine, `ability:${G}`)).toBe(false);
  });

  it("treats aggravated damage as normal in combat: he mends it instead of going to torpor", () => {
    const run = (gotsdam: boolean) => {
      const { state, engine } = intoCombat([], (s) => {
        if (gotsdam) asVampire(must(s, "V1"), G);
      });
      combat(state)!.handStrikesAggravated.opposing = true;
      drive(engine, () => !combat(state) || combat(state)!.step === "endOfRound", ["strike:hand"]);
      return must(state, "V1");
    };
    const plain = run(false);
    expect(plain.inTorpor || plain.torporPending !== undefined).toBe(true);
    const g = run(true);
    expect(g.inTorpor).toBe(false);
    expect(g.blood).toBe(4);
  });

  it("frenzy cards cannot be played on him: Terror Frenzy from his opponent", () => {
    const tf = (gotsdam: boolean) => {
      const { engine } = intoCombat([["Bob", "Terror Frenzy"]], (s) => {
        if (gotsdam) asVampire(must(s, "V1"), G);
        must(s, "M").disciplines = { ani: "basic" };
      });
      drive(engine, () => engine.decision()?.seat === "Bob" && offered(engine, "pass"));
      return offered(engine, "play:Terror Frenzy");
    };
    expect(tf(false)).toBe(true);
    expect(tf(true)).toBe(false);
  });

  it("…nor a frenzy card he would use on himself (Rage of Apedemak)", () => {
    const rage = (gotsdam: boolean) => {
      const { engine } = intoCombat([["Alice", "Rage of Apedemak"]], (s) => {
        if (gotsdam) asVampire(must(s, "V1"), G);
        must(s, "V1").disciplines = { pot: "basic" };
      });
      drive(engine, () => engine.decision()?.seat === "Alice" && offered(engine, "pass"));
      return offered(engine, "play:Rage of Apedemak");
    };
    expect(rage(false)).toBe(true);
    expect(rage(true)).toBe(false);
  });

  it("Enrage cannot be put on him — in torpor too: a passive ability works there [LSJ 20011022]", () => {
    const enrageTargets = (setup: (s: GameState) => void): string[] => {
      const state = threeSeatGame();
      Object.assign(must(state, "V1"), { disciplines: { pre: "superior" }, blood: 5 });
      seat(state, "Alice").hand.push({ id: "e1", name: "Enrage" });
      setup(state);
      const engine = new VtesEngine(state, testRegistry);
      return ids(engine).filter((x) => x.startsWith("play:Enrage:superior"));
    };
    const all = enrageTargets(() => {});
    expect(all.some((x) => x.includes(":W:") || x.includes("W"))).toBe(true);
    const barred = enrageTargets((s) => void asVampire(must(s, "W"), G));
    expect(barred.some((x) => x.split(":").includes("W"))).toBe(false);
    expect(barred.some((x) => x.split(":").includes("M"))).toBe(true);
    const torpid = enrageTargets((s) => {
      asVampire(must(s, "W"), G);
      must(s, "W").inTorpor = true;
    });
    expect(torpid.some((x) => x.split(":").includes("W"))).toBe(false);
    expect(torpid.some((x) => x.split(":").includes("M"))).toBe(true); // the control
  });
});

describe("Psyche! (101507)", () => {
  it("superior: the combat ends and a new combat between the same two begins", () => {
    const { state, engine } = intoCombat([["Alice", "Psyche!"], ["Alice", "Telepathic Tracking"]], (s) => {
      must(s, "V1").disciplines = { cel: "superior", aus: "superior" };
    });
    const first = combat(state)!;
    drive(engine, () => offered(engine, "play:Psyche!:superior"), ["strike:hand"]);
    expect(first.step).toBe("endOfRound");
    // Both replacements are offered while combat would end…
    expect(offered(engine, "play:Telepathic Tracking:superior")).toBe(true);
    runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith("play:Psyche!:superior"))!]]);
    // …and once Psyche! has queued the combat, Telepathic Tracking is not
    // [ANK 20191219].
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...ids(engine));
      return combat(state) !== first;
    });
    expect(seen.some((x) => x.startsWith("play:Telepathic Tracking:superior"))).toBe(false);
    const next = combat(state)!;
    expect(next).toBeDefined();
    expect(next.round).toBe(1);
    expect([next.acting, next.opposing]).toEqual(["V1", "M"]);
  });

  it("superior: an after-combat effect of the ending combat is lost", () => {
    const run = (psyche: boolean) => {
      const { state, engine } = intoCombat(psyche ? [["Alice", "Psyche!"]] : [], (s) => {
        must(s, "V1").disciplines = { cel: "superior" };
      });
      const first = combat(state)!;
      drive(engine, () => first.step === "endOfRound", ["strike:hand"]);
      // Mercy for the Weak's rider, as its strike would have left it.
      first.afterCombatEnds.push({ kind: "gainBlood", minion: "M", amount: 1 });
      const before = must(state, "M").blood;
      if (psyche) {
        drive(engine, () => offered(engine, "play:Psyche!:superior"));
        runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith("play:Psyche!:superior"))!]]);
      }
      drive(engine, () => combat(state) !== first);
      return must(state, "M").blood - before;
    };
    expect(run(false)).toBe(1);
    expect(run(true)).toBe(0);
  });

  it("superior: not offered while the combat is continuing, nor with a combat already queued", () => {
    const { state, engine } = intoCombat([["Alice", "Psyche!"]], (s) => {
      must(s, "V1").disciplines = { cel: "superior" };
    });
    const first = combat(state)!;
    first.presses.acting = 1;
    drive(engine, () => first.willContinue || first.step === "endOfRound", ["strike:hand", "press:continue"]);
    expect(first.willContinue).toBe(true);
    drive(engine, () => first.round === 2, []);
    expect(offered(engine, "play:Psyche!:superior")).toBe(false);

    const q = intoCombat([["Alice", "Psyche!"]], (s) => {
      must(s, "V1").disciplines = { cel: "superior" };
    });
    const af = q.state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action frame");
    af.queuedCombats.push({ a: "W", b: "N" });
    const qf = combat(q.state)!;
    drive(q.engine, () => qf.step === "endOfRound" || !combat(q.state), ["strike:hand"]);
    expect(offered(q.engine, "play:Psyche!:superior")).toBe(false);
  });

  it("basic: a press", () => {
    const { engine } = intoCombat([["Alice", "Psyche!"]], (s) => {
      must(s, "V1").disciplines = { cel: "basic" };
    });
    drive(engine, () => offered(engine, "play:Psyche!:basic"), ["strike:hand"]);
    expect(offered(engine, "play:Psyche!:superior")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Psyche! superior after an effect that ends combat
// (docs/hand-play-design.md §14.17.3, built 0.13.54)
// ---------------------------------------------------------------------------

const catalog = catalogFile as unknown as CatalogFile;
const OUB = "Oubliette";
/** Oubliette, read by the hand reader from the catalogue: its window has
 *  the "combat ends" tool. */
function oublietteDef(): HandCardDef {
  const c: CatalogCard | undefined = catalog.cards.find((x) => x.name === OUB);
  if (!c) throw new Error("no Oubliette in the catalogue");
  const v = handCardDef(c);
  if (!("def" in v)) throw new Error(`Oubliette refused: ${v.refused}`);
  return v.def;
}

/** The three "only if combat would end" cards, whose gates are watched. */
const WATCHED = ["Psyche!", "Telepathic Tracking", "Hunting the Quarry"] as const;
type Watched = (typeof WATCHED)[number];
type Logged = { name: Watched; r: Refusal };

/** `base`, with each watched card's refusals copied into `log` while the
 *  engine builds a decision for the card's own seat. The gates and the
 *  options are the card's own; only the record is added. `unplayable` keeps
 *  one reason a card, so every gate that spoke is read here (until 0.13.58
 *  Psyche!'s basic press ranked its "window" first and hid the superior's
 *  own reason there; the older tests below still read the log). */
function watching(base: HandlerRegistry, log: Logged[]): HandlerRegistry {
  const out: HandlerRegistry = { ...base };
  for (const name of WATCHED) {
    const h = base[name];
    if (!h) throw new Error(`no handler for ${name}`);
    out[name] = {
      ...h,
      options: (card, ctx) => {
        const sink = ctx.refuse;
        if (!sink) return h.options(card, ctx);
        ctx.refuse = (r) => {
          log.push({ name, r });
          sink(r);
        };
        try {
          return h.options(card, ctx);
        } finally {
          ctx.refuse = sink;
        }
      },
    };
  }
  return out;
}

/**
 * Alice's V1 bleeds and Bob's M blocks; the combat is live at before range.
 * V1 has Celerity, Protean, Presence and Oblivion at superior; M has
 * Celerity and Auspex at superior and Obtenebration at basic, so either
 * can play Psyche! superior.
 */
function psycheTable(
  cards: Array<[seat: "Alice" | "Bob", id: string, name: string]>,
  tweak: (s: GameState) => void = () => {},
) {
  const state = threeSeatGame();
  state.handPlay = { cards: { [OUB]: oublietteDef() } };
  Object.assign(must(state, "V1"), {
    disciplines: { cel: "superior", pro: "superior", pre: "superior", obl: "superior" },
    blood: 6,
    capacity: 8,
    strength: 1,
  });
  Object.assign(must(state, "M"), {
    disciplines: { cel: "superior", aus: "superior", obt: "basic" },
    blood: 5,
    capacity: 8,
    strength: 1,
  });
  for (const [s, id, name] of cards) seat(state, s).hand.push({ id, name });
  tweak(state);
  const log: Logged[] = [];
  // Bundle G's wave G5 built Oubliette; here it's still played by hand.
  const engine = new VtesEngine(state, watching(registryFor(state, registryWithout(OUB)), log));
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  const first = combat(state);
  if (!first) throw new Error("no combat");
  return { state, engine, log, first };
}

const PSY = "play:Psyche!:superior:";
const isAt = (engine: VtesEngine, who: string, window: string) => (): boolean => {
  const dp = engine.decision();
  return dp?.seat === who && dp.window === window;
};
const resolved = (state: GameState): boolean[] =>
  state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []));
const began = (state: GameState): number => state.eventLog.filter((e) => e.type === "CombatBegan").length;
const popped = (state: GameState, first: CombatFrame) => (): boolean => !state.frames.includes(first);
const actionOf = (state: GameState): ActionFrame => {
  const f = state.frames.find((x): x is ActionFrame => x.kind === "action");
  if (!f) throw new Error("no action frame");
  return f;
};
/** What the watched card `name` was refused for in the decision now due,
 *  by detail (or code when it has none). */
function reasons(engine: VtesEngine, log: Logged[], name: Watched): string[] {
  log.length = 0;
  engine.decision();
  return log.filter((l) => l.name === name).map((l) => l.r.detail ?? l.r.code);
}
/** Alice plays `name` at `level` for V1's strike, if given; Bob strikes by
 *  hand; then on to `who`'s End of Round decision. */
function toEndOfRound(engine: VtesEngine, who: "Alice" | "Bob", name?: string, level = "superior"): void {
  if (name) {
    const stem = `play:${name}:${level}:V1:`;
    drive(engine, () => engine.decision()?.seat === "Alice" && offered(engine, stem), ["strike:hand"]);
    runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith(stem))!]]);
  }
  drive(engine, isAt(engine, who, "combat.endOfRound"), ["strike:hand", "press:end"]);
}
/** Plays `opt` as whoever decides, then passes it through its as-played
 *  window (p. 7), so it has RESOLVED when this returns. */
function playThrough(engine: VtesEngine, opt: string): void {
  runTrace(engine, [[engine.decision()!.seat, opt]]);
  const s = engine.state;
  drive(engine, () => !s.frames.some((f) => f.kind === "cardPlay"));
}
/** `who` plays the Psyche! superior card `id`. */
function psyche(engine: VtesEngine, who: "M" | "V1", id: string): void {
  const opt = ids(engine).find((x) => x.startsWith(`${PSY}${who}:`) && x.endsWith(`:${id}`));
  expect(opt, `${PSY}${who}:…:${id}`).toBeDefined();
  playThrough(engine, opt!);
}
const mistStealth = (state: GameState): number =>
  state.eventLog.filter((e) => e.type === "StealthModified" && e.source === "Form of Mist").length;

describe("Psyche! superior interrupts an effect that ends combat (§14.17.3)", () => {
  it("after Torrent: offered to the blocker; played, the two fight again and the bleed fails as blocked; passed, it continues", () => {
    for (const play of [true, false]) {
      const label = play ? "Psyche! played" : "Psyche! passed";
      const { state, engine, log, first } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "p", "Psyche!"]]);
      toEndOfRound(engine, "Bob", "Torrent");
      // The combat-ends strike resolved: an effect ended the combat.
      expect(first.endedPrematurely, label).toBe(true);
      expect(first.afterCombatEnds.map((r) => r.kind), label).toEqual(["continueAction"]);
      expect(offered(engine, `${PSY}M:`), label).toBe(true);
      expect(reasons(engine, log, "Psyche!"), label).not.toContain("only if combat would end");
      if (play) psyche(engine, "M", "p");
      drive(engine, popped(state, first), ["strike:hand"]);
      if (play) {
        const next = combat(state)!;
        expect(next).toBeDefined();
        expect([next.acting, next.opposing]).toEqual(["V1", "M"]);
        expect(next.round).toBe(1);
        // "…continuing the action as if unblocked will be lost" [LSJ 19980109].
        expect(first.afterCombatEnds).toEqual([]);
        expect(actionOf(state).step).toBe("blocked");
      }
      drive(engine, () => resolved(state).length > 0, ["strike:hand"]);
      expect(began(state), label).toBe(play ? 2 : 1);
      expect(resolved(state), label).toEqual([!play]);
    }
  });

  it("after Form of Mist: played, its 1 blood is never burned and no stealth is added; passed, both are", () => {
    for (const play of [true, false]) {
      const label = play ? "Psyche! played" : "Psyche! passed";
      const { state, engine, first } = psycheTable([["Alice", "fm", "Form of Mist"], ["Bob", "p", "Psyche!"]]);
      toEndOfRound(engine, "Bob", "Form of Mist");
      expect(first.afterCombatEnds, label).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 1, stealth: 1 }]);
      const blood = must(state, "V1").blood;
      if (play) psyche(engine, "M", "p");
      // Read the moment the first combat is gone: the rematch has not
      // struck yet, and the passed bleed has not resolved yet.
      drive(engine, popped(state, first), ["strike:hand"]);
      expect(must(state, "V1").blood, label).toBe(play ? blood : blood - 1);
      expect(mistStealth(state), label).toBe(play ? 0 : 1);
      drive(engine, () => resolved(state).length > 0, ["strike:hand"]);
      expect(mistStealth(state), label).toBe(play ? 0 : 1);
      expect(resolved(state), label).toEqual([!play]);
    }
  });

  it("after a combat-ends strike that unlocks its striker (Majesty superior): the striker stays unlocked", () => {
    const { state, engine, first } = psycheTable([["Alice", "mj", "Majesty"], ["Bob", "p", "Psyche!"]]);
    // V1 locked to bleed.
    expect(must(state, "V1").locked).toBe(true);
    toEndOfRound(engine, "Bob", "Majesty");
    expect(first.endedPrematurely).toBe(true);
    // Unlocked as the strike resolved, before any rider [LSJ 19980109].
    expect(must(state, "V1").locked).toBe(false);
    psyche(engine, "M", "p");
    drive(engine, popped(state, first), ["strike:hand"]);
    expect(combat(state)).toBeDefined();
    expect(began(state)).toBe(2);
    expect(must(state, "V1").locked).toBe(false);
    expect(state.eventLog.filter((e) => e.type === "MinionUnlocked" && e.minion === "V1")).toHaveLength(1);
  });

  it("after a hand window's \"combat ends\" (Oubliette by hand, before any strike resolves): offered, and the rematch starts", () => {
    const { state, engine, first } = psycheTable([["Bob", "ob", OUB], ["Bob", "p", "Psyche!"]]);
    drive(
      engine,
      () => engine.decision()?.seat === "Bob" && offered(engine, `play:${OUB}:basic:M:`),
      ["strike:hand"],
    );
    runTrace(engine, [["Bob", ids(engine).find((x) => x.startsWith(`play:${OUB}:basic:M:`))!]]);
    const endTool = `choice:${OUB}:ob:hand:endcombat`;
    drive(engine, () => offered(engine, endTool));
    runTrace(engine, [["Bob", endTool]]);
    drive(engine, isAt(engine, "Bob", "combat.endOfRound"));
    expect(first.endedPrematurely).toBe(true);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted")).toBe(false);
    expect(offered(engine, `${PSY}M:`)).toBe(true);
    psyche(engine, "M", "p");
    drive(engine, popped(state, first), ["strike:hand"]);
    expect(began(state)).toBe(2);
    expect(combat(state)).toBeDefined();
  });

  it("NEGATIVE: not offered with a combat already queued [RTR 20020501]; with none, offered (control)", () => {
    for (const queued of [true, false]) {
      const label = queued ? "queued" : "none queued";
      const { engine, log, state } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "p", "Psyche!"]]);
      if (queued) actionOf(state).queuedCombats.push({ a: "W", b: "N" });
      toEndOfRound(engine, "Bob", "Torrent");
      expect(offered(engine, `${PSY}M:`), label).toBe(!queued);
      expect(reasons(engine, log, "Psyche!").includes("a combat is already queued"), label).toBe(queued);
    }
  });

  it("NEGATIVE: a second Psyche! is not offered once one has queued the rematch [ANK 20191219]; before, both are", () => {
    const { engine, log, state, first } = psycheTable([
      ["Alice", "t", "Torrent"],
      ["Bob", "p1", "Psyche!"],
      ["Bob", "p2", "Psyche!"],
    ]);
    toEndOfRound(engine, "Bob", "Torrent");
    expect(ids(engine).filter((x) => x.startsWith(`${PSY}M:`)).map((x) => x.split(":").at(-1))).toEqual(["p1", "p2"]);
    psyche(engine, "M", "p1");
    expect(first.rematch).toBe(true);
    drive(engine, () => popped(state, first)() || isAt(engine, "Bob", "combat.endOfRound")());
    expect(combat(state)).toBe(first);
    expect(offered(engine, `${PSY}M:`)).toBe(false);
    expect(reasons(engine, log, "Psyche!")).toContain("another combat is already queued");
  });

  it("NEGATIVE: not offered when the combat ended because a combatant is not ready (M to torpor); ready, offered", () => {
    for (const torpor of [true, false]) {
      const label = torpor ? "M to torpor" : "M ready";
      const { engine, log, state, first } = psycheTable([["Alice", "p", "Psyche!"]], (s) => {
        must(s, "V1").strength = 2;
        must(s, "M").blood = torpor ? 1 : 5;
      });
      toEndOfRound(engine, "Alice");
      expect(isReady(must(state, "M")), label).toBe(!torpor);
      expect(first.endedPrematurely, label).toBe(torpor);
      expect(offered(engine, `${PSY}V1:`), label).toBe(!torpor);
      const why = reasons(engine, log, "Psyche!");
      expect(why.includes("both combatants must be ready"), label).toBe(torpor);
      // The term lifts "an effect ended it" only: the premature end is not
      // the reason.
      expect(why, label).not.toContain("only if combat would end");
    }
  });

  it("NEGATIVE: not offered when a press has continued the combat; without the press, offered", () => {
    for (const pressed of [true, false]) {
      const label = pressed ? "pressed" : "not pressed";
      const { engine, log, first } = psycheTable([["Alice", "p", "Psyche!"]]);
      if (pressed) first.presses.acting = 1;
      drive(engine, isAt(engine, "Alice", "combat.endOfRound"), ["strike:hand", pressed ? "press:continue" : "press:end"]);
      expect(first.willContinue, label).toBe(pressed);
      expect(offered(engine, `${PSY}V1:`), label).toBe(!pressed);
      expect(reasons(engine, log, "Psyche!").includes("only if combat would end"), label).toBe(pressed);
    }
  });

  // §14.17.13 (0.13.58): the reason the table shows for a held Psyche! at End
  // of Round is the superior's own gate, not its basic press's "window"
  // (which ranked first and hid it). Read from `DecisionPoint.unplayable`,
  // the record the hand's note is made from, pinned by code and detail.
  describe("the reason a held Psyche! is shown at End of Round (§14.17.13)", () => {
    const shown = (engine: VtesEngine, card: string): Refusal | undefined => engine.decision()?.unplayable?.[card];

    it("a combatant that is not ready: \"both combatants must be ready\"; ready, offered and no reason", () => {
      for (const torpor of [true, false]) {
        const { engine, state } = psycheTable([["Alice", "p", "Psyche!"]], (s) => {
          must(s, "V1").strength = 2;
          must(s, "M").blood = torpor ? 1 : 5;
        });
        toEndOfRound(engine, "Alice");
        expect(isReady(must(state, "M"))).toBe(!torpor);
        expect(shown(engine, "p")).toEqual(torpor ? { code: "other", detail: "both combatants must be ready" } : undefined);
        expect(offered(engine, `${PSY}V1:`)).toBe(!torpor);
      }
    });

    it("a combat already queued: \"a combat is already queued\"; none queued, offered and no reason", () => {
      for (const queued of [true, false]) {
        const { engine, state } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "p", "Psyche!"]]);
        if (queued) actionOf(state).queuedCombats.push({ a: "W", b: "N" });
        toEndOfRound(engine, "Bob", "Torrent");
        expect(shown(engine, "p")).toEqual(queued ? { code: "other", detail: "a combat is already queued" } : undefined);
        expect(offered(engine, `${PSY}M:`)).toBe(!queued);
      }
    });

    it("a second Psyche! after one queued the rematch: \"another combat is already queued\"", () => {
      const { engine, state, first } = psycheTable([
        ["Alice", "t", "Torrent"],
        ["Bob", "p1", "Psyche!"],
        ["Bob", "p2", "Psyche!"],
      ]);
      toEndOfRound(engine, "Bob", "Torrent");
      expect(shown(engine, "p1")).toBeUndefined();
      psyche(engine, "M", "p1");
      drive(engine, () => popped(state, first)() || isAt(engine, "Bob", "combat.endOfRound")());
      expect(shown(engine, "p2")).toEqual({ code: "window", detail: "another combat is already queued" });
    });

    it("a press that continued the combat: \"only if combat would end\"", () => {
      const { engine, first } = psycheTable([["Alice", "p", "Psyche!"]]);
      first.presses.acting = 1;
      drive(engine, isAt(engine, "Alice", "combat.endOfRound"), ["strike:hand", "press:continue"]);
      expect(first.willContinue).toBe(true);
      expect(shown(engine, "p")).toEqual({ code: "window", detail: "only if combat would end" });
    });

    it("CONTROL: in a window none of its modes is in, the reason is still the plain \"window\"", () => {
      const { engine } = psycheTable([["Alice", "p", "Psyche!"]]);
      const dp = engine.decision()!;
      // Before range: Psyche!'s press is a press-step card, its superior an
      // End of Round card.
      expect(dp.window).toBe("combat.beforeRange");
      expect(dp.unplayable?.["p"]).toEqual({ code: "window" });
    });
  });

  it("Telepathic Tracking and Hunting the Quarry are offered after a combat-ends strike as at a plain end (question 7)", () => {
    for (const ends of [true, false]) {
      const label = ends ? "after Torrent" : "plain end";
      const { engine, log } = psycheTable([
        ["Alice", "t", "Torrent"],
        ["Bob", "p", "Psyche!"],
        ["Bob", "tt", "Telepathic Tracking"],
        ["Bob", "hq", "Hunting the Quarry"],
      ]);
      toEndOfRound(engine, "Bob", ends ? "Torrent" : undefined);
      // Positive control in the same decision: Psyche! is offered both ways.
      expect(offered(engine, `${PSY}M:`), label).toBe(true);
      expect(offered(engine, "play:Telepathic Tracking:superior:M:"), label).toBe(true);
      expect(offered(engine, "play:Hunting the Quarry:superior:M:"), label).toBe(true);
      expect(offered(engine, "play:Hunting the Quarry:basic:M:"), label).toBe(true);
      for (const name of ["Telepathic Tracking", "Hunting the Quarry"] as const) {
        const why = reasons(engine, log, name);
        expect(why, `${name}, ${label}`).not.toContain("only if combat would end");
        expect(why, `${name}, ${label}`).not.toContain("only if combat is about to end");
      }
    }
  });
});

/** The two superiors that say "Instead, start a new round". */
const RESTARTS = ["Telepathic Tracking", "Hunting the Quarry"] as const;
const optionOf = (engine: VtesEngine, name: string, level: string, who: string, id: string): string | undefined =>
  ids(engine).find((x) => x.startsWith(`play:${name}:${level}:${who}:`) && x.endsWith(`:${id}`));
/** `who` plays `name`'s card `id` at `level`, and it resolves. */
function playCard(engine: VtesEngine, name: string, level: string, who: string, id: string): void {
  const opt = optionOf(engine, name, level, who, id);
  expect(opt, `${name} ${level} ${who} ${id}`).toBeDefined();
  playThrough(engine, opt!);
}
/** On to the first decision of `cf`'s round `n`. */
function toRound(engine: VtesEngine, cf: CombatFrame, n: number): void {
  drive(engine, () => {
    engine.decision();
    return cf.round === n;
  });
  expect(engine.state.frames).toContain(cf);
}

describe("a new round after an effect ended the combat early (§14.17.17)", () => {
  it("after Torrent: played, round 2 opens clean at close range and the bleed fails as blocked; passed, it continues", () => {
    for (const name of RESTARTS) {
      for (const play of [true, false]) {
        const label = `${name}, ${play ? "played" : "passed"}`;
        const { state, engine, first } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "r", name]]);
        toEndOfRound(engine, "Bob", "Torrent");
        expect(first.endedPrematurely, label).toBe(true);
        expect(first.afterCombatEnds.map((r) => r.kind), label).toEqual(["continueAction"]);
        if (play) {
          playCard(engine, name, "superior", "M", "r");
          toRound(engine, first, 2);
          expect(first.step, label).toBe("beforeRange");
          expect(first.range, label).toBe("close");
          expect(first.strikes, label).toEqual({ acting: null, opposing: null });
          expect(first.endedPrematurely, label).toBe(false);
          expect(first.willContinue, label).toBe(false);
          // "…continuing the action as if unblocked will be lost" [RTR 20020501].
          expect(first.afterCombatEnds, label).toEqual([]);
          expect(resolved(state), label).toEqual([]);
        }
        drive(engine, () => resolved(state).length > 0, ["strike:hand"]);
        // One combat, not a second: round 2 was really fought.
        expect(began(state), label).toBe(1);
        expect(first.round, label).toBe(play ? 2 : 1);
        expect(state.eventLog.some((e) => e.type === "DamageInflicted"), label).toBe(play);
        expect(resolved(state), label).toEqual([!play]);
      }
    }
  });

  it("Hunting the Quarry after Form of Mist: its player burns exactly 1 blood; Form of Mist's blood and stealth never come", () => {
    const { state, engine, first } = psycheTable([["Alice", "fm", "Form of Mist"], ["Bob", "hq", "Hunting the Quarry"]]);
    toEndOfRound(engine, "Bob", "Form of Mist");
    expect(first.afterCombatEnds).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 1, stealth: 1 }]);
    const [v1, m] = [must(state, "V1").blood, must(state, "M").blood];
    playCard(engine, "Hunting the Quarry", "superior", "M", "hq");
    toRound(engine, first, 2);
    expect(must(state, "M").blood).toBe(m - 1);
    expect(must(state, "V1").blood).toBe(v1);
    drive(engine, () => resolved(state).length > 0, ["strike:hand"]);
    // Round 2's hand strike for 1, and nothing for Form of Mist.
    expect(must(state, "V1").blood).toBe(v1 - 1);
    expect(mistStealth(state)).toBe(0);
    expect(resolved(state)).toEqual([false]);
  });

  it("an unlock is kept (Majesty superior): the striker stays unlocked in round 2 [LSJ 19980109]", () => {
    for (const name of RESTARTS) {
      const { state, engine, first } = psycheTable([["Alice", "mj", "Majesty"], ["Bob", "r", name]]);
      expect(must(state, "V1").locked, name).toBe(true);
      toEndOfRound(engine, "Bob", "Majesty");
      expect(first.endedPrematurely, name).toBe(true);
      playCard(engine, name, "superior", "M", "r");
      toRound(engine, first, 2);
      expect(must(state, "V1").locked, name).toBe(false);
    }
  });

  it("Trap stays in play through round 2 and burns once, when the combat really ends", () => {
    const { state, engine, first } = psycheTable([
      ["Alice", "tr", "Trap"],
      ["Alice", "t", "Torrent"],
      ["Bob", "tt", "Telepathic Tracking"],
    ]);
    const trapInPlay = (): boolean => seat(state, "Alice").permanents.some((p) => p.card.id === "tr");
    const burned = (): number => (seat(state, "Alice").ashHeap ?? []).filter((c) => c.id === "tr").length;
    drive(engine, () => offered(engine, "play:Trap:basic:V1"));
    playThrough(engine, ids(engine).find((x) => x.startsWith("play:Trap:basic:V1"))!);
    toEndOfRound(engine, "Bob", "Torrent");
    expect(first.afterCombatEnds.map((r) => r.kind).sort()).toEqual(["burnCard", "continueAction"]);
    playCard(engine, "Telepathic Tracking", "superior", "M", "tt");
    toRound(engine, first, 2);
    expect(first.afterCombatEnds.map((r) => r.kind)).toEqual(["burnCard"]);
    expect([trapInPlay(), burned()]).toEqual([true, 0]);
    drive(engine, popped(state, first), ["strike:hand"]);
    expect([trapInPlay(), burned()]).toEqual([false, 1]);
  });

  it("Morbidity keeps its blood through round 2 and returns it once, when the combat really ends", () => {
    const { state, engine, first } = psycheTable(
      [["Alice", "mo", "Morbidity"], ["Alice", "t", "Torrent"], ["Bob", "tt", "Telepathic Tracking"]],
      (s) => {
        must(s, "V1").clan = testRegistry["Morbidity"]?.requiresClans?.()?.[0] ?? null;
      },
    );
    const morbidity = () => seat(state, "Alice").permanents.find((p) => p.card.id === "mo");
    const stem = (x: string): boolean => x.startsWith("play:Morbidity:basic:V1:") && /:2:/.test(x);
    drive(engine, () => ids(engine).some(stem));
    playThrough(engine, ids(engine).find(stem)!);
    toEndOfRound(engine, "Bob", "Torrent");
    playCard(engine, "Telepathic Tracking", "superior", "M", "tt");
    toRound(engine, first, 2);
    expect(morbidity()?.counters).toBe(2);
    // 5, less Morbidity's 2 and Telepathic Tracking's cost of 1.
    expect(must(state, "M").blood).toBe(2);
    drive(engine, popped(state, first), ["strike:hand"]);
    expect(morbidity()).toBeUndefined();
    // Round 2's hand strike took 1, and the 2 came back once.
    expect(must(state, "M").blood).toBe(3);
  });

  it("a hand window's \"combat ends\" in damage resolution: the unresolved damage is gone, and \"if another round occurs\" applies", () => {
    const END = "Hand End";
    const { state, engine, first } = psycheTable(
      [["Bob", "ig", "Immortal Grapple"], ["Alice", "he", END], ["Bob", "tt", "Telepathic Tracking"]],
      (s) => {
        must(s, "M").disciplines["pot"] = "superior";
        s.handPlay!.cards[END] = {
          ...oublietteDef(),
          name: END,
          types: ["Combat"],
          poolCost: 0,
          bloodCost: 0,
          requiresClans: [],
          requiresSects: [],
          requiresTitles: [],
          requiresTitled: false,
          modes: [
            { level: "basic", disciplines: [], directed: false, bleed: false, combat: { window: "damageResolution" } },
          ],
        };
      },
    );
    const grapple = "play:Immortal Grapple:superior:M:";
    drive(engine, () => offered(engine, grapple));
    playThrough(engine, ids(engine).find((x) => x.startsWith(grapple))!);
    drive(engine, () => offered(engine, `play:${END}:basic:V1:`), ["strike:hand"]);
    expect(first.pendingDamage.length).toBeGreaterThan(0);
    runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith(`play:${END}:basic:V1:`))!]]);
    const endTool = `choice:${END}:he:hand:endcombat`;
    drive(engine, () => offered(engine, endTool));
    runTrace(engine, [["Alice", endTool]]);
    drive(engine, isAt(engine, "Bob", "combat.endOfRound"));
    expect(first.endedPrematurely).toBe(true);
    const blood = [must(state, "V1").blood, must(state, "M").blood];
    playCard(engine, "Telepathic Tracking", "superior", "M", "tt");
    toRound(engine, first, 2);
    expect(first.pendingDamage).toEqual([]);
    // Only Telepathic Tracking's own cost: round 1's strikes never landed.
    expect([must(state, "V1").blood, must(state, "M").blood]).toEqual([blood[0], blood[1]! - 1]);
    // "If another round of combat occurs, that round is at close range (skip
    // the determine range step)" (Immortal Grapple superior).
    expect(first.rangeSetThisRound).toBe(true);
    expect(first.range).toBe("close");
  });

  it("NEGATIVE: a combatant going to torpor, by the readiness gate alone; ready, offered", () => {
    for (const torpor of [true, false]) {
      const label = torpor ? "M to torpor" : "M ready";
      const { engine, log, first } = psycheTable(
        [["Alice", "tt", "Telepathic Tracking"], ["Alice", "hq", "Hunting the Quarry"]],
        (s) => {
          Object.assign(must(s, "V1").disciplines, { aus: "superior" });
          must(s, "V1").strength = 2;
          must(s, "M").blood = torpor ? 1 : 5;
        },
      );
      toEndOfRound(engine, "Alice");
      expect(first.endedPrematurely, label).toBe(torpor);
      for (const name of RESTARTS) {
        expect(offered(engine, `play:${name}:superior:V1:`), `${name}, ${label}`).toBe(!torpor);
        const why = reasons(engine, log, name);
        expect(why.includes("both combatants must be ready"), `${name}, ${label}`).toBe(torpor);
        expect(why, `${name}, ${label}`).not.toContain("only if combat would end");
      }
    }
  });

  it("NEGATIVE: after Psyche! neither superior is offered [ANK 20191219], but Hunting the Quarry's basic is", () => {
    const { engine, log, state, first } = psycheTable([
      ["Alice", "t", "Torrent"],
      ["Bob", "p", "Psyche!"],
      ["Bob", "tt", "Telepathic Tracking"],
      ["Bob", "hq", "Hunting the Quarry"],
    ]);
    toEndOfRound(engine, "Bob", "Torrent");
    psyche(engine, "M", "p");
    drive(engine, () => popped(state, first)() || isAt(engine, "Bob", "combat.endOfRound")());
    expect(combat(state)).toBe(first);
    for (const name of RESTARTS) {
      expect(offered(engine, `play:${name}:superior:M:`), name).toBe(false);
      expect(reasons(engine, log, name), name).toContain("another combat is already queued");
    }
    playCard(engine, "Hunting the Quarry", "basic", "M", "hq");
    drive(engine, popped(state, first));
    // The rematch still happens, with the card on V1.
    expect(began(state)).toBe(2);
    expect(must(state, "V1").attached.some((p) => p.card.id === "hq")).toBe(true);
  });

  it("NEGATIVE: after one superior, nothing else replaces that ending; Psyche! is offered again when the new round ends", () => {
    const { engine, log, first } = psycheTable([
      ["Alice", "t", "Torrent"],
      ["Bob", "p", "Psyche!"],
      ["Bob", "tt", "Telepathic Tracking"],
      ["Bob", "hq", "Hunting the Quarry"],
    ]);
    toEndOfRound(engine, "Bob", "Torrent");
    playCard(engine, "Telepathic Tracking", "superior", "M", "tt");
    drive(engine, () => first.round === 2 || isAt(engine, "Bob", "combat.endOfRound")());
    expect(first.round).toBe(1);
    expect(offered(engine, `${PSY}M:`)).toBe(false);
    expect(offered(engine, "play:Hunting the Quarry:")).toBe(false);
    expect(reasons(engine, log, "Psyche!")).toContain("only if combat would end");
    const why = reasons(engine, log, "Hunting the Quarry");
    expect(why).toContain("only if combat would end");
    expect(why).toContain("only if combat is about to end");
    toRound(engine, first, 2);
    drive(engine, isAt(engine, "Bob", "combat.endOfRound"), ["strike:hand", "press:end"]);
    expect(first.round).toBe(2);
    expect(offered(engine, `${PSY}M:`)).toBe(true);
    expect(offered(engine, "play:Hunting the Quarry:superior:M:")).toBe(true);
  });

  it("NEGATIVE: Hunting the Quarry's superior needs 1 blood; with 1, offered", () => {
    for (const blood of [0, 1]) {
      const { engine, log, state } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "hq", "Hunting the Quarry"]]);
      toEndOfRound(engine, "Bob", "Torrent");
      must(state, "M").blood = blood;
      expect(offered(engine, "play:Hunting the Quarry:superior:M:"), `${blood}`).toBe(blood === 1);
      expect(reasons(engine, log, "Hunting the Quarry").includes("1 blood"), `${blood}`).toBe(blood === 0);
    }
  });

  it("NEGATIVE: one Hunting the Quarry a vampire each combat, the restarted round included; the other vampire's is offered", () => {
    const { engine, first } = psycheTable([
      ["Alice", "t", "Torrent"],
      ["Alice", "hv", "Hunting the Quarry"],
      ["Bob", "h1", "Hunting the Quarry"],
      ["Bob", "h2", "Hunting the Quarry"],
    ]);
    toEndOfRound(engine, "Bob", "Torrent");
    expect(optionOf(engine, "Hunting the Quarry", "superior", "M", "h2")).toBeDefined();
    playCard(engine, "Hunting the Quarry", "superior", "M", "h1");
    toRound(engine, first, 2);
    const seen: string[] = [];
    drive(
      engine,
      () => {
        seen.push(...ids(engine));
        return !engine.state.frames.includes(first);
      },
      ["strike:hand", "press:end"],
    );
    expect(seen.some((x) => x.startsWith("play:Hunting the Quarry:superior:V1:"))).toBe(true);
    expect(seen.some((x) => /^play:Hunting the Quarry:\w+:M:/.test(x))).toBe(false);
  });
});

describe("Hunting the Quarry basic: no \"would end\" card after it [ANK 20191219] (§14.17.17, question 2)", () => {
  it("bars Telepathic Tracking superior, after an early end as at a plain end; before it, offered", () => {
    for (const ends of [true, false]) {
      const label = ends ? "after Torrent" : "plain end";
      const { engine, log, state, first } = psycheTable([
        ["Alice", "t", "Torrent"],
        ["Bob", "hq", "Hunting the Quarry"],
        ["Bob", "tt", "Telepathic Tracking"],
      ]);
      toEndOfRound(engine, "Bob", ends ? "Torrent" : undefined);
      expect(offered(engine, "play:Telepathic Tracking:superior:M:"), label).toBe(true);
      playCard(engine, "Hunting the Quarry", "basic", "M", "hq");
      expect(must(state, "V1").attached.some((p) => p.card.id === "hq"), label).toBe(true);
      expect(first.aboutToEndPlayed, label).toBe(true);
      drive(engine, () => popped(state, first)() || isAt(engine, "Bob", "combat.endOfRound")());
      expect(combat(state), label).toBe(first);
      expect(offered(engine, "play:Telepathic Tracking:superior:M:"), label).toBe(false);
      expect(reasons(engine, log, "Telepathic Tracking"), label).toContain("an about-to-end card was played");
      // The combat ends, and Torrent still continues the bleed: the basic
      // replaced nothing.
      drive(engine, () => resolved(state).length > 0, ["strike:hand"]);
      expect(first.round, label).toBe(1);
      expect(resolved(state), label).toEqual([ends]);
    }
  });

  it("CONTROL: a superior Hunting the Quarry sets no such bar, so Telepathic Tracking is offered at round 2's end", () => {
    const { engine, first } = psycheTable([
      ["Alice", "t", "Torrent"],
      ["Bob", "hq", "Hunting the Quarry"],
      ["Bob", "tt", "Telepathic Tracking"],
    ]);
    toEndOfRound(engine, "Bob", "Torrent");
    playCard(engine, "Hunting the Quarry", "superior", "M", "hq");
    expect(first.aboutToEndPlayed).toBeUndefined();
    toRound(engine, first, 2);
    drive(engine, isAt(engine, "Bob", "combat.endOfRound"), ["strike:hand", "press:end"]);
    expect(offered(engine, "play:Telepathic Tracking:superior:M:")).toBe(true);
  });
});

/** Bots and "start a new round" / "queue a combat" (0.13.75, §14.17.19). */
describe("a bot never undoes the combat end its own strike made (§14.17.19)", () => {
  const GUARD = DEFAULT_WEIGHTS.selfOustGuard;
  const CARDS = ["Telepathic Tracking", "Hunting the Quarry", "Psyche!"] as const;
  /** `who` holds `name` at End of Round, after Alice's Torrent or, with no
   *  strike, at a plain end. V1 can play all three superiors. */
  function endOfRound(name: string, who: "Alice" | "Bob", strike?: "Torrent") {
    const t = psycheTable([["Alice", "t", "Torrent"], [who, "c", name]], (s) => {
      must(s, "V1").disciplines["aus"] = "superior";
    });
    toEndOfRound(t.engine, who, strike);
    const dp = t.engine.decision()!;
    const view = viewFor(t.state, who);
    const opt = dp.options.find((o) => o.id.startsWith(`play:${name}:superior:${who === "Alice" ? "V1" : "M"}:`));
    expect(opt, `${name} is offered to ${who}`).toBeDefined();
    return { ...t, dp, view, opt: opt! };
  }

  it("after its own Torrent, neither the policy bot nor the search bot plays one, though each is offered", () => {
    for (const name of CARDS) {
      const { state, dp, view, opt } = endOfRound(name, "Alice", "Torrent");
      expect(view.combat?.endedByMyStrike, name).toBe(true);
      expect(new HeuristicAgent({ seed: 1 }).score(opt, dp, view), name).toBe(GUARD);
      for (let seed = 1; seed <= 5; seed++) {
        expect(new HeuristicAgent({ seed }).decide(dp, dp.options, view), name).not.toBe(opt.id);
      }
      const search = new SearchAgent({ registry: testRegistry, seed: 1 });
      expect(search.decide(dp, dp.options, view, redactFor(state, "Alice")), name).not.toBe(opt.id);
      // The search looked ahead, rather than falling back to the policy.
      expect(search.simulationsRun, name).toBeGreaterThan(0);
      expect(search.simulationFailures, name).toBe(0);
    }
  });

  it("the bleed that Torrent earned then continues", () => {
    const { state, engine, first } = endOfRound("Telepathic Tracking", "Alice", "Torrent");
    const bot = new HeuristicAgent({ seed: 1 });
    drive(engine, () => {
      const dp = engine.decision();
      if (popped(state, first)()) return true;
      if (dp?.seat === "Alice") expect(bot.decide(dp, dp.options, viewFor(state, "Alice"))).toBe("pass");
      return false;
    });
    expect(first.round).toBe(1);
    drive(engine, () => resolved(state).length > 0);
    expect(resolved(state)).toEqual([true]);
  });

  it("CONTROL: after a RIVAL's Torrent, the same bot scores it as before and plays one", () => {
    for (const name of CARDS) {
      const { dp, view, opt } = endOfRound(name, "Bob", "Torrent");
      expect(view.combat?.endedByMyStrike, name).toBe(false);
      expect(new HeuristicAgent({ seed: 1 }).score(opt, dp, view), name).toBeGreaterThan(0);
      const pick = new HeuristicAgent({ seed: 1 }).decide(dp, dp.options, view);
      expect(pick.startsWith(`play:${name}:`), `${name}: ${pick}`).toBe(true);
    }
  });

  it("CONTROL: at a plain end, no strike ended the combat, so its own card is still open to it", () => {
    for (const name of CARDS) {
      const { dp, view, opt } = endOfRound(name, "Alice");
      expect(view.combat?.endedByMyStrike, name).toBe(false);
      expect(new HeuristicAgent({ seed: 1 }).score(opt, dp, view), name).toBeGreaterThan(0);
    }
  });

  it("the view says so only to the striker, only once the strike has ended the combat, and not in a new round", () => {
    const { state, engine, first } = psycheTable([["Alice", "t", "Torrent"], ["Bob", "tt", "Telepathic Tracking"]]);
    const mine = (who: string): boolean | undefined => viewFor(state, who).combat?.endedByMyStrike;
    expect(mine("Alice")).toBe(false);
    toEndOfRound(engine, "Bob", "Torrent");
    expect([mine("Alice"), mine("Bob"), mine("Carol")]).toEqual([true, false, false]);
    playCard(engine, "Telepathic Tracking", "superior", "M", "tt");
    toRound(engine, first, 2);
    expect(mine("Alice")).toBe(false);
  });
});

describe("a new combat keeps Trap's and Morbidity's end of combat (question 6)", () => {
  it("Trap is burned as the first combat ends, under Psyche!'s rematch as without it", () => {
    for (const play of [true, false]) {
      const label = play ? "rematch" : "no rematch";
      const { state, engine, first } = psycheTable([
        ["Alice", "tr", "Trap"],
        ["Bob", "pb", "Psyche!"],
        ["Bob", "ps", "Psyche!"],
      ]);
      const trapInPlay = (): boolean => seat(state, "Alice").permanents.some((p) => p.card.id === "tr");
      drive(engine, () => offered(engine, "play:Trap:basic:V1"));
      playThrough(engine, ids(engine).find((x) => x.startsWith("play:Trap:basic:V1"))!);
      expect(trapInPlay(), label).toBe(true);
      // Trap's standing press continues the combat; Bob's Psyche! basic
      // presses to end it, so combat would end.
      const pressEnd = (): string | undefined =>
        ids(engine).find((x) => x.startsWith("play:Psyche!:basic:M:") && x.endsWith(":pb"));
      drive(engine, () => engine.decision()?.seat === "Bob" && first.step === "press" && pressEnd() !== undefined, ["strike:hand"]);
      expect(first.willContinue, label).toBe(true);
      playThrough(engine, pressEnd()!);
      drive(engine, isAt(engine, "Bob", "combat.endOfRound"), ["press:end"]);
      expect(first.willContinue, label).toBe(false);
      expect(first.afterCombatEnds.map((r) => r.kind), label).toEqual(["burnCard"]);
      if (play) psyche(engine, "M", "ps");
      drive(engine, popped(state, first), ["strike:hand"]);
      expect(began(state), label).toBe(play ? 2 : 1);
      expect(trapInPlay(), label).toBe(false);
      expect((seat(state, "Alice").ashHeap ?? []).some((c) => c.id === "tr"), label).toBe(true);
    }
  });

  it("Morbidity's blood goes back and the card burns as the first combat ends, under the rematch as without it", () => {
    for (const play of [true, false]) {
      const label = play ? "rematch" : "no rematch";
      const { state, engine, first } = psycheTable([["Alice", "mo", "Morbidity"], ["Bob", "p", "Psyche!"]], (s) => {
        must(s, "V1").clan = testRegistry["Morbidity"]?.requiresClans?.()?.[0] ?? null;
      });
      const morbidity = () => seat(state, "Alice").permanents.find((p) => p.card.id === "mo");
      const stem = (x: string): boolean => x.startsWith("play:Morbidity:basic:V1:") && /:2:/.test(x);
      drive(engine, () => ids(engine).some(stem));
      playThrough(engine, ids(engine).find(stem)!);
      expect(morbidity()?.counters, label).toBe(2);
      expect(must(state, "M").blood, label).toBe(3);
      toEndOfRound(engine, "Bob");
      // Each hand strike landed for 1.
      expect(must(state, "M").blood, label).toBe(2);
      expect(first.afterCombatEnds.map((r) => r.kind), label).toEqual(["returnStoredBlood"]);
      if (play) psyche(engine, "M", "p");
      drive(engine, popped(state, first), ["strike:hand"]);
      expect(began(state), label).toBe(play ? 2 : 1);
      expect(morbidity(), label).toBeUndefined();
      expect(must(state, "M").blood, label).toBe(4);
    }
  });
});

describe("LOST_TO_NEW_COMBAT: every after-combat rider is sorted (question 6)", () => {
  /** The card behind each kind, and what a new combat does to it. Keyed by
   *  the kind union, so a new kind fails typecheck here until it is sorted.
   *  "Effects that end combat and then do something else after combat
   *  (include continuing the action as if unblocked) will be lost, except
   *  for unlock effects" [LSJ 19980109] [RTR 20020501]. */
  const SORTED: Record<AfterCombatRider["kind"], { fate: "lost" | "kept"; card: string }> = {
    damage: { fate: "lost", card: "Catatonic Fear" },
    attachSelf: { fate: "lost", card: "Pass Through Shadow" },
    continueAction: { fate: "lost", card: "Torrent, Form of Mist, Tool B" },
    gainBlood: { fate: "lost", card: "Mercy for the Weak" },
    stun: { fate: "lost", card: "Kiss of Cathari" },
    burnWindow: { fate: "lost", card: "Oubliette by hand" },
    burnBlood: { fate: "lost", card: "Oubliette" },
    burnCard: { fate: "kept", card: "Trap" },
    returnStoredBlood: { fate: "kept", card: "Morbidity" },
    halfStoredBlood: { fate: "kept", card: "Darkness Within" },
    outcome: { fate: "kept", card: "a rush action's payoff" },
  };
  const kinds = Object.keys(SORTED) as Array<AfterCombatRider["kind"]>;

  it("the engine's lost and kept sets are exactly this table", () => {
    expect([...LOST_TO_NEW_COMBAT].sort()).toEqual(kinds.filter((k) => SORTED[k].fate === "lost").sort());
    expect([...KEPT_BY_NEW_COMBAT].sort()).toEqual(kinds.filter((k) => SORTED[k].fate === "kept").sort());
  });

  it("no kind is both lost and kept, and none is neither", () => {
    for (const k of kinds) {
      expect(LOST_TO_NEW_COMBAT.has(k) !== KEPT_BY_NEW_COMBAT.has(k), k).toBe(true);
    }
    expect(LOST_TO_NEW_COMBAT.size + KEPT_BY_NEW_COMBAT.size).toBe(kinds.length);
  });
});

describe("Armor of Vitality (100089)", () => {
  const toPrevention = (level: "basic" | "superior", weaponStrike: boolean) => {
    const { state, engine } = intoCombat([["Alice", "Armor of Vitality"]], (s) => {
      must(s, "V1").disciplines = { for: level };
      equip(s, "M", "blade", "Righteous Blade");
    });
    drive(
      engine,
      () => offered(engine, `play:Armor of Vitality:${level}`),
      ["strike:hand", ...(weaponStrike ? ["ability:Righteous Blade:blade:strike"] : [])].reverse(),
    );
    runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith(`play:Armor of Vitality:${level}`))!]]);
    drive(engine, () => !combat(state) || combat(state)!.step === "endOfRound");
    return { state, blade: must(state, "M").attached.some((p) => p.card.id === "blade") };
  };

  it("superior: prevents the blade's damage and destroys the blade", () => {
    const { state, blade } = toPrevention("superior", true);
    expect(blade).toBe(false);
    expect(must(state, "V1").blood).toBe(4); // paid 1 blood, took nothing
  });

  it("basic: prevents, and the blade stays", () => {
    const { blade } = toPrevention("basic", true);
    expect(blade).toBe(true);
  });

  it("superior against a HAND strike: the blade is not the damage, so it stays", () => {
    const { blade } = toPrevention("superior", false);
    expect(blade).toBe(true);
  });
});

describe("Beretta 9mm (100152)", () => {
  const atRange = (copies: number) => {
    const { state, engine } = intoCombat([], (s) => {
      for (let i = 0; i < copies; i++) equip(s, "V1", `ber${i}`, "Beretta 9mm");
    });
    drive(engine, () => engine.decision()?.seat === "Alice" && combat(state)!.step === "beforeRange" && offered(engine, "pass"));
    return { state, engine };
  };

  it("alone: 1R, and no maneuver", () => {
    const { state, engine } = atRange(1);
    drive(engine, () => combat(state)!.step === "range" && engine.decision()?.seat === "Alice");
    // The negative is asked AT the maneuver step, where a pair offers one.
    expect(ids(engine).some((x) => x.endsWith(":maneuver"))).toBe(false);
    drive(engine, () => offered(engine, "ability:Beretta 9mm:ber0:strike"));
    const label = engine.decision()!.options.find((o) => o.id.startsWith("ability:Beretta 9mm:ber0:strike"))!.label;
    expect(label).toContain("1R");
  });

  it("with another: 2R, and one Beretta maneuver this round — not both", () => {
    const { state, engine } = atRange(2);
    drive(engine, () => offered(engine, "ability:Beretta 9mm:ber0:maneuver"));
    expect(offered(engine, "ability:Beretta 9mm:ber1:maneuver")).toBe(true);
    runTrace(engine, [["Alice", "ability:Beretta 9mm:ber0:maneuver"]]);
    // Bob answers (or not); whenever Alice is asked again this round, the
    // second Beretta cannot maneuver.
    drive(engine, () => engine.decision()?.seat === "Alice" || combat(state)!.step !== "range");
    expect(offered(engine, "ability:Beretta 9mm:ber1:maneuver")).toBe(false);
    drive(engine, () => offered(engine, "ability:Beretta 9mm:ber0:strike"));
    const label = engine.decision()!.options.find((o) => o.id.startsWith("ability:Beretta 9mm:ber0:strike"))!.label;
    expect(label).toContain("2R");
  });

  it("with another: the OTHER Beretta may maneuver next round — the card's own word over one-weapon-per-combat", () => {
    const { state, engine } = atRange(2);
    drive(engine, () => offered(engine, "ability:Beretta 9mm:ber0:maneuver"));
    runTrace(engine, [["Alice", "ability:Beretta 9mm:ber0:maneuver"]]);
    combat(state)!.presses.acting = 1;
    drive(
      engine,
      () => combat(state)!.round === 2 && combat(state)!.step === "range" && engine.decision()?.seat === "Alice",
      ["ability:Beretta 9mm:ber0:strike", "press:continue"],
    );
    expect(offered(engine, "ability:Beretta 9mm:ber1:maneuver")).toBe(true);
    // ber0 spent its one maneuver this combat.
    expect(offered(engine, "ability:Beretta 9mm:ber0:maneuver")).toBe(false);
  });
});
