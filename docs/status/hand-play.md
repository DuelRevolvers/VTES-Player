# Hand play status

Playing unbuilt cards by hand, and ideas from Meia Lua. Update this file in place. The design and the build history are in `docs/hand-play-design.md`; the status paragraph at its top is out of date, so trust this file instead.

## Scope

This work stream builds hand-play tools and Meia Lua ideas only (owner, 2026-12-18). It never builds cards, or starts or coordinates card waves, unless the owner says so: it was started as the faster route to playing every card, and it once drifted into running whole bundles. Card waves have their own session and `docs/status/cards.md`.

## Where it stands

Everything approved is built, through §14.17.20 (0.13.77), and every question in the design doc is answered. The Meia Lua ideas the owner asked for are built too (`docs/meialua-ideas-design.md`).

## Next

Nothing is approved yet. To propose the next tool, rank the refused clauses by how many blocked older decks each one would unblock (`src/ui/handprecons.ts`), and ask the owner.

## Refused or skipped on purpose

- **The four kholo titles:** they need an engine rule for a card that moves itself (`docs/hand-play-design.md` §9.8). They'd join as a card wave, not as hand play.
- **Meia Lua 10.2 and 10.3:** skipped (`docs/meialua-ideas-design.md` §10).

## Where the code is

The reader that decides what a hand card can do is `src/ui/handcards.ts`, and the handlers are in `src/cards/effects/handplay.ts`. What each reader refuses, and why, is in `PERMANENT_REFUSED` and `ALLY_REFUSED`. The hand window's categorized menu is `src/ui/handmenu.ts` with `handmenu.css` (`docs/hand-play-design.md`, "The hand play menu").
