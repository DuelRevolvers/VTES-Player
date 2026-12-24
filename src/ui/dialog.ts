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
 * `openPopup` is the same box holding more than a question (the save list,
 * the report form). Its own questions stack over it and don't wait, or it
 * would wait for itself; only the top box hears the keyboard.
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

/** What a popup's `build` is handed. */
export interface Popup<T> {
  /** The card to fill. */
  card: HTMLDivElement;
  /** Take the popup down and answer with `value`. */
  close(value: T): void;
  /** A yes-or-no question over this popup. */
  askConfirm(ask: Ask): Promise<boolean>;
  /** A typed answer over this popup, or null. */
  askText(ask: AskForText): Promise<string | null>;
}

export interface PopupOptions<T> {
  /** The dialog's name for a screen reader. */
  label: string;
  /** Classes added to the card. */
  className: string;
  /** The answer when Escape or the backdrop backs out. */
  cancelValue: T;
  /** False keeps a click on the backdrop from closing: a form with typing in it. */
  backdrop?: boolean;
  /** Fill the card. What it returns runs as the popup closes. */
  build(popup: Popup<T>): void | (() => void);
}

/**
 * A box with its own contents, in turn with the questions. Enter in an
 * input carrying `data-enter="<selector>"` presses that button.
 */
export function openPopup<T>(options: PopupOptions<T>): Promise<T> {
  return inTurn(() => popup(options));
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
  return inTurn(() => show(ask, field(ask), false)).then((a) => (a.ok ? a.text : null));
}

/** A message with one button. Resolves when it is closed. */
export function tell(ask: Pick<Ask, "title" | "body" | "ok">): Promise<void> {
  return inTurn(() => show(ask, null, true)).then(() => undefined);
}

function field(ask: AskForText): { value: string; label: string } {
  return { value: ask.value ?? "", label: ask.label ?? ask.title };
}

/** The boxes now up, the top one last. */
const layers: object[] = [];

/** The dim backdrop and its card, not yet on the page. */
function frame(role: string): { box: HTMLDivElement; card: HTMLDivElement } {
  const box = document.createElement("div");
  box.className = "askdialog";
  box.setAttribute("role", role);
  box.setAttribute("aria-modal", "true");
  const card = document.createElement("div");
  card.className = "askcard";
  box.append(card);
  return { box, card };
}

/**
 * Put a box up: it holds the keyboard while it is on top, and backs out on
 * a click on the backdrop. Returns the way to take it down.
 */
function mount(
  box: HTMLDivElement,
  keys: (ev: KeyboardEvent) => void,
  backOut: (() => void) | null,
): () => void {
  // Focus goes back where it was, if that is still on the page — most
  // answers are followed by a repaint that replaces it.
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const layer = {};

  const onKey = (ev: KeyboardEvent): void => {
    if (layers[layers.length - 1] !== layer) return;
    // Never preventDefault on an ordinary key: typing in the box is the
    // key's default action, and it still happens after stopPropagation.
    // Immediate, so a box this key closes can't hand it to the one under.
    ev.stopImmediatePropagation();
    keys(ev);
  };

  // A click on the dim backdrop backs out, as the Deck Builder's "Save
  // before closing?" box does. Only when the press STARTED there: a drag
  // that selects text in the box and lets go outside it is not a click
  // on the backdrop, though the browser reports it as one.
  let pressedOutside = false;
  box.addEventListener("mousedown", (ev) => {
    pressedOutside = ev.target === box;
  });
  box.addEventListener("click", (ev) => {
    if (pressedOutside && ev.target === box) backOut?.();
  });

  layers.push(layer);
  window.addEventListener("keydown", onKey, true);
  document.body.append(box);

  return () => {
    window.removeEventListener("keydown", onKey, true);
    layers.splice(layers.indexOf(layer), 1);
    box.remove();
    if (before?.isConnected) before.focus();
  };
}

/** Round the box's own controls; Tab must not walk onto the page. */
function cycle(ev: KeyboardEvent, stops: HTMLElement[]): void {
  ev.preventDefault();
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const step = ev.shiftKey ? -1 : 1;
  const next = at === -1 ? (step === 1 ? 0 : stops.length - 1) : at + step;
  stops[(next + stops.length) % stops.length]?.focus();
}

function popup<T>(options: PopupOptions<T>): Promise<T> {
  if (typeof document === "undefined") return Promise.resolve(options.cancelValue);

  return new Promise<T>((resolve) => {
    const { box, card } = frame("dialog");
    box.setAttribute("aria-label", options.label);
    card.className = `askcard ${options.className}`;

    let unmount: (() => void) | null = null;
    let onClose: void | (() => void);
    let closed = false;
    const close = (value: T): void => {
      if (closed) return;
      closed = true;
      unmount?.();
      onClose?.();
      resolve(value);
    };

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        close(options.cancelValue);
      } else if (ev.key === "Enter") {
        // A button and a textarea keep Enter's own meaning.
        const press = (ev.target as HTMLElement | null)?.dataset?.["enter"];
        if (!press) return;
        ev.preventDefault();
        card.querySelector<HTMLButtonElement>(press)?.click();
      } else if (ev.key === "Tab") {
        const all = card.querySelectorAll<HTMLButtonElement>("button, input, select, textarea");
        // Not the disabled ones, nor any inside something hidden.
        cycle(ev, Array.from(all).filter((el) => !el.disabled && el.offsetParent !== null));
      }
    };

    unmount = mount(box, onKey, options.backdrop === false ? null : () => close(options.cancelValue));
    onClose = options.build({
      card,
      close,
      askConfirm: (ask) => show(ask, null, false).then((a) => a.ok),
      askText: (ask) => show(ask, field(ask), false).then((a) => (a.ok ? a.text : null)),
    });
  });
}

function show(
  ask: Ask,
  typed: { value: string; label: string } | null,
  messageOnly: boolean,
): Promise<Answer> {
  // No page (a test in Node): nothing can be asked, so nothing is agreed.
  if (typeof document === "undefined") return Promise.resolve({ ok: false, text: "" });

  return new Promise<Answer>((resolve) => {
    const { box, card } = frame(messageOnly ? "alertdialog" : "dialog");
    box.setAttribute("aria-labelledby", "askdialog-title");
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
    if (typed) {
      input = document.createElement("input");
      input.type = "text";
      input.value = typed.value;
      input.setAttribute("aria-label", typed.label);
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

    let unmount: (() => void) | null = null;
    const finish = (ok: boolean): void => {
      unmount?.();
      resolve({ ok, text: input?.value ?? "" });
    };

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        finish(messageOnly);
      } else if (ev.key === "Enter") {
        // Enter answers with the button that has focus; from the text box
        // it is the yes button, as it was in the browser's box.
        ev.preventDefault();
        finish(document.activeElement !== no);
      } else if (ev.key === "Tab") {
        cycle(ev, [input, no, yes].filter((el): el is HTMLInputElement | HTMLButtonElement => el !== null));
      }
    };

    yes.addEventListener("click", () => finish(true));
    no?.addEventListener("click", () => finish(false));

    unmount = mount(box, onKey, () => finish(messageOnly));
    if (input) {
      input.focus();
      input.select();
    } else {
      yes.focus();
    }
  });
}
