/**
 * "Save successful", with an OK button (owner request, 2026-11-28;
 * docs/deck-builder-design.md §19).
 *
 * It follows every save a person CLICKS, and every download they ask for:
 * a deck saved or overwritten, a game saved or kept, the profile, the bot
 * names, Backup's Save now, and the backup and game files. It does NOT
 * follow the automatic saves — the Last game slot rewritten every turn,
 * the timed backup — because a box on those would interrupt play (the
 * owner's choice).
 *
 * ONE FUNCTION FOR EVERY SCREEN, the table included. The box goes on
 * `document.body`, OUTSIDE the root each screen repaints with `innerHTML`
 * — a save is usually followed by a repaint, and a box inside the root
 * would be thrown away by the very save that raised it.
 *
 * While it is up, it holds the keyboard: Enter, Escape or Space closes
 * it, and no other key reaches the screen underneath. The table's
 * shortcuts listen on `document`, and a key meant for this box must not
 * also pass priority on the table behind it.
 */

let close: (() => void) | null = null;

/** Show the box. A second save while it is up replaces the first box. */
export function showSaved(detail = ""): void {
  if (typeof document === "undefined") return;
  close?.();

  const box = document.createElement("div");
  box.className = "savenotice";
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "savenotice-title");
  const card = document.createElement("div");
  card.className = "savenoticecard";
  const title = document.createElement("h2");
  title.id = "savenotice-title";
  title.textContent = "Save successful";
  card.append(title);
  if (detail) {
    // textContent, never innerHTML: the detail carries names people typed.
    const p = document.createElement("p");
    p.textContent = detail;
    card.append(p);
  }
  const ok = document.createElement("button");
  ok.id = "savenotice-ok";
  ok.className = "primary";
  ok.textContent = "OK";
  card.append(ok);
  box.append(card);

  const onKey = (ev: KeyboardEvent): void => {
    ev.stopPropagation();
    if (ev.key === "Enter" || ev.key === "Escape" || ev.key === " ") {
      ev.preventDefault();
      dismiss();
    } else if (ev.key === "Tab") {
      // The only control there is; Tab would walk focus onto the page.
      ev.preventDefault();
    }
  };
  const dismiss = (): void => {
    window.removeEventListener("keydown", onKey, true);
    box.remove();
    if (close === dismiss) close = null;
  };
  ok.addEventListener("click", dismiss);
  // Capture, on the window: ahead of every listener on the page.
  window.addEventListener("keydown", onKey, true);
  close = dismiss;
  document.body.append(box);
  ok.focus();
}
