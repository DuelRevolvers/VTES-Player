# Owner decisions

Settled decisions and the reason for each. Don't reopen one unless the owner does. When a decision changes, edit its entry; don't add a second one. Rulings that live inside the engine are in `src/engine/CLAUDE.md`.

## Rules of the game

- **Order of precedence.** A card's own text and its own rulings come first, even over a general ruling that's already built (2026-11-25). Next come general rulings and the V5 rulebook. Card text beats the rulebook (the Golden Rule, p. 16). Source: `docs/first-blood-toreador-design.md` §0.1.
- **No house rules where the rules speak** (2026-11-29). The platform plays VTES as written, not a variant. An earlier "ready-only" house rule was rolled back because [LSJ 20011022] contradicted it (`docs/ready-only-audit-design.md`). Propose a house rule only when the rulings and the rulebook are both silent or contradictory, and say so.

### Readings the owner approved

All of these are from 2026-12-24.

- **An action is directed because of its target, not because of a printed Ⓓ.** It's directed if it targets another Methuselah, or a minion or card that they control (p. 25, and the glossary). This replaces the answer of 2026-12-13 for Pulled Fangs' burn action (`docs/tzimisce-design.md` §8.7).
- **A minion already attempting to block pays to carry on** when Tenebrous Form or a card like it is played, or resigns and pays nothing [LSJ 20031121-2] (`docs/lasombra-design.md` §8.3).
- **An action that The Kiss of Ra cancels was still performed** [ANK 20210124], so it counts for Forward Momentum. It never resolved, so it doesn't count for "after resolution" (`docs/anarchs-design.md` §8.7).
- **An advanced vampire played by hand can merge** (p. 37). This replaces the answer of 2026-12-06, which assumed that no merge rule existed (`docs/hand-play-design.md` §9.5). It's built, with the owner's three answers (`docs/hand-play-merge-design.md` §7): a base card's title still applies when the advanced card gives none, a `[MERGED]` line that can't be played refuses only the merge, and five vampires get small engine rules.
- **You can't bring out another copy of a vampire while yours is contested,** because you can't voluntarily contest a card with yourself (p. 17; `docs/anarchs-design.md` §8.1).
- **An Anarch ally lowers the cost of Become Anarch,** because page 24 says "Anarch", not "vampire". **A vampire that became Anarch stays Anarch in the uncontrolled region** (`docs/anarchs-design.md` §8.2).
- **Ira Rivers's extra draw comes as the card is played,** even if the card is replaced later (`docs/anarchs-design.md` §8.4). That is when its as-played window closes (`docs/replacement-timing-design.md` §3).
- **When a hand size bonus and a held replacement end together, you discard before you see the replacement,** because the bonus lasts for "this combat" and the replacement comes "after combat". **You can't withdraw if your hand is short only because of held replacements,** because page 7 makes that a full hand (`docs/held-hand-size-design.md` §6).
- **Tranquility Shield cancels the press that Frenzy gave the round.** **Improvised Tactics draws before the first press** (`docs/anarchs-design.md` §8.6).
- **Learjet and Shilmulo Tarot still draw while their bearer can't use equipment,** because they say "you" (`docs/anarchs-design.md` §8.7).
- **After a merge,** Discipline levels gained in play stay, and the vampire is one card in the crypt too. If its cards have different owners, it goes to the uncontrolled region of the owner of the card that was in play first (`docs/anarchs-design.md` §8.8).
- **Alvaro abstained if the referendum was canceled** (`docs/lasombra-design.md` §8.9).
- **Shadow Twin can damage the acting minion,** because it says "any minion" (`docs/lasombra-design.md` §8.10).
- **Shroud of Decay's superior is directed at the prey.** The glossary calls an ash-heap action undirected, but this card prints Ⓓ and burns the prey's pool, and cards override the rules (the Golden Rule for Cards). Psychophagia and Putrescent Sustenance stay undirected [LSJ 20010627] (`docs/ash-heap-design.md` §5).
- **Bloodlust can choose any minions,** another Methuselah's included, because it says "Choose X minions" and not whose. It's directed at each other Methuselah who controls one of them (`docs/bearer-rush-grants-design.md`).
- **Another Methuselah's Patshiv doesn't feed a minion that has Secure Haven,** because that minion can't be the target of their actions. Its own controller's Patshiv does (`docs/blood-bank-actions-design.md` §2).
- **Pulse of the Canaille's inferior is undirected,** because it targets nobody.
- **Guard Duty is undirected,** whatever location it chooses.
- **"Washington, DC" and "Washington, D.C." are the same city,** so Emerson Bridges contests that title. Only the punctuation differs.
- **Secure Haven also protects against an action that chooses a minion as it resolves,** such as The Platinum Protocol. Its ruling says that choosing is targeting. If every minion is protected, that part of the card does nothing, and the card stays playable (`docs/secure-haven-design.md`).
- **Secure Haven doesn't protect against a referendum's terms** [ANK 20221019-3]. This replaces an answer from earlier the same day.
- **Secure Haven doesn't protect against an action modifier that chooses a minion,** such as Seduction, because the card and its ruling both say "actions".
- **After Yawp Court ends an action, players can still use "after the action" cards** (2026-12-31), because such cards can be used even after a failed action [LSJ 20041022] [ANK 20220118]. The rulings that forbid it are about cards that end the action themselves [RTR 20180719] (`docs/engine-bugs-stage-1-design.md` §7).
- **When a Methuselah withdraws, their cards leave the game, as for an oust** (2026-12-31). This is a house rule: page 38 says only that you "end your participation in the game", and no ruling was found. It replaces the note in `docs/victory-points-design.md` §4 that the cards stay.

## Card pool

- **No partial cards** (2026-09-08): "We can't half-ass any card, ever. We need all cards added to this platform working at 100% entirely or we literally can't play the game correctly."
- **A new inert card stays out.** An inert card is one that's fully built but that nothing in the pool can play. Exceptions:
  - The fourteen finished cards that were already inert stay (2026-11-29). Each goes live when its clan opens (`docs/plain-allies-design.md`).
  - Mistaken Identity is in, so that Sabbat War Brujah antitribu can reach 100% (2026-12-03).
  - Discipline masters are always built (2026-12-03), because every Discipline enters the pool eventually (`docs/data-cards-plan.md` §7).
- **Clans open one at a time, each with the owner's approval** (2026-11-08). Opening a bare group list used to open every clan in the group at once.
- **An older precon joins the deck chooser only at 100%** (`docs/libertine-ball-design.md` §5).
- **Out of scope:** Conviction and the Imbued, which the engine has no model for. Clan changes too. **Sect changes are in scope** (2026-12-24) for Trophy: Chosen, Go Anarch, Galaric's Legacy, the rulebook's Become Anarch action, and the merge of an advanced vampire (p. 37), because the owner opened Bundle H and approved its recommended answers (`docs/anarchs-design.md` §5, question 2).

## Hand play

- **"Any card" tables fit the no-partial-cards rule** (2026-12-04), because an unbuilt card played by hand is never called built, counted as built, or marked Playable (`docs/hand-play-design.md` §0).
- **Only the card's player gets the hand tools,** and bots hold built cards only (2026-12-04). Bots never play a built card by hand either.
- **The host's "Play cards by hand" switch lets built cards be played by hand** (2026-12-28), as a way around a bug in a built card. It covers built cards and cards hand play already supports. Play by hand is offered even when the tools can't do all of the text, and the window names what's missing. A permanent already in play has no by-hand button, because a second way to use an ability could give its effect twice. Auto-pass stops for a by-hand option, because a player is never skipped. Every new game starts with the switch off, so no table finds it on by surprise (`docs/hand-play-built-cards-design.md` §12).
- **A lasting clause on an unbuilt card that loosens a rule or restricts an opponent is enforced through a built rule, or the card is refused** (2026-12-06). Players can decline a move the engine offers, but they can't make one it never offers (`docs/hand-play-design.md` §9.5).
- **Combat cards, any vampire, and allies are in** (2026-12-04; allies since 2026-12-19, §14.9).

## Product

- **Problem reports are emailed to the owner** (2026-12-24), through a Google Apps Script under the owner's account, because the site has no server (`docs/report-mailer.md`). The owner's address stays out of the repo, the built site, and the form, because all of them are public. The form says what a report contains before it's sent.
- **Save and Load open a list of saves** (2026-12-24), like most games. Players overwrite a save or make a new one, up to 20. **Last game** is written only by the table (`docs/saved-games-design.md`).

- **Profiles are local only** (2026-09-04). GitHub Pages is static and PeerJS is peer-to-peer, so accounts or a shared leaderboard would need a paid, hosted service. Rooms use codes and join links, and a username is unique only within a room.
- **Never auto-skip a player.** Auto-pass is per seat and off by default. The pass clock is host-only, never runs on a seat's own turn, and only takes a `pass` that's already offered, because a player's own turn is where the real decisions are (`docs/pass-timeout-design.md` §0).
- **The deck advisor's "Evidence age" caution stays as built** (2026-11-28), even though it shows on most popular cards because they're often reprinted (`docs/deck-advice-design.md` §9.2).
- **The decision buttons are in the open combat or referendum window** (2026-12-23), because they were at the far end of the screen from the fight they belonged to. Minimize puts them back under the hand (`docs/meialua-ideas-design.md` §3.10).
- **Hand play has a categorized menu with search and a permanent Done button** (2026-12-23), because the flat list of actions was hard to use and Done was easy to miss (`docs/hand-play-design.md`, "The hand play menu").
- **The table screen has two bars that never change size** (2026-12-23), because the table used to move whenever a card, combat, or vote appeared. Taller content opens over the table (`docs/table-bars-design.md`).
- **Choices are a grouped grid, never one long line of buttons** (2026-12-23), because scrolling a small part of the bar felt bad. A long list opens over the table with a button. Clicking a card to open its own menu stays (`docs/table-bars-design.md` §2a).
- **The main menu stays one centered, top-down list** (2026-12-24), with no categories. The owner turned down grouped tiles and a side menu, and wants it to stay about as it is while the other screens change (`docs/status/ui-refresh.md`, part 6).
- **The lobby's Choose a deck window uses tabs and a list of sets** (approved 2026-12-25), in place of the collapsed sections the owner asked for earlier. One click still picks a deck.
- **The Library matches the lobby** (approved 2026-12-27). **Start from scratch** and **Paste a deck** are in the bottom bar, not at the top as the owner asked on 2026-11-28, because the bar is always visible. The builder's deck column has tabs, so the card list starts near the top. **My decks** uses the small picture, and **Half deck** is under **Details** (`docs/deck-builder-design.md` §24).
- **Settings, Load a game, Leaderboard, and How to Play match the other screens** (approved 2026-12-27; `docs/status/ui-refresh.md`, part 6). Outside a game, **How to Play** is a full screen, so its section list stays in view. At the table, it and **Settings** stay as pop-ups. **Delete profile** asks first, because it's in the same bar as **Save**. In **Controls**, each group of keys is one column (the owner's layout).
- **Every finished game counts in the profile's play stats, without asking** (approved 2026-12-31), because stats that depend on a click miss games. The leaderboard stays optional. A game that you quit is counted separately, not as a loss, so that closing a test game doesn't lower a win rate. Leaving after you're ousted is a loss only if you have no victory points, a game counts only once, and deleting the profile deletes its play stats (`docs/play-stats-design.md`).
- **Cards on the table don't move unless something happened to them** (approved 2026-12-31). The owner accepts wider spacing, smaller cards on a normal table, and a full playfield that scrolls by itself, in return (`docs/still-table-design.md`).
- **A choice that combines players, minions, or cards is one row for each, with a selector and one Confirm button** (approved 2026-12-31), instead of a button for each combination. Empires Fall is the model.
- **The Judge tab is now Rulings, a lookup that never claims to answer a question** (approved 2027-01-01), because people who type a question expect an answer. It doesn't use AI: that needs a server, a key, or a large download, and can give wrong rulings that sound certain (`docs/meialua-ideas-design.md`, section 8.2).

## AI

- **Bots play with what a player can see.** They search `redactFor(state, seat)`, never the real state. A bot knows what's in its deck, never the order. `tests/ai/information-boundary.test.ts` enforces this.
- **No table of card names anywhere in the AI** (`docs/ai-improvements-roadmap-2026-09-18.md`).
- **Playstyles are for feel, not strength.** No style beat the default when benchmarked (`docs/ai-playstyles-design.md` §9.4). That section also contests the claim that bots never play defensive permanents.
- **The search bot is the optional Hard bot** (approved 2026-12-22). `HeuristicAgent` stays the default. Difficulty is separate from playstyle, and saves remember both. Results are in `docs/ai-value-function-design.md` §9.
- **Bots in hosted games follow the host's bot settings** (2026-12-23), because the host's browser runs them. A bot that takes over a player's seat is Normal, with the deck's style.
- **The Hard bot plays on the fitted weights** (approved 2026-12-23). `fitted: 0` in `src/ai/search.ts` turns them off. It's a code switch, not a player setting. The owner reviews any new fit before it ships (§9.4).
- **Bots price an action card by the action it takes** (approved 2026-12-24): bleed cards first, then votes, then rushes, with a bench after each (`docs/ai-action-prices-design.md`). The Bruiser rushes, and can give up at most 0.13 victory points per seat to do it. Other styles rush only when nothing better is on offer.
- **Bots keep a blocker back when a bleed could oust them** (approved 2026-12-31). The rule is the same for every playstyle and difficulty, covers transfers, and is off when only two players are left, because otherwise the endgame can stall. No style gets extra caution for now: it cost strength in trials (`docs/ai-keep-blocker-design.md`).
- **Bots discard one card from a hand that hasn't changed since their last discard phase** (approved 2026-12-31). Otherwise a dead hand stays forever, and games between bots can get stuck.
- **Bots don't read ash heaps or guess hands,** and permanents keep their price in the policy (2026-12-22, §7).

## Licenses and permissions

- **Never monetize.** The project is a fan work under Paradox Interactive's Dark Pack agreement.
- **KRCG's permission covers card data, scans, and rulings text** (rulings confirmed 2026-12-09). Keep the credit in `CREDITS` in `src/ui/rules.ts`.
- **Borrow only patterns from Cockatrice and Meia Lua, never code,** not even translated by hand. Cockatrice is GPL-2.0, and Meia Lua has no license (`docs/cockatrice-lessons.md`).

## How we work

- **Design docs get owner review before engine code.**
- **Two work streams run in parallel,** each with its own status file in `docs/status/` (2026-12-22), so that two sessions don't edit the same file.
- **Decisions live in this repo and personal preferences in built-in memory** (2026-12-22), because the repo is meant to be public.
