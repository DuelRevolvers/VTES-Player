/**
 * A choice of a Discipline, drawn with the Discipline's full name and its
 * symbol (owner request). The option's `id` is never read for the code and
 * never changed: the code comes from the option's params.
 */

import { DISCIPLINE_NAMES, disciplineName } from "../cards/catalog.ts";
import { disciplinesOf, type GameState, type LegalOption, type MinionState } from "../engine/index.ts";
import { disciplineIcon } from "./discicons.ts";

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The Discipline an option picks, or null when it picks none. */
export function disciplineCode(o: LegalOption): string | null {
  if (o.kind !== "answerChoice" && o.kind !== "useAbility") return null;
  const p: Record<string, string> = o.params ?? {};
  const code = p["discipline"] ?? p["disc"] ?? p["levels"];
  return code !== undefined && Object.hasOwn(DISCIPLINE_NAMES, code) ? code : null;
}

/** The vampire the choice is about: named in the params, or the one that
 *  carries the card whose id is in the option id. */
function bearerOf(o: LegalOption, state: GameState): MinionState | undefined {
  const minions = state.seats.flatMap((s) => s.minions);
  const named = o.kind === "answerChoice" ? o.params["minion"] : undefined;
  if (named) return minions.find((m) => m.id === named);
  return minions.find((m) => m.attached.some((p) => o.id.includes(`:${p.card.id}:`)));
}

/** The level the choice grants. A choice that adds ONE level gives superior
 *  only to a vampire that has the Discipline already; the rest grant
 *  superior outright. */
function grantsSuperior(o: LegalOption, code: string, state: GameState): boolean {
  if (!/\blevels? of\b/.test(o.label)) return true;
  if (/\+([2-9]) level/.test(o.label)) return true;
  const m = bearerOf(o, state);
  return m !== undefined && disciplinesOf(m)[code] !== undefined;
}

/** `text` escaped, with the Discipline's symbol in front of its name. */
export function disciplineMarkup(o: LegalOption, state: GameState, text: string): string {
  const code = disciplineCode(o);
  const html = esc(text);
  if (code === null) return html;
  const icon = disciplineIcon(code, grantsSuperior(o, code, state));
  const at = html.lastIndexOf(esc(disciplineName(code)));
  return at < 0 ? icon + html : html.slice(0, at) + icon + html.slice(at);
}
