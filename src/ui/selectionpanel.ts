/**
 * The selection panel as markup (docs/selection-panel-design.md §2). The
 * model and every rule about it are in selection.ts.
 *
 * NOTHING HERE CARRIES `data-opt`: the one handler that sends an option reads
 * it, and only Confirm sends one. A row that can't be added is
 * `aria-disabled`, not `disabled`, so a keyboard player keeps their place on
 * it when the draft fills up.
 */

import type { DecisionPoint, LegalOption } from "../engine/index.ts";
import {
  autoSelection,
  canAdd,
  draftKey,
  draftOf,
  draftStatus,
  rowResult,
  selectionsOf,
  type Draft,
  type Selection,
  type SelectionModel,
  type SelectionRow,
} from "./selection.ts";

/** The panel as it stands. View state: a draft is a choice nobody has made
 *  yet, so it never reaches the command log. */
export interface SelectionView {
  key: string;
  shown: boolean;
  draft: Draft;
  /** Null is the first context. */
  context: string | null;
}

/** The panel and the decision (`dp.seq`) it belongs to: a draft for one
 *  referendum means nothing at the next. */
export interface SelectionKeep {
  seq: number;
  view: SelectionView;
}

const freshView = (key: string): SelectionView => ({ key, shown: true, draft: {}, context: null });

/**
 * The panel for this decision, or null while none has been opened. What was
 * kept stands for as long as its decision does; otherwise the selection that
 * opens by itself starts with an empty draft.
 */
export function selectionView(keep: SelectionKeep | null, dp: DecisionPoint | null): SelectionView | null {
  const selections = selectionsOf(dp);
  if (keep && dp && keep.seq === dp.seq && selections.some((s) => s.key === keep.view.key)) return keep.view;
  const auto = autoSelection(dp, selections);
  return auto ? freshView(auto.key) : null;
}

/** Open a selection. The draft that was hidden comes back; another
 *  selection's doesn't carry over. */
export const openSelection = (view: SelectionView | null, key: string): SelectionView =>
  view?.key === key ? { ...view, shown: true } : freshView(key);

export interface PanelDeps {
  esc: (s: string) => string;
  cardImage: (name: string, cls: string) => string;
  imageFor: (name: string) => string | null;
}

const CHECK = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M2 7.5 L5.5 11 L12 3"></path></svg>`;

/** What the button that opens a selection says. */
export function openerWords(s: Selection): { name: string; detail: string } {
  const c = s.contexts[0]!;
  const ids = new Set(s.contexts.flatMap((x) => x.ids)).size;
  const from = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"} to choose from`;
  switch (s.list) {
    case "alloc":
      return { name: `Allocate ${c.points} point${c.points === 1 ? "" : "s"}`, detail: from(ids, "player") };
    case "equip":
      return { name: "Equip from another minion", detail: from(ids, "card") };
    case "seats":
      return { name: "Choose Methuselahs", detail: from(ids, "player") };
    case "minions":
      return { name: "Choose minions", detail: from(ids, "minion") };
    case "pick":
      return { name: "Choose cards", detail: from(ids, "card") };
  }
}

export function selectionPanel(
  model: SelectionModel,
  draft: Draft,
  deps: PanelDeps,
  opts: {
    /** The option a hint or the tutorial points at. */
    picked?: string | null;
    guard?: { remainingMs: number; totalMs: number } | null;
  } = {},
): string {
  const { esc, cardImage } = deps;
  const { context, selection } = model;
  const status = draftStatus(model, draft);

  // THE HINTED OPTION IS A DRAFT: its rows are outlined until the draft is
  // that one, and then Confirm is.
  const target = opts.picked ? draftOf(selection, opts.picked) : null;
  const here = target !== null && target.context === context.key;
  const ready = here && draftKey(target.draft) === draftKey(draft);
  const wanted = (id: string): number => (here && !ready ? (target.draft[id] ?? 0) : 0);

  const result = (r: SelectionRow, points: boolean): string => {
    const res = rowResult(r, draft, points);
    if (!res) return points ? `<span class="selres"></span>` : "";
    return `<span class="selres">${esc(res.text)}${res.detail ? `<small>${esc(res.detail)}</small>` : ""}</span>`;
  };
  const words = (r: SelectionRow, extra = ""): string => `<span class="selwords"><b>${esc(r.name)}</b>${
    r.tag ? ` <span class="seltag">${esc(r.tag)}</span>` : ""
  }${extra}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span>`;

  const checkRow = (r: SelectionRow): string => {
    const on = (draft[r.id] ?? 0) > 0;
    const off = !on && !canAdd(context, draft, r.id);
    // A row to clear is outlined too, when the hint leaves it out.
    const hinted = here && !ready && on !== wanted(r.id) > 0;
    const src = r.scan ? deps.imageFor(r.scan) : null;
    return `<button type="button" class="selrow${on ? " on" : ""}${off ? " off" : ""}${hinted ? " hinted" : ""}"
        data-selrow="${esc(r.id)}" data-selfocus="row:${esc(r.id)}" aria-pressed="${on}"${off ? ` aria-disabled="true"` : ""}${
          r.scan && src ? ` data-zoom="${esc(src)}" data-name="${esc(r.scan)}"` : ""
        }>
      <span class="selbox" aria-hidden="true">${on ? CHECK : ""}</span>
      ${r.scan ? cardImage(r.scan, "sel-scan") : ""}
      ${words(r)}${result(r, false)}
    </button>`;
  };
  const pointRow = (r: SelectionRow): string => {
    const n = draft[r.id] ?? 0;
    const more = canAdd(context, draft, r.id);
    const want = wanted(r.id);
    const hinted = here && !ready && want !== n;
    const who = r.name === "You" ? "you" : r.name;
    const step = (by: "less" | "more", ok: boolean): string =>
      `<button type="button" class="selstep${ok ? "" : " off"}" data-sel${by}="${esc(r.id)}" data-selfocus="${by}:${esc(
        r.id,
      )}" aria-label="One point ${by} for ${esc(who)}"${ok ? "" : ` aria-disabled="true"`}>${by === "less" ? "−" : "+"}</button>`;
    return `<div class="selrow points${n > 0 ? " on" : ""}${hinted ? " hinted" : ""}">
      ${words(r, hinted ? ` <span class="seltag">hint: ${want}</span>` : "")}${result(r, true)}
      <span class="selsteps">${step("less", n > 0)}<span class="seln">${n}</span>${step("more", more)}</span>
    </div>`;
  };

  const points = selection.list === "alloc";
  const cols = points || selection.list === "seats" ? 1 : 2;
  const src = model.card ? deps.imageFor(model.card) : null;
  const zoom = model.card && src ? ` data-zoom="${esc(src)}" data-name="${esc(model.card)}"` : "";
  const contexts = model.contexts;
  const said = contexts.find((c) => c.key === context.key)?.label ?? "";
  const pick =
    contexts.length > 1
      ? `<label class="selctx${target !== null && !here ? " hinted" : ""}"><span>First, choose one:</span>
          <select id="sel-ctx" data-selfocus="ctx">${contexts
            .map(
              (c) =>
                `<option value="${esc(c.key)}"${c.key === context.key ? " selected" : ""}>${esc(c.label || "This choice")}</option>`,
            )
            .join("")}</select></label>`
      : said
        ? `<div class="selctx">${esc(said)}</div>`
        : "";
  const guard = status.option !== null ? (opts.guard ?? null) : null;
  return `<section class="overpanel selpanel" id="sel-panel" aria-label="${esc(model.name)}">
    <header>
      <div class="selname"><span${zoom}>${esc(model.name)}</span></div>
      <h1>${esc(model.question)}</h1>
      <div class="selrule">${esc(model.rule)}</div>
      ${pick}
    </header>
    <div class="selrows" id="sel-rows">${model.groups
      .map(
        (g) => `${g.label ? `<h2>${esc(g.label)}${g.note ? ` <small>${esc(g.note)}</small>` : ""}</h2>` : ""}
        <div class="selgrid cols${cols}">${g.rows.map(points ? pointRow : checkRow).join("")}</div>`,
      )
      .join("")}</div>
    <footer>
      <div class="selsum" aria-live="polite"><b>${esc(status.summary)}</b>${status.note ? `<small>${esc(status.note)}</small>` : ""}</div>
      <button type="button" id="sel-clear" data-selfocus="clear">Clear</button>
      <button type="button" id="sel-confirm" class="${ready ? "hinted" : ""}" data-selfocus="confirm"${
        status.option === null ? " disabled data-off" : guard ? " disabled data-guard" : ""
      }>Confirm${
        guard
          ? `<span class="guardbar" style="animation-duration:${Math.round(guard.remainingMs)}ms;--from:${(
              1 -
              guard.remainingMs / guard.totalMs
            ).toFixed(3)}"></span>`
          : ""
      }</button>
    </footer>
  </section>`;
}

/** The selections among one card's options, and the options left over. */
export function splitSelections(
  options: readonly LegalOption[],
  selections: readonly Selection[],
): { plain: LegalOption[]; selections: Selection[] } {
  return {
    plain: options.filter((o) => !selections.some((s) => s.options.has(o.id))),
    selections: selections.filter((s) => options.some((o) => s.options.has(o.id))),
  };
}
