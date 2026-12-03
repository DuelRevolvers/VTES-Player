/**
 * Bundle B, wave 132 — the Edge, hand size and the crypt
 * (docs/tremere-antitribu-design.md §10): Hand Intervention (100881), Year
 * of Fortune (102200), Keith Moody (200767), Recruitment (101569) and Soul
 * Scan (101835), plus p. 7's hand-size check when a card leaves play.
 *
 * In every fixture Alice's prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type {
  CardInstance,
  GameState,
  MinionState,
  PermanentInPlay,
  ReferendumFrame,
} from "../../src/engine/index.ts";
import { VtesEngine, handSizeOf } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

function cards(prefix: string, n: number): CardInstance[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, name: "Deflection" }));
}

function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}

/** A referendum card in play at `holder`'s seat, naming `chosen`. */
function namedCard(
  state: GameState,
  holder: string,
  id: string,
  name: "Hand Intervention" | "Year of Fortune",
  chosen: string[],
): PermanentInPlay {
  const p: PermanentInPlay = {
    card: { id, name },
    controller: holder,
    owner: holder,
    locked: false,
    usedThisPhase: false,
    statics: { chosenSeatHandSize: name === "Hand Intervention" ? -1 : 1 },
    tags: [name],
    chosenSeats: chosen,
  };
  seat(state, holder).permanents.push(p);
  return p;
}

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

const referendum = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};

/** Drive until `until` holds; `pick` may answer, else pass, end, first. */
function walk(
  engine: VtesEngine,
  until: () => boolean,
  pick: (seat: string, options: string[]) => string | undefined = () => undefined,
  limit = 300,
): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id = pick(dp.seat, o) ?? o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!;
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}

/** Every option offered until only the turn frame is left. `prefer`
 *  answers first; then pass, end, terms, then a choice. */
function allOffered(
  engine: VtesEngine,
  state: GameState,
  prefer: (seat: string, options: string[]) => string | undefined = () => undefined,
  limit = 200,
): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (state.frames.every((f) => f.kind === "turn")) return seen;
    const dp = engine.decision();
    if (!dp) return seen;
    const o = dp.options.map((x) => x.id);
    seen.push(...o);
    const id =
      prefer(dp.seat, o) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "end") ??
      o.find((x) => x.startsWith("terms:")) ??
      o.find((x) => x.startsWith("choice:"));
    if (!id) return seen;
    engine.choose(id);
  }
  return seen;
}

const first = (o: string[], prefix: string) => o.find((x) => x.startsWith(prefix));
const forV1 = (who: string, o: string[]) => (who === "Alice" ? o.find((x) => x === "vote:V1:for") : undefined);

// ---------------------------------------------------------------------------
// Hand Intervention
// ---------------------------------------------------------------------------

/** Alice's V1 is a Sabbat bishop holding Hand Intervention; Bob holds 7
 *  cards and has a library to draw from. */
function hiGame(tweak: (s: GameState) => void = () => {}): GameState {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { title: "bishop", sect: "sabbat" });
  seat(state, "Alice").hand.push({ id: "hi", name: "Hand Intervention" });
  seat(state, "Bob").hand = cards("b", 7);
  seat(state, "Bob").library = cards("bl", 3);
  tweak(state);
  return state;
}

function termsOffered(state: GameState): string[] {
  const engine = new VtesEngine(state, testRegistry);
  const play = first(ids(engine), "play:Hand Intervention:");
  if (!play) throw new Error("Hand Intervention not offered");
  runTrace(engine, [["Alice", play]]);
  walk(engine, () => referendum(state)?.step === "terms");
  return ids(engine).filter((x) => x.startsWith("terms:")).sort();
}

describe("Hand Intervention (100881)", () => {
  it("needs a TITLED SABBAT vampire", () => {
    const untitled = hiGame((s) => Object.assign(find(s, "V1"), { title: null }));
    expect(first(ids(new VtesEngine(untitled, testRegistry)), "play:Hand Intervention:")).toBeUndefined();
    const prince = hiGame((s) => Object.assign(find(s, "V1"), { title: "prince", sect: "camarilla" }));
    expect(first(ids(new VtesEngine(prince, testRegistry)), "play:Hand Intervention:")).toBeUndefined();
    expect(first(ids(new VtesEngine(hiGame(), testRegistry)), "play:Hand Intervention:")).toBeDefined();
  });

  it("offers every standing Methuselah, the caller included", () => {
    expect(termsOffered(hiGame())).toEqual(["terms:Alice", "terms:Bob", "terms:Carol"]);
  });

  it("does not offer a seat already chosen for a Hand Intervention in play", () => {
    const state = hiGame((s) => namedCard(s, "Carol", "hi0", "Hand Intervention", ["Bob"]));
    expect(termsOffered(state)).toEqual(["terms:Alice", "terms:Carol"]);
  });

  it("is not played when every seat is taken [LSJ 20100129]", () => {
    const state = hiGame((s) => {
      namedCard(s, "Carol", "hi0", "Hand Intervention", ["Alice"]);
      namedCard(s, "Carol", "hi1", "Hand Intervention", ["Bob"]);
      namedCard(s, "Bob", "hi2", "Hand Intervention", ["Carol"]);
    });
    expect(first(ids(new VtesEngine(state, testRegistry)), "play:Hand Intervention:")).toBeUndefined();
  });

  it("on a pass, the chosen seat's hand size is 6 and they discard at once", () => {
    const state = hiGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Hand Intervention:")!]]);
    walk(engine, () => referendum(state)?.step === "terms");
    runTrace(engine, [["Alice", "terms:Bob"]]);
    const seen = allOffered(engine, state, forV1);
    const card = seat(state, "Alice").permanents.find((p) => p.card.id === "hi");
    expect(card?.chosenSeats).toEqual(["Bob"]);
    expect(handSizeOf(state, "Bob")).toBe(6);
    expect(handSizeOf(state, "Alice")).toBe(7);
    expect(seen.some((x) => x.startsWith("choice:Hand Intervention:hi:handSizeDown:"))).toBe(true);
    expect(seat(state, "Bob").hand).toHaveLength(6);
  });

  /** Bob's master phase, Hand Intervention (Alice's) naming Bob. */
  function burnGame(edge: string | null, turnSeat = "Bob"): GameState {
    const state = threeSeatGame();
    namedCard(state, "Alice", "hi", "Hand Intervention", ["Bob"]);
    seat(state, "Bob").hand = cards("b", 6);
    seat(state, "Bob").library = cards("bl", 3);
    state.edge = edge;
    const tf = state.frames[0]!;
    if (tf.kind === "turn") Object.assign(tf, { seat: turnSeat, phase: "master", masterActionsLeft: 1 });
    return state;
  }

  it("the chosen seat burns the Edge to burn it, and draws back up", () => {
    const state = burnGame("Bob");
    const engine = new VtesEngine(state, testRegistry);
    expect(engine.decision()?.seat).toBe("Bob");
    runTrace(engine, [["Bob", "ability:Hand Intervention:hi:edgeBurn"]]);
    expect(state.edge).toBeNull();
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "hi")).toBe(false);
    // It goes to its OWNER's ash heap (p. 16) — the caller's.
    expect(seat(state, "Alice").ashHeap?.some((c) => c.id === "hi")).toBe(true);
    expect(handSizeOf(state, "Bob")).toBe(7);
    expect(seat(state, "Bob").hand).toHaveLength(7);
  });

  it("NEGATIVE SPACE: not for the chosen seat without the Edge, nor for the controller with it", () => {
    for (const edge of ["Carol", "Alice", null]) {
      const engine = new VtesEngine(burnGame(edge), testRegistry);
      expect(ids(engine).some((x) => x.includes(":edgeBurn"))).toBe(false);
    }
    // The controller, holding the Edge in her own master phase.
    const own = new VtesEngine(burnGame("Alice", "Alice"), testRegistry);
    expect(own.decision()?.seat).toBe("Alice");
    expect(ids(own).some((x) => x.includes(":edgeBurn"))).toBe(false);
  });

  it("leaves play with its ousted controller, and the chosen seat draws up", () => {
    const state = burnGame(null, "Carol");
    const engine = new VtesEngine(state, testRegistry);
    engine.emit({ type: "Ousted", seat: "Alice" });
    expect(handSizeOf(state, "Bob")).toBe(7);
    expect(seat(state, "Bob").hand).toHaveLength(7);
  });
});

// ---------------------------------------------------------------------------
// Year of Fortune
// ---------------------------------------------------------------------------

function yfGame(tweak: (s: GameState) => void = () => {}): GameState {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { title: "prince", sect: "camarilla" });
  seat(state, "Alice").hand.push({ id: "yf", name: "Year of Fortune" });
  for (const s of ["Bob", "Carol"]) {
    seat(state, s).hand = cards(`${s}h`, 7);
    seat(state, s).library = cards(`${s}l`, 3);
  }
  tweak(state);
  return state;
}

describe("Year of Fortune (102200)", () => {
  it("each chosen seat gets +1 hand size and draws at once", () => {
    const state = yfGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Year of Fortune:")!]]);
    walk(engine, () => referendum(state)?.step === "terms");
    // One or more of the three seats: seven subsets.
    expect(ids(engine).filter((x) => x.startsWith("terms:"))).toHaveLength(7);
    runTrace(engine, [["Alice", "terms:Bob,Carol"]]);
    allOffered(engine, state, forV1);
    expect(handSizeOf(state, "Bob")).toBe(8);
    expect(handSizeOf(state, "Carol")).toBe(8);
    expect(handSizeOf(state, "Alice")).toBe(7);
    expect(seat(state, "Bob").hand).toHaveLength(8);
    expect(seat(state, "Carol").hand).toHaveLength(8);
  });

  it("does not offer a seat named by another Year of Fortune in play", () => {
    const state = yfGame((s) => namedCard(s, "Carol", "yf0", "Year of Fortune", ["Bob", "Carol"]));
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Year of Fortune:")!]]);
    walk(engine, () => referendum(state)?.step === "terms");
    expect(ids(engine).filter((x) => x.startsWith("terms:"))).toEqual(["terms:Alice"]);
  });

  it("burned by referendum, each chosen seat discards down [PIB 20121028]", () => {
    const state = yfGame((s) => {
      s.seats.find((x) => x.id === "Alice")!.hand = [];
      namedCard(s, "Carol", "yf0", "Year of Fortune", ["Bob", "Carol"]);
      for (const id of ["Bob", "Carol"]) seat(s, id).hand = cards(`${id}x`, 8);
    });
    const engine = new VtesEngine(state, testRegistry);
    const call = first(ids(engine), "act:Year of Fortune:yf0:");
    expect(call).toBeDefined();
    runTrace(engine, [["Alice", call!]]);
    // The burn referendum chooses nobody.
    const seen = allOffered(engine, state, forV1);
    expect(seen.some((x) => x.startsWith("terms:"))).toBe(false);
    expect(seat(state, "Carol").permanents.some((p) => p.card.id === "yf0")).toBe(false);
    expect(seat(state, "Bob").hand).toHaveLength(7);
    expect(seat(state, "Carol").hand).toHaveLength(7);
  });
});

// ---------------------------------------------------------------------------
// p. 7 when a card that gives hand size leaves play (the defect)
// ---------------------------------------------------------------------------

describe("hand size that falls when a card leaves play (p. 7)", () => {
  it("burning Elder Library makes its controller discard down to 7", () => {
    const state = threeSeatGame();
    const h = testRegistry["Elder Library"];
    seat(state, "Alice").permanents.push({
      card: { id: "el", name: "Elder Library" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: h?.permanentStatics ?? {},
      tags: h?.permanentTags ?? [],
    });
    seat(state, "Alice").hand = cards("a", 8);
    expect(handSizeOf(state, "Alice")).toBe(8);
    const engine = new VtesEngine(state, testRegistry);
    engine.burnPermanent("el");
    const dp = engine.decision();
    expect(dp?.seat).toBe("Alice");
    const discard = dp?.options.find((o) => o.id.startsWith("choice:Elder Library:el:handSizeDown:"));
    expect(discard).toBeDefined();
    runTrace(engine, [["Alice", discard!.id]]);
    expect(seat(state, "Alice").hand).toHaveLength(7);
  });
});

// ---------------------------------------------------------------------------
// Keith Moody
// ---------------------------------------------------------------------------

/** Alice's unlock phase, her own unlock abilities done; Keith is hers. */
function keithGame(tweak: (s: GameState) => void = () => {}): GameState {
  const state = threeSeatGame();
  const k = asVampire(
    makeMinion("K", "Alice", { name: "Keith Moody", blood: 2, capacity: 3, clan: "Tremere antitribu", sect: "sabbat" }),
    "Keith Moody (G4)",
  );
  seat(state, "Alice").minions.push(k);
  state.edge = "Bob";
  const tf = state.frames[0]!;
  if (tf.kind === "turn") {
    Object.assign(tf, { phase: "unlock", unlockDone: true, edgeDone: true, unlockAbilitiesDone: true });
  }
  tweak(state);
  return state;
}

const KEITH = "ability:Keith Moody (G4):K:preyEdgeBurn";

describe("Keith Moody (200767)", () => {
  it("his controller's prey burns the Edge in her unlock phase; Keith burns 1 blood", () => {
    const state = keithGame();
    const engine = new VtesEngine(state, testRegistry);
    expect(engine.decision()?.seat).toBe("Bob");
    runTrace(engine, [["Bob", KEITH]]);
    expect(state.edge).toBeNull();
    expect(find(state, "K").blood).toBe(1);
  });

  it("works with Keith in torpor [LSJ 20011022]", () => {
    const state = keithGame((s) => Object.assign(find(s, "K"), { inTorpor: true }));
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine)).toContain(KEITH);
  });

  it("NEGATIVE SPACE: not without the Edge, not for another seat, not at 0 blood, not in another unlock phase", () => {
    const offered = (s: GameState) => {
      const engine = new VtesEngine(s, testRegistry);
      return ids(engine).includes(KEITH);
    };
    // The predator holds the Edge, not the prey.
    expect(offered(keithGame((s) => (s.edge = "Carol")))).toBe(false);
    // Nobody holds it.
    expect(offered(keithGame((s) => (s.edge = null)))).toBe(false);
    // Nothing to burn.
    expect(offered(keithGame((s) => (find(s, "K").blood = 0)))).toBe(false);
    // Bob's own unlock phase, Bob holding the Edge: not "your" unlock phase.
    expect(
      offered(
        keithGame((s) => {
          const tf = s.frames[0]!;
          if (tf.kind === "turn") tf.seat = "Bob";
        }),
      ),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Recruitment
// ---------------------------------------------------------------------------

function recruitGame(crypt: MinionState[]): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
  seat(state, "Alice").hand.push({ id: "rc", name: "Recruitment" });
  seat(state, "Alice").crypt = crypt;
  return state;
}

/** Plays Recruitment and returns the search's answers. */
function recruitSearch(state: GameState): { engine: VtesEngine; answers: string[] } {
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", first(ids(engine), "play:Recruitment:")!]]);
  walk(engine, () => ids(engine).some((x) => x.startsWith("choice:Recruitment:rc:searchCrypt:")));
  return { engine, answers: ids(engine).filter((x) => x.startsWith("choice:Recruitment:")).sort() };
}

const cryptOf = () => [
  makeMinion("x1", "Alice", { name: "Xavier" }),
  makeMinion("x2", "Alice", { name: "Xavier" }),
  makeMinion("y1", "Alice", { name: "Yolanda" }),
];

describe("Recruitment (101569)", () => {
  it("lists the crypt by name plus 'find nothing'; the find goes to the uncontrolled region", () => {
    const state = recruitGame(cryptOf());
    const { engine, answers } = recruitSearch(state);
    // Two copies of Xavier are one find.
    expect(answers).toEqual([
      "choice:Recruitment:rc:searchCrypt:none",
      "choice:Recruitment:rc:searchCrypt:x1",
      "choice:Recruitment:rc:searchCrypt:y1",
    ]);
    runTrace(engine, [["Alice", "choice:Recruitment:rc:searchCrypt:y1"]]);
    expect(seat(state, "Alice").uncontrolled.map((u) => u.card.id)).toEqual(["y1"]);
    expect(seat(state, "Alice").crypt.map((c) => c.id).sort()).toEqual(["x1", "x2"]);
    const found = state.eventLog.find((e) => e.type === "CryptCardSearched");
    expect(found?.type === "CryptCardSearched" && found.name).toBe("Yolanda");
    expect(state.eventLog.some((e) => e.type === "CryptShuffled")).toBe(true);
  });

  it("finding nothing still shuffles (p. 14)", () => {
    const state = recruitGame(cryptOf());
    const { engine } = recruitSearch(state);
    runTrace(engine, [["Alice", "choice:Recruitment:rc:searchCrypt:none"]]);
    expect(seat(state, "Alice").uncontrolled).toHaveLength(0);
    expect(seat(state, "Alice").crypt).toHaveLength(3);
    expect(state.eventLog.some((e) => e.type === "CryptShuffled")).toBe(true);
  });

  it("NEGATIVE SPACE: not offered with an empty crypt", () => {
    const engine = new VtesEngine(recruitGame([]), testRegistry);
    expect(first(ids(engine), "play:Recruitment:")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Soul Scan
// ---------------------------------------------------------------------------

/** V1 has Auspex at `level`, capacity 5; the crypt spans the filter. */
function soulScan(level: "basic" | "superior"): string[] {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { disciplines: { aus: level }, capacity: 5 });
  seat(state, "Alice").hand.push({ id: "ss", name: "Soul Scan" });
  seat(state, "Alice").crypt = [
    makeMinion("clear", "Alice", { name: "Clear", capacity: 3 }),
    makeMinion("obf1", "Alice", { name: "Shade", capacity: 4, disciplines: { obf: "basic" } }),
    makeMinion("obf2", "Alice", { name: "Ghost", capacity: 2, disciplines: { obf: "superior" } }),
    makeMinion("same", "Alice", { name: "Peer", capacity: 5 }),
    makeMinion("old", "Alice", { name: "Elder", capacity: 7 }),
  ];
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", first(ids(engine), `play:Soul Scan:${level}:V1:`)!]]);
  walk(engine, () => ids(engine).some((x) => x.startsWith("choice:Soul Scan:ss:searchCrypt:")));
  return ids(engine)
    .filter((x) => x.startsWith("choice:Soul Scan:ss:searchCrypt:"))
    .map((x) => x.slice("choice:Soul Scan:ss:searchCrypt:".length))
    .sort();
}

describe("Soul Scan (101835)", () => {
  it("basic: a younger vampire without Obfuscate", () => {
    expect(soulScan("basic")).toEqual(["clear", "none"]);
  });

  it("superior: a younger vampire with up to basic Obfuscate", () => {
    expect(soulScan("superior")).toEqual(["clear", "none", "obf1"]);
  });
});
