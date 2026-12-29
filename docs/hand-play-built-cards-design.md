# Playing built cards by hand

Status: APPROVED (owner, December 28, 2026), with the recommended answer to every question in section 12. Nothing here is built yet. For how hand play works today, see `docs/hand-play-design.md`.

## Summary

- **A Settings switch, "Play cards by hand", is the host's, for the whole table.** It's a logged table command, like calling time, so saves and replays keep it.
- **When it's on, each built card in your hand gets a separate by-hand option** if its type, timing, cost, and requirements fit. This works even when the built version offers nothing.
- **A one-shot card opens the hand window that exists today.** You apply its effect with the hand tools.
- **A card that stays in play enters by hand, and then runs as built.** It's the same object that the built version puts in play.
- **The hand readers alone aren't enough.** They refuse most built cards. When they do, the by-hand option is made from the card's own built spec (section 3).
- **Bots never play by hand.**

## 1. What the owner approved

- The switch is in the in-game Settings, and the host controls it, because hand play is shared game state. In a solo game, you're the host.
- Each card in your hand that is built, or that hand play already supports, gets a hand play option next to its normal ones. A card that is neither gets nothing.
- The option can appear where the built version refuses the card, so it's a way around a bug in a built card.
- The log shows each hand play. Bots keep to the built version.

Two things don't change. Unbuilt cards at an Any card table are always played by hand, whatever the switch says, because they have no other way to be played. Vampires are out of scope, because you don't play them from your hand.

## 2. When a card gets the option

The by-hand option appears when all of these are true:

- The switch is on, and the card is in your hand. A card stored on another card doesn't count.
- The card is built.
- Each check in the following table that is marked "Kept" passes.

| Check | By hand |
| --- | --- |
| Type and window (p. 8), and printed timing, such as "only usable during a bleed" | Kept |
| Cost, with every change that cards in play make to it | Kept |
| Discipline, clan, sect, title, and capacity requirements | Kept |
| Printed limits: unique, once each turn, once each game | Kept, and shared with the built version (section 6) |
| A bar from another card, such as "cannot play strike cards" | Kept. The engine applies it outside the card's handler |
| A legal target exists, or the effect would do something now | Dropped. You choose targets with the tools |
| Any other condition in the built card's own code | Dropped |

If a kept check itself has the bug, hand play can't get around it. When the by-hand option comes from the hand readers, its timing and requirements are read from the printed text, so they don't share the built version's mistakes. When it comes from the built spec, they do.

## 3. Where the by-hand version comes from

Try these sources in order for each built card:

1. **The hand readers.** `handCardDef` reads the printed text into a `HandCardDef`, as it does for an unbuilt card.
2. **The built spec.** If the readers refuse the card, take its `CardSpec` and keep the type, cost, requirements, modes, and timing rules (`usable`, `actingIf`, `blockerIf`, `actionIf`). Replace each mode's result with the hand window: `handWindow`, or `handCombat` in the window that `combatWindowFor` gives. Effects that define the announcement stay, such as the kind of action, whom it's aimed at, and its stealth.
3. **A short spec written by hand.** A few cards are bespoke handlers with no spec, such as Sudden Reversal. Each needs a few lines that give its type, cost, and timing.

The readers refuse a card for reasons that mostly don't matter here:

- **Clauses that work from play.** These run as built (section 5), so nothing has to be done by hand.
- **Timing sentences they can't read.** The built spec already has the timing as a rule.
- **Effects with no hand tool,** mostly in combat. The window opens with the tools that exist, and it says which text they can't do (question 1).

### Where the data is stored

The readers need the card catalog, which the engine must never import. A script, `scripts/build-hand-built.mts`, runs the readers over the built cards and writes `src/cards/hand-built.json`. It joins `npm run cards:registry`, after the catalog step. The file leaves out the text and the image, because the registry has both.

The definitions therefore add nothing to the game state, the saves, or the messages to guests. The state gains one small field. The file adds about 180 KB to the site, or 19 KB compressed.

This is different from an unbuilt card, whose definition travels with the deck because the site has no other copy at the table. A built card's rules already come from the site and not from the save, and its by-hand version works the same way. Putting the definitions in each deck was the other choice. It would make every save larger, and a game already in progress could never turn the switch on.

## 4. How the engine runs it

Handlers are found by card name in about two hundred places, so a card can't have two handlers. Instead, `registryFor` wraps each built handler in one that holds both versions:

- **The options:** the wrapper returns the built options, and adds the by-hand ones when the switch is on. Each by-hand option has `byHand: "1"` in its `params`, a `variant` that starts with `hand`, and its own option ID.
- **The play:** the wrapper reads that mark and sends the play to the right version. The mark is on the play and action frames already, because they carry `params`.
- **Everything about a card in play:** always the built version.

Some places can't see the mark today, and need a small engine change:

- `ReferendumFrame` has only the card's name. Add `byHand?: true`.
- `playedAsAnnounced`, `playableWhenActionWouldSucceed`, and `entersCombat` are given only the level. Pass the variant too.
- The hand window finds a definition with `state.handPlay?.cards[name]` in several places. Replace these with one helper that also looks in the generated file.
- `deckGatedWindows` must list the windows of both versions, or a window that only the by-hand version uses never opens.
- `successUnlocksActor` and flags like it make the engine apply part of an effect. For a by-hand play they must be off, or the effect happens twice.

To make sure that no hook is missed, write one `Record` over the keys of `CardHandler` that says whether each belongs to the play, the printed card, or the card in play. A new hook is then a type error until somebody classifies it.

A game that never turns the switch on keeps the registry it has today, unwrapped.

## 5. Cards that stay in play

**Recommendation: a permanent played by hand runs as built.** The by-hand part ends when the card enters play. It enters through the built put-in-play path (`permanentEntry`, `attachOnSuccess`, `masterEntry`, `allyEntry`), so its abilities, statics, and triggers work.

The reasons are the following:

- **A hand-played shell would lose what already works.** You'd have to remember each +1 bleed, and the engine would stop enforcing it.
- **Other cards ask about it by name and tag.** "Burn a location" and "+1 bleed for each unique equipment" need the built entry.
- **One name would have two behaviors at one table.** Every hook would have to ask which kind of copy it has, and one that forgot would be a hard bug to find.

The limit is that hand play gets around a bug in playing a permanent, but not a bug in what it does afterward (question 2).

Some built entries need a choice that's made as the card is played, such as the Discipline for Infernal Pact. The by-hand option must ask the same question. If a test finds an entry that the by-hand play can't fill in, that card gets no by-hand option, and the test lists it with the reason.

## 6. Unique, contested, and once-per-game checks

These need no new rules, because the card keeps its name and its instance ID:

- **Unique and contested:** `isUnique` is read from the wrapped handler, and the entry is the built one. A by-hand copy contests a built copy, and you can't play a second copy of your own (p. 17).
- **Once each turn or game:** the engine counts `CardPlayed` events by name. A by-hand play emits the same event, so either way of playing the card uses the limit for both. Events use `eventsPlayed`, also by name.
- **Once each combat or round, and once each action:** recorded by name in the engine's play path, which both versions use.
- **Cancels:** a by-hand play opens the same as-played window, so other players can cancel it as normal.

## 7. The switch

### The command

Add two table commands next to `TIME_UP`: `table:handPlay:on` and `table:handPlay:off`. `choose` already sends table commands to `tableCommand`, which logs them without using up the pending decision.

- The new commands must be handled before the check that the table has tournament rules.
- The state gains `handPlayBuilt?: { on: boolean }`. It's separate from `handPlay`, which means an Any card table in many places.
- A new event, `HandPlaySwitched`, puts a line in the log. Declare it public in `src/engine/wire.ts`.
- The registry changes in the middle of a game. The engine can't import the card code, so `freshEngine` gives it a function that builds the registry again, and `tableCommand` calls it.

### Saves, replays, and undo

- **Old saves and replays load as they are.** The field is absent, which means off. The save version stays 1. After you load an old game, you can turn the switch on.
- **New saves keep the switch** because the command is in the log, at the point where it was used.
- **A by-hand play depends on the site's version,** as a built play does. If a later version no longer offers a logged play, the load stops with an error. That risk exists today for every built card.
- **Undo skips the switch.** Undo steps back one command at a time, so it would undo the switch and not your last move. Count only decisions, and after any rewind, send the switch's last setting again.

### The host only

- `LocalTransport` gets `setHandPlay(on)`. A guest's transport doesn't have it, so a guest sees the switch turned off or on, disabled, with "The host controls this."
- There's no message for a guest to send. A guest who forges a `choose` message with the command is already refused: the host accepts only options that it sent for that decision, and answers "illegal option". Add a test to keep it that way.
- The setting is read from the game state, never from `vtes-ui-settings`, so what you see is what the table plays by.

### Turning it off

The by-hand options go away at once. Nothing already played changes:

- A permanent stays, because it's a normal built card.
- A by-hand action that's in progress finishes by hand.
- An open hand window stays open until its player clicks **Done with this card**.

## 8. How it looks

An option drawn on a card is a claim that the card can do it. The by-hand option claims only that you may play the card and do its effect yourself, so it must never look like the built option.

- **In a card's menu,** the normal plays come first. A single **Play by hand** button comes last, and opens the by-hand versions as a group. A card with ten by-hand targets still shows one extra button.
- **A card with only by-hand options** doesn't glow and isn't in the row of playable cards. It gets a small hand mark. Its menu still says why the built version can't be played, so `dp()` must keep that reason when the only options are by hand.
- **Number keys** reach by-hand options last, so no key you're used to changes.
- **The log** says "plays Govern the Unaligned by hand", from a `byHand` field on `CardPlayed`. The tools you use are already logged. For a permanent, this line is the only sign.
- **The table header** shows that the switch is on, so that everybody knows.
- **The Settings text** says what the switch does: "Adds Play by hand to each card you can play. You apply the effect yourself. The whole table sees each use."

## 9. Hidden information and bots

- **Redaction:** the switch is public. Each by-hand option goes only to the player who holds the card, as every option does. No definitions are sent, so nothing reveals what a deck holds. The hand window's tools keep the masking they have.
- **Bots:** `botOptions` returns early when there's no `state.handPlay`. It must also drop options with the `byHand` mark. A bot that takes over a seat with an open window gets only **Done**, as today. The Hard bot's search asks the same function.
- **Hints:** `hintsFor` scores a person's options without `botOptions`. Filter them there too, or a hint could suggest a by-hand play.
- **Play counts:** the count of unbuilt cards played by hand doesn't include built cards, because it ranks what to build next.
- **Auto-pass:** a by-hand option is something you can do, so auto-pass stops for it (question 3).

## 10. Tests

- **Coverage:** every built library card has a by-hand version, or is on a short list with a reason. The generated file matches a fresh run of the script.
- **The option rules:** for each row of the table in section 2, one test that the option is there, and one that it isn't. Include a card that the built version refuses for lack of a target.
- **Off means unchanged:** with the switch off, or never used, the options are the same as today's for the fuzz decks.
- **Permanents:** for each built permanent, the entry from a by-hand play equals the entry from a built play.
- **No double effects:** a by-hand action applies nothing until its player uses a tool.
- **Limits:** a by-hand play uses up the built version's once-per-game limit, and the reverse. A by-hand copy contests a built one.
- **The switch:** replay across on and off, an old save, undo just after the switch, off during an open window, and a forged command from a guest.
- **Bots and hints:** neither is ever offered a by-hand play. The fuzz turns the switch on, with a walker that answers the window.
- **Speed:** run `npm run bench` with the switch on, because every hand card is asked twice.

## 11. Build steps

Keep the switch out of Settings until step 6 is done, so that it covers every built card when players first see it.

| Step | Work | Model |
| --- | --- | --- |
| 1 | The command, the state field, the event, the registry change, replay, and undo | Opus |
| 2 | The script, the generated file, and its test | Sonnet |
| 3 | The wrapper, the `Record` of hooks, and one-shot cards outside combat | Opus |
| 4 | Cards that stay in play | Opus |
| 5 | Combat cards, and cards with two types | Opus |
| 6 | Bespoke cards, and the coverage list | Opus |
| 7 | Bots, hints, and the reasons for refused cards | Sonnet |
| 8 | The Settings switch, the card menu, the log, the header, and **How to Play** | Sonnet |
| 9 | Fuzz and bench runs | Haiku |
| 10 | Code review, then the updates in section 13 | Opus, then Sonnet |

The largest risk is step 3. If the wrapper sends one hook to the wrong version, an effect happens twice or not at all, and a normal play of the same card could break too. The `Record` and the "off means unchanged" test are there to catch that.

## 12. Questions for the owner

The owner chose the recommended answer to all four (December 28, 2026).

1. **Some built cards have text that the hand tools can't do,** such as a strike with a special effect. Should they still get the by-hand option? *Recommended: yes. The window names the text that you can't apply. The built version is still there, and without this, most combat cards would have no by-hand option.*
2. **After you play a permanent by hand, should it also have a "use by hand" button?** *Recommended: no. It runs as built, and a second way to use the same ability could give you its effect twice. The cost is that hand play can't fix a permanent that works wrong once it's in play.*
3. **With the switch on, auto-pass stops more often,** because more cards have something to offer. Is that right? *Recommended: yes. It follows your rule that a player is never skipped. "Don't wait on these cards" already lets you silence a card.*
4. **Should the switch start off in every new game?** *Recommended: yes. It's a way around a bug, and a table shouldn't find it on by surprise.*

## 13. What changes in the other docs

Make these edits when the feature is built, not before.

### `docs/decisions.md`, Hand play

| Entry | Change |
| --- | --- |
| "Any card" tables fit the no-partial-cards rule | Keep the ruling. Say "an unbuilt card played by hand" is never called built, because a built card can now be played by hand and is still built |
| Only the card's player gets the hand tools, and bots hold built cards only | Add that bots never play a built card by hand |
| A lasting clause that loosens a rule or restricts an opponent is enforced, or the card is refused | Limit it to unbuilt cards, if the answer to question 1 is yes |
| Combat cards, any vampire, and allies are in | No change |
| New entry | The host's switch, its reason (a way around a bug in a built card), and the answers to section 12 |

"No partial cards" doesn't change. The pool is the same, and a card still joins only when it's whole.

### `docs/hand-play-design.md`

- **§0:** it says that Whole cards only tables "play exactly as they do today". Add "unless the host turns on hand play for built cards", and link here.
- **§3:** it puts the setting in `GameSetup` because it changes the rules. Say that this switch is a logged command for the same reason, because it can change during a game.
- **§4:** add that `botOptions` also drops by-hand plays of built cards.
- **§5:** add the generated file as the source for built cards.

### Other files

- **`src/engine/CLAUDE.md`, Seams:** `registryFor` also wraps built handlers, and the engine can ask for a new registry during a game.
- **`src/cards/CLAUDE.md`:** add `src/cards/hand-built.json` to the generated files, and say that a bespoke card needs a short by-hand spec.
- **`docs/status/hand-play.md`:** the status and what's next.
