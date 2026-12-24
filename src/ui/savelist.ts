/**
 * The table's Save and Load pop-ups (docs/saved-games-design.md §12): the
 * saves as a list, one click to load or overwrite one.
 *
 * The store is `savedgames.ts`; the box is `dialog.ts`'s. Bots play on
 * while a pop-up is up, so the caller hands Save the game as it was at the
 * click.
 */

import { openPopup } from "./dialog.ts";
import type { Popup } from "./dialog.ts";
import { readSaveFile } from "./history.ts";
import type { SavedGame } from "./history.ts";
import { ago, esc, seatsText, turnText } from "./saverows.ts";
import {
  deleteSave,
  findSave,
  loadSaves,
  MAX_SAVE_NAME,
  MAX_SAVES,
  overwriteSave,
  renameSave,
  saveAs,
} from "./savedgames.ts";
import type { SaveLabel, SaveSlot } from "./savedgames.ts";

/** The first "Game N" no save has. */
export function nextSaveName(slots: SaveSlot[]): string {
  const taken = new Set(slots.map((s) => s.name.toLowerCase()));
  let n = 1;
  while (taken.has(`game ${n}`)) n++;
  return `Game ${n}`;
}

function rowHtml(s: SaveSlot, now: number): string {
  const id = esc(s.id);
  const turn = turnText(s.turn);
  const info = `${turn[0]!.toUpperCase()}${turn.slice(1)} · ${seatsText(s.seats)}`;
  const tools = s.auto
    ? ""
    : `<button type="button" class="sx" data-act="rename" data-id="${id}">Rename</button>` +
      `<button type="button" class="sx del" data-act="delete" data-id="${id}">Delete</button>`;
  return `<div class="srow${s.auto ? " auto" : ""}">
    <button type="button" class="spick" data-act="pick" data-id="${id}">
      <b>${esc(s.name)}</b>${s.auto ? "<i>automatic</i>" : ""}
      <span class="sinfo">${esc(info)}</span><span class="swhen">${esc(ago(s.savedAt, now))}</span>
    </button>${tools}</div>`;
}

export interface SaveListView {
  slots: SaveSlot[];
  now: number;
  error: string;
}

/** The Save pop-up. "Last game" isn't listed: the table writes that one. */
export function saveListHtml(view: SaveListView & { name: string }): string {
  const named = view.slots.filter((s) => !s.auto);
  const fresh =
    named.length >= MAX_SAVES
      ? `<p class="full">All ${MAX_SAVES} saves are used. Overwrite one, or delete one.</p>`
      : `<div class="newsave">
          <input type="text" value="${esc(view.name)}" maxlength="${MAX_SAVE_NAME}" aria-label="Save name" data-enter="[data-act=new]">
          <button type="button" class="primary" data-act="new">Save</button>
        </div>`;
  const over =
    named.length === 0
      ? ""
      : `<h4>Overwrite a save <span>${named.length} of ${MAX_SAVES} used</span></h4>
         <div class="slist">${named.map((s) => rowHtml(s, view.now)).join("")}</div>`;
  return `<h2>Save game</h2>
    <h4>New save</h4>${fresh}${over}
    ${view.error ? `<p class="err" role="alert">${esc(view.error)}</p>` : ""}
    <div class="askrow"><button type="button" data-act="cancel">Cancel</button></div>`;
}

/** The Load pop-up. */
export function loadListHtml(view: SaveListView): string {
  const list =
    view.slots.length === 0
      ? `<p class="empty">No saved games yet.</p>`
      : `<div class="slist">${view.slots.map((s) => rowHtml(s, view.now)).join("")}</div>`;
  return `<h2>Load game</h2>${list}
    ${view.error ? `<p class="err" role="alert">${esc(view.error)}</p>` : ""}
    <div class="askrow">
      <button type="button" class="left" data-act="file">Load from file…</button>
      <button type="button" data-act="cancel">Cancel</button>
    </div>`;
}

const loadBody = (name: string): string =>
  `"${name}" will replace the game you're playing now. Anything since the start of this turn isn't saved.`;

/**
 * What both pop-ups do with a click: draw, rename, delete, cancel. Returns
 * the way to draw again with a message under the list.
 */
function wireList<T>(
  popup: Popup<T | null>,
  html: (error: string) => string,
  onAct: (act: string, id: string, fail: (message: string) => void) => void | Promise<void>,
): (message: string) => void {
  const { card } = popup;
  let busy = false;

  /** Draw again, keeping the list's scroll and the focus. */
  const draw = (error = "", focus?: string): void => {
    const scroll = card.querySelector(".slist")?.scrollTop ?? 0;
    const held = document.activeElement as HTMLElement | null;
    const keep =
      focus ??
      (held && card.contains(held) && held.dataset["act"]
        ? selector(held.dataset["act"], held.dataset["id"])
        : null);
    card.innerHTML = html(error);
    const list = card.querySelector(".slist");
    if (list) list.scrollTop = scroll;
    const at =
      (keep ? card.querySelector<HTMLElement>(keep) : null) ??
      card.querySelector<HTMLElement>("input, .spick, [data-act=file], [data-act=cancel]");
    at?.focus({ preventScroll: true });
    if (at instanceof HTMLInputElement) at.select();
  };

  const fail = (message: string): void => draw(message);

  const rename = async (id: string): Promise<void> => {
    const from = findSave(id);
    if (!from) return draw("that save is no longer there");
    const to = await popup.askText({ title: "New name for this save", value: from.name, ok: "Rename" });
    if (to === null || to.trim() === from.name) return;
    draw(renameSave(id, to) ?? "");
  };

  const remove = async (id: string): Promise<void> => {
    const slot = findSave(id);
    if (!slot) return draw("that save is no longer there");
    const sure = await popup.askConfirm({
      title: `Delete the saved game "${slot.name}"?`,
      ok: "Delete",
      danger: true,
    });
    if (!sure) return;
    // The row that takes its place gets the focus.
    const rows = Array.from(card.querySelectorAll<HTMLElement>(".spick"));
    const at = rows.findIndex((r) => r.dataset["id"] === id);
    const next = rows[at + 1] ?? rows[at - 1];
    deleteSave(id);
    draw("", next ? selector("pick", next.dataset["id"]) : undefined);
  };

  card.addEventListener("click", (ev) => {
    const button = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
    if (!button || busy) return;
    const act = button.dataset["act"]!;
    const id = button.dataset["id"] ?? "";
    if (act === "cancel") return popup.close(null);
    busy = true;
    const work = act === "rename" ? rename(id) : act === "delete" ? remove(id) : onAct(act, id, fail);
    void Promise.resolve(work).finally(() => {
      busy = false;
    });
  });

  draw();
  return fail;
}

const selector = (act: string, id?: string): string =>
  `[data-act="${act}"]${id ? `[data-id="${CSS.escape(id)}"]` : ""}`;

/**
 * Save the game in `snapshot`. Resolves with the name it was saved under,
 * or null when the player backs out.
 */
export function openSaveList(game: {
  snapshot: SavedGame;
  label: SaveLabel;
}): Promise<{ savedAs: string } | null> {
  const { snapshot, label } = game;
  return openPopup<{ savedAs: string } | null>({
    label: "Save game",
    className: "saves",
    cancelValue: null,
    build(popup) {
      // What is in the name box, kept across redraws; null until typed.
      let typed: string | null = null;
      popup.card.addEventListener("input", (ev) => {
        if (ev.target instanceof HTMLInputElement) typed = ev.target.value;
      });
      wireList(
        popup,
        (error) => {
          const slots = loadSaves();
          return saveListHtml({ slots, now: Date.now(), error, name: typed ?? nextSaveName(slots) });
        },
        async (act, id, fail) => {
          if (act === "new") {
            const name = (popup.card.querySelector("input")?.value ?? "").trim();
            const problem = saveAs(name, snapshot, label);
            if (problem) return fail(problem);
            popup.close({ savedAs: name });
          } else if (act === "pick") {
            const slot = findSave(id);
            if (!slot) return fail("that save is no longer there");
            const sure = await popup.askConfirm({
              title: "Overwrite this save?",
              body: `"${slot.name}" will be replaced by the game you're playing now. You can't undo this.`,
              ok: "Overwrite",
            });
            if (!sure) return;
            const problem = overwriteSave(id, snapshot, label);
            if (problem) return fail(problem);
            popup.close({ savedAs: slot.name });
          }
        },
      );
    },
  });
}

/** A game the player chose to load, from a slot or from a file. */
export type LoadChoice = { kind: "slot"; game: SavedGame } | { kind: "file"; game: SavedGame };

/** Pick a game to load, or null when the player backs out. */
export function openLoadList(): Promise<LoadChoice | null> {
  return openPopup<LoadChoice | null>({
    label: "Load game",
    className: "saves",
    cancelValue: null,
    build(popup) {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json";
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        // Cleared, so picking the same file again is a change again.
        input.value = "";
        if (!file) return;
        void readSaveFile(file)
          .then(async (game) => {
            const sure = await popup.askConfirm({ title: "Load this game?", body: loadBody(file.name), ok: "Load" });
            if (sure) popup.close({ kind: "file", game });
          })
          .catch((err: unknown) => fail((err as Error).message));
      });
      const fail = wireList(
        popup,
        (error) => loadListHtml({ slots: loadSaves(), now: Date.now(), error }),
        async (act, id, show) => {
          if (act === "file") return input.click();
          if (act !== "pick") return;
          const slot = findSave(id);
          if (!slot) return show("that save is no longer there");
          const sure = await popup.askConfirm({ title: "Load this game?", body: loadBody(slot.name), ok: "Load" });
          if (sure) popup.close({ kind: "slot", game: slot.game });
        },
      );
    },
  });
}
