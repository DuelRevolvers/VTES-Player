# Meia Lua: what to borrow from another VTES table

**Status:** design. Written December 4, 2026; §6 and §7 added the same
day. Waiting for owner review, because design docs get owner review
before kernel code. **§7 found four hidden-information leaks in this
platform's multiplayer: 0.12.04 fixed §7.1 and §7.2, 0.12.05 fixed §7.3,
and 0.12.06 fixed §7.4. 0.12.14 found a fifth, §7.6, and 0.12.15 fixed
it.** `meialua-ideas-design.md` designs every idea this doc
recommends, in build order, with the owner's questions in its §12.

Meia Lua (https://meialua.app.br) is a Brazilian browser platform for
VTES. Like this platform, it seats bots in empty chairs. This doc
records what Meia Lua does, from four sources: its public pages, the
JavaScript it sends to the browser, one practice game played as a
guest, and a full read of the owner's private copy of its public files
(§6). Then it ranks the ideas worth borrowing by how well each fits
this engine.

---

## 0. Licence: study it, don't copy it

Meia Lua shows no code licence. Without one, its code is all rights
reserved by default. Its JavaScript is unminified and anyone can read it
in a browser. That makes it easy to copy, not free to copy.

The rule is the one `cockatrice-lessons.md` §0 sets for Cockatrice:

- Don't copy Meia Lua's code, and don't hand-translate it into
  TypeScript.
- Don't copy its interface text, layouts, art, or bot names.
- Describe what it does from the outside, as this doc does. Nothing in
  `src/` comes from its source.

Each idea in §3 is a behaviour seen on screen. Build it from this
engine's own pieces.

## 1. What Meia Lua is

- **Hosting:** Fly.io. Every page opens a WebSocket to `/ws` and sends
  JSON messages such as `{ t: 'criar' }`. The server is in charge of the
  game.
- **Code:** plain JavaScript modules with Portuguese names. A code
  comment gives an older project name, Elísio.
- **Engine:** one file, `/compartilhado/motor.mjs`, that the browser and
  the server share. It's 2.8 MB, about 15,676 lines, with 125 exports:
  pure functions over a JSON game state. A seeded mulberry32 random
  number generator lives in the state (`estado.rng`). Comments cite 61
  LSJ, 44 ANK, and 35 RTR rulings.
- **Rules model:** manual first. An `e.auto` mode adds soft limits, and
  a `forcar` flag overrides them.
- **Download size:** the table page loads about 4.8 MB of JavaScript.
  This platform's first paint is about 2.5 MB (`pages-design.md` §3).
- **Accounts:** sign-in with Google, Discord, VEKN, or a guest name.
- **Other features:** a Jyhad league, friends, a card scanner, a
  tournament runner that exports to Archon, a collection tracker, and
  cosmetic perks for supporters.

The engine design is close to this one's: pure functions, a serializable
state, and the random generator inside the state. The rules model is the
opposite of this one's, and §4 says why that matters.

## 2. The practice game

The test was a three-seat private game against two Elder-level bots,
about five turns, as a guest, with a randomly dealt older Tzimisce
precon.

The engine was right on everything tested:

- It refused Cats' Guidance, because the card's +1 intercept needs
  superior Animalism.
- The first three seats got one, two, and three transfers on their first
  turns.
- A vampire with no blood had to hunt.

There were two rough edges: some Portuguese text on the English site,
and one Elder bot made a questionable Villein play.

### 2.1 How its bot plays

Meia Lua's bot is called the Saci. These findings come from comments in
`motor.mjs`, read in the browser. Nothing from it is copied into this
repo.

- **It runs on the server.** Its code is in a server file, `saci.mjs`,
  that the site never sends to the browser, so how it picks a move is
  unknown. Comments say it tries moves in a simulation of the shared
  engine, using the card data. The lobby lets you pick its level.
- **Card data covers part of the pool.** Of 4,212 cards, 813 have an
  effect record, 1,091 an ability record and 658 play modes. The sets
  overlap. A card with no record mostly just moves to the table, and
  people apply its effect by hand. Whether the Saci avoids such cards is
  unknown.
- **It keeps its choices simple.** It never uses an optional ability,
  takes the first entry in a list, and keeps the default order of
  effects. It answers Monocle of Clarity only by checking whether the
  named card is in its hand.
- **Players find its mistakes.** Comments record fixes after player
  reports in November and December 2026. It played Piper with nothing to
  put in play, and Party Out Of Bounds in the vote on its own action. An
  ally without Deep Song's discipline played Deep Song. Slam at long
  range froze the table.

The lesson: a bot is only as right as the rules the engine enforces. This
platform's bots choose only from legal moves over whole cards, so they
can't make those mistakes. `hand-play-design.md` borrows Meia Lua's
manual play for people only, and keeps bots on built cards (§4 there).

## 3. Ideas to borrow, ranked by fit

The ranking is by how much of this engine each idea has to change. The
higher an idea ranks, the more it reuses what exists already: the
legal-move generator, the frames in the view, and the transport seam.

| Rank | Idea | Layer it touches | Engine change | Cost |
| --- | --- | --- | --- | --- |
| 1 | Step trackers on the action and combat panels | Render | None | Low |
| 2 | Playable cards beside the choice they change | Render | None | Low |
| 3 | Transfer planning with one confirmation | UI and transport | None | Medium |
| 4 | A **Wait** button on the pass clock | Transport | None | Low |
| 5 | Why a card can't be played | Engine and render | Reasons beside the options | High |
| 6 | Bots explain their moves | AI and transport | None | Medium |
| 7 | Skipping empty phases | Transport | None, but it needs an owner ruling | Low |

### 3.1 Step trackers on the action and combat panels

**Meia Lua:** the action and combat panels show their steps in a row,
with the current step lit. The center panel says in plain words what is
happening, and each button has a keyboard key.

**Today:** the stack panel prints the frame's raw step id (`frameLine` in
`render.ts`). Keyboard keys exist since 0.11.19.

**Fit:** the frames carry the step already, so a tracker is render only.
The design points are these:

- Derive the tracker from the frame on every paint, and never store it.
  Anything scoped to a live frame is derived (CLAUDE.md).
- Keep the step names in one list, with a test that every action and
  combat step has a name. A new combat step must already be listed in
  three places (`settleCombat`, `combatDecision`, `applyCombatPass`). A
  fourth list with no test is how a step gets drawn blank.
- For combat, show the windows the engine asks in: `combat.beforeRange`,
  `combat.range`, `combat.beforeStrikes`, `combat.chooseStrike`,
  `combat.damageResolution`, `combat.press`, and `combat.endOfRound`.

### 3.2 Playable cards beside the choice they change

**Meia Lua:** when you choose a strike, the combat cards you can play
are listed next to the strike buttons.

**Today:** a playable hand card is lit and opens a play menu
(`playsByCard` in `render.ts`), and an option a minion performs is drawn
on that minion. Before building, check how the strike window draws now;
this doc didn't re-read it.

**Fit:** the decision holds every legal play already, so this is a
second place to draw options the engine gave. The design points are
these:

- Draw the same options, not a filtered copy. An option drawn on a card
  is a claim that the card can do it (`table-ux-2026-09-20.md` §4), and a
  list that leaves one out is a false claim the other way.
- Keep the hand card lit too, so players still find the card where they
  look for it.

### 3.3 Transfer planning with one confirmation

**Meia Lua:** in the influence phase, each minion gets `+1` and `−1`
buttons. You plan every transfer, see the result, and confirm once.

**Today:** each transfer is its own decision and its own click, through
the `inf:add` and `inf:take` options on the minion. The stack panel shows
the transfers left.

**Fit:** no engine change. The plan is UI state. **Confirm** sends the
planned options one at a time through `choose()`, so the command log,
undo, and replays stay as they are. The design points are these:

- Check each planned option against the current decision before sending
  it. Over a network, the decision can move between two sends, which is
  why `choose()` is async (`cockatrice-lessons.md` §2.1). Stop at the
  first option that is no longer offered, and say so.
- Plan only `inf:add` and `inf:take`. Moving a crypt card (`inf:crypt`)
  and `inf:out` stay one click each, outside the plan, because each one
  changes the uncontrolled region and can change the plan.
- **Undo** still steps back one transfer, not the whole plan. That's
  acceptable, but it's worth knowing before a player reports it.

### 3.4 A Wait button on the pass clock

**Meia Lua:** before combat, the table runs a ready check, and a **Wait,
let me think** button holds it. When its response timer runs out, it
picks a random answer (`escolhaAoAcaso`). §4 rules that part out.

**Today:** the engine asks each seat that can act, in impulse order, so
every `pass` is already a "ready", and the ready check exists in the
structure. The pass clock (`pass-timeout-design.md`, built in 0.11.03,
off by default) passes for a player who stalls off their own turn.

**Fit:** what's missing is a way for a player to ask for more time. A
**Wait** button on the clock chip adds it with no engine change. The
design points are these:

- How much time **Wait** gives is an owner choice: one more full
  interval, once per decision, or a stop for that decision.
  `pass-timeout-design.md` §3 rules out a clock that a player can hold
  open, which argues for one interval, once.
- The press goes to the host, like any other answer. A guest's clock is
  only a display (`pass-timeout-design.md` §1).
- It matters only at tables that turn the clock on.

### 3.5 Why a card can't be played

**Meia Lua:** clicking a card you can't play says why. In the practice
game, it said that Cats' Guidance needed superior Animalism for its +1
intercept.

**Today:** a hand card with no legal play is drawn greyed (`unplayable`
in `render.ts`). Clicking it opens nothing, and nothing says why.

**Fit:** this idea is the most useful and the most expensive. The option
enumerators filter silently, so only the engine knows why a card is
missing. The design points are these:

- Compute the reasons on the authority, beside the options: for example,
  a `DecisionPoint.unplayable` field with a reason for each of the
  deciding seat's hand cards. A guest has only a masked view, and a UI
  that guessed reasons from the catalogue would be a second model of the
  rules. One question asked in two places drifts (CLAUDE.md).
- Return each reason from the same check that refuses the card: a gate
  that returns `false` becomes a gate that returns why. A separate
  "why not" function beside each gate is the same drift.
- Start with the commonest refusals, and show "Not playable now" for the
  rest. The likely candidates are the wrong phase or window, a missing
  discipline level (the Cats' Guidance case), a clan, sect, or title
  requirement, a cost the seat can't pay, and no legal target. Measure
  which gates refuse most often before choosing.
- A reason names only what the deciding player may see: their own hand
  and the public board.
- Test the negative space: for each reason, a card that is refused for
  it and a card that isn't.

### 3.6 Bots explain their moves

**Meia Lua:** bots post short reasons for some of their moves in chat.

**Today:** `HeuristicAgent` scores every option from named weights
(`src/ai/heuristic.ts`), but nothing shows why it picked one.

**Fit:** no engine change, but `Agent.decide` returns only a choice. The
design points are these:

- Add an optional member that returns a reason for the last choice, so
  human seats and other agents satisfy the interface unchanged. The
  optional `passClockMs?()` on `GameTransport` is the precedent.
- Post reasons through `transport.note`, so they reach every peer and the
  log file, like the pass clock's line.
- A reason names only public information. A bot that says it's keeping a
  Deflection has shown its hand. The bot's own view holds its hand, so
  this needs a filter, not trust.
- Explain only the moves where the chosen option's score stands well
  clear of the next one. A line on every decision is noise, which the
  owner has reported twice about other features.

### 3.7 Skipping empty phases

**Meia Lua:** phases where you have nothing to do are skipped.

**Today:** the standing rule is **Never auto-skip a player**. The
per-seat auto-pass toggle and the pass clock live beside that rule by
being off by default, staying outside the engine, and taking only an
answer the engine already offers (`pass-timeout-design.md` §0).

**Fit:** a skip could take the same shape: a per-seat switch, off by
default, that answers `end` only when `end` is the only option. That's
still a change to a standing rule, so it's the owner's call, not this
doc's. Weigh two things:

- A phase that ends at once tells the table that the player had nothing
  to play there. Face to face, a player says "nothing" just as fast, so
  this may not matter, but it's a change to hidden information.
- Before designing it, measure which phases already advance on their
  own. This doc didn't.

## 4. What not to borrow

- **The manual-first table.** Meia Lua lets players move cards freely,
  with soft limits that a `forcar` flag overrides. That suits a table
  where people judge the rules. It can't give bots a legal-move
  generator, which is why this platform's engine is authoritative.
  `cockatrice-lessons.md` §1 makes the same point about Cockatrice.
- **A random answer when time runs out.** `escolhaAoAcaso` chooses for a
  player who stalls. The pass clock takes only `pass`, never chooses
  between options, and never runs on a decision with no `pass`
  (`pass-timeout-design.md` §0, point 3).
- **Supporter perks.** Cosmetic perks for paying supporters are
  monetization. This is a Dark Pack fan project and never adds any.
- **Accounts, the league, and friends.** These need a server. Profiles
  here are local only (owner ruling, September 4, 2026), and a public room
  list is ruled out.
- **The card scanner, the collection tracker, and the tournament
  runner.** They're out of scope. This entry is here so a later session
  knows they were seen, not missed.

## 5. Recommended order and owner questions

Fix §7.1, §7.2, and §7.3 before anything else here: each one lets a
player at a networked table learn what they shouldn't. Then build 3.1,
3.2, and 3.3. Each is UI only, changes no rule, and touches no stored
data. Then build 3.5, the most useful idea and the only one that
changes the engine. Build 3.4 and 3.6 when someone asks for them, and
3.7 only on the owner's ruling. §6.10 suggests where the new ideas fit.

The owner's answers are needed on these questions:

1. Is the recommended order right?
2. For the **Wait** button (3.4), should it give one more interval once
   per decision, or stop the clock for that decision?
3. For bot explanations (3.6), should they be on by default or behind a
   switch, and should they go to the game log or to chat?
4. For skipping empty phases (3.7), should **Never auto-skip a player**
   stay as it is, or allow an opt-in that ends a phase only when ending
   it is the only option?
5. For card IDs (§7.1), should the fix renumber cards after every
   shuffle, or give face-down cards stand-in IDs in the masked view?
6. For windows that open only when someone can use them (§7.4), which
   rule should decide when they open?
7. For a shared game (§7.3), should the host's **Undo**, **Restart**,
   and **Load** ask the other players first?

`stand-in-ids-design.md` answered question 5. The owner answered the
rest on December 4, 2026, and `meialua-ideas-design.md` §12 records the
answers.

---

## 6. More ideas from the saved files

On December 4, 2026, the owner saved a private copy of Meia Lua's 116
public files outside the repo, in `..\meialua-reference`. A full read of
them found the ideas in this section. As in §3, each one is a behaviour,
described in this doc's words, with a pointer into those files for
study. §0 still applies: nothing in `src/` may come from them.

Two tags mark ideas that need something first:

- **Check first:** this platform might already do it.
- **Owner ruling:** it changes a standing rule.

### 6.1 Hidden information

- **Undo asks the table:** an undo request shows the other players
  **Accept** and **Refuse**, and goes through after a countdown unless
  someone refuses. Hovering over **Undo** shows what it undoes. The undo
  goes into the log. (`js/mesa.mjs`, `botaoDesfazer`, `confirmarLimite`)
  §7.3 is why it matters here.
- **New IDs after every shuffle:** cards in a library or crypt get new
  IDs when it's shuffled, so nobody can follow a card through a face-down
  pile. (`motor.mjs`, `rebatizar`) See §7.1.
- **Log lines drawn per viewer:** the log stores card references, and
  each player sees a card's name only if they can see that card.
  (`motor.mjs`, `registrar`) See §7.2.
- **Pauses that give nothing away** (owner ruling): whether the table
  waits for a seat depends on its hand and library together, and a seat
  with nothing to play passes after a random delay. (`motor.mjs`,
  `esperaDeTodos`, `respostasAutomaticas`) See §7.4.

### 6.2 Seeing what happens

- **Event playback queue:** the table shows one event at a time, about
  four seconds each and longer for a Master. The next prompt waits, and
  **Continue** skips ahead. Fast bot turns stay readable. (`mesa.mjs`,
  `novasCenas`, `proximaCena`)
- **Card chain:** the cards played into the current action fan out in
  order, each framed in its player's colour. (`mesa.mjs`, near line 1704)
- **Stacked copies:** identical cards in play in the same state show
  once, marked ×N. A locked copy stays separate.
- **Animated card movement:** a moved card slides from where it was, and
  a card leaving play flies to its pile or fades out.
- **Blood flow:** when blood or pool moves, drops travel from source to
  target and the numbers count along. (`js/banco-sangue.mjs`)
- **Seat badges relative to you:** prey, predator, and cross, each in a
  colour that stays the same after ousts.
- **Ready-minion glow:** minions that can still act this turn glow.
- **Smaller helpers:** a full-screen view of any player's area; a vote
  count that shows where its votes come from on hover; a minion that
  lights up when you hover over a button naming it; menus grouped by
  owner, with a card preview.

### 6.3 Making choices

- **Misclick guard:** **No block** stays disabled for 1.5 seconds after
  the block question appears, and a filling bar shows when it's ready.
  (`js/trava-p.mjs`)
- **Standing auto-pass switches:** don't block undirected actions while
  still being asked about directed ones; choose which vampires may block
  outside prey and predator; mark a hand card so the table doesn't wait
  on its account. These sit beside the per-seat auto-pass toggle, off by
  default.
- **Hand reordering:** drag cards in hand to reorder them. The order is
  saved per table, and a new card lands beside its copies.

### 6.4 Time and attention

- **"Your decision" alert:** a pop-up notice, a soft bell, and a
  blinking tab title when a block, vote, or combat choice becomes yours.
  (`mesa.mjs`, `avisarSeDecido`)
- **Nudge a slow player:** any player can sound the slow player's alert.
  Borrow the nudge only. Meia Lua's warnings end in removing the player,
  which **Never auto-skip a player** rules out.

### 6.5 Multiplayer

- **Bot takeover for a dropped seat:** a clock shows beside a player who
  disconnects. If they don't come back, the table votes to give the seat
  to a bot or to play on without it. (`motor.mjs`, `seguirSemPorVoto`)
- **Quiet connection banner** (check first): "Connecting" shows only
  when the connection is slow, and "Reconnecting" is prominent. Updates
  are numbered, and a missing number triggers a full resync.
  (`compartilhado/diferenca.mjs`)
- **Ping a card:** a ripple in your colour goes from a card to every
  player. (`mesa.mjs`, `itemPing`)
- **Card links in chat:** typing `/` suggests card names, and the chosen
  card shows as a link with a hover preview.

### 6.6 Log and bots

- **Compact log:** identical lines in a row merge into one marked ×N, and
  the log doesn't jump while you're scrolled up.
- **Hint button:** Meia Lua's coach mode shows the bot's top five options
  for your decision, with scores. `HeuristicAgent` scores every option
  already, and it would read only your view. (`js/aula.mjs`)

### 6.7 Help and learning

- **Rulings panel:** a card's official rulings, grouped, with clickable
  card names and a **Back** button, loaded only when needed. KRCG
  publishes rulings; check whether `data/vtes-raw.json` holds them.
  (`js/rulings.mjs`)
- **Judge tab:** a search with no AI. It finds card names in a question
  and answers with their text and rulings, rulings about both cards
  first. For a card in hand, it says whether it can be played now, and
  why not, which needs 3.5. (`js/juiz.mjs`)
- **Tutorial driven by the game state:** a bot leads the first game. Each
  step ends when the state shows it's done, the rest of the screen dims,
  and only that step's key works. (`js/tutorial.mjs`)
- **Phase tips:** a short guide per phase and tips during other players'
  turns, with switches for the tips and the playable-card glow.
  (`js/regras.mjs`)
- **Report a problem:** a report carries the table state, and staff open
  it read-only. Saved games here already hold the seed and command log,
  so this is a button that downloads them with the version, plus a
  read-only viewer. (`js/report.mjs`)

### 6.8 Engine and code

- **Per-player stats:** biggest bleed, pool bled, ousts, blocks, votes,
  and diableries, for an end screen. All of them can be computed from
  the event log.
- **Tournament options** (owner ruling): a time limit that ends the game
  with ½ VP for each player still in, and withdrawal. These are VEKN
  tournament rules, not the rulebook, so they'd be opt-in table
  settings. (`motor.mjs`, `tempoAcabou`, `podeRetirar`)
- **Screen logic as tested functions:** the vote screen's data and the
  animation choices are plain functions with their own tests. That suits
  3.1 and the card chain. (`compartilhado/politica-tela.mjs`)

### 6.9 Deck builder, loading, end of game, and sound

- **Import fixer:** each unrecognized line can be edited in place, with
  "did you mean" suggestions, and TWDA, Amaranth, and Lackey formats are
  read. (`compartilhado/decks.mjs`, `conferirLista`)
- **Images loaded only on screen** (check first): images scrolled out of
  view are cancelled and requested again later. (`js/editor-decks.mjs`,
  near line 523)
- **Copy an opponent's deck at game end:** deck lists are private during
  play, so the end screen is the first fair time to share them.
- **Crypt makeup:** the percentage of each card type and clan. Low value
  next to the existing discipline table.
- **End screen and share image:** the winner, VPs, when each player was
  ousted, the biggest bleed, and the game's length, as a PNG image.
  (`js/cartao-fim.mjs`)
- **Sound design:** several takes per effect at varied pitch, music
  layers that cross-fade, and sounds that come from comparing states, so
  joining a game in progress doesn't replay old sounds. (`js/som.mjs`)

### 6.10 Order, and what not to borrow

After §7, the best value for the cost is the decision alert and the
misclick guard (render only), then the playback queue and the card
chain, then the rulings panel, 3.5, and the judge tab on top of both,
then bot takeover for a dropped seat.

Not worth borrowing:

- **Smoother draws:** a seeded redraw for weak opening hands, and fewer
  duplicates. It changes the shuffle, and the standing rule is **No
  house rules where the rules speak**.
- **Removal for time, and per-action time that drifts during play:**
  **Never auto-skip a player** rules both out.
- **Meia Lua's translation system:** this platform is English only.
- **Voice chat, moderation, device fingerprinting, achievements, a 3D
  card tilt, and animations for particular cards:** too costly for what
  they add, or Discord covers them.
- **Spectators and a version check on joining:** this platform has both
  (`syncSpectator` and `PROTOCOL_VERSION` in `src/net/host.ts`). The host
  is the only rules authority, so a peer on a different build can't
  disagree with it about the rules.
- **Rulings cited in code:** this platform does it already.

## 7. Hidden-information check

Meia Lua's hidden-information ideas (§6.1) prompted a check of this
platform's multiplayer on December 4, 2026, at commit `2ac2125`. A peer
receives `redactFor(state, seat)` from the host (`stateFor` in
`src/net/host.ts`). Each leak below is readable by anyone who opens the
browser's developer tools; none has been seen on screen. None is fixed.

### 7.1 Card IDs give away face-down cards

**Finding:** `dealSeat` in `src/ui/decks.ts` numbers library cards
`<seat>-lib-<k>` and crypt cards `<seat>-c<k>` in DECK-LIST order, then
shuffles. `toDeckList` in `src/ui/deckimport.ts` lists copies side by
side. `redactFor` in `src/engine/agent.ts` masks names but keeps IDs.
So an ID is a position in the deck list. For a precon, whose list is
public, a peer can read every other player's hand, library order, crypt
order, and uncontrolled vampires. For any deck, one played card names
the IDs around it. Owners can also read their own library order, which
p. 14 forbids.

**Fix, two shapes:**

- Number cards after the shuffle and renumber them at every shuffle, as
  Meia Lua does. The engine changes, and saved games break: a command
  log names card IDs, so a save made under the old numbering can't
  replay unless the save records which numbering it used.
- Give face-down cards stand-in IDs in `redactFor`, by position, so they
  change as cards move. The engine and saves stay as they are. This
  needs §7.2's masking too, because events and commands carry the real
  IDs.

The second shape looks cheaper and keeps every save working. That's the
owner's question 5 in §5. **Fixed in 0.12.04** by
`docs/stand-in-ids-design.md`, which the owner approved on December 4,
2026. It takes the second shape, applied on the host's send path rather
than in `redactFor`, and covers §7.2 too. That answers question 5.

### 7.2 The logs and the random state reach every peer unmasked

**Finding:** `redactFor` copies `...state`, so `eventLog`, `commandLog`,
and `rngState` reach every peer as they are.

- Most events name a card by ID only, so they leak through §7.1. Some
  name a hidden card outright: `CardBuried` names the card moved from a
  hand into a library. (An earlier draft of this section named
  `CardToLibraryBottom`, which moves a card from an ash heap, whose
  name is public.) `docs/stand-in-ids-design.md` §3.4 classifies the
  rest of the `GameEvent` union, and its §9 records what the build
  settled: `CardSearchedToHand` is public for Dominica and Sakhar, which
  reveal the card, and hidden for Inconnu Tutelage, which doesn't.
- `rngState`, together with the engine code that ships in the page, lets
  a peer compute the next shuffle or random pick before it happens.

**Fix:** mask the event and command logs per viewer, and strip
`rngState`. A peer doesn't run the engine, so it shouldn't need the
random state; check the renderer before removing it. **Fixed in
0.12.04:** each peer gets its own masked event log, an empty command log,
and no `rngState` or `knowledge` (`docs/stand-in-ids-design.md` §3.4,
§3.5).

### 7.3 The host can rewind a shared game alone

**Fixed in 0.12.05** (`meialua-ideas-design.md` §2.1).

**Finding:** a peer's transport has `history: null`, so it gets no
rewind controls. The host's `LocalTransport` keeps `history`, so the
host has **Undo**, **Undo action**, **Restart**, and **Load** in a
shared game (`canRewind` in `src/ui/loop.ts`). Nobody else is asked.
Undo replays the command log from the same seed, so every random result
comes out the same again: a host who draws a card can undo and play on
knowing it. Meia Lua moves its random state forward through an undo
instead; that blocks the peek but would let an undo re-shuffle for a
better result. Neither choice fixes it alone.

**Fix:** Meia Lua's consent banner (§6.1). The host asks, the other
players accept or refuse, and the undo is written to everyone's log.
That's the owner's question 7 in §5.

### 7.4 Some windows open only when someone can use them

**Fixed in 0.12.06** (`meialua-ideas-design.md` §2.2).

**Finding:** `action.afterResolution` and `referendum.afterResolution`
open only when some seat has a hand card or an in-play ability for them
(`anyPlayIn` in `src/engine/engine.ts`). `CLAUDE.md` lists
`combat.damageResolution` under the same known deviation; this check
didn't trace its gate. When such a window opens and nothing in play
explains it, the table learns that someone holds a card for it. The rest of the
impulse cycle doesn't leak: `nextDecision` asks every seat even when
`pass` is its only option. The opt-in `autoPassWhenOnlyPass` adds a
timing tell, because a seat that passes instantly had nothing.

**Fix, three shapes, for the owner:**

- Open the window every time. This is the rules' own shape, and it costs
  every seat a click per action.
- Use Meia Lua's rule: open it when a seat's hand or library holds a card
  for it. Opening then reveals something about the deck, never the hand.
- Leave it, and accept the tell.

Whichever is chosen, the auto-pass toggle should wait a short random
time before it passes.

### 7.5 What this check didn't cover

- Whether the table's HTML puts face-down IDs in attributes, what a
  spectator's sync holds, and what the host's log file records.
- The host itself. The host's browser holds the whole state, so a table
  hosted by one of its players can't hide anything from that player.
  Meia Lua avoids this with a server; this platform has none, by the
  owner's ruling of September 4, 2026.

### 7.6 The settled flag counts cards in hand

**Found in 0.12.14,** while building `meialua-ideas-design.md` §3.11.
**Fixed in 0.12.15.** The owner chose B for question 16 in that doc's
§12 on December 5, 2026: a rival's card vote is judged by whether its
hand or library holds a political action card, by name, never by its
hand alone. That doc's question 16 lists the choices the build made.

**Finding:** `referendumDecided` decides whether any remaining vote could
change a referendum, and counts political action cards in other seats'
hands to do it. The answer is stamped on each vote option as
`castVote.decided`, so it reaches a remote voter and the bots. A flag
that stays off tells a player that someone holds a vote card. It also
breaks the owner's rule that the AI plays with what a player can see.
