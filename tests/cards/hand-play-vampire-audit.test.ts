/**
 * Any card tables, step 6 of §14.7: the vampire reader audited against the
 * lists for a card in play (docs/hand-play-design.md §14.11, §14.16, built
 * 0.13.52).
 *
 * `handVampireDef` now asks every entry of `PERMANENT_REFUSED` and
 * `ALLY_REFUSED` of a vampire's ability, except three a vampire's own text
 * answers differently: a fail its player chooses (the `failAction` tool), a
 * card in an ash heap or atop a crypt leaving the game (the move tool), and
 * a vampire's own lasting penalty (left to the owner, §14.16). "Flight
 * [FLIGHT]." is read as the `flight` tag every built flight check reads.
 *
 * Each refused family is pinned by its REASON on a real catalogue vampire,
 * with a positive control: the same card without that sentence is dealt.
 * Each family carried out has a positive engine test and a negative control.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const why = (c: CatalogCard): string => {
  const v = handVampireDef(c);
  return "refused" in v ? v.refused : "DEALT";
};
const defOf = (c: CatalogCard): HandVampireDef => {
  const v = handVampireDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
/** The same def without the flight trait: the negative control. */
const noFlight = (d: HandVampireDef): HandVampireDef => {
  const { flight: _flight, ...rest } = d;
  return rest;
};
const without = (c: CatalogCard, sentence: string): CatalogCard => {
  if (!c.text.includes(sentence)) throw new Error(`${c.name} doesn't print "${sentence}"`);
  return { ...c, text: c.text.replace(sentence, "").replace(/\s+$/, "") };
};

// ---------------------------------------------------------------------------
// Refused on the vampire path, by its reason
// ---------------------------------------------------------------------------

describe("the clauses the audit refuses for a vampire (§14.16)", () => {
  it.each([
    // "instead": a replacement the engine would make by itself.
    ["Anson (G1)", "If Anson is ready during your master phase, you get two master phase actions (instead of one).", /^a replacement is one the engine would have to apply by itself: "instead"/],
    // (Lucas Halton (G3) held this place until Bundle J's wave J4 built him.)
    ["Zelios (G5)", "If Zelios is ready, you can lock him to pay the pool cost of a location with his blood instead.", /^a replacement is one the engine would have to apply by itself/],
    // Removing the vampire itself from the game.
    ["Ezmerelda (G2)", "If Ezmerelda is ready during your unlock phase, you can remove her from the game to gain 11 pool.", /^removing a minion in play from the game can't be played by hand yet: "remove her from the game"/],
    ["Grotesque (G6)", "Remove this Grotesque from the game if you no longer control the location.", /^removing a minion in play from the game can't be played by hand yet: "Remove this Grotesque from the game"/],
    // (An immunity, p. 32: Carolina Vález (G5)'s was here until 0.13.56 and
    // Mictlantecuhtli (G5)'s until 0.13.61; their exact sentences are the
    // built `immuneToDamageFrom` now, below.)
    // (Cailean (G2)'s set-the-range and skip were here until 0.13.55; they
    // are carried out now, below.)
    // A cancel: the cancel tool is only in a hand card's own as-played window.
    ["Asguresh (G5)", "During a combat, Asguresh can cancel a combat card played by the opposing minion as it is played, and its cost is not paid.", /^a cancel from a card in play can't be played by hand yet/],
    ["Khalu (G3)", "Khalu may burn 5 blood to cancel a minion card played by your predator or prey as it is played (no cost is paid).", /^a cancel from a card in play can't be played by hand yet/],
    // The rest of both lists.
    ["Jason, The World's Voice (G3)", "If Jason is blocked, the blocking vampire burns 1 blood after the resulting combat.", /^a toll on another Methuselah's blocker is one the engine would have to charge by itself/],
    ["Violet Tremain (G2)", "If Violet successfully inflicts 2 or more damage with a hand strike to an opposing vampire in combat, that vampire gets -1 capacity at the end of combat.", /^a capacity change can't be played by hand: "-1 capacity"/],
    ["Tegyrius, Vizier (G2)", "Any Assamite with any allegiance counters is considered Camarilla.", /^sect changes are out of scope: "considered Camarilla"/],
    ["Hukros (G4)", "Hukros may play that card as if from your hand.", /^no move tool puts a card on a card in play yet/],
    ["Husamettin (G2)", "After Husamettin burns a vampire with a contract on them, you can search your library for a master Discipline card and put it on him (shuffle afterward).", /^no move tool puts a card on a card in play yet: "put it on"/],
    ["Schuyler (G4)", "If Schuyler is blocked, your prey can move a library card from their ash heap to the top of their library before block resolution.", /^a clause another Methuselah uses can't be played by hand yet/],
    ["Gisela Harden, The Winnower (G2)", "Gisela can burn an uncontrolled minion in your prey's uncontrolled region as a Ⓓ action that costs X blood, where X is the amount of blood on that card, any blood on that card is returned to your prey's pool.", /^a cost of X can't be paid by hand yet/],
    ["Al-Muntaquim, The Avenger (G4)", "During your unlock phase, you can burn a Caitiff you control to give Al-Muntaquim +1 bleed until the end of the game.", /^an effect that lasts the rest of the game has no tool yet/],
    // The shapes those lists miss in a vampire's own words.
    ["Yavu Matebo (G4)", "If he does so, Yavu moves to the uncontrolled region (after breaking any temporary control effects on him).", /^no move tool sends a minion in play to an uncontrolled region yet: "Yavu moves to the uncontrolled region"/],
    ["Gilbert Duane (G6)", "If it is a Malkavian, a non-titled vampire you control becomes Anarch.", /^sect changes are out of scope: "vampire you control becomes Anarch"/],
    ["Gerald FitzGerald (G5)", "During your unlock phase, Gerald can burn 1 blood to make a younger non-titled Sabbat vampire you control Black Hand.", /^giving a minion a trait can't be played by hand yet/],
  ])("%s is refused by its reason, and dealt without the sentence", (name, sentence, reason) => {
    expect(why(card(name))).toMatch(reason);
    expect(why(without(card(name), sentence))).toBe("DEALT");
  });

  it("Cailean (G2) is dealt since §14.17.5; any other wording of either half is still refused", () => {
    const cailean = card("Cailean (G2)");
    const SET = "Each round of combat, before range is determined, Cailean can set the range for that round.";
    const SKIP = "If he does so, skip the Determine Range step for that round.";
    expect(cailean.text).toContain(`${SET} ${SKIP}`);
    expect(why(cailean)).toBe("DEALT");
    // The skip in other words: the extras entry still refuses it.
    expect(why({ ...cailean, text: cailean.text.replace(SKIP, "If he does so, skip the Determine Range step for the combat.") })).toMatch(
      /^skipping the Determine Range step has no tool yet/,
    );
    // "Set the range" in other words, with no skip: `ALLY_REFUSED`'s entry.
    expect(why({ ...cailean, text: cailean.text.replace(`${SET} ${SKIP}`, "Once each combat, Cailean can set the range for that round.") })).toMatch(
      /^setting the range has no tool yet/,
    );
  });

  it("Carolina Vález (G5) is dealt since §14.17.4; an immunity in any other words is still refused", () => {
    const carolina = card("Carolina Vález (G5)");
    const SENTENCE = "Carolina is immune to damage from allies and retainers.";
    expect(carolina.text).toContain(SENTENCE);
    expect(why(carolina)).toBe("DEALT");
    expect(why({ ...carolina, text: carolina.text.replace(SENTENCE, "Carolina is immune to damage from allies.") })).toMatch(
      /^an immunity is one the engine would have to apply by itself: "immune to"/,
    );
  });

  it("Mictlantecuhtli (G5) is dealt since §14.17.16; an immunity in any other words is still refused", () => {
    const mict = card("Mictlantecuhtli (G5)");
    const SENTENCE = "Mictlantecuhtli is immune to damage from weapons.";
    expect(mict.text).toContain(SENTENCE);
    expect(why(mict)).toBe("DEALT");
    expect(why({ ...mict, text: mict.text.replace(SENTENCE, "Mictlantecuhtli is immune to damage from melee weapons.") })).toMatch(
      /^an immunity is one the engine would have to apply by itself: "immune to"/,
    );
  });

  it("NEGATIVE: a sentence naming flight other than \"Flight [FLIGHT].\" is still refused", () => {
    const obsidian = card("Obsidian (G2)");
    expect(why({ ...obsidian, text: "Independent: Obsidian gets +1 strength against minions with flight." })).toMatch(
      /^flight is a rule the engine applies by itself: "flight"/,
    );
  });

  it("NEGATIVE: a fail its player doesn't choose is still refused", () => {
    const victorine = card("Victorine Lafourcade (G3)");
    expect(why({ ...victorine, text: "Camarilla Prince of Atlanta: When a vampire of capacity 4 or less bleeds you, the action fails." })).toMatch(
      /^making an action or a block fail is one the engine would have to apply by itself/,
    );
  });

  // §14.17.13 (0.13.58): `FAILS_REFUSED` also reads an action directed at
  // someone that fails of itself. No catalogue card prints one, so each line
  // is synthetic, on a real vampire; the sentence is the only change.
  const DIRECTED_FAILS = /^making an action or a block fail is one the engine would have to apply by itself: "/;
  it.each([
    "Any action directed at Victorine fails.",
    "An action directed at a minion you control fails unless it is a bleed.",
    "Actions directed at Victorine fail.",
    "Actions directed at you, your prey or your predator fail.",
    "All actions directed at a minion you control fail.",
  ])("NEGATIVE: \"%s\" is refused as a fail the engine would apply by itself", (sentence) => {
    const victorine = card("Victorine Lafourcade (G3)");
    const v = why({ ...victorine, text: `Camarilla Prince of Atlanta: ${sentence}` });
    expect(v).toMatch(DIRECTED_FAILS);
    expect(v).toContain(sentence);
  });

  it.each([
    // A player's own choice, which the engine carries: the finite verb is
    // absent ("to have … fail", "to cause … to fail").
    "Victorine can burn 1 blood to have an action directed at a minion you control fail.",
    "Victorine can burn 1 blood to have actions directed at her fail.",
    "You may burn a card that requires Dominate [dom] from your hand to cause an action directed at Victorine to fail.",
    // The same words with no fail: a different list's business, never this one.
    "Actions directed at Victorine are not a concern.",
  ])("POSITIVE control: \"%s\" is not refused as a fail the engine would apply", (sentence) => {
    const victorine = card("Victorine Lafourcade (G3)");
    expect(why({ ...victorine, text: `Camarilla Prince of Atlanta: ${sentence}` })).not.toMatch(DIRECTED_FAILS);
  });

  it("a retainer's card text is read by the same pattern, and Szlachta Bodyguard's own sentence still reads", () => {
    const szlachta = card("Szlachta Bodyguard");
    const verdict = (c: CatalogCard): string => {
      const v = handCardDef(c);
      return "refused" in v ? v.refused : "DEALT";
    };
    expect(verdict(szlachta)).toBe("DEALT");
    expect(verdict({ ...szlachta, text: `${szlachta.text} Any action directed at a minion you control fails.` })).toMatch(
      /^making an action or a block fail is one the engine would have to apply by itself: /,
    );
    expect(verdict({ ...szlachta, text: `${szlachta.text} Actions directed at a minion you control fail.` })).toMatch(
      /^making an action or a block fail is one the engine would have to apply by itself: /,
    );
  });

  it("NEGATIVE: removing any other card from the game is still refused", () => {
    const prejudice = card("Prejudice (G4)");
    expect(why({ ...prejudice, text: "Independent: Prejudice may remove a card in your prey's hand from the game." })).toMatch(
      /^removing a card from the game can't be played by hand yet/,
    );
  });
});

// ---------------------------------------------------------------------------
// Carried out: the engine or a built tool
// ---------------------------------------------------------------------------

/** Alice's V1 becomes the hand vampire, with the crypt entry its handler
 *  puts on it, as the deal does. */
function handVampireGame(def: HandVampireDef, v1: Partial<MinionState> = {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registryNow = registryFor(state, testRegistry);
  const entry = registryNow[def.name]!.cryptEntry!();
  state.seats[0]!.minions[0] = makeMinion("V1", "Alice", {
    name: def.name,
    blood: 4,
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
    ...v1,
  });
  return { state, engine: new VtesEngine(state, registryNow) };
}
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
/** Pass (or Done) through the action under way; true once `until` held. */
function walkUntil(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint | null {
  for (let i = 0; i < 300; i++) {
    if (!engine.state.frames.some((f) => f.kind === "action")) return null;
    const dp = engine.decision();
    if (!dp) return null;
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

describe("Flight [FLIGHT]: the built flight tag (§14.16)", () => {
  const OBSIDIAN = "Obsidian (G2)";

  it("is read as the flight trait, leaving nothing to apply by hand", () => {
    expect(card(OBSIDIAN).text).toContain("Flight [FLIGHT].");
    const d = defOf(card(OBSIDIAN));
    expect(d.flight).toBe(true);
    expect(d.ability).toBeUndefined();
    const state = threeSeatGame();
    state.handPlay = { cards: {}, vampires: { [String(d.id)]: d } };
    expect(registryFor(state, testRegistry)[d.name]!.cryptEntry!().tags).toContain("flight");
    // NEGATIVE control: a vampire without the sentence has no tag.
    const plain = noFlight(d);
    const s2 = threeSeatGame();
    s2.handPlay = { cards: {}, vampires: { [String(plain.id)]: plain } };
    expect(registryFor(s2, testRegistry)[plain.name]!.cryptEntry!().tags).not.toContain("flight");
  });

  /** Alice's hand vampire bleeds Bob, whose Banu Haqim M holds Nest of
   *  Eagles ("Not usable if the acting minion … has flight"). */
  function nestOffered(def: HandVampireDef): boolean {
    const { state, engine } = handVampireGame(def);
    const m = findMinion(state, "M")!;
    Object.assign(m, { blood: 4, clan: "Banu Haqim" });
    state.seats[1]!.hand.push({ id: "c1", name: "Nest of Eagles" });
    expect(ids(engine.decision())).toContain("bleed:V1");
    engine.choose("bleed:V1");
    return walkUntil(engine, (dp) => dp.seat === "Bob" && dp.options.some((o) => o.id.startsWith("play:Nest of Eagles:"))) !== null;
  }

  it("Nest of Eagles is not offered against the hand Gargoyle's bleed", () => {
    expect(nestOffered(defOf(card(OBSIDIAN)))).toBe(false);
  });

  it("POSITIVE control: it is offered against the same vampire without flight", () => {
    expect(nestOffered(noFlight(defOf(card(OBSIDIAN))))).toBe(true);
  });
});

describe("\"…to cause the action to fail\": the failAction tool (§14.16)", () => {
  const VICTORINE = "Victorine Lafourcade (G3)";
  const use = `ability:${VICTORINE}:V1:hand`;
  const fail = `choice:${VICTORINE}:V1:hand:failaction`;

  it("Victorine's window offers the fail during Carol's bleed at Alice, and the bleed fails", () => {
    const { state, engine } = handVampireGame(defOf(card(VICTORINE)));
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn");
    tf.seat = "Carol";
    const pool = state.seats[0]!.pool;
    engine.choose("bleed:N");
    const dp = walkUntil(engine, (d) => d.seat === "Alice" && d.options.some((o) => o.id === use));
    expect(dp).not.toBeNull();
    engine.choose(use);
    expect(ids(engine.decision())).toContain(fail);
    engine.choose(fail);
    walkUntil(engine, () => false);
    expect(state.seats[0]!.pool).toBe(pool);
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success === false)).toBe(true);
  });

  it("NEGATIVE control: with no action under way, her window has no fail", () => {
    const { engine } = handVampireGame(defOf(card(VICTORINE)));
    expect(ids(engine.decision())).toContain(use);
    engine.choose(use);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(ids(dp)).toContain(`choice:${VICTORINE}:V1:hand:done`);
    expect(ids(dp)).not.toContain(fail);
  });
});

describe("\"…remove … in your prey's ash heap from the game\": the move tool (§14.16)", () => {
  const PREJUDICE = "Prejudice (G4)";
  const use = `ability:${PREJUDICE}:V1:hand`;

  it("Prejudice's window removes a card in Bob's ash heap from the game", () => {
    const { state, engine } = handVampireGame(defOf(card(PREJUDICE)));
    state.seats[1]!.ashHeap = [{ id: "bah", name: "Bob's Old Ally" }];
    engine.choose(use);
    const remove = `choice:${PREJUDICE}:V1:hand:move:bah:removed`;
    expect(ids(engine.decision())).toContain(remove);
    engine.choose(remove);
    expect(state.seats[1]!.ashHeap ?? []).toEqual([]);
    expect(state.eventLog.some((e) => e.type === "CardRemovedFromGame" && e.cardId === "bah")).toBe(true);
  });

  it("NEGATIVE: no move takes a minion in play out of the game, which is why the vampire's own removal is refused", () => {
    const { state, engine } = handVampireGame(defOf(card(PREJUDICE)));
    state.seats[1]!.ashHeap = [{ id: "bah", name: "Bob's Old Ally" }];
    engine.choose(use);
    const minions = state.seats.flatMap((s) => s.minions.map((m) => m.id));
    const removals = engine.decision()!.options.filter((o) => o.id.endsWith(":removed"));
    expect(removals.length).toBeGreaterThan(0);
    for (const o of removals) {
      const params = "params" in o ? (o.params as Record<string, string>) : {};
      expect(["ashHeap", "crypt", "uncontrolled"]).toContain(params["from"]);
      expect(minions).not.toContain(params["card"]);
    }
  });
});
