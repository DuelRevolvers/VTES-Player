# UI refresh status

The owner approves a mockup before each part is coded, and sees each part before the next one starts.

- **Built:** parts 1 and 2, the two fixed bars, the grouped choices, the card menu, and the pile boxes (`docs/table-bars-design.md`).
- **Part 3, redundancies** (mockups approved 2026-12-24). Built, and report emails work (tested from the game on 2026-12-24):
  - **Menu**, the save list (`src/ui/savelist.ts`), the report form (`src/ui/reportform.ts`), and a sentence for every log line. The pop-up notice, **Download Log**, the windows setting, repeated totals, and codes under minions are gone.
  - **Known bug, older than part 3:** if a player skips the tutorial while a bot is about to move, the decision bar shows that bot's old choices. `repaint` in `src/ui/loop.ts` reads the decision, and then `endTutorial` lets the bots play on. Read the decision again after the tutorial ends.
  - **Not tested in a browser:** multiplayer, **Load from file…** in the pop-up, renaming a save, and downloading a report.
  - **Asked, not answered:** the vote window shows only who gains pool from a card such as Parity Shift, not who loses it. The log says both.
- **Part 4, playfields on smaller screens** (owner request 2026-12-24; needs a mockup). It comes before the overall look, so that the new design is drawn on the final layout. The owner asked for suggestions. Proposed:
  - A card size setting: **Auto**, **Large**, **Medium**, or **Small**. Auto fits the table to the screen. Today a minion is 108 by 150 px on every screen.
  - A minimize button on each playfield that shrinks it but keeps every card visible and clickable.
  - Empty sections shrink to a thin line by themselves, instead of a toggle on every section.
- **Part 5, overall look:** colors, backgrounds, and the design of the table, then the main menu and the game setup screens. The owner asked for this on 2026-12-23. Show a few directions to choose from first.
