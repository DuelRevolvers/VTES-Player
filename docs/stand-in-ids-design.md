# Stand-in card IDs on the wire

**Status:** designed December 4, 2026; **approved by the owner the same
day**, with both recommendations (§8). Built in 0.12.04.

This design fixes the first two hidden-information leaks in
`docs/meialua-comparison-design.md` §7: card IDs that give away face-down
cards (§7.1), and logs and random state that reach every peer unmasked
(§7.2). It takes the stand-in shape of §7.1, so approving it also answers
that doc's §5 question 5.

## 0. Summary

The host keeps the real state, with the real IDs, exactly as today. Just
before a state goes out on the network, one new step rewrites it for the
player who receives it:

- A card the player can see gets a **stable alias**: a random name that
  stays the same for the whole game and says nothing about the deck list.
- A face-down card gets a **positional alias** that is only its place in
  its pile, such as the fourth card of seat 2's hand. The alias changes
  whenever the card moves, so it can't follow the card anywhere.
- Each logged event is masked by a rule its event type declares. An event
  about a card the player couldn't see shows a **placeholder** in place of
  that card.
- The command log, the random state, and every seat's `knowledge` list
  aren't sent at all.

The engine, saved games, the bots, and the peer's code don't change. Only
the host's send and receive paths do.

## 1. The problem

`dealSeat` (`src/ui/decks.ts`) numbers cards in deck-list order before it
shuffles them, so a card ID such as `2-lib-37` is a position in the deck
list. `redactFor` (`src/engine/agent.ts`) hides names and keeps IDs, and
it copies the logs and `rngState` along with everything else. A peer with
the browser's developer tools can do the following:

- For a precon, whose list is public, read every other player's hand,
  library order, crypt order, and uncontrolled vampires.
- Read their own library order, which p. 14 forbids.
- Read hidden names in the event log. `CardBuried` carries the name of a
  card moved from a hand into a library.
- Predict the next shuffle from `rngState` and the engine code the page
  ships.
- Read `knowledge`, which lists, for every seat, the IDs of the cards
  that seat has been shown.

A trace on December 4, 2026 found one more leak, which shapes §3.7: an ID
leaks even when its card is **face up**. `toDeckList`
(`src/ui/deckimport.ts`) lists copies side by side, so seeing `2-lib-37`
and `2-lib-40` both played as Deflection says that slots 38 and 39 are
Deflection too. That is the private deck list, read off the table.

## 2. What a peer reads

A peer runs no engine code. It stores the `sync` message it receives and
renders it (`PeerTransport.receive`, `src/net/peer.ts`). The trace found
these readers of the fields this design touches:

| Field | Read on a peer by | For |
|---|---|---|
| Card IDs in zones | `render.ts`, `loop.ts` | Keys for hand order, the selected card, DOM attributes, and matching options to cards |
| Card IDs in options | `playsByCard`, `actionsByTableCard`, `resolveId` (`render.ts`) | Attaching an option to the card it acts on. Nothing parses option ID strings. |
| `eventLog` | `render.ts` (log panel), `narrate.ts`, `loop.ts` and `results.ts` (`GameEnded`) | Log lines, and the end of the game |
| `eventLog`, through `currentStealth` and `currentIntercept` (`derived.ts`) | `render.ts` | The stealth and intercept numbers on screen. These read `ActionAnnounced`, `StealthModified`, and `InterceptModified`, by action ID and minion ID. |
| `LogNotice.afterEvent` | The log panel | An index into `eventLog` |
| `commandLog`, `rngState`, `knowledge` | Nothing | Not applicable |

A peer never saves or loads (`history` is `null`), and it writes no game
log file. A save records the setup and the host's real command log
(`src/ui/history.ts`), which this design doesn't touch.

## 3. The design

### 3.1 Where it runs

The new step runs in `HostSession` (`src/net/host.ts`), in `syncOne` and
`syncSpectator`, after `stateFor` or `spectatorState` has called
`redactFor`. It is not part of `redactFor`, because the bots use
`redactFor`'s object directly:

- `SearchAgent` builds a real engine from it
  (`new VtesEngine(structuredClone(masked))`, `src/ai/search.ts`). That
  engine needs the real `rngState`, the logs, and option IDs that match
  the real decision's.
- `HeuristicAgent` matches option fields against card IDs in the view.

No AI code parses an ID back into a deck-list position. §8 question 1
asks the owner about the bots.

Local play doesn't change either. Hotseat and games against bots have one
screen and no wire, and the host's own screen shows the real state, which
the host's browser holds anyway (`meialua-comparison-design.md` §7.5).

### 3.2 Who decides what is hidden

A card is face down to a viewer exactly when `redactFor` printed it face
down for that viewer (`isFaceDown`, `src/engine/agent.ts`). The wire step
reads that answer and never asks the question again. `viewFor` is built
on `redactFor` for the same reason: one set of masking rules, so the two
can't disagree.

### 3.3 Three kinds of stand-in

The wire step replaces every card instance ID it sends with one of three
stand-ins:

- **Stable alias:** `k:` and 12 random hexadecimal digits, one per real ID
  per game, the same for every viewer.
- **Positional alias:** `p:<seat>:<zone>:<index>`, where `zone` is `hand`,
  `lib`, `crypt`, or `unc`. A card in a face-down store is
  `p:<holder's stable alias>:store:<index>`.
- **Placeholder:** `?`, the same for every card.

The spellings are proposals; the properties in this section are the
design.

Which stand-in a card ID gets depends on where it appears and on whether
the viewer can see the card now:

| Where the ID appears | The viewer can see the card | The card is face down to the viewer |
|---|---|---|
| A pile or region in the state: a hand, library, crypt, uncontrolled region, or store | Stable alias | Positional alias |
| Anywhere else in the state, such as `frames` and `drawWhenLeavesPlay` | Stable alias | Placeholder |
| An option sent to the viewer | Stable alias | Positional alias |

The event log follows its own rule (§3.4).

**Why a positional alias leaks nothing.** The order and length of a
face-down pile already reach the peer, with each name blank. An alias
that is only the index adds nothing to that. Because it's recomputed on
every send, it can't follow a card through a shuffle or a draw. It also
hides which card left a face-down hand: when seat 2 plays one card of
seven, the six left are renumbered `p:2:hand:0` to `p:2:hand:5`, whichever
slot the card came from. That models a player who mixes their hand.

**Why an option may carry a positional alias.** An option names only what
the engine offers that seat to act on. When that's a face-down card, such
as another seat's uncontrolled vampire or a card in your own library
during a search, the positional alias is the card's place on the table,
which is how the screen draws it. `actionsByTableCard` can still attach
the option to the face-down card. At a real table, you see your library's
order while you search it.

**Why anything else gets the placeholder.** Nothing on a peer needs a
hidden card's identity outside the pile it sits in. A placeholder in a
frame, a key of `drawWhenLeavesPlay`, or anything else can't link two
places together. The walk replaces object keys as well as values.

**How the walk finds IDs.** The wire step doesn't list the fields that
hold card IDs, because a list misses the field someone adds next. It
collects every card instance ID in the real state and its log, then walks
the masked state and replaces each string that equals one, and each
`:`-separated part of a string that equals one, such as the `card:<id>`
source of a `castVote` option. The test in §5.1 checks the result with a
substring search, so an ID inside a label or a notice is caught too.

### 3.4 The event log

Each event type declares how it is seen, in a
`Record<GameEvent["type"], Sight>` in the new `src/engine/wire.ts`. A new
event type is then a compile error until it declares, which is how
`referendumPolarity` makes every political action declare which way it
moves pool. Every type has to choose; there is no default.

The rule depends only on the event and the viewer, never on the current
state. A viewer whose rule says they saw the card gets its stable alias.
Every other viewer gets the placeholder in place of the card's ID, and in
place of its name when the name was hidden too. The rules are as follows:

- **Public:** every viewer saw it. Most types, including `CardPlayed`,
  `CardBurned`, `CardToAshHeap`, `ActionAnnounced`, `StealthModified`,
  `LibraryTopRevealed`, `AllyEnteredPlay`, and `GameEnded`.
- **Owner only:** only the seat the event names saw the card. This
  includes `CardDrawn`, `CardBuried`, `LibraryCardMoved`,
  `StoredCardDrawn`, `UncontrolledChosen`, and the events that name a
  face-down uncontrolled vampire, such as `CryptCardDrawn`,
  `MovedToUncontrolled`, and `UncontrolledBloodAdded`.
- **Named seats:** `CardsRevealed`, seen by the seats in its `to` field.
- **Face up or not:** `CardStored`, public when `faceUp` is true and owner
  only otherwise.
- **Public name, owner-only ID:** a card the table saw going somewhere
  face down. Every viewer gets the name; viewers other than the owner get
  the placeholder for the ID, which would otherwise follow the card. This
  includes `CardToLibraryBottom` (from an ash heap), `AshHeapCardToLibrary`,
  `CardSearchedToHand`, `CardReturnedToHand`, `CardTakenFromAshHeap`,
  `PermanentShuffledIntoLibrary`, and `CardLeftZone`.

This classification is a draft from the December 4 trace. The build
confirms each type against the code that emits it. In particular, it
checks whether each card that emits `CardSearchedToHand` shows the card
it found.

A draw is owner only even while the drawer plays with an open hand (Owl
Companion): the card enters the open hand, where the watcher can see it,
but the log line still reads "drew a card". Being cautious here costs
nothing a player can see.

Three properties follow from the rule:

- **Nothing is dropped.** A masked event takes the place of the real one,
  so the wire log is as long as the real log, and `LogNotice.afterEvent`
  still points at the right line.
- **The peer's numbers are the host's.** An acting minion is in play, so
  its events are public and carry the same stable alias as the state.
  `currentStealth` and `currentIntercept` give the same answers on the
  wire state as on `redactFor`'s.
- **The masked log is append-only, so it can be cached.** A masked event
  never changes after it's made, so the host masks each event once per
  viewer and keeps the result. When the real log gets shorter (an undo,
  restart, or load), the cache is cut to match.

### 3.5 What isn't sent

The wire step strips three fields:

- **`commandLog`:** no peer code reads it. It's sent empty. A command
  names the option each seat chose, so it would say what a seat discarded
  face down.
- **`rngState`:** no peer code reads it. It's removed.
- **`knowledge`:** read only by `redactFor`, which has already used it on
  the host. It's removed, because it lists what every seat has been shown.

### 3.6 Decisions and answers

The host sends a peer the DecisionPoint for that peer's own decision, run
through the same walk, so its option IDs carry the same stand-ins as the
state. It keeps a map from each aliased option ID to the real one, for
that peer and that decision's `seq`. When a `choose` arrives, the host
checks `seq` as it does today, then looks the option up in that map. An
option ID it doesn't find is refused with the same `ack` error as a stale
answer.

Aliasing can't make two options the same, because each real card ID gets
a different stand-in. A re-sent copy of the same decision gets the same
option IDs, because neither the state nor the stable aliases change while
a decision is open.

### 3.7 Stable aliases

Stable aliases are random, from `crypto.getRandomValues`, and never from
the game's seeded RNG: drawing from that would change every later shuffle
and break replays (architecture principle 2). The host keeps them in an
`AliasBook` (`src/net/aliases.ts`), alongside the per-viewer event caches
and the per-peer option maps.

The real ID would do as a stable alias if it didn't encode the deck list,
but it does (§1), so a random alias replaces it. One alias per card for
the whole table, rather than one per viewer, is enough: a random alias
tells nobody anything, and players who compare notes could share the
cards themselves.

An undo or a load on the host keeps the book, because a replay deals the
same real IDs. A reload of the host's page starts a new book. Peers then
see every card under a new alias, so their arranged hand order resets
once. The design accepts that.

## 4. What stays the same

- **The engine and `redactFor`:** unchanged.
- **Saved games:** they hold the real command log and never see a
  stand-in.
- **The bots:** they keep `redactFor`'s object (§3.1, §8 question 1).
- **The peer's code:** unchanged, except perhaps log wording. `narrate`'s
  default branch prints every field of an event it has no case for. After
  masking, those fields are stand-ins, which leak nothing but read badly,
  so the build gives the moved-card events their own lines.
- **Hotseat and games against bots:** unchanged (§3.1).

## 5. Tests

These tests go in `tests/net/wire.test.ts`. They drive fuzz-seeded
four-seat games through `HostSession` with fake channels, one per peer
and one spectator:

1. **No real ID on the wire.** For every message to every peer and
   spectator, collect every card ID in the real state and log, and assert
   that none appears anywhere in the message's JSON, as a whole string or
   inside another one. This is the twin of the names test in
   `docs/multiplayer-design.md` §2. It doesn't ask which field holds an
   ID, so it catches a field the walk would miss.
2. **The precon attack fails.** With a public precon seated, try to read
   another seat's hand from a peer's message the way §1 describes, and
   assert that the attempt finds nothing. Test 1 implies this one; it's
   written out because it is the attack this design exists for.
3. **Your own library order is unreadable.** The owner's library arrives
   as `p:<seat>:lib:0` and onward, in order, whatever the shuffle did.
4. **A played card's slot is unreadable.** From the same seeded position,
   play each card of a seven-card hand in turn. The watcher's view of that
   hand is identical every time.
5. **Your own cards keep their aliases.** Across syncs, a peer's hand
   cards and cards in play keep the same alias, because `handOrder` and
   `selectedCard` key on them.
6. **Every answer maps back.** In every decision sent, the aliased option
   IDs are unique, and each maps back to the real option. An unknown
   option ID is refused.
7. **The peer computes what the host computes.** During every action,
   `currentStealth` and `currentIntercept` give the same numbers on the
   wire state as on `redactFor`'s, and the wire log has the real log's
   length.
8. **Stripped fields stay stripped.** `commandLog` is empty, and
   `rngState` and `knowledge` are absent.

The `Record` in §3.4 is the ninth check, at compile time.

## 6. Files

The build changes or adds the following files:

- `src/engine/wire.ts` (new): the walk, the event `Record`, and the
  functions that apply them to a state and a DecisionPoint. Pure, with no
  randomness: it's handed the stable aliases.
- `src/net/aliases.ts` (new): `AliasBook`.
- `src/net/host.ts`: `syncOne`, `syncSpectator`, and the `choose` handler.
- `src/ui/narrate.ts`: log lines for the moved-card events.
- `tests/net/wire.test.ts` (new).
- `src/version.ts` and `package.json`: one 0.0.1 bump.

`src/ui/transport.ts` doesn't change. That matters in practice: the file
holds a deliberate NUL byte (`NO_SEAT`), and the file-editing tools refuse
to edit it.

While building, also check these two places the trace couldn't settle:

- **`LogNotice` text:** notices go to every peer. Check that none names a
  hidden card.
- **`withPickedCardName` and `cardNameAnywhere`** (`src/engine/engine.ts`):
  they put a card's name on an `answerChoice` option from any seat's hand,
  library, ash heap, or store. The trace found no case that names a card
  hidden from the chooser, but didn't rule one out. This is a name leak,
  not an ID leak; the names test is its guard.

## 7. What this doesn't fix

- **The host's rewind** (`meialua-comparison-design.md` §7.3) and **the
  windows that open only when someone can use them** (§7.4): separate
  fixes, with owner questions 6 and 7 in that doc's §5.
- **The host itself:** the host's browser holds the real state, so a
  table hosted by one of its players can't hide anything from that player
  (§7.5).
- **The bots' view** keeps the real IDs, logs, and random state (§8
  question 1).
- **Timing:** how fast a seat answers still says something about its hand.

## 8. Questions for the owner

1. **Should the bots keep `redactFor`'s object?** `CLAUDE.md` records the
   ruling of September 6, 2026 as a bot searching `redactFor(state, seat)`,
   "the same object a remote player receives". After this change, the two hold the same cards face up and
   face down, but the remote player's IDs are stand-ins and its logs are
   masked. No bot reads an ID as a deck-list position today. Giving the
   bots the wire object would mean `SearchAgent` rebuilding a random state
   and logs before it can run its engine, which is a larger change.
   **Recommendation:** keep the bots on `redactFor`, and reword the
   ruling to "the same cards face up and face down".
2. **Should the log hide which draw a played card came from?** With §3.4's
   rule, a watcher sees "seat 2 drew a card" and, later, the card played,
   and can't match the two. Positional aliases hide which slot a card left
   from. Together, they model a player who mixes their hand. The other
   choice shows the stable alias in the draw event to everyone, which
   lets a watcher match them. **Recommendation:** hide it, as designed.
3. **Is the design approved** for building as written, once questions 1
   and 2 are answered?

**Owner's answers (December 4, 2026):** "Yes, approve both." The bots keep
`redactFor`'s object, and the ruling now reads "the same cards face up and
face down" (question 1). The log hides which draw a played card came from
(question 2). The design is approved as written (question 3).

## 9. What the build found (0.12.04)

The build follows §3 to §6. These points go beyond the design or settle
what it left open:

1. **A card moving somewhere face down takes a new stable alias.** §3.7
   gave each card one alias for the whole game. That lets a watcher match a
   card returned to a hand with the copy played later, which no player at
   a real table could tell apart. Each hidden event now declares `rekey`,
   and the book gives the card a new alias at that event, in log order.
   Every viewer's copy of an event is masked at the same moment, so it
   always shows the alias the card had when the event happened.
   `CardsRevealed` doesn't move a card, so it keeps the alias: the victim's
   own hand order doesn't reset.
2. **IDs are found by a regular expression over every real ID**, not by
   splitting strings at `:`. A pre-play pick carries the whole option as
   JSON in a frame param, where an ID sits inside quotes. The expression
   doesn't match inside a longer ID, so `Bob-lib-3` doesn't fire inside
   `Bob-lib-37`.
3. **`CardSearchedToHand` gained an optional `hidden` field.** Dominica and
   Sakhar print "reveal it"; Inconnu Tutelage doesn't, and its emitter now
   sets `hidden: true`. The wire hides the name only then. This is the only
   engine change, and it's data the engine never reads.
4. **Classification changes from the §3.4 draft:** `CardLeftZone` and
   `CardRemovedFromGame` are public, because every emitter takes the card
   from the ash heap or a pile straight into play, or names it on its way
   out of the game. `UncontrolledChosen` names no seat, so nobody sees its
   vampire in the log; the card in play already tells its owner which.
   `StoredCardToLibrary` hides the name, because Maabara's store has no
   face-up flag.
5. **An answer that maps to nothing is refused** with the engine's wording,
   `illegal option`, after the `seq` and seat checks. A real option ID is
   refused too: otherwise the engine's answer to a guessed ID would say
   whether the guess was right.
6. **`LogNotice` text names seats only.** The two writers are a seat
   changing hands and the pass clock. Neither names a card.
7. **`withPickedCardName` wasn't re-traced handler by handler.** It reads
   every zone, so it would name a card hidden from the chooser if a handler
   ever offered one. The names test in `tests/net/multiplayer.test.ts`
   still guards it.
8. **Three net tests compared `commandLog` lengths** to check that a peer
   was in step. They now compare `eventLog` lengths, which §3.4 keeps
   equal.
9. **Known limit:** the book learns IDs from the state at each sync and
   from the hidden events. A card removed from the game before the session
   began, and named only in a public event, would not be known. Sessions
   start from a fresh deal today, so this can't happen yet.

Test 3 and test 4 pass even with the ID rewrite switched off, because pile
places are assigned separately from it. Tests 1, 2, and 6 fail with it off,
which was checked during the build.

## 10. Traits on face-down cards (December 23, 2026)

**Status:** approved by the owner on December 23, 2026.

**The problem.** `redactFor` made a face-down vampire by copying the whole
card and then blanking a list of fields. A field missing from the list went
to every peer. `titleCity`, `path`, `nonUnique`, and `sterile` were missing.
On 0.13.89, a test guest received "Nairobi" for a rival's face-down Alice
Chen. Of the 414 vampires in the registry, 107 carried one of these traits,
and 51 of them could be named from it alone. It affected rivals' uncontrolled
regions and every crypt, including the viewer's own.

Two other groups of fields leaked the same way:

- A vampire moved back to the uncontrolled region kept its state from play,
  such as its strength and counters.
- An ally returned from the ash heap to a hand or library kept
  `burnedFromPlay` and `burnedTurn`, so a peer could follow that card, even
  through a shuffle.

**The fix.** A face-down card is built from what's public, not copied and
blanked. A vampire keeps only its ID, kind, controller, and owner, and a
library card keeps only its ID. Everything else has the same value on every
face-down card, so a field added later is hidden unless somebody sends it on
purpose. The counters on an uncontrolled vampire stay public, because they're
stored beside the card.

**What stays the same.** Players still see their own uncontrolled region and
hand, and any card they've been shown. The rules, saved games, and the host's
real state don't change. Neither the screen nor the bots' own code read the
leaked fields.

**Tests.** `tests/ai/information-boundary.test.ts` marks every hidden card
with extra traits, one of them invented, and requires the same redacted state as
without the marks. `tests/net/wire.test.ts` looks for a marked trait in what a guest and a
spectator are sent.
