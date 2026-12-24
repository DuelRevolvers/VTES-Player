/**
 * The Report a problem form and its sending (docs/meialua-ideas-design.md
 * §8.5). There is no page in these tests: `ReportSession` holds the rules,
 * and `sendReport` takes a stand-in for `fetch`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { toSave } from "../../src/ui/history.ts";
import { isGameReport, openedReportFrom, REPORT_URL, sendReport } from "../../src/ui/report.ts";
import type { GameReport } from "../../src/ui/report.ts";
import {
  openReportForm,
  REPORT_CATEGORIES,
  reportFields,
  reportFormHtml,
  reportNote,
  reportOutcomeHtml,
  reportProblems,
  ReportSession,
} from "../../src/ui/reportform.ts";
import type { ReportFields } from "../../src/ui/reportform.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 60 };

const make = (fields: ReportFields): GameReport => ({
  kind: "vtes-report",
  reportVersion: 1,
  platformVersion: "0",
  createdAt: "2026-12-24T00:00:00.000Z",
  description: fields.description,
  log: [],
  save: toSave(setup, []),
});

const typed = { category: "Game stuck", type: "", description: "Nothing happens." };
const report = make(reportFields(typed));

/** A fetch whose reply body is `body`. */
const answers = (body: string) => vi.fn(async () => new Response(body));

/** A fetch that answers only by failing when it is aborted. */
const hangs = vi.fn(
  (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new Error("aborted")));
    }),
);

afterEach(() => void vi.useRealTimers());

describe("what is missing", () => {
  it("names each empty box", () => {
    expect(Object.keys(reportProblems({ category: "", type: "", description: " " }))).toEqual([
      "category",
      "description",
    ]);
    expect(reportProblems(typed)).toEqual({});
  });

  it("wants the type only for Other", () => {
    expect(reportProblems({ ...typed, category: "Other" }).type).toBeDefined();
    expect(reportProblems({ ...typed, category: "Other", type: "Sound" })).toEqual({});
  });

  it("puts the type in the category, within what the mailer keeps", () => {
    expect(reportFields({ ...typed, category: "Other", type: " Sound " }).category).toBe("Other: Sound");
    expect(reportFields(typed).category).toBe("Game stuck");
    expect(REPORT_CATEGORIES).toHaveLength(8);
    expect("Other: ".length + 50).toBeLessThanOrEqual(60);
  });
});

describe("the category field", () => {
  it("is optional, so an old report still opens", () => {
    expect(report.category).toBeUndefined();
    expect(isGameReport(report)).toBe(true);
    expect(openedReportFrom(report).kind).toBe("game");
    expect(isGameReport({ ...report, category: "Game stuck" })).toBe(true);
    expect(isGameReport({ ...report, category: 3 })).toBe(false);
  });
});

describe("sending", () => {
  const url = "https://example.invalid/exec";

  it("posts plain text with no credentials, and only the report", async () => {
    const fetch = answers(`{"ok":true}`);
    expect(await sendReport(report, { url, fetch })).toBe(true);
    const [to, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(to).toBe(url);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "text/plain;charset=utf-8" });
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("follow");
    expect(JSON.parse(init.body as string)).toEqual(JSON.parse(JSON.stringify(report)));
  });

  it("succeeds only on a readable ok: true", async () => {
    for (const body of [`{"ok":false,"reason":"limit"}`, `{"ok":"true"}`, "null", "<html>Sign in</html>", ""]) {
      expect(await sendReport(report, { url, fetch: answers(body) }), body).toBe(false);
    }
  });

  it("fails on a network error", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("offline");
    });
    expect(await sendReport(report, { url, fetch })).toBe(false);
  });

  it("gives up after 30 seconds", async () => {
    vi.useFakeTimers();
    let result: boolean | undefined;
    void sendReport(report, { url, fetch: hangs }).then((ok) => (result = ok));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBe(false);
  });

  it("sends nothing while there is no address", async () => {
    const fetch = answers(`{"ok":true}`);
    expect(await sendReport(report, { url: "", fetch })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("goes to the owner's script by default, and never to an email address", async () => {
    const fetch = answers(`{"ok":true}`);
    expect(await sendReport(report, { fetch })).toBe(true);
    expect(fetch).toHaveBeenCalledWith(REPORT_URL, expect.anything());
    expect(REPORT_URL).toMatch(/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/);
  });
});

describe("the session", () => {
  it("sends nothing while a box is empty", async () => {
    const send = vi.fn(async () => true);
    const session = new ReportSession(make, send);
    expect((await session.send({ ...typed, description: "" })).description).toBeDefined();
    expect(send).not.toHaveBeenCalled();
    expect(session.phase).toBe("form");
  });

  it("sends once however often it is pressed", async () => {
    let finish = (_ok: boolean): void => undefined;
    const send = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const session = new ReportSession(make, send);
    const first = session.send(typed);
    void session.send(typed);
    void session.retry();
    expect(session.phase).toBe("sending");
    finish(true);
    await first;
    expect(send).toHaveBeenCalledTimes(1);
    expect(session.phase).toBe("sent");
  });

  it("keeps what was typed for Try again and Download", async () => {
    const sent: GameReport[] = [];
    const send = vi.fn(async (r: GameReport) => {
      sent.push(r);
      return sent.length > 1;
    });
    const session = new ReportSession(make, send);
    await session.send({ category: "Other", type: "Sound", description: "No sound." });
    expect(session.phase).toBe("failed");
    await session.retry();
    expect(session.phase).toBe("sent");
    expect(sent[1]).toEqual(sent[0]);
    expect(session.report).toMatchObject({ category: "Other: Sound", description: "No sound." });
  });

  it("a sender that throws is a failure", async () => {
    const session = new ReportSession(make, async () => {
      throw new Error("boom");
    });
    await session.send(typed);
    expect(session.phase).toBe("failed");
  });

  it("Cancel stops the send, and a late answer changes nothing", async () => {
    const session = new ReportSession(make, (r, signal) =>
      sendReport(r, { url: "https://example.invalid/exec", fetch: hangs, signal }),
    );
    const sending = session.send(typed);
    session.cancel();
    await sending;
    expect(session.phase).toBe("closed");
  });
});

describe("what the form says", () => {
  it("tells a host and a guest what goes with the report", () => {
    expect(reportNote(true)).toContain("every player's hand and deck");
    expect(reportNote(false)).toBe("Sending includes what your seat can see of this game.");
  });

  it("offers Try again only when it was not sent", () => {
    expect(reportOutcomeHtml(true)).toContain("Report Sent");
    expect(reportOutcomeHtml(true)).not.toContain(`data-act="retry"`);
    expect(reportOutcomeHtml(false)).toContain("Report not sent");
    expect(reportOutcomeHtml(false)).toContain(`data-act="retry"`);
  });

  it("answers quietly where there is no page", async () => {
    await expect(openReportForm({ make, host: true })).resolves.toBeUndefined();
  });

  it("shows no email address, in the markup or the source", () => {
    const address = /[\w.+-]+@[\w-]+\.\w+/;
    // The pattern has to be able to find one.
    expect(address.test(["someone", "example.com"].join("@"))).toBe(true);
    for (const html of [reportFormHtml(true), reportOutcomeHtml(false)]) expect(html).not.toContain("@");
    for (const file of ["reportform.ts", "report.ts"]) {
      const source = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", file), "utf8");
      expect(source).not.toMatch(address);
    }
  });
});

describe("the report viewer", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "render.ts"), "utf8");

  it("shows the category escaped, and only when the report has one", () => {
    expect(source).toContain("const category = v.category ? ");
    expect(source).toContain("${esc(v.category)}");
  });
});
