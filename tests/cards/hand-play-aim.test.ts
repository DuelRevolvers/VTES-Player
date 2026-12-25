/**
 * Whom an action played by hand is aimed at (docs/hand-play-design.md §9.9).
 *
 * An action is directed because of what it targets, and a printed Ⓓ is only a
 * reminder (p. 25). The engine doesn't know a hand card's target, so when the
 * text can target both the player's own side and another Methuselah's, the
 * player says which as they announce it. Where it can't, the one way stays.
 *
 * Alice acts; her prey is Bob (W, M) and her predator is Carol (N).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { ActionFrame, GameState, HandCardDef, HandVampireDef, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { readAim } from "../../src/ui/handaim.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { describePlay, playAxes } from "../../src/ui/render.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  if (c.status === "playable") throw new Error(`${name} is built, so nobody plays it by hand`);
  return c;
};
const cardDef = (name: string): HandCardDef => {
  const v = handCardDef(card(name));
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};
const vampireDef = (name: string): HandVampireDef => {
  const v = handVampireDef(card(name));
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};
/** Each mode as "<disciplines>[^]:<aim or the printed way>". */
const aims = (name: string): string[] =>
  cardDef(name).modes.map(
    (m) => `${m.disciplines.join("")}${m.level === "superior" ? "^" : ""}:${m.aim ?? (m.directed ? "Ⓓ" : "undirected")}`,
  );

/** Alice's V1 with this card in hand, able to play every mode of it. */
function table(def: HandCardDef): { state: GameState; engine: VtesEngine; plays: () => LegalOption[] } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [def.name]: def } };
  const alice = state.seats[0]!;
  alice.hand = [{ id: "h1", name: def.name }];
  Object.assign(alice.minions[0]!, {
    blood: 5,
    capacity: 8,
    clan: def.requiresClans[0] ?? alice.minions[0]!.clan,
    disciplines: Object.fromEntries(def.modes.flatMap((m) => m.disciplines).map((d) => [d, "superior"])),
  });
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  return {
    state,
    engine,
    plays: () => (engine.decision()?.options ?? []).filter((o) => o.kind === "playCard" && o.name === def.name),
  };
}

const frame = (state: GameState): ActionFrame => {
  const f = state.frames.find((x): x is ActionFrame => x.kind === "action");
  if (!f) throw new Error("no action");
  return f;
};
/** Take `id`; whom it's directed at, and the seats asked whether to block. */
function announce(state: GameState, engine: VtesEngine, id: string): { directed: boolean; at: string | null; asked: string[] } {
  engine.choose(id);
  let seen: { directed: boolean; at: string | null } | undefined;
  const asked: string[] = [];
  for (let i = 0; i < 100; i++) {
    if (state.frames.some((f) => f.kind === "action")) {
      const af = frame(state);
      seen ??= { directed: af.directed, at: af.target };
    }
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (dp.options.some((o) => o.id.endsWith(":hand:done"))) {
      if (!seen) throw new Error("the window opened with no action");
      return { ...seen, asked };
    }
    if (dp.options.some((o) => o.kind === "declareBlock") && !asked.includes(dp.seat)) asked.push(dp.seat);
    if (!dp.options.some((o) => o.id === "pass")) throw new Error(`${dp.seat} can't pass in ${dp.window}`);
    engine.choose("pass");
  }
  throw new Error("the window never opened");
}

// ---------------------------------------------------------------------------
// Read from the text
// ---------------------------------------------------------------------------

describe("whom an action's text can be aimed at", () => {
  it.each<[string, string[]]>([
    // No Ⓓ, and a target that another Methuselah may control.
    ["Panacea", ["aus:either", "obe:either", "obe^:either"]],
    ["Siphon", [":either"]],
    ["Patronage", [":either"]],
    // One line names "an ally", and the bleed keeps its own target.
    ["Rayzeel's Song", ["ani:either", "val:Ⓓ", "val^:either"]],
    // "Another ready Blood Brother", and one in your uncontrolled region.
    ["Hive Mind", ["san:either", "san^:undirected"]],
    // A card on your own minion that another Methuselah may control.
    ["Violation of Trust", [":either"]],
    ["Cleansing Ritual", ["dom:undirected", "obe:either", "obe^:either"]],
    // Ⓓ, and a target that may be your own.
    ["Jar the Soul", ["nec:either", "nec^:either"]],
    // "Unlock a younger Black Hand vampire or Ⓓ burn any Gehenna card".
    ["Black Hand Ritual", [":either"]],
    ["Wave of Insanity", ["dem:either", "dem^:either"]],
  ])("%s: %j", (name, expected) => {
    expect(aims(name)).toEqual(expected);
  });

  it.each<[string, string[]]>([
    // No target, or only your own side.
    ["Whispers from the Dead", ["nec:undirected", "nec^:undirected"]],
    ["Psychic Veil", ["obf:undirected", "obf^:undirected"]],
    ["Reunion Kamut", [":undirected"]],
    // It puts itself on the acting vampire; the rest is used from play.
    ["Tattoo Signal", [":undirected"]],
    ["Ablative Skin", ["for:undirected", "for^:undirected"]],
    // An ash heap, chosen from a list the engine has.
    ["Possession", ["nec:undirected", "nec^:undirected"]],
    // "This action is undirected, no matter who controls the event."
    ["Shattering", ["chi:Ⓓ", "dem:undirected", "pro:either"]],
    // Ⓓ at "your prey" or "another Methuselah" only.
    ["Passion", ["dem:Ⓓ", "dem^:Ⓓ"]],
    ["Loss", ["qui:Ⓓ", "qui^:Ⓓ"]],
    ["Inside Dirt", [":Ⓓ"]],
  ])("NEGATIVE: %s keeps its one way where the text allows only one: %j", (name, expected) => {
    expect(aims(name)).toEqual(expected);
  });

  it("a vampire's and a permanent's printed action, the same way", () => {
    expect(vampireDef("Eurayle Gelasia Mylonas (G4)").action).toMatchObject({ directed: false, aim: "either" });
    expect(vampireDef("Victoria Ash (G2)").action).toMatchObject({ directed: true, aim: "either" });
    expect(cardDef("Leonardo, Mortician").action).toMatchObject({ directed: false, aim: "either" });
    // NEGATIVE: "a vampire or mummy you control"; "controlled by your
    // predator or prey"; "each other ready Sabbat vampire you control".
    expect(vampireDef("Abdelsobek (G5)").action).toEqual({ directed: false, stealth: 1 });
    expect(vampireDef("Nostoket (G4)").action).toEqual({ directed: true });
    expect(cardDef("Chalice of Kinship").action).toEqual({ directed: false, stealth: 1 });
  });

  it("fails toward both ways: a target it doesn't know, with or without an article", () => {
    for (const text of ["Vex a mummy.", "Unlock ready vampires.", "Burn target ally.", "Burn 1 card in play."]) {
      expect(readAim(text, false), text).toBe("either");
    }
    expect(readAim("Unlock this vampire.", false)).toBeUndefined();
    expect(readAim("Unlock vampires you control.", false)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// At the table
// ---------------------------------------------------------------------------

describe("the player says whom the action is aimed at", () => {
  const PANACEA = "play:Panacea:basic:V1:";

  it("a card with no Ⓓ is offered undirected, and at each other Methuselah", () => {
    const { plays } = table(cardDef("Patronage"));
    expect(plays().map((o) => o.id)).toEqual(
      ["undirected", "Bob", "Carol"].map((at) => `play:Patronage:basic:V1:${at}:h1`),
    );
  });

  it("undirected, the prey and the predator may block; aimed at Carol, she alone may", () => {
    const own = table(cardDef("Patronage"));
    expect(announce(own.state, own.engine, "play:Patronage:basic:V1:undirected:h1")).toMatchObject({
      directed: false,
      asked: ["Bob", "Carol"],
    });
    const hers = table(cardDef("Patronage"));
    expect(announce(hers.state, hers.engine, "play:Patronage:basic:V1:Carol:h1")).toEqual({
      directed: true,
      at: "Carol",
      asked: ["Carol"],
    });
  });

  it("a Ⓓ card that can target your own minion is offered undirected too", () => {
    const { state, engine, plays } = table(cardDef("Jar the Soul"));
    const basic = plays().map((o) => o.id).filter((id) => id.startsWith("play:Jar the Soul:basic"));
    expect(basic).toEqual(["undirected", "Bob", "Carol"].map((at) => `play:Jar the Soul:basic:V1:${at}:h1`));
    expect(announce(state, engine, basic[0]!).directed).toBe(false);
  });

  it("NEGATIVE: an ousted Methuselah isn't offered, and a one-way card isn't asked", () => {
    const panacea = table(cardDef("Panacea"));
    panacea.state.seats[2]!.ousted = true;
    const ids = panacea.plays().map((o) => o.id);
    expect(ids.some((id) => id.startsWith(`${PANACEA}`) && id.includes(":Bob:"))).toBe(true);
    expect(ids.some((id) => id.includes(":Carol:"))).toBe(false);
    expect(table(cardDef("Whispers from the Dead")).plays().map((o) => o.id)).toEqual([
      "play:Whispers from the Dead:basic:V1:h1",
      "play:Whispers from the Dead:superior:V1:h1",
    ]);
    expect(table(cardDef("Passion")).plays().map((o) => o.id)).not.toContain("play:Passion:basic:V1:undirected:h1");
  });

  it("a vampire's printed action offers both, and is directed only at the Methuselah named", () => {
    const def = vampireDef("Eurayle Gelasia Mylonas (G4)");
    const game = (): { state: GameState; engine: VtesEngine } => {
      const state = threeSeatGame();
      state.handPlay = { cards: {}, vampires: { V1: def } };
      Object.assign(state.seats[0]!.minions[0]!, { name: def.name, blood: 5 });
      state.seats[0]!.minions[0]!.attached = [
        { card: { id: "V1", name: def.name }, locked: false, usedThisPhase: false, statics: {}, tags: [] },
      ];
      return { state, engine: new VtesEngine(state, registryFor(state, testRegistry)) };
    };
    const base = `act:${def.name}:V1:hand:V1`;
    const a = game();
    expect((a.engine.decision()?.options ?? []).map((o) => o.id).filter((id) => id.startsWith(base))).toEqual([
      base,
      `${base}:Bob`,
      `${base}:Carol`,
    ]);
    expect(announce(a.state, a.engine, base)).toMatchObject({ directed: false, asked: ["Bob", "Carol"] });
    const b = game();
    expect(announce(b.state, b.engine, `${base}:Bob`)).toEqual({ directed: true, at: "Bob", asked: ["Bob"] });
  });

  it("a def saved before December 24, 2026 keeps its one way and its option ids", () => {
    const saved = (name: string): HandCardDef => {
      const d = structuredClone(cardDef(name));
      for (const m of d.modes) delete m.aim;
      return d;
    };
    expect(table(saved("Patronage")).plays().map((o) => o.id)).toEqual(["play:Patronage:basic:V1:h1"]);
    expect(
      table(saved("Jar the Soul"))
        .plays()
        .map((o) => o.id)
        .filter((id) => id.includes(":basic:")),
    ).toEqual(["Bob", "Carol"].map((at) => `play:Jar the Soul:basic:V1:${at}:h1`));
  });

  it("the menu can ask it as a question, and words the undirected way", () => {
    const { state, plays } = table(cardDef("Patronage"));
    expect(playAxes(plays())).toEqual(["seat"]);
    expect(plays().map((o) => describePlay(o, state).detail.split(", ").at(-1))).toEqual([
      "undirected",
      "at Bob",
      "at Carol",
    ]);
  });
});
