# Playing built cards by hand

Status: BUILT (approved by the owner December 28, 2026, with the recommended answer to every question in section 12). For how hand play works today, see `docs/hand-play-design.md`.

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

### As built (step 3)

- **`noHandPlay` in `src/cards/effects/byhand.ts` says which cards have no by-hand option,** with the reason. Section 10 has the list.
- **A rush keeps its target check.** "Enter combat with a locked minion" needs a locked minion, because the combat is the action and no hand tool starts one. The engine also gives the printed maneuver and press. The window opens as the combat begins, and names anything else that the card adds.
- **A bleed keeps its base bleed,** as a bleed by an unbuilt card does. The card's bonus is the player's to add.
- **Timing that the built card keeps inside an effect still counts,** such as "only usable if a minion attempts to block" on Crocodile's Tongue. `timingOf` and `GATES` list these effects.
- **A bar on a card's target can't be enforced,** because the player chooses the target with the tools. Martinelli's Ring ("the bearer cannot be the target of cards requiring Malkavian…") is the example.

### As built (step 5)

- **A combat line's window and limits are the built line's.** The by-hand line keeps the built effects in `handCombat.builtCard.line`, and `asBuiltLine` in `compile.ts` reads them wherever the engine asks when, or how often, the line can be played. Examples are "only usable at long range", "not usable on the first round", and one ammo card on a gun each combat.
- **These checks are dropped, because they ask what the effect would do:** the choice of a weapon, a retainer, or a card; blood that the effect burns, apart from the card's cost; and whether a target is a legal one. X is still chosen and paid when it's the card's cost, as on Hidden Strength.
- **A press by hand is one option.** Its player chooses to continue or to end when they spend it, and the built card's two options become the same credit.
- **A prevention card still needs damage that it could prevent,** because that's when the window opens. Damage that cards requiring Fortitude can't prevent stays barred to both versions.
- **The frenzy `[REFLEX]` lines have the option,** in the as-played window of a frenzy card that's played on the vampire.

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

The definitions therefore add nothing to the game state, the saves, or the messages to guests. The state gains one small field. The file adds about 230 KB to the site, or 30 KB compressed.

This is different from an unbuilt card, whose definition travels with the deck because the site has no other copy at the table. A built card's rules already come from the site and not from the save, and its by-hand version works the same way. Putting the definitions in each deck was the other choice. It would make every save larger, and a game already in progress could never turn the switch on.

### As built (step 3)

- **`hand-built.json` also has `cantDo`,** the text of each one-shot card that the tools can't do, for each printed line. The window carries the text for the line that was played in `params.cantDo`, and keeps it after each tool. A later step draws it.
- **What the engine applies for an unbuilt card, it doesn't apply here.** That's a block bar, a bar on reactions, and a card found or played by the engine (Seduction, Goblinism, Jack of Both Sides). It would be a second copy of the built effect. The player does it with the tools, or the window names it.
- **Some facts come from the built card even when the readers read it:** which lines are frenzies or wakes, the action's tags, and "[ani] or [cel]". The readers keep only the first icon of an "or" line. No unbuilt card prints one, so the readers didn't change.
- **A limit on one line of a card comes from the built rule,** because it counts plays by variant. Only Veil the Legions has one.
- **A by-hand hunt (Psychophagia) doesn't count as a successful hunt** for cards that ask about one, because the engine doesn't know what it gained.

### As built (step 4)

- **A card that stays in play always uses its built handler or spec,** even if the readers read it, because the entry has to be the built one. So it isn't independent of a mistake in the built timing or requirements, as section 2 says a card from the readers is. A test compares the two sources and lists the few checks where they differ. In each, the built spec has what the card prints.

### As built (step 5)

- **Every combat card and every card with two types uses the built spec,** even if the readers read it. The engine asks combat questions line by line, such as whether a line is a strike or an aim, and the answers have to match the built line that was played. The cost is the same as for a card that stays in play: a mistake in the built timing or requirements is in the by-hand version too.
- **The readers still give the text that the tools can't do.** For a card with two types, each window names only the text of the type that was played, when the card prints an icon for it.
- **A strike that no tool can shape is a hand strike unless its player changes it.** The window names the printed strike. Coma is an example.

### As built (step 6)

- **`src/cards/effects/byhand-cards.ts` is source 3.** `BY_HAND_CARDS` has an entry for each card that the readers and the built spec don't cover, and `LEFT_OUT` has the cards that get none. A card built later with rules of its own needs an entry in one of the two, or the test in section 10 fails.
- **An entry is one of four things:** the built play, whole, for a card that only enters play; the built spec; a spec written out (Organized Resistance, The Platinum Protocol); or a few lines of code.
- **The code uses the built card's options where they check only what the card prints,** or where the play has to name a card or a vampire. The effect is always the hand window. As section 2 says, a mistake in those built checks is in the by-hand version too.
- **A cancel keeps its window and its target.** The window opens over the card being played, and the cancel tool cancels it. No tool gives back what the canceled card cost. Where the card prints "no cost is paid", its player gives it back with the blood and pool tools.
- **Two hand tools grew.** On Reform Body, **Torpor** replaces the burn that the card answers. On Vox Senis, the vote tool adds to its player's own votes, and not to a minion's, so its target is a seat ID.
- **A few lines have a window and no tool for their main effect,** such as Undead Persistence at basic. The card's other line works by hand, so the card stays in, and the window names the text (question 1).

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

### As built (step 3)

- **The wrapper also has the by-hand handler whole, as `byHand`.** Most hooks read the mark and dispatch by themselves. Where the engine reads a plain value, or asks whether a hook is there, it calls `playedVersion(handler, params)`. These hooks are `successUnlocksActor`, `beforeActionSuccess`, `referendumEffect`, and `referendumSeats`.
- **The `Record` is `HOOKS` in `byhand.ts`.** Besides the play, the printed card, and the card in play, it has a class for a word that's printed for each line, such as Frenzy. The built version answers those, for the line that was played.
- **`deckGatedWindows` lists both versions' windows only while the switch is on.** With it off, no window opens that didn't open before.
- **Delayed replacement stays the printed card's.** "Do not replace until after the action" isn't an effect that a player can apply.
- **`handDefOf` in `handplay.ts` is the one helper that finds a definition.**
- **`botOptions` is done.** It drops every by-hand play, and the batch runner now asks it too. Hints are left for step 7.

### As built (step 4)

- **For a card with one line that only enters play, the by-hand version is the built handler itself.** Only the mark, the variant, and the option ID differ. This also covers the cards whose entry is their own code, such as The Rack.
- **Vox Senis's by-hand variant is `hand-play`.** Its built play during a referendum already has the variant `hand`, and existing option IDs never change. `OWN_STEM` in `byhand.ts` holds this exception.
- **The engine needed no change.**

### As built (step 5)

- **`isStrikeCard`, `setsStrike`, `restrictsStrikeChoice`, and `cancelsAsPlayed` answer for the line that was played.** Cards that ask about a strike card or a grapple treat both versions the same. `ammoLoad` has no variant to go by, so it belongs to the printed card. The by-hand line puts its own load on the gun, and that load adds nothing.
- **The engine has one new operation, `maneuverWithChosenStrike`.** A strike card that's played for its maneuver opens its window first. Done holds the strike, makes the maneuver, and commits the player to that strike, as the built play does (p. 29). If the combat ends in the window, there's no maneuver and no strike.
- **The window stops the combat until Done,** so no strike, damage, or range step goes on underneath it.

## 5. Cards that stay in play

**Recommendation: a permanent played by hand runs as built.** The by-hand part ends when the card enters play. It enters through the built put-in-play path (`permanentEntry`, `attachOnSuccess`, `masterEntry`, `allyEntry`), so its abilities, statics, and triggers work.

The reasons are the following:

- **A hand-played shell would lose what already works.** You'd have to remember each +1 bleed, and the engine would stop enforcing it.
- **Other cards ask about it by name and tag.** "Burn a location" and "+1 bleed for each unique equipment" need the built entry.
- **One name would have two behaviors at one table.** Every hook would have to ask which kind of copy it has, and one that forgot would be a hard bug to find.

The limit is that hand play gets around a bug in playing a permanent, but not a bug in what it does afterward (question 2).

Some built entries need a choice that's made as the card is played, such as the Discipline for Infernal Pact. The by-hand option must ask the same question. If a test finds an entry that the by-hand play can't fill in, that card gets no by-hand option, and the test lists it with the reason.

### As built (step 4)

- **The entry does and asks what the built one does.** Examples are the ally that War Ghoul burns, X for Villein, the vampire for The Rack, and the terms and vote changes of a referendum that puts its card in play. Equipment that unlocks its minion when the action succeeds does that too.
- **Every other effect on the line is the player's.** The hand window opens, and the card enters as built. Blooding goes on the vampire, and the player adds the blood. King's Rising enters play, and the player gains the pool.
- **A line with nothing left to do opens no window.**
- **The rush of Monomancy runs as built,** with the choice to end the combat, because that choice decides whether the card enters play. So do the unlock and the block attempt of Dogged Pursuit at superior, because not blocking is what puts the card on the vampire.
- **Shadow Twin's target is named at announcement,** because the card goes on that minion. The player deals the damage (`namedOnly` on `actionDamageMinion`).
- **The window doesn't name a clause about "this card",** because the card in play does it.
- **What a card does to enter play runs as built too** (step 6). Stealing Years diablerizes and goes on the acting anarch. Extremis Boon asks for bids, and enters play only if somebody bids. Minor Boon, Lesser Boon, Major Boon, and Masquerade Endangered enter as the price, or the mark, of what they stop.

### As built (step 5)

- **A combat line that only places the card runs as the built one,** a strike included, and opens no window. Bonecraft and Wall of Filth are examples. A line that places the card and does more, such as Darkness Within at superior, enters as built and opens the window for the rest.
- **Blood Brother Ambush runs as built,** because becoming the ally that takes over the combat is how the card enters play.
- **The other cards that cancel a block and its combat open a window.** Clan Loyalty and Horrific Countenance name "cancel the block and combat", because no tool undoes a block. The player can end the combat, but the action doesn't continue.
- **Monstrous Form and Touch of Valeren have no by-hand option.** Each is both an action and a combat card. When the built version is played in combat, the engine treats it as an action: the cost isn't paid, and the card ends up in no zone. A by-hand play would share that fault. When the built play is fixed, `misfiled` can let them in, and a test fails to say so.

## 6. Unique, contested, and once-per-game checks

These need no new rules, because the card keeps its name and its instance ID:

- **Unique and contested:** `isUnique` is read from the wrapped handler, and the entry is the built one. A by-hand copy contests a built copy, and you can't play a second copy of your own (p. 17).
- **Once each turn or game:** the engine counts `CardPlayed` events by name. A by-hand play emits the same event, so either way of playing the card uses the limit for both. Events use `eventsPlayed`, also by name.
- **Once each combat or round, and once each action:** recorded by name in the engine's play path, which both versions use.
- **Cancels:** a by-hand play opens the same as-played window, so other players can cancel it as normal.

### As built (step 5)

- **Ammo and aim count across both versions.** A by-hand ammo card is the gun's one ammo card for that combat, and a by-hand aim card is that strike's one aim. Neither changes the strike: the player adds the effect with the tools.
- **A limit that's printed on one level counts plays at that level only,** of either version.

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

### As built (step 1)

These details were settled while building, and they replace the preceding text where they differ:

- **The registry function comes from `engineOn(state)`** in `src/ui/history.ts`, which `freshEngine` calls. The report viewer builds engines from a copied state, so it needs the function too. The function calls `registryFor`, which adds the wrapper. The comment on `registryFor` lists what the wrapper must do.
- **The wrapper must stay after the switch goes off.** An action or a window that's open by hand finishes by hand, so step 3 wraps whenever `handPlayBuilt` is present. Only the options depend on `on`.
- **A rewind sends the switch again only if it took the switch back.** A switch from before the moves that were undone stays where it was. Calling time, a draw, and a concession still count as steps, as before.
- **Undo is off when only the switch is left,** because there's no move to take back.
- **Restart turns the switch off.** A restart is a new game, and question 4 says that every new game starts with it off.
- **The setting it already has does nothing,** in the engine as well as in `setHandPlay`.
- **Whatever is being timed runs on.** The question on the table doesn't change, so a bot's pause, the pass clock, a used **Wait**, and a waiting auto-pass keep the time they had. If the switch gives a waiting seat something to play, its auto-pass is called off.
- **The report viewer counts the switch as a step,** and shows the setting as it was at each step.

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

### As built (step 6)

- **`dp()` keeps the reason.** By-hand options don't count when it fills `unplayable` and `modeRefusals`, so a card with only by-hand options is in `unplayable`, with the reason that it has when the switch is off. Such a card is both in `options` and in `unplayable`.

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

### As built (step 6): the coverage list

On December 28, 2026, 1,174 of the 1,190 built library cards have a by-hand version. A card with two types is counted once, under both.

| Type | One-shot | Stays in play | Left out |
| --- | --- | --- | --- |
| Action | 87 | 65 | 0 |
| Action Modifier | 97 | 7 | 2 |
| Ally | 0 | 56 | 0 |
| Combat | 173 | 19 | 1 |
| Equipment | 0 | 85 | 0 |
| Event | 0 | 22 | 0 |
| Master | 41 | 268 | 7 |
| Political Action | 51 | 70 | 1 |
| Reaction | 74 | 7 | 2 |
| Retainer | 0 | 32 | 0 |
| Action Modifier/Combat | 10 | 0 | 1 |
| Action Modifier/Reaction | 9 | 0 | 0 |
| Action/Combat | 0 | 0 | 2 |
| Combat/Reaction | 1 | 0 | 0 |
| **Total** | **543** | **631** | **16** |

These 16 cards have no by-hand version. `hand-play-built-registry.test.ts` pins the list and the reasons.

| Card | Reason |
| --- | --- |
| Absolution of the Diabolist | No hand tool cancels a blood hunt. |
| Amaranth | No hand tool commits diablerie. |
| Banishment | No hand tool moves a vampire in play to the uncontrolled region. |
| Disarming Presence | It locks each vampire as they vote, and its hand window closes before anybody votes. |
| Frenzy | No hand tool stops a vampire from using equipment or presses. |
| Golconda: Inner Peace | No hand tool removes a vampire in play from the game, and burning the vampire isn't the same. |
| Hostile Takeover | No hand tool gives a Methuselah control of another's vampire. |
| Kindred Coercion | No hand tool makes a vampire abstain or changes their votes. |
| Lay Low | No hand tool moves a vampire in play to the uncontrolled region. |
| Malkavian Time Auction | No hand tool gives a Methuselah control of another's card. |
| Monstrous Form | Played in combat, the built card costs nothing and disappears from the game, and a by-hand play would do the same. |
| On the Qui Vive | No hand tool wakes a minion. |
| Telepathic Vote Counting | No hand tool cancels a referendum or makes a vampire abstain. |
| Touch of Valeren | Played in combat, the built card costs nothing and disappears from the game, and a by-hand play would do the same. |
| Two Wrongs | No hand tool changes the target of a bleed. |
| Vox Domini | No hand tool makes a referendum fail. |

## 11. Build steps

**All ten steps are done** (December 28, 2026).

The switch stays out of Settings until step 6 is done, so that it covers every built card when players first see it.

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
