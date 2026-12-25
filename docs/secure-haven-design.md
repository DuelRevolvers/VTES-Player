# Secure Haven and minions chosen later

Status: APPROVED by the owner (December 24, 2026), with the recommended answer to each question in section 5. BUILT on December 24, 2026. Section 7 lists what the plan left open. Where this document says "today", it means the code before that.

## Summary

- **A referendum's terms aren't protected.** This corrects the owner's answer from December 24, 2026, which rested on a wrong recommendation. The game already plays it this way, so nothing changes in code.
- **Three built cards change:** The Platinum Protocol, Break the Bonds, and Propaganda. Each one makes a player choose a minion as the action resolves, and none of them asks whether that minion can be the target.
- **The same bar covers every card that prints it.** Trophy: Safe Passage, Shadow Cloak, and Aggressive Corpse ask the same helper, `untargetableBy`.
- **Two bugs in the same code get fixed with it:** The Platinum Protocol chooses at the announcement, and Break the Bonds locks a minion without asking.

## 1. What the rules say

| Source | What it settles |
| --- | --- |
| Secure Haven | "This minion cannot be the target of other Methuselahs' actions." |
| Its ruling [LSJ 20031010] [LSJ 20090319] [ANK 20180907] | Choosing is targeting. Propaganda is named as an action that can't choose the minion. |
| Banishment's ruling [ANK 20221019-3] | Banishment "is not directed (eg. Secure Haven offers no protection)". In the same thread, Pascal Bertrand answered in 2012 that a vampire chosen in the terms isn't the target of the political action, because that action is undirected. |
| Glossary, "Target" (p. 44) | A target is affected by a card or effect "that is not a referendum". |
| The Platinum Protocol's ruling [ANK 20240706] [LSJ 20080608] | The minion that gets the counter is chosen as the action resolves. |
| Break the Bonds's ruling [ANK 20240706] | The prey needn't control a minion, and the target is chosen as the action resolves. |

The Banishment ruling names one card, but its reason covers every political action.

## 2. What changes in play

| Card | Today | After |
| --- | --- | --- |
| The Platinum Protocol [pro] | The player picks one of the **prey's** minions at the announcement. If the bleed is redirected, the counter still goes to the prey's minion. | The player picks as the bleed resolves, from the minions of the Methuselah who was bled. A protected minion isn't offered. |
| Break the Bonds [obf] | Any unlocked minion of the bleed's target can be locked. If there's only one, it's locked without asking. | A protected minion isn't offered. The player is always asked, because the card says "you can". |
| Propaganda [PRE] | The target Methuselah picks any ready unlocked minion they control. | They can't pick a protected one. |

- **When every minion is protected,** that part of the card does nothing. The card can still be played, and the bleed isn't affected. Break the Bonds's ruling supports this. No ruling covers the other two.
- **When one minion can be chosen,** The Platinum Protocol and Propaganda pick it without asking, because their text isn't optional.

## 3. What doesn't change

- **Referendum terms.** The audit traced every call to `untargetableBy` and `choosableMinions`, and none is in a referendum. Hand-played political cards don't ask it either.
- **Cards that choose at the announcement.** They already ask it.
- **Effects outside an action,** such as an unlock-phase effect (Baltimore Purge's ruling [PIB 20121028]).
- **Retainers, equipment, and other cards on the minion** [TOM 19951208-1].
- **The hand window.** For an unbuilt card, the player still applies what happens at resolution, so the game doesn't stop them from choosing a protected minion there. Political cards use the same window, so a bar there would wrongly protect referendum choices.

## 4. How to build it

1. Add one helper that lists the minions of a Methuselah that an action may choose as it resolves. It filters through `untargetableBy` with the acting seat, the acting minion, and the Disciplines that the card was played with. Shadow Cloak and Aggressive Corpse need the last two.
2. Use it for Break the Bonds (`lockTargetMinionOnBleed` and its `lockTarget` choice) and for Propaganda (`targetLocksOwnMinion` and its `lockOwnMinion` choice). The choice is asked after the action frame is gone, so carry what the helper needs in the choice's `params`.
3. Move The Platinum Protocol's pick from its play options to a choice at resolution.
4. Check how bots answer the new question, and score it if they pick badly. They must never put a counter on their own minion.

Tests cover each card with a protected minion, with every minion protected, and with a minion protected by Trophy: Safe Passage. They also cover a redirected Platinum Protocol, and they pin that Banishment can still choose a minion with Secure Haven.

**Saved games:** a save replays its choices. One in which The Platinum Protocol was played with [pro] would no longer load, and neither would one in which a protected minion was chosen, Break the Bonds locked the only minion without asking, or Propaganda asked about a single minion.

## 5. Questions for the owner

1. **Can a referendum's terms still choose a minion that has Secure Haven?** Recommended: yes. This replaces half of the earlier answer (section 1).
2. **Does Secure Haven protect against an action modifier that chooses a minion,** such as Seduction? Recommended: no, as the game plays it now. The card and its ruling both say "actions". The case for yes is that a modifier changes the action, and that choosing is targeting. No ruling settles it. It affects Seduction, The Sleeping Mind, Dominant Personality, Seeds of Terror, Approximation of Loyalty, Unleashing the Bestial Soul, Revelation of the Serpent, Under the Skin, Scalpel Tongue, and Telepathic Vote Counting.
3. **If every minion is protected, does that part of the card do nothing?** Recommended: yes, and the card stays playable.

## 6. Noticed, not part of this

Revelation of the Serpent says "can", but the game burns the 2 counters from the first minion that has them and never asks.

## 7. As built

- **The helper** is `choosableAsActionResolves` in `src/engine/derived.ts`. Compiled cards take their Disciplines from `disciplinesPlayedWith`, because a multi-Discipline card's combined mode has none of its own.
- **Protection is judged once,** as the action resolves. The question then drops only minions that have since left that Methuselah's control or, for the two lock cards, been locked.
- **A bleed that takes the last pool:** the question still comes first, because the engine ousts after choices.
- **Propaganda's lock** doesn't need a bleed of 1 or more, because its text doesn't ask for one.
- **Bots** score both questions through the `hinders` param. They lock the best blocker, put the counter on the minion with the fewest left to its capacity, and never pick their own.
- **Tests:** `tests/cards/secure-haven-later-choices.test.ts`. Removing the bar for any of the three cards fails at least five of them.
