# Hand play status

Playing unbuilt cards by hand, and ideas from Meia Lua. Update this file in place. The design and the build history are in `docs/hand-play-design.md`; the status paragraph at its top is out of date, so trust this file instead.

## Scope

This work stream builds hand-play tools and Meia Lua ideas only (owner, 2026-12-18). It never builds cards, or starts or coordinates card waves, unless the owner says so: it was started as the faster route to playing every card, and it once drifted into running whole bundles. Card waves have their own session and `docs/status/cards.md`.

## Where it stands

Everything approved is built, through §14.17.20 (0.13.77), and every question in the design doc is answered. The Meia Lua ideas the owner asked for are built too (`docs/meialua-ideas-design.md`).

An advanced vampire played by hand can merge with its base card (December 24, 2026; `docs/hand-play-merge-design.md`). Of the 39 whose base card can be in the same deck, 36 can merge.

When an action's text can target your own side or another Methuselah's, you say whom it's aimed at as you announce it (December 24, 2026; `docs/hand-play-design.md` §9.9).

Built cards can be played by hand (December 28, 2026; `docs/hand-play-built-cards-design.md`). A Settings switch, held by the host, adds Play by hand to built cards in hand. All steps of §11 are built. The cards with no by-hand version are listed in §10.

## Next

Nothing else is approved yet. To propose the next tool, rank the refused clauses by how many blocked older decks each one would unblock (`src/ui/handprecons.ts`), and ask the owner.

## Refused or skipped on purpose

- **The four kholo titles:** they need an engine rule for a card that moves itself (`docs/hand-play-design.md` §9.8). They'd join as a card wave, not as hand play.
- **Meia Lua 10.2 and 10.3:** skipped (`docs/meialua-ideas-design.md` §10).
- **The merges of Sébastien Goulet, Sundown, and Zack North:** their `[MERGED]` lines have no tool. Each is dealt as a plain vampire, and the table gives the reason (`docs/hand-play-merge-design.md` §7, question 2).

## Where the code is

The reader that decides what a hand card can do is `src/ui/handcards.ts`, and the handlers are in `src/cards/effects/handplay.ts`. What each reader refuses, and why, is in `PERMANENT_REFUSED` and `ALLY_REFUSED`. `readMergedLine` reads an advanced vampire's `[MERGED]` line, and `tests/cards/hand-play-merge-reader.test.ts` has the expected result for every one, written by hand. The hand window's categorized menu is `src/ui/handmenu.ts` with `handmenu.css` (`docs/hand-play-design.md`, "The hand play menu").

For built cards, `src/cards/effects/byhand.ts` wraps the built handlers, `src/cards/effects/byhand-cards.ts` has the hand-written versions and the cards left out, and `src/ui/byhandplays.ts` is the UI side.
