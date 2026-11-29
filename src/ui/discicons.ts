/**
 * DISCIPLINE ICONS in front of a discipline's name (owner request,
 * 2026-11-28; deck-builder-design.md §22).
 *
 * The icons are KRCG's, from the same site as the card scans and under
 * the same permission: `static.krcg.org/svg/disc/inf/<code>.svg` for the
 * basic (inferior) icon and `.../sup/<code>.svg` for the superior one.
 * The codes are the catalogue's own, and every one of them was checked
 * against KRCG on 2026-11-28. Three gaps came out of that check, and each
 * is written down below rather than left to a broken image:
 *
 * - Judgment (`jud`) and Vision (`viz`) have no icon at all.
 * - Flight and the virtues have no SUPERIOR icon, because none of them
 *   has a superior level (p. 6). Asking for one gives the basic icon.
 *
 * The SVGs are drawn in `currentColor`, which an `<img>` cannot inherit,
 * so an icon is a CSS MASK over a box painted in the text colour. That
 * keeps the icon the colour of the words beside it, on any background.
 * KRCG sends `Access-Control-Allow-Origin: *`, which a cross-site mask
 * needs.
 */

import { DISCIPLINE_NAMES, disciplineName, VIRTUE_CODES } from "../cards/catalog.ts";

const ICON_BASE = "https://static.krcg.org/svg/disc";

/** Catalogue codes KRCG has no icon for at all. */
const NO_ICON = new Set(["jud", "viz"]);

/** Codes with no superior level, so no superior icon. */
const NO_SUPERIOR = new Set(["flight", ...VIRTUE_CODES]);

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The icon's URL, or null when there is none. Only a code the catalogue
 * knows gets one, so nothing read from a deck or a search box can reach
 * the `style` attribute the icon is drawn with.
 */
export function disciplineIconUrl(code: string, superior = false): string | null {
  if (!Object.hasOwn(DISCIPLINE_NAMES, code) || NO_ICON.has(code)) return null;
  const level = superior && !NO_SUPERIOR.has(code) ? "sup" : "inf";
  return `${ICON_BASE}/${level}/${code}.svg`;
}

/** The icon alone, as markup: an empty string when there is none. */
export function disciplineIcon(code: string, superior = false): string {
  const url = disciplineIconUrl(code, superior);
  if (!url) return "";
  // The name is already written beside it, so a screen reader skips it.
  return `<span class="discicon" style="--icon:url(${url})" aria-hidden="true"></span>`;
}

/**
 * The icon, then the name, escaped. `name` defaults to the discipline's
 * own name; the card detail passes the superior one in capitals, the way
 * a vampire's card prints it.
 */
export function disciplineLabel(code: string, superior = false, name = disciplineName(code)): string {
  return `${disciplineIcon(code, superior)}${esc(name)}`;
}
