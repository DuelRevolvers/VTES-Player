# Merging an advanced vampire played by hand

Status: APPROVED by the owner (December 24, 2026), with the recommended answer to each question in section 7. BUILT on December 24, 2026, all five steps. Section 8 lists what differs from the plan. Where this document says "today" or "needs", it means the code before that.

## Summary

- **The merge rule stays as it is.** `mergePartner` asks whether the advanced card's handler declares `merged`. A hand-played advanced vampire gets a handler too, so it can declare `merged` when its `[MERGED]` line can be played. Built advanced vampires don't change.
- **The engine reads only the sect and the title,** and only from an exact pattern. The player applies the rest of the line in the card's existing hand window. Five cards need a small engine rule instead.
- **A line that can't be played refuses the merge, not the card.** The vampire is still dealt as a plain one, as it is today, and the table says why it can't merge.
- **The result:** of the 39 hand-played advanced vampires whose base can be in the same deck, 36 can merge and three can't.
- **One fix is needed first.** Today, a hand-played base card that joins an advanced card already in play loses its hand tools (section 3).
- **The owner approved the recommended answers** to the three questions in section 7. The first changes a merge rule that's already built.

## 1. Which pairs can merge

The counts come from a script that ran `handVampireDef` over `src/cards/catalog.json` on December 24, 2026.

| Advanced vampires | Count |
| --- | --- |
| In the catalog | 65 |
| Built (Jeremy MacNeil) | 1 |
| Dealt by hand today | 50 |
| Refused by hand play today | 14 |

Of the 50 that are dealt by hand, 11 have only a base card that hand play refuses, so both can't be in one deck. That leaves 39:

| Pair | Pairs in the catalog | Can merge under this design |
| --- | --- | --- |
| Hand-played advanced, hand-played base | 29 | 27 |
| Hand-played advanced, built base | 10 | 9 |
| Built advanced, hand-played base | 0 | The rule already allows it, and the fix in section 3 makes it work |
| Built advanced, built base | 1 | 1, with no change |

If a refused card becomes playable later, its pair follows with no extra work.

### What the `[MERGED]` lines do

Of the 65 cards, 52 print a `[MERGED]` line and 13 don't. A line can do more than one thing:

| The line gives | Cards |
| --- | --- |
| A sect | 8 |
| A title | 19 |
| Other text | 39 |
| Only a sect, a title, or both | 13 |

The 39 pairs sort into these groups:

| Group | Count | Cards | Merge |
| --- | --- | --- | --- |
| A. No line | 7 | Dylan, Hannibal, Jibade, Sela, Tusk, Xaviar, Yong-Sun | Yes |
| B. A sect or a title only | 9 | Boss Callihan, Danielle Diron, Dominique, Javier Montoya, Jessica, Maldavis, Sascha Vykos, Tegyrius (with his G6 base), Yazid Tamari | Yes, the engine applies all of it |
| C. Text that hand tools can apply, four with a title too | 15 | Al-Ashrad, Alan Sovereign, Alfred Benezri, Ambrogino Giovanni, Batsheva, Cesewayo, Dr. Julius Sutphen, Enzo Giovanni, Goratrix, Ivan Krenyenko, Kamiri, Marguerite Foccart, Melinda Galbraith, Quentin King III, Ramona | Yes |
| D. Text that needs a built rule | 2 | Appolonius (enter combat, and a title), Dancin' Dana (hand size in combat) | Yes, in step 4 |
| E. Discipline levels | 3 | Gengis, Louis Fortier, Maria Stone | Yes, in step 5 |
| F. Text with no tool and no rule | 3 | Sébastien Goulet (steals an ally or retainer), Sundown (forces a vampire to abstain), Zack North (aggravated hand strikes) | No |

In group C, the lines with a title are Al-Ashrad's, Alfred's, Dr. Julius's, and Melinda's. The other 11 are text only.

## 2. The sect, the title, and the text

### What the engine reads

A new function, `readMergedLine` in `src/ui/handcards.ts`, reads the line when the deck is made. `handVampireDef` drops the line today.

1. Take the opening of the line, up to its first period or colon. It counts as a sect and title only if every word is one of these: a sect, the card's own clan, a title that the engine has, or "of" and a city. "Assamite" counts as Banu Haqim, which is how the catalog names that clan.
2. Give a matching opening to `readCryptClause`, so that sects, titles, and cities are read in one place. If the line prints a title without a sect ("Baron of Chicago"), use the card's own sect to read it, but don't store that sect. An advanced vampire that changed sects in play must not be moved back by a title.
3. Treat everything else as text. Don't pass a whole line to `readCryptClause`: it reads a single sentence such as "+1 stealth." as a sect clause with no ability, and the text would be lost.
4. If the opening names a title but doesn't match exactly, refuse the merge. This catches Karsh ("Imperator (3 votes)") and Kemintiri ("3 votes (titled)"), whose titles the engine doesn't have.

The engine then does what it does for Jeremy MacNeil: the sect change first, then the title, with title contests (p. 18). `mergeResult`, `mergeInto`, and `mergeVampires` need no change for this. A title that doesn't fit the vampire's sect stays dormant (`effectiveTitle`, p. 39).

The player doesn't set a sect or a title with hand tools. A title carries votes, a city, and a contest, and no hand tool gives any of those.

### What the player applies

The text goes through the checks that `handVampireDef` already makes: loosening a rule, restricting an opponent, and effects with no tool. The decisions of December 4 and 6 stand (`docs/decisions.md`, "Hand play"). The results are as follows:

- **The checks pass:** the player applies the text in the hand window (group C).
- **The text fits a rule that built cards use:** the engine enforces it (groups D and E).
- **Anything else:** the merge is refused, with the reason (group F).

The checks need two additions, because these lines pass them today and shouldn't:

- "She has superior Spiritus [SPI]" gives a Discipline. The pattern in `NO_TOOL` catches "gets" and "level of", but not "has".
- "Make the damage from his hand strikes aggravated" has no tool. The aggravated tool works only in the window of a strike made by hand, and a vampire's own window isn't one.

Apply the second addition to `[MERGED]` lines only. Some plain vampires that are dealt by hand today, such as Basilia and Nizzam al-Latif, print the same effect. Whether to refuse them is a separate question.

### What the def and the handler hold

- `HandVampireDef.merged` holds what was read: `sect`, `title`, `city`, `ability`, and, for groups D and E, `rush`, `handSizeAura`, and `disciplines`.
- `HandVampireDef.mergeRefused` holds the reason when the merge is refused. An advanced vampire has exactly one of the two fields. One with no `[MERGED]` line has an empty `merged`.
- `handVampireHandler` in `src/cards/effects/handplay.ts` declares `merged` when the def has it. That's the whole gate, because the engine already asks `this.registry[name]?.merged`.

## 3. How the hand tools work on a merged vampire

Each card keeps its own entry in `attached`, under its own card's ID, as built merges do.

**The fix.** `handVampireHandler` compares the entry's ID with the vampire's ID, and a merged vampire keeps only the ID of the card that was in play first. The script confirmed the result: with the advanced card in play first, the base card offers no `ability:…:hand` option. These places must ask `isOwnCard`, and act on the vampire's ID instead of the entry's:

- `vampireOf`, which decides who may use the ability and the printed action
- The torpor ability (`torporToReady`): its check, its blood cost, and its move
- The window that opens as a combat begins (`entersCombat`)
- The two labels in `addHandUse` that tell "its ability" from another card's

`selfOf` is for allies, which never merge, so it doesn't change.

**What the player gets after a merge:**

- **Two uses, one for each card.** `useLatch` counts by card ID, so each card's text can be used once in each window. A printed action is also counted for each card (`grantedActionUses`).
- **The `[MERGED]` text is part of the advanced card's window.** Before the merge, the window isn't offered for that text. An advanced card with no other text, such as Quentin King III, gets a window only after the merge.
- **Traits on both cards count,** because `minionTags` reads both entries. Merged Yazid is a Black Hand Seraph, as his ruling says [LSJ 20031121-3].

**Whether the vampire is merged is always asked, never stored.** The handler checks that the entry's card is the `merged.advanced` card of the vampire it's on. So there's nothing to undo when the vampire leaves play:

| Event | Result |
| --- | --- |
| Burned | Two cards again, each in its owner's ash heap. If the advanced card comes back alone, its `[MERGED]` text is off. |
| Contested | One face-down card, with no hand options. It comes back whole, with its text on. If it's yielded, both cards burn. |
| Stolen or borrowed | The vampire moves whole. The new controller gets both windows, because they follow `m.controller`. A bot that takes it gets neither (`botOptions`). |
| Uncontrolled region | One card, with no hand options. It comes out merged. |

**Groups D and E.** Appolonius's enter-combat action is the built `rush`, offered only while he's merged. Dancin' Dana's hand size is the built `handSizeAura`, with a new `whileMerged` condition. For Discipline levels, `mergeVampires` emits the existing `DisciplineGained` event for each level, after `VampireMerged`. `mergeInto` keeps the printed Disciplines separately, so the levels go away when the two cards come apart.

## 4. What other players and saved games see

- **Before the merge, nothing new is sent.** The option goes only to the player who decides. The badge is drawn only for a card that the viewer can read. A def reaches a viewer only when its card's name is already in what they're sent (`handPlaySeenIn` in `src/engine/wire.ts`), and the new fields travel inside that def. So no other seat learns that a pair exists or that a merge was refused.
- **The merge is public.** `VampireMerged` is already public, with stand-in IDs for both cards. Other seats get both defs then, because both names are in the state.
- **The text's use is public,** as it is now: `HandToolUsed` names the card.
- **A merged vampire that goes face down** is built from its public fields, so it doesn't say that it's merged.
- **Saved games keep working.** A save holds its decks with their defs, and replays its commands. A game saved before this change has defs with no `merged` field, so its advanced vampires stay plain and its replay doesn't change. A new game made from the same deck list reads the cards again.

No new event type is needed.

## 5. What the player sees

- **The option:** the same **Merge** option on both cards, with the same price, capacity, sect, and title.
- **The badges:** "merges: 4 transfers + 1 pool" on the uncontrolled card, and "merged" on the vampire. `secondCopyBadge` in `src/ui/render.ts` asks `isBuiltCard`, so it needs a new question in `src/ui/cardinfo.ts`, `canMerge`: built, or a hand card whose def has `merged`. `rememberHandCards` carries that flag and the reason.
- **A refused merge:** the badge still says "already in play", and its tooltip gives the reason. For example: "These two can't merge here, because forcing a vampire to abstain has no tool yet."
- **The hand window:** for an advanced vampire, a line says whether its `[MERGED]` text applies now.
- **The deck builder's caution** in `src/ui/deckbuild.ts` has three endings:

| Advanced card | Ending |
| --- | --- |
| Built, or hand-played with `merged` | "With one in play, you can merge the other with it for 4 transfers and 1 pool (p. 37)." |
| Hand-played, with a refused merge | "Here they can't merge, because REASON." |
| Not playable here at all | "The advanced card can't be played here yet." Today this case wrongly says that it's played by hand. |

Bots never hold hand-played cards. If a bot takes over a player's seat, it can take the merge, as it can any engine move, but it can't use the text.

## 6. Building it

### Steps

Each step ends with `npm run check`. The size is medium: about eight source files, with most of the work in the reader and its tests.

1. **The fix** in section 3, and the base card's title (question 1).
2. **The reader** and the def fields, with no change to the table yet.
3. **The merge** for groups A, B, and C: the handler, the badges, the window's line, and the caution. This allows 31 pairs.
4. **Group D:** two more pairs.
5. **Group E:** three more pairs.

### Tests

- **The reader:** a table with the expected result for all 52 `[MERGED]` lines, written by hand from the cards. A changed or new line fails until somebody reads it. Include "+1 stealth." and "Baron of Chicago" (no sect stored).
- **The merge:** each kind of pair, in both directions. A hand-played base with a built advanced card uses a test handler, because no real pair exists. A refused pair offers no merge and is still dealt.
- **The text:** offered after the merge and not before, once in each window for each card, in both directions. After a burn, a contest, and a theft, check who has it.
- **Titles:** the votes, a contest for the city, and an advanced card that changed sects before the merge.
- **Hidden information:** another seat gets no def, badge, option, or reason before the merge, and gets both defs after it.
- **Saves:** a game with old defs replays the same way.
- **The table:** the badges, the refused reason, and the three endings of the caution. The existing Gengis test in `tests/ui/deckbuild.test.ts` changes.
- **Fuzz:** a table in `tests/engine/hand-play-fuzz.test.ts` with a hand-played pair that merges.

### Risks

- **A line is read wrongly.** This is the biggest risk, because a wrong title changes votes without anybody noticing. The exact pattern, the refusal, and the table of all 52 lines are there to prevent it. The catalog can't check these titles, because its `title` field holds only the unmerged one.
- **An ID comparison is missed,** and one card's text goes dead or is offered twice. The tests in both directions cover this.
- **The player forgets a lasting bonus** such as "+1 strength". That's how every hand-played vampire works today.

### Docs that change when it's built

- `docs/decisions.md`: the entry about advanced vampires played by hand points here, and says that the design is approved.
- `docs/status/hand-play.md`: what's built, and the three refused merges.
- `docs/hand-play-design.md`: §9.5, question 6 and fault 8, which say that there's no merge.
- `docs/anarchs-design.md` §8.8: the last reading to confirm, the "Title" row if question 1 is approved, and the sentence that says a hand-played advanced vampire is a plain one.
- `docs/card-primitives.md`: the `merged` row, if it gains `disciplines`.

## 7. Questions for the owner, all answered as recommended

1. **Does a base card's title still apply after a merge, if the advanced card and its `[MERGED]` line give no title?** The built rule says no: `mergeInto` drops it. Page 37 says that "the text on the base card still applies", and that the advanced card wins only where the two conflict. A title is printed in the card's text, and page 40 describes the votes of Independent vampires "as listed on card text". No ruling in `src/cards/rulings.json` settles it. Two pairs depend on it: Quentin King III would stay Prince of Boston, and Ambrogino Giovanni would keep his 1 vote. No built pair changes. **RECOMMENDED: yes, the title applies,** in both directions, unless the vampire already has another title.
2. **When a `[MERGED]` line can't be played, should the merge be refused, or the whole card?** This affects Sébastien Goulet, Sundown, and Zack North. **RECOMMENDED: refuse only the merge.** The three cards stay playable as they are today, and the table gives the reason. Refusing the cards would take them out of decks that use them now.
3. **Should groups D and E be built too?** They're five cards, and each needs a small engine rule that only works while the vampire is merged. **RECOMMENDED: yes.** Otherwise their merges are refused, and two of the five, Gengis and Louis Fortier, have base cards that are already built.

## 8. As built (December 24, 2026)

The 39 pairs sort into the groups in section 1, with no changes. These parts differ from the plan:

- **`mergeResult` and `mergeInto` did change,** for the base card's title. `mergeResult` now returns the title that the merge gives, from whichever card, and `mergeVampires` grants it with `TitleGranted`. The old title stays until then, so that "If Sela becomes an archbishop" can see what the title was before.
- **`mergeResult` also returns the Discipline levels** of the `[MERGED]` line.
- **The check for "has superior" applies only to `[MERGED]` lines.** In the shared list, it would have refused two equipment cards that are dealt today, Changeling Skin Mask and Drum of Xipe Totec.
- **Three more refusals for `[MERGED]` lines.** The first two are a change of capacity (Tariq and Valerius, whom hand play refuses anyway) and a trait taken away ("becomes non-"). The third is a second granted action or hand-size rule on one card. No card prints that today.
- **The labels in the hand window** say "its advanced card's ability" or "its base card's ability" on a merged vampire, because both cards can have one.

### The title rule in full

The title comes from the `[MERGED]` line. If the line has none, it's the advanced card's printed title, and if there isn't one, the base card's. The rules decide the rest:

| Case | Result |
| --- | --- |
| The base card's title was yielded, lost, or replaced in play | The merge doesn't give it back, in either direction. A yielded title is gone "for the remainder of the game" (p. 18), and a vampire that gains a title loses the first one (p. 39). |
| The vampire lost it, and then went to the uncontrolled region | It's still lost, because the vampire remembers it there [LSJ 20010809-3]. |
| The advanced card printed a title, and lost it | The merge doesn't give it back, and the base card's title doesn't take its place, because the advanced card has precedence (p. 37). |
| The base card's title is contested as the advanced card joins | The contest goes on, unless the merge gives another title. |
| The advanced card in play has another title from play | That title stays. If it's contested (p. 18) or dormant [ANK 20190211], the base card's title replaces it, but only if it fits the vampire's sect. |
| The title doesn't fit the merged vampire's sect | The vampire has it, and it does nothing (p. 39). |
| The merged vampire burns | Each card is as printed again, title included. |
