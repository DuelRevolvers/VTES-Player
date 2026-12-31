/**
 * Four engine bugs, each with the test that shows it and the cases near it
 * that already work (docs/engine-bugs-stage-1-design.md).
 *
 * In every fixture Alice's prey is Bob, Bob's is Carol, and Carol's is Alice.
 */

import { describe, expect, it } from "vitest";
import type { GameState, PermanentInPlay, VtesEngine } from "../../src/engine/index.ts";
import { handSizeOf } from "../../src/engine/index.ts";
import { narrate } from "../../src/ui/narrate.ts";
import {
  asVampire, attach, board, can, combat, drive, events, give, ids, intoCombat, must, offered, pick, seat, stock,
} from "../cards/block-combat.ts";
import { makeAlly, makeMinion, testRegistry } from "./fixtures.ts";

const FILLER = "Conditioning";
const fill = (s: GameState, who: string, n: number): void => give(s, who, ...Array<string>(n).fill(FILLER));
const hand = (s: GameState, who: string): number => seat(s, who).hand.length;
/** Who is asked to discard down to their hand size, or null. */
const discarder = (engine: VtesEngine): string | null => {
  const dp = engine.decision();
  return dp && dp.options.every((o) => o.id.includes(":handSizeDown:")) ? dp.seat : null;
};

// ---------------------------------------------------------------------------

describe("1. a hand size that changes with who is ready (p. 7)", () => {
  const CARMELITA = "Carmelita Neillson (G7)";
  /** Alice's V1 is `name`, and her hand is full. */
  const full = (name: string, over: { torpor?: boolean } = {}) => (s: GameState): void => {
    asVampire(s, "V1", name);
    if (over.torpor) must(s, "V1").inTorpor = true;
    for (const who of ["Alice", "Bob", "Carol"]) {
      seat(s, who).hand = [];
      fill(s, who, handSizeOf(s, who));
      stock(s, who, 3);
    }
  };

  for (const name of [
    "Nangila Were (G4)", CARMELITA, "Christanius Lionel, The Mad Chronicler (G2)",
  ]) {
    it(`${name}: their controller discards when the vampire goes to torpor`, () => {
      const { state, engine } = board(full(name));
      expect(hand(state, "Alice")).toBe(8);
      engine.sendToTorpor("V1");
      expect(must(state, "V1").inTorpor).toBe(true);
      expect(handSizeOf(state, "Alice")).toBe(7);
      expect(discarder(engine)).toBe("Alice");
      pick(engine, ids(engine)[0]!);
      expect(hand(state, "Alice")).toBe(7);
      expect(discarder(engine)).not.toBe("Alice");
    });
  }

  it("is asked in the middle of a combat, before anything else goes on", () => {
    const { state, engine } = intoCombat((s) => {
      full(CARMELITA)(s);
      // M's 3 damage is more than V1 can mend.
      must(s, "V1").blood = 1;
      must(s, "M").strength = 3;
    });
    expect(hand(state, "Alice")).toBe(8);
    drive(engine, () => must(state, "V1").inTorpor);
    expect(discarder(engine)).toBe("Alice");
  });

  it("asks when the vampire burns while ready", () => {
    const { state, engine } = board(full(CARMELITA));
    engine.burnMinion("V1");
    expect(handSizeOf(state, "Alice")).toBe(7);
    expect(discarder(engine)).toBe("Alice");
  });

  it("draws when the vampire leaves torpor", () => {
    const { state, engine } = board(full(CARMELITA, { torpor: true }));
    expect(hand(state, "Alice")).toBe(7);
    engine.emit({ type: "LeftTorpor", minion: "V1" });
    expect(handSizeOf(state, "Alice")).toBe(8);
    expect(hand(state, "Alice")).toBe(8);
  });

  it("draws when the vampire is influenced into play", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", CARMELITA);
      const alice = seat(s, "Alice");
      alice.uncontrolled.push({ card: alice.minions.pop()!, counters: 5 });
      fill(s, "Alice", handSizeOf(s, "Alice"));
      stock(s, "Alice", 3);
    });
    expect(hand(state, "Alice")).toBe(7);
    engine.moveUncontrolledToReady("Alice", "V1");
    expect(handSizeOf(state, "Alice")).toBe(8);
    expect(hand(state, "Alice")).toBe(8);
  });

  it("asks every Methuselah when Aristotle de Laurent goes to torpor", () => {
    const { state, engine } = board(full("Aristotle de Laurent (G3)"));
    engine.sendToTorpor("V1");
    const asked: string[] = [];
    for (let who = discarder(engine); who !== null; who = discarder(engine)) {
      asked.push(who);
      pick(engine, ids(engine)[0]!);
    }
    expect(asked.sort()).toEqual(["Alice", "Bob", "Carol"]);
    for (const who of ["Alice", "Bob", "Carol"]) expect(hand(state, who)).toBe(7);
  });

  it("Khin Aye: draws when another vampire's torpor changes the count of ready minions", () => {
    // Alice and Carol, her predator, control two ready minions each, until
    // Alice's V2 goes to torpor.
    const { state, engine } = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Carol").minions.push(makeMinion("N2", "Carol"));
      full("Khin Aye (G6)")(s);
    });
    expect(hand(state, "Alice")).toBe(7);
    engine.sendToTorpor("V2");
    expect(handSizeOf(state, "Alice")).toBe(8);
    expect(hand(state, "Alice")).toBe(8);
  });

  it("the question names the vampire", () => {
    const { engine } = board((s) => {
      full(CARMELITA)(s);
      must(s, "V1").name = CARMELITA;
    });
    engine.sendToTorpor("V1");
    expect(ids(engine)[0]).toMatch(/^choice:Carmelita Neillson \(G7\):rule:handSizeDown:/);
  });

  it("Tomaine: his controller's prey draws and discards as their vampire joins and leaves the Sabbat", () => {
    const { state, engine } = board(full("Tomaine (G4)"));
    expect(hand(state, "Bob")).toBe(7);
    engine.changeSect("W", "sabbat");
    expect(hand(state, "Bob")).toBe(8);
    engine.changeSect("W", "camarilla");
    expect(discarder(engine)).toBe("Bob");
    pick(engine, ids(engine)[0]!);
    expect(hand(state, "Bob")).toBe(7);
  });

  it("asks in the middle of a referendum, which then goes on", () => {
    const { state, engine } = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 3 }));
      full(CARMELITA)(s);
      seat(s, "Alice").hand[0] = { id: "krc", name: "Kine Resources Contested" };
    });
    pick(engine, "play:Kine Resources Contested:basic:V2");
    drive(engine, () => engine.decision()?.window === "referendum.polling");
    expect(hand(state, "Alice")).toBe(8);
    engine.sendToTorpor("V1");
    expect(discarder(engine)).toBe("Alice");
    pick(engine, ids(engine)[0]!);
    expect(hand(state, "Alice")).toBe(7);
    expect(engine.decision()?.window).toBe("referendum.polling");
    drive(engine, () => events(state, "ReferendumResolved").length > 0);
  });

  it("waits until an action that is resolving has resolved", () => {
    // Carol, Alice's predator, has more ready minions than Alice until V2
    // leaves torpor, which ends Khin Aye's bonus.
    const { state, engine } = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { inTorpor: true, blood: 4 }));
      seat(s, "Carol").minions.push(makeMinion("N2", "Carol"));
      full("Khin Aye (G6)")(s);
    });
    expect(hand(state, "Alice")).toBe(8);
    pick(engine, "leave:V2");
    drive(engine, () => discarder(engine) !== null);
    expect(discarder(engine)).toBe("Alice");
    expect(must(state, "V2").inTorpor).toBe(false);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
  });

  describe("beside a replacement that's held", () => {
    const held = (torpor: boolean) => (s: GameState): void => {
      full(CARMELITA, { torpor })(s);
      // One card played and not replaced yet, so it counts (p. 7).
      seat(s, "Alice").hand.pop();
      s.drawWhenCondition = [{ seat: "Alice", until: "diablerie" }];
    };

    it("discards one card, and the one that's owed still comes", () => {
      const { state, engine } = board(held(false));
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
      engine.sendToTorpor("V1");
      expect(discarder(engine)).toBe("Alice");
      pick(engine, ids(engine)[0]!);
      expect(discarder(engine)).toBeNull();
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([6, 6]);
      engine.emit({ type: "DiablerieCommitted", diablerist: "M", victim: "N" });
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    });

    it("draws one card, and not the one that's owed", () => {
      const { state, engine } = board(held(true));
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([6, 6]);
      engine.emit({ type: "LeftTorpor", minion: "V1" });
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    });
  });

  it("a question raised as a combat ends stays, and the combat ends once", () => {
    // Khin Aye's bonus goes when Alice's Blood Brother Ambush ally, who made
    // her minions outnumber Bob's, burns at the end of the combat.
    const { state, engine } = board((s) => {
      asVampire(s, "M", "Khin Aye (G6)");
      while (seat(s, "Alice").minions.length < seat(s, "Bob").minions.length) {
        seat(s, "Alice").minions.push(makeMinion(`X${seat(s, "Alice").minions.length}`, "Alice"));
      }
      Object.assign(must(s, "V1"), { clan: "Blood Brother", sect: "sabbat", disciplines: { pot: "superior" } });
      give(s, "Alice", "Blood Brother Ambush");
      fill(s, "Bob", 7);
      stock(s, "Bob", 5);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Blood Brother Ambush"), ["block:M"]);
    pick(engine, "play:Blood Brother Ambush");
    drive(engine, () => hand(state, "Bob") === 8);
    expect([handSizeOf(state, "Bob"), events(state, "CombatEnded").length]).toEqual([8, 0]);
    drive(engine, () => events(state, "CombatEnded").length > 0);
    expect(discarder(engine)).toBe("Bob");
    pick(engine, ids(engine)[0]!);
    drive(engine, () => state.frames.length === 1);
    expect(events(state, "CombatEnded")).toHaveLength(1);
    expect([hand(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([7, 7]);
  });

  it("and it doesn't close the time after a block combat (Fast Reaction)", () => {
    // Bob's ally blocks, and is burned as the combat ends (`burnAtCombatEnd`,
    // which Escaped Mental Patient's strike sets). That ends Carol's bonus
    // from Khin Aye, whose predator's minions she counts.
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions = [must(s, "W"), makeAlly("EMP", "Bob", 3)];
      Object.assign(must(s, "W"), { disciplines: { aus: "superior" }, blood: 4 });
      asVampire(s, "N", "Khin Aye (G6)");
      give(s, "Bob", "Fast Reaction");
      seat(s, "Carol").hand = [];
      fill(s, "Carol", 8);
      stock(s, "Carol", 3);
    });
    expect(handSizeOf(state, "Carol")).toBe(8);
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:EMP"]);
    combat(state)!.burnAtCombatEnd = ["EMP"];
    drive(engine, () => events(state, "CombatEnded").length > 0);
    expect(state.seats.flatMap((s) => s.minions).some((m) => m.id === "EMP")).toBe(false);
    expect(discarder(engine)).toBe("Carol");
    pick(engine, ids(engine)[0]!);
    drive(engine, () => engine.decision()?.window === "action.afterBlockCombat" || state.frames.length === 1);
    drive(engine, can(engine, "play:Fast Reaction"));
    expect(engine.decision()?.window).toBe("action.afterBlockCombat");
  });

  describe("while a vampire is still only going to torpor", () => {
    /** M's 3 damage is more than V1 can mend, and Bob holds `card`. */
    const wounded = (card: string, tweak: (s: GameState) => void = () => {}) =>
      intoCombat((s) => {
        full(CARMELITA)(s);
        must(s, "V1").blood = 1;
        must(s, "M").strength = 3;
        seat(s, "Bob").hand[0] = { id: "answer", name: card };
        tweak(s);
      });

    it("asks when nobody keeps her out, and not before", () => {
      const { state, engine } = wounded("Minor Boon");
      drive(engine, can(engine, "play:Minor Boon"));
      expect(must(state, "V1").torporPending).toBeDefined();
      expect(hand(state, "Alice")).toBe(8);
      drive(engine, () => must(state, "V1").inTorpor);
      expect(discarder(engine)).toBe("Alice");
      pick(engine, ids(engine)[0]!);
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    });

    it("asks when she burns instead (Amaranth), before the blood hunt", () => {
      const { state, engine } = wounded("Amaranth");
      drive(engine, can(engine, "play:Amaranth"));
      expect(must(state, "V1").torporPending).toBeDefined();
      pick(engine, "play:Amaranth");
      drive(engine, () => events(state, "MinionBurned").length > 0);
      expect(discarder(engine)).toBe("Alice");
      pick(engine, ids(engine)[0]!);
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
      expect(engine.decision()?.window).toBe("referendum.polling");
    });

    it("asks nothing when she's saved", () => {
      const { state, engine } = wounded("Minor Boon");
      drive(engine, can(engine, "play:Minor Boon"));
      pick(engine, "play:Minor Boon");
      const asked: string[] = [];
      drive(engine, () => {
        const who = discarder(engine);
        if (who) asked.push(who);
        return !state.frames.some((f) => f.kind === "action");
      });
      expect(asked).toEqual([]);
      expect(must(state, "V1").inTorpor).toBe(false);
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([8, 8]);
    });

    it("draws what she still lets them hold, when she's saved", () => {
      // A card that Alice doesn't replace until after the combat: it isn't
      // owed while V1 is on the way out, and it is once she stays.
      const { state, engine } = wounded("Minor Boon");
      drive(engine, can(engine, "play:Minor Boon"));
      seat(state, "Alice").hand.pop();
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
      pick(engine, "play:Minor Boon");
      drive(engine, () => events(state, "TorporPrevented").length > 0);
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([8, 8]);
    });

    it("asks when she leaves play some other way", () => {
      for (const leave of [
        (e: VtesEngine) => e.changeMinionControl("V1", "Carol"),
        (e: VtesEngine) => e.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" }),
        (e: VtesEngine) => e.emit({ type: "MinionRemovedFromGame", minion: "V1" }),
      ]) {
        const { state, engine } = board((s) => {
          full(CARMELITA)(s);
          must(s, "V1").torporPending = { other: null };
        });
        leave(engine);
        expect(state.frames.at(-1)).toMatchObject({ kind: "choice", key: "handSizeDown", seat: "Alice" });
      }
    });
  });

  it("asks nothing of a Methuselah who goes out in the same oust as Aristotle's", () => {
    const { state, engine } = board((s) => {
      s.seats.push({ ...structuredClone(seat(s, "Carol")), id: "Dave", minions: [makeMinion("D", "Dave")] });
      full("Aristotle de Laurent (G3)")(s);
      fill(s, "Dave", 8);
      for (const who of ["Alice", "Bob"]) seat(s, who).pool = 0;
    });
    const asked = new Set<string>();
    for (let who = discarder(engine); who !== null; who = discarder(engine)) {
      asked.add(who);
      pick(engine, ids(engine)[0]!);
    }
    expect(state.seats.filter((s) => s.ousted).map((s) => s.id)).toEqual(["Alice", "Bob"]);
    expect([...asked].sort()).toEqual(["Carol", "Dave"]);
  });

  describe("already right", () => {
    it("asks nobody when the vampire burns in torpor", () => {
      const { state, engine } = board(full(CARMELITA, { torpor: true }));
      engine.burnMinion("V1");
      expect([hand(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
      expect(discarder(engine)).toBeNull();
    });

    it("asks when the vampire moves to the uncontrolled region", () => {
      const { engine } = board(full(CARMELITA));
      engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" });
      expect(discarder(engine)).toBe("Alice");
    });

    it("asks the old controller, and draws for the new one, when control changes", () => {
      const { state, engine } = board(full(CARMELITA));
      engine.changeMinionControl("V1", "Carol");
      expect(hand(state, "Carol")).toBe(8);
      expect(discarder(engine)).toBe("Alice");
    });

    it("asks nobody when a vampire without a bonus goes to torpor", () => {
      const { engine } = board((s) => {
        full(CARMELITA)(s);
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      });
      engine.sendToTorpor("V2");
      expect(discarder(engine)).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------

describe("2. Yawp Court, when the acting vampire isn't ready after its combat", () => {
  const COURT = "ability:Yawp Court:yc:ambush:W";
  const location = (id: string, name: string, who: string): PermanentInPlay => ({
    card: { id, name }, controller: who, owner: who, locked: false, usedThisPhase: false, statics: {}, tags: ["location"],
  });
  const inHeap = (state: GameState, who: string, card: string): boolean =>
    (seat(state, who).ashHeap ?? []).some((c) => c.id === card);

  /** Alice's V1 calls `card`, and Bob's W ambushes them with Yawp Court. */
  function ambushed(card: string, tweak: (s: GameState) => void = () => {}) {
    const { state, engine } = board((s) => {
      seat(s, "Bob").permanents.push(location("yc", "Yawp Court", "Bob"));
      Object.assign(must(s, "W"), { sect: "sabbat", blood: 4 });
      Object.assign(must(s, "V1"), { title: "primogen", sect: "camarilla", clan: "Nosferatu" });
      give(s, "Alice", card);
      tweak(s);
    });
    pick(engine, `play:${card}`);
    drive(engine, can(engine, COURT));
    pick(engine, COURT);
    return { state, engine };
  }
  /** W's 3 damage is more than V1 can mend. */
  const felled = (s: GameState): void => {
    must(s, "V1").blood = 1;
    must(s, "W").strength = 3;
  };
  const over = (state: GameState) => (): boolean => !state.frames.some((f) => f.kind === "action");
  const called = (state: GameState): number => events(state, "ReferendumCalled").length;

  it("calls no referendum for a vampire in torpor [LSJ 20060902]", () => {
    const { state, engine } = ambushed("Kine Resources Contested", felled);
    drive(engine, () => must(state, "V1").inTorpor);
    drive(engine, () => over(state)() || called(state) > 0);
    expect(called(state)).toBe(0);
    expect(over(state)()).toBe(true);
  });

  it("calls none for a vampire who was burned", () => {
    const { state, engine } = ambushed("Kine Resources Contested");
    engine.burnMinion("V1");
    drive(engine, () => over(state)() || called(state) > 0);
    expect(called(state)).toBe(0);
  });

  it("calls none if Warsaw Station takes the vampire out of torpor at once [LSJ 20090325-1]", () => {
    const { state, engine } = ambushed("Kine Resources Contested", (s) => {
      felled(s);
      seat(s, "Alice").permanents.push(location("ws", "Warsaw Station", "Alice"));
    });
    drive(engine, () => must(state, "V1").inTorpor);
    drive(engine, can(engine, "ability:Warsaw Station"));
    pick(engine, "ability:Warsaw Station");
    expect(must(state, "V1").inTorpor).toBe(false);
    drive(engine, () => over(state)() || called(state) > 0);
    expect(called(state)).toBe(0);
  });

  it("burns a title card that was waiting for the referendum (p. 27)", () => {
    const { state, engine } = ambushed("Praxis Seizure: Boston", felled);
    const card = events(state, "CardPlayed")[0]?.cardId ?? "Alice-h0";
    drive(engine, () => must(state, "V1").inTorpor);
    drive(engine, () => over(state)() || called(state) > 0);
    expect(called(state)).toBe(0);
    expect(inHeap(state, "Alice", card)).toBe(true);
    expect(must(state, "V1").title).toBe("primogen");
  });

  /** V1 goes to torpor, and is out of it before the combat is over. Warsaw
   *  Station can't do it here: the game offers that only in its controller's
   *  master phase, so the test above uses it when the action is long over. */
  function backBeforeTheEnd(state: GameState, engine: VtesEngine): void {
    drive(engine, () => must(state, "V1").inTorpor);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(true);
    engine.emit({ type: "LeftTorpor", minion: "V1" });
  }

  it("calls none for a vampire who is ready again by the end of the combat [LSJ 20090325-1]", () => {
    const { state, engine } = ambushed("Kine Resources Contested", felled);
    backBeforeTheEnd(state, engine);
    drive(engine, () => over(state)() || called(state) > 0);
    expect(must(state, "V1").inTorpor).toBe(false);
    expect(called(state)).toBe(0);
    expect(events(state, "ReferendumNotCalled")).toHaveLength(1);
  });

  it("keeps what the action spent, and saves an automatic pass for a referendum that is called", () => {
    const { state, engine } = ambushed("Kine Resources Contested", (s) => {
      felled(s);
      s.nextReferendumAutoPasses = true;
    });
    drive(engine, over(state));
    expect(events(state, "ReferendumNotCalled")).toMatchObject([{ seat: "Alice", notReady: "V1" }]);
    expect([must(state, "V1").locked, must(state, "V1").calledPoliticalThisTurn]).toEqual([true, true]);
    expect(state.nextReferendumAutoPasses).toBe(true);
  });

  it("leaves the time after the action, as for any other (the owner's answer to question 1)", () => {
    const { state, engine } = ambushed("Kine Resources Contested", (s) => {
      felled(s);
      must(s, "V1").disciplines = { for: "superior" };
      give(s, "Alice", "Freak Drive");
    });
    backBeforeTheEnd(state, engine);
    // To pay for Freak Drive.
    engine.emit({ type: "BloodGained", minion: "V1", amount: 2 });
    drive(engine, () => engine.decision()?.window === "action.afterResolution" || over(state)());
    expect(called(state)).toBe(0);
    expect(must(state, "V1").locked).toBe(true);
    pick(engine, "play:Freak Drive:basic");
    drive(engine, over(state));
    expect(must(state, "V1").locked).toBe(false);
    expect(called(state)).toBe(0);
  });

  it("the log says why", () => {
    const { state, engine } = ambushed("Kine Resources Contested", felled);
    drive(engine, over(state));
    const said = state.eventLog.map((e) => narrate(e, state)?.text);
    expect(said).toContain("No referendum is called: V1 isn't ready after the combat.");
  });

  describe("already right", () => {
    it("calls it for a vampire who is still ready, and Bob's vampire takes 2", () => {
      const { state, engine } = ambushed("Kine Resources Contested");
      const before = must(state, "W").blood;
      drive(engine, () => called(state) > 0);
      expect(must(state, "V1").inTorpor).toBe(false);
      // 1 from V1's hand strike, and 2 from the card.
      expect(must(state, "W").blood).toBe(before - 3);
    });

    it("lets a torpid ambusher change nothing", () => {
      const { state, engine } = ambushed("Kine Resources Contested", (s) => {
        must(s, "W").blood = 0;
      });
      drive(engine, () => called(state) > 0);
      expect(must(state, "W").inTorpor).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------

describe("3. a title card that wins its contest (p. 17, p. 39)", () => {
  /** Alice's V1 and Bob's M both hold `card`, and Bob gives his up. */
  function contested(card: string, city: string, title: "prince" | "baron" | "archbishop", sect: "camarilla" | "anarch" | "sabbat") {
    const { state, engine } = board((s) => {
      for (const id of ["V1", "M", "N"]) Object.assign(must(s, id), { sect, blood: 4 });
    });
    const grant = (minion: string, id: string): void => {
      attach(state, minion, id, card, { tags: ["title"], controller: must(state, minion).controller });
      engine.emit({ type: "TitleGranted", minion, title, city, card: id });
    };
    grant("V1", "one");
    grant("M", "two");
    engine.decision();
    expect(seat(state, "Alice").contested?.map((c) => c.card.id)).toEqual(["one"]);
    expect([must(state, "V1").title, must(state, "M").title]).toEqual([null, null]);
    engine.emit({ type: "ContestYielded", seat: "Bob", cardId: "two", name: card });
    engine.emit({ type: "ContestWon", seat: "Alice", cardId: "one", name: card });
    return { state, engine };
  }

  for (const [card, city, title, sect] of [
    ["Praxis Seizure: Boston", "Boston", "prince", "camarilla"],
    ["Fee Stake: Boston", "Boston", "baron", "anarch"],
    ["Crusade: Rome", "Rome", "archbishop", "sabbat"],
  ] as const) {
    it(`${card} comes back with its city`, () => {
      const { state } = contested(card, city, title, sect);
      expect(must(state, "V1").title).toBe(title);
      expect(must(state, "V1").titleCity).toBe(city);
    });
  }

  it("so a later prince of that city contests the title", () => {
    const { state, engine } = contested("Praxis Seizure: Boston", "Boston", "prince", "camarilla");
    engine.emit({ type: "TitleGranted", minion: "N", title: "prince", city: "Boston" });
    engine.decision();
    expect(events(state, "TitleContested").map((e) => e.minion).sort()).toEqual(["N", "V1"]);
  });

  describe("already right", () => {
    it("a prince of another city contests nothing", () => {
      const { state, engine } = contested("Praxis Seizure: Boston", "Boston", "prince", "camarilla");
      engine.emit({ type: "TitleGranted", minion: "N", title: "prince", city: "Chicago" });
      engine.decision();
      expect(events(state, "TitleContested")).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------

describe("4. the cards of a Methuselah who leaves the game (p. 16, p. 37)", () => {
  const onBob = (state: GameState): string[] => must(state, "M").attached.map((p) => p.card.id);
  const oust = (engine: VtesEngine, who: string): void => {
    engine.emit({ type: "PoolBurned", seat: who, amount: 10 });
    engine.decision();
  };

  it("a master card on another Methuselah's vampire leaves with them", () => {
    const { state, engine } = board((s) => {
      attach(s, "M", "haven", "Haven Uncovered", { controller: "Alice", owner: "Alice" });
    });
    oust(engine, "Alice");
    expect(seat(state, "Alice").ousted).toBe(true);
    expect(onBob(state)).toEqual([]);
    // Removed from the game, not burned (p. 37).
    expect((seat(state, "Alice").ashHeap ?? []).map((c) => c.id)).not.toContain("haven");
  });

  it("nobody can go on using it", () => {
    const { state, engine } = board((s) => {
      attach(s, "M", "haven", "Haven Uncovered", { controller: "Carol", owner: "Carol" });
    });
    expect(offered(engine, "act:Haven Uncovered:haven")).toBe(true);
    oust(engine, "Carol");
    expect(seat(state, "Carol").ousted).toBe(true);
    expect(offered(engine, "act:Haven Uncovered:haven")).toBe(false);
  });

  it("a rival's master card on a vampire who leaves goes to its owner's ash heap (p. 16)", () => {
    const { state, engine } = board((s) => {
      attach(s, "V1", "haven", "Haven Uncovered", { controller: "Bob", owner: "Bob" });
    });
    oust(engine, "Alice");
    expect((seat(state, "Bob").ashHeap ?? []).map((c) => c.id)).toContain("haven");
  });

  describe("already right", () => {
    it("a minion card that they put on another's vampire stays (p. 16)", () => {
      const { state, engine } = board((s) => {
        attach(s, "M", "fangs", "Pulled Fangs", { controller: "Alice", owner: "Alice" });
      });
      oust(engine, "Alice");
      expect(onBob(state)).toEqual(["fangs"]);
    });

    it("a master card that they own and someone else controls stays (p. 37)", () => {
      const { state, engine } = board((s) => {
        attach(s, "M", "haven", "Haven Uncovered", { controller: "Carol", owner: "Alice" });
      });
      oust(engine, "Alice");
      expect(onBob(state)).toEqual(["haven"]);
    });

    it("someone else's master card stays", () => {
      const { state, engine } = board((s) => {
        attach(s, "M", "haven", "Haven Uncovered", { controller: "Bob", owner: "Bob" });
      });
      oust(engine, "Alice");
      expect(onBob(state)).toEqual(["haven"]);
    });
  });

  it("a card on a vampire who is out of play doesn't come back with them", () => {
    const both = (s: GameState): void => {
      attach(s, "M", "haven", "Haven Uncovered", { controller: "Alice", owner: "Alice" });
      attach(s, "M", "fangs", "Pulled Fangs", { controller: "Alice", owner: "Alice" });
    };
    const contested = board(both);
    contested.engine.emit({ type: "ContestBegan", seat: "Bob", cardId: "M", name: "M", minion: "M" });
    oust(contested.engine, "Alice");
    contested.engine.emit({ type: "ContestWon", seat: "Bob", cardId: "M", name: "M" });
    expect(onBob(contested.state)).toEqual(["fangs"]);

    const banished = board(both);
    banished.engine.emit({ type: "MovedToUncontrolled", seat: "Bob", minion: "M" });
    oust(banished.engine, "Alice");
    banished.engine.moveUncontrolledToReady("Bob", "M");
    expect(onBob(banished.state)).toEqual(["fangs"]);
  });

  it("a rival's master card on a leaver's vampire who is out of play goes to its owner's ash heap (p. 16)", () => {
    const heap = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.id);
    for (const parked of [
      { type: "MovedToUncontrolled", seat: "Alice", minion: "V1" },
      { type: "ContestBegan", seat: "Alice", cardId: "V1", name: "V1", minion: "V1" },
    ] as const) {
      const { state, engine } = board((s) => {
        attach(s, "V1", "bobs", "Haven Uncovered", { controller: "Bob", owner: "Bob" });
        attach(s, "V1", "own", "Haven Uncovered", { controller: "Alice", owner: "Alice" });
        attach(s, "V1", "fangs", "Pulled Fangs", { controller: "Bob", owner: "Bob" });
      });
      engine.emit(parked);
      oust(engine, "Alice");
      expect(heap(state, "Bob")).toEqual(["bobs"]);
      // The rest are Alice's to control, so they leave the game (p. 16, p. 37).
      expect(heap(state, "Alice")).toEqual([]);
      const alice = seat(state, "Alice");
      const out = [...alice.uncontrolled.map((u) => u.card), ...(alice.contested ?? []).flatMap((c) => c.minion ?? [])];
      expect(out.flatMap((m) => m.attached.map((p) => p.card.id))).not.toContain("bobs");
    }
  });

  describe("a trophy, which the controller of its vampire controls (p. 9)", () => {
    const trophy = (s: GameState, minion: string, who: string): void => {
      const h = testRegistry["Trophy: Revered"]!.trophy!();
      attach(s, minion, "trophy", "Trophy: Revered", { controller: who, owner: who, statics: h.statics, tags: h.tags });
    };

    it("stays on a stolen vampire when its first Methuselah is ousted", () => {
      const { state, engine } = board((s) => trophy(s, "V1", "Alice"));
      engine.changeMinionControl("V1", "Bob");
      oust(engine, "Alice");
      expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["trophy"]);
    });

    it("leaves the game with the Methuselah who took the vampire", () => {
      const { state, engine } = board((s) => trophy(s, "M", "Bob"));
      engine.changeMinionControl("M", "Alice");
      oust(engine, "Alice");
      expect((seat(state, "Bob").ashHeap ?? []).map((c) => c.id)).toEqual([]);
      expect(events(state, "PermanentBurned").filter((e) => !e.removed)).toEqual([]);
    });

    it("is what an action that targets it is directed at", () => {
      const { engine } = board((s) => trophy(s, "V1", "Alice"));
      engine.changeMinionControl("V1", "Bob");
      const inner = engine as unknown as { seatTargetedThrough(card: string): string | null };
      expect(inner.seatTargetedThrough("trophy")).toBe("Bob");
    });
  });

  /** Page 38 doesn't say what happens to the cards, so this is the owner's
   *  house rule (2026-12-31): they leave the game, as for an oust. */
  describe("a Methuselah who withdraws", () => {
    /** Alice's unlock phase, with a withdrawal that has held. */
    function withdraws(tweak: (s: GameState) => void) {
      const g = board((s) => {
        const tf = s.frames[0]!;
        if (tf.kind !== "turn") throw new Error("fixture: no turn frame");
        Object.assign(tf, { phase: "unlock", unlockDone: false, unlockAbilitiesDone: false });
        seat(s, "Alice").withdrawing = true;
        tweak(s);
      });
      g.engine.decision();
      expect(events(g.state, "Withdrew")).toEqual([{ type: "Withdrew", seat: "Alice" }]);
      return g;
    }
    const heap = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.id);

    it("takes the cards that they control with them, and no others", () => {
      const { state } = withdraws((s) => {
        attach(s, "M", "haven", "Haven Uncovered", { controller: "Alice", owner: "Alice" });
        attach(s, "M", "fangs", "Pulled Fangs", { controller: "Alice", owner: "Alice" });
        attach(s, "V1", "bobs", "Haven Uncovered", { controller: "Bob", owner: "Bob" });
      });
      expect(seat(state, "Alice").ousted).toBe(true);
      expect(seat(state, "Alice").minions).toEqual([]);
      expect(seat(state, "Alice").permanents).toEqual([]);
      expect(onBob(state)).toEqual(["fangs"]);
      expect(heap(state, "Alice")).toEqual([]);
      expect(heap(state, "Bob")).toEqual(["bobs"]);
    });

    it("ends what their cards gave the others, who discard (p. 7)", () => {
      const { state, engine } = withdraws((s) => {
        asVampire(s, "V1", "Aristotle de Laurent (G3)");
        for (const who of ["Bob", "Carol"]) {
          fill(s, who, 8 - hand(s, who));
          stock(s, who, 3);
        }
      });
      const asked: string[] = [];
      for (let who = discarder(engine); who !== null; who = discarder(engine)) {
        asked.push(who);
        pick(engine, ids(engine)[0]!);
      }
      expect(asked.sort()).toEqual(["Bob", "Carol"]);
      expect([hand(state, "Bob"), hand(state, "Carol")]).toEqual([7, 7]);
    });

    it("is asked nothing about a hand that leaves with them", () => {
      const { state, engine } = withdraws((s) => {
        // Bob's card, on Alice's vampire, that lets Alice hold two more.
        attach(s, "V1", "bobs", "Haven Uncovered", {
          controller: "Bob", owner: "Bob", statics: { conditional: [{ handSize: 2 }] },
        });
        fill(s, "Alice", handSizeOf(s, "Alice"));
      });
      expect(events(state, "PermanentBurned").map((e) => e.cardId)).toEqual(["bobs"]);
      expect(discarder(engine)).toBeNull();
      expect(engine.decision()?.seat).not.toBe("Alice");
      expect(state.frames.some((f) => f.kind === "choice")).toBe(false);
      expect(seat(state, "Alice").victoryPoints).toBe(1);
    });

    it("isn't ousted: their predator gains nothing, and War of Ages stays (p. 38)", () => {
      const { state } = withdraws((s) => {
        seat(s, "Carol").permanents.push({
          card: { id: "wa", name: "War of Ages" }, locked: false, usedThisPhase: false, statics: {}, tags: ["War of Ages"],
        });
      });
      expect([seat(state, "Carol").victoryPoints, seat(state, "Carol").pool]).toEqual([0, 10]);
      expect(seat(state, "Carol").permanents.map((p) => p.card.id)).toEqual(["wa"]);
      expect(seat(state, "Alice").victoryPoints).toBe(1);
      expect(events(state, "Ousted")).toEqual([]);
    });
  });
});
