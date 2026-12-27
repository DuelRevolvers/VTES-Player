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
- **Part 6, the screens outside a game.** Mockups come in four groups, and the owner approves each one before it's coded: (1) main menu, Welcome, and the shared frame; (2) lobby, **Join a game**, and **Choose a deck**; (3) what's inside the Library's tabs; (4) **Settings**, **Load a game**, **Leaderboard**, and **How to Play**.
  - **Group 1** (answered 2026-12-24). Built, in `src/ui/frame.css`, `welcomeScreen`, and `deckBuilderScreen`:
    - The shared frame is the table's header, a middle that scrolls, and the table's bottom bar on a screen with a next step. Welcome, the Library, the lobby, and **Join a game** use it.
    - **Welcome** previews your name, picture, and chat color as you type. **Create profile** waits for a name.
    - The Library's tabs and its two switches are in the header.
    - The main menu is unchanged (`docs/decisions.md`).
  - **Group 2** (approved 2026-12-25). Built, in `src/ui/lobbyview.ts` (what the screens draw and what their bars say) and `lobby.css`:
    - **Lobby:** the bottom bar names what's missing and holds **Start game**. A deck that breaks a rule gets a notice at the top with the reason. The owner's order for the rules puts **Tournament-legal decks** first and **Any card table** third.
    - Opening a seat clears the bot's deck, because the game could start with nobody in that seat.
    - **Join a game** has a large code box, and **Play** and **Watch** in place of a checkbox.
    - **Choose a deck** has tabs, with the sets listed on the left.
    - Checked in a browser, with a live room, a guest, and all four looks. **Not tested:** a spectator in the lobby, and a guest who leaves.
    - **Known gaps, all older than this work:** a half-typed chat message is lost when someone joins or the host changes a setting, and a saved deck with cards played by hand can't be picked at an Any card table.
  - **Group 3** (approved 2026-12-27). Built, in `src/ui/libraryview.ts` and `library.css`, with the state and wiring still in `shell.ts`. `docs/deck-builder-design.md` §24 describes the screens.
    - Also fixed: **Edit** on a saved deck asks before it replaces a deck with unsaved changes, and a renamed deck opens under its new name.
    - Checked in a browser at 1024 × 700, 1366 × 768, and 1920 × 1080, and in all four looks, but not every screen in every combination. **Not tested:** using the screens with only the keyboard.
  - **Next:** the group 4 mockups.
