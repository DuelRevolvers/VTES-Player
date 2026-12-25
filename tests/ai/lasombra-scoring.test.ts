/**
 * What the AI makes of Bundle G's waves G2 to G11 (docs/lasombra-design.md
 * §8.2 to §8.11): blood for bleed, pool for an unlock, a vampire's turn for
 * another master, a set of master cards for intercept, a combat canceled, a
 * card burned to break a block, a strike card played for its maneuver, a
 * Darksight burned, a vampire's own strike, a strike that only ends the
 * combat, the order of a drain, allies that help any vampire, votes won from
 * a rival, cards that name another card or minion, a hunt that steals, a
 * poison, and a location to contest. Every option comes from the real engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, attach, board, can, combat, drive, give, ids, must, offered, pick, seat, stock,
} from "../cards/block-combat.ts";
import { makeAlly, testRegistry } from "../engine/fixtures.ts";

type Tweak = (s: GameState) => void;

/** The AI's answer to the decision that's open. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
}

describe("1 blood for +1 bleed (Virginie)", () => {
  const USE = "ability:Virginie, Prodigy (G4):V1:bleedForBlood";
  const at = (blood: number): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Virginie, Prodigy (G4)");
      must(s, "V1").blood = blood;
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, USE));
    return answer(state, engine);
  };
  it("is bought while blood is spare, and never with the last blood", () => {
    expect(at(4)).toBe(USE);
    expect(at(1)).not.toBe(USE);
  });
});

describe("1 pool to unlock (Pherydima)", () => {
  const USE = "ability:Pherydima (G4):V1:poolUnlock";
  const at = (pool: number): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Pherydima (G4)");
      must(s, "V1").locked = true;
      seat(s, "Alice").pool = pool;
    });
    drive(engine, can(engine, USE), ["end"]);
    return answer(state, engine);
  };
  it("is paid with pool to spare, and not when pool is short", () => {
    expect(at(15)).toBe(USE);
    expect(at(1)).not.toBe(USE);
  });
});

describe("a lock for +1 master phase action (Isanwayen)", () => {
  const USE = "ability:Isanwayen (G4):V1:lockForMasterAction";
  const holding = (...cards: string[]): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Isanwayen (G4)");
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn");
      Object.assign(tf, { phase: "master", masterActionsLeft: 0 });
      give(s, "Alice", ...cards);
    });
    drive(engine, can(engine, USE));
    return answer(state, engine);
  };
  it("is used for a master card that has no action left, and not without one", () => {
    expect(holding("Blood Doll")).toBe(USE);
    expect(holding("Conditioning")).not.toBe(USE);
    expect(holding()).not.toBe(USE);
  });
});

describe("X master cards for +X intercept (Angelica)", () => {
  const NAME = "Angelica, The Canonicus (G2)";
  const USE = `ability:${NAME}:M:discardForIntercept`;
  /** She blocks a hunt at 2 stealth, and holds `n` master cards. */
  const blocking = (n: number) => {
    const r = board((s) => {
      asVampire(s, "M", NAME);
      attach(s, "V1", "cab", "Unlicensed Taxicab");
      give(s, "Bob", ...Array.from({ length: n }, () => "Blood Doll"));
      stock(s, "Bob", 5, "Vessel");
    });
    pick(r.engine, "hunt:V1");
    drive(r.engine, can(r.engine, USE), ["block:M"]);
    return r;
  };
  it("isn't started with too few to reach the action", () => {
    const { state, engine } = blocking(1);
    expect(answer(state, engine)).not.toBe(USE);
  });
  it("discards what the block needs, and stops", () => {
    const { state, engine } = blocking(4);
    expect(answer(state, engine)).toBe(USE);
    pick(engine, USE);
    const picks: string[] = [];
    while (offered(engine, `choice:${NAME}`)) {
      const a = answer(state, engine);
      picks.push(a.split(":").at(-1)!);
      engine.choose(a);
    }
    expect(picks).toHaveLength(3);
    expect(picks[2]).toBe("done");
    expect(seat(state, "Bob").ashHeap).toHaveLength(2);
  });
});

describe("canceling the block's combat (Stone Travel)", () => {
  const CANCEL = "cancelcombat:Stone Travel:V1";
  const blocked = (tweak: Tweak): string => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { myt: "superior" };
      give(s, "Alice", "Stone Travel");
      stock(s, "Alice", 3, "Vessel");
      attach(s, "M", "sb", "Sport Bike");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Stone Travel:superior"), ["block:M"]);
    pick(engine, "play:Stone Travel:superior");
    drive(engine, () => combat(state) !== undefined && offered(engine, CANCEL));
    tweak(state);
    return answer(state, engine);
  };
  it("is taken by a vampire who'd lose, and not by one who'd win", () => {
    // Each strikes for 1, which a vampire on 1 blood still mends (p. 31).
    expect(blocked((s) => void Object.assign(must(s, "V1"), { blood: 0 }))).toBe(CANCEL);
    expect(blocked((s) => void Object.assign(must(s, "V1"), { blood: 1 }))).not.toBe(CANCEL);
    expect(blocked((s) => void Object.assign(must(s, "M"), { blood: 0 }))).not.toBe(CANCEL);
  });
});

describe("a card burned to break a block (Vaulderie)", () => {
  const BURN = "ability:Vaulderie:vd:failblock";
  const attempted = (act: string): string => {
    const { state, engine } = board((s) => {
      attach(s, "V1", "vd", "Vaulderie", { controller: "Alice" });
      must(s, "M").sect = "sabbat";
    });
    pick(engine, act);
    drive(engine, can(engine, BURN), ["block:M"]);
    return answer(state, engine);
  };
  it("is burned once the block would succeed, and not before", () => {
    expect(attempted("bleed:V1")).toBe(BURN);
    // A hunt's 1 stealth beats M's 0 intercept as things stand.
    expect(attempted("hunt:V1")).not.toBe(BURN);
  });
});

describe("a strike card played for its maneuver (§8.5)", () => {
  /** V1 holds `card` in the determine range step, at `range`. */
  const inRange = (card: string, range: "close" | "long") => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { obt: "basic", pot: "superior" };
      give(s, "Alice", card);
      stock(s, "Alice", 3, "Vessel");
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state)?.step === "range" && engine.decision()?.seat === "Alice", ["block:M"]);
    combat(state)!.range = range;
    expect(offered(engine, `play:${card}:`)).toBe(true);
    return { state, engine };
  };
  it("opens for a strike that reaches, closes for one that doesn't, and then makes that strike", () => {
    const { state, engine } = inRange("Shadow Strike", "close");
    expect(answer(state, engine)).toMatch(/^play:Shadow Strike:basic/);
    pick(engine, "play:Shadow Strike:basic");
    drive(engine, () => combat(state)?.step === "chooseStrike" && engine.decision()?.seat === "Alice");
    expect(answer(state, engine)).toBe("strike:card");
    const slam = inRange("Slam", "long");
    expect(answer(slam.state, slam.engine)).toMatch(/^play:Slam:superior/);
  });
  it("isn't used to give up a range the strike already reaches at", () => {
    const { state, engine } = inRange("Shadow Strike", "long");
    expect(answer(state, engine)).toBe("pass");
  });
});

/** Alice's V1, whose ability or cards `tweak` gives, at her strike. */
const striking = (tweak: Tweak, range: "close" | "long" = "close") => {
  const { state, engine } = board((s) => {
    for (const who of ["Alice", "Bob"]) stock(s, who, 3, "Vessel");
    tweak(s);
  });
  pick(engine, "bleed:V1");
  drive(engine, () => combat(state)?.step === "chooseStrike" && engine.decision()?.seat === "Alice", ["block:M"]);
  combat(state)!.range = range;
  return { state, engine };
};

describe("a vampire's own free strike (§8.6)", () => {
  const LEO = "Lord Leopold Valdemar (G5)";
  const own = `ability:${LEO}:V1:strike`;
  const at = (range: "close" | "long", theirs = 7): string => {
    const { state, engine } = striking((s) => {
      asVampire(s, "V1", LEO);
      must(s, "V1").blood = 4;
      must(s, "M").blood = theirs;
    }, range);
    expect(offered(engine, own)).toBe(true);
    return answer(state, engine);
  };
  it("is taken at either range, and not against a minion with nothing to steal", () => {
    expect(at("close")).toContain(own);
    expect(at("long")).toContain(own);
    expect(at("close", 0)).toBe("strike:hand");
  });
});

describe("the two strikes of Tinglestripe (§8.6)", () => {
  it("makes the bigger one at long range, and never the smaller one up close", () => {
    const at = (range: "close" | "long") => {
      const r = striking(
        (s) => attach(s, "V1", "t", "Tinglestripe", { statics: { superiorVersion: true } }),
        range,
      );
      expect(offered(r.engine, "ability:Tinglestripe:t:strike:superior")).toBe(true);
      return r;
    };
    const far = at("long");
    expect(answer(far.state, far.engine)).toBe("ability:Tinglestripe:t:strike");
    // Up close a weapon's strike ties with the hand strike, as any gun's does.
    const near = at("close");
    expect(answer(near.state, near.engine)).not.toBe("ability:Tinglestripe:t:strike:superior");
  });
});

describe("a strike that only ends the combat (Autonomic Mastery superior, §8.7)", () => {
  const PLAY = "play:Autonomic Mastery:superior";
  const at = (mine: number, strength: number, theirs = 7): string => {
    const { state, engine } = striking((s) => {
      must(s, "V1").disciplines = { dom: "superior" };
      Object.assign(must(s, "M"), { capacity: 7, strength, blood: theirs });
      must(s, "V1").blood = mine;
      give(s, "Alice", "Autonomic Mastery");
    });
    expect(offered(engine, PLAY)).toBe(true);
    return answer(state, engine);
  };
  it("is for a vampire who stands after one more strike and not after two", () => {
    expect(at(4, 3)).toContain(PLAY);
    expect(at(8, 1)).toBe("strike:hand");
    // On 3 blood it mends all 3 and stands at 0 (p. 31); on 2 it doesn't.
    expect(at(3, 3)).toContain(PLAY);
    expect(at(2, 3)).toBe("strike:hand");
    // One hand strike ends it.
    expect(at(4, 3, 0)).toBe("strike:hand");
  });
});

describe("a drain ordered against a steal (Darkness Within, §8.7)", () => {
  /** `player`'s vampire has drained; the other one steals while it's full. */
  const asked = (player: "V1" | "M"): string => {
    const thief = player === "V1" ? "M" : "V1";
    const { state, engine } = board((s) => {
      must(s, player).disciplines = { obt: "basic" };
      must(s, thief).disciplines = { tha: "superior" };
      must(s, thief).blood = 8;
      give(s, player === "V1" ? "Alice" : "Bob", "Darkness Within");
      give(s, player === "V1" ? "Bob" : "Alice", "Theft of Vitae");
      for (const who of ["Alice", "Bob"]) stock(s, who, 3, "Vessel");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "choice:Darkness Within:"), ["block:M", "play:Darkness Within:", "play:Theft of Vitae:superior"]);
    expect(engine.decision()?.seat).toBe("Alice");
    return answer(state, engine);
  };
  it("puts my own last, and a rival's first", () => {
    expect(asked("V1")).toMatch(/:after$/);
    expect(asked("M")).toMatch(/:before$/);
  });
});

/** A named ally of Alice's in play. */
function ally(s: GameState, id: string, name: string): void {
  const e = testRegistry[name]!.allyEntry!("basic");
  seat(s, "Alice").minions.push(makeAlly(id, "Alice", e.life, { name, strength: e.strength, bleedAmount: e.bleed }));
  attach(s, id, id, name, { statics: e.statics ?? {}, tags: e.tags ?? [], controller: "Alice" });
}

describe("allies that help any vampire (§8.8)", () => {
  /** Alice's unlock phase, with Jake and one empty vampire. */
  const jake = (empty: string) => {
    const g = board((s) => {
      ally(s, "jk", "Jake Washington");
      stock(s, "Alice", 3); // with no library, a seat may withdraw (p. 38)
      must(s, empty).blood = 0;
      Object.assign(s.frames[0]!, { phase: "unlock", unlockAbilitiesDone: false });
    });
    drive(g.engine, can(g.engine, `ability:Jake Washington:jk:burnforblood:${empty}`));
    return g;
  };
  it("burns Jake Washington for this seat's own empty vampire only, and gives it all 4", () => {
    const { state, engine } = jake("V1");
    const use = answer(state, engine);
    expect(use).toContain(":burnforblood:V1");
    pick(engine, use);
    expect(answer(state, engine)).toMatch(/:addUpTo:4$/);
    const rival = jake("M");
    expect(answer(rival.state, rival.engine)).not.toContain(":burnforblood:");
  });

  it("unlocks this seat's own vampire with Mylan Horseed, never a rival's", () => {
    const at = (locked: string): string => {
      const { state, engine } = board((s) => {
        ally(s, "my", "Mylan Horseed");
        // Nobody has a bleed to make instead.
        must(s, "my").bledThisTurn = true;
        must(s, "V1").cannotActThisTurn = true;
        Object.assign(must(s, locked), { locked: true, sect: "sabbat" });
      });
      expect(offered(engine, `act:Mylan Horseed:my:granted:my:unlock:${locked}`)).toBe(true);
      return answer(state, engine);
    };
    expect(at("V1")).toContain(":unlock:V1");
    expect(at("M")).not.toContain(":unlock:");
  });
});

describe("votes, and what they leave behind (§8.9)", () => {
  it("puts Political Struggle on a rival's titled vampire", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").clan = "Lasombra";
      // Nothing to bleed for: he has bled.
      must(s, "V1").bledThisTurn = true;
      must(s, "N").title = "prince";
      give(s, "Alice", "Political Struggle");
    });
    expect(ids(engine).filter((o) => o.startsWith("play:Political Struggle"))).toHaveLength(3);
    expect(answer(state, engine)).toContain("play:Political Struggle:basic:V1:N:");
  });

  /** Alice's V1 has had a referendum passed or failed around `crypt`. */
  const after = (who: string, crypt: string) => {
    const g = board((s) => {
      for (const x of s.seats) x.pool = 30;
      asVampire(s, who, crypt);
      must(s, who).blood = 3;
      stock(s, "Alice", 3);
      give(s, "Alice", "Anarchist Uprising");
    });
    pick(g.engine, "play:Anarchist Uprising");
    return g;
  };

  it("takes Alvaro's blood", () => {
    const { state, engine } = after("M", "Alvaro, The Scion of Angelica (G2)");
    drive(engine, can(engine, "choice:Alvaro"));
    expect(answer(state, engine)).toMatch(/:gainAbstained:gain$/);
  });

  it("takes Antonio's free unlock", () => {
    const { state, engine } = after("V1", "Antonio Delgado (G2)");
    drive(engine, can(engine, "unlock:discard:V1"), ["vote:caller:for", "end"]);
    expect(answer(state, engine)).toBe("unlock:discard:V1");
  });
});

describe("cards that name another card or minion (§8.10)", () => {
  /** Alice's V1 has bled, and can use Obtenebration and Potence. */
  const spent: Tweak = (s) => {
    Object.assign(must(s, "V1"), { bledThisTurn: true, clan: "Kiasyd", disciplines: { obt: "basic", pot: "basic" } });
  };
  const place = (s: GameState, who: string, id: string): void => {
    seat(s, who).permanents.push({
      card: { id, name: "Elder Library" }, locked: false, usedThisPhase: false, statics: {}, tags: ["location"],
    });
  };

  it("chooses a vampire that can act for Blind Spot, and bars a minion that can block", () => {
    const g = board((s) => {
      Object.assign(s.frames[0]!, { phase: "master", masterActionsLeft: 1 });
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2", locked: true });
      must(s, "W").locked = true;
      give(s, "Alice", "Blind Spot");
    });
    expect(offered(g.engine, "play:Blind Spot:-:V2:")).toBe(true);
    expect(answer(g.state, g.engine)).toContain("play:Blind Spot:-:V1:");
    pick(g.engine, "play:Blind Spot:-:V1:");
    expect(offered(g.engine, "choice:Blind Spot:Alice-h0:prePlayPick:W")).toBe(true);
    must(g.state, "M").capacity = 5;
    expect(answer(g.state, g.engine)).toMatch(/:prePlayPick:(M|A)$/);
  });

  it("never hurts its own minion with Shadow Twin, and takes the kill", () => {
    const { state, engine } = board((s) => {
      spent(s);
      seat(s, "Bob").minions.push(makeAlly("A", "Bob", 1));
      give(s, "Alice", "Shadow Twin");
    });
    expect(offered(engine, "play:Shadow Twin:basic:V1:V1:")).toBe(true);
    expect(answer(state, engine)).toContain("play:Shadow Twin:basic:V1:A:");
  });

  it("never burns its own location with Goblinism", () => {
    const play = (...who: string[]): string => {
      const { state, engine } = board((s) => {
        spent(s);
        for (const w of who) place(s, w, `lib-${w}`);
        give(s, "Alice", "Goblinism");
      });
      expect(offered(engine, "play:Goblinism:basic:V1:pot:lib-")).toBe(true);
      return answer(state, engine);
    };
    expect(play("Alice")).not.toContain("play:Goblinism");
    expect(play("Bob")).toContain("play:Goblinism:basic:V1:pot:lib-Bob:");
  });
});

describe("masters that reach into the kernel (§8.11)", () => {
  const masterPhase = (s: GameState): void => {
    Object.assign(s.frames[0]!, { phase: "master", masterActionsLeft: 1 });
  };

  it("hunts a rival's vampire that has blood when Legacy of Caine leaves no other hunt", () => {
    const { state, engine } = board((s) => {
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
      attach(s, "V1", "legacy", "Legacy of Caine", { controller: "Bob" });
      must(s, "V1").blood = 0;
      must(s, "M").blood = 0;
      must(s, "W").blood = 0;
    });
    expect(ids(engine).filter((o) => o.includes(":stealhunt:V1:"))).toHaveLength(4);
    expect(answer(state, engine)).toContain(":stealhunt:V1:N");
  });

  it("poisons a rival who can play Vicissitude, the smaller one first, and never its own vampire", () => {
    const poison = (who: string[]): string => {
      const { state, engine } = board((s) => {
        masterPhase(s);
        for (const id of who) Object.assign(must(s, id), { clan: "Tzimisce", disciplines: { vic: "basic" } });
        give(s, "Alice", "Vicissitude Poisoning");
      });
      expect(ids(engine).filter((o) => o.startsWith("play:Vicissitude Poisoning"))).toHaveLength(who.length);
      return answer(state, engine);
    };
    expect(poison(["V1"])).not.toContain("play:");
    expect(poison(["V1", "M", "N"])).toContain("play:Vicissitude Poisoning:-:N:");
  });

  it("contests the prey's location first with Political Seizure", () => {
    const { state, engine } = board((s) => {
      masterPhase(s);
      seat(s, "Alice").pool = 25;
      for (const [who, name] of [["Carol", "Elder Library"], ["Bob", "Channel 10"]] as const) {
        seat(s, who).permanents.push({
          card: { id: `lib-${who}`, name }, locked: false, usedThisPhase: false, statics: {}, tags: ["location"],
        });
      }
      give(s, "Alice", "Political Seizure");
    });
    expect(ids(engine).filter((o) => o.startsWith("play:Political Seizure"))).toHaveLength(2);
    expect(answer(state, engine)).toContain("play:Political Seizure:-:lib-Bob:");
  });
});

describe("a block cost that lands mid-attempt: pay, or resign (docs/block-tax-design.md §3)", () => {
  /** `who` is attempting to block, and the card is played. "choice:…:pay" or
   *  "choice:…:resign". */
  const asked = (act: string, card: string, who: string, tweak: Tweak = () => {}): string => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { obt: "superior", pot: "basic" };
      must(s, "V1").blood = 5;
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 1));
      give(s, "Alice", card);
      attach(s, "M", "sb", "Sport Bike", { statics: { intercept: 3 } });
      tweak(s);
    });
    pick(engine, act);
    drive(engine, () => state.frames.at(-1)?.kind === "blockAttempt", [`block:${who}`]);
    drive(engine, can(engine, `play:${card}`));
    pick(engine, `play:${card}:${card === "Tenebrous Form" ? "superior" : "basic"}`);
    drive(engine, can(engine, `choice:${card}`));
    expect(engine.decision()!.seat).toBe("Bob");
    return answer(state, engine).split(":").at(-1)!;
  };
  const TENEBROUS = "Tenebrous Form";

  it("pays to stop a bleed, even with the last blood", () => {
    expect(asked("bleed:V1", TENEBROUS, "M")).toBe("pay");
    expect(asked("bleed:V1", TENEBROUS, "M", (s) => void (must(s, "M").blood = 1))).toBe("pay");
  });

  it("resigns when the block would fail anyway", () => {
    expect(asked("bleed:V1", TENEBROUS, "M", (s) => void (must(s, "M").attached = []))).toBe("resign");
  });

  it("doesn't pay to stop a hunt, its last blood least of all", () => {
    expect(asked("hunt:V1", TENEBROUS, "M")).toBe("resign");
    expect(asked("hunt:V1", TENEBROUS, "M", (s) => void (must(s, "M").blood = 1))).toBe("resign");
  });

  it("never pays an ally's last life", () => {
    expect(asked("bleed:V1", "Unthinkable Humiliation", "AL")).toBe("resign");
  });
});

describe("burning a Darksight (§8.4)", () => {
  /** V1 has bled; `bearer` carries the card. */
  const on = (bearer: string): string => {
    const { state, engine } = board((s) => {
      must(s, "V1").bledThisTurn = true;
      attach(s, bearer, "dk", "Darksight", {
        controller: "Bob",
        statics: { stealthWhenBleeding: { amount: -1, vampire: "M", seat: "Bob" } },
      });
    });
    expect(engine.decision()!.options.some((o) => o.kind === "useEntryAction" && o.source === "dk")).toBe(true);
    return answer(state, engine);
  };
  it("is worth an action on this seat's own minion, and never on a rival's", () => {
    expect(on("V1")).toContain(":dk:");
    expect(on("N")).not.toContain(":dk:");
  });
});
