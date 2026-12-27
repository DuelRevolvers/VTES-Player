/**
 * Bundle K, wave K1: the Laibon openings and the wave's ten cards
 * (docs/laibon-design.md §0.1, §1, §8): Tatu Sawosa (201349), Amavi (200066),
 * Batsheva (200176), Cesewayo (200262), Aren (200130), Nangila Were (201036),
 * Khalu (200779), The Parthenon (101355), Enforcer (100642), and Ancestor's
 * Insight (100062). Also three built cards that a Laibon brings to life:
 * Uncontrolled Impulse, Base Hunting Ground, and Abombwe.
 *
 * In every fixture it is Alice's turn; her prey is Bob, and her predator is
 * Carol.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  CLANS, currentBleed, currentStealth, DISCIPLINES, disciplinesOf, effectiveTitle, handSizeOf,
} from "../../src/engine/index.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, drive, events, give, ids, intoCombat, must, offered, pending, pick, seat,
  stock, taken,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

const TATU = "Tatu Sawosa (G4)";
const AMAVI = "Amavi (G4)";
const BATSHEVA = "Batsheva (G4)";
const CESEWAYO = "Cesewayo (G4)";
const AREN = "Aren, Priest of Eshu (G4)";
const NANGILA = "Nangila Were (G4)";
const KHALU = "Khalu (G3)";

type Tweak = (s: GameState) => void;

/** Seat a minion as a vampire card prints it, at full blood, with its ability
 *  if it has one. */
const printed = (minion: string, id: number): Tweak => (s) => {
  const c = importCryptCard(id);
  Object.assign(must(s, minion), {
    name: c.name, clan: c.clan, sect: c.sect, title: c.title, capacity: c.capacity, blood: c.capacity,
    disciplines: c.disciplines,
  });
  if (testRegistry[c.name]?.cryptEntry) asVampire(s, minion, c.name);
};
const turnOf = (state: GameState) => {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};
const actionOf = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "combat");
const inMaster: Tweak = (s) => void Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });

// ---------------------------------------------------------------------------
// The openings
// ---------------------------------------------------------------------------

describe("the openings (§0.1)", () => {
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;
  const LEGACIES = ["Akunanse", "Guruhi", "Ishtarri", "Osebo"];

  /** The 26 that print "Laibon." or "Laibon magaji." and nothing more. */
  const FREE: Record<number, string> = {
    201302: "Sobayifa (G3)",
    200884: "Lumumba (G4)",
    200468: "Fish (G4)",
    200472: "Fode Kourouma (G4)",
    201414: "Urenna Bunu (G4)",
    200602: "Honorine Ateba (G4)",
    200772: "Kenyatta (G4)",
    201399: "Ubende (G4)",
    200009: "Abu Nuwasi (G4)",
    200413: "Elizabeth Conde (G4)",
    201091: "Panya, The Wicked (G4)",
    200645: "Ismitta (G4)",
    200996: "Misrak (G4)",
    201419: "Uzoma (G4)",
    200600: "Homa (G4)",
    200621: "Idrissa (G4)",
    200747: "Kamaria (G4)",
    201234: "Sanjo (G3)",
    200353: "Dolie (G4)",
    200977: "Meno Ngari (G4)",
    200576: "Hasani (G4)",
    201050: "Nestor Kaba (G4)",
    201303: "Socrate Cidibe (G4)",
    200543: "Guedado (G4)",
    200748: "Kamau Jafari (G4)",
    201392: "Tsunda (G4)",
  };
  /** Laibon with an ability that a K wave built; each wave adds its own. */
  const BUILT = [
    201349, 200066, 200176, 200262, 200130, 201036, 200779, // K1
    201277, 200703, 200493, // K2
    201402, 201401, 200749, // K4
  ];

  const crypt = Object.values(reg.entries)
    .map((e) => e.card)
    .filter((c) => c.kind === "crypt");

  it("opens Guruhi, Osebo, and Akunanse 3 and 4, and Ishtarri 4", () => {
    expect(open).toContainEqual({ clan: "Guruhi", groups: [3, 4] });
    expect(open).toContainEqual({ clan: "Osebo", groups: [3, 4] });
    expect(open).toContainEqual({ clan: "Akunanse", groups: [3, 4] });
    expect(open).toContainEqual({ clan: "Ishtarri", groups: [4] });
    expect(cryptGroups).not.toHaveProperty("excludeSects");
  });

  it("admits exactly the 26 that print no ability and the ones built, and deals each as a Laibon", () => {
    expect(Object.keys(FREE)).toHaveLength(26);
    const laibon = crypt.filter((c) => importCryptCard(c.id).sect === "laibon");
    expect(laibon.map((c) => c.id).sort()).toEqual([...Object.keys(FREE).map(Number), ...BUILT].sort());
    for (const [id, name] of Object.entries(FREE)) {
      const c = importCryptCard(Number(id));
      expect(c.name, id).toBe(name);
      expect(c.cardText.trim(), name).toMatch(/^Laibon( magaji)?\.$/);
    }
    // Nobody else came in with the four clans.
    expect(crypt.filter((c) => LEGACIES.includes(c.clan) && importCryptCard(c.id).sect !== "laibon")).toEqual([]);
    for (const id of BUILT) expect(reg.entries[id]?.supported, String(id)).toBe(true);
  });

  it("keeps out the Laibon whose abilities aren't built", () => {
    const names = crypt.map((c) => c.name);
    expect(names.filter((n) => /^(Adhiambo|Demdemeh|Olugbenga|Onaedo|Otieno|Wamukota)\b/.test(n))).toEqual([]);
  });

  it("adds the clans and the two Disciplines that a card can name", () => {
    for (const clan of LEGACIES) expect(CLANS).toContain(clan);
    expect(DISCIPLINES).toEqual(expect.arrayContaining(["abo", "spi"]));
  });

  it("gives a magaji 2 votes, from the printed line", () => {
    const { state } = board(printed("V1", 201399));
    expect(effectiveTitle(must(state, "V1"))).toBe("magaji");
  });
});

// ---------------------------------------------------------------------------
// Statics
// ---------------------------------------------------------------------------

describe("Tatu Sawosa (201349) and Amavi (200066): a flat +1", () => {
  const strike = (cryptName: string | null): number => {
    const { state, engine } = intoCombat((s) => {
      if (cryptName) asVampire(s, "V1", cryptName);
    });
    drive(engine, () => taken(state, "M").length > 0);
    return taken(state, "M")[0]![0];
  };
  const bleed = (cryptName: string | null): number => {
    const { state, engine } = board((s) => {
      if (cryptName) asVampire(s, "V1", cryptName);
    });
    pick(engine, "bleed:V1");
    return currentBleed(state, actionOf(state));
  };

  it("Tatu strikes for 2 and bleeds for 1", () => {
    expect([strike(TATU), bleed(TATU)]).toEqual([2, 1]);
  });
  it("Amavi bleeds for 2 and strikes for 1", () => {
    expect([strike(AMAVI), bleed(AMAVI)]).toEqual([1, 2]);
  });
  it("the control: a vampire with neither", () => {
    expect([strike(null), bleed(null)]).toEqual([1, 1]);
  });
});

describe("Batsheva (200176): +1 strength in combat with a Tzimisce", () => {
  /** What V1's hand strike does to M, a vampire of this clan. */
  const strike = (clan: string): number => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", BATSHEVA);
      must(s, "M").clan = clan;
    });
    drive(engine, () => taken(state, "M").length > 0);
    return taken(state, "M")[0]![0];
  };
  it("strikes a Tzimisce for 2", () => {
    expect(strike("Tzimisce")).toBe(2);
  });
  it("NEGATIVE: strikes anyone else for 1", () => {
    expect(strike("Lasombra")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Cesewayo
// ---------------------------------------------------------------------------

describe("Cesewayo (200262): 1 blood for +1 intercept, once each action", () => {
  const BUY = `ability:${CESEWAYO}:M:interceptForBlood`;
  /** V1 hunts at 1 stealth, plus `more`, and M attempts to block. */
  const block = (more = 0, tweak: Tweak = () => {}) => {
    const r = board((s) => {
      asVampire(s, "M", CESEWAYO);
      if (more > 0) attach(s, "V1", "lent", "Double Deuce", { statics: { stealth: more } });
      tweak(s);
    });
    pick(r.engine, "hunt:V1");
    drive(r.engine, can(r.engine, "block:M"));
    pick(r.engine, "block:M");
    return r;
  };

  it("burns 1 blood, and the block succeeds", () => {
    const { state, engine } = block();
    drive(engine, can(engine, BUY));
    pick(engine, BUY);
    expect(blood(state, "M")).toBe(6);
    drive(engine, () => state.frames.some((f) => f.kind === "combat"));
  });

  it("NEGATIVE: a second time in the same action, or when no intercept is needed", () => {
    const twice = block(1);
    drive(twice.engine, can(twice.engine, BUY));
    pick(twice.engine, BUY);
    const seen: string[] = [];
    drive(twice.engine, () => {
      seen.push(...ids(twice.engine));
      return over(twice.state)();
    });
    expect(seen.filter((i) => i.startsWith(BUY))).toEqual([]);

    const plain = board((s) => asVampire(s, "M", CESEWAYO));
    pick(plain.engine, "bleed:V1");
    const asked: string[] = [];
    drive(plain.engine, () => {
      asked.push(...ids(plain.engine));
      return over(plain.state)();
    }, ["block:M"]);
    expect(asked).toContain("block:M");
    expect(asked.filter((i) => i.startsWith(BUY))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Aren
// ---------------------------------------------------------------------------

describe("Aren (200130): stealth on political actions, and a price on votes against", () => {
  const CALL = "Anarchist Uprising";
  const ref = (s: GameState) => s.frames.find((f) => f.kind === "referendum");
  const polls = (s: GameState, engine: VtesEngine, who: string) => (): boolean => {
    const f = ref(s);
    return f?.kind === "referendum" && f.step === "polling" && at(engine, who, "referendum.polling")();
  };
  const prince: Partial<ReturnType<typeof must>> = { title: "prince", sect: "camarilla", blood: 5, capacity: 5 };
  /** V1 calls a referendum. Bob's M votes against and Carol's N for. */
  const vote = (aren: string) => {
    const { state, engine } = board((s) => {
      for (const x of s.seats) x.pool = 30;
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      asVampire(s, aren, AREN);
      Object.assign(must(s, "M"), prince);
      Object.assign(must(s, "N"), prince);
      give(s, "Alice", CALL);
    });
    pick(engine, `play:${CALL}:basic:V1`);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    const stealth = currentStealth(state, actionOf(state).actionId);
    drive(engine, polls(state, engine, "Bob"), ["terms:"]);
    pick(engine, "vote:M:against");
    drive(engine, polls(state, engine, "Carol"));
    pick(engine, "vote:N:for");
    // Nothing is due while the polls are open.
    expect([blood(state, "M"), blood(state, "N")]).toEqual([5, 5]);
    drive(engine, () => ref(state) === undefined);
    return { stealth, left: [blood(state, "M"), blood(state, "N")] };
  };

  it("adds 1 stealth, and the vampire that voted against burns 1 blood at the tally", () => {
    const his = vote("V1");
    const other = vote("V2");
    expect(his.stealth - other.stealth).toBe(1);
    expect(his.left).toEqual([4, 5]);
    // NEGATIVE: his controller's other vampire calls it.
    expect(other.left).toEqual([5, 5]);
  });

  it("NEGATIVE: no stealth on a bleed", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", AREN));
    pick(engine, "bleed:V1");
    expect(currentStealth(state, actionOf(state).actionId)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Nangila Were
// ---------------------------------------------------------------------------

describe("Nangila Were (201036): a rush, and a larger hand while she's ready", () => {
  it("can enter combat with any ready minion of another Methuselah, and none of her own", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", NANGILA);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 1), makeMinion("TORP", "Bob", { inTorpor: true }));
    });
    expect(ids(engine).filter((o) => o.startsWith("act:")).sort()).toEqual(
      ["AL", "M", "N", "W"].map((t) => `act:${NANGILA}:V1:${t}`),
    );
    pick(engine, `act:${NANGILA}:V1:M`);
    expect(actionOf(state)).toMatchObject({ directed: true, target: "Bob" });
    drive(engine, () => state.frames.some((f) => f.kind === "combat"));
  });

  it("raises only her controller's hand size, and not from torpor", () => {
    const size = (tweak: Tweak = () => {}): number[] => {
      const { state } = board((s) => {
        asVampire(s, "V1", NANGILA);
        tweak(s);
      });
      return ["Alice", "Bob", "Carol"].map((who) => handSizeOf(state, who));
    };
    expect(size()).toEqual([8, 7, 7]);
    expect(size((s) => void (must(s, "V1").inTorpor = true))).toEqual([7, 7, 7]);
  });
});

// ---------------------------------------------------------------------------
// Khalu
// ---------------------------------------------------------------------------

describe("Khalu (200779): 5 blood to cancel a predator's or prey's minion card", () => {
  const cancel = (minion: string): string => `ability:${KHALU}:${minion}:cancelMinionCard`;
  /** Alice bleeds with V1 and plays Conditioning; `minion` is Khalu. */
  const conditioning = (minion: string, tweak: Tweak = () => {}, first: Tweak = () => {}) => {
    const r = board((s) => {
      first(s);
      asVampire(s, minion, KHALU);
      Object.assign(must(s, minion), { blood: 7, capacity: 7 });
      must(s, "V1").disciplines = { dom: "basic" };
      give(s, "Alice", "Conditioning");
      stock(s, "Alice", 3, "Blood Doll");
      tweak(s);
    });
    pick(r.engine, "bleed:V1");
    drive(r.engine, can(r.engine, "play:Conditioning"));
    pick(r.engine, "play:Conditioning");
    return r;
  };
  /** Everything offered until the card on the stack is off it. */
  const offers = (state: GameState, engine: VtesEngine): string[] => {
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...ids(engine));
      return pending(state) === undefined;
    });
    return seen.filter((i) => i.startsWith(`ability:${KHALU}`));
  };

  it("cancels his predator's card: 5 blood, no effect, and its cost isn't paid", () => {
    const { state, engine } = conditioning("M");
    // Conditioning's blood is paid as it's played, and comes back.
    expect(blood(state, "V1")).toBe(6);
    drive(engine, can(engine, cancel("M")));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, cancel("M"));
    expect(blood(state, "M")).toBe(2);
    drive(engine, () => pending(state) === undefined);
    expect(currentBleed(state, actionOf(state))).toBe(1);
    expect(blood(state, "V1")).toBe(7);
    // It was still played, and it's replaced.
    expect(seat(state, "Alice").ashHeap?.map((c) => c.name)).toContain("Conditioning");
    expect(seat(state, "Alice").hand.map((c) => c.name)).toEqual(["Blood Doll"]);
  });

  it("the control: uncanceled, the bleed is bigger", () => {
    const { state, engine } = conditioning("M");
    drive(engine, () => pending(state) === undefined);
    expect(currentBleed(state, actionOf(state))).toBeGreaterThan(1);
  });

  it("cancels his prey's card, from torpor and while locked [LSJ 20011022]", () => {
    // Carol's prey is Alice.
    const { state, engine } = conditioning("N", (s) => void Object.assign(must(s, "N"), { inTorpor: true, locked: true }));
    expect(offers(state, engine)).toEqual([cancel("N")]);
  });

  it("cancels an action card, and the minion that played it doesn't lock (p. 16)", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", KHALU);
      must(s, "V1").disciplines = { pot: "superior" };
      give(s, "Alice", "Preternatural Strength");
    });
    pick(engine, "play:Preternatural Strength:superior");
    drive(engine, can(engine, cancel("M")));
    pick(engine, cancel("M"));
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(must(state, "V1")).toMatchObject({ locked: false, blood: 7 });
    expect(must(state, "V1").attached).toEqual([]);
  });

  it("NEGATIVE: with 4 blood, or on his own controller's card", () => {
    const poor = conditioning("M", (s) => void (must(s, "M").blood = 4));
    expect(offers(poor.state, poor.engine)).toEqual([]);
    const own = conditioning("V2", undefined, (s) => void seat(s, "Alice").minions.push(makeMinion("V2", "Alice")));
    expect(offers(own.state, own.engine)).toEqual([]);
  });

  it("NEGATIVE: on a card of a Methuselah who is neither", () => {
    // Alice → Bob → Dave → Carol: Dave is neither her prey nor her predator.
    const { state, engine } = conditioning("DV", undefined, (s) => {
      s.seats.splice(2, 0, { ...structuredClone(seat(s, "Carol")), id: "Dave", minions: [makeMinion("DV", "Dave")] });
    });
    expect(offers(state, engine)).toEqual([]);
  });

  it("NEGATIVE: on a master card", () => {
    const { state, engine } = board((s) => {
      inMaster(s);
      asVampire(s, "M", KHALU);
      give(s, "Alice", "Blood Doll");
    });
    pick(engine, "play:Blood Doll");
    expect(pending(state)?.isMaster).toBe(true);
    expect(offers(state, engine)).toEqual([]);
  });

  describe("the bot", () => {
    const answer = (pool: number, card = "Conditioning"): string => {
      const { state, engine } = board((s) => {
        asVampire(s, "M", KHALU);
        Object.assign(must(s, "V1"), { disciplines: { dom: "basic", pot: "superior" } });
        give(s, "Alice", card);
        seat(s, "Bob").pool = pool;
      });
      if (card === "Conditioning") pick(engine, "bleed:V1");
      drive(engine, can(engine, `play:${card}`));
      pick(engine, `play:${card}`);
      drive(engine, can(engine, cancel("M")));
      const dp = engine.decision()!;
      return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
    };
    it("pays to survive a bleed, and keeps the blood otherwise", () => {
      expect(answer(3)).toBe(cancel("M"));
      expect(answer(20)).toBe("pass");
      expect(answer(3, "Preternatural Strength")).toBe("pass");
    });
  });
});

// ---------------------------------------------------------------------------
// The Parthenon
// ---------------------------------------------------------------------------

describe("The Parthenon (101355): lock it for +1 master phase action", () => {
  const LOCK = "ability:The Parthenon:tp:lockForMasterAction";
  const inPlay = (who = "Alice", locked = false): Tweak => (s) =>
    void seat(s, who).permanents.push({
      card: { id: "tp", name: "The Parthenon" },
      locked,
      usedThisPhase: false,
      statics: {},
      tags: [...testRegistry["The Parthenon"]!.permanentTags!],
    });
  const master = (...tweaks: Tweak[]) =>
    board((s) => {
      inMaster(s);
      give(s, "Alice", "Blood Doll", "Blood Doll");
      stock(s, "Alice", 4);
      for (const t of tweaks) t(s);
    });

  it("costs 2 pool, and is a unique location", () => {
    const { state, engine } = board((s) => {
      inMaster(s);
      give(s, "Alice", "The Parthenon");
    });
    pick(engine, "play:The Parthenon");
    drive(engine, () => pending(state) === undefined);
    expect(seat(state, "Alice").pool).toBe(8);
    expect(seat(state, "Alice").permanents[0]?.tags).toContain("location");
    expect(testRegistry["The Parthenon"]!.isUnique).toBe(true);
    // It can lock on the turn it comes in: its own action is given back.
    pick(engine, "ability:The Parthenon:");
    expect(turnOf(state).masterActionsLeft).toBe(1);
  });

  it("locks the card, not a minion, for one more master card, once", () => {
    const { state, engine } = master(inPlay());
    pick(engine, "play:Blood Doll");
    drive(engine, at(engine, "Alice", "turn.master"));
    expect(offered(engine, "play:Blood Doll")).toBe(false);
    pick(engine, LOCK);
    expect(seat(state, "Alice").permanents.find((p) => p.card.id === "tp")?.locked).toBe(true);
    expect(must(state, "V1").locked).toBe(false);
    expect(offered(engine, "play:Blood Doll")).toBe(true);
    expect(offered(engine, LOCK)).toBe(false);
  });

  it("NEGATIVE: not while it's locked, in the minion phase, or in another Methuselah's turn", () => {
    expect(offered(master(inPlay("Alice", true)).engine, LOCK)).toBe(false);
    expect(offered(board(inPlay()).engine, LOCK)).toBe(false);
    const bobs = master(inPlay("Bob"));
    const seen: string[] = [];
    drive(bobs.engine, () => {
      seen.push(...ids(bobs.engine));
      return bobs.engine.decision()?.window === "turn.minion";
    });
    expect(seen).not.toContain(LOCK);
  });

  it("the bot locks it for a master card with no action left, and not without one", () => {
    const answer = (...cards: string[]): string => {
      const { state, engine } = board((s) => {
        Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 0 });
        inPlay()(s);
        give(s, "Alice", ...cards);
      });
      drive(engine, can(engine, LOCK));
      const dp = engine.decision()!;
      return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
    };
    expect(answer("Blood Doll")).toBe(LOCK);
    expect(answer()).not.toBe(LOCK);
  });
});

// ---------------------------------------------------------------------------
// Enforcer
// ---------------------------------------------------------------------------

describe("Enforcer (100642): +1 strength for the acting Osebo", () => {
  const PLAY = "play:Enforcer:basic:V1";
  const osebo = (...tweaks: Tweak[]) =>
    board((s) => {
      must(s, "V1").clan = "Osebo";
      give(s, "Alice", "Enforcer");
      for (const t of tweaks) t(s);
    });
  const strike = (state: GameState, engine: VtesEngine): number => {
    must(state, "V1").locked = false;
    pick(engine, "bleed:V1");
    drive(engine, () => taken(state, "M").length > 0, ["block:M"]);
    return taken(state, "M")[0]![0];
  };

  it("is a +1 stealth action that lands on him, and he strikes for 2", () => {
    const { state, engine } = osebo();
    pick(engine, PLAY);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect(actionOf(state).directed).toBe(false);
    expect(currentStealth(state, actionOf(state).actionId)).toBe(1);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual(["Enforcer"]);
    expect(strike(state, engine)).toBe(2);
  });

  it("gives nothing to a bearer who is no Osebo: \"this Osebo\"", () => {
    const { state, engine } = osebo();
    pick(engine, PLAY);
    drive(engine, at(engine, "Alice", "turn.minion"));
    must(state, "V1").clan = "Guruhi";
    expect(strike(state, engine)).toBe(1);
  });

  it("NEGATIVE: not for another clan, and not a second one", () => {
    expect(offered(osebo((s) => void (must(s, "V1").clan = "Guruhi")).engine, PLAY)).toBe(false);
    expect(offered(osebo((s) => void attach(s, "V1", "e0", "Enforcer", { tags: ["Enforcer"] })).engine, PLAY)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Ancestor's Insight
// ---------------------------------------------------------------------------

describe("Ancestor's Insight (100062): a bleed, 1 smaller or 1 bigger", () => {
  const NAME = "Ancestor's Insight";
  /** V1 bleeds Bob. `who` holds the card, and `minion` is what it plays. */
  const bleed = (who: string, minion: string, level: "basic" | "superior", sect = "laibon", action = "bleed:V1") => {
    const r = board((s) => {
      Object.assign(must(s, minion), { sect, disciplines: { aus: level } });
      give(s, who, NAME);
    });
    pick(r.engine, action);
    const seen: string[] = [];
    drive(r.engine, () => {
      seen.push(...ids(r.engine));
      return over(r.state)();
    });
    return seen.filter((i) => i.startsWith(`play:${NAME}`)).map((i) => i.split(":")[2]);
  };
  const played = (who: string, minion: string, level: "basic" | "superior") => {
    const r = board((s) => {
      Object.assign(must(s, minion), { sect: "laibon", disciplines: { aus: level } });
      give(s, who, NAME, NAME);
      stock(s, who, 2);
    });
    pick(r.engine, "bleed:V1");
    drive(r.engine, can(r.engine, `play:${NAME}`));
    pick(r.engine, `play:${NAME}`);
    drive(r.engine, () => pending(r.state) === undefined);
    return r;
  };

  it("[aus] reduces a bleed against you by 1", () => {
    const { state } = played("Bob", "M", "basic");
    expect(currentBleed(state, actionOf(state))).toBe(0);
  });

  it("[AUS] adds 1 to your own bleed, and is limited: no second one", () => {
    const { state, engine } = played("Alice", "V1", "superior");
    expect(currentBleed(state, actionOf(state))).toBe(2);
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...ids(engine));
      return over(state)();
    });
    expect(seen.filter((i) => i.startsWith(`play:${NAME}`))).toEqual([]);
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("NEGATIVE: each line has its own role, and each needs a Laibon", () => {
    // [aus] is no modifier, and [AUS] no reaction.
    expect(bleed("Alice", "V1", "basic")).toEqual([]);
    expect(new Set(bleed("Bob", "M", "superior"))).toEqual(new Set(["basic"]));
    expect(new Set(bleed("Alice", "V1", "superior"))).toEqual(new Set(["superior"]));
    expect(bleed("Bob", "M", "superior", "camarilla")).toEqual([]);
    expect(bleed("Alice", "V1", "superior", "camarilla")).toEqual([]);
  });

  it("NEGATIVE: not for a bleed against somebody else, and not on a hunt", () => {
    expect(bleed("Carol", "N", "basic")).toEqual([]);
    expect(bleed("Alice", "V1", "superior", "laibon", "hunt:V1")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Built cards that had nobody to use them
// ---------------------------------------------------------------------------

describe("cards that a real Laibon brings to life", () => {
  it("Uncontrolled Impulse: Abu Nuwasi, an Ishtarri, gets +2 stealth", () => {
    const { state, engine } = board((s) => {
      printed("V1", 200009)(s);
      give(s, "Alice", "Uncontrolled Impulse");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Uncontrolled Impulse"), ["block:M"]);
    pick(engine, "play:Uncontrolled Impulse");
    drive(engine, () => pending(state) === undefined);
    expect(currentStealth(state, actionOf(state).actionId)).toBe(2);
  });

  it("Base Hunting Ground: Misrak, an Osebo, gains a blood in the unlock phase", () => {
    const { state, engine } = board((s) => {
      printed("V1", 200996)(s);
      // One short of his capacity of 2.
      must(s, "V1").blood = 1;
      Object.assign(turnOf(s), { phase: "unlock", unlockDone: false, unlockAbilitiesDone: false });
      seat(s, "Alice").permanents.push({
        card: { id: "bh", name: "Base Hunting Ground" }, locked: false, usedThisPhase: false, statics: {},
        tags: [...testRegistry["Base Hunting Ground"]!.permanentTags!],
      });
    });
    drive(engine, can(engine, "ability:Base Hunting Ground"));
    pick(engine, "ability:Base Hunting Ground");
    expect(events(state, "BloodGained").at(-1)).toMatchObject({ minion: "V1", amount: 1 });
    expect(blood(state, "V1")).toBe(2);
  });

  it("Abombwe: Abu Nuwasi gains the Discipline, and Dolie, who has it at superior, can't take the card", () => {
    const holding = (id: number) =>
      board((s) => {
        inMaster(s);
        printed("V1", id)(s);
        give(s, "Alice", "Abombwe");
      });
    const { state, engine } = holding(200009);
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBeUndefined();
    pick(engine, "play:Abombwe");
    drive(engine, () => pending(state) === undefined);
    expect(disciplinesOf(must(state, "V1"))["abo"]).toBe("basic");
    const superior = Object.values(reg.entries)
      .map((e) => e.card)
      .find((c) => c.kind === "crypt" && c.clan === "Akunanse" && importCryptCard(c.id).disciplines["abo"] === "superior")!;
    expect(offered(holding(superior.id).engine, "play:Abombwe")).toBe(false);
  });
});
