/**
 * THE AI PLAYS WITH WHAT A PLAYER CAN SEE — owner ruling, 2026-09-06:
 * "The AI should work like a player and only work off of the information
 * a normal player would possibly know or can see/read from the table."
 *
 * That ruling settles the AI v2 route question (docs/ai-v1-design.md §8):
 * handing a search agent the real `GameState` through a privileged path
 * is out, whatever it would cost to build. This file is the standing
 * guard that keeps the line where the ruling puts it.
 *
 * Two existing tests cover the halves either side of this one:
 *  - `heuristic.test.ts` reads the POLICY's import lines and fails if it
 *    imports `GameState` or `redactFor` — the agent cannot reach past its
 *    view;
 *  - `player-view.test.ts` checks each zone of `viewFor` against its
 *    rulebook citation on a hand-built fixture.
 *
 * What neither can catch is a NEW `PlayerView` field carrying something
 * hidden — which is exactly the pressure widening the view for a search
 * agent would put on it. So this walks REAL DEALT GAMES and checks the
 * view the way the boundary actually works: structurally, per card
 * INSTANCE, over the whole document. A field added anywhere in
 * `PlayerView` that carries a face-down card fails here, because the walk
 * does not know or care which field it came from.
 *
 * A name check would not do: a card can sit in one seat's hidden hand and
 * face up on the table at the same time, so the same string is legitimate
 * in one place and a leak in another. Only the instance says which.
 */

import { describe, expect, it } from "vitest";
import { FACE_DOWN, redactFor, viewFor } from "../../src/engine/agent.ts";
import { openHandsFor } from "../../src/engine/derived.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { GameState, SeatId } from "../../src/engine/state.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { makeAlly } from "../engine/fixtures.ts";
import { asVampire, at, board, can, drive, give, must, pick } from "../cards/block-combat.ts";

const registry = buildHandlerRegistry();
const SEATS: SeatId[] = ["A", "B", "C", "D"];
const precon = supportedPrecons().filter((p) => p.playable)[0]!;
const decks = SEATS.map((s) => preconDeck(precon.set, precon.name, s)!);

/**
 * Every `{id, name}` pair anywhere in a value, however deeply nested.
 *
 * Deliberately structural and field-blind: it is looking for card objects
 * wherever they turn up, including in a field that does not exist yet.
 * One id can map to several names only if something is inconsistent, so
 * the set is kept rather than the last one seen.
 */
function namedCards(v: unknown, out: Map<string, Set<string>>): void {
  if (Array.isArray(v)) {
    for (const x of v) namedCards(x, out);
    return;
  }
  if (v === null || typeof v !== "object") return;
  const o = v as Record<string, unknown>;
  const id = o["id"];
  const name = o["name"];
  if (typeof id === "string" && typeof name === "string") {
    let seen = out.get(id);
    if (!seen) {
      seen = new Set<string>();
      out.set(id, seen);
    }
    seen.add(name);
  }
  for (const k of Object.keys(o)) namedCards(o[k], out);
}

/**
 * The card instances this seat may NOT read, taken from the real state.
 *
 * Each line is a rulebook rule, not a guess about the implementation:
 * another Methuselah's hand (p. 7), every draw pile INCLUDING YOUR OWN
 * (p. 14 — you may not read your own deck), another Methuselah's
 * uncontrolled region (p. 14, face down until it reaches the ready
 * region, p. 36), and a face-down store on somebody else's card in play.
 *
 * The two legitimate exceptions are asked of the engine rather than
 * assumed away: a hand that is OPEN (Owl Companion, Revelations superior)
 * and a card this seat has been SHOWN and therefore remembers.
 */
function hiddenFrom(state: GameState, seat: SeatId): Set<string> {
  const open = openHandsFor(state, seat);
  const known = new Set(state.knowledge?.[seat] ?? []);
  const out = new Set<string>();
  for (const s of state.seats) {
    const mine = s.id === seat;
    if (!mine && !open.includes(s.id)) {
      for (const c of s.hand) if (!known.has(c.id)) out.add(c.id);
    }
    for (const c of s.library) out.add(c.id);
    for (const m of s.crypt) out.add(m.id);
    if (mine) continue;
    for (const u of s.uncontrolled) out.add(u.card.id);
    const entries = [...s.permanents, ...s.minions.flatMap((m) => m.attached)];
    for (const p of entries) {
      if (!p.stored || p.storedFaceUp) continue;
      for (const c of p.stored) out.add(c.id);
    }
  }
  return out;
}

/** Anything hidden that shows up in the view must show up FACE DOWN. */
function leaks(view: unknown, hidden: Set<string>): string[] {
  const seen = new Map<string, Set<string>>();
  namedCards(view, seen);
  const bad: string[] = [];
  for (const id of hidden) {
    for (const name of seen.get(id) ?? []) {
      if (name !== FACE_DOWN) bad.push(`${id} = ${name}`);
    }
  }
  return bad;
}

interface Walk {
  decisions: number;
  /** Hidden instances checked, summed over every decision. */
  hiddenSeen: number;
}

/** Play a dealt game with AI seats, checking every view handed out. */
function walk(seed: number, maxDecisions = 4000): Walk {
  const engine = new VtesEngine(buildGame({ decks, seed, maxTurns: 40 }), registry);
  const agents: Record<SeatId, HeuristicAgent> = {};
  for (const s of SEATS) agents[s] = new HeuristicAgent({ seed: seed + s.charCodeAt(0) });
  const w: Walk = { decisions: 0, hiddenSeen: 0 };
  for (;;) {
    const dp = engine.decision();
    if (!dp || w.decisions >= maxDecisions) break;
    const view = viewFor(engine.state, dp.seat);
    const hidden = hiddenFrom(engine.state, dp.seat);
    w.hiddenSeen += hidden.size;
    const bad = leaks(view, hidden);
    // Report the decision as well as the card: a leak that only appears
    // in one window is the interesting kind.
    expect(bad, `${dp.seat} @ ${dp.window}: ${bad.join(", ")}`).toEqual([]);
    w.decisions++;
    engine.choose(agents[dp.seat]!.decide(dp, dp.options, view));
  }
  return w;
}

describe("the AI sees only what a player at the table can see", () => {
  it("hands out no hidden card, at any decision, over whole games", () => {
    const a = walk(11);
    const b = walk(23);
    // Not vacuous: there really were games, and there really were cards
    // to leak. Without these the assertion above would pass just as
    // happily on a walk that never ran.
    //
    // MEASURED, and worth knowing: one walk checks ~306,000 hidden
    // instances and NONE of them reaches the view at all, not even face
    // down — `viewFor` collapses a hidden zone to a count rather than to
    // masked cards. So the walk cannot prove the detector works, and the
    // positive control below is the half that does.
    expect(a.decisions).toBeGreaterThan(200);
    expect(b.decisions).toBeGreaterThan(200);
    expect(a.hiddenSeen).toBeGreaterThan(1000);
  });

  it("holds for the MASKED STATE too, which is what a search agent gets", () => {
    // `redactFor(state, seat)` is handed to a search agent so it can apply
    // a candidate move (docs/ai-v2-design.md §2), and it is the same
    // object multiplayer sends a remote player. It carries the FRAME
    // STACK, which `PlayerView` does not — so it is the wider surface, and
    // the one that needs watching as v2 grows.
    const engine = new VtesEngine(buildGame({ decks, seed: 31, maxTurns: 40 }), registry);
    const agents: Record<SeatId, HeuristicAgent> = {};
    for (const s of SEATS) agents[s] = new HeuristicAgent({ seed: s.charCodeAt(0) });
    let checked = 0;
    for (let i = 0; i < 1500; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const masked = redactFor(engine.state, dp.seat);
      const bad = leaks(masked, hiddenFrom(engine.state, dp.seat));
      expect(bad, `${dp.seat} @ ${dp.window}: ${bad.join(", ")}`).toEqual([]);
      checked++;
      // The policy takes no masked state — it is checked here as data,
      // not as an argument.
      engine.choose(agents[dp.seat]!.decide(dp, dp.options, viewFor(engine.state, dp.seat)));
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("gives a seat its OWN deck list and nobody else's", () => {
    // Owner ruling, 2026-09-06: the AI should know what is in its own
    // deck. A player built theirs, so they know it; deck lists are
    // private in VTES, so they know only theirs.
    const engine = new VtesEngine(buildGame({ decks, seed: 41, maxTurns: 40 }), registry);
    const me = SEATS[0]!;
    const view = viewFor(engine.state, me);
    const own = view.seats.find((s) => s.id === me);
    expect(own?.deckList?.library.length).toBeGreaterThan(50);
    expect(own?.deckList?.crypt.length).toBeGreaterThanOrEqual(12);
    for (const s of view.seats) {
      if (s.id === me) continue;
      expect(s.deckList, `${s.id}'s deck list is not ours to read`).toBeUndefined();
    }
    // The key is genuinely ABSENT, not present-and-undefined: anything
    // walking the object would otherwise still be told the seat has one.
    const masked = redactFor(engine.state, me);
    for (const s of masked.seats) {
      if (s.id === me) continue;
      expect(Object.prototype.hasOwnProperty.call(s, "deckList")).toBe(false);
    }
  });

  it("knowing your deck does NOT tell you its order (p. 14)", () => {
    // The distinction the ruling turns on. Composition is yours;
    // the library stays face down even to its owner, so the ORDER — which
    // is what would let you know your next draw — is still hidden.
    const engine = new VtesEngine(buildGame({ decks, seed: 43, maxTurns: 40 }), registry);
    const me = SEATS[0]!;
    const masked = redactFor(engine.state, me);
    const mine = masked.seats.find((s) => s.id === me)!;
    expect(mine.deckList).toBeDefined();
    expect(mine.library.length).toBeGreaterThan(30);
    for (const c of mine.library) expect(c.name).toBe(FACE_DOWN);
  });

  it("says nothing about a face-down card but that it's there, even in a field added tomorrow", () => {
    // The names test can't see this one: a rival's face-down vampire went
    // out with a blank name and its title's city (stand-in-ids-design §10).
    const real = buildGame({ decks, seed: 47, maxTurns: 40 });
    const me = SEATS[0]!;
    const rival = real.seats.find((s) => s.id !== me)!;
    // A face-down store on a rival's card in play (Shilmulo Tarot).
    rival.permanents.push({
      card: { id: "store", name: "A Store" },
      locked: false,
      usedThisPhase: false,
      statics: [],
      tags: [],
      stored: [{ id: "stored-1", name: "A Stored Card" }],
    } as unknown as (typeof rival.permanents)[number]);

    const marks = {
      titleCity: "Marked",
      path: "Marked",
      nonUnique: true,
      sterile: true,
      printedTitle: { title: "prince", titleCity: "Marked" },
      strength: 9,
      blood: 5,
      locked: true,
      counters: { marked: 1 },
      burnedFromPlay: true,
      burnedTurn: 3,
      notInventedYet: "Marked",
    };
    const marked = structuredClone(real);
    let count = 0;
    const mark = (cards: object[]): void => {
      for (const c of cards) Object.assign(c, marks);
      count += cards.length;
    };
    for (const s of marked.seats) {
      mark(s.library);
      mark(s.crypt);
      if (s.id === me) continue;
      mark(s.hand);
      mark(s.uncontrolled.map((u) => u.card));
      for (const p of s.permanents) mark(p.stored ?? []);
    }
    // The marks cover what the rulebook hides, and no less.
    expect(count).toBe(hiddenFrom(real, me).size);
    expect(redactFor(marked, me)).toEqual(redactFor(real, me));

    // NEGATIVE: my own uncontrolled region is mine to read in full (p. 14).
    const own = marked.seats.find((s) => s.id === me)!;
    expect(own.uncontrolled.length).toBeGreaterThan(0);
    Object.assign(own.uncontrolled[0]!.card, marks);
    const seen = redactFor(marked, me).seats.find((s) => s.id === me)!;
    expect(seen.uncontrolled[0]!.card).toMatchObject(marks);
  });

  // Bundle E, wave E8 (docs/tzimisce-design.md §8.9). `hiddenFrom` asks the
  // engine which hands are open and which cards are known, so these two name
  // the hidden cards themselves.
  it("Pulse of the Canaille opens the hands to the seat that looked, and to no other", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: "basic" };
      give(s, "Alice", "Pulse of the Canaille");
      give(s, "Bob", "Majesty");
      give(s, "Carol", "Dodge");
    });
    const hands = (viewer: SeatId): Set<string> =>
      new Set(state.seats.filter((s) => s.id !== viewer).flatMap((s) => s.hand.map((c) => c.id)));
    pick(engine, "play:Pulse of the Canaille:basic:V1");
    expect(leaks(viewFor(state, "Alice"), hands("Alice"))).toEqual([]);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(leaks(viewFor(state, "Alice"), hands("Alice")).sort()).toEqual(["Bob-h0 = Majesty", "Carol-h0 = Dodge"]);
    expect(leaks(redactFor(state, "Alice"), hands("Alice"))).toHaveLength(2);
    for (const viewer of ["Bob", "Carol", ""]) {
      expect(leaks(viewFor(state, viewer), hands(viewer))).toEqual([]);
      expect(leaks(redactFor(state, viewer), hands(viewer))).toEqual([]);
    }
  });

  it("Scrying of Secrets names the cards in the looker's question and in no seat's view", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: "basic" };
      give(s, "Alice", "Scrying of Secrets");
      s.seats[1]!.library = [{ id: "top", name: "Majesty" }, { id: "next", name: "Dodge" }];
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Scrying of Secrets:"));
    pick(engine, "play:Scrying of Secrets:");
    drive(engine, can(engine, "choice:Scrying of Secrets:"));
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options[0]!.label).toContain("Majesty, Dodge");
    const seen = new Set(["top", "next"]);
    for (const viewer of ["Alice", "Bob", "Carol", ""]) {
      expect(leaks(viewFor(state, viewer), seen)).toEqual([]);
      expect(leaks(redactFor(state, viewer), seen)).toEqual([]);
      expect(JSON.stringify(redactFor(state, viewer).frames)).not.toMatch(/Majesty|Dodge/);
    }
  });

  // Bundle H, wave H4 (docs/anarchs-design.md §8.4). It's Alice's turn, so
  // walk to Bob's unlock phase: his M is the vampire, and Carol is his prey.
  const LIBRARY = [{ id: "top", name: "Majesty" }, { id: "next", name: "Dodge" }];
  const lookedBy = (name: string, ability: string) => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", name);
      s.seats.find((x) => x.id === "Bob")!.library = structuredClone(LIBRARY);
      give(s, "Carol", "Majesty", "Dodge");
    });
    drive(engine, can(engine, ability), ["end"]);
    const before = new Map(["Alice", "Bob", "Carol", ""].map((v) => [v, redactFor(state, v)] as const));
    pick(engine, ability);
    return { state, engine, before };
  };

  it("Gerard Rafin shows one card of the prey's hand to the seat that looked, and to no other", () => {
    const { state, before } = lookedBy("Gerard Rafin (G3)", "ability:Gerard Rafin (G3):M:peekhand");
    const hand = new Set(["Carol-h0", "Carol-h1"]);
    // Positive control: the looker sees exactly one of the two.
    expect(leaks(redactFor(state, "Bob"), hand)).toHaveLength(1);
    expect(leaks(before.get("Bob"), hand)).toEqual([]);
    for (const viewer of ["Alice", ""]) {
      expect(leaks(viewFor(state, viewer), hand), viewer).toEqual([]);
      expect(leaks(redactFor(state, viewer), hand), viewer).toEqual([]);
      expect(JSON.stringify(redactFor(state, viewer)), viewer).not.toMatch(/Majesty|Dodge/);
    }
    // Nor does the log say which card it was, to anyone.
    expect(JSON.stringify(state.eventLog)).not.toMatch(/Majesty|Dodge/);
    expect(JSON.stringify(state.commandLog)).not.toMatch(/Majesty|Dodge|Carol-h/);
  });

  it("Kurt Densch's look names the card in the looker's question, and in no view, log, ID, or label", () => {
    const { state, engine } = lookedBy("Kurt Densch (G3)", "ability:Kurt Densch (G3):M:looktop");
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Bob");
    expect(dp.options.map((o) => (o.kind === "answerChoice" ? o.card : ""))).toEqual(["Majesty", "Majesty"]);
    expect(JSON.stringify(dp.options.map((o) => [o.id, o.label]))).not.toMatch(/Majesty|top"/);
    const deck = new Set(["top", "next"]);
    const clean = (): void => {
      for (const viewer of ["Alice", "Bob", "Carol", ""]) {
        expect(leaks(viewFor(state, viewer), deck), viewer).toEqual([]);
        expect(leaks(redactFor(state, viewer), deck), viewer).toEqual([]);
        expect(JSON.stringify(redactFor(state, viewer).frames), viewer).not.toMatch(/Majesty|Dodge/);
      }
      expect(JSON.stringify(state.eventLog)).not.toMatch(/Majesty|Dodge/);
      expect(JSON.stringify(state.commandLog)).not.toMatch(/Majesty|Dodge/);
    };
    clean();
    pick(engine, "choice:Kurt Densch (G3):M:topCard:bury");
    expect(state.seats.find((s) => s.id === "Bob")!.library.map((c) => c.id)).toEqual(["next", "top"]);
    clean();
  });

  // Bundle I, wave I7 (docs/sabbat-clans-design.md §8). It's Alice's turn, and
  // Bob is her prey. What multiplayer sends is in
  // tests/cards/sabbat-clans-looks-wave.test.ts.
  it("Kendrick shows one card of the prey's hand to the seat that looked, and to no other", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Kendrick (G2)");
      give(s, "Bob", "Majesty", "Dodge");
      const tf = s.frames[0]!;
      if (tf.kind === "turn") tf.phase = "master";
    });
    const hand = new Set(["Bob-h0", "Bob-h1"]);
    expect(leaks(viewFor(state, "Alice"), hand)).toEqual([]);
    pick(engine, "ability:Kendrick (G2):V1:peekhand");
    // Positive control: the looker sees exactly one of the two.
    expect(leaks(redactFor(state, "Alice"), hand)).toHaveLength(1);
    for (const viewer of ["Carol", ""]) {
      expect(leaks(viewFor(state, viewer), hand), viewer).toEqual([]);
      expect(leaks(redactFor(state, viewer), hand), viewer).toEqual([]);
    }
    expect(JSON.stringify([state.eventLog, state.commandLog])).not.toMatch(/Majesty|Dodge/);
  });

  it("Steam Tunnels and Courier name a card in the looker's question, and in no seat's view", () => {
    const seen = new Set(["top", "next"]);
    const clean = (state: GameState): void => {
      for (const viewer of ["Alice", "Bob", "Carol", ""]) {
        expect(leaks(viewFor(state, viewer), seen), viewer).toEqual([]);
        expect(leaks(redactFor(state, viewer), seen), viewer).toEqual([]);
        expect(JSON.stringify(redactFor(state, viewer).frames), viewer).not.toMatch(/Majesty|Dodge/);
      }
      expect(JSON.stringify([state.eventLog, state.commandLog])).not.toMatch(/Majesty|Dodge/);
    };
    const look = (name: string, id: string, where: "seat" | "ally") =>
      board((s) => {
        s.seats[1]!.library = structuredClone(LIBRARY);
        const entry = { card: { id, name }, locked: false, usedThisPhase: false, statics: {}, tags: [] };
        if (where === "seat") {
          s.seats[0]!.permanents.push(entry);
          const tf = s.frames[0]!;
          if (tf.kind === "turn") tf.phase = "master";
        } else {
          s.seats[0]!.minions.push(makeAlly(id, "Alice", 1, { name, attached: [entry] }));
        }
      });

    const tunnels = look("Steam Tunnels", "st", "seat");
    pick(tunnels.engine, "ability:Steam Tunnels:st:lookpile");
    expect(tunnels.engine.decision()!.seat).toBe("Alice");
    expect(tunnels.engine.decision()!.options[0]!.label).toContain("Majesty, Dodge");
    clean(tunnels.state);

    const courier = look("Courier", "co", "ally");
    pick(courier.engine, "bleed:V1");
    drive(courier.engine, can(courier.engine, "choice:Courier:co:bledLook:look"));
    clean(courier.state);
    pick(courier.engine, "choice:Courier:co:bledLook:look");
    const dp = courier.engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => (o.kind === "answerChoice" ? o.card : ""))).toEqual(["Majesty", "Majesty"]);
    expect(JSON.stringify(dp.options.map((o) => [o.id, o.label]))).not.toMatch(/Majesty|top"/);
    clean(courier.state);
    pick(courier.engine, "choice:Courier:co:bledCard:keep");
    clean(courier.state);
  });

  // Bundle H, wave H8 (docs/anarchs-design.md §8.8). It's Alice's turn, Bob's M
  // is Lord Ashton, and Alice's V1 is a Gangrel.
  it("Lord Ashton's search names the masters in the searcher's question, and only the one that lands anywhere else", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", "Lord Ashton (G3)");
      must(s, "V1").clan = "Gangrel";
      s.seats[0]!.library = [
        { id: "lib0", name: "Protean" }, { id: "lib1", name: "Dodge" }, { id: "lib2", name: "Fortitude" },
      ];
    });
    const deck = new Set(["lib0", "lib1", "lib2"]);
    /** What has been said about the library, but for the cards in `landed`. */
    const clean = (names: RegExp, landed: string[] = []): void => {
      const hidden = new Set([...deck].filter((id) => !landed.includes(id)));
      for (const viewer of ["Alice", "Bob", "Carol", ""]) {
        expect(leaks(viewFor(state, viewer), hidden), viewer).toEqual([]);
        expect(leaks(redactFor(state, viewer), hidden), viewer).toEqual([]);
        expect(JSON.stringify(redactFor(state, viewer).frames), viewer).not.toMatch(names);
      }
      expect(JSON.stringify([state.eventLog, state.commandLog])).not.toMatch(names);
    };
    // The action itself: no word on whether there's a match.
    const act = engine.decision()!.options.find((o) => o.id.startsWith("act:Lord Ashton (G3):M:master:V1"))!;
    expect(JSON.stringify([act.id, act.label])).not.toMatch(/Protean|Fortitude|lib\d/);
    pick(engine, act.id);
    drive(engine, can(engine, "choice:Lord Ashton (G3):M:findMaster:"));
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => o.label).join()).toMatch(/Fortitude.*Protean/);
    clean(/Protean|Fortitude|Dodge/);
    pick(engine, "choice:Lord Ashton (G3):M:findMaster:lib0");
    // The card that landed is face up for everyone. The rest isn't.
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual(["Protean"]);
    expect(leaks(redactFor(state, "Carol"), deck)).toEqual(["lib0 = Protean"]);
    clean(/Fortitude|Dodge/, ["lib0"]);
  });

  it("catches a leak when there is one — the positive control", () => {
    // A measuring instrument has to be measured first. Without this, the
    // test above passes on a detector that can see nothing at all, which
    // is this project's oldest failure shape wearing a new hat.
    const engine = new VtesEngine(buildGame({ decks, seed: 11, maxTurns: 40 }), registry);
    const dp = engine.decision()!;
    const state = engine.state;
    const hidden = hiddenFrom(state, dp.seat);
    expect(leaks(viewFor(state, dp.seat), hidden)).toEqual([]);

    // The exact shape the ruling forbids: a field carrying real cards
    // from a zone this seat may not read. It does not matter that no such
    // field exists today — the point is that one added tomorrow fails.
    const prey = state.seats.find((s) => s.id !== dp.seat)!;
    const leaky = { ...viewFor(state, dp.seat), lookahead: { hand: prey.hand } };
    expect(leaks(leaky, hidden).length).toBeGreaterThan(0);

    // And your OWN library is hidden too (p. 14), which is the rule most
    // easily lost when widening the view for a search agent — a
    // determinizing agent may guess at a deck, never read it.
    const own = state.seats.find((s) => s.id === dp.seat)!;
    const ownLeak = { ...viewFor(state, dp.seat), deck: own.library };
    expect(leaks(ownLeak, hidden).length).toBeGreaterThan(0);
  });
});
