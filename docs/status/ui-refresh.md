# UI refresh status

The owner approves a mockup before each part is coded, and sees each part before the next one starts.

- **Built:** parts 1 and 2, the two fixed bars, the grouped choices, the card menu, and the pile boxes (`docs/table-bars-design.md`).
- **Part 3, redundancies** (mockups approved 2026-12-24). Built, and report emails work (tested from the game on 2026-12-24):
  - **Menu**, the save list (`src/ui/savelist.ts`), the report form (`src/ui/reportform.ts`), and a sentence for every log line. The pop-up notice, **Download Log**, the windows setting, repeated totals, and codes under minions are gone.
  - **Not tested in a browser:** multiplayer, **Load from file…** in the pop-up, renaming a save, and downloading a report.
- **Part 4, playfields on smaller screens** (mockup approved 2026-12-24). Built, in `src/ui/playfields.ts` and `seatMat`:
  - **Card size** in **Menu**, which stays open so that sizes can be compared: **Auto** (the default: the largest size, 44 to 108 px wide, that fits each column), **Large** (108), **Medium** (80), or **Small** (56). At 44 px the table scrolls instead of shrinking more.
  - The – button on a playfield shrinks its cards to 40 px, still visible and clickable. It lasts for that table only.
  - Empty sections share one thin line. Playfields stack in columns, so with five players yours fills its column. Attached cards sit beside their vampire. A locked card is only turned, with no label.
  - Under 80 px, Disciplines are hidden and titles sit on the card. A planned transfer does too, so that the cards keep their size in the influence phase.
  - The vote window also shows who loses pool (approved the same day). Parity Shift's seat map named the wrong terms key, so the bots now see that loss as well.
  - **Not tested in a browser:** pings, and the merged and ousted badges at small sizes.
- **Part 5, overall look:** colors, backgrounds, and the design of the table, then the main menu and the game setup screens. The owner asked for this on 2026-12-23. Show a few directions to choose from first.
