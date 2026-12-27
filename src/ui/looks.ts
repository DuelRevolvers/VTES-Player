/**
 * The four looks, their colors and title fonts: the one source of truth for
 * both Settings screens (the main menu's and the in-game dialog), so the two
 * Look tabs can't drift. looks.css holds the styles.
 */

export const LOOKS = [
  { id: "classic", label: "Classic" },
  { id: "candlelit", label: "Candlelit table" },
  { id: "nights", label: "Modern Nights" },
  { id: "elysium", label: "Elysium gallery" },
] as const;
export type LookId = (typeof LOOKS)[number]["id"];

export const LOOK_COLORS = [
  { id: "bg", label: "Background", note: "behind the playfields" },
  { id: "mine", label: "Your playfield", note: "" },
  { id: "other", label: "Other playfields", note: "" },
  { id: "hi", label: "Playable cards", note: "the glow around them" },
  { id: "btn", label: "Main buttons", note: "and the current phase" },
  { id: "prey", label: "Your prey", note: "" },
  { id: "pred", label: "Your predator", note: "" },
] as const;
export type ColorId = (typeof LOOK_COLORS)[number]["id"];

export const LOOK_DEFAULTS: Record<LookId, Record<ColorId, string>> = {
  classic: { bg: "#14131a", mine: "#1d1c26", other: "#1d1c26", hi: "#f0d58a", btn: "#b8452f", prey: "#e0645c", pred: "#5c8ee0" },
  candlelit: { bg: "#3a1f16", mine: "#1f4a35", other: "#5e1f19", hi: "#f0c86e", btn: "#cf9f4c", prey: "#e0645c", pred: "#5c8ee0" },
  nights: { bg: "#070708", mine: "#1e1e22", other: "#101013", hi: "#f1e7d3", btn: "#c8102e", prey: "#e0645c", pred: "#5c8ee0" },
  elysium: { bg: "#d0c9bc", mine: "#faf8f3", other: "#faf8f3", hi: "#d08a12", btn: "#7c1c2b", prey: "#e0645c", pred: "#5c8ee0" },
};

/** Every stack ends in a generic family, for a machine without the font. */
export const FONTS = [
  { id: "segoe", label: "Segoe UI", stack: `"Segoe UI", system-ui, sans-serif` },
  { id: "palatino", label: "Palatino Linotype", stack: `"Palatino Linotype", Palatino, Georgia, serif` },
  { id: "bahnschrift", label: "Bahnschrift", stack: `Bahnschrift, "Segoe UI", sans-serif` },
  { id: "georgia", label: "Georgia", stack: `Georgia, "Times New Roman", serif` },
  { id: "constantia", label: "Constantia", stack: `Constantia, Cambria, Georgia, serif` },
  { id: "trebuchet", label: "Trebuchet MS", stack: `"Trebuchet MS", "Segoe UI", sans-serif` },
] as const;
export type FontId = (typeof FONTS)[number]["id"];

/** The title font each look comes with. */
export const OWN_FONT: Record<LookId, FontId> = {
  classic: "segoe",
  candlelit: "palatino",
  nights: "bahnschrift",
  elysium: "georgia",
};

/** What a player has chosen. `UiSettings` extends this. */
export interface LookSettings {
  look: LookId;
  /** Per look, only the colors the player changed. */
  lookColors: Partial<Record<LookId, Partial<Record<ColorId, string>>>>;
  /** Per look, only a font that isn't the look's own. */
  lookFonts: Partial<Record<LookId, FontId>>;
}

export const isLook = (v: unknown): v is LookId => LOOKS.some((l) => l.id === v);
export const isColorId = (v: unknown): v is ColorId => LOOK_COLORS.some((c) => c.id === v);
export const isFontId = (v: unknown): v is FontId => FONTS.some((f) => f.id === v);
export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

export function colorOf(s: LookSettings, look: LookId, id: ColorId): string {
  return s.lookColors[look]?.[id] ?? LOOK_DEFAULTS[look][id];
}

/** Black or white text, whichever contrasts more with `hex` (WCAG
 *  relative luminance). */
export function inkFor(hex: string): string {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#17130f" : "#ffffff";
}

/**
 * Put a look on the page. It goes on `<html>`, not `<body>`: style.css
 * declares variables on `:root` that refer to other variables, and those
 * resolve on the element that declares them.
 *
 * A `set-<color>` class marks each color that is in force, and looks.css
 * styles only under it. So Classic with nothing changed matches no rule.
 */
export function applyLook(s: LookSettings, el: HTMLElement = document.documentElement): void {
  for (const { id } of LOOKS) el.classList.toggle(`look-${id}`, id === s.look);
  const classic = s.look === "classic";
  const changed = s.lookColors[s.look] ?? {};
  for (const { id } of LOOK_COLORS) {
    const hex = classic ? changed[id] : colorOf(s, s.look, id);
    el.classList.toggle(`set-${id}`, hex !== undefined);
    if (hex !== undefined) {
      el.style.setProperty(`--c-${id}`, hex);
      el.style.setProperty(`--ink-${id}`, inkFor(hex));
    } else {
      el.style.removeProperty(`--c-${id}`);
      el.style.removeProperty(`--ink-${id}`);
    }
  }
  // A look's own accent stands until the player picks a button color.
  // `--on-accent` is the text that sits on it (style.css).
  if (changed.btn) {
    el.style.setProperty("--accent", changed.btn);
    el.style.setProperty("--on-accent", inkFor(changed.btn));
  } else {
    el.style.removeProperty("--accent");
    el.style.removeProperty("--on-accent");
  }

  const font = s.lookFonts[s.look] ?? (classic ? undefined : OWN_FONT[s.look]);
  el.classList.toggle("set-font", font !== undefined);
  if (font) el.style.setProperty("--look-font", FONTS.find((f) => f.id === font)!.stack);
  else el.style.removeProperty("--look-font");
}

// The parts both Settings screens draw, so their options and words can't drift.

export const COLOR_HELP =
  "Each look keeps its own colors. Text switches between black and white so that you can read it on the color you pick.";

export const fontNote = (look: LookId): string =>
  look === "nights" ? "Changes titles, names, and most other text." : "Changes titles and names.";

export function lookTiles(s: LookSettings): string {
  return LOOKS.map((l) => {
    const c = (id: ColorId): string => colorOf(s, l.id, id);
    return `<button type="button" class="looktile" role="radio" aria-checked="${l.id === s.look}" data-look="${l.id}">
        <span class="pv" aria-hidden="true" style="background:${c("bg")}"><i style="background:${c("mine")}"></i><i style="background:${c("other")}"></i><u style="background:${c("btn")}"></u></span>${l.label}</button>`;
  }).join("");
}

export function fontOptions(s: LookSettings): string {
  const look = s.look;
  const own = FONTS.find((f) => f.id === OWN_FONT[look])!;
  const option = (value: string, text: string, stack: string, selected: boolean): string =>
    `<option value="${value}" style='font-family:${stack}'${selected ? " selected" : ""}>${text}</option>`;
  return [
    option("", `The look's own (${own.label})`, own.stack, !s.lookFonts[look]),
    ...FONTS.map((f) => option(f.id, f.label, f.stack, s.lookFonts[look] === f.id)),
  ].join("");
}

export function colorRows(s: LookSettings): string {
  const look = s.look;
  const changed = s.lookColors[look] ?? {};
  return LOOK_COLORS.map(
    (c) => `<label class="colorrow">
        <span>${c.label}${c.note ? `<small>${c.note}</small>` : ""}</span>
        <input type="color" data-lookcolor="${c.id}" value="${colorOf(s, look, c.id)}" />
        <button type="button" data-lookreset="${c.id}"${changed[c.id] ? "" : ` style="visibility:hidden"`}>Reset</button>
      </label>`,
  ).join("");
}

export const resetAllButton = (s: LookSettings): string =>
  `<button type="button" data-lookreset="*"${Object.keys(s.lookColors[s.look] ?? {}).length ? "" : " disabled"}>Reset all colors</button>`;

/** The in-game dialog's Look tab. The main menu's screen is in menuview.ts. */
export function lookPane(s: LookSettings): string {
  const look = s.look;
  const label = LOOKS.find((l) => l.id === look)!.label;
  return `
    <div class="lookpane">
      <h4>Look</h4>
      <div class="looktiles" role="radiogroup" aria-label="Look">${lookTiles(s)}</div>
      <label class="fontrow"><span>Title font</span><select data-lookfont>${fontOptions(s)}</select></label>
      <p class="setnote">${fontNote(look)}</p>
      <h4>Colors for ${label}</h4>
      <p class="setnote">${COLOR_HELP}</p>
      ${colorRows(s)}
      <div class="foot">${resetAllButton(s)}</div>
    </div>`;
}

/** `s` with one color of the current look changed, or put back (`null`). */
export function withColor(s: LookSettings, id: ColorId, hex: string | null): LookSettings["lookColors"] {
  const mine = { ...s.lookColors[s.look] };
  if (hex === null) delete mine[id];
  else mine[id] = hex;
  return { ...s.lookColors, [s.look]: mine };
}

/** `s` with the current look's title font changed; the look's own is not stored. */
export function withFont(s: LookSettings, font: string): LookSettings["lookFonts"] {
  const fonts = { ...s.lookFonts };
  if (isFontId(font) && font !== OWN_FONT[s.look]) fonts[s.look] = font;
  else delete fonts[s.look];
  return fonts;
}

export interface LookHost {
  /** The settings as they stand. */
  get: () => LookSettings;
  /** Keep a change. */
  set: (patch: Partial<LookSettings>) => void;
  /** Redraw the screen that holds the pane. */
  repaint: () => void;
}

export function wireLookPane(root: ParentNode, host: LookHost): void {
  const pane = root.querySelector<HTMLElement>(".lookpane");
  if (!pane) return;
  const commit = (patch: Partial<LookSettings>, refocus?: string): void => {
    host.set(patch);
    applyLook(host.get());
    host.repaint();
    // A keyboard user keeps their place across the repaint.
    if (refocus) root.querySelector<HTMLElement>(refocus)?.focus({ preventScroll: true });
  };
  for (const tile of Array.from(pane.querySelectorAll<HTMLElement>("[data-look]"))) {
    tile.addEventListener("click", (ev) => {
      const look = tile.dataset["look"];
      if (isLook(look)) commit({ look }, ev.detail === 0 ? `[data-look="${look}"]` : undefined);
    });
  }
  const font = pane.querySelector<HTMLSelectElement>("[data-lookfont]");
  font?.addEventListener("change", () => commit({ lookFonts: withFont(host.get(), font.value) }));
  for (const input of Array.from(pane.querySelectorAll<HTMLInputElement>("[data-lookcolor]"))) {
    const id = input.dataset["lookcolor"];
    if (!isColorId(id)) continue;
    // While the picker is open: show it, but keep the pane, because
    // rebuilding it closes the native picker.
    input.addEventListener("input", () => {
      const s = host.get();
      applyLook({ ...s, lookColors: withColor(s, id, input.value) });
    });
    input.addEventListener("change", () => commit({ lookColors: withColor(host.get(), id, input.value) }));
  }
  for (const button of Array.from(pane.querySelectorAll<HTMLElement>("[data-lookreset]"))) {
    button.addEventListener("click", () => {
      const s = host.get();
      const id = button.dataset["lookreset"];
      if (id === "*") commit({ lookColors: { ...s.lookColors, [s.look]: {} } });
      else if (isColorId(id)) commit({ lookColors: withColor(s, id, null) });
    });
  }
}
