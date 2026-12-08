/**
 * The platform's own questions, in the page: a yes-or-no question, a
 * question that takes a typed name, and a message with an OK button. They
 * replace the browser's `confirm`, `prompt` and `alert` everywhere (owner
 * request, 2026-12-05; docs/in-page-dialogs-design.md).
 *
 * THE SAME SHAPE AS `notice.ts`. The box goes on `document.body`, outside
 * the root each screen repaints with `innerHTML`, so a repaint while it is
 * up cannot take it away. While it is up it holds the keyboard, on the
 * window in the capture phase: no key reaches the screen underneath, so a
 * table shortcut cannot pass priority behind a question.
 *
 * THESE DO NOT FREEZE THE PAGE, and the browser's did. Under the
 * browser's box nothing ran: no bot moved, no message arrived, no timer
 * fired. Under these, everything carries on. So a caller reads what the
 * question is about BEFORE asking (the save of a game is taken at the
 * click, not at the answer), and checks after the answer that it is
 * still there to act on (§2 of the design doc).
 *
 * ONE AT A TIME. A question asked while another is up waits for it.
 *
 * Every word people typed goes in with `textContent`, never `innerHTML`:
 * deck names and seat names are both in these questions.
 */

export interface Ask {
  /** The question itself, or the message's heading. */
  title: string;
  /** Plain text under the title. A blank line starts a new paragraph. */
  body?: string;
  /** The button that says yes. Name the act: "Delete", "Overwrite". */
  ok?: string;
  /** The button that says no. */
  cancel?: string;
  /** The yes button does something that cannot be taken back. */
  danger?: boolean;
}

export interface AskForText extends Ask {
  /** What the box holds when it opens. */
  value?: string;
  /** What the box is for, for a screen reader. Defaults to the title. */
  label?: string;
}

interface Answer {
  ok: boolean;
  text: string;
}

let queue: Promise<unknown> = Promise.resolve();

function inTurn<T>(open: () => Promise<T>): Promise<T> {
  const turn = queue.then(open);
  queue = turn.catch(() => undefined);
  return turn;
}

/** Yes or no. Resolves true only for the yes button (or Enter on it). */
export function askConfirm(ask: Ask): Promise<boolean> {
  return inTurn(() => show(ask, null, false)).then((a) => a.ok);
}

/**
 * A typed answer. Resolves with what is in the box, untrimmed, or null
 * when the person backs out. An empty box is an answer, not a cancel —
 * the callers that care tell the two apart, as they did with `prompt`.
 */
export function askText(ask: AskForText): Promise<string | null> {
  return inTurn(() => show(ask, { value: ask.value ?? "", label: ask.label ?? ask.title }, false)).then(
    (a) => (a.ok ? a.text : null),
  );
}

/** A message with one button. Resolves when it is closed. */
export function tell(ask: Pick<Ask, "title" | "body" | "ok">): Promise<void> {
  return inTurn(() => show(ask, null, true)).then(() => undefined);
}

function show(
  ask: Ask,
  field: { value: string; label: string } | null,
  messageOnly: boolean,
): Promise<Answer> {
  // No page (a test in Node): nothing can be asked, so nothing is agreed.
  if (typeof document === "undefined") return Promise.resolve({ ok: false, text: "" });

  return new Promise<Answer>((resolve) => {
    const box = document.createElement("div");
    box.className = "askdialog";
    box.setAttribute("role", messageOnly ? "alertdialog" : "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "askdialog-title");
    const card = document.createElement("div");
    card.className = "askcard";
    const title = document.createElement("h2");
    title.id = "askdialog-title";
    title.textContent = ask.title;
    card.append(title);
    for (const para of (ask.body ?? "").split(/\n\s*\n/)) {
      if (para.trim() === "") continue;
      const p = document.createElement("p");
      p.textContent = para.trim();
      card.append(p);
    }

    let input: HTMLInputElement | null = null;
    if (field) {
      input = document.createElement("input");
      input.type = "text";
      input.value = field.value;
      input.setAttribute("aria-label", field.label);
      card.append(input);
    }

    const row = document.createElement("div");
    row.className = "askrow";
    let no: HTMLButtonElement | null = null;
    if (!messageOnly) {
      no = document.createElement("button");
      no.textContent = ask.cancel ?? "Cancel";
      row.append(no);
    }
    const yes = document.createElement("button");
    yes.className = ask.danger ? "danger" : "primary";
    yes.textContent = ask.ok ?? "OK";
    row.append(yes);
    card.append(row);
    box.append(card);

    // Focus goes back where it was, if that is still on the page — most
    // answers are followed by a repaint that replaces it.
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const finish = (ok: boolean): void => {
      window.removeEventListener("keydown", onKey, true);
      box.remove();
      if (before?.isConnected) before.focus();
      resolve({ ok, text: input?.value ?? "" });
    };

    const onKey = (ev: KeyboardEvent): void => {
      // Never preventDefault on an ordinary key: typing in the box is the
      // key's default action, and it still happens after stopPropagation.
      ev.stopPropagation();
      if (ev.key === "Escape") {
        ev.preventDefault();
        finish(messageOnly);
      } else if (ev.key === "Enter") {
        // Enter answers with the button that has focus; from the text box
        // it is the yes button, as it was in the browser's box.
        ev.preventDefault();
        finish(document.activeElement !== no);
      } else if (ev.key === "Tab") {
        // Round the dialog's own controls; Tab must not walk onto the page.
        ev.preventDefault();
        const stops = [input, no, yes].filter((el): el is HTMLInputElement | HTMLButtonElement => el !== null);
        const at = stops.indexOf(document.activeElement as HTMLInputElement | HTMLButtonElement);
        const step = ev.shiftKey ? -1 : 1;
        stops[(at + step + stops.length) % stops.length]?.focus();
      }
    };

    yes.addEventListener("click", () => finish(true));
    no?.addEventListener("click", () => finish(false));
    // A click on the dim backdrop backs out, as the Deck Builder's "Save
    // before closing?" box does. Only when the press STARTED there: a drag
    // that selects text in the box and lets go outside it is not a click
    // on the backdrop, though the browser reports it as one.
    let pressedOutside = false;
    box.addEventListener("mousedown", (ev) => {
      pressedOutside = ev.target === box;
    });
    box.addEventListener("click", (ev) => {
      if (pressedOutside && ev.target === box) finish(messageOnly);
    });

    window.addEventListener("keydown", onKey, true);
    document.body.append(box);
    if (input) {
      input.focus();
      input.select();
    } else {
      yes.focus();
    }
  });
}
