# Play stats in the profile

**Status:** approved 2026-12-31, from a mockup, with the five rules in §2. It builds on `docs/shell-design.md` §6 (finished games and the leaderboard).

## 1. What the player sees

- **Settings > Profile:** a **Your play stats** panel on the right shows games, wins, losses, draws, and win rate. **Your decks** lists each deck's games, wins, losses, draws, and win rate. Clicking a column sorts by it, and clicking it again reverses the order. The table starts with the most played deck and shows six decks until you choose **Show all N decks**. **Card Database** and **Looking for something else?** move under **Your profile**.
- **Before the first finished game,** the panel says that there are none yet.
- **Leave this game?** says how the game counts if you leave now.
- **The end screen** says what was counted. The leaderboard question stays, and it's still optional.

Win rate is wins divided by finished games. Games counts only finished games.

## 2. What counts

1. **Every finished game that you played on this device counts, without asking,** with bots or people. The result is counted when the game ends, not when the end screen is answered. The tutorial, a replay, and a table where you have no seat don't count.
2. **A game you leave early is "left unfinished",** outside every other number. It's listed from the time the game starts, so closing the tab counts the same as leaving. When you load it and finish it, it moves to its result.
3. **Leaving after you're ousted or you withdraw is a loss only if you have no victory points.** The winner has the most victory points, "even if they have been ousted" (p. 37), so with any points you could still win, and the game stays unfinished. A tournament game always stays unfinished (VEKN 3.7.1).
4. **A game counts once, with its first result.** Loading an old save, or undoing past the end, can't change it.
5. **Games you played that are already on the leaderboard are added once,** the first time that play stats are read. The leaderboard keeps the last 200 games.
6. **Deleting the profile deletes the play stats.** The leaderboard, decks, and saved games stay, and the leaderboard's games aren't added again.

A win is `winner` being your seat, a draw is no winner, and anything else is a loss.

**The engine's winner** (approved 2026-12-31, with rule 3). An ordinary game used to name the last Methuselah left, against p. 37. Now the most victory points wins, and a tie has no winner, which counts as a draw for everyone who stayed to the end. The turn cap is still a draw. Games already on the leaderboard keep the result they were saved with.

How the build reads these rules where they left room:

- **Closing the tab is leaving,** so rule 3 applies to it too. So is loading a different game at the table. Loading another save of the same game is a rewind, so it isn't.
- **Every tutorial game has the id `tutorial`,** so a saved and loaded one doesn't count either, and a real game loaded from the tutorial's table does.
- **Restart is the same game,** as undo is: it deals the same cards again, so the first result stands.
- **Before the first finished game,** the panel still says how many games were left unfinished.
- **The end screen's line appears only if the browser stored the result.** In that sentence, a pasted list reads "a win with a pasted deck list".

## 3. How a game is recognized

- Each new game gets a random id from the UI. It's an optional field of the save file, like `playedMs`: replay never reads it, and `version` stays 1.
- A save from before this has no id. It gets one worked out from its setup, so loading the same save twice gives the same id.
- A guest has no save. The guest uses the host's id if the host sent one, so that leaving and rejoining is one game. An older host sends none, and then the guest makes its own.

## 4. Storage

One `localStorage` key, `vtes-playstats`: one small record for each game (id, date, deck label, result), and whether the leaderboard's games were added. Totals are worked out from the records. It holds a deck's label, never its list, as the leaderboard does. A deck's record follows its label, so a renamed deck starts a new row. Every read and write is guarded, as in `src/ui/results.ts`. The backup finds the key by its prefix.

The leaderboard's own storage doesn't change.
