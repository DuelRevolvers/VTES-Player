/**
 * Any card tables, §12.3: restrictions on an opponent mapped to rules the
 * engine already has (docs/hand-play-design.md §12.3, 0.12.96).
 *
 * A hand vampire's bar on who may block it is read into the statics built
 * cards use: "Allies cannot block <it>" is Libertas's `alliesCannotBlock`,
 * a clan list or a capacity bound is Rexton's `cannotBeBlockedBy`. Both are
 * read by `mayAttemptBlock`, which builds the block options every seat
 * chooses from, so a bot is bound exactly as a person is (it can only
 * choose an offered option). A shape no rule enforces stays refused, with
 * its sentence.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const dealt = (name: string): HandVampireDef => {
  const v = handVampireDef(card(name));
  if ("refused" in v) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};
const refusal = (name: string): string => {
  const v = handVampireDef(card(name));
  if (!("refused" in v)) throw new Error(`${name} was dealt`);
  return v.refused;
};
const cardRefusal = (name: string): string => {
  const v = handCardDef(card(name));
  if (!("refused" in v)) throw new Error(`${name} was dealt`);
  return v.refused;
};

/** Alice's V1 becomes the hand vampire, with the crypt entry its handler
 *  puts on it, as the deal does. Bob, her prey, holds `bob`. */
function handVampireGame(def: HandVampireDef, bob: MinionState[]): VtesEngine {
  const state: GameState = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registryNow = registryFor(state, testRegistry);
  const entry = registryNow[def.name]!.cryptEntry!();
  state.seats[0]!.minions[0] = makeMinion("V1", "Alice", {
    name: def.name,
    attached: [
      {
        card: { id: "V1", name: def.name },
        controller: "Alice",
        owner: "Alice",
        locked: false,
        usedThisPhase: false,
        statics: entry.statics,
        tags: entry.tags,
      },
    ],
  });
  state.seats[1]!.minions = bob;
  return new VtesEngine(state, registryNow);
}

const ids = (dp: DecisionPoint): string[] => dp.options.map((o) => o.id);

/** V1 bleeds Bob; the block options Bob is offered. */
function blockersOffered(engine: VtesEngine): string[] {
  engine.choose("bleed:V1");
  for (let i = 0; i < 100; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    const blocks = ids(dp).filter((id) => id.startsWith("block:"));
    if (blocks.length > 0) {
      expect(dp.seat).toBe("Bob");
      return blocks.sort();
    }
    const answer = ids(dp).find((id) => id === "pass") ?? ids(dp).find((id) => id.endsWith(":hand:done"));
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("Bob was never offered a block");
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader maps a bar on a hand vampire's blockers to a built static", () => {
  it("'Allies cannot block Lord Fianna' is alliesCannotBlock, and leaves the ability", () => {
    const d = dealt("Lord Fianna (G5)");
    expect(d.alliesCannotBlock).toBe(true);
    expect(d.cannotBeBlockedBy).toBeUndefined();
    expect(d.ability).not.toMatch(/cannot block/);
  });

  it("a clan list and a capacity bound are cannotBeBlockedBy", () => {
    expect(dealt("Antoinette Dubois (G4)").cannotBeBlockedBy).toEqual({ clans: ["Toreador", "Toreador antitribu"] });
    expect(dealt("Sha-Ennu (G4)").cannotBeBlockedBy).toEqual({ maxCapacity: 3 });
    expect(dealt("Sha-Ennu (G4)").alliesCannotBlock).toBeUndefined();
  });

  it("NEGATIVE: a term the statics can't check (a title, 'younger') stays refused with its sentence", () => {
    expect(refusal("Ellison Humboldt (G3)")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "Princes cannot block Ellison."`,
    );
    expect(refusal("Aisling Sturbridge (G2)")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "Younger Tremere cannot block Aisling."`,
    );
  });

  it("NEGATIVE: Stanislava's bar is read, but her retainer clause has no rule, so she stays refused", () => {
    // The bar alone would be enforced; "Retainers employed by minions
    // opposing Stanislava in combat lose their abilities" would not be.
    expect(refusal("Stanislava (G2)")).toBe(`taking a card's abilities away has no rule yet: "lose their abilities"`);
  });

  it("NEGATIVE: Midget's 'animal retainers lose their abilities' is refused too (dealt before 0.12.96)", () => {
    expect(refusal("Midget (G3)")).toBe(`taking a card's abilities away has no rule yet: "lose their abilities"`);
  });
});

describe("§12.3 shapes with no rule that fits stay refused, pinned to their reason", () => {
  it("NEGATIVE: Blind Spot's pair is read only in its exact shape (0.13.10); a reworded one stays refused", () => {
    // tests/cards/hand-play-blind-spot.test.ts plays the real card.
    const base = card("Blind Spot");
    const v = handCardDef({ ...base, text: base.text.replace("this turn", "this round") });
    expect("refused" in v && v.refused).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "While the first chosen vampire is acting this round, the other chosen minion cannot block or play reaction cards."`,
    );
  });

  it("Confusion of the Eye: its vote bar is one referendum's, and its other clause has no tool", () => {
    expect(cardRefusal("Confusion of the Eye")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "The acting vampire cannot cast any votes or ballots in this referendum."`,
    );
  });

  // "Cannot act this turn" binds the minion the card becomes, not an
  // opponent: the reason is the missing creation path (§12.10.4, 0.13.08).
  it.each([
    ["Brother in Arms", "it becomes a"],
    ["Create Gargoyle", "it represents a"],
    ["Hatchling", "This card represents a"],
  ])("%s: refused as a card that becomes a minion, not as a restriction", (name, words) => {
    expect(cardRefusal(name)).toBe(`a card that becomes a minion can't be played by hand yet: "${words}"`);
  });

  it("a restriction on an opponent still gives the restriction reason", () => {
    expect(cardRefusal("Confusion of the Eye")).toMatch(/^it restricts an opponent/);
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("the bar is enforced by the block options, for every seat", () => {
  it("'Allies cannot block Lord Fianna': Bob's vampire is offered a block, his ally never is", () => {
    const engine = handVampireGame(dealt("Lord Fianna (G5)"), [
      makeMinion("W", "Bob", { blood: 3 }),
      makeAlly("A1", "Bob", 2),
    ]);
    expect(blockersOffered(engine)).toEqual(["block:W"]);
  });

  it("POSITIVE CONTROL: with no bar, the same ally is offered a block", () => {
    const def = dealt("Lord Fianna (G5)");
    delete def.alliesCannotBlock;
    const engine = handVampireGame(def, [makeMinion("W", "Bob", { blood: 3 }), makeAlly("A1", "Bob", 2)]);
    expect(blockersOffered(engine)).toEqual(["block:A1", "block:W"]);
  });

  it("Sha-Ennu: a capacity-3 vampire can't block, a capacity-4 vampire and an ally can", () => {
    const engine = handVampireGame(dealt("Sha-Ennu (G4)"), [
      makeMinion("W", "Bob", { capacity: 3 }),
      makeMinion("M", "Bob", { capacity: 4 }),
      makeAlly("A1", "Bob", 2),
    ]);
    expect(blockersOffered(engine)).toEqual(["block:A1", "block:M"]);
  });

  it("Antoinette: Toreador and Toreador antitribu can't block; a Brujah and an ally (no clan) can", () => {
    const engine = handVampireGame(dealt("Antoinette Dubois (G4)"), [
      makeMinion("W", "Bob", { clan: "Toreador" }),
      makeMinion("X", "Bob", { clan: "Toreador antitribu" }),
      makeMinion("M", "Bob", { clan: "Brujah" }),
      makeAlly("A1", "Bob", 2),
    ]);
    expect(blockersOffered(engine)).toEqual(["block:A1", "block:M"]);
  });
});

// ---------------------------------------------------------------------------
// Reginald Moore (§12.10.4, question 14)
// ---------------------------------------------------------------------------

/** `def` dealt as `id`, the minion `seatId` holds, with the crypt entry its
 *  handler puts on it, as the deal does. */
function dealAs(state: GameState, def: HandVampireDef, seatId: string, id: string): VtesEngine {
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registryNow = registryFor(state, testRegistry);
  const entry = registryNow[def.name]!.cryptEntry!();
  const s = state.seats.find((x) => x.id === seatId)!;
  const i = s.minions.findIndex((m) => m.id === id);
  s.minions[i] = makeMinion(id, seatId, {
    ...s.minions[i],
    name: def.name,
    clan: def.clan,
    attached: [
      {
        card: { id, name: def.name },
        controller: seatId,
        owner: seatId,
        locked: false,
        usedThisPhase: false,
        statics: entry.statics,
        tags: entry.tags,
      },
    ],
  });
  return new VtesEngine(state, registryNow);
}

describe("Reginald Moore: a clan bar on his blocks and his rushes, and strength against that clan", () => {
  const reginald = (): HandVampireDef => dealt("Reginald Moore (G4)");

  it("the reader takes both sentences into clanFoes and leaves no ability", () => {
    expect(reginald().clanFoes).toEqual({ clans: ["Tremere", "Tremere antitribu"], strength: 1 });
    expect(reginald().ability).toBeUndefined();
  });

  /** Reginald is Alice's V1, with Bum's Rush in hand; the targets it offers. */
  function rushTargets(bob: MinionState[]): string[] {
    const state = threeSeatGame();
    state.seats[0]!.hand = [{ id: "a0", name: "Bum's Rush" }];
    state.seats[1]!.minions = bob;
    const engine = dealAs(state, reginald(), "Alice", "V1");
    return ids(engine.decision()!)
      .filter((i) => i.startsWith("play:Bum's Rush:basic:V1:"))
      .map((i) => i.split(":")[4]!)
      .sort();
  }

  it("he can't take an action to enter combat with a Tremere or a Tremere antitribu", () => {
    const bob = [
      makeMinion("T1", "Bob", { clan: "Tremere" }),
      makeMinion("T2", "Bob", { clan: "Tremere antitribu" }),
      makeMinion("VE", "Bob", { clan: "Ventrue" }),
      makeAlly("A1", "Bob", 2),
    ];
    const targets = rushTargets(bob);
    expect(targets).not.toContain("T1");
    expect(targets).not.toContain("T2");
    // POSITIVE CONTROL: a Ventrue and a clanless ally are still offered.
    expect(targets).toContain("VE");
    expect(targets).toContain("A1");
  });

  it("NEGATIVE SPACE: a vampire without his text rushes a Tremere", () => {
    const state = threeSeatGame();
    state.seats[0]!.hand = [{ id: "a0", name: "Bum's Rush" }];
    state.seats[1]!.minions = [makeMinion("T1", "Bob", { clan: "Tremere" })];
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine.decision()!)).toContain("play:Bum's Rush:basic:V1:T1:a0");
  });

  /** Alice's V1, of `clan`, bleeds Bob, whose W is Reginald; Bob's blocks. */
  function blocksAgainst(clan: string): string[] {
    const state = threeSeatGame();
    state.seats[0]!.minions[0]!.clan = clan;
    const engine = dealAs(state, reginald(), "Bob", "W");
    return blockersOffered(engine);
  }

  it("he can't block a Tremere or a Tremere antitribu, and blocks a Ventrue", () => {
    // Bob's M, a plain vampire, is the control: it blocks every time.
    expect(blocksAgainst("Tremere")).toEqual(["block:M"]);
    expect(blocksAgainst("Tremere antitribu")).toEqual(["block:M"]);
    expect(blocksAgainst("Ventrue")).toEqual(["block:M", "block:W"]);
  });

  /** Alice's V1, of `clan`, rushes Bob's W (Reginald when `dealt`); both
   *  strike with hands. The damage V1 takes. */
  function damageFromW(clan: string, withText: boolean): number {
    const state = threeSeatGame();
    Object.assign(state.seats[0]!.minions[0]!, { clan, blood: 4, capacity: 6 });
    state.seats[0]!.hand = [{ id: "a0", name: "Bum's Rush" }];
    const engine = withText ? dealAs(state, reginald(), "Bob", "W") : new VtesEngine(state, testRegistry);
    const w = state.seats[1]!.minions.find((m) => m.id === "W")!;
    Object.assign(w, { blood: 8, capacity: 8, strength: 1 });
    engine.choose("play:Bum's Rush:basic:V1:W:a0");
    const v1 = state.seats[0]!.minions[0]!;
    const before = v1.blood;
    for (let i = 0; i < 120; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const o = ids(dp);
      // Back at Alice's minion phase: the rush and its combat are over.
      if (i > 0 && dp.window.startsWith("turn.")) break;
      const pick =
        o.find((x) => x === "strike:hand") ??
        o.find((x) => x === "pass") ??
        o.find((x) => x.startsWith("press:end")) ??
        o.find((x) => x.startsWith("maneuver:")) ??
        o[0]!;
      engine.choose(pick);
    }
    return before - v1.blood;
  }

  it("he strikes a Tremere and a Tremere antitribu for 2, a Ventrue for 1", () => {
    expect(damageFromW("Tremere", true)).toBe(2);
    expect(damageFromW("Tremere antitribu", true)).toBe(2);
    expect(damageFromW("Ventrue", true)).toBe(1);
    // NEGATIVE SPACE: the same vampire without his text.
    expect(damageFromW("Tremere", false)).toBe(1);
  });
});
