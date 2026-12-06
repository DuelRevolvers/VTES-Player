# Backup and autosave to a file (0.11.75)

Owner request, 2026-11-28: *"Add a way to externally save the entire game:
play history, saved decks, profile settings, etc. And have it auto save to
this often. Add an autosave interval setting in the settings options. So you
can save your progress when the cache & cookies are cleared and load it back
up. If there's also a way for it to tell that the cache & cookies have been
cleared recently and recommend loading a save, that would be great."*

## §0 What a backup holds

Everything this platform keeps lives in `localStorage`, under five keys that
all start with `vtes-`:

| Key | What | Module |
|---|---|---|
| `vtes-profile` | name, avatar, chat colour | `profile.ts` |
| `vtes-decks` | the deck library | `decklibrary.ts` |
| `vtes-saves` | saved games, including **Last game** | `savedgames.ts` |
| `vtes-results` | play history (the leaderboard) | `results.ts` |
| `vtes-ui-settings` | every setting, keys, bot names, autosave interval | `settings.ts` |

**A backup is every `vtes-` key, by prefix, not a list of the five.** A list
is the "one question asked in two places" lesson waiting to happen: the next
store someone adds would be left out of every backup and nothing would fail.
The prefix is the rule every store already follows.

**Values are copied as the raw strings `localStorage` holds**, not parsed and
re-serialised. The backup is lossless by construction, and it needs no second
model of any store: each module's own loader already treats what it reads as
untrusted input and cleans it, so a restored value goes through the same
checks as one written last week.

**Not in a backup:** the card-image folder (a folder *handle* lives in
IndexedDB and cannot be written to a file — choose the folder again after a
restore), and the autosave file's own handle (§2).

## §1 The file

```json
{ "format": "vtes-platform-backup", "version": 1,
  "platformVersion": "0.11.75", "savedAt": "2026-11-28T14:05:00.000Z",
  "stores": { "vtes-decks": "[…]", "vtes-profile": "{…}", … } }
```

`parseBackup` refuses, with a sentence the player can act on: a file that is
not JSON, a **saved game** picked by mistake (it says where those load), a
backup from a newer format, and a `stores` that is not all `vtes-` keys with
string values. A backup is untrusted input for the same reason a save file is.

**Loading REPLACES; it does not merge.** Merging decks by name and saves by
slot is a policy question with no right answer (which "Last game" wins?), and
the case this exists for is an empty browser, where replace and merge are the
same thing. When this browser already has data, the confirm says so in words.
If the browser runs out of room part-way, the previous contents are put back
and nothing is half-restored. A restore reloads the page, so every module
re-reads its store rather than the shell having to know which ones it caches.

## §2 Autosave

**Autosave writes ONE file, in place, with the File System Access API**
(`showSaveFilePicker`). That is Chrome, Edge and Opera on the desktop. The
player picks the file once; its handle is remembered in IndexedDB
(`vtes-backup-file`), and every N minutes the backup is rewritten — only if
something changed since the last write.

- **Firefox and Safari cannot write a file by themselves.** The panel says so
  and offers **Download a backup** instead. A download-every-N-minutes
  fallback was considered and rejected: it fills the Downloads folder with
  `vtes-backup (37).json`, which is worse than no autosave.
- **After a reload the browser may ask again** before a page writes to a file
  (Chrome keeps the permission only if the player picked "Allow on every
  visit"). Asking needs a click, so autosave shows **Paused** with a
  **Resume autosave** button on the menu and in Settings. It is never resumed
  silently.
- **Interval** — `UiSettings.autosaveMinutes`: Off, 1, 5, 10, 15, 30 or 60
  minutes; default 5. Clamped to that list on load (a stored blob is
  untrusted). The interval does nothing until a file is chosen.
- **Save now** writes at once, and choosing a file writes at once.

## §3 Telling that the browser was cleared

**The browser cannot be asked "were you cleared?"** — clearing cache and
cookies deletes every trace a page could have left, so a cleared browser and
a first visit look identical from inside. What the platform can see:

1. **No `vtes-` data at all.** The Welcome screen (shown when there is no
   profile) always offers **Load a backup**, worded for both cases: normal on
   a first visit; if you cleared your browser, load your backup.
2. **No `vtes-` data, but the autosave file is still linked.** Some clears
   take `localStorage` and leave IndexedDB. Then the platform *knows*: the
   Welcome screen says the data was cleared and offers **Restore from
   <file>** — one click, plus the browser's own permission prompt.
3. **Cleared while the page was open.** The autosave tick finds the profile
   gone while the shell still holds one. It **stops autosaving** — otherwise
   the next tick would overwrite a good backup with an empty browser — and
   the menu says why and offers the restore.

The profile is the sentinel because it is the one store written only when
the player saves it. Deleting a profile on purpose is not a clear: the other
stores are still there, so case 2's wording is not shown, and autosave simply
skips while there is no profile rather than backing up a profile-less browser.

**Loading a backup with the picker links that file for autosave** when no
file is linked yet — the cleared-browser case — so after a restore the
player resumes writing to the same file with one click. It is shown as
Paused until they do, so nothing is overwritten without their say.

## §4 Where it lives

- `src/ui/backup.ts` — pure: collect, describe, parse, restore. Storage is a
  parameter, so the tests drive it with a stub.
- `src/ui/backupfile.ts` — the browser half: pickers, the remembered handle,
  permission, writing, the download.
- `src/ui/idb.ts` — the one IndexedDB key-value helper, shared with
  `localcards.ts` (which had its own copy).
- `src/ui/shell.ts` — Load a game → **Backup** tab, the Welcome prompt, the
  menu banner, the timer.

## §5 Moved to Load a game (owner request, 2026-12-06, 0.12.02)

The Backup tab left Settings for the main menu's new **Load a game**
screen, beside Saved games: both bring something back, a game or a whole
browser. The menu banner's **Backup settings** button opens that tab, and
autosave's repaint checks `onBackupTab()`, which now asks for that screen.
`tests/ui/load-a-game.test.ts` pins it.
