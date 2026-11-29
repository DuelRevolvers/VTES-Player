/**
 * The themes the guided build offers on its first step
 * (deck-advice-design.md §11).
 *
 * The first six are Codex of the Damned's archetypes, the same words as
 * `ARCHETYPES` in deckadvice.ts (a test keeps the two lists equal). The
 * last four are narrower labels players use that are not archetypes of
 * their own (owner, 2026-11-28).
 *
 * Its own module with no imports, because the draft (deckbuild.ts) reads
 * and writes the chosen theme, and deckadvice.ts already imports
 * deckbuild.ts.
 */
export const THEME_IDS = [
  "Bleed",
  "Vote",
  "Wall",
  "Rush",
  "Combo",
  "Toolbox",
  "Stealth bleed",
  "Allies",
  "Weenie",
  "Bounce",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

/** The four narrower labels: a second row of buttons. */
export const NARROW_THEMES: readonly ThemeId[] = ["Stealth bleed", "Allies", "Weenie", "Bounce"];

/** What each narrower label means, for its button and the step's line. */
export const NARROW_SAYS: Record<string, string> = {
  "Stealth bleed": "bleeds with stealth, so blockers can't stop its actions",
  Allies: "ousts with allies: minions that aren't vampires",
  Weenie: "plays many small vampires, capacity 4 or less",
  Bounce: "turns bleeds aimed at it onto another player",
};

/**
 * The theme a deck list declares, or null.
 *
 * The chosen theme is SAVED WITH THE DECK (owner, 2026-11-28), so it
 * travels in the text the way `Half deck: yes` does (`findHalfDeck`):
 * `importDeck` ignores every line that does not start with a number, so
 * the line costs the game nothing. A name it doesn't know is no theme.
 */
export function findTheme(lines: string[]): ThemeId | null {
  for (const raw of lines) {
    const m = /^\s*theme\s*[:=]\s*(.+?)\s*$/i.exec(raw);
    if (!m) continue;
    const said = m[1]!.toLowerCase();
    return THEME_IDS.find((t) => t.toLowerCase() === said) ?? null;
  }
  return null;
}
