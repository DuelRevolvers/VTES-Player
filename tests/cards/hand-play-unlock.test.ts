/**
 * Any card tables, §12.6: "does not unlock as normal", by hand
 * (docs/hand-play-design.md §12.6, 0.12.94).
 *
 * The engine unlocks every minion by itself (p. 17), so the table can't
 * keep one locked unless a built rule does:
 * - The one-shot form ("during their next unlock phase") is the
 *   `skipUnlock` tool, offered only in the window of a card that prints it.
 *   It sets `MinionState.skipNextUnlock`, which the unlock sweep spends.
 * - The lasting form on the minion the card is on ("The vampire with this
 *   card does not unlock as normal") is the built `bearerDoesNotUnlock`
 *   static, unless another sentence unlocks it: no window opens in an
 *   unlock phase.
 * Every other form keeps the 0.12.56 refusal.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const libraryDef = (c: CatalogCard): HandCardDef => {
  const v = handCardDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const refusal = (c: CatalogCard): string => {
  const v = c.kind === "crypt" ? handVampireDef(c) : handCardDef(c);
  if (!("refused" in v)) throw new Error(`${c.name} was dealt`);
  return v.refused;
};

function def(name: string, extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types: ["Master"],
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    staysInPlay: { tags: ["location"] },
    ...extra,
  };
}

const HOLD = "Hand Holding Cell";
const PLAIN = "Hand Plain Haunt";
const DEFS: HandCardDef[] = [
  def(HOLD, {
    ability: "Lock to lock a minion. That minion does not unlock as normal during their next unlock phase.",
    skipUnlock: true,
  }),
  def(PLAIN, { ability: "Lock to gain 1 pool." }),
];

function game(location: string): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.permanents.push({
    card: { id: "m1", name: location },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["location"],
  });
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const skipIds = (dp: DecisionPoint | null): string[] => ids(dp).filter((id) => id.includes(":hand:skipunlock:"));
const skip = (minion: string): string => `choice:${HOLD}:m1:hand:skipunlock:${minion}`;

/** Use the location's ability by hand and return its window. */
function openWindow(engine: VtesEngine, name: string): DecisionPoint {
  engine.choose(`ability:${name}:m1:hand`);
  return engine.decision()!;
}

/** Alice's turn, at the top of her unlock phase (as hunt-success.test.ts). */
function alicesUnlock(state: GameState): VtesEngine {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn");
  state.frames = [{ ...tf, phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }];
  return engineFor(state);
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals 'does not unlock as normal' where a built rule keeps the minion locked", () => {
  it("Eddie Gaines, Gengis, Lubomira and Yitzak: the one-shot form on a vampire's ability", () => {
    for (const name of ["Eddie Gaines (G3)", "Gengis (G3 ADV)", "Lubomira Hradok (G5)", "Yitzak (G3)"]) {
      const v = handVampireDef(card(name));
      if ("refused" in v) throw new Error(`${name} refused: ${v.refused}`);
      expect(v.def.skipUnlock, name).toBe(true);
    }
  });

  it("Faerie Wards: only the superior line ('As [myt] above, and …') has the tool", () => {
    expect(libraryDef(card("Faerie Wards")).modes.map((m) => m.skipUnlock)).toEqual([undefined, undefined, true]);
  });

  it("Spike-Thrower: the one-shot form on a weapon's ability, for its window outside the strike", () => {
    expect(libraryDef(card("Spike-Thrower")).skipUnlock).toBe(true);
  });

  it("the lasting form on a master put on your own vampire is the built bearerDoesNotUnlock", () => {
    const base = card("Detection");
    const d = libraryDef({ ...base, text: "Master.\nPut this card on a vampire you control. The vampire with this card does not unlock as normal." });
    expect(d.bearerDoesNotUnlock).toBe(true);
    expect(d.skipUnlock).toBeUndefined();
    const state = threeSeatGame();
    state.handPlay = { cards: { [d.name]: d } };
    expect(registryFor(state, testRegistry)[d.name]?.permanentStatics?.bearerDoesNotUnlock).toBe(true);
  });

  it("NEGATIVE: the lasting form with its own way to unlock is refused, as no window opens in an unlock phase", () => {
    const base = card("Detection");
    expect(
      refusal({
        ...base,
        text:
          "Master.\nPut this card on a vampire you control. The vampire with this card does not unlock as normal. During his or her controller's unlock phase, this vampire may burn 1 blood to unlock.",
      }),
    ).toBe(
      `no window opens in an unlock phase, so its own way to unlock can't be played by hand: "During his or her controller's unlock phase, this vampire may burn 1 blood to unlock."`,
    );
  });

  it("NEGATIVE: the lasting form on a card that isn't on a minion keeps the 0.12.56 refusal", () => {
    const base = card("The Crocodile Temple");
    expect(refusal({ ...base, text: "Unique location.\nThe vampire with this card does not unlock as normal." })).toMatch(
      /^the engine unlocks a minion by itself, so the table can't stop it: /,
    );
  });

  it("NEGATIVE: a clan's, a condition's, a card's and a Methuselah's minions keep the 0.12.56 refusal", () => {
    for (const name of ["Fida'i (G2)", "Raphael Catarari (G4)", "House of Sorrow", "Lextalionis", "Falhu Shibaba (G3)"]) {
      expect(refusal(card(name)), name).toBe(`the engine unlocks a minion by itself, so the table can't stop it: "unlock as normal"`);
    }
  });

  it("NEGATIVE: a combat card's window doesn't carry the tool, so its one-shot form stays refused by the combat reader", () => {
    const base = card("Coma");
    expect(
      refusal({ ...base, text: "[dem] Strike: 1 damage.\n[DEM] As above, and the opposing vampire does not unlock as normal during their next unlock phase." }),
    ).toMatch(/^a combat effect no tool applies yet: .*does not unlock as normal/);
  });

  it("NEGATIVE: Wooden Stake stays refused, for its transfer", () => {
    expect(refusal(card("Wooden Stake"))).toMatch(/^no tool moves a card in play from one minion to another yet: /);
  });
});

// ---------------------------------------------------------------------------
// The tool
// ---------------------------------------------------------------------------

describe("the skipUnlock tool keeps a minion locked through exactly one unlock phase", () => {
  it("is offered on every minion in its card's window, and spent by the next unlock phase", () => {
    const engine = engineFor(game(HOLD));
    const win = openWindow(engine, HOLD);
    expect(skipIds(win).sort()).toEqual(["M", "N", "V1", "W"].map(skip).sort());

    // A stun counter on V1 is untouched by the tool.
    const v1 = findMinion(engine.state, "V1")!;
    v1.counters = { ...(v1.counters ?? {}), stun: 1 };
    engine.choose(skip("V1"));
    expect(findMinion(engine.state, "V1")!.skipNextUnlock).toBe(true);
    expect(findMinion(engine.state, "V1")!.counters?.["stun"]).toBe(1);
    // NEGATIVE: setting it again would change nothing, so it isn't offered.
    expect(skipIds(engine.decision())).not.toContain(skip("V1"));
    expect(skipIds(engine.decision())).toContain(skip("W"));
  });

  it("the minion stays locked through its next unlock phase, then unlocks at the one after", () => {
    const state = game(HOLD);
    findMinion(state, "V1")!.locked = true;
    const engine = engineFor(state);
    openWindow(engine, HOLD);
    engine.choose(skip("V1"));
    engine.choose(`choice:${HOLD}:m1:hand:done`);
    alicesUnlock(state).decision();
    expect(findMinion(state, "V1")!.locked).toBe(true);
    expect(findMinion(state, "V1")!.skipNextUnlock).toBe(false);
    alicesUnlock(state).decision();
    expect(findMinion(state, "V1")!.locked).toBe(false);
  });

  it("NEGATIVE: a card that doesn't print it has no skipUnlock tool", () => {
    const engine = engineFor(game(PLAIN));
    const win = openWindow(engine, PLAIN);
    expect(ids(win).some((id) => id.endsWith(":hand:done"))).toBe(true);
    expect(skipIds(win)).toEqual([]);
  });
});
