# VTES Platform

<!--
This file loads in every session, so every line costs tokens on every turn.
tests/knowledge.test.ts fails if it passes 100 lines or names a missing file.
Claude never sees HTML comments like this one.
-->

A browser platform for Vampire: The Eternal Struggle (VTES, V5) with AI players in empty seats. It's TypeScript with Vite and Vitest, for desktop browsers only, and `peerjs` is the only runtime dependency. The platform is complete and playable. Every push to `main` publishes it to GitHub Pages.

## Read what the task needs

| Task | Read first |
| --- | --- |
| Build cards: waves and bundles | `docs/status/cards.md` |
| Change the table screen or its look | `docs/status/ui-refresh.md`, then `docs/table-bars-design.md` |
| Hand play: unbuilt cards played by hand | `docs/status/hand-play.md` |
| Propose a rule reading, a scope change, or a feature | `docs/decisions.md` |
| Touch a mechanic | Its design doc, `docs/<mechanic>-design.md`, before its code |
| Check a rule | Card text in `src/cards/catalog.json` and rulings in `src/cards/rulings.json` (query these with `node -e`; they're too big to open), then the V5 rulebook PDF one folder above the repo |
| Work with timing and windows | `docs/impulse-design.md` (§10 has the rulebook citations) |
| Express a card as a spec | `docs/card-primitives.md` |
| Build against a deferral | `docs/partial-support.md`, checked against the code |
| Look up older history | `docs/project-memory-archive-2026-12-09.md` |

`src/cards/`, `src/engine/`, and `tests/` each have a `CLAUDE.md` that loads when you open a file there. If you plan work in one of those folders without opening a file, read its `CLAUDE.md` yourself.

## Rules for every change

- **Ask the owner before each commit and each push.** Then commit, and run `npm run push`. No pull requests.
- **The commit hook sets the version.** It raises `src/version.ts` and `package.json` by 0.0.1 and adds the number to the commit message, for docs-only commits too. Don't edit the version by hand.
- **No partial cards.** A card joins the pool only when it does everything it prints.
- **No house rules where the rules speak.** Cite the card, ruling, or rulebook page. When they're silent or unclear, ask.
- **Ask before you widen the card pool,** open a clan, or start a bundle.
- **Write a design doc and get the owner's review before you change the engine.**
- **Don't reopen a settled decision** unless the owner does.
- **Never add monetization,** and keep the Dark Pack and KRCG credits in the UI.
- **Edit source files with the file-editing tools,** never with shell string surgery. The shell is fine for JSON and for reading.
- **Don't use Patch here.** The owner exempted this project from their global Patch rule, because it deploys to GitHub Pages.

## Architecture (settled)

- `src/engine/` is headless, deterministic TypeScript: no DOM, network, or rendering. A game is its initial state plus its commands, and all randomness comes from the seeded RNG.
- One generator of legal moves feeds the UI, the AI, and the multiplayer host. People and bots implement the same `Agent` interface.
- Cards are data plus primitives in `src/cards/effects/`. Never special-case the engine loop for a card.
- The UI reaches the engine only through `GameTransport` in `src/ui/transport.ts`.

## UI rules

- Start every new `localStorage` key with `vtes-`, because the backup finds keys by that prefix.
- An option drawn on a card is a claim that the card can do it. Check the option list first (`docs/table-ux-2026-09-20.md` §4).
- Restoring a widget after a repaint means restoring its inline style too.
- A feature that can't be discovered looks absent.

## Commands

- `npm run check`: runs the typecheck, build, simulation, and every test side by side, and prints only what failed. Run it after each card wave, and before you ask to commit a code change.
- `npm run push`: pushes to `main`, updates the owner's main folder, and prints its version. If it stops, report what's in the way. Never force, reset, or stash.
- `npm run simulate:politics`: run it for anything that touches referendums.
- `npm run bench`: compares AI players (`-- --style <name> --against-style <name>`).
- `npm run play`: what the owner's `Play VTES.bat` starts. Change this script, not the batch file.

After a fresh clone, run `npm install` once. It also turns on the commit hooks.

## Keep these files useful

- Add only owner decisions, with the reason and date, and lessons that searching the code wouldn't reveal.
- Put a decision in `docs/decisions.md`, progress in the work stream's status file, a lesson in the `CLAUDE.md` of the folder it's about, and how a mechanic works in its design doc.
- Edit the entry in place, in the same commit as the change. Delete it when a test or script enforces it, when it's finished, or when it stops being true.
- Put personal preferences in built-in memory, because this repo is meant to be public. Never write a secret in either place.
- Don't write down card counts. Read them from `data/registry-report.txt` and `docs/card-status-by-set.md`.
