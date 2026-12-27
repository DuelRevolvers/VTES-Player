# The Deck Builder (0.11.07–0.11.17, owner request 2026-09-22)

> **0.11.08 — TABS AND PAGING** (owner request, same day). The screen is
> three tabs in the order asked for: **My decks**, **Build a deck**,
> **Card search**. The search shows **30 results a page** by default,
> changeable to 50 / 75 / 100, with a windowed pager. See §8.

> **0.11.09 — THE BUILDER ITSELF.** The reserved panel is now a real
> editor: start from a precon or from scratch, add cards from the search
> beside it, and be told what the rulebook forbids, what it merely
> cautions about, and what this platform cannot yet deal. See §9.

A fourth item on the main menu, and one home for everything to do with
decks: your saved decks, the importer, a search over **every card in the
game**, and the deck builder. §§1–8 are the first two rounds (the search,
then tabs and paging); **§9 is the builder.** §18–§19 (0.11.81) are the
deck tiles, Paste a deck, the full-width screen and "Save successful".

> *"Add Deck Builder button to the main menu. Move the profile's deck list
> and deck importer to this menu. For now, don't build the actual deck
> builder part of the menu but make sure to build a section for it to go
> in the future. What I do want is a card searcher. It needs to have all
> of the cards in the game and label which ones are supported in the
> player."*

---

## §1 — What is and is not possible

Everything asked for is built, with one qualification and one judgement
call, both below.

| Asked for | State |
|---|---|
| Deck Builder button on the main menu | **Built** |
| Deck list moved off Profile | **Built** — moved, not copied |
| Deck importer moved off Profile | **Built** — moved, not copied |
| A reserved section for the builder | **Built** — and filled in 0.11.09 (§9) |
| A search over every card in the game | **Built** — all 4,149 |
| Labelled by whether the player supports it | **Built** — three states, not two |
| Basic search (a bar) | **Built** |
| Advanced search (filters) | **Built** — 15 controls |
| Name, set, type, abilities, pool, cost, clan, title | **Built**, plus group, sect, path, discipline levels, burn option, artist, flavour text and whether the card is banned |
| Grid view with card images | **Built** |
| List view, text only | **Built** |
| Three tabs: decks, builder, search | **Built** (0.11.08) |
| 30 a page, with pages, sizeable to 50/75/100 | **Built** (0.11.08) |
| Build a deck: from a precon, or from scratch | **Built** (0.11.09) |
| Legality, cautions and playability while you build | **Built** (0.11.09) |

**The qualification: "supported" is a three-state question, not a
boolean.** See §4 — reading `config/supported.json` directly would have
badged 118 whole cards as broken.

**The judgement call: the results are PAGED** (30 a page by default; §8).
The grid draws a card scan per result, and showing every match at once
would fire 4,149 image requests at static.krcg.org in one go. The count
line says where you are — "Showing 31–60 of 1,730 matches, out of 4,149
cards" — so a page is never mistaken for the whole answer.

**What was NOT attempted**, and would need a decision first:

- **Rulings.** KRCG carries 2,054 cards' worth of them and they are the
  most useful thing after the card text, but they are also the single
  largest field in the snapshot. Left out of the catalogue to keep it
  lazily-loadable; adding them is a second, separately-fetched file
  rather than a bigger first one.
- **Card images at full resolution in the grid.** The grid uses the same
  scan URL the table does, scaled by CSS, with `loading="lazy"`.
- **Searching by rules concept** ("cards that prevent damage"). That is a
  text search over prose, and the text search does it as well as a text
  search can.

---

## §2 — The catalogue is not the registry

This is the decision the rest of the feature hangs off, and it is a
deliberate second copy of the card data.

`src/cards/registry.json` is **the pool**: ~1,034 cards, carrying the
parsed traits the rules kernel reads. It is what the engine deals from.
It cannot answer "what am I missing?", because the cards you are missing
are exactly the ones it does not contain.

`src/cards/catalog.json` is **all 4,149 KRCG cards**, carrying only what a
person reads. Two rules stop it becoming a second source of truth:

1. **It is GENERATED** by `scripts/build-catalog.mts`, from the same
   `data/vtes-raw.json` snapshot the registry is built from — and from the
   registry itself, for the status badge. `npm run cards:registry` now
   runs **both**, in that order, so a card wave cannot update one and
   leave the other stale. `npm run cards:catalog` runs it alone.
2. **It is LOADED LAZILY.** It is 3.2MB (495KB gzipped, 291KB brotli) and
   has no business in the first paint of a menu screen, which
   `docs/pages-design.md` counts to the kilobyte. `loadCatalog()` is a
   dynamic `import()`, so Vite emits it as its own chunk and only the
   Deck Builder ever asks for it. `Shell.go()` starts the load on the way
   IN to the screen — not from the render, which runs on every keystroke
   and must stay a pure function of state.

`tests/ui/cardsearch.test.ts` pins the **relationship** between the two
files rather than a count in either: every registry id is in the
catalogue and not marked absent, and every non-absent catalogue card is in
the registry. Drift in either direction fails.

What the catalogue drops, and why: translations (`_i18n`), rulings,
per-set scan URLs and set metadata are 5.7MB of the 7.3MB snapshot and
none of it is on screen.

---

## §3 — The search

`src/ui/cardsearch.ts` is pure: a catalogue and a query in, a sorted list
and some markup out. Nothing in it touches the DOM or `localStorage`, for
the same reason `render.ts` does not — **the shell has no jsdom in its
tests**, so anything reaching for a document is a thing that cannot be
tested, and the interesting half of a search is the half a screenshot
would not show you: what it **excludes**.

**Basic** is the bar. Every word must appear somewhere, in any order, in
the chosen scope — so "bram stoker" finds the card whichever way round the
name is written, and "burn blood" finds a card whose text says "burn 1
blood" without anyone having to type the 1.

**Accents are folded.** A pool containing Alabástrom, Béatrice and
Muaziz is a pool where a plain substring match on an English keyboard
returns nothing and the card looks absent. NFD splits a letter from its
mark and the combining range is deleted.

**Advanced** is fifteen controls: pile, scope, status, sort, and
multi-selects for type, clan, discipline, sect, title, group and set,
plus a discipline any/all toggle and numeric bounds on capacity and cost.

Three rules the code states once rather than at each call site:

- **An empty filter list means "do not filter", never "match nothing".**
  A menu with nothing ticked shows everything. The opposite is the classic
  empty-for-the-wrong-reason: a blank screen that looks like a load
  failure.
- **A card without the number is excluded by a bound on it.** Most library
  cards have no capacity, so "capacity 4 to 6" that let a null through
  would return the whole library alongside the vampires and still look
  like a sensible list of cards.
- **Every sort falls back to the name**, so the order is total and the
  list does not reshuffle under the cursor between repaints.

The facet menus are **derived from the catalogue, never written down**. A
hand-kept list of clans is wrong the first time a set adds one, and
wrong silently: the clan simply cannot be picked and nothing looks broken.

### The repaint, and the one exception to it

The shell's model is a whole-screen repaint on every change. The search
box cannot use it — a repaint would destroy the input the person is still
typing into. So **typing replaces only the results block**, and
everything else repaints the screen.

Both paths render through `Shell.cardResultsMarkup()`. One question asked
in two places will drift; one function called twice cannot.

---

## §4 — The badge, and why it is not a boolean

**`config/supported.json` alone would have lied.** It is flipped when a
card has an *implementation*, and **118 V5 vampires need none**: their
whole text is a sect/title clause, so they already do everything they
print. Badging them "unsupported" would report the pool as broken exactly
where CLAUDE.md's "no partial cards" rule says it is whole.

So `status` is derived, with three values:

| Badge | Means | Count today |
|---|---|---|
| **Playable** | Does everything it prints, at a table, today | 1,034 |
| **Partly implemented** | Dealt, but something it prints is not implemented | **0** |
| **Not in the player** | A real card, not yet added | 3,115 |

The middle state is **representable but empty**, and that is the point. It
exists so that a regression is *visible on screen* rather than
unrepresentable; `tests/ui/cardsearch.test.ts` asserts it is empty, which
is the binding rule restated where a player would see it break.

---

## §5 — The reserved section (superseded by §9)

`Shell.buildPanel()` is a real panel in the real place, disabled. It is
**not a stub**: a panel that says "coming soon" and nothing else is worse
than no panel. This one says what a legal deck needs (p. 14: at least 12
crypt cards and at least 60 library cards, with the New Blood starters
exempt as half decks) and points at the importer, which is a working
answer to the question that brought you here.

When the builder proper is built, it fills this panel. The screen people
already know does not move.

---

## §6 — What this found

Every wave finds something; this one found two.

**A set's date is not its cards' date.** `facetsOf` first derived each
set's release from the earliest `firstPrinted` among its cards — obvious,
and wrong the moment a set contains a reprint. New Blood III (2025-05-31)
holds cards from 1994, so "newest set first" filed it **behind a 2023
promo**. The fix moved set dates into the generated file, read off each
set's own printing row, because *a set's date and a card's earliest
printing are not the same question*. The test asserts the **ordering**
rather than which set is first, because pinning a name would be a hostage
to the next set KRCG adds.

**Fifteen LIBRARY cards print a capacity.** Abomination, Create Gargoyle,
Childe of the Revolution, Trophy: Progeny and eleven others: the capacity
on them is the token vampire's (`docs/token-vampire-design.md`). "Only the
crypt has a capacity" is the obvious assumption, and a search acting on it
would hide exactly the cards somebody hunting for a capacity-4 vampire
wants to see. The test pins the one thing all fifteen share — the card
text is talking about a capacity — because the *type* is fourteen Actions
and one Master, and the creature is a vampire on fourteen of them and a
gargoyle on Create Gargoyle.

---

## §7 — Where things moved

| Was | Is |
|---|---|
| Profile → "Your decks" | Deck Builder → "Your decks" |
| Profile → "Add a deck" | Deck Builder → "Add a deck" |
| — | Deck Builder → "Build a deck" (reserved) |
| — | Deck Builder → "Card search" |

**Moved, not copied.** Two deck libraries would be two places to save a
deck and one of them would drift out of the other's sight; the test
asserts the profile screen no longer calls `deckLibrary()`.

The Profile screen keeps a **pointer** where the decks used to be, with a
button that opens the new screen. A feature that moved without a sign is
indistinguishable from one that was deleted — this project has had that
report twice, about features that worked.

Saved games and default bot names stay on Profile. They are not decks.

---

## §8 — Tabs and paging (0.11.08)

### The tabs

Three, in the owner's order: **My decks** → **Build a deck** → **Card
search**. The first is the tab that opens, because it is the one with
your own things in it.

**One tab's body is DRAWN, not three with two hidden.** The usual
`display: none` trick would build the search's grid — up to a hundred
card scans — every time somebody opened the screen to look at their deck
list, and pay for all hundred image requests to show nothing. The screen
renders the body of the selected tab and nothing else; the test asserts
both halves (no `display: none` on a tab in the CSS, and the screen
branching on `this.deckTab`).

Switching tabs clears `deckError`. It belongs to the decks tab, and
carrying it across would leave a message pointing at a panel no longer on
screen.

### The paging

**30 a page by default, and 30 / 50 / 75 / 100 on the dropdown.** The
default is the smallest of the four on purpose: in grid view the page
size *is* the number of scans requested at once.

Three rules, each stated once:

- **`paginate` clamps; nothing else does.** The page number outlives the
  list it indexes — it survives every repaint while the results beneath it
  change on every keystroke. Page 40 of a 3,000-card search is past the
  end of a two-card one a letter later, and an unclamped slice returns
  `[]`, **which on screen is indistinguishable from "nothing matched"**.
  Clamping lives in the one function that knows how many pages there are,
  rather than at the four places that set a page.
- **`Shell.setCardQuery` is the only way a query changes, and it resets
  to page 1.** There are five ways to change a search (typing, a
  multi-select, a single select, a numeric bound, the reset button) and
  five hand-written resets would be five chances to forget one.
- **Changing the page size resets to page 1 too.** Page 9 at 30-a-page is
  past the end at 100-a-page, and "show me more per page" landing on an
  empty screen is the opposite of the request.

**The pager is windowed.** 4,149 cards at 30 a page is 139 pages, and 139
buttons is a wall, not a pager: first, last, a window of three around the
current page, and an ellipsis for each gap. The first and last page are
always one click away, which the test asserts at five different positions
rather than at one.

**The per-page dropdown and the pager are in a foot under the results**
(`#cs-foot`, §24), and typing redraws the foot with the results, so it
replaces their nodes and takes their listeners with them. They are bound
in `wireCardResults` for that reason — a handler bound to a node
that has since been thrown away is a control that silently stops working,
and only after the person has typed, which is the hardest kind of bug to
report.

**The dropdown ticks the size in use, not `cards.length`.** A last page
of 30 results out of 50 would otherwise tick "30" and the control would
quietly disagree with the paging it describes. `paginate` returns the
normalised `size` so there is one answer to that question.

---

## §9 — The builder proper (0.11.09)

The reserved panel of §5 is now the builder. Three owner decisions
settled its shape (2026-09-22):

1. **Deck on the left, card search on the right.**
2. **Cards this platform cannot deal are SHOWN, can be ADDED, and are
   warned about loudly** — so you can build your real paper deck and be
   told exactly what is missing here.
3. **No "play this deck" button.** It saves to My decks; you start a game
   the normal way.

### The rules it applies — and the three it refuses to invent

Read out of the rulebook rather than recalled, because **an invented rule
looks exactly like a rule** and no test you would think to write catches
one. Verbatim, p. 14:

> *"Each Methuselah must have at least 12 cards in their crypt and between
> 60 and 90 cards in their library. **There is no maximum limit on the
> number of cards Methuselahs can have in their crypt.** A Methuselah can
> include **any number of copies of a given card** in either their library
> or crypt within the limits indicated above."*

So:

| Rule | Where | Applied |
|---|---|---|
| Crypt ≥ 12 | p. 14 | yes |
| Crypt maximum | — | **there isn't one** |
| Library 60–90 | p. 14 | yes |
| Copies of one card | — | **no limit whatsoever** |
| One group, or two **consecutive** | p. 4 | yes |

The three a deck builder is most likely to get wrong are each pinned by a
test that would fail if this one drifted into the common mistake: no copy
cap, no crypt cap, and **duplicated unique cards are legal**. On that
last one the rulebook's own word is a caution, not a prohibition:

> *"**CAUTION**: Be careful about putting duplicates of the same unique
> cards in your deck. You cannot control more than one of the same unique
> card at a time…"*

Every vampire is unique (five cards in the whole game print
"Non-unique"), so a builder that called a duplicated unique illegal would
reject essentially every real deck ever built. It is a caution, drawn in
gold, worded "that is legal, but…".

**And one that is not a rule of the game at all: "banned".** The word
appears **nowhere in the V5 rulebook**. It is a VEKN *tournament*
restriction covering 20 cards, so a deck holding one is legal, plays
here, and gets a caution that says which kind of restriction it is.

### Three questions, kept apart

The legality panel answers them separately because they have different
answers and different consequences:

- **Is it legal?** p. 14 and p. 4. Red. Nobody can play this deck.
- **Anything to be careful about?** Duplicate uniques, tournament bans.
  Gold. The deck is fine.
- **Can *this platform* deal it?** The catalogue's badge. Red, but a
  different sentence — the deck is legal, the software is behind.

Merging any two would produce a lie: either "your legal deck is broken"
or "the rulebook forbids this", and both are worse than the gap they
would paper over.

### A draft is a bag of counts

`DeckDraft` is `{ name, counts: Record<id, copies>, savedAs }` and
nothing else. It is **not** a fourth model of a deck beside `DeckList`,
`SnapshotDeck` and the precons: it **serialises to the very text
`importDeck` already reads**, so a deck built here is written by the same
`saveDeck`, into the same store, and picked in the lobby exactly like one
that was pasted in. No new plumbing anywhere.

`tests/ui/deckbuild.test.ts` tests that claim rather than asserting it in
a comment: it runs the builder's output through the **real** `importDeck`
and checks the counts, the name and an empty problem list. Nothing else
in the suite would notice if the two formats drifted apart.

`counts` never holds a zero — removing the last copy deletes the key — so
"is this card in the deck" is one question rather than two.

### Reopening a saved deck does NOT use `importDeck`

`parseDraft` reads the text against the **catalogue**, not the registry.
`importDeck` resolves against the registry and reports anything
unimplemented as an unknown line — so reopening a saved deck through it
would **silently delete exactly the cards the builder exists to warn you
about**. Lines that name nothing at all are returned and shown, never
dropped.

### One search, not two

The editor's right-hand column is the same `searchPanelMarkup` and
`resultsMarkup` the Card search tab draws. The only difference is that
`counts` is passed, and that is the single thing that turns the add
controls on — which is why it is `null` rather than `{}` when no deck is
open. `{}` would mean "an empty deck is being edited" and would draw a
**+** on every card in the standalone tab.

The **+**/**−** on a result are bound in `wireCardResults`, with the rest
of the results block, because that block is replaced on every keystroke
(§8). A handler bound anywhere else would stop working the moment
somebody typed.

### An illegal deck still saves

A draft is work in progress, and a builder that refused to keep a 40-card
deck is a builder you cannot build with. The legality panel says what is
wrong the whole time, and `deckSummary` says it again wherever the deck
is picked, so nothing reaches a table by mistake.

### Opening a precon makes a copy

`savedAs` stays null, so Save writes a new entry. A precon is a *printed*
deck; editing it makes something new rather than changing what came in
the box. A precon's decklist is one entry per copy, so it is **tallied**
into counts — assigning would leave every card at one copy and silently
halve the deck.

---

## §10 — Half decks (0.11.10)

> *"Allow half-decks to be built in the builder, there just needs to be a
> label for it somewhere."* — owner, 2026-09-22

### What was already there, and what was missing

The platform could always **deal** a half deck: the New Blood starters
print six crypt cards and about fifty library cards, and
`validateDecks(decks, halfDeckSeats)` waives p. 14's two minimums for the
seats playing one. What it could not do was let you **build** one, and
the reason is worth recording because it would have shipped as a
half-finished feature in the most literal sense:

**`halfDeckSeats` matched on `kind === "precon"`.** A deck built in the
builder saves as `kind: "paste"`. So waiving the minimums inside
`reviewDraft` alone would have produced a builder that let you make a
half deck, saved it happily — and then could not seat it, because
`importDeck` returns `deck: null` whenever `illegal` is non-empty.
Buildable and unusable.

### The declaration travels in the deck's own text

`Half deck: yes`, written next to `Deck Name:`. That is the only place it
can live and survive everything a deck goes through: saved as text,
re-read as text, handed to the lobby as text, pasted into a forum post
and back again. A flag on the saved-deck record would be lost the first
time somebody copied the list out.

`findHalfDeck` in `deckimport.ts` is the ONE reader. `importDeck` uses
it, `halfDeckSeats` uses it, and `parseDraft` calls it on the single line
rather than carrying a second regex that agrees with it today.

### It is a DECLARATION, not a deduction

A deck that is short because it is a starter and a deck that is short
because it is unfinished **look identical from the counts**. Guessing
would silently excuse the second, which is exactly the failure the
minimums exist to prevent. So the builder asks — a checkbox, which is
also the label the owner asked for — and a New Blood precon opens with it
already ticked, because for a precon the answer is known
(`supportedPrecons().halfDeck` has always computed it).

### Exempt from the two minimums and from nothing else

The library **maximum**, the crypt **group rule** and **every playability
check** still apply. That is not a new rule: it is the exemption
`decks.ts` already states for a half-deck seat, restated in a second
dialect, and `tests/ui/deckbuild.test.ts` pins all three.

### Where the label appears

| Place | Says |
|---|---|
| The editor | a ticked **Half deck** box, with what it exempts |
| The verdict badge | "Half deck — playable here" |
| Both meters | gold with "half deck" instead of red with "need 12+" |
| My decks / the lobby's deck panel | "6 crypt, 30 library **· half deck**" |

The meters matter more than they look: drawing **6/12 in red** on a deck
that is *meant* to be six would be the screen arguing with the rule it
had just applied.

### The tests that would catch a regression

Two of them are negative controls, and they are the point:

- The **same deck declared and undeclared**. Without the undeclared half,
  a builder that had quietly stopped applying the minimums at all would
  pass just as happily.
- **A table of undeclared half decks is refused.** Without it, a
  `halfDeckSeats` that returned every seat would pass the seating test.

And the seating test itself runs a built half deck through **`buildTable`**
— the thing the lobby really calls — rather than asserting the plumbing
in a comment.

---

## §11 — Discipline scope, sort direction, and the jumping page (0.11.11)

Three owner requests, 2026-09-22.

### Keep the search to what the crypt can play

A checkbox above the builder's search: **"Only cards my crypt can play"**.
It hides library cards that need a discipline no vampire in the draft
has, and it names the ones you have so the filter is never a mystery.

**What "in scope" means.** A library card's disciplines are a
REQUIREMENT and **any one of them satisfies it** (p. 10), so a card
listing three is in scope if the crypt has any of the three. A card
requiring **none** is always in scope — that is the case that makes this
a filter rather than a way of hiding every master in the game.

**The scope is read off the VAMPIRES, never off their clans.** A
Malkavian with Dominate is a real card; a clan's "usual" disciplines are
a guideline, not a fact about this crypt.

**An empty crypt switches it off.** A deck started from scratch has no
disciplines, and applying that literally would hide every discipline card
in the game the moment you began — a blank screen that reads as a broken
search (CLAUDE.md, "empty for the wrong reason"). `searchCards` handles
the emptied-crypt case itself, because the caller cannot see it coming.

**It is a setting on the SCREEN, not on the draft.** It is about how you
are looking for cards right now, so it is not written into the deck's
text and does not follow the deck to another machine. Off by default: a
filter nobody asked for that hides most of the game is worse than one
they have to find.

### …and it tells you when the deck already has one

`reviewDraft` reports `offDiscipline` — library cards in the deck that no
vampire in the crypt can play — **by name, with the discipline each one
wants**, and offers a button that turns the scope filter on.

It is a **caution, not an error**. Nothing in the rules stops you putting
a Dominate card in a Gangrel deck; it just means dead cards, which is the
most common way a real deck is quietly broken and precisely why it is
worth saying out loud.

It stays **structured** on the review rather than being pushed onto
`cautions` as a sentence, because the screen offers a button that acts on
it — and because the alternative is the screen fishing one sentence back
out of a list of strings by matching on its words, which is a vocabulary
kept in a regex.

### Ascending and descending

`sortDir` applies to the two sorts with numbers in them, **capacity** and
**cost**. It is deliberately **not** offered for "Oldest set" / "Newest
set", which already ARE the two directions of one sort — a second control
beside them would offer the same choice twice and let the two disagree.

**A card with no such number sorts LAST in both directions.** The old
code used `?? 99`, which did the right thing ascending *by accident* and
would have put all several hundred costless cards **first** on "highest
cost first". The name tie-break stays ascending whichever way the numbers
run, so equal-capacity cards do not flip order when you change direction.

### The page no longer jumps to the top

Owner-reported: adding a card threw the page back to the top.

**The cause is one layer out from the card being added.** `paint()`
rebuilds the screen with `innerHTML`, and **the scrolling element IS
`.shell`** — so every repaint threw the scroller away and built a fresh
one at `scrollTop` 0. Nothing showed it until the deck builder, because
every earlier screen fits on a page; there, every **+** repaints.

`paint()` now saves the scroll of each panel in `SCROLL_KEEPERS` before
the write and restores it after. `.dblist` is in that list too — the deck
list is its own scroller, so removing the fourth copy of a card 200 rows
down would otherwise fling you back to the crypt.

The test pins the **order** (`savedScroll` → `innerHTML` →
`restoreScroll`), not the presence: reading `scrollTop` *after* the
assignment reads the new empty element and restores 0, which is exactly
the bug. A second test holds the list and the stylesheet together, so a
panel made scrollable later and left out of it cannot quietly start
jumping again.

---

## §12 — Saving over a deck (0.11.12)

> *"It should allow you to save over a deck with the same name, it just
> needs to ask if you want to overwrite."* — owner, 2026-09-22

### What was actually wrong

Worse than the request implied. `saveDeck` refuses any name already in
use — correct for **adding** a deck, and wrong for **saving the one you
are editing** — and `saveDraft` only deleted the old entry when you had
*renamed*. So pressing **Save** on a deck you had opened under its own
name failed outright with "you already have a deck called…". Re-saving
your own deck did not work at all.

### The four cases

| Opened from | Name lands on | What happens |
|---|---|---|
| nothing | nothing | added |
| nothing | an existing deck | **asks**, then overwrites it |
| a saved deck | nothing (renamed) | renamed **in place** |
| a saved deck | itself | saved, **no question** |
| a saved deck | a *different* existing deck | **asks**, overwrites it, removes the original |

**Saving the deck you opened, under the name you opened it with, is not a
collision and does not earn a question.** It is the commonest press of
that button, and a builder that asked every time would be nagging.

### `replaceDeck`, not delete-then-save

Delete-then-save would have worked and would have lost two things nobody
asked to lose:

- **the deck's place in the list** — it would leap to the top every time
  you pressed Save, a list reordering itself for no visible reason;
- **its `created` date** — which is when you first made the deck, not
  when you last touched it.

It also skips `MAX_DECKS`. An overwrite adds nothing, so at 60 decks
`saveDeck` would have refused for a reason that has nothing to do with
what was being asked.

It falls back to **adding** when the target has gone — a second tab may
have deleted it between opening and saving, and pressing Save must never
silently lose the deck.

### Matched without case

`deckNameProblem` collides case-insensitively, so the lookup that decides
whether to ask must too. Otherwise "MALKAVIAN" would ask "overwrite
Malkavian?", be told yes, and then fail the duplicate check anyway.

### The first test in `tests/ui/` with a `localStorage`

The deck store is the one part of the UI that is not a pure function, and
the shell has no jsdom — which is why every other test here tests markup
and maths. A dozen lines of in-memory shim buys a test of the thing that
was actually reported: save, edit, save again, and find **one** deck
rather than two or an error. The shim throws on a quota, so "reports a
storage failure rather than pretending it saved" is testable too.

`saveDeck` keeping its refusal is asserted as well: **adding** a deck
from the My decks box is a different act from **saving** in the builder,
and it should still stop you making two decks alike.

---

## §13 — Clan and sect scope, and the Profile back button (0.11.13)

### The scope covers three things now, not one

The §11 checkbox is still **"Only cards my crypt can play"** — it just
finally means it. It now hides library cards that need a **discipline**,
a **clan** or a **sect** the crypt has not got. One toggle rather than
three, because it is one question.

`scopeMiss` returns **which** gate failed, so the warning on the deck can
say *"needs Tremere"* or *"needs a Sabbat vampire"* rather than guessing
it is a discipline and sending somebody after the wrong fix.

**Every gate is "any one of", and they are independent.** A card listing
three disciplines is satisfied by any one; a card that *also* names a
clan must satisfy that too.

### A CLAN ICON ON A MASTER IS NOT A REQUIREMENT

The trap, and it is a big one: **179 masters carry a clan field**.
CLAUDE.md already records that a clan icon is a requirement on a MINION
card (p. 10) and that masters are the exception — Achilles' Heel is
played on a vampire *another Methuselah* controls, and Acquired Ventrue
Assets counts Giovanni.

A clan filter that read `clans` would have hidden all 179 from every deck
whose crypt did not happen to match, and the result would have looked
entirely plausible. So the catalogue carries **`requiresClans`**,
computed once at build time and empty on every master, alongside `clans`
which is still what the card is *labelled* with. The search never has to
know about the exception.

### Sect is PARSED, because KRCG has no field for it

A library card's sect requirement is a printed sentence — *"Requires a
Sabbat vampire."* — so `requiresSects` is parsed in
`scripts/build-catalog.mts`, once, at build time. Re-reading 4,149 card
texts on every keystroke was the alternative.

**Two false positives were found by checking the output rather than
reasoning about it**, and the parse is narrow because of them:

- It demands **"Requires"**, with the *s*, at the **start of a
  sentence**. An earlier `Requires?` anywhere in the text matched An
  Anarch Manifesto's *"+1 stealth on actions that require an anarch"* —
  a description of what *other* cards need, read as a rule about this
  one.
- It cannot match **"non-Camarilla"**, because the article and the sect
  are adjacent in the pattern. A negation read as a requirement would
  hide exactly the cards a deck of that sect most wants. Bear-Baiting
  has both clauses and takes only the first.

**199 cards** state a sect requirement; the **161** that merely mention a
sect in their effect (*"Only usable if a Camarilla or Sabbat vampire is
bleeding"*) are correctly not among them. Eight take **either** of two
sects, and the parse keeps both. Spellings are normalised — the cards
print "Anarch" 54 times and "anarch" 26 times, and two spellings in the
set would make the filter miss half of them.

### One fixture had to change, and that is the finding

`legalDeck()` picked the first six playable library cards, and some of
them are clan- or discipline-gated. The moment the check existed, the
"nothing is off-scope" **positive control** failed — correctly. The
fixture now picks cards that require nothing, so it is genuinely a deck
whose crypt can play all of it, and the positive control means something
again.

### The Profile back button

Moved to the upper right of the card, out of the row with Save and
Delete profile. It is **navigation, not an action on the form** — it was
the only button in that row that changed nothing, sitting next to a red
Delete profile, which is a poor neighbour for the button you press to
leave.

`.dbhead` became **`.cardhead`** and is now shared with the Deck
Builder's header, rather than a second class doing the same job.
Since 2026-12-24 the Library and the Welcome screen use the fixed header
in `frame.css` instead (`docs/status/ui-refresh.md`, part 6).

---

## §14 — Reading a saved deck, and grid view for a deck (0.11.14)

> *"In My Decks, add the ability to look at the cards in your decks… grid
> and list toggle and an Edit button which takes you to the deck builder
> with the deck. Also add a grid & list toggle for the cards in the deck
> currently being constructed."* — owner, 2026-09-22

### One renderer, two screens

`deckCardsMarkup(rows, view, editable)` draws a deck's cards, and the
builder and the viewer differ only in those two parameters. The
crypt/library/section walk — biggest capacity first, then the
conventional type order — is the part that would drift if it were copied,
so it is written once. The test counts the definitions (**1**) and the
call sites (**2**).

`editable` is what removes the **−/+** controls from a deck being read,
in both views. `view` chooses rows or scans.

### The count sits ON the scan

In grid view a card's copies are drawn over the top-left of its picture
rather than beside it. Four copies should read as **one entry with a 4 on
it**, not as four pictures — the deck is sixty cards and the point of the
grid is to take it in at a glance. The cells are also smaller than the
search grid's, for the same reason.

### The viewer runs the builder's own review

It parses the saved deck with `parseDraft` and reviews it with
`reviewDraft`, so the legality panel, the half-deck label, the
"cannot be dealt here" list and the "no vampire can play this" warning
all appear on the viewer for free — and **cannot say anything different
from what the editor would say about the same deck**.

A saved PRECON has no deck text of its own, so `preconDraft` was pulled
out of `openPreconDraft` and both expand one the same way. Two expansions
would be two chances to tally copies differently. The `"(copy)"` suffix
stayed behind in `openPreconDraft`: a precon opened to be **edited** is a
new deck, but one opened to be **read** is still the printed deck and
should be called by its name.

**Edit** goes through `openSavedDraft`, the same path the Build tab's
"open one of your decks" takes — so a deck opened from the viewer is
bound to its saved name and Save overwrites it (§12) rather than leaving
a duplicate.

### Two hazards worth naming

**`.dbcard` must be bound EXACTLY ONCE.** It exists in the builder's deck
list and in the viewer's. Bound in both places the toggle fires twice —
opening the card and immediately closing it — which on screen looks
precisely like a button that does nothing. It moved out of
`wireDeckBuild`'s build-tab guard into `wire()`, and a test counts the
bindings.

**The deck view is a separate setting from the search view.** Wanting
pictures while browsing 4,149 cards and rows while checking your own
sixty is an ordinary pair of preferences, and one field for both would
force them to agree. The test asserts each toggle writes its own field —
the failure to catch is one handler writing the other's state.

Leaving the My decks tab closes the open deck, so coming back lands on
the list rather than on a deck you have since stopped thinking about.

### Rename and Delete in the viewer (0.11.15)

Both buttons are the **same two handlers** the My decks rows use — same
classes, same `data-deck` — rather than a second pair that would have to
be kept in step. A test counts the bindings: one each.

**The viewer is keyed by NAME, so both handlers had to learn to follow
what they had just done.** Without it:

- deleting the deck you are looking at leaves the screen saying *"that
  deck is no longer there"* about something you deleted on purpose;
- renaming it reads as gone, because the viewer is still asking for the
  old name.

The rename follows **only on success**. A refused rename (the name is
taken, or empty) leaves the old name in place, and the viewer has to stay
on it — following unconditionally would point the screen at a deck that
was never created.

`.cardhead h1` also took `flex: 1`, so a header with five controls groups
them on the right instead of spreading them across the row. The Deck
Builder and Profile headers get the same treatment, which is what they
already wanted.

---

## §15 — Save always asks; the two columns scroll apart (0.11.16)

### Every save that replaces a saved deck asks first

**Reverses a §12 decision, on the owner's word (2026-09-22).** §12
exempted "saving the deck you opened, under the name you opened it with"
from the question, as not a collision. It isn't one — but it IS an
overwrite, and the saved copy is the only other copy there is.

The question is now driven by *is anything saved being replaced*:
`replaced = clash?.name ?? draft.savedAs`. That covers a clash with
another deck, a re-save of the opened deck, and a rename-in-place of the
opened deck (which replaces it under a new name). It names the deck that
will be lost, in one of two wordings: *"Overwrite your saved deck X with
these changes?"* for your own, *"You already have a deck called X.
Overwrite it?"* for another. A brand-new deck landing on no name asks
nothing — the negative control, because a confirm there would be nagging.

### The deck and the search scroll independently

The deck column used to be `position: sticky` over one page-length
scroll, which worked only while the deck was shorter than the window —
and grid view never is, so scrolling to the bottom of the deck carried
the search results away with it.

`.dbdeck` and `.dbsearch` are now each their own scroller, and inside the
editor `.dblist` is explicitly **not** a scroller — otherwise grid view
would get a scrollbar inside a scrollbar. Both columns joined `SCROLL_KEEPERS`: every
paint rebuilds them, and a column left out would jump to the top on every
**+**, which is the §11 bug again one level down.

The scroll-keeper test had to learn to find a rule that *starts* with the
selector: `.dbeditor .dblist {` contains `.dblist {`, and `indexOf` found
the override before the rule it overrides.

---

## §16 — Save before closing; no status sentences; hover preview (0.11.17)

### Closing a deck with unsaved changes asks

**Reverses §9's "no confirm on close"** (owner request, 2026-09-22). Close
on a deck with unsaved changes opens an in-page dialog with the two
buttons asked for: **Save** and **Close**. Close is the second press of
Close and closes for real. Save saves and *then* closes — but only if the
save went through: a refused save (no name) or a cancelled overwrite
leaves the deck open with the reason on screen, since closing anyway
would lose the work the dialog exists to protect. `saveDraft` now returns
whether it saved, for exactly that. Clicking outside the dialog backs out
and keeps editing.

It is an in-page dialog rather than `confirm`, because `confirm` offers
OK and Cancel, and mapping those onto Save and Close would be read wrong.

**"Unsaved" is measured, not tracked.** `draftBaseline` holds the deck as
TEXT as it was last opened or saved, and dirty means the current text
differs. A flag set by each edit would have to be remembered at every
place a draft changes — four +/− controls, the name box, the half-deck
box, "remove unplayable" — and the one that forgot would be a close that
silently loses work. The baseline is set in exactly four places (scratch,
precon, saved deck, successful save), counted by a test. Adding a card and
removing it again is correctly clean.

### The status sentences are gone

"This card does everything it prints, at a table, today." and "A real
card, not yet added to this platform." were on every card twice — as the
badge's tooltip and as a line under the detail panel. Both are removed,
along with the never-seen third sentence for the empty "partly
implemented" state. The badge is its label.

### The hover preview, on every tab

The same preview the table has — same `#zoom` markup and stylesheet, same
fading name, same placement arithmetic — on search results (Card search
tab and the builder's right column) and on a deck's own cards (the
builder's left column and the My decks viewer), in grid and list view.

It is not simply the table's code shared, for one reason: **the table
reads a card's text from the REGISTRY, and most cards here are not in
it.** So a cell carries `data-zoomid` (a catalogue id) and the preview
reads scan and text from the catalogue, through an index built once when
the catalogue lands rather than per hover.

**Two traps, both tested.** The listeners sit on the ROOT, which survives
every paint, and the shell's `wire()` runs on every paint — so they are
bound ONCE, in the constructor, or they would stack a copy per repaint.
And the table renders into the same root with its own `#zoom` once a game
starts, so every handler stands down unless the screen is the Deck
Builder. The browser's native tooltip was removed from card cells too, as
the table did, because it lingers over the card under the preview.

## §17 — A title is a sect requirement (0.11.56)

**"Requires a baron" needs an Anarch**, because baron is an Anarch title
(pp. 39–40). The engine has read titles this way since 0.11.54, through
`TITLE_SECT` in `src/engine/state.ts`. The catalogue's parse (§13) named
sects only, so **63 cards** that print a title list had no sect at all:
the sect scope never hid them, and a deck with no vampire of the right
sect was never warned about them.

`scripts/build-catalog.mts` now reads the title list with the same
anchoring as the sect parse: sentence-initial "Requires", an article,
optional "ready" and "non-sterile", then titles separated by commas and
"or". The sect comes from `TITLE_SECT` itself, so the engine and the
catalogue use one table. Measured against the previous catalogue, the 63
cards went from no sect to one, and no other field of any card changed.

**Three phrasings needed care, and each is tested:** "Inner Circle
member" is two words plus a noun; "non-sterile" sits between the article
and the title; and Auto-da-fé's list ends in "Inquisitor", which isn't a
title, so the list stops there. A title MENTIONED outside a Requires
sentence (Fear of Mekhet goes on a justicar) is still not a requirement.

**Limit:** the TITLE itself isn't checked. A Camarilla crypt with no
prince still sees a "Requires a prince" card, because the crypt side of
the catalogue carries no titles to compare against.

The negation test in `tests/ui/cardsearch.test.ts` had assumed a
demanded sect is NAMED in the Requires sentence. It now accepts the
sect's titles too, because Closed Session requires a prince and also
prints "non-Camarilla".

---

## §18 — Deck tiles, the Build tab's new order, Paste a deck (0.11.81)

> *"Change the way custom decks are displayed on the 'My Decks' tab and
> the 'Build a deck' tab to a grid rather than a dropdown list. Show an
> image of the first Vampire in the crypt as a thumbnail…"* — owner,
> 2026-11-28, with five more items in the same request.

### The owner's answers (2026-11-28)

| Question | Answer |
|---|---|
| Which vampire is "the first in the crypt"? | The one the deck view lists first: biggest capacity, then A to Z |
| What goes under the picture? | Name, crypt and library counts (and "half deck"), the crypt's clans (most copies first, up to three), and a red line when the deck can't be dealt here |
| Does the grid/list toggle remember? | Yes, **per tab**: My decks and Build a deck each keep their own |
| How does a click work in the advanced-search lists? | Each click toggles that one item; the others stay |
| Which saves get "Save successful"? | §19 |

### The screen is as wide as the window

`.shell .card.deckbuilder` was `min(1180px, 96vw)`. It is `width: 100%`
now, so it fills the window less the shell's 20px margin each side.

### Saved decks are tiles, with a toggle back to rows

`savedDecksMarkup(tab)` draws both tabs' lists, so they cannot come to
look different. The tab decides two things only: what a click OPENS
(`deckopen`, the viewer, on My decks; `dbopensaved`, the editor, on
Build a deck) and whether Rename and Delete are there (My decks only:
Build a deck is for starting work, not for managing the library).

**The picture is the catalogue's scan, through `scanUrl`**, the same
source the card search draws from, so a chosen card folder serves the
tiles too. The catalogue arrives a moment after the screen, so until it
lands a tile is its name and its summary; the repaint when it lands
draws the rest.

**"First" is `byCryptOrder`, one comparator for every crypt listing:**
the saved text (`draftToText`), the deck view (`deckCardsMarkup`) and the
tile (`deckTileFacts`). Before this the first two each sorted inline; a
third copy is how the picture would have come to name a vampire the deck
view does not put first.

The counts are the CATALOGUE's (`savedDraft` → `parseDraft`), as the
viewer and the editor count. The red line is `deckSummary`'s, the same
check the rows show.

The choice is stored under `vtes-deck-tiles` (`decktiles.ts`) as
`{ decks, build }`, so the backup file carries it. Grid unless chosen
otherwise. One pair of buttons (`#dl-grid`, `#dl-list`) writes the
field of the tab that is showing; the test pins that one tab's toggle
cannot write the other's.

### Starting a deck

§24 replaced this section's layout. One click still opens a deck: a saved
one as itself, and a ready-made one as a copy.

**The Build tab and the lobby's Choose a deck window share their tiles**
(`tile` in `src/ui/lobbyview.ts`), but not their buttons: `.dbprecon`
here and `.dtile[data-pick]` there, so a ready-made deck clicked in the
builder never seats a deck.

### Paste a deck replaces My decks' paste box

The **Add a deck** box on My decks is gone. A pasted list now goes INTO
THE BUILDER: **Load** reads it with `parseDraft` against the catalogue
and opens it as a new deck (`savedAs: null`). From there it is changed
and saved like any other. The lobby's own paste box stays: the owner
asked about My decks only.

**Read against the catalogue, not the registry.** `importDeck` would
refuse a list holding a card this platform cannot deal. The builder keeps
it and marks it (§9), and lists the lines it could not read.

**It opens UNSAVED.** Not `markDraftClean`: the baseline is set to null,
so Close asks to save. A pasted list exists nowhere but on that screen.
The baseline count in the test stays at four for that reason.

**What the paste needed from `parseDraft`.** It was written to reread
the builder's own clean lines. A list pasted from a site is not that:

- **Stat columns after the name** (VDB, the TWDA, ARDB:
  `2x Ariane  5  CEL POT PRE  prince  Brujah:5`). It now tries the whole
  text, then the LONGEST PREFIX of its words, which is the importer's
  rule (`resolveLine`).
- **The group column** (`Brujah:5`, or `(G5)`) picks the printing, using
  the new `byPrinted` index from `indexCatalog`.
- **A bare name means the base card** unless the line says "adv", the
  importer's `wantsAdvanced` rule. The catalogue lists the advanced
  printing FIRST, so a bare "Alan Sovereign" used to read as the advanced
  card. That was a latent bug in reopening a hand-typed list, not only
  in pasting.
- **The name line** is read through the importer's own `findDeckName`
  (now exported), so `Name:` works as well as `Deck Name:`, and the two
  readers cannot disagree.

**Limit:** an accent typed without its accent ("Kuyen" for "Kuyén")
still does not match. The importer folds accents and `parseDraft` does
not. The line is listed as unreadable, never dropped.

### A click toggles one item in the advanced-search lists

The seven multi-select lists (Type, Clan, Discipline, Sect, Title, Set,
Group) needed Ctrl to choose more than one, and a plain click replaced
the whole choice. Now a `mousedown` on an option is stopped, and that one
option is flipped and a `change` is sent. The keyboard keeps the list's
own behaviour.

**Each click repaints, so the lists joined `SCROLL_KEEPERS`.** Without
that, a list scrolled down to choose a fourth clan jumped back to its
first item after every click.

---

## §19 — "Save successful" (0.11.81)

> *"When you hit a save, no matter where… there should be some feedback,
> like a popup that says 'Save Successful' with an OK button to dismiss
> it. It should also pop up after an overwrite."* — owner, 2026-11-28

### Which saves (the owner's choice: the ones you click, and downloads)

| Shows it | Does not |
|---|---|
| Deck Save, overwrite included, and Save in the close dialog | The Last game slot, rewritten every turn |
| The lobby's **Save to my decks** | The timed backup autosave |
| The table's **Save** (a named game) | Settings that save as you change them (switches, shortcuts, table settings) |
| **Keep this game** | Choosing the autosave file (it writes once, as setup) |
| Settings → Profile save, and Bot names save | Rename and Delete (they change a save; they are not one) |
| Backup → **Save now**, once the file is written | |
| Backup → **Download a backup**, and the table's **Download** | |

A popup on the automatic saves would interrupt play, which is why they
were asked about rather than assumed.

### One box, every screen

`showSaved(detail)` in `notice.ts` puts the box on `document.body`,
OUTSIDE the root each screen repaints. A save is nearly always followed
by a repaint, so a box inside the root would be thrown away by the save
that raised it. That is also why it works on the table, which repaints
on every bot move. Checked on screen: the box stays up through the bots'
turns.

The title always reads **Save successful**. The line under it says what
was saved and where, for example `"Paste test" is saved in My decks, over
the old copy.` A download says the file is in the browser's downloads:
the page cannot see the file land, only that it was handed over.

**It holds the keyboard while it is up.** Enter, Escape or Space closes
it, and no key reaches the screen underneath. The table's shortcuts
listen on `document`, and an Enter meant for OK must not also act on the
table. The listener is a capture-phase one on `window`, so it runs first.

**Save now has to know the file was written.** `autosaveNow` returns
whether it wrote. It can skip (busy, no permission, the browser was
cleared) or fail, and a "Save successful" box then would be a lie. The
timer calls the same function and ignores the answer.

## §20 — Theme suggestions in search, the vampire filter, a movable divider, discipline lines (0.11.83)

Owner request, 2026-11-28, five items. The owner's answers to the four
open questions are marked.

### §20.1 Theme suggestions in Advanced search

Both searches (Build a deck and Card search) get a **Theme suggestions**
box in Advanced search, listing all ten themes from the guide
(`deck-advice-design.md` §11). Picking one opens the same view as the
guide's **Card suggestions** button: the theme's cards, the first 20 that
pass the filters, the **Suggested order** sort, and the banner with **Show
all cards**.

- The theme is a field of the query (`CardQuery.theme`), so each tab keeps
  its own, **Clear filters** clears it, and the box always shows what the
  view is showing. The guide's **Card suggestions** button fills in the
  box.
- **It is only a search** (owner): picking a theme in the box never
  changes the deck's saved theme. Only the guide's buttons do that.
- On the Card search tab there is no deck, so Combo and Toolbox, whose
  suggestions come from the deck's cards, say to open a deck first, and
  Weenie offers every group.

### §20.2 The Build tab's filter boxes reflow

The Build tab's filter groups were a fixed 3 / 2 / 1-column grid. They now
flow and wrap like the Card search tab's, so dragging the divider (§20.4)
changes how many sit on a row.

### §20.3 Only vampires that can play my cards

A second checkbox beside **Only cards my crypt can play**, and both move
into the row with **Advanced search** and **Clear filters**. It is the
mirror of the first: it hides crypt cards and never library cards.

- A vampire is kept when it has **at least one** discipline, at either
  level, that a library card in the deck requires (owner: any one).
- A library with no discipline cards hides nothing, the same rule as an
  empty crypt for the first checkbox ("empty for the wrong reason").
- A search that finds nothing says how many cards the checkbox hid, with a
  **Show them** button, as the other two filters already do (0.11.80).

### §20.4 A movable divider

The line between the deck and the search can be dragged. The deck column
is kept between 340 px, which its five tabs need on one line (§24), and
the width that leaves the search 350 px. Double-click resets it. The width
is remembered under `vtes-deckbuilder-split`, so the backup file carries
it.

### §20.5 Discipline lines under CRYPT and LIBRARY

- **Under CRYPT:** each discipline the vampires have, as `Dominate (basic
  4, sup 6)`. The numbers are **copies** (owner): three copies of a
  vampire count three, because that is what you draw.
- **Under LIBRARY:** each discipline the library uses, with copies of
  cards that have a **basic** effect and copies that have a **superior**
  effect. A card with both counts in both. The levels are read from the
  card text: `[dom]` is the basic effect and `[DOM]` the superior one
  (rulebook p. 6: a vampire with the superior level may use either
  effect, one with basic only the plain one). A card with no tag counts
  as basic.
- **The comparison:** each library discipline is marked by what the crypt
  can do with it: no vampire has it; superior effects but no superior
  vampire; or covered. A fold-out table lists all four counts side by
  side.

### §20.6 The discipline-balance tips

All four the owner chose. Each says what to do about it, and each cites
VEKN's principle of balancing discipline cards against the vampires who
carry them (`deck-advice-design.md` §3.3); the superior tip also cites
p. 6.

| Tip | Fires when | What it says to do |
| --- | --- | --- |
| Thin discipline (exists) | 6+ library cards need a discipline, and the opening four crypt cards have none of its vampires 25%+ of the time | Add vampires with it, or cut cards that need it |
| Superior mismatch (new) | 6+ library cards have a superior effect in a discipline, and the opening four have no superior vampire for it 40%+ of the time | Add superior vampires, or favour cards whose basic effect is enough |
| Unused discipline (new) | Half or more of the crypt has a discipline no library card uses | Add cards that use it, or choose vampires whose disciplines the library needs |
| Lopsided split (new) | A discipline is 30%+ of the library's discipline cards but on under half that share of the crypt cards | Move cards toward the disciplines the crypt has most |

A discipline the thin tip already reports is not reported again as
lopsided.

**Measured on the 21 full precons** (the printed decks, which are
balanced by design): thin 0, superior 4 (all legacy Sabbat Path decks),
unused 4 (for example Toreador's Auspex, on 10 of 12 crypt cards with no
Auspex card), lopsided 0. The first lopsided version compared against
the discipline's share of all the crypt's discipline symbols. It fired on
9 of the 21, because a discipline every vampire has, such as the
Ventrue's Presence, looked starved. It now compares against the share
of crypt cards that have the discipline.

## §21 — A sideboard and a deck description (0.11.84)

**Built as planned.** The owner took all five recommendations in §21.6
on 2026-11-28 ("Yes, build it"). The tests are in
`tests/ui/sideboard.test.ts`.

Checked on screen: a pasted list with a sideboard and a description;
S and M; the notes surviving repaints, and the box staying collapsed
once collapsed; the saved text; the tile and the viewer; and Edit then
Close not asking to save an unchanged deck.

The owner asked for two things on 2026-11-28:

> "There needs to be a way to add cards to a sideboard while creating a
> deck. Maybe a small button that just says 'S' next to the cards in the
> deck list. And a small button that says 'M' next to cards in the
> sideboard to put them back in the main deck. The sideboard can be a
> list that works just like the main deck under the main deck list.
> There can be a MAIN DECK title and a SIDEBOARD title. Sideboard cards
> do not count towards the main deck total."
>
> "Also add a collapsable description box under the deck name for people
> to add notes or a description of the deck."

### §21.1 What the rules say

The V5 rulebook builds a deck from a crypt and a library (p. 14) and has
no sideboard. So the sideboard here is a deck-building note: a place to
keep the cards you are still deciding about. It never enters a game, and
nothing about it can change whether a deck is legal.

### §21.2 How both are stored: in the deck text

The half-deck line (§10) and the theme line (`deck-advice-design.md`
§11) set the rule: anything
a deck must keep travels in its TEXT, because the text is the only thing
that survives save, reopen, overwrite, backup, Download and a copy-paste
into a forum post. A sideboard and a description follow the same rule.

The proposed text:

```
Deck Name: Brujah rush
Theme: rush
Description: Rush early, bleed late.
Description:
Description: 2 Taste of Vitae is plenty.

Crypt (12 cards)
3x Ariane
…

Library (80 cards)
…

Sideboard (4 cards)
SB: 1x Gracis Nostinus
SB: 2x Deflection
SB: 1x Hidden Strength
```

**Why every sideboard line and every description line carries a prefix.**
`importDeck` reads every line that starts with a count as a card
(`deckimport.ts`: "A deck line starts with a count"). Without a prefix:

- A sideboard line written as `2x Deflection` would be dealt into the
  game by any reader that does not know about sideboards. The lobby
  deals saved decks through `importDeck(seat.deck.text)`
  (`newgame.ts`), so this is not hypothetical.
- A description line such as `2 Taste of Vitae is plenty` would be read
  as a card line, fail to resolve and make the deck unplayable.

With the prefixes, no sideboard or description line starts with a count,
so `importDeck` already skips them. On top of that, `importDeck` gets an
explicit rule and a test: **it stops dealing at a `Sideboard` header**, so
a list pasted into the lobby from another tool cannot deal its sideboard
either. One helper in `deckimport.ts` answers "is this a sideboard line",
and both `importDeck` and `parseDraft` call it (the "one question asked in
two places will drift" lesson).

A blank `Description:` line keeps a paragraph break, so a description
round-trips exactly.

What carries them, with no extra work:

| Path | Why it already works |
| --- | --- |
| Save, overwrite | The saved deck stores the text from `draftToText` |
| Reopen | `parseDraft` reads the text back |
| Backup | The saved decks are under a `vtes-` key |
| Download | It writes the text |
| Close's unsaved-changes check (§16) | It compares the text, so editing the sideboard or the description counts as a change |

### §21.3 Other deck-list formats

The formats Paste a deck already reads (§18: VDB, the TWDA, ARDB) have
no sideboard section, which fits a game whose rules have none. A web
search found no VTES tool that exports one. Tools for other card games
mark a sideboard in one of two ways, and the paste reader will recognise
both:

- A header line: `Sideboard`, `Sideboard:` or `Sideboard (4 cards)`.
  Every counted line after it, to the end of the list, is a sideboard
  card.
- A prefix on each line: `SB: 2 Deflection`.

Free text in a pasted list stays ignored, as it is today. Only
`Description:` lines become the description, because a reader cannot
tell a deck description from a title or an author note.

**Trade-off:** a deck downloaded from here and loaded into another VTES
tool shows its `SB:` lines as lines that tool cannot read. That tool
then drops or reports them, so the sideboard never reaches its main
deck.

### §21.4 The screen

In the builder's deck column:

- The **Description** box is on the **Details** tab (§24).
- A **MAIN DECK** title over the existing crypt and library lists. Every
  row gains an **S** button that moves one copy to the sideboard.
- A **SIDEBOARD** title under the main deck, laid out like it: crypt,
  then library by type, with the same − and + buttons, and an **M**
  button that moves one copy back. While it is empty, it says "Press S
  on a card to set it aside here."
- The counts in the bottom bar are main-deck only. The SIDEBOARD title shows
  its own count.
- Cards added from the search still go to the main deck.

In the My decks viewer (§14): the description in the panel on the right,
read only, and the sideboard under the main deck. The tile (§18) is
unchanged.

### §21.5 What ignores the sideboard

The draft gains `sideboard` (a second bag of counts, like `counts`) and
`description`. Every existing reader reads `counts`, so each one ignores
the sideboard by default, and tests pin it:

- The main-deck totals and the p. 14 minimums and maximum.
- The crypt group rule and the duplicated-unique caution.
- The "can't be dealt here" line, on the builder and on the tile.
- The deck advisor, its odds and its tips.
- Card suggestions' "leave out cards already in the deck": a card in the
  sideboard can still be suggested, because it is not in the deck.

A sideboard card still shows its Playable / Not in the player badge, so
you know before moving it back.

### §21.6 Questions for the owner

Each had a recommendation, and the owner took all five.

1. **Storage.** Write the sideboard as `SB:` lines under a `Sideboard`
   header and the description as `Description:` lines (§21.2), and let
   Paste a deck read a `Sideboard` header or `SB:` prefix from other
   tools (§21.3)? *Recommended: yes.*
2. **Crypt cards in the sideboard.** Can a vampire go there as well as a
   library card? *Recommended: yes.* A vampire you are unsure about is
   one of the most common things to set aside.
3. **What ignores the sideboard.** Do the counts, the minimum checks, the
   advisor and the "can't be dealt here" line all ignore it (§21.5)?
   *Recommended: yes.* The rules have no sideboard, so nothing about the
   game should read it.
4. **The description outside the builder, and the box's start state.**
   *Recommended:* show it in the My decks viewer but not on the tile.
   The box starts collapsed when the deck has no description, and open
   when it has one, so you see your notes when you open the deck.
5. **S and M: one copy or every copy?** *Recommended: one copy per
   click*, like − and +. Moving four copies takes four clicks; if a
   click moved them all, setting aside one copy of four would take a
   move and three moves back.

### §21.7 Tests planned

- `importDeck` deals no `SB:` line and nothing after a `Sideboard`
  header (positive: the main cards are dealt; negative: the sideboard
  card is not in the `DeckList`).
- `draftToText` → `parseDraft` keeps the sideboard and the description,
  including a description line that starts with a number and a blank
  line between paragraphs.
- A deck with 12 crypt cards and a vampire in the sideboard counts 12,
  and the advisor and the review see 12.
- S and M move one copy; moving the last copy removes the row.
- Paste a deck reads both sideboard shapes from §21.3.

## §22 — Discipline icons in front of discipline names (0.11.85)

**Owner request, 2026-11-28.** The owner asked about a hover preview of a
discipline's icon, then chose icons that are always shown, in front of
each discipline name, instead.

### §22.1 Where the icons come from

The icons are KRCG's, from the same site as the card scans and under the
same permission:

- `https://static.krcg.org/svg/disc/inf/<code>.svg` is the basic icon.
- `https://static.krcg.org/svg/disc/sup/<code>.svg` is the superior icon.

The codes are the catalogue's (`DISCIPLINE_NAMES`). All 39 were checked
against KRCG on 2026-11-28, and there are three gaps:

- Judgment (`jud`) and Vision (`viz`) have no icon. Their names are shown
  without one.
- Flight and the virtues have no superior icon, because none of them has a
  superior level (p. 6). Those get the basic icon.

KRCG sends `Access-Control-Allow-Origin: *`. The local card folder
(`localcards.ts`) doesn't serve icons, because it matches files by name
and both icons of a discipline have the same name.

### §22.2 How an icon is drawn

KRCG's SVGs are drawn in `currentColor`, which an `<img>` can't inherit.
An `<img>` would therefore draw every icon in black, which can't be seen
on the dark panels. An icon is a `.discicon` box painted in the text
colour, with the SVG as a CSS mask, so it always matches the words beside
it. Only a code that the catalogue knows gets an icon, so nothing from a
deck or a search box can reach the `style` attribute.

`src/ui/discicons.ts` is the one place that builds an icon.

### §22.3 Where icons appear

| Place | Icon |
| --- | --- |
| Card detail: a vampire's Disciplines | Basic or superior, as the card prints it |
| Card detail: a library card's Requires | Basic |
| Discipline lines under CRYPT and LIBRARY | Basic |
| The Compare with the crypt table | Basic |
| The "no vampire can play this" list | Basic |

Some places still show names without icons:

- **The Discipline filter.** It's a `<select>` list, and a browser can't
  draw an image inside a select option. Giving it icons means replacing
  the list with a custom control.
- **Tooltips**, such as the scope checkboxes' explanations. A tooltip
  holds text only.
- **The advisor's tips.** A tip is a sentence that `fillTemplate` fills
  in. Icons in the middle of a sentence would need the template to say
  which words are disciplines.
- **The game table.** Its minion tiles show codes such as `dom◆`, not
  names. That screen is a separate decision for the owner.

### §22.4 Tested

`tests/ui/discicons.test.ts`:

- The URL for each code, basic and superior.
- The two missing icons, and the basic icon used where there's no
  superior level.
- A code the catalogue doesn't know gets no icon.
- A vampire's superior disciplines get the superior icon.
- The detail panel leaves its discipline row unescaped and escapes every
  other row.

## §23 — Card states: the badge and the filter (0.12.60)

Owner request, 2026-12-07. Hand play made the old badge wrong: "Not in
the player" covered cards an Any card table deals. `src/ui/cardstate.ts`
now answers one question for the badge, the filter and the deck panel.

| State | Label | Color | Cards (0.12.60) |
|---|---|---|---|
| `built` | Fully built | Green | 1,335 |
| `hand` | Hand playable | Light orange | 1,462 |
| `absent` | Not in the player | Grey | 1,300 |
| `scope` | Out of scope | Dark grey | 52 |
| `partial` | Partly built | Blood | 0, and must stay 0 |

- **`hand` is read in the browser, not generated.** It is the verdict of
  `handCardDef` / `handVampireDef`, the readers the deck importer uses, so
  the badge can't call a card hand playable that the importer refuses.
  Each card is read once and cached.
- **`scope`** is an imbued card (types Imbued, Power, Conviction) or a
  refusal that says "out of scope" (sect changes).
- **`partial` has a badge and no filter option.** Nothing is in it
  (`no-partial-cards.test.ts`); an option that always finds nothing is a
  test that lies. The old "Partly implemented" option is gone.
- **Filter options:** Any, Fully built, Hand playable, Fully built or hand
  playable, Not in the player, Out of scope. The Build tab still starts on
  Fully built. **Search only what plays here** picks Fully built or hand
  playable when the deck already holds a hand playable card.
- **The 14 whole-but-inert library cards stay Fully built.** At an Any
  card table a hand-played vampire of their clan can play them.
- **Deck panel.** `reviewDraft` splits `handOnly` from `unplayable`.
  `dealable` still means every table; `anyCardTable` means legal and
  dealt only at an Any card table, with its own verdict and a note
  listing the hand cards. **Remove them** removes only `unplayable`.

---

## §24 — The Library in the shared frame (approved 2026-12-27)

`src/ui/libraryview.ts` draws the screens and their bottom bars, without
the DOM. `shell.ts` gathers the data and wires the buttons.

- **My decks:** tiles like the lobby's. The bar starts a deck three ways,
  on the Build tab. If a deck there has unsaved changes, it asks first and
  then goes on (`startFromMyDecks`). **Edit** in the viewer goes the same
  way. Backing out, or a save that's refused or canceled, forgets where
  you were going, or a later **Close** would open it.
- **Reading a deck:** the cards are on the left. The description, checks,
  and Disciplines are on the right, until a card is opened in their place.
- **Starting a deck:** saved decks and every ready-made set are in a list
  on the left. **Paste a deck** is a screen of its own. If a pasted list
  has lines that name no card, the deck opens on **Checks**.
- **Builder:** the counts, verdict, **Close**, and **Save** are in the bar.
  The deck column's tabs are **Cards**, **Checks**, **Tips**, **Guide**, and
  **Details**. The switches in the header remove **Tips** and **Guide**.
- **Card search:** the search box and the page numbers stay in view.

A saved deck opens under its name in the list, not the one in its text,
because **Rename** changes only the list.

**What a repaint keeps.** A scroller keeps its place only while it shows
the same thing (`shownIn`), so another deck, tab, or page starts at the
top. `savedFocus` puts back the focused box, its caret, and its size. A
new focusable control needs an `id` for that, or its focus is lost.
