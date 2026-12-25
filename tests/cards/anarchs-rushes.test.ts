/**
 * Bundle H, wave H3 — rushes and one-line crypt rules
 * (docs/anarchs-design.md §1, §8.3): Faruq (200457), Hrothulf (200608),
 * Iliana (200626), Ruth McGinley (201212), Stanislava (201312) and Eddie
 * Gaines (200400), who opens Caitiff group 3.
 *
 * In every fixture it is Alice's turn; her prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type {
  ActionFrame,
  CombatFrame,
  GameEvent,
  GameState,
  MinionState,
  PermanentInPlay,
} from "../../src/engine/index.ts";
import { VtesEngine, currentBleed } from "../../src/engine/index.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

const FARUQ = "Faruq (G2)";
const HROTHULF = "Hrothulf (G3)";
const ILIANA = "Iliana (G2)";
const RUTH = "Ruth McGinley (G3)";
const STANISLAVA = "Stanislava (G2)";
const EDDIE = "Eddie Gaines (G3)";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const seat = (state: GameState, id: string) => state.seats.find((s) => s.id === id)!;
const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const events = <T extends GameEvent["type"]>(state: GameState, type: T) =>
  state.eventLog.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const combatFrame = (state: GameState) => state.frames.find((f): f is CombatFrame => f.kind === "combat");
const actionFrame = (state: GameState) => state.frames.find((f): f is ActionFrame => f.kind === "action");

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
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

/** Attach a library card with the statics and tags its spec prints. */
function attach(state: GameState, minion: string, id: string, name: string, extra: Partial<PermanentInPlay> = {}): PermanentInPlay {
  const spec = cardSpecs.find((s) => s.name === name);
  if (!spec) throw new Error(`no spec for ${name}`);
  const bearer = must(state, minion);
  const entry: PermanentInPlay = {
    card: { id, name },
    controller: bearer.controller,
    owner: bearer.controller,
    locked: false,
    usedThisPhase: false,
    statics: { ...(spec.permanent?.statics ?? {}), ...(spec.modes[0]?.statics ?? {}) },
    tags: [...(spec.permanent?.tags ?? [])],
    ...extra,
  };
  bearer.attached.push(entry);
  return entry;
}

/** A retainer: its tag and 1 life, whatever its spec leaves to the engine. */
const employ = (state: GameState, minion: string, id: string, name: string, extra: Partial<PermanentInPlay> = {}) => {
  const e = attach(state, minion, id, name, { life: 1, ...extra });
  if (!e.tags.includes("retainer")) e.tags.push("retainer");
  return e;
};

/** Answer every question until `until` holds: the first of `prefer` that is
 *  on offer, or else a hand strike, or else pass. */
function drive(engine: VtesEngine, until: () => boolean, prefer: string[] = [], limit = 300): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const o = ids(engine);
    if (o.length === 0) throw new Error("game ended before the condition held");
    const want = prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined);
    engine.choose(want ?? o.find((x) => x === "strike:hand") ?? o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!);
  }
  throw new Error("condition never held");
}

/** The damage that each minion was dealt, in order: "W/2". */
const damage = (state: GameState): string[] =>
  events(state, "DamageInflicted").map((e) => `${e.minion}/${e.amount}`);

/** A replay of the command log over `initial` must give the same state. */
function expectReplays(initial: GameState, engine: VtesEngine): void {
  const again = new VtesEngine(structuredClone(initial), testRegistry);
  for (const c of engine.state.commandLog) again.choose(c.option);
  expect(JSON.stringify(again.state)).toBe(JSON.stringify(engine.state));
}

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("Caitiff group 3 (§0.2)", () => {
  it("is open, and admits Eddie Gaines alone", () => {
    const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;
    expect(open.filter((o) => o.clan === "Caitiff")).toEqual([{ clan: "Caitiff", groups: [3] }]);
    const caitiff = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && c.clan === "Caitiff" && c.name.includes("(G3"));
    expect(caitiff.map((c) => c.name)).toEqual([EDDIE]);
  });

  it("keeps out a Caitiff whose ability isn't built (Lisa Noble)", () => {
    expect(reg.entries[200839]).toBeUndefined();
  });

  it("imports the wave with its printed clans and titles", () => {
    const printed = [200457, 200608, 200626, 201212, 201312, 200400].map((id) => {
      const c = importCryptCard(id);
      return [c.clan, c.sect, c.title];
    });
    expect(printed).toEqual([
      ["Gangrel", "camarilla", null],
      ["Ventrue", "camarilla", null],
      ["Gangrel", "camarilla", null],
      ["Malkavian", "camarilla", "primogen"],
      ["Gangrel", "camarilla", "innerCircle"],
      ["Caitiff", "camarilla", null],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Faruq
// ---------------------------------------------------------------------------

describe("Faruq (200457) — a rush at another Methuselah's Assamite, at +1 strength", () => {
  function game(): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), FARUQ).blood = 5;
    seat(state, "Alice").minions.push(makeMinion("Own", "Alice", { clan: "Banu Haqim" }));
    Object.assign(must(state, "W"), { clan: "Banu Haqim", blood: 5 });
    must(state, "M").clan = "Gangrel";
    must(state, "N").clan = "Banu Haqim";
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("is offered against each rival's Assamite, and not another clan's vampire or your own Assamite", () => {
    const { engine } = game();
    expect(ids(engine).filter((x) => x.startsWith("act:"))).toEqual([`act:${FARUQ}:V1:W`, `act:${FARUQ}:V1:N`]);
  });

  it("strikes for 2 in the rush, and the Assamite for 1", () => {
    const { state, engine } = game();
    engine.choose(`act:${FARUQ}:V1:W`);
    drive(engine, () => events(state, "CombatEnded").length > 0);
    expect(damage(state).sort()).toEqual(["V1/1", "W/2"]);
  });

  it("NEGATIVE: strikes for 1 when the rush is blocked, even by an Assamite", () => {
    const { state, engine } = game();
    must(state, "N").blood = 5;
    engine.choose(`act:${FARUQ}:V1:W`);
    drive(engine, () => events(state, "CombatEnded").length > 0, ["block:W", "block:M"]);
    expect(combatOpponents(state)).toEqual([["V1", "W"]]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(damage(state).sort()).toEqual(["V1/1", "W/1"]);
  });

  it("NEGATIVE: strikes for 1 in a combat that isn't the rush's", () => {
    const { state, engine } = game();
    engine.choose("bleed:V1");
    drive(engine, () => events(state, "CombatEnded").length > 0, ["block:W"]);
    expect(damage(state).sort()).toEqual(["V1/1", "W/1"]);
  });
});

const combatOpponents = (state: GameState): string[][] =>
  events(state, "CombatBegan").map((e) => [e.acting, e.opposing]);

// ---------------------------------------------------------------------------
// Hrothulf
// ---------------------------------------------------------------------------

describe("Hrothulf (200608) — burn the Edge to enter combat", () => {
  function game(edge: string | null = "Alice"): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    state.edge = edge;
    asVampire(must(state, "V1"), HROTHULF).blood = 5;
    seat(state, "Alice").minions.push(makeMinion("Own", "Alice"));
    seat(state, "Carol").minions.push(makeAlly("Ally", "Carol", 2));
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const rushes = (engine: VtesEngine): string[] => ids(engine).filter((x) => x.startsWith("act:"));

  it("is offered against every ready minion of another Methuselah, allies included, and not your own", () => {
    const { state, engine } = game();
    expect(rushes(engine).sort()).toEqual(["Ally", "M", "N", "W"].map((t) => `act:${HROTHULF}:V1:${t}`));
    must(state, "W").inTorpor = true;
    expect(rushes(new VtesEngine(state, testRegistry))).not.toContain(`act:${HROTHULF}:V1:W`);
  });

  it("NEGATIVE: isn't offered without the Edge", () => {
    expect(rushes(game(null).engine)).toEqual([]);
    expect(rushes(game("Bob").engine)).toEqual([]);
  });

  it("burns the Edge as the action succeeds, and not before", () => {
    const { state, engine } = game();
    engine.choose(`act:${HROTHULF}:V1:Ally`);
    expect(state.edge).toBe("Alice");
    drive(engine, () => combatFrame(state) !== undefined);
    expect(state.edge).toBeNull();
    expect(events(state, "EdgeBurned")).toHaveLength(1);
    expect(combatOpponents(state)).toEqual([["V1", "Ally"]]);
  });

  it("keeps the Edge when the action is blocked [LSJ 20030519]", () => {
    const { state, engine } = game();
    engine.choose(`act:${HROTHULF}:V1:N`);
    drive(engine, () => events(state, "BlockSucceeded").length > 0, ["block:N"]);
    drive(engine, () => actionFrame(state) === undefined);
    expect(state.edge).toBe("Alice");
    expect(events(state, "EdgeBurned")).toEqual([]);
  });

  it("does nothing when the Edge was lost before it resolved [ANK 20220218]", () => {
    const { state, engine } = game();
    engine.choose(`act:${HROTHULF}:V1:W`);
    state.edge = "Carol";
    drive(engine, () => actionFrame(state) === undefined);
    expect(combatOpponents(state)).toEqual([]);
    expect(state.edge).toBe("Carol");
    expect(must(state, "V1").locked).toBe(true);
  });

  describe("a bot", () => {
    /** The value of the rush at W, and of passing, for a bot in Alice's seat. */
    function values(foeBlood: number, foeStrength = 1): { rush: number; pass: number } {
      const { state, engine } = game();
      Object.assign(must(state, "W"), { blood: foeBlood, strength: foeStrength });
      const bot = new HeuristicAgent({ seed: 1 });
      const dp = engine.decision()!;
      const of = (id: string): number => {
        const o = dp.options.find((x) => x.id === id);
        if (!o) throw new Error(`no ${id}: ${ids(engine).join(", ")}`);
        return bot.score(o, dp, viewFor(state, "Alice"));
      };
      return { rush: of(`act:${HROTHULF}:V1:W`), pass: of("end") };
    }

    it("burns the Edge for a fight that one strike wins", () => {
      const v = values(0);
      expect(v.rush).toBeGreaterThan(v.pass);
    });

    it("NEGATIVE: doesn't burn it for a fight that it can't win at once, or might not walk away from", () => {
      const healthy = values(4);
      expect(healthy.rush).toBeLessThan(healthy.pass);
      // A vampire on 1 blood mends his 1 damage and stays up (p. 31).
      const mends = values(1);
      expect(mends.rush).toBeLessThan(mends.pass);
      const deadly = values(0, 6);
      expect(deadly.rush).toBeLessThan(deadly.pass);
    });
  });
});

// ---------------------------------------------------------------------------
// Iliana
// ---------------------------------------------------------------------------

describe("Iliana (200626) — contracts cannot be placed on her", () => {
  function plays(name: string, iliana: string): string[] {
    const state = threeSeatGame();
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.phase = "master";
    tf.masterActionsLeft = 1;
    must(state, "V1").clan = "Banu Haqim";
    asVampire(must(state, iliana), ILIANA);
    seat(state, "Alice").hand = [{ id: "ct", name }];
    return ids(new VtesEngine(state, testRegistry)).filter((x) => x.startsWith(`play:${name}`));
  }

  it("is no target of Contract, and every other ready minion is", () => {
    expect(plays("Contract", "W").sort()).toEqual(["M", "N", "V1"].map((t) => `play:Contract:-:${t}:ct`));
  });

  it("is no target of Priority Contract, and your prey's other minion is", () => {
    expect(plays("Priority Contract", "W")).toEqual(["play:Priority Contract:-:-:V1:M:ct"]);
  });

  it("NEGATIVE: a master that isn't a contract can still be put on her (Haven Uncovered)", () => {
    expect(plays("Haven Uncovered", "W").some((x) => x.includes(":W:"))).toBe(true);
  });

  it("a contract that is already on her keeps working (§5, question 12)", () => {
    const state = threeSeatGame();
    must(state, "V1").clan = "Banu Haqim";
    asVampire(must(state, "W"), ILIANA);
    attach(state, "W", "pc", "Priority Contract", { controller: "Alice", chosen: "V1" });
    expect(ids(new VtesEngine(state, testRegistry))).toContain("act:Priority Contract:pc:rush:V1:W");
  });
});

// ---------------------------------------------------------------------------
// Ruth McGinley
// ---------------------------------------------------------------------------

describe("Ruth McGinley (201212) — first strike with a gun", () => {
  /** V1, as Ruth or not, bleeds, and W with no blood blocks. The damage
   *  dealt: when V1 strikes first, W is gone before it can strike. */
  function fight(cryptName: string | null, strike: string, arm: (s: GameState) => void): string[] {
    const state = threeSeatGame();
    must(state, "V1").blood = 5;
    if (cryptName) asVampire(must(state, "V1"), cryptName);
    arm(state);
    must(state, "W").blood = 0;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("bleed:V1");
    drive(engine, () => combatFrame(state) !== undefined, ["block:W"]);
    drive(engine, () => combatFrame(state)?.step === "chooseStrike" && engine.decision()?.seat === "Alice");
    const id = ids(engine).find((x) => x.includes(strike));
    if (!id) throw new Error(`no ${strike} strike: ${ids(engine).join(", ")}`);
    engine.choose(id);
    drive(engine, () => combatFrame(state) === undefined);
    return damage(state).sort();
  }
  const armed = (name: string) => (s: GameState) => void attach(s, "V1", "wpn", name);

  it("shoots W before it can strike, and a vampire without the ability doesn't", () => {
    expect(fight(RUTH, "wpn", armed("Saturday-Night Special"))).toEqual(["W/1"]);
    expect(fight(null, "wpn", armed("Saturday-Night Special"))).toEqual(["V1/1", "W/1"]);
  });

  it("NEGATIVE: not with her hands, though she has a gun", () => {
    expect(fight(RUTH, "strike:hand", armed("Saturday-Night Special"))).toEqual(["V1/1", "W/1"]);
  });

  it("NEGATIVE: not with a melee weapon", () => {
    expect(fight(RUTH, "wpn", armed("Meat Cleaver"))).toEqual(["V1/1", "W/2"]);
  });

  it("NEGATIVE: not with a ranged strike that isn't a gun's (Aurora Van Brande's)", () => {
    // One entry with Aurora's strike and Ruth's static, because an ability
    // is found by its card's ID.
    const both = (s: GameState) => {
      const v1 = asVampire(must(s, "V1"), "Aurora Van Brande, Paladin (G2)");
      v1.attached[0]!.statics = testRegistry[RUTH]!.cryptEntry!().statics;
    };
    expect(fight(null, "Aurora", both)).toEqual(["V1/1", "W/1"]);
  });
});

// ---------------------------------------------------------------------------
// Stanislava
// ---------------------------------------------------------------------------

describe("Stanislava (201312) — opposing retainers lose their abilities", () => {
  /** V1 bleeds and W blocks. `who` is Stanislava; both are hardy. */
  function game(who: string, edit: (s: GameState) => void) {
    const state = threeSeatGame();
    must(state, "V1").blood = 5;
    must(state, "W").blood = 5;
    asVampire(must(state, who), STANISLAVA);
    edit(state);
    const initial = structuredClone(state);
    const engine = new VtesEngine(state, testRegistry);
    return { state, initial, engine };
  }
  function fight(g: ReturnType<typeof game>, prefer: string[] = []): void {
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    drive(g.engine, () => combatFrame(g.state) === undefined, prefer);
  }
  const silenced = (s: GameState): string[] =>
    s.seats
      .flatMap((x) => [...x.permanents, ...x.minions.flatMap((m) => m.attached)])
      .filter((p) => p.silenced)
      .map((p) => p.card.id);

  it("+2 bleed", () => {
    const { state, engine } = game("V1", () => {});
    engine.choose("bleed:V1");
    expect(currentBleed(state, actionFrame(state)!)).toBe(3);
  });

  it("isn't blocked by an ally, and a vampire can block her", () => {
    const { engine } = game("V1", (s) => seat(s, "Bob").minions.push(makeAlly("Ally", "Bob", 2)));
    engine.choose("bleed:V1");
    drive(engine, () => ids(engine).some((x) => x.startsWith("block:")));
    expect(ids(engine)).toContain("block:W");
    expect(ids(engine)).not.toContain("block:Ally");
  });

  it.each([
    ["acting", "V1", "W"],
    ["blocking", "W", "V1"],
  ])("stops a retainer's round damage while she is %s, and gives it back after", (_side, her, foe) => {
    const g = game(her, (s) => void employ(s, foe, "crow", "Murder of Crows"));
    const before = structuredClone(must(g.state, foe).attached);
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(silenced(g.state)).toEqual(["crow"]);
    drive(g.engine, () => combatFrame(g.state) === undefined);
    // One strike each, and nothing from the crows.
    expect(damage(g.state).sort()).toEqual(["V1/1", "W/1"]);
    expect(must(g.state, foe).attached).toEqual(before);
    expectReplays(g.initial, g.engine);
  });

  it("CONTROL: the same retainer works against anyone else", () => {
    const g = game("N", (s) => void employ(s, "W", "crow", "Murder of Crows"));
    fight(g);
    expect(damage(g.state).sort()).toEqual(["V1/1", "V1/1", "W/1"]);
  });

  it("her own retainers work", () => {
    const g = game("V1", (s) => void employ(s, "V1", "crow", "Murder of Crows"));
    fight(g);
    expect(damage(g.state).sort()).toEqual(["V1/1", "W/1", "W/1"]);
  });

  it("a retainer's strength and optional maneuver stop too", () => {
    const g = game("V1", (s) => {
      employ(s, "W", "str", "Murder of Crows", { statics: { strength: 2 } });
      employ(s, "W", "jt", "Jackie Therman");
    });
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(combatFrame(g.state)!.maneuverCredits.opposing).toBe(0);
    drive(g.engine, () => combatFrame(g.state) === undefined);
    expect(damage(g.state).sort()).toEqual(["V1/1", "W/1"]);
  });

  it("CONTROL: the strength and maneuver work against anyone else", () => {
    const g = game("N", (s) => {
      employ(s, "W", "str", "Murder of Crows", { statics: { strength: 2 } });
      employ(s, "W", "jt", "Jackie Therman");
    });
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(combatFrame(g.state)!.maneuverCredits.opposing).toBe(1);
    drive(g.engine, () => combatFrame(g.state) === undefined);
    expect(damage(g.state).sort()).toEqual(["V1/3", "W/1"]);
  });

  it.each([
    ["V1", 0],
    ["N", 1],
  ])("a prevention that is an ability, not a static: with Stanislava as %s it is used %i times", (her, used) => {
    const g = game(her, (s) => void employ(s, "W", "rp", "Resplendent Protector"));
    fight(g, ["ability:Resplendent Protector"]);
    expect(events(g.state, "DamagePrevented")).toHaveLength(used);
  });

  it("an equipment, or a master on the opposing minion, keeps its text", () => {
    const g = game("V1", (s) => void attach(s, "W", "wpn", "Meat Cleaver"));
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(silenced(g.state)).toEqual([]);
    drive(g.engine, () => ids(g.engine).some((x) => x.includes("wpn")));
    g.engine.choose(ids(g.engine).find((x) => x.includes("wpn"))!);
    drive(g.engine, () => combatFrame(g.state) === undefined);
    expect(damage(g.state).sort()).toEqual(["V1/2", "W/1"]);
  });

  it("they come back when a strike ends the combat", () => {
    const g = game("V1", (s) => {
      employ(s, "W", "crow", "Murder of Crows");
      must(s, "V1").disciplines = { pre: "basic" };
      seat(s, "Alice").hand = [{ id: "maj", name: "Majesty" }];
    });
    const statics = structuredClone(must(g.state, "W").attached[0]!.statics);
    fight(g, ["play:Majesty"]);
    expect(events(g.state, "DamageInflicted")).toEqual([]);
    expect(silenced(g.state)).toEqual([]);
    expect(must(g.state, "W").attached[0]!.statics).toEqual(statics);
    expectReplays(g.initial, g.engine);
  });

  it("they come back when their employer goes to torpor", () => {
    const g = game("V1", (s) => {
      employ(s, "W", "crow", "Murder of Crows");
      must(s, "W").blood = 0;
    });
    fight(g);
    expect(must(g.state, "W").inTorpor).toBe(true);
    expect(silenced(g.state)).toEqual([]);
    expect(must(g.state, "W").attached[0]!.statics.combatRoundDamage).toBeDefined();
    expectReplays(g.initial, g.engine);
  });

  it("they come back when Stanislava herself goes to torpor", () => {
    const g = game("V1", (s) => {
      employ(s, "W", "crow", "Murder of Crows");
      // Not 0 blood: she would have to hunt (p. 21).
      must(s, "V1").blood = 1;
      must(s, "W").strength = 2;
    });
    fight(g);
    expect(must(g.state, "V1").inTorpor).toBe(true);
    expect(silenced(g.state)).toEqual([]);
    expect(must(g.state, "W").attached[0]!.statics.combatRoundDamage).toBeDefined();
  });

  it("they come back when she leaves play in the middle of the combat", () => {
    const g = game("V1", (s) => void employ(s, "W", "crow", "Murder of Crows"));
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(silenced(g.state)).toEqual(["crow"]);
    g.engine.burnMinion("V1");
    drive(g.engine, () => combatFrame(g.state) === undefined);
    expect(silenced(g.state)).toEqual([]);
  });

  it("a silenced retainer that is burned, or whose employer is, leaves nothing behind", () => {
    for (const burn of ["retainer", "employer"] as const) {
      const g = game("V1", (s) => void employ(s, "W", "crow", "Murder of Crows"));
      g.engine.choose("bleed:V1");
      drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
      if (burn === "retainer") g.engine.burnPermanent("crow");
      else g.engine.burnMinion("W");
      drive(g.engine, () => combatFrame(g.state) === undefined);
      expect(JSON.stringify(g.state), burn).not.toContain(`"silenced"`);
      expect(seat(g.state, "Bob").ashHeap?.map((c) => c.id), burn).toContain("crow");
    }
  });

  it("Charnas doesn't move off an employer who burns while he is silenced, and does otherwise", () => {
    for (const [her, asked] of [["V1", false], ["N", true]] as const) {
      const g = game(her, (s) => void employ(s, "W", "imp", "Charnas the Imp"));
      g.engine.choose("bleed:V1");
      drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
      g.engine.burnMinion("W");
      expect(g.state.frames.some((f) => f.kind === "choice" && f.key === "moveOffBurned"), her).toBe(asked);
    }
  });

  it("a silenced retainer keeps its life, and can still be burned by losing it", () => {
    const g = game("V1", (s) => void employ(s, "W", "crow", "Murder of Crows", { life: 1 }));
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    const crow = must(g.state, "W").attached.find((p) => p.card.id === "crow")!;
    expect(crow.life).toBe(1);
    crow.life = 0;
    drive(g.engine, () => combatFrame(g.state) === undefined);
    expect(must(g.state, "W").attached).toEqual([]);
  });

  it("NEGATIVE: a retainer on a minion outside the combat keeps its text", () => {
    const g = game("V1", (s) => void employ(s, "M", "spy", "Raven Spy"));
    g.engine.choose("bleed:V1");
    drive(g.engine, () => combatFrame(g.state) !== undefined, ["block:W"]);
    expect(silenced(g.state)).toEqual([]);
    expect(must(g.state, "M").attached[0]!.statics.intercept).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Eddie Gaines
// ---------------------------------------------------------------------------

describe("Eddie Gaines (200400) — a successful hunt costs him an unlock", () => {
  /** Alice's turn, with Eddie as V1, and decks for the turns to come. */
  function game(edit: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), EDDIE).blood = 1;
    for (const s of state.seats) {
      s.hand = [];
      s.library = Array.from({ length: 30 }, (_, i) => ({ id: `${s.id}${i}`, name: "Conditioning" }));
    }
    edit(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const turn = (state: GameState) => {
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn frame");
    return tf;
  };
  /** On to Alice's minion phase, `n` of her turns from now. */
  function nextTurns(engine: VtesEngine, n: number): void {
    const { state } = engine;
    for (let i = 0; i < n; i++) {
      const at = turn(state).turnNumber;
      drive(engine, () => turn(state).turnNumber > at && turn(state).seat === "Alice" && turn(state).phase === "minion", []);
    }
  }

  it("stays locked through his next unlock phase, and unlocks in the one after", () => {
    const { state, engine } = game();
    engine.choose("hunt:V1");
    drive(engine, () => actionFrame(state) === undefined);
    expect(must(state, "V1")).toMatchObject({ blood: 2, locked: true });
    nextTurns(engine, 1);
    expect(must(state, "V1").locked).toBe(true);
    nextTurns(engine, 1);
    expect(must(state, "V1").locked).toBe(false);
  });

  it("NEGATIVE: a blocked hunt doesn't hold him, and neither does another action", () => {
    const blocked = game((s) => {
      must(s, "V1").blood = 3;
      attach(s, "W", "spy", "Raven Spy", { statics: { intercept: 2 } });
    });
    blocked.engine.choose("hunt:V1");
    drive(blocked.engine, () => events(blocked.state, "BlockSucceeded").length > 0, ["block:W"]);
    drive(blocked.engine, () => actionFrame(blocked.state) === undefined);
    nextTurns(blocked.engine, 1);
    expect(must(blocked.state, "V1").locked).toBe(false);

    const bled = game();
    bled.engine.choose("bleed:V1");
    drive(bled.engine, () => actionFrame(bled.state) === undefined);
    nextTurns(bled.engine, 1);
    expect(must(bled.state, "V1").locked).toBe(false);
  });

  it("NEGATIVE: another vampire's hunt doesn't hold him, and his doesn't hold another vampire", () => {
    const { state, engine } = game((s) => seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 1 })));
    engine.choose("hunt:V2");
    drive(engine, () => actionFrame(state) === undefined);
    expect(must(state, "V1").skipNextUnlock).toBeFalsy();
    engine.choose("hunt:V1");
    drive(engine, () => actionFrame(state) === undefined);
    expect(must(state, "V2").skipNextUnlock).toBeFalsy();
    nextTurns(engine, 1);
    expect([must(state, "V1").locked, must(state, "V2").locked]).toEqual([true, false]);
  });

  it("another card can still unlock him (Freak Drive), and the next unlock phase still doesn't", () => {
    const { state, engine } = game((s) => {
      Object.assign(must(s, "V1"), { blood: 2, disciplines: { for: "basic" } });
      seat(s, "Alice").hand = [{ id: "fd", name: "Freak Drive" }];
    });
    engine.choose("hunt:V1");
    drive(engine, () => actionFrame(state) === undefined, ["play:Freak Drive"]);
    expect(must(state, "V1").locked).toBe(false);
    engine.choose("bleed:V1");
    drive(engine, () => actionFrame(state) === undefined);
    nextTurns(engine, 1);
    expect(must(state, "V1").locked).toBe(true);
  });
});
