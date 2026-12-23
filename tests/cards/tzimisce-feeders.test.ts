/**
 * Bundle E, wave E6 (docs/tzimisce-design.md §1 and §8.7): cards that feed
 * your minions.
 *
 * Pentex™ Loves You! (101383), Local 1111 (101117), Root of Vitality
 * (101652), and Jack of Both Sides (101016), with The Rumor Mill's burn
 * (101662), which its chosen vampire's controller now decides.
 *
 * Alice's V1 acts, with 7 blood of 8; Bob has W and M, and Carol has N.
 */

import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentBleed, currentIntercept, currentStealth } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, can, drive, events, give, ids, must, offered, pick, seat, stock } from "./block-combat.ts";

const PENTEX = "Pentex™ Loves You!";
const MILL = "The Rumor Mill, Tabloid Newspaper";
const LOCAL = "Local 1111";
const ROOT = "Root of Vitality";
const JACK = "Jack of Both Sides";
type Tweak = (s: GameState) => void;

/** A location in `who`'s ready region, as its own handler declares it. */
function place(s: GameState, who: string, id: string, name: string): void {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  seat(s, who).permanents.push({
    card: { id, name },
    controller: who,
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
  });
}
const bleedNow = (state: GameState): number => currentBleed(state, action(state));
const action = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay");
const asks = (engine: VtesEngine, who: string) => (): boolean => engine.decision()?.seat === who;
const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
/** Every option anybody was offered from here to the end of the action. */
function offeredUntilOver(state: GameState, engine: VtesEngine, prefer: string[] = []): string[] {
  const seen: string[] = [];
  drive(engine, () => {
    seen.push(...ids(engine));
    return over(state)();
  }, prefer);
  return seen;
}

describe("Pentex™ Loves You! (101383)", () => {
  /** `holder` has the location, and Alice's Sabbat V1 announces `act`. */
  const pentex = (holder: "Alice" | "Bob", tweak: Tweak = () => {}, act = "bleed:V1") => {
    const r = board((s) => {
      must(s, "V1").sect = "sabbat";
      place(s, holder, "px", PENTEX);
      tweak(s);
    });
    pick(r.engine, act);
    return r;
  };
  const LOCK = `ability:${PENTEX}:px:bleed`;

  it("the lock costs no blood; the burn gives +1 bleed, once", () => {
    const { state, engine } = pentex("Alice");
    drive(engine, asks(engine, "Alice"));
    expect(offered(engine, "burn:bleed")).toBe(false); // not chosen yet
    pick(engine, LOCK);
    expect(seat(state, "Alice").permanents[0]!.locked).toBe(true);
    expect(blood(state, "V1")).toBe(7);
    expect(bleedNow(state)).toBe(1);
    drive(engine, can(engine, "burn:bleed:V1"));
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, "burn:bleed:V1");
    expect(blood(state, "V1")).toBe(6);
    expect(bleedNow(state)).toBe(2);
    expect(offeredUntilOver(state, engine).some((i) => i.startsWith("burn:bleed"))).toBe(false);
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("another Methuselah may choose V1, and only V1's controller decides the burn", () => {
    const { state, engine } = pentex("Bob");
    drive(engine, can(engine, LOCK));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, LOCK);
    expect(blood(state, "V1")).toBe(7);
    const askedOf = new Set<string>();
    drive(engine, () => {
      if (offered(engine, "burn:bleed")) askedOf.add(engine.decision()!.seat);
      return over(state)();
    });
    expect([...askedOf]).toEqual(["Alice"]);
    // Alice declined: no blood, no bleed, and the lock isn't refunded.
    expect(blood(state, "V1")).toBe(7);
    expect(seat(state, "Bob").pool).toBe(9);
    expect(seat(state, "Bob").permanents[0]!.locked).toBe(true);
  });

  it("the burn can wait for the block attempt, and isn't there after resolution", () => {
    const { state, engine } = pentex("Alice");
    drive(engine, can(engine, LOCK));
    pick(engine, LOCK);
    drive(engine, () => state.frames.at(-1)?.kind === "blockAttempt" && engine.decision()?.seat === "Alice", ["block:M"]);
    expect(offered(engine, "burn:bleed:V1")).toBe(true);
    const late: string[] = [];
    drive(engine, () => {
      const f = [...state.frames].reverse().find((x) => x.kind === "action");
      if (f?.kind === "action" && f.step === "afterResolution") late.push(...ids(engine));
      return over(state)();
    });
    expect(late.some((i) => i.startsWith("burn:bleed"))).toBe(false);
  });

  it.each<[string, Tweak, string]>([
    ["a non-Sabbat vampire", (s) => void (must(s, "V1").sect = "camarilla"), "bleed:V1"],
    ["a hunt", () => {}, "hunt:V1"],
    ["an ally", (s) => void seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3, { sect: "sabbat" })), "bleed:A1"],
  ])("NEGATIVE: no lock for %s", (_what, tweak, act) => {
    const { state, engine } = pentex("Alice", tweak, act);
    const seen = [...ids(engine), ...offeredUntilOver(state, engine)];
    expect(seen.filter((i) => i.includes("Pentex") || i.startsWith("burn:bleed"))).toEqual([]);
  });

  it("NEGATIVE: no lock for a vampire that has no blood left", () => {
    // One with none at the start of the phase must hunt, so it runs out
    // during the bleed.
    const { state, engine } = pentex("Alice");
    must(state, "V1").blood = 0;
    expect(offeredUntilOver(state, engine).filter((i) => i.includes("Pentex"))).toEqual([]);
  });

  it("NEGATIVE: no burn once the vampire has no blood left", () => {
    const { state, engine } = pentex("Alice");
    drive(engine, can(engine, LOCK));
    pick(engine, LOCK);
    must(state, "V1").blood = 0;
    expect(offeredUntilOver(state, engine).some((i) => i.startsWith("burn:bleed"))).toBe(false);
  });

  it("each lock is one use, for 1 blood", () => {
    // The card is unique, so a second copy in play is only a stand-in for a
    // second lock (after an unlock, for example).
    const { state, engine } = pentex("Alice", (s) => place(s, "Alice", "py", PENTEX));
    drive(engine, can(engine, LOCK));
    pick(engine, LOCK);
    drive(engine, can(engine, `ability:${PENTEX}:py:bleed`));
    pick(engine, `ability:${PENTEX}:py:bleed`);
    drive(engine, can(engine, "burn:bleed:V1"));
    pick(engine, "burn:bleed:V1");
    drive(engine, can(engine, "burn:bleed:V1"));
    pick(engine, "burn:bleed:V1");
    expect(blood(state, "V1")).toBe(5);
    expect(bleedNow(state)).toBe(3);
  });
});

describe("The Rumor Mill (101662): the chosen vampire's controller decides", () => {
  /** Carol holds it and chooses Bob's M, which blocks V1's +1 stealth hunt. */
  const mill = (choose = true) => {
    const r = board((s) => place(s, "Carol", "rm", MILL));
    pick(r.engine, "hunt:V1");
    if (choose) {
      drive(r.engine, can(r.engine, `ability:${MILL}:rm:intercept:M`));
      pick(r.engine, `ability:${MILL}:rm:intercept:M`);
    }
    return r;
  };

  it("charges nothing unless Bob agrees", () => {
    const { state, engine } = mill();
    expect(blood(state, "M")).toBe(7);
    const askedOf = new Set<string>();
    drive(engine, () => {
      if (offered(engine, "burn:intercept")) askedOf.add(engine.decision()!.seat);
      return over(state)();
    }, ["block:M"]);
    expect([...askedOf]).toEqual(["Bob"]);
    expect(blood(state, "M")).toBe(7);
    expect(events(state, "BlockFailed").map((e) => e.blocker)).toEqual(["M"]);
    expect(events(state, "BlockSucceeded")).toEqual([]);
  });

  it("Bob burns 1 blood, once, and M's block succeeds", () => {
    const { state, engine } = mill();
    drive(engine, can(engine, "burn:intercept:M"), ["block:M"]);
    pick(engine, "burn:intercept:M");
    expect(blood(state, "M")).toBe(6);
    expect(currentIntercept(state, action(state).actionId, "M")).toBe(1);
    expect(offered(engine, "burn:intercept")).toBe(false);
    drive(engine, () => events(state, "BlockSucceeded").length > 0);
    expect(events(state, "BlockSucceeded")[0]!.blocker).toBe("M");
  });

  it("NEGATIVE: a vampire nobody chose isn't asked, nor one that isn't blocking", () => {
    const first = mill(false);
    expect(offeredUntilOver(first.state, first.engine, ["block:M"]).some((i) => i.startsWith("burn:intercept"))).toBe(false);
    const other = mill();
    expect(offeredUntilOver(other.state, other.engine, ["block:W"]).some((i) => i.startsWith("burn:intercept"))).toBe(false);
  });
});

describe("Local 1111 (101117)", () => {
  /** V1 bears it, and is Sabbat; the rest of the table is as `tweak` says. */
  const local = (tweak: Tweak = () => {}) =>
    board((s) => {
      must(s, "V1").sect = "sabbat";
      attach(s, "V1", "loc", LOCAL);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { sect: "sabbat", blood: 1, capacity: 8 }));
      Object.assign(must(s, "M"), { sect: "sabbat", blood: 2 });
      tweak(s);
    });
  const targets = (engine: VtesEngine): string[] => having(engine, `act:${LOCAL}`).map((i) => i.split(":").at(-1)!);

  it.each<[string, Tweak, boolean]>([
    ["a Sabbat vampire", (s) => void (must(s, "V1").sect = "sabbat"), true],
    ["a Camarilla vampire", (s) => void (must(s, "V1").sect = "camarilla"), false],
    ["a Sabbat vampire with 1 blood", (s) => void Object.assign(must(s, "V1"), { sect: "sabbat", blood: 1 }), false],
    ["a Sabbat vampire in torpor", (s) => void Object.assign(must(s, "V1"), { sect: "sabbat", inTorpor: true }), false],
  ])("%s can equip it: see the third column", (_who, tweak, can) => {
    const { engine } = board((s) => {
      give(s, "Alice", LOCAL);
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3, { sect: "sabbat" }));
      tweak(s);
    });
    expect(having(engine, `play:${LOCAL}`).length > 0).toBe(can);
    expect(having(engine, `play:${LOCAL}`).some((i) => i.includes(":A1"))).toBe(false);
  });

  it("offers every other ready Sabbat vampire, any Methuselah's", () => {
    const { engine } = local();
    expect(targets(engine).sort()).toEqual(["M", "V2"]);
  });

  it("NEGATIVE: not the bearer, a Camarilla vampire, a torpid one, an ally, or a full one", () => {
    const { engine } = local((s) => {
      Object.assign(must(s, "W"), { sect: "sabbat", inTorpor: true });
      must(s, "N").sect = "camarilla";
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 1, { sect: "sabbat" }));
      Object.assign(must(s, "M"), { blood: 8 });
    });
    expect(targets(engine)).toEqual(["V2"]);
  });

  it("NEGATIVE: a bearer who isn't a Sabbat vampire has no action [LSJ 20080604]", () => {
    expect(targets(local((s) => void (must(s, "V1").sect = "independent")).engine)).toEqual([]);
    const ally = local((s) => {
      must(s, "V1").attached = [];
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3, { sect: "sabbat" }));
      attach(s, "A1", "loc", LOCAL);
    });
    expect(targets(ally.engine)).toEqual([]);
  });

  it("moves 2 from the bank to your own vampire, undirected at +1 stealth", () => {
    const { state, engine } = local();
    pick(engine, having(engine, `act:${LOCAL}`).find((i) => i.endsWith(":V2"))!);
    expect(action(state).directed).toBe(false);
    expect(currentStealth(state, action(state).actionId)).toBe(1);
    drive(engine, over(state));
    expect(blood(state, "V2")).toBe(3);
    expect(blood(state, "V1")).toBe(7);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("is directed at another Methuselah whose vampire it names (p. 25)", () => {
    const { state, engine } = local();
    pick(engine, having(engine, `act:${LOCAL}`).find((i) => i.endsWith(":M"))!);
    expect(action(state).directed).toBe(true);
    drive(engine, over(state));
    expect(blood(state, "M")).toBe(4);
  });

  it("gives nothing to a vampire that went to torpor or left the Sabbat since", () => {
    for (const change of [{ inTorpor: true }, { sect: "camarilla" as const }]) {
      const { state, engine } = local();
      pick(engine, having(engine, `act:${LOCAL}`).find((i) => i.endsWith(":V2"))!);
      Object.assign(must(state, "V2"), change);
      drive(engine, over(state));
      expect(blood(state, "V2")).toBe(1);
    }
  });

  it("isn't equipment in play: V1 can't hand it over, and an equipment burner can't reach it", () => {
    const { engine } = local((s) => attach(s, "V1", "vest", "Kevlar Vest"));
    const from = having(engine, "equip");
    expect(from.some((i) => i.includes("vest"))).toBe(true);
    expect(from.some((i) => i.includes("loc"))).toBe(false);
    // Conceal: "[obf] Burn an equipment. [OBF] Burn a location."
    const { engine: bobs, state } = local((s) => {
      attach(s, "V1", "vest", "Kevlar Vest");
      give(s, "Bob", "Conceal");
      must(s, "M").disciplines = { obf: "superior" };
    });
    drive(bobs, can(bobs, "play:Conceal"), ["end"]);
    expect(having(bobs, "play:Conceal:basic").map((i) => i.includes("vest"))).toEqual([true]);
    expect(having(bobs, "play:Conceal:superior").map((i) => i.includes("loc"))).toEqual([true]);
    pick(bobs, "play:Conceal:superior");
    drive(bobs, over(state));
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["vest"]);
  });

  it("a stolen one goes on any minion of its new controller [RTR 19960112]", () => {
    const { state, engine } = local((s) => void (must(s, "W").sect = "camarilla"));
    engine.changePermanentControl("loc", "Bob");
    expect(engine.decision()!.seat).toBe("Bob");
    expect(ids(engine).sort()).toEqual([`choice:${LOCAL}:loc:rehome:M`, `choice:${LOCAL}:loc:rehome:W`]);
    pick(engine, `choice:${LOCAL}:loc:rehome:W`);
    expect(must(state, "W").attached.map((p) => p.card.id)).toEqual(["loc"]);
  });
});

describe("Root of Vitality (101652)", () => {
  const root = (level: "basic" | "superior", tweak: Tweak = () => {}) =>
    board((s) => {
      must(s, "V1").disciplines = { vic: level };
      give(s, "Alice", ROOT);
      stock(s, "Alice", 3);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { inTorpor: true, locked: true, blood: 0 }));
      Object.assign(must(s, "M"), { inTorpor: true, blood: 1 });
      tweak(s);
    });
  const plays = (engine: VtesEngine, mode: string): string[] => having(engine, `play:${ROOT}:${mode}`);

  it("[vic] rescues anyone's torpid vampire, and nobody burns blood [ANK 20181017]", () => {
    for (const [target, directed] of [["V2", false], ["M", true]] as const) {
      const { state, engine } = root("basic");
      expect(plays(engine, "basic")).toHaveLength(2);
      const before = [blood(state, "V1"), blood(state, target)];
      const locked = must(state, target).locked;
      pick(engine, plays(engine, "basic").find((i) => i.includes(`:${target}`))!);
      drive(engine, () => state.frames.some((f) => f.kind === "action"));
      expect(currentStealth(state, action(state).actionId)).toBe(1);
      expect(action(state).directed).toBe(directed);
      drive(engine, over(state));
      expect(must(state, target).inTorpor).toBe(false);
      expect([blood(state, "V1"), blood(state, target)]).toEqual(before);
      // "The rescued vampire doesn't lock or unlock" (p. 23).
      expect(must(state, target).locked).toBe(locked);
    }
  });

  it("[vic] a target that left torpor first: the action succeeds and does nothing [ANK 20210124]", () => {
    const { state, engine } = root("basic");
    pick(engine, plays(engine, "basic").find((i) => i.includes(":V2"))!);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    must(state, "V2").inTorpor = false;
    drive(engine, over(state));
    expect(events(state, "LeftTorpor")).toEqual([]);
    expect(events(state, "ActionResolved").at(-1)).toMatchObject({ success: true });
  });

  it("[vic] \"rescuing an older vampire from torpor costs +1 blood\" (Torpid Blood) is no default cost, so it's paid", () => {
    const { state, engine } = root("basic", (s) => {
      must(s, "V2").capacity = 10;
      place(s, "Carol", "tb", "Torpid Blood");
    });
    pick(engine, plays(engine, "basic").find((i) => i.includes(":V2"))!);
    drive(engine, over(state));
    expect(must(state, "V2").inTorpor).toBe(false);
    expect(blood(state, "V1")).toBe(6);
  });

  it("[vic] is an attempt to rescue: Catacombs gives +1 stealth, and Minor Boon burns", () => {
    const { state, engine } = root("basic", (s) => {
      attach(s, "V1", "cat", "Catacombs");
      attach(s, "V1", "mb", "Minor Boon", {
        controller: "Bob",
        // As the card's own bespoke handler puts it in play.
        statics: { cannotBleedController: true, burnOnRescueOfController: true },
      });
    });
    pick(engine, plays(engine, "basic").find((i) => i.includes(":M"))!);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect(currentStealth(state, action(state).actionId)).toBe(2);
    drive(engine, over(state));
    expect(blood(state, "V1")).toBe(7);
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["cat"]);
  });

  it("NEGATIVE: [vic] needs a vampire in torpor, and never names a ready one", () => {
    const { engine } = root("basic", (s) => {
      must(s, "V2").inTorpor = false;
      must(s, "M").inTorpor = false;
    });
    expect(plays(engine, "basic")).toEqual([]);
  });

  it("[VIC] adds 1 life to an ally below its starting life, whoever's", () => {
    const { state, engine } = root("superior", (s) => {
      seat(s, "Alice").minions.push(
        makeAlly("A1", "Alice", 2, { capacity: 3 }),
        makeAlly("A2", "Alice", 3),
      );
      seat(s, "Bob").minions.push(makeAlly("B1", "Bob", 1, { capacity: 2 }));
    });
    expect(plays(engine, "superior")).toEqual([
      `play:${ROOT}:superior:V1:A1:Alice-h0`,
      `play:${ROOT}:superior:V1:B1:Alice-h0`,
    ]);
    pick(engine, plays(engine, "superior").find((i) => i.includes(":B1"))!);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect(action(state).directed).toBe(true);
    expect(currentStealth(state, action(state).actionId)).toBe(1);
    drive(engine, over(state));
    expect(blood(state, "B1")).toBe(2);
  });

  it("NEGATIVE: [VIC] isn't offered at basic Vicissitude, or without it", () => {
    const hurt: Tweak = (s) => void seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 2, { capacity: 3 }));
    expect(plays(root("basic", hurt).engine, "superior")).toEqual([]);
    const none = root("basic", (s) => {
      hurt(s);
      must(s, "V1").disciplines = {};
    });
    expect(having(none.engine, `play:${ROOT}`)).toEqual([]);
  });
});

describe("Jack of Both Sides (101016)", () => {
  const jack = (hand: string[], tweak: Tweak = () => {}) =>
    board((s) => {
      give(s, "Alice", JACK, ...hand);
      stock(s, "Alice", 3);
      tweak(s);
    });
  const plays = (engine: VtesEngine): string[] => having(engine, `play:${JACK}`);
  const holds = (state: GameState): string[] => must(state, "V1").attached.map((p) => p.card.name);
  const run = (r: { state: GameState; engine: VtesEngine }, id: string, prefer: string[] = []) => {
    pick(r.engine, id);
    drive(r.engine, over(r.state), prefer);
  };

  it("offers each card once at its one price, at +2 stealth", () => {
    const r = jack(["Sniper Rifle", "Faithful Servant", "Conditioning"]);
    expect(plays(r.engine)).toHaveLength(2);
    const rifle = plays(r.engine).find((i) => i.includes("Alice-h1"))!;
    expect(rifle).toContain(":pool1");
    expect(plays(r.engine).find((i) => i.includes("Alice-h2"))).toContain(":blood2");
    pick(r.engine, rifle);
    drive(r.engine, () => r.state.frames.some((f) => f.kind === "action"));
    expect(currentStealth(r.state, action(r.state).actionId)).toBe(2);
    expect(action(r.state).directed).toBe(false);
    // Announced by name, still in hand until it resolves [LSJ 20100130].
    expect(events(r.state, "ActionAnnounced").at(-1)).toMatchObject({ playsCard: "Sniper Rifle", cardTypes: expect.arrayContaining(["equipment"]) });
    expect(seat(r.state, "Alice").hand.map((c) => c.name)).toContain("Sniper Rifle");
    drive(r.engine, over(r.state));
    expect(holds(r.state)).toEqual(["Sniper Rifle"]);
    expect(seat(r.state, "Alice").pool).toBe(9); // 2, less 1
    expect(blood(r.state, "V1")).toBe(6); // Jack's own 1
  });

  it("cuts only what the card costs, never below 0", () => {
    const r = jack(["Robert Carter"]);
    expect(plays(r.engine)).toHaveLength(1);
    expect(plays(r.engine)[0]).toContain(":blood1");
    run(r, plays(r.engine)[0]!);
    expect(blood(r.state, "V1")).toBe(6);
    expect(seat(r.state, "Alice").pool).toBe(10);
  });

  it("NEGATIVE: not for a card whose requirements V1 fails, an ally, or an empty choice", () => {
    expect(plays(jack(["Childling Muse"]).engine)).toEqual([]); // requires a Malkavian
    expect(plays(jack(["Raven Spy"]).engine)).toEqual([]); // requires Animalism
    expect(plays(jack(["Conditioning"]).engine)).toEqual([]);
    const ally = jack(["Kevlar Vest"], (s) => void seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3)));
    expect(plays(ally.engine)).toHaveLength(1);
    expect(plays(ally.engine)[0]).toContain(":V1");
  });

  it("the vampire's own level decides the version of a retainer [LSJ 20080803]", () => {
    const at = (level: "basic" | "superior") => {
      const r = jack(["Raven Spy"], (s) => void (must(s, "V1").disciplines = { ani: level }));
      run(r, plays(r.engine).at(-1)!);
      return must(r.state, "V1").attached[0]!;
    };
    // [ANI] "…but Raven Spy has 2 life."
    expect(at("basic")).toMatchObject({ card: { name: "Raven Spy" }, life: 1 });
    expect(at("superior")).toMatchObject({ card: { name: "Raven Spy" }, life: 2 });
  });

  it("if blocked, nothing is paid and the named card stays in hand", () => {
    const r = jack(["Sniper Rifle"], (s) => void (must(s, "M").attached = []));
    attach(r.state, "M", "ic", "Sport Bike");
    attach(r.state, "M", "ic2", "Sport Bike");
    pick(r.engine, plays(r.engine)[0]!);
    drive(r.engine, over(r.state), ["block:M", "strike:combatEnds"]);
    expect(events(r.state, "ActionResolved").at(-1)).toMatchObject({ success: false });
    expect(holds(r.state)).toEqual([]);
    expect(seat(r.state, "Alice").pool).toBe(10);
    expect(seat(r.state, "Alice").hand.map((c) => c.name)).toContain("Sniper Rifle");
    expect(seat(r.state, "Alice").ashHeap!.map((c) => c.name)).toEqual([JACK]);
  });

  it("NEGATIVE: not when the price left can't be paid; and an action pays for both cards (p. 9)", () => {
    // The rifle costs 2 pool, less 1, and the last pool can pay (p. 9).
    const pool = (n: number) => plays(jack(["Sniper Rifle"], (s) => void (seat(s, "Alice").pool = n)).engine);
    expect(pool(1)).toHaveLength(1);
    expect(pool(0)).toEqual([]);
    // Biothaumaturgic Experiment has no discount: its 1 pool and Dog Pack's
    // 2 are due together.
    const bio = (n: number) =>
      having(
        board((s) => {
          give(s, "Alice", "Biothaumaturgic Experiment", "Dog Pack");
          must(s, "V1").disciplines = { tha: "basic" };
          seat(s, "Alice").pool = n;
        }).engine,
        "play:Biothaumaturgic Experiment:basic",
      );
    expect(bio(3)).toHaveLength(1);
    expect(bio(2)).toEqual([]);
  });

  it("Herbert Westin may draw after it, as after any equip action, but not after an employ", () => {
    const DRAW = "choice:Herbert Westin (G4):V1:drawAfterAction:yes";
    const seen = (card: string): string[] => {
      const r = jack([card], (s) => asVampire(s, "V1", "Herbert Westin (G4)"));
      pick(r.engine, plays(r.engine)[0]!);
      return offeredUntilOver(r.state, r.engine);
    };
    expect(seen("Kevlar Vest")).toContain(DRAW);
    expect(seen("Robert Carter")).not.toContain(DRAW);
  });

  it("does nothing if the named card has left the hand", () => {
    const r = jack(["Sniper Rifle"]);
    pick(r.engine, plays(r.engine)[0]!);
    drive(r.engine, () => r.state.frames.some((f) => f.kind === "action"));
    const { hand } = seat(r.state, "Alice");
    hand.splice(hand.findIndex((c) => c.name === "Sniper Rifle"), 1);
    drive(r.engine, over(r.state));
    expect(holds(r.state)).toEqual([]);
    expect(seat(r.state, "Alice").pool).toBe(10);
  });

  it("is an equip action [TOM 19960130]: Leather Jacket unlocks V1 at the end of the turn", () => {
    const r = jack(["Leather Jacket"]);
    run(r, plays(r.engine)[0]!);
    expect(must(r.state, "V1").locked).toBe(true);
    expect(must(r.state, "V1").unlocksAtEndOfTurn).toBe(true);
    const plain = jack(["Kevlar Vest"]);
    run(plain, plays(plain.engine)[0]!);
    expect(must(plain.state, "V1").unlocksAtEndOfTurn).toBeFalsy();
  });

  it("Unlicensed Taxicab adds its +1 stealth, to Jack's and to an equip from another minion [LSJ 20060222]", () => {
    const r = jack(["Unlicensed Taxicab"]);
    pick(r.engine, plays(r.engine)[0]!);
    drive(r.engine, () => r.state.frames.some((f) => f.kind === "action"));
    expect(currentStealth(r.state, action(r.state).actionId)).toBe(3);
    const from = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      attach(s, "V2", "tc", "Unlicensed Taxicab");
      attach(s, "V2", "vest", "Kevlar Vest");
    });
    const one = having(from.engine, "equip").filter((i) => i.includes(":V1"));
    const stealthOf = (id: string): number => {
      const x = board((s) => {
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
        attach(s, "V2", "tc", "Unlicensed Taxicab");
        attach(s, "V2", "vest", "Kevlar Vest");
      });
      pick(x.engine, id);
      return currentStealth(x.state, action(x.state).actionId);
    };
    const cab = one.filter((i) => i.includes("tc"));
    const vest = one.filter((i) => !i.includes("tc"));
    expect(cab.length).toBeGreaterThan(0);
    expect(vest.length).toBeGreaterThan(0);
    for (const id of cab) expect(stealthOf(id)).toBe(2);
    for (const id of vest) expect(stealthOf(id)).toBe(1);
  });

  it("doesn't stop a normal equip later in the turn [ANK 20180817]", () => {
    const r = jack(["Kevlar Vest", "Sniper Rifle"]);
    run(r, plays(r.engine).find((i) => i.includes("Alice-h1"))!);
    must(r.state, "V1").locked = false;
    drive(r.engine, () => r.engine.decision()?.window === "turn.minion" && r.engine.decision()?.seat === "Alice");
    expect(offered(r.engine, "play:Sniper Rifle")).toBe(true);
  });
});
