# Ready-only audit: one gate for vampire abilities

Status: **WITHDRAWN (0.11.89, 2026-11-29).** The owner ruled that this
should not be a house rule: follow the real rules, and decide only where
they are ambiguous. They aren't, so nothing in §2–§5 is built.

## The real rule (0.11.89)

- **A vampire's abilities work in torpor, active and passive.** The
  general ruling is [LSJ 20011022], cited on 68 crypt cards in the KRCG
  rulings ("The ability can be used when in torpor"; "The passive ability
  applies even if the vampire is in torpor"). No ruling in the snapshot
  says the opposite.
- **What torpor DOES bar is the rulebook's list**, and the engine already
  enforces it through the rules themselves:
  - No action except leave torpor; action modifiers only during their own
    actions (p. 34).
  - No blocks, and no reaction cards (p. 34).
  - No votes or ballots (p. 34).
  - No title contests: "Only ready vampires can contest titles. Vampires
    in torpor must yield during the unlock phase" (p. 18).
  - No combat (p. 23), and a master that needs a ready minion (p. 10).
- A card that prints "ready" or "unlocked" keeps its own gate (Carmelita
  Neillson, Ashur-uballit, Huldu).

The five clauses built to the house rule in waves 119–122, re-read:

| Card | Was | Now |
| --- | --- | --- |
| Epikasta Rigatos | off in torpor | **works** — gate removed |
| Gotsdam (`barsFrenzyCards`) | off in torpor | **works** — gate removed |
| Rafael de Corazon, Hardestadt (`forcesTitleYield`) | off in torpor | **works** — gate removed |
| Gustav Breidenstein | off in torpor | unchanged: his +5 votes are votes (p. 34) |
| Vasily (`titleContestBloodCost`) | off in torpor | unchanged: a torpid vampire can't contest (p. 18) |

A torpid Rafael still forces a rival to yield, and still yields his OWN
contest in his own unlock phase (p. 18), so whichever unlock phase comes
first settles the title.

The rest of this file is the withdrawn design, kept for the record.

## 0. The rulings this enforces

> A vampire's abilities work only while the vampire is ready, unless the
> card says the ability works while the vampire is elsewhere.
> (owner, 2026-11-13, `first-blood-tremere-design.md` §0)

> If a card specifically goes against a previously built ruling, go with
> what the card says. (owner, 2026-11-25, `first-blood-toreador-design.md`
> §0.1)

The second ruling sets the opt-out's scope: "what the card says" includes
the card's own RULINGS. Kateline Nadasdy's rulings let her use her ability
in torpor [ANK 20220705] [LSJ 20100705], so she is an opt-out even though
her printed text is silent.

The rulebook doesn't say this. Page 34 bars a vampire in torpor from
actions other than leaving torpor, blocks, reactions, and votes and
ballots, and p. 23 keeps them out of combat. It doesn't switch off card
text. This rule is a house rule on top, so the engine has nothing to
inherit and has to enforce it itself.

## 1. What the engine does today

There's **no central gate.** Each clause checks `isReady` itself, or it
doesn't:

- `isReady(m)` lives in `src/engine/state.ts`. It's false in torpor and
  while torpor is pending, because a vampire going to torpor has already
  left the ready region (`boons-design.md` §4). Locked is still ready.
- Some clauses check it because the card prints it: Carmelita Neillson,
  Ashur-uballit and Huldu. A text scan of the 284 pool vampires finds 15
  that mention "ready" or "torpor". The rest are silent, and under the
  ruling a silent card is ready-only.
- Many clauses are ready-only by accident, because the rule that uses
  them already excludes torpor: strength and press (no combat), bleed and
  stealth (no actions), and votes (p. 34). Those are correct today and
  stay correct.
- **The gap is everything else:** statics that change another card's
  numbers, auras over a clan, triggered hooks (master phase, unlock,
  "after a successful bleed against you"), and activated abilities used
  outside the vampire's own action. A torpid vampire's version of any of
  these works today.

### Where a vampire's text lives

A vampire's own card text rides on a **self-attached entry**: a
`PermanentInPlay` in `m.attached` whose card id equals the minion's id
(`PermanentEnteredPlay` with `attachedTo: play.card.id`, `engine.ts`).
Statics come from `compileCrypt`'s `permanentStatics`, and hooks and
abilities from the same `permanent` clauses an ally uses
(`crypt-wave-2.md` §1). That gives one test for "is this the vampire's own
text": `entry.card.id === m.id`. No new marker is needed.

The entries are read in three places, and each has to be classified:

| Reader | Calls (approx.) | What it decides |
| --- | --- | --- |
| `m.attached` loops in `derived.ts` | 50 | Statics: bleed, stealth, votes, costs, bars, hand size |
| `allEntries()` in `engine.ts` | 51 | Hooks and ability enumerators, and bookkeeping (burn, file, contest) |
| `.attached` reads in `compile.ts` and `cards.ts` | 75 | Clause-level checks and bespoke tails |

The counts are a grep, not an inventory. §4 step 1 replaces them with a
real one.

## 2. Proposal

### 2.1 One predicate

```ts
/** May this entry's text act now? Only a vampire's OWN text is gated:
 *  equipment, retainers and other cards on them are not the vampire's
 *  abilities. docs/ready-only-audit-design.md */
export function entryLive(m: MinionState, p: PermanentInPlay): boolean {
  if (p.card.id !== m.id) return true;   // not the vampire's own text
  if (isReady(m)) return true;
  return !!p.worksWhileNotReady;         // the card's own word (§2.3)
}
```

It goes in `state.ts` beside `isReady`, and nothing else spells the rule.

### 2.2 Two iterators, so bookkeeping can't be gated by mistake

Not every reader should skip a torpid vampire's text. Burning the
vampire, filing the entry, contesting, diablerie and the "after X goes to
torpor" trigger all need to see it. So the split is by PURPOSE:

- **`liveAttached(m)`** (in `derived.ts`) and **`liveEntries()`** (in
  `engine.ts`) filter through `entryLive`. Every ABILITY reader uses one
  of them: statics, auras, hook dispatch and option enumerators.
- **`m.attached`** and **`allEntries()`** stay as they are, for
  bookkeeping only. Each remaining direct read gets a one-line comment
  saying why it's bookkeeping.

The lessons in `CLAUDE.md` name this trap twice: "one question asked in
two places will drift", and "a hook that iterates `seat.permanents` does
not exist for attached cards". A structural test enforces the split
(§4 step 4).

### 2.3 The opt-out is data on the spec

The `CardSpec` gets a `worksWhileNotReady` field, compiled onto the entry
when the vampire enters play. It's denormalized, the `isMaster` treatment,
so the gate never has to look up a handler:

```ts
worksWhileNotReady?: { because: "text" | "ruling"; cite: string };
```

`cite` is the clause or the ruling id, such as `"ANK 20220705"`. A
registry test checks that every `"ruling"` cite appears in that card's
rulings in `data/vtes-raw.json`, and every `"text"` cite in its printed
text. An opt-out can't be invented without a source.

The field is per CARD, not per clause. No pool vampire yet has one
ability that works in torpor and another that doesn't. If one turns up,
the field moves to the clause, and the doc says so then.

### 2.4 What the gate doesn't touch

These aren't abilities. They're what the card IS, so the gate leaves them
on (§5 Q1 confirms the list):

- Clan, sect, title, capacity, group and disciplines
- Printed keywords that describe the card: unique, Scarce, Sterile,
  Slave, Red List, Black Hand, Seraph and Flight

A torpid prince is still a prince for Praxis Seizure, and a torpid
vampire's disciplines still count for a card that asks about them.

## 3. Known cards

These are from the 284 pool vampires that mention "ready" or "torpor".
The audit's inventory (§4 step 1) replaces this list with the full set.

| Vampire | Text | Reading |
| --- | --- | --- |
| Kateline Nadasdy | Silent; rulings allow torpor | **Opt-out, ruling** |
| Thomas De Lutrius | "Burn 1 pool after Thomas goes to torpor." | **Opt-out, text** (§5 Q3) |
| Carmelita, Ashur-uballit, Huldu, Parijat, Nonu Dis, Sreelekha, Mora, Ilonka, Aemilius, Anja, Tommaso, Roger de Camden | Print "if/while … is ready" | Gated already. The central gate agrees with them. |
| Doc Martina | Rescue costs her less | She's the rescuer, so she's ready. No change. |
| Cedrick Calhoun | Goes to torpor after his referendum fails | A consequence, not something he does in torpor. No change. |

## 4. Build plan

The work is two waves, because the hooks are a larger change than the
statics.

1. **Inventory (no behaviour change).** A script lists every pool
   vampire with an implementation: its clause kinds, its bespoke tail (if
   any), and what its text and rulings say about ready or torpor. The
   table goes into this doc as §A, generated.
2. **Wave 1: statics and auras.** Add `entryLive` and `liveAttached`.
   Re-point the `derived.ts` readers. Add `worksWhileNotReady` and the two
   opt-outs.
3. **Wave 2: hooks and abilities.** Add `liveEntries()`, then classify
   each of the 51 `allEntries()` calls and re-point the ability ones.
   Audit every bespoke crypt tail in `cards.ts`, which can read the
   vampire by id without touching the entry. That's the "machinery
   documented as general" trap.
4. **Tests.** Each wave lands with the following tests:
   - A scenario per family: a static, an aura, a triggered hook, an
     activated ability, and an ability that fires in ANOTHER minion's
     combat (Huldu's shape). Each test asserts the ability works while
     the vampire is ready, and is gone while they're in torpor and while
     torpor is pending.
   - A positive for each opt-out: Kateline and Thomas.
   - A structural test: no ability reader in `derived.ts` or `engine.ts`
     loops `m.attached` or `allEntries()` directly unless the line is
     marked as bookkeeping.
   - The registry test on `worksWhileNotReady` cites (§2.3).
5. The four standing checks, plus the 120-seed fuzz once, because this
   changes what a torpid vampire's table looks like in every game.

Each wave bumps the version by 0.0.1 and gets a section in
`pool-widening-design.md` §6.

## 5. Questions for the owner

1. **Traits vs abilities.** Is §2.4's list right: clan, sect, title,
   capacity, group, disciplines, and the keywords unique, Scarce, Sterile,
   Slave, Red List, Black Hand, Seraph and Flight stay on in torpor, and
   everything else in the text box switches off? Infernal is left OFF the
   list on purpose: it's a cost paid during the unlock phase, which a
   torpid vampire still has. Say whether it's a trait (always on) or an
   ability (off in torpor).
2. **Drawbacks too?** The ruling says "abilities". This design reads it
   as the WHOLE text box, so a drawback switches off in torpor along with
   the benefits. The other reading keeps drawbacks on and switches off
   only the helpful parts, but that needs a judgement per clause about
   which is which, and no card prints that distinction.
   **Recommendation: the whole text box.**
3. **Abilities that only make sense in torpor.** Thomas De Lutrius burns
   pool "after Thomas goes to torpor". Some cards are about being rescued,
   diablerized or leaving torpor. None of them says "this works in torpor",
   but none can ever apply to a ready vampire. **Recommendation: treat
   these as the card's own word, so they're opt-outs with `because:
   "text"`.** The inventory lists each one for you to confirm.
4. **Equipment and retainers on a torpid vampire.** The ruling is about a
   vampire's abilities, so this design leaves cards ON the vampire alone.
   Page 34 and the combat rules already limit what they can do. Confirm
   that's the reading.
