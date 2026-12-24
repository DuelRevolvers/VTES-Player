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
- **Part 5, overall look** (mockup approved 2026-12-24). Built, in `src/ui/looks.ts` and `looks.css`. The owner was shown three directions and asked for all of them, with the old look kept as the default:
  - **Look** is a tab in both **Settings** screens, with **Classic**, **Candlelit table**, **Modern Nights**, and **Elysium gallery** (light). Every screen follows the look.
  - Seven colors can be changed, and each look keeps its own. Text on a chosen color turns black or white.
  - **Title font** changes only the text whose font the looks change (owner's rule): titles, names, and main menu buttons, plus most other text in Modern Nights. It offers the looks' four fonts, Constantia, and Trebuchet MS. They're Windows fonts, so other systems show a substitute.
  - The main menu fits one screen in every look. Before, a short window cut off the banner.
  - `looktokens.css` has each look's values for the shared colors that `style.css` declares. A new color in a stylesheet needs a variable there, or it breaks the light look.
  - **Not tested in a browser:** multiplayer, playing cards by hand, and moderation with other people at the table.
