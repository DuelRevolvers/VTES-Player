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
  - **Group 4** (approved 2026-12-27). Built, in `src/ui/menuview.ts` (what the screens draw and what their bars say) and `menus.css`, with the state and wiring in `shell.ts`. The table's pop-ups are unchanged, and share the options, words, and answers.
    - **How to Play** is a full screen outside a game (`docs/shell-design.md`).
    - Bot names typed but not saved now survive a look at another **Settings** tab.
    - Checked in a browser: every tab in all four looks at 1024 × 700, 1366 × 768, and 1920 × 1080, plus saving, deleting, and both pop-ups at the table. **Not tested:** autosave to a file and the card folder (the test browser can't use either), the file pickers, and using the screens with only the keyboard.
  - **Next:** nothing. Every screen outside a game is done.
- **Table fixes** (asked for and approved 2026-12-28). Built:
  - A choice of Discipline shows its symbol and full name (`src/ui/disciplinechoice.ts`). The bottom bar asks the question once, because the whole sentence didn't fit on a button.
  - A card you can't see shows KRCG's crypt or library back. The caller of `cardImage` says which, because a hidden card has no name to tell from.
  - Discarding down to hand size shows the cards. "(not your decision)" has its own reserved line, so the hand doesn't move.
  - **Hand** on another player's mat is a button once you know a card in that hand.
  - Dropping a card where several plays fit, such as Basic and Superior, opens its menu (`src/ui/dropchoice.ts`). It used to play the first one, which looked as if Bonding had no superior.
  - When only one version of a card can be played, its menu says why the other can't (`docs/meialua-ideas-design.md` §4.6.2).
- **Selection panel** (mockup approved 2026-12-31). Built, in `src/ui/selection.ts` and `src/ui/selectionpanel.ts` (`docs/selection-panel-design.md`):
  - It replaces the **Allocate N points** dialog. §4 of the design doc lists the combination choices that still use separate buttons.
  - Checked in a browser on staged tables: Empires Fall through the vote, Expulsion, Camarilla's Iron Fist, Kine Resources Contested, and equipment, at 1366 × 768 and 1024 × 700. **Not tested in a browser:** library searches, hints, the tutorial, and multiplayer.
- **Next** (plan approved 2026-12-31, in this order; each needs a mockup first unless it says otherwise):
  1. Cards that don't move. **Auto** measures the table's contents after every action (`fitPlayfields`), a locked card takes a wider space (`.scanwrap.locked`), and `playMoves` slides every card that shifted. Done when locking, bleeding, or adding a counter moves no other card, at every card size.
  2. Play stats for the profile: games, wins, losses, draws, and each deck's record. The profile has no id, so results follow the name today.
