/**
 * Bundle K, wave K4: blood and the unlock phase (docs/laibon-design.md §2,
 * §8): Palace Hunting Ground (101344), Jungle Hunting Ground (101030), Ugadja
 * (201402), Uchenna (201401), Kamiri wa Itherero (200749), Reliquary: Biague
 * (101597), and Reliquary: Akunanse Remains (101596).
 *
 * In every fixture it is Alice's turn; her prey is Bob, and her predator is
 * Carol. V1 (Alice) and M (Bob) have capacity 8 and 7 blood.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { capacityOf, currentBleed, currentStealth, disciplinesOf, VtesEngine } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";

const PALACE = "Palace Hunting Ground";
const JUNGLE = "Jungle Hunting Ground";
const UGADJA = "Ugadja (G4)";
const UCHENNA = "Uchenna (G4)";
const KAMIRI = "Kamiri wa Itherero (G4)";
const BIAGUE = "Reliquary: Biague";
const REMAINS = "Reliquary: Akunanse Remains";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const set = (id: string, over: Partial<MinionState>): Tweak => (s) => void Object.assign(must(s, id), over);
const add = (...minions: MinionState[]): Tweak => (s) => {
  for (const m of minions) seat(s, m.controller).minions.push(m);
};
const laibon = (clan: string, over: Partial<MinionState> = {}): Partial<MinionState> => ({ clan, sect: "laibon", ...over });

/** Alice's turn, from the start of `phase`. */
const phase = (name: "unlock" | "master", ...tweaks: Tweak[]) =>
  board((s) => {
    Object.assign(
      s.frames[0]!,
      name === "unlock"
        ? { phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }
        : { phase: "master", masterActionsLeft: 1 },
    );
    all(...tweaks)(s);
  });

/** `card` in play in front of Alice. */
const location = (name: string, over: Partial<PermanentInPlay> = {}): Tweak => (s) => {
  const h = testRegistry[name]!;
  seat(s, "Alice").permanents.push({
    card: { id: name, name },
    locked: false,
    usedThisPhase: false,
    statics: { ...h.permanentStatics },
    tags: [...(h.permanentTags ?? [])],
    ...over,
  });
};
const onTable = (state: GameState, name: string): PermanentInPlay =>
  seat(state, "Alice").permanents.find((p) => p.card.name === name)!;

/** Everything Alice is offered from here to her minion phase, passing. */
const toMinionPhase = (engine: VtesEngine): string[] => {
  const out: string[] = [];
  drive(engine, () => {
    const dp = engine.decision()!;
    if (dp.seat !== "Alice") return false;
    if (dp.window === "turn.minion") return true;
    out.push(...ids(engine));
    return false;
  });
  return out;
};
const starting = (options: string[], prefix: string): string[] => options.filter((x) => x.startsWith(prefix));
const settled = (state: GameState) => (): boolean => state.frames.every((f) => f.kind === "turn");
const botPicks = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat)) as string;
};

// ---------------------------------------------------------------------------

describe(PALACE, () => {
  const USE = `ability:${PALACE}:${PALACE}:`;
  const guruhi = set("V1", laibon("Guruhi", { blood: 3 }));

  it("gives 1 blood to a ready Guruhi, once a turn", () => {
    const { state, engine } = phase("unlock", location(PALACE), guruhi, add(
      makeMinion("G", "Alice", laibon("Guruhi", { capacity: 5, blood: 1 }))));
    drive(engine, can(engine, USE));
    pick(engine, `${USE}V1`);
    expect(blood(state, "V1")).toBe(4);
    expect(must(state, "V1").usedHuntingGroundThisTurn).toBe(true);
    expect(starting(toMinionPhase(engine), USE)).toEqual([]);
  });

  it("isn't for a Guruhi with no blood, another clan, one in torpor, or a full one", () => {
    const { engine } = phase("unlock", location(PALACE), guruhi, add(
      makeMinion("Empty", "Alice", laibon("Guruhi", { capacity: 5, blood: 0 })),
      makeMinion("Osebo", "Alice", laibon("Osebo", { capacity: 5, blood: 2 })),
      makeMinion("Torpid", "Alice", laibon("Guruhi", { capacity: 5, blood: 2, inTorpor: true })),
      makeMinion("Full", "Alice", laibon("Guruhi", { capacity: 5, blood: 5 })),
    ));
    drive(engine, can(engine, USE));
    expect(starting(ids(engine), USE)).toEqual([`${USE}V1`]);
  });

  it("isn't for a vampire who has fed from another hunting ground this turn", () => {
    const { engine } = phase("unlock", location(PALACE), location(JUNGLE, { counters: 1 }), guruhi);
    drive(engine, can(engine, USE));
    pick(engine, `ability:${JUNGLE}:${JUNGLE}:store:1:V1`);
    expect(starting(toMinionPhase(engine), USE)).toEqual([]);
  });

  it("costs 1 pool, and the clan on it restricts nobody", () => {
    const { state, engine } = phase("master", (s) => give(s, "Alice", PALACE));
    drive(engine, can(engine, `play:${PALACE}`));
    pick(engine, `play:${PALACE}`);
    drive(engine, settled(state));
    expect(onTable(state, PALACE)).toBeDefined();
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("a bot uses it", () => {
    const { state, engine } = phase("unlock", location(PALACE), guruhi);
    stock(state, "Alice", 5); // or a bot withdraws from the game
    drive(engine, can(engine, USE));
    expect(botPicks(state, engine)).toBe(`${USE}V1`);
  });
});

// ---------------------------------------------------------------------------

describe(JUNGLE, () => {
  const USE = `ability:${JUNGLE}:${JUNGLE}:store:`;
  const ADD = `${USE}0`;
  const MOVE = `${USE}1:`;
  const osebo = set("V1", laibon("Osebo", { blood: 2 }));

  it("locks to add 1 blood to itself, and then does nothing more this turn", () => {
    const { state, engine } = phase("unlock", location(JUNGLE, { counters: 2 }), osebo);
    drive(engine, can(engine, ADD));
    pick(engine, ADD);
    expect(onTable(state, JUNGLE)).toMatchObject({ counters: 3, locked: true });
    // Only the move uses the vampire's hunting ground (§5, question 18).
    expect(must(state, "V1").usedHuntingGroundThisTurn).toBeFalsy();
    expect(starting(toMinionPhase(engine), USE)).toEqual([]);
  });

  it("can't add a fourth blood", () => {
    const { engine } = phase("unlock", location(JUNGLE, { counters: 3 }), osebo);
    drive(engine, can(engine, USE));
    expect(starting(ids(engine), USE)).toEqual([`${MOVE}V1`]);
  });

  it("locks to move all its blood to a Laibon of any clan", () => {
    const { state, engine } = phase("unlock", location(JUNGLE, { counters: 3 }), osebo);
    drive(engine, can(engine, MOVE));
    pick(engine, `${MOVE}V1`);
    expect(blood(state, "V1")).toBe(5);
    expect(onTable(state, JUNGLE)).toMatchObject({ counters: 0, locked: true });
    expect(must(state, "V1").usedHuntingGroundThisTurn).toBe(true);
  });

  it("the blood that a vampire has no room for goes to the bank", () => {
    const { state, engine } = phase("unlock", location(JUNGLE, { counters: 3 }), set("V1", laibon("Osebo", { blood: 7 })));
    drive(engine, can(engine, MOVE));
    pick(engine, `${MOVE}V1`);
    expect(blood(state, "V1")).toBe(8);
    expect(onTable(state, JUNGLE).counters).toBe(0);
  });

  it("isn't moved to a vampire of another sect, one in torpor, or one that has fed, nor from an empty card", () => {
    const others = add(
      makeMinion("Cam", "Alice", { clan: "Osebo", sect: "camarilla", capacity: 5, blood: 1 }),
      makeMinion("Torpid", "Alice", laibon("Osebo", { capacity: 5, blood: 1, inTorpor: true })),
      makeMinion("Fed", "Alice", laibon("Osebo", { capacity: 5, blood: 1 })),
    );
    // A vampire who feeds from Palace first can't take the Jungle's blood.
    const { engine } = phase("unlock", location(JUNGLE, { counters: 1 }), location(PALACE), osebo, others,
      (s) => void (must(s, "Fed").clan = "Guruhi"));
    drive(engine, can(engine, USE));
    expect(starting(ids(engine), MOVE)).toEqual([`${MOVE}V1`, `${MOVE}Fed`]);
    pick(engine, `ability:${PALACE}:${PALACE}:Fed`);
    drive(engine, can(engine, USE));
    expect(starting(ids(engine), MOVE)).toEqual([`${MOVE}V1`]);
    const empty = phase("unlock", location(JUNGLE), osebo);
    drive(empty.engine, can(empty.engine, USE));
    expect(starting(ids(empty.engine), USE)).toEqual([ADD]);
  });

  it("costs 1 pool", () => {
    const { state, engine } = phase("master", (s) => give(s, "Alice", JUNGLE));
    drive(engine, can(engine, `play:${JUNGLE}`));
    pick(engine, `play:${JUNGLE}`);
    drive(engine, settled(state));
    expect(onTable(state, JUNGLE)).toBeDefined();
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("a bot saves it up, and moves a full load or feeds a vampire who'd have to hunt", () => {
    const choice = (counters: number, v1: number): string => {
      const { state, engine } = phase("unlock", location(JUNGLE, { counters }), set("V1", laibon("Osebo", { blood: v1 })),
        (s) => stock(s, "Alice", 5));
      drive(engine, can(engine, USE));
      return botPicks(state, engine);
    };
    expect(choice(1, 4)).toBe(ADD);
    expect(choice(1, 0)).toBe(`${MOVE}V1`);
    expect(choice(3, 4)).toBe(`${MOVE}V1`);
  });
});

// ---------------------------------------------------------------------------

it.each([PALACE, JUNGLE])("%s is unique: a second one contests it (p. 17)", (name) => {
  const { state, engine } = phase("master", location(name), (s) => {
    seat(s, "Bob").permanents.push(...seat(s, "Alice").permanents.splice(0));
    give(s, "Alice", name);
  });
  drive(engine, can(engine, `play:${name}`));
  pick(engine, `play:${name}`);
  drive(engine, settled(state));
  expect(state.seats.map((s) => (s.contested ?? []).map((c) => c.card.name))).toEqual([[name], [name], []]);
  expect(onTable(state, name)).toBeUndefined();
});

// ---------------------------------------------------------------------------

describe(UGADJA, () => {
  const ACT = `act:${UGADJA}:V1:granted:V1:unc:`;
  const ASK = `choice:${UGADJA}:V1:fillUpTo:`;
  const waiting = (id: string, over: Partial<MinionState>, counters = 0): Tweak => (s) =>
    void seat(s, "Alice").uncontrolled.push({ card: makeMinion(id, "Alice", { blood: 0, ...over }), counters });
  const ugadja = all((s) => asVampire(s, "V1", UGADJA), set("V1", laibon("Guruhi", { capacity: 10, blood: 7 })));
  const counters = (s: GameState, id: string): number =>
    seat(s, "Alice").uncontrolled.find((u) => u.card.id === id)!.counters;
  const announced = (...tweaks: Tweak[]) => {
    const r = board(all(ugadja, waiting("Kid", laibon("Osebo", { capacity: 6 })), ...tweaks));
    pick(r.engine, `${ACT}Kid`);
    return r;
  };

  it("moves up to 2 of his blood to a younger Laibon, at +1 stealth", () => {
    const { state, engine } = announced();
    const af = state.frames.find((f) => f.kind === "action")!;
    expect(af.kind === "action" && currentStealth(state, af.actionId)).toBe(1);
    drive(engine, can(engine, ASK));
    expect(ids(engine)).toEqual([`${ASK}0`, `${ASK}1`, `${ASK}2`]);
    // Paid by nobody until the answer.
    expect(blood(state, "V1")).toBe(7);
    pick(engine, `${ASK}2`);
    drive(engine, settled(state));
    expect(blood(state, "V1")).toBe(5);
    expect(counters(state, "Kid")).toBe(2);
    expect(seat(state, "Alice").pool).toBe(10);
  });

  it("may move 1 or none", () => {
    for (const n of [0, 1]) {
      const { state, engine } = announced();
      drive(engine, can(engine, ASK));
      pick(engine, `${ASK}${n}`);
      expect([blood(state, "V1"), counters(state, "Kid")]).toEqual([7 - n, n]);
    }
  });

  it("moves no more than he has, or than the vampire has room for", () => {
    const poor = announced(set("V1", { blood: 1 }));
    drive(poor.engine, can(poor.engine, ASK));
    expect(ids(poor.engine)).toEqual([`${ASK}0`, `${ASK}1`]);
    const full = announced((s) => void (seat(s, "Alice").uncontrolled[0]!.counters = 5));
    drive(full.engine, can(full.engine, ASK));
    expect(ids(full.engine)).toEqual([`${ASK}0`, `${ASK}1`]);
  });

  it("names only a younger Laibon with room, in his controller's own uncontrolled region", () => {
    const { engine } = board(all(
      ugadja,
      waiting("Kid", laibon("Osebo", { capacity: 6 })),
      waiting("Same", laibon("Osebo", { capacity: 10 })),
      waiting("Cam", { sect: "camarilla", capacity: 4 }),
      waiting("Full", laibon("Osebo", { capacity: 4 }), 4),
      (s) => void seat(s, "Bob").uncontrolled.push({ card: makeMinion("Theirs", "Bob", laibon("Osebo", { capacity: 4 })), counters: 0 }),
    ));
    expect(starting(ids(engine), `act:${UGADJA}`)).toEqual([`${ACT}Kid`]);
    // With no blood, he must hunt (p. 21) and has none to move.
    const dry = board(all(ugadja, set("V1", { blood: 0 }), waiting("Kid", laibon("Osebo", { capacity: 6 }))));
    expect(offered(dry.engine, `act:${UGADJA}`)).toBe(false);
  });

  it("moves nothing, and asks nothing, if the vampire isn't a younger Laibon with room there any more", () => {
    const kid = (s: GameState) => seat(s, "Alice").uncontrolled[0]!;
    const changes: Record<string, Tweak> = {
      "isn't younger": (s) => void (kid(s).card.capacity = 10),
      "isn't a Laibon": (s) => void (kid(s).card.sect = "independent"),
      "has no room": (s) => void (kid(s).counters = 6),
      "has left the region": (s) => void (seat(s, "Alice").uncontrolled = []),
    };
    for (const [why, change] of Object.entries(changes)) {
      const { state, engine } = announced();
      change(state);
      drive(engine, () => {
        expect(offered(engine, ASK), why).toBe(false);
        return settled(state)();
      });
      expect(blood(state, "V1"), why).toBe(7);
      expect(events(state, "UncontrolledBloodAdded"), why).toEqual([]);
    }
  });

  it("isn't directed, so his predator may block, and a blocked action moves nothing", () => {
    // N blocks: Bob's minions are locked, so only Carol's can.
    const { state, engine } = announced(set("M", { locked: true }), set("W", { locked: true }),
      (s) => void attach(s, "N", "lent", "Double Deuce", { statics: { intercept: 1 } }));
    drive(engine, () => combat(state) !== undefined, ["block:N"]);
    drive(engine, settled(state));
    expect(events(state, "UncontrolledBloodAdded")).toEqual([]);
    expect(counters(state, "Kid")).toBe(0);
  });

  it("a bot does it with blood to spare, and keeps 3", () => {
    const { state, engine } = announced(set("V1", { blood: 5 }));
    drive(engine, can(engine, ASK));
    expect(botPicks(state, engine)).toBe(`${ASK}2`);
    const score = (n: number): number => {
      const b = board(all(ugadja, set("V1", { blood: n }), waiting("Kid", laibon("Osebo", { capacity: 6 }))));
      const dp = b.engine.decision()!;
      return new HeuristicAgent().score(dp.options.find((o) => o.id === `${ACT}Kid`)!, dp, viewFor(b.state, "Alice"));
    };
    expect(score(5)).toBeGreaterThan(0);
    expect(score(4)).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe(UCHENNA, () => {
  const USE = `ability:${UCHENNA}:V1:burnfromhand:`;
  const HAND = ["Conditioning", "Majesty", "Blur"];
  const uchenna = all((s) => asVampire(s, "V1", UCHENNA), set("V1", laibon("Akunanse", { capacity: 7, blood: 4 })),
    (s) => { give(s, "Alice", ...HAND); stock(s, "Alice", 10); });

  it("burns 1 blood to burn a card from hand, once a master phase, and draws up to the hand size", () => {
    const { state, engine } = phase("master", uchenna);
    drive(engine, can(engine, USE));
    expect(starting(ids(engine), USE)).toEqual(["Alice-h0", "Alice-h1", "Alice-h2"].map((c) => USE + c));
    pick(engine, `${USE}Alice-h1`);
    expect(blood(state, "V1")).toBe(3);
    expect(seat(state, "Alice").ashHeap?.map((c) => c.name)).toEqual(["Majesty"]);
    // Two cards left, so five draws to 7, not one for the burned card.
    expect(seat(state, "Alice").hand).toHaveLength(7);
    expect(seat(state, "Alice").library).toHaveLength(5);
    expect(starting(toMinionPhase(engine), USE)).toEqual([]);
  });

  it("doesn't use the master phase action", () => {
    const { state, engine } = phase("master", uchenna);
    drive(engine, can(engine, USE));
    pick(engine, USE);
    const turn = state.frames[0]!;
    expect(turn.kind === "turn" && turn.masterActionsLeft).toBe(1);
  });

  it("works from torpor, but not with no blood, an empty hand, or in another phase", () => {
    const from = (...tweaks: Tweak[]): string[] => starting(toMinionPhase(phase("master", uchenna, ...tweaks).engine), USE);
    expect(from(set("V1", { inTorpor: true }))).not.toEqual([]);
    expect(from(set("V1", { blood: 0 }))).toEqual([]);
    expect(from((s) => void (seat(s, "Alice").hand = []))).toEqual([]);
    expect(offered(board(uchenna).engine, USE)).toBe(false);
  });

  it("a bot burns a card that none of its minions can play, and only with blood to spare", () => {
    const dead = (v1: number): string => {
      const { state, engine } = phase("master", uchenna, set("V1", { blood: v1, disciplines: { cel: "superior", pre: "superior" } }));
      drive(engine, can(engine, USE));
      return botPicks(state, engine);
    };
    expect(dead(4)).toBe(`${USE}Alice-h0`); // Conditioning needs Dominate
    expect(dead(2)).not.toContain(USE);
  });
});

// ---------------------------------------------------------------------------

describe(KAMIRI, () => {
  const kamiri = all((s) => asVampire(s, "V1", KAMIRI), set("V1", laibon("Akunanse", { capacity: 9 })));
  const ally: Tweak = (s) => add(makeAlly("Al", "Bob", 3))(s);
  /** Kamiri bleeds, and `blocker` blocks. */
  const blockedBy = (blocker: string, ...tweaks: Tweak[]) => {
    const r = board(all(kamiri, ...tweaks));
    pick(r.engine, "bleed:V1");
    drive(r.engine, can(r.engine, `block:${blocker}`));
    pick(r.engine, `block:${blocker}`);
    return r;
  };

  it("a younger vampire burns 1 blood to attempt to block", () => {
    const { state } = blockedBy("M");
    expect(blood(state, "M")).toBe(6);
  });

  it("a younger vampire with no blood can't attempt it", () => {
    const { engine } = board(all(kamiri, set("M", { blood: 0 })));
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "block:W"));
    expect(offered(engine, "block:M")).toBe(false);
  });

  it("a vampire of the same capacity, or an older one, blocks free", () => {
    for (const capacity of [9, 11]) {
      const { state } = blockedBy("M", set("M", { capacity }));
      expect(blood(state, "M")).toBe(7);
    }
  });

  it("an ally blocks free, and is burned at the end of the action, not of the combat", () => {
    // Freak Drive opens the window after resolution, which is before the end.
    const { state, engine } = blockedBy("Al", ally, set("V1", { disciplines: { for: "superior" } }),
      (s) => give(s, "Alice", "Freak Drive"));
    expect(blood(state, "Al")).toBe(3);
    drive(engine, can(engine, "play:Freak Drive:superior"));
    expect(events(state, "CombatEnded")).toHaveLength(1);
    expect(events(state, "MinionBurned")).toEqual([]);
    drive(engine, settled(state));
    expect(events(state, "MinionBurned").map((e) => e.minion)).toEqual(["Al"]);
  });

  it("burns the ally even if the ally sends Kamiri to torpor", () => {
    const { state, engine } = blockedBy("Al", add(makeAlly("Al", "Bob", 3, { strength: 9 })));
    drive(engine, settled(state));
    expect(must(state, "V1").inTorpor).toBe(true);
    expect(events(state, "MinionBurned").map((e) => e.minion)).toEqual(["Al"]);
  });

  it("burns nobody if no combat occurs", () => {
    const { state, engine } = blockedBy("Al", ally,
      (s) => void attach(s, "V1", "ge", "Ghoul Escort", { controller: "Alice", owner: "Alice", life: 4 }));
    drive(engine, can(engine, "ability:Ghoul Escort:ge:escort"));
    pick(engine, "ability:Ghoul Escort:ge:escort");
    drive(engine, settled(state));
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(events(state, "MinionBurned")).toEqual([]);
  });

  it("burns no vampire that blocks, and no ally that a vampire without the ability fights", () => {
    const vampire = blockedBy("M");
    drive(vampire.engine, settled(vampire.state));
    expect(events(vampire.state, "MinionBurned")).toEqual([]);
    const plain = board(all(ally));
    pick(plain.engine, "bleed:V1");
    drive(plain.engine, () => combat(plain.state) !== undefined, ["block:Al"]);
    drive(plain.engine, settled(plain.state));
    expect(events(plain.state, "MinionBurned")).toEqual([]);
  });

  it("burns no ally that Kamiri enters combat with: it hasn't blocked", () => {
    const { state, engine } = board(all(kamiri, ally, (s) => give(s, "Alice", "Bum's Rush")));
    pick(engine, "play:Bum's Rush:basic:V1:Al");
    drive(engine, settled(state));
    expect(events(state, "CombatBegan")).toHaveLength(1);
    expect(events(state, "BlockSucceeded")).toEqual([]);
    expect(events(state, "MinionBurned")).toEqual([]);
  });

  it("burns nobody when Kamiri is the one who blocks", () => {
    // Bob's turn of the table: the ally acts, and Kamiri blocks it.
    const { state, engine } = board(all(kamiri, add(makeAlly("Al", "Carol", 3))));
    drive(engine, can(engine, "bleed:Al"), ["end"]);
    pick(engine, "bleed:Al");
    drive(engine, () => combat(state) !== undefined, ["block:V1"]);
    drive(engine, settled(state));
    expect(events(state, "MinionBurned")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe(BIAGUE, () => {
  const LOOK = `ability:${BIAGUE}:bi:look:`;
  const ASK = `choice:${BIAGUE}:bi:libraryThenHand:`;
  const biague: Tweak = (s) => void attach(s, "V1", "bi", BIAGUE, { controller: "Alice", owner: "Alice" });
  const top = (who: string, name: string): Tweak => (s) =>
    void (seat(s, who).library = [{ id: `${who}-top`, name }, { id: `${who}-next`, name: "Blur" }]);
  const bobs = all(top("Bob", "Blood Doll"), (s) => give(s, "Bob", "Majesty", "Deflection"));
  const looked = (...tweaks: Tweak[]) => {
    const r = phase("unlock", set("V1", laibon("Guruhi")), biague, bobs, ...tweaks);
    drive(r.engine, can(r.engine, LOOK));
    pick(r.engine, `${LOOK}Bob`);
    return r;
  };

  it("looks at any Methuselah's library, the controller's own too, once a turn", () => {
    const { engine } = phase("unlock", set("V1", laibon("Guruhi")), biague, bobs, top("Alice", "Blur"), top("Carol", "Blur"));
    drive(engine, can(engine, LOOK));
    expect(starting(ids(engine), LOOK)).toEqual(["Alice", "Bob", "Carol"].map((x) => LOOK + x));
    pick(engine, `${LOOK}Carol`);
    pick(engine, `${ASK}done`);
    expect(starting(toMinionPhase(engine), LOOK)).toEqual([]);
  });

  it("shows a card that requires no Discipline to everybody, and 1 blood buys the hand", () => {
    const { state, engine } = looked();
    expect(events(state, "LibraryTopRevealed")).toMatchObject([{ seat: "Bob", name: "Blood Doll" }]);
    expect(ids(engine)).toEqual([`${ASK}hand`, `${ASK}done`]);
    pick(engine, `${ASK}hand`);
    expect(blood(state, "V1")).toBe(6);
    const hand = (viewer: string): string[] => redactFor(state, viewer).seats.find((s) => s.id === "Bob")!.hand.map((c) => c.name);
    expect(hand("Alice")).toEqual(["Majesty", "Deflection"]);
    expect(hand("Carol")).not.toContain("Majesty");
    // The card stays on top.
    expect(seat(state, "Bob").library.map((c) => c.id)).toEqual(["Bob-top", "Bob-next"]);
  });

  it("the blood is optional", () => {
    const { state, engine } = looked();
    pick(engine, `${ASK}done`);
    expect(blood(state, "V1")).toBe(7);
    expect(events(state, "CardsRevealed").map((e) => e.cards)).toEqual([["Bob-top"]]);
  });

  it("a card that requires a Discipline is seen by the controller alone, and the hand can't be bought", () => {
    const { state, engine } = looked(top("Bob", "Govern the Unaligned"));
    expect(ids(engine)).toEqual([`${ASK}done`]);
    // The question names it, to Alice only.
    expect(engine.decision()!.options[0]).toMatchObject({ card: "Govern the Unaligned" });
    expect(events(state, "LibraryTopRevealed")).toEqual([]);
    const book = new AliasBook();
    const clean = (): void => {
      expect(JSON.stringify([state.frames, state.eventLog, state.commandLog])).not.toContain("Govern");
      for (const v of ["Carol", ""]) {
        expect(JSON.stringify(viewFor(state, v)), v).not.toContain("Govern");
        const sent = JSON.stringify(book.state(redactFor(state, v), v === "" ? null : v));
        expect(sent, v).not.toMatch(/Govern|Bob-top/);
      }
    };
    clean();
    pick(engine, `${ASK}done`);
    clean();
    // Bob knows what is in his own deck, but isn't told that this was on top.
    const bob = book.state(redactFor(state, "Bob"), "Bob");
    expect(JSON.stringify([bob.frames, bob.eventLog, bob.commandLog])).not.toMatch(/Govern|Bob-top/);
  });

  it("a card with a line for each of several Disciplines requires one", () => {
    // Make the Misere's lines all carry a variant [LSJ 20011204-3].
    const { state } = looked(top("Bob", "Make the Misere"));
    expect(events(state, "LibraryTopRevealed")).toEqual([]);
  });

  it("offers no blood for the controller's own hand, an empty hand, or from an empty bearer", () => {
    const own = phase("unlock", set("V1", laibon("Guruhi")), biague, top("Alice", "Blood Doll"), (s) => give(s, "Alice", "Blur"));
    drive(own.engine, can(own.engine, LOOK));
    pick(own.engine, `${LOOK}Alice`);
    expect(ids(own.engine)).toEqual([`${ASK}done`]);
    expect(ids(looked((s) => void (seat(s, "Bob").hand = [])).engine)).toEqual([`${ASK}done`]);
    expect(ids(looked(set("V1", { blood: 0 })).engine)).toEqual([`${ASK}done`]);
  });

  it("needs a bearer who is a ready Laibon", () => {
    const options = (over: Partial<MinionState>): string[] =>
      starting(toMinionPhase(phase("unlock", set("V1", over), biague, bobs).engine), LOOK);
    expect(options(laibon("Guruhi"))).not.toEqual([]);
    expect(options({ sect: "camarilla" })).toEqual([]);
    expect(options(laibon("Guruhi", { inTorpor: true }))).toEqual([]);
  });

  it("can be equipped by anybody, free", () => {
    const { state, engine } = board(all(set("V1", { sect: "camarilla" }), (s) => give(s, "Alice", BIAGUE)));
    pick(engine, `play:${BIAGUE}`);
    drive(engine, settled(state));
    expect(must(state, "V1").attached.map((p) => p.card.name)).toContain(BIAGUE);
    expect(seat(state, "Alice").pool).toBe(10);
  });

  it("a bot looks at its prey's library, and keeps the blood", () => {
    const { state, engine } = phase("unlock", set("V1", laibon("Guruhi")), biague, bobs, top("Carol", "Blur"), top("Alice", "Blur"));
    drive(engine, can(engine, LOOK));
    expect(botPicks(state, engine)).toBe(`${LOOK}Bob`);
    pick(engine, `${LOOK}Bob`);
    expect(botPicks(state, engine)).toBe(`${ASK}done`);
  });
});

// ---------------------------------------------------------------------------

describe(REMAINS, () => {
  const ASK = `choice:${REMAINS}:re:unlockDiscipline:`;
  const remains = (minion = "V1", over: Partial<PermanentInPlay> = {}): Tweak => (s) =>
    void attach(s, minion, "re", REMAINS, { controller: "Alice", owner: "Alice", ...over });
  const akunanse = set("V1", laibon("Akunanse", { disciplines: { ani: "basic", for: "superior" } }));

  it("gives +1 bleed and +1 capacity as soon as it's equipped, and no Discipline yet", () => {
    const { state, engine } = board(all(akunanse, (s) => give(s, "Alice", REMAINS)));
    pick(engine, `play:${REMAINS}`);
    drive(engine, settled(state));
    expect(seat(state, "Alice").pool).toBe(9);
    expect(capacityOf(must(state, "V1"))).toBe(9);
    expect(disciplinesOf(must(state, "V1"))).toEqual({ ani: "basic", for: "superior" });
    const bleeder = board(all(akunanse, remains()));
    pick(bleeder.engine, "bleed:V1");
    const af = bleeder.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && currentBleed(bleeder.state, af)).toBe(2);
  });

  it("requires an Akunanse to equip it from the hand", () => {
    const { engine } = board(all(set("V1", laibon("Guruhi")), (s) => give(s, "Alice", REMAINS)));
    expect(offered(engine, `play:${REMAINS}`)).toBe(false);
  });

  it("asks for a Discipline in each of the controller's unlock phases, with no way to decline", () => {
    const { state, engine } = phase("unlock", akunanse, remains("V1", { chosenDiscipline: "ani" }));
    drive(engine, can(engine, ASK));
    expect(ids(engine)).toEqual(["abo", "ani", "for"].map((d) => ASK + d));
    // The last choice has run out.
    expect(disciplinesOf(must(state, "V1"))["ani"]).toBe("basic");
    pick(engine, `${ASK}abo`);
    expect(disciplinesOf(must(state, "V1"))).toEqual({ abo: "basic", ani: "basic", for: "superior" });
    // It lasts through the other Methuselahs' turns, and nobody else asks.
    drive(engine, () => {
      expect(offered(engine, ASK) && engine.decision()!.seat !== "Alice").toBe(false);
      return at(engine, "Carol", "turn.minion")();
    }, ["end"]);
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBe("basic");
    drive(engine, can(engine, ASK), ["end"]);
    expect(engine.decision()!.seat).toBe("Alice");
  });

  it("asks its controller, in that Methuselah's unlock phase alone, whoever's minion has it", () => {
    /** Who is asked, and in whose turn, over a whole round from Alice's. */
    const asked = (bearer: string, controller: string): string[] => {
      const { state, engine } = phase("unlock",
        set(bearer, laibon("Akunanse", { disciplines: {} })), remains(bearer, { controller, owner: controller }));
      const out: string[] = [];
      const turn = () => state.frames.find((f) => f.kind === "turn")!;
      drive(engine, () => {
        const t = turn();
        if (t.kind !== "turn") throw new Error("no turn");
        if (t.seat === "Alice" && t.turnNumber > 1 && t.phase === "minion") return true;
        if (offered(engine, ASK)) out.push(`${engine.decision()!.seat} in ${t.seat}'s ${t.phase}`);
        return false;
      }, ["end", "pass"]);
      return out;
    };
    expect(asked("M", "Bob")).toEqual(["Bob in Bob's unlock"]);
    expect(asked("M", "Carol")).toEqual(["Carol in Carol's unlock"]);
    // Alice's turn comes round again.
    expect(asked("V1", "Alice")).toEqual(["Alice in Alice's unlock", "Alice in Alice's unlock"]);
  });

  it("raises a basic Discipline to superior", () => {
    const { state, engine } = phase("unlock", akunanse, remains());
    drive(engine, can(engine, ASK));
    pick(engine, `${ASK}ani`);
    expect(disciplinesOf(must(state, "V1"))["ani"]).toBe("superior");
  });

  it("gives a bearer of another clan nothing, and the choice waits for the next Akunanse", () => {
    const { state, engine } = phase("unlock", set("V1", laibon("Guruhi")), remains(), add(
      makeMinion("Ak", "Alice", laibon("Akunanse", { capacity: 5, blood: 3, disciplines: {} }))));
    drive(engine, can(engine, ASK));
    pick(engine, `${ASK}for`);
    const v1 = must(state, "V1");
    expect(capacityOf(v1)).toBe(8);
    expect(disciplinesOf(v1)).toEqual({});
    drive(engine, at(engine, "Alice", "turn.minion"));
    // The rulebook's equip action moves it [ANK 20180719-3].
    pick(engine, "equip:Ak:V1:re");
    drive(engine, settled(state));
    const ak = must(state, "Ak");
    expect(capacityOf(ak)).toBe(6);
    expect(disciplinesOf(ak)).toEqual({ for: "basic" });
  });

  it("another clan can take it, and bleeds for no more", () => {
    const { state, engine } = board(all(akunanse, remains(), add(makeMinion("Gu", "Alice", laibon("Guruhi")))));
    pick(engine, "equip:Gu:V1:re");
    drive(engine, settled(state));
    expect(must(state, "Gu").attached.map((p) => p.card.id)).toContain("re");
    expect(capacityOf(must(state, "V1"))).toBe(8);
    const other = board(all(set("V1", laibon("Guruhi")), remains()));
    pick(other.engine, "bleed:V1");
    const af = other.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && currentBleed(other.state, af)).toBe(1);
  });

  it("gives no Discipline while its bearer can't use equipment, and the capacity stays [RTR 20010710]", () => {
    const { state, engine } = board(all(akunanse, remains("V1", { chosenDiscipline: "abo" }),
      set("M", { disciplines: { ani: "basic" } }), (s) => give(s, "Bob", "Terror Frenzy")));
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBe("basic");
    drive(engine, can(engine, "play:Terror Frenzy:basic:M"));
    pick(engine, "play:Terror Frenzy:basic:M");
    drive(engine, () => combat(state)?.restrict.acting.equipment === true);
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBeUndefined();
    expect(capacityOf(must(state, "V1"))).toBe(9);
    drive(engine, settled(state));
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBe("basic");
  });

  it("is unique: a second one contests it (p. 17)", () => {
    const { state, engine } = board(all(akunanse, (s) => give(s, "Alice", REMAINS),
      (s) => void attach(s, "M", "bobs", REMAINS, { controller: "Bob", owner: "Bob" })));
    pick(engine, `play:${REMAINS}`);
    drive(engine, settled(state));
    expect(state.seats.map((s) => (s.contested ?? []).map((c) => c.card.name))).toEqual([[REMAINS], [REMAINS], []]);
    expect(must(state, "V1").attached.some((p) => p.card.name === REMAINS)).toBe(false);
  });

  it("a bot raises the Discipline that its hand can use", () => {
    const { state, engine } = phase("unlock", akunanse, remains(),
      (s) => give(s, "Alice", "Freak Drive", "Freak Drive", "Raven Spy"));
    drive(engine, can(engine, ASK));
    // Fortitude is superior already, so Animalism gains more.
    expect(botPicks(state, engine)).toBe(`${ASK}ani`);
  });
});
