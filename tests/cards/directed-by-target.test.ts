/**
 * An action is directed because of what it targets, not because of a printed
 * Ⓓ (p. 25, and the glossary's "Directed Action"): docs/tzimisce-design.md
 * §8.7. Each card is announced twice, at another Methuselah's minion or card
 * and at the acting Methuselah's own.
 *
 * It's Alice's turn. Her prey is Bob (W, M) and her predator is Carol (N).
 * V2 is Alice's second vampire.
 */
import { describe, expect, it } from "vitest";
import type { ActionFrame, GameState, MinionState, PermanentStatics, VtesEngine } from "../../src/engine/index.ts";
import { actionTargets, minionsDirectedAt } from "../../src/engine/derived.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { attach, board, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const set = (s: GameState, id: string, over: Partial<MinionState>): void => void Object.assign(must(s, id), over);

/** Most of what these cards ask of the acting vampire. */
const able: Tweak = (s) =>
  set(s, "V1", {
    clan: "Salubri",
    capacity: 10,
    blood: 6,
    sect: "sabbat",
    disciplines: Object.fromEntries(
      ["ani", "aus", "dem", "dom", "for", "obl", "obt", "pre", "vic"].map((d) => [d, "superior" as const]),
    ),
  });

const frame = (state: GameState): ActionFrame => {
  const f = state.frames.find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};

/** V1 announces the first option with this prefix. */
function announce(prefix: string, tweak: Tweak, ...hand: string[]): { state: GameState; engine: VtesEngine } {
  const r = board((s) => {
    able(s);
    seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 4, blood: 1 }));
    give(s, "Alice", ...hand);
    tweak(s);
  });
  pick(r.engine, prefix);
  drive(r.engine, () => r.state.frames.some((f) => f.kind === "action"));
  return r;
}
/** Whom the action is directed at; empty when it's undirected. */
function aimedAt(prefix: string, tweak: Tweak, ...hand: string[]): string[] {
  const af = frame(announce(prefix, tweak, ...hand).state);
  expect(af.directed).toBe(actionTargets(af).length > 0);
  return actionTargets(af);
}
/** The seats asked whether to block, in order. */
function askedToBlock({ state, engine }: { state: GameState; engine: VtesEngine }): string[] {
  const asked: string[] = [];
  drive(engine, () => {
    const dp = engine.decision();
    if (dp?.options.some((o) => o.kind === "declareBlock") && !asked.includes(dp.seat)) asked.push(dp.seat);
    return !state.frames.some((f) => f.kind === "action");
  });
  return asked;
}

// ---------------------------------------------------------------------------
// Cards from the hand
// ---------------------------------------------------------------------------

describe("an action card that names a minion", () => {
  const hungry: Tweak = (s) => {
    for (const id of ["M", "W", "V2"]) set(s, id, { blood: 1, capacity: 5 });
  };
  const locked: Tweak = (s) => {
    for (const id of ["M", "V2"]) set(s, id, { locked: true, capacity: 4 });
  };
  const sabbat: Tweak = (s) => {
    for (const id of ["M", "V2", "N"]) set(s, id, { sect: "sabbat", blood: 1, capacity: 5 });
  };

  it.each<[string, string, string, string, Tweak]>([
    ["Touch of Valeren", "basic:V1:action:M", "basic:V1:action:V2", "Bob", hungry],
    ["Precognizant Mobility", "basic:V1:M", "basic:V1:V2", "Bob", locked],
    ["Precognizant Mobility", "superior:V1:M", "superior:V1:V2", "Bob", locked],
    ["Esbat", "basic:V1:M:", "basic:V1:V2:", "Bob", sabbat],
    ["Taunt the Caged Beast", "basic:V1:M", "basic:V1:V2", "Bob", () => {}],
  ])("%s: %s is directed, and %s isn't", (name, theirs, own, who, tweak) => {
    expect(aimedAt(`play:${name}:${theirs}`, tweak, name)).toEqual([who]);
    expect(aimedAt(`play:${name}:${own}`, tweak, name)).toEqual([]);
  });

  it("Fifth Tradition: Hospitality, from a prince", () => {
    const name = "Fifth Tradition: Hospitality";
    const prince: Tweak = (s) => {
      hungry(s);
      set(s, "V1", { sect: "camarilla", title: "prince" });
    };
    expect(aimedAt(`play:${name}:basic:V1:M`, prince, name)).toEqual(["Bob"]);
    expect(aimedAt(`play:${name}:basic:V1:V2`, prince, name)).toEqual([]);
  });

  it("only the target's controller may block, and nobody else is asked", () => {
    const r = announce("play:Precognizant Mobility:superior:V1:N", (s) => set(s, "N", { locked: true }), "Precognizant Mobility");
    set(r.state, "N", { locked: false });
    expect(askedToBlock(r)).toEqual(["Carol"]);
    // CONTROL: on V1's own Methuselah's vampire, prey and then predator.
    const own = announce("play:Precognizant Mobility:superior:V1:V2", locked, "Precognizant Mobility");
    expect(askedToBlock(own)).toEqual(["Bob", "Carol"]);
  });

  it.each([
    ["Entrancement", "superior:V1:AL"],
    ["Far Mastery", "superior:V1:AL"],
    ["Graverobbing", "basic:V1:T"],
    ["Puppet Master", "superior:V1:M"],
  ])("%s prints Ⓓ, and is directed: %s", (name, option) => {
    expect(
      aimedAt(`play:${name}:${option}`, (s) => {
        set(s, "M", { capacity: 4 });
        seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2), makeMinion("T", "Bob", { inTorpor: true }));
      }, name),
    ).toEqual(["Bob"]);
  });

  it("Slaughtering the Herd is directed at the predator, and Revelations [aus] at the prey", () => {
    expect(aimedAt("play:Slaughtering the Herd:superior:V1:N", () => {}, "Slaughtering the Herd")).toEqual(["Carol"]);
    expect(aimedAt("play:Revelations:basic:V1", () => {}, "Revelations")).toEqual(["Bob"]);
    // [AUS] puts it in play, and targets nothing.
    expect(aimedAt("play:Revelations:superior:V1", () => {}, "Revelations")).toEqual([]);
  });
});

describe("an action card with several targets", () => {
  it("Esbat: one of theirs and one of yours is directed at that Methuselah alone", () => {
    const sabbat: Tweak = (s) => {
      for (const id of ["V2", "M", "N"]) set(s, id, { sect: "sabbat", blood: 1, capacity: 5 });
    };
    expect(aimedAt("play:Esbat:basic:V1:V2|M", sabbat, "Esbat")).toEqual(["Bob"]);
    const both = announce("play:Esbat:basic:V1:M|N", sabbat, "Esbat");
    expect(actionTargets(frame(both.state))).toEqual(["Bob", "Carol"]);
    expect(minionsDirectedAt(both.state, frame(both.state)).map((m) => m.id)).toEqual(["M", "N"]);
    expect(askedToBlock(both)).toEqual(["Bob", "Carol"]);
  });

  it("Taunt the Caged Beast [ANI] is directed at the predator and the prey", () => {
    const r = announce("play:Taunt the Caged Beast:superior:V1", () => {}, "Taunt the Caged Beast");
    expect(actionTargets(frame(r.state))).toEqual(["Bob", "Carol"]);
  });

  it("Patshiv is directed at everyone whose Ravnos it feeds, and at nobody when they're all yours", () => {
    const ravnos = (...who: string[]): Tweak => (s) => {
      for (const id of ["V1", "V2", ...who]) set(s, id, { clan: "Ravnos", blood: 1 });
    };
    expect(aimedAt("play:Patshiv", ravnos("N"), "Patshiv")).toEqual(["Carol"]);
    expect(aimedAt("play:Patshiv", ravnos("M", "N"), "Patshiv")).toEqual(["Bob", "Carol"]);
    expect(aimedAt("play:Patshiv", ravnos(), "Patshiv")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Cards in play
// ---------------------------------------------------------------------------

describe("burning a card on a minion is directed at the minion's controller, whoever played it [LSJ 20010328]", () => {
  const on = (name: string, bearer: string, controller: string): Tweak => (s) =>
    void attach(s, bearer, "z", name, { controller, owner: controller });

  it.each(["Pulled Fangs", "Darksight", "The Haunting", "Sculpt the Flesh"])("%s", (name) => {
    const burn = `act:${name}:z:burn:V1`;
    // Alice played it on Bob's M; Bob played it on Alice's V2, and on V1.
    expect(aimedAt(burn, on(name, "M", "Alice"))).toEqual(["Bob"]);
    expect(aimedAt(burn, on(name, "V2", "Bob"))).toEqual([]);
    expect(aimedAt(burn, on(name, "V1", "Bob"))).toEqual([]);
  });

  it.each(["Bonecraft", "Shattered Mirror"])("%s: only its bearer burns it, so it's never directed", (name) => {
    expect(aimedAt(`act:${name}:z:burn:V1`, on(name, "V1", "Bob"))).toEqual([]);
    const { engine } = board((s) => {
      able(s);
      on(name, "M", "Alice")(s);
    });
    expect(offered(engine, `act:${name}`)).toBe(false);
  });

  it.each(["Phantasmagoria", "Cardinal Sin: Failure of Mission"])(
    "%s: \"you still control this card\", so it's directed at the player",
    (name) => {
      const burn = `act:${name}:z:burn:V1`;
      expect(aimedAt(burn, on(name, "V2", "Carol"))).toEqual(["Carol"]);
      expect(aimedAt(burn, on(name, "M", "Alice"))).toEqual([]);
    },
  );

  it("a master is controlled by the Methuselah who played it (p. 9): Haven Uncovered", () => {
    expect(testRegistry["Haven Uncovered"]!.isMasterCard).toBe(true);
    // Only the bearer burns it.
    expect(aimedAt("act:Haven Uncovered:z:burn:V2", on("Haven Uncovered", "V2", "Bob"))).toEqual(["Bob"]);
  });
});

describe("actions that cards in play grant", () => {
  it("Heartblood of the Clan: feeding another Methuselah's is directed, and feeding yours isn't", () => {
    const heart = (who: string): Tweak => (s) => {
      set(s, "V1", { clan: "Banu Haqim" });
      seat(s, who).permanents.push({
        card: { id: "z", name: "Heartblood of the Clan" },
        controller: who,
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: [...(testRegistry["Heartblood of the Clan"]!.permanentTags ?? [])],
      });
    };
    expect(aimedAt("act:Heartblood of the Clan:z:feed:V1", heart("Bob"))).toEqual(["Bob"]);
    expect(aimedAt("act:Heartblood of the Clan:z:feed:V1", heart("Alice"))).toEqual([]);
  });

  it("Saulot's Healing Touch: healing another Methuselah's minion is directed, and healing yours isn't", () => {
    const touch: Tweak = (s) => {
      set(s, "V1", { clan: "Salubri" });
      for (const id of ["M", "V2"]) set(s, id, { blood: 1, capacity: 5 });
      attach(s, "V1", "z", "Saulot's Healing Touch", { controller: "Alice", owner: "Alice" });
    };
    expect(aimedAt("act:Saulot's Healing Touch:z:heal:V1:M", touch)).toEqual(["Bob"]);
    expect(aimedAt("act:Saulot's Healing Touch:z:heal:V1:V2", touch)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// What reads directedness
// ---------------------------------------------------------------------------

describe("Secure Haven: \"cannot be the target of other Methuselahs' actions\"", () => {
  const haven: Tweak = (s) => {
    for (const id of ["M", "W"]) set(s, id, { sect: "sabbat", blood: 1, capacity: 5 });
    attach(s, "M", "sh", "Secure Haven", { controller: "Bob", owner: "Bob" });
  };
  const targets = (name: string, tweak: Tweak): string[] => {
    const { engine } = board((s) => {
      able(s);
      haven(s);
      give(s, "Alice", name);
      tweak(s);
    });
    return ids(engine).filter((i) => i.includes(name));
  };

  it.each<[string, Tweak]>([
    ["Esbat", () => {}],
    ["Precognizant Mobility", (s) => { for (const id of ["M", "W"]) set(s, id, { locked: true, capacity: 4 }); }],
    ["Saulot's Healing Touch", (s) => {
      set(s, "V1", { clan: "Salubri" });
      attach(s, "V1", "z", "Saulot's Healing Touch", { controller: "Alice", owner: "Alice" });
    }],
    ["Distraction", (s) => set(s, "V1", { disciplines: { cel: "superior" } })],
    ["Horseshoes", (s) => set(s, "V1", { disciplines: { pot: "superior" } })],
    ["Charnas the Imp", (s) => set(s, "V1", { clan: "Tremere" })],
    ["Cave of Apples", (s) => {
      set(s, "V1", { clan: "Ministry" });
      seat(s, "Alice").permanents.push({
        card: { id: "z", name: "Cave of Apples" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["location"],
      });
    }],
    ["Heartrender", (s) => {
      for (const id of ["M", "W"]) set(s, id, { kind: "ally" });
      seat(s, "Alice").minions.push(makeAlly("hr", "Alice", 1, { name: "Heartrender" }));
      attach(s, "hr", "hr", "Heartrender");
    }],
  ])("%s can't target its bearer, and still can target W", (name, tweak) => {
    const found = targets(name, tweak);
    expect(found.filter((i) => /[:|]W\b/.test(i)).length).toBeGreaterThan(0);
    expect(found.filter((i) => /[:|]M\b/.test(i))).toEqual([]);
  });

  it("its own controller's action still can: Horseshoes", () => {
    const found = targets("Horseshoes", (s) => {
      set(s, "V1", { disciplines: { pot: "superior" } });
      const v2 = makeMinion("V2", "Alice", { capacity: 4, blood: 1 });
      seat(s, "Alice").minions.push(v2);
      attach(s, "V2", "sh2", "Secure Haven", { controller: "Alice", owner: "Alice" });
    });
    expect(found.some((i) => i.startsWith("play:Horseshoes:superior:V1:V2"))).toBe(true);
  });

  it("a bar on Potence is asked with the card's Discipline, and doesn't bar Distraction", () => {
    const shy: Tweak = (s) => {
      set(s, "V1", { disciplines: { pot: "superior", cel: "superior" } });
      attach(s, "W", "x", "Raven Spy", { statics: { untargetableByDisciplines: ["pot"] } });
    };
    expect(targets("Horseshoes", shy).filter((i) => i.includes(":W:"))).toEqual([]);
    expect(targets("Distraction", shy).filter((i) => i.includes(":W:")).length).toBe(1);
  });

  // "Actions that target retainers, equipment, or other cards on the minion
  // are allowed" [TOM 19951208-1] [LSJ 19980302-1].
  it.each<[string, string, Tweak]>([
    ["Cryptic Mission", "rM", (s) => set(s, "V1", { disciplines: { tha: "superior" } })],
    ["Far Mastery", "rM", () => {}],
    ["Virgil (G2)", "rM", (s) => void attach(s, "V1", "V1", "Virgil (G2)")],
    ["Aniel (G7)", "gM", (s) => void attach(s, "V1", "V1", "Aniel (G7)")],
  ])("%s can still target a card on its bearer, and not the bearer", (name, card, tweak) => {
    const found = targets(name, (s) => {
      attach(s, "M", "rM", "Raven Spy", { tags: ["retainer"], life: 1 });
      attach(s, "M", "gM", "Cats' Guidance");
      for (const id of ["M", "W"]) set(s, id, { corruption: { Alice: 1 } });
      tweak(s);
    });
    expect(found.filter((i) => i.includes(`:${card}`)).length).toBeGreaterThan(0);
    expect(found.filter((i) => /[:|]M\b/.test(i))).toEqual([]);
  });

  it("CONTROL: Aniel's corruption counter is on the minion, so only W's can be burned", () => {
    const found = targets("Aniel (G7)", (s) => {
      for (const id of ["M", "W"]) set(s, id, { corruption: { Alice: 1 } });
      attach(s, "V1", "V1", "Aniel (G7)");
    });
    expect(found.filter((i) => i.includes(":corrupt:"))).toEqual(["act:Aniel (G7):V1:granted:V1:corrupt:W"]);
  });

  describe("Patshiv doesn't feed another Methuselah's (owner, December 24, 2026)", () => {
    /** V2, M, W, and N are Ravnos with 1 blood, and `havened` have the bar. */
    const ravnos = (
      havened: string[],
      bar: PermanentStatics = { untargetableByOthers: true },
      not: string[] = [],
    ): Tweak => (s) => {
      for (const id of ["V1", "V2", "M", "W", "N"]) set(s, id, { clan: "Ravnos", blood: 1, capacity: 5 });
      for (const id of not) set(s, id, { clan: "Brujah" });
      for (const id of havened) {
        const by = must(s, id).controller;
        attach(s, id, `sh-${id}`, "Secure Haven", { controller: by, owner: by, statics: bar });
      }
    };
    /** Whom it's directed at, and who gained the blood. */
    const patshiv = (tweak: Tweak): { at: string[]; fed: string[] } => {
      const { state, engine } = announce("play:Patshiv", tweak, "Patshiv");
      const at = actionTargets(frame(state));
      drive(engine, () => !state.frames.some((f) => f.kind === "action"));
      return { at, fed: ["V2", "M", "W", "N"].filter((id) => must(state, id).blood === 2) };
    };

    it("feeds everyone's without it, and leaves out a rival's bearer with it", () => {
      expect(patshiv(ravnos([]))).toEqual({ at: ["Bob", "Carol"], fed: ["V2", "M", "W", "N"] });
      expect(patshiv(ravnos(["M"]))).toEqual({ at: ["Bob", "Carol"], fed: ["V2", "W", "N"] });
    });

    it("a Methuselah whose only Ravnos can't be a target isn't one that it's directed at", () => {
      expect(patshiv(ravnos(["N"]))).toEqual({ at: ["Bob"], fed: ["V2", "M", "W"] });
      // Nobody else is a target, so it's undirected.
      expect(patshiv(ravnos(["N"], undefined, ["M", "W"]))).toEqual({ at: [], fed: ["V2"] });
      expect(patshiv(ravnos([], undefined, ["M", "W"]))).toEqual({ at: ["Carol"], fed: ["V2", "N"] });
    });

    it("its own controller's Patshiv still feeds it", () => {
      expect(patshiv(ravnos(["V2"])).fed).toEqual(["V2", "M", "W", "N"]);
    });

    it("every bar counts: Shadow Cloak's asks what Disciplines the acting minion has", () => {
      // `able` gives V1 Auspex, and not Protean.
      const except = (discipline: string) => ({ untargetableExceptDiscipline: { discipline, level: "basic" as const } });
      expect(patshiv(ravnos(["N"], except("aus"))).fed).toContain("N");
      expect(patshiv(ravnos(["N"], except("pro")))).toEqual({ at: ["Bob"], fed: ["V2", "M", "W"] });
      // "Actions requiring Presence" isn't Patshiv.
      expect(patshiv(ravnos(["N"], { untargetableByDisciplines: ["pre"] })).fed).toContain("N");
    });
  });
});

describe("Szlachta Bodyguard: \"an action directed at a minion you control\"", () => {
  const BURN = "Szlachta Bodyguard";
  /** Is Bob ever offered the bodyguard during this action? */
  const guards = (prefix: string, tweak: Tweak, hand: string): boolean => {
    const { state, engine } = announce(prefix, (s) => {
      attach(s, "W", "sz", BURN, { controller: "Bob", owner: "Bob", life: 2 });
      for (const id of ["V2", "M", "N"]) set(s, id, { sect: "sabbat", blood: 1, capacity: 5 });
      tweak(s);
    }, hand);
    let seen = false;
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob" && ids(engine).some((i) => i.includes(BURN))) seen = true;
      return !state.frames.some((f) => f.kind === "action");
    });
    return seen;
  };
  it("answers a friendly action on Bob's vampire, one of two targets included", () => {
    expect(guards("play:Touch of Valeren:basic:V1:action:M", () => {}, "Touch of Valeren")).toBe(true);
    expect(guards("play:Esbat:basic:V1:M|N", () => {}, "Esbat")).toBe(true);
  });
  it("NEGATIVE: not one on Alice's own vampire, or on Carol's", () => {
    expect(guards("play:Touch of Valeren:basic:V1:action:V2", () => {}, "Touch of Valeren")).toBe(false);
    expect(guards("play:Touch of Valeren:basic:V1:action:N", () => {}, "Touch of Valeren")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// What stays undirected
// ---------------------------------------------------------------------------

describe("still undirected", () => {
  it("an action that targets an ash heap, even another Methuselah's [LSJ 20010627]", () => {
    const ally: Tweak = (s) => {
      set(s, "V1", { clan: "Hecata" });
      seat(s, "Bob").ashHeap = [{ id: "ash0", name: "Political Ally" }];
    };
    expect(aimedAt("play:Psychophagia:basic:V1", ally, "Psychophagia")).toEqual([]);
    expect(aimedAt("play:Putrescent Sustenance:superior:V1", ally, "Putrescent Sustenance")).toEqual([]);
  });

  it("CONTROL: Shroud of Decay [OBL] burns that Methuselah's pool too, so it's directed at them alone", () => {
    const heap: Tweak = (s) => {
      seat(s, "Bob").ashHeap = Array.from({ length: 8 }, (_, i) => ({ id: `ash${i}`, name: "Conditioning" }));
    };
    const name = "Shroud of Decay";
    expect(aimedAt(`play:${name}:superior:V1`, heap, name)).toEqual(["Bob"]);
    expect(askedToBlock(announce(`play:${name}:superior:V1`, heap, name))).toEqual(["Bob"]);
    // Its bleed is directed, as every bleed is.
    expect(aimedAt(`play:${name}:basic:V1`, heap, name)).toEqual(["Bob"]);
  });

  it("the announcement says what the frame says", () => {
    const { state } = announce("play:Esbat:basic:V1:M|N", (s) => {
      for (const id of ["M", "N"]) set(s, id, { sect: "sabbat", blood: 1, capacity: 5 });
    }, "Esbat");
    const e = events(state, "ActionAnnounced")[0]!;
    expect([e.directed, e.targetSeats, e.targetMinions]).toEqual([true, ["Bob", "Carol"], ["M", "N"]]);
  });
});
