/**
 * Bundle G, wave G4: intercept, and cards with two Disciplines
 * (docs/lasombra-design.md §1, §8.4).
 *
 * Aura Absorption (100111), Folderol (100755), Fae Contortion (100689), Eyes
 * of the Night (100685), Darksight (100498), and Lucita (G2) (200874).
 *
 * It's Alice's turn. V1 acts, and Bob's M reacts and blocks. A hunt has 1
 * stealth, so M needs 1 intercept to block it.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { currentBleed, currentIntercept, currentStealth, findMinion } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, ids, intoCombat, must, offered,
  pending, pick, seat, stock,
} from "./block-combat.ts";

const AURA = "Aura Absorption";
const FOL = "Folderol";
const FAE = "Fae Contortion";
const EYES = "Eyes of the Night";
const DARK = "Darksight";
const LUCITA = "Lucita (G2)";
type Disc = MinionState["disciplines"];
type Tweak = (s: GameState) => void;

const action = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "combat");
const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
/** The lines of `card` on offer, as `level` or `level:variant`. */
const lines = (engine: VtesEngine, card: string): string[] =>
  having(engine, `play:${card}:`).map((i) => i.split(":").slice(2, -1).filter((p) => !/^(V1|M|W|N)$/.test(p)).join(":"));
const heap = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.name);

/** V1 announces `act` and `blocker` attempts to block it; `who` is asked. */
function attempted(tweak: Tweak, o: { act?: string; who?: string; blocker?: string } = {}) {
  const { state, engine } = board((s) => {
    stock(s, "Alice", 6, "Vessel");
    stock(s, "Bob", 6, "Vessel");
    tweak(s);
  });
  pick(engine, o.act ?? "hunt:V1");
  drive(engine, () => state.frames.at(-1)?.kind === "blockAttempt" && engine.decision()?.seat === (o.who ?? "Bob"), [
    `block:${o.blocker ?? "M"}`,
  ]);
  return { state, engine };
}
/** M has `disc` and Bob holds `cards`; M is attempting to block a hunt. */
const reacting = (disc: Disc, cards: string[], tweak: Tweak = () => {}) =>
  attempted((s) => {
    must(s, "M").disciplines = disc;
    give(s, "Bob", ...cards);
    tweak(s);
  });
/** Play the option starting `id`, and let it resolve. */
function play(state: GameState, engine: VtesEngine, id: string): void {
  pick(engine, id);
  drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
}
const interceptOf = (state: GameState, minion = "M"): number =>
  currentIntercept(state, action(state).actionId, minion);

// ---------------------------------------------------------------------------
// Aura Absorption
// ---------------------------------------------------------------------------

describe("Aura Absorption (100111)", () => {
  it("[aus]: +1 intercept for 1 blood, which no discount touches", () => {
    const { state, engine } = reacting({ aus: "basic" }, [AURA]);
    expect(lines(engine, AURA)).toEqual(["basic:aus"]);
    play(state, engine, `play:${AURA}:basic`);
    expect(blood(state, "M")).toBe(6);
    expect(interceptOf(state)).toBe(1);
  });

  it("[aus] isn't offered with no blood to burn, and [myt] still is [ANK 20210226]", () => {
    const none = (disc: Disc) => lines(reacting(disc, [AURA], (s) => void (must(s, "M").blood = 0)).engine, AURA);
    expect(none({ aus: "superior" })).toEqual([]);
    expect(none({ aus: "superior", myt: "basic" })).toEqual(["basic:myt"]);
  });

  it("[myt]: +1 intercept for nothing", () => {
    const { state, engine } = reacting({ myt: "basic" }, [AURA]);
    expect(lines(engine, AURA)).toEqual(["basic:myt"]);
    play(state, engine, `play:${AURA}:basic`);
    expect(blood(state, "M")).toBe(7);
    expect(interceptOf(state)).toBe(1);
  });

  it("NEGATIVE: the stealth line is never offered to a reacting vampire", () => {
    const { engine } = reacting({ aus: "superior", myt: "superior" }, [AURA]);
    expect(lines(engine, AURA)).toEqual(["basic:aus", "basic:myt"]);
  });

  it("[MYT]: +1 stealth, and NEGATIVE: the intercept lines are never offered to the acting vampire", () => {
    const { state, engine } = attempted(
      (s) => {
        must(s, "V1").disciplines = { aus: "superior", myt: "superior" };
        give(s, "Alice", AURA);
      },
      { act: "bleed:V1", who: "Alice" },
    );
    expect(lines(engine, AURA)).toEqual(["superior"]);
    play(state, engine, `play:${AURA}:superior`);
    expect(currentStealth(state, action(state).actionId)).toBe(1);
    // With [myt] only, the acting vampire has nothing to play.
    const basic = attempted(
      (s) => {
        must(s, "V1").disciplines = { aus: "superior", myt: "basic" };
        give(s, "Alice", AURA);
      },
      { act: "bleed:V1", who: "Alice" },
    );
    expect(lines(basic.engine, AURA)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Folderol
// ---------------------------------------------------------------------------

describe("Folderol (100755)", () => {
  /** V1 bleeds its prey Bob, or `at` someone else, and `who` is asked. */
  function bled(who: string, minion: string, disc: Disc, o: { target?: string; blood?: number } = {}) {
    const r = board((s) => {
      Object.assign(must(s, minion), { disciplines: disc, blood: o.blood ?? 3 });
      give(s, who, FOL);
      for (const x of ["Alice", "Bob", "Carol"]) stock(s, x, 4, "Vessel");
    });
    pick(r.engine, "bleed:V1");
    if (o.target) action(r.state).target = o.target;
    drive(r.engine, () => r.engine.decision()?.seat === who && r.engine.decision()?.window !== "action.announce");
    return r;
  }

  it("[aus] burns 1 blood, [myt] nothing, and each takes 1 from the bleed", () => {
    for (const [disc, line, left] of [
      [{ aus: "basic" }, "basic:aus", 2],
      [{ myt: "basic" }, "basic:myt", 3],
    ] as const) {
      const { state, engine } = bled("Bob", "M", disc);
      expect(lines(engine, FOL)).toEqual([line]);
      expect(currentBleed(state, action(state))).toBe(1);
      play(state, engine, `play:${FOL}:basic`);
      expect(currentBleed(state, action(state))).toBe(0);
      expect(blood(state, "M")).toBe(left);
      drive(engine, over(state));
      expect(seat(state, "Bob").pool).toBe(10);
    }
  });

  it("[aus] isn't offered with no blood to burn", () => {
    expect(lines(bled("Bob", "M", { aus: "superior" }, { blood: 0 }).engine, FOL)).toEqual([]);
  });

  it("[MYT] reduces a bleed against any Methuselah; the basic lines only one against you", () => {
    const all: Disc = { aus: "superior", myt: "superior" };
    // Carol isn't the target.
    const carol = bled("Carol", "N", all);
    expect(lines(carol.engine, FOL)).toEqual(["superior"]);
    play(carol.state, carol.engine, `play:${FOL}:superior`);
    expect(currentBleed(carol.state, action(carol.state))).toBe(0);
    // With [myt] and [aus] at basic, nothing.
    expect(lines(bled("Carol", "N", { aus: "basic", myt: "basic" }).engine, FOL)).toEqual([]);
    // Bob is, so he has all three.
    expect(lines(bled("Bob", "M", all).engine, FOL).sort()).toEqual(["basic:aus", "basic:myt", "superior"]);
  });

  it("NEGATIVE: never for the acting Methuselah, and never outside a bleed", () => {
    const run = (act: string, tweak: Tweak): string[] => {
      const { state, engine } = board((s) => {
        for (const id of ["V1", "M"]) must(s, id).disciplines = { aus: "superior", myt: "superior" };
        // A minion of Alice's that isn't acting.
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { myt: "superior" } }));
        for (const x of ["Alice", "Bob", "Carol"]) stock(s, x, 4, "Vessel");
        tweak(s);
      });
      pick(engine, act);
      const seen = new Set<string>();
      drive(engine, () => {
        for (const i of ids(engine)) if (i.includes(FOL)) seen.add(`${engine.decision()!.seat} ${i}`);
        return over(state)();
      });
      return [...seen];
    };
    expect(run("bleed:V1", (s) => give(s, "Alice", FOL))).toEqual([]);
    expect(run("hunt:V1", (s) => give(s, "Bob", FOL))).toEqual([]);
    // The control: Bob is offered it during that same bleed.
    expect(run("bleed:V1", (s) => give(s, "Bob", FOL)).length).toBeGreaterThan(0);
  });

  it("can take a bleed that's already 0 below it, and a later increase counts from there (p. 46)", () => {
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { disciplines: { dom: "superior" }, bleedAmount: 0 });
      must(s, "M").disciplines = { myt: "basic" };
      give(s, "Bob", FOL);
      give(s, "Alice", "Conditioning");
      for (const x of ["Alice", "Bob"]) stock(s, x, 4, "Vessel");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, `play:${FOL}:basic`));
    expect(currentBleed(state, action(state))).toBe(0);
    play(state, engine, `play:${FOL}:basic`);
    expect(currentBleed(state, action(state))).toBe(-1);
    drive(engine, can(engine, "play:Conditioning:superior"));
    play(state, engine, "play:Conditioning:superior");
    expect(currentBleed(state, action(state))).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Fae Contortion
// ---------------------------------------------------------------------------

describe("Fae Contortion (100689)", () => {
  const IG = "Immortal Grapple";
  /** Bob's M plays `card` in the combat with V1, who has `disc`. Alice's
   *  answer is open. No grapple card in the pool prints a cost, so M carries
   *  one that makes its cards cost 1 blood more. */
  function grappled(disc: Disc, card = IG) {
    const r = intoCombat((s) => {
      must(s, "V1").disciplines = disc;
      must(s, "M").disciplines = { pot: "superior" };
      must(s, "M").attached.push({
        card: { id: "dear", name: "Vessel" },
        locked: false,
        usedThisPhase: false,
        statics: { playCostMod: { amount: 1, pays: "blood", minions: "bearer" } },
        tags: [],
      });
      give(s, "Alice", FAE);
      give(s, "Bob", card, card, "Mighty Grapple");
      stock(s, "Alice", 4, "Vessel");
      stock(s, "Bob", 4, "Vessel");
    });
    drive(r.engine, can(r.engine, `play:${card}:`));
    pick(r.engine, `play:${card}:`);
    expect(pending(r.state)?.card.name).toBe(card);
    drive(r.engine, () => r.engine.decision()?.seat === "Alice");
    return r;
  }

  it("[myt] cancels Immortal Grapple as it's played: no cost, no effect, and M may choose again", () => {
    const { state, engine } = grappled({ myt: "basic" });
    // The maneuver lines wait for the determine range step.
    expect(lines(engine, FAE)).toEqual(["basic:cancel"]);
    pick(engine, `play:${FAE}:basic`);
    drive(engine, () => pending(state) === undefined);
    expect(events(state, "CardResolved").map((e) => e.name)).not.toContain(IG);
    expect(heap(state, "Bob")).toContain(IG);
    expect(blood(state, "M")).toBe(7);
    expect(combat(state)!.handStrikesOnly ?? false).toBe(false);
    // M goes on to any strike, Mighty Grapple's included. The second Immortal
    // Grapple stays in hand: the canceled one was still played, and a vampire
    // plays only one each round [ANK 20190104].
    const seen: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob") seen.push(...ids(engine));
      return engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike";
    });
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, "play:Mighty Grapple:superior")).toBe(true);
    expect(seen.filter((i) => i.includes(IG))).toEqual([]);

    // The control: uncanceled, the grapple is paid for and holds.
    const held = grappled({ dom: "basic" });
    expect(having(held.engine, FAE)).toEqual([]);
    drive(held.engine, () => pending(held.state) === undefined);
    expect(blood(held.state, "M")).toBe(6);
    expect(combat(held.state)!.handStrikesOnly).toBe(true);
  });

  it("NEGATIVE: not against a card that isn't a grapple, and not with only [obt]", () => {
    expect(lines(grappled({ myt: "superior" }, "Torn Signpost").engine, FAE)).toEqual([]);
    expect(lines(grappled({ obt: "superior" }).engine, FAE)).toEqual([]);
  });

  it("NEGATIVE: not against your own grapple, which wasn't played against you (p. 12)", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { myt: "superior", pot: "superior" };
      give(s, "Alice", FAE, IG);
    });
    drive(engine, can(engine, `play:${IG}:`));
    pick(engine, `play:${IG}:`);
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...having(engine, FAE));
      return pending(state) === undefined;
    });
    expect(seen).toEqual([]);
  });

  it("[obt] and [myt] each maneuver", () => {
    const at = (disc: Disc) => {
      const r = intoCombat((s) => {
        must(s, "V1").disciplines = disc;
        give(s, "Alice", FAE);
      });
      drive(r.engine, () => combat(r.state)!.step === "range" && r.engine.decision()?.seat === "Alice");
      return r;
    };
    expect(lines(at({ obt: "basic" }).engine, FAE)).toEqual(["basic:obt"]);
    expect(lines(at({ myt: "basic", obt: "superior" }).engine, FAE).sort()).toEqual(["basic:myt", "basic:obt"]);
    expect(lines(at({ dom: "superior" }).engine, FAE)).toEqual([]);
    const { state, engine } = at({ obt: "basic" });
    play(state, engine, `play:${FAE}:basic`);
    expect(combat(state)!.range).toBe("long");
  });

  it("[MYT] is +1 stealth for the acting vampire, and [obt] alone has none", () => {
    const stealthLines = (disc: Disc) =>
      attempted(
        (s) => {
          must(s, "V1").disciplines = disc;
          give(s, "Alice", FAE);
        },
        { act: "bleed:V1", who: "Alice" },
      );
    const { state, engine } = stealthLines({ myt: "superior", obt: "superior" });
    expect(lines(engine, FAE)).toEqual(["superior"]);
    play(state, engine, `play:${FAE}:superior`);
    expect(currentStealth(state, action(state).actionId)).toBe(1);
    expect(lines(stealthLines({ myt: "basic", obt: "superior" }).engine, FAE)).toEqual([]);
  });

  it("Disengage's cancel, the same primitive, resolves too", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "M").disciplines = { pot: "superior" };
      give(s, "Alice", "Disengage");
      give(s, "Bob", IG);
    });
    drive(engine, can(engine, `play:${IG}:`));
    pick(engine, `play:${IG}:`);
    drive(engine, can(engine, "play:Disengage:basic"));
    expect(having(engine, "Disengage")).toHaveLength(1);
    pick(engine, "play:Disengage:basic");
    drive(engine, () => pending(state) === undefined);
    expect(blood(state, "V1")).toBe(6);
    expect(combat(state)!.handStrikesOnly ?? false).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Eyes of the Night
// ---------------------------------------------------------------------------

describe("Eyes of the Night (100685)", () => {
  const CREDITS = ["maneuver:credit", "press:continue", "press:end"];
  /** M blocks with `level` played, and the fight has begun. */
  function fight(level: "basic" | "superior") {
    const r = reacting({ obt: "superior" }, [EYES]);
    expect(lines(r.engine, EYES)).toEqual(["basic", "superior"]);
    play(r.state, r.engine, `play:${EYES}:${level}`);
    expect(interceptOf(r.state)).toBe(1);
    drive(r.engine, () => combat(r.state) !== undefined);
    return r;
  }
  /** Every credit each seat is offered in the rest of the combat, taking
   *  `prefer` on the way. */
  function credits(state: GameState, engine: VtesEngine, prefer: string[] = []): string[] {
    const seen: string[] = [];
    drive(engine, () => {
      const dp = engine.decision();
      if (combat(state)) for (const i of ids(engine)) if (CREDITS.includes(i)) seen.push(`${dp!.seat} ${i}`);
      return combatOver(state)();
    }, prefer);
    return seen;
  }

  it("basic gives the intercept and no credit", () => {
    const { state, engine } = fight("basic");
    expect(credits(state, engine)).toEqual([]);
  });

  it("superior gives the blocker one credit: a maneuver, and then no press", () => {
    const { state, engine } = fight("superior");
    expect(credits(state, engine, ["maneuver:credit"])).toEqual(["Bob maneuver:credit"]);
    expect(events(state, "RangeSet").at(-1)?.range).toBe("long");
  });

  it("superior: or a press, and then no maneuver in the round it starts", () => {
    const { state, engine } = fight("superior");
    const seen = credits(state, engine, ["press:continue"]);
    // Refused in round 1, the maneuver is spent by the press.
    expect(seen).toEqual(["Bob maneuver:credit", "Bob press:continue"]);
  });

  it("NEGATIVE: nothing for a vampire that doesn't block", () => {
    const { state, engine } = reacting({ obt: "superior" }, [EYES], (s) => {
      must(s, "V1").disciplines = { obt: "superior" };
      give(s, "Alice", "Shroud of Night");
    });
    play(state, engine, `play:${EYES}:superior`);
    drive(engine, over(state), ["play:Shroud of Night:superior"]);
    expect(events(state, "BlockSucceeded")).toEqual([]);
    expect(events(state, "CombatBegan")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Darksight
// ---------------------------------------------------------------------------

describe("Darksight (100498)", () => {
  /** M plays `level` while blocking V1's hunt. */
  function played(level: "basic" | "superior", tweak: Tweak = () => {}) {
    const r = reacting({ obt: "superior" }, [DARK], tweak);
    expect(lines(r.engine, DARK)).toEqual(["basic", "superior"]);
    play(r.state, r.engine, `play:${DARK}:${level}`);
    expect(blood(r.state, "M")).toBe(6);
    expect(interceptOf(r.state)).toBe(1);
    // It goes to the ash heap when played [ANK 20220805].
    expect(heap(r.state, "Bob")).toEqual([DARK]);
    return r;
  }
  const on = (state: GameState, minion: string) => must(state, minion).attached.filter((p) => p.card.name === DARK);
  /** V1 already carries M's Darksight. */
  const marked: Tweak = (s) => {
    attach(s, "V1", "dk", DARK, {
      controller: "Bob",
      owner: "Bob",
      statics: { stealthWhenBleeding: { amount: -1, vampire: "M", seat: "Bob" } },
    });
  };

  it("basic is +1 intercept alone; superior goes on the acting minion when it blocks", () => {
    const basic = played("basic");
    drive(basic.engine, over(basic.state));
    expect(on(basic.state, "V1")).toEqual([]);
    expect(heap(basic.state, "Bob")).toContain(DARK);

    const sup = played("superior");
    drive(sup.engine, () => combat(sup.state) !== undefined);
    expect(on(sup.state, "V1")).toMatchObject([
      { statics: { stealthWhenBleeding: { amount: -1, vampire: "M", seat: "Bob" } } },
    ]);
    expect(heap(sup.state, "Bob")).not.toContain(DARK);
  });

  it("NEGATIVE: isn't attached if the block fails, or if it has left the ash heap [ANK 20220805]", () => {
    const failed = played("superior", (s) => {
      must(s, "V1").disciplines = { obt: "superior" };
      give(s, "Alice", "Shroud of Night");
    });
    drive(failed.engine, over(failed.state), ["play:Shroud of Night:superior"]);
    expect(events(failed.state, "BlockSucceeded")).toEqual([]);
    expect(on(failed.state, "V1")).toEqual([]);

    const gone = played("superior");
    seat(gone.state, "Bob").ashHeap = [];
    drive(gone.engine, () => combat(gone.state) !== undefined);
    expect(on(gone.state, "V1")).toEqual([]);
  });

  it("-1 stealth on a bleed against that vampire's controller, and on nothing else", () => {
    const stealthOf = (act: string, tweak: Tweak = marked, target?: string): number => {
      const { state, engine } = board(tweak);
      pick(engine, act);
      if (target) action(state).target = target;
      return currentStealth(state, action(state).actionId);
    };
    expect(stealthOf("bleed:V1")).toBe(-1);
    expect(stealthOf("bleed:V1", () => {})).toBe(0);
    // Another target, and another kind of action.
    expect(stealthOf("bleed:V1", marked, "Carol")).toBe(0);
    expect(stealthOf("hunt:V1")).toBe(1);
    // It goes by who controls the vampire that played it.
    const moved: Tweak = (s) => {
      marked(s);
      const m = must(s, "M");
      seat(s, "Bob").minions = seat(s, "Bob").minions.filter((x) => x !== m);
      seat(s, "Carol").minions.push(Object.assign(m, { controller: "Carol" }));
    };
    expect(stealthOf("bleed:V1", moved)).toBe(0);
    expect(stealthOf("bleed:V1", moved, "Carol")).toBe(-1);
  });

  it("follows a bleed whose target changes", () => {
    const { state, engine } = board((s) => {
      marked(s);
      must(s, "W").disciplines = { dom: "superior" };
      give(s, "Bob", "Deflection");
      for (const x of ["Alice", "Bob"]) stock(s, x, 4, "Vessel");
    });
    pick(engine, "bleed:V1");
    expect(currentStealth(state, action(state).actionId)).toBe(-1);
    drive(engine, can(engine, "play:Deflection:superior:W:Carol"));
    pick(engine, "play:Deflection:superior:W:Carol");
    drive(engine, () => action(state).target === "Carol");
    expect(currentStealth(state, action(state).actionId)).toBe(0);
  });

  it("any minion can burn it as an undirected +1 stealth action", () => {
    const { state, engine } = board((s) => {
      marked(s);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    });
    // Its bearer and any other minion of the seat whose turn it is.
    const burns = ids(engine).filter((i) => i.includes(":dk:") && i.includes(DARK));
    expect(burns.map((i) => i.split(":").at(-1)).sort()).toEqual(["V1", "V2"]);
    pick(engine, burns.find((i) => i.endsWith("V2"))!);
    expect(currentStealth(state, action(state).actionId)).toBe(1);
    expect(action(state).directed).toBe(false);
    drive(engine, over(state));
    expect(on(state, "V1")).toEqual([]);
    expect(heap(state, "Bob")).toContain(DARK);
  });

  it("NEGATIVE: another minion of the same Methuselah keeps its stealth", () => {
    const { state, engine } = board((s) => {
      marked(s);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    });
    pick(engine, "bleed:V2");
    expect(currentStealth(state, action(state).actionId)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Lucita (G2)
// ---------------------------------------------------------------------------

describe("Lucita (G2) (200874)", () => {
  /** M's intercept against a hunt by Lucita (capacity 8). */
  const against = (o: Partial<MinionState>, lucita = true, ally = false): number => {
    const { state, engine } = board((s) => {
      if (lucita) asVampire(s, "V1", LUCITA);
      Object.assign(must(s, "V1"), { capacity: 8, sect: "independent" });
      if (ally) seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2, o));
      else Object.assign(must(s, "M"), o);
    });
    pick(engine, "hunt:V1");
    expect(findMinion(state, ally ? "AL" : "M")).not.toBeNull();
    return interceptOf(state, ally ? "AL" : "M");
  };

  it("a younger Sabbat vampire has -1 intercept against her", () => {
    expect(against({ capacity: 7, sect: "sabbat" })).toBe(-1);
    expect(against({ capacity: 7, sect: "sabbat" }, false)).toBe(0);
  });

  it("NEGATIVE: a Camarilla vampire, one the same age or older, and an ally don't", () => {
    expect(against({ capacity: 7, sect: "camarilla" })).toBe(0);
    expect(against({ capacity: 7, sect: null })).toBe(0);
    expect(against({ capacity: 8, sect: "sabbat" })).toBe(0);
    expect(against({ capacity: 9, sect: "sabbat" })).toBe(0);
    expect(against({ sect: "sabbat" }, true, true)).toBe(0);
  });

  it("the same static with no sect still takes every younger vampire", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").attached.push({
        card: { id: "x", name: "Vessel" },
        locked: false,
        usedThisPhase: false,
        statics: { opposingInterceptPenalty: { amount: 1, younger: true } },
        tags: [],
      });
      Object.assign(must(s, "M"), { capacity: 5, sect: "camarilla" });
    });
    pick(engine, "hunt:V1");
    expect(interceptOf(state)).toBe(-1);
  });
});
