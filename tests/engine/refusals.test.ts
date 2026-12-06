import { describe, it, expect } from "vitest";
import { RefusalSink } from "../../src/engine/refusals.ts";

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
});
