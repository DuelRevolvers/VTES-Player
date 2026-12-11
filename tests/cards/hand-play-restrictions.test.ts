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
  it("Reginald Moore: no rule bars his own rush at a clan", () => {
    expect(refusal("Reginald Moore (G4)")).toMatch(/^a card that starts a combat is played by hand only as a plain rush/);
  });

  it("Blind Spot: the action bars last one action, not 'this turn'", () => {
    expect(cardRefusal("Blind Spot")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "While the first chosen vampire is acting this turn, the other chosen minion cannot block or play reaction cards."`,
    );
  });

  it("Confusion of the Eye: its vote bar is one referendum's, and its other clause has no tool", () => {
    expect(cardRefusal("Confusion of the Eye")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "The acting vampire cannot cast any votes or ballots in this referendum."`,
    );
  });

  it("Brother in Arms: 'cannot act this turn' is on a card put into play (§12.5 path 3)", () => {
    expect(cardRefusal("Brother in Arms")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "This vampire cannot act this turn."`,
    );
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
