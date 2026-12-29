# Card status

What's next for building cards. Update this file in place. The history of each wave is in `docs/pool-widening-design.md` §6, and how to build a wave is in `src/cards/CLAUDE.md`.

## Next

**Bundle L, three Heirs to the Blood decks, is next, but it's on hold:** Salubri antitribu, Samedi, and Gargoyles. The owner stopped its waves on December 29, 2026, so don't start one until they say so. The owner asked for the rest of the precons, 18 decks in six bundles, in the order in `docs/precon-bundles-plan.md` §6.

Bundles A to K are finished. Bundle K, the four Laibon decks, was the last (December 29, 2026; `docs/laibon-design.md` §8). All four decks are whole. Bundle H, Anarchs, built the merge of a base and an advanced vampire (§8.8), so an advanced vampire can now join the pool when its own text and its `[MERGED]` line are built.

One known engine gap needs a design: some hand size changes don't make anyone draw or discard, such as a vampire with a "while ready" bonus going to torpor or burning (Christanius Lionel, Carmelita Neillson, Nangila Were). Seed 28 of the Sabbat clans fuzz table fails for this reason, so that table leaves it out. So does seed 4 of `LAIBON`, from Nangila Were. Building more cards changes the games, so other seeds can meet the gap later (`docs/held-hand-size-design.md` §9).

The prisci vote as one block of 3, decided by their ballots (`docs/ballots-design.md` §2).

## Approved, not built

Nothing.

## Known bugs, not approved to fix

- Marchesa Liliana removes the top seven cards of your ash heap instead of letting you choose them. An ash heap has no order [LSJ 20090710].
- Revelation of the Serpent burns the 2 counters without asking and picks the minion itself, though the card says "can".
- The `actionBurnBloodOrDamage` effect can't choose the acting minion's own retainers.
- Hand play treats the actions that others take on Mary Johnson, Olga Triminov, and Maldavis as those vampires' own.
- Vast Wealth leaves equipment that its finder can't afford in the library, although paying for it isn't optional [RTR 19941109].
- Redeem the Lost Soul and a hand-played Possession treat a library card that became a vampire (The Embrace) as a vampire in an ash heap. It isn't one [LSJ 20020115].
- Open War's fund and Maabara's move to the library don't need or spend the master phase action that both cards print.
- Storage Annex takes a card from your hand, and you don't draw to replace it (p. 7). It's in Sabbat War's Brujah antitribu deck, so a fuzz table with that deck fails.
- The Anarch Free Press, Kumpania, Gather, and Pit of Contemplation count as locations, but their text doesn't call them that.
- Blood Fury doesn't stop prevention that recurs each round, such as Tranquility Shield's.
- AK-47's additional strike ignores the limit of one limited strike (p. 30). Each strike with the gun gives another, so a round can go on without end.
- Uncontrolled Impulse counts Elen Kamjian's mandatory bleed as non-mandatory, and doesn't count action cards or granted actions.
- When Go-getter continues a blocked diablerie, the victim isn't burned.
- The extra blood hunt votes from Cloak of Blood stay on a diablerist who can't be hunted (Archon), so they could count in a later hunt. Found by reading the code, and not confirmed by a test.
- Communal Haven: Cathedral moves only one thing for each lock (`docs/red-list-design.md` §7). `src/cards/effects/pairmoves.ts` would make the fix small.
- Libertas prints "an Anarch", but only your own can be chosen.
- One minion can play two copies of the same action modifier or reaction in one action (p. 12): superior Hide the Mind and basic Approximation of Loyalty are offered again. Reproduced with two copies in hand.
- Organized Resistance is refused to an unlocked baron, though "usable by a locked baron" only adds locked ones. Found by reading the code, and not confirmed by a test.
- Expulsion and Corruption's Purge seem to ask for their title on any vampire you control (`requiresControlledTitle`), though a minion card's requirement is on the vampire that plays it. Found by comparing the specs with the card text, and not confirmed by a test.
- Monstrous Form and Touch of Valeren played in combat cost nothing, and the card ends in no zone, because `compileActionOrCombat` leaves `isActionCard` true. Neither has a by-hand version until this is fixed (`misfiled` in `src/cards/effects/byhand.ts`).
- Break the Bonds loses its [ani] +1 bleed when it is also played with [obf] or [pre]. With [pre] and another Discipline, it is not offered while your uncontrolled region is empty.
- Contesting a built title card, such as Regent or a Praxis Seizure, seems to cost 1 pool instead of 1 blood from the vampire (p. 18). Found by reading the code, and not confirmed by a test (`docs/laibon-design.md` §7).
- A title card that wins its contest comes back without its city, so a later prince of that city doesn't contest it. `turnContestedDown` in `src/engine/engine.ts` doesn't save the city. Confirmed by a test in the K6 review, and older than K6.
- When a Methuselah is ousted, the master cards that they control on other Methuselahs' minions stay in play, though they should leave the game (pp. 10 and 37). Shown with Haven Uncovered in the K7 review, and older than K7.
- A vampire that can't play reaction cards seems to be offered the ones played as a referendum fails (Political Backlash), because that window in `src/cards/effects/compile.ts` doesn't read `reactionsBarred`. K7 fixed the polling step. Found by reading the code, and not confirmed by a test.
- After Yawp Court's combat, the referendum is called even if the acting vampire is in torpor. None should be [LSJ 20060902]. Confirmed by a test in the K8 review, and older than K8.
- Bureaucratic Overload doesn't tax a political action that a card in play grants. The card has no rulings. Found in the K8 review, and older than K8.
- One bot decision can list the same action's options again and again: Harass about 214 times, with 2.17 million options built for 10,130 offered. The slowest position found took about 220 seconds. General fuzz seeds 4 and 88 meet it, so `npm run check` takes about 19 minutes. Older than K8.
- Szlachta Bodyguard's burn is offered during a block attempt, which [ANK 20260316] forbids.
- Tranquility Shield doesn't cancel the strength from Rage of Apedemak. From the code, the hand size stays too.
- The Louvre, Paris can lock a minion that is attempting to block, and the attempt goes on, though it should fail [LSJ 20010702]. Found by reading the code, and not confirmed by a test.
- Effects on "cards that require" a Discipline miss Hide the Mind and The Platinum Protocol, because their `requiresDisciplines` is empty. Filling it changes their costs and bars.
- Bots choose between a card's basic and superior at random when both cost the same (Rage of Apedemak, the Devil-Channels).
- A vampire in torpor that moves to the uncontrolled region and is influenced out again is still in torpor, because `VampireEnteredPlay` doesn't clear `inTorpor` or Rowan Ring's mark. Shown with emitted events, not with a card. Pit of Contemplation looks able to cause it.

Older ones are in `docs/anarchs-design.md` §7.

## Waiting on the owner

- Does a burned vampire count toward Shroud of Decay's "7 cards"? The game counts only library cards for it, but it counts burned vampires for Marchesa Liliana. Recommended: yes, it counts, because The Gate of Acheron says "library card" and these two say "cards".
- Whether to fix the known bugs.
