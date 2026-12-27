# Block Restrictions — Gate 3 (IMPLEMENTED)

Status: APPROVED — implementing (doc-per-gate; owner makes the scope calls).

## What this covers

Action modifiers that remove blockers from an action: "allies cannot
block this action", "the chosen vampire cannot block this action", and
(infrastructure) "titled/vampires cannot block". This is a filter on the
**block-eligibility generator**, not a new window. The restriction is
consulted when each non-acting seat is offered `block:<minion>` options, and
again of a block attempt that's under way when it arrives.

## A restriction that arrives during a block attempt

Action modifiers can also be played while a minion attempts to block. "If the
block attempt becomes illegal, the block attempt fails" [LSJ 20080326], so the
attempt of a minion that the card bars fails (December 26, 2026). Until then,
the restriction stopped only later attempts.

- **`mayBlock`** in `derived.ts` holds every bar on blocking. `mayAttemptBlock`
  asks it and the toll, as an attempt begins. `attemptBarred` in `engine.ts`
  asks `mayBlock` alone of the attempt under way.
- **It fails at once,** as the restriction resolves, so nobody is offered
  stealth or intercept for it. It's an ordinary failed attempt: the minion
  doesn't lock and can't attempt again, and the other minions still can.
- **What isn't asked again:** the lock, which Methuselahs may block, and a toll
  that was paid. A toll that arrives during an attempt has its own question
  (`docs/block-tax-design.md` §3).
- **Built cards that can do this:** Daring the Dawn, Invigorate [dom], Predator's
  Mastery [ABO], Visions of Gehenna, and Walk through Arcadia. The rest are
  played as the action is announced, or are action cards.
- **Not this rule:** Mask of a Thousand Faces, which isn't built, lets the
  attempt go on [LSJ 19990106]. Faceless Night bars nobody. It locks a minion
  whose attempt fails, for this reason too [LSJ 20081202].

## Mechanic

- `ActionFrame.blockRestrictions = { noAllies, noVampires, noTitled,
  cannotBlock: MinionId[] }` (new; initialized empty at every ActionFrame
  construction site).
- `blockOptions` skips a minion `m` when: `noAllies && m.kind==="ally"`,
  `noVampires && m.kind==="vampire"`, `noTitled && m` is a titled vampire,
  or `cannotBlock.includes(m.id)`.
- Op `restrictBlocking(who, chosen?)` sets the field on the current action.
- Primitive `blockRestriction { who: "allies"|"vampires"|"titled"|
  "chosen"; chosenScope?: "younger"|"any" }`. For `who:"chosen"` the
  compiler enumerates one option per eligible in-play vampire (all seats,
  excluding the acting minion; `younger` filters to capacity < the acting
  minion's), carrying the pick as the `target` param — same pattern as
  `redirectBleed`.

## Cards shipped

- **Visions of Gehenna** (102264, `[pre]` action modifier): basic — allies
  cannot block; superior — only during a bleed, as above +2 bleed
  (limited).
- **Seduction** (101712, `[dom]` action modifier): basic — choose a
  younger vampire, it cannot block; superior — choose any vampire.

## Deviations / notes

- Seduction's "Only usable as the action is announced" keeps it before any
  block is declared, so it never meets an attempt under way.
- Later waves built the cards that this gate left out: Slaughtering the Herd,
  Propaganda (`noTitled`), Beast Meld, Daring the Dawn (`noVampires`),
  Libertas, The Sleeping Mind, Invigorate, Dominant Personality, and Seeds of
  Terror.
