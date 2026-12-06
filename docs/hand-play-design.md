# Playing unbuilt cards by hand

**Status:** design, nothing built. Written December 4, 2026. The owner
answered all five §10 questions on December 4, 2026. §6 (combat cards)
and §7 (unbuilt vampires) were written from those answers and wait for
owner review, because design docs get owner review before kernel code.
On December 5, 2026, the owner scheduled §9 steps 1 to 3 right after
`meialua-ideas-design.md` §4.6 is finished (0.12.30), ahead of Bundle C
wave 134. Steps 4 and 5 still wait on the review of §6 and §7.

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
  today.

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
| Directed or not | Your choice at announcement | Undirected gets +1 stealth (p. 22); directed names a seat |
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
- **A bot can be the TARGET** of a hand-played card. The player applies
  the effect, and the bot plays on from the state that results.
- **The AI must survive seeing one.** A hand-played card has no handler,
  and AI code that looks a card up by name could throw. This is an audit
  item for the build (§9, step 3).

## 5. Where a hand-played card's data comes from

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

**Advanced vampires** are allowed only if merging works from the def
alone. If it doesn't, the deck import refuses them with a reason. This
is checked at build time.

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

### The play count

Each browser counts which unbuilt cards were played by hand at its
tables, and which vampires from clans that aren't open were dealt, under
the key `vtes-hand-play-counts`. The `vtes-` prefix puts
it in backups (`backup-design.md`). The Deck Builder's card search shows
the count beside each unbuilt card, and can sort by it. The count then
helps pick the next card waves.

Profiles are local only (owner, 2026-09-04), so the count is too. It
measures your own tables, not everyone's.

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
