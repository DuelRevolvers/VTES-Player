/**
 * Bundle D, wave D8: Akram (G2) (200033)
 * (docs/brujah-camarilla-design.md §14.2).
 *
 * "Camarilla primogen: Once each turn after completing combat, if Akram and
 * the opposing minion are still ready, Akram may burn 1 blood to begin
 * another combat with the opposing minion."
 *
 * Alice's V1 bleeds and Bob's M blocks. One of the two is Akram.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, hurt, ids, intoCombat,
  must, offered, pick, seat, stock, strikeTime,
} from "./block-combat.ts";

const AKRAM = "Akram (G2)";
const asks = (who: string): string => `choice:${AKRAM}:${who}:rematch:yes`;

const akramIs =
  (who: string, tweak: (s: GameState) => void = () => {}) =>
  (s: GameState): void => {
    asVampire(s, who, AKRAM);
    tweak(s);
  };
const ended = (state: GameState): number => events(state, "CombatEnded").length;
const began = (state: GameState): number => events(state, "CombatBegan").length;
const resolved = (state: GameState): boolean[] =>
  events(state, "ActionResolved").map((e) => e.success);
const quiet = (state: GameState) => (): boolean => state.frames.length === 1;
/** Drive to the end of the action. Was the question asked on the way? */
function askedOnTheWay(
  engine: VtesEngine,
  state: GameState,
  who: string,
  prefer: string[] = [],
): boolean {
  let seen = false;
  drive(
    engine,
    () => {
      seen ||= offered(engine, asks(who));
      return quiet(state)();
    },
    prefer,
  );
  return seen;
}

describe("Akram (G2): beginning another combat", () => {
  it("burns 1 blood, and the same two fight again from round 1", () => {
    const { state, engine } = intoCombat(akramIs("V1"));
    const first = combat(state)!;
    drive(engine, can(engine, asks("V1")));
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine)).toEqual([asks("V1"), "pass"]);
    expect(ended(state)).toBe(0); // before everything that follows a combat
    const before = blood(state, "V1");
    pick(engine, asks("V1"));
    expect(blood(state, "V1")).toBe(before - 1);
    expect(ended(state)).toBe(1);
    const second = combat(state)!;
    expect(second).not.toBe(first);
    expect(second.round).toBe(1);
    expect([second.acting, second.opposing, second.fromBlock]).toEqual(["V1", "M", true]);
  });

  it("is asked when he blocked, and declining changes nothing", () => {
    const { state, engine } = intoCombat(akramIs("M"));
    drive(engine, can(engine, asks("M")));
    expect(engine.decision()!.seat).toBe("Bob");
    const before = blood(state, "M");
    pick(engine, "pass");
    drive(engine, quiet(state));
    expect(began(state)).toBe(1);
    expect(blood(state, "M")).toBe(before);
    expect(must(state, "M").attached[0]!.usedThisTurn).not.toBe(true);
    expect(resolved(state)).toEqual([false]);
  });

  it("works against an ally", () => {
    const { state, engine } = intoCombat(
      akramIs("V1", (s) => void (seat(s, "Bob").minions = [makeAlly("M", "Bob", 5)])),
    );
    drive(engine, can(engine, asks("V1")));
    pick(engine, asks("V1"));
    expect(combat(state)!.opposing).toBe("M");
    expect(began(state)).toBe(2);
  });

  it("works after a rush, whose action resolves once", () => {
    const { state, engine } = board(akramIs("V1", (s) => give(s, "Alice", "Bum's Rush")));
    pick(engine, "play:Bum's Rush:basic:V1:M");
    drive(engine, can(engine, asks("V1")));
    expect(combat(state)!.fromBlock).toBe(false);
    pick(engine, asks("V1"));
    expect(combat(state)!.fromBlock).toBe(false);
    expect(askedOnTheWay(engine, state, "V1")).toBe(false);
    expect(began(state)).toBe(2);
    expect(resolved(state)).toEqual([true]);
  });

  it("resolves the blocked action once, after the second combat", () => {
    const { state, engine } = intoCombat(akramIs("V1"));
    drive(engine, can(engine, asks("V1")));
    expect(resolved(state)).toEqual([]);
    pick(engine, asks("V1"));
    drive(engine, quiet(state));
    const log = state.eventLog.map((e) => e.type);
    expect(log.filter((t) => t === "CombatBegan")).toHaveLength(2);
    expect(resolved(state)).toEqual([false]);
    expect(log.lastIndexOf("CombatEnded")).toBeLessThan(log.indexOf("ActionResolved"));
  });
});

describe("Akram (G2): when it isn't offered", () => {
  it("with no blood to burn", () => {
    const { state, engine } = intoCombat(akramIs("V1", (s) => void (must(s, "V1").blood = 1)));
    // M's 1 damage takes his last blood, and he stays ready.
    expect(askedOnTheWay(engine, state, "V1")).toBe(false);
    expect([blood(state, "V1"), must(state, "V1").inTorpor]).toEqual([0, false]);
  });

  it("when either combatant is in torpor, or the ally is burned", () => {
    for (const hit of ["V1", "M"]) {
      const { state, engine } = intoCombat(
        akramIs("V1", (s) => void (must(s, hit === "M" ? "V1" : "M").strength = 9)),
      );
      expect(askedOnTheWay(engine, state, "V1")).toBe(false);
      expect(must(state, hit).inTorpor).toBe(true);
    }
    const ally = intoCombat(
      akramIs("V1", (s) => void (seat(s, "Bob").minions = [makeAlly("M", "Bob", 1)])),
    );
    expect(askedOnTheWay(ally.engine, ally.state, "V1")).toBe(false);
    expect(seat(ally.state, "Bob").minions).toEqual([]);
  });

  it("when an ally that lasts for one fight burns with this combat", () => {
    const asked = (oneFight: boolean): boolean => {
      const { state, engine } = intoCombat(
        akramIs("V1", (s) => {
          seat(s, "Bob").minions = [makeAlly("M", "Bob", 5)];
          if (oneFight) attach(s, "M", "once", "Flak Jacket", { statics: { burnAtCombatEnd: true } });
        }),
      );
      return askedOnTheWay(engine, state, "V1");
    };
    expect(asked(true)).toBe(false);
    expect(asked(false)).toBe(true);
  });

  it("after a combat he wasn't in", () => {
    const { state, engine } = intoCombat((s) => asVampire(s, "W", AKRAM));
    expect(askedOnTheWay(engine, state, "W")).toBe(false);
    expect(ended(state)).toBe(1);
  });

  it("a second time that turn, but again in the next player's turn [ANK 20180719-4]", () => {
    const { state, engine } = intoCombat(akramIs("M"));
    drive(engine, can(engine, asks("M")));
    pick(engine, asks("M"));
    expect(askedOnTheWay(engine, state, "M")).toBe(false);
    expect(began(state)).toBe(2);
    expect(must(state, "M").attached[0]!.usedThisTurn).toBe(true);
    // Bob's own turn: M bleeds Carol, whose N blocks.
    drive(engine, at(engine, "Bob", "turn.minion"), ["end"]);
    expect(must(state, "M").attached[0]!.usedThisTurn).toBe(false);
    pick(engine, "bleed:M");
    drive(engine, can(engine, asks("M")), ["block:N"]);
    expect(combat(state)!.opposing).toBe("N");
  });

  it("while a combat is queued on the action (Hedonism) [RTR 20020501]", () => {
    const { state, engine } = intoCombat(akramIs("V1"));
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    af.queuedCombats.push({ a: "W", b: "N" });
    drive(engine, () => combat(state)!.step === "endOfRound");
    expect(offered(engine, asks("V1"))).toBe(false);
    drive(engine, () => ended(state) === 1);
    expect(offered(engine, asks("V1"))).toBe(false);
  });
});

describe("Akram (G2) and Psyche!", () => {
  const PSYCHE = "play:Psyche!:superior";
  const both = akramIs("V1", (s) => {
    must(s, "V1").disciplines = { cel: "superior" };
    give(s, "Alice", "Psyche!");
  });

  it("isn't asked for the combat that Psyche! followed, and is asked after the new one", () => {
    const { state, engine } = intoCombat(both);
    drive(engine, can(engine, PSYCHE));
    pick(engine, PSYCHE);
    drive(engine, () => {
      expect(offered(engine, asks("V1"))).toBe(false);
      return ended(state) === 1;
    });
    drive(engine, can(engine, asks("V1")));
    expect([began(state), ended(state)]).toEqual([2, 1]);
    pick(engine, asks("V1"));
    expect(began(state)).toBe(3);
  });

  it("leaves Psyche! playable at the end of the second combat", () => {
    const { state, engine } = intoCombat(both);
    drive(engine, can(engine, asks("V1"))); // passes Psyche!
    pick(engine, asks("V1"));
    drive(engine, can(engine, PSYCHE));
    expect(began(state)).toBe(2);
    pick(engine, PSYCHE);
    drive(engine, () => began(state) === 3);
  });
});

describe("Akram (G2): what the new combat loses, keeps, and starts again", () => {
  it("loses Torrent's \"continues as if unblocked\"; declining keeps it [LSJ 19980109]", () => {
    for (const yes of [true, false]) {
      const { state, engine } = intoCombat(
        akramIs("M", (s) => {
          must(s, "V1").disciplines = { cel: "superior" };
          give(s, "Alice", "Torrent");
        }),
      );
      drive(engine, can(engine, "play:Torrent:superior"));
      pick(engine, "play:Torrent:superior");
      drive(engine, can(engine, asks("M")));
      expect(combat(state)!.afterCombatEnds.map((r) => r.kind)).toEqual(["continueAction"]);
      pick(engine, yes ? asks("M") : "pass");
      drive(engine, quiet(state));
      expect(began(state)).toBe(yes ? 2 : 1);
      expect(resolved(state)).toEqual([!yes]);
      expect(seat(state, "Bob").pool).toBe(yes ? 10 : 9);
    }
  });

  it("keeps Majesty's unlock [LSJ 19980109]", () => {
    const { state, engine } = intoCombat(
      akramIs("M", (s) => {
        must(s, "V1").disciplines = { pre: "superior" };
        give(s, "Alice", "Majesty");
      }),
    );
    expect(must(state, "V1").locked).toBe(true);
    drive(engine, can(engine, "play:Majesty:superior"));
    pick(engine, "play:Majesty:superior");
    drive(engine, can(engine, asks("M")));
    pick(engine, asks("M"));
    expect(combat(state)!.round).toBe(1);
    expect(must(state, "V1").locked).toBe(false);
  });

  it("loses Rötschreck's lock and torpor; declining keeps them", () => {
    for (const yes of [true, false]) {
      const { state, engine } = intoCombat(
        akramIs("V1", (s) => {
          must(s, "V1").disciplines = { pro: "basic" };
          give(s, "Alice", "Wolf Claws");
          give(s, "Bob", "Rötschreck");
        }),
      );
      drive(engine, can(engine, asks("V1")), ["play:Wolf Claws:basic", "play:Rötschreck"]);
      expect(must(state, "M").attached.map((p) => p.card.name)).toEqual(["Rötschreck"]);
      pick(engine, yes ? asks("V1") : "pass");
      expect(must(state, "M").inTorpor).toBe(!yes);
      expect(combat(state) !== undefined).toBe(yes);
    }
  });

  it("is asked while Undead Persistence holds a vampire up [LSJ 20030214]", () => {
    const { state, engine } = intoCombat(
      akramIs("V1", (s) => {
        must(s, "V1").strength = 8;
        must(s, "M").disciplines = { for: "basic" };
        give(s, "Bob", "Undead Persistence");
      }),
    );
    drive(engine, can(engine, asks("V1")), ["play:Undead Persistence:basic"]);
    expect(must(state, "M").torporDeferred).toBe(true);
    pick(engine, asks("V1"));
    expect(began(state)).toBe(2);
  });

  it("starts Flak Jacket again", () => {
    const VEST = "ability:Flak Jacket:fj:vest";
    const { state, engine } = intoCombat(akramIs("V1", (s) => void attach(s, "V1", "fj", "Flak Jacket")));
    drive(engine, hurt(state, "V1"));
    pick(engine, VEST);
    drive(engine, can(engine, asks("V1")));
    expect(combat(state)!.usedThisCombat).toEqual(["fj"]);
    pick(engine, asks("V1"));
    drive(engine, hurt(state, "V1"));
    expect(offered(engine, VEST)).toBe(true);
  });

  it("draws a card held until after combat before the new combat [LSJ 20001122]", () => {
    const { state, engine } = intoCombat(
      akramIs("V1", (s) => {
        give(s, "Alice", "Dodge");
        stock(s, "Alice", 3);
      }),
    );
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    drive(engine, can(engine, asks("V1")));
    expect(seat(state, "Alice").hand).toEqual([]);
    pick(engine, asks("V1"));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
    const log = state.eventLog.map((e) => e.type);
    expect(log.lastIndexOf("CardDrawn")).toBeLessThan(log.lastIndexOf("CombatBegan"));
  });

  it("opens Fast Reaction's window after the last combat only", () => {
    const { state, engine } = intoCombat(
      akramIs("V1", (s) => {
        must(s, "W").disciplines = { aus: "basic" };
        give(s, "Bob", "Fast Reaction");
      }),
    );
    drive(engine, can(engine, asks("V1")));
    pick(engine, asks("V1"));
    drive(engine, can(engine, "play:Fast Reaction"));
    expect(ended(state)).toBe(2);
  });

  it("starts nothing if a combatant leaves in between, and the blood stays burned", () => {
    const { state, engine } = intoCombat(akramIs("V1"));
    drive(engine, can(engine, asks("V1")));
    // What FBI Special Affairs Division owes "after the combat ends".
    (combat(state)!.damageAfterCombat ??= []).push({ minion: "M", amount: 9 });
    const before = blood(state, "V1");
    pick(engine, asks("V1"));
    expect(must(state, "M").inTorpor).toBe(true);
    drive(engine, quiet(state));
    expect(began(state)).toBe(1);
    expect(blood(state, "V1")).toBe(before - 1);
  });

  it("survives a save in the middle of the question", () => {
    const { state, engine } = intoCombat(akramIs("V1"));
    drive(engine, can(engine, asks("V1")));
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    pick(new VtesEngine(copy, testRegistry), asks("V1"));
    pick(engine, asks("V1"));
    expect(JSON.stringify(copy)).toBe(JSON.stringify(state));
  });
});
