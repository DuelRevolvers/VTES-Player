/**
 * The **Report a problem** form (docs/meialua-ideas-design.md §8.5): a
 * category, what happened, and Send Report; then what became of it.
 *
 * `ReportSession` is the rules (what is missing, one send at a time, what
 * Cancel stops); `openReportForm` draws it in `dialog.ts`'s box. The form
 * stays on the page while it sends, so what was typed is never rebuilt.
 */

import { openPopup } from "./dialog.ts";
import { downloadReport, sendReport } from "./report.ts";
import type { GameReport } from "./report.ts";

/** The dropdown, in order. The last one asks for the type in words. */
export const REPORT_CATEGORIES = [
  "Card or rule works wrong",
  "Missing or wrong choice",
  "Game stuck",
  "Strange bot play",
  "Display problem",
  "Multiplayer or connection",
  "Saving or loading",
  "Other",
];

const OTHER = "Other";

/** The mailer keeps 60 characters of a category, "Other: " included. */
const MAX_TYPE = 50;
/** And this much of what happened. */
const MAX_WORDS = 10000;

/** What the boxes hold. */
export interface ReportInput {
  category: string;
  type: string;
  description: string;
}

/** What is missing, by box. Empty means it can be sent. */
export type ReportProblems = Partial<Record<keyof ReportInput, string>>;

export function reportProblems(input: ReportInput): ReportProblems {
  const problems: ReportProblems = {};
  if (!REPORT_CATEGORIES.includes(input.category)) problems.category = "Choose a category.";
  if (input.category === OTHER && input.type.trim() === "") problems.type = "Say what type of problem it is.";
  if (input.description.trim() === "") problems.description = "Write what happened.";
  return problems;
}

/** What goes in the report: the category, with the type for Other. */
export interface ReportFields {
  category: string;
  description: string;
}

export function reportFields(input: ReportInput): ReportFields {
  return {
    category: input.category === OTHER ? `${OTHER}: ${input.type.trim()}` : input.category,
    description: input.description.trim(),
  };
}

export type ReportSender = (report: GameReport, signal: AbortSignal) => Promise<boolean>;

export type ReportPhase = "form" | "sending" | "sent" | "failed" | "closed";

export class ReportSession {
  phase: ReportPhase = "form";
  /** The report being sent; what Download and Try again use. */
  report: GameReport | null = null;
  private readonly make: (fields: ReportFields) => GameReport;
  private readonly sender: ReportSender;
  private abort: AbortController | null = null;

  constructor(
    make: (fields: ReportFields) => GameReport,
    sender: ReportSender = (report, signal) => sendReport(report, { signal }),
  ) {
    this.make = make;
    this.sender = sender;
  }

  /** Send what is typed, or say what is missing and send nothing. */
  async send(input: ReportInput): Promise<ReportProblems> {
    if (this.phase !== "form") return {};
    const problems = reportProblems(input);
    if (Object.keys(problems).length > 0) return problems;
    const fields = reportFields(input);
    this.report = { ...this.make(fields), category: fields.category };
    await this.post();
    return {};
  }

  /** The same report again. */
  async retry(): Promise<void> {
    if (this.phase === "failed") await this.post();
  }

  cancel(): void {
    this.phase = "closed";
    this.abort?.abort();
  }

  private async post(): Promise<void> {
    this.phase = "sending";
    const abort = (this.abort = new AbortController());
    const ok = await this.sender(this.report!, abort.signal).catch(() => false);
    // Cancelled while it was out: the box is gone and stays gone.
    if ((this.phase as ReportPhase) === "closed") return;
    this.phase = ok ? "sent" : "failed";
  }
}

/** What sending gives away, which depends on who holds the game. */
export const reportNote = (host: boolean): string =>
  host
    ? "Sending includes a record of this game, with every player's hand and deck, so the problem can be replayed."
    : "Sending includes what your seat can see of this game.";

export function reportFormHtml(host: boolean): string {
  const why = (box: keyof ReportInput): string => `<span class="why" data-why="${box}" role="alert"></span>`;
  return `<h2>Report a problem</h2>
    <label>What kind of problem is it?
      <select name="category">
        <option value="">Choose one…</option>
        ${REPORT_CATEGORIES.map((k) => `<option>${k}</option>`).join("")}
      </select>${why("category")}</label>
    <label data-other hidden>Type of problem
      <input type="text" name="type" maxlength="${MAX_TYPE}" placeholder="A few words" data-enter="[data-act=send]">${why("type")}</label>
    <label>What happened?
      <textarea name="description" rows="6" maxlength="${MAX_WORDS}" placeholder="What you did, what you expected, and what happened instead"></textarea>${why("description")}</label>
    <p class="fine">${reportNote(host)}</p>
    <div class="askrow">
      <button type="button" data-act="cancel">Cancel</button>
      <button type="button" class="primary" data-act="send">Send Report</button>
    </div>`;
}

export function reportOutcomeHtml(sent: boolean): string {
  const download = `<button type="button"${sent ? ` class="primary"` : ""} data-act="download">Download report</button>`;
  return `<h2>${sent ? "Report Sent" : "Report not sent"}</h2>
    <p>${
      sent
        ? "Thanks for the report. Do you want to download a copy?"
        : "The report couldn't be sent. Check your internet connection and try again, or download the report to keep it."
    }</p>
    <div class="askrow">
      <button type="button" data-act="cancel">Cancel</button>
      ${download}
      ${sent ? "" : `<button type="button" class="primary" data-act="retry">Try again</button>`}
    </div>`;
}

export interface ReportForm {
  /** Build the report. The caller took the game at the click. */
  make: (fields: ReportFields) => GameReport;
  /** True when this player holds the whole game. */
  host: boolean;
  /** For tests. */
  send?: ReportSender;
}

/** Ask, send, and say how it went. Resolves when the box is closed. */
export function openReportForm(form: ReportForm): Promise<void> {
  return openPopup<void>({
    label: "Report a problem",
    className: "rep",
    cancelValue: undefined,
    // A stray click must not throw away what somebody typed.
    backdrop: false,
    build(popup) {
      const { card } = popup;
      const session = new ReportSession(form.make, form.send);
      card.innerHTML = reportFormHtml(form.host);

      const get = <T extends Element>(q: string): T => card.querySelector<T>(q)!;
      const category = get<HTMLSelectElement>("[name=category]");
      const type = get<HTMLInputElement>("[name=type]");
      const description = get<HTMLTextAreaElement>("[name=description]");

      category.addEventListener("change", () => {
        get<HTMLElement>("[data-other]").hidden = category.value !== OTHER;
      });

      const show = (problems: ReportProblems): void => {
        for (const el of Array.from(card.querySelectorAll<HTMLElement>("[data-why]"))) {
          el.textContent = problems[el.dataset["why"] as keyof ReportInput] ?? "";
        }
      };

      /** Draw what a finished or started send leaves on the card. */
      const settle = (): void => {
        if (session.phase !== "sent" && session.phase !== "failed") return;
        card.innerHTML = reportOutcomeHtml(session.phase === "sent");
        get<HTMLElement>(".primary").focus();
      };

      const busy = (button: HTMLButtonElement): void => {
        button.textContent = "Sending…";
        button.disabled = true;
        for (const el of [category, type, description]) el.disabled = true;
        get<HTMLElement>("[data-act=cancel]").focus();
      };

      card.addEventListener("click", (ev) => {
        const button = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
        if (!button) return;
        const act = button.dataset["act"];
        if (act === "cancel") return popup.close();
        if (act === "download" && session.report) {
          downloadReport(session.report);
          // Sent: the copy was the last thing. Not sent: they may try again.
          if (session.phase === "sent") popup.close();
        } else if (act === "retry") {
          busy(button);
          void session.retry().then(settle);
        } else if (act === "send") {
          const input = { category: category.value, type: type.value, description: description.value };
          const problems = reportProblems(input);
          show(problems);
          if (Object.keys(problems).length > 0) {
            get<HTMLElement>(`[name=${Object.keys(problems)[0]}]`).focus();
            return;
          }
          busy(button);
          void session.send(input).then(settle);
        }
      });

      category.focus();
      // Escape, Cancel and the end all stop a send that is still out.
      return () => session.cancel();
    },
  });
}
