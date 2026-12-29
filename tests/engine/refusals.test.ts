import { describe, it, expect } from "vitest";
import { RefusalSink, versionKey, versionOf } from "../../src/engine/refusals.ts";

describe("RefusalSink (docs/meialua-ideas-design.md §4.6.1)", () => {
  it("keeps the reason that got furthest through the gates", () => {
    const s = new RefusalSink();
    s.record("c1", { code: "actor" });
    s.record("c1", { code: "discipline", detail: "superior Animalism" });
    s.record("c1", { code: "window" });
    expect(s.reasonFor("c1")).toEqual({ code: "discipline", detail: "superior Animalism" });
  });

  it("keeps the first reason on a tie", () => {
    const s = new RefusalSink();
    s.record("c1", { code: "clan", detail: "Brujah" });
    s.record("c1", { code: "sect", detail: "Sabbat" });
    expect(s.reasonFor("c1")).toEqual({ code: "clan", detail: "Brujah" });
  });

  it("lets a filter's reason replace a higher-ranked gate reason", () => {
    const s = new RefusalSink();
    s.record("c1", { code: "discipline", detail: "basic ani" });
    s.set("c1", { code: "actor", detail: "must hunt" });
    expect(s.reasonFor("c1")).toEqual({ code: "actor", detail: "must hunt" });
  });

  it("reports window for a card never asked, other for one asked with no reason", () => {
    const s = new RefusalSink();
    s.asked("c2");
    expect(s.reasonFor("c1")).toEqual({ code: "window" });
    expect(s.reasonFor("c2")).toEqual({ code: "other" });
  });

  it("keeps a reason for each version, and the card's own reason without one", () => {
    const s = new RefusalSink();
    s.record("c1", { code: "discipline", detail: "superior aus", mode: "superior" });
    s.record("c1", { code: "actor", detail: "the blocking minion", mode: "superior" });
    expect(s.reasonFor("c1")).toEqual({ code: "discipline", detail: "superior aus" });
    // Whoever is not the blocker has the Discipline, so that's not what's missing.
    expect(s.versionsRefused("c1", new Set(["basic"]))).toEqual({
      superior: { code: "actor", detail: "the blocking minion" },
    });
  });

  it("puts a reason about the game over one about a minion", () => {
    const s = new RefusalSink();
    s.record("c1", { code: "cost", detail: "1 blood", mode: "superior" });
    s.record("c1", { code: "window", detail: "stealth not needed", mode: "superior" });
    expect(s.versionsRefused("c1", new Set(["basic"]))?.["superior"]?.code).toBe("window");
  });

  it("lists no version that is offered, that a filter dropped, or that reads like an offered one", () => {
    const s = new RefusalSink();
    const r = { code: "cost" } as const;
    for (const mode of ["basic", "basic:press", "superior", "superior:press"]) s.record("c1", { ...r, mode });
    expect(s.versionsRefused("c1", new Set())).toBeNull();
    s.allow("c1", "superior:press");
    expect(s.versionsRefused("c1", new Set(["basic:maneuver"]))).toEqual({ "basic:press": r, superior: r });
    expect(versionOf("basic:press")).toEqual({ level: "basic", variant: "press" });
    expect(versionOf(versionKey("superior"))).toEqual({ level: "superior" });
  });
});
