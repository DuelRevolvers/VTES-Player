/**
 * Hand play §12.10.1 (question 7, owner answer A): a hand vampire's cost
 * sentence is read into the built `playCostMod` shape it fits, or Doc
 * Martina's `rescueDiscount`, so the engine charges the change and its
 * gate. A sentence whose shape needs a missing piece refuses the vampire,
 * with a reason that names the piece (docs/hand-play-design.md §12.10.1).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type {
  CombatFrame,
  GameState,
  HandVampireDef,
  HandlerRegistry,
  MinionState,
  PlayCostMod,
  PricedCard,
} from "../../src/engine/index.ts";
import { VtesEngine, playCostFor, playCostModsOf, rescueDiscountFor } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();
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
  return "refused" in v ? v.refused : "dealt";
};

const bearer = (mod: Omit<PlayCostMod, "minions">): PlayCostMod => ({ ...mod, minions: "bearer" });

/** Every fit, read from the card's own text. The 38 of §12.10.1's 39 that
 *  still print a cost (Sébastien Goulet's G3 ADV text has none), and group
 *  C's four. */
const FITS: Record<string, PlayCostMod[]> = {
  // Cards requiring a Discipline (Ragnar Nordstrom, Uta Kovacs).
  "Ági (G6)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["san"] })],
  "Badr, Shadow of Granada (G5)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["obt"] })],
  "Gabrin (G2)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["chi"] })],
  "Horrock (G3)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["pro"] })],
  "Jann Berger (G4)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["pot"] })],
  "Lord Tremere (G5)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["tha"] })],
  "Ludmijla Rakoczy (G5)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["ani"] })],
  "Marconius (G2)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["myt"] })],
  "Margaret Milliner (G4)": [bearer({ amount: 1, pays: "blood", requiresDiscipline: ["for"] })],
  "Meshenka (G2)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["vic"] })],
  "Miller Delmardigan, Teacher of Bahari (G2)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["cel"] })],
  "Mitru the Hunter (G4)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["cel"] })],
  "Montano (G3)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["obt"] })],
  "Omme Enberbenight (G4)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["myt"] })],
  "Sajid al Misbah (G5)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["qui"] })],
  "The Dracon (G5)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["vic"] })],
  "Tom (G2)": [bearer({ amount: 1, pays: "blood", requiresDiscipline: ["san"] })],
  "Tupdog (G3)": [bearer({ amount: -1, pays: "blood", requiresDiscipline: ["vis"] })],
  // A card type, optionally with a Discipline.
  "Adana de Sforza (G4)": [bearer({ amount: -1, pays: "blood", cardTypes: ["combat"] })],
  "Antoinette DuChamp (G2)": [
    bearer({ amount: 1, pays: "blood", cardTypes: ["action", "strike"], requiresDiscipline: ["cel"] }),
  ],
  "Ghede (G6)": [bearer({ amount: -1, pays: "blood", cardTypes: ["combat"], requiresDiscipline: ["ser"] })],
  "Magdelena Schaefer (G2)": [bearer({ amount: 1, pays: "blood", cardTypes: ["strike"], requiresDiscipline: ["tha"] })],
  "Rex, The Necronomist (G2)": [bearer({ amount: 1, pays: "blood", cardTypes: ["combat"] })],
  "Scout Youngwood (G6)": [bearer({ amount: 1, pays: "blood", cardTypes: ["reaction"] })],
  "Una (G3)": [bearer({ amount: -1, pays: "blood", cardTypes: ["combat"], requiresDiscipline: ["for"] })],
  // Equipment.
  "Anne-Marie Bourgeois, Inconnu Recruiter (G5)": [bearer({ amount: -1, pays: "pool", cardTypes: ["equipment"] })],
  "Black Cat (G1)": [bearer({ amount: -1, pays: "pool", cardTypes: ["equipment"] })],
  "Ivan Krenyenko (G2 ADV)": [bearer({ amount: -2, pays: "bloodOrPool", cardTypes: ["equipment"] })],
  "Martino della Passaglia (G6)": [bearer({ amount: -1, pays: "bloodOrPool", cardTypes: ["equipment"] })],
  // Allies and retainers (Kuyén, Máddji, Roger de Camden).
  "Chalcedony (G6)": [bearer({ amount: -1, pays: "bloodOrPool", requiresClan: ["Gargoyle"] })],
  "Darlene Killian (G5)": [bearer({ amount: 1, pays: "blood", cardTypes: ["ally", "retainer"] })],
  "Dr. Oliver Genet (G6)": [
    bearer({
      amount: -1,
      pays: "bloodOrPool",
      cardTypes: ["ally", "retainer"],
      requiresClan: ["Giovanni"],
      requiresDiscipline: ["nec"],
      clanOrDiscipline: true,
    }),
  ],
  "Erebus (G3)": [bearer({ amount: -1, pays: "bloodOrPool", tags: ["wraith"] })],
  "Erichtho (G3)": [bearer({ amount: -1, pays: "bloodOrPool", cardTypes: ["ally", "retainer"], tags: ["mage"] })],
  "Inyanga (G4)": [bearer({ amount: -1, pays: "bloodOrPool", cardTypes: ["ally"], requiresClan: ["Gangrel"] })],
  "Joshua Tarnopolski (G3)": [bearer({ amount: -1, pays: "bloodOrPool", cardTypes: ["ally", "retainer"] })],
  "Little Tailor of Prague (G2)": [
    bearer({
      amount: -1,
      pays: "bloodOrPool",
      cardTypes: ["ally", "retainer"],
      requiresClan: ["Tzimisce"],
      requiresDiscipline: ["vic"],
      clanOrDiscipline: true,
    }),
  ],
  "Regina Giovanni, The Right Hand of Augustus (G2)": [
    bearer({ amount: -1, pays: "bloodOrPool", cardTypes: ["ally", "retainer"] }),
  ],
  // Two clauses, each a built shape.
  "Izhim abd Azrael (G5)": [
    bearer({ amount: -1, pays: "blood", requiresDiscipline: ["qui"] }),
    bearer({ amount: -1, pays: "bloodOrPool", tags: ["weapon"] }),
  ],
  // Strikes against him (Djeneba).
  "Lucian, the Perfect (G4)": [{ amount: 1, pays: "bloodOrLife", cardTypes: ["strike"], opposingBearer: {} }],
  // Master cards targeting him cost his controller (Secure Haven, Villein).
  "Walker Grimes (G5)": [{ amount: 1, pays: "pool", cardTypes: ["master"], onTarget: true, controllerOnly: true }],
};

/** §12.10.1's 27, and Winterlich (the same "while ready" shape as Menele
 *  and Tarautas; he was refused by path 3 when the list was made). */
const REFUSED: Record<string, RegExp> = {
  "Ambrosio Luis Monçada, Plenipotentiary (G2)": /^a cost on an action, not on a card/,
  "Daria (G6)": /^a cost on an action, not on a card/,
  "Étienne Fauberge (G3)": /^a cost on an action, not on a card/,
  'Hiram "Hide" DeVries (G5)': /^a cost on an action, not on a card/,
  "Lorrie Dunsirn (G4)": /^a cost on an action, not on a card/,
  "Marciana Giovanni, Investigator (G2)": /^a cost on an action, not on a card/,
  "Tryphosa (G4)": /^a cost on an action, not on a card/,
  "Zhara (G3)": /^a cost on an action, not on a card/,
  "Adelino Da Silva (G6)": /^a cost for rescuing this vampire, or an older one/,
  "Ankla Hotep (G2)": /^a cost for rescuing this vampire, or an older one/,
  "Mitchell, The Headhunter (G2)": /^a cost for rescuing this vampire, or an older one/,
  "Wilhelm Waldburg (G2)": /^a contest cost charged to the other vampire/,
  "Jane Sims (G4)": /^a negated cost filter, or one on the card's own cost/,
  "Rosemarie (G4)": /^a negated cost filter, or one on the card's own cost/,
  "Jenna Cross (G4)": /^a negated cost filter, or one on the card's own cost/,
  "Menele (G3 ADV)": /^a cost that holds only while a vampire is ready/,
  "Tarautas (G4)": /^a cost that holds only while a vampire is ready/,
  "Winterlich (G6)": /^a cost that holds only while a vampire is ready/,
  "Angelique (G6)": /^a cost charged to the minions of a clan or sect/,
  "Marcellus (G2)": /^a cost charged to the minions of a clan or sect/,
  "Murat (G2)": /^a cost charged to the minions of a clan or sect/,
  "Salvador Garcia (G4)": /^a cost charged to the minions of a clan or sect/,
  "Conrad Adoula (G4)": /^a cost that holds only while the vampire acts/,
  "Nergal (G5 ADV)": /^a cost that holds only while the vampire acts/,
  "Strohmann (G5)": /^a cost that holds only while the vampire acts/,
  "Claudio Severino (G5)": /^a cost on an opposing vampire alone/,
  "Lord Aaron Wesley Wilkshire (G4)": /^a cost on frenzy cards or havens/,
  "Guillermo Arsuaga (G4)": /^a cost on frenzy cards or havens/,
  // Group C's two refusals (§12.5 path 3 design).
  "Marie Faucigny (G3)": /^a negated cost filter, or one on the card's own cost/,
  "Grimgroth (G6)": /^a cost charged to the minions of a clan or sect/,
  // Question 12 (§12.10.3).
  "Helena (G3 ADV)": /^a cost waived for a kind of card/,
  "Baldesar Rossellini (G4)": /^a cost cut the vampire chooses/,
  "Jack (G2)": /^a cost cut the vampire chooses/,
  "Matthew (G6)": /^a cost cut the vampire chooses/,
  "Nergal (G5)": /^a cost cut the vampire chooses/,
};

describe("the reader: each fit becomes its built shape and leaves the ability", () => {
  for (const [name, mods] of Object.entries(FITS)) {
    it(name, () => {
      const def = dealt(name);
      expect(def.playCostMods).toEqual(mods);
      expect(def.ability ?? "").not.toMatch(/\bcosts?\b/);
    });
  }

  it("Miriam Benyona: Doc Martina's rescue discount, and her other sentence stays", () => {
    const def = dealt("Miriam Benyona (G2)");
    expect(def.rescueDiscount).toEqual({ amount: 1 });
    expect(def.playCostMods).toBeUndefined();
    expect(def.ability).toBe("During your unlock phase, you can move 1 blood from her to a ready vampire.");
  });

  it("Javier Montoya: \"burns 1 less blood when rescuing\" is the same discount, and +1 bleed stays", () => {
    const def = dealt("Javier Montoya (G2)");
    expect(def.rescueDiscount).toEqual({ amount: 1 });
    expect(def.playCostMods).toBeUndefined();
    expect(def.ability ?? "").not.toMatch(/rescuing/);
  });

  it("NEGATIVE: \"burns 1 less blood when rescuing\" said of another vampire is not read", () => {
    const c = card("Javier Montoya (G2)");
    const v = handVampireDef({ ...c, text: c.text.replace("Javier burns", "Lucian burns") });
    expect("def" in v ? v.def.rescueDiscount : undefined).toBeUndefined();
  });

  it("a label goes with its sentence (Tom's Chicago Circle, Joshua's Camarilla)", () => {
    expect(dealt("Tom (G2)").ability).toBeUndefined();
    expect(dealt("Joshua Tarnopolski (G3)").ability).toBe("He gets +2 strength in combat with a Sabbat vampire.");
  });
});

describe("positive control: the reader agrees with every built pool vampire of these shapes", () => {
  const POOL = [
    "Uta Kovacs (G4)",
    "Ragnar Nordstrom (G6)",
    "Kuyén (G6)",
    "Máddji, Mistress of Szlachtas (G6)",
  ];
  for (const name of POOL) {
    it(name, () => {
      const built = handlers[name]?.cryptEntry?.()?.statics.playCostMod;
      expect(built).toBeDefined();
      expect(dealt(name).playCostMods).toEqual(playCostModsOf(built));
    });
  }
  for (const name of ["Doc Martina (G7)", "Frondator (G4)"]) {
    it(`${name}: rescue discount`, () => {
      expect(dealt(name).rescueDiscount).toEqual(handlers[name]?.cryptEntry?.()?.statics.rescueDiscount);
    });
  }
});

describe("the refusals name the missing piece", () => {
  for (const [name, reason] of Object.entries(REFUSED)) {
    it(name, () => {
      expect(refusal(name)).toMatch(reason);
    });
  }
});

describe("NEGATIVE: what the reader leaves alone", () => {
  it("a sentence that pays a cost a different way isn't a cost change (Alan Sovereign, Zelios)", () => {
    expect(refusal("Zelios (G5)")).not.toMatch(/^a cost that holds only while/);
    expect(refusal("Alan Sovereign (G3 ADV)")).not.toMatch(/^a cost that holds only while/);
  });

  it("a payer that isn't the vampire is never read as the bearer", () => {
    const c = card("Rex, The Necronomist (G2)");
    const v = handVampireDef({ ...c, text: c.text.replace("cost Rex", "cost Lucian") });
    expect("def" in v && v.def.playCostMods).toBeFalsy();
  });

  it("a subject outside the built shapes is left in the ability (a cost on an action to put a vampire in play, in blood only)", () => {
    const c = card("Azaneal (G4)");
    const v = handVampireDef({ ...c, text: c.text.replace("-1 blood or pool", "-1 blood") });
    expect("refused" in v ? v.refused : "").toMatch(/^putting a card into play needs a hand tool/);
  });
});

// ---------------------------------------------------------------------------
// The engine charges what the reader read.
// ---------------------------------------------------------------------------

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const alice = (state: GameState) => state.seats.find((s) => s.id === "Alice")!;

/** Alice's V1 as the hand vampire `def`; `play` in her hand. */
function board(def: HandVampireDef, play?: string) {
  const state = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registry: HandlerRegistry = registryFor(state, testRegistry);
  const v1 = find(state, "V1");
  Object.assign(v1, { capacity: 6, blood: 5 });
  const entry = registry[def.name]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${def.name}`);
  v1.name = def.name;
  v1.attached.push({
    card: { id: "V1", name: def.name },
    controller: "Alice",
    owner: "Alice",
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  if (play) alice(state).hand.push({ id: "pc1", name: play });
  alice(state).library = [{ id: "filler", name: "Conditioning" }];
  return { state, v1, engine: new VtesEngine(state, registry) };
}

const priced = (over: Partial<PricedCard>): PricedCard => ({
  name: "Test card",
  bloodCost: 1,
  poolCost: 0,
  types: ["action"],
  requires: [],
  ...over,
});

describe("the engine charges it", () => {
  it("Lord Tremere: a Blood Sorcery card costs him 1 less; NEGATIVE: not another Discipline, not another vampire", () => {
    const { state, v1 } = board(dealt("Lord Tremere (G5)"));
    const other = state.seats.find((s) => s.id === "Alice")!.minions.find((m) => m.id !== "V1");
    const tha = priced({ requires: ["tha"] });
    expect(playCostFor(state, tha, v1, null, null)).toEqual({ blood: 0, pool: 0 });
    expect(playCostFor(state, priced({ requires: ["dom"] }), v1, null, null)).toEqual({ blood: 1, pool: 0 });
    if (other) expect(playCostFor(state, tha, other, null, null)).toEqual({ blood: 1, pool: 0 });
  });

  it("Izhim: both of his sentences charge, each only its own cards", () => {
    const { state, v1 } = board(dealt("Izhim abd Azrael (G5)"));
    expect(playCostFor(state, priced({ requires: ["qui"], bloodCost: 2 }), v1, null, null)).toEqual({ blood: 1, pool: 0 });
    const gun = priced({ types: ["equipment"], tags: ["weapon"], bloodCost: 0, poolCost: 2 });
    expect(playCostFor(state, gun, v1, null, null)).toEqual({ blood: 0, pool: 1 });
    const vehicle = priced({ types: ["equipment"], tags: ["vehicle"], bloodCost: 0, poolCost: 2 });
    expect(playCostFor(state, vehicle, v1, null, null)).toEqual({ blood: 0, pool: 2 });
  });

  it("Walker Grimes: a master targeting him costs his controller 1 more; NEGATIVE: not another Methuselah, not a master aimed elsewhere", () => {
    const { state } = board(dealt("Walker Grimes (G5)"));
    const master = priced({ types: ["master"], bloodCost: 0, poolCost: 1 });
    expect(playCostFor(state, master, null, null, null, "V1", "Alice")).toEqual({ blood: 0, pool: 2 });
    expect(playCostFor(state, master, null, null, null, "V1", "Bob")).toEqual({ blood: 0, pool: 1 });
    expect(playCostFor(state, master, null, null, null, null, "Alice")).toEqual({ blood: 0, pool: 1 });
  });

  it("Lucian: a strike against him costs 1 more; NEGATIVE: his own strike, and out of combat", () => {
    const { state, v1 } = board(dealt("Lucian, the Perfect (G4)"));
    const foe = state.seats.find((s) => s.id !== "Alice")!.minions[0]!;
    const cf = { acting: "V1", opposing: foe.id, playCostMods: [] } as unknown as CombatFrame;
    const strike = priced({ types: ["combat", "strike"], bloodCost: 0 });
    expect(playCostFor(state, strike, foe, null, cf)).toEqual({ blood: 1, pool: 0 });
    expect(playCostFor(state, strike, v1, null, cf)).toEqual({ blood: 0, pool: 0 });
    expect(playCostFor(state, strike, foe, null, null)).toEqual({ blood: 0, pool: 0 });
  });

  it("Miriam: rescuing costs her 1 blood less; NEGATIVE: not a vampire without her ability", () => {
    const { state, v1 } = board(dealt("Miriam Benyona (G2)"));
    const victim = state.seats.find((s) => s.id !== "Alice")!.minions[0]!;
    expect(rescueDiscountFor(v1, victim).discount).toBe(1);
    const plain = board(dealt("Mitru the Hunter (G4)"));
    expect(rescueDiscountFor(plain.v1, victim).discount).toBe(0);
  });

  it("Javier: rescuing costs him 1 blood less", () => {
    const { state, v1 } = board(dealt("Javier Montoya (G2)"));
    const victim = state.seats.find((s) => s.id !== "Alice")!.minions[0]!;
    expect(rescueDiscountFor(v1, victim).discount).toBe(1);
  });

  it("Regina Giovanni recruits Carlton Van Wyk for 1 pool, where his printed cost is 2", () => {
    const { state, engine } = board(dealt("Regina Giovanni, The Right Hand of Augustus (G2)"), "Carlton Van Wyk");
    let id: string | undefined;
    for (let i = 0; i < 40 && !id; i++) {
      const dp = engine.decision();
      if (!dp) break;
      id = dp.options.map((o) => o.id).find((x) => x.startsWith("play:Carlton Van Wyk:") && x.includes(":V1:"));
      if (!id) engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
    }
    expect(id).toBeDefined();
    const pool = alice(state).pool;
    runTrace(engine, [["Alice", id!]]);
    for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay"); i++) {
      const dp = engine.decision();
      if (!dp || dp.window === "choice") break;
      engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
    }
    expect(pool - alice(state).pool).toBe(1);
  });
});
