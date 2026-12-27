/**
 * Bundle B, wave 128 — playing a Discipline you do not have
 * (docs/tremere-antitribu-design.md §6): Ian Forestal (200616), Infernal
 * Pact (100979), Uta Kovacs (201418), Reverend Blackwood (201182) and
 * Cryptic Mission (100477); the "plays as though" predicate every ally
 * now goes through; vampires in torpor as targets (owner ruling
 * 2026-12-02); and the Deck Builder's crypt scope.
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import {
  ALL_DISCIPLINES,
  VtesEngine,
  asThoughGrants,
  disciplinesOf,
  handSizeOf,
  playCostFor,
} from "../../src/engine/index.ts";
import { DISCIPLINE_NAMES, VIRTUE_CODES, type CatalogCard, type CatalogFile } from "../../src/cards/catalog.ts";
import catalogJson from "../../src/cards/catalog.json";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { asThoughCover, scopeMiss, scopeOf } from "../../src/ui/cardsearch.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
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

function allyInPlay(state: GameState, seat: string, id: string, name: string, life: number): MinionState {
  const stats = testRegistry[name]?.allyEntry?.(null);
  const self: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: stats?.statics ?? {},
    tags: stats?.tags ?? [],
  };
  const m = makeAlly(id, seat, life, { name, attached: [self] });
  if (stats?.disciplines) m.playsAsVampire = { ...stats.disciplines };
  state.seats.find((s) => s.id === seat)!.minions.push(m);
  return m;
}

/** A Master: Discipline card on `m` (the `disciplineMasters` shape). */
function masterDiscipline(m: MinionState, id: string, code: string): void {
  m.attached.push({
    card: { id, name: `Master ${code}` },
    locked: false,
    usedThisPhase: false,
    statics: { disciplineBoost: code, capacityBonus: 1 },
    tags: ["discipline"],
  });
}

/** Infernal Pact already in play on `m`, answered with `code`. */
function pactOn(m: MinionState, code: string): void {
  m.attached.push({
    card: { id: "ip", name: "Infernal Pact" },
    controller: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: { playsChosenDisciplineAsThough: "superior" },
    tags: [],
    chosenDiscipline: code,
  });
}

const playable = (card: string, m: MinionState) =>
  testRegistry[card]!.modesPlayableBy!(m, false);

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const pick =
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id === "strike:hand") ??
    dp.options.find((o) => o.id === "press:end") ??
    dp.options[0]!;
  runTrace(engine, [[dp.seat, pick.id]]);
  return true;
}

function take(engine: VtesEngine, seat: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === seat ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[seat, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${seat} was never offered ${prefix}`);
}

function settle(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 80; i++) {
    if (!state.frames.some((f) => f.kind === "action" || f.kind === "combat" || f.kind === "cardPlay")) return;
    if (!step(engine)) return;
  }
}

function runOut(engine: VtesEngine, state: GameState, limit = 60): void {
  const began = () => state.eventLog.some((e) => e.type === "CombatBegan");
  for (let i = 0; i < limit && !began(); i++) step(engine);
  expect(began()).toBe(true);
  for (let i = 0; i < limit && state.frames.some((f) => f.kind === "combat"); i++) step(engine);
}

function damageTo(state: GameState, minion: string): number {
  const sum = (type: string) =>
    state.eventLog
      .filter((e) => e.type === type && (e as { minion?: string }).minion === minion)
      .reduce((n, e) => n + (e as unknown as { amount: number }).amount, 0);
  return sum("DamageInflicted") - sum("DamagePrevented");
}

function bloodBurned(state: GameState, minion: string): number {
  return state.eventLog
    .filter((e) => e.type === "BloodBurned" && e.minion === minion)
    .reduce((n, e) => n + (e.type === "BloodBurned" ? e.amount : 0), 0);
}

// ---------------------------------------------------------------------------

describe("Ian Forestal (200616) — any Discipline's cards, as though basic", () => {
  function ian(): MinionState {
    const m = makeMinion("I", "Alice", { disciplines: { aus: "superior", dom: "superior", tha: "superior" } });
    return asVampire(m, "Ian Forestal (G2)");
  }

  it("plays a basic Potence card, and is refused its superior", () => {
    expect(playable("Horseshoes", ian())).toEqual(["basic"]);
    // CONTROL: the same vampire without Ian's text plays neither.
    const plain = makeMinion("P", "Alice", { disciplines: { aus: "superior" } });
    expect(playable("Horseshoes", plain)).toEqual([]);
  });

  it("does NOT have the Discipline: a 'has Potence' read sees nothing [LSJ 19980303]", () => {
    expect(disciplinesOf(ian())["pot"]).toBeUndefined();
    expect(asThoughGrants(ian())).toEqual([{ disciplines: "any", level: "basic" }]);
  });

  it("a Master: Discipline on him gives SUPERIOR, so the superior mode opens", () => {
    const m = ian();
    masterDiscipline(m, "ma", "pot");
    expect(disciplinesOf(m)["pot"]).toBe("superior");
    expect(playable("Horseshoes", m)).toEqual(["basic", "superior"]);
  });

  it("CONTROL: the same Master: Discipline on another vampire gives basic", () => {
    const m = makeMinion("P", "Alice", { disciplines: {} });
    masterDiscipline(m, "ma", "pot");
    expect(disciplinesOf(m)["pot"]).toBe("basic");
  });

  it("an [aus][pre] card missing ONE Discipline is played; missing two is refused [LSJ 20011217]", () => {
    // Ian has Auspex, lacks Presence: one requirement left, one effect.
    expect(playable("Under the Skin", ian())).toContain("basic");
    // Without Auspex he is missing both: one effect meets only one.
    const bare = asVampire(makeMinion("B", "Alice", { disciplines: {} }), "Ian Forestal (G2)");
    expect(playable("Under the Skin", bare)).toEqual([]);
  });
});

describe("Infernal Pact (100979) — one chosen Discipline, as though superior", () => {
  it("is offered only on a Tremere antitribu you control, and asks for a Discipline", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { clan: "Tremere antitribu" });
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { clan: "Tremere" }));
    Object.assign(find(state, "W"), { clan: "Tremere antitribu" });
    state.seats[0]!.hand.push({ id: "ipc", name: "Infernal Pact" });
    const tf = state.frames.find((f) => f.kind === "turn");
    // The fixture deals no master action (CLAUDE.md, "guard clause"): build it.
    if (tf?.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
    const engine = new VtesEngine(state, testRegistry);
    const plays = ids(engine).filter((o) => o.startsWith("play:Infernal Pact"));
    expect(plays.some((o) => o.includes(":V1:"))).toBe(true);
    // NEGATIVE SPACE: a Tremere of hers, and Bob's Tremere antitribu.
    expect(plays.some((o) => o.includes(":V2:"))).toBe(false);
    expect(plays.some((o) => o.includes(":W:"))).toBe(false);

    runTrace(engine, [["Alice", plays.find((o) => o.includes(":V1:"))!]]);
    // The as-played window passes first; then the card is in play and asks.
    for (let i = 0; i < 20 && !ids(engine).some((o) => o.startsWith("choice:Infernal Pact:")); i++) {
      step(engine);
    }
    const choices = ids(engine).filter((o) => o.startsWith("choice:Infernal Pact:"));
    // Every Discipline in the game, pool or not (owner ruling 2026-12-02).
    expect(choices).toHaveLength(ALL_DISCIPLINES.length);
    runTrace(engine, [["Alice", choices.find((o) => o.endsWith(":discipline:pot"))!]]);
    const v1 = find(state, "V1");
    expect(v1.attached.find((p) => p.card.name === "Infernal Pact")?.chosenDiscipline).toBe("pot");
    expect(playable("Horseshoes", v1)).toEqual(["basic", "superior"]);
    // Still not a Discipline he has.
    expect(disciplinesOf(v1)["pot"]).toBeUndefined();
  });

  it("CANNOT combine with Ian to meet a card missing two Disciplines [LSJ 20020218]", () => {
    const m = asVampire(makeMinion("B", "Alice", { disciplines: {} }), "Ian Forestal (G2)");
    pactOn(m, "pre");
    expect(playable("Under the Skin", m)).toEqual([]);
    // CONTROL: with Auspex of his own, the one missing Discipline is met.
    m.disciplines = { aus: "basic" };
    expect(playable("Under the Skin", m)).toContain("basic");
  });

  it("ALL_DISCIPLINES is the catalogue's Disciplines, every code but the virtues", () => {
    const codes = Object.keys(DISCIPLINE_NAMES).filter((c) => !VIRTUE_CODES.includes(c));
    expect([...ALL_DISCIPLINES].sort()).toEqual(codes.sort());
  });
});

describe("allies that play 'as a vampire' go through the same predicate", () => {
  it("Rafastio Ghoul still plays a basic Blood Sorcery card, and HAS no Blood Sorcery", () => {
    const state = threeSeatGame();
    const g = allyInPlay(state, "Alice", "rg", "Rafastio Ghoul", 2);
    expect(playable("Cryptic Mission", g)).toEqual(["basic"]);
    expect(disciplinesOf(g)["tha"]).toBeUndefined();
  });

  it("Talaq's [qui]-or-[tha] is ONE effect: it cannot meet two requirements", () => {
    const state = threeSeatGame();
    const t = allyInPlay(state, "Alice", "tq", "Talaq, The Immortal", 3);
    expect(asThoughGrants(t)).toEqual([{ disciplines: ["qui", "tha"], level: "basic" }]);
  });

  it("the reducer files an ally's levels under playsAsVampire, never disciplines", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    engine.emit({
      type: "AllyEnteredPlay",
      seat: "Alice",
      minion: "ra",
      cardId: "c-ra",
      name: "Rafastio Ghoul",
      life: 2,
      strength: 1,
      bleed: 1,
      recruited: true,
      disciplines: { tha: "basic" },
    } as Parameters<VtesEngine["emit"]>[0]);
    const a = find(state, "ra");
    expect(a.disciplines).toEqual({});
    expect(a.playsAsVampire).toEqual({ tha: "basic" });
  });
});

describe("Uta Kovacs (201418)", () => {
  const card = (requires: string[]) => ({
    name: "X",
    bloodCost: 1,
    poolCost: 0,
    types: ["combat" as const],
    requires,
  });

  it("a Blood Sorcery card costs her 1 less blood; a Potence card does not", () => {
    const state = threeSeatGame();
    const uta = asVampire(find(state, "V1"), "Uta Kovacs (G4)");
    expect(playCostFor(state, card(["tha"]), uta, null, null).blood).toBe(0);
    expect(playCostFor(state, card(["pot"]), uta, null, null).blood).toBe(1);
    // CONTROL: Bob's W pays full price for the Blood Sorcery card.
    expect(playCostFor(state, card(["tha"]), find(state, "W"), null, null).blood).toBe(1);
  });

  it("rushes another Methuselah's minion, never her own", () => {
    const state = threeSeatGame();
    asVampire(find(state, "V1"), "Uta Kovacs (G4)");
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    const RUSH = "act:Uta Kovacs (G4):V1:";
    const targets = ids(new VtesEngine(state, testRegistry))
      .filter((o) => o.startsWith(RUSH))
      .map((o) => o.slice(RUSH.length));
    expect(targets.sort()).toEqual(["M", "N", "W"]);
    expect(targets).not.toContain("V2");
  });
});

describe("Reverend Blackwood (201182) — +1 on damaging Blood Sorcery strikes", () => {
  function fight(name: string | null, card: string, disc: Record<string, "basic">) {
    const state = threeSeatGame();
    const v1 = find(state, "V1");
    Object.assign(v1, { strength: 1, blood: 5, capacity: 6, disciplines: disc });
    Object.assign(find(state, "M"), { strength: 1, blood: 6, capacity: 6 });
    state.seats[0]!.hand = card ? [{ id: "k", name: card }] : [];
    state.seats[1]!.hand = [];
    if (name) asVampire(v1, name);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    if (card) take(engine, "Alice", `play:${card}:basic:V1`);
    runOut(engine, state);
    return damageTo(state, "M");
  }

  it("Blood Fury: strength 1 + 1, plus Blackwood's 1", () => {
    expect(fight("Reverend Blackwood (G2)", "Blood Fury", { tha: "basic" })).toBe(3);
    // CONTROL: the same strike without him.
    expect(fight(null, "Blood Fury", { tha: "basic" })).toBe(2);
  });

  it("NEGATIVE SPACE: a Potence strike gets nothing", () => {
    expect(fight("Reverend Blackwood (G2)", "Brute Force", { pot: "basic" })).toBe(2);
  });
});

describe("Cryptic Mission (100477)", () => {
  const PLAY = "play:Cryptic Mission:";

  function table(level: "basic" | "superior") {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { disciplines: { tha: level }, blood: 3, capacity: 6 });
    Object.assign(find(state, "W"), { blood: 2 });
    Object.assign(find(state, "M"), { blood: 0 });
    // Carol's N is in torpor with blood: no "ready" printed (§6.2).
    Object.assign(find(state, "N"), { inTorpor: true, blood: 2 });
    allyInPlay(state, "Bob", "al", "Rafastio Ghoul", 1);
    find(state, "W").attached.push({
      card: { id: "rt", name: "Raven Spy" },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["animal", "retainer"],
      life: 1,
    });
    state.seats[0]!.hand = [{ id: "cm", name: "Cryptic Mission" }];
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  const targetsOf = (engine: VtesEngine, level: string): string[] =>
    ids(engine)
      .filter((o) => o.startsWith(`${PLAY}${level}:V1:`))
      .map((o) => o.split(":")[4]!);

  it("offers vampires with blood (in torpor too), allies and retainers", () => {
    const { engine } = table("basic");
    const t = targetsOf(engine, "basic");
    expect(t.sort()).toEqual(["N", "W", "al", "rt"]);
    // NEGATIVE SPACE: M has no blood to burn; the actor is never a target.
    expect(t).not.toContain("M");
    expect(t).not.toContain("V1");
  });

  it("basic burns 1 blood on a vampire in torpor", () => {
    const { state, engine } = table("basic");
    runTrace(engine, [["Alice", ids(engine).find((o) => o.startsWith(`${PLAY}basic:V1:N:`))!]]);
    settle(engine, state);
    expect(find(state, "N").blood).toBe(1);
  });

  it("burns the 1-life ally and the 1-life retainer", () => {
    const a = table("basic");
    runTrace(a.engine, [["Alice", ids(a.engine).find((o) => o.startsWith(`${PLAY}basic:V1:al:`))!]]);
    settle(a.engine, a.state);
    expect(a.state.seats[1]!.minions.some((m) => m.id === "al")).toBe(false);

    const r = table("basic");
    runTrace(r.engine, [["Alice", ids(r.engine).find((o) => o.startsWith(`${PLAY}basic:V1:rt:`))!]]);
    settle(r.engine, r.state);
    expect(find(r.state, "W").attached.some((p) => p.card.id === "rt")).toBe(false);
  });

  it("superior also gives the actor 1 blood; basic does not", () => {
    const sup = table("superior");
    runTrace(sup.engine, [["Alice", ids(sup.engine).find((o) => o.startsWith(`${PLAY}superior:V1:W:`))!]]);
    settle(sup.engine, sup.state);
    expect(bloodBurned(sup.state, "W")).toBe(1);
    expect(find(sup.state, "V1").blood).toBe(4);

    const bas = table("basic");
    runTrace(bas.engine, [["Alice", ids(bas.engine).find((o) => o.startsWith(`${PLAY}basic:V1:W:`))!]]);
    settle(bas.engine, bas.state);
    expect(find(bas.state, "V1").blood).toBe(3);
  });

  it("an ally it burns is burned by a Ⓓ action [ANK 20220507]: Young Bloods pays out", () => {
    const { state, engine } = table("basic");
    allyInPlay(state, "Bob", "yb", "Young Bloods", 1);
    const fresh = new VtesEngine(state, testRegistry);
    runTrace(fresh, [["Alice", ids(fresh).find((o) => o.startsWith(`${PLAY}basic:V1:yb:`))!]]);
    settle(fresh, state);
    expect(state.seats[1]!.minions.some((m) => m.id === "yb")).toBe(false);
    // "If a vampire controlled by another Methuselah burns the Young
    // Bloods … as an action, he or she gains 2 blood."
    expect(find(state, "V1").blood).toBe(5);
    void engine;
  });
});

describe("vampires in torpor as burnBlood targets (owner ruling 2026-12-02)", () => {
  function withAlly(name: string, id: string, life: number, wBlood: number) {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", id, name, life);
    Object.assign(find(state, "W"), { inTorpor: true, blood: wBlood });
    return new VtesEngine(state, testRegistry);
  }
  const offers = (engine: VtesEngine, prefix: string, target: string): boolean =>
    ids(engine).some((o) => o.startsWith(prefix) && o.endsWith(`blood:${target}`));

  it("Thadius Zho, Gregory Winter and Succubus can name a vampire in torpor", () => {
    expect(offers(withAlly("Thadius Zho", "tz", 2, 2), "act:Thadius Zho:tz", "W")).toBe(true);
    expect(offers(withAlly("Gregory Winter", "gw", 4, 2), "act:Gregory Winter:gw", "W")).toBe(true);
    expect(offers(withAlly("Succubus", "sc", 3, 2), "act:Succubus:sc", "W")).toBe(true);
  });

  it("Young Bloods can name a LOCKED vampire in torpor", () => {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "yb", "Young Bloods", 3);
    Object.assign(find(state, "W"), { inTorpor: true, locked: true, blood: 3, capacity: 5 });
    expect(offers(new VtesEngine(state, testRegistry), "act:Young Bloods:yb", "W")).toBe(true);
  });

  it("a STEAL names a vampire with no blood [RTR 20010711]; a plain burn does not", () => {
    expect(offers(withAlly("Gregory Winter", "gw", 4, 0), "act:Gregory Winter:gw", "W")).toBe(true);
    expect(offers(withAlly("Thadius Zho", "tz", 2, 0), "act:Thadius Zho:tz", "W")).toBe(false);
  });
});

describe("the 'ready' audit (§6.7)", () => {
  const byId = new Map(
    (catalogJson as unknown as CatalogFile).cards.map((c) => [c.id, c.text]),
  );

  it("an attached master asks for 'ready' exactly when its card prints it", () => {
    let checked = 0;
    for (const s of cardSpecs) {
      const a = s.permanent?.attach;
      if (!a) continue;
      const sentence = (byId.get(s.krcgId) ?? "").match(/put this card on[^.]*\./i)?.[0];
      if (!sentence) continue;
      checked++;
      expect({ card: s.name, readyOnly: a.readyOnly === true }).toEqual({
        card: s.name,
        // "…who was moved to the ready REGION" (New in Town) says how the
        // vampire came in, not where it is now.
        readyOnly: /\bready\b(?! region)/i.test(sentence),
      });
    }
    // Not empty for the wrong reason: both kinds are in the pool.
    expect(checked).toBeGreaterThan(40);
  });

  it("a Master: Discipline goes on a vampire in torpor; Charisma ('a ready vampire') does not", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { inTorpor: true, blood: 1 });
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    state.seats[0]!.hand.push({ id: "mp", name: "Potence" }, { id: "ch", name: "Charisma" });
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
    const opts = ids(new VtesEngine(state, testRegistry));
    expect(opts.some((o) => o.startsWith("play:Potence") && o.includes(":V1:"))).toBe(true);
    expect(opts.some((o) => o.startsWith("play:Charisma") && o.includes(":V1:"))).toBe(false);
    // CONTROL: Charisma still goes on the ready V2.
    expect(opts.some((o) => o.startsWith("play:Charisma") && o.includes(":V2:"))).toBe(true);
  });

  it("Mind Numb stuns, Distraction locks and Precognizant Mobility unlocks a vampire in torpor", () => {
    const run = (card: string, level: "basic" | "superior", disc: string, locked: boolean) => {
      const state = threeSeatGame();
      Object.assign(find(state, "V1"), { disciplines: { [disc]: level }, blood: 3 });
      Object.assign(find(state, "W"), { inTorpor: true, locked });
      state.seats[0]!.hand = [{ id: "k", name: card }];
      return ids(new VtesEngine(state, testRegistry)).some(
        (o) => o.startsWith(`play:${card}:${level}:V1:W:`),
      );
    };
    expect(run("Mind Numb", "basic", "pre", false)).toBe(true);
    expect(run("Distraction", "superior", "cel", false)).toBe(true);
    expect(run("Precognizant Mobility", "superior", "aus", true)).toBe(true);
  });

  it("Khin Aye's hand size works in torpor; Carmelita's ('while ready') does not", () => {
    const sizeWith = (crypt: string, torpid: boolean): number => {
      const state = threeSeatGame();
      const v1 = asVampire(find(state, "V1"), crypt);
      if (torpid) Object.assign(v1, { inTorpor: true });
      // Khin Aye's condition: her predator (Carol) controls more ready
      // minions than Alice does.
      state.seats[2]!.minions.push(makeMinion("N2", "Carol"), makeMinion("N3", "Carol"));
      return handSizeOf(state, "Alice");
    };
    const base = (() => handSizeOf(threeSeatGame(), "Alice"))();
    expect(sizeWith("Khin Aye (G6)", false)).toBe(base + 1);
    expect(sizeWith("Khin Aye (G6)", true)).toBe(base + 1);
    expect(sizeWith("Carmelita Neillson (G7)", false)).toBe(base + 1);
    expect(sizeWith("Carmelita Neillson (G7)", true)).toBe(base);
  });

});

describe("Deck Builder: as-though scope (§6.6)", () => {
  const card = (over: Partial<CatalogCard>): CatalogCard =>
    ({
      kind: "library",
      name: "x",
      clans: [],
      disciplines: [],
      requiresClans: [],
      requiresSects: [],
      sect: null,
      ...over,
    }) as CatalogCard;
  const potCard = card({ name: "Horseshoes", disciplines: ["pot"] });
  const tremA = card({ kind: "crypt", name: "Tremere A", clans: ["Tremere antitribu"], disciplines: ["tha"] });
  const ianC = card({ kind: "crypt", name: "Ian Forestal (G2)", disciplines: ["aus"], asThough: { level: "basic" } });
  const pact = card({ name: "Infernal Pact", asThough: { level: "superior", onClan: "Tremere antitribu" } });

  it("a Potence card is off-scope for a plain Blood Sorcery crypt", () => {
    expect(scopeMiss(potCard, scopeOf([tremA]))).toBe("discipline");
  });

  it("Ian in the crypt, or Infernal Pact with a Tremere antitribu, puts it in scope", () => {
    expect(scopeMiss(potCard, scopeOf([ianC]))).toBeNull();
    expect(scopeMiss(potCard, scopeOf([tremA], [pact]))).toBeNull();
    expect(asThoughCover([tremA], [pact])).toEqual({ level: "superior", who: "Infernal Pact" });
  });

  it("NEGATIVE SPACE: Infernal Pact with no Tremere antitribu to go on changes nothing", () => {
    const other = card({ kind: "crypt", name: "Other", clans: ["Tremere"], disciplines: ["tha"] });
    expect(scopeMiss(potCard, scopeOf([other], [pact]))).toBe("discipline");
    expect(asThoughCover([other], [pact])).toBeNull();
  });
});
