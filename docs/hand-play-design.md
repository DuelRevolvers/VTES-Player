# Playing unbuilt cards by hand

**Status: FINISHED.** §9 steps 1–7 are BUILT, 0.12.31–0.12.68, and §11
(half-built precons at an Any card table) in 0.12.86. Every owner
question in §9 and §10 is answered. The one stop is the four kholo
titles, refused until the engine has a rule for a card that moves
itself (§9.8, 0.12.67); they would join as a card wave, not as hand
play. Written December 4, 2026; the owner answered all five §10
questions that day. **§13, tools for the closest half-built precons, is
approved: Tool 2 is built (0.13.43), and Tool 1 is next.**

The card waves stay the way every card joins the pool. This doc adds a
second kind of table where you can also play a card that isn't built
yet: the engine checks everything it can, and you apply the card's
effect yourself with a few hand tools. The idea comes from Meia Lua's
manual table (`meialua-comparison-design.md` §1 and §2.1). Only the
pattern is borrowed. Meia Lua has no licence, so none of its code is.

---

## 0. The rule this touches

**No partial cards** (owner, 2026-09-08) says a card is in the pool only
when it does everything it prints. This design keeps that rule where it
applies today:

- A card joins the registry only when it's whole.
  `tests/cards/no-partial-cards.test.ts` and `widenedCrypt` still
  enforce it, unchanged.
- **Whole cards only** tables, the default, play exactly as they do
  today, unless the host turns on hand play for built cards
  (`hand-play-built-cards-design.md`).

But **Any card** tables (§3) deal cards that aren't whole. The rule's
own words, "all cards added to this platform working at 100%", can be
read to forbid that. **The owner ruled on December 4, 2026 that Any card
tables fit the rule, as the following paragraph draws the line** (§10,
question 1).

The line this design draws: a hand-played card is never called built,
never counted as implemented, and never shown with the Playable badge.
It's a card the engine knows only the outside of.

## 1. What the engine still enforces

A hand-played card isn't a free-for-all. The deck brings the card's
printed data from the catalogue (§5), and the engine uses it:

| Check | Source | Rule |
| --- | --- | --- |
| When you can play it | Card type | Action with an action, modifier during your minion's action, reaction in the reaction window, master in your master phase, political action as an action that calls a referendum |
| What it costs | Printed pool or blood cost | Paid on play, like any card |
| Who can play it | Discipline, clan and sect requirements | A clan icon on a minion card is a requirement (p. 10) |
| Locking | Action cards | The acting minion locks at announcement (p. 25) |
| Directed or not | Your choice at announcement, where the text allows both (§9.9) | The target decides (p. 25); directed names a seat, whose minions alone may block |
| Basic or superior | Your choice, where the card prints both | The vampire must have that level |

The engine then runs everything it already runs: blocks, combat, the
referendum and its votes, success or failure. Only the card's EFFECT is
done by hand, at the point the card says it happens.

A card whose text the engine can't place (§8) is refused with a reason,
not let through.

## 2. The hand window and its tools

When a hand-played card's effect is due, its player gets a **hand
window**. For an action, that's resolution after a successful action.
For a master or a reaction, it's when the card resolves. For a political
action, it's when the referendum passes. The window offers these tools
as ordinary options, so the legal-move generator, the transport and the
multiplayer host check them like any other move:

| Tool | Option id (proposed) | What it does |
| --- | --- | --- |
| Pool | `hand:pool:<seat>:+1` / `-1` | Moves one pool between a seat and the bank |
| Blood | `hand:blood:<minion>:+1` / `-1` | Moves one blood, kept within capacity |
| Counters | `hand:counter:<card>:+1` / `-1` | Adds or removes a plain counter |
| Lock | `hand:lock:<card>` / `hand:unlock:<card>` | Locks or unlocks a card |
| Move | `hand:move:<card>:<zone>` | Moves a card between zones: hand, library, ash heap, in play, torpor, uncontrolled |
| Draw | `hand:draw:<seat>` | Draws one card |
| Stealth | `hand:stealth:+1` / `-1` | Changes the current action's stealth |
| Intercept | `hand:intercept:<minion>:+1` / `-1` | Changes a blocker's intercept for the current action |
| Bleed | `hand:bleed:+1` / `-1` | Changes the current bleed's amount |
| Done | `hand:done:<card>` | Closes the window |

The stealth, intercept and bleed tools are offered only while an action
is live, and they feed the action's own totals, so the engine still
decides the block and the bleed. **The first draft of this table had no
such tools.** Without them, a hand-played "+1 stealth" modifier, the most
common kind, would have changed nothing the engine reads.

The window is a choice frame raised on top of whatever frame is live.
Each tool use raises it again, until **Done**. Because choice frames are
a stack and ask nobody else anything, the window adds no step to the
action, combat or referendum it sits on.

Rules for the window:

- **Only the card's player gets it.** Meia Lua lets anyone move anything.
  Here the tools exist only inside the window of a hand-played card, so
  they can't become a general cheat button.
- **Every tool is a command with its own event.** Saves, replays, undo
  and multiplayer keep working. A reducer reads each event, so the fuzz
  test's pool and blood conservation still adds up.
- **The game log names every use:** "Seat 1 played a card by hand: −1
  pool from Seat 2, +1 blood to a vampire". That's how the table checks
  the effect, as Meia Lua's players do.
- **The rule "Never auto-skip a player" still holds.** The window waits
  for **Done**.
- **A note** pins a short reminder to a card ("+1 bleed this turn") for
  effects that last. The option list has no free text today, so a note
  needs either a text parameter on one option or to travel through chat.
  That's settled at build time, not here.

A hand-played card that stays in play, such as an event or a piece of
equipment, offers `hand:use:<card>` while its player has the priority.
That reopens the window, for effects like "at the start of your turn".
**`hand:use` needs its own latch:** at most once per card each time a
window opens. The unlock and master windows are asked until they're
empty, and an option that consumes nothing is offered again forever
(`table-ux-2026-09-20.md` §2, the Shilmulo Tarot bug).

### The hand play menu

Added at the owner's request, 2026-12-23: a window can offer over a
hundred tools, and a flat list was hard to use. `src/ui/handmenu.ts` draws
the window's options as a menu.

- Tools are grouped into categories by their `tool` param, never by their
  labels. The grouping is a `Record` over the engine's tool type, so a new
  tool without a category is a type error.
- An option the menu can't place goes to **Other** or keeps its engine
  label, so it never hides a legal move.
- A row is one target. Moves are tabbed by the pile they come from, and a
  search covers every button.
- The header shows the card's text and **Done with this card**, which is
  always visible.
- While the menu has a search box, the option keys (1 to 9 and Space) do
  nothing. The buttons change with the search, so a key could press Done
  or a tool by accident.
- The open category and search are view state on this client only. They
  stay from one tool to the next for the same card. The engine's options,
  ids, and labels don't change.

## 3. Two kinds of table

Meia Lua lets a table turn its automatic rules on or off. Here the
switch is the cards a table allows:

- **Whole cards only:** today's game. The default.
- **Any card:** unbuilt cards in a deck are dealt and played by hand,
  and so are vampires from clans that aren't open yet (§7).

The setting is a field on `GameSetup` (proposed: `handPlay?: true`).
It's in the setup rather than in preferences, because it changes the
rules, and a replay must know it. `SavedGame` already holds the setup,
so a save records it for free.

The "Play cards by hand" switch for built cards changes the rules too,
but it can change during a game, so it's a logged command instead
(`hand-play-built-cards-design.md` §7).

The lobby shows the setting on every table, and the table shows it in
its header, so nobody joins an Any card game by surprise.

## 4. Bots

The Saci's bug list (`meialua-comparison-design.md` §2.1) is a list of
bot moves with cards the engine didn't enforce. So:

- **A bot never holds a hand-played card.** A bot seat gets a deck of
  built cards only, as today. The lobby refuses a deck with unbuilt cards
  for a bot seat, and says why. That includes a crypt with a vampire from
  a clan that isn't open.
- **A bot is never offered a hand tool**, because only the card's player
  gets the window.
- **A bot never plays a built card by hand:** `botOptions` drops those
  plays too (`hand-play-built-cards-design.md` §9).
- **A bot can be the TARGET** of a hand-played card. The player applies
  the effect, and the bot plays on from the state that results.
- **The AI must survive seeing one.** A hand-played card has no handler,
  and AI code that looks a card up by name could throw. This is an audit
  item for the build (§9, step 3).

## 5. Where a hand-played card's data comes from

For a built card played by hand, the source is the generated file
`src/cards/hand-built.json` (`hand-play-built-cards-design.md` §3). For
an unbuilt card, it's the deck, as follows.

The engine must never import `catalog.json`. A crypt card already solves
this: `importDeck` builds a `CryptCardDef` for each crypt card, and the
def rides into the game with the deck.

A hand-played card does the same. On an Any card table, `importDeck`
keeps each unsupported library card instead of dropping it. It builds a
`HandCardDef` from the catalogue: name, types, cost, requirements, and
the printed text for the screen. The def rides with the deck. Today
those cards are reported and left out; on a Whole cards only table, they
still are.

The `CardInstance` gets one flag, proposed `byHand?: true`. One generic
handler, registered by card TYPE and never by card name, answers for
every flagged card. Cards register handlers into windows, and nothing is
special-cased into the loop (architecture principle 3).

## 6. Combat cards by hand

The owner added combat cards to the first build (§10, question 2). The
engine keeps running combat: range, strike order, damage, prevention and
press. A hand-played combat card feeds that machinery. It never replaces
it.

**When you can play one.** A hand-played combat card is offered at every
combat decision where its minion could play a built combat card. The
engine can't tell from the data which step a card belongs to, so its
player picks the moment and the table checks it, as with any hand-played
card. Cost, discipline level and "is this minion in the combat" are
checked as in §1.

**A strike played by hand.** At the strike step, a hand-played card can
be the minion's strike for the round. Its player makes two choices as it
is played:

- **Melee or ranged.** At long range, a melee strike resolves to nothing
  (p. 29), so a melee hand strike at long range gets no damage tool.
- **Normal or first strike.** The engine orders the strikes from this,
  as it does for built strikes (`first-strike-design.md`).

When strikes resolve, the engine opens the hand window for that strike
in place of computing its damage. The damage entered goes in as pending
damage from that strike, through `pushPendingDamage`, so the opponent's
prevention step follows as normal.

**Combat tools.** These are offered only inside a combat, next to the
§2 tools:

| Tool | Option id (proposed) | What it does |
| --- | --- | --- |
| Damage | `hand:damage:<minion>:+1` | One damage from the hand strike. Inside a hand strike's window only |
| Aggravated | `hand:agg:<minion>:+1` | One aggravated damage from the hand strike. Same limit |
| Prevent | `hand:prevent:<minion>:+1` | Prevents one pending damage. Offered only while damage is pending |
| Maneuver | `hand:maneuver:<minion>` | One maneuver, through the engine's maneuver credit |
| Press | `hand:press:<minion>` | One press, through the engine's press credit |
| Extra strike | `hand:strikes:<minion>:+1` | One additional strike this round (`dodge-additional-strikes-design.md`) |
| Strength | `hand:strength:<minion>:+1:round` / `:combat` | +1 strength, for this round or the rest of combat |
| End combat | `hand:endcombat` | Ends the combat through the engine's own end path |

Each credit tool hands the engine a thing it already models, so the
engine still decides whether the maneuver, press or extra strike can be
used. Which of these the engine models as a credit today is checked at
build time, before the tool is written.

A combat card that does something no tool covers, such as "range is
long", is refused with a reason (§8).

## 7. Unbuilt vampires

The owner chose to deal any vampire at Any card tables (§10,
question 3). That skips the one-clan-at-a-time gate in
`config/crypt-groups.json`, on Any card tables only:

- **Whole cards only tables keep the gate.** The registry,
  `widenedCrypt` and `no-partial-cards.test.ts` don't change.
- **A vampire from a clan that isn't open is marked by hand**, like a
  library card (§5), and is never called built.
- **A vampire from an open clan plays as today**, even at an Any card
  table.

**Where its data comes from.** `importDeck` already builds a
`CryptCardDef` for each crypt card. For a vampire from a clan that
isn't open, it builds the def from the catalogue instead: capacity,
disciplines and their levels, clan, sect, title and group, plus the
ability text for the screen. The engine reads those as it does for any
vampire, so a title still gives votes. Whether `CryptCardDef` carries
every one of those fields today is checked at build time.

**Using its ability.** Three cases cover the abilities in the crypt:

- **A one-time effect**, such as "once each turn, gain 1 pool". The
  vampire offers `hand:use:<vampire>` while its controller has the
  priority, with the same latch as §2.
- **An action**, such as "+1 stealth action: …". The vampire offers
  `act:hand:<vampire>`. It's announced like a hand-played action card:
  directed or not, the vampire locks, blocks run, and success opens the
  hand window.
- **A lasting effect**, such as "+1 bleed", "+1 strength" or "cannot
  block". The engine doesn't enforce it. The `hand:bleed` and
  `hand:strength` tools apply a bonus inside the current action or
  combat. A restriction holds only if the table remembers it.

**The weak spot.** An ability's own cost, such as "burn 1 blood: …", is
paid with the tools, not checked by the engine. The game log names every
tool use, so the table can see it. Lasting effects are the most common
kind of vampire ability, so a vampire played by hand will be enforced
less than a library card played by hand.

**Advanced vampires** are dealt, and since December 24, 2026, they can
merge with their base card. A `[MERGED]` line that can't be played
refuses only the merge. See `docs/hand-play-merge-design.md`.

## 8. Limits

- **Lasting effects aren't enforced.** One-shot effects work well by
  hand: burn blood, gain pool, draw. "+1 bleed this turn" or "cannot
  block" works only if people remember it, with a note's help.
- **A combat card the tools can't express is refused** (§6). The hand
  window is a choice frame, so it adds no combat step, and the three
  places a combat step must be listed (`settleCombat`, `combatDecision`
  and `applyCombatPass`) don't change.
- **Allies are out.** An ally is a minion, and the engine can't play one
  without its life, strength and bleed in rules form.
- **Out-of-turn masters are out.** The engine can't tell from the data
  which masters a player may play out of turn.
- **Conviction and Power cards stay out of scope**, as they are for built
  cards.
- **A vampire's lasting ability isn't enforced** (§7).

## 9. Build order

1. **The table setting and the deck path:** `GameSetup.handPlay`,
   `HandCardDef`, `importDeck` keeping unbuilt cards on Any card tables,
   and the lobby and header labels.
2. **Hand play for one-shot types:** Action, Action Modifier, Reaction,
   Political Action and Master, with the §1 checks and the §2 window,
   including the stealth, intercept and bleed tools.
3. **Hardening:** an audit of every handler lookup by card name; the
   fuzz decks gain hand-played cards, with a walker that answers the
   window; negative-space tests for every §1 check.
4. **Combat cards by hand** (§6).
5. **Unbuilt vampires** (§7): the catalogue def, the gate skipped on Any
   card tables only, `hand:use` and `act:hand` on a vampire.
6. **Permanents by hand:** Equipment, Retainer, Location and Event go
   into play with no automatic rules, plus `hand:use`.
7. **The play count** (following).

Combat comes before vampires because a vampire's ability often works in
combat, and its tools come from §6.

### 9.1 Build plan for steps 1 to 3

Mapped from the tree on December 6, 2026. Three findings change the
design, and none of them is a rules question:

- **A crypt card's def doesn't ride with the deck**, so §5's model
  doesn't exist yet. `importDeck` keeps its `CryptCardDef`s for the group
  check only. A `DeckList` holds crypt ids and library names, and
  `buildGame` derives every vampire again from `registry.json`. A
  hand-played card has no registry entry, so its def must travel in the
  setup itself, or a replay couldn't rebuild the game.
- **An action card's cost is paid when the action succeeds**, not on
  play (`engine.ts`, the action's resolution). §1's table says "paid on
  play". A hand-played action follows the engine.
- **Nothing adds the undirected +1 stealth (p. 22) by itself.** Each
  compiled action card states its own stealth. The generic handler
  states it from the def.

**Step 1, the table setting and the deck path (0.12.31):**

- `HandCardDef` (`state.ts`): name, types, pool and blood cost, the
  modes (each a level and a Discipline code, or one mode with none), the
  clan and sect requirements, whether the text marks it directed, and
  the text. It's built from a `CatalogCard` by one function in
  `src/ui/handcards.ts`, which also says whether a type can be played by
  hand yet. Steps 1 and 2 take Action, Action Modifier, Reaction,
  Political Action and Master. Every other type is refused with a
  reason (§8).
- `GameSetup.handPlay?: true` and `DeckList.handCards?: HandCardDef[]`,
  so a save replays without the catalogue. `buildGame` copies the defs
  into `GameState.handPlay`, `{ cards: Record<name, HandCardDef> }`. The
  engine and the screen read the table kind from the state, because a
  peer never receives the setup.
- `importDeck` takes an optional catalogue index. With one, a library
  card that isn't in the registry is kept, listed in a new `byHand`
  report field, and its def added to the deck. Without one, nothing
  changes. `validateDecks` accepts such a card only when its deck carries
  its def and the table is an Any card table.
- `TableConfig.handPlay` and a switch in the new-game screen.
  `buildTable` takes the catalogue index, and on an Any card table it
  asks the screen to load the catalogue first. A bot seat whose deck
  holds a hand card is a seat problem, with the reason (§4).
- The lobby sends `handPlay` to guests, and the lobby and the table
  header show **Any card table**.

**BUILT 0.12.31.** As planned, with these details settled at build time:

- **The catalogue shaped the def.** Of the 908 unbuilt cards of the
  five one-shot types, 31 need two Disciplines at once ("[ani][obf]"),
  so a mode holds a list of codes. "Ⓓ" marks a mode, not a card:
  Feline Saboteur's basic mode is directed and its superior mode isn't.
  So `directed` is per mode, and the def has no card-wide flag. It's what
  the line prints. The target decides (p. 25), so a mode whose text allows
  both ways also has `aim` (§9.9).
- **`handCardDef` refuses, with a reason the import report shows:** a
  type other than the five; imbued cards; out-of-turn masters; a card
  that says "put this card in play" or "on"; a master whose subtype
  stays in play (location, unique location, archetype, watchtower,
  Discipline, hunter-list; a trifle is allowed); an X cost; a mode that
  mixes basic and superior; a "Requires" sentence on one mode only; 11
  cards with Disciplines but no icon lines; and a "Requires" sentence
  with a word the engine can't check. The words it can check are the
  sects the catalogue already parses, the titles, and "ready",
  "vampire" and "titled". Black Hand, Seraph, infernal, capacity and the
  rest wait for step 3.
- **The catalogue loads on demand.** Turning the switch on calls
  `ensureCatalog`, and the table reports "loading the card list for an
  Any card table" until it lands. `LobbyHost.catalog` holds it for an
  online table, and every `buildTable` call there goes through one
  `build()` helper.
- `src/ui/newgame.ts` holds literal NUL characters that the Edit tool
  refuses, so its edits went through a script of exact replacements,
  each required to match once.
- Tests: `tests/ui/handplay-setup.test.ts` (the def, the refusals, the
  import with and without the catalogue, `validateDecks`, `buildGame`
  and `buildTable`, including the bot seat).

**Step 2, hand play for one-shot types (0.12.32):** superseded by §9.2,
which corrects this plan after the compilers were mapped.

**Step 3, hardening (0.12.33):** the audit of lookups by name (the
mapping found the AI reads only option fields, so it can't throw on a
hand card), a fuzz deck with hand cards and a walker that answers the
window, and negative-space tests for each §1 check.

### 9.2 Step 2 plan, corrected (for owner review)

Mapped from `compile.ts` and `engine.ts` on December 6, 2026. The §9.1
plan for step 2 had four faults, each found in the code:

- **The engine can't compile a spec.** `engine.ts` imports nothing from
  `src/cards`, and `compile.ts` imports about 55 values from the engine,
  so compiling in `VtesEngine`'s constructor makes an import cycle.
- **The registry is shared.** Every engine in a process is handed the
  same registry object, including the search agent's simulated engines,
  and `deckGatedIndex` caches by that object. Adding hand handlers to it
  would leak one table's cards into another and miss the cached index.
- **No spec targets a seat you choose.** Only Bleed and pool-stealing
  actions name a seat today, and each is wired in both the options and
  the resolution. A directed action by hand needs a third, generic
  branch.
- **A bleed's pool is burned before the success effects run.** A window
  opened "after a successful action" is too late for the bleed tool on a
  hand-played bleed action.

The corrected plan:

1. **A per-game registry.** `src/cards/effects/handplay.ts` exports
   `registryFor(state, base)`, which returns `base` unchanged on a Whole
   cards only table, and otherwise a NEW object with one compiled
   handler per def. Each place that builds an engine for a game calls it:
   `LocalTransport` (three sites), `GameHistory`'s replay, the batch
   runner and the search agent. The engine and the loop don't change.
2. **One spec per def, built by TYPE.** Each mode becomes a `CardMode`
   with `{ all: codes }` for its Disciplines, and a `variant` when two
   modes share a level. Masters read their requirements through the
   `requiresControlled*` fields, since `compileMasterCard` checks only
   those. Political actions get `referendumEffect: "other"`.
3. **A new effect, `handWindow`,** in each executor: action success,
   modifier and reaction resolution, master resolution, and the passed
   referendum. It raises the hand window (§2) as a choice frame, answered
   by the def's handler. `EFFECT_TAGS` gives it a real tag, because a
   test caps the untagged kinds at nine and there are nine today.
4. **Directed actions.** A mode marked "Ⓓ" offers one play per other
   standing seat, sets `targetSeat`, and the engine's existing
   directedness reads it. A mode without "Ⓓ" gets `actionStealth` 1, as
   p. 22 says and the card prints. A mode with `aim` offers both ways
   (§9.9).
5. **The tools are choice options,** each applied through an event a
   reducer or a derived total already reads: `PoolGained`, `PoolBurned`,
   `BloodGained`, `BloodBurned`, `MinionLocked`, `MinionUnlocked`,
   `CountersChanged`, `StealthModified`, `InterceptModified` and
   `BleedAmountModified`. Draw and discard go through `ops.drawCards` and
   `ops.discardFromHand`, because `CardDrawn` and `CardDiscarded` have no
   reducer. One new event, `HandToolUsed`, names each use for the log,
   and `wire.ts` declares it public. **Move is left out of step 2:** a
   card move between zones has no one event that does it, so it comes
   with step 6, when permanents need it anyway.

**The owner's question.** A hand-played BLEED action, such as "Ⓓ Bleed
with +2 bleed", needs its +2 applied before the bleed's pool is burned.
Pick one:

- **(a) A window before the burn (recommended).** A mode whose line
  says "Bleed" is played as a bleed at the prey. When it succeeds, the
  hand window opens BEFORE the pool is burned, so the player adds the +2
  with the bleed tool. The engine still reads only the card's outside.
- **(b) Read the number from the text.** The engine parses "+2 bleed"
  from the line and adds it. That's less to click, but it starts the
  engine reading card effects, which §0 says a hand-played card doesn't
  have.

**Answered December 6, 2026: (a), a window before the burn.** The owner
approved the rest of §9.2 with it.

**BUILT 0.12.32.** As planned, with these details settled at build time:

- **Files.** `src/cards/effects/handplay.ts` holds `handSpecFor`, the
  tools (`handToolOptions`, `applyHandTool`) and `registryFor`. The
  engine gained one hook, `beforeActionSuccess`, asked by
  `askBeforeSuccess` in `settle` at step C once the action is quiet,
  with a latch (`ActionFrame.beforeSuccessAsked`) so it opens once.
  `freshEngine(setup)` in `history.ts` is now the one way the UI builds
  an engine; `ai/batch.ts` and `ai/search.ts` call `registryFor`.
- **Two new effects,** `actionTargetSeat` (one option per other seat;
  it shares `actionStealPool`'s branch) and `handWindow { beforeBurn? }`,
  both tagged `"board"`.
- **The window.** Done is the FIRST option, so a walker that answers in
  offered order closes it. The window is re-raised before a tool acts,
  so a choice the tool raises (a draw from a store) sits above it and is
  asked first. An ousted player gets no window.
- **Tool bounds.** Stealth and intercept only while the action is
  unresolved (intercept only to untorpid minions of non-acting seats);
  bleed −1 only while the bleed is above 0; blood +1 only below
  capacity; draw only from a library. Lock, unlock and counters reach
  seat and attached cards, never a minion's own ability entry.
- **Action Modifier/Reaction** compiles each printed mode twice, roles
  `modifier` and `reaction`. Two modes at one level get a variant named
  by their Disciplines (`dom+pre`). A master's "a titled vampire" is
  `requiresControlledTitle` over every title. Specs use `krcgId: 0`.
- **`handCardDef` now refuses** every two-type line except Action
  Modifier/Reaction, and a Laibon requirement (the engine has no Laibon
  sect). Each mode carries `bleed` (the line prints "Ⓓ Bleed").
- **`compilePoliticalAction` now asks `modeRefusal`,** so a by-name bar
  applies to a political action too. No built political action prints a
  Discipline, so nothing in play changes.
- **A probe over the catalogue** admits 413 cards (138 Action, 88 Action
  Modifier, 62 Reaction, 15 Action Modifier/Reaction, 37 Political
  Action, 73 Master); all 413 compile.

**Found at build time, for step 3:**

1. About 65 cards print "As above" on a superior line after a "Ⓓ" line.
   The superior mode reads as undirected and not a bleed.
2. A directed action's printed "+N stealth" isn't applied; the player
   uses the stealth tool. That's §0's rule, so it stays.
3. Go-getter's continue-as-unblocked path skips the before-burn window.
4. Anathema prints "this card is put on", which the stays-in-play
   refusal doesn't catch.
5. Fanfare for Elysium and Lily Prelude are political actions with two
   modes, and `compilePoliticalAction` reads only `modes[0]`.

### 9.3 Step 3, hardening (BUILT 0.12.33)

- **Lookups by name.** The engine, the AI and the net were already total:
  every engine is built on `registryFor`, and the heuristic AI reads only
  option fields. The SCREEN was not: `cardinfo.ts` now remembers the
  defs (`rememberHandCards`, at the top of `render()`), so a hand card
  zooms and shows its text in the hand and the ash heap.
- **Bots.** `buildTable` was the only guard, and a host takeover, the
  AI-seat toggle, a saved `aiSeats` setting or a saved-game load can each
  hand a seat holding hand cards to a bot. `botOptions` in `handplay.ts`
  drops hand plays and leaves only Done in a hand window;
  `LocalTransport` applies it to every agent.
- **The step 2 findings.** (1) "As above" inherits directed and bleed
  from the line it names. (3) The continue-as-unblocked path asks the
  before-burn window, and `continueActionUnblocked` now defers choices:
  the window was pushed onto the action frame and popped with it, so the
  action finished twice. (4) The stays-in-play refusal reads more
  phrasings and the master header (trophy, location, unique and the
  like). (5) `compilePoliticalAction` offers every mode; all 112 built
  political specs have one, so no option id changed.
- **Requirements now checked:** capacity floor and ceiling, "vampire"
  (an ally may not play it), non-sterile, and Black Hand (the
  `blackHand` attached tag the crypt specs carry). Still refused, because
  the engine has no model of them: Laibon (25 cards), Red List (4),
  Seraph (2), unmerged (2), non-Anarch (2), a requirement on one mode
  (3), and one card each for infernal, magaji, Inquisitor, Kerrie, Blood
  Brother circle and mortal/ghoul/mage.
- **Admitted:** 413 → 367 cards (58 newly refused as staying in play,
  12 newly admitted by the requirements above). All 367 compile.
- **Fuzz.** `tests/engine/hand-play-fuzz.test.ts` deals ten hand defs of
  every type; the walker uses up to three tools, then Done. It found one
  throw: an ally that bleeds by hand and is burned by its own player's
  blood tool in the before-burn window left the action's cost to a minion
  no longer in play. `applySuccessEffects` now finds the minion first.
  300 seeds pass; seeds 1–6 stand.
- **A hidden-information leak, fixed.** `state.handPlay` holds every
  deck's unbuilt card names and was sent whole to every peer.
  `wireState` now sends each viewer only the defs of cards whose name is
  already in what that viewer is sent (`handPlaySeenIn`). Bots never read
  the defs: they hold no hand cards, and the per-game `deckGatedIndex`
  indexes no hand card.

**Left open, for a later step:**

1. Printed timing isn't enforced. "Only usable after resolution" and "as
   the action is announced" aren't read, and a hand card declares no
   gated window, so an after-resolution hand card can't be played at its
   printed time.
2. "Other than the acting minion" modifiers are offered to the wrong
   minion.
3. "Bleed any Methuselah" is aimed only at the prey.
4. Some admitted effects have no tool, such as Momentary Delay's
   "continues as if unblocked".
5. A "Ⓓ" in the middle of a line marks the mode directed.
6. With its actor burned in the window, an action resolves with no cost
   paid and burns nothing. That's the engine's answer, not a checked
   ruling.

### 9.4 The §9.3 gaps, plan

Mapped from the tree on December 6, 2026, over the 367 cards
`handCardDef` admits today: 136 Action, 90 Action Modifier, 65 Reaction,
37 Master, 24 Political Action and 15 Action Modifier/Reaction. The
counts come from a probe over `catalog.json`. A card counts in every
family its text matches, so families overlap. §9.3 item 5, the mid-line
"Ⓓ", is settled under gap 1, because it's a reading of the printed
outside like the rest of gap 1.

#### Gap 1: printed timing

**What the admitted cards print.** 141 print an "Only usable" sentence
and 16 a "Not usable" one. The sentences that recur, with the built rule
that already says the same thing:

| Printed sentence | Cards | Built rule |
| --- | --- | --- |
| "Only usable during a bleed action." | 19 | `onlyDuringBleed` |
| "Only usable as the action is announced." / "…when the action is announced." | 13 + 6 | `onlyAsAnnounced`, read through `asAnnouncedOpen` [ANK 20190425] |
| "Only usable during the polling step of a political action." / "…during a referendum", with or without "before votes and ballots are cast" | 9 + 6 + 4 | The polling branch of `compileModifierOrReaction`, plus `beforeVotesCast` |
| "Usable by a locked vampire." | 7 | `alsoByLockedMinion` (a wake) |
| "Only usable by a locked vampire." | 4 | `byLockedMinion` |
| "Only usable after resolution of a successful action.", and the variants for a successful bleed, a political action, and "successful or not" | 4 + 4 | `afterResolutionByActor`, with `ifActionSucceeded` or `ifBleedSucceeded` |
| "Only usable after a vampire successfully bleeds you." | 1 | `afterResolutionByTarget` with `ifBleedSucceeded` |
| "…if a minion attempts to block", "…if this vampire is blocked, before block resolution" | 3 + 3, plus about 6 other wordings | None. Built specs gate the EFFECT on `ctx.blockAttempt` (`endAction`, `modifyStealth`) |
| "…if this vampire blocks, before block resolution", "Only usable by a blocking vampire." | 2 + 2, plus about 5 other wordings | None; the same gate, from the blocker's side |
| "Only usable by a ready (unlocked) vampire other than the acting minion." | 4, plus 4 other wordings | `byOtherVampire`, `byOtherUnlockedVampire` (gap 2) |
| "Only usable by a (locked) vampire in torpor." | 2 | `byTorporVampire` |
| "Only usable if playing for ante." | 2 | None; V5 has no ante |

About 60 more sentences appear once each, such as "Only usable when a
hunt action is successful, after resolution".

**The plan:**

1. **A closed timing vocabulary.** `state.ts` gets `HandTiming`, a
   string union with one value per row of the table that has a built
   rule, plus `duringBlockAttempt` and `byBlockingMinion`. `HandCardDef`
   gets `timing?: HandTiming[]` for a sentence before the first
   Discipline line, and each mode gets its own `timing?` for a sentence
   on its line. "As above" inherits a mode's timing, as it has inherited
   `directed` and `bleed` since 0.12.33.
2. **`handCardDef` reads the sentences as data.** A table in
   `handcards.ts` maps each exact sentence shape to its tags. A timing
   sentence ("Only usable…", "Usable by…", "Not usable…") that matches
   no row makes the card refused, with the sentence quoted as the
   reason. Today such a card is admitted and its timing silently
   dropped. After this, every admitted card's timing is either enforced
   or the card isn't admitted.
3. **One map from tags to rules.** `handSpecFor` reads
   `HAND_TIMING_RULES: Record<HandTiming, …>`, each entry naming the
   usable rules and, for polling and as-played, the window. A `Record`,
   so a new tag is a compile error until it's mapped, the
   `referendumPolarity` pattern.
4. **Two new rules,** `duringBlockAttempt` and `byBlockingMinion`, asked
   in `rulesHold`. Both read `ctx.blockAttempt`, the field the
   `endAction` and `modifyStealth` effect gates already read, so a hand
   card and a built card agree on when a block attempt is open.
5. **Polling.** The polling branch offers only modes with an effect in
   `POLLING_ONLY_EFFECTS`. A polling tag compiles the mode's window as
   `{ kind: "handWindow", polling: true }`, and the set gains that
   shape, so the hand card reaches the polling step with the calling
   vampire and reactor candidates the branch already picks. Its window
   gets a votes tool, `hand:votes:<minion>:+1`, through
   `ops.grantVotes({ minion }, 1)`, offered only in the polling step and
   only for the card's own vampire.
6. **After resolution, and the gated index.** An after-resolution tag
   compiles to `afterResolutionByActor` or `afterResolutionByTarget`.
   `compileByType` then sets the handler's `deckGatedWindows`, because
   `deckGatedWindowsOf` reads exactly those rules. The per-game registry
   from `registryFor` is a new object, and `deckGatedIndex` caches per
   registry object, so each game builds its own index with its own hand
   cards in it. `seatCouldPlayIn` then opens `action.afterResolution`
   for a seat whose hand, library or stores hold the card's NAME: the
   question it already asks for a built card, by name and never by
   order. Nothing new reaches a peer. The index lives on the host, and
   `LocalTransport`'s 1–3 s delay on a lone pass still hides why a window
   opened. Bots hold no hand cards, so no bot seat ever matches a hand
   name.
7. **Refused, with a reason:** the two ante cards (Cunctator Motion,
   High Stakes), and the two torpor actions (Movement of the Slow Body,
   Resume the Coil), whose "if this action is blocked, there is no
   combat" is the built `blockedAsTorpor` effect, which no tool can
   apply.

**Text shapes the survey found wrong, fixed in the same step:**

- **Starting stealth.** p. 24, for action cards: "Default stealth:
  Unless otherwise noted on the card, these actions are at 0 stealth."
  `actionEffects` gives every undirected mode +1 and every directed mode
  0, whatever the card prints. A rough parse finds 94 of the 262 Action
  modes wrong, in 57 cards: 63 directed modes print "+1 stealth" and
  start at 0, 22 undirected modes print no stealth and start at +1, and
  9 print +2 or +3 and start lower (Anonymous Freight prints +3). §1's
  "Undirected gets +1 stealth (p. 22)" read the basic actions of pp.
  21–22 (equip, employ, recruit), which do default to +1, as a rule for
  action cards. Proposed: read the printed "+N stealth action" into
  `mode.stealth`, default 0, compiled as `actionStealth`. It's the
  card's outside, like its cost (owner question 2). If approved, §9.2
  finding 2 is withdrawn: the stealth tool can't stand in for the
  printed stealth, because an action's own hand window opens only at
  success, after every block attempt.
- **The stealth and intercept tools ignore p. 26:** "Stealth can be
  added during an action only when needed". `handToolOptions` offers
  both while the action is unresolved. Built cards ask
  `effectsRefusal`: stealth only during a block attempt whose blocker's
  intercept is at least the stealth, and intercept only for the
  blocking minion while the stealth is higher. Proposed: move both
  checks into `stealthNeeded` and `interceptNeeded` in `compile.ts`,
  called by `effectsRefusal` and by `handToolOptions`, so the two
  can't drift.
- **The bleed tool can't say "(limited)".** p. 20: an action modifier
  "cannot be played to increase the bleed if the bleed amount is
  already being increased by another action modifier card".
  `applyHandTool` emits `BleedAmountModified` with `limited: false`, so
  `hasLimitedBleedIncrease` never sees a hand +1 bleed, and a built
  limited modifier can follow it. Proposed: a `hand:bleed:+1:limited`
  option, emitted with `limited: true` and offered only while
  `hasLimitedBleedIncrease` is false.
- **"More than one Discipline can be used to play this card"** (5 cards:
  Guardian Vigil, Illegalism, Keystone Kine, Memory Rift, Ni Dieu ni
  Maître). A mode is one Discipline line, and these cards add lines
  together. Illegalism's and Keystone Kine's "Ⓓ Bleed" also sits on the
  requirement line, so their modes play as undirected actions that
  aren't bleeds. Refuse all five.
- **The mid-line "Ⓓ"** (§9.3 item 5; 11 cards). For 8 it's right: in
  "+1 stealth action. Ⓓ Burn an equipment", the action is directed.
  Black Hand Ritual prints "Unlock a younger Black Hand vampire or Ⓓ
  burn any Gehenna card": split it into two variants, one undirected and
  one directed. (Since December 24, 2026, it's one mode that's aimed either
  way, §9.9.) Nosferatu Hosting is a master that stays in play, and
  its "Ⓓ" is inside an action it grants: refuse it with the
  stays-in-play group. Illegalism and Keystone Kine are refused in the
  preceding item.
- **Actions of another kind.** Bujo and Charming Lobby print "political
  action" and play as plain actions. Ghost-Eater and Soul Feasting hunt,
  and play as card effects, the Psychophagia trap
  (`hunt-success-design.md` §1). Anonymous Freight prints "equip
  action". Refuse all five until the def records the action's kind.
- **Sect changes.** Into the Fire and Out of the Frying Pan change a
  vampire's sect, which is out of scope (Known deviations in
  `CLAUDE.md`). Refuse both.

**Tests.** Two tests in `tests/cards/hand-play-hardening.test.ts` pin
today's gap and must be rewritten, not deleted. "Index the same built
cards as the shared registry, and no hand card" becomes "…plus exactly
the hand cards whose timing is deck-gated". "NEGATIVE: a hand reaction
never opens, or is played in, the after-resolution window" becomes
"…unless it prints an after-resolution timing". New negative space:

- A during-bleed hand modifier isn't offered on a hunt.
- An as-announced hand card isn't offered after a regular modifier.
- A hand after-resolution card opens the window for its holder's seat,
  and not for a seat that holds no card of that name.
- A card with an unmatched timing sentence is refused with that
  sentence.
- No stealth tool in state A, or when the stealth already beats the
  intercept.
- No limited bleed tool after a built limited modifier, and the reverse.

#### Gap 2: "other than the acting minion"

Twelve admitted modifiers are played by a vampire other than the actor:
Blanket of Night (superior only), Echo of Harmonies ([mel] only),
Empowering the Puppet King, Hidden Lurker, Inspire Greatness, Malleable
Visage, Mask of a Thousand Faces, Mouthpiece (superior only), Shroud
Mastery, Siren's Lure ([mel] only), Touch of Clarity (Action
Modifier/Reaction) and Make an Example ("a non-acting Guruhi"). Coterie
Tactics and Legacy of Power match the phrase too, but they're reactions
whose second vampire is part of the effect, so they're gap 4.

The plan:

1. Two more tags, `byOther` and `byOtherUnlocked`, mapped through the
   gap 1 map to the built `byOtherVampire` and `byOtherUnlockedVampire`.
   Five of the twelve print it on one line only, so the tag is per mode.
2. `compileModifierOrReaction` already picks other-vampire candidates
   for a card-level rule, but applies a per-mode rule only when
   `cardType === "actionModifier"`. A hand Action Modifier/Reaction
   compiles as `modifierOrReaction`, so Touch of Clarity would be offered
   to the acting minion. The per-mode check extends to a
   `modifierOrReaction` mode with role `modifier`. No built card can
   change, because no built `modifierOrReaction` mode carries either
   rule today; a test counts them.
3. The tools don't change: stealth and bleed act on the current action,
   whoever played the card.
4. Refused: Mask of a Thousand Faces (it makes another vampire the
   actor, which the engine has no model of), Make an Example (an acting
   Laibon; the engine has no Laibon sect, which §9.3 already refuses in
   requirements) and Shroud Mastery (the actor must be a wraith, which no
   rule here checks).

Tests: a second ready vampire of the acting seat is offered the modifier
and the acting minion isn't; the unlocked variant isn't offered to a
locked vampire; on Mouthpiece, the basic mode goes to the actor and the
superior mode only to the others.

#### Gap 3: "Bleed any Methuselah"

Three admitted cards bleed someone other than the prey: Cat Burglary
("[CEL] Ⓓ Bleed any Methuselah"; its basic line bleeds the prey),
Kindred Spirits (both modes; the superior line says "As above") and
Night Moves ("Ⓓ Bleed your predator or prey", both modes). Feline
Saboteur's "Choose any Methuselah" isn't a bleed, and `actionTargetSeat`
already aims it at any seat.

The plan:

1. Each mode gets `bleedAt?: "any" | "predatorOrPrey"`, read from those
   two phrasings. "As above" inherits it.
2. `actionEffects` adds `actionTargetSeat` beside `actionBleed` for such
   a mode. The option branch already emits one option per other
   standing seat; it gains a `seats: "predatorOrPrey"` filter.
3. Nothing else changes. `announceCardAction` already turns
   `targetSeat` into the bleed's target and marks the action directed,
   so the pool burned, the Edge and who may block (p. 24: "Target
   Methuselah(s) may try to block") follow the chosen seat.

Tests: Kindred Spirits offers one bleed per other standing seat, and the
chosen seat is the only one offered a block and the one whose pool
burns; Cat Burglary's basic mode offers only the prey; Night Moves
offers the predator and the prey and nobody else, and one option at a
two-seat table, where they're the same seat.

#### Gap 4: effects with no tool

A rough classification of the 367 by what their effect does, with the
timing and requirement sentences removed. 70 need nothing beyond the §2
tools: most are "+1 stealth", "+1 intercept", "+1 bleed" or "gain N
blood". The rest, by category (a card counts in each category it
matches):

| Category | Cards | Proposal |
| --- | --- | --- |
| End the action, or the action fails | 17 | Tools `hand:endaction` through `ops.endAction` (p. 27: an action ended before block resolution has neither consequence) and `hand:failaction` through `ops.failAction`, offered only while the action is unresolved |
| Continues as if unblocked (Momentary Delay, Peacemaker) | 2 | Tool `hand:unblocked` through `ops.continueActionAsUnblocked`, only in `action.afterResolution` of a blocked action, as the built `continueAsUnblocked` gate does |
| A block attempt fails | 23 | Tool `hand:blockfails` through `ops.failBlockAttempt`, only during an open block attempt. A "cannot block" half is a lasting effect (last row) |
| Cancel a card as it's played | 18 | A timing tag, `asPlayed`, puts the card in the `card.asPlayed` window, and tool `hand:cancel` cancels through `ops.cancelPendingCard(false)` |
| Votes and ballots | 24 | The votes tool from gap 1 |
| The Edge | 8 | Tools `hand:edge:take` and `hand:edge:burn` through `ops.takeEdge` and `ops.burnEdge` |
| Send to torpor, burn a minion | 28 | Tools `hand:torpor:<minion>` and `hand:burn:<minion>` through `ops.sendToTorpor` and `ops.burnMinion`, so attached cards burn with the minion as they do today |
| Burn a card in play | 15 | Tool `hand:burncard:<card>` through `ops.burnPermanent` |
| Combat | 77 | Step 4 (§9.5). Until it's built, a non-combat card whose effect starts a combat is refused |
| Zones: hand, library, ash heap, crypt, search, reveal | 85 (36 touch a crypt) | The move tool, moved forward from step 6 because this many admitted cards need it (following paragraph) |
| Take control of a minion or card | 19 | Refuse. A loan reverts at a time the card names; `controlRevertsTo` exists, but a tool can't name the time |
| Counters on a minion that mean something (corruption, Mistrust) | 12 | Refuse. The counter tool reaches seat and attached cards, and a counter on a minion means nothing to the engine |
| Hand size, Discipline grants, sect or title changes | 3 + 1 + 4 | Refuse: rule changes the engine can't be made to allow, and sect change is out of scope |
| Equip, employ, recruit, put into play | 5 | Refuse until step 6 |
| A further action (The Portrait) | 1 | Refuse |
| Lasting effects ("this turn", "cannot", "until the end of") | 65 | Owner question 5 |

**The move tool.** `hand:move:<card>:<zone>` is a table from each
(from, to) pair to the op or event the engine already uses for that
move: `ops.drawCards`, `ops.discardFromHand`, `CardToAshHeap`,
`CardRemovedFromGame`, `CardReturnedToHand`, `CardSearchedToHand`,
`AshHeapCardToLibrary`, `LibraryCardMoved` and the like. Each of those
already declares its sight in `EVENT_SIGHT`, so stand-in IDs and the
masked log hold with no new rule. A pair with no existing path isn't
offered. If the build wants one, its new event declares its sight in
`EVENT_SIGHT`, which is a `Record` over every event type and fails to
compile until it does. A reveal, or a look at a hand, goes through the
existing `CardsRevealed`, which already says who saw. A search shuffles
through the engine's seeded shuffle.

**Every tool is offered only inside the window of a hand card, to its
player** (§2), and logs `HandToolUsed`, which `wire.ts` already declares
public. New tools add values to `HandTool`, not event types.

Tests: each tool's negative space (no `hand:endaction` once the action
has resolved, no `hand:blockfails` with no block attempt, no
`hand:unblocked` on an unblocked action); a move out of a hand is seen
by name by its owner only, through `wireState`; the fuzz walker uses the
new tools, and pool and blood conservation still adds up.

#### Gap 5: the actor leaves play in the before-burn window

**What the rulebook says.** Nothing on this case. The nearest sentences
are on p. 27: "If the action is successful (all block attempts were
unsuccessful), then the cost of the action is paid and the effects of
the successful action take place", and "Note that the action's cost, if
any, is only paid if the action succeeds". And on p. 18: "An action is
successful only if it is not blocked. Each action must be resolved
(successful or blocked) before another action can be performed." No
sentence says what happens when the acting minion leaves play before
its action resolves.

**What the engine does, for built and hand cards alike.** The action
frame stays on the stack and resolves as successful once blocks are
declined. `applySuccessEffects` pays the pool cost and skips the blood
cost when `findMinion` finds no actor (the 0.12.33 fix). `currentBleed`
returns 0 with no actor ("A bleed with nobody doing the bleeding is
worth NOTHING"), so no pool burns and no Edge moves, because both need a
bleed of 1 or more. The hand case adds no rule of its own: a built
action reaches the same code when an ally pays its last life as a cost
mid-action, which is the case `currentBleed`'s comment was written for.
It also matches the fizzle the engine models for the torpor actions
[ANK 20220218]: "a fizzle resolves and is recorded as successful", with
its cost paid.

**Recommended:** keep the engine's answer as one rule for every action,
and record it as a ruling (owner question 1). It fits p. 27, which ties
the cost to success and success to blocks alone. A blood cost with no
minion to pay it can't be paid, so skipping it is the only reading
left. The hardening test "a bleed's blood cost is not taken from an ally
that has left play" pins half of it. A second test pins the rest: no
`PoolBurned`, no `EdgeTaken`, the pool cost paid, and the action
recorded as successful.

**Order.** Gap 1 first, because gaps 2 and 4 add tags and tools to what
it builds; then gaps 2 and 3, which are small; then gap 4. Gap 5 is a
test. All of it comes before step 4, which needs gap 1's timing for its
combat windows.

#### BUILT 0.12.35: the gap fixes, part 1

Built to the owner's answers of December 6, 2026 (§9.5), which override
this section's recommendations where they differ. Gap 4's tools and the
move tool aren't in this build.

**What was built:**

1. **Gap 5, the actor-gone ruling (answer 1).** `VtesEngine.actorGone`
   is the one question: `findMinion` can't find the acting minion. It's
   asked in three places. `resolveAction` turns a success into a failure
   before anything resolves. `askBeforeSuccess` opens no before-burn
   window. `continueActionUnblocked` finishes the action as failed. The
   rule is the same for built and hand actions. A cost paid before the
   minion left stays paid, and a cost due on success (p. 27) is never
   paid. The [ANK 20220218] torpor fizzle is untouched, because its
   actor is still in play.
2. **Starting stealth (answer 2).** A mode's `stealth` comes from the
   printed "+N stealth action", "at +N stealth", or "As above, but with
   +N stealth". The default is 0 (p. 24). The blanket +1 on undirected
   modes is gone, and §9.2 finding 2 is withdrawn.
3. **Printed timing (answer 3).** `HandTiming` is a closed union of 16
   tags. `HAND_TIMING_RULES` is a `Record` from each tag to built rules,
   so a new tag doesn't compile until it's mapped. `readTiming` matches
   each "Only usable", "Usable" and "Not usable" sentence against a table
   of exact sentences. A sentence the table lacks refuses the card, and
   the refusal quotes it. Other parts of gap 1:
   - Two new rules, `duringBlockAttempt` and `byBlockingMinion`.
   - A polling `handWindow` with a votes tool, `hand:votes:<minion>:+1`.
     It's offered only in the polling step, and only for the card's own
     vampire.
   - After-resolution tags join the per-game `deckGatedIndex`.
   - The after-resolution window offers only modes that carry an
     after-resolution rule.
4. **Gap 2.** `byOther` and `byOtherUnlocked` can be set per mode. The
   per-mode gate now covers the modifier half of an Action
   Modifier/Reaction. A test counts the built Action Modifier/Reaction
   cards that carry either rule: there are none, so no built card
   changed.
5. **Gap 3.** A mode's `bleedAt` can be `any` or `predatorOrPrey`.
   `actionTargetSeat` gains `seats: "predatorOrPrey"`, and the options
   come from the `predatorOf` and `preyOf` ring walk.
6. **The tool faults.**
   - The stealth and intercept tools ask `stealthNeeded` and
     `interceptNeeded`, which `effectsRefusal` now asks too (p. 26).
   - `hand:bleed:+1:limited` emits a limited increase. It's offered only
     while `hasLimitedBleedIncrease` is false (p. 20).
7. **Restrictions on an opponent (answer 5).** Deed the Heart's Desire's
   restrictions are read into `restrictions`. They're enforced through
   two built bars, Seduction's chosen-younger block bar and
   `noReactionsFromChosen`. Any other restriction on an opponent, and
   any loosening clause, refuses the card with the sentence quoted.

**Admissions:** 367 before, 243 after. 124 cards are newly refused, and
no card is newly admitted. The newly refused cards, by reason:

| Reason | Cards |
| --- | --- |
| A timing sentence the table lacks. Includes the ante cards, the torpor actions, Mask of a Thousand Faces, Make an Example and Shroud Mastery | 81 |
| A restriction on an opponent that no bar enforces | 8 |
| An action of another kind: hunt 3, political 2, equip 1, employ 1 | 7 |
| A loosening clause | 5 |
| More than one Discipline at once | 5 |
| A reflex | 4 |
| An icon that isn't a Discipline | 4 |
| Starting stealth that depends on the board | 3 |
| A line played one way only, with no Disciplines | 2 |
| A sect change | 2 |
| A timing on an Action | 1 |
| A referendum timing mixed with "Usable by a locked vampire" (Loyalist) | 1 |
| Stays in play (Nosferatu Hosting) | 1 |

The 243 are 112 Action, 45 Action Modifier, 27 Reaction, 31 Master, 20
Political Action and 8 Action Modifier/Reaction cards. Requirement
sentences are read before the new checks, so a card that fails both is
refused for its requirement, as before.

**Found while building:**

- **Built cards that the actor-gone ruling changes.** One kind of case
  changes: an acting ally that spends its last life on a card during its
  own action. Seeds of Terror is the tested one. Its bleed used to
  resolve as successful and worth 0; now it fails. A probe found no other
  case in 200 `simulate` games, 200 politics games, the main fuzz or the
  full suite. Built cards that burn the actor already fail the action
  explicitly (Archon Investigation calls `failAction`).
- **"Opens the window for a seat" (item 6 above) isn't quite how the
  engine works.** `anyAfterResolutionPlay` opens the window when any seat
  could play in it, then asks every seat. A hand card opens the window
  for the whole table when someone holds it. The tests assert that
  behaviour.
- **Read the Winds is rightly refused, but its reason quotes the wrong
  sentence.** The quoted sentence, "This vampire does not lock for the
  block", has a built rule, `noLockForBlocking`. Its superior line, "even
  if intercept is not yet needed", has no rule, so the card stays refused
  either way.
- **Mouthpiece's "as a vampire" has no built rule that fits.**
  `asThoughGrants` reads only static and attached grants, not a grant
  that lasts until the end of an action.

**Not fixed:**

- Hand cards that limit their own plays aren't enforced: "only one X each
  turn", "at superior each turn", "per game". 14 admitted cards print
  one, including Forced March, Domain of Evernight and Tajdid. Built
  rules such as `oncePerAction` and `oncePerUnlockPhase` exist for some
  of these limits.
- The −1 stealth and −1 intercept tools aren't gated, because p. 26
  restricts only adding.
- A compound timing sentence built from existing rules is refused rather
  than mapped, for example "as a bleed action is announced".

#### BUILT 0.12.36: the gap fixes, part 2

Gap 4's tools, the move tool, and the self-limits of owner answer 7
(§9.5, December 7, 2026). Built to the §9.5 answers where they differ
from this section.

**What was built:**

1. **The action tools.** Each is offered only in a hand card's window, to
   its player, and only while its op would change something:
   - `hand:endaction` (`ops.endAction`) and `hand:failaction`
     (`ops.failAction`) while the innermost action is unresolved.
     `failaction` isn't offered while a block attempt is open, because a
     failed block attempt sends the action back to state A.
   - `hand:unblocked` (`ops.continueActionAsUnblocked`) in
     `action.afterResolution` of a blocked action.
   - `hand:blockfails` (`ops.failBlockAttempt`) during an open block
     attempt, once.
2. **Cancel as played.** A timing tag, `asPlayed`, read from "Cancel a …
   card as it is played" on an action modifier or reaction line. The
   line is offered only in another card's `card.asPlayed` window, where
   `hand:cancel` calls `ops.cancelPendingCard`. A cancel of an action
   card, a political action, a master, a combat card or an event is
   refused (Scry, Touch of Clarity).
3. **The Edge, minions and cards in play.** `hand:edge:take` and
   `hand:edge:burn`; `hand:torpor:<minion>` (`ops.sendToTorpor`);
   `hand:burn:<minion>` (`ops.burnMinion`, so attached cards burn with
   it); `hand:burncard:<card>` (`ops.burnPermanent`).
4. **The move tool**, `hand:move:<card>:<zone>`, with a `HandZone` union.
   The full pair table is the comment on `handToolOptions` in
   `handplay.ts`. Every pair goes through an op or event the engine
   already has, so each one already declares its sight in `EVENT_SIGHT`:
   hand to ash heap or library (top or bottom), another hand's card at
   random to its ash heap, a library search to hand or to the top
   (shuffled with the seeded shuffle, p. 14), the top of a library to its
   ash heap, the ash heap to hand, library or out of the game, a crypt
   search or the top of a crypt to the uncontrolled region, and a crypt
   or uncontrolled card out of the game. A pair with no path isn't
   offered. A look at, or a show of, a hand goes through `CardsRevealed`.
   A move out of a hand is masked by `CardBuried` for every seat but its
   owner, which the tests check through `AliasBook`.
5. **New `HandTool` values, no new event types.** `HandToolUsed` gains
   `from`, `to`, `name`, `pile` and `random`, and `narrate.ts` gives each
   tool its line. `botOptions` still leaves a bot only Done.
6. **Refusals for effects no tool applies**, read last with the timing
   sentences taken out: take control, counters on a minion, a
   Discipline grant, a title change, into play, removing a minion from
   the game, out of torpor (rescue), diablerie, moving a card between
   minions, a blood hunt referendum, a further action, a non-combat card
   that starts a combat, crypt and uncontrolled moves with no path, a
   research area, a private look at a library, a reveal from a crypt,
   and return to hand. Vulture's Buffet ("If this hunt is successful") is
   refused as a hunt.
7. **Self-limits (owner answer 7).** `handCardDef` reads "A vampire / A
   Methuselah / You can play only one X …" and "Only one X can be played
   …" into `HandCardDef.limits` (`HandLimit`: scope action, turn or
   game; counted per table, seat or vampire; optionally one level or one
   Discipline line). A limit naming another card, or a limit sentence
   neither shape reads, refuses the card. Enforcement:
   - Through the built rule where one spells the limit exactly:
     `oncePerGameByName` for "once in a game" by the table (Fortschritt
     Library, Great Symposium, Out of Control, Tajdid), and
     `oncePerTurnPerVampire` (Fillip's) for "a vampire can play only one
     X each turn" on an action modifier (Forced March).
   - Through `withHandLimits` for the rest (Domain of Evernight,
     Instantaneous Transformation, Dream World, Hide the Heart, Hive
     Mind, Patronage, Siphon, Retribution). It is a query over the log,
     like `oncePerGameByName`: `CardPlayed` events since the last
     `TurnBegan`, since the action's `ActionAnnounced`, or ever, matched
     by seat, minion, level and variant. `CardPlayed` now carries the
     option's `variant`, so two lines at one level are told apart. A
     spent limit drops the option with refusal code `limit`.
   - p. 16: a cancelled action card doesn't count, because "they can
     play the same action card again"; any other cancelled card "is still
     considered played" and does.

**Admissions:** 243 before, 176 after. 67 cards are newly refused, none
newly admitted, and 4 are newly tagged `asPlayed` (False Resonance's
basic line, I am Legion's [dai][obf] lines, Iron Heart and
Pseudo-Blindness). The 13 cards with a self-limit stay admitted, now
with their limits. The newly refused cards, by reason:

| Reason | Cards |
| --- | --- |
| Take control of a minion or card | 13 |
| Puts a card into play | 10 |
| A non-combat card that starts a combat | 6 |
| Moves a card between minions (Fleecing the Gaje, Nod, Rave, Redistribution, Sacrificial Lamb, Shadow of Taint) | 6 |
| Out of torpor (Healing Touch, Root of Vitality, Sense Vitality, Warding the Beast) | 4 |
| A minion to the uncontrolled region | 3 |
| Counters on a minion | 3 |
| A research area | 2 |
| A title change | 2 |
| A further action | 2 |
| Back into a crypt | 2 |
| A reveal from a crypt (Mesu Bedshet, Recruitment Exercise) | 2 |
| A look at a library | 2 |
| The card an action was announced with | 2 |
| A cancel outside an action (Scry, Touch of Clarity) | 2 |
| Removes a minion from the game (Chair of Hades) | 1 |
| A Discipline grant (Gestalt) | 1 |
| Advanced (Gift of Experience) | 1 |
| Burns a vampire in an uncontrolled region (Might of the Camarilla) | 1 |
| A blood hunt referendum (Veles' Hunt) | 1 |
| A hunt (Vulture's Buffet) | 1 |

**Found while building:**

- **An engine defect, built cards too.** A not-block penalty
  (Forced Awakening's) burned blood from a minion that had already left
  play, and `BloodBurned` threw. The 100-seed hand fuzz found it (seed
  63). `resolveActionInner` now emits it only when `findMinion` finds
  the minion; a regression test fails without the fix.
- **A card's playing minion can leave play before the card resolves**
  (fuzz seed 39: a wake resolving for a minion burned in its as-played
  window). The rulebook is silent; answer 1 covers actions only (p. 27).
  Until the owner rules, `hand:burn` isn't offered for a minion whose
  card is still being played; `hand:torpor` still is. **Owner question.**
- **A hand card is in the ash heap during its own window** (p. 8), and its
  replacement is already drawn (p. 7), so the move tool lists the card
  itself. The tests assert it.
- **The hand fuzz's standing seeds are now 8**, not 6: with the new
  defs, seeds 1–6 no longer played the polling card. The fuzz now also
  checks every limit from the log on its own and asserts that a `limit`
  refusal was reached at least once.
- **0.12.35's first "Not fixed" item, the self-limits, is fixed** (item 7).

**Not fixed:**

- Effects another player chooses (Celestial Harmony, Reinforcements,
  Pandora's Whisper's draws for the others, the Malkavian games): the
  card's player applies them by hand.
- "Burn the Edge to …" as a cost isn't gated.
- `hand:cancel` relies on the player for what the card names and for
  refunds ("its cost is not paid").
- Delayed and conditional later effects (The Art of Memory's "If the
  action is successful", Reinforcements' "even if it fails") are applied
  by hand when they happen.
- Tajdid's Blood Curse rule: the card is played and limited, and its
  lasting effect is the players' to honour.
- No path exists for uncontrolled to crypt, minion to uncontrolled, hand
  to out of the game, a private look at a library, or a crypt reveal, so
  cards that need them are refused.
- The uncontrolled-blood tool (`hand:blood:<uncontrolled card>:±1`) goes
  beyond this section's table; it uses the existing blood events.

### 9.5 Steps 4–7 plan, mapped (for owner review)

Mapped from `engine.ts`, `compile.ts`, `handlers.ts`, `state.ts`,
`wire.ts`, `src/ui/decks.ts`, `src/ui/cardinfo.ts`,
`scripts/build-registry.mts` and the catalogue on December 6, 2026. The
catalogue holds 239 unbuilt library cards with the Combat type, 97
Equipment, 24 Retainer and 18 Event, and 1,469 unbuilt crypt cards, 65
of them advanced.

**Faults in §5, §6, §7, §9 and "The play count", each found in the
code:**

1. **§6 offers a hand combat card "at every combat decision".** Two
   combat steps open only when someone can play in them.
   `combat.damageResolution` is deck-gated: it asks a seat only when
   `seatCouldPlayIn` finds a card for it, and a hand card that declares
   no window is never in the index. So a hand prevention card can't be
   played at the one step where damage is prevented.
   `combat.beforeResolution` opens when any seat has an option there
   (`openBeforeResolution`), so a hand card offered at every step would
   open it twice a round, every round, the cost that step's recorded
   deviation exists to avoid. And "its player picks the moment" lets a
   card that prints "before range is determined" be played at the press
   step, where the engine places nothing.
2. **§6 opens the hand window "when strikes resolve … in place of
   computing its damage".** `resolveStrikes` resolves both strikes in
   one pass: it computes each with `strikeDamageOf`, sorts the pending
   damage at the end, and moves to `damageResolution`. p. 30: "Strike
   resolution occurs simultaneously, except for a few special cases". A
   choice frame raised mid-pass would have to stop the pass and resume
   it, which is a new combat step in all but name, the thing §8 says the
   window avoids. And `pushPendingDamage` is a private engine method
   that no `EngineOps` reaches.
3. **§6's credits are "checked at build time".** They're checked now,
   and every one exists: maneuver (`maneuverCredits`,
   `ops.grantManeuverCreditTo`), press (`presses`,
   `ops.grantCombatPressToMinion`), additional strike
   (`additionalStrikes`, `ops.grantAdditionalStrikeTo(minion, count,
   limited)`), strength for the round or the combat
   (`strengthBonusRound` and `strengthBonus`, `ops.addRoundStrengthTo`
   and `ops.addCombatStrengthTo`), prevention (`ops.preventDamage(play,
   amount)` for a combatant's card, `ops.preventDamageFor(minion,
   amount)` from outside), first strike (`ops.grantFirstStrike`), range
   (`ops.setCombatRange`) and ending a combat
   (`ops.endCombatFromOutside`, which still runs End of Round). Damage
   and aggravated damage aren't credits: a strike's damage enters only
   through `pushPendingDamage`, so they can't be window tools.
4. **§5 and §7 say a crypt card's def "rides into the game with the
   deck".** It doesn't. `DeckList.crypt` holds `{ id }` only, and
   `makeVampire` reads every vampire through `importCryptCard(v.id)`,
   which looks the id up in the registry and throws for any other. §9.1
   found the same for library cards and built `DeckList.handCards`. A
   vampire needs its own path.
5. **§7 builds the def "from the catalogue: capacity, disciplines and
   their levels, clan, sect, title and group".** `CryptCardDef` has no
   sect or title field. `importCryptCard` parses both, plus `titleCity`
   and `path`, from the first clause of the card text, and that parse is
   what gives a title its votes and a city its title contest. The
   catalogue keeps sect and title as separate fields and Discipline
   levels in `levels`, so a def built from the catalogue and a vampire
   built from the registry would read the same card two ways.
6. **§7 marks "a vampire from a clan that isn't open".** The registry's
   line isn't the clan. `widenedCrypt` admits a vampire only when its
   clan's group is open AND it's whole, so an open clan's vampire with
   an unbuilt ability isn't in the registry either. The line is "not in
   the registry".
7. **§7's `act:hand:<vampire>` breaks the option-id convention.** A
   built crypt action is `act:<VampireName>:<cardId>:<what>:<actor>`
   (Theo Bell, Nathaniel Bordruff), so `act:hand:` reads as a card named
   "hand". A built crypt ability is `ability:<VampireName>:…` (Kalinda).
8. **§7 leaves advanced vampires to "if merging works from the def
   alone".** (Out of date since December 24, 2026: the merge is on p. 37 of
   the rulebook, and it's built for cards played by hand too. See
   `docs/hand-play-merge-design.md`.) Merging doesn't exist: the engine has no merge transfer,
   and no advanced vampire is in the registry (0 of 316 crypt cards).
   The V5 rulebook, p. 6, says only that an advanced card "is a vampire
   card in all respects, so it can be influenced in the normal manner".
   The merge rule, 4 transfers and 1 pool, is in the VEKN online
   rulebook, not in V5. That's owner question 6, not a build-time check.
9. **`cryptSelfEntry` reads the shared registry.** A vampire's ability
   entry is attached at the deal by `cryptSelfEntry` in `decks.ts`,
   which reads the module's `registryHandlers`, not the per-game
   registry from `registryFor`. A hand vampire's handler would exist and
   its entry wouldn't.
10. **§9 step 6 puts permanents in play "with no automatic rules".**
    p. 20: "An equipment card is brought into play with an equip
    action", and a retainer "with the employ retainer action". pp. 21–22
    make both undirected at +1 stealth, and say a retainer "receives
    blood counters from the blood bank to represent its life". So a hand
    equipment card is an action with an actor, and a hand retainer has
    life that combat damages. "No automatic rules" would deal a retainer
    that can't be hurt and a weapon that can't strike.
11. **"The play count" counts which vampires "were dealt".** On a shared
    table, the host's browser holds every deck. Counting what was dealt
    would record other players' crypts, which `results.ts` refuses on
    principle: "A LABEL, never the list: what is in a deck is its
    owner's business".

**The corrected plan.** No new event type is needed in steps 4 to 7:
each step reuses an event that already declares its sight
(`HandToolUsed`, `PermanentEnteredPlay`, `VampireEnteredPlay`,
`RetainerLifeBurned`). If the build finds it needs one, the new event
declares its sight in `EVENT_SIGHT`, which won't compile until it does.

#### Step 4: combat cards by hand

1. **The window comes from the card.** Each combat mode gets
   `combatWindow?`, one of the `combat.*` window ids. `handCardDef`
   reads a printed timing clause first ("before range is determined"
   gives `combat.beforeRange`, "at the end of the round" gives
   `combat.endOfRound`). Otherwise it reads the shape the way
   `combatWindowFor` maps built effects: a "Strike:" line or "additional
   strike" gives `combat.chooseStrike`, "maneuver" gives `combat.range`,
   "press" gives `combat.press`, "prevent" gives
   `combat.damageResolution`, and a strength or damage bonus gives
   `combat.beforeRange`. A rough count finds 36 of the 239 naming none
   of these. They're refused (owner question 4).
2. **One compile path.** `handSpecFor` builds `cardType: "combat"` with
   one effect, `{ kind: "handCombat", window }`, and `combatWindowFor`
   gets one case returning its window. That case makes
   `deckGatedWindowsOf` index the hand card at `combat.damageResolution`
   in the per-game registry, so the gated step opens for a seat that
   could hold the card, by name, as for a built prevention card. The
   rest is §1: cost, Discipline level, and "is this minion a combatant".
3. **A strike by hand is chosen by hand, and resolved by the engine.** A
   "Strike:" mode is played at `combat.chooseStrike` as the combatant's
   strike (p. 30: "the acting minion first, then their opponent"). Its
   hand window opens while the card's play frame is live and offers
   strike tools: damage ±1, aggravated, ranged, first strike, dodge,
   combat ends and steal blood ±1. **Done** calls
   `ops.chooseCardStrike(play, params)`; `CardStrikeParams` already has
   `damage`, `ranged`, `aggravated`, `firstStrike`, `dodge`,
   `combatEnds` and `stealBlood`. `resolveStrikes` then resolves the
   strike as it resolves a weapon's fixed-damage strike: `strikeDamageOf`,
   p. 33's hand strike "at close range", p. 34's first strike order, the
   dodge and the prevention step all run unchanged. **No new combat step
   is added, so §8's "three places don't change" holds for this plan.**
4. **Credit tools** in a combat card's window, each through the op in
   fault 3: `hand:maneuver`, `hand:press`, `hand:strikes:+1`,
   `hand:strength:+1:round` and `:combat`, `hand:prevent:+1` (only in
   `combat.damageResolution`, and only while damage is pending on that
   minion), `hand:firststrike`, `hand:range:close` and `:long` (only in
   `combat.beforeRange`), and `hand:endcombat`. Damage outside a strike
   ("inflict 1 damage") goes through
   `ops.applyEnvironmentalDamage(minion, amount, aggravated)`. The
   engine still decides whether a credit can be used.
5. **Events.** Every tool logs `HandToolUsed`, which is public, and a
   combat card is played face up. The new tools add values to
   `HandTool` only, so `EVENT_SIGHT` gains no row.
6. **A non-combat card that starts a combat** ("enter combat with a
   ready minion") is the built rush shape (`hand-rush-design.md`). It's
   admitted with step 4 as a rush, its target chosen at announcement
   (p. 25), as part of owner question 4.

Tests:

- A hand strike that isn't ranged deals nothing at long range.
- A first-strike hand strike resolves before a normal one.
- A dodge against a hand strike cancels it.
- A hand prevention card opens `combat.damageResolution` for its holder,
  and not for a seat without one.
- A card that prints "before range" isn't offered at the press step.
- A combat card that names no window is refused, with a reason.
- `CombatStep` keeps its members, so `settleCombat`, `combatDecision`
  and `applyCombatPass` need no change.

**BUILT 0.12.37.** As planned, with owner answer 4 and these details
settled at build time:

- **The reader is an allow-list** (`readCombatCard` in
  `src/ui/handcards.ts`). Every sentence of a combat line must be a known
  timing (`COMBAT_TIMING`, exact sentences), a self-limit ("A vampire can
  play only one X each combat"), "Grapple.", a "Requires" sentence, a
  strike `STRIKE_CORE` and the tools can shape (hand strike at +N,
  N[R] damage, dodge, combat ends, steal N blood) with its riders, or one
  of `SHAPES`. Anything else is refused, quoting the sentence. A line
  whose timing and shape name two different steps is refused, and so is
  "Maneuver or press" beside anything else. A line with no step-naming
  shape (strength, first strike, combat ends) plays in the card's timing,
  or before range when the card prints none, where the built cards of
  those shapes play.
- **Timing tags** read by the built gates: `longRange`, `closeRange`,
  `firstRound`, `notFirstRound`, and the at-superior once-per-round and
  once-per-combat limits. They go into the mode's `usable`, which
  `compileCombatCard` reads from modes only. `spec.combatLimit` carries
  "only one X each round/combat".
- **The window opens after the card resolves**, on top of the combat
  frame, so the combat waits for Done. `handCombatRefusal` in
  `compile.ts` gives each step's gate: a strike only while the side's
  strike is unchosen; the range and press steps only for the side being
  asked, under `maneuverBarred` and the moving Discipline rule; prevention
  only while damage is pending on that minion and not barred to the
  card's Disciplines. Each refusal has its reason.
- **The strike** is shaped in the window (`strike:kind:*`,
  `strike:amount:±1`, `strike:ranged`, `strike:aggravated`,
  `strike:first`) and submitted at Done through `ops.chooseCardStrike`,
  with a rebuilt play frame. Only a hand strike is offered under
  `handStrikesOnly`, and "combat ends" is not offered where
  `barsCombatEnds` holds. Nothing in `resolveStrikes` changed.
- **Damage is not a tool.** Plan item 4's `applyEnvironmentalDamage` was
  dropped, so a card that inflicts damage outside its strike is refused.
  `combat.endOfRound` is not a hand window either: no tool acts at the
  end of a round, so "at the end of a round" cards are refused.
- **A rush** (`readRush`): "Ⓓ Enter combat with <terms>." is read into
  `HandRush`, mapped by `actionEffects` to the built `actionEnterCombat`
  with its riders ("an optional maneuver/press in that combat"). The
  terms `rushTargetOk` reads: locked, older, and the new `youngerOnly`
  (Sense Death [ani]), plus "controlled by another Methuselah". A rush
  that does more than enter combat is refused.
- **Still refused by type:** Action Modifier/Combat (20), Combat/Reaction
  (11) and Action/Combat (4). Their two halves play in different frames.
- **The player applies the card's numbers and riders.** For example,
  "Maneuver, only usable to get to long range" and "a press, only usable
  to end combat" are kept by the player, as printed amounts are. "With an
  optional press" is this round's (`press`); a press for the combat
  (`pressCombat`) is offered only when the card prints one, such as "this
  combat" or "each combat" (`PRESS_ALL_COMBAT`, §9.5 answer 11, 0.12.38).
- **Answer 8 is built in the same pass:** `cardPlayerGone` in
  `resolveCardPlay` (beside `actorGone`, one `leftPlay`) fails every card
  whose playing minion has left play. It emits `CardFailed` (public),
  leaves the cost paid and files the card. `hand:burn` is offered again
  for a minion whose own card is still being played.

Admitted: 176 → 194 (Combat 0 → 16; Action 70 → 72, Nose of the Hound
and Sense Death). The hand fuzz has seven combat and rush defs and ten
standing seeds.

**Engine defect found by the wide hand fuzz** (seeds 61 and 90 of 100):
a rescue whose torpid TARGET had left play during the action threw on
`LeftTorpor` (and on the victim's share of the cost). The victim's events
now need the victim; the actor's share is still paid. **Answered**
(§9.5 answer 10): a rescue whose target has left play still costs its
actor, on the rush fizzle reading [LSJ 20070411].

#### Step 5: unbuilt vampires

1. **A def that rides with the deck.** `state.ts` gets `HandVampireDef`:
   `id`, `name`, `clan`, `capacity`, `group`, `disciplines` (lowercase
   codes to `"basic" | "superior"`, the shape `importCryptCard`
   returns), `sect`, `title`, `titleCity?`, `path?`, `text` and
   `image?`. `DeckList.handVampires?` carries one per id, and
   `GameState.handPlay` gains `vampires`, keyed by KRCG id, beside
   `cards`.
2. **One parse.** The sect, title, city and path parse inside
   `importCryptCard` becomes a pure `readCryptClause(cardText)`, called
   by `importCryptCard` and by a new `handVampireDef(card)` in
   `src/ui/handcards.ts`. One question asked in two places will drift.
3. **The deal.** `makeVampire` takes a lookup that reads the registry
   first and `state.handPlay.vampires` second, so a def never shadows a
   registry vampire. `cryptSelfEntry` is handed the per-game registry
   (fault 9).
4. **The gate.** On an Any card table only, `importDeck` builds a
   `HandVampireDef` for a crypt id the registry lacks, as it builds a
   `HandCardDef` today. A Whole cards only table still reports and
   refuses the vampire. The registry, `widenedCrypt`,
   `config/crypt-groups.json` and `no-partial-cards.test.ts` don't
   change, because nothing enters the registry. `buildTable` refuses a
   bot seat whose deck has `handVampires`, as it does for `handCards`.
   Refused: an advanced vampire until owner question 6 is answered, and
   a Laibon one (the engine has no Laibon sect, as `widenedCrypt`'s
   `excludeSects` already says).
5. **Abilities.** `registryFor` adds one crypt handler per hand vampire,
   under the vampire's own name. It offers
   `ability:<Vampire>:<vampireId>:hand`, which opens the hand window for
   its controller, latched once per window (§2), wherever a built crypt
   `ability:` is offered. When the text prints an action ("+1 stealth
   action", "Ⓓ"), it also offers
   `act:<Vampire>:<vampireId>:hand:<vampireId>`, announced like a
   hand-played action: printed stealth or a chosen seat, the vampire
   locks, blocks run, and success opens the window. Each use logs
   `HandToolUsed` with a new `HandTool` value, `"use"`.
6. **Hidden information.** A vampire in a crypt or an uncontrolled
   region is face down. `wireState` sends a viewer a vampire def only
   when that vampire's name is already in what the viewer is sent, the
   `handPlaySeenIn` rule. A peer needs the def for the screen only,
   because the vampire's `MinionState` already carries its clan, sect,
   title, capacity and Disciplines.

Tests:

- A hand vampire's title gives its votes, and its city contests a
  built prince of the same city.
- A peer is sent no def for a vampire in another seat's crypt or
  uncontrolled region, and is sent it once the vampire is in play.
- A Whole cards only table refuses the deck an Any card table deals.
- A bot seat can't take the deck.
- A vampire with no ability text gets no `ability:` or `act:` option,
  and one with no printed action gets no `act:`.
- A vampire whose id is in the registry is read from the registry.

**Step 5 BUILT (0.12.46).** As planned above, with these readings:
- `handVampireDef` admits **1,023 of the 1,469** vampires the registry
  lacks. Refused: 103 for a trait the engine doesn't model (Red List,
  Infernal, Blood cursed and the like), 83 Laibon, 45 for a clause
  that loosens a rule with no engine rule to apply it, 41 for a "1
  vote" or "2 votes" title (no `VampireTitle` holds one), plus two
  printed actions, an action of a kind a plain action can't keep, and
  the effects no tool applies.
- Hand size is read in the shapes the built `conditional` static
  spells: "+N hand size.", "While X is ready, you get +N hand size.",
  "If X is ready, your hand size is increased by N." Any other hand
  size sentence is refused. A Unicode name matches (André the
  Manipulator was missed by `[A-Z][\w'-]+`).
- **Two refusals the tests found.** A clause that changes what the
  engine does by itself can't be honoured by declining a move:
  "you do not replace cards" (Hagar Stone, Skidmark), "cannot be
  contested", "cannot receive any title", "cannot have a haven",
  "do not affect her", "do not lock", "does not burn blood to pay".
  And a "cannot" whose subject isn't the vampire ("Princes cannot block
  Ellison", "Minions in combat with her cannot press") restricts an
  opponent with no bar (answer 5). Both are refused. A "cannot" whose
  subject is the vampire's own name or a pronoun ("Gillian cannot
  perform political actions", "He cannot use cards requiring
  Celerity") tightens the vampire, and the table honours it by
  declining the move, so it is dealt. 28 vampires left the pool.
- A vampire's other lasting effects (+1 bleed, "does not unlock as
  normal") are honoured through `hand:use` and the tools. Its printed
  action's cost is enforced by the engine (p. 27, paid on success).

#### Step 6: permanents by hand

1. **Equipment and retainers are actions** (fault 10): an equip or
   employ action, undirected at +1 stealth (pp. 21–22). On success, the
   card goes on the acting minion through `PermanentEnteredPlay`. A
   retainer's life is read from its first line ("Retainer with 1 life",
   "Ghoul with 1 life") into the def and passed as the event's `life`,
   so combat damages it and it burns at 0. Allies stay out (§8).
2. **Locations, events and masters that stay in play** enter through the
   same event with `attachedTo: null`, from the master path or the built
   `event` branch.
3. **`hand:use`** on each hand permanent opens its window, latched once
   per window (§2). A weapon offers a step 4 strike at
   `combat.chooseStrike`, with the same strike tools.
4. **The 58 cards step 3 refused as staying in play** come back through
   this path, each checked against the gap 4 refusals.
5. **The move tool** is already built by gap 4.

Tests: a hand equipment card is played only as an action by a ready
minion and goes on the actor; a hand retainer takes combat damage and
burns at 0 life; `hand:use` is offered once per window and not again in
the same window (the Shilmulo Tarot bug); a weapon's hand strike passes
step 4's tests.

#### Step 7: the play count (BUILT, 0.12.63)

1. **What's counted:** only what the browser's own view shows (fault
   11): a `CardPlayed` whose name is in `state.handPlay.cards`, and a
   `VampireEnteredPlay` for a hand vampire, both public, plus the
   viewer's own deck. A peer counts from the wire state it's sent, so it
   can't count more than it saw.

   **As built**, vampires are counted from where they are at game end,
   not from `VampireEnteredPlay`: the event carries only a minion id,
   and a burned vampire's id no longer names it. So a hand vampire
   counts once per copy face up in play or torpor, in any ash heap (the
   one fully public zone, p. 16), or in the viewer's OWN uncontrolled
   region ("plus the viewer's own deck"). Another seat's uncontrolled
   region and every crypt are left out. A vampire removed from the game
   is missed, which undercounts and never leaks. A library card counts
   once per `CardPlayed`. Counts are keyed by printed name, the key a
   `HandCardDef` has. They are saved when the player saves the result,
   as results are. `tests/ui/handcounts.test.ts` checks that a peer's
   masked view (`redactFor`) counts exactly what the host counts for
   that seat.
2. **Where:** a new `src/ui/handcounts.ts`, with a pure
   `handPlaysIn(state, viewer)` and guarded `loadHandCounts` and
   `recordHandCounts` under `vtes-hand-play-counts`, called at game end
   beside `recordResult` in `shell.ts`, as results are. The `vtes-`
   prefix puts the key in backups, and `tests/ui/backup.test.ts`
   enforces the prefix.
3. **The Deck Builder:** `SortKey` gains `"handPlays"`, ranked through
   `searchCards`'s existing `rank` callback, the path the norm sorts
   use. It's offered only when the store holds a count. The count shows
   beside the **Not in the player** badge, on unbuilt cards only.

Tests: a peer's count never includes a card another seat never
revealed; a built card has no count; the sort is absent with an empty
store.

#### Owner questions

Only what the rules and the code can't settle:

1. **The actor leaves play before its action resolves** (gap 5). p. 27:
   "If the action is successful (all block attempts were unsuccessful),
   then the cost of the action is paid and the effects of the successful
   action take place." Nothing covers an actor who is gone. Keep the
   engine's answer (successful, pool cost paid, blood cost not, a bleed
   worth 0, no Edge) as one rule for built and hand actions?
   **Recommended: yes.**
2. **Starting stealth from the printed line** (gap 1). p. 24: "Unless
   otherwise noted on the card, these actions are at 0 stealth." Read
   "+N stealth action" into the def as part of the card's outside, like
   its cost, and withdraw §9.2 finding 2? **Recommended: yes.** It's
   what p. 24 says, and the stealth tool can't do it.
3. **Printed timing read into the def, and an unknown timing sentence
   refused** (gap 1). This reads more of the card than §0's "outside",
   but each tag maps to a rule the engine already enforces for built
   cards. **Recommended: yes.**
4. **Combat timing from the printed shape** (step 4), in place of §6's
   "the player picks the moment", with a combat card that names no
   window refused (36 of 239), and "enter combat with" played as a
   rush. **Recommended: yes.**
5. **Lasting effects that loosen an engine gate** (gap 4, steps 5 and
   6). A card that tightens ("cannot block", "−1 intercept") can be
   honoured by the table, because a player can always decline a move
   the engine offers. A card that loosens ("can block even if locked",
   "+1 hand size", "cannot be blocked") can't be, because the engine
   never offers the move. Refuse library cards that print a loosening
   effect? **Recommended: yes for library cards, since a deck can swap
   the card. For vampires, deal them and name the clause on the card as
   one the table can't play, since you chose "any vampire".**
6. **Advanced vampires** (step 5). The V5 rulebook, p. 6: "The advanced
   card is a vampire card in all respects, so it can be influenced in
   the normal manner." It has no merge rule, and the engine has no
   merge. Deal advanced vampires as plain vampires, with no merge
   offered and their merged text never applying, or refuse them?
   **Recommended: deal them as plain vampires, which follows the V5
   rulebook as written.**

**Answered December 6, 2026:**

1. **Not as recommended: the action FAILS.** An action whose acting
   minion has left play by resolution is unsuccessful, and no effect
   takes place. A cost already paid before the minion left stays paid;
   nothing is refunded. This is one rule for built and hand actions, so
   it changes built cards too. It doesn't touch the [ANK 20220218]
   fizzle, whose actor is still in play (it only left torpor).
2. **As recommended:** starting stealth comes from the printed "+N
   stealth action", 0 otherwise (p. 24); §9.2 finding 2 is withdrawn.
3. **As recommended:** printed timing is read into the def and enforced
   through the built rules; an unknown timing sentence is refused.
4. **As recommended:** a combat card's window comes from its printed
   shape; one that names none is refused; "enter combat with" is a rush.
5. **Re-asked after a survey, then: read and enforce, refuse the rest.**
   (The first answer, "refuse vampires too", was not what the owner
   meant.) The survey (regex over the text, so counts are approximate):
   of the 367 dealable library cards, 9 loosen a gate — hand size 3,
   doesn't lock 2, plays as though 2, ignores a requirement 2; of the
   1,449 unbuilt vampires, 68 do — +1 hand size 43, plays as though 12,
   +1 master phase action 5, +1 transfer 4, doesn't lock 4, and three
   one-offs (Helena blocking while locked, Anneke blocking for other
   Methuselahs, Darius Styx ignoring a requirement). A clause that
   matches a rule the engine already has for built cards (the hand-size
   static, `asThoughGrants`, the master-action and transfer grants, the
   doesn't-lock rule, pay-to-unlock) is read into the def and ENFORCED
   by the engine, as stealth and timing are. A card whose clause has no
   such rule is refused, library or crypt.
   **And a restriction on an OPPONENT** ("cannot be blocked", "minions
   cannot block this vampire": 23 library cards, 5 vampires) is read into
   the def and enforced through the engine's existing block bars where
   one fits, so a bot is bound as a person is; a card with no matching
   bar is refused. Which bars exist is checked first, at build time.
6. **As recommended:** advanced vampires are dealt as plain vampires,
   with no merge. (Replaced on December 24, 2026: page 37 has a merge
   rule, so they can merge. See `docs/hand-play-merge-design.md`.)
7. **Self-limits (asked December 7, 2026, after 0.12.35):** the 14 hand
   cards that limit their own plays ("only one X each turn", once per
   game) have those limits ENFORCED through the rules built cards use
   (`oncePerAction`, `oncePerUnlockPhase` and the like), not refused.
8. **A card whose playing minion leaves play before it resolves (owner,
   December 7, 2026):** the same as answer 1, for EVERY card, not only
   actions. The card fails and has no effect; a cost already paid stays
   paid. Built and hand cards alike. "A cost already paid" never
   includes an ACTION's own cost: p. 26 says it "is only paid if the
   action succeeds", and the engine pays it at resolution, so a failed
   action pays none. What stays paid is an action modifier's, a
   reaction's, a combat card's or a toll's, which p. 26 says "are always
   paid when the cards are played" (re-checked against p. 16 and p. 26,
   December 7, 2026; no ruling changed).
9. **p. 16, confirmed (December 7, 2026):** a cancelled ACTION card "can
   be played again", so it doesn't spend its own limit; any other
   cancelled card "is still considered played" and does.
10. **A rescue whose target has left play (owner, December 7, 2026):**
    the rescuer still pays its share, as built, on the rush fizzle
    reading [LSJ 20070411].
11. **"With an optional press" (owner, December 7, 2026):** this round
    only. The hand tools stop offering the rest-of-combat press.
12. **Secure Haven (owner, December 7, 2026):** it protects its vampire
    from the rushes that Blood Hunt, Haven Uncovered and Vendetta grant,
    as from any other rush.
13. **Vendetta on any minion (owner, December 7, 2026, changed the same
    day):** every minion holding Vendetta gets its rush, an ally
    included, though the card prints "this vampire". An owner exception
    to the card's-own-word rule, like Mistaken Identity's admission.
14. **Action tolls (owner, December 7, 2026):** charged AFTER the
    announcement. p. 25 makes the lock part of the announcement; p. 26
    says the action's own cost is paid only on success, so a toll is a
    consequence of the announcement, not part of it. This fixes main fuzz
    seed 17 and wave 134's seed 88 without relaxing the check.
15. **Scope (owner, December 7, 2026):** finishing hand play includes
    teaching the timing reader the 81 refused sentences, and steps 5–7
    are built as planned here. Meia Lua 8.1–8.2 may use KRCG's rulings
    text: the owner confirmed KRCG's permission covers it.

### 9.6 The timing reader, widened (design, December 7, 2026: for owner review)

Answer 15 asks to teach the reader the refused timing sentences before
the Meia Lua work. Counted over the unbuilt library cards at 0.12.38
(the catalogue's `status` is not `playable`), **83 cards are refused
for timing, across 81 different sentences**. Only Cunctator Motion and
High Stakes, and Mental Maze and Voice of Madness, share a sentence.
So the reader can't learn them as a list of exact sentences, as §9.4
gap 2 did. Each new sentence needs a rule the engine enforces, and
almost none of those rules exist yet. A sentence that maps onto an
existing rule (Walk of Caine's "as a bleed action is announced", for
example) belongs to a card that another gate refuses anyway.

**The proposal: a few rules that take parameters, read by a small
grammar, built pattern by pattern.** Each pattern is one new
`UsabilityRule` with a parameter, enforced for built and hand cards
alike, so a later card wave uses it too:

| Pattern | What it reads | Cards (about) | Examples |
|---|---|---|---|
| A. Who is acting, bleeding or blocking | A filter on that minion: younger, ally or younger, sect, clan, not anarch, not Black Hand, has or lacks a Discipline | 19 | Sense the Sin, Mole's Tunneling, Truth in Ink, Rooftop Shadow, Mental Maze |
| B. What kind of action | Directed or undirected, and bleed, hunt, equip, political, employ or recruit, as the action is announced or during it | 14 | Soar, Din of the Damned, Smoke and Mirrors, Hag's Wrinkles, Ophidian Gaze |
| C. Your minion's block | "If a minion you control blocks", "if an ally you control is blocked", "not by a blocking minion" | 9 | Shilmulo Deception, Malleable Visage, Peacemaker, Babble |
| D. Entering or after combat | "About to enter combat with an ally", "after a combat involving this vampire and …" | 9 | Gift of Sleep, Legacy of Power, Hidden Lurker, Transfusion |
| E. A success payoff | "When this vampire successfully bleeds", "…hunts", "…equips with a weapon" | 9 | Scrying of Secrets, Wanderer's Counsel, Gift of Bellona |
| F. The board | You control the Edge, a card is contested, a crypt is empty, an ally was burned since your last turn | 8 | Patsy, Praxis Solomon, Petra Resonance, Resurrection |
| G. Who may play it | In torpor, a locked vampire in torpor, a named clan or title, "acting or not" | 8 | Resume the Coil, Movement of the Slow Body, Edge of the World |
| H. Out of scope | Ante, which the rules no longer use; sentences that join three conditions with "or" | 5 | Cunctator Motion, High Stakes, Promise of 1528 |

**Cost and order.** A and B are filters on the action frame and its
actor, so they're the cheapest; I recommend building them first. C and
G follow the block and torpor rules that already exist. D, E and F each
touch their own step, so they're closer to a card wave each. A card
still passes every other gate after its timing is read, so the number
admitted is lower than the table's counts: a card stays refused for its
effect if no tool applies it.

**Owner questions:**
1. Build patterns A–G in that order, one version each, before step 5?
   Or build A and B now, and leave C–G for the card-wave session?
2. Pattern H: keep the ante cards and the three-way "or" sentences
   refused?

**Answered (owner, December 7, 2026):** (1) build all of A–G now, one
version each, in that order, before step 5. (2) Pattern H stays refused.

**Pattern A BUILT (0.12.39).** `CardMode.actingIf` and `blockerIf`, both
a `PartyCondition`, asked by `partyRefusal` once per candidate and mode in
the modifier and reaction compiler, so built cards can use them too.
"Younger" compares with the minion playing the card (p. 5). A bar ("NOT
usable if the blocking minion is an older vampire") carries `ifAny`, so it
holds with no block attempt. The hand reader maps each sentence to tags in
`HAND_TIMING_RULES`, whose `acting` / `blocker` conditions merge per mode.
Admitted 194 → 205.

**Pattern B BUILT (0.12.40).** `CardMode.actionIf`, an `ActionCondition`:
the action's sort (bleed and hunt by kind, political by the frame's flag,
equip / recruit / employ by the announcing card's type, p. 21–24),
directed or not, aimed at a minion or location you control, the
announcing card's sub-types, and what it requires. Admitted 205 → 217.
Tests: `tests/cards/hand-play-party.test.ts`, each with its negative.

**Pattern C BUILT (0.12.41).** Your minion's block:

- `notByBlocker` on the mode: refused for the minion attempting the
  block on this action. Before the attempt, that minion isn't a blocker.
- The `asAnnouncedOrBlockAttempt` rule: as announced (the one
  `asAnnouncedOpen`), or while any minion attempts to block this action.
  Nightshades' superior line reads "…but usable if a minion attempts to
  block" as this rule. A plain as-announced card is still closed then.
- "A vampire who successfully blocks" maps to `afterBlockResolution`
  plus `byVampire`, offered in the block combat's `combat.beforeRange`
  window only. Two fixes to the built branch came with it: the per-mode
  action loop now skips every `afterBlockResolution` mode (it was
  reachable from the action windows by a mode-level tag), and the branch
  returns every passing mode with mode-level `byVampire` and `actingIf`,
  where it took only the first. "Blocks an ally or younger vampire" is
  that `actingIf`.

Admitted 217 → 223. Still refused here: Malleable Visage (an ally of
yours is blocked), Shilmulo Deception, Make an Example and Eyes of the
Dead; Set's Call and Day Operation pass timing and stop at their effects.

**Pattern D BUILT (0.12.42).** Entering combat:

- The `aboutToEnterCombat` rule and `CardMode.opposingIf`: "this
  vampire is about to enter combat with …" is the open block attempt,
  the same moment `endAction` already uses (`end-action-design.md`).
  Only the actor or the blocker plays it, and the other one must meet
  `opposingIf` (Gift of Sleep: an ally).
- **A built card was wrong:** Obedience had `usable: []`, so any
  reacting minion could play it on any block attempt, blocking or not,
  against an older actor too. It now carries the rule, with
  `opposingIf: { vampire, younger }`. Two negatives in
  `tests/cards/end-action.test.ts`.
- The `whenYourVampireEntersCombat` rule (Legacy of Power): its own
  branch in `combat.beforeRange`, round 1, any combat, a reaction by a
  ready unlocked minion of yours outside the combat while a vampire of
  yours is in it. The action windows refuse it, as they refuse
  `afterBlockResolution`.
- A non-combat hand card played in a combat by a minion outside it gets
  one combat tool, "combat ends", when that combat is the innermost
  frame.

Admitted 223 → 225. Still refused, for effects no tool applies or a
window the engine doesn't have: Hidden Lurker and Follow the Alpha
(start a new combat), Pocket Out of Time superior (a lasting new-combat
rule), Transfusion superior (counters and a steal), Winged Second (a
strike from outside the combat), Provision of the Silsila (contracts),
Momentary Delay (counts rounds and blood lost this action) and Cardinal
Sin: Insubordination. "After a combat involving this vampire" needs a
window after EVERY combat, and the engine opens one only after a block
combat (`action.afterBlockCombat`); building it for a rush's combat too
is a card-wave job, not a reader one.

The hand-play fuzz walker now tries a tool family no seed has used yet
before a random one: each new option shifts the walk, and `pressCombat`
fell out of the coverage that way twice. Sixty seeds pass.

**Pattern E BUILT (0.12.43).** Success payoffs need no new rule: they
are the actor's after-resolution window (`afterResolutionByActor`) with
`ifBleedSucceeded`, or `ifActionSucceeded` plus `actionIf` hunt. New
sentences: "on a successful bleed", "when this vampire successfully
bleeds a Methuselah", "when this Akunanse successfully hunts" (the
`afterSuccessfulHunt` tag). Admitted 225 → 226 (Dirty Little Secrets).

**A hole the reader had:** Scrying of Secrets' "Look at the next 7
cards in that Methuselah's library" matched no no-tool sentence, so the
card passed the moment its timing could be read, with no tool to look at
a library. The look rule now covers "the next N cards". Still refused:
Scrying of Secrets (that look), Wanderer's Counsel (a line marked one way
needs its Disciplines), Gift of Bellona (hand size, equipping from the
hand), Follow the Blood (starts a combat), and Foul Blood, Final
Loosening and Touch of Pain, whose sentences join two windows ("a bleed
against you is successful or a referendum passes") or change an amount
the engine has no tool for ("-1 hunt", "would gain 1 or more blood").

**Pattern F (0.12.44): no card to build it for.** Seven of the eight
cards are Actions, Political Actions or Masters, and each stops at an
effect after its board condition: Patsy (a title change), Praxis
Solomon (a yield chosen for every contested card), Petra Resonance (a
crypt reveal), Resurrection (a card put in play from an ash heap),
Goodnight, Sweet Prince (a crypt card to an ash heap), Thicker than
Blood and Camaraderie (circles). A board-condition rule for those types
would admit none of them, so it isn't built; the card wave that builds
their effects builds it. The eighth, Confusion of the Eye, reads now
("Not usable on a referendum that is automatically passing" is the
`beforeVotesCast` rule, [PIB 20150105]). That exposed two holes, both
closed:
- "The acting vampire cannot cast any votes or ballots" restricted an
  opponent with nothing to enforce it, and no reader sentence caught it.
  It is now a "restricts" clause, so the card is refused (owner answer:
  a restriction with no rule is refused).
- "Move the top card in the crypt … to … ash heap" had no move path and
  no no-tool sentence. It has one now, so Goodnight, Sweet Prince can't
  pass the day its timing reads.

Admitted stays 226.

**Pattern G BUILT (0.12.45).** Who may play it, read into rules that
exist:
- "Only usable during a bleed action by a ready unlocked vampire other
  than the acting minion" is `duringBleed` plus `byOtherUnlocked`.
- "As above, but usable by a ready locked vampire" (Empowering the
  Puppet King superior) drops the unlocked for that line. A line can
  add to the card's tags but not take one away, so the card's timing
  moves onto every line, with `byOther` on that one.
- ", not usable during a bleed action" (Shroud of Night basic) is
  `notDuringBleed`. The sentence reader now takes a lowercase "not
  usable" after a comma.

Admitted 226 → 228. Still refused: Mask of a Thousand Faces (the action
changes actor), Resume the Coil and Movement of the Slow Body (Actions
with "leave torpor", "no combat" and diablerie), Edge of the World (a
victory point gained this action), Unleash the Hounds (slave
Gargoyles), Echo of Harmonies (a card played from out of play), Divine
Image (+1 bleed outside the limit, a lasting combat change) and Walk of
Caine and Open Dossier (circles, contracts).

**§9.6 is finished.** A–G took the admitted count from 194 to 228, and
the timing refusals from 83 cards to 40. What is left is effects, not
timing: each card above names the tool or window it waits for.

### 9.7 Refused vampires: the rules they wait for (design, December 7, 2026: for owner review)

Step 5 refused four groups of vampires because the engine has no rule
to apply to them. The owner asked for a plan to build just enough rules
to admit them, before step 6. Counts were re-derived from
`handVampireDef` over the catalogue on December 7, 2026. Each count is
an upper bound, because a vampire admitted past one refusal is still
read by every other reader and can be refused there.

| Group | Vampires | Rule source |
|---|---|---|
| A "1 vote" or "2 votes" title | 41 (39 Independent, 2 Camarilla) | p. 40 |
| Laibon | 83 | p. 40 |
| A trait the engine doesn't model | 103 | p. 41 |
| A clause that loosens a rule | 48 | Card text |

Everything here applies to **hand vampires only**. It opens no crypt
group and admits no card to the registry; widening still needs the
owner's say-so.

#### Group 1: vote titles (41)

P. 40: "Some Independent vampires may start with votes, as listed on
card text. Treat these vampires as if they had titles of their own.
These titles are not tied to a sect."

- Add one `VampireTitle` value for a printed vote count:
  `"votes1"` and `"votes2"`. The one vote count in `derived.ts` gives
  each its number. Any filter that asks "titled" counts it.
- Not unique, so never contested (p. 18 covers unique titles only).
- `readCryptClause` reads "1 vote" and "2 votes" and must agree with
  KRCG's `title` field, as it does for every other title. The two
  Camarilla vampires take the same value; the rulebook names no
  Camarilla title they would be.

#### Group 2: Laibon (83)

P. 40: "Only Laibon can hold the laibon titles kholo and magaji. The
magaji title is not unique and cannot be contested. Clan kholo titles
can only be held by a vampire of the appropriate clan, and each is
unique to that clan." Each ready kholo or magaji gives 2 votes.

- Add `"laibon"` to `Sect`. Every `Record<Sect, …>` then fails to
  compile until it says what a Laibon vampire is, which is the point.
  String comparisons on sect don't fail, so the build greps for every
  sect literal and checks each site.
- Add `"magaji"` and `"kholo"` to `VampireTitle`.
  `contested-design.md` already records the reading: magaji is never
  contested, and kholo is contested by clan through `titleContestKey`.
- Laibon vampires carry legacy Discipline codes (`abo`, `obt`, `dem`,
  `nec`, `qui`, `vic`). A hand vampire already stores codes as printed,
  so this needs no new work.

#### Group 3: traits (103)

| Trait | Vampires | Rule (p. 41) | Build |
|---|---|---|---|
| Blood cursed | 43 | "cannot commit diablerie" | Drop every `diablerize:` and `diablerize:offer:` option for that vampire. One check, in the diablerie option generator. |
| Infernal | 18 | Does not unlock as normal. "During its controller's unlock phase, they may burn 1 pool to unlock" it. | One unlock-phase option per infernal minion, through the existing unlock-toll machinery (`unlock-tolls-design.md`, `pay-to-unlock-design.md`). Never automatic: the controller chooses. |
| Red List | 18 | A master phase action marks a Red List minion for the turn. Any ready vampire may then enter combat with it as a +1 stealth Ⓓ action costing 1 blood, once per vampire each turn. A vampire that burns any Red List minion in combat or by a directed action (diablerie included) lets its controller search library, ash heap or hand for a master trophy card and put it on that vampire, before any blood hunt referendum. | The largest piece. See question 2. |
| Seraph | 8 | Not in the rulebook. Printed beside "Black Hand." on Sabbat vampires; 13 library cards ask for it. | A `seraph` tag beside `blackHand`. |
| Circle (Budapest, Kiev) | 10 | "Each Blood Brother is identified with a particular circle. A vampire without a circle designation is their own circle." | A `circle` field on the def. No built card reads it; it lets the circle cards §9.6 still refuses be read later. |
| Tremere slave | 6 | Can't perform a directed action unless its controller controls a ready Tremere. When a Tremere of the same controller is blocked, the controller may lock the slave to cancel the combat, unlock the acting vampire, and have the slave enter combat with the blocker instead. | The directed-action bar goes in the option generator. The swap is a new choice after a block succeeds, before combat starts. It also unblocks Unleash the Hounds, which §9.6 refuses for slave Gargoyles. |

#### Group 4: clauses that loosen a rule (48)

Answer 5 still holds: a loosening is admitted only when the engine
enforces it through the rule built cards use.

| Family | Vampires | Build |
|---|---|---|
| Plays cards requiring a clan "as if" a member | 9 (Abraham, Gem, Lady Scarlett, Lisandro, Philip, Tatiana, Victor, and two "may play cards that require Sanguinus") | A clan grant in `asThoughGrants` (wave 128's one "plays as though" predicate), read by `meetsRequirements`. "You and X" also covers the Methuselah's own master cards. |
| Hand size, other shapes | 16 | Counts (per location, resource, research counter, ready vampire), every Methuselah ±1, and "while in combat" extend the `conditional` static. Grants that last until a later phase (after a bleed or a passed referendum, by an action, a master phase action or a lock: Benjamin, Edward, Fotini, Juliet, Nitidas, Shahid) go through `temporary-hand-size-design.md`'s machinery. |
| Extra transfers | 3 (Ingrid, Len, Tarbaby) | "If ready at the start of your influence phase, +N transfers", through the existing transfer count. |
| Does not lock | 3 (Justine, Marlena, and one "she" for blocking an ally or a capacity 4+ vampire) | The paid-replacement hook in `lockBlockerForBlocking`, and the recruit-ally lock. |
| Reader false positive | 2 | "Draw back up to your hand size afterward." isn't a loosening. Add it to `NOT_LOOSENING`; each vampire is then judged on its other text. |
| One-offs | About 15 (Anneke, Dan, Darius, Isanwayen, Jest, Louhi, Sarrasine, Sascha, The Capuchin, Tho, Tomaine, Unmada, Vestgeir, and a Giovanni who reacts to another Giovanni's action) | Each is a bespoke ability, the same work as building the vampire. **Left refused**; they belong in the card-wave session. |

#### Build order

Cheapest per vampire first. Each version runs the four gates and
re-derives the admitted count.

1. **0.12.47:** vote titles and Laibon (groups 1 and 2). Both are the
   title and sect model.
2. **0.12.48:** Blood cursed, Infernal, Seraph and circles.
3. **0.12.49:** Tremere slave.
4. **0.12.50:** loosening families, as-though clan through does-not-lock,
   and the `NOT_LOOSENING` fix.
5. **0.12.51:** Red List, if question 2 is answered (a) or (b).

Then step 6, as the owner set on December 7, 2026.

Tests, per version: a positive and a negative for each rule (a Blood
cursed vampire is offered no diablerie and a plain one is; an infernal
vampire stays locked until paid and unlocks when paid; a slave gets no
directed action without a ready Tremere and gets one with). Plus the
hand-play fuzz with the new vampires dealt.

#### Owner questions

1. **Infernal's 1 pool.** Is it a cost under the December 5 ruling, so
   a Methuselah on 1 pool may pay it and be ousted (p. 44)? Recommended:
   yes. It's a payment the controller chooses, the same shape as a card
   cost.
2. **Red List trophies.** The 13 trophy cards are legacy masters and
   none is built. Options:
   - (a) Build the mark, the action and the trophy search. A trophy is
     a hand card on an Any card table, so the search offers trophy
     cards and the player plays the trophy's effect by hand.
     Recommended.
   - (b) Build the trophy cards as well. This is card-wave work and
     much larger.
   - (c) Leave Red List refused (18 vampires).
3. **Laibon on hand tables only.** Admitting Laibon hand vampires opens
   no Laibon clan for Whole cards only tables. Is that what you want?
   Recommended: yes. Opening a clan stays a separate decision.

**Owner answers (December 7, 2026):** 1, yes: Infernal's 1 pool is a
cost, and paying the last pool ousts. 2, **(b)**: build the mark, the
action, the trophy search **and all 13 trophy cards**. 3, yes: Laibon
is admitted on Any card tables only. §9.7 is approved as planned.

#### BUILT 0.12.47: vote titles and Laibon

- `VampireTitle` gains `votes1`, `votes2`, `magaji` and `kholo`;
  `TITLE_VOTES` gives 1, 2, 2 and 2. `TITLE_SECT` is now
  `Record<VampireTitle, Sect | null>`: a vote title maps to null (p. 40,
  "not tied to a sect"), so the two readers that turn a required title
  into a required sect (`compile.ts`, `build-catalog.mts`) drop the null.
- `Sect` gains `"laibon"`. No `Record<Sect, …>` exists, so nothing
  failed to compile; every sect comparison in `src/` was read, and each
  is a match ("is X") or a "non-X" test, both right for a Laibon.
- `titleContestKey` keys a kholo by clan. Magaji and the vote titles
  fall to the default, never contested.
- `readCryptClause` reads both printed vote shapes off the front of the
  ability: "Independent. 2 votes (titled): …" and "Xaviar has 2 votes
  (titled). …". No registry vampire prints either, so no built vampire
  changes. KRCG's crypt has no kholo; `kholo` is there for the library
  cards that name one.
- `handVampireDef` drops both refusals. Library hand cards may now
  require Laibon or a magaji (Belonging Grants Protection is admitted).
- The table's title badge says "1 vote", "2 votes" and "Inner Circle"
  instead of the engine's value.
- Dealt now: 72 of 83 Laibon and 24 of 41 vote-titled vampires; the
  rest are refused by later groups or by their own abilities.

#### BUILT 0.12.48: Blood cursed, Infernal, Seraph and circles

- `HandVampireDef` gains `bloodCursed`, `infernal`, `seraph` and
  `circle`. The reader takes each as a trait sentence, and "Seraph:" or
  "Black Hand:" as a prefix to the ability ("Black Hand. Seraph:
  Elimelech strikes with first strike.").
- Blood cursed is the `cannotDiablerize` static every diablerie option
  already asks. Infernal is Detection's pair: `bearerDoesNotUnlock`, and
  `payToUnlock`, which gains `pool` (paid from the controller's pool; the
  last pool may be paid, answer 1) and `evenInTorpor` (p. 40 prints no
  "ready", so a torpid infernal minion stays locked until paid for).
- Seraph and infernal are also tags on the crypt entry. `handCardDef`
  reads "Requires a (ready) Seraph" and "Requires an infernal vampire"
  into `HandCardDef.requiresTag`, enforced through `requiresAttachedTag`.
  The engine's tag list is "any of", so a card that needs two trait tags
  (Black Hand and Seraph) is refused. No such library card is admitted
  yet: each also stays in play or has an unread timing, so they wait for
  step 6.
- **Found:** Knotted Cord ("force a younger vampire to abstain") would
  have been admitted the moment its requirement was readable, with no
  tool to make anyone abstain. "Abstain" joins `NO_TOOL`.
- No built vampire prints any of these traits, so no built card changes.
- Dealt now: 1,184 of the 1,449 unbuilt vampires.

#### BUILT 0.12.49: Tremere slave

- `HandVampireDef.slaveOf` ("Tremere slave." or "Tremere slave: …"),
  carried as a `slave:<clan>` tag. `slaveClanOf` and `slaveBarred` in
  `derived.ts` are the one reading: barred while its controller controls
  no ready member of the clan, derived on every read.
- **The directed-action bar.** Whether an option announces a directed
  action is decided at announcement, by three paths that each read their
  own parameters. A second copy of that rule at enumeration would drift,
  so `withoutBarredDirectedActions` (in `dp`) tries each candidate on a copy
  of the engine and drops it if the copy announces a directed action by a
  barred slave. A pre-play question is followed up to three levels: the
  option stays if any answer leads somewhere legal. It runs only before
  an action is announced, in the turn seat's minion phase, when a slave
  that could act is barred, so a table with no slave pays nothing. A hand
  card it drops entirely gets the reason "a slave with no ready member of
  its clan".
- **The swap.** `resolveBlockAttempt`'s success path now ends in
  `startBlockCombat`, and the ordinary failure in `failOrdinaryBlock`. Before
  the combat begins, `offerSlaveSwap` asks the actor's controller
  (engine-owned key `slaveSwap`): one answer per ready, unlocked slave of
  the actor's clan, plus "fight", so the frame never strands. A swap locks
  the slave, unlocks the actor and begins the slave's combat with the
  blocker.
- **Reading, for the owner:** the swapped combat begins bare. The
  cancelled combat was "the resulting combat" that block riders (Spirit's
  Touch, Beast Meld) name, so neither side's riders carry over. The
  rulebook doesn't say; it's one call in `applyChoiceFor` to change.
- **Not unblocked after all:** Unleash the Hounds. Its superior line is
  "Only usable by a unique slave Gargoyle", a requirement on one mode,
  which the timing reader can't hold yet.
- Dealt now: 1,190 of the 1,449 unbuilt vampires (all 6 slaves).

#### BUILT 0.12.50: loosening families

Each family is read into the def and enforced through a static that
built cards already use, per owner answer 5.

- **+N transfers** if ready at the start of the influence phase
  (Ingrid Rossler, Len, Tarbaby Jack): a `transfers` conditional static,
  summed in the influence phase through `conditionalStaticNoAction`.
- **Does not lock for blocking** a vampire of capacity N or less, or an
  ally (Justine): `noLockForBlocking`, extended with
  `vampireCapacityAtMost` and `allies`, read by
  `lockBlockerForBlocking`.
- **Plays cards as though of a clan or title** (Abraham Mellon, Gem
  Ghastly, Lady Scarlett, Lisandro, Philip, Tatiana, Karl Schrekt):
  `playsAsClan` and `playsAsTitle`, read through `meetsClanAsThough`
  and `meetsTitleAsThough` by the requirement gate. "You and" sets
  `controllerToo`, which the master's controller gate also reads.
- **Hand-size auras**: each Methuselah (Aristotle de Laurent, Jan
  Pieterzoon), your prey (Angra Mainyu), per location, and while in
  combat (Henri Lavenant). `handSizeAura`, read by `handSizeOf`.
- **Not a loosening:** "draw up to your hand size afterward" is p. 7.
- **Still refused, and why:**
  - Victor Gerard: "as if a Camarilla vampire" is a sect, and no sect
    gate reads an as-though.
  - Marlena: a per-turn cap on recruit actions has no counter.
  - Servius Marius Pustula: X counts controlled vampires; no aura has a
    count.
  - Temporary grants until end of turn or action (Benjamin, Edward,
    Juliet, Luc, Nitidas, Shahid, Sascha, Thucimia, Babalawo): no tool
    grants a lasting effect for a window.
  - Research counters (Kanimana, Nahir), master-phase actions, and the
    one-offs (Beckett, Tomaine, Nana, Unmada, Vlad, Phagian).
  - Durga Syn steals equipment; Guillaume recruits.
- Dealt now: 1,208 of the 1,449 unbuilt vampires; 73 of 83 Laibon and 31
  of 41 vote-titled.

#### BUILT 0.12.51: the Red List and the trophy type

The rules of p. 9 and p. 41, and the reader. The 13 trophy cards follow
in 0.12.52 and 0.12.53.

- **Red List** is a `redList` tag on the minion's own card, read by
  `isRedList`. The reader takes "Red List." and the "Red List:" prefix.
- **The mark** is a built-in master phase option,
  `redlist:mark:<minion>`. It spends a master phase action and records the
  minion on the turn frame's `redListMarked`. Only the turn's Methuselah
  has a master phase, so every mark there is theirs.
- **The action** rides on the Red List minion's own card, as a
  `rushGrant` with two new gates: `whileMarked` and
  `oncePerTurnPerVampire`. It's a +1 stealth Ⓓ action that costs 1
  blood, by a ready vampire of the acting Methuselah. The once-per-turn
  limit is kept per vampire on the turn frame (`redListActed`) and spent
  at announcement, because it holds across every Red List minion.
- **The award.** `burnMinion` reads the burner from the live frames: the
  other combatant, else the actor of a directed action aimed at the
  minion. Only a vampire earns a trophy. The burner's controller is asked
  for one trophy from their library, ash heap or hand. Then each
  Methuselah with an unawarded trophy in play is asked whether to move it.
  Every question has a "none" answer, so the chain always ends.
- **Diablerie.** Step 5 (p. 34) is built. After a Red List victim, the
  award carries the blood hunt and pushes it after the last question, so
  a trophy received then is on the diablerist when the hunt is called
  (Trophy: Diablerie, [LSJ 20050222]).
- **The trophy type.** `CardSpec.trophy`: played by a master phase
  action, a trophy enters play with only its `trophy` tag and no
  effect. The award gives it its statics and the `trophyAwarded` tag,
  through `PermanentEnteredPlay` from a zone or the new `TrophyAwarded`
  event for one in play. `maxPerVampire` keeps "no more than two Trophy:
  Libraries" at the award.
- **Readings, for the owner:**
  - Only another Methuselah's minion is offered to mark. The action is
    Ⓓ, so marking your own spends a master phase action on nothing.
  - The action needs a READY target: "vampires in torpor cannot enter
    combat" (p. 24).
  - "Draw back up to her hand size" after a trophy taken from hand draws
    to the full hand size, as the words say.
- Dealt now: 1,222 of the 1,449 unbuilt vampires (14 more Red List).
  Still refused among the Red List vampires, each for another clause:
  Alexis Sorokin and Valerius (steal), Angelo and Mata Hari (plays as a
  sect or circle), Enkidu (an enter-combat action by hand), Lorenzo and
  Petaniqua (G4 ADV) (put into play), Lord Fianna (allies cannot block
  him, which the reader doesn't map yet).

#### BUILT 0.12.52: the seven static trophies

Each through a static a built card already uses:

| Trophy | Effect, as built |
|---|---|
| Revered | `bleed: 2`; one per vampire |
| Library | a `conditional` hand size of +2, no condition; two per vampire |
| Safe Passage | `untargetableByOthersWhileReady`, a new "while ready" form of `untargetableByOthers` read in the same place |
| Domain | `intercept: 1`, and `payToUnlock` with `andBlock` and the new `oncePerAction` latch |
| Hunting Ground | `huntingGround` with the new `bearerOnly`: the bearer, ready or not |
| Clan Respect | asks a clan on entering play; `cannotBeBlockedBy.clans` |
| Discipline | asks a Discipline on entering play; `disciplineGrant` at superior |

- Every clan and every Discipline is offered, as Infernal Pact's ruling
  has it. The answer is kept on the entry, so an unawarded trophy moved
  later takes effect with it (`trophy(entry)`).
- An unawarded trophy keeps its printed tags: Trophy: Hunting Ground "is a
  non-derivative hunting ground … even if not active yet" [ANK 20170430],
  so Poacher's Hunting Ground now counts it, and counts trophies on
  vampires too.
- **Engine defect found:** `payToUnlock.andBlock` never asked whether the
  vampire may block the action. Eternal Vigilance was offered on its own
  controller's actions, past the prey and predator limits, and after the
  seat had declined. It now asks what Guard Duty asks: state A, an
  eligible seat that hasn't declined, and `mayAttemptBlock` [ANK
  20180623] [LSJ 20010714-2].
- **Readings, for the owner:**
  - Trophy: Hunting Ground prints "gains", not "can gain". It's offered
    as the other hunting grounds are, once per turn, because "only one
    hunting ground card each turn" leaves the controller the choice of
    which.
  - Trophy: Domain's ruling that it "can be used by a vampire who is
    already attempting to block" [ANK 20181122-2] is built since December
    23, 2026, for a locked vampire that's awake
    (`docs/tzimisce-design.md` §8.8).
- **Inert on Whole cards only tables.** With no Red List minion in the
  registry, a trophy there can only be played unawarded. It's live on
  Any card tables, where Red List hand vampires are dealt. Admitted on the
  owner's answer (b).

#### BUILT 0.12.53: four trophies with their own mechanics

- **Trophy: Diablerie.** +2 stealth on a diablerie action, as a
  conditional static on `actionKinds: ["diablerize"]`. It bars the blood
  hunt (`noBloodHunt`) and burns at the end of the action
  (`burnAfterDiablerie`) [LSJ 20050222]:
  - If it was already on the diablerist, it burns when the action ends.
    `ActionFrame.diablerists` records who diablerized.
  - If it was awarded during the diablerie, it bars that hunt and burns
    when the award chain ends.
- **Trophy: No Questions.** Enters with 2 counters. As an action is
  announced, burn a counter to make the action unblockable. The card
  burns with its last counter. This uses `announceUnblockable` with the
  new `who: "all"` and `counter: true`.
- **Trophy: Wealth.** Enters with 5 counters. They pay the bearer's
  equipment costs in blood or pool, and the card burns when they run out
  (`costSource`). To make this work, `paymentSplits` now reads the acting
  vampire's attached cards as well as the seat's permanents.
- **Trophy: Chosen.** Makes its vampire Black Hand, or a Seraph if the
  vampire was already Black Hand from another card. When it's awarded,
  its controller chooses:
  - Accept: the vampire gains 4 blood, becomes Sabbat and unlocks.
  - Decline: the card burns.

  The new `onTrophyAwarded` hook asks the question. It fires on every
  award, from a zone or moved.
- **One sect change.** `MinionSectChanged` is the engine's first sect
  change, and so far Trophy: Chosen's alone. The deviation "sect-change
  is out of scope" still covers every other card.
- Tested in `tests/cards/trophies.test.ts`. A test in
  `red-list.test.ts` drives the real award chain into Chosen's question.

#### BUILT 0.12.54: Progeny and Retainers; all 13 trophies are in

- **Trophy: Progeny** becomes a vampire in place of being moved, through
  the token vampires' machinery (`token-vampire-design.md` §2). This
  happens on both paths: an award from library, ash heap or hand, and a
  move of an unawarded trophy.
  - It's a 2-capacity, non-unique vampire, with the clan and sect of the
    vampire it would have gone to, and 2 blood from the bank. That
    vampire's controller takes control of it.
  - The controller then searches library, ash heap and hand for a
    Discipline master. This is `searchDiscipline`, the search the token
    vampires use.
  - Ownership never moves (p. 16). A moved Progeny keeps its owner, so
    `VampireTokenEnteredPlay` and `PermanentEnteredPlay` can now carry an
    `owner` that differs from the controller.
  - The search is raised after the award chain's next step, so it's
    asked first (choice frames are a stack), before the blood hunt.
  - A sterile vampire takes it as an ordinary trophy, with no effect.
  - "If it would be put into the crypt, it is burned instead" [LSJ
    20041201-2] needs no code: nothing in the engine puts a vampire into
    a crypt. Banishment moves it to the uncontrolled region, where it
    stays a vampire, as [RTR 19990712] rules.
- **Trophy: Retainers.** In its controller's unlock phase, once per
  phase, its vampire may search library or hand for a retainer. The
  vampire employs it and pays the cost.
  - This reuses Antonio d'Erlette's search, `allyFetchCandidates`, which
    now also takes `"retainer"`. Requirements apply, and the cost is
    priced with no action, so action-tied cost cuts don't apply [LSJ
    20100725] [LSJ 20090115-1].
  - The library is always shuffled, as on Antonio: the search may look
    at it.
  - Not offered while the trophy is unawarded, outside the unlock phase,
    or on another seat's turn.
- **Reading, for the owner.** [ANK 20201229] says the retainer is "not
  played" by the vampire. The engine plays it through `playCardFromHand`,
  which logs `CardPlayed`, as Antonio does. No built card reacts to that
  play from the unlock phase, so nothing differs on the table today.

### 9.8 Step 6: permanents by hand (December 7, 2026)

§9.5's step 6, as built. It splits into versions by card family:

| Version | Family |
| --- | --- |
| 0.12.55 | Equipment and retainers (built, below) |
| 0.12.56 | Masters that stay in play (built, below) |
| 0.12.57 | Events (built, below) |
| 0.12.59 | Action cards that put themselves in play (built, below) |
| 0.12.61 | Political actions that put themselves in play (built, below) |
| 0.12.64 | Action modifiers that stay in play (built, below) |
| 0.12.65 | Reactions that stay in play (built, below; none dealt) |
| 0.12.66 | Combat cards that stay in play (built, below; none dealt) |
| 0.12.67 | The kholo titles: stopped on a missing engine rule, refused with the sentence (below) |

#### BUILT 0.12.55: equipment and retainers

**What the engine plays.** A hand Equipment or Retainer card compiles
through the built `compileEquipment` and `compileRetainer`, so the engine
enforces its outside as it does a built card's:

- The equip or employ action: undirected at +1 stealth, by a ready
  unlocked minion in the minion phase, which then carries the card
  (pp. 20–22). The cost is paid on success.
- Requirements, read as for any hand card. "Unique" is the built
  `unique` (p. 17).
- A retainer's life, from its header ("Ghoul with 2 life"), is its
  `life` in play (p. 22).
- A weapon's header gives its entry the tags a built weapon carries:
  `weapon`, plus `melee` or `gun`. So every rule that asks "is this a
  weapon / gun / melee weapon" sees it.

**What its player does.** The rest of the text is used from play:

- `ability:<Name>:<card>:hand` opens the hand window for the controller
  of the minion carrying it. It's latched once per window (§2), as a hand
  vampire's ability is. `addHandUse` now serves both.
- In the polling step, the window's voter is the carrier, so "+1 vote"
  (Agate Talisman) has the votes tool.
- A printed action ("may burn a location as a Ⓓ action") is the
  carrier's: `act:<Name>:<card>:hand:<minion>`, read and played as a hand
  vampire's printed action.
- A weapon offers `ability:<Name>:<card>:strike` while its carrier can
  still choose a strike (p. 30). The window shapes the strike with the
  step 4 tools. Done hands it to `chooseCardStrike` with the new
  `weaponCard`, so it's a weapon strike made with that card for every
  later question (`isGunStrike`, `meleeWeaponOf`). A melee weapon's strike
  can't be made ranged (p. 29).
- A new tool, `life:<card>:-1`, takes one life from a retainer in play
  through `burnRetainerLife`, which burns it at 0.

**What is refused**, each with the sentence (owner answer 5, §9.4
gap 4):

- Equipment that's a location in play.
- A card put on a minion other than the actor (Bloodstone, Swarm).
- Equipment with a Discipline line.
- A retainer whose life differs by version (Masquer).
- A weapon strike no strike tool shapes.
- Two printed actions, or one of another kind (bleed, enter combat).
- Every clause the vampire reader refuses.
- `PERMANENT_REFUSED`, found by reading every card the reader first
  dealt: an immunity, an "instead" replacement, a cost change, a
  capacity change, a Discipline grant in other words, "is considered a
  Camarilla vampire", a card put "out of play" on the card, a return to
  the library, removing a minion from the game, "does not unlock as
  normal", a card transferred to another minion, a cancel, and healing.

Of the 121 unbuilt Equipment and Retainer cards, 23 are dealt.

**Defects found:**

1. **Damage outside a strike had no tool, and 22 dealt cards printed
   it.** §9.5 fault 3 says damage isn't a window tool. But no reader
   refused it, so 9 library cards (Shattering, Edged Illusion,
   Retribution and others) and 13 vampires (Nostoket, Lazarus and others)
   were dealt with an effect nothing applies. They are refused now, in
   all three readers. Dealt totals: library one-shot cards 232 → 223,
   vampires 1,222 → 1,209.
2. **The loosening list missed "as if he or she had"** and "can play a
   card that requires" (Infernal Familiar). Both are matched now; no
   dealt card changed.
3. **The hand fuzz's coverage depended on the walk.** Adding the
   permanents shifted it, and the polling cards stopped being played on
   the ten standing seeds. The walker now plays a hand card no seed has
   played yet first, as it already did for tool families.

**Known limit.** A built card that says "use a melee weapon strike"
(Anticipation) builds its strike from the weapon's `weaponStrike`
profile. A hand weapon has none, so that strike is a plain
strength-based one. The weapon's own `strike` option is unaffected.

#### BUILT 0.12.56: masters that stay in play

**What the engine plays.** A master whose header names a kind that stays
in play, or whose text puts it in play, is read by `readMaster` and
compiled through the built master path:

- The master phase action and its pool cost (p. 17). "Unique" (p. 17).
  The requirement on its Methuselah, as for a one-shot master.
- Where it goes. With no target, into its controller's region
  (`where: "seat"`). "Put this card on a [ready] vampire/minion you
  control" is the built master `attach`, chosen as it is played.
- Its kind's tags: `location`, `huntingGround` (a hunting ground is a
  location too), `archetype`, `investment`. Every built rule that asks
  "is this a location" sees it.
- "A vampire can have only one archetype", "A minion can have only one
  vehicle" and "only one <its own name>" are the built `exclusiveKey`,
  so the engine refuses a second one, built or by hand. The new
  `HandCardDef.exclusive` carries it for equipment too.

**What its player does.** `hand:use` opens the hand window for the card's
controller, latched once per window, as for equipment. `addHandUse` now
takes a holder (`{ seat, minion }`): for a card in the region the minion
is null, so its window has no voter and no combatant. A master on a
vampire is its own player's (p. 16), not the bearer's. An action it gives
that vampire is the vampire's to take.

**What is refused**, each with the sentence (owner answer 5):

- A kind with rules of its own: Discipline, path, contract, watchtower,
  hunter list, title, trophy.
- Any other placement: on a vampire with a clan or capacity filter, on a
  rival's vampire, "comes into play with N counters", "under the control
  of the chosen Methuselah".
- For a card in the region: votes (no voter), anything in combat (no
  combatant), and an action it gives your minions (no single actor).
- For any master: a clause that answers a card leaving play, a moment its
  player isn't asked anything ("neither your turn nor your prey's"),
  spending a master phase action, a choice a rival's minion makes, a sect
  change, "A Methuselah may have only one", "Only one … may be played",
  and an effect on minions its player doesn't control ("Each Laibon
  gets…", "Any minion may burn this card").
- Every clause the permanent reader refuses (`scanAbility`, now shared).

Of the 250 unbuilt masters, 43 are dealt: the 20 one-shot masters as
before, and 23 that stay in play.

**Defects found:**

1. **A hand vehicle didn't carry "only one vehicle".** 0.12.55 dealt
   Ambulance with no `exclusiveKey`, so a minion could equip two vehicles.
   Fixed by `exclusive`.
2. **A printed action of a kind was never offered.** The action readers
   match only "as a (+N stealth) (Ⓓ) action", so "as a +1 stealth
   political action" was read as no action at all. Seven vampires lost
   the action they print (Bernard, the Scourge; Theo Bell; Montecalme;
   Kai Simmons; Mamadou Keita; Dmitra Ilyanova; Undele). Refused now.
3. **"Does not unlock as normal" had other spellings.** "Do not unlock as
   normal", "cause him not to unlock as normal", "neither … unlock as
   normal". Refused in all three readers now: 8 vampires (Eddie Gaines,
   Yitzak and others) and Faerie Wards.
4. **A phase of another Methuselah's turn has no window for its player.**
   "During your prey's unlock phase" and the like. Refused: 3 vampires
   (Arika, Donatello Giovanni, Giotto Verducci).
5. **"Environmental damage" slipped past 0.12.55's damage refusal.**
   Refused: 3 vampires (Mambo Jeanne, Portia, Shemti) and Psychomachia.

Dealt totals: one-shot library cards (masters included) 223 → 221,
vampires 1,209 → 1,189, equipment and retainers 23 of 121.

#### BUILT 0.12.57: events

**What the engine plays.** An Event card is read by `readEvent` and
compiled through the built `compileEventCard`: a discard phase action,
once a game by name (`eventsPlayed`), into its player's region with the
`event` tag and its subtypes (`gehenna`, `inquisition`, `government`,
`transient`), so every rule that counts Gehenna events counts it. Its
text is used by hand from play, as a master in the region is
(`regionOf`).

**What is refused**, each with the sentence:

- A requirement ("Requires 1 or more other Gehenna events in play").
  The built gate exists (`requiresOtherGehennaEvents`), but every event
  that prints one is refused for another clause too, so it isn't read.
- "Do not replace …", and a "Not usable …" timing line.
- "Put this card in play with N counters".
- A clause another Methuselah uses ("Other Methuselahs can use a discard
  phase action…").
- Every clause a master in the region is refused for, and every clause the
  permanent reader refuses.

Of the 18 unbuilt events, 1 is dealt: White Nights Massacre. Most events
change a rule for the whole table (Fall of the Camarilla, Veil of
Darkness, Wormwood), which the engine would have to apply by itself.

**Fuzz walk.** Adding the event to the hand fuzz decks shifted the walk,
and the `pressCombat` tool went unused on the ten seeds, a third time
(0.12.38, 0.12.42). An unused tool family now skips the walker's coin
toss, not only the choice of family.

#### BUILT 0.12.59: action cards that put themselves in play

**What the engine plays.** An Action card whose text puts it in play is
read by `readSelfPlacing` and compiled through the built action path. The
engine plays:

- The action, its printed stealth, cost and requirements, and "Unique"
  (p. 17).
- Where the card goes on success (p. 27). "Put this card on this [acting]
  vampire" (or minion, or the clan the card requires) is the built
  `attachSelf`, which bars a second copy on one minion by name (owner,
  2026-10-28). "Put this card in play [with N counters][, locked]" is the
  built `putInPlayOnSuccess`, tagged with the card's name only, since it
  otherwise calls a card a location.
- A line that doesn't place the card ("[obf] Draw 1 card from your
  crypt" on Clotho's Gift) is `HandMode.oneShot`. It resolves as a
  one-shot action, and the card burns. "As above" places the card as the
  line it repeats does.

**What its player does.** A rider in the placing sentence ("…and unlock
this vampire") is applied at resolution from the hand window, as a
one-shot action's effect is. The rest is used by hand from play
(`hand:use`): from the actor it went on, or from its player's region.

**What is refused**, each with the sentence:

- A directed action: the card goes on another Methuselah's minion (79
  cards).
- Any other placement: "on a slave Gargoyle you control", "on that
  vampire", "comes into play with 2 counters" by version.
- A printed timing, a stealth that differs by version, and a line that
  repeats a named line ("As [tem] above").
- An effect from a one-shot line that outlasts its window ("For the
  remainder of this turn").
- Every clause a master in play is refused for, and every clause the
  permanent reader refuses.

Of the 274 cards step 3 refused as staying in play, 14 are dealt now
(Ablative Skin, Black Metamorphosis, Clotho's Gift, Concert Tour,
Ecstatic Agony, Emergency Powers, Enforcer, Marked Territory, SchreckNET,
Shadow of the Beast, Tattoo Signal, Well-Marked, Zillah's Tears, Zip
Line). Political actions (built 0.12.61, below), reactions, action
modifiers and combat cards that stay in play still waited.

**Defects found.** Reading the 30 cards the reader first dealt found 16
it couldn't honour. One was in the new reader itself: a one-shot line put
the card in play too (Clotho's Gift), which `oneShot` fixes. The rest are
clauses no shared list caught. Each is refused now, in every reader that
shares the list:

1. **Healing:** "may heal", not only "to heal" (Repair the Undead Flesh).
2. **A cost reduced:** "reduce that card's blood cost" (Masochism).
3. **Damage:** "takes one point of aggravated damage" (Sunrise Service).
4. **"Unlock as normal":** "choose not to unlock this minion as normal"
   (Anima Gathering).
5. **Another Methuselah's phase:** "any Methuselah's discard phase"
   (Victim of Habit). This also refuses two vampires that 0.12.56's
   defect 4 missed: Masika and Owain Evans.
6. **Out of torpor:** "move from torpor" (Renewed Vigor).
7. **Rules the engine applies by itself:** "has no effect" (Resilient
   Mind), a block that fails (Vaulderie), an action made to fail
   (Ahrimane Protectorate), "unblockable", and flight (Patagia).
8. **Other cases:**
   - A card that becomes a minion (Dual Form).
   - A trait given to the bearer ("is Black Hand", Blooding).
   - "Your prey can" (419 Operation).
   - An action that costs X (Despiral).
   - "For the remainder of the game" (Masai Blood Milk).

Dealt totals, after the merge with `main` (0.12.58, where Bundle C waves
135–136 and wave D3 built some cards that were dealt by hand before):

- One-shot library cards, masters included: 220.
- Vampires: 1,183 → 1,181.
- Equipment and retainers: 23 of 120.
- Masters and events in play: 24.
- Self-placing actions: 14.

#### BUILT 0.12.61: political actions that put themselves in play

Of the 34 unbuilt political actions that stay in play, 8 are dealt: seven
Crusades (Amsterdam, Barcelona, Brussels, Dublin, Geneva, London,
Washington, D.C.) and Praxis Seizure: Venice. Each is the shape of a built
factory with a clan rider that names a clan the pool doesn't have yet. At
an Any card table any vampire can be dealt, so the rider can matter.

**What the engine plays.** A Political Action card whose referendum puts
it in play is read by `readPoliticalPlacing` and compiled through the
built political path:

- The referendum, with the card held aside until it resolves
  (`holdsCardForReferendum`). On a fail it goes to the ash heap.
- Where it goes on a pass. "Put this card on the acting vampire" or "this
  card is put in play" is the built `refPutInPlay`. "Put this card on the
  chosen vampire", with a "Choose a [ready] [sect] vampire" or "Choose any
  <clan>" sentence, is the built `refAttachToChosen`, which answers to the
  caller (p. 16).
- A Crusade or a Praxis Seizure compiles to the built factory's spec, and
  a test compares the two. The title and its city, which the engine
  contests (p. 39), and "unique" (p. 17). "If this vampire is <clan>, they
  unlock during your next discard phase" is the built
  `unlockBearerAtNextDiscardIfClan`. Istanbul's "lock all <clan>" with
  "each ready <clan> gets +1 vote" is the built pair
  `lockAllOfClanUnlessBearer` and `voteBonusClan`. "This could lead to a
  contested title" is reminder text, as the built Crusades read it.
- "<Who> may call a referendum to burn this card as a +1 stealth political
  action" is the built `vulnerableTo`, with its sect or "titled".

**What its player does.** The rest is used by hand from play (`hand:use`):
from the vampire it went on, or from the caller's region.

**What is refused**, each with the sentence:

- Discipline lines (Fanfare for Elysium places only on its superior line,
  and the political compiler reads one placement for the card).
- Any other clause of the referendum itself: other terms ("Choose a
  Camarilla vampire with capacity 8 or more"), votes in it ("In this
  referendum, each Gangrel gets an extra vote"), and riders on its result.
- Any other title, or any other placement ("If Lucita is in play…, put
  this card on her instead").
- A card on a chosen vampire with text to use by hand. Its caller controls
  it (p. 16), but the engine asks a card's abilities of the seat whose
  minion carries it, so the caller would never be offered `hand:use`. This
  matches 0.12.56, which refuses a master on a rival's vampire.
- Sect changes ("each Giovanni can choose to become Camarilla").
- Every clause a master in play is refused for, and every clause the
  permanent reader refuses.

**Defects found.** Reading the 12 cards the reader first dealt found 4 it
couldn't honour. Each is refused now, in every reader that shares the list.
No card another reader deals changed.

1. **A city with a full stop in it.** "Washington, D.C." ended its
   sentence at "D.C.", so the title sentence didn't match. The reader takes
   the city from the card's name and out of the text first.
2. **A replacement for torpor with no "instead":** "If the attached
   vampire's blood is reduced to 0 in combat, the attached vampire is
   burned" (Anathema).
3. **A rule every Methuselah keeps:** "Each Methuselah must burn 2 pool",
   "can choose to skip his or her entire turn" (First Tradition: The
   Masquerade).
4. **A toll on another Methuselah's blocker:** "the blocking vampire burns
   1 blood" (Hierophant).

Dealt totals: one-shot library cards 220, vampires 1,181, equipment and
retainers 23 of 120, masters and events in play 24, self-placing actions
14, political actions in play 8.

#### BUILT 0.12.64: action modifiers that stay in play

Of the 20 unbuilt Action Modifier cards that stay in play (the three
Action Modifier/Combat cards and the four Action Modifier/Reaction kholos
are other families), 1 is dealt: Under My Skin.

**What the engine plays.** An Action Modifier whose text puts it in play is
read by `readModifierPlacing`:

- The modifier itself, read by the one-shot reader with the placement and
  the card in play taken out of the text: its timing, its lines and their
  Disciplines, its requirements and its limits, as a one-shot modifier's.
- Where the card goes. "…and put this card on this vampire" (or "the
  acting vampire", "this acting vampire") is the built
  `afterResolutionAttach`, as the built Shadow Cast and Fever Pitch use it:
  as the modifier resolves, after its hand window opens, the card goes on
  the minion that played it, which is the acting minion (p. 12).
- A line that doesn't place the card ("[obf] +1 stealth." on Under My Skin)
  is a `oneShot` mode: the card burns as a one-shot modifier's does. "As
  [thn] above" places the card as the line it repeats does.
- "A vampire can have only one <its name>" is the built `exclusiveKey`,
  which the modifier's enumerator reads, as for Fever Pitch.

**What its player does.** What the line does before "…and put this card
on…" is applied from the hand window as the card resolves. What follows
the placement is the card in play, used by hand (`hand:use`) from the
minion carrying it.

**What is refused**, each with the sentence:

- Any other placement: into its player's region ("Put this card in play":
  CrimethInc., Loup, Propaganda of the Deed; no built rule puts a modifier
  there), on another minion ("on the ally": Command, Ghouled, Lobotomy;
  No Confidence's "titled non-Anarch vampire controlled by the target"), on
  a card (Forger's Hammer's weapon, Permanency's action card), or with a
  combat cancelled (Bear-Baiting, Conscripted Statue, Massassi's Honor).
- A card in play that differs by version. Marked Path's "[OBF] As above,
  but for +2 stealth." changes the card in play, and the entry doesn't
  record which line placed it. Under My Skin's "but for +2 stealth THIS
  ACTION" is the window's, so it is read.
- A modifier played in a referendum that stays in play: the built attach
  needs an action.
- The one-shot reader's own refusals: timing it can't read (Enkil Cog's
  "…a successful bleed against your prey", Succulent Vitae, Repulsion's
  "if this action is blocked"), a requirement (The Red Question's
  "non-titled non-Anarch").
- Every clause a master in play is refused for, and every clause the
  permanent reader refuses.

**Defects found.** Reading the cards the reader first dealt found two
clauses no shared list refused. Each is in `PERMANENT_REFUSED` now, so
every reader that shares it refuses it:

1. **A burn at a set moment or on a condition**: "Burn this card during
   your unlock phase" (Safe Passage), "…if this vampire is in torpor".
   Its player is not asked at that moment, or would not choose it. It had
   let **Glass Walker Pact** through ("Burn this card if another
   Methuselah controls a werewolf"), which 0.12.56 dealt. "Burn this card
   when it has no counters" (Cooler, Ablative Skin) stays dealt: a card
   with none left does nothing, and its player burns it with the move
   tool.
2. **A penalty on the minion carrying it**: "This vampire gets -1
   stealth". Its own player would have to apply it against himself. It had
   let **Banshee Ironwail** through ("Bearer gets -1 stealth on each
   action"), which 0.12.55 dealt. A penalty on an opponent's minion
   (Priestess of Sekhmet's "Camarilla vampires get -1 intercept") is the
   player's tool to use, and stays dealt.

Dealt totals: unbuilt library and crypt cards dealt by hand 1,470 → 1,469
(Under My Skin in; Banshee Ironwail and Glass Walker Pact out).

#### BUILT 0.12.65: reactions that stay in play

`readModifierPlacing` reads a single-type Reaction that stays in play as
it reads an action modifier, with one difference: the minion that plays a
reaction is the reacting one (p. 12), so "…and put this card on this
vampire" (or "this reacting vampire") puts it there, through the same
built `afterResolutionAttach`. The card in play is used by hand from that
vampire, by the player who controls it.

**None of the 13 unbuilt reactions that stay in play is dealt.** Each is
refused with its sentence:

| Why | Cards |
|---|---|
| Put on the acting minion, another Methuselah's ("Put this card on the acting minion", "…on that vampire") | Aversion, Cardinal Sin: Failure of Mission, Darksight, Extortion, Immaculate Vitae, Shattered Mirror, Sins of the Cauchemar, Undying Thirst |
| Given to another Methuselah ("Give this card to the controller of the acting minion") | Elder Michaelis's Hold |
| Placed elsewhere (a location; into play after a referendum passes by a margin) | Salt of Thoth, King's Favor |
| A burn at a set moment ("Burn this card during your discard phase") | Eyes of the Beast |
| A card in play that differs by version ("As above, and this vampire gets an optional maneuver each combat") | Taking the Skin: Vulture |

**Why the first row is refused, not built.** Every one of the eight
prints a lasting clause that binds the minion it goes on ("This minion
gets -1 bleed when bleeding you", "that vampire cannot block this reacting
vampire", "burns 1 additional blood to unlock", "cannot perform any action
other than diablerie"). That is a restriction on an opponent, so hand play
must enforce it through a rule built cards use, or refuse the card (§10).
The built attach for a reaction on the acting minion (Melange's
`attachToActorOnBlock`) carries no statics, and no reader turns these
sentences into the built statics (`cannotBlockControllersMinions` and the
like) by hand. Each would be a card to build, not to play by hand.

Only two cards go on the reacting vampire itself: Eyes of the Beast and
Taking the Skin: Vulture, and both are refused above. The reader is
built, and tested with a made-up reaction, so the next printed reaction
of the shape is dealt by its text.

Also read here: an "As above" line whose addition is "…during the
resulting combat if this vampire blocks" is the window's, not the card in
play's, as "…this action" is.

Dealt totals: unchanged at 1,469.

#### BUILT 0.12.66: combat cards that stay in play

`readModifierPlacing` reads a single-type Combat card that stays in play
too. "Put this card on this vampire" on a line that is not a strike is the
built `attachInCombat` with `to: "self"` (as Wall of Filth and Focus the
Blood use it): as the card resolves, after its hand window opens, it goes
on the combatant that played it, answering to its player (p. 16). A
printed "A vampire can have only one <its name>" is the built
`exclusiveKey`, asked in the hand combat branch of `compileCombatCard` as
the built self-attaching cards ask it by tag. The card in play is used by
hand from that vampire.

**None of the 21 unbuilt combat cards that stay in play is dealt.** Each
is refused with its sentence:

| Why | Cards |
|---|---|
| Put on the opposing minion, whose clauses it binds ("-1 strength", "-1 stealth", "cannot block", "cannot hunt", burns at its unlock) | Bonecraft and Fleshcraft (built since Bundle E wave E5), Creeping Infection, Infection, Mercy for Seth, Morphean Blow, Pulled Fangs (built since wave 137, 0.13.14), Putrefaction, Scorpion's Touch, Serpent's Numbing Kiss, Tracker's Mark, Unholy Penance, Withering |
| Put into its player's region, with effects the engine would run by itself each round or at the unlock phase ("Put this card in play with 3 counters") | Conquer the Beast, Darkness Within, Vitae Block |
| Given to another Methuselah | Chiram's Hold |
| Placed with a strike that also sends this vampire to torpor ("…goes into torpor; put this card on the vampire") | Mummify |
| Its requirement ("Requires a ready Blood Brother of the same circle as another one in combat") | Brother's Blood |
| Its timing ("Only usable if this vampire is ready and the opposing minion is not"; "…in combat with a Camarilla vampire") | Righteous Aura, The Black Beast |

**Why the first row is refused, not built.** The built cards of the shape
attach through `strikeAttachToVictim`, whose statics are each card's own,
and the hand strike is handed to `chooseCardStrike` from the hand window
with no attachment. Every one of the 13 prints a lasting clause on the
opposing minion, which hand play must enforce or refuse (§10).

**A strike that places the card is refused** ("a strike that puts its card
in play"), for the same reason: the hand strike carries no attachment.

**Defects found.**

1. `readExclusive` compared the printed "only one" with the card's name
   exactly, so "A vampire can have only one Black Beast" didn't name The
   Black Beast. An article dropped from the name now counts as the card's
   own. No dealt verdict changed: The Black Beast is refused for its
   timing.
2. The check for a card in play that places itself again read "The vampire
   with this card…" (Brother's Blood) as a placement, and refused the card
   with the wrong sentence. It reads a verb that moves the card now, and
   Brother's Blood is refused for its requirement, with that sentence.

Dealt totals: unchanged at 1,469.

#### 0.12.67: the kholo titles wait on an engine rule (family stopped)

The last family is the four Action Modifier/Reaction cards that put a
Laibon title in play: Akunanse Kholo, Guruhi Kholo, Ishtarri Kholo and
Osebo Kholo. Re-derived from the text, nothing else in the library is an
Action Modifier/Reaction that stays in play (The Eldest Are Kholo is a
one-shot vote bonus). Each prints:

> Only usable during a referendum. Usable by a locked vampire. Title.
> Put this card on this Laibon Akunanse to represent the unique Laibon
> title of Akunanse Kholo (worth 2 votes). Not usable if there are any
> older ready untitled Laibon Akunanse. Whenever this vampire is not a
> ready Laibon Akunanse or there is an older ready untitled Laibon
> Akunanse, move this card to (one of) the oldest ready untitled Laibon
> Akunanse (if any).

**The family is stopped, not half-built.** Three clauses need rules the
engine doesn't have, and no built card uses:

1. **A title granted by a modifier or a reaction in a referendum.** The
   engine's title cards are political actions (Justicars, Praxis Seizures,
   Crusades), masters (Regent) and actions (Fee Stakes), each granting the
   title as its own effect resolves. None is played in the polling step.
   `kholo` is a `VampireTitle` (0.12.47) keyed by clan in
   `titleContestKey`, but nothing puts one in play.
2. **"Not usable if there are any older ready untitled Laibon X."** A gate
   on every vampire at the table, by age and title. No built usability rule
   compares the player's vampire with the oldest of a clan.
3. **"Whenever …, move this card to (one of) the oldest ready untitled
   Laibon X (if any)."** A standing rule that moves the card by itself,
   across Methuselahs, whenever the board changes. The nearest built
   reads (Brujah Debate's "one of the oldest Brujah", Gurchon Hall's "the
   two oldest ready vampires you control") are asked once, at a set
   moment, among one player's vampires; none watches the whole table.

Each kholo is now refused with the moving sentence quoted
("a card that moves itself to another vampire has no built rule yet"), in
place of the generic "cards that stay in play" refusal.

**Open rule questions** (for whoever builds the kholos as cards):

- When the card moves to a vampire another Methuselah controls, who
  controls the card? P. 16 keeps a card put on another Methuselah's minion
  with the player who played it, but a title card "represents" its
  bearer's title, and the card says "move", not "put".
- "Only usable during a referendum": does the 2-vote title count in the
  referendum it is played in? The card is played in the polling step,
  where a titled vampire's votes are cast. Not checked against the
  rulings here; read them before building.

Dealt totals: unchanged at 1,469. Step 6 is complete: every family that
stays in play has its reader, or a recorded stop.

### The play count

Each browser counts which unbuilt cards were played by hand at its
tables, and which vampires from clans that aren't open were dealt, under
the key `vtes-hand-play-counts`. The `vtes-` prefix puts
it in backups (`backup-design.md`). The Deck Builder's card search shows
the count beside each unbuilt card, and can sort by it. The count then
helps pick the next card waves.

Profiles are local only (owner, 2026-09-04), so the count is too. It
measures your own tables, not everyone's.

### 9.9 Whom an action is aimed at (December 24, 2026)

An action is directed because of what it targets. A printed "Ⓓ" is only "a
reminder that the action is typically directed" (p. 25). The engine doesn't
know a hand card's target, so where the text allows both, the player says whom
the action is aimed at as they announce it.

- **Read from the text.** `readAim` (`src/ui/handaim.ts`) reads each action
  mode, with the line that it repeats, and each action that a hand vampire or a
  permanent prints. It gives `aim: "either"`, or nothing when only one way fits.
- **It fails toward both ways.** It takes out what surely isn't a target
  ("this vampire", "a vampire you control", "a card from your ash heap", "2
  blood"), and anything left keeps both ways. An offer that's too wide is a
  choice that the player can make correctly, and a missing one isn't.
- **No Ⓓ:** both ways when the text can target something that another Methuselah
  controls. That includes a card on your own minion ("Burn a contract on a
  minion you control"), because a master there belongs to its player (p. 9).
- **Ⓓ:** both ways when the text can target your own ("Lock a ready minion"),
  and directed only when it can't ("controlled by your prey").
- **Always one way:** a bleed and a rush, whose targets the engine knows; a card
  that moves another from an ash heap; a political action; equipping,
  employing, and recruiting; and a line that says "This action is undirected"
  (Shattering).
- **A card that puts itself in play** is read only for what happens as the
  action resolves. The rest is used from play.
- **In the engine,** `actionTargetSeat` with `orUndirected` offers the way
  `undirected` beside one option for each other standing Methuselah.
- **A def saved before this change** has no `aim`, so it keeps the printed Ⓓ's
  way and its option IDs.
- **One Methuselah at a time.** An action that targets the minions of several
  (Wave of Insanity [DEM]) is directed at all of them (p. 25), and hand play can
  aim it at only one.

On December 24, 2026, 56 of the 160 action modes, in 36 cards, 25 of the 55 hand
vampires' actions, and 4 of the 7 permanents' actions are aimed either way.

Tested in `tests/cards/hand-play-aim.test.ts`.

## 10. Owner questions

All five were answered on December 4, 2026.

1. **The rule.** Do Any card tables fit **No partial cards**, as §0
   draws the line? **Yes, they fit.**
2. **The first build.** One-shot types first, permanents next, and
   combat cards and allies out? **Add combat cards too** (§6). Allies
   stay out.
3. **Unbuilt vampires.** Should Any card tables also deal vampires from
   clans that aren't open yet, with their abilities applied by hand?
   **Yes, any vampire** (§7).
4. **Who gets the tools.** Only the card's player, or anyone at the
   table, as on Meia Lua? **Only the card's player.**
5. **Bots at Any card tables.** Can a person play by hand at a table
   with bots, as long as the bots hold built cards only? **Yes; bots
   stay built.**

## 11. Half-built precons at an Any card table (BUILT 0.12.86)

**The report (owner, December 11, 2026):** the half-built precons that
hand play can deal weren't in the lobby's or the Deck Builder's precon
list.

**Why:** `build-registry.mts` puts a legacy precon in the registry only
when it's whole (`libertine-ball-design.md` §5), and both lists read the
registry. A half-built deck never reached them.

**What hand play can deal:** a deck is dealable when every card in it is
built or passes the importer's own checks (`handCardDef`,
`handVampireDef`), and its shape is legal (p. 4, p. 14). On December 11,
2026, that was **one** deck of 36: Third Edition *Brujah antitribu*, with
2 cards played by hand. Each of the others has at least one card hand
play refuses. Allies, enter-combat vampires, stealing and damage outside a
strike are the commonest.

**The owner's choice:** list the dealable decks, and also list the rest
**greyed out** with what blocks them. Dealing a deck with its refused
cards left out was declined: it isn't the printed deck, and most would
fall below p. 14's minimums.

### As built

- **Data:** `build-catalog.mts` writes the half-built legacy precons to
  `catalog.json` as `handPrecons`. The engine never imports that file.
  They're filtered by the same owner rulings (2026-09-15) as the "Precon
  decks outside V5" report: bundles and singles lists aren't decks, and an
  original gives way to its re-release. Both scripts now read those lists
  from `config/legacy-precons.json`, so the two can't drift.
- **Verdict:** `handPrecons` in `src/ui/handprecons.ts` sorts each deck into
  dealable or blocked, with the blocking cards and reasons.
- **Dealing:** `handPreconSource` turns a dealable deck into a `paste`
  source named as the precon is ("Brujah antitribu — Third Edition"). So
  it goes through `importDeck` with the catalogue, the path every Any card
  deck takes. That path deals the unbuilt cards by hand, refuses them to a
  bot (§4), and reaches a host unchanged. No new kind of deck source was
  needed.
- **Lobby:** the deck picker shows **Older decks, played partly by hand**
  only at an Any card table, and only for a person's seat. A guest sees it
  for their own seat. Bot seats never see it.
- **Deck Builder:** the Build tab shows the same section. A dealable deck
  opens as a copy. Its note says only an Any card table deals these decks.
- **Greyed out:** a blocked deck is a `div`, not a disabled button, so its
  tooltip with every blocking card and reason still shows. The button text
  names the first three blocking cards.
- **Tests:** `tests/ui/handprecons.test.ts`. The positive control was
  Third Edition *Brujah antitribu* until wave 137 made it whole (0.13.14),
  which left no real deck dealable. It is now a built fixture: *Anarch
  Barons* with its two refused cards swapped for cards of the same deck
  and kind, so 23 cards (vampires among them) go to hand play. Sabbat War
  *Brujah antitribu* is the negative, pinned to Pier 13's reason (it was
  Survivalist's until Survivalist was built). The tests also check that a
  Starter Kit is greyed out for its shape, and that no whole precon,
  bundle or re-released original is listed. They also check that the deck
  reads back copy for copy, deals at an Any card table, and is refused to
  a bot and by a Whole cards only table.

## 12. Five more tools for the half-built precons (design, December 11, 2026: APPROVED, §12.10)

**The request (owner, December 11, 2026):** make more cards in the
unfinished legacy precons playable by hand.

**What blocks the precons.** 34 half-built precons have a legal deck
shape. Hand play deals one of them (§11). In the other 33, the most
common refusals are these, counted over the whole catalogue (the precon
cards are a subset):

| Refusal | Catalogue | In a precon |
| --- | --- | --- |
| Damage outside a strike | 37 | 12 |
| A restriction on an opponent that no rule enforces | 67 | 14 |
| A vampire's printed "enter combat" action, and other ways to start a combat | 45 + 11 | 13 + 5 |
| Putting a card into play | 45 | 11 |
| "Does not unlock as normal" | 13 | 2 |

Allies (11 precon cards) stay out by the owner's answer in §10. The
catch-all "a combat effect no tool applies" (33 precon cards) is 33
different effects, so no single tool shortens it.

### 12.1 A correction to the first estimate

The first estimate said these five tools would make Black Hand
*Toreador antitribu* fully playable. **They don't.** The estimate read
only each card's first refusal. Read again with that clause taken out:

- **Deploy the Hand** puts target counters on Methuselahs. Then, in each
  of those Methuselahs' own unlock phases, *they* choose a minion to take
  the damage. Only the card's player gets a hand window (§2), so no
  window reaches that choice. The reader misses this today, because "During
  his or her unlock phase" isn't in the other-Methuselah's-phase pattern
  (§9.8, 0.12.56 defect 4). It's refused only because the damage comes
  first. See §12.7.
- **Wooden Stake** is also transferred to the vampire it sends to torpor,
  and "no tool moves a card in play from one minion to another". Its
  "doesn't unlock as normal" lasts only "as long as he or she remains in
  torpor", a condition no built rule checks.
- **Venere Carboni** is freed by §12.5.

So this section frees cards across many precons but, on its own, **no
whole deck**. The deck closest after it is still *Toreador antitribu*,
blocked by Deploy the Hand and Wooden Stake. Those two are better built as
real cards in the card-wave session (question 1).

### 12.2 Damage outside a strike

**The rule.** "Any damage not inflicted by a minion either as a strike,
or by an explicit effect ('this minion inflicts...') is environmental"
(p. 31). Damage that isn't a strike can't be dodged (p. 31). A vampire
mends damage with blood, and one that can't mend it all goes to torpor
(p. 31, p. 34).

**What the engine has.** `ops.applyEnvironmentalDamage(minion, amount,
aggravated)` lands damage outside combat with `source: null` and no
prevention window, through the same `applyResolvedDamage` that combat
uses. Combat damage enters only through the private `pushPendingDamage`
(§9.5 fault 3).

**Two shapes, two answers:**

1. **Outside combat, in a window the card's player already gets**
   (action resolution, a master, a reaction, an after-resolution
   ability). Precon cards: Edged Illusion, Brick Laying `[POT]`,
   Illegal Search and Seizure, Bloodstorm of Chorazin, The Crocodile
   Temple, Jaroslav Pascek and Tanginé (their printed actions).
   - **New tool:** `hand:damage:<minion>`, one point per use, offered up
     to the amount the card prints. The reader stores the amount and
     whether it's aggravated in the def, so the table can't deal more or
     different damage than the card says.
   - **New op:** `ops.applyDamageOutsideCombat(minion, amount, aggravated,
     source)`. `applyEnvironmentalDamage` becomes its `source: null`
     case. "This minion inflicts" (Jaroslav, Tanginé) passes the minion
     as `source`, because "immune to damage from …" reads it.
   - **Preventable damage.** No built card prevents damage outside
     combat (checked on December 11, 2026, by text). So preventable and
     unpreventable damage land the same way today. A guard test fails the
     day a built card can prevent damage outside combat, so the
     difference can't go unnoticed (question 2).
2. **In combat, each round, from a card in play** (Razor Bat, Elephant
   Guardian, Petaniqua). No tool: it's read into the existing
   `combatRoundDamage` static where the sentence matches it exactly, so
   the engine applies it through `pushPendingDamage` as it does for built
   retainers. Razor Bat matches (`{ amount: 1, ranged: true }`). Elephant
   Guardian ("the acting minion … if the range is close") and Petaniqua
   ("before range is determined", rounds after the first) don't, and stay
   refused.

Damage the reader can't place in either shape stays refused.

**Built (0.12.93).**

- **Reader:** `readDamage` in `src/ui/handcards.ts` replaces the old
  `NO_TOOL` damage entry and runs after `NO_TOOL`, so a card refused for
  another reason keeps it. It stores `HandDamage` (amount, `aggravated`,
  `byMinion`) per mode on a library card (Brick Laying deals it only at
  superior; a line that isn't a mode gives it to every mode), on the def
  for a permanent's ability, and on a hand vampire.
- **Who inflicts it:** no subject (an imperative, "to inflict", "an action
  that inflicts") or "takes" is environmental. A minion subject ("He can
  inflict", "This Baali inflicts") is `byMinion`, accepted only where the
  window knows that minion: a hand vampire, and Action, Action Modifier
  and Reaction cards. A card subject ("this weapon inflicts") is refused.
- **Refused, with the sentence:** damage in a combat sentence ("combat",
  "strike", "round", "range"), "R" or "additional" damage, an "X" amount,
  and damage printed in more than one way.
- **Window:** `raiseHandWindow` carries the damage, the card's minion
  (`actor`) and a per-minion tally (`dealt`) from one raise to the next.
  The tool offers 1 point on each minion still under the printed amount,
  never while a combat frame is on the stack, and for `byMinion` only
  while that minion is in play.
- **Op:** `ops.applyDamageOutsideCombat`; `applyEnvironmentalDamage` is
  its `source: null` case.
- **Razor Bat:** `ROUND_DAMAGE` matches its sentence exactly, on a
  retainer or equipment only, into `HandCardDef.combatRoundDamage`, which
  the permanent's statics carry.
- **Tests:** `tests/cards/hand-play-damage.test.ts`, with the prevention
  guard.

### 12.3 Restrictions on an opponent

**What §9.5 answer 5 already says:** a restriction on an opponent is read
into the def and enforced by an existing engine rule where one fits, so a
bot is bound as a person is. A card with no matching rule is refused.
The 67 cards are many shapes, not one. These have a rule already:

| Sentence shape | Existing rule | Precon cards |
| --- | --- | --- |
| "Allies cannot block her" | `alliesCannotBlock` | Stanislava |
| "He cannot block vampires of those clans" | `cannotBlockClans` | Reginald Moore (with §12.4) |
| "… cannot act this turn" | `cannotActThisTurn` | Brother in Arms, Create Gargoyle, Hatchling (each has another refusal) |
| "… cannot cast any votes or ballots" | `cannotCastVotes` (the scope "in this referendum" is checked at build time) | Confusion of the Eye |
| "… cannot block or play reaction cards" | `blockRestrictions.cannotBlock`, `noReactionsFrom` | Blind Spot |

Each mapping is confirmed against the rule's readers at build time
(lesson: "a field at TWO levels needs its READER checked"). Shapes with
no rule stay refused: "Contracts cannot be placed on Iliana", "Frenzy
cards cannot be played on Aleister", "cannot gain blood" (Ex Nihilo), and
"Minions with any of your corruption counters cannot block him".

**Not a restriction on an opponent:** Heidelberg Castle's "Cannot be
used during an action" limits the card's own ability. It's misfiled, and
it's read as a timing limit on `hand:use` instead.

**Built (0.12.96).** `readBlockBars` in `src/ui/handcards.ts` runs in
`handVampireDef` after the rush reader. It takes out a sentence "<who>
cannot (attempt to) block <him|her|them|name>." where <who> is:

- "Allies": `HandVampireDef.alliesCannotBlock`, carried as Libertas's
  `alliesCannotBlock` static.
- A clan list ("Toreador and Toreador antitribu"), each name in
  `ALL_CLANS` after the registry's aliases, or "(Allies and) vampires with
  capacity N or less|more": `HandVampireDef.cannotBeBlockedBy`, carried
  as Rexton's and Cloak of the Abalone's static.

Both statics are read by `mayAttemptBlock`, which builds every seat's
block options, so a bot is bound as a person is. Any other <who> (a
title, "younger", a named vampire) stays in the ability for the
restriction readers to refuse. Newly dealt: Antoinette Dubois, Lord
Fianna and Sha-Ennu. Tests: `tests/cards/hand-play-restrictions.test.ts`.

**Checked against the tree, the table above was wrong for most of its
precon cards** (the §12.1 mistake again: it read each card's first
refusal only):

- **Stanislava** stays refused. Her bar is read, but "Retainers employed
  by minions opposing Stanislava in combat lose their abilities" has no
  rule, so a bot's retainer would keep them. A new `NO_TOOL` entry
  refuses "lose their abilities". **Defect found:** it also catches
  **Midget**, dealt before 0.12.96, whose "animal retainers lose their
  abilities" binds every seat's retainers with nothing enforcing it.
- **Reginald Moore** is built (0.13.09, §12.10.4 "Built"): his rush bar
  is `cannotRushClans`, read in `rushTargetOk`.
- **Blind Spot** is built (0.13.10, §12.10.4 "Built"): a turn-long
  `minionBars` entry, read in the block check and the reaction gate.
- **Confusion of the Eye** stays refused. Its scope is one referendum,
  which is `ReferendumFrame.abstaining` (Scalpel Tongue), not the lasting
  `cannotCastVotes`. It also prints "If the referendum requires a titled
  vampire, the referendum fails" and "Not usable on a referendum that is
  automatically passing", which no hand tool applies.
- **Brother in Arms, Create Gargoyle and Hatchling** become a minion as
  they resolve, which no hand path does; their "cannot act this turn"
  binds that minion (§12.10.4, question 16, 0.13.08).

Reginald Moore and Blind Spot are built; Stanislava and Confusion of the
Eye stay refused (§12.10.4, question 14).

### 12.4 Vampires and cards that start a combat

**Printed rush actions (45 vampires, 13 in precons).** "Faruq may enter
combat with any Assamite controlled by another Methuselah as a Ⓓ
action." Library cards with "Ⓓ Enter combat with …" are already played
by hand as a rush (`readRush`, step 4, `hand-rush-design.md`). A vampire's
printed action is read only as a plain action, so it's refused to keep its
kind. **The change:** the vampire reader sends a printed "enter combat
with … as a Ⓓ action" to `readRush`'s target reader, and the vampire
offers it as a rush, its target chosen at announcement (p. 25). Seven
built vampires already work this way (such as Theo Bell (G6) and Uta
Kovacs). An "in that combat" rider is read only where a built credit
fits ("+1 strength" is `addCombatStrengthTo`). Anything else keeps the
vampire refused.

**Other "enters combat" sentences (11 cards).** The regex catches three
different things:

- **A trigger** ("When Michael enters combat, you may draw 1 card"): a
  `hand:use` offer to the vampire's player when the combat frame is
  pushed. It's a choice frame, not a combat step, so `settleCombat`,
  `combatDecision` and `applyCombatPass` don't change.
- **A restriction** ("cannot … take actions to enter combat with them"):
  read into a rush-target bar if the engine has one, checked at build
  time, or refused.
- **Another way to start a combat** (Blithe Acceptance, Michael
  diCarlo): stays refused. Big Game waits on its Red List branch, as in
  `hand-rush-design.md`.

**Built (0.12.95).** In `handVampireDef`, before the plain-action
reader:

- **The rush.** "<Name/He/She> can|may enter combat with <target> as a
  (+N stealth) Ⓓ action (that costs N blood|pool)." becomes
  `HandVampireDef.rush`. The hand vampire's spec then carries it as
  `CardSpec.rush`, so the crypt compiler's `rushGrant` offers
  `act:<name>:<id>:<target>` and re-asks the target at resolution, as
  for the built Theo Bell (G6). The target terms read are: a, an or any;
  ready; locked, younger or older; minion or vampire; "of capacity below
  N"; and "controlled by another Methuselah" or "controlled by your
  predator or prey". `CardSpec.rush` gains `youngerOnly` and `olderOnly`,
  which `rushTargetOk` already checked for a library rush. Any other term
  (a clan, a sect, an ally, "who is not …") is refused with its sentence.
  So is a rider "in the resulting combat" (Massassi), because the crypt
  rush carries no credit for one. Another minion's rush at this vampire
  (Giangaleazzo) keeps its old refusal.
- **The trigger.** "When|After <Name> enters combat, <effect>" sets
  `entersCombat`, and the effect stays as the ability. A new kernel hook,
  `CardHandler.onCombatBegan`, is fired from `pushCombat` for every card
  in play (`allEntries()`, so a crypt card's own entry is reached). The
  hand vampire's handler raises its window there for its controller,
  above the combat frame, when it is a combatant. That is a choice frame,
  not a combat step, so `settleCombat`, `combatDecision` and
  `applyCombatPass` are untouched.
- **Restrictions and other combat starts** (Reginald Moore, Michael
  diCarlo, Radeyah's "As a Ⓓ action, …" word order) keep the `NO_TOOL`
  refusal.

Newly dealt include Amelia, Barachiel, Beast, Dafina Hanganu, Dorka,
Ebanezer Roush, Ellen Fence, Ghede, Glycon, Gustaphe Brunnelle, Jeremy
MacNeil, Langa, Nathaniel Bordruff, Pariah, Roxanne, Shiloh Marie, Tupdog
and Wynn (rushes), and Michael Luther and Daliah (triggers). Tests:
`tests/cards/hand-play-rush.test.ts`.

### 12.5 Putting a card into play

The move tool (`handplay.ts`) has no path into a ready region. Three
shapes:

1. **Your own vampire, from torpor to your ready region** (Venere
   Carboni: "If Venere is in torpor during your unlock phase, he may burn
   1 blood to move to your ready region"). This isn't the leave-torpor
   action (p. 34), so it's not an action and can't be blocked. **New
   path:** `hand:move:<minion>:ready` from your own torpor, through a new
   `ops.moveTorporToReady(minion)`.
2. **A vampire from your uncontrolled region to your ready region**
   (Jibade el-Bahrawi, Azaneal). **New path** to the existing
   `ops.moveUncontrolledToReady(seat, minion)`.
3. **A card fetched into play onto a minion** (equip, employ, recruit:
   Topaz, White Lily, Guillaume Giovanni, The Summoning, Jack of Both
   Sides, Goblinism, Possession). The fetched card must itself be built or
   dealt by hand, and then come into play through step 6's compiler, as
   if played. That's a larger piece (question 3). Until then, it stays
   refused.

**Built (0.12.97), path 1.** `handVampireDef` in `src/ui/handcards.ts`
reads the exact sentence "If <name> is in torpor during your unlock
phase, he may burn 1 blood to move to your ready region" into
`HandVampireDef.torporToReady` and takes it out of the ability, so
`NO_TOOL`'s "to your ready region" never sees it. Any other cost, phase or
wording keeps the "into play" refusal.

This is a departure from the shape above. It isn't a move-tool option in
a hand window. It's a built ability option on the vampire,
`ability:<name>:<id>:ready`, that `handVampireHandler` offers in the
`turn.unlock` window, so the table can't use it outside its timing.
`ops.moveTorporToReady` wasn't needed: the option burns 1 blood and emits
`LeftTorpor`, as the built rescues do, and that event returns the vampire
to its own controller's ready region. The option is offered only when all
of these are true:

- it's the unlock phase of the vampire's controller;
- the vampire is in that seat's torpor;
- the vampire has 1 blood to burn.

No action frame is pushed, so nothing can block it (p. 34). Tests:
`tests/cards/hand-play-torpor.test.ts`.

**Path 2: the shape above doesn't fit its cards.** Jibade el-Bahrawi and
Azaneal don't move a vampire. Their text changes an action that does:
"gets +1 stealth when … taking an action to put a vampire in play", and
"Actions to put vampires in play cost Azaneal -1 blood or pool". A move
tool from the uncontrolled region wouldn't make either card do what it
prints. The owner's answer to question 4 (December 11, 2026) was "Build
the action". The design for that is below and waits on questions 5 and 6.

**Path 2 design (0.12.98, for owner review).**

*The action is already in the pool.* The 0.12.97 note above and
`docs/first-blood-ventrue-design.md` §1 item 3 both say that no action in
the pool puts a vampire in play. That's wrong, and it was wrong when it was
written. Six built action cards do it, each with "Put this card in play.
It becomes a … vampire":

| Card | Admitted |
| --- | --- |
| The Embrace | 2026-10-06, before João Bilé's tag (2026-11-10) |
| Third Tradition: Progeny | built |
| Creation Rites | built |
| Tumnimos | built |
| Waters of Duat | built |
| Childe of the Revolution | built |

The first-blood note itself reads the phrase as "an Embrace-style action",
so this is the reading already on record, applied to cards it missed.
Gather stays out, as that note says: its action puts Gather in play, and
the vampire moves later, in the influence phase.

*A defect in a pool card.* João Bilé (G4) is in the pool. His "+1 stealth
during actions to put vampires in play" reads the `putsVampireInPlay` tag,
and none of the six actions carries it. His stealth has never applied.

*The build.*

1. **The tag is derived, not written six times.** The spec compiler adds
   `putsVampireInPlay` to `permanentTags` for every handler whose mode
   has a `becomesVampire` effect. That's the same central place that adds
   `equipment` (`cards.ts`, the `isEquipment` block), so a seventh such
   card can't forget it. This fixes João Bilé.
2. **Hand play reads the action's name as a name.** `NO_TOOL`'s "put … in
   play" pattern fires on "an action to put a vampire in play", which
   names an action and does nothing itself. That exact phrase is taken out
   first, as `recruits?(?! action)` already does for recruit actions.
3. **Jibade's two sentences become built statics,** read on their exact
   wording only:
   - "Jibade gets +1 stealth when recruiting, employing, or taking an
     action to put a vampire in play" becomes two conditional stealth
     statics: `{ stealth: 1, actionCardTypes: ["ally", "retainer"] }` and
     `{ stealth: 1, actionCardTags: ["putsVampireInPlay"] }`. One action
     card can't match both, so the bonus is never +2.
   - "Allies and retainers cost him 1 less blood or pool" becomes
     Máddji's `playCostMod`: `{ amount: -1, pays: "bloodOrPool",
     cardTypes: ["ally", "retainer"], minions: "bearer" }`.
4. **Azaneal's sentence becomes a built `playCostMod`:** `{ amount: -1,
   pays: "bloodOrPool", cardTypes: ["action"], tags: ["putsVampireInPlay"],
   minions: "bearer" }`. "Infernal" is already read.
5. **A cost change is enforced, never left to the table.** A cost cut
   loosens a gate: Azaneal with 1 blood can play The Embrace (2 blood), so
   by owner answer 5 it has to go through a built rule. `VAMPIRE_FORCED`
   has no cost pattern today, so any other hand vampire that prints one is
   left for the table to honour. The build adds the pattern after steps 3
   and 4 take their sentences, and reports which dealt vampires it newly
   refuses.

Jack Drake (G4) stays refused: "When you put a younger vampire in play
from your uncontrolled region" is influencing, not an action. Thicker
than Blood stays refused: its Blood Brother circle has no reader.

*Tests* (`tests/cards/puts-vampire-in-play.test.ts`):

- The tag is on all six handlers and on no other handler in the registry.
- João gets +1 stealth on The Embrace. He gets nothing extra on a bleed
  or on Gather. A vampire without his ability gets only the card's own +1.
- Jibade (by hand) gets +1 on The Embrace and +1 on an ally, never +2, and
  nothing on a bleed. An ally costs him 1 less.
- Azaneal (by hand) pays 1 blood for The Embrace, and can play it with 1
  blood. Azaneal pays full price for an action card without the tag.
- Each verdict: Jibade and Azaneal are dealt. A changed wording of either
  sentence is still refused.

**Built (0.12.99), path 2, with questions 5 and 6 as recommended.** Two
departures from the design above:

- **The tag lives in the compiler, not in `backfillCentralQueries`.**
  `actionTagsOf(spec)` in `compile.ts` returns an action card's printed
  `actionTags` plus `putsVampireInPlay` when a mode has `becomesVampire`.
  The handler's `permanentTags` and `costOf` both read it. Building it
  first in `backfillCentralQueries` found a second defect: **the gate and
  the payment read different tags.** `costOf`, which decides whether a
  play is offered, read only `spec.permanent.tags`, while payment
  (`pricedCardOf`) reads the handler's `permanentTags`. Azaneal was charged
  1 blood for The Embrace but wasn't offered it with 1 blood. This is the
  Aranthebes pool-cost defect's shape (2026-08-31). `costOf` now reads the
  union of both tag lists for an action card.
- **Step 5 isn't built.** The audit found that a cost pattern in
  `VAMPIRE_FORCED` takes **54** dealt vampires out of hand play (1,513 to
  1,461). Most print a shape a built `playCostMod` already has, such as
  "Cards requiring Quietus [qui] cost Izhim 1 fewer blood" (Libertas's
  `requiresDiscipline`) or "Allies and retainers cost Regina 1 fewer blood
  or pool" (Máddji's). Those cost sentences stay for the table to honour,
  as they did before 0.12.99. The owner chose A; the split is in §12.10.1
  (0.13.00), built in 0.13.06.

`docs/first-blood-ventrue-design.md` §1 is corrected. Hand play went from
1,513 to 1,515: Jibade el-Bahrawi and Azaneal.

**Path 3 design (0.13.01, for owner review).**

*The list above is too short.* Path 3 named seven cards. The refusal that
holds them back is one `NO_TOOL` pattern, "putting a card into play waits
for permanents played by hand", and it refuses **43** hand cards (26
vampires, 17 library cards), audited December 12, 2026. Its wording is
also stale: permanents played by hand were built in 0.12.55 to 0.12.66.

Most of the 43 don't put a card in play. Like path 2's "an action to put
a vampire in play", their sentence *names* an equip, recruit or employ
action and changes it. The pattern fires on the verb.

*What the engine already has.*

- **`playFromHand`** (`spec.ts`, `docs/play-from-hand-design.md`): an
  effect that brings an equipment, ally or retainer from hand onto a
  minion, as if played (Angel's Gift, Contraband, Pack Alpha, Piper). It
  takes `from: "library"` for a search (Magic of the Smith,
  `docs/library-search-design.md` §7). It has no cost-cut field.
- **Conditional stealth statics** on `actionCardTypes` and
  `actionCardTags` (Jibade, João Bilé).
- **`handSizeAura` with `perLocation` and `whileReady`.** Guillaume
  Giovanni's hand-size sentence is already a built shape.
- **`oweUnlockAtEndOfTurn`** (Zephyr).
- **Split the Veil** moves an ally from the ash heap to the ready region.
  No built effect moves a *vampire* from an ash heap, and `playFromHand`
  can't take a card from an ash heap or another seat's hand.

*The 43, by what each needs.*

| Group | Cards | What it needs |
| --- | --- | --- |
| A. A stealth rider on the named action | Guillaume Giovanni (G4), Sébastien Goulet (G3 ADV), Adhiambo (G4) | Reader only: Jibade's statics. Adhiambo's "weapon card from your hand" is `actionCardTags: ["weapon"]`; his "actions to enter combat" is checked against §12.4's rush at build time, and he is refused if it doesn't fit. |
| B. An unlock after the named action succeeds | Enkidu (G4), Baba Yaga (G5), Szechenyi Jolán (G3), Yusuf (G2) | Enkidu: `oweUnlockAtEndOfTurn`, on a successful employ. The other three unlock at once, once each turn, or "during the discard phase". Each is built only if an existing unlock offer fits its timing; otherwise refused by name. |
| C. A cost change on the named action | Ivan Krenyenko (G2 ADV), Martino della Passaglia (G6), Joshua Tarnopolski (G3), Erichtho (G3), Marie Faucigny (G3), Grimgroth (G6) | Joins question 7 (§12.10.1). Ivan, Martino and Joshua fit Anne-Marie's and Máddji's shapes. Erichtho fits if `mage` covers both allies and retainers. Marie ("non-weapon") and Grimgroth (payer by clan) are refused for §12.10.1's reasons. Built with the 39 (0.13.06). |
| D. Requirements waived | Petaniqua (G4 ADV), Winterlich (G6) | "Can recruit a werewolf (changeling) ally as if she met the requirements". Loosens a gate, so it needs a built rule (§10). `modesPlayableBy` already takes `ignoreRequirements`; a new static would pass it on the ordinary recruit for those tags. Question 9. |
| E. An effect plays a card from your hand | Jack of Both Sides, Children of Stone, Castiel (G3), Fatima al-Faqadi (G2), White Lily (G4) | `playFromHand`. The two library cards need a new cost-cut field ("reduced by 1 pool or by up to 2 blood"; "by 1 pool or 1 blood"). The three vampires get a built ability option before range is determined, once each combat, as Angel's Gift is offered; Castiel's only while he has no melee weapon. |
| F. A library search into play | The Summoning (superior), Goblinism (superior), Bindusara (G2) | `playFromHand` with `from: "library"`. Goblinism's haven goes on the vampire. Bindusara's named locations go to the seat; that's checked against Magic of the Smith's search, which so far only places equipment. |
| G. From an ash heap | Kiss of Lachesis, Grasp the Ghostly, Filchware's Pawn Shop; Possession, Daemonic Possession, Blessed Resilience | New kernel code: `playFromHand` from an ash heap (any seat's) for the first three, and a vampire move from an ash heap to the uncontrolled or ready region, with N blood, for the second three. Question 10. |
| H. Each its own rule | Topaz (G4), Zhenga (G4), Jack Dawson (G2), Sutekh (G2), Eric Kressida (G4), Sonja Blue (G4), Demdemeh (G4), Lorenzo Detuono (G5), Afifa (G4), Jack Drake (G4), Undue Influence, Static Virtue, Sunset Strip, Redcap Wilder | Stay refused, each with its own reason (below). |

Group H, one line each:

- **Topaz:** takes equipment from the prey's hand: a new source zone and a
  hand reveal.
- **Zhenga:** X blood at announcement buys X extra plays on success.
- **Jack Dawson:** equips when he moves from uncontrolled to ready, an
  influence-phase trigger with no reader.
- **Sutekh:** gains pool after a successful recruit of a mummy ally: no
  success trigger on card type.
- **Eric Kressida:** path 1's shape in another seat's discard phase, paid
  with the Edge. It's the closest to built, but path 1 reads one exact
  sentence and a second timing is new code.
- **Sonja Blue:** another seat (the predator) pays to move her.
- **Demdemeh:** turns a retainer into an ally.
- **Lorenzo Detuono:** takes control of the opposing minion.
- **Afifa:** "Gehenna card" has no tag.
- **Jack Drake:** influencing, not an action (path 2).
- **Undue Influence, Static Virtue:** each moves cards by its own count.
- **Sunset Strip:** a lock ability that cuts a recruit cost; it waits with
  question 7.
- **Redcap Wilder:** its superior mode changes its own employ cost; it's
  checked against the built mode cost at build time, and stays refused if
  that doesn't fit.

*The build, if approved.*

1. **The refusal is split.** `NO_TOOL`'s pattern skips an exact "<verb>
   action" phrase, as path 2 did for "an action to put a vampire in play",
   and the words that remain refused get a reason that names what's
   missing, not the stale one.
2. **Path 3a:** groups A and B, by reader.
3. **Path 3b:** group E: the cost-cut field on `playFromHand`, the two
   library cards, and the before-range ability on the three vampires.
4. **Path 3c:** group F, the library searches.
5. Groups C, D and G wait on questions 7, 9 and 10. Group H stays refused.

Every card that stays refused keeps a test that pins its reason.

*Tests* (`tests/cards/hand-play-fetch.test.ts`):

- Each dealt card does what it prints, and a changed wording is refused.
- Guillaume gets +1 stealth on an ally and a retainer, and nothing on a
  bleed or an equip. Adhiambo gets +1 on a weapon equip and nothing on a
  non-weapon equip.
- Enkidu unlocks at the end of the turn after a successful employ, and
  not after a blocked one or after a recruit.
- Jack of Both Sides is offered only for an equipment or retainer in hand,
  costs 1 pool less or up to 2 blood less, never below 0, and isn't
  offered with no such card.
- White Lily is offered a weapon from hand before range, once each combat:
  not a second time, not after range, and not for a non-weapon. Castiel
  isn't offered one while he holds a melee weapon.
- The Summoning's superior recruits an ally from the library with its
  cost, offers "find none", and shuffles. Its basic mode stays a search
  to hand.
- Each group H card is refused with its own reason, not the old one.

**Built (0.13.02), path 3a: groups A, B and D.** Questions 8 to 10 were
answered as recommended. Five vampires are newly dealt, and no card that
was dealt before is lost (checked by comparing every catalog verdict
against 0.13.01):

| Vampire | Sentence | Built rule |
| --- | --- | --- |
| Guillaume Giovanni (G4), Sébastien Goulet (G3 ADV) | "+1 stealth during (on) recruit and employ actions" | `HandVampireDef.recruitEmployStealth`: Jibade's conditional stealth on `actionCardTypes: ["ally", "retainer"]` |
| Enkidu, The Noah (G4) | "If Enkidu successfully performs an action to employ a retainer, he unlocks at the end of the turn" | New static `unlockAfterSuccessfulPlay`, read in `enterPermanentFromAction` beside NRA PAC's promise: it sets `unlocksAtEndOfTurn` on the actor when a card of a listed type enters play from its action |
| Petaniqua (G4 ADV), Winterlich (G6) | "can recruit a werewolf (changeling) ally as if she met the requirements of playing that card" | New static `recruitsAsThoughRequired` (ally tags), read at the top of `requirementRefusal`, the one requirements function. No werewolf or changeling ally prints a Discipline, so `modeRefusal` needs no waiver |

The pool has one werewolf ally (Double Deuce) and no changeling ally, so
Winterlich's waiver has no card to meet yet. It's correct and harmless,
and its test pins that it doesn't reach a werewolf.

Four stay refused, each with its own reason, read on the sentence before
`NO_TOOL`:

- **Adhiambo (G4):** stealth on "actions to enter combat" has no built
  rule. No `ConditionalStatic` field names a rush.
- **Baba Yaga (G5):** her unlock is immediate and once each turn; the
  built promises are at the end of the turn or in the discard phase.
- **Szechenyi Jolán (G3), Yusuf (G2):** "can unlock during the (next)
  discard phase" is free. The built discard-phase unlock offer (Fiendish
  Tongue) costs 1 blood. The pattern names their two wordings only:
  Idalia's "a successful equip action" never reached `NO_TOOL`, so she
  stays dealt as she was.

`NO_TOOL`'s refusal now reads "putting a card into play needs a hand tool
that isn't built yet (§12.5 path 3)". It refuses 34 cards, down from 43.

Tests: `tests/cards/hand-play-fetch.test.ts`.

**Built (0.13.03), path 3b: group E.** Four cards are newly dealt, and no
card that was dealt before is lost (checked by comparing every catalog
verdict against 0.13.02):

| Card | Sentence | Built rule |
| --- | --- | --- |
| Jack of Both Sides | "This vampire equips or employs an equipment or retainer from your hand. The cost of that card is reduced by 1 pool or by up to 2 blood." | New `HandCardDef` mode field `fetch`, read on the exact line. The action's effect is the built `playFromHand`, chosen at announcement as Biothaumaturgic Experiment's is. No window opens. |
| White Lily (G4), Fatima al-Faqadi (G2) | "Once each combat, before range is determined, … can equip with a weapon from your hand (requirements and cost apply as normal)." | New `HandVampireDef.combatEquip` (`once`): the built `playFromHand` for a `weapon`, offered as the vampire's ability in `combat.beforeRange` while it's a combatant. It's latched in the combat frame's `usedThisCombat`. |
| Castiel (G3) | "If Castiel is in combat and does not have a melee weapon before range is determined, he can equip with a melee weapon from your hand (requirements and cost apply as normal)." | `combatEquip` with `unlessHolding: ["melee"]`. It isn't latched, so each round's step offers it again until he holds a melee weapon. |

The cost cut is a new `PlayFromHandFilter.costCut` field, `{ pool, blood }`:

- There's one option for each resource the card costs. A card that costs
  pool gets the pool cut, and a card that costs blood gets the blood cut.
- Each cut is capped at what the card costs, so the cost never goes below
  0. "Up to 2 blood" on a 1-blood card cuts 1.
- A card that costs neither is played at no cost, with no cut to choose.
- The cut rides in the option as one param, `fcut=pool1` or `fcut=blood2`,
  because an option id carries values only. `playCardFromHand` takes it
  as `cut` and charges the reduced price.

**A gap in the design: Children of Stone moves to path 3c.** Its [tha] line
is this cost cut on an equip. Its [vis] and [VIS] lines search "your
library (shuffle afterward) and/or hand for a gargoyle creature retainer".
That's path 3c's library search, so the card stays refused until 3c, as a
card is dealt whole or not at all. Trophy: Retainers' library-or-hand
search (`allyFetchCandidates`) is the built shape to start from.

`NO_TOOL` now refuses 30 cards.

**Built (0.13.04), path 3c: group F, and Children of Stone.** Two cards
are newly dealt, and no card that was dealt before is lost (checked by
comparing every catalog verdict against 0.13.03):

| Card | Line | Built rule |
| --- | --- | --- |
| The Summoning | [PRE] "Search your library for an ally. This vampire recruits that ally (requirements and cost apply as normal). Shuffle afterward." | New `HandCardDef` mode field `search`: the built `searchEquip` (Magic of the Smith's), asked at resolution (p. 48), with `cardTypes: ["ally"]`. Its [pre] line stays a search to hand in the hand window. |
| Children of Stone | [tha] "Equip with an equipment card from your hand and reduce its cost by 1 pool or 1 blood (requirements apply as normal)." | Path 3b's `fetch` with `costCut { pool: 1, blood: 1 }`. |
| | [vis] "Search your library (shuffle afterward) and/or hand for a gargoyle creature retainer and employ it (requirements and cost apply as normal)." | `search` with `tags: ["gargoyle"]` and the new `alsoHand`. A card found in the hand is replaced (p. 7). |
| | [VIS] "As [vis] above, but reduce its cost by 1 blood or pool." | The same, with `costCut { pool: 1, blood: 1 }`. |

The lines are read whole, from a new `MODE_LINES` table, and taken out
before the loosening and `NO_TOOL` scans. What changed in the built search:

- `searchEquip` gained `tags`, `alsoHand` and `costCut`. The frame carries
  the version played (`level`), because Children of Stone's two [vis]
  levels search on different terms.
- Its finds come from one helper, `searchFinds`. It now asks
  `bearerRefuses` too (own-copy uniqueness, a second vehicle, Depravity),
  the question `playFromHandChoices` already asked, so Magic of the Smith
  no longer offers a unique equipment its seat already has. The cost cut is
  one helper, `costCuts`, shared with `playFromHandChoices`.
- An answer's label names the play: "Recruit", "Employ" or "Equip with",
  "from your hand", and the cut.

A hand-dealt retainer now carries its printed kind as tags
(`HandCardDef.kinds`): the words before "with N life", so "Gargoyle
creature with 2 life." is `["gargoyle", "creature"]`, and "Ghoul" and
"Animal" match the tags built retainers carry. Without it, no hand-dealt
gargoyle could be found.

**A gap in the design: Bindusara and Goblinism wait on question 11.** The
design checked Bindusara against Magic of the Smith's search and found
that the play-from-a-pile op (`playCardFromHand`) places only equipment,
retainers and allies. A master enters play only through its own handler,
as it resolves. Bindusara's three libraries and Goblinism's havens (Secure
Haven is a master; Zaire River Ferry is equipment) need that op to place a
master, which is new kernel code. Both stay refused with their old reason.

`NO_TOOL` now refuses 28 cards.

**Built (0.13.05), question 11: a master from a library.** Bindusara and
Goblinism are newly dealt, and no card that was dealt before is lost
(checked against 0.13.04):

| Card | Built rule |
| --- | --- |
| Bindusara (G2) | New `HandVampireDef.actionSearch`, read on his exact sentence. His action, undirected with no stealth, raises the built search on success in place of the hand window. It finds the three named masters, priced on him as normal, or nothing, and shuffles. His "+1 bleed." stays his ability text. |
| Goblinism | Its [MYT] line joins `MODE_LINES` at [myt]'s +1 stealth. It searches for a master or equipment tagged `location`. Each find can go to the hand, shown to the table (`CardSearchedToHand` with no `hidden`). A find tagged `haven` can instead go on the acting vampire, priced as normal. The library is shuffled, then the hand is discarded down ("Shuffle and discard afterward"). [myt] stays a search to hand in the hand window. |

What it needed:

- **The kernel branch.** `enterPermanent`, the op both searches use,
  places a master through a new handler query, `masterEntry`. It goes in
  the seat's region, or on the bearer when the master goes on a minion,
  with the tags and statics its own resolution gives it.
- **What counts as plain.** `compileSpec` answers `masterEntry` only for a
  plain master: no counters, aura, title, payout, controller requirement,
  Discipline, once-per-turn or once-per-game limit, or choice of minion
  other than one of its controller's own. Secure Haven qualifies, and its
  query checks that the bearer is a minion its own play could have
  chosen. Any other master isn't offered into play by either search, so
  `playCardFromHand` is never asked to place one it can't.
- **A master's kinds.** `masterTags` gives a master's kinds, its tags
  plus its exclusivity key, so Secure Haven reads as a `haven`. It's read
  before `permanentTags`, because Secure Haven's own handler carries
  `permanentTags` without the key.
- **Unique copies.** A copy the seat already controls isn't offered
  (`bearerRefuses`, p. 17). A copy another Methuselah controls is
  offered, and the contest sweep contests it as it would a played copy.
  That answers the rule question question 11 left open.
- **One search, two compilers.** The search's answers and their effect
  are now one exported function, `searchChoice`, which the card compiler
  and the hand vampire both use. A find's label names the play: "Put in
  play:" for a master in the region, "Put on \<vampire\>:" for one on a
  minion.

Like every other play from a pile, the op still records the master as a
`CardPlayed`.

`NO_TOOL` now refuses 26 cards.

### 12.6 "Does not unlock as normal"

**The rule.** "At the beginning of your unlock phase, you must unlock all
of your cards" (p. 17). The engine does this by itself, which is why the
clause was refused (0.12.56 defect 3).

**What the engine has.** `MinionState.skipNextUnlock`, the one-shot form
("during their next unlock phase", Stolen Police Cruiser), spent by the
unlock sweep. `PermanentStatics.bearerDoesNotUnlock`, the persistent form
on a card in play (Detection). Both are read through
`unlockSuppressed` and the sweep, so stun's counters are untouched.

**The change:**

- **One-shot** (Eddie Gaines: "If Eddie successfully hunts, he does not
  unlock as normal during his next unlock phase"): a new tool
  `hand:skipunlock:<minion>`, which sets `skipNextUnlock`. Eddie's
  window is the built `afterSuccessfulHunt` one (Pattern E).
- **Persistent and unconditional, on the bearer:** read into
  `bearerDoesNotUnlock`.
- **Conditional** (Wooden Stake: "as long as he or she remains in
  torpor"): stays refused.

**Built (0.12.94).** `readUnlock` in `src/ui/handcards.ts` replaces the
`NO_TOOL` entry and runs after that list in all three readers:

- **The one-shot form,** "does not unlock as normal during/on
  his/her/their/your next unlock phase", sets `skipUnlock` on the vampire,
  on the line (a line that repeats one keeps it), or on a card in play's
  ability. The window carries it as the `skipUnlock` param.
  `hand:skipunlock:<minion>` is offered only there, on each minion without
  `skipNextUnlock` already. A combat card's window doesn't carry it, so
  the combat reader keeps refusing those.
- **The lasting form,** "The (attached) vampire/minion/ally (with this
  card) does not unlock as normal" or "This vampire does not unlock as
  normal", is read only on an equipment card, a retainer, or a master put
  on your own minion. It becomes `bearerDoesNotUnlock` on the entry. It is
  refused, with that sentence, when another sentence unlocks the minion,
  as Detection's "may burn 1 blood to unlock" does. That sentence isn't
  read, and it may be one the engine would have to apply by itself
  (Obsession's "burns 1 blood to unlock or is burned"). **Corrected
  0.12.95:** the reason given in 0.12.94, "no window opens in an unlock
  phase", was wrong. `hand:use` is offered in the unlock window
  (`unlockWindowOptions`). The refusal itself stands.
- **Anything else** keeps the 0.12.56 reason: a clan's (Fida'i), a
  condition's (Raphael Catarari), a card's (House of Sorrow), a
  Methuselah's minions (Lextalionis), and "cause him not to" (Falhu).

Newly dealt: Eddie Gaines, Gengis, Lubomira Hradok, Yitzak, Faerie
Wards (superior line), Spike-Thrower and Stolen Police Cruiser. **One
departure from the text above:** a hand vampire's ability opens with
`hand:use` at any moment, as every hand vampire's does, so Eddie's tool
isn't tied to the `afterSuccessfulHunt` window. The table applies it
after his successful hunt, just as it applies Lubomira's after her bleed.
Spike-Thrower's tool sits in its window outside the strike, since the
damage that triggers it is known only after the strike resolves. Tests:
`tests/cards/hand-play-unlock.test.ts`.

### 12.7 Reader defects found

1. **Deploy the Hand would be dealt with an effect no window reaches.**
   With its damage refusal lifted, "During his or her unlock phase, a
   Methuselah with a target counter chooses …" passes every reader. The
   other-Methuselah's-phase pattern matches "your prey's", "each
   Methuselah's" and the like, but not "his or her" when the subject is
   another Methuselah. **Fix first,** before the damage tool lands, with a
   test that Deploy the Hand stays refused for that reason.
2. **Heidelberg Castle's own timing limit** is filed as a restriction on
   an opponent (§12.3).

**Both fixed (0.12.92).** A new `NO_TOOL` entry matches "his or her" or
"their" unlock, master, influence or discard phase only where the
sentence's subject is a Methuselah, so a minion's or a controller's phase
(Corporal Reservoir) isn't caught. A catalogue sweep found one more card
it catches: **Sabbat Threat**, dealt before the fix, whose pool burn falls
in other Methuselahs' unlock phases. Heidelberg Castle's sentence is read
by the master reader into `HandCardDef.useNotDuringAction`, and
`addHandUse` doesn't offer `hand:use` while an action frame is live. Tests:
`tests/cards/hand-play-masters.test.ts`.

### 12.8 Build order

Each step lands with its tests, the four checks, a version bump and the
regenerated `docs/card-status-by-set.md`.

1. The §12.7 reader fixes. **BUILT 0.12.92.**
2. The damage tool and op (§12.2 shape 1), and `combatRoundDamage` for
   matching cards (shape 2). **BUILT 0.12.93** (see "Built" in §12.2).
3. `hand:skipunlock` and `bearerDoesNotUnlock` (§12.6). **BUILT 0.12.94**
   (see "Built" in §12.6).
4. Printed rush actions on vampires, and the "enters combat" trigger
   (§12.4). **BUILT 0.12.95** (see "Built" in §12.4).
5. Restrictions mapped to existing rules (§12.3). **BUILT 0.12.96**
   (see "Built" in §12.3).
6. Move paths 1 and 2 (§12.5). Path 3 after question 3. **Path 1 BUILT
   0.12.97** (see "Built" in §12.5). **Path 2 BUILT 0.12.99** (see
   "Built (0.12.99)" in §12.5); its cost-pattern step, §12.10 question 7,
   is **BUILT 0.13.06**. **Path 3 designed 0.13.01** (see "Path 3 design" in
   §12.5); it waits on questions 8 to 10 (§12.10.2).

### 12.9 Tests

- **Damage:** a hand card deals exactly its printed amount and no more;
  aggravated damage can't be mended (p. 31); a vampire that can't mend
  goes to torpor; damage "this minion inflicts" carries the minion as its
  source, and environmental damage carries none; no dodge is offered.
- **The prevention guard:** no built card prevents damage outside
  combat. The test names the reason, so it fails with a message, not a
  count.
- **Combat-round damage:** Razor Bat's damage arrives at long and close
  range; Elephant Guardian stays refused, pinned to its reason.
- **Skip unlock:** Eddie stays locked through exactly one unlock phase,
  and only after a *successful* hunt; a stun counter on him is untouched.
- **Rushes:** a vampire's rush offers only the printed targets; a target
  outside them is never offered (negative space); the action is directed.
- **Restrictions:** Stanislava can't be blocked by an ally, including by
  a bot; she can be blocked by a vampire.
- **Moves:** Venere moves only from torpor, only in his controller's
  unlock phase, only by burning 1 blood, and is never blocked; a vampire
  in another seat's torpor can't be moved.
- **Deploy the Hand** stays refused for its other-Methuselah's-phase
  clause; Wooden Stake stays refused for its transfer.
- **The precon list:** `tests/ui/handprecons.test.ts` keeps Third
  Edition *Brujah antitribu* as the positive control; Black Hand
  *Toreador antitribu* stays greyed out, pinned to Deploy the Hand and
  Wooden Stake.

### 12.10 Owner questions

1. **Toreador antitribu.** These tools leave it blocked by Deploy the
   Hand and Wooden Stake. Should those two go to the card-wave session to
   be built as real cards, so the deck can be dealt once both pieces
   land? **Recommended: yes.**
2. **Preventable damage outside combat.** No built card can prevent it,
   so it lands as unpreventable damage does, guarded by a test. Is that
   all right? **Recommended: yes.** The alternative is a prevention
   window that nothing in the game can use yet.
3. **Fetched permanents (§12.5 path 3).** Build them now, or after steps
   1 to 6? **Recommended: after**, because it depends on step 6's
   compiler being reached from a card other than the one played.

**Owner answers (December 11, 2026): all three as recommended.** Deploy
the Hand and Wooden Stake go to the card-wave session; preventable damage
outside combat lands as unpreventable damage does, under the guard test;
fetched permanents come after steps 1 to 6.

4. **Path 2 (found while building step 6, 0.12.97).** Jibade and Azaneal
   change the cost and stealth of "an action to put a vampire in play".
   They don't move a vampire. Should their clause be enforced on such
   actions, or should both stay refused until a card that takes that
   action is built? **Recommended: stay refused.** No action of that kind
   can be played by hand yet, so a rule on it would have no reader.
   **Owner answer (December 11, 2026): "Build the action".** Building it
   found that six such actions are already built (§12.5, "Path 2
   design"), which raises questions 5 and 6.
5. **The reading.** "An action to put a vampire in play" covers the six
   Embrace-style actions, whose card becomes a vampire, and not Gather,
   whose vampire moves later in the influence phase. Is that right?
   **Recommended: yes.** It's the reading already written down for João
   Bilé.
6. **João Bilé, a pool card.** His +1 stealth on those actions has never
   applied. Fix it in this step? **Recommended: yes.** A card in the pool
   has to do everything it prints.

**Owner answers (December 11, 2026): 5 and 6 as recommended.** Built
0.12.99.

7. **Cost changes on hand vampires (found building path 2, 0.12.99).** 54
   dealt vampires print a change to what a card costs, and the table
   honours it by hand, though by owner answer 5 a loosened gate must go
   through a built rule. Three ways:
   - **A.** Read the shapes a built `playCostMod` already has (by
     Discipline, by clan, by type, by sub-type, on the bearer) into that
     static, as path 2 did for Jibade and Azaneal, and refuse the rest.
     The list of shapes and what each keeps comes first, for review.
   - **B.** Refuse all 54 now (1,513 to 1,461), then bring them back as A
     builds the shapes.
   - **C.** Leave them as they are.

   **Recommended: A.** It keeps most of them and closes the gap; B drops
   precons from Any card tables in the meantime.

**Owner answer (December 11, 2026): A.** The list below was recorded in
0.13.00. **Built 0.13.06** (owner go-ahead, December 13, 2026; see
"Built (0.13.06)" in §12.10.1).

#### 12.10.1 The cost-change list (question 7)

A fresh audit (0.13.00) runs `handVampireDef` over every crypt card in
`src/cards/catalog.json`. It keeps the vampires that aren't refused and
that aren't in the pool, and matches a cost sentence in their text. It
finds **66**, not the 54 above, because the earlier search was narrower.
Jibade and Azaneal, built in 0.12.99, aren't counted. Re-derive the list
from the tree before building: it is a claim about the code as it was.

**Fit: 39.** Each one reads into a `playCostMod` shape that a built card
already uses, charged to the bearer unless the row says otherwise.

| Shape (built card that uses it) | Vampires |
|---|---|
| Cards requiring a Discipline, ±1 blood (`requiresDiscipline`; Ragnar Nordstrom, Uta Kovacs) | Ági, Badr, Gabrin, Horrock, Jann Berger, Lord Tremere, Ludmijla Rakoczy, Marconius, Margaret Milliner, Meshenka, Miller Delmardigan, Mitru the Hunter, Montano, Omme Enberbenight, Sajid al Misbah, The Dracon, Tom, Tupdog (18) |
| A card type, optionally with a Discipline (`cardTypes`, plus `requiresDiscipline`) | Adana de Sforza, Antoinette DuChamp, Ghede, Magdelena Schaefer, Rex, Scout Youngwood, Una (7) |
| Equipment, −1 pool (`cardTypes: ["equipment"]`, `pays: "pool"`) | Anne-Marie Bourgeois, Black Cat (2) |
| Allies and retainers, by sub-type, clan or Discipline (`tags`, `requiresClan`, `clanOrDiscipline`; Kuyén, Máddji, Roger de Camden) | Chalcedony, Darlene Killian, Dr. Oliver Genet, Erebus (the `wraith` tag), Inyanga, Little Tailor of Prague, Regina Giovanni, Sébastien Goulet (8) |
| Two clauses, each a built shape | Izhim abd Azrael: Quietus cards, and weapons (`tags: ["weapon"]`) (1) |
| Strike cards played against the vampire (`opposingBearer`; Djeneba) | Lucian, the Perfect (1) |
| Master cards targeting the vampire cost its controller (`onTarget` with `controllerOnly`; Secure Haven, Villein) | Walker Grimes (1) |
| Rescuing a vampire from torpor (`rescueDiscount`; Doc Martina) | Miriam Benyona (1) |

**Refused: 27.** Each one needs a piece the engine lacks. The reason
string names the piece.

| Missing piece | Vampires |
|---|---|
| A cost on an action, not a card: bleed, directed, non-hunt, burn a location, leave torpor | Ambrosio Luis Monçada, Daria, Étienne Fauberge, Hiram "Hide" DeVries, Lorrie Dunsirn, Marciana Giovanni, Tryphosa, Zhara (8) |
| A rescue cost for rescuing THIS vampire, or an older one (`rescueDiscount` is the rescuer's) | Adelino Da Silva, Ankla Hotep, Mitchell, The Headhunter (3) |
| A contest cost charged to the other vampire (`contestSurchargeUnlessEdge` is the vampire's own) | Wilhelm Waldburg (1) |
| A negated filter, or one on the card's own cost | Jane Sims ("Non-combat cards"), Rosemarie ("do not require Fortitude"), Jenna Cross ("Cards that cost blood") (3) |
| "While ready" or "while /another vampire/ is ready" on a cost (`whileReady` exists only on conditional statics) | Menele, Tarautas (2) |
| A payer chosen by clan or sect: Nosferatu, Harbingers of Skulls, Anarchs, Followers of Set | Angelique, Marcellus, Murat, Salvador Garcia (4) |
| "While acting" alone (`whileBearerEngaged` also counts blocking and combat) | Conrad Adoula, Nergal, Strohmann (3) |
| An opposing VAMPIRE only (`opposingBearer` also charges an ally) | Claudio Severino (1) |
| A card kind with no tag: frenzy cards; a haven "played on or by" the vampire | Lord Aaron Wesley Wilkshire, Guillermo Arsuaga (2) |

When this is built, each fit shape lands with a test that asserts the
negative space: the cost moves for the named cards and stays put for the
rest.

**Built (0.13.06).** `readCostChanges` in `src/ui/handcards.ts` runs in
`handVampireDef` after path 2's reader and before path 3's. Each cost
sentence that fits becomes `HandVampireDef.playCostMods` (or
`rescueDiscount`), which `handVampireHandler` carries as the built static,
and leaves the ability. A sect or circle label ("Camarilla:", "Chicago
Circle:") goes with its sentence. `COST_REFUSED` names the missing piece
for each refused row above. Re-derived from the tree first; the audit
found these differences from the list:

- **Sébastien Goulet** is in no row. His G3 ADV text prints no cost
  change, so 38 of the 39 are read.
- **Group C's four fits are read with them:** Ivan Krenyenko (G2 ADV),
  Martino della Passaglia, Joshua Tarnopolski and Erichtho (the `mage`
  tag on allies and retainers). Marie Faucigny ("Non-weapon") and
  Grimgroth ("Tremere you control") get their refused row's reason.
- **Erebus** reads as Kuyén's built shape, the tag alone: "(allies and
  retainers)" describes the sub-type.
- **Izhim** needed one engine change: `PermanentStatics.playCostMod`
  takes a list, read through `playCostModsOf` in `activePlayCostMods`.
- **Newly refused, not in the list:** Winterlich, dealt by path 3a in
  0.13.02, prints the "while ready" shape of Menele and Tarautas.
  Black Annis and Isanwayen were refused already; their reason is now
  the cost one.
- **Six cost sentences the 0.13.00 audit didn't match** were left as
  dealt for the owner (question 12, §12.10.3). They're settled in
  0.13.07.

Hand-dealt vampires go from 1,522 to 1,498 (+4, −28). No precon changes
state: three that were already greyed out gain a blocked vampire
(Keepers of Tradition *Malkavian*: Tryphosa; Sabbat War *Lasombra*:
Mitchell; Third Edition *Tzimisce*: Jane Sims). Tests:
`tests/cards/hand-play-costs.test.ts`, with a positive control that the
reader agrees with each built pool vampire of these shapes (Uta Kovacs,
Ragnar Nordstrom, Kuyén, Máddji, Doc Martina and Frondator).

#### 12.10.2 Path 3 questions (0.13.01)

8. **Path 3's grouping and order (§12.5, "Path 3 design").** Build 3a
   (groups A and B, by reader), then 3b (group E, `playFromHand` from your
   hand), then 3c (group F, library searches), each with its tests and the
   four checks? **Recommended: yes.** All three reuse built effects; 3b
   adds one cost-cut field.
9. **Requirements waived (group D: Petaniqua, Winterlich).** Build a
   static that passes `ignoreRequirements` to the ordinary recruit for a
   werewolf or changeling ally, or refuse both? **Recommended: build it in
   3a.** The flag already exists in `modesPlayableBy`, so the new code is
   the static and its reader.
10. **From an ash heap (group G, six cards).** Build `playFromHand` from
    any seat's ash heap and a vampire move from an ash heap, or leave all
    six refused? **Recommended: leave them until 3a to 3c are built.**
    It's the only group that needs new kernel code, and the vampire move
    has to answer the rulings on a burned vampire's blood and its
    controller first.

Group C was built with question 7 (0.13.06).

**Owner answers (December 12, 2026): all three as recommended.** Paths 3a
to 3c are built (0.13.02 to 0.13.04), and question 11 with them (0.13.05);
group G waits.

11. **A master from a library (Bindusara, Goblinism superior; 0.13.04).**
    Bindusara: "search your library for an Arcane Library, Elder Library or
    Fragment of the Book of Nod and put that card in play. (Pay cost as
    normal.)" Goblinism: "if the location or equipment is a haven, you may
    put it on this vampire instead (requirements and cost, if any, must be
    met and paid as normal)". The op that plays a card from a pile can't
    place a master. Should `playCardFromHand` get a master branch, limited
    to a master that enters play with no counters, aura or choice of its
    own (the three libraries and Secure Haven all qualify), or should both
    cards stay refused? **Recommended: build the narrow branch.** Its open
    rule question is a unique master another Methuselah already controls:
    the built hand play's own-copy check refuses only a copy the seat
    controls.

    **Owner answer (December 13, 2026): as recommended. Built (0.13.05).**
    The open question had a built answer: the contest sweep contests the
    other Methuselah's copy (p. 17).

#### 12.10.3 Question 12 (0.13.06)

12. **Six cost sentences the 0.13.00 audit missed** (§12.10.1, "Built
    (0.13.06)"). They're dealt, and the table honours them by hand:
    - "Javier burns 1 less blood when rescuing a vampire in torpor" is
      Doc Martina's `rescueDiscount`.
    - "Helena pays no blood costs for reaction cards requiring Auspex
      [aus] or Dominate [dom]" has no built shape: a cost of zero isn't a
      `playCostMod` amount.
    - Baldesar Rossellini, Jack (G2), Matthew and Nergal (G5) "can reduce
      the cost" of a card they choose, once each turn or by locking. No
      built rule offers a chosen, one-shot cut.

    Read Javier into the built discount, and refuse the other five under
    option A? **Recommended: yes.** It's the same rule as the 39 and 27.

    **Owner answer (December 13, 2026): as recommended. Built (0.13.07).**
    `readCostChanges` reads "<name> burns N less blood when rescuing a
    vampire in torpor" into `rescueDiscount` when the name is the
    vampire's own. Two new `COST_REFUSED` rows name the missing pieces:
    "a cost waived for a kind of card" (Helena) and "a cost cut the
    vampire chooses, once each turn or by locking" (the other four). The
    two phrases match no other card's text, so nothing else changes.
    Hand-dealt vampires go from 1,498 to 1,493, and no precon changes
    state. Tests: `tests/cards/hand-play-costs.test.ts`, including a
    negative that the sentence said of another vampire isn't read.

#### 12.10.4 Questions 13 to 16 (0.13.08)

Asked December 13, 2026, after 0.13.07:

13. **The ash-heap group (question 10).** Paths 3a to 3c are built, so the
    condition on question 10's answer is met. Write the design first, with
    no kernel code until it's reviewed, equipment before the vampire
    moves? **Recommended: yes.**
14. **The four §12.3 cards with no fitting rule.** Design rules for
    Reginald Moore and Blind Spot, and leave Stanislava and Confusion of
    the Eye refused? **Recommended: yes.** Stanislava's retainer clause is
    a new mechanic for one card; two of Confusion of the Eye's three
    clauses have no rule.
15. **Eddie Gaines (§12.6, "one departure").** Keep his tool opening
    through `hand:use` at any moment, as every hand vampire's does?
    **Recommended: yes.** It binds only his own vampire.
16. **Brother in Arms, Create Gargoyle and Hatchling.** Check whether
    their "cannot act this turn" fits `cannotActThisTurn`; build it if no
    kernel code is needed, and write it up if it is? **Recommended: yes.**

**Owner answers (December 13, 2026): all four as recommended.**

**15, recorded.** Eddie's tool stays as built in 0.12.94.

**16, checked and fixed (0.13.08).** The bar isn't what holds the three
back. Each card becomes a minion as it resolves ("it becomes a",
"represents a"), and no hand path puts such a card in play. `NO_TOOL`
already refuses that, but the restriction scan read "This vampire cannot
act this turn" first and named it as a restriction on an opponent. The
bar binds the new minion, not an opponent. `BECOMES_MINION` in
`src/ui/handcards.ts` now gives the creation reason in place of the
restriction one, in the library reader and in `scanAbility`. No card
changes state. Each card also prints a clause no rule applies (Brother in
Arms' unlock-phase burn of the excess, Create Gargoyle's slave clan and
Discipline-master search, Hatchling's once-a-game flight), so building a
creation path wouldn't deal them alone. They wait for a creation path
the owner asks for. Tests: `tests/cards/hand-play-restrictions.test.ts`
pins each reason, with a control that a real restriction (Confusion of
the Eye) keeps the restriction reason.

**14, design for review (no kernel code yet).**

*Reginald Moore (G4).* "He cannot block vampires of those clans or take
actions to enter combat with them" (Tremere, Tremere antitribu). The
block bar fits `cannotBlockClans`. The rush bar has no reader:
`rushTargetOk` (`derived.ts`) filters a rush's targets by the card's
filter, never by the actor.

- A new vampire static, `cannotRushClans: string[]`, read in
  `rushTargetOk`: a target of a listed clan fails when the actor carries
  it.
- The reader reads it only beside the block bar, from the same sentence.
- At build, check that every way to enter combat by action goes through
  `rushTargetOk` (printed rushes, library rush cards, granted rushes).
  Grep for the verb, "enter combat", not the noun. A path that doesn't
  is re-pointed, or Reginald stays refused.
- His "+1 strength in combat with a Tremere or Tremere antitribu" is
  checked against the built strength shapes at build; if none fits, he
  stays refused for it.
- Tests: no rush on a Tremere or Tremere antitribu, a rush on a Ventrue
  (positive control), no block of a Tremere, and the same option lists
  for a bot.

*Blind Spot.* "Choose a vampire you control and an ally or younger
vampire controlled by your prey. While the first chosen vampire is acting
this turn, the other chosen minion cannot block or play reaction cards."
No rulings are listed. `blockRestrictions.cannotBlock` and
`noReactionsFrom` last one action; Clan Loyalty's `clanBlockBars` lasts
the turn but is by clan.

- A turn-scoped `minionBars: Array<{ acting: MinionId; minion: MinionId }>`
  beside `clanBlockBars`, read in the same block check (`derived.ts`) and
  in the reaction gate that reads `noReactionsFrom`, and cleared where
  `clanBlockBars` is.
- A new event sets it. It goes in `wire.ts` with who saw the card, and
  its reducer is tested (an event no reducer reads is a log line).
- A new tool, `hand:spotbar:<acting>:<minion>`, in Blind Spot's window
  only: `acting` is a vampire its player controls; `minion` is an ally
  the prey controls, or a vampire the prey controls that is younger than
  `acting` (the built `youngerThan` filter).
- The reader reads the sentence only in that exact shape.
- Tests: the barred minion can't block either of two actions the acting
  vampire takes that turn, can block another vampire's action, gets no
  reaction offered while the acting vampire acts, and is free next turn;
  an older vampire isn't offered.

**13, design for review (no kernel code yet).**

*What the engine has.* Split the Veil and Hel-Blá's `reviveAlly` move an
ally from an ash heap. The Erciyes Fragments plays a card from the prey's
ash heap. `CardInstance` in an ash heap keeps a burnt vampire's
`capacity` (`docs/ash-heap-resource-design.md` §2) and nothing else.
`MinionState.owner` exists (p. 16), so a minion one player controls and
another owns is already modelled.

*What the cards need written down as a card leaves play* ("write the
answer down as a thing leaves play"):

- `burnedFromPlay: true`: only a controlled minion can be burned from
  play; an uncontrolled or contested vampire can't [ANK 20210813]
  (Blessed Resilience).
- `burnedTurn`: the turn it was burned, for "since your last turn",
  which is "between the end of your last turn and now; your current turn
  qualifies" [LSJ 20020429] (Daemonic Possession).
- `burnedController`: the seat that controlled it (Daemonic Possession's
  "controlled by another Methuselah").
- A burnt vampire's `disciplines`, as `capacity` is kept (Blessed
  Resilience's "superior Fortitude and superior Necromancy").

*Build 1, equipment from an ash heap.*

- `playFromHand` gains `from: "ashHeap"` and `ashHeaps: "any" | "others"`.
- **Kiss of Lachesis [TEM]:** any ash heap; from your own, pay half the
  cost rounded down; from another's, no cost. Undirected, even from
  another Methuselah's ash heap [LSJ 20010627]. Requirements don't apply,
  and a card needing a Discipline comes in at its inferior version [LSJ
  20100204] [RBK equip].
- **Grasp the Ghostly:** another Methuselah's ash heap, non-location
  (any equipment at [NEC]); no cost (the card moves it); requirements
  don't apply. Three pathos counters, one burned in each of your unlock
  phases, and the card removed from the game when none are left. If it's
  burned first, it goes to its owner's ash heap [LSJ 20060209]. The
  counter burn is checked against the built "during your unlock phase …
  burn 1 counter" shapes at build.
- **Filchware's Pawn Shop:** a location that gives *any* minion an
  undirected +1 stealth equip action from any ash heap, requirements met;
  +1 pool from its controller's own ash heap, otherwise 1 less pool or
  blood (never below 0). It can't replay a card playable once a game [LSJ
  20040518].

*Build 2, a minion from an ash heap.*

- A new op moves a minion card from an ash heap to the uncontrolled
  region (no blood) or the ready region (N blood or life, locked or not).
  It comes in fresh: no counters, cards or continuous effects carried
  over [LSJ 20040726]. Moved into the ready region, it can act this turn
  [LSJ 20100204]. With no blood, it must hunt (p. 21).
- **Possession:** your ash heap, a vampire; [nec] to uncontrolled,
  [NEC] to ready with 1 blood.
- **Daemonic Possession:** a minion burned since your last turn while
  another Methuselah controlled it, from its owner's ash heap to your
  ready region with 1 blood or life, locked at [nec]. You control it;
  `owner` stays its owner, so it goes back to their ash heap when it
  leaves play.
- **Blessed Resilience:** a vampire in your ash heap with superior
  Fortitude and superior Necromancy that was burned from play, to your
  ready region with no blood.

*Questions.*

17. **Order.** Build 1, then build 2, each with its tests and the four
    checks? **Recommended: yes.** Build 1 extends a built effect; build 2
    adds the new op and the ash-heap records.
18. **Filchware's Pawn Shop gives every seat's minions an action**, bots
    included. Build it as a granted action on the location, offered to
    every seat by the engine, as answer 5 requires for a lasting clause?
    **Recommended: yes.** A tool only its player could use would leave the
    other seats without the action the card gives them.
19. **The ash-heap records.** Add the four fields above to `CardInstance`,
    written as the card goes to the ash heap, at every path that burns a
    minion? **Recommended: yes**, through the one helper that moves a
    burnt minion there, with a test that a token vampire keeps them too.

**Owner answer (December 13, 2026): the three designs approved as
written, with questions 17 to 19 as recommended.**

#### Built (0.13.09 to 0.13.13)

- **Reginald Moore (0.13.09).** `handVampireDef` reads his two sentences
  together as `clanFoes`: the strength is a conditional "+1 strength in
  combat with" each clan, the block bar is `cannotBlockClans`, and the
  rush bar is a new vampire static, `cannotRushClans`, read in
  `rushTargetOk`. Every action that enters combat (library rush cards,
  granted rushes, crypt rushes, `startRushCombat`) already asks
  `rushTargetOk` at announcement and at resolution, so no path needed
  re-pointing. Tests: `tests/cards/hand-play-restrictions.test.ts`.
- **Blind Spot (0.13.10).** A turn-scoped `TurnFrame.minionBars`, set by
  the new `MinionBarredThisTurn` event (public in `wire.ts`), read by
  `mayAttemptBlock` and by `reactionsBarred`. **Defect found:** the
  reaction gate was asked in three places (`compile.ts` once, `cards.ts`
  twice), each reading `noReactionsFrom` itself; all three now ask
  `reactionsBarred`. The tool is `spotbar:<acting>:<minion>`, offered
  once per copy. Tests: `tests/cards/hand-play-blind-spot.test.ts`.
- **Kiss of Lachesis and Grasp the Ghostly (0.13.11).** `playFromHand`
  gains `ashHeap` (which heaps, the cost rule, counters and statics) and
  `nonLocationOnly`; `playCardFromHand` takes a card from an ash heap,
  keeping its owner, with no `CardPlayed` (the card is moved, not
  played). Grasp's pathos is `counterUpkeep`: one counter burned in its
  controller's unlock phase, removed from the game at none. Tests:
  `tests/cards/hand-play-ash-heap.test.ts`.
- **Filchware's Pawn Shop (0.13.12).** Its three sentences read together
  as `ashHeapEquipAction`; the handler offers every seat's ready minions
  an undirected +1 stealth action from any ash heap, requirements kept,
  +1 pool from the minion's controller's heap, otherwise one option per
  resource the card costs at 1 less. **Defect found:** a granted action
  had no action sort, so it could never count as an equip action.
  `announceEntryAction` now takes `cardTypes`, kept as
  `ActionFrame.grantedCardTypes` and read by `actionCardTypes`.
- **Possession, Daemonic Possession and Blessed Resilience (0.13.13).**
  - The records: `MinionBurned` writes `burnedFromPlay`, `burnedTurn`,
    `burnedController`, `disciplines` and `printed`, a fresh copy of the
    vampire with its printed title (kept in `printedTitle` the first time
    a title changes) and its own text entry reset. An ally's card, filed
    by its own entry, gets the first three. `printed` is a fifth field,
    beyond the four in the design: without it a token vampire couldn't
    come back, and a printed one would come back with what play gave it.
  - The move: the new op `moveMinionFromAshHeap`, with the new event
    `MinionMovedFromAshHeap` (public) for a vampire and
    `AllyEnteredPlay` with a new `owner` for an ally. The new primitive
    `moveFromAshHeap` lists its choices through `ashReviveChoices`
    (`derived.ts`), chosen at announcement for an action and as played
    for a master, and checked again as it resolves.
  - **Defect found:** a vampire whose text rides on it as a self entry
    was filed into its owner's ash heap twice, once as a plain card by
    that entry's `PermanentBurned`. `burnMinion` no longer burns a
    vampire's self entry apart from the vampire.
  - Tests: `tests/cards/hand-play-ash-revive.test.ts`, including a token
    vampire's records.

## 13. The closest half-built precons (design, December 18, 2026: APPROVED, §13.9)

None of the 31 half-built precons can be dealt today (§11). This section
designs the tools that bring the closest ones within reach. The owner
took every recommendation in §13.9 on December 18, 2026. Tool 2 is
built (0.13.43, §13.10), as are Tool 1 (0.13.44, §13.11) and Go Anarch
(0.13.45, §13.12), so §13 is complete and Anarch Barons is dealable.

### 13.1 What the first count missed

`handCardDef` and `handVampireDef` return a card's **first** refusal
only. A count of first refusals made two decks look one or two tools
away. To get every refusal, the count was run again, removing each
refused clause from the card's text in turn until the card was
accepted. These are the four decks closest to dealable:

| Deck | Refusals | Cards that block it |
| --- | ---: | --- |
| Keepers of Tradition / Brujah | 2 | Stutter-Step (combat timing, combat effect) |
| Black Hand / Toreador antitribu | 3 | Deploy the Hand (another Methuselah's phase); Wooden Stake (moves itself to another minion, and "doesn't unlock as normal … as long as he or she remains in torpor") |
| Anarchs / Anarch Barons | 4 | Go Anarch (its requirement, its sect change, and one more refusal the count couldn't locate); Kurt Densch (looks at the top card of a library) |
| Camarilla Edition / Brujah | 4 | Infernal Pursuit and Stutter-Step (combat); Wooden Stake (as above) |

The count removes a clause at a time, so treat its totals as a lower
bound: a clause can still hide a refusal behind it.

**Three of these blockers are card-wave cards.** Wave D7 builds Wooden
Stake, and wave D8 builds Stutter-Step and Infernal Pursuit
(`brujah-camarilla-design.md`). Bundle C wave 138 builds Rave and
Wooden Stake (`brujah-antitribu-design.md`). Hand-play tools for those
cards would be thrown away when the waves land, so this design leaves
them out (§13.5). That leaves two tools and one card worth designing.

### 13.2 Tool 1: a clause in a Methuselah's own phase

**The cards:**
- **Deploy the Hand:** "During his or her unlock phase, a Methuselah
  with a target counter chooses one of his or her ready minions, who
  takes 2 unpreventable damage."
- **Sabbat Threat:** "Each Methuselah burns 1 pool for each threat
  counter he or she has during his or her unlock phase."
- **Antediluvian Awakening:** "During each Methuselah's unlock phase,
  that Methuselah burns 1 pool unless they burn a vampire they control
  with capacity 4 or more to burn this card."

Each is refused today with "its player is asked nothing in another
Methuselah's unlock, master, influence or discard phase". In all three,
the Methuselah the clause names acts **in their own phase**, and a seat
is already asked in its own unlock phase: that's where `hand:use` is
offered today (`handplay.ts`, `useLatch`). So the gap is not the window
but who gets it, and where the counter lives.

**The design:**

1. **Counters on a Methuselah.** The engine has counters on cards and
   minions, but none on a seat. Add `SeatState.counters?: Record<string,
   number>` for named counters ("target", "threat"), with the name of
   the card that put them there. A new window tool,
   `seatcounter:<seat>:<name>:+1` and `-1`, is offered only in the
   window of a hand-played card whose text gives Methuselahs a "<name>
   counter". A cap printed on the card ("may never have more than two")
   is read from the text and enforced. If the card states a cap the
   reader can't read, the card is refused. The new event
   `SeatCounterChanged` is public, declared in `wire.ts`.
2. **The window goes to the Methuselah the clause names.** In a seat's
   own unlock phase, that seat is offered `hand:use:<source>` when
   either of these is true:
   - It holds a seat counter from a hand-played card whose clause names
     "his or her" phase (Deploy the Hand, Sabbat Threat).
   - A hand-played card in play names "each Methuselah's" phase
     (Antediluvian Awakening), whoever controls it.

   The window names the card and quotes the clause. It's latched once
   each phase by `useLatch`, and it has the same tools as any hand
   window, with every use named in the log. **This is an exception to
   §2's "Only the card's player gets it"** (§13.9, question 1). The
   card's text makes the other Methuselah the one who chooses
   ("a Methuselah with a target counter chooses"), so the window
   follows the text.
3. **A bot as the named Methuselah.** Bots never play hand-play decks
   (§4), but a person's Deploy the Hand can give a bot a target
   counter. A bot can't apply an effect by hand, so its window goes to
   the card's player, and the log says so (§13.9, question 2).
4. **Burning the Edge.** "A Methuselah may burn the Edge to burn his or
   her target counter" gives no timing. The counter only matters in
   that Methuselah's unlock phase, so the Edge and counter tools in that
   window are enough (§13.9, question 3).

**Hidden information:** every window here opens in the named seat's own
turn, which already asks that seat, so `seatCouldPlayIn` and §2.2 of
`meialua-ideas-design.md` are untouched.

**Left refused:** a clause in **another** seat's phase, where the
card's controller acts in someone else's turn ("During your predator's
discard phase, burn all the counters from this card", Ruins of
Charizel). That needs a new decision point for a seat that isn't
playing. The reader is narrowed so that only this shape keeps today's
reason.

### 13.3 Tool 2: looking at a library

**The cards:** Kurt Densch (the top card of your library), Steam Tunnels
(the top three of your prey's), Reliquary: Biague (the top card of any
Methuselah's), and Scrying of Secrets (the next 7 of the bled
Methuselah's). Each is refused only with "no tool shows one player a
card in a library".

**The design:**

1. **The look.** The new window tool `looklib:<seat>:<n>` shows the top
   *n* cards of that seat's library to the window's player only. It
   emits `CardsRevealed { to, cards }`, which already has its sight in
   `EVENT_SIGHT` and records the cards in `state.knowledge`, as the
   look-at-a-hand tool does. The reader takes *n* from the card's text
   ("the top card" is 1, "the top three cards" 3, "the next 7 cards" 7),
   and whose library from its owner word: your, your prey's, any
   Methuselah's, or that Methuselah's. It's offered once per window for
   each library, and never for more cards than the library holds.
2. **Top to bottom.** A new move pair moves the top card of your library
   to its bottom, for Kurt's "move that card to the bottom of your
   library". It runs through `ops.moveLibraryCardTo` to the last
   position, a move the engine already makes. Kurt's "burn 1 blood" is
   the blood tool.
3. **Showing it to the table.** Reliquary: Biague's "show it to all
   players" uses the public `LibraryTopRevealed`, as a new pair: reveal
   the top card of a library to the table. **Check at build:** the
   reader accepts that sentence today with no tool behind it, so it's a
   clause with nothing to carry it out.

**Check at build:** `state.knowledge` was designed for hands
(`docs/knowledge-design.md`). A library card's id stays known after a
shuffle, so check that nothing shows a known library card's position.

### 13.4 Go Anarch

"Requires a ready non-titled, non-Anarch vampire. Put this card on the
acting vampire; they become Anarch and unlock."

- **The requirement** is two words the reader doesn't know,
  "non-titled" and "non-Anarch". Each maps to a check the engine can
  already make: no title, and a sect other than Anarch. That part is
  small.
- **The sect change** is the hard part. Sect changes are a known
  deviation (`CLAUDE.md`), and §10's rule says a lasting change that
  loosens a gate must be enforced by a built rule. Becoming Anarch
  changes which sect requirements the vampire meets, so playing it by
  hand needs a sect override in the engine: a field on the minion, with
  every sect read going through one helper. That's kernel work against
  a recorded deviation (§13.9, question 4).
- The count found one more refusal behind the sect clause and couldn't
  locate it. It's resolved at build.

Anarch Barons becomes dealable only with Tool 2 and both parts of Go
Anarch.

> **Corrected at build (§13.12):** the override wasn't needed. The
> engine's `MinionSectChanged` already changes the actual sect, and every
> sect check reads the field it writes.

### 13.5 Left out: moving a card from one minion to another

In the 31 decks, only Wooden Stake and Rave are blocked by "no tool
moves a card in play from one minion to another", and card waves build
both (§13.1). Wooden Stake would also need "doesn't unlock as normal …
as long as he or she remains in torpor", which `readUnlock` refuses
(§12.6). This design doesn't build that tool (§13.9, question 5).

### 13.6 What it unblocks

| Deck | Dealable after |
| --- | --- |
| Black Hand / Toreador antitribu | Tool 1, plus wave D7's Wooden Stake |
| Anarchs / Anarch Barons | Tool 2, plus Go Anarch (question 4) |
| Keepers of Tradition / Brujah | Wave D8 only. It becomes fully playable, not hand-played. |
| Camarilla Edition / Brujah | Waves D7 and D8 only |

Tools 1 and 2 also clear a reason on Sabbat Threat, Antediluvian
Awakening, Steam Tunnels, Reliquary: Biague and Scrying of Secrets, in
five more decks.

### 13.7 Build order

Each step is one version, with all four gates.

1. **Tool 2, the library look.** It needs no new state, and every event
   it uses already exists.
2. **Tool 1, counters on a Methuselah and the window in their own
   phase.**
3. **Go Anarch,** only if question 4 is answered "build it".

### 13.8 Tests

- **The look:** only the looker sees the cards. `redactFor` gives
  every other seat no names. The look shows exactly the *n* the text
  says, is offered once per window and never past the library's size,
  and leaves the cards where they were. The top-to-bottom move works
  on your own library only.
- **The own-phase window:** offered to the named seat in its own
  unlock phase, and never in another seat's phase or another of its
  own phases. Offered once each phase, and not after the counter is
  gone. A bot seat's window goes to the card's player. Sabbat Threat
  stops at two counters. Ruins of Charizel keeps its reason.
- **Decks:** Toreador antitribu stays greyed out until Wooden Stake is
  built, and Wooden Stake is the only card left blocking it. Assert
  that card by name, not the count.

### 13.9 Owner questions

The owner took every recommendation on December 18, 2026.

1. **Answered: yes.** Tool 1's window goes to the Methuselah the clause
   names, in their own phase, as an exception to §2, because the card's
   text says that Methuselah chooses.
2. **Answered: yes.** When a bot is the named Methuselah, the card's
   player applies the effect for it.
3. **Answered: yes.** "May burn the Edge to burn his or her target
   counter" is offered only in that Methuselah's own-phase window.
4. **Answered: build it** (December 19, 2026). Built in 0.13.45
   (§13.12), with the engine's existing sect change rather than a new
   override.
5. **Answered: yes.** Wooden Stake and Rave are left to the card waves,
   with no hand tool.

### 13.10 Built: Tool 2 (0.13.43)

- **The reader:** `readLook` in `src/ui/handcards.ts` replaces the
  `NO_TOOL` entry. It reads "look at the top card", "the top *n* cards"
  and "the next *n* cards" of your, your prey's, any Methuselah's or
  that Methuselah's library into `HandLook { count, whose }`. "That
  Methuselah's" is read as any. It's asked in all three readers: a
  vampire's ability, a permanent's text (its `extra`) and a card's
  text. Any other look, and two different looks on one card, keep
  today's reason.
- **The tool:** `lookLibrary`, `looklib:<seat>` in the window, reads the
  window card's `look` through `handLookOf` (by name, as Blind Spot's
  `spotBar` is read). It emits `CardsRevealed` to the looker, then
  raises a `handLook` choice whose one option names the cards, top
  first. The frame carries the pile and the count, never the names, so
  only the looker's own option shows them. The tool isn't offered while
  every card it would show is already known.
- **The move pairs:** "put the top card of your library on the bottom"
  (`LibraryCardMoved`, which names no card), offered only when your
  library has 2 or more cards; and "reveal the top card of <seat>'s
  library to the table" (`LibraryTopRevealed`, public).
- **Defect found:** `state.knowledge` never forgot a card. A card seen
  at the top of a library and then shuffled in would have shown face
  up in its owner's hand once drawn. `LibraryShuffled` now drops every
  other seat's knowledge of the cards in that library.
- **Admitted by hand:** Kurt Densch, Steam Tunnels, Reliquary: Biague and
  Scrying of Secrets. No deck became dealable from this step alone.
- **Tests:** `tests/cards/hand-play-library-look.test.ts`. The move-pair
  list in `hand-play-tools.test.ts` and the fuzz's event check gained
  the new pairs.

### 13.11 Built: Tool 1 (0.13.44)

- **The reader:** `readSeatPhase` in `src/ui/handcards.ts` runs before
  the rest of `handCardDef`. It reads exactly one sentence in a
  Methuselah's own **unlock** phase, of two shapes, and takes it out of
  the text, so the rest of the card is read as before:
  - A Methuselah who holds this card's counter ("a Methuselah with a
    target counter chooses …"). The counter is read from "gets a
    *name* counter" into `seatCounter`, with its cap: "may never have
    more than two threat counters" is 2, and "who do not have a target
    counter" is 1. A cap it can't read is refused, with the sentence.
  - Each Methuselah, on a card that stays in play ("During each
    Methuselah's unlock phase, that Methuselah …").

  The clause's damage is kept on `seatPhase.damage`, so only the
  own-phase window deals it: Deploy the Hand's referendum window deals
  none. Any other phase, another seat's phase (Ruins of Charizel), and a
  card with two such sentences keep `NO_TOOL`'s reason.
- **Counters on a Methuselah:** `SeatState.counters`, by name, each with
  the card that gave it and the seat that applied it (`SeatCounter`).
  The new public event `SeatCounterChanged` is declared in `wire.ts`.
  The window's `seatCounter` tool (`seatcounter:<seat>:<name>:+1` and
  `-1`) is offered only for a card with `seatCounter`, never past the
  cap, and `-1` only on a seat that has one.
- **The own-phase window:** a new handler hook, `seatCounterOptions`,
  which the engine's `unlockWindowOptions` asks in the turn seat's own
  unlock phase for each counter the seat holds, by the counter's card
  name, as that card has left play. Its options are `useAbility` with
  source `seatCounter:<name>`, applied by `useSeatCounter`. Antediluvian
  Awakening goes through `addHandUse`: the handler is asked of every
  seat (`abilityAnySeat`), but another seat gets only the clause, and
  only in its own unlock phase. Both are latched once a phase by
  `useLatch`.
- **A bot as the named Methuselah (owner, December 18, 2026):** the
  engine doesn't know which seats are bots. So the named Methuselah is
  offered both `:hand` (apply it yourself) and `:handover` (let the
  card's player apply it for you). `botOptions` keeps only the handover,
  because the clause is mandatory. A person sees both. The log line
  names the seat it was applied for (`HandToolUsed.onBehalfOf`).
- **Admitted by hand:** Deploy the Hand, Sabbat Threat and Antediluvian
  Awakening. Black Hand / Toreador antitribu now waits on Wooden Stake
  alone (wave D7), asserted by name in `tests/ui/handprecons.test.ts`.
- **Tests:** `tests/cards/hand-play-seat-phase.test.ts`. The fuzz's
  event check gained the `seatCounter` tool.
- **Two older tests updated:** `hand-play-damage.test.ts` and
  `hand-play-masters.test.ts` pinned Deploy the Hand and Sabbat Threat as
  refused. They now pin the same clause in the master phase, which no
  window reaches, and assert that Sabbat Threat is read.

### 13.12 Built: Go Anarch (0.13.45)

The owner answered question 4 "build it" on December 19, 2026.

- **What §13.4 got wrong about the tree:** the engine already had a real
  sect change. `MinionSectChanged` writes `MinionState.sect`, and every
  sect check reads that field, so no override field or helper was
  needed. Trophy: Chosen makes the change today. Go Anarch's ruling
  says it "is a change of the actual sect" [LSJ 20100811], which is
  what the event does.
- **The requirement:** two new bars, read from "non-titled" and
  "non-*sect*". `HandCardDef.requiresUntitled` and `requiresNotSects`
  compile to the new `CardSpec.requiresUntitled` and `requiresNotSect`,
  asked in `requirementRefusal` (codes `title` and `sect`). A minion
  with no sect meets "non-Anarch". A bar inside an "or" is refused
  ("a Laibon or non-titled vampire", Mozambique Allure), and so is
  either bar on a master.
- **The rider:** "they become Anarch and unlock. If this vampire changes
  sects, burn this card", in exactly that shape, is taken out of the
  text by `SECT_CHANGE_RIDER` and becomes `staysInPlay.becomesSect`. It
  compiles to the built `attachSelf` with `becomesSect`, `unlockActor`
  and the `burnOnSectChange` static. Any other sect change keeps "sect
  changes are out of scope".
- **The order:** the engine emits `MinionSectChanged` before the card
  lands, so the card's own change doesn't burn it. `emit` burns every
  card with `burnOnSectChange` on a minion after any later sect change,
  such as Trophy: Chosen's "becomes Sabbat".
- **Admitted by hand:** Go Anarch and Liberty Club Intrigue ("Requires a
  ready titled non-Anarch vampire"). **Anarchs / Anarch Barons is now
  dealable**, the first real legacy precon an Any card table can deal
  since wave 137.
- **Tests:** `tests/cards/hand-play-go-anarch.test.ts`. The fuzz deals a
  Go Anarch shape. `tests/ui/handprecons.test.ts` now uses the real
  Anarch Barons as its positive control.
- **Two older tests updated:** `handplay-setup.test.ts` pinned Liberty
  Club Intrigue as refused for "non-Anarch". It now pins it as admitted,
  and pins Public Enemy's "non-Red List" as still refused.
  `hand-play-modifier-placing.test.ts` now pins The Red Question to its
  "considered Anarch" sect clause.
- **Defect found and fixed (owner, December 19, 2026):** the built
  Jericho Founding and Malajit Chandramouli spelled "non-Camarilla" as
  `requiresSect` with Anarch, Sabbat and Independent. Laibon joined
  `Sect` later (0.12.47), so a Laibon vampire was wrongly barred from
  both. The list also made both cards count as "requiring an Anarch"
  for Garibaldi-Meucci Museum's ash exchange, which they don't. Both
  specs now use `requiresNotSect: ["camarilla"]`. The sect tests in
  `legacy-political-sweeps.test.ts` and `retainer-prices.test.ts`
  offer each card to a Laibon and an Anarch vampire, and refuse it to a
  Camarilla one.

## 14. Allies, and the next closest precons (design, December 19, 2026: APPROVED, §14.9)

§13 is built, and Anarch Barons is dealable. This section designs the
tools for the next closest half-built precons. The owner took every
recommendation in §14.9 on December 19, 2026, which reopened §10's
answer on allies. Steps 1 to 5 are built: Tool A (0.13.47, §14.10), Tool B
(0.13.48, §14.12), Tool C (0.13.49, §14.13), Tool D's Shakar (0.13.50,
§14.14) and Tool D's Courier (0.13.51, §14.15). Step 6, the vampire-reader
audit (§14.11), is next.

### 14.1 Where the decks stand

30 of the 31 half-built precons still can't be dealt. These are the
closest, by the number of distinct cards hand play refuses
(`handPrecons`, run on December 19, 2026):

| Deck | Refused cards | What blocks it |
| --- | ---: | --- |
| Black Hand / Toreador antitribu | 0 | Dealable since Bundle C wave 138 built Wooden Stake |
| Keepers of Tradition / Brujah | 0 | Complete since Bundle D wave D8 built Stutter-Step |
| Camarilla Edition / Brujah | 0 | Complete since Bundle D waves D7 and D8 |
| Legacies of Blood / Ishtarri | 3 | Ishtarri Kholo, which stays refused (§9.8) |
| Black Hand / Nosferatu antitribu | 3 | Courier and Marijava Thuggee (allies); Shakar |
| Sabbat Preconstructed / Parliament of Shadows | 4 | Mylan Horseed (an ally); Jake Washington (a master that becomes an ally); Oubliette; Shadow Body |
| Sabbat War / Brujah antitribu | 4 | Bundle C wave 138 |

The first four wait on card waves or a refusal that stays. **The next
two both need allies**, which §10, question 2 left out. The count is a
lower bound: as in §13.1, it removes one refused sentence at a time,
and a sentence can hide a refusal behind it.

Across all 30 decks, allies are the fourth most common reason. Nine
ally cards in nine decks are refused with "Ally cards can't be played
by hand yet", and Jake Washington is a tenth card that becomes an ally.

### 14.2 Tool A: allies by hand

**Why it's smaller than it was in §10.** §8 left allies out because
"the engine can't play one without its life, strength and bleed in rules
form". The engine now has that form: `CardHandler.allyEntry` returns an
ally's life, strength, bleed, statics, tags and the Disciplines it plays
cards with "as a vampire" (`allyEntryFor`, `compile.ts`). Built allies
use it, and so does Blood Brother Ambush, a combat card that becomes an
ally. A hand ally fills in the same entry from the printed text.

**The design:**

1. **Stats from the first sentence.** "<Kind> with N life. S strength,
   B bleed." gives life, strength and bleed. The kind (mortal, ghoul,
   changeling, zombie, demon, werewolf, Gargoyle creature) becomes the
   ally's tags, as `allyTags` does for a built ally, so a card that names
   "a mortal ally" still finds it. "Unique" is read as it is for a hand
   vampire. A card whose versions print different stats (Shambling
   Hordes, Reanimated Corpse) uses the per-mode stats `allyEntry`
   already takes.
2. **Recruiting.** A hand ally is recruited through the engine's own
   recruit-ally action: blockable, cost paid on success, and
   requirements checked by `requirementRefusal` ("Requires a ready Black
   Hand vampire", Marijava Thuggee). Nothing about recruiting is done by
   hand.
3. **Abilities.** The rest of the text goes through the same reader §7
   uses for a hand vampire, with the same rule (§10, `CLAUDE.md`): a
   clause that loosens a gate or restricts an opponent is enforced
   through a built rule, or the ally is refused.
4. **"Can play cards requiring basic X as a vampire."** The hand-vampire
   reader refuses this sentence today because it loosens a gate. For an
   ally it maps to the built rule, `allyEntry.disciplines`, so it's
   enforced. Two variants say more than the field holds: "as a
   3-capacity vampire" (Rock Cat) and "non-ally cards" (Nocturn). Those
   stay refused unless the built field already carries them. **Check at
   build:** `playsAsVampireNonActionOnly` may cover Nocturn's.
5. **A master that becomes an ally.** "Put this card in play; it becomes
   a unique mortal ally with 1 life, 0 strength and 0 bleed" (Jake
   Washington) is played as a master and enters play through the same
   entry.
6. **Bots** still never hold hand cards (§4). A bot blocks, strikes and
   damages a hand ally as it does any ally, because the engine sees a
   plain ally.

**Hidden information:** recruiting is an action, as public as a built
one, so `seatCouldPlayIn` is untouched.

**What the reader makes of the ten cards today.** Each ally's ability
text was run through the hand-vampire reader, after its stats sentence
and requirement were removed:

| Card | Deck | Refused clauses after Tool A |
| --- | --- | --- |
| Mylan Horseed | Parliament of Shadows | None |
| Jake Washington | Parliament of Shadows | None |
| Marijava Thuggee | Nosferatu antitribu | None (its "as a vampire" sentence is point 4) |
| Reanimated Corpse | Samedi | Its "X pathos counters" (corrected at build, §14.10) |
| Black Spiral Buddy | Gangrel antitribu | None |
| Neighborhood Watch Commander | Third Edition Tzimisce | None |
| Courier | Nosferatu antitribu | Its look at a library, and the trigger before it (§14.5) |
| Nocturn | Kiasyd | Point 4's variant, and "recruit" (§12.5, path 3) |
| Rock Cat | Gargoyles | Its "enter combat" action, and point 4's variant |
| Shambling Hordes | Giovanni | Its life differs by version, and its "enter combat" action |

### 14.3 Tool B: the action continues as if unblocked

**The card:** Shadow Body. "[OBT] As above, and if this vampire was
blocked while performing a non-bleed non-political action, the action
continues as if unblocked."

The engine already has this result. A block attempt carries
`asIfUnblocked`, and `continueActionUnblocked` (`engine.ts`) runs the
rest of the action. Built cards use both (Lesser Boon, and the Obfuscate
card in `cards.ts` that "burns 1 blood to continue the action as if
unblocked").

**The design:** a new combat tool, `hand:unblocked`, offered only:

- in the window of a hand combat card whose text says "the action
  continues as if unblocked",
- when the combat is the result of a block of an action by this card's
  minion,
- and when the action meets the text's condition. The reader turns
  "non-bleed non-political" into a check on the action's kind, and
  refuses any condition it can't read.

The tool sets the flag through the engine's path, so the combat ends
and the action goes on as it does for a built card. **Check at build**
which of the two engine paths fits a combat that is already underway.

### 14.4 Tool C: a clause after combat ends

**The card:** Oubliette. "[OBT] As above, and the opposing minion burns
1 blood or life after combat ends (even at long range)."

**The design:** when a combat ends and a hand-played combat card in it
printed a clause "after combat ends", the card's player gets a window
right then, before the action continues. The window names the card,
quotes the clause and offers the blood and life tools on the opposing
minion. It's latched once for each card. "Even at long range" tells the
reader that range doesn't gate the clause.

**Hidden information:** the window opens only after the card has been
played, which the table has already seen, so it shows nothing new.

**Check at build:** the point where combat ends (`settleCombat`), and
that a minion who left play in the combat leaves nothing to burn.

### 14.5 Tool D: the Nosferatu antitribu cards

These two cards are what's left of Black Hand / Nosferatu antitribu
once Tool A is built.

**Shakar.** "Put this card on a Black Hand vampire. This Black Hand
vampire can enter combat with any younger non-Black Hand vampire as a Ⓓ
action. A vampire can have only one Shakar."

1. **Placement with a qualifier.** `PUT_ON` reads only "a [ready]
   vampire [you control]". It's widened to the qualifiers the engine
   already checks: sect, Black Hand, clan, title, and capacity. A
   qualifier about time ("who entered your ready region during your
   last influence phase", Legendary Vampire) stays refused. This also
   clears the first refusal on Galaric's Legacy, Blooding by the Code,
   Houngan, Talons of the Dead, Vicissitude Poisoning and others. Each
   has other clauses, so those decks don't become dealable.
2. **The granted rush.** It compiles to the engine's built `rush`, with
   `rushTargetFilter` for "younger" and "non-Black Hand", so the target
   is checked again at resolution, as for a built rush. The reader's
   "a card that starts a combat is played by hand only as a plain rush"
   stays for every rush whose target it can't turn into that filter.
3. **"A vampire can have only one Shakar"** uses the same check as the
   built cards that print it.

**Courier.** "When a minion you control successfully bleeds, you may
look at the top card of the library of the Methuselah being bled, and
you may lock the Courier to discard that card."

1. **The trigger.** After a successful bleed by a minion of the
   Courier's controller, that player gets a window naming the Courier.
   It opens in their own turn, so it reveals nothing.
2. **The look.** Tool 2 (§13.3) is read in the library-card reader only.
   It's added to the reader for a hand minion's text, with the same
   `looklib` tool and `CardsRevealed` event.
3. **The discard.** A new move pair moves the top card of the bled
   Methuselah's library to their ash heap. It's offered only after the
   look, and only if the Courier is ready, which the lock tool then
   locks.

"Gets -1 intercept when attempting to block a vampire" is a penalty on
the Courier itself, applied by hand as for a hand vampire's. (Since
0.13.52 it's enforced by a built static instead, §14.16.)

### 14.6 What it unblocks

| Deck | Dealable after |
| --- | --- |
| Sabbat Preconstructed / Parliament of Shadows | Tools A, B and C |
| Black Hand / Nosferatu antitribu | Tools A and D |

Tool A also clears the ally reason in seven more decks, and Tool D's
qualified placement clears the first reason on several masters. None of
those decks becomes dealable from this section alone.

Parliament of Shadows is in card-wave Bundle G, and Nosferatu
antitribu is one of the clans "no other unfinished deck uses"
(`docs/precon-bundles-plan.md`). No wave for either is scheduled. Unlike §13.5's wave cards, these
tools aren't tied to a few cards: allies cover ten cards in nine decks.

### 14.7 Build order

Each step is one version, with all four gates.

1. **Tool A, allies.** Mylan Horseed and Jake Washington first, then
   the rest of the ten that the reader accepts.
2. **Tool B, "as if unblocked".**
3. **Tool C, after combat ends.** Parliament of Shadows is dealable
   here.
4. **Tool D, Shakar:** qualified placement, then the granted rush.
5. **Tool D, Courier.** Nosferatu antitribu is dealable here.
6. **The vampire-reader audit** (§14.11, added December 19, 2026). Each
   clause the vampire reader admits that `PERMANENT_REFUSED` or
   `ALLY_REFUSED` would refuse is either refused for vampires too, or
   shown to be carried out by an existing tool, with a test either way.
   **Built 0.13.52** (§14.16), with Courier's penalty and Shakar's bearer
   check.
7. **The three answered questions of §14.12 and §14.13** (the torpor
   question, Psyche!, Tool B's rider): to be designed in §14.17 and built
   in 0.13.53 after owner review.

### 14.8 Tests

- **Allies:** a hand ally enters play with its printed life, strength
  and bleed, through the recruit action, and is refused when its
  requirement fails. It takes damage and burns at 0 life as a built
  ally does. Its "as a vampire" Discipline lets it play exactly those
  cards and no others. Rock Cat and Shambling Hordes keep their reasons,
  and so does Nocturn unless the field carries its variant.
- **As if unblocked:** offered only for a blocked non-bleed,
  non-political action by the card's minion, and never for a bleed, a
  political action, or the blocking minion. The action then succeeds as
  unblocked.
- **After combat:** the window opens once, after combat ends, for the
  card's player only. It's not offered when the card wasn't played, and
  the burn is offered at long range.
- **Shakar:** goes only on a Black Hand vampire. The rush is offered
  only against a younger non-Black Hand vampire, and fizzles if the
  target stops qualifying. A second Shakar can't go on the same vampire.
- **Courier:** the look is offered only after a successful bleed by a
  minion of its controller, and the discard only after the look with
  the Courier ready. Only the Courier's player sees the card.
- **Decks:** Parliament of Shadows and Nosferatu antitribu are dealable
  after their last step, and are not dealable one step before. Assert
  the blocking card by name, not the count.

### 14.9 Owner questions

The owner took every recommendation on December 19, 2026.

1. **Answered: yes.** Hand play deals allies, with their stats and
   recruiting enforced by the engine and their abilities applied by hand
   (§14.2). This reopens §10, question 2, at the owner's request.
2. **Answered: yes.** Rock Cat's "as a 3-capacity vampire" and Nocturn's
   "non-ally cards" stay refused unless the built field carries them.
3. **Answered: yes.** Oubliette's window opens right after combat ends,
   before the action continues.
4. **Answered: all five steps.**

### 14.10 Built: Tool A, allies (0.13.47)

- **The reader.** `HAND_TYPES` takes "Ally", read by `readPermanent` as
  a retainer is, plus its "S strength, B bleed." (`HandCardDef.ally`).
  The kind words become `kinds`, which ride as the entry's tags. The
  exact sentence "<It> can play cards requiring basic <Discipline>
  [<code>] as a vampire." becomes `ally.playsAsVampire`. Every other
  shape of it stays in the text, where the scan refuses it.
- **Its text goes through the hand-vampire reader** (`readAllyAbility`),
  as §14.2 says, not the retainer scan. The retainer scan refused Mylan
  Horseed's "strike: dodge" and Marijava Thuggee's damage, which a hand
  vampire may print. The text is prefixed with a sect so that "strike:"
  isn't read as a sect clause. If the vampire reader turns a clause into
  a rule only a vampire's handler carries, the ally is refused by that
  field's name, so nothing is dropped.
- **The compiler.** `cardTypeOf` gives "ally", and `handSpecFor` fills
  `CardSpec.ally`, so the built `compileAlly` recruits it and
  `allyEntryFor` gives its stats. The ally's own text is used by hand
  from the ally (`selfOf` in `registryFor`), and the ally takes its
  printed action, never on the turn it was recruited (p. 22).
- **Jake Washington.** `readMaster` reads "Put this card in play; it
  becomes a unique mortal ally with N life, S strength and B bleed". The
  built master path gained one branch: a master with `spec.ally` enters
  play through `putAllyFromCardInPlay`, as Blood Brother Ambush does, so
  p. 22's bar doesn't apply. `compileMasterCard` now answers `allyEntry`
  for such a master. No built master prints `ally`, so no built card
  changes.
- **Corrected at build:** Reanimated Corpse is refused for its "X pathos
  counters", and Shambling Hordes because its life differs by version.
  §14.2's table said otherwise.
- **Found at build: the vampire reader is too loose for a card in
  play.** On its own, it admitted 28 of the 69 unbuilt allies, among
  them immunities (Ponticulus, Werewolf Pack), flight (Impundulu),
  removal from the game (Hexaped), "Burn Abyssal Hunter if …", "set the
  range" (Giulia) and a restriction on other players' cards (Draeven
  Softfoot). An ally is a card in play, so `readAllyAbility` also
  applies the retainer scan's `PERMANENT_REFUSED`, a self-burn at a set
  moment or on a condition, and a short `ALLY_REFUSED` list for the
  words those miss. That leaves 12 allies admitted. **Not fixed here:**
  a hand VAMPIRE that prints one of these clauses is still admitted by
  the vampire reader. That's a separate question (§14.11).
- **The result.** No deck is blocked by "Ally cards can't be played by
  hand yet" any more. Mylan Horseed, Jake Washington, Marijava Thuggee,
  Black Spiral Buddy and Neighborhood Watch Commander are dealt.
  Parliament of Shadows now waits on Oubliette and Shadow Body (steps 2
  and 3), and Nosferatu antitribu on Shakar and Courier (steps 4 and 5).
- **Tests:** `tests/cards/hand-play-allies.test.ts` covers the reader,
  each refusal by its reason, the compiled stats and "as a vampire"
  Disciplines, recruiting through the built action, the hand window, the
  p. 22 bar on the action, Marijava's requirement, and Jake entering
  play.

### 14.11 Open question: the same clauses on a hand vampire

Building Tool A showed that the vampire reader (§7) admits clauses that
the readers for cards in play refuse. Run over every unbuilt vampire
hand play deals, on December 19, 2026:

| Clause | Vampires admitted | For example |
| --- | ---: | --- |
| "instead" (a replacement) | 9 | Anson (G1), Azrael (G6), Byzar (G6) |
| "remove … from the game" | 9 | Anarch Convert, Ezmerelda (G2), Grotesque (G6) |
| An immunity | 2 | Carolina Vález (G5), Mictlantecuhtli (G5) |
| "set the range" | 1 | Cailean (G2) |
| Flight | 24 | Alabástrom (G6), Cedric (G4), Chalcedony (G6) |

Some of these may be fine. Flight on a Gargoyle may be the engine's own
Discipline rule, and §7 applies a vampire's lasting ability by hand on
purpose. Others may be ones no tool can carry out, which would make them
partial cards. **Question for the owner:** should the vampire reader be
audited against `PERMANENT_REFUSED` and `ALLY_REFUSED`, case by case,
with each clause either refused or shown to be carried out by an
existing tool? **Answered: yes** (owner, December 19, 2026). It's step 6
of §14.7.

### 14.12 Built: Tool B, as if unblocked (0.13.48)

- **The reader.** `readCombatCard` reads one more sentence,
  `UNBLOCKED_CLAUSE`: "[, and] if this vampire was blocked while
  performing <the action>, the action continues as if unblocked." The
  action must be one of four exact phrases (`UNBLOCKED_IF`): "an action",
  "a non-bleed action", "an action other than bleeding" and "a non-bleed
  non-political action". Any other phrase is refused with "the action it
  continues as if unblocked can't be read yet". The clause is read only
  on a line whose strike is "Strike: combat ends", either its own or the
  line that "As above, and if …" repeats. "As above, but for 3 damage"
  no longer counts as that strike. A clause anywhere else is refused with
  "is read only beside a "Strike: combat ends"". The mode carries
  `combat.unblocked` (`HandUnblockedIf`).
- **The offer.** `handSpecFor` passes the condition to the `handCombat`
  effect, which puts it in the window as `unblockedIf`.
  `combatToolOptions` offers `hand:asifunblocked` (tool `asIfUnblocked`;
  the existing `unblocked` tool is the after-resolution one). It's offered
  only in the card's own strike window, only while the strike is
  unchosen and set to "combat ends", only once (the `ub` mark), and only
  when `unblockedHolds` is true. That check needs all of these: the
  combat came from a block (`fromBlock`); the card's minion is the acting
  minion, never the blocker; the action under the combat is still
  blocked by this combat's opponent; and the action fits the printed
  phrase. A bleed is known by `actionKind`, and a political action by
  `af.political`, the flag `viewFor` reads. Changing the strike to
  another kind clears the mark.
- **The engine path, and why.** It's the built Torrent's path. At Done,
  `submitStrike` hands over the combat-ends strike and, beside it,
  queues `{ kind: "continueAction", bloodCost: 0, stealth: 0 }` through
  `ops.addAfterCombatRider`. That is exactly what `compile.ts` queues for
  Torrent ("If this vampire was blocked while performing an action, the
  action continues as if unblocked"). Form of Mist uses the same rider
  with a cost of 1 blood and +1 stealth. The gate is checked again at
  Done rather than trusted from the click. The other path, the
  `continueActionAsUnblocked` flag, is read only after resolution, so it
  can't serve a combat that's underway. Lesser Boon's path comes before
  combat. The rider keeps the guards it already has. It acts only if the
  action is still blocked when combat ends, so never after a rush
  [RTR 19970630]. It's dropped when a new combat begins (a rematch, or a
  reaction after the block combat) [LSJ 19980109] [RTR 20020501]. It
  returns the action to state A, where `declinedBlocks` stays set, so a
  Methuselah who declined doesn't get another chance to block
  [ANK 20190116]. Shadow Body's five rulings in `rulings.json` are the
  same five as Form of Mist's. None of them contradicts the built
  behaviour.
- **Corrected at build.** §14.3 pointed to the block attempt's
  `asIfUnblocked` and to `continueActionUnblocked`. Those are the paths
  before combat and after resolution. A combat already underway is
  served by the after-combat rider. The tool's name is `asIfUnblocked`,
  not `unblocked`, because a hand tool already has that name.
- **Found at build.** The built rider runs whatever ended the combat.
  It doesn't ask whether the card's own "combat ends" strike resolved.
  So if the vampire is sent to torpor by a first strike before its strike
  resolves, the action still continues as if unblocked, with its actor
  in torpor. This is the built Torrent's and Form of Mist's behaviour,
  and hand play now shares it. It's not changed here. **Question for the
  owner:** should "the action continues as if unblocked" need the card's
  strike to have resolved, or the actor to be ready? If so, the fix goes
  in the rider, for all three cards at once. **Answered: yes** (owner,
  December 19, 2026). To be designed in §14.17 and built in 0.13.53 after
  owner review.
- **The result.** Shadow Body and Flow Within the Mountain are dealt.
  Every sentence of both is read. Hand play rises from 1,455 cards to
  1,457. Parliament of Shadows now waits on Oubliette alone (step 3).
  Sabbat War / Lasombra plays two more cards by hand, and it's still
  blocked by other cards. These siblings keep the refusals they had, at
  other sentences: Toreador's Bane (its "only usable in combat with"),
  Morphean Blow (its card on the opposing minion), Chameleon's Colors
  (its "press, or maneuver"), Mirror Image and Shadow Boxing (Action
  Modifier/Combat), Momentary Delay (its timing) and Foresee (a power).
  Ambulance, Peacemaker, Those Who Endure Judge and Wamukota (G4) aren't
  read by the combat reader, so they're unchanged.
- **Tests:** `tests/cards/hand-play-unblocked.test.ts` covers the reader
  (Shadow Body, Flow Within the Mountain, each phrase, and each refusal
  by its reason). It checks that the tool is offered to the blocked actor
  of a hunt, and that the hunt then succeeds and gains its blood. A
  negative control shows the blocked hunt fails without the tool. The
  test also checks that the mark is cleared by a change of strike, and
  that the tool is not offered in these cases: before the strike is
  "combat ends", a second time, on the basic line, for a bleed (Flow
  is offered on the same bleed), for a political action (a "non-bleed"
  line is offered on the same action), to the blocking minion, or in a
  rush. Last, it checks that Parliament of Shadows is blocked by
  Oubliette and no longer by Shadow Body.

### 14.13 Built: Tool C, after combat ends (0.13.49)

- **The reader.** `readCombatCard` reads one more sentence,
  `AFTER_COMBAT_BURN`: "[, and] the opposing minion burns 1 blood or life
  after combat ends (even at long range)." That is Oubliette's sentence,
  exactly. As for Tool B, it's read only on a line whose strike is "Strike:
  combat ends", its own or the line "As above, and …" repeats. A clause
  anywhere else is refused with "is read only beside a "Strike: combat
  ends"". Any other sentence that says "after combat ends" is refused with
  "what it does after combat ends can't be read yet", quoting it. That
  includes another amount, another victim, a range condition, the clause
  without "(even at long range)", and the clause folded into the strike's
  own sentence (Loving Agony's shape). The mode carries
  `combat.afterCombatBurn: 1`. "Even at long range" is read as: no range
  gate, so the rider reads no range.
- **The strike.** `handSpecFor` passes the amount to the `handCombat`
  effect, which puts it in the strike window as `burnAfter`. There's no new
  tool. At Done, when the strike is "combat ends", `submitStrike` gives the
  strike a `burnWindow` rider in `ridersOnResolve`, a new `Strike` field.
  Changing the strike to another kind takes the clause with it.
- **The engine path, and why.** The rider is queued when the strike
  RESOLVES, not when it's chosen. That's different from the built
  Catatonic Fear and from Tool B, which queue at the choice. Oubliette's
  rulings settle it: "If the strike is dodged, no blood is burned"
  [LSJ 19980526] [RTR 20041202]. So the burn is the strike's effect, and a
  strike that doesn't resolve can't burn anything. `queueStrikeRiders`
  (`engine.ts`) runs at the two places a strike resolves: the combat-ends
  branch of `resolveStrikes`, and the normal resolution beside Escaped
  Mental Patient's `burnStrikerAtCombatEnd`. It queues nothing when the
  striker is gone or the opposing strike is a dodge (unless the strike is
  undodgeable), and it never queues the same card twice. A combat-ends
  strike always resolves before first strike (p. 33), so a first strike
  can't send the actor to torpor first. When the opposing side ends the
  combat before strikes resolve (a hand window's "combat ends", for
  example), nothing is queued. A combat-ends strike on both sides resolves
  both, so the burn happens.
- **The window.** `applyAfterCombatRiders` handles the new rider kind,
  `burnWindow`, after the combat frame has popped, as every rider does. If
  the opposing minion has left play, has no blood or life, or its card's
  player is ousted, no window opens. Otherwise it raises the card's own
  hand window for the card's player, above the action frame, so the window
  is asked before the action goes on (§14.9, answer 3). The window is
  narrow: Done and the built `blood` tool on the opposing minion only, up
  to the printed amount (the `burned` tally), labelled with the clause. An
  ally's life is its blood (p. 11), so the same tool burns an ally's life,
  and the engine burns an ally at 0 life (`burnDepleted`). The `life` tool
  is a retainer's, and a retainer is never a combatant. The tool's
  `HandToolUsed` carries `afterCombat`, which the log reads as "after
  combat ends, W burns 1 blood or life". No new event type, so `wire.ts`
  is unchanged.
- **A new combat loses it.** "If the combat continues or a new combat
  begins, no blood is burned" [RTR 20020501] [LSJ 19980109]. A rematch
  drops every rider but a rush's `outcome`, so it drops this one too. Fast
  Reaction's `lost` set gained `burnWindow`. When a seat holds an
  after-block-combat card, the riders wait for that window, as the built
  ones do. If the window closes with no card played, Oubliette's window
  opens once, before the blocked action fails. If Fast Reaction is played,
  nothing is burned.
- **Found at build.** Psyche! is refused after a combat-ends strike,
  because that strike sets `endedPrematurely`, which `onlyIfCombatWouldEnd`
  refuses. Psyche!'s card text says it "can interrupt the resolution of an
  effect that ends a combat". This is the built Psyche!'s behaviour and
  isn't changed here. The rematch test sets the rematch flag directly.
  **Question for the owner:** should Psyche! superior be playable after a
  "Strike: combat ends" has resolved? **Answered: yes** (owner, December
  19, 2026). To be designed in §14.17 and built in 0.13.53 after owner
  review.
- **Open question: Tool B's reading versus this one.** Tool B queues
  "the action continues as if unblocked" at the choice, as the built Form
  of Mist and Torrent do (§14.12, "Found at build"). Oubliette's rulings
  make its clause wait for the strike to resolve. Shadow Body's and Form
  of Mist's rulings say nothing about a dodge. **Question for the owner:**
  should the "continues as if unblocked" rider also wait for its strike to
  resolve? If so, it moves to `ridersOnResolve`, for all three cards at
  once. **Answered: yes** (owner, December 19, 2026). To be designed in
  §14.17 and built in 0.13.53 after owner review.
- **The result.** Oubliette is dealt, and every sentence of it is read.
  Hand play rises from 1,457 cards to 1,458. **Parliament of Shadows is
  dealable** at Any card tables. Its blocked list is empty.
- **Tests:** `tests/cards/hand-play-after-combat.test.ts` covers the
  reader (Oubliette, the clause on a line's own strike, and each refusal by
  its reason). It checks that the window opens for the card's player right
  after combat ends. At that point the combat frame is gone, the action is
  still blocked and unresolved, and the action frame is directly below the
  window. The window offers exactly Done and the blood tool on the
  opposing minion, once, and never opens a second time. It burns an ally's
  life, an ally burned at 0 leaves only Done, and it opens at long range.
  It isn't offered on the basic line, for a strike changed to a dodge, for
  a strike the opponent dodged, for a strike that never resolved, for an
  opposing minion gone by the end of combat or with no blood, after a
  rematch, or after Fast Reaction is played. With Fast Reaction held but
  not played, the window opens once, after Fast Reaction's window. Last,
  the test checks that Parliament of Shadows is dealable, and that with
  Oubliette's clause unread, Oubliette alone blocks it. The hand-play
  fuzz's strike def now prints the clause on its superior line.

### 14.14 Step 4 built: Tool D, Shakar (0.13.50)

- **The placement reader.** `PUT_ON` now reads "Put this card on (a|an|any)
  [ready] <target> [you control]." `readPlacementTarget` turns the target
  into the filters the built master `attach` already checks
  (`attachTargets`): "vampire" or "minion", "Black Hand vampire"
  (`blackHand`, Dominion's), a sect ("a Sabbat vampire", "an Anarch",
  `sect`), a clan ("a Toreador", `clan`, with the registry's names, so
  "Assamite" is Banu Haqim), two clans ("a Gangrel or Gangrel antitribu",
  `anyOf`, Abombwe's), and "with capacity N or more" or "with capacity above
  N" (`minCapacity`, Regent's). `handSpecFor` passes each to the built
  `attach` filter of the same name. Any other target is refused with the
  sentence. A target about what the vampire did, or when, is refused with
  "a placement that depends on what the vampire did, or when, can't be
  played by hand yet" (Legendary Vampire, New in Town, Paragon, The
  Treatment). Any other word is refused with "a placement target the engine
  doesn't check can't be played by hand yet" (20 masters, among them
  Galaric's Legacy, Infamous Warlock, Maleficia, The Damned and Legacy of
  Caine).
- **On another Methuselah's vampire.** "Put this card on a Black Hand
  vampire" prints no "you control", so it's any Methuselah's Black Hand
  vampire, as for the built Dominion. A master in play stays its player's
  card even on another Methuselah's minion (p. 16). There's no "ready", so a
  vampire in torpor is a legal target (p. 44, "Target"; owner ruling,
  December 2, 2026). The reader's refusal "a master put on another
  Methuselah's minion can't be played by hand yet" is lifted only for a
  card that leaves nothing to apply by hand. For Shakar, the engine does
  everything: its placement, its rush and "only one Shakar". Every other
  such card keeps the refusal (20 masters, Vicissitude Poisoning among
  them).
- **Black Hand is one question.** Black Hand is a trait [LSJ 20070322],
  carried as a `blackHand` tag on an attached entry: the vampire's own
  crypt entry, or a card that makes them Black Hand (Trophy: Chosen).
  `isBlackHand` (`derived.ts`) asks it. Dominion's placement and the
  `notBlackHand` party condition in `compile.ts` now call it, and so does
  the new rush term.
- **The granted rush.** `BEARER_RUSH` reads "This [<qualifier>] vampire can
  enter combat with (a|any) [younger] [non-Black Hand] (vampire|minion) as a
  Ⓓ action." The subject must be the vampire the card is on. Its qualifier,
  when printed, must be the placement's ("This Black Hand vampire" after "a
  Black Hand vampire"), and the placement must be on a vampire. The mode
  carries `bearerRush`. `handSpecFor` compiles it to the built
  `permanent.rushGrant` with `who: { scope: "bearer" }` and a target of
  `{ scope: "any", kind: "vampire", youngerOnly, notBlackHand }`. Two new
  target terms were added, both read by `rushTargetOk`: `youngerOnly` on the
  `rushGrant` target, and `notBlackHand` on `RushTargetFilter`.
  `permanentRushGrant` passes them to its filter. So the target is checked
  as the action is offered and again at resolution, and a target that
  stopped qualifying makes the action fizzle: it succeeds with no combat
  [LSJ 20070411]. If Shakar leaves the vampire before resolution, the
  action fizzles too, through the built `grantedBy` check [RTR 19960221].
  Once Shakar is gone, the action isn't offered.
- **Every other rush keeps its refusal.** An older target, a locked minion,
  a stealth bonus and any other target don't match `BEARER_RUSH`. They fall
  to the scan's existing refusal for a card in play, "its enter combat
  action is played as a plain action by hand, so its kind can't be kept
  yet". The one-shot reader's "a card that starts a combat is played by hand
  only as a plain rush" is unchanged. "Any younger minion" is refused with
  "its rush target can't be checked yet", and a rush whose subject isn't the
  vampire the card is on is refused with "a rush granted to a minion other
  than the vampire this card is on can't be played by hand yet".
- **Rules readings.**
  - "Younger" is a smaller capacity: "one with a smaller capacity is
    younger" (p. 5). It's the derived capacity (`capacityOf`), compared
    strictly, so a vampire of the same capacity isn't younger. That's the
    built `youngerOnly`, which Sense Death `[ani]` uses by hand.
  - The rush is the bearer's, taken by whoever controls the bearer. With
    Alice's Shakar on Bob's Black Hand vampire, Bob is offered the rush in
    his turn. That's the built `rushGrant` with the `bearer` scope.
  - "Any younger non-Black Hand vampire" includes its player's own
    vampires, as the built `rushGrant`'s `any` target does. Rush design
    §2.2 makes such a rush undirected.
  - "A vampire can have only one Shakar" is the built `exclusiveKey`,
    which is the card's own name (`readExclusive`). `attachTargets`
    refuses a vampire already carrying it, as for Dominion.
- **Corrected at build.**
  - §14.5 listed title among the qualifiers the engine already checks. The
    built `attach` has no title filter, so a title stays refused (Infamous
    Warlock). So do a negation ("non-titled, non-Anarch"), "infernal", "Red
    List" and "capacity below N".
  - §14.5 said the widening clears the first refusal on five masters. For
    each, the placement sentence is no longer the reason, or it's refused
    with a sharper one. None of the five is dealt:
    - **Galaric's Legacy:** still refused at its placement, with "a
      placement target the engine doesn't check". Its negations and "to
      make them Anarch" are in the same sentence.
    - **Blooding by the Code:** now refused at "a Discipline grant can't be
      played by hand: "level of Valeren"".
    - **Houngan:** now refused at "Any other Samedi may move this card to
      himself or herself as a +1 stealth action".
    - **Talons of the Dead:** now refused at "spending a master phase
      action from a card in play has no tool yet".
    - **Vicissitude Poisoning:** "Put this card on a Tzimisce" names
      another Methuselah's vampire, and its counters and burn are left to
      the hand, so it's refused with "a master put on another Methuselah's
      minion".
- **Found at build: Ishtarri Warlord is dealt.** "Put this card on an
  Ishtarri you control. This Ishtarri gets an optional maneuver or press
  each combat. A minion can have only one Ishtarri Warlord." The placement
  (the clan Ishtarri, its player's own) and the limit are the engine's.
  The clause is used by hand from the bearer's window, where a combatant
  gets the maneuver and press tools (`combatantParams`), as for any master
  on a vampire since 0.12.56 and the in-play Shadow of the Beast. It's the
  only card besides Shakar that the widening deals. Hand play rises from
  1,458 cards to 1,460. **Question for the owner:** should Ishtarri Warlord
  stay dealable? **Answered: keep it dealable** (owner, December 19, 2026).
- **Open question for the owner.** Shakar says "This Black Hand vampire
  can enter combat with any younger non-Black Hand vampire as a Ⓓ action."
  The build reads "This Black Hand vampire" as naming the bearer, as the
  built Dominion reads its "this Black Hand vampire". The bearer isn't
  checked again as Black Hand when the action is offered. This matters only
  if the bearer stops being Black Hand while Shakar stays on it, for
  example if the card that made it Black Hand leaves play. **Question:** should the action
  need its bearer to still be Black Hand? If so, `rushGrant.who` gains a
  `blackHand` term that `permanentRushGrant`'s `matches` reads, for Shakar
  and any later card with the same phrase. **Answered: yes, the bearer
  must still be Black Hand** (owner, December 19, 2026). Built in 0.13.52
  (§14.16).
- **The result.** Shakar is dealt, and every sentence of it is read.
  Black Hand / Nosferatu antitribu is now blocked by Courier alone (step 5).
- **Tests:** `tests/cards/hand-play-shakar.test.ts` covers the reader:
  Shakar's def and compiled spec, each qualified placement as its built
  filter, and each refused placement, rush and scope by its reason. It
  pins the five masters' new reasons and Ishtarri Warlord's def. In play,
  it checks that Shakar goes on any Methuselah's Black Hand vampire, in
  torpor too, and never on a vampire that isn't Black Hand or on an ally
  with the tag. On another Methuselah's vampire, it stays its player's
  card. A second Shakar isn't offered for the same vampire. The rush is
  offered to the bearer against a younger non-Black Hand vampire, its own
  player's included. It's never offered against a vampire of the same age,
  an older vampire, a Black Hand vampire, one in torpor, an ally or the
  bearer itself, and never to another vampire. A positive control starts
  the combat. The rush fizzles if the target becomes Black Hand, or stops
  being younger, before resolution. It's gone once Shakar leaves, and
  fizzles if Shakar leaves mid-action. On Bob's vampire, Bob takes it. The
  deck test checks that Courier alone blocks Nosferatu antitribu, and that
  with Shakar's rush unread, Shakar blocks it again. The hand-play fuzz
  deals Fuzz Shakar, with a Black Hand vampire at each seat, and the
  coverage test asserts it was played. The fuzz tallies plays, not granted
  actions, so it doesn't assert that the rush was taken.

### 14.15 Step 5 built: Tool D, Courier (0.13.51)

- **The reader.** `readAllyAbility` reads one more sentence, exactly:
  "When a minion you control successfully bleeds, you may look at the top
  card of the library of the Methuselah being bled[, and you may lock (the)
  <card name> to discard that card]." The def carries `look: { count: 1,
  whose: "bled" }` (a new `HandLook.whose`) and `bledLook`, with
  `lockToDiscard` when the second clause is printed. The sentence is taken
  out before the scans, so `readLook` never sees it. Any other shape (another
  count, another library, another name, another subject) falls to
  `readLook`'s refusal, "no tool shows one player a card in a library yet",
  as it did before. `readLook` itself is unchanged, so a vampire or a
  library card that prints "the library of the Methuselah being bled" is
  still refused. The sentence stays in the def's `ability`, which is what the
  ally's own window shows.
- **The trigger.** It's the built `onBleedSuccess`, which the engine fires
  for every card in play after a bleed of 1 or more succeeds
  (`addBledLook`, `handplay.ts`). No new engine hook. It opens a window for
  the ally's controller when the acting minion's controller is that player,
  the Courier included. The window is raised above the action frame, in the
  bleeding player's own turn, so it reveals nothing. It opens once for each
  Courier for each bleed, because the hook fires once. It doesn't open when
  the bled Methuselah has been ousted or has an empty library.
- **The window.** It's narrow, as Oubliette's is (§14.13). It applies this
  clause and nothing else: Done, then the look, then the discard
  (`bledLookOptions`). The window carries the bled Methuselah (`bled`) and,
  once it has looked, the card the look showed (`bledLooked`), through
  `raiseHandWindow`. The ally's own `hand:use` window never offers this
  look, because it names no bleed.
  - **The look** is the `lookLibrary` tool of §13.3: `CardsRevealed` to the
    Courier's player, then a `handLook` choice only that player is asked. It's
    latched by `bledLooked`, not by what the player already knows, so it's
    offered once in each window. It's offered to a locked Courier too.
  - **The discard** is offered only after the look, only while the card the
    look showed is still on top, and only while this Courier is in play,
    its player's and unlocked. One move locks the Courier (`MinionLocked`,
    the lock tool's event) and then moves the card to its owner's ash heap
    through the built `LibraryTopBurned`. That's the event the existing
    "burn the top card" pair already uses, so `wire.ts` is unchanged. The
    discard is public.
- **"Courier gets -1 intercept when attempting to block a vampire"** is
  applied by hand, as §14.5 says. The reader doesn't refuse it: the
  `PERMANENT_REFUSED` pattern for a penalty on the minion carrying a card
  matches "This ally gets", not the card's own name. While an action is open
  to blocks, the Courier's own window offers the `intercept` tool on the
  Courier (the test checks Carol's bleed at Alice).
- **Rules readings.**
  - "Successfully bleeds" is a bleed action that succeeds and makes the
    Methuselah burn 1 or more pool (p. 21), which is exactly when
    `onBleedSuccess` fires. It's the reading the built Capitalist, Alamut,
    Gostoso and Ilonka use. A blocked bleed, and a bleed reduced to 0, don't
    open the window.
  - "The Methuselah being bled" is the hook's `target`, the bleed's final
    target. After Deflection redirects the bleed, that's the new target
    (the test checks it with Deflection to Carol). Under Major Boon it's
    still the target, who is "being bled" while another player pays
    ("the bleed is still successful").
  - "A minion you control" is any minion of the Courier's controller: a
    vampire, the Courier itself, or another ally.
  - Rulings (`rulings.json`, card 100434): "Needs not be unlocked to let you
    look at a card" [LSJ 20001102], so a locked Courier still looks. "One
    Courier only lets you look at the top library card once per bleed"
    [LSJ 20001102-2], so the look is latched once in each window. "Multiple
    Courier can look at and discard the top library card in succession"
    [LSJ 20001102], so each Courier gets its own window. A second Courier
    may look at the card the first one saw and then discard it, which is why
    the latch isn't the player's knowledge. An ally with a "lock this ally
    to" ability can lock to use it the turn it was recruited [ANK 20180517],
    so the discard doesn't check `cannotActThisTurn`.
  - The window opens as the bleed's pool is burned, above the action
    frame, so it's asked before any after-resolution card. That's the moment
    every built `onBleedSuccess` card acts.
  - "Discard that card" is the card the look showed. If it's no longer on
    top (it was drawn, for example), the discard isn't offered.
- **Corrected at build.** §14.5 asked for "a new move pair". The pair
  (the top of a library to its ash heap) already existed in every hand
  window, as "burn the top card of X's library". What's new is that pair
  behind the look and the Courier's lock, which the move pays first, so the
  cost can't be skipped by mistake. The generic pair is still offered in
  every other hand window, as it was.
- **Hidden information.** Only the Courier's player sees the card:
  `CardsRevealed`'s sight is its `to` seat, the `handLook` frame carries the
  pile and the count, never a name, and the other seats' redacted views name
  nothing (the test checks Bob and Carol). `bledLooked` holds a library card
  id, which every seat can already see by position, and the wire swaps it
  for a placeholder outside its pile. The discard's `LibraryTopBurned` is
  public.
- **The result.** Courier is dealt, and every sentence of it is read or
  applied by hand: its stats, its requirement and recruiting by the engine
  (§14.10); its trigger, look and lock-to-discard by the engine, chosen by
  its player; its -1 intercept by hand. No other card's hand-play status
  changed (every catalogue card was read before and after). Hand play rises
  from 1,460 cards to 1,461. **Black Hand / Nosferatu antitribu is
  dealable** at Any card tables. Its blocked list is empty.
- **Open questions for the owner.**
  - Courier says "Courier gets -1 intercept when attempting to block a
    vampire." That's applied by hand, as §14.5 says, but it's a penalty on
    the card itself. For a card in play printing "This ally gets -1
    intercept", `PERMANENT_REFUSED` refuses it as "a penalty on the minion
    carrying it is one the engine would have to apply by itself", because a
    player rarely applies a penalty against themselves. **Question:** should
    the penalty be enforced through a built rule (a static on the ally that
    lowers its intercept when it attempts to block a vampire), as part of
    step 6's audit? If so, the pattern should match a card's own name too.
    **Answered: yes, enforced through a built static** (owner, December 19,
    2026). Built in 0.13.52 (§14.16).
- **Tests:** `tests/cards/hand-play-courier.test.ts` covers the reader
  (Courier's def, the look without the discard, and each other shape refused
  by its reason). It checks that the window opens for the Courier's player
  after a successful bleed by V1 or by the Courier itself, offering exactly
  Done and the look at Bob's library. It checks that only Alice sees the card,
  that the look is offered once, and that the discard then locks the Courier
  and moves exactly Bob's top card to Bob's ash heap. A locked Courier still
  looks but has no discard, and the discard isn't offered before the look or
  once the card has left the top. After Deflection, the window names Carol.
  Two Couriers each get a window, and the second discards the card the first
  saw. The window opens once for each bleed, and again for the next bleed.
  No window opens for a blocked bleed, a hunt, an opponent's bleed (Carol's
  own Courier opens instead), a Courier in hand, or an empty library. The
  ally's own window never offers the look, and it offers the -1 intercept
  tool while an action is open to blocks. Last, it checks that Nosferatu
  antitribu is dealable, and that with Courier's look unread, Courier alone
  blocks it. The hand-play fuzz deals Fuzz Courier, and the coverage test
  asserts it was played and that the `lookLibrary` tool was used. The fuzz
  accepts the lock before a library-to-ash-heap move. It doesn't assert that
  a discard was taken.

### 14.16 Built: step 6, the vampire-reader audit (0.13.52)

The owner approved the audit, Courier's static and Shakar's bearer check
on December 19, 2026.

- **The audit.** `handVampireDef` now ends with `vampireRefusal`. It asks
  every entry of `PERMANENT_REFUSED` and `ALLY_REFUSED` of the vampire's
  ability, except the three that a vampire's own text answers differently.
  Each of the three is a named entry, so the exception is visible in one
  place:
  - `FAILS_REFUSED`. "You may burn the Edge to cause the action to fail"
    (Victorine Lafourcade) is the player's own choice. It's made from the
    vampire's window with the built `failAction` tool. A fail the player
    doesn't choose (`VAMPIRE_FAILS` doesn't match it) is still refused.
  - `REMOVED_REFUSED`. A card in an ash heap, or the top card of a crypt,
    leaves the game by the move tool (Luna Giovanni, Prejudice, Ambrogino
    Giovanni). Removing the vampire itself, or any other card, is still
    refused.
  - `SELF_PENALTY_REFUSED`. A vampire's own lasting penalty stays applied
    by hand, as §7 applies its lasting abilities, until the owner rules
    (see the open question below). (No longer an exception since 0.13.59,
    §14.17.14.)
  It runs last, so a vampire refused before keeps the reason it had. Five
  `extras` catch shapes the lists miss in a vampire's own words: its own
  removal from the game ("remove her from the game"), its own move to the
  uncontrolled region, "a vampire you control becomes Anarch", "make …
  Black Hand", and "skip the Determine Range step".
- **Flight is carried out by the engine.** Flight has no Discipline level
  here: KRCG lists no Flight in a Gargoyle's Disciplines. The library cards
  that require [FLIGHT] (As the Crow, Dive Bomb, Circle) are neither built
  nor dealt (checked at review), so nothing yet asks for it as a Discipline.
  Dealing one of them later needs Flight read as a Discipline level. Every built flight check reads a `flight` tag on the
  minion's attached entries (Earthshock's `notVsFlight`, High Ground's
  `requiresFlightAdvantage`, Nest of Eagles's `notTags`). The exact sentence
  "Flight [FLIGHT]." is now read as a trait (`HandVampireDef.flight`), and
  `handVampireHandler` puts the tag on the vampire's crypt entry. Any other
  sentence that names flight is refused by `PERMANENT_REFUSED`'s flight
  entry.
- **Courier's penalty is enforced.** `readAllyAbility` reads "<its name> |
  This ally gets ±N intercept (when attempting to block a vampire | against
  vampires)." into `HandCardDef.interceptVsVampires`. `handSpecFor`
  compiles that to the ally's `permanent.statics.conditional: [{ intercept:
  N, actingMinion: { kind: "vampire" } }]`. That's the shape the built
  Carlton Van Wyk carries, so no new vocabulary was needed. `allyEntryFor`
  puts it on the ally's own entry, and `currentIntercept` reads it through
  `conditionalStatic`. It applies to the ally's block of a vampire's action
  and never of an ally's. `PERMANENT_REFUSED`'s self-penalty is now also
  asked by the card's own name (`ownPenalty`, in both `readAllyAbility` and
  `scanAbility`). So "Courier gets -1 stealth" is refused by its reason.
  No other catalogue card's verdict changed.
- **Shakar's bearer check.** `rushGrant.who` gains `blackHand`, and
  `permanentRushGrant`'s `matches` asks it through `isBlackHand`, which
  Dominion's placement also asks. `BEARER_RUSH` sets `bearerRush.blackHand`
  from "This Black Hand vampire", and `handSpecFor` passes it on. Any other
  bearer qualifier ("This Sabbat vampire") has no term to ask, so it's
  refused with "its rush's acting vampire can't be checked yet". The check
  is made as the action is offered. The ruling is: "The action provided by
  this card is considered to be an action requiring the listed
  clan/sect/capacity/title" [LSJ 2008].
- **The audit table.** This was run over every unbuilt vampire hand play
  deals, the population of §14.11 (scratch script, catalogue of December
  19). It counts the vampires whose ability prints each clause. The
  "before" and "after" columns are the counts before and after this step.

  | Clause (list) | Before | After | Decision |
  | --- | ---: | ---: | --- |
  | "instead" (P) | 9 | 0 | Refused: a replacement |
  | "remove … from the game" (A) | 9 | 3 | Self-removal refused (5). Ash heap removals are the move tool's (3). Gilbert Duane is refused for his sect change |
  | An immunity (P) | 2 | 0 | Refused |
  | "set the range" (A) | 1 | 0 | Refused: the range tool doesn't skip the Determine Range step |
  | Flight (P) | 24 | 0 | "Flight [FLIGHT]." is the built tag (23 stay dealt). Grotesque is refused for its self-removal |
  | "cancel" (P) | 12 | 0 | Refused: the cancel tool is only in a hand card's own as-played window (`pending`) |
  | "fails" (P) | 3 | 2 | The player's own choice is the `failAction` tool (Edward Vignes, Victorine). Yavu Matebo is refused for his move to the uncontrolled region |
  | Toll on a blocker (P) | 1 | 0 | Refused |
  | Capacity change (P) | 2 | 0 | Refused |
  | Sect change (P, plus "becomes Anarch") | 2 | 0 | Refused |
  | A card put on a card (P, A) | 2 | 0 | Refused |
  | Another Methuselah's clause (P) | 2 | 0 | Refused |
  | Cost of X (P) | 1 | 0 | Refused |
  | The rest of the game (P) | 1 | 0 | Refused |
  | A trait given ("make … Black Hand") | 1 | 0 | Refused |
  | Self-penalty by own name | 19 | 18 | Left by hand (open question) |

  The other entries of both lists match no dealt vampire, before or after.
  A cost change is taken out first by `readCostChanges`, so it doesn't
  match here. They're asked anyway, so a later reader change can't admit
  them unnoticed. P is `PERMANENT_REFUSED`, A is `ALLY_REFUSED`.
- **Verdicts that changed: 41 vampires, all from dealt to refused.**
  - Replacement: Agaitas, Anson, Azrael, Genina, Heather Florent, Lucas
    Halton, Victor Pelletier and Zelios.
  - Self-removal: Anarch Convert, Byzar, Ezmerelda, Grotesque and Philippe
    de Marseilles.
  - Immunity: Carolina Vález and Mictlantecuhtli.
  - Range: Cailean.
  - Cancel: Asguresh, Count Zaroff, Diana Iadanza, Jan Pieterzoon (G2
    ADV), Khalu, Klaus van der Veken, Lucita (G2 ADV), Michaela, Mithras
    (G3), Santaleous, T.J. and Watenda.
  - Toll on a blocker: Jason.
  - Capacity: Tariq (G2 ADV) and Violet Tremain.
  - Sect change: Tegyrius (G2) and Gilbert Duane (G6).
  - A card put on a card: Hukros and Husamettin.
  - Another Methuselah's clause: Jacob and Schuyler.
  - Cost of X: Gisela Harden.
  - The rest of the game: Al-Muntaquim.
  - Move to the uncontrolled region: Yavu Matebo.
  - Trait given: Gerald FitzGerald.

  No library card's verdict changed. Courier stays dealt, now with its
  static.
- **Precons whose dealability changed: two became undealable.**
  - **Sabbat Preconstructed / Parliament of Shadows** is blocked by Carolina
    Vález (G5) alone, for her "immune to damage from allies and retainers".
    An immune minion takes the damage "inflicted unsuccessfully" (p. 32).
    The hand prevent tool isn't that: it can't touch unpreventable damage,
    and it isn't offered for damage outside combat. No built static makes
    damage from a kind of source inflicted unsuccessfully. The nearest is
    Charnas's `immuneToEmployerDamage`, which is for a retainer.
  - **Black Hand / Nosferatu antitribu** is blocked by Cailean (G2) alone,
    for "skip the Determine Range step". The hand `range` tool calls
    `setCombatRange`, which sets the range but leaves the step, so the
    opponent could still maneuver. The engine's own skip exists
    (`AIM_SET_RANGE`, [RTR 19970630]), but no hand tool reaches it.
  Three precons that were already blocked gained a blocker: Alastors
  (Lucas Halton), Osebo (Khalu) and Sabbat War / Tzimisce (Violet Tremain).
- **Found at build.**
  - The hand `range` tool and the built High Ground (`setRangeLong`) set
    the range without skipping the Determine Range step. The engine's
    Target Head path does skip it, citing [RTR 19970630]. If that ruling
    holds for every "set the range", both are wrong in the same way. They
    aren't changed here.
  - "Any action directed at you fails" isn't matched by
    `FAILS_REFUSED`'s pattern (it needs "action fails" or "to fail"). No
    dealt card prints that shape today. (Fixed in 0.13.58, §14.17.13.)
  - Brunhilde (G3 ADV): "The action to become Anarch costs vampires you
    control 0 blood" stays dealt. No list entry matches it. It wasn't
    checked whether the engine has an action to become Anarch. (Settled
    in 0.13.60: it has none, so she is refused, §14.17.15.)
- **Open questions for the owner.**
  - **Parliament of Shadows and Nosferatu antitribu.** Each now waits on one
    vampire. Should §14.17 design the tool for each? For Carolina, that's a
    static for "immune to damage from <kinds>", read where damage is
    inflicted. For Cailean, that's the range tool skipping the step when a
    hand card prints it.
  - **A vampire's own lasting penalty** ("Royce gets -1 stealth when
    bleeding", "Christine gets -1 intercept during bleed actions", "Delilah
    gets -1 intercept against older vampires"). 18 dealt vampires print
    one, and its player applies it by hand against themselves. That's the
    reason `PERMANENT_REFUSED` gives for refusing it on a card in play. Most
    fit a built conditional static (`actionKinds`, `actingMinion`), as
    Courier's now does. The rest would be refused. **Question:** should they
    be read into those statics or refused? The 18 are Alfred Benezri,
    Arriette Sylla, Blythe Candeleria, Céleste, Christine Boscacci, Delilah
    Monroe, Erinyi, Fabrizia Contreraz, Fairuza, Harlan Graves, Hillanvale,
    Kisha Bhimji, Lisa Noble, Maldavis, Martin Franckel, Richard Tauber,
    Royce and Volo. **Answered** (owner, 2026-12-21: build those that fit,
    refuse the rest); built in 0.13.59, §14.17.14.
- **The result.** Hand play falls from 1,461 cards to 1,420 (the 41
  vampires above). Every vampire it still deals has been asked every entry
  of both lists.
- **Tests.**
  - `tests/cards/hand-play-vampire-audit.test.ts` pins each refused family
    by its reason on a real catalogue vampire, with the same card dealt once
    the sentence is taken out. It also checks that a flight sentence, a fail
    the player doesn't choose, and the removal of a card from a hand are
    still refused. Flight: Obsidian's def and crypt-entry tag, and Nest of
    Eagles isn't offered against its bleed but is offered without the tag.
    Fails: Victorine's window offers `failaction` during Carol's bleed at
    Alice, and the bleed fails; with no action under way, it isn't
    offered. Ash heap: Prejudice's window removes a card in Bob's ash heap,
    and no move ever takes a minion in play out of the game.
  - `hand-play-courier.test.ts` covers the read static, its compiled shape,
    "This ally gets …", and the shapes still refused by their reason. On
    Carol's bleed at Alice, the Courier's intercept is -1 and V1's is 0. On
    an ally's bleed, the Courier's is 0, and so is a Courier without the
    static.
  - `hand-play-shakar.test.ts` checks that the rush isn't offered once the
    bearer stops being Black Hand while Shakar stays on it, with a positive
    control. It also checks the refused bearer qualifier.
  - The deck tests in `hand-play-courier`, `-shakar`, `-after-combat` and
    `-unblocked` now pin the new blockers by name, with positive controls.

### 14.17 Design: strikes that end combat (for 0.13.53)

Design, December 20, 2026, for owner review. Nothing here is built. It
designs the three questions the owner answered yes on December 19, 2026:
§14.12's torpor question and §14.13's Tool B question (one fix, item 1),
and §14.13's Psyche! question (item 2). Options B and C are new, and not
approved.

**Where the rulebook cuts against the readings. Read this first.**

- **A dodge doesn't stop "the action continues as if unblocked".** The
  rulebook says: "Combat ends is not affected by a dodge, since dodge only
  cancels effects that are directed at the dodging minion" (p. 33). A dodge
  "protects the dodging minion and their possessions from the effects of
  the opposing strike" (p. 33). Continuing the action is an effect on the
  action and on the striker, not on the dodging minion. Oubliette's
  "If the strike is dodged, no blood is burned" [LSJ 19980526]
  [RTR 20041202] fits p. 33, because Oubliette's clause is on the opposing
  minion. So does Catatonic Fear's, which cites the same rulings. None of
  the rulings on Torrent, Form of Mist, Shadow Body or Flow Within the
  Mountain names a dodge. So the "As above, and …" structure doesn't carry
  Oubliette's dodge ruling over: the two clauses are aimed at different
  things. Item 1 below follows p. 33 and recommends it (question 2).
- **A first strike can't send the actor to torpor before its combat-ends
  strike resolves.** A combat-ends strike "is always the first to resolve,
  even before a strike done with first strike", and "it ends combat before
  other strikes or other strike resolution effects are resolved" (p. 33).
  "A strike done with first strike will still not resolve before a combat
  ends effect (which always resolves first)" (p. 34). The engine agrees:
  `resolveStrikes` never splits a round in which either strike is "combat
  ends". So the example in §14.12's "Found at build" can't happen. The fix
  still matters, for the cases in §14.17.2 that can.

#### 14.17.1 The rulebook pages

Pages are the printed numbers.

| Page | What it says | Used for |
| --- | --- | --- |
| p. 27 | If the action is blocked, "the effects of the action do not take place". | What "as if unblocked" undoes |
| p. 28 | "Only ready minions can participate in combat." | Psyche!'s rematch |
| p. 30 | Strikes are chosen acting minion first, then resolved simultaneously, "except for a few special cases". "If one or both of the combatants are no longer ready … the round and the combat end immediately. This is true at any point during combat." | A strike that never resolves |
| p. 31 | "If a strike card is cancelled, the minion who played it must choose a strike." | A strike that never resolves |
| p. 32 | Immune to damage: unprevented damage from that source "is inflicted unsuccessfully". | Option B |
| p. 33 | End of Round "also occurs even if combat ends prematurely". Dodge, and Combat Ends, as quoted above. | Items 1 and 2 |
| p. 34 | First Strike, as quoted above. A vampire in torpor "can perform no action except the 'leave torpor' action" and "is not ready". | Item 1 |

The rulebook says nothing about an acting vampire sent to torpor while its
action is under way. The nearest ruling is Yawp Court's: "If the acting
minion is not ready after the combat, then the action ends and no
referendum is conducted" [LSJ 20060902]. §14.16 cited p. 31 for "inflicted
unsuccessfully". The sentence is on p. 32.

#### 14.17.2 Item 1: "as if unblocked" waits for its strike

**The cards.** Two built cards: Torrent superior and Form of Mist superior.
Two hand cards through Tool B (§14.12): Shadow Body superior and Flow Within
the Mountain superior.

**Today.** Each queues the `continueAction` rider when its strike is
CHOSEN: `compile.ts`'s `afterCombatEnds` branch for the built cards, and
`ops.addAfterCombatRider` in `submitStrike` (`handplay.ts`) for Tool B. The
rider then runs whatever ended the combat.

**When the strike doesn't resolve.** With the first-strike case ruled out,
these are the cases left:

- **A combatant isn't ready when strikes would resolve** (p. 30).
  `settleCombat` then sets `endedPrematurely` and jumps to End of Round, so
  `resolveStrikes` never runs.
- **The combat ends by another effect after the strike is chosen and
  before it resolves.** For example, a hand window's "combat ends" or a
  card that calls `endCombatFromOutside`.
- **The strike card is cancelled** (p. 31). No built card cancels a strike
  card today, so this is a guard, not a case.

**The change.**

1. **The rider moves onto the strike.** `continueAction` joins
   `Strike.ridersOnResolve`, the field §14.13 added for Oubliette. No new
   field or rider kind.
   - `compile.ts`, the `strikeCombatEnds` case: when the same mode has an
     `afterCombatEnds` effect with `continueAction`, the rider is passed to
     `chooseCardStrike` as `ridersOnResolve`. The `afterCombatEnds` case
     stops queuing `continueAction`. Every built `continueAction` sits
     beside a `strikeCombatEnds` (Torrent, Form of Mist). A mode with
     `continueAction` and no combat-ends strike throws at compile, so the
     field can't lose its reader.
   - `handplay.ts`, `submitStrike`: the Tool B rider goes into
     `params.ridersOnResolve`, beside `burnWindow`, instead of
     `ops.addAfterCombatRider`. `unblockedHolds` is still asked at Done.
2. **`queueStrikeRiders` asks the dodge per rider.** Today a dodge drops
   every rider. Under p. 33, a dodge drops only a rider whose effect is on
   the dodging minion: `burnWindow` today. `continueAction` is queued even
   when the strike is dodged. A small set in `engine.ts`,
   `ON_OPPOSING_MINION`, names the kinds a dodge cancels. If the owner keeps
   the dodge reading instead (question 2), `continueAction` joins that set,
   and the reading goes in CLAUDE.md's "Known deviations", because p. 33
   speaks.
3. **The actor must be ready to go on** (question 3).
   `applyAfterCombatRiders`'s `continueAction` case adds `isReady(m)` beside
   its `af.step === "blocked"` and blood checks. A vampire in torpor "can
   perform no action" (p. 34), and Yawp Court's ruling ends the action in
   the same spot [LSJ 20060902]. This covers a vampire sent to torpor in End
   of Round, after its strike has resolved. If the check fails, no blood is
   burned (Form of Mist's 1 blood), and the action fails as blocked.

**What stays.** The rider's other guards: the action must still be blocked
when combat ends, so never after a rush [RTR 19970630]. A rematch or Fast
Reaction drops it [LSJ 19980109] [RTR 20020501]. The return to state A
keeps `declinedBlocks` [ANK 20190116]. Unlock effects are kept: a strike's
`unlockSelf` is emitted as the combat-ends strike resolves, before any
rider.

**What changes in normal games.** Torrent and Form of Mist don't continue
the action when the combat ends before their strike resolves, or when the
actor isn't ready as combat ends. A dodge changes nothing for them under
the recommended reading. Shadow Body and Flow Within the Mountain change
the same way, by hand. No other card's behaviour changes.

**What the AI and UI see.** No option is added or removed. The hand tool
`hand:asifunblocked` is offered as before. The rider sits on the strike
until it resolves, which every seat can already see (strikes are announced,
p. 30). No new event type, so `wire.ts` is unchanged. No new combat cycle
step, so CLAUDE.md's "listed in `settleCombat`, `combatDecision` AND
`applyCombatPass`" rule isn't triggered.

**Found while designing: the four siblings.** Four more built cards queue
an after-combat rider beside a "Strike: combat ends", at the choice:

| Card | Rider | Its rulings on a dodge |
| --- | --- | --- |
| Catatonic Fear superior | `damage` on the opposing minion | "If the strike is dodged, no damage is done" [LSJ 19980526] [RTR 20041202] [LSJ 20070124] |
| Kiss of Cathari superior | `stun` on the opposing minion | "If the strike is dodged, the opposing minion is not stunned" [LSJ 20070124] |
| Mercy for the Weak | `gainBlood` for the opposing vampire | None. p. 33 cancels it, because it's an effect on the dodging minion |
| Pass Through Shadow superior | `attachSelf` on the striker | None. p. 33 doesn't cancel it |

Catatonic Fear and Kiss of Cathari ignore their own dodge rulings today:
`applyAfterCombatRiders` reads no dodge, and no test covers one. That's a
defect in normal games. The same move fixes all four: each rider rides
`ridersOnResolve`, and the first three join `ON_OPPOSING_MINION`. It's not
approved, so it's question 4.

**Tests.** A new file, `tests/cards/combat-ends-resolution.test.ts`, by
`runTrace`, with a block, a blocked hunt and real strike options:

- **Torrent resolves:** the blocked hunt continues and gains its blood
  (positive control).
- **NEGATIVE, Torrent never resolves:** the combat is ended by another
  effect after Torrent is chosen. The hunt fails as blocked, and
  `afterCombatEnds` holds no `continueAction`.
- **NEGATIVE, before resolution:** right after Torrent is chosen,
  `afterCombatEnds` holds no `continueAction`, and the strike's
  `ridersOnResolve` holds exactly one.
- **Torrent dodged:** the hunt continues (p. 33). If question 2 goes the
  other way, this test flips, and its name says which reading it pins.
- **Torrent against a first strike:** the hunt continues, and the
  opponent's strike deals nothing (p. 33, p. 34).
- **Both strikes "combat ends":** both resolve, and the hunt continues.
- **NEGATIVE, actor in torpor:** the actor is sent to torpor in End of
  Round. The hunt fails as blocked. A ready actor in the same fixture
  continues (positive control).
- **Form of Mist:** the same four cases. The 1 blood is burned only when the
  action goes on, never when it doesn't, and the +1 stealth is applied only
  then.
- **Fast Reaction after Torrent:** nothing continues (regression).
- **Oubliette dodged, beside Torrent dodged:** no burn window, and the
  action continues. This pins that the dodge set is per rider.
- In `hand-play-unblocked.test.ts`: Shadow Body's rider is on the strike at
  Done and not in `afterCombatEnds`, and the four cases above, by hand.
- If question 4 is approved: Catatonic Fear dodged deals no damage, Kiss of
  Cathari dodged stuns nobody, Mercy for the Weak dodged gives no blood, and
  Pass Through Shadow dodged still attaches. Each has an undodged positive
  control.

#### 14.17.3 Item 2: Psyche! after a strike that ends combat

**The card.** Psyche! superior: "Only usable if both combatants are still
ready and combat is about to end. Queue a combat with the opposing minion.
(Not usable if there is already a combat queued. This can interrupt the
resolution of an effect that ends a combat.)"

**Today.** Its window is End of Round, which still runs after a premature
end (p. 33). The gate in `compile.ts`'s `combat.endOfRound` case refuses
`onlyIfCombatWouldEnd` when `cf.willContinue || cf.endedPrematurely`. A
resolved "Strike: combat ends" sets `endedPrematurely`, so Psyche! is
refused there. So is any other effect that ends combat
(`endCombatFromOutside`). The code comment reads `endedPrematurely` as
"a combatant left the ready region". It's set for both reasons.

**The change.**

1. **A new usable term, `interruptsCombatEnding`,** on Psyche!'s superior
   mode, for its sentence "This can interrupt the resolution of an effect
   that ends a combat". The gate becomes: refuse when `cf.willContinue`, or
   when `cf.endedPrematurely` and the mode doesn't carry the term.
2. **Readiness stays where it is.** `onlyIfBothCombatantsReady` already
   refuses a combat that ended because a combatant isn't ready. So the term
   lifts only the "an effect ended it" half, and needs no new field on the
   combat frame.
3. **The queue checks stay.** `cf.rematch` refuses a second Psyche! and
   Telepathic Tracking after it [ANK 20191219]. `af.queuedCombats` refuses
   it when a combat is already queued [RTR 20020501].

**Dropping the riders.** Psyche! is played in End of Round, after the
combat-ends strike has resolved, so its riders are already in
`cf.afterCombatEnds`. With item 1, that includes `continueAction`. The
rematch branch of `settleCombat` already filters that list as the combat
pops: "Effects that end combat and then do something else after combat
(include continuing the action as if unblocked) will be lost, except for
unlock effects" [LSJ 19980109] [RTR 20020501]. So Oubliette's
`burnWindow`, `continueAction` and the siblings' riders are dropped with no
new code. An unlock is kept, because `unlockSelf` was emitted at resolution.
Psyche! may be played before or after "at the end of combat" effects
[LSJ 20021113], which End of Round's window already allows.

**Found while designing: two lists for one question.** The rematch filter
keeps only `outcome`. Fast Reaction's `lost` set drops six kinds and keeps
the rest: `outcome`, `burnCard` and `returnStoredBlood`. They've drifted.
Under Psyche! today, Trap's "Burn this card at the end of combat" and
Morbidity's "After combat ends, move all the blood from this card to the
opposing vampire and burn this card" are dropped. Neither is the effect that
ended the combat, so neither is lost by the ruling. Each card then stays in
play after its combat. **Recommended fix** (question 6): one exported set,
`LOST_TO_NEW_COMBAT`, read by both the rematch filter and Fast Reaction.
A test asserts that every `AfterCombatRider` kind is either in the set or
named as kept, so a new kind must be sorted.

**What changes in normal games.** Psyche! superior is offered in End of
Round after any effect that ends a combat, while both combatants are ready
and nothing is queued. Played after Torrent or Form of Mist, the blocked
action doesn't continue, and the two fight again. With question 6, Trap and
Morbidity finish their first combat before the rematch.

**What the AI and UI see.** One more legal option, in a window that
already opens. The bots choose from legal options, so a blocker holding
Psyche! can now answer Form of Mist. No new event, no new frame, and no
new combat cycle step.

**Left out: Telepathic Tracking and Hunting the Quarry.** Their rulings say
"can be played if the round ends prematurely" [RTR 20030519], and the after
combat rulings of Torrent, Form of Mist and the rest name "Psyche!,
Telepathic Tracking". So the same gate is too strict for them too. But
their superior starts a new round, and `settleCombat` doesn't continue a
combat that `endedPrematurely`, and a new round doesn't drop the riders.
That's a separate design (question 7).

**Tests.** In `tests/cards/keepers-combat.test.ts`:

- **Psyche! after Torrent:** offered to the blocker in End of Round. Played,
  a new combat starts between the same two, the blocked action doesn't
  continue, and after the rematch it fails as blocked.
- **Psyche! after Form of Mist:** the same, and Form of Mist's blood isn't
  burned.
- **Psyche! after a combat-ends strike that unlocks its striker:** the
  striker stays unlocked.
- **Psyche! after a hand window's "combat ends":** offered.
- **NEGATIVE:** not offered when a combat is already queued, after a second
  Psyche!, when a combatant isn't ready (the combat ended because one went
  to torpor), or when a press has continued the combat. Each is pinned by
  its refusal reason.
- **NEGATIVE:** Telepathic Tracking and Hunting the Quarry are still
  refused after a combat-ends strike, by "only if combat would end", until
  question 7 is answered.
- **Trap and Morbidity under a rematch** (question 6): Trap is burned and
  Morbidity's blood goes back as the first combat ends.

In `tests/cards/hand-play-after-combat.test.ts`, the rematch test plays a
real Psyche! after Oubliette, instead of setting `rematch` by hand. No burn
window opens, and the rematch starts.

#### 14.17.4 Option B: Carolina Vález (approved)

**The card.** Carolina Vález (G5): "Carolina is immune to damage from
allies and retainers." Rulings: "Immune means damage is not inflicted,
even if non-preventable or outside combat" [LSJ 20010627] [LSJ 20010629]
[LSJ 20090304-1], and she's immune to the unlock damage of allies like
Abyssal Hunter and Wendell Delburton [ANK 20210228]. Step 6 refused her
(§14.16), which made Sabbat Preconstructed / Parliament of Shadows
undealable.

**The design.**

- **A static on the vampire:** `immuneToDamageFrom: ("ally" | "retainer")[]`,
  on her crypt entry. The reader takes the exact sentence "<name> is immune
  to damage from allies and retainers." into `HandVampireDef`, and the
  immunity refusal stays for every other shape.
- **The source kind on the damage.** An ally's damage names the ally as its
  `source`, so its kind is read from the minion. A retainer's combat damage
  is pushed with `source: null` (`retainerDamage` in `resolveStrikes`), so
  `PendingDamage` gains `fromRetainer`, set at that push.
- **Checked at the chokepoints:** `pushPendingDamage` for combat, so no
  prevention window opens and no "successfully inflicts" trigger fires
  (p. 32), and `applyDamageOutsideCombat` and the after-combat `damage`
  rider outside it. It's the shape of Charnas's `immuneToEmployerDamage`
  check in `burnRetainerLife`.
- **Check at build** how an ally's unlock damage reaches her, and that it
  names the ally as its source.

**Size:** one static, one damage field, three checks, one reader
sentence. About one version. Mictlantecuhtli's "immune to damage from
weapons" could use the same static later, with a weapon flag on the
damage. **Result:** Parliament of Shadows is dealable again if Carolina is
its only blocker (§14.16).

#### 14.17.5 Option C: skip the Determine Range step (approved)

**The card.** Cailean (G2): "Each round of combat, before range is
determined, Cailean can set the range for that round. If he does so, skip
the Determine Range step for that round." Ruling: "When setting the range
for the round, no other effect can be used to reset the range, but other
pre-range effects can be played afterwards" [RTR 19970630] [ANK 20180720].

**Found while designing: three built cards have the same fault.** Every
"set the range" calls `setCombatRange`, which only writes `cf.range`. The
Determine Range step still runs, so the other combatant can maneuver the
range back.

- **High Ground:** "If this minion has flight [FLIGHT] and the opposing
  minion does not, play before range is determined to set the range for
  the round to long." Its own ruling says: "When setting the range for the
  round, no other effect can be used to reset the range. Skip the determine
  range step this round, but other pre-range effects can be played
  afterwards" [RTR 19970630] [ANK 20180720]. So [RTR 19970630] applies to
  it by name. `docs/one-each-round-design.md` §3 says `setCombatRange`
  already skips the step. It doesn't.
- **Sniper Rifle** and **Omael Kuman** carry the same ruling, and call the
  same op.
- **Target Head** does skip the step (`AIM_SET_RANGE`), but by moving from
  Before Range straight to Before Strikes, so no pre-range effect can be
  played after it. That's against [ANK 20180720].
- The hand `range` tool calls `setCombatRange` too.

**The design.** One fix, in one place, for all of them:

- `setCombatRange` sets the range and marks the round:
  `cf.rangeSetThisRound = true`. The new-round reset in `settleCombat`
  clears it.
- When Before Range is quiet, `settleCombat` goes to Before Strikes instead
  of Determine Range if the mark is set. So pre-range effects can still be
  played after the range is set [ANK 20180720], and no maneuver can reset
  it.
- While the mark is set, every set-the-range option is refused: High
  Ground's flight mode, Sniper Rifle, Omael Kuman, Target Head's choice and
  the hand `range` tool. The first one has priority [PIB 20120214].
- Target Head's choice sets the mark instead of moving the step.
- The reader lifts "skip the Determine Range step" for Cailean's exact
  sentence only, carried out by the `range` tool. **Check at build** that
  his own window offers that tool in Before Range.

No new combat step: Determine Range is skipped, not added, so the
three-places rule isn't triggered. **What changes in normal games:** after
High Ground, Sniper Rifle, Omael Kuman or Target Head sets the range, the
opponent can't maneuver it back. The AI sees no range-step options in that
round. Immortal Grapple's "skip the determine range step" also jumps past
Before Range (`skipRangeNextRound`). Whether it should use the same mark is
for its own rulings, at build.

**Size:** one combat field, one transition, five gates, one reader
sentence. About one version. **Result:** Black Hand / Nosferatu antitribu
is dealable again if Cailean is its only blocker (§14.16).

#### 14.17.6 Build order

1. **0.13.53:** item 1, with questions 2 and 3 as answered, and question 4
   if approved.
2. **0.13.54:** item 2, with question 6 if approved.
3. **Then, if approved:** Option C (it fixes three built cards), then
   Option B. One version each.

#### 14.17.7 Owner questions

1. **Item 1.** Should "the action continues as if unblocked" be queued only
   as its "combat ends" strike resolves, for Torrent, Form of Mist and Tool
   B (§14.17.2)? Recommended: yes.
2. **The dodge.** p. 33 says a dodge cancels only effects on the dodging
   minion, so a dodged Torrent still lets the action continue. Follow p. 33,
   or keep the December 19 reading (a dodge stops it) as a recorded
   deviation? Recommended: follow p. 33.
3. **The actor in torpor.** Should the action go on only if the actor is
   ready when combat ends? The rulebook is silent. p. 34 and Yawp Court
   [LSJ 20060902] point that way. Recommended: yes.
4. **The four siblings.** Should Catatonic Fear, Kiss of Cathari, Mercy for
   the Weak and Pass Through Shadow queue their riders as their strike
   resolves, with a dodge cancelling the first three? The first two fix a
   defect against their own rulings. Recommended: yes.
5. **Item 2.** Should Psyche! superior be playable after any effect that
   ends a combat, through the `interruptsCombatEnding` term
   (§14.17.3)? Recommended: yes.
6. **One list for a new combat.** Should the rematch filter and Fast
   Reaction share one `LOST_TO_NEW_COMBAT` set, so Trap and Morbidity finish
   their first combat under Psyche!? Recommended: yes.
7. **Telepathic Tracking and Hunting the Quarry.** Should a later section
   design them after a combat-ends strike [RTR 20030519]? Recommended: yes,
   separately.
8. **Option B** (Carolina Vález): approve or decline?
9. **Option C** (skip the Determine Range step, fixing High Ground, Sniper
   Rifle, Omael Kuman and Target Head too): approve or decline?
   Recommended: approve, because the three built cards are wrong by their
   own rulings either way.

**Answered: all nine as recommended** (owner, December 20, 2026). Options
B and C are both approved. The build follows §14.17.6: item 1 with
questions 2 to 4 (0.13.53), item 2 with question 6 (0.13.54), then Option
C, then Option B, one version each. Question 7 waits for its own section.

#### 14.17.8 Built: the combat-ends fix (0.13.53)

This version builds step 1 of §14.17.6: item 1, with questions 2, 3 and 4
answered as recommended.

**What changed.**

- **The riders ride the strike.** In `compile.ts`, the `strikeCombatEnds`
  case now reads the mode's `afterCombatEnds` effect and passes its riders
  to `chooseCardStrike` as `ridersOnResolve`. A new helper,
  `afterCombatRidersOf`, builds them. The `afterCombatEnds` case no longer
  queues anything. This covers all six built cards: Torrent and Form of
  Mist (`continueAction`), and the four siblings of question 4: Catatonic
  Fear (`damage`), Kiss of Cathari (`stun`), Mercy for the Weak
  (`gainBlood`) and Pass Through Shadow (`attachSelf`).
- **The compile check.** `compileSpec` now calls
  `assertAfterCombatBesideCombatEnds`. A mode with an `afterCombatEnds`
  effect and no `strikeCombatEnds` throws when it compiles. The check
  covers every rider of that effect, not only `continueAction`, because
  every one of them is now read only off the strike.
- **Tool B.** In `handplay.ts`, `submitStrike` puts the `continueAction`
  rider in `params.ridersOnResolve`, beside `burnWindow`, instead of calling
  `ops.addAfterCombatRider`. `unblockedHolds` is still asked at Done.
- **The dodge, per rider (question 2).** `engine.ts` has a new set,
  `ON_OPPOSING_MINION`: `burnWindow`, `damage`, `stun` and `gainBlood`.
  `queueStrikeRiders` drops a rider in that set when the strike is dodged,
  and queues every other rider. A dodged Torrent, Form of Mist or Tool B
  strike still lets the action continue, and a dodged Pass Through Shadow
  still attaches (p. 33). An undodgeable strike is never dodged, as before.
- **The actor must be ready (question 3).** `applyAfterCombatRiders`'s
  `continueAction` case adds `isReady(m)` beside its blocked and blood
  checks. If the actor isn't ready, no blood is burned, no stealth is
  added, and the action stays blocked, so it fails.
- **What stays.** The blocked check, the rematch filter, Fast Reaction's
  `lost` set, the return to state A and `unlockSelf` are unchanged. The
  comments on `Strike.ridersOnResolve` (`state.ts`) and
  `CardStrikeParams.ridersOnResolve` (`handlers.ts`) now describe the
  per-rider dodge.

**New tests.** `tests/cards/combat-ends-resolution.test.ts` covers every
case in §14.17.2's list, on a blocked hunt:

- Torrent: resolves, before resolution, never resolves (Bob ends the combat
  by hand), dodged, against Quick Jab's first strike, both strikes combat
  ends (Bob's Catatonic Fear superior, whose own damage shows that its
  strike resolved too), and the actor in torpor.
- Form of Mist: resolves, never resolves, dodged and the actor in torpor,
  each checking the 1 blood and the +1 stealth.
- Fast Reaction after Torrent, played and passed.
- The per-rider dodge: one hand strike that carries both `burnWindow` and
  `continueAction` ("Hand Both", read by the hand reader from Oubliette's
  text plus a second sentence), dodged and undodged. Oubliette dodged and
  Torrent dodged, side by side.
- Question 4: each sibling dodged and undodged, and Pass Through Shadow's
  basic as a negative control.
- The compile check: every built card with an `afterCombatEnds` effect
  compiles, and Torrent with its `strikeCombatEnds` removed throws.

`tests/cards/hand-play-unblocked.test.ts` gains a block of four Shadow Body
cases: never resolves, resolves, dodged and the actor in torpor. Each case
first checks that the rider is on the strike at Done and that the combat
holds no rider.

**Changed tests.** Each one pinned the old timing, a rider queued as the
strike is chosen:

- `after-combat-payoffs.test.ts`, "Mercy for the Weak … gives M 1 blood
  after the combat": it checked `afterCombatEnds` for `gainBlood` before
  the strike resolved. It now checks the strike's `ridersOnResolve`, and
  that the combat holds no `gainBlood` yet.
- `after-combat-payoffs.test.ts`, Torrent's "superior ends the combat and
  queues the continue-action rider": renamed "superior puts the
  continue-action rider on its combat-ends strike", with the same change.
- `hand-play-unblocked.test.ts`, "is offered to the blocked actor of a hunt
  …": it checked `afterCombatEnds` at Done. It now checks the strike's
  `ridersOnResolve` at Done, and that `afterCombatEnds` is empty.
- `hand-play-unblocked.test.ts`, "NEGATIVE control: without the tool …" and
  "NEGATIVE: a strike changed away from combat ends …": both checked that
  `afterCombatEnds` held no `continueAction` at Done. That's now true of
  every strike, so the check was empty for the wrong reason. Both now check
  that the chosen combat-ends strike carries no `ridersOnResolve`.

No test pinned "a dodge drops every rider" for a rider other than
Oubliette's `burnWindow`, which a dodge still drops, so no dodge test
changed.

**Found while building.**

- **No pooled card sends the actor to torpor in End of Round** after a
  combat-ends strike, so the torpor cases call the engine's own
  `sendToTorpor` op at a real End of Round decision. Bob's Taste of Vitae
  keeps that step open. The guard is still needed, because a later card or
  hand tool may reach it.
- **Defect, fixed in 0.13.57 (§14.17.12): a blocker's Torrent or Form of
  Mist continues the acting minion's action.** The built `continueAction` rider never asks
  whether its minion is the action's actor. If the blocking vampire plays
  Torrent superior or Form of Mist superior, the action continues as if
  unblocked, and Form of Mist charges the blocker 1 blood. Both cards say
  "if this vampire was blocked", and the blocker wasn't. This was checked
  with a scratch script, and it predates this version. Tool B doesn't have
  the defect, because `unblockedHolds` requires the actor. The fix is one
  more guard in the `continueAction` case (`af.acting === r.minion`). It
  changes normal games, so it waits for the owner.
- The hand reader admits "the opposing minion burns 1 blood or life after
  combat ends" and "the action continues as if unblocked" on one line only
  as two sentences. Joined by "and", it refuses the line. No dealt card
  prints both, so this is a note, not a gap.

#### 14.17.9 Built: Psyche! after an effect that ends combat (0.13.54)

This version builds step 2 of §14.17.6: item 2, with question 6 answered
as recommended.

**What changed.**

- **A new usable term, `interruptsCombatEnding`** (`spec.ts`), on Psyche!
  superior's mode in `cards.ts`, for "This can interrupt the resolution of
  an effect that ends a combat." Its one reader is the `combat.endOfRound`
  gate in `compile.ts`. That gate refuses `onlyIfCombatWouldEnd` when
  `cf.willContinue` is set, or when `cf.endedPrematurely` is set and the
  mode doesn't carry the term. The `onlyIfBothCombatantsReady`,
  `cf.rematch` [ANK 20191219] and `af.queuedCombats` [RTR 20020501] checks
  are unchanged, so a combat that ended because a combatant isn't ready is
  still refused, by readiness.
- **One list for a new combat (question 6).** `engine.ts` has a new record,
  `NEW_COMBAT_FATE`, keyed by every `AfterCombatRider` kind, so a new kind
  fails typecheck until it's sorted. Two exported sets come from it:
  `LOST_TO_NEW_COMBAT` and `KEPT_BY_NEW_COMBAT`. The rematch filter in
  `settleCombat` and Fast Reaction's filter in `reactAfterBlockCombat` both
  read `LOST_TO_NEW_COMBAT`.

| Kind | Card | A new combat |
| --- | --- | --- |
| `damage` | Catatonic Fear superior | Lost |
| `attachSelf` | Pass Through Shadow superior | Lost |
| `continueAction` | Torrent, Form of Mist, Tool B | Lost |
| `gainBlood` | Mercy for the Weak | Lost |
| `stun` | Kiss of Cathari superior | Lost |
| `burnWindow` | Oubliette by hand | Lost |
| `burnCard` | Trap | Kept |
| `returnStoredBlood` | Morbidity | Kept |
| `outcome` | A rush action's payoff (Abuse of Power, Pillars Fall, Hunting the Beast) | Kept |

Each lost kind is the "do something else after combat" of a "Strike:
combat ends" card, so the ruling drops it [LSJ 19980109] [RTR 20020501].
Each kept kind comes from a card that didn't end the combat. Fast
Reaction's six lost kinds were already these six, so its behaviour doesn't
change. Under Psyche!, Trap is now burned and Morbidity's blood goes back
as the first combat ends; before, the rematch filter dropped both riders,
and each card stayed in play.

**What changes in normal games.** Psyche! superior is offered in End of
Round after a resolved "Strike: combat ends" or any other effect that
ends combat, while both combatants are ready and no combat is queued.
Played after Torrent or Form of Mist, the blocked action doesn't continue,
Form of Mist's 1 blood isn't burned, and the action fails as blocked after
the rematch. An unlock done as the strike resolved still stands. Trap and
Morbidity finish their first combat before the rematch.

**New tests.** In `tests/cards/keepers-combat.test.ts`, by `runTrace` on a
blocked bleed with real strikes:

- Psyche! after Torrent and after Form of Mist, each played and passed in
  the same fixture. Played, the two fight again, nothing continues, no
  blood is burned and no stealth is added, and the bleed fails. Passed, the
  bleed continues and succeeds.
- Psyche! after Majesty superior, which unlocks its striker: the striker
  stays unlocked through the rematch.
- Psyche! after Oubliette's hand window ends the combat before any strike
  resolves: offered, and the rematch starts.
- Negatives, each pinned by its refusal reason with a positive control:
  a combat already queued ("a combat is already queued"), a second Psyche!
  ("another combat is already queued"), a combatant sent to torpor ("both
  combatants must be ready", and never "only if combat would end"), and a
  press that continued the combat ("only if combat would end").
- Telepathic Tracking and Hunting the Quarry are still refused after
  Torrent, by "only if combat would end" (question 7), and offered at a
  plain end. Psyche! is offered in the same decision both times.
- Trap and Morbidity under a rematch, and without one: each finishes as the
  first combat ends.
- The completeness test: a typed record of every rider kind, with the card
  behind it, must match `LOST_TO_NEW_COMBAT` and `KEPT_BY_NEW_COMBAT`
  exactly, and no kind is in both or neither.

The negative tests read a refusal's reason from the card's own gate
through a recording wrapper on the handler. `DecisionPoint.unplayable`
can't show it, because Psyche!'s basic press refuses with "window" first,
and the sink keeps the first reason of equal rank.

**Changed tests.** `hand-play-after-combat.test.ts`, "NEGATIVE: lost to a
rematch …", set `rematch` on the combat by hand, because Psyche! was
refused after a combat-ends strike. It now plays a real Psyche! superior
from Bob's W after Oubliette's strike resolves: no burn window opens, the
rematch starts and the bleed fails. A passed Psyche! in the same fixture
opens the window, as a positive control. No other test pinned the old
behaviour.

**Found while building.**

- No disagreement between Fast Reaction's list and the ruling beyond what
  §14.17.3 names. Only the rematch filter had drifted.
- The rematch filter's comment said every rider but `outcome` came from a
  "Strike: combat ends" card. That wasn't true of `burnCard` or
  `returnStoredBlood`, which is how the filter drifted. The comment now
  names the shared set.
- `docs/card-primitives.md` §3 lists a sample of usable terms, not all of
  them, and doesn't list `onlyIfCombatWouldEnd`. It's unchanged.
- The refusal ranking hides Psyche! superior's reason behind its basic
  mode's "window" refusal in End of Round. A player sees "not this window"
  for a Psyche! held there. This is a note on the reason shown, not on
  what's offered. (Fixed in 0.13.58, §14.17.13.)

#### 14.17.10 Built: Option C, skip the Determine Range step (0.13.55)

This version builds step 3 of §14.17.6: Option C (§14.17.5), approved with
question 9.

**What changed.**

- **One mark for the round.** `CombatFrame.rangeSetThisRound` (`state.ts`).
  `setCombatRange` sets the range and the mark, and now returns whether it
  did: a range already set stays, so the first effect has priority at
  resolution too [PIB 20120214]. The new-round reset in `settleCombat`
  clears the mark.
- **The skip.** When Before Range is quiet and the mark is set,
  `settleCombat` emits `RangeSet` and goes to Before Strikes with a fresh
  cycle, as the range step's own end does in `applyCombatPass`. Before
  Range itself still runs, so other pre-range effects can be played after
  the range is set [ANK 20180720], and no maneuver can reset it
  [RTR 19970630]. No step is added: `combatDecision` and `applyCombatPass`
  are unchanged, and the `range` step is only never reached in a marked
  round.
- **One helper, five gates.** `rangeAlreadySet(cf)` and its reason,
  `RANGE_ALREADY_SET` (`state.ts`), refuse every set-the-range option
  while the mark is set:
  - High Ground's flight mode (`setRangeLong`, the `combat.beforeRange`
    gate in `compile.ts`), refused as `barred`, so the reason shows.
  - Sniper Rifle's snipe. It now commits the strike only if it set the
    range [RTR 20020501].
  - Omael Kuman's `retainerSetRange` (it burned its blood before the
    resolve-time check; fixed in 0.13.58, §14.17.13).
  - Target Head's `AIM_SET_RANGE`: not raised when the new round is already
    marked, offers nothing while it's marked, and its answer calls
    `setCombatRange` instead of moving the step. The first one answered
    takes the other combatant's Target Head question off the stack.
  - The hand `range` tool (`combatToolOptions` in `handplay.ts`).
- **Both ranges.** Omael Kuman and the hand `range` tool used to offer only
  the range the combat wasn't at. Setting the range now skips the step, so
  close set at close is a real choice: it stops a maneuver to long. Both
  now offer close and long. Without this, Cailean couldn't set close,
  which would make him a partial card. High Ground and Sniper Rifle print
  "to long" only, and Target Head already offered both. **Owner
  confirmed (2026-12-21):** Omael Kuman ("burn 1 blood to set the range
  for the round") and Cailean ("can set the range for that round") may
  set the range the combat is already at; no ruling covers it directly.
- **Cailean (G2).** `handVampireDef` lifts his exact two sentences from the
  §14.16 audit: "Each round of combat, before range is determined, Cailean
  can set the range for that round. If he does so, skip the Determine
  Range step for that round." His window, opened with `ability:Cailean
  (G2):V1:hand` in Before Range, offers `hand:range:close` and
  `hand:range:long`, and the engine skips the step. Checked at build:
  lifting only the skip wasn't enough. With the skip's reason gone,
  `ALLY_REFUSED`'s "set the range" entry refused him next ("setting the
  range has no tool yet"), so both are lifted for this wording. Any other
  wording of either is still refused.
- **Immortal Grapple superior: changed.** Its "If another round of combat
  occurs, that round is at close range (skip the determine range step for
  that round)" carries the same "Set range" rulings: "Once the range is
  set, no other effect can be used to reset the range that round, but
  other pre-range effects can be played afterwards. Skip the Determine
  Range step for that round" [RTR 19970630] [ANK 20180720], and "that
  effect has priority" [PIB 20120214]. `skipRangeNextRound` used to open
  the next round at Before Strikes, which skipped Before Range too. It now
  sets the new round's mark, and the round opens at Before Range.
- **Defect found and fixed: High Ground's flight mode never set the
  range.** Its two modes are both basic with no `variant`, so `modeOf`
  resolved every play as the first one, the maneuver. In Before Range
  that flipped close to long, which looked right. The flight mode now
  carries `variant: "flight"`, so its option id is
  `play:High Ground:basic:<minion>:flight:<card>`. No other built card has
  two modes at the same level and variant (checked over `cardSpecs` and
  `cryptSpecs`).
- **Docs corrected.** `one-each-round-design.md` §3 (which said
  `setCombatRange` already skipped the step), `aim-design.md`,
  `retainer-prices-design.md` and `round-end-design.md` §2.

**What changes in normal games.** After High Ground's flight mode, Sniper
Rifle, Omael Kuman or Target Head sets the range, the opponent can't
maneuver it back, and no second set-the-range is offered that round. After
Immortal Grapple superior, the next round's Before Range window opens, and
a pre-range card can be played in it. Omael Kuman offers both ranges.
The bots see no range-step options in a marked round.

**Result: Black Hand / Nosferatu antitribu is dealable again.** Cailean
was its only blocker. `handPrecons` now lists no blocked card for it.

**New tests.** `tests/cards/range-set-skips-determine.test.ts`, by real
combats, with W holding a maneuver credit that the Determine Range step
offers when there is one:

- A positive control: with no range set, the credit is offered at the
  range step.
- For each of High Ground, Sniper Rifle, Omael Kuman, Target Head and the
  hand `range` tool: (a) no `combat.range` decision follows the set, the
  credit is never offered and stays unspent, and the step is Before
  Strikes; (b) Increased Strength is still offered and played in Before
  Range after it; (c) a second set-the-range option is absent, and present
  again on the same decision with only the mark cleared (High Ground's
  refusal is pinned by its reason, `barred` / `RANGE_ALREADY_SET`); (d) the
  next round opens unmarked and its range step offers the credit.
- Target Head also: declined, round 2 has its range step; two Target Head
  questions, the first answer removes the second; not asked when Immortal
  Grapple superior already marked the round.
- Immortal Grapple superior: round 2 opens at Before Range, marked;
  Increased Strength is offered, Omael Kuman isn't, and no range step
  follows.
- Cailean: dealt with his whole sentence as the ability; another wording
  of the skip is refused; his window offers both ranges in Before Range,
  sets close, and the step is skipped; not used, W may maneuver; no range
  tool once Omael Kuman set the range.

**Changed tests.**

- `round-end.test.ts`, "superior: the next round skips the determine-range
  step": it asserted the second round opened past Before Range, inside an
  `if (combat(state))` guard that would have skipped silently. It now
  asserts the combat is there, the round opens at Before Range with the
  mark set and close range, and no `combat.range` decision comes before
  the strike.
- `hand-play-vampire-audit.test.ts`: Cailean's row in the refused list is
  gone. A new case checks he is dealt, and that the skip in other words is
  refused by the skip's reason, and "set the range" in other words by
  `ALLY_REFUSED`'s.
- `hand-play-courier.test.ts` and `hand-play-shakar.test.ts`, the Black
  Hand / Nosferatu antitribu blocks: each pinned Cailean as the deck's
  only blocker. They now pin no blocker and `dealable`, and each negative
  control (Courier's look unread, Shakar's rush unread) expects only that
  card. The courier file's positive control (Cailean's text cut down) is
  replaced by a negative one: the skip in other words makes Cailean block
  it again.

**Found while building.**

- High Ground's mode defect, above. It predates this version; a test that
  only read `cf.range` couldn't see it.
- `ALLY_REFUSED`'s "set the range" entry was hidden behind the skip's
  reason in §14.16's record, so lifting the skip alone would have left
  Cailean refused.

#### 14.17.11 Built: Option B, Carolina Vález (0.13.56)

This version builds the last step of §14.17.6: Option B (§14.17.4).

**What changed.**

- **One static, one helper.** `PermanentStatics.immuneToDamageFrom:
  ("ally" | "retainer")[]` (`state.ts`, type `DamageSourceKind`). The one
  read is `immuneToDamage(state, victim, source, fromRetainer)`
  (`derived.ts`), beside `damageAggravatedAgainst`. An ally's damage names
  the ally as its `source`, so its kind is read off the minion. A
  retainer's has no minion source, so it carries `fromRetainer`. A null
  source that isn't a retainer's is environmental and still lands, and so
  does a source that has left play.
- **The source kind on the damage.** `PendingDamage.fromRetainer`, set in
  `retainerDamage` (`resolveStrikes`) on an entry that carries life, which
  is how the engine tells a retainer (`inflictRoundDamage` reads it the
  same way). `applyDamageOutsideCombat` gains `opts.fromRetainer`.
- **Three chokepoints ask it.**
  - `pushPendingDamage`, first, before any prevention, bonus or Target
    Vitals rider. It now returns false for an immune victim, and
    `resolveStrikes`'s `inflict` then skips the riders that ask for
    inflicted damage (Backstep's press, Weighted Walking Stick's
    counters). No packet is pushed, so no prevention window opens (p. 32).
  - `applyDamageOutsideCombat`, before `DamageInflicted`.
  - The after-combat `damage` rider, in `applyAfterCombatRiders`.
  Each emits `DamageImmune` (public, a log line: "Carolina Vález (G5) is
  immune to 2 damage from Outcast Mage.").
- **Charnas the Imp's unlock damage** was `applyEnvironmentalDamage`. It's
  retainer damage (`first-blood-tremere-design.md` §1 item 6), so it now
  goes through `applyDamageOutsideCombat` with `fromRetainer`. Nothing
  else about it changes: no built card prevents damage outside combat.
- **Carolina Vález (G5).** `handVampireDef` lifts the exact sentence
  "Carolina is immune to damage from allies and retainers." by her printed
  short name, into `HandVampireDef.immuneToDamageFrom`, and takes it out
  of the ability: the engine carries all of it, so nothing is left to
  apply by hand. `handVampireHandler` puts the static on her crypt entry.
  Any other immunity ("from allies" alone, "from weapons", "She is
  immune …", a qualified one) is still refused by `PERMANENT_REFUSED`'s
  "immune to". No other catalogue card's verdict changed.

**Every path that damages a minion, checked at build.**

| Path | Source | Covered by |
| --- | --- | --- |
| A strike (`inflict`), and Dragon's Breath's second packet | The striker | `pushPendingDamage` (an ally striker) |
| A retainer's round damage (`retainerDamage`) | null, `fromRetainer` | `pushPendingDamage` |
| Alejandro Aguirre's lock (`damageCombatantsFromOutside`) | The minion locking | `pushPendingDamage` |
| A bearer's self-damage (Grenade, Zip Gun, Burst of Sunlight) | null (environmental) | Lands, as environmental |
| Carrion Crows, Weather Control (`inflictRoundDamage`) | null (environmental) | Lands |
| The hand damage tool, Pulled Fangs | The acting minion, or null | `applyDamageOutsideCombat` |
| Charnas's unlock damage | null, `fromRetainer` | `applyDamageOutsideCombat` |
| Catatonic Fear's after-combat damage | The striker | The after-combat rider |
| Yawp Court's outcome damage | null (environmental) | Lands |
| `applyEnvironmentalDamage`: Horseshoes, Cryptic Mission, Rant!, Daring the Dawn, Gnaeus Aemilius, the Gehenna events, the coin flip, the costly-weapon burn, Eye of Hazimel, FBI Special Affairs Division, Talbot's Chainsaw, the referendum damage | null: an action card's, an event's, a location's, a weapon's or a vampire's | Lands |
| The Spawning Pool's punish, in combat | null (a location's) | Lands; it bypasses `pushPendingDamage` but is no ally's or retainer's |

No pooled ally deals damage outside combat. Abyssal Hunter and Wendell
Delburton, the allies [ANK 20210228] names, are neither built nor dealt
(each is refused for another sentence). Marijava Thuggee, dealt by hand,
inflicts it with her action through the hand damage tool, with herself as
the source, and the test uses her.

**Result: Sabbat Preconstructed / Parliament of Shadows is dealable
again.** Carolina was its only blocker. Hand play rises from 1,421 cards
to 1,422.

**New tests.** `tests/cards/hand-play-carolina-valez.test.ts`. Each engine
case runs on Carolina and on the same vampire with no static (the
control). Her minion has basic Fortitude and a Skin of Rock, so a
prevention window has something in it.

- The reader: her sentence lifts, with no ability left and the static on
  her crypt entry. Five near-misses are refused by the immunity's reason,
  and Mictlantecuhtli still is.
- The deck: dealable, and blocked by Carolina again when the immunity is
  in other words.
- An ally's strike (Outcast Mage, 2R): `DamageImmune`, no
  `DamageInflicted`, no pending item, Skin of Rock never offered, no blood
  lost. The control is inflicted, and Skin of Rock is offered.
- Backstep: the ally gets no press from its hit on her; the control's
  does.
- An aggravated strike (Succubus): not inflicted, no torpor; the control
  lands aggravated.
- Unpreventable ally damage through `damageCombatantsFromOutside`: not on
  her, and inflicted on the other combatant.
- A retainer (Zombie on W): its damage is immune and never pending, while
  W's own strike lands and Skin of Rock is offered; the control's pending
  item carries `fromRetainer`.
- The after-combat rider from the ally: her blood is untouched; the
  control mends 1.
- Marijava Thuggee's damage action by hand: not inflicted on her, and
  inflicted on Bob's other vampire.
- Charnas on her: not inflicted in Bob's unlock phase; on M, it is.
- Negative: environmental damage still lands on her.

**Changed tests.**

- `hand-play-vampire-audit.test.ts`: Carolina's row in the refused list is
  gone. A new case checks she is dealt, and that "immune to damage from
  allies" alone is refused by the immunity's reason.
- `hand-play-after-combat.test.ts` and `hand-play-unblocked.test.ts`, the
  Parliament of Shadows blocks: each pinned Carolina as the deck's only
  blocker. They now pin no blocker and `dealable`. The after-combat file's
  positive control (her immunity unprinted) is replaced by a negative one
  (the immunity in other words blocks it again), and its Oubliette control
  expects only Oubliette.

**Found while building.**

- **A reading, for the owner.** p. 32 says "any unprevented damage from
  that source … is inflicted unsuccessfully", which could let a prevention
  window open first. This is built as §14.17.4 says, with the rulings:
  "damage is not inflicted, even if non-preventable" [LSJ 20010627]. So no
  prevention window opens. It only matters for a prevention card with a
  rider.
- **A second reading.** Weighted Walking Stick burns "for each damage
  inflicted by this strike (even if prevented)". On her, from an ally that
  carries the stick, nothing is inflicted, so no counter burns. That's the
  same ruling.
- Horseshoes ("Inflict 1 unpreventable damage on a ready minion") is
  modelled as environmental. Whether an ally playing it makes the damage
  the ally's isn't settled here: no pooled or dealt ally has Potence, so
  no ally can play it yet.

#### 14.17.12 Built: a blocker's Torrent or Form of Mist (0.13.57)

This version fixes the defect §14.17.8 records (owner approved). Both
cards say "if this vampire was blocked", and the blocker wasn't.

**What changed.**

- **One question, `blockedActionOf(state, cf, minion)`** (`state.ts`): the
  action whose block made `cf`, when `minion` is its actor and it's still
  blocked by `cf`'s opponent; otherwise null. Tool B's `unblockedHolds`
  (`handplay.ts`) now asks it instead of its own copy of the same guards.
- **Not queued.** `afterCombatRidersOf` (`compile.ts`) puts the
  `continueAction` rider on the strike only when `blockedActionOf` holds
  for the striker in the innermost combat. A blocker's Torrent or Form of
  Mist superior still ends combat. Its player pays only the card's own
  cost (Torrent's 2 blood). No rider blood is burned, no stealth is added,
  and the action stays blocked, so it fails. No continue choice exists to
  offer: Form of Mist's "can burn 1 blood" is applied by the rider.
- **Backstop.** The `continueAction` case in `applyAfterCombatRiders`
  (`engine.ts`) also requires `af.acting === r.minion`.
- Unchanged: `NEW_COMBAT_FATE` (Psyche!, Fast Reaction) and the dodge
  rule (`ON_OPPOSING_MINION`).

**New tests** (`tests/cards/combat-ends-resolution.test.ts`, "a blocker's
Torrent or Form of Mist ends combat but never continues the action"):

- For each card, the blocker plays it at superior: the strike ends combat
  and carries no rider, nothing is queued, the action is never rewound,
  no stealth is added, the blocker pays only the card's cost, no choice
  for the card is offered, and the hunt fails.
- Positive control, for each card: the blocked actor plays it in the same
  fixture, and the hunt continues (Form of Mist burns its 1 blood).
- Backstop: a `continueAction` rider naming the blocker, pushed onto the
  combat's queue by hand, does nothing as combat ends.

#### 14.17.13 Built: three small gaps (0.13.58)

This version closes three notes §14.16 and §14.17 left open (owner
approved). None changes which cards are dealt.

- **`FAILS_REFUSED` reads an action directed at someone that fails of
  itself** (`handcards.ts`). "Any action directed at you fails" and
  "Actions directed at him fail" are refused by the fail reason, on a
  vampire (`vampireRefusal`) and on a card in play (`PERMANENT_REFUSED`).
  Only the finite verb counts: "fails" after an action, or a bare "fail"
  after a plural "actions directed at …" that nothing is made to do
  ("have", "cause" or "make" before it keeps it out). A bare "fail" after
  "an action directed at …" is a player's choice, which the engine
  carries, so it still reads: Szlachta Bodyguard's "burn this retainer to
  have an action directed at a minion you control fail", Screamer's, and
  Edward Vignes's "to cause an action directed at Edward to fail".
  **Checked over the whole catalogue before and after:** the dealt list
  (2,187 cards that read, 1,422 of them hand-played) and the refused list
  (1,962, each with its reason) are identical, and 3 of 31 precons are
  dealable, as before. No catalogue card prints the new shape, so the
  tests use synthetic lines.
- **Psyche!'s reason at End of Round** (`compile.ts`, the combat card
  enumerator). A mode whose window isn't the current one now records its
  "window" refusal only when no mode of the card is in this window. Psyche!'s
  basic press (Press window) used to record a detail-less "window" that
  ranked above (or tied with) the superior's own reason, so a held Psyche!
  read "not this window". `DecisionPoint.unplayable` now carries the gate
  that refused it: `other` "both combatants must be ready", `other` "a
  combat is already queued", `window` "another combat is already queued",
  or `window` "only if combat would end". In a window none of its modes is
  in (Before Range), the reason is still the plain `window`. The same
  change applies to any other card with modes in two combat windows; no
  other test pinned the old reason.
- **Omael Kuman asks before it pays** (`compile.ts`, `retainerSetRange`).
  The ability finds the combat and asks `rangeAlreadySet` as it resolves,
  the same question the offer asked, before it burns the 1 blood. A range
  set between the offer and the resolve now costs nothing and changes
  nothing. Nothing in the game reaches that state today (the offer is made
  and used inside one decision), so the guard only keeps the blood from
  being spent on a refusal if a later effect ever does.

**New tests.**

- `hand-play-vampire-audit.test.ts`: five synthetic directed-fail lines on
  Victorine's card, each refused by the fail reason with its own sentence
  quoted; four positive controls that are not refused by it ("have an
  action directed at … fail", "have actions directed at her fail", "to
  cause an action … to fail", and the same words with no fail); and a
  retainer case on Szlachta Bodyguard, dealt as printed and refused when a
  directed fail is added in either number.
- `keepers-combat.test.ts`, "the reason a held Psyche! is shown at End of
  Round": the refusal read from `DecisionPoint.unplayable` (code and
  detail) for a combatant not ready, a combat already queued, a second
  Psyche!, and a press that continued the combat. The first two each run
  the same fixture with the combatant ready or nothing queued, where
  Psyche! is offered and shows no reason; the second Psyche! has the first
  one's own control (no reason before it is played). Before Range stays
  the plain `window`.
- `range-set-skips-determine.test.ts`, Omael Kuman, "a set refused as it
  resolves costs nothing": the option is taken from the decision, the
  round's mark is set, and the ability is applied directly. No blood is
  burned, the range stays close and no event is emitted. With the mark
  clear, the same call burns 1 blood and sets long.

All three fail with the fix taken out.

#### 14.17.14 Built: a vampire's own lasting penalty (0.13.59)

The owner answered §14.16's open question on December 21, 2026: read
each of the 18 into a built conditional static where one fits, so the
engine applies it by itself, and refuse the rest. No penalty is left for
its player to apply by hand against themselves.

- **The reader** (`readOwnPenalty`, `handcards.ts`). `handVampireDef` asks
  it of each sentence of the ability, after Carolina's immunity. The
  subject is the vampire's printed short name or a pronoun. A sentence it
  reads is taken out of the ability and kept in
  `HandVampireDef.ownPenalties`. `handVampireHandler` puts each one on the
  vampire's crypt entry (`permanent.statics.conditional`). Exact shapes
  only, with the minus sign printed. A bonus in the same words isn't read.
- **No new vocabulary.** Every static is a field the engine already reads:
  `actionKinds` (Codex), `actingMinion` older or clan (Bret Stryker, Hugo),
  `inCombatWith` kind or clan (Kevin Jackson, Reginald), and
  `controller.targetControlsReadyTitle` (Sarah Brando). Stealth and
  intercept are read by `currentStealth` and `currentIntercept`, bleed by
  `bleedOf`, all through `conditionalStatic`. Strength is read in combat
  through `conditionalStaticNoAction`.
- **"Non-bleed", "non-hunt" and "any other" actions** are every other
  `ActionKind`. The list is a `Record<ActionKind, true>`
  (`EVERY_ACTION_KIND`), so a new kind fails the typecheck until it is
  added. Jayne Jonestown's "any other actions" are the actions other than
  hunting, named in the same sentence.
- **The refusal.** `vampireRefusal` no longer exempts
  `SELF_PENALTY_REFUSED`. It also asks a self-penalty by the vampire's own
  name or a pronoun (`OWN_PENALTY_WHY`: "its own penalty has a condition no
  built static checks, so the engine can't apply it by itself"), with the
  words it matched quoted. Two exact phrases are refused with their own
  reason, from the coordinator's follow-up on the same rule:
  - "no blood hunt can be called": "a bar on the blood hunt for
    diablerizing this vampire has no built rule yet". The engine calls the
    blood hunt by itself (`pushBloodHunt`, p. 35), and the built bars
    (`noBloodHunt`, `noBloodHuntWhileControllerHasReadyTitle`) are on the
    diablerist. **A possible later tool:** a victim-side `noBloodHunt`,
    asked in `pushBloodHunt` of the vampire diablerized. It would make
    Harlan Graves (his penalty is already read) and March Halcyon dealable.
  - "roll a N-sided die": "a die roll's lasting result on this vampire has
    no built tool, so the engine can't apply it by itself". No built tool
    rolls a die (checked at build: no roll or die vocabulary in the engine
    or the card compiler), or holds a result until the next unlock phase.

| Vampire | Sentence | Verdict |
| --- | --- | --- |
| Alfred Benezri (G3) | Alfred gets -1 strength in combat with an ally. | Built: `strength -1`, `inCombatWith { kind: ally }` |
| Arriette Sylla (G4) | If Arriette has no Orun, she gets -1 bleed. | Refused: no static asks what cards a minion has (Orun isn't dealt by hand either) |
| Blythe Candeleria (G2) | Blythe gets -1 strength when in combat with a Malkavian. | Built: `strength -1`, `inCombatWith { clan: Malkavian }` |
| Céleste, The Voice of a Secret (G2) | She gets -1 intercept during bleed actions. | Built: `intercept -1`, `actionKinds [bleed]`. Her +1 bleed sentence stays her player's |
| Christine Boscacci (G2) | Christine gets -1 intercept during bleed actions. | Built: `intercept -1`, `actionKinds [bleed]` |
| Delilah Monroe (G2) | Delilah gets -1 intercept against older vampires. | Built: `intercept -1`, `actingMinion { kind: vampire, older }` |
| Erinyi (G2) | Erinyi gets -1 strength in combat with a Gangrel antitribu. | Built: `strength -1`, `inCombatWith { clan: Gangrel antitribu }` |
| Fabrizia Contreraz (G4) | While your prey controls no ready Camarilla vampires, Fabrizia gets -2 votes. | Refused: no static asks what the prey controls |
| Fairuza (G5) | She gets -1 bleed when bleeding a Methuselah who controls a ready minion. | Refused: the target-seat statics ask for a clan or a title, never any ready minion |
| Harlan Graves (G6) | He gets -1 intercept during non-bleed actions. | Read: `intercept -1`, `actionKinds` every kind but bleed. But Harlan is refused for "If Harlan is diablerized, no blood hunt can be called" (no victim-side bar) |
| Hillanvale (G6) | She gets -1 intercept against non-Independent, non-Anarch vampires. | Refused: `actingMinion` has no sect |
| Kisha Bhimji (G3) | Kisha gets -1 stealth on non-hunt actions. | Built: `stealth -1`, `actionKinds` every kind but hunt |
| Lisa Noble (G3) | Lisa gets -1 strength on the first round of combat. | Refused: no static is scoped to a combat round |
| Maldavis (G3) | Maldavis gets -1 bleed when bleeding a Methuselah who controls a ready primogen. | Built: `bleed -1`, `actionKinds [bleed]`, `targetControlsReadyTitle [primogen]` |
| Martin Franckel (G3) | Martin gets -1 bleed when bleeding a Methuselah who controls neither a ready Tremere nor a ready Tremere antitribu. | Refused: the target-seat clan static can't be negated |
| Richard Tauber, Ayelea's Puppet (G2) | Richard gets -1 intercept when attempting to block Lasombra and Tzimisce. | Built: `intercept -1`, `actingMinion { clan: [Lasombra, Tzimisce] }` (Hugo's union) |
| Royce (G2) | Royce gets -1 stealth when bleeding. | Built: `stealth -1`, `actionKinds [bleed]` |
| Volo (G5) | Volo gets -1 stealth when hunting. | Built: `stealth -1`, `actionKinds [hunt]` |

Three more, outside the 18, found at build and settled under the same rule
(nothing left applied by hand):

| Vampire | Sentence | Verdict |
| --- | --- | --- |
| Jayne Jonestown (G4) | Jayne gets an additional +1 stealth when hunting, but -1 stealth on any other actions. | Built: `stealth +1`, `actionKinds [hunt]` (over the hunt's own +1), and `stealth -1`, `actionKinds` every kind but hunt. Her Society of Leopold sentence stays her player's |
| J. Oswald "Ozzy" Hyde-White (G3) | During your unlock phase, roll a 6-sided die. On a 1 or 2, Ozzy gets +1 stealth, on a 5 or 6, Ozzy gets -1 bleed and +1 strength. This effect lasts until your next unlock phase. | Refused: no built tool rolls a die or holds its result until the next unlock phase |
| March Halcyon (G2) | If March is diablerized, no blood hunt can be called. | Refused: Harlan's blood hunt sentence, alone. Not one of the three the coordinator named; the same phrase, so the same refusal |

- **Checked over the whole catalogue before and after** (scratch script).
  Nine vampires are the only hand-play verdicts that changed, all from
  dealt to refused: the seven refused of the 18 (Arriette, Fabrizia,
  Fairuza, Harlan, Hillanvale, Lisa, Martin), Ozzy and March Halcyon.
  Hand play falls from 1,422 cards to 1,413. Jayne stays dealt, now with
  her statics. Five built vampires (Ariane, Bret Stryker, Hugo, Neserian,
  Sarah Brando) now get the refusal from `handVampireDef` too, but they're
  in the registry and hand play never deals them. No library card changed.
  March Halcyon is a new blocker of Sabbat War / Ventrue antitribu, which
  was already undealable; none of the others blocks a precon. 3 of 31
  precons are still dealable (Anarch Barons, Black Hand / Nosferatu
  antitribu, Parliament of Shadows).
- **Found at build.** Ilyana Ravidovich ("You get 2 additional votes in
  any referendum to call a blood hunt on Ilyana") and Styles Margs ("Blood
  hunt referendums called on Styles get +2 votes in favor of the
  referendum") stay dealt, their votes cast by hand in the blood hunt
  referendum. Styles's is a penalty on himself. Not changed here.
- **Tests.** `hand-play-self-penalties.test.ts`: each built sentence's
  static on the def and the crypt entry, and what is left of the ability
  (Harlan's penalty on his text without the blood hunt sentence); ten
  reworded penalties refused by the reason; a bonus in the same shape, and
  Jayne's sentence with another kind, not read; each of the nine refused
  with its whole reason pinned, and dealt once its sentence is taken out.
  In the engine: Royce, Volo, Kisha and Jayne's stealth on a bleed and a
  hunt (Jayne hunts at +2); Christine, Céleste, Harlan's penalty, Delilah
  and Richard's intercept against a bleed, a hunt, older and younger vampires,
  other clans and an ally, with a plain vampire as the control on the same
  action; Alfred, Blythe and Erinyi's strength in combat with the named
  foe and another, and Blythe's strike landing for 1 instead of 2; and
  Maldavis's bleed for 0 against a ready primogen, for 1 against one in
  torpor or none. Each engine case also runs on the same vampire without
  the static.

#### 14.17.15 Built: Brunhilde (0.13.60)

The owner's ruling: build Brunhilde (G3 ADV)'s sentence as a cost change
on the action to become Anarch if that cost can take a modifier cleanly,
otherwise refuse her. **She is refused.**

- **Her sentence.** "Anarch Baron of Stockholm: The action to become
  Anarch costs vampires you control 0 blood." Her other line is
  "[MERGED] Brunhilde can enter combat with a non-Anarch vampire as a Ⓓ
  action". Advanced vampires are dealt plain, so it never applies (owner
  answer 6) and isn't read. Her one ruling, [ANK 20180524], is about the
  merge.
- **The action the sentence changes.** The rulebook's own "Become Anarch"
  (p. 23, p. 38): any ready untitled non-Anarch vampire, a +1 stealth
  undirected action costing 2 blood, or 1 blood if its controller controls
  another ready Anarch.
- **What the engine has.** No such action. Grepping `src/` for "anarch"
  near an action, a sect assignment or a cost finds only card effects.
  Sect change is a recorded deviation, with two exceptions: Trophy:
  Chosen's "becomes Sabbat" and Go Anarch by hand (§13.12). Go Anarch is
  an action card that prints no blood or pool cost. Anarch Secession,
  which isn't dealt, prints none either. So no become-Anarch action in the
  engine has a cost the sentence could lower, and nothing reads it.
- **Built.** A `COST_REFUSED` entry in `src/ui/handcards.ts`, asked by
  `readCostChanges` (the vampire reader only): any sentence that changes
  the cost of "the action to become Anarch". The reason: "the action to
  become Anarch (p. 23) isn't built, so its cost can't be changed (Go
  Anarch, the one way to become Anarch by hand, costs no blood)". No cost
  helper was added, as there is no cost to funnel.
- **Checked.** `docs/card-status-by-set.md` regenerated. Hand play falls
  from 1,413 cards to 1,412: Brunhilde alone (The Unaligned and Anthology
  drop one each). No precon row changed. 3 of 31 precons are still
  dealable (Anarch Barons, Black Hand / Nosferatu antitribu, Parliament of
  Shadows).
- **Tests.** `tests/cards/hand-play-brunhilde.test.ts`: her text prints
  the sentence; she's refused with the whole reason pinned; the same card
  without the sentence is dealt as an Anarch baron with no rush (the
  merged line unread); her base version (G3) doesn't get the refusal; and
  Go Anarch is still dealt at 0 blood and 0 pool.
- **Open for the owner.** Building the rulebook's Become Anarch action
  would be a new basic action and a sect change outside the two
  exceptions, so it needs its own design and review. Brunhilde's sentence
  would then be a cost change on it. The other crypt cards that make a
  vampire Anarch are already refused: Gilbert Duane (G6) for the sect
  change, Jack Drake (G4) for putting a vampire in play. Anarch Secession
  is refused for the sect change.

#### 14.17.16 Built: Mictlantecuhtli (0.13.61)

Approved by the owner: Carolina Vález's static (§14.17.11) with a "came
from a weapon" mark on the damage, set where weapon damage is made. Same
rules as hers: no prevention window opens, and damage he's immune to is
never inflicted.

**The card.** Mictlantecuhtli (G5): "Independent: Mictlantecuhtli is
immune to damage from weapons. Each of your other ready vampires gains 1
blood after he commits diablerie (before the blood hunt is called). +1
strength." His one ruling: "Immune means damage is not inflicted, even if
non-preventable or outside combat" [LSJ 20010627] [LSJ 20010629]
[LSJ 20090304-1].

**What counts as "from a weapon".** Read from these rulings:

- **A strike made with a weapon card.** Its own strike and any additional
  strike made with it, the weapon's extra or aggravated damage included.
  Kerrie: "The damage done from the ranged strike is damage from the
  weapon" [LSJ 20051220]. Bundi's strike is "both a hand strike and a
  melee weapon strike".
- **A strike card's bonus on a weapon strike** ("use a melee weapon
  strike at +2 damage", Brute Force, Anticipation, Blessed Blade).
  "Additional damage inherits all of the properties of the base damage"
  [TOM 19960225], so the whole strike is weapon damage. Ammo's second
  packet (Dragon's Breath Rounds) is marked too.
- **A weapon's own non-strike damage.** Talbot's Chainsaw: "The damage
  inflicted during the unlock phase is weapon damage, it is neither
  inflicted by the wearer nor environmental. Mictlantecuhtli can be chosen
  and would take no damage." [LSJ 20090304-1] [LSJ 20100514]
- **Not weapon damage.** A hand strike, including Brute Force's "hand
  strike at +1". A strike card that names no weapon. A strike printed on a
  card that isn't a weapon, such as an ally's "strike: 2R damage" or
  Heroic Might's. Environmental damage.
- **Read as built, for the owner to confirm.** A weapon's damage to its
  own bearer: Grenade, White Phosphorus Grenade, Zip Gun ("the minion with
  this weapon takes 1 damage"). Each card's own ruling says "Damage done
  to the bearer is environmental" [LSJ 19970801], and Talbot's ruling
  sets weapon damage apart from environmental damage. The card's word
  differs too: the bearer "takes" it, where Talbot's says "this weapon
  inflicts". So Mictlantecuhtli still takes it. Against that, Blood Fury's
  ruling calls it "self-inflicted damage from a weapon" [LSJ 19980216].
  If the owner reads it as weapon damage, the fix is one mark on the
  `bearerSelfDamage` push in `resolveStrikes`.

**What changed.**

- **The kind.** `DamageSourceKind` gains `"weapon"`.
- **The mark.** `PendingDamage.fromWeapon`, set at both pushes in
  `resolveStrikes`'s `inflict` (the strike's damage and the ammo's
  aggravated packet). It comes from a new `isWeaponStrike(strike)` in
  `engine.ts`, beside `isGunStrike`. It asks the CARD's "weapon" tag, not
  `strike.source === "weapon"` alone, because the weapon op
  (`chooseWeaponStrike`) also carries strikes printed on cards that are
  no weapon: an ally's own strike and Heroic Might's 2R. It reads by card
  id, then by name, then from the handler's printed tags if the weapon
  has left play. Every built weapon carries the tag (checked across the
  registry at build), and so does a weapon dealt by hand. Every weapon
  strike reaches the same two pushes: a spec weapon
  (`addWeaponAbilities`), the bespoke ones (.44 Magnum, Weighted Walking
  Stick), a weapon dealt by hand, and the `useWeapon` path.
- **Outside combat.** `applyDamageOutsideCombat`'s options gain
  `fromWeapon`. Talbot's Chainsaw's unlock damage
  (`addUnlockDamageOwnMinion`) now goes through it with
  `{ fromWeapon: true }` and no source, instead of
  `applyEnvironmentalDamage`. Nothing else changes: still no source and no
  prevention window.
- **The one helper.** `immuneToDamage(state, victim, source, kind)`. The
  fourth argument is now `{ fromRetainer?, fromWeapon? }`, and
  `pushPendingDamage` passes the item itself. Weapon damage is checked
  first, so an ally's weapon strike is taken by either immunity. The
  after-combat `damage` rider is unchanged, as no weapon makes one.
- **The reader.** `handVampireDef` lifts "<Name> is immune to damage from
  weapons." by the printed short name, beside Carolina's sentence, into
  `immuneToDamageFrom: ["weapon"]`. Any other wording ("melee weapons",
  "guns", a pronoun, a qualifier) is still refused by the immunity's
  reason. His other two sentences stay in his ability, played by hand:
  the blood gain is a one-time effect, and "+1 strength" is a lasting
  effect for the `hand:strength` tool (§7). The audit passed both.
- **No new event.** `DamageImmune` already carries it.

**Checked.** `docs/card-status-by-set.md` regenerated. Hand play rises
from 1,412 cards to 1,413: Mictlantecuhtli alone (Keepers of Tradition
and its Reprint gain one each). No precon row changed. 3 of 31 precons
are still dealable.

**Tests.** `tests/cards/hand-play-mictlantecuhtli.test.ts`. Each engine
case runs on him and on a control without the static. He has basic
Fortitude and a Skin of Rock.

- The reader: his sentence lifts, leaving the other two. Five near-misses
  are refused.
- A spec weapon (Bastard Sword) and a bespoke gun (.44 Magnum):
  `DamageImmune`, nothing inflicted, no pending item, no Skin of Rock
  offered, no blood lost. The control: inflicted, marked `fromWeapon` (and
  `fromGun`), and prevention offered.
- Brute Force's weapon strike at +2: not inflicted, and the control lands
  the same amount. Its hand strike lands on him, unmarked.
- NEGATIVE: a hand strike from an armed vampire lands. An ally's printed
  strike (Outcast Mage) lands. A mutation that read
  `source === "weapon"` alone failed this test. Environmental damage
  lands.
- His own Bastard Sword lands on the other vampire. His Grenade's 1 damage
  to himself lands, as built (above).
- Talbot's Chainsaw: he's offered as the unlock-damage victim and takes
  nothing. The control takes 3. The bearer beside him takes 3.

Carolina's tests: her "weapons" near-miss became "melee weapons" (her
reader now reads "<Name> is immune to damage from weapons."). Her
Mictlantecuhtli negative now asserts he's read as `["weapon"]`. The
vampire audit moves him from the refused table to a dealt case.

**Engine defect found here, fixed in 0.13.72** (owner, 2026-12-22). Blood
Fury, Blood Rage and Soul Burn would have nullified Heroic Might's 2R
strike as a weapon's. They now ask `isWeaponStrike`. The strike had three
more faults: `ledger-closeout.md` §8.

#### 14.17.17 Design: Telepathic Tracking and Hunting the Quarry after a combat ends early

This is question 7 of §14.17.7, approved as "design them first, then build".
The owner approved all four questions (2026-12-22). Built in 0.13.74,
§14.17.18.

**The cards.**

- Telepathic Tracking: "[aus] Press, only usable to continue combat. If
  another round of combat occurs, this vampire gets 1 optional maneuver that
  round. [AUS] Only usable if both combatants are still ready and combat
  would end. Instead, start a new round."
- Hunting the Quarry: "Only usable if both combatants are still ready. A
  vampire can play only one Hunting the Quarry each combat. [cel] or [tha]
  Only usable if combat is about to end. Put this card on the opposing
  minion. … [CEL] or [THA] Only usable if combat would end. Instead, this
  vampire burns 1 blood to start a new round."

**Their rulings.** Both superiors carry the same three: "Must be played after
presses, can be played if the round ends prematurely" [RTR 20030519];
"Effects that end combat and then do something else after combat (include
continuing the action as if unblocked) will be lost, except for unlock
effects" [RTR 20020501] [LSJ 19980109]; and "Cannot be played after Psyche!.
When played before, combat continues and Psyche! can only be played at the
end of it" [ANK 20191219]. Hunting the Quarry's basic carries one more:
"effects that are played when a combat 'would end' (eg. Telepathic Tracking)
cannot be play afterwards" [ANK 20191219]. All modes: "Can be played before
or after effects that are played 'at the end of combat'" [LSJ 20021113].

**Today.** The `combat.endOfRound` gate in `compile.ts` refuses
`onlyIfCombatWouldEnd` when `cf.endedPrematurely` is set and the mode lacks
`interruptsCombatEnding`. Only Psyche! superior has that term. So the two
superiors are refused after an effect ends combat, against [RTR 20030519].
Hunting the Quarry's basic also carries `onlyIfCombatWouldEnd`, so it's
refused there too. Telepathic Tracking's basic isn't affected. It's a press,
and a combat that ends early skips the press step.

**What "the round ends prematurely" covers.** p. 33 says End of Round "also
occurs even if combat ends prematurely". p. 30 says that if a combatant is
"no longer ready … the round and the combat end immediately".

| How the combat ended | Sets `endedPrematurely` | After this design |
| --- | --- | --- |
| A resolved "Strike: combat ends" (Torrent, Form of Mist, Majesty, Smoke Grenade, Catatonic Fear, Tool B, Oubliette by hand) | `resolveStrikes` | Offered [RTR 20030519] |
| `endCombatFromOutside`: Saulot's Guiding Wisdom, Living Manse, the `combatEndGrant` locations (Garibaldi-Meucci Museum, the Elysiums, Powerbase: Savannah, Catacombs), Monomancy's offer, a hand window's "combat ends" | yes | Offered (the same ruling: the round ended early) |
| Rötschreck (`endCombatByRotschreck`) | yes | Offered. Both minions are still ready when it ends (commons-design §4.1). See question 3 |
| A combatant burned or in torpor (p. 30) | `settleCombat`'s two exits | Still refused by "both combatants are still ready", the card's own text |
| No press to continue (p. 32) | no | Offered, as today |

A dodge never ends a combat. It also doesn't stop a "combat ends" strike:
"Combat ends is not affected by a dodge" (p. 33). So a dodged Torrent still
ends the round early, and the superiors are offered after it.

**The change to the gate.** The `combat.endOfRound` gate stops reading
`cf.endedPrematurely` for `onlyIfCombatWouldEnd`. Every card with the term
(Psyche! superior and both superiors) is then playable after an early end.
Each also prints "both combatants are still ready", and
`onlyIfBothCombatantsReady` refuses the p. 30 half, as it does for Psyche!
today. The `cf.willContinue`, `cf.rematch` and `af.queuedCombats` checks
stay. `interruptsCombatEnding` then has no reader, so it's retired from
`spec.ts` and from Psyche!'s mode. Psyche!'s behavior doesn't change, and a
comment on its mode says that the general gate honors its sentence. (The
alternative is to put `interruptsCombatEnding` on the two superiors. But that
names a sentence they don't print, so it isn't recommended.)

**Resuming the combat into a new round.** Today `startNewRound()` only sets
`cf.willContinue`, and `settleCombat`'s End of Round branch starts a round
only when `cf.willContinue && !cf.endedPrematurely`. The op changes. When
`cf.endedPrematurely` is set, it does four things before it sets
`willContinue`:

1. **Clears `endedPrematurely`.** The ending is replaced ("Instead"), so the
   existing branch starts the round with the full round reset that every new
   round uses. `settleCombat` doesn't change, and no combat step is added. So
   CLAUDE.md's rule about listing a new step in `settleCombat`,
   `combatDecision` and `applyCombatPass` isn't triggered.
2. **Drops the lost riders** from `cf.afterCombatEnds` through one new
   helper, `dropLostToNewCombat(cf)`. The rematch filter in `settleCombat`
   and Fast Reaction's filter in `reactAfterBlockCombat` call it too, so the
   three can't drift (§14.17.9). This follows the superiors' own ruling
   [RTR 20020501] [LSJ 19980109].
3. **Clears `cf.rotschreck`**, the same reading as the rematch branch: "Lost
   if a rematch started with it" (question 3).
4. **Empties `cf.pendingDamage`**, as Rötschreck's end does. A hand window's
   "combat ends" can be played during damage resolution, and the new round
   must not inherit damage that the ended round never resolved.

What happens to each piece of the ended round:

| Piece | Fate | Why |
| --- | --- | --- |
| `continueAction`, `damage`, `stun`, `gainBlood`, `attachSelf`, `burnWindow` | **Lost** (`LOST_TO_NEW_COMBAT`) | Each is the "do something else after combat" of the effect that ended it. A blocked action then fails as blocked unless a later card continues it |
| `burnCard` (Trap), `returnStoredBlood` (Morbidity), `outcome` | **Kept, and still waiting** | Not the ending effect. The combat goes on, so each fires when it finally ends, unlike under Psyche!, where they fire as the first combat ends |
| An unlock (Majesty superior's `unlockSelf`) | **Kept** | "Except for unlock effects". It was done as the strike resolved |
| A cost already paid (Saulot's lock, a burned Living Manse, a burned Smoke Grenade) | Stays paid | It was paid as the card resolved |
| Strikes chosen, never resolved | Cleared by the reset (`cf.strikes`) | Their `ridersOnResolve` were never queued (§14.17.2) |
| Range | Close, set by the reset | "Close range is the default for each round" (p. 29) |
| Presses, maneuvers, "this round" grants | Reset | Round-scoped. The early end skipped the press step |
| "If another round occurs" grants (Forearm Block, Immortal Grapple superior's skip, Relentless Pursuit, Target Head's set-range) | **Apply** | Another round does occur. Each came from a card that didn't end the combat |
| "This combat" effects (strength, Powder of Rigidity, hand size, the one-Hunting-the-Quarry limit) | **Last** | The combat never ended |
| The after-combat flushes (one-fight allies, `drawAfterCombat`, `damageAfterCombat`) | Wait | They run at the one `CombatEnded` site |
| Monomancy's `opposingMayEnd.taken` | **Kept** | Question 4 |

**With Psyche!.** Psyche! then a superior is refused by `cf.rematch`, as
built [ANK 20191219]. A superior then Psyche! is refused by `willContinue`
this round. It's offered again at the end of the new round [ANK 20191219],
because the reset clears `willContinue`. Both can't be played in one End of
Round.

**Found while designing: the "about to end" order.** No code enforces
Hunting the Quarry basic's own ruling. After a basic, Telepathic Tracking
superior is offered today, against [ANK 20191219]. The other way round is too
strict: Psyche! (an "about to end" card) refuses a later Hunting the Quarry
basic through `cf.rematch`, though Psyche!'s ruling bars only "would end"
replacements after it [ANK 20191219], and the basic is "about to end".
Recommended fix (question 2):

- A new usable term, `onlyIfCombatAboutToEnd`, replaces
  `onlyIfCombatWouldEnd` on Hunting the Quarry basic. It refuses only when
  `cf.willContinue` is set.
- A new `CombatFrame` field, `aboutToEndPlayed?: boolean`, is set as a mode
  carrying the term resolves. The gate refuses a `startNewRound` mode while
  it's set, with the reason "an about-to-end card was played". The field
  needs no reset: once it's set, no new round can start, so it ends with the
  frame.

**What changes in normal games.** Both superiors are offered in End of Round
after any effect that ends a combat, while both combatants are ready and no
combat is queued. Played after Torrent or Form of Mist, the action doesn't
continue, no blood or stealth is paid, and the two fight a new round at close
range. With question 2, a Hunting the Quarry basic bars a later superior, and
it's offered after Psyche!. Bots see one more legal option in a window that
already opens. There's no new event and no new frame, so `wire.ts` is
unchanged. No hand-play reader reads "start a new round", so no card, deck or
precon changes status. The pool, dealt hand-play cards and precon counts are
unchanged.

**Tests.** In `tests/cards/keepers-combat.test.ts` (or `round-end.test.ts`),
by `runTrace`, on a blocked bleed with real strikes:

- **Telepathic Tracking after Torrent**, played and passed in one fixture.
  When it's played, the combat's round is 2, the step is Before Range at
  close, `strikes` is empty, `endedPrematurely` is false and `afterCombatEnds`
  holds no `continueAction`, and the bleed fails after the new round ends.
  When it's passed (positive control), the bleed continues.
- **Hunting the Quarry superior after Form of Mist:** its player burns
  exactly 1 blood. Form of Mist's 1 blood isn't burned, and no stealth is
  added.
- **The unlock is kept:** Majesty superior, then a superior. The striker stays
  unlocked in round 2.
- **Kept riders wait:** Trap and Morbidity stay in play through round 2.
  Each finishes only when the combat really ends, and never twice.
- **A grant applies:** Forearm Block's "if another round occurs" first strike
  works in the new round.
- **Outside ends:** offered after Saulot's Guiding Wisdom, after a hand
  window's "combat ends" (played during damage resolution, so
  `pendingDamage` is empty after the restart), and after Rötschreck (no lock
  or torpor at the combat's end, if question 3 is approved).
- **NEGATIVE, each pinned by its reason, with a positive control:** a
  combatant in torpor ("both combatants must be ready", never "only if combat
  would end"); after Psyche! ("another combat is already queued"); after one
  superior, the other superior and Psyche! ("only if combat would end");
  Hunting the Quarry superior with 0 blood ("1 blood"); and the same vampire's
  second Hunting the Quarry in round 2 (the combat limit), while the other
  vampire's is offered.
- **One filter:** the rematch, Fast Reaction and the new round each drop
  exactly `LOST_TO_NEW_COMBAT`, read through `dropLostToNewCombat`.
- **Question 2:** a basic, then Telepathic Tracking superior, is refused ("an
  about-to-end card was played"). A superior, then a basic, is refused. Psyche!,
  then a basic, is offered. A basic after Torrent is offered.
- **Changed test:** "NEGATIVE: Telepathic Tracking and Hunting the Quarry
  stay refused after a combat-ends strike (question 7)" flips. Both are
  offered after Torrent and at a plain end, with no "only if combat would
  end" reason, and it's renamed. Psyche!'s §14.17.9 tests must pass
  unchanged with `interruptsCombatEnding` retired.

**Open questions.**

1. **The superiors after an early end.** The cards say "Only usable if both
   combatants are still ready and combat would end. Instead, start a new
   round", and the ruling says "can be played if the round ends prematurely"
   [RTR 20030519]. Should they be offered after any effect that ends combat,
   with the riders lost and the action not continuing [RTR 20020501]?
   Recommended: yes.
2. **The "about to end" order.** Hunting the Quarry basic's ruling says
   "effects that are played when a combat 'would end' (eg. Telepathic
   Tracking) cannot be play afterwards" [ANK 20191219]. Psyche!'s ruling bars
   only "would end" replacements after it. Build the `onlyIfCombatAboutToEnd`
   term and its latch, which also offers the basic after an early end and
   after Psyche!? No ruling names the basic after an early end, but p. 33 runs
   End of Round there, and the basic replaces nothing. This changes normal
   games. Recommended: yes.
3. **Rötschreck.** The card says "Combat ends. This vampire is locked and
   sent to torpor". Should a superior played after it make that lock and
   torpor lost, as the rematch branch already does under Psyche!
   [RTR 20020501]? The Rötschreck card stays either way. Recommended: yes, for
   one reading across both.
4. **Monomancy.** The card says "That vampire may end combat before range is
   chosen during the first round of combat. If he or she does so, put this
   card on him or her". If a superior restarts that combat, does the card
   still attach? `outcome` is kept in `NEW_COMBAT_FATE`, and the vampire did
   "do so". Recommended: yes, it attaches, which needs no code.

#### 14.17.18 Built: Telepathic Tracking and Hunting the Quarry (0.13.74)

§14.17.17 as designed, with all four questions answered yes (owner,
2026-12-22).

- **The gate.** `onlyIfCombatWouldEnd` no longer reads `endedPrematurely`.
  `interruptsCombatEnding` is retired from `spec.ts` and from Psyche!, whose
  behavior is unchanged.
- **The new round.** `startNewRound()` undoes an early end: it clears
  `endedPrematurely`, `rotschreck` and `pendingDamage`, and drops the lost
  riders through `dropLostToNewCombat`, which the rematch and Fast Reaction
  now share.
- **About to end.** Hunting the Quarry's basic carries
  `onlyIfCombatAboutToEnd`. As it resolves, `markAboutToEndPlayed()` sets
  `CombatFrame.aboutToEndPlayed`, and the gate then refuses a
  `startNewRound` mode ("an about-to-end card was played"). A canceled
  basic sets nothing.
- **Tests.** `keepers-combat.test.ts` holds most of them. Rötschreck's is in
  `torpor-in-combat.test.ts`, Saulot's Guiding Wisdom's in
  `outside-combat.test.ts`, and Monomancy's in `hand-rush.test.ts`.
  Immortal Grapple superior stands in for Forearm Block as the "if another
  round occurs" grant.
- **A test that passed for the wrong reason.** `round-end.test.ts`'s "not
  offered when the combat ended PREMATURELY" set the flag at Before Range,
  where Hunting the Quarry is never offered. It now asks in End of Round,
  and tells an early end (offered) from a combatant that isn't ready
  (refused).
- **Known bot weakness, fixed in 0.13.75 (§14.17.19).** A bot whose own
  strike ended the combat could still play one of these cards, or Psyche!
  (since 0.13.54), and so lose what the strike won.

#### 14.17.19 Built: a bot doesn't undo its own combat end (0.13.75)

The owner approved the fix (2026-12-22). No combat rule changes, and a
person is offered the same cards as before.

- **What the option says.** `startNewRound` and `queueRematch` report a new
  effect tag, `restartCombat`, in place of `combat`. Both tags weigh 0 in
  every playstyle, so no other score changes.
- **What the view says.** `PlayerView.combat.endedByMyStrike` is true in End
  of Round when the viewer's own "Strike: combat ends" ended the combat. It's
  derived from the frame, not stored, and it's open information.
- **The rule.** `HeuristicAgent` gives a `restartCombat` play
  `selfOustGuard` while `endedByMyStrike` is true. `SearchAgent` adds the
  policy's score to its own, so it refuses the play too. After a rival's
  strike, or at a plain end, a bot scores these cards as before.
- **Limits.** If both strikes ended the combat, each bot holds its card. If a
  hand window ends the combat after a "combat ends" strike is chosen but
  before it resolves, the view still reads it as the striker's ending, so the
  bot holds the card there too. Fast Reaction isn't covered: it starts a new
  combat with a different vampire, after this one is over.
- **Tests.** `keepers-combat.test.ts`, in "a bot never undoes the combat end
  its own strike made".

#### 14.17.20 Built: blood hunt votes for Ilyana, Styles, and Karsh (0.13.77)

**Status:** built. The owner chose this approach (option A, 2026-12-22) over
refusing the vampires or leaving their votes to be cast by hand, and answered
yes to both questions at the end of this section.

**The cards.** KRCG's data has no rulings for Ilyana or Styles. Karsh's one
ruling is about his merged title, which hand play doesn't deal.

| Vampire | Sentence | Who has the votes |
| --- | --- | --- |
| Ilyana Ravidovich (G3) | You get 2 additional votes in any referendum to call a blood hunt on Ilyana. | Ilyana's controller, who chooses the direction |
| Styles Margs (G5) | Blood hunt referendums called on Styles get +2 votes in favor of the referendum. | Nobody: the referendum itself gets them |
| Karsh (G3 ADV) | He gets +3 votes in blood hunt referendums. | Karsh, in a blood hunt on any vampire |

**What was wrong.** The votes depended on a player using the hand window's
"+1 vote" tool, which has these faults:

- It adds votes to the vampire, not to the Methuselah, and only while the
  vampire is ready.
- It doesn't stop at 2.
- A bot can't apply an effect by hand, so a bot never adds the votes.
- Styles's votes are against his controller's interest, and it's that same
  controller who has to add them.
- The engine can report the result as settled without counting them.

**The change.** The hand-play reader takes each exact sentence out of the
ability into `HandVampireDef.bloodHuntVotes`, and `handVampireHandler` puts
the matching static on the vampire's crypt entry, as §14.17.14 does.

- **Styles:** a new static, `ownBloodHuntVotesFor: 2`. `unownedVotesIn` adds
  it to the votes for when the hunted vampire carries it. This is Urban
  Jungle's path in the other direction, so the tally, the settled test, and
  the referendum window all read it. The referendum starts at 2 for and 0
  against, so it passes if nobody votes.
- **Ilyana:** a new static, `ownBloodHuntControllerVotes: 2`.
  `pollingOptionsFor` offers her controller one block of 2 votes, for or
  against, with the source `hunted:<cardInstanceId>`. It's cast once and
  isn't part of Ilyana's own vote group. This is Vox Senis's path, for one
  seat. `votesNotCast` counts it until it's cast, and bots can choose it like
  any other vote.
  `huntedControllerVotes` in `derived.ts` is the one place that says who has
  them.
- **Karsh:** the built `voteBonus` static (Jason Newberry's), with no
  direction. The votes are part of his own group, so he must be ready.
- **The referendum window** labels Ilyana's block "Ilyana Ravidovich (G3)'s
  ability", apart from any votes of her own. The same function showed Vox
  Senis's votes under the engine's key (`table:<card>:<seat>`), and now shows
  the card's name.
- **The phase tip** told a player whose only votes were Ilyana's or Karsh's
  that they had none on the table. It now counts them.

Ilyana's other sentence, "Once each action, Ilyana may burn 1 blood to get +1
intercept", stays with the hand window. Styles has no other sentence, so he
no longer opens one. Karsh's other two sentences stay with his hand window.

**Limits.** Ilyana's and Styles's statics apply only when the referendum is a
blood hunt and the hunted vampire is the one that carries the static. Karsh's
applies in every blood hunt. A referendum called by a political action isn't
affected by any of them. The statics are optional fields, so a game dealt before the change
keeps the definition it was dealt with.

**Other vampires with blood hunt votes.** The whole catalogue was searched:

- **Lithrac (G2)** prints Ilyana's sentence in other words, but he's refused
  for his other sentence ("enter combat with another minion"). He stays
  refused.
- **Jason "Son" Newberry (G6)** and **Troius (G4)** are built already.

**Tests.** `hand-play-blood-hunt-votes.test.ts` has the following cases:

- Each sentence is read into its static, and near-miss wordings aren't.
- Styles: 2 votes for with nobody voting passes; 2 against ties and fails;
  the settled test counts the 2.
- Ilyana: her controller is offered 2 for or 2 against, once; no other seat
  is offered them; they're offered while she's in torpor.
- Controls: a blood hunt on a different vampire, and a political action's
  referendum, get nothing from either static.
- A bot that controls Ilyana casts the 2 votes against the blood hunt.
- Karsh: 3 either way in any blood hunt, added to a title's votes; none in
  torpor or in a political action's referendum.
- The referendum window's labels and the phase tip.
- All three vampires stay dealable. `handprecons.test.ts` covers Anarch
  Barons.

**Owner questions, both answered yes (2026-12-22)**

1. **Ilyana's 2 votes belong to you, not to her.** You can cast them even if
   she isn't ready or is barred from voting, and they needn't go the same way
   as her own votes. The text says "You get", and Vox Senis's vote already
   works this way (`malkavian-design.md` §12.3). Recommended: yes.
2. **Karsh.** Should the same build count his "+3 votes in blood hunt
   referendums"? The votes are his own, so he must be ready to cast them.
   Recommended: yes, because the static exists.
