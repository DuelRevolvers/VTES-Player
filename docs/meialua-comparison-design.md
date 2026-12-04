# Meia Lua: what to borrow from another VTES table

**Status:** design, nothing built. Written December 4, 2026. Waiting for
owner review, because design docs get owner review before kernel code.

Meia Lua (https://meialua.app.br) is a Brazilian browser platform for
VTES. Like this platform, it seats bots in empty chairs. This doc
records what Meia Lua does, from three sources: its public pages, the
JavaScript it sends to the browser, and one practice game played as a
guest. Then it ranks the ideas worth borrowing by how well each fits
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

Build 3.1, 3.2, and 3.3 first. Each is UI only, changes no rule, and
touches no stored data. Then build 3.5, the most useful idea and the
only one that changes the engine. Build 3.4 and 3.6 when someone asks
for them, and 3.7 only on the owner's ruling.

The owner's answers are needed on these questions:

1. Is the recommended order right?
2. For the **Wait** button (3.4), should it give one more interval once
   per decision, or stop the clock for that decision?
3. For bot explanations (3.6), should they be on by default or behind a
   switch, and should they go to the game log or to chat?
4. For skipping empty phases (3.7), should **Never auto-skip a player**
   stay as it is, or allow an opt-in that ends a phase only when ending
   it is the only option?
