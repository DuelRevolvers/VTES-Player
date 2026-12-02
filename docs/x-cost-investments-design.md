# Wave 124 — X costs and investments

> Design doc, 2026-12-01. **Owner answered §6 on 2026-12-01; BUILT in
> 0.11.90.** §7 lists where the build differs from this draft.
> Source: owner answer 5 in `docs/commons-design.md` §5.1 ("Build Secret
> Horde now, and any other cards like it, if that is a reasonable
> number"). Card text and rulings are read from `data/vtes-raw.json`.

## 0. The wave

| Card | Type | Cost | Unfinished decks | Why it is here |
| --- | --- | --- | ---: | --- |
| Secret Horde | Master: investment | X pool | 4 | Owner answer 5 |
| Bounty | Master | X pool | 0 | The only other X-cost master that pays out of counters on itself |
| Swiss Cut | Master: unique investment | free | 0 | Grows each time an investment is played, so Secret Horde is its trigger |

Secret Horde is in four unfinished legacy precons: Nosferatu (Camarilla
Edition), Gangrel (Anarchs), Akunanse (Legacies of Blood) and Brujah
antitribu (Third Edition, plus its starter). Bounty and Swiss Cut are in
no precon. They join on the mechanic rule: "Cards outside those decks join
a wave only when they share its mechanic."

**Renumbering.** `docs/commons-design.md` called its damage wave 124 and
its torpor wave 125. They become **125** and **126**. This doc is wave 124
because the owner moved Secret Horde forward.

**Inert check.** None of the three filters on a clan, title, sect or
discipline, except Swiss Cut's "ready Giovanni" clause. §3.3 covers it.

## 1. What exists and what is new

**Exists:**
- `bloodStore` on a seat permanent: a start amount, a master-phase
  `cardToPool` offer and `burnWhenEmpty` (Short-Term Investment,
  Protracted Investment, Slave Auction).
- The `investment` tag. Wall Street Night already reads it.
- `onLeaveReady`, fired *before* a minion is burned or sent to torpor,
  with `how`.
- `onDiablerie`, fired before the victim is burned.
- The `CardPlayed` event, emitted at both play paths.
- `unique: true`.

**New:**
1. **An X pool cost chosen at play** (§2). No card in the pool has one.
2. **A store sized by X** (§2.3): Secret Horde's 2X blood and Bounty's
   X+1 counters.
3. **The combat a minion left, on `onLeaveReady`** (§3.2), so Bounty can
   pay the opposing controller.
4. **An `onCardPlayed` hook** (§3.3), so Swiss Cut can watch for
   investments.

## 2. X pool cost

### 2.1 The rule

Both cards print a cost of X. Two rulings, on both cards:
- "X can be zero, but not less than zero." [LSJ 20030502]
- Secret Horde only: "If put into play with no counters (X=0), it burns
  immediately." [LSJ 20070308]

**X is chosen when the card is played, and is part of its cost.** That
matters because a master can be cancelled as it is played. The rulebook
says a cancelled non-action card's "cost should be paid as normal"
(Important terms in the game, "Cancel a card"). So X has to be fixed and
paid *before* the cancel window, not asked afterwards in a choice frame.

### 2.2 The option

X rides on the play option as a param, the way a target does. The
enumerator offers one option per X, from 0 up to the most the seat can pay.
"The most it can pay" uses the engine's existing affordability rule: a card
whose pool cost equals your whole pool is not offered (`engine.ts`, the
`pool <= p.pool` check). So with 7 pool, X runs from 0 to 6. Cost
modifiers apply to the total through `priceOf`, like any other cost.

The option list can be long (one row per X). That is the price of fixing X
at play. A choice frame after the play would read better, but it is the
wrong rule (§2.1).

**Spec shape:** `poolCostX: true` on the `CardSpec`. `priceOf` takes the
chosen X from the option's params, so there is one pricing path, not a
second one for X cards. X is recorded on the entry in play (`entry.x`)
for anything that sizes from it.

### 2.3 Stores sized by X

- **Secret Horde:** `bloodStore.start: { perX: 2 }`.
- **Bounty:** `bloodStore.start: { perX: 1, plus: 1 }`. These are
  counters, not blood, but the store is the same counter on the card.

**The X = 0 burn** is a general rule, not a Secret Horde special case:
"Burn this card when it has no counters" holds the moment the card enters
play. `burnWhenEmpty` is checked today only when a counter is removed, so
it never runs at entry. The fix is to check it in the shared enter-play
path, so every `burnWhenEmpty` store with a start of 0 burns at once. The
build lists any other store in the pool that can start at 0, because each
one changes too. The test asserts that the X = 0 card still counted as
played (§3.3).

## 3. The cards

### 3.1 Secret Horde

> "Master: investment. Put this card in play and move 2X blood from the
> blood bank to this card. You may use a master phase action to move 1
> blood from this card to your pool. Burn this card when it has no
> counters."

Short-Term Investment's shape with `poolCostX` and `start: { perX: 2 }`.
Tagged `investment`, so Wall Street Night can raid it and Swiss Cut counts
it.

### 3.2 Bounty

> "Master. Put this card on any ready vampire and put X+1 counters on this
> card. If this vampire is sent to torpor in combat, the opposing minion's
> controller moves up to 2 counters from this card to his or her pool. If
> this vampire is burned in combat or by diablerie, the controller of the
> opposing minion or diablerist takes all of the counters from this card.
> Burn this card when it has no counters."

- **Target:** any ready vampire, any controller's, including your own.
- **Sent to torpor in combat:** the opposing minion's controller chooses
  to move 0, 1 or 2 counters (capped at what is left) to their pool. "Up
  to" makes it a choice: taking fewer keeps the bounty alive for a bigger
  payout if the vampire is burned later. The choice frame is raised for
  that seat.
- **Burned in combat:** the opposing minion's controller takes all
  counters into their pool.
- **Burned by diablerie:** the diablerist's controller takes all counters,
  from `onDiablerie`, which fires while the victim is still in play. The
  card then has no counters and burns, so the burn that follows pays
  nothing twice.
- **Burned or sent to torpor outside combat:** nothing happens.
- **Burn when empty:** after any payout that leaves 0 counters.

**The new hook piece.** Bounty sits on the vampire that leaves, so it has
to act *before* that vampire leaves play, which `onLeaveReady` does. But
`onLeaveReady` does not say which combat the vampire left, and
`onCombatLeave` fires only *after* the burn, when Bounty is already in the
ash heap. So `onLeaveReady`'s info gains `combat: { opponent, opponentSeat }
| null`, derived in the one place it is fired:
- from the live combat frame, when there is one;
- from `torporPending.other`, when a vampire that was GOING to torpor
  arrives after its combat ended (the Minor Boon window,
  `docs/boons-design.md` §4).

`opponentSeat` is captured as the seat, not looked up from the minion,
because the opponent can leave play in the same strike resolution. The
card says "the opposing minion's **controller**", and that Methuselah is
still owed.

### 3.3 Swiss Cut

> "Unique investment. Put this card in play with 2 blood. You can use a
> master phase action to move 1 blood from this card to your pool or to a
> ready Giovanni you control. After any Methuselah plays an investment
> card, add 1 blood to this card. Burn this card if it has no blood."

- A `bloodStore` with `start: 2`, `burnWhenEmpty` and two offers: the
  existing `cardToPool`, and a new `cardToMinion` filtered to a ready
  vampire of clan Giovanni you control.
- **The growth clause** needs a new hook, `onCardPlayed(entry, owner,
  info)`, fired from the `CardPlayed` emission. Swiss Cut adds 1 blood
  when the played card carries the `investment` tag, whoever played it.
- **A cancelled investment still counts.** The rulebook: "A cancelled card
  has no effect, but it is still considered played" (Important terms in
  the game, "Cancel a card"). Firing from `CardPlayed` gives that for
  free.
- **Does Swiss Cut count its own play?** This is question 1.

**The Giovanni clause is unreachable today.** The crypt has no Giovanni
vampire and no Hecata vampire: the raw data has 62 Giovanni and 18 Hecata,
and no group of either clan is open. The card is not inert, because its
pool payout and its growth both work. But one of its two payouts can never
be chosen until a Giovanni group opens. This is question 2. The clause is
still built and tested, on a fixture vampire whose `clan` is set to
Giovanni, as `makeMinion` allows.

**Hecata and Giovanni.** KRCG files them as two clans, and no ruling in
the data links them. The card names Giovanni, so the clause matches the
registry clan `Giovanni` only ("THE CARD'S OWN WORD WINS").

## 4. AI

No AI change is needed for the cards to play, but the heuristic would
otherwise take X options in offered order, which is X = 0.

- **X:** the policy takes the largest X that leaves the seat at or above
  its playstyle's `poolFloor` (`docs/ai-pool-preservation-design.md`).
  For Bounty, X is capped at 2, because Bounty pays someone else.
- **Bounty's target:** a vampire of the seat's prey or predator, never its
  own.
- **Bounty's "up to 2":** take all it may, unless the bounty vampire is
  already at 0 blood and wounded, where waiting for the burn pays more.

No strength claim. These are rules for the bot to look sensible, not
measured improvements.

## 5. Tests

`tests/cards/x-cost-investments.test.ts`:

1. Secret Horde offers X from 0 to pool − 1, and no more.
2. Secret Horde at X = 3 costs 3 pool and holds 6 blood. A master phase
   action moves 1 to the pool.
3. Secret Horde at X = 0 burns at once, costs nothing, and is still in the
   `CardPlayed` log.
4. A cancelled Secret Horde still costs X.
5. Bounty at X = 0 holds 1 counter. It is offered on every ready vampire,
   including the player's own, and on no vampire in torpor.
6. Bounty vampire sent to torpor by a strike: the opposing controller is
   offered 0, 1 or 2 and gets what they choose.
7. Bounty vampire burned by a strike: the opposing controller takes all.
8. Bounty vampire diablerized: the diablerist's controller takes all, and
   nothing is paid twice.
9. Bounty vampire burned outside combat: nobody gains pool.
10. Bounty vampire going to torpor through the Minor Boon window still
    pays the opponent captured when it went.
11. Swiss Cut starts with 2 blood and gains 1 when ANOTHER seat plays an
    investment, including a cancelled one.
12. Swiss Cut does not gain from a non-investment master (Slave Auction is
    the negative space of the tag).
13. Swiss Cut offers blood to a ready Giovanni fixture vampire, and not to
    a non-Giovanni vampire or to a Giovanni in torpor.
14. Swiss Cut is unique: a second copy is not offered while one is in
    play.

Plus the fuzz decks, `supported.json`, the registry and the card-status
doc, by "A WAVE".

## 6. Questions for the owner

1. **Does Swiss Cut count its own play?** "After any Methuselah plays an
   investment card, add 1 blood to this card." Swiss Cut is itself an
   investment, and it is in play once its own play resolves. There is no
   ruling. **The recommendation is no**: the card prints "Put this card in
   play with 2 blood", and counting itself would make that 3 every time.
2. **Admit Swiss Cut with its Giovanni payout unreachable?** The crypt has
   no Giovanni vampire, so only the pool payout can be chosen until a
   Giovanni group opens. The clause is built and tested either way. **The
   recommendation is to admit it**: it is not inert (it pays your pool and
   grows), unlike the seventeen whole-but-inert cards, which can do nothing
   at all.

**Owner answers, 2026-12-01:** (1) **No**: Swiss Cut does not count its
own play. (2) **Admit it**, with the Giovanni payout tested on a fixture.

## 7. As built (0.11.90)

- **The X = 0 burn is narrower than §2.3.** A `burnWhenEmpty` check at
  enter-play for every store would burn Powerbase: New York, which enters
  empty on purpose (`settleBloodStore`). Only a store sized by X burns at
  entry.
- **X is added to the printed price, not priced through `priceOf`.** It
  rides as `xPool` beside the printed cost, exactly as `xBlood` does, and
  the option's `cost` carries the total. A discount on a card whose printed
  cost is 0 therefore cannot lower X.
- **A refunding cancel gives X back.** `CardPlayFrame.paid.pool` includes
  X. It recorded the printed price only, so Sudden Reversal would have
  refunded none of it.
- **Bounty's AI target is any rival's vampire**, not only the prey or
  predator: the bot cannot tell who will bring the vampire down.
- **A rival seat's Swiss Cut is contested (p. 17)**, as any unique card
  is. No test asks whether a contested Swiss Cut still grows.
- **Giovanni is exempted by name** in `clan-vocabulary.test.ts`
  (`OWNER_ADMITTED`), and a second test fails the day a Giovanni vampire
  enters the pool, so the exemption is removed then.
- **17 tests**, not 14: Bounty's X-sized counts, its last-counter burn and
  the Minor Boon window each have their own case.
