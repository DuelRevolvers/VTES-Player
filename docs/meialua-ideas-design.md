# Ideas from Meia Lua: a design for each one

**Status:** phases 1 to 3 built: §2.1 in 0.12.05, §2.2 in 0.12.06,
phase 2 in 0.12.07 to 0.12.14 (3.12, 3.1, 3.3, 5.1, 4.3, 4.1, 3.10,
3.11, in that order), and phase 3 in 0.12.16 to 0.12.24 (4.2, 3.2, 7.2,
3.4, 3.5, 3.6, 3.7, 3.8, 3.9, in that order). Phase 4 is built: 4.6
in 0.12.28 to 0.12.30, and 8.1 and 8.2 in 0.12.69, once the owner
confirmed that KRCG's permission covers the rulings text (2026-12-09).
The rest is design.
Written December 4, 2026. §12 lists 16 owner questions, all answered.
§3.10 to §3.12, the combat window, the referendum window, and the phase
bar, were added the same day at the owner's request.

`meialua-comparison-design.md` studied Meia Lua, another browser table
for VTES, and recommended borrowing some of its ideas. This doc takes
each recommended idea far enough to build: what the platform does
today, what to change and where, the data shapes, the tests, and the
cost.

This doc covers the following:

- The seven ideas in the comparison's §3.
- The ideas in the comparison's §6, except the ones its §6.10 rules out.
- The two hidden-information leaks the comparison's §7 left open, §7.3
  and §7.4. 2.1 and 2.2 fixed them.

This doc leaves out the following:

- Leaks §7.1 and §7.2, which 0.12.04 fixed (`stand-in-ids-design.md`).
- Playing unbuilt cards by hand, which has its own doc
  (`hand-play-design.md`).
- Everything the comparison's §4 and §6.10 rule out, such as manual play
  for bots, a random answer when time runs out, supporter perks, and
  smoother draws.

A reference such as "comparison §3.1" points into
`meialua-comparison-design.md`. Each idea gives its cost as low, medium,
or high, and says whether it changes the engine or the messages between
host and peer.

---

## 0. Rules every idea here follows

These rules come from CLAUDE.md and the comparison. Every design in this
doc assumes them, so the sections don't repeat them.

- **Behaviour only, never code.** Meia Lua has no licence (comparison
  §0). The pointers into `..\meialua-reference` show where to watch a
  behaviour, not code to copy or translate.
- **The screen draws what the engine says.** An idea that shows a legal
  move draws options from the `DecisionPoint` the transport gives. None
  of them works out the rules for itself, because one question asked in
  two places drifts. An option drawn on a card is a claim that the card
  can do it.
- **Nothing chooses for a player.** Anything automatic is off by
  default, belongs to one seat, and takes only an answer the engine
  already offers (`pass-timeout-design.md` §0). The standing rule is
  **Never auto-skip a player**.
- **A peer sees only what passes through `wire.ts`.** A new event type
  declares who saw its card in `EVENT_SIGHT`. A new message between host
  and peer goes in `src/net/protocol.ts` and bumps `PROTOCOL_VERSION`.
  Anything a bot says or shows names only public information.
- **Settings live in `UiSettings`** (`src/ui/settings.ts`). A new store
  uses a `vtes-` key, so **Backup** carries it; `tests/ui/backup.test.ts`
  enforces the prefix.
- **Screen logic is a tested function** (comparison §6.8). Each idea puts
  its decisions in a pure function in its own module, with its own test,
  and `render.ts` only draws the result. `render.ts` is 3,017 lines
  today, and this set would grow it more than any card wave has.
- **A vocabulary is one `Record` over its union.** Where an idea names
  every step, window, or reason, it uses a `Record` keyed by the union
  type, so a new member is a compile error until it's named.
  `referendumPolarity` in `compile.ts` is the precedent.
- **A feature that can't be found might as well not exist.** Each new
  switch appears in **Settings** with one line saying what it does, and
  the **How to play** panel (`howToPlayPanel`) mentions it.
- **Each build bumps the version by 0.0.1** and runs `npm run
  typecheck`, `npm test`, `npx vite build`, and `npm run simulate`.

## 1. Build order

The order follows the comparison's §5 and §6.10: the leaks first, then
ideas that change only the screen, then 4.6, which changes the engine,
then the rest. Each phase is a set of builds, one version each.

| Phase | Ideas | Why here |
| --- | --- | --- |
| 1. Close the leaks | 2.1 Undo asks the table; 2.2 Windows that open only when used | Each lets a networked player learn what they shouldn't. |
| 2. Read the table | 3.12 Phase bar; 3.1 Step trackers; 3.3 Card chain; 3.10 Combat window; 3.11 Referendum window; 5.1 Decision alert; 4.3 Misclick guard; 4.1 Playable cards beside the choice | Screen only: no rule, no message, no stored data. The owner asked for 3.10 to 3.12. The windows draw 3.1's tracker and 3.3's chain, so those come first. |
| 3. Smoother flow and motion | 4.2 Transfer planning; 3.2 Event playback; 7.2 Compact log; 3.4 Stacked copies; 3.5 Card movement; 3.6 Blood and pool flow; 3.7 Seat badges; 3.8 Ready-minion glow; 3.9 Smaller helpers | UI state only. The owner asked for 3.4 to 3.9 on December 4, 2026, so they moved up from phase 8. |
| 4. Explain the rules | 4.6 Why a card can't be played; 8.1 Rulings panel; 8.2 Judge tab | 4.6 changes the engine, as 2.2 does. The judge tab needs the other two. |
| 5. Multiplayer | 6.1 Dropped seats; 5.2 Nudge; 6.3 Ping a card; 6.4 Card links in chat | Each adds a message between host and peer. |
| 6. End of game | 9.1 Stats; 9.2 End screen and share image; 9.3 Copy a deck after the game | The stats feed the end screen. |
| 7. Learning | 8.4 Phase tips; 7.3 Hint button; 8.3 Tutorial; 8.5 Report a problem and its viewer (0.12.83); then 9.4.7 Concession | The tutorial uses the tips and the step tracker. The owner queued concession after 8.5 on December 11, 2026, and split the report viewer from the report the same day. |
| 8. Polish | 11 Sound | Feel, not function. |
| On request | ~~4.7 **Wait** button~~ (**built, 0.13.65**); ~~7.1 Bot explanations~~ (**built, 0.13.68**); ~~4.4 Standing auto-pass switches~~ (**built, 0.13.66**); ~~4.5 Hand copies together~~ (**built, 0.13.63**); ~~10.1 Import fixer~~ (**built, 0.13.64**); 10.3 Crypt makeup | Useful, but nobody has asked for them. |
| Allowed, not scheduled | ~~4.8 Skipping empty phases~~ (**built, 0.13.67**); 9.4 Tournament options | The owner allowed both on December 4, 2026. 9.4 starts by reading the VEKN tournament rules. |
| Measure first | ~~6.2 Connection banner~~ (**built, 0.13.69**); 10.2 Cancelling off-screen images | 6.2 had a gap, so the owner chose a Rejoin button (December 22, 2026). 10.2 is probably covered already. |

## 2. Hidden information

### 2.1 Undo asks the table

**From:** comparison §6.1 and §7.3. **Cost:** medium. **Engine:** no
change. **Messages:** three new ones.

**Built in 0.12.05.** `PROTOCOL_VERSION` is 2. The table has 30 seconds
to answer (`REWIND_ASK_MS`). The build made these choices, which the
design left open:

- Only one request is open at a time, and the rewind buttons are
  disabled while it is.
- The rewind lands on the command count worked out when the host asked.
  If someone moves during the ask, the marked log lines grow to cover it.
- A seat's first answer stands. A peer who reconnects during an ask is
  sent it again, if their seat was asked.
- The refusal note names who refused.
- **Show all hidden cards** stays off for the rest of the game once a
  peer sits down, even if they leave.
- `history.rewindTarget` in `transport.ts` previews the target with the
  same walk-back as the real rewind (`pastAutomatic`), so the two can't
  disagree.

**Today:** in a shared game, the host's table has **Undo**, **Undo
action**, **Restart**, and **Load**, because the host's `LocalTransport`
keeps `history` (`canRewind` in `src/ui/loop.ts`). Nobody else is asked.
An undo replays the command log from the same seed, so a host who draws
a card can undo and play on knowing what comes.

**Design:** in a shared game, the rewind buttons become requests. A game
is shared while a connected peer holds at least one seat. The request
goes like this:

1. The host clicks **Undo**. The table asks the host session, instead of
   calling `history.undo(1)` directly.
2. The host session works out the event count the undo goes back to,
   and sends `rewindAsk` to every seated peer.
3. Each peer's table shows a banner: what the host asks, which log lines
   it would undo, **Accept**, **Refuse**, and a countdown. Spectators see
   the banner without the buttons.
4. Each peer answers with `rewindAnswer`.
5. The host rewinds when every connected peer has accepted, or when the
   countdown ends with no refusal, and every log gets a note. Any
   refusal cancels the request, and the logs note that too.

The new messages:

```ts
// Host to peer: the host asks to rewind.
interface RewindAsk {
  type: "rewindAsk";
  id: number;
  kind: "undo" | "undoAction" | "restart";
  /** The event count the game goes back to. */
  toEvent: number;
  expiresInMs: number;
}
// Peer to host.
interface RewindAnswer { type: "rewindAnswer"; id: number; accept: boolean }
// Host to peer: how it ended.
interface RewindSettled {
  type: "rewindSettled";
  id: number;
  outcome: "done" | "refused" | "expired";
}
```

The design choices:

- **The preview is an event count, not a description.** Each peer's
  masked log has as many events as the host's; 0.12.04 keeps them
  aligned, and the net tests compare `eventLog` lengths. So `toEvent`
  lets each peer mark the lines it already has after that point. The
  host sends no new text, so the preview can't leak.
- **Silence accepts** (owner ruling, December 4, 2026, question 2). As
  in Meia Lua, the undo goes through when the countdown ends and nobody
  has refused, so an absent player can't hold up the table. This doc had
  recommended the reverse, because a player who stepped away can't
  object; the log note at least shows them afterwards what was undone.
- **A peer who disconnects during the ask is silent,** so the undo goes
  through when the countdown ends. Their seat is still theirs
  (`humanSeats` in `host.ts`), and the note is in their log when they
  come back.
- **Bots don't vote.** A rewind can't harm a bot's interest.
- **Load is hidden while the game is shared** (owner ruling, December
  4, 2026, question 3). A save
  can deal a different table from the one the peers sat down at, and
  their seats are bound to this deal. Loading a shared game belongs in
  the lobby, before anyone joins.
- **The seed stays.** A replay draws the same cards, so a host who undoes
  a draw still knows what comes. The comparison's §7.3 weighed moving
  the random state forward through an undo instead; that lets an
  accepted undo re-roll a bad shuffle. Consent makes the peek visible,
  which is the most a table with no server can do. A table that minds
  can refuse.
- **Games with no peers don't change.** Hotseat and bot games keep their
  instant rewind.

**Checked December 4, 2026: it leaks.** The host's **Show all hidden
cards** switch (`omniscient` in `UiSettings`) is drawn for any authority
(`render.ts`, the Debug section), with no check for a shared game, and
`LocalTransport` then hands the host's screen the full state
(`if (this.omniscient) return this.engine.state`). Peers' views ignore
it. So the host of a shared game can read every hand: the same leak in a
simpler form. Force it off while a peer is seated, hide the switch, and
say so in the log.

**Files:**

- `src/net/protocol.ts`, `src/net/host.ts`, and `src/net/peer.ts`: the
  messages and the count of answers.
- `src/ui/rewindask.ts` (new): the state of one request, as pure
  functions.
- `src/ui/loop.ts`: the buttons ask instead of rewinding. `render.ts`:
  the banner.
- `src/ui/transport.ts` held a literal NUL byte in `NO_SEAT`, so
  file-editing tools refused the file. Since 0.12.05 it's written as the
  `\u0000` escape: the same string, and the file is editable.

**Tests** (`tests/net/rewind-consent.test.ts`, on the four-seat table
`wire.test.ts` uses):

- When every peer accepts, the game rewinds to `toEvent`, and each log
  holds the note.
- One refusal leaves the state and the command log as they were.
- A request that expires with no refusal rewinds, as if everyone had
  accepted.
- A peer that disconnects during the ask doesn't stop the rewind when
  the countdown ends.
- A game with no peers rewinds at once, with no ask.
- **Load** isn't offered while a peer is seated.

### 2.2 Windows that open only when someone can use them

**From:** comparison §6.1 and §7.4. **Cost:** low to medium, by shape.
**Engine:** a gate change. **Messages:** none.

**Built in 0.12.06.** `deckGatedIndex` in `handlers.ts` lists the cards
for each shape-B window, filled at compile time by `deckGatedWindowsOf`
with the same two tests the option code uses. `seatCouldPlayIn` in
`engine.ts` is the one question both shape-B gates ask. The engine's
`autoPassWhenOnlyPass` is gone, and `LocalTransport` answers a lone pass
after `AUTO_PASS_DELAY_MS`, 1 to 3 seconds. The build made these
choices, which the design left open:

- The wait is on by default, so every table gets it. Tests pass
  `[0, 0]` to turn it off.
- The pass clock keeps running during the wait, as it would for a person
  deciding. Stopping it would itself give the seat away.
- The fuzz checks that every card played in a shape-B window is in the
  index.
- 212 tests in 43 files broke, because their traces leave out the new
  openings. `runTrace` now skips them (`passCeremony`): only an opening
  where every seat left has nothing but **Pass**, and a bystander's
  pass-only damage question. It never skips a real option, or the passes
  after a card is played in a window. Five tests were fixed by hand.

**Measured cost** (20 games each): the default table went from 725 to
730 decisions per game. The politics table went from 769 to 868, about
33 more passes per player per game. Its decks hold after-resolution
cards, so the after-action window now opens after most actions. That's
close to what shape A measured on the default table.

**Today:** `anyPlayIn` in `src/engine/engine.ts` opens a window only
when some seat has a hand card or an in-play ability for it. Three
windows use it: `action.afterResolution`, `referendum.afterResolution`,
and `action.beforeReferendum`. `combat.damageResolution` has its own
gate (`engine.ts`, near line 12546; `outside-combat-design.md` §2): its
cycle always asks the damaged minion's controller, and asks another seat
only when that seat has a hand card or an in-play ability for the
window. It runs once per damage item, several times a round.

When one of these windows opens and nothing in play explains it, the
table learns that somebody holds a card for it. There's a second tell:
the opt-in `autoPassWhenOnlyPass` passes at once, inside the engine
(`engine.ts`, near line 15021), so a seat that passes instantly had
nothing.

**Design:** the owner chose a rule for each window on December 4, 2026
(question 4), from these three shapes:

| Shape | What opening reveals | Cost to players | Engine change |
| --- | --- | --- | --- |
| A. Always open | Nothing | A `pass` from every seat, every time | Remove the gate |
| B. Open when a seat's hand or library holds a card for it | Something about a deck, never a hand | A `pass` only at tables whose decks hold such a card | A static index of cards by window |
| C. Leave it | That someone holds such a card now | None | None |

What shape A costs was measured on December 4, 2026: 20 games, seeds 7
to 26, three seats, with each window forced open by a temporary switch
(since removed). The referendum windows used the politics table, which
holds 4.5 times the referendums of the default table. Mean turns didn't
change (14.7 on the default table, 21.9 on the politics table), so the
games played out the same, and every extra decision is a pass.

| Window | Mean decisions per game, before and after | Extra passes per player per game |
| --- | --- | --- |
| `action.afterResolution` | 725 to 830 | 35 |
| `combat.damageResolution` | 725 to 753 | 9 |
| `referendum.afterResolution` | 769 to 772 | 1 |
| `action.beforeReferendum` | 769 to 773 | 1 |

A five-seat table asks more seats each time, so the cost per player
grows with the table.

The decision:

- **Shape A for `referendum.afterResolution` and
  `action.beforeReferendum`.** Each costs about one pass per player per
  game.
- **Shape B for `action.afterResolution` and `combat.damageResolution`.**
  The window opens, or the damage cycle asks a seat, when that seat has
  an in-play ability for it, which is public, or a hand or library that
  holds a card for it. The damage cycle still always asks the damaged
  minion's controller. Since December 23, 2026, `combat.beforeResolution`
  uses shape B too (`tzimisce-design.md` §8.5).

Shape B asks a question the engine can't answer today: could any card
in this seat's library be played in this window? `handlerOptions`
answers only for cards in hand, with real parameters. For a library, add
a static index, built when the cards compile: for each window, the names
of the cards with a handler there. A card counts even if its handler
plays only under some conditions, because the question is whether the
deck could hold an answer. The library is face down even to its owner
(p. 14), so the index reads names only, never order.

**The auto-pass wait.** Whichever shape wins, an automatic pass mustn't
answer faster than a person would. Move the auto-pass out of the engine
and into the host's transport, which already runs the pass clock's
timer:

- The engine stops applying `autoPassWhenOnlyPass` itself. The host's
  `LocalTransport` passes for that seat after a random wait, from 1 to 3
  seconds (owner ruling, December 4, 2026, question 5).
- The wait comes from `Math.random`, never from the game's random state.
  The pass is still an ordinary `pass` command in the log, so replays
  and saves don't change.
- Bots keep their fixed pace (`aiDelayMs`). Their timing doesn't depend
  on their hands, so it reveals nothing.
- Some tests may set `autoPassWhenOnlyPass` on an engine directly. Find
  them before building; they need the transport now.

**Tests:**

- Each referendum window opens when no seat holds a card for it, and
  every seat is asked.
- The after-action window opens, and the damage cycle asks a seat, when
  one library holds a card for it, and not when no deck does. Assert
  both, so an index that matches nothing can't pass.
- The auto-pass waits within its range, under fake timers, and a replay
  of the saved game matches.

## 3. Seeing what happens

### 3.1 Step trackers on the action and combat panels

**From:** comparison §3.1. **Cost:** low. **Engine:** no change.

**Built in 0.12.08.** `trackerFor`, `ACTION_CELL`, `COMBAT_CELL`, and
`REFERENDUM_CELL` are in `src/ui/steps.ts`. The action, vote, and combat
strips draw the tracker and its sentence where each printed its raw step
id. The build made these choices, which the design left open:

- Every step maps to a real cell, so the maps hold no `null`. Action
  steps A and B are **Blocks**, C (everyone declined to block) is
  **Resolve**, `blocked` and `afterBlockCombat` stay on **Blocks**, and
  `rushCombat`, `beforeReferendum`, and `referendum` are **Resolve**.
  Combat's `beforeStrikes` and `beforeResolution` are **Strikes**, and
  `goingToTorpor` is **Damage**.
- **Result** is the tally, which asks nobody, so it's never the current
  cell. It shows done once `afterResolution` makes **After** current, and
  the sentence gives the score: "Anarch Revolt: passed, 5 to 3."
- The subject is the action card's name (face up from the announcement,
  p. 25) or the action kind, with "at Bob" when the action is directed.
- `trackerFor` takes a third argument, the client's seat. The sentence
  names whose decision it is only when the decision's window belongs to
  that frame ("combat.press" to the combat, not the action around it):
  **Your decision** for this client, "Waiting on Bob" for another seat.
  A guest who isn't asked has no decision, so the tracker names nobody;
  the decision bar already says who is deciding.

**Today:** `frameLine` in `render.ts` prints each frame's raw step id in
the stack panel. `actionStrip`, `combatStrip`, and `voteStrip` draw the
panels where a tracker goes.

**Design:** a new module, `src/ui/steps.ts`, names each step once and
maps it to a cell in a row:

```ts
/** Each step's cell. null: an internal step, drawn as the cell before it. */
export const ACTION_CELL: Record<ActionFrame["step"], ActionCell | null>;
export const COMBAT_CELL: Record<CombatFrame["step"], CombatCell | null>;
export const REFERENDUM_CELL: Record<ReferendumFrame["step"], VoteCell | null>;

export interface Tracker {
  cells: { label: string; state: "done" | "current" | "next" }[];
  /** One plain sentence: what is happening now. */
  line: string;
}
export function trackerFor(frame: Frame, dp: DecisionPoint | null): Tracker | null;
```

- **The cells are the steps a player recognizes, not every engine
  step.** An action has Announce, Blocks, Resolve, and After. Combat has
  Before range, Range, Strikes, Damage, Press, and End of round. A
  referendum has Terms, Votes, Result, and After. An internal step, such
  as `goingToTorpor`, maps to the cell a player would say they're in.
- **The `Record` types make a new step a compile error until it has a
  cell.** A new combat step must already be listed in `settleCombat`,
  `combatDecision`, and `applyCombatPass`. This is a fourth list, so it's
  the one built so that it can't be forgotten.
- **Derive the tracker on every paint, and never store it.** It's scoped
  to a live frame.
- **The sentence names the step in plain words**, such as "Anarch Revolt:
  waiting for blocks." It names whose decision it is when this client is
  asked. For other seats, check what the `sync` message tells a guest
  before promising a name.
- Keep `frameLine` as it is. The stack panel is the debug view.

**Tests:** no cell label is empty, and `trackerFor` on a frame at each
cell marks the cells before it done and the cells after it next.

### 3.2 Event playback

**From:** comparison §6.2. **Cost:** medium. **Engine:** no change.
**Owner:** question 9.

**Built in 0.12.17.** `scenesFrom`, `SCENE_MS` (a `Record` over
`LogWeight`), `sceneMs` and `catchUp` are in `src/ui/playback.ts`; the loop
fills `#playback` with `sceneBannerMarkup` without repainting the table.
The build made these choices, which the design left open:

- A minor line with no scene before it in the same batch is dropped.
- **A long queue plays faster.** Bots move faster than a banner reads, so
  with more than two scenes waiting, each shortens in proportion, never
  below 400 ms. Otherwise the banner falls further behind the table.
- **Continue** is the `continueEvents` key, C by default.
- Both switches are in **Settings > General > Events**.

**Today:** bots wait `aiDelayMs` before each move: **Instant**, **Fast**
(400 ms), **Normal** (900 ms), **Slow** (1.8 s), or **Very slow** (3 s).
So bot turns are already paced move by move. What isn't paced is one
move that makes many events, such as a combat's damage, a torpor, and a
burn, which all land in one repaint.

**Design:** a queue of scenes, drawn as a banner over the table:

```ts
export interface Scene { firstEvent: number; line: LogLine; card?: string; ms: number }
export function scenesFrom(events: readonly GameEvent[], from: number, state: GameState): Scene[];
```

- `scenesFrom` turns the events since the last paint into one scene per
  narrated line, through `narrate`, so the words match the log. A minor
  line joins the scene before it.
- A scene's time comes from its `LogWeight`: 3 seconds for a major line,
  1.5 seconds for a normal one.
- **The banner never holds back a decision.** Meia Lua makes the next
  prompt wait. Here, the pass clock runs on the host, so a guest whose
  prompt waited behind a banner would lose time it never saw. The
  decision bar appears at once, and the banner plays beside it.
- **Continue** skips to the end of the queue, and has a key in
  **Controls**.
- A switch, **Show events one at a time**, on by default.
- A second switch in the table's **Settings > General**, **Wait for
  events before my decision**, off by default (owner, December 4,
  2026). When it's on, the decision bar appears after the last scene or
  after **Continue**. It's a setting on this client only: the pass clock
  still runs on the host, so with the clock on, a player who turns it on
  spends clock time watching. Say so in the switch's tooltip.
- On a guest, the scenes come from the masked log, so the banner shows
  only what that player may see.
- Joining a game or reloading doesn't replay old events. The queue
  starts at the event count of the first paint.

**Tests:** `scenesFrom` on a recorded combat gives the scenes in event
order; a first paint gives none; a masked log gives masked lines.

### 3.3 The card chain

**From:** comparison §6.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.09.** `chainFor`, `ChainLink`, and `seatColorFor` are in
`src/ui/chain.ts`; `chainRow` in `render.ts` draws the chain at the end
of the action strip, under a **PLAYED** label, with the combat's cards
after a **COMBAT** label. The build made these choices, which the design
left open:

- A card that was cancelled stays in the chain, struck through, with
  "cancelled" in its tooltip. `ChainLink` gained an optional `canceled`.
- A combat inside the action is tracked by `CombatBegan` and
  `CombatEnded`, so a card played after the combat ends is back outside
  it.
- **Seat colours are fixed by seat position, not chat colours.** Nothing
  maps a chat sender to a seat today, and a colour that changed when
  someone re-picked theirs mid-game would make the chain harder to read.
- Each link carries `data-zoom`, so the card's scan shows on hover, as
  in the log.
- `chainFor` reads only `CardPlayed` and `CardCanceled`, which `wire.ts`
  declares public, so it names no hidden card.

**Design:** beside `actionStrip`, show the cards played into the current
action, in order, each framed in its player's colour.

```ts
export interface ChainLink { card: string; seat: SeatId; mode: string | null; inCombat: boolean }
export function chainFor(state: GameState): ChainLink[];
```

- `chainFor` walks the event log back to the event that announced the
  innermost open action, and collects the card plays after it. Derive it
  on every paint; never store it.
- Cards played in the action's combat belong to the chain, grouped under
  **Combat**.
- The chain is empty when no action is open, and starts again at the
  next action.
- A seat's colour is its chat colour where it has one (`setColor` in the
  protocol), and a fixed colour by seat position otherwise.
- Every card played is public, so the chain reveals nothing new.

**Tests:** an action with two modifiers and a reaction gives three links
in order; a new action starts empty; a card played in that action's
combat is marked `inCombat`.

### 3.4 Stacked copies

**From:** comparison §6.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.19.** `stackPermanents` is in `src/ui/stacks.ts`. The
build made these choices, which the design left open:

- Only cards in play stack. A minion carries blood, so it never would.
- **Every field but the id must match**, not only name, controller and
  lock state, so any state of a copy's own keeps it apart. The card that
  is open draws alone too.
- A spread stack closes at the next decision (`dp.seq`).

**Design:** draw identical cards in play once, marked ×N, when nothing
tells them apart.

- Two entries stack only when they share name, controller, and lock
  state, and have no counters, no attached cards, and no option in the
  current decision.
- **An entry with an option is drawn alone.** A stack hides which copy an
  option belongs to, and an option drawn on a card is a claim about that
  card.
- Clicking a stack spreads it out until the next decision.

**Tests:** two plain copies stack; a locked copy, a copy with a counter,
and a copy with an option each stay apart.

### 3.5 Card movement

**From:** comparison §6.2. **Cost:** medium. **Engine:** no change.

**Built in 0.12.20.** `movesBetween`, `snapshotCards`, `playMoves`,
`endMotion` and `motionAllowed` are in `src/ui/motion.ts`. The build made
these choices, which the design left open:

- A card nested in another card (an attached card) rides with it and
  isn't measured on its own.
- A card that left the table slides to its mat's ash heap pile. A card
  played from hand keeps its id, so it slides from the hand to the table.
- **Motion** is in **Settings > General**.

**Today:** each paint rebuilds the table (`paint()` replaces `.shell`),
so a moved card jumps.

**Design:** before a paint, record the position of every element that
carries a card id (`data-id`). After the paint, start each one that
moved at its old position and slide it to the new one with a CSS
transform, over 250 ms.

- A card that left the table slides to its pile when the pile is on
  screen, and fades otherwise.
- On a guest, a card that goes face down gets a new stand-in id (`rekey`
  in `AliasBook`), so the animation can't follow it, and it fades. That's
  correct: the table can't follow it either.
- An animation never blocks input. A paint during an animation ends it
  at once.
- No motion under `prefers-reduced-motion`, or when the **Motion** switch
  in **Settings** is off.
- Keep scroll restoring as it is (`SCROLL_KEEPERS`).

**Tests:** `movesBetween(before, after)`, a pure function over two maps
of id to rectangle, returns the moved, added, and removed ids.

### 3.6 Blood and pool flow

**From:** comparison §6.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.21.** `flowValues`, `flowsBetween` and `playFlows` are
in `src/ui/motion.ts`; the table marks each amount with `data-flow`. The
build made these choices, which the design left open:

- The values come from the view, never from the screen: pool per seat,
  blood per minion, counters per uncontrolled vampire.
- **A change shows as a rising +N or −N**, because blood is drawn as
  pips, which have no number to count.
- A fall pairs with a rise only when that rise is the only one of the
  same amount and the fall is the only fall of that amount. At most five
  drops fly.

**Design:** when blood or pool changes between two paints, count each
number to its new value. When one amount fell and another rose by the
same amount in the same paint, send drops from the first to the second.

- Work from the difference between two views, never from events, so a
  first paint or a reload shows nothing moving.
- When more than one pair could match, count the numbers and draw no
  drops. A wrong arrow is worse than none.
- The **Motion** switch from 3.5 covers it.

**Tests:** `flowsBetween(before, after)` pairs a pool loss of two with a
blood gain of two, and pairs nothing when two changes could match.

### 3.7 Seat badges relative to you

**From:** comparison §6.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.22.** `seatBadge` and `BADGE_LABEL` are in
`src/ui/seatbadge.ts`. The build made these choices, which the design
left open:

- An ousted player sees no badges, like a spectator.
- At four seats, the seat opposite you is both grand-prey and
  grand-predator, and its badge reads "across".

**Today:** the mats are drawn in table order starting from you
(`seatsAroundTable`), and each mat has a "prey · predator" line.

**Design:** a badge on each mat names the seat's relation to you, in a
colour fixed per relation: prey, grand-prey, grand-predator, and
predator. At a six-seat table, the seat opposite you is "across".

- Compute the relation with `preyOf` and `predatorOf`, which `render.ts`
  imports already, so it stays right after an oust.
- A spectator sees no badges.

**Tests:** after your prey is ousted, the old grand-prey's badge reads
prey.

### 3.8 Ready-minion glow

**From:** comparison §6.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.23.** `glowingMinions` is in `src/ui/glow.ts`. The build
made these choices, which the design left open:

- Only `takeAction` options light a minion, and only when the turn frame
  is on top of the stack.
- **Glow** is in **Settings > General**, beside **Motion**, because Tips
  (8.4) isn't built yet. The pulse stops under reduced motion.

**Design:** in your own minion phase, a minion glows when the decision
offers it an action.

- Read the options `actionsByTableCard` already indexes, not the lock
  state. A ready minion with no legal action doesn't glow.
- Only your own decision lights anything. Another seat's options never
  reach your table.
- A **Glow** switch in **Settings**, beside **Tips** (8.4).

### 3.9 Smaller helpers

**From:** comparison §6.2. **Cost:** low each. **Engine:** no change.

**Built in 0.12.24.** `tableOwner`, `tableCardName`, `optionTargets` and
`groupByOwner` are in `src/ui/pointers.ts`, and `voteBreakdown` is in
`src/ui/stagewindow.ts`, built on the window's own rows. The build made
these choices, which the design left open:

- The large view of a player's area is for reading only: it carries no
  moves, so an option stays on the table where its menu opens.
- Option buttons in the bar, the play menus, and the windows carry
  `data-targets`, the table cards they name.
- Targets are grouped only in a stepped menu's question, and only when
  they belong to more than one seat.

The comparison lists four smaller helpers, each render only:

- **A large view of one player's area:** clicking a mat's name opens a
  dialog that draws that `seatMat` at full width.
- **Where a vote total comes from:** hovering the total in `voteStrip`
  lists the votes by group, such as a vampire's title, a card, and the
  Edge. Read the one vote count in `derived.ts`; don't count again. The
  referendum window (3.11) shows the same split in its seat rows, so the
  hover serves the minimized strip.
- **The minion a button names:** hovering an option button outlines the
  minion or card it acts on. Read the ids the way `whoPlays` and
  `resolveId` do.
- **Targets grouped by owner:** a play menu groups its targets by the
  seat that controls them, and hovering one previews the card through
  the hover preview's `data-zoom`.

### 3.10 Combat window

**From:** owner request, December 4, 2026, after Meia Lua's combat
screen. **Cost:** medium. **Engine:** no change. **Messages:** no change.

**Built in 0.12.13.** `stageWindowFor`, `stageWindowKey`, and
`innerStageFrame` are in `src/ui/stagewindow.ts`; `stageWindowMarkup` in
`render.ts` draws the window inside `.main`, beside the table scroller.
The switch is `stageWindows` in `UiSettings`, and the key is **W**
(`stageWindow` in `keybinds.ts`). The build made these choices, which the
design left open:

- **The window covers the whole table area**, so every option on a table
  card counts as covered unless it's drawn on a combatant. A pure function
  can't know which cards sit under a centred box, and treating them all as
  covered is the reading that can't lose a move.
- `stageWindowFor(state, dp, you, table)` takes the table index
  (`actionsByTableCard`) instead of the design's `drawnInWindow`: the
  module decides what it draws on the combatants, and `covered` is the
  rest. `covered` holds options, not ids, so the footer can draw them.
- **A Minimize is remembered by a key**, the window's kind and its place
  on the stack (`stageWindowKey`), and the loop forgets it on the first
  paint whose stack would open a different window or none.
- **A combatant that left play** shows its name from its owner's ash heap,
  where its card went; a minion's card id is its minion id. Failing that,
  the id.
- An ally's life is drawn as plain pips with its number, because it has no
  capacity to measure blood against.
- While the window is open, an otherwise empty band says the combat is in
  the window, instead of "nothing on the stack".

**Today:** `combatStrip` in `render.ts` draws one line inside the stage
band (`stage()`): the round, the range, the raw step id, both combatants
as small scans with blood pips, the strikes, and the pending damage. The
band keeps a minimum height so that the table never jumps when a frame
opens or closes (owner request; the comment on `stage()` says why).

**Design:** while a combat frame is on the stack, a window opens over the
middle of the table.

- **It covers the table area only.** The hand, the log, and the chat stay
  visible and usable. The window is a sibling of the table scroller, not a
  child, so it stays put when the table scrolls.
- **It isn't modal, and the decision bar is its footer.** While the window
  is open, the whole bar (every button, Pass, the clock, Hint, and 4.1's
  **Cards you can play now**) is inside it, and the footer never scrolls
  away. That keeps one place to answer. Changed at the owner's request,
  2026-12-23: the buttons were at the far end of the screen from the fight
  they belonged to.
- **Contents, top to bottom:**
  - A header, such as "Combat · Round 2 · Close range", and
    **Minimize**.
  - The step tracker from 3.1 (`trackerFor` on the combat frame), with
    its plain sentence.
  - The acting minion on the left and the opposing minion on the right.
    Each shows its whole card (358:500, sized with `--cw` and `--ch`)
    with the text beside it: its name, its controller's seat, its blood as
    pips against its capacity, the cards attached to it (equipment and
    retainers), and its strike this round. A locked card stays upright and
    says "Locked". Damage waiting to land on a combatant shows with its
    text, marked "agg" when it's aggravated.
  - The cards played in this combat: the `inCombat` links of 3.3's chain,
    each framed in its player's colour.
- **A combatant that left the table mid-combat** shows as "left combat"
  with the name the frame holds. A derived read must be total, so read
  it with `findMinion`, never `getMinion`.
- **It shows nothing the strip doesn't, except public cards:** the cards
  attached to the combatants and the chain. A guest's state is already
  masked by `wire.ts`, so a guest sees nothing new.
- **The window never hides a legal move.** A decision can draw an option
  on a table card (`actionsByTableCard`), such as a weapon's strike, and
  the window can cover that card. Each such option is an ordinary button
  in the footer, so keys 1–9 reach it. A combatant's options sit under its
  name, votes sit with the other votes, and the rest sit under **On the
  table**. It's the same option id from the one `DecisionPoint`, not a
  second rules question.
- **Minimize** shrinks the window to today's strip in the band, and the
  strip gets a **Restore** button. The decision bar goes back under the
  hand. Whether it's minimized belongs to this
  client, not the game: no message, nothing saved. It resets when a paint
  finds no combat frame, so the next combat opens full size.
- **The window closes the moment the combat ends** (owner, December 4,
  2026, §12 question 15). It's drawn only while a combat frame is on the
  stack, so it never shows a finished combat as if it were current, and
  closing it never needs a click. 3.2's banner then says what happened.
- **A switch in the table's Settings > General, Combat and vote
  windows,** on by default. Off draws the strips only, as today. A key in
  **Controls** clicks **Minimize** or **Restore** (`keybinds.ts` only
  clicks a button already on screen).
- **The band keeps its height and its action strip** whether the window
  is open or not, so opening and closing the window moves nothing else.
- **Which frame:** the window reads the same combat frame `combatStrip`
  reads. When a combat and a referendum are both on the stack, the inner
  one gets the window and the other stays a strip (check the stack's
  order, §13).
- **Everyone at the table sees it**, spectators included, as they see the
  strip today.
- **Scans in the window carry `data-zoom`** for the hover preview and
  never `data-id`, so 3.5 doesn't animate a combatant as a card that
  moved.

The decisions live in a new pure module, `src/ui/stagewindow.ts`, shared
with 3.11; `render.ts` only draws the result:

```ts
export type StageWindow =
  | { kind: "combat"; frame: CombatFrame; tracker: Tracker | null;
      chain: ChainLink[]; covered: string[] }
  | { kind: "referendum"; frame: ReferendumFrame; tracker: Tracker | null;
      tally: VoteTally; covered: string[] };
/** null when no combat or referendum is open. `covered`: the ids of the
 *  options drawn on table cards the window hides. */
export function stageWindowFor(
  state: GameState,
  dp: DecisionPoint | null,
  drawnInWindow: ReadonlySet<string>,
): StageWindow | null;
```

**Tests:** no combat frame gives `null`; a combat frame gives a combat
window; with both a combat and a referendum open, the inner one wins. In
a decision that offers a strike on a combatant's weapon and an ability
on a card outside combat, the strike isn't in `covered` and the ability
is. Every option the decision draws on a table card is either on a
combatant or in `covered`, so none is lost. A combatant that left the
table gives "left combat" without throwing.

### 3.11 Referendum window

**From:** owner request, December 4, 2026, after Meia Lua's voting
screen. **Cost:** medium. **Engine:** no rule change; one count may move
into `derived.ts`. **Messages:** no change.

**Built in 0.12.14.** Choices made where this section is silent:

- **Not cast** counts every vote the whole table can see: vampires'
  votes, the Edge, votes granted by cards in play, and the calling card's
  vote. It leaves out political action cards in hand and votes bought
  with blood. The engine's count still includes those, for the settled
  test.
- A source that can vote either way is counted once, at its larger size.
- The tally includes votes no Methuselah casts (a blood hunt's Urban
  Jungle votes, and votes added for), the same total `resolveReferendum`
  uses. A note under the bar names them only when there are some.
- A referendum that must fail (`forcedFail`) shows **Would fail**
  whatever the totals.
- Vote and cancel options on table cards are buttons in the window's
  footer, which is the decision bar (3.10). Changed at the owner's request,
  2026-12-23: the buttons were at the far end of the screen from the fight
  they belonged to.
- The header reads "card name · called by seat", or "Blood hunt · called
  by seat".
- An ousted seat gets no row.
- Sources are labelled by name: a vampire's name, "the Edge", "calling
  card", the granting card's name, or "card from hand".
- `RenderInput.stageWindows` absent reads as off, so older screen tests
  keep drawing the strips. The loop always passes the stored switch,
  which defaults to on.

**Today:** `voteStrip` draws the card name, the terms (`termsSummary`),
the caller, the raw step id, the totals with "would pass" or "would
fail", and each seat's votes for and against.

**Design:** the same window as 3.10, with the same position,
**Minimize**, switch, key, and the same rule that it never hides a legal
move. It also closes the moment the referendum ends, and 3.2's banner
then gives the result (owner, December 4, 2026, §12 question 15). Its
contents, top to bottom:

- A header: the card name, or "Blood hunt", the caller, and
  **Minimize**.
- The whole card (358:500) beside its terms, written out in full
  (`termsSummary`), and the tally.
- The step tracker from 3.1: Terms, Votes, Result, and After.
- **The tally:** For, Against, and Not cast, as a bar and as numbers,
  with "Would pass" or "Would fail". Keep `voteStrip`'s test: more for
  than against passes, and ties fail (p. 28). It's the same test
  `resolveReferendum` makes, so the window and the result can't
  disagree.
- **A row for each seat still in the game:** its votes for, against, and
  not cast, each split by source, such as a vampire's title, a card, or
  the Edge. This row replaces the hover that 3.9 designed for the strip.
- In a blood hunt, keep the strip's note that "votes against blood hunts"
  are added at the tally.

**Not cast** needs care, because some votes are hidden:

- It counts only votes the whole table can see: the votes of vampires
  who could still vote and haven't, and the Edge's vote. A vampire that
  is abstaining (`abstaining`) or has spent its votes (`usedSources`)
  adds nothing, and a vampire in torpor can't vote (p. 34).
- Cards in hand can add votes nobody else can see. The label reads **Not
  cast (on the table)**, and its tooltip says that cards in hand can add
  more. The window never says a referendum is settled.
- **One count, not two.** `VtesEngine.referendumDecided` already counts
  the votes still to come from public information. Move that count into
  a pure function in `derived.ts`, beside the one vote count, and have
  the engine and the window both call it. If the count is already there,
  call it (check, §13).

**Tests:** a titled vampire that hasn't voted counts under Not cast, and
moves to For once it votes. An abstaining vampire counts nowhere. A tie
reads "Would fail". The engine and `stageWindowFor` import the same
not-cast count from `derived.ts`.

### 3.12 Phase bar

**From:** owner request, December 4, 2026. **Cost:** low. **Engine:** no
change. **Messages:** no change.

**Built in 0.12.07.** `phaseBarFor(state, you)` and `PHASE_LABEL` are in
`src/ui/steps.ts`; `trackerMarkup` in `render.ts` draws every tracker.
The build made these choices, which the design left open:

- The row's order is the `Record`'s own key order, so the labels and the
  order are one list.
- A count rides on the current cell only, and 0 is still drawn ("no
  transfers left" is a reading).
- `phaseBarFor` takes the client's seat, and **Your turn** shows only
  when the client holds exactly one seat; hotseat gets no badge.
- Done cells carry a tick, so the bar doesn't rely on colour alone.
- The narrow form is a CSS media query below 1,280 px wide, not a
  measurement, because the estimate says the full bar fits at 1,280 px
  (§13).

**Today:** `turnStatus` in `render.ts` prints "Turn N · seat · phase" in
the header (`.top`).

**Design:** a bar of five cells across the header: Unlock, Master,
Minion, Influence, and Discard.

- The labels are a `Record<TurnPhase, string>`, so a new phase is a
  compile error until it has a label.
- The current phase is lit, earlier phases show as done, and later
  phases show as next. That's the `Tracker` shape from 3.1, so one
  function, `phaseBarFor(state): Tracker | null`, goes in `steps.ts`, and
  one set of styles draws both.
- The current cell carries the count the turn frame holds: master phase
  actions left in the master phase, and transfers left in the influence
  phase (`masterActionsLeft` and `transfersLeft`, which `frameLine`
  already prints). Both are public.
- Under the bar, one line reads "Turn N · seat name", with **Your turn**
  when the seat is this client's.
- The bar stays on the turn's phase while other seats act out of turn. A
  combat or a referendum is the windows' job, not the bar's.
- With no turn frame, the bar isn't drawn, and the line reads "No turn in
  progress", as today.
- The header grows by one line. It's always there, so it moves nothing
  during play. Check that the bar fits at 1,280 px wide beside the host's
  full row of buttons (**Undo**, **Undo action**, **Save**, **Load**,
  **Download Log**, **Restart**, **How to Play**, **Moderation**,
  **Settings**, and **Leave**). If it doesn't, each cell shrinks to its
  first letter, with the full name in a tooltip.
- A skipped phase (4.8) shows as done, like any finished phase.
- 8.4's phase tips attach to these cells on hover.

**Tests:** at each phase, the earlier cells are done and the later ones
next; the master and influence cells carry their counts; no turn frame
gives `null`.

## 4. Making choices

### 4.1 Playable cards beside the choice they change

**From:** comparison §3.2. **Cost:** low. **Engine:** no change.

**Built in 0.12.12.** `src/ui/playrow.ts` holds `PLAY_ROW`, `rowApplies`,
and `playRowFor`. The build made these choices, which the design left
open:

- `PLAY_ROW` is a `Record` over every window, so a new window is a
  compile error until someone decides whether the row belongs there. A
  block question is recognised by its `declareBlock` option, not by a
  window.
- `playRowFor` takes `playsByCard(dp)` as an argument instead of calling
  it, so the pure module doesn't import `render.ts`.
- A click on a scan in the row selects its hand card, as clicking the hand
  card does. The play menu opens on the hand card, so there's one menu,
  not a second copy in the bar. The open card is ringed in the row.
- The row replaces the bar's "From hand" hint in its windows, since it
  names the cards the hint pointed at.
- A row scan carries no `data-opt`, so it gets no key number and plays
  nothing by itself.
- A card whose only play is a discard takes its name from the hand.

**Today:** a hand card with a legal play is lit and opens a play menu
(`playsByCard` and `playMenu` in `render.ts`). In combat, the strike
buttons sit in the decision bar and the cards sit in the hand. This doc
didn't re-read how the strike window draws; read it before building.

**Design:** in decisions where a card play answers the same question as
the buttons, the decision bar gets a row, **Cards you can play now**.
Each playable card shows as a small image that opens the same play menu
as the hand card.

- The windows are the combat windows (`combat.beforeRange`,
  `combat.range`, `combat.beforeStrikes`, `combat.chooseStrike`, and
  `combat.press`), the block decision, and votes.
- Build the row from `playsByCard(dp)`, the index the hand uses. Don't
  filter it: a row that leaves out a playable card is a false claim the
  other way.
- The hand card stays lit, so players still find it where they look.

**Tests:** every `playCard` option in a combat decision appears in the
row, once per card; a decision with no card plays has no row.

### 4.2 Transfer planning with one confirmation

**From:** comparison §3.3. **Cost:** medium. **Engine:** possibly one
field on the transfer options.

**Built in 0.12.16.** The engine states each transfer's cost as
`transfers` on `transferToVampire` and `transferToPool`. `livePlan`,
`transferRows`, `nudgePlan`, `planButtons` and `runPlan` are in
`src/ui/transferplan.ts`. The build made these choices, which the design
left open:

- A press first undoes the opposite planned step on the same vampire, so
  +1 then −1 is no plan, not a move and a take-back costing 3 transfers.
- A plan never uses more transfers than are left, by the options' own
  `transfers`. A button that would change nothing is drawn disabled.
- Any other answer clears the plan. A plan that stops early says so in a
  notice that names the vampire.

**Today:** each transfer is its own decision and its own click, through
the `inf:add` and `inf:take` options. The turn frame holds the transfers
left (`transfersLeft`).

**Design:** each vampire with an `inf:add` or `inf:take` option gets `+1`
and `−1` buttons. The player plans every transfer, sees the plan, and
confirms once.

```ts
interface TransferPlan {
  /** The decision the plan was made on. */
  seq: number;
  /** Option ids, in the order they are sent. */
  steps: string[];
}
```

- The plan is UI state. **Confirm** sends the steps one at a time through
  `choose()`, so the command log, undo, and replays stay as they are.
- **Check each step is still offered before sending it**
  (`stillOffered`). Over a network, the decision can move between two
  sends. Stop at the first step that isn't offered, and say which.
- **The preview doesn't compute rules.** It shows the planned change per
  vampire and the transfers it uses. If the transfer options don't say
  what they cost, add a `transfers` field to them in the engine, the way
  `castVote` carries `toll`, rather than teaching the screen what a
  transfer costs. Legacy cards can change that cost.
- Plan only `inf:add` and `inf:take`. Drawing a crypt card (`inf:crypt`)
  and moving a vampire out (`inf:out`) stay one click each, and clear
  the plan, because each changes what can be planned.
- **Undo** steps back one transfer, not a whole plan.
- The plan is dropped when the decision moves to anything other than
  this seat's influence phase.

**Tests:** a three-step plan sends three commands; a plan whose second
step stops being offered sends one and reports it; the preview's
transfer count matches the options' `transfers` fields.

### 4.3 Misclick guard

**From:** comparison §6.3. **Cost:** low. **Engine:** no change.

**Built in 0.12.11.** `src/ui/misclick.ts` holds `guardMs`, `isGuarded`,
and `guardNow`. The build made these choices, which the design left open:

- The guard holds only the decision's **Pass** (**No block**). Every
  block stays clickable, and so does every card play.
- The switch is drawn by the one `controlsPanel`, so it's in both the
  menu's **Settings > Controls** and the table's.
- The guard ends without a repaint: a timer re-enables the held button,
  so a drag in progress isn't thrown away. `setBusy` leaves a held button
  disabled, because the end of a submit is often the paint of a block
  question.
- The bar fills from how far the guard had run when the bar was drawn,
  so a repaint during the guard doesn't restart it.

**The design was wrong about keys needing no code.** `optionButtons`
skipped every disabled button, and that changed what the keys press. The
primary key, seeing only one block left, would have declared it. The
numbers drawn on the buttons would have shifted by one when the guard
ended. A held button now stays in that list, and `onKey` refuses it
because it's disabled.

**Design:** when a block question appears, **No block** stays disabled
for 1.5 seconds, with a bar that fills until it's ready.

- `guardMs(dp)` returns 1,500 for a decision with a `declareBlock`
  option and 0 otherwise. It's a function so other windows can join
  later.
- The guard starts the first time a decision's `seq` is drawn, and a
  repaint mustn't restart it. Keep `{ seq, startedAt }` in the loop, the
  way `SCROLL_KEEPERS` keeps scroll: restoring a widget after a repaint
  means restoring everything the repaint threw away.
- Keys obey the guard with no extra code, because a key only clicks a
  button already on screen, and a disabled button ignores the click.
- The guard doesn't extend the pass clock.
- A **Misclick guard** switch in **Settings > Controls**, on by default.

**Tests:** `guardMs` for a block decision and for a minion-phase
decision; the guard survives a repaint with the same `seq`, and starts
again on a new one.

### 4.4 Standing auto-pass switches

**From:** comparison §6.3. **Cost:** medium. **Messages:** one.
**Owner:** question 14.

**Design:** three switches for your own seat, beside the existing
auto-pass toggle, each off by default:

- **Don't ask me to block undirected actions:** passes a block question
  about an action not directed at you. Directed actions still ask.
- **Only these minions block:** a set of your minions. A block question
  that offers only the others passes.
- **Don't wait on these cards:** marked hand cards. A question whose only
  plays are marked cards passes.

Each switch passes only when every non-`pass` option is one it excludes,
and the pass goes through the random wait from 2.2. The switches run on
the host, beside the pass clock; a guest sends its switches with a
`setAutoPass` message. None changes the engine's rules: each takes the
`pass` the engine offers.

They sit beside **Never auto-skip a player** the way the existing toggle
does: the player turns them on, for their own seat. They're still a new
kind of automatic answer. The owner allowed them on December 4, 2026.

**Built (0.13.66):**

- **The rule** is `switchedPass` in `src/ui/passswitches.ts`, pure. A
  decision passes only when it offers a `pass`, has at least one other
  option, and every other option is one a switch that is on declines. A
  lone pass stays the lone-pass toggle's, so a switch can't turn that on
  by the back door. The answer is the option whose kind is `pass`, never
  `options[0]`.
- **What each switch declines.** Undirected: a `declareBlock` option when
  the action on top of the stack isn't directed at the deciding seat.
  Only these minions block: a `declareBlock` whose `minion` isn't in the
  set (null is off; on with nobody ticked means none of them blocks).
  Don't wait on these cards: a `playCard` whose `card` (the instance id,
  not the id string) is marked. Nothing else is ever declined: an
  ability, a cancel, an unmarked card or an allowed blocker means the
  seat is asked.
- **"Directed at you"** is the rulebook's: "an action of one Methuselah's
  minion that targets one or more other Methuselahs, or the minions or
  cards they control" (glossary, p. 42; Who May Attempt to Block, p. 25).
  The announcement already folds a targeted minion or card into its
  controller's seat (`ActionFrame.target`), so the test is
  `directed && target === seat`. That question now has one home,
  `actionDirectedAt` in `src/engine/derived.ts`. The "Only usable during
  an action directed at you" rule (`compile.ts`) and the "…directed at
  their controller" static (`derived.ts`) were both asking it inline, and
  now call it. No rule changed. A rush at your minion is directed at you,
  so it still asks. An action directed at another seat isn't directed at
  you, so a block there (only a card allows one, p. 25) is declined too.
- **Where it runs.** In `LocalTransport`, on the host, through
  `autoPassOption`, beside the lone pass: the same 1 to 3 second wait from
  §2.2, the same masked view while it runs (the screen never turns to
  the seat being passed for), and undo steps back past it as it does past
  a lone pass. Bots are untouched: a seat an agent plays is the agent's.
  **The switches never act on your own turn** (a build decision in
  0.13.66, following "never auto-skip a player"; not an owner ruling).
  They use the same test the pass clock spares a seat by (`onOwnTurn`
  in `transport.ts`, which `passClockApplies` also calls), so a master
  phase with every master in hand marked is still asked. The lone-pass
  toggle is unchanged and has no turn test: a lone pass is a question
  with one answer.
- **Checked on arrival** (`setPassSwitches`, through `cleanPassSwitches`):
  a malformed shape is refused whole. A blocker must be a minion that
  seat controls and a card must be in its hand. Any other id is dropped.
  A marked minion or card that later leaves play or the hand simply stops
  mattering.
- **The guest fix.** Until now a guest's own auto-pass checkbox was
  stored on its screen and never reached the host, so it did nothing.
  One guest-to-host message, `setAutoPass { on, undirected, onlyBlockers,
  skipCards }`, now carries the existing toggle and the three switches.
  `PeerTransport.sendAutoPass` sends it on every change and when the
  table opens, a reconnect included. The host (`HostSession.onSetAutoPass`)
  takes the seat from the connection, maps the stand-in ids back through
  the alias book, and ignores a spectator. The protocol version is
  unchanged: the message is additive, as `wait` was.
- **What's kept.** "Don't ask me to block undirected actions" is kept
  across games, per seat, in settings (`passUndirected`), like the
  toggle. The minion and card sets are per game, so they live in memory
  on the table (`DebugApp`).
- **UI.** In Settings, under the auto-pass rows, for your own seat only
  (none in hotseat or for a spectator): the undirected box, the "Only
  these minions block" box with a box per minion you control (greyed
  while it's off), and a box per card in your hand. Two copies of a card
  are listed as "Name" and "Name (2)".
- Tests: `tests/ui/autopass-switches.test.ts`,
  `tests/net/autopass-switches.test.ts`, and two render tests in
  `tests/ui/render.test.ts`.

### 4.5 Hand copies together

**From:** comparison §6.3. **Cost:** low. **Engine:** no change.

**Today:** built in large part. A player drags hand cards to reorder
them (`orderHand` in `render.ts`), and a new card lands at the end.

**Design:** a new card lands after the last copy of the same name, if
there is one. `orderHand` needs the card names for that
(`T extends { id: string; name: string }`). Check where the order is kept
before adding anything to keep it across a reload.

**Built (0.13.63):** `orderHand` takes `T extends { id: string; name: string }`
and places each card the order has never seen right after the last copy of
its name shown, or at the end when there is none. Fresh cards go in one at
a time in the engine's order, so two new copies of one card land together.
Where the order is kept: in memory, in `DebugApp.handOrder` in `loop.ts`,
per seat. It does not survive a reload, and nothing was added to keep it
(a reload starts the hand over in the engine's order, as before). One small
addition the order store did need: `rememberHandOrder` (in `render.ts`)
folds the hand as shown back into that order on every paint, called from
`rememberHand` in `loop.ts`. Without it a player who never dragged a card
had no order for a new card to land in (the order was empty until the first
drag), and a card placed by its copy would have jumped to the end when the
copy was played. Ids of cards no longer in hand stay in the order, so an
undo that brings a card back finds its old place. Drag-reorder is unchanged.
Tests: `tests/ui/hand-copies.test.ts`.

### 4.6 Why a card can't be played

**From:** comparison §3.5. **Cost:** high. **Engine:** yes. **Messages:**
a new field on the decision.

**Today:** a hand card with no legal play is drawn greyed (the
`unplayable` class in `handStrip`). Clicking it opens nothing. The
option enumerators filter in silence, so only the engine knows why a
card is missing.

**Design:**

```ts
export type RefusalCode =
  | "window"      // nothing lets it be played in this window or phase
  | "actor"       // no minion of yours can play it now
  | "discipline"  // no minion has the discipline at the level it needs
  | "clan" | "sect" | "title" | "capacity"
  | "cost"        // nothing can pay its cost
  | "target"      // nothing it could target
  | "limit"       // a once-per limit is used up
  | "barred"      // a card in play forbids it
  | "other";

export interface Refusal { code: RefusalCode; detail?: string }

export interface DecisionPoint {
  // The four fields it has today, and:
  /** Each of the deciding seat's hand cards with no option, and why. */
  unplayable?: Record<CardInstanceId, Refusal>;
}
```

The design points:

1. **The reason comes from the gate that refuses.** Each gate that
   returns a `boolean` today becomes a function that returns
   `Refusal | null`, and the old boolean becomes a check that it returned
   `null`. With one function, the reason and the refusal can't drift
   apart. Start with `meetsRequirements`, which covers discipline, clan,
   sect, title, and capacity, and has been forgotten four times.
2. **One card, one reason.** Each minion can refuse a card for a
   different reason. Report the reason of the minion that got furthest
   through the gates, in this order: window, actor, requirements, cost,
   target, limit, barred. A player who sees "Needs superior Animalism"
   while one vampire has basic Animalism learns the useful thing.
3. **Only the deciding seat gets reasons, and only for its own hand.** A
   reason names card text and the public board, which that player can
   see already.
4. **The map passes through `wire.ts`.** Its keys are card ids, so a peer
   must get them as stand-ins. Test that the rewrite reaches object keys.
5. **Start with the commonest refusals.** First tally them: run `npm run
   simulate` over 200 games with refusals counted by code. Build those
   reasons, and report the rest as `other`, drawn as "Not playable now".
6. **The fuzz gets a new invariant:** every hand card of the deciding
   seat is either in an option or in `unplayable`. It catches a card
   that vanishes with no recorded reason, which no test can see today.
7. **Bots don't read it.** They choose from options, as they do today.

**Render:** clicking a greyed card shows its reason in a small note on
the card. The words live in one `Record<RefusalCode, (r: Refusal) =>
string>`.

**Before building:** this touches the option enumerators, the heart of
the engine. Write a gate-by-gate plan, with each gate's file, line, and
the reason it returns, and take it to the owner before kernel code.

**Tests:** for each reason, one card refused for it and one card that
isn't, on the same board, plus the fuzz invariant over the standing
seeds.

#### 4.6.1 Gate-by-gate plan (for owner review)

Mapped from the tree on December 5, 2026. Line numbers are today's and
will drift; the function names won't.

**How a reason is recorded.** Point 1 says the reason comes from the gate
that refuses. Most gates drop one minion, mode, or target rather than the
whole card, so a card's reason is the best of many. The plan records each
drop where it happens and keeps the best per card:

- **`src/engine/refusals.ts`** (new, pure, with its own test) holds
  `RefusalCode`, `Refusal`, a `Record<RefusalCode, number>` of ranks, and
  `RefusalSink`. `record(cardId, refusal)` keeps the highest-ranked
  reason for each card; on a tie, the first stays. The ranks follow
  point 2: `other` 0, `window` 1, `actor` 2, the five requirement codes
  3, `cost` 4, `target` 5, `limit` 6, `barred` 7.
- **`PlayContext` gains `refuse?: (r: Refusal) => void`.** `handlerOptions`
  points it at the hand card being asked. A gate calls it, then drops
  exactly as it does today, so no option list changes.
- **The three shared requirement gates return a reason.** Each boolean
  becomes a `=== null` check over the new function, so every other caller
  (the AI's `modesPlayableBy`, the deck advisor) is unchanged:
  - `requirementRefusal(m, spec)` under `meetsRequirements`.
  - `modeRefusal(m, mode, spec, state)` under `canPlayMode`. The detail
    names the Discipline and level, such as superior Animalism.
  - `controllerRefusal(state, seat, spec)` under
    `controllerMeetsRequirements`. Its one `.some()` becomes a loop that
    reports the first clause failed by the ready vampire who met the most
    clauses. No ready vampire at all is `actor`.
- **Inline gates call `ctx.refuse` on the line that drops.** About 40 of
  them are cost checks written `m.blood < costOf(...)`.
- **The sink opens in `decision()` after `settle()`.** The predicates
  that decide whether a window opens call `handlerOptions` for every seat
  (engine.ts 2753, 6289, 8981, 8998, 9020, 9073, 10711). They run inside
  `settle()`, so they record nothing. A test pins this.
- **`dp()` (engine.ts 11254) fills `unplayable`** for the deciding seat's
  hand. A card that no `playCard`, `discard`, or `burnOptionDiscard`
  option names gets its recorded reason. A card the decision never asked
  about gets `window`. A card asked about but given no reason gets
  `other`.
- **`unplayable` is derived on every `decision()` and never stored**, so
  saves, replays, and the command log don't change.

**Shared gates in `compile.ts`:**

| Gate | Lines | Code |
| --- | --- | --- |
| `meetsRequirements`: named title, any title | 301, 308 | `title` |
| `meetsRequirements`: non-sterile | 313 | `other` |
| `meetsRequirements`: sect; clan | 314; 317 | `sect`; `clan` |
| `meetsRequirements`: capacity floor and ceiling | 320, 325 | `capacity` |
| `meetsRequirements`: must be a vampire | 331 | `actor` |
| `meetsRequirements`: needs an attached tag, such as a gun | 334 | `other` |
| `meetsRequirements`: `bearerBarsCard` | 345 | `barred` |
| `controllerMeetsRequirements`: Path count | 391 | `other` |
| `controllerMeetsRequirements`: sect, clan, title, capacity | 398 | that code |
| `canPlayMode`: barred by name; `disciplineCardsBarred` | 444; 453 | `barred` |
| `canPlayMode`: `disciplineOk` | 457 | `discipline` |
| `canAct`, `canReact`, `canActFromTorpor`, `playsNonActionOnly` | | `actor` |
| `canRepeatAction` | | `limit` |
| `cannotBeEquipped` | | `barred` |
| `rulesHold` | | `window` |
| `effectsLegal`; its limited-bleed rule (p. 10); an empty crypt | 4903; 4919; 4945 | `window`; `limit`; `target` |
| The target builders, when they return nothing | | `target` |

The target builders are `enumerateActionTargets`, `enumerateRushTargets`,
`enumeratePermanentTargets`, `ashHeapPicks`, `pairCombatChoices`,
`playFromHandChoices`, `attachTargets`, `employTargets`, `ammoTargetGun`,
and `outsidePreventOptions`.

**Inline gates in the compilers**, by the lines that record each code:

| Compiler | `window` | `actor` | Requirements | `cost` | `target` | `limit` | `barred` | `other` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `compileActionCard` 1959 | 1960 | 1982, 1984 | 1968, 2014, 2016 | 2002, 2090 | 2023–2036, 2058–2079, 2097–2171 | 1964, 2008, 2012, 2019, 2043 | | |
| `compileCombatCard` 3551 | 3553, 3565, 3627, 3688, 3696, 3715, 3721, 3779, 3923, 3936, 3958, 3962, 4090, 4101, 4113, 4123, 4243 | 3567–3569, 3597, 3602, 3630, 4102, 4164 | 3571, 3572, 3606, 3637 | 3570, 3683, 3756, 3785, 3918, 4137, 4187, 4202, 4220, 4231 | 3496–3505, 3583, 3700, 3823–3877, 3894–3913, 4001–4060, 4092, 4152, 4201–4229 | 3584, 3615–3623, 3653–3682, 3740, 3780, 4011, 4021, 4076 | 3642, 3731, 3762–3775, 3939–3971, 4168 | 3708, 3947, 3951, 3993, 4103–4134 |
| `compileModifierOrReaction` 5156 | 5190, 5211–5249, 5282, 5284, 5357, 5359, 5375, 5377, 5394–5422, 5564, 5624 | 5175, 5192, 5226, 5229, 5258–5265, 5360, 5363, 5380, 5382, 5455–5519, 5573–5610 | 5176, 5232, 5268, 5270, 5363, 5366, 5386, 5387, 5532, 5567 | 5177, 5193, 5271, 5320, 5367, 5388, 5575, 5756 | 5178–5205, 5288–5316, 5389, 5664–5734 | 5226, 5534–5553, 5616–5645, 5649 | 5471, 5519 | 5427, 5431, 5628 |
| `compileEventCard` 6642 | 6643 | | 6663 | | | 6645, 6648 | | 6662 |
| `compileMasterCard` 7070, X-cost wrapper 7953 | 7073 | | 7087, 7117 (`clan`) | 7079, 7146, 7965 | 7109–7360 | 7080, 7090 | | 7096, 7181 |
| `compileEquipment` 8753 | 8754 | 8762 | 8778 | 8794 | | 8756, 8763, 8769, 8783 | 8767 | |
| `permanentActionOptions` 9208 (retainers, allies) | 9213 | 9221, 9226 | 9249, 9251 | 9255 | 9259, 9496–9502 | 9215, 9222 | 9231, 9241, 9259 | |
| `compilePoliticalAction` 10008 | 10009 | 10062 | 10071 | 10084 | 10043–10059, 10076 | 10014, 10064–10070 | 10028, 10065 | |

`compileModifierOrCombat` and `compileActionOrCombat` only join their two
halves' options, so they have no gates of their own.

**Gates in `engine.ts`:**

| Where | Gate | Code |
| --- | --- | --- |
| `handlerOptions` 11981 | no handler | `other` |
| `handlerOptions` 11982, 11983 | name barred this turn (Dark Influences); boon bar (Blood Trade) | `barred` |
| `handlerOptions` 11987 | once per game | `limit` |
| `handlerOptions` 11999 | `bannedInCombat` (Powder of Rigidity) | `barred` |
| `notAfterModifiersClosed` 12041 | modifiers closed (Approximation of Loyalty) | `barred` |
| 11120 | after Major Boon, only "would succeed" cards | `barred` |
| `notPlayedTwice` 11188, 11204 | same minion, same card, same referendum | `limit` |
| `notInBloodHunt` 11206 | modifiers and reactions in a blood hunt | `window` |
| 11304 | master phase with no master action left | `limit` |
| 11649, 11666 | a vampire must hunt | `actor` |
| 11696 | a vampire must bleed (Elen Kamjian); the hand is never asked | `actor` |
| 11755 | Restricted Vitae | `barred` |
| 11850 | `affordsActionToll`; `stuckActs` | `cost`; `actor` |
| 12230, 12245, 12267 | a forced dodge, hand strike, or weapon strike; the hand is never asked | `barred` |

The filters at the call sites go through one helper that records a reason
for each card it drops. The four sites that never ask the hand record a
reason for every hand card, because `window` would mislead there.

**The hand-written cards in `cards.ts`.** 61 handlers write their own
`options`. Ten wrap a compiled handler and get its reasons for free:
Flaming Candle, Aura of Invincibility, Emergency Preparations, Undead
Persistence, Parity Shift, Día de los Muertos, Open War, Contract,
Tribunal Judgment, and Weighted Walking Stick. The other 51 call none of
the shared gates, so each reports `other` until it's instrumented. Point
5's tally decides which come first.

**Found while mapping: War Ghoul ignores its clan requirement.** Its
handler (cards.ts 25771) checks no clan, so any ready minion can recruit
it, and `tests/cards/rush-cards.test.ts` 193 asserts that an ally can.
Its Tzimisce icon is a requirement (p. 10), and the pool has no Tzimisce
vampire, so nobody should be offered it. The handler also skips
Depravity's `cannotPlayCardTypes` and reads its 3-pool cost directly
instead of through `costOf`, so a surcharge or discount misses it. The
fix is to route it through `permanentActionOptions`' gates, as the
compiled allies are.

**BUILT 0.12.25.** War Ghoul's spec now carries `ally.enterPlayBurn`
(The Vozhd's shape), so the compiled ally enumerator offers it, burn
victim and all, and its bespoke `options` and `resolveCardAction` are
gone. That also fixed a fourth defect: the old resolution called
`burnPermanent` on a victim that might have left play. The test now
recruits with a Tzimisce and asserts that no ally, no non-Tzimisce and
no vampire under Depravity is offered it.

**The audit of the hand-written handlers (0.12.25).** `cards.ts` has 60
hand-play `options` sites. Nine delegate to a compiled spec; 51 build by
hand. None of the 51 can call `meetsRequirements`, `canPlayMode` or
`costOf`, because `cards.ts` does not import them. Findings, checked
against the card text where it decides:

- **Offered to a minion the rules forbid, with ordinary cards on the
  table:** The Platinum Protocol (no discipline gate: an anarch with none
  of obf, pre or pro gets it), .44 Magnum (`inTorpor || locked` instead
  of `canAct`, so an ally recruited this turn is offered it, and no
  `cannotBeEquipped`), Blood Doll ("a vampire you control", offered on
  allies) and Vessel ("a vampire", offered on allies).
- **The same, but only with Concoction of Vitality or Unleashing the
  Bestial Soul in play:** Approximation of Loyalty (also never checks its
  1-blood cost), Hide the Mind, Disarming Presence, Undead Persistence's
  basic mode and Organized Resistance.
- **Unaffordable:** Temptation of Greater Power costs 3 pool and checks
  none, so a seat on 1 or 2 pool is offered it.
- **Too narrow, not too wide:** eleven handlers test `pool <= cost`.
  Page 9 says "Only a Methuselah with enough pool can play a card with a
  pool cost", so paying your last pool is legal and ousts you (glossary,
  p. 44: "ousted if their pool is empty"), which is what the compiled gate
  (`seat.pool < cost.pool`) has always done. These hide a legal play.
- **Raw costs that no modifier in today's pool changes:** nine more. They
  matter the day a discount or surcharge reaches their card type.

**BUILT 0.12.26: the audit's wrong offers.** `cards.ts` now reaches the
shared gates through three exports from `compile.ts`, all reading the
handler itself:

- `handPlayCost` prices a play with `pricedCardOf`, the assembly the
  engine's own `priceOf` now uses too, so a gate and its payment cannot
  differ.
- `handMinionCanPlay` asks `canPlayMode` (Discipline, "plays as though",
  "cannot play cards named", Concoction of Vitality's bar) and then the
  price, reading pool as the compiled minion-card gates do.
- `handMasterAffordable` reads pool as `compileMasterCard` does.

The ten cards fixed, each with a negative-space test beside its old one:
The Platinum Protocol (one of obf, pre or pro; its riders now read
`disciplinesOf`, so a granted Discipline counts), .44 Magnum (`canAct`,
`cannotBeEquipped`, the price and `paymentSplits`), Blood Doll and Vessel
(vampires only, priced per target), Temptation of Greater Power (its 3
pool), Approximation of Loyalty (its 1 blood), Hide the Mind, Disarming
Presence, Undead Persistence's basic mode, and Organized Resistance
(`noReactionsFrom`, and the first baron who may play it rather than the
first baron).

**Left as it was, on purpose: the nine raw-cost handlers.** No card in
the pool changes their cost today, and 0.12.29 instruments all 51
handlers, which reaches them.

**BUILT 0.12.27: the last pool.** The audit called the eleven
`pool <= cost` handlers too narrow against the action gate. But
`compileMasterCard`, library search, play from hand, hunting-ground rent,
upkeep, ransom, the cost-source burn and the engine's pay-to-cancel all
refused the last pool too, as "never oust yourself (p. 9)", so the
project held two readings of one sentence. **The owner ruled on
2026-12-05: paying your last pool is legal and ousts you** (p. 9 "enough
pool", p. 44 "ousted if their pool is empty"). Every gate now refuses
only `seat.pool < cost`: 16 sites in `compile.ts`, 10 in `cards.ts` and
1 in `engine.ts`. Five tests that pinned the old reading moved their boundary
to the new one, and one new test plays a master with the last pool and
sees the seat ousted. The AI's `selfOustGuard` is untouched: the bots may
still choose not to oust themselves.

**BUILT 0.12.28: reasons in the engine.**

- `src/engine/refusals.ts` holds the codes, their ranks and `RefusalSink`.
  `record` keeps the highest rank. `set` replaces it, for a filter that
  drops every option the gates gave a card: the gates let that card
  through, so their reason isn't why it's missing.
- `decision()` opens the sink after `settle()`. `choose()` validates
  through `decide(false)`, which collects nothing. `dp()` fills
  `unplayable` for the deciding seat's hand.
- The three shared gates are `requirementRefusal`, `modeRefusal` and
  `controllerRefusal`. The old booleans are `=== null` checks over them. A
  Discipline detail is the level and the codes, such as `basic dom`; the
  screen names them in 0.12.30.
- `compile.ts` exports `refuse`, `refuseAll` and `refused`, and about 340
  compiler gates record a reason: 104 in `compileCombatCard`, 132 in
  `effectsRefusal` (which `effectsLegal` became) and
  `compileModifierOrReaction`, and about 107 in the action, event, master,
  equipment, permanent and political compilers. A gate inside a target
  builder with no `ctx` is recorded as `target` where the builder is
  called.
- The engine's filters go through `keepOptions`, and the sites that never
  ask the hand go through `refuseHand`: Major Boon, `notPlayedTwice`,
  `notInBloodHunt`, no master action left, must hunt, must bleed,
  Restricted Vitae, the action toll, a stuck vampire,
  `notAfterModifiersClosed`, and a forced or committed strike.
- Tests: `tests/engine/refusals.test.ts`;
  `tests/engine/refusals-decision.test.ts`, one card for each reason the
  engine itself gives, each beside a positive control, including a card
  never asked staying `window`; the fuzz invariant (point 6); and
  `tests/net/wire.test.ts` test 9 (point 4).

Codes that were a judgment call, open to review: a card "already
attached" is `limit`; a clause about the blocked or blocking minion is
`target`; The Sleeping Mind ("minions cannot unlock") is `barred`;
Leverage's Edge requirement and Legwork's "only if no intercept" are
`other`, though `cost` and `actor` would also fit them.

**Found while building: four gates the 0.12.27 ruling missed.** Each
still refused a seat's last pool, against the owner's 2026-12-05 ruling:
the X-cost master wrapper (`pool > printed + x`), the pool-for-intercept
burn (`pool > 1`), Camarilla Threat's discard tax and Masquerade
Enforcement's influence-out tax. Each now reads `pool >= cost`; the
payment sites never re-checked. Secret Horde's and Camarilla Threat's
tests moved to the new limit, and `master-intercept.test.ts` gained a
test that Special Report's intercept takes the last pool. The
influence-out tax has no test at the limit yet.

**The tally (point 5):** `npm run simulate -- --games 200 --refusals`,
on the default table, counts each hand card once per decision:

| Code | Share |
| --- | --- |
| `window` | 83.9% |
| `other` | 7.4% |
| `actor` | 5.7% |
| `discipline` | 1.2% |
| `clan` | 1.0% |
| `capacity` | 0.4% |
| `limit` | 0.2% |
| `title`, `cost`, `target`, `barred` | 0.1% or less each |

Every `other` came from one of 11 cards whose options are written by
hand, in this order: Powerbase: Madrid, Blood Doll, .44 Magnum, Sudden
Reversal, Week of Nightmares, Wasserschloss Anif, The Barrens, Vessel,
Dreams of the Sphinx, Organized Resistance and Parity Shift. That is
0.12.29's first order. The other hand-written cards aren't in the default
table's decks, so the tally can't rank them.

**Builds, one version each:**

1. **0.12.25, War Ghoul.** The fix above, with its test corrected, and a
   search of the 51 hand-written handlers for the same missing
   requirement check.
2. **0.12.26, the audit's wrong offers.** Built; see the preceding
   paragraphs.
3. **0.12.27, the last pool.** Built; see the preceding paragraphs.
4. **0.12.28, reasons in the engine.** Built; see the preceding
   paragraphs.
5. **0.12.29, the hand-written cards.** Built; see the following
   paragraphs.
6. **0.12.30, the screen.** Built; see the following paragraphs.

**BUILT 0.12.29: the hand-written cards.**

- All 60 hand-written `options` sites in `cards.ts` record a reason,
  including the `outOfTurnCancel` factory (Sudden Reversal, Direct
  Intervention, Dark Influences and four more). No handler offers
  anything different: the 200-game run has the same wins and mean turns
  as before.
- `handMinionCanPlay` and `handMasterAffordable` record their own
  reasons (the mode bar, the Discipline, then `cost`), so their callers
  add none.
- A new local `refuseOutOfTurn` gives the twelve out-of-turn masters one
  answer: `limit` when the seat's out-of-turn master is spent, `window`
  on its own turn.
- Parity Shift, Contract and Tribunal Judgment ask their compiled
  handler for its reasons when their own check fails, and record
  `target` only if the compiled handler would have offered the card.
- More judgment calls, open to review: timing conditions such as "a
  bleed of 4 or more" or "after blocks are declined" are `window`; a
  Sudden Reversal family card with nothing it can cancel is `target`;
  Lay Low's vampire not yours is `actor` and not an anarch is `sect`;
  Toreador Grand Ball without two ready Toreador is `target`; Major Boon
  after a boon is on the bleed is `limit`. Momentum's Edge and Gambit
  Accepted without a victory point are the only `other` left.
- **Found: Tainted Vitae ignored p. 10's "same card once per action per
  minion".** One Ministry vampire could play two copies on one hunt,
  because the handler never read `af.played`, which every compiled
  reaction checks. Fixed, with a test in `hunt-success.test.ts`.
- **Found, not changed: Life Boon and Extremis Boon** still stop a
  Methuselah giving or bidding their last pool (`pool - 1`). **The owner
  ruled on December 6, 2026 to keep it:** giving pool away on these
  boons is an effect, not a cost, so the last-pool ruling doesn't reach
  it.
- Tests: three in `refusals-decision.test.ts` (Powerbase: Madrid,
  Blood Doll and .44 Magnum, each beside a positive control).

The tally after 0.12.29, counting 956,796 hand cards over 200 games:

| Code | Before | After |
| --- | --- | --- |
| `window` | 803,046 | 872,824 (91.2%) |
| `other` | 70,887 | 0 |
| `actor` | 54,544 | 54,829 |
| `target` | 410 | 992 |
| `title` | 665 | 883 |
| `cost` | 610 | 634 |
| `discipline`, `clan`, `capacity`, `limit`, `barred` | unchanged | unchanged |

**BUILT 0.12.30: the screen.**

- `src/ui/refusal.ts` holds `REFUSAL_TEXT`, the one
  `Record<RefusalCode, (r: Refusal) => string>`, and `refusalText`. Each
  code reads correctly without a detail. A detail is used only where it
  helps: a Discipline detail becomes its name and level ("Needs superior
  Presence."), and a clan, sect or title detail is title-cased ("Needs
  the title Prince or Inner Circle.").
- Clicking a greyed hand card opens a note where the play menu would
  be, and a second click closes it. The note reuses the hand's one
  selected card. `pruneSelection` in `src/ui/loop.ts` keeps that
  selection while the card is still in `unplayable`, and drops it when
  the card is neither offered nor refused. **Found in the browser, not
  by a test:** the first build drew nothing, because `pruneSelection`
  cleared every selected card that had no play before the note could be
  drawn. The render test can't see that, since it calls `render` with
  the selection already set.
- A card gets a note only when the decision names it in `unplayable`.
  That map holds only the deciding seat's hand, so a card in another
  seat's hand, or in your hand on someone else's decision, stays inert.
- How to play's **Playing in this client** section says so. The same
  bullet no longer claims that one legal play resolves on the click,
  because the chooser opens for every play (`wireHand` in
  `src/ui/loop.ts`).
- Tests: `tests/ui/refusal.test.ts` (a sentence for every code, and the
  Discipline, clan, sect, title and capacity wording) and a test in
  `tests/ui/render.test.ts` (no note until the card is clicked, then the
  note with the reason).

#### 4.6.2 Why one version can't be played

**Built** (approved by the owner on December 28, 2026). When one version of
a card is on offer and another isn't, the card's menu says why, after the
playable ones: "**Superior** Needs stealth to matter: nobody is trying to
block." The case that raised it is Bonding [TOM 19951109].

- **`eachMode` in `compile.ts` runs every loop that asks `modeRefusal`.**
  While the loop is on a mode, the reasons it records name that version
  (`versionKey`: the level, and the variant if there is one). The sink keeps
  the best reason for each version, and the card's own reason is unchanged.
- **`DecisionPoint.modeRefusals`** is derived in `dp()` with `unplayable`,
  for the deciding seat's hand only, and goes through `wire.ts` the same
  way. It lists a version only when no minion can play it and another
  version of the card is on offer.
- **The ranks differ from a card's in two ways** (`versionRank`). The
  Discipline ranks last, because any other reason comes from a minion that
  has it. A window reason with a detail ranks first, because it's about the
  game and not one minion.
- **No reason is better than a wrong one.** A version that the gates let
  through and a later filter dropped isn't listed, and
  `versionRefusalText` returns null for a reason that says too little, such
  as a reaction half while you act. A combat version that belongs to another
  step isn't listed either.
- **The line is plain text,** with no `data-opt`, so neither a click nor a
  number key reaches it. Clicking a playable card always opens the menu, so
  the line also shows when only one play is left.
- **Not covered:** masters, events, and cards with their own `options` in
  `cards.ts`. A minion that can't act or react at all is dropped before the
  loop, so if it's the only one with the superior Discipline, the line
  still says "Needs superior Dominate."

### 4.7 A Wait button on the pass clock

**From:** comparison §3.4. **Cost:** low. **Messages:** one. **Owner:**
question 6.

**Today:** the pass clock runs on the host (`passTimer` in
`LocalTransport`), off by default. A guest is told how long it has left
(`passIn` in the `sync` message), and `passClockChip` draws it.

**Design:** a **Wait** button on the clock chip gives one more full
interval, once per decision.

- The host keeps the `seq` of each decision it has extended. The button
  is gone after the first press.
- A guest sends `wait { seq }`. The host re-arms the timer only if `seq`
  is still the open decision, so arming stays idempotent on the decision
  (`pass-timeout-design.md` §3).
- The log notes it: "Bea asked for more time."
- It matters only at tables that turn the clock on.

**Tests:** a press adds one interval; a second press doesn't; a press for
a stale `seq` does nothing.

**Built (0.13.65):** `LocalTransport.extendPassClock(seq, seat)` is the one
place a Wait is granted. It adds one `passTimeoutMs` to the clock's
deadline (what is left plus one interval, never a restart, so a press can
not take time away) and re-arms the timer. It returns `false`, writing
nothing, when `seq` is not the open decision or the decision is not
`seat`'s, no clock runs on it (`passClockApplies`), the clock has already
run out, or that decision was extended already. `passExtendedSeq` keeps the
one `seq` extended (a decision is on the table once, in order, so the
latest is all there is to keep); it is forgotten wherever the engine is
replaced (undo, restart, load: `resetPassClock`), so a rewound decision
has its Wait again, and kept across a change of interval.

- **Host's own seat:** `LocalTransport.passWait()` calls the same method
  for the decision on the table, with no message. A table draws the button
  from `passWaitOpen()`.
- **A guest:** `wait { seq }` (`WaitMsg`) is sent by `PeerTransport.passWait()`.
  `HostSession.onWait` takes the seat from the connection, never from the
  message, ignores a spectator and a non-number `seq`, and hands the rest to
  `extendPassClock`. Stale, early, late, repeated, borrowed and malformed
  presses are all ignored quietly, with no ack. The guest is told the
  button is open by `SyncMsg.mayWait: true`, sent under the rule `passIn`
  follows (only the peer being waited on, only while a clock runs and the
  decision is unextended). Told rather than worked out, so a guest who
  reloads after pressing is shown no second button. No protocol version
  bump: an older host ignores `wait`, and an older host never sends
  `mayWait`.
- **The log note** is `transport.note("<seat> asked for more time.")`, the
  line the clock's own "ran out of time" is, so it reaches every peer and
  the log file, stamped with where it happened. It is not an engine event,
  so `wire.ts` was not touched.
- **The button** is `passWaitButton` in `render.ts`, beside the chip, in
  the deciding seat's own decision bar only; a watcher's bar draws the chip
  without it. It never answers or chooses anything.
- Tests: `tests/net/pass-wait.test.ts` and "the Wait button on the pass
  clock" in `tests/ui/render.test.ts`.

### 4.8 Skipping empty phases

**From:** comparison §3.7. **Cost:** low. **Owner:** question 8.

**Before designing:** measure which phases already move on by
themselves. Over 200 simulated games, tally the decisions whose only
options are `end` or `pass`, by window and phase.

**Design (the owner allowed it on December 4, 2026):** a switch for your own seat, **End my
phase when there's nothing to do**, off by default. On your own turn, it
answers `end` only when `end` is the only option, after the random wait
from 2.2. It's the existing auto-pass shape, for `end` instead of
`pass`.

A phase that ends with no play tells the table the player had nothing to
play there. The random wait hides how fast; it can't hide that nothing
was played, but a player at a real table shows the same.

**Built (0.13.67):** the owner approved it on December 22, 2026, after the
measurement below.

- **The measurement.** 200 three-seat games, 145,709 decisions, of which
  74,003 were on the deciding seat's own turn. A lone `end` in the minion
  phase came up 2,801 times (3.8% of own-turn decisions, about 0.93 per
  turn). A lone `pass` came up 2,465 times in the influence phase and
  1,802 in the master phase, both already answered by the existing toggle,
  on any turn. Only the unlock phase moves on by itself. So the switch
  covers one thing: the lone `endMinionPhase` option (id `end`, window
  `turn.minion`). Bots play each phase until nothing is left, so a person's
  counts may differ.
- **The rule** is `loneEnd` in `src/ui/passswitches.ts`, pure. The switch
  is on, the window is `turn.minion`, and the decision has exactly one
  option, whose **kind** is `endMinionPhase`. The answer is that option,
  never a position. A minion phase with a single option that is not `end`
  is a mandatory hunt or bleed (p. 19; the engine withholds `end`), and is
  never answered. `end` beside any other option asks.
- **Own turn only**, the reverse of the three pass switches (which never
  act there): `autoPassOption` in `LocalTransport` takes the `loneEnd`
  branch where `onOwnTurn` is true and `switchedPass` where it isn't. The
  existing lone-pass toggle alone does not answer it, and the three pass
  switches never take it.
- **One timer, one wait.** The answer goes through the same path as a lone
  pass: `pumpBody` arms `lonePassTimer` for the random 1 to 3 seconds,
  `lonePassDue` re-reads the live option list before answering, and the view
  is masked while it runs. `nextIsAutomatic` and the undo walk
  (`pastAutomatic`) ask the same `autoPassOption`, so Undo steps back past an
  auto-ended phase as it does past a lone pass. The command log gets the
  ordinary `end`, so a replay or a save is the same game. The pass clock
  never sees it: a lone `end` offers no `pass`. Bots are untouched.
- **Carried like `passUndirected`.** One boolean, `endPhase`, on
  `PassSwitches`. Kept across games, per seat, in settings
  (`passEndPhase`; only a stored `true` counts). Sent by a guest in the same
  `setAutoPass` message, where the field is optional (`endPhase?: boolean`).
  `cleanPassSwitches` is the one place that reads it: an **absent** field,
  from a guest on an older version, reads as off and the rest of the
  message still applies; a field that is present and not a boolean refuses
  the whole message, as `undirected` does. A message carries the whole
  state, so one without the field turns the switch off. No protocol version
  change: the field is additive, as `wait` and `setAutoPass` were.
- **UI.** In Settings, under the standing auto-pass block, for your own seat
  only: **End my phase when there's nothing to do**, with one line saying
  what it does. How to play mentions it. The tutorial forces it off
  (`passEndPhase: {}` in its in-memory settings), as it does for
  `passUndirected`.
- Tests: `tests/ui/autopass-endphase.test.ts`, a block in
  `tests/net/autopass-switches.test.ts`, and the Settings render tests in
  `tests/ui/render.test.ts`.

## 5. Time and attention

### 5.1 Your-decision alert

**From:** comparison §6.4. **Cost:** low. **Engine:** no change.

**Built in 0.12.10.** `src/ui/alert.ts` holds `alertFor`, the tone, and
the title blink; `showNotice` is in `notice.ts`. The build made these
choices, which the design left open:

- `alertFor` takes a fourth argument, `{ turnSeat, alerts, sound }`: the
  turn frame's seat, for "a decision on your own turn", and the two
  switches.
- A decision is "this client's" when the decision bar would draw its
  buttons: not a bot's pause, not a remote player's seat. A spectator is
  sent no decision, so it needs no rule of its own.
- The decision on the table when the screen opens alerts nobody: the
  player is already looking at it.
- The notice says what kind of question it is ("You can block this
  action.", "Cast your vote.", "Your move in combat."), never a card.
- Unlike **Save successful**, the notice takes no keyboard, so the key
  that answers the decision still works. It closes after 4 seconds or on
  a click.
- The tone is a 660 Hz sine, faded in over 20 ms and out over 350 ms.
  It's silent where the browser hasn't allowed the page to play sound yet.
- A second decision while the title blinks doesn't restart the blink.

**Today:** nothing tells a player in another browser tab that the table
is waiting for them.

**Design:** when this client gets a new decision (a new `seq` for its own
seat), it can alert the player in three ways:

- **A notice on screen,** through a new `showNotice` beside `showSaved`
  in `notice.ts`.
- **A soft tone,** made with the Web Audio API: an oscillator with a
  short fade, so it needs no sound file.
- **A blinking tab title** while the page is hidden (`document.hidden`).
  The title alternates with "Your decision" once a second until the page
  is shown.

When the page is in view, only a block, a vote, or a combat choice gets
the notice and the tone; a decision on your own turn doesn't, because
you're already playing. When the page is hidden, every decision gets the
title and the tone.

Settings: **Alerts** and **Alert sound**, both on by default. Spectators
get no alerts. The browser's system notifications need a permission
prompt and are left out.

**Tests:** `alertFor(previousSeq, dp, hidden)` returns the right alerts
for each case.

### 5.2 Nudge a slow player

**From:** comparison §6.4. **Cost:** low. **Messages:** two.

**Built in 0.12.71.** The rules are pure functions in `src/ui/nudge.ts`
(`trackAsking`, `nudgeRefusal`, `nudgeButton`); the host's checks are in
`HostSession.playNudge`; the tests are in `tests/net/nudge.test.ts`. The
build made these choices, which the design left open:

- The wire carries `nudge { seq }` up and `nudged { from }` down, only to
  the asked player. `PROTOCOL_VERSION` is 4.
- Each sync carries `asking { seq, seat, forMs, nudged }`: how long the
  decision has been open, measured as the message was built (as `passIn`
  is), and whether this peer has nudged it. A guest turns it into "asked
  at" on its own clock. It's absent when no PERSON is asked: a bot, a
  dropped seat (§6.1), or a finished game.
- The host's own seat can nudge and be nudged. A seat no peer holds is the
  host's, unless a guest was dealt it and hasn't sat down yet.
- The button sits beside the seat's name on its mat. It's drawn hidden and
  shown at 20 seconds without a repaint. After a press it reads
  **Nudged** and can't be pressed again.
- The nudged player gets the notice ("Bob nudged you: the table is waiting
  for your decision."), the tone, and the blinking title if the tab is
  hidden. Neither Alerts nor Alert sound is checked.
- A refused nudge (too soon, stale, twice, at yourself, from a spectator)
  is dropped without a reply: the button only shows when a nudge would be
  played.
- The log says "Bob nudged Alice." on every table.
- A broadcast now builds the decision ONCE and hands it to every peer's
  sync. `decision()` builds the legal options afresh on each call, so
  before this a broadcast built one per connection. The dropped-seat
  tests' clock went from 30 ms to 150 ms: at 30 ms a check made just
  after the clock restarted could race it, at 0.12.70 as well.

**Design:** when a decision has been open for 20 seconds, the other
players see **Nudge** on the asked seat's mat. A press sends `nudge {
seq }` to the host, which plays the 5.1 alert on the asked player's
table, whatever their alert settings, and notes it in the log.

- A guest needs to know which seat is asked and for how long. Add both
  to the `sync` message if it doesn't carry them; who is thinking is
  public at a real table.
- One nudge per player per decision. Bots can't be nudged.
- A nudge does nothing else. Meia Lua's warnings end in removing the
  player, which **Never auto-skip a player** rules out.

## 6. Multiplayer

### 6.1 Dropped seats

**From:** comparison §6.5. **Cost:** medium. **Messages:** two. **Owner:**
question 11.

**Today:** a player who clicks **Leave** hands their seat to a bot ("A
bot is playing your seat, so the game goes on without you", in
`shell.ts`), and so does a player the host removes. A player whose
connection drops keeps their seat and can come back to it, because the
host re-sends the full state on a reconnect. Until they come back, the
table waits on their decisions. Off their turn, the pass clock passes
for them if it's on; on their turn, the game stops.

**Design:**

1. When a seated peer's connection closes without a **Leave**, the host
   marks the seat dropped and starts a clock, shown beside that seat on
   every table: 2 minutes by default, set in the lobby.
2. If the player comes back, the clock stops.
3. When the clock runs out, every connected player sees a vote: **Give
   the seat to a bot** or **Wait longer**. A majority decides, and the
   host breaks a tie. **Wait longer** starts the clock again.
4. The bot takes the seat by the same path **Leave** uses, so it plays
   with what that seat can see.
5. If the player comes back after a bot took over, they get the seat
   back at the next decision. A seat whose player left is still where
   they come back to (`humanSeats` in `host.ts`).
6. The log notes each step.

There's no "play on without the seat". Removing a player from a game
isn't a rule, and withdrawal is a tournament rule (9.4).

The messages are `dropVoteAsk { seat, id }` from the host and `dropVote
{ id, bot: boolean }` from a peer.

**Before building:** find the host function that hands a removed seat to
a bot. This design reuses it.

**Tests:** a drop starts the clock; a return stops it; a vote for a bot
seats one; a player who returns gets the seat back.

**As built (0.12.70).** The pure rules are in `src/ui/dropseat.ts`; the
clocks and votes are in `HostSession` (`host.ts`); the bot comes from
`takeOver`, the function Leave and a kick already use. Changes from the
design above:

- **No `dropVoteAsk` message.** Each dropped seat rides in every `sync`
  as `drops: [{ seat, name, clockMs? , voteId? }]`, as `botNames` does,
  so a player who reconnects mid-vote needs no catch-up. Peers vote with
  `dropVote { id, bot }`. The protocol is now version 3.
- **The voters** are the host and every seated peer still connected when
  the clock runs out. Spectators watch. A voter who drops, leaves or is
  removed is taken out of the count. A vote stays open until one side has
  more than half, or until everyone has voted and the count is even, when
  the host's vote decides. It has no timer of its own.
- **The lobby** offers 1, 2, 5 or 10 minutes (default 2), on the host's
  lobby screen only. Any other value falls back to 2 minutes.
- **Leave** still hands the seat to a bot at once; only a connection that
  closes without Leave waits.

### 6.2 Connection banner

**From:** comparison §6.5. **Cost:** medium. **Engine:** no change.
**Messages:** none.

Meia Lua numbers its updates and asks for a full copy when one goes
missing. Here, every `sync` message carries the whole state, so a missed
update can't leave a peer wrong, and no numbering is needed. What might
be worth borrowing is the banner: "Connecting" only after 1.5 seconds
with no `sync`, and "Reconnecting" in plain view when the connection is
closed. Check what `peer.ts` and the table show today before building
anything.

**Checked, and there was a gap.** Today a guest whose connection to the
host dropped saw nothing: the table froze, and an answer sent just before
the drop could wait for ever. The owner chose a **Rejoin button** over an
automatic retry (December 22, 2026).

**Built (0.13.69).** Nothing on the wire or in the host changed. The words
and the button are decided in `src/ui/connection.ts`, the attempt to come
back is in `src/net/rejoin.ts`, and the tests are
`tests/net/reconnect.test.ts` and `tests/ui/connection-banner.test.ts`.

- **A drop is told apart from a goodbye.** `PeerTransport` listens for the
  channel closing. If the host said `bye` first, or the guest closed it,
  nothing changes: the shell still sends the guest to the main menu for a
  `bye`. Otherwise the transport is **lost**: `lost` is true, `connected` is
  false, `closedReason` stays null, and any answer in flight is rejected
  with "the connection to the host was lost". Every offer and countdown
  (the decision, the pass clock, the Wait button, a rewind or draw ask,
  drops, nudges) is cleared. The last table stays on the screen. `choose()`
  on a closed channel now rejects instead of waiting.
- **The banner** sits at the top of the table, as the rewind and drop
  banners do, so Leave and the end-of-game save prompt stay reachable. It
  has three states: **Connection to the host was lost.** with **Rejoin**;
  **Rejoining…** with the button off, one attempt at a time; and the
  reason it failed, with **Rejoin** on again. It goes away when the table
  comes back, and it is never shown for a game that has already ended. The
  decision bar says "Not connected to the host" while it is up, instead of
  "Game over".
- **Rejoin keeps the table.** It dials the room again, and runs the
  ordinary late-join on the new channel. Then `PeerTransport.resume` swaps
  the channel into the same transport, so the player keeps their screen
  (selection, panels, scroll). It sends the same `hello` as the first time
  and says the last auto-pass settings again, in case the host forgot
  them. Messages from the old channel are ignored from then on.
- **The seat comes back, or the attempt fails.** The join uses the SEAT's
  name, not the profile name, because the host may have numbered it
  ("Aaron 2"). The host gives a seat back only if it has noticed the old
  connection closed. If the host still holds it, the answer has no seat in
  it, and the attempt fails with "The host still has your old connection
  open. Wait a few seconds, then try again." It never turns a seated player
  into a spectator. A spectator rejoins as a spectator. A seat a bot took
  while the player was away comes back through the host's existing
  re-hello.
- **Nothing hangs.** The whole attempt, dial included, has 15 seconds. A
  channel that arrives after that, or after the player left, is closed. A
  `bye` during the attempt fails with its reason, and so does a channel
  that closes.
- **"Connecting to the host…"** shows in only two cases: the guest's own
  answer has gone unanswered for more than 1.5 s (`awaitingSince` on the
  transport, one timer in `DebugApp`), or the table's first `sync` has
  not come 1.5 s after the host said started (the shell's busy line).
  Never because the host has been quiet: it syncs only on a change, so
  another player's long think is not a fault. It is never shown together
  with the lost banner.
- **Before the table exists.** `LobbyPeer` also hears a close with no
  goodbye, and the join screen shows "The connection to the host was
  lost." A drop between "started" and the first `sync` goes back to the
  join screen the same way.
- **`joinRoom`** destroys the PeerJS `Peer` it made when its connection
  closes and when the dial fails or is called off. Before, each dial left
  one behind.
- **Leave** tells the transport first (`PeerTransport.close`), so closing
  our own channel is not read as a lost connection.

**Fixed with it.** Once the lobby was gone, the shell's `mySeat()` read a
guest's profile name, not their seat. A guest the host had numbered
("Aaron 2") was shown the other player's face-down hand when it wasn't
their decision, and their auto-pass settings and saved result were read
for the wrong seat. It now asks the transport.

**Three faults found while building it, fixed in 0.13.70**
(`tests/net/leave-and-watch.test.ts`):

- **Leave** at the table never sent `leave`, so the host ran its drop clock
  and vote for a seat that left on purpose. It does now, and a bot takes
  the seat at once, as §6.1 says. PeerJS drops a message sent in the same
  breath as a close, so the adapter (`wrap` in `peerjs.ts`) asks the other
  end to close after reading everything, and lets go by itself after 1 s.
  Once the game is over, a player who goes starts no clock and gets no
  bot; the log says they left.
- **A late watcher** never heard `started`, because the host took the
  `spectate` join before it looked at whether the game had begun. A late
  player with no seat to take heard it, but the shell ignored it. Both are
  now given the table face down (`LobbyPeer.gameSeat` is null for both).
  A rejoining spectator says it is one, so it is never offered the seat of
  a dropped player with the same name.
- **A refused rejoin** posted "X is watching this game." and left a lobby
  entry behind. The host now announces an arrival when its `hello` comes,
  and forgets a guest whose connection closes after the deal.

**A guest who goes without a word, fixed in 0.13.71** (same test file).
Closing the tab in the LOBBY left the seat taken, so the host could deal a
game with a seat nobody could answer for. Three causes:

- **The host was never told, in a game either.** PeerJS waits for
  `iceConnectionState` to reach "failed", but on the end that was dialled,
  which is always the host, Chromium stops at "disconnected". So the §6.1
  drop clock didn't start for a closed tab. `wrap` now watches
  `connectionState` as well, which reaches "failed" about 16 s after the tab
  closes (measured in two browser tabs, in the lobby and in a game).
- **The lobby didn't listen.** A closed connection now counts as leaving
  (`LobbyHost.take`): the seat opens again, with no deck, picture or
  deck-sharing answer left on it. There is no drop clock in a lobby.
- **A line that died around the deal**, before the guest's `hello`, was
  never the session's. `HostSession.accept` is now told the seat it was
  dealt to, and starts the ordinary drop clock.

### 6.3 Ping a card

**From:** comparison §6.5. **Cost:** low. **Messages:** two.

**Built in 0.12.72.** The rules are pure functions in `src/ui/ping.ts`
(`pingRefusal`, `pingTargetOf`, `pingSelector`, `pingColor`,
`isPingTarget`); the host's checks are in `HostSession.playPing`; the
tests are in `tests/net/ping.test.ts`. The build made these choices,
which the design left open:

- The wire carries `ping { target }` up and `pinged { target, from,
  color }` down to every table, the pinger's own included: nothing shows
  until the host sends it back. `target` is `{ card }` or `{ seat }`.
  `PROTOCOL_VERSION` is 5.
- "Face up" means face up to EVERY player: the card's stable alias is in
  the state a spectator is sent, the log left out
  (`AliasBook.publicAliases`). A face-up card goes out under one stable
  alias to every guest and spectator, so the host relays the alias it was
  sent; only its own screen gets the real id back (`AliasBook.real`). A
  card face up only to its owner (a hand card, their own uncontrolled
  vampire) is refused, because a ping on it would tie that alias to what
  the card later turns out to be.
- The host's own ping names a card by its real id; `AliasBook.known`
  turns it into the alias without inventing one for a string that names
  no card.
- A spectator can't ping: it holds no seat, as with Nudge.
- The one-second gap is checked at the guest and again at the host. A
  refused ping is dropped without a reply.
- The colour is the pinger's name colour, stamped by the host from what
  it recorded, as a chat line's is; the default name colour when none.
- The click is caught on the way down on the table's root, so an
  Alt-click never also opens the card's menu. The innermost card wins;
  anywhere else on a mat pings the mat.
- The ripple is a ring in a layer fixed over the page, centred on the
  card (on a mat, on the seat's name), at most 180 px across. A repaint
  replaces the card, so a ring drawn inside it would be cut short. With
  reduced motion it fades without growing.
- **How to play** gained a line for Ping, and one for Nudge, which 0.12.71
  left out.

**Design:** Alt-clicking a card on the table, or a mat, spreads a ripple
in your colour from it on every table for 1.5 seconds.

- A guest sends `ping { id }` with its stand-in id. The host turns it
  back into the real id, then sends each table that table's own stand-in
  for the card (`AliasBook`).
- Only face-up cards and mats can be pinged. A face-down card has no id
  the others can follow, by design.
- One ping per second per player. Pings aren't logged.

### 6.4 Card links in chat

**From:** comparison §6.5. **Cost:** low. **Engine:** no change.

**Design:** typing `/` in the chat box suggests card names from the
catalogue, and chat lines show card names as links with a hover preview.

- `linkifyCards` in `render.ts` already does this for log lines. Check
  whether chat lines go through it, and route them through it if not.
- The suggestions read the catalogue (`src/cards/catalog.json`, 3.2 MB),
  which loads in its own chunk, so load it on the first `/`.
- Naming a card in chat is the player's choice, as at a real table.

**As built (0.12.73).**

- **Chat lines didn't go through `linkifyCards`.** They do now, in
  `chatLinesMarkup` (render.ts), which the table and the lobby share.
  System lines stay plain. `linkifyCards` escapes first, so a line can name
  a card but can't forge a tag (tested).
- **Nothing is marked on the wire.** A picked name is plain text, and each
  screen links the names it knows: the registry's, plus this table's
  hand-played cards. No protocol change, so `PROTOCOL_VERSION` stays 5.
- **The suggestions list every catalogue card, but only pool and hand
  cards link.** A player may name any card; a card outside the pool has
  no registry entry, so it stays plain text. That's the same on every
  screen, because every client has the registry. Linking from the
  catalogue would make a line link on one screen and not on another.
- **The rules are pure** (`src/ui/cardlinks.ts`): `slashQuery` (the slash
  must start the line or follow a space, so "and/or" and URLs never open
  the box), `suggestCards` (starts-with, then word-start, then substring;
  case and accents ignored; 2 letters minimum; 8 at most) and
  `applySuggestion` (replaces `/query`, adds a space).
- **The box** (`wireCardSuggest`) is DOM drawn straight under the input,
  not through a paint. Arrow keys move, Enter or Tab picks, Escape closes
  until a new `/`, and a click picks. Its keydown runs in the capture
  phase and stops the event, so the Enter that picks never sends the line
  and never reaches the table's keybinds. The catalogue loads on the
  first `/`, with "Loading cards…" until it arrives.
- **The lobby's hover preview.** The lobby (`newgame` and `lobby`
  screens) had no `#zoom` panel. It now has the deck builder's, and
  `wireZoom` reads `data-zoom` and `data-name` there, with the text from
  the registry. The table's own hover already served any `[data-zoom]`.
- Tests: `tests/ui/cardlinks.test.ts` (15). Checked in the browser on the
  host's lobby screen: `/govern` then Enter picks the name, a second Enter
  sends, and hovering the link opens the card.

## 7. Log and bots

### 7.1 Bots explain their moves

**From:** comparison §3.6. **Cost:** medium. **Owner:** question 7.

**Design:** the `Agent` interface gets an optional member:

```ts
export interface Agent {
  decide(dp: DecisionPoint, options: LegalOption[], view: PlayerView, masked?: GameState): string;
  /** Why the last decide chose what it did, in public words, or null. */
  explain?(): string | null;
}
```

- `explain` is optional, so human seats, `PassAgent`, and `SearchAgent`
  satisfy the interface unchanged. The optional `passClockMs` on
  `GameTransport` is the precedent.
- `HeuristicAgent.decide` keeps the top two scores, which scoring
  function decided (`scoreAction`, `scoreVote`, `scoreBlock`, and so
  on), and the facts that function used.
- **A reason is a template over public facts,** such as a target, a pool
  count, or a card on the table: "Bleeds Bea, who is lowest on pool." A
  template that would need a hand card is never written, so a reason
  can't show a hand. A test checks each template's inputs against the
  masked view.
- **Explain only clear choices:** when the chosen option's score beats
  the next one by a margin. Start at 25%, and measure how many lines per
  game that gives.
- Post reasons as the transport's log notes, so they reach every peer
  and the log file.
- A switch in **Settings > Bots**, **Bots explain some moves**, on by
  default (owner, December 4, 2026).

**Built (0.13.68):** the templates and the hidden-information rule are in
`src/ai/reasons.ts`. The scorers in `src/ai/heuristic.ts` report each part
of a score to an optional `trace` as they add it, and no number depends on
it. `HeuristicAgent` is the only agent with an `explain`, and every bot
seat is one: a playstyle only changes its weights, and a seat a bot takes
over gets one too.

- **The templates.** The line starts with the bot's name, such as
  "Cato: ".

  | Choice | Line |
  |---|---|
  | Bleed | "Bleeds Bob, its prey, for 1." If the bleed covers the prey's pool: "Bleeds Bob, its prey, for 2: enough to take their last pool." |
  | Block a bleed | "Tries to block: the bleed would take 2 pool from Eve." If that's all of it: "Tries to block: the bleed for 4 would take Eve's last pool." |
  | Block a political action | "Tries to block: Parity Shift would call a referendum." |
  | Block a diablerie | "Tries to block: the action is a diablerie." |
  | Terms | "Sets the terms of Kine Resources Contested to take pool from Bob, its prey." Or "to give pool to", or "to get a prey with less pool". |
  | Vote on pool | "Votes for Kine Resources Contested: it would take pool from Bob, its prey." Or "against", "the last pool from", or "give pool to". |
  | Vote on trading places | "Votes for Dramatic Upheaval: it would give Ann a prey with less pool." |
  | Vote on a blood hunt | "Votes for the blood hunt on Devorah, another player's vampire." Or "against" and "its own vampire". |
  | Vote on anything else | "Votes against Honor the Elders, which Cato called." Or "for" and "its own referendum". |

- **"Its prey", not "lowest on pool".** The example above would be false.
  The engine aims every bleed at the prey, and the scorer weighs a pool
  total only when the bleed takes the last of it.
- **The hidden-information rule: a line, or its absence, depends only on
  the public table and the public choice.** `publicOf` strips the view to
  what a spectator sees, and `publicOptions` lists the only options that
  count: passing, ending the phase, basic actions, blocks, terms, and votes
  that aren't bought with a card from hand. The scores are worked out
  again from those alone. So a card in hand that scored nearly as well
  neither changes the line nor removes it, because a missing line would
  give the card away. Every option that gets a line is scored from public
  facts in the bot's real decision too.
- **No line for** a pass or the end of a phase, a card played, an ability,
  combat, influence, a discard, or an answered question. Also none for a
  hunt, a rescue, leaving torpor, or a block of an ordinary action card:
  their scores are fixed weights with no fact to name.
- **The margin is 25%** of the larger of the two sizes, so zero and
  negative scores need no special case. It applies twice. The choice must
  beat the best different public answer by it (for and against are
  different answers; two vampires bleeding are the same one). The factor
  named must also outweigh all the other parts of the score together by it.
  With no other public answer, such as a mandatory hunt, there's no line.
- **Each bot says a line once a game.** Without this rule, a bot gave the
  same reason for the same bleed every turn.
- **Lines per game,** over 40 games at each table with every seat a bot (the last
  column is over 20):

  | Table | Lines per game | Range | Turns | Without the once-a-game rule |
  |---|---|---|---|---|
  | Playtest decks, 3 seats | 11.9 | 8 to 15 | 14.8 | 47 |
  | Political decks, 3 seats | 13.0 | 8 to 19 | 21.6 | 42 |
  | Precons, 5 seats | 20.6 | 15 to 30 | 37.4 | 79 |

- **Posting.** `LocalTransport` asks for the reason before it applies the
  choice and posts it after, right behind the public event the choice made
  (`ActionAnnounced`, `BlockDeclared`, `VoteCast`, or `TermsChosen`). With
  no such event there's no line. It's a log note, so guests and the log
  file get it, and saves don't hold it. Undo, restart, and load drop the
  lines about moves that are gone.
- **Choices don't change.** `explain` draws nothing from the random
  stream. The command logs of those 120 games are identical with the
  switch on, with it off, and in 0.13.67.
- **The switch** is `explainBots` in the settings, and only a stored
  `false` is off. The host's copy decides. It's read when a game starts or
  loads.

### 7.2 Compact log

**From:** comparison §6.6. **Cost:** low. **Engine:** no change.

**Built in 0.12.18.** `compactLines` is in `src/ui/compactlog.ts`. The
debug tag and the rewind mark are part of the match. **The log didn't
keep its place:** every repaint pinned it to the newest line. It's now
pinned only when it was already at the bottom, a check in `saveScroll`
rather than `SCROLL_KEEPERS`, which restores a position but can't pin.

**Design:** `compactLines(lines)` merges consecutive identical log lines
into one, marked ×N. Two lines are identical when their text and weight
match and no note falls between them. Check that the log keeps its
place while you're scrolled up, and add it to `SCROLL_KEEPERS` if not.

### 7.3 Hint button

**From:** comparison §6.6. **Cost:** medium. **Owner:** question 10.

**Design:** a **Hint** button on the decision bar lists the bot's five
best-scored options for your decision, best first, with a bar for each
score.

- It runs `HeuristicAgent.score` over this client's own options and this
  client's own view, so it knows nothing the player doesn't.
- On a guest, the view is the masked state from the host, with stand-in
  ids. Check that `HeuristicAgent` reads card names, not ids, before
  building.
- The playstyle is the deck's, or Balanced.
- Label it as a bot's opinion. No playstyle has beaten the default
  (`ai-playstyles-design.md` §9.2), so the hint says how a bot would
  play, not how to win.
- In a shared game, the host decides whether hints are allowed: a table
  setting, off by default in shared games and on in games with only you
  and bots.

**Built in 0.12.79.** The owner approved two choices on 2026-12-10:
tournament rules turn hints off, and clicking a hint points at the option
rather than playing it.

- `src/ui/hint.ts`: `hintsFor(state, dp, style)` scores every option
  with `HeuristicAgent.score` over `viewFor(state, dp.seat)` and returns
  the top five. The scorer reads card names, never ids, so a guest's
  stand-in ids are no problem. Ties keep the engine's order (a hint has no
  seeded stream to break them with). The bar is the distance from the
  lowest score of all the options to the best, because a raw score means
  nothing from one decision to the next.
- **The button** is on the decision bar, only over a decision this client
  may answer. **The panel** is derived on every paint and closes when the
  decision's `seq` moves on. A row carries `data-hint`, never `data-opt`:
  clicking it marks the option (a bar button, a hand card, a play-row card
  or a table card, class `hinted`), and says where it is.
- **The style** is the seat's deck's (`deckPlaystyle`), or Balanced. A
  guest knows only its own deck. **Changed while building: the panel
  doesn't name the style.** Nothing may label a deck with its style
  (owner rule, `tests/ui/playstyles.test.ts`), so the loop scores the
  hints and `render.ts` gets only the entries.
- **Where it shows:** the **Hints** switch in Settings (on by default),
  and the table: a private table always allows it; a shared one only when
  the host ticks **Allow hints** in the lobby (`hintsAllowed`, off by
  default, and off under tournament rules). The host's session holds it
  (`HostSession.hints`) and each sync tells a guest (`SyncMsg.hints`).
  This hides the button only: a modified client could still compute
  hints, because there's no server to stop it.
- Tests: `tests/ui/hint.test.ts`, `tests/net/hints.test.ts`, and cases
  in `tests/ui/render.test.ts` and `tests/net/lobby.test.ts`.

## 8. Help and learning

### 8.1 Rulings panel

**From:** comparison §6.7. **Cost:** medium. **Engine:** no change.

**Today:** the KRCG snapshot `data/vtes-raw.json`, in the main
checkout, holds rulings: its `rulings` key appears 2,054 times, each a
list of texts that end in a citation such as `[LSJ 20011022]`. The
catalogue carries none of them.

**Design:**

- A build script, `scripts/build-rulings.mts`, writes
  `src/cards/rulings.json`, a generated file of card id to rulings. Chain
  it into `npm run cards:registry`, like the catalogue, so the two can't
  drift.
- The file loads in its own chunk the first time a panel opens. The
  engine never imports it.
- The panel sits in the card detail (`cardinfo.ts`) and in the table's
  zoom: **Rulings (N)**, with card names linked the way `linkifyCards`
  links them, and a **Back** button for cards opened through a link.
- **Before shipping:** check that KRCG's permission covers the rulings
  text, and name it in the attribution.

**Built in 0.12.69.** The owner confirmed the permission on 2026-12-09,
and `CREDITS` (src/ui/rules.ts) now names "card rulings".

- `scripts/build-rulings.mts` writes `src/cards/rulings.json`: 5,309
  rulings on 2,054 cards at build time. Each ruling keeps its text, its
  citations (text and URL) and the cards it names (text and id). The
  file also maps card name to id, for the table. `npm run cards:rulings`
  runs it alone; `npm run cards:registry` chains it.
- `src/cards/rulings.ts` loads the file in its own chunk and splits a
  ruling into text, cards and citations **by position**, so a link is
  never drawn inside another link. Only `http(s)` citations become links.
- **The card detail** (`cardDetailMarkup` in cardsearch.ts, the Deck
  Builder's detail panel) shows **Rulings (N)**. A card a ruling names
  is a button that opens that card, and **‹ Back** returns along the
  chain. Opening a card from the results or a deck list clears the chain.
- **Changed while building: the table zoom shows only the count.** The
  zoom follows the pointer and can't be clicked, so it says
  "Rulings (N): read them in How to Play → Rulings." The first hover
  starts the download, so that card shows its count from the next hover.
- Tests: `tests/ui/judge.test.ts`.

### 8.2 Rulings tab (was the Judge tab)

**Changed (owner, January 1, 2027):** the tab is a rulings lookup, not
something that answers questions, so its name, button, and words no
longer invite a question. The code still says `judge`.

- **Matching words:** the words in the search that aren't card names or
  common words (`COMMON_WORDS`) move the rulings that use them to the
  top, and are highlighted. Rulings that mention two named cards still
  come first. Other endings count, so "blocked" finds "blocks".
- **No AI, on purpose:** a hosted service needs a server and a paid key,
  few players have their own key, and a model in the browser is a large
  download and unreliable on rules. Any of them can give a wrong ruling
  that sounds certain.

The rest of this section is the original design.

**From:** comparison §6.7. **Cost:** medium. **Needs:** 8.1, and 4.6 for
its last part.

**Design:** a search with no AI. You type a question; it finds the card
names in it and answers with each card's text and rulings.

- Find names by the longest match against the catalogue's names,
  ignoring case and accents.
- When a question names two cards, rulings that mention both come first.
- During a game, a question about a card in your hand also says whether
  you can play it now, with the 4.6 reason if not.
- It lives in the table's help panel (`helpPanel`) and beside the card
  search.
- It doesn't quote the rulebook, which is Paradox's. It links to the
  official PDF instead.

**Built in 0.12.69** (`src/ui/judge.ts`).

- **Where:** a **Rulings** tab beside **Rules** in How to Play: a pop-up
  at the table and a full screen outside a game, with one source for the
  answers (`judgeAnswer`). In the Library, **⚖ Rulings** beside the
  search box opens that screen on the Rulings tab, showing the open card
  if nothing has been looked up yet.
- **Names a question can use:** the full name, the printed name, the
  name without a crypt group or "(ADV)", "The X" for "X, The", and the
  part before a comma ("Agaitas" for "Agaitas, The Scholar of
  Antiquities (G2)"). Names under 3 characters are skipped. A bare crypt
  name answers every group's card.
- **At most 6 cards** are answered; the rest are counted.
- A card a ruling names is a button that asks about that card, with
  **‹ Back** to the earlier question.
- **The hand line** (`judgeHandNotes` in render.ts) reads the hand the
  hand strip shows. "You can play it now" needs a `playCard` option: a
  card the decision only lets you discard can't be played now. On another
  seat's decision it says so; otherwise it adds the §4.6 reason.
- **Changed while building: the rulebook link is `vekn.net`**, where the
  official rulebook is published, rather than a direct PDF address that
  could move.

### 8.3 Tutorial driven by the game state

**From:** comparison §6.7. **Cost:** high. **Engine:** no change.

**Design:** **Learn to play** deals a fixed game: a fixed seed, two fixed
precons, you and one bot. A script leads it.

```ts
interface TutorialStep {
  /** What to do, in plain words. */
  text: string;
  /** The id prefix of the option this step's button sends. */
  option: string;
  /** A named check over the state that says the step is done. */
  doneWhen: TutorialCheck;
}
```

- The script lives in `config/tutorial.json`, and the checks in one
  `Record` of named functions over the state, such as `transferred`,
  `bled`, and `blocked`.
- The table dims except the step's text and button, and only that button
  works. The engine still offers every option: the tutorial narrows what
  you can click and never invents an option.
- **The whole script is tested headlessly.** The game is deterministic,
  so a test plays the script through the engine, with the bot's moves,
  and asserts that each step's option is offered when its step comes. A
  card wave that changes the deal or the bot then breaks a test, not the
  tutorial.
- Before building, check that the bot plays the same moves for a fixed
  seed.
- This isn't the deck builder's **Tutorial guide** (0.11.78), which helps
  build a deck.

**Kept as built (owner, December 11, 2026):** the decks below, Toreador
against two Ministry bots, stay as they are.

**Built in 0.12.80.** The owner approved, on 2026-12-11: two bots, so
your prey and predator are different players; about two of your turns;
precons chosen by a seed search.

- **The game:** seed 1, your Toreador (Fifth Edition) against two
  Ministry bots (Fifth Edition (Anarch)). A scratch search over the 11
  core V5 precons, seeds 1–6, with a stand-in heuristic player, ranked
  games by how early they reached a new vampire, a bleed and combat. This
  one does all three by your second turn: 3 transfers and Nik Sikko out;
  a bleed on Bot 1 that wins the Edge; 4 transfers and Massimo Falconi
  out; then Massimo blocks Bot 2's Milton Fox (bleeding you with
  Revelation of the Serpent) and they trade hand strikes at close range.
  20 steps, 15 of them choices.
- **`config/tutorial.json`** holds the steps. `option` is an id prefix
  (an exact id wins over a longer one), `doneWhen` is `name:arg:…` over
  `TUTORIAL_CHECKS` in `src/ui/tutorial.ts` (`counters`, `inPlay`,
  `edge`), and a step with no `option` is a Next. A step with `doneWhen`
  keeps its button, so "3 transfers onto Nik Sikko" is one step. Ids say
  `{you}`: your seat is your profile name (`tutorialSeat`), because a seat
  named "You" read "You's hand".
- **`TutorialRunner`** is pure; the loop holds one. A step's button works
  only on your decision with nothing in flight, and **never on a decision
  whose only option is Pass**: auto-pass answers those after 1–3 s, and
  in a browser a quick click spent a `pass` step on that wait, putting
  the script a step behind (found playing it; the test now plays with a
  real wait). Next and Play on wait for your decision too, so their words
  describe the table you see; Play on also closes an ended game. If your
  decision lacks the step's option, the panel says it lost its place and
  offers **Play on your own**.
- **The table** (`tutorialMarkup` in `render.ts`): a veil takes every
  click and keys are ignored, so only the panel's buttons act. The step's
  option is outlined the way a hint's is, raised over the veil, with no
  Hint button. The phase tip moves into the panel.
- **Preferences** are held in memory while the script runs: auto-pass on
  for your seat (so every step is a real choice), no hints, no pass clock,
  no seat handed to a bot. Nothing is saved. When the script ends or is
  skipped, your stored preferences come back. **Not autosaved**: the
  automatic slot keeps your last real game.
- **Bots** come from `tutorialAgents()`, Balanced with no deck style, the
  same for the app and the test.
- **Tests:** `tests/ui/tutorial.test.ts` plays the whole script through
  `LocalTransport` with the real bots, seated as "You", "Alice" and "Zed
  Q", and pins each step's window, what happened (both vampires in play,
  the bleed on Bot 1, the Edge, the block, combat), and the lone-pass
  wait. `tests/ui/render.test.ts` covers the panel.

### 8.4 Phase tips

**From:** comparison §6.7. **Cost:** low. **Engine:** no change.

**Design:** a short line for each phase and the main windows, in
`config/phase-tips.json` keyed by window id, plus tips during other
players' turns, such as "Methuselah 3 is bleeding you. A ready minion
can block." A test asserts every key names a real window. A **Tips**
switch in **Settings**, on by default, beside **Glow** (3.8).

**Built in 0.12.78.** The owner approved four recommendations on
December 10, 2026:

1. **The tips are TypeScript, not JSON.** `WINDOW_TIP` in
   `src/ui/phasetips.ts` is a `Record<WindowId, string>`, per §0's
   vocabulary rule: a new window fails the build until it has a tip, so
   the "every key names a real window" test isn't needed.
2. **All 27 windows have a tip**, the rare ones (`oust`, `torpor`,
   `choice`, `combat.goingToTorpor`) included.
3. **Four tips on other players' turns**, read innermost frame first:
   - Being bled: "Alice is bleeding you. A ready minion can block.", or
     "You have no ready minion to block with."
   - Another action you may block. Who may block comes from
     `blockEligibleSeats`: the target for a directed action, the prey and
     predator for an undirected one (p. 25).
   - A referendum. The tip names your votes on the table (titled
     vampires that may vote, the Edge), or says you have none.
   - Your minion in combat. Combat between two other seats shows nothing.
4. **Tips don't stop by themselves.** The switch turns them off.

The build made these choices, which the design left open:

- **The line sits under the header**, above the banners' playback strip,
  as `phaseTipMarkup` in `render.ts`. A tip about you on someone else's
  turn is tinted red; a window tip is gold.
- **A window tip shows only for a decision this client may answer** (the
  same `deciding` test as the glow). Another seat's options are never
  read, so a tip leaks nothing.
- **A block decision names the action**: "Alice is bleeding you. Block
  with a ready minion, or pass to let it through."
- **A turn window answered out of turn** says whose phase it is, not
  what the phase is for.
- **In hotseat** the deciding seat is "you", and nobody is spoken to while
  a bot thinks.
- Tests: `tests/ui/phasetips.test.ts`, and the switch and the line in
  `tests/ui/render.test.ts`.

### 8.5 Report a problem

**From:** comparison §6.7. **Cost:** low. **Engine:** no change.

**Today:** a saved game holds the setup, the command log, and the bot
seats and their styles (`SavedGame` in `history.ts`), so it replays
exactly.

**Design:** **Report a problem** in the table's settings downloads one
`.json` file: the saved game, `PLATFORM_VERSION`, and what the player
types about the problem. Nothing is sent anywhere; the player attaches
the file to their report.

- **Only the host can make a full report.** A guest gets no command log
  (0.12.04), so a guest's report holds its masked state and log. The
  button says so.
- **A full report holds every hand and deck.** The dialog says so before
  it downloads.
- A read-only viewer opens a report and steps through it with the replay
  that **Undo** uses.

**Built (0.12.82).** The owner approved the plan on December 11, 2026,
with **Download Log** kept beside the new button and the viewer split
into its own release.

- **Report a problem** is on the table's top bar, outside the Undo group,
  so a guest has it too. It asks **What went wrong?** in the platform's
  own dialog, and the dialog says what the file will hold. The report is
  taken at the click, as **Save** is.
- **The file** (`report.ts`) is `vtes-report-<time>.json`: `kind`,
  `reportVersion`, `platformVersion`, `createdAt`, the player's words, and
  `log`, the log lines as that player's screen narrated them. A host's
  report adds `save`, the whole saved game. A guest's adds `guest`: the
  seat and the state the host sent it, with `commandLog` and `rngState`
  taken off again so the file doesn't depend on the sender.
- **Load opens a host's report** at the moment it was made, from the
  table and from the main menu, through `savedGameFrom` in `history.ts`.
  Load refuses a guest's report and says why.
- **How to play** describes the button.

**Changed (owner request, December 24, 2026).** The button opens a form:
a category, what happened, and **Send Report** (`reportform.ts`). The
report is posted to the owner's mail script (`report-mailer.md`), and can
be downloaded after, whether or not it was sent. `REPORT_URL` in
`report.ts` holds the address, and sending is off while it's empty.
`category` is a new optional field, so `reportVersion` stays 1.
- **Tests** (`tests/ui/report.test.ts`): a host's report replays to the
  same position; a guest's holds no command log, no RNG, no saved game and
  no card another seat keeps hidden; a broken report is refused.

**The viewer: built (0.12.83).** The owner approved the plan on December
11, 2026, with three defaults: hands, uncontrolled vampires and
face-down cards in play open, while libraries and crypts stay as counts;
one step is one command, passes included; and a plain saved game opens
too.

- **Open a report…** sits beside **Load from file…** on the main menu.
  `openedReportFrom` (`report.ts`) sorts the file: a host's report or a
  saved game is a game to step through, a guest's report is a still
  picture, and anything else is refused with a reason.
- **`ReplayTransport`** (`replay.ts`) is a read-only `GameTransport`:
  `decision()` is always null, `choose()` refuses, `history` is null and
  no agent is attached, so nobody chooses and no bot acts. `view()` is the
  whole state, unredacted.
- **Stepping is Undo's replay.** The opening pass replays the log once,
  keeps a copy of the state every 50 decisions and opens at End. Forward
  applies one command; Back and the jumps replay from the nearest copy.
  The engine keeps nothing outside `GameState` between decisions, so this
  is exact; the tests pin it against a straight replay.
- **A command that won't replay** stops the viewer at the decision before
  it, and the bar says which one failed and why. A report from another
  platform version gets a warning that the replay may not match.
- **The bar** (`replayBarMarkup` in `render.ts`) shows what the player
  wrote, **Start**, **Back**, **Forward** and **End**, "Decision N of M",
  the next decision as the table offered it, and a button per seat for
  whose hand is open. Until one is picked, the hand follows the seat that
  decides next. Report a problem and Leave give way to **Close**.
- One step forward plays its events; a jump doesn't queue the scenes.
- **Tests** (`tests/ui/reportviewer.test.ts`): every position matches a
  replay to that point, across checkpoints; no decision, no choice, no
  history and no movement on its own; a broken command stops at the right
  decision; a guest's report doesn't step; the bar's buttons and notes.

## 9. End of game

### 9.1 Stats

**From:** comparison §6.8. **Cost:** low. **Engine:** no change.

**Design:** `statsFrom(eventLog)`, in a new `src/ui/stats.ts`, returns
the following for each seat: the biggest single bleed, total pool bled,
ousts, successful blocks, votes cast, referendums called and passed,
diableries, and the turn the seat was ousted.

- It reads events only, so it works on a guest's masked log: all of
  these are public.
- Use the event types `narrate` reads; its `switch` is the list.
- A fixed-seed simulated game gives fixed numbers to test against.

**As built (0.12.74).** The owner chose the engine field over guessing
(December 10, 2026).

- **Engine:** one optional field, `bleedBy`, on the `PoolBurned` that a
  successful bleed causes (`engine.ts`, the bleed branch of resolution).
  It names the acting minion's controller. No rule changed, and no event
  type was added. It's set only when the burn is more than 0, so a bleed
  for 0 never counts (FAQ p. 46). Major Boon's payer burns, but the
  bleed is still the acting seat's ("the bleed is still successful").
- **Prey ousted, not "ousts":** the rules give the point to the predator
  "no matter how or by whom your prey was ousted" (p. 37). `statsFrom`
  reads the predator from the seating, skipping seats already gone.
  Seats ousted together arrive as back-to-back `Ousted` events
  (`oustBatch`), and each one's predator is read before any of them
  leaves, so a predator going out in the same oust still gets the credit.
  A withdrawn seat's predator gets nothing (p. 38), and the seat counts as
  gone after that.
- **Which seat a minion belongs to** comes from the log first
  (`ActionAnnounced`, `BlockDeclared`, `CardPlayed`, `VoteCast`,
  `AllyEnteredPlay`, then `ControlChanged`), so a minion that changed
  hands counts for whoever controlled it at the time. The final state is
  only a fallback, because an ousted seat's minions are cleared from it.
- **Signature:** `statsFrom(events, seats, state?)` returns one
  `SeatStats` for each seat, in seating order. `left` is `"ousted"`,
  `"withdrew"` or `null`, and `leftOnTurn` is the last `TurnBegan` before
  the seat left.
- **Screen:** the game-over dialog has a column for each stat, with a
  tooltip on each heading. 9.2 builds on this dialog.
- **Tests** (`tests/ui/stats.test.ts`): a hand-built log for each rule,
  including what must not count (a cost paid during a bleed, a failed
  block, a failed referendum, the seat that did the damage in an oust).
  Three simulated games check the stats against the engine: one prey
  ousted for each `Ousted` event, and `left` matching `seat.ousted`.
  They also check that every guest's masked log gives the host's
  numbers, and that the same seed gives the same stats. The checks pin
  rules, not fixed numbers, so a change to the AI doesn't break them.

### 9.2 End screen and share image

**From:** comparison §6.9. **Cost:** medium. **Engine:** no change.

**Today:** `gameOverDialog` shows the winner and a table of seats, and
`results.ts` keeps results locally.

**Design:**

- Add the 9.1 stats, when each seat was ousted, and the game's length in
  turns and minutes.
- **Share image:** draw the end screen to a canvas, 1200 × 630 px, and
  download it as a PNG. Card scans come from static.krcg.org, and a
  canvas that draws another site's picture can't be saved unless that
  site allows it. Check its headers; if it doesn't allow it, the image
  is text only.
- The image carries the Dark Pack notice.

**As built (0.12.75).** Owner choices, 2026-12-10: minutes count only
while a table is open, and each seat's picture is its highest-capacity
vampire that came into play.

- **Scans are allowed.** static.krcg.org sends
  `Access-Control-Allow-Origin: *` on every scan (checked 2026-12-10), so
  `shareimage.ts` loads them with `crossOrigin = "anonymous"` and the
  canvas can be saved. If `toBlob` refuses anyway, a clean canvas is drawn
  with the vampires' names on plain tiles, and the player is told.
- **The clock** is `src/ui/playclock.ts`, owned by the table
  (`DebugApp.clock`), not the transport, because a guest's table has one
  too. It goes into every save as `SavedGame.playedMs` (optional, checked
  by `isSavedGame`; `version` stays 1), and `finished()` stops it. A load
  from the menu passes it through `TableIdentity.playedMs`; a load from a
  file at the table restarts the clock from the file's value. Each client
  times its own game.
- **Turns** are the last `TurnBegan`'s number (`turnsPlayed`), the same
  count `leftOnTurn` uses. The line reads "12 turns · 48 minutes"
  (`lengthText`).
- **Which vampire:** `bestVampires` reads `VampireEnteredPlay` (public, so
  a guest picks the same one) and credits the seat that brought it out,
  even if another seat controls it now. Name and capacity come from play
  (printed capacity) or, once burned, the ash heap card (capacity as it
  burned). Ties go to the first out. A face-down minion, an ash-heap
  library card and a vampire that left play another way are skipped.
- **Layout:** one column per seat, in standings order, at most 220 px
  wide, centred; the winner's column is outlined in gold. The footer has
  the Dark Pack notice and the KRCG credit. `DARK_PACK_NOTICE` in
  `rules.ts` is now the one wording; `CREDITS` is built from it.
- **Save image** leaves the dialog open: it is not one of the two answers.

### 9.3 Copy a deck after the game

**From:** comparison §6.9. **Cost:** low. **Messages:** a field on the
`sync` message. **Owner:** question 12.

**Design:** after `GameEnded`, the end screen can copy each player's deck
list to **My decks**.

- The host holds every deck. Guests get the lists only after the game
  ends, in the `sync` message.
- Each player chooses in the lobby whether to share their list, on by
  default. Bots' precons are public anyway.

**As built (0.12.76).** Owner choices, 2026-12-10: the copy is rebuilt
from the decks that were dealt, and the share choice binds the host too.

- **One source.** `src/ui/deckcopy.ts` reads `GameSetup.decks`
  (`dealtDecks`), which every table has: private, hotseat, host, loaded
  save. `deckListText` writes it as deck-list text that `importDeck`
  reads back into the same deck; every supported precon is tested
  through that round trip. The cost is that a copy loses the original
  paste's formatting and comments. A deck under p. 14's minimums is
  written with `Half deck: yes`, or it wouldn't import.
- **Name.** The lobby label and whose it was ("Brujah — Fifth Edition
  (Bea)"), or "Bea's deck" when the label isn't known (a loaded save).
  Cut to 40 characters, then numbered on a clash (`copyName`).
- **Who may copy what** is decided at the source, through
  `TableIdentity.decksToCopy`:
  - A private table: every seat (`LocalTransport.dealtDecks`).
  - The host: `HostSession.copyableDecks()`, which is empty until
    `GameEnded` and holds only the seats in `sharedSeats`, fixed at the
    deal from `sharesDeck` (a bot always; a person unless they unticked
    it). A seat that later changes hands keeps its player's answer.
  - A guest: `SyncMsg.decks`, the same answer, checked on arrival
    (`cleanDecks`) because it becomes text in My decks.
- **Lobby.** `SeatConfig.share` (absent means yes), sent by a guest as
  `setShare` and refused after the deal. `LobbySeat.share` shows every
  player's answer, so nobody sits down without knowing. The checkbox
  appears only on an online table.
- **End screen.** A **Copy deck** button per shared row (`data-copy`, not
  `data-seat`, which the table's pointer handlers read as a mat), and a
  dash with a tooltip for a list that wasn't shared. It leaves the dialog
  open, like **Save image**.

### 9.4 Tournament options

**From:** comparison §6.8. **Owner ruling first:** question 13.

Meia Lua offers a time limit that ends the game with ½ VP for each
player still in, and withdrawal. These are VEKN tournament rules, not
the rulebook's, so they'd be opt-in table settings in the lobby. Read
the VEKN tournament rules before designing, and cite their sections.

The owner wants them (December 4, 2026). The design point is that each becomes a command
in the log, such as `timeUp` and `withdraw:<seat>`. The host's clock
decides when to send `timeUp`, and the command records that it happened,
not the clock, so a replay ends the same way.

**Approved December 10, 2026:** all five recommendations below, plus a
**No time limit** choice.

#### 9.4.1 What the VEKN rules say

From the VEKN Tournament Rules (updated November 12, 2026):

- **3.1.1 Round time limits.** At least two hours. When time is called,
  the game ends with the current minion action, or at the end of the
  current phase outside the minion phase.
- **3.7.2 Victory points.** A player still in when time runs out scores
  ½ VP. A player who withdraws scores ½ VP. The last player standing
  scores a full VP, as in any game.
- **3.6 Intentional draw.** A draw everyone agrees to scores as if time
  had run out.
- **3.7.1 Game win.** At least 2 VP and more VP than anyone else at the
  table. A tie is no game win.
- **3.7.3 Tournament points.** 60, 48, 36, 24, 12 at a five-player
  table. At four players the third place is a "table bye", so 60, 48,
  24, 12. Tied players share the average of their places.
- **3.5 Conceding** needs all but one player to agree. Left out (below).
- **4.1, 6.2 Deck rules.** Library 60 to 90, crypt at least 12, and no
  banned card.

**Withdrawal already exists.** The rulebook's withdrawal (p. 38) is built
and scores 1 VP, with nothing to the predator. VEKN scores it ½ VP. So
`withdraw:<seat>` above is not needed: the tournament option changes the
payout, and a player who leaves mid-game is the dropped seat (6.1).

#### 9.4.2 The lobby settings

Two controls under **Tournament rules**, on every table, private or
online:

- **Tournament rules:** Off (the default), No time limit, 2 hours,
  2½ hours, or 3 hours. Only VEKN lengths (3.1.1). Any choice but Off
  turns on tournament scoring.
- **Tournament-legal decks:** off by default. Refuses a banned card
  (KRCG's `banned` date, read from the catalogue, so no hand-kept list)
  and removes the half-deck exemption, so every deck meets 6.2.

`GameSetup.tournament` and `GameState.tournament` carry
`{ timeLimitMs: number | null }`. Present means tournament scoring. It's
in the setup because it changes the rules, as `handPlay` is.

#### 9.4.3 Table commands

A time call and a draw aren't any seat's decision, so they aren't
options. They're **table commands**, `table:timeUp` and `table:draw`,
sent through `engine.choose` and written to the command log like any
choice, so a replay, an undo and a load all end the same way. A peer's
`choose` can't send one: the host checks a peer's choice against its
legal options, and a table command is never among them.

- **`table:timeUp`** sets `state.timeCalled` (the turn and phase it was
  called in) and logs `TimeCalled`. The game then ends at the first of:
  the minion phase with no action on the stack, a different phase, or
  the end of the turn. `endTurn` checks first, so the next turn never
  begins.
- **`table:draw`** logs `DrawAgreed` and ends the game at once.
- **Both score the same way (3.6, 3.7.2):** each seat still in gains
  ½ VP through `gainVictoryPoint`, so a Life Boon takes it as it takes
  any point. `GameEnded.winner` is the game winner (3.7.1), or null.
- **Withdrawal** under tournament scoring gains ½ VP instead of 1.
- `VictoryPointGained` gains a `half` flag; VPs can now be x.5.

#### 9.4.4 The clock

- **The authority's clock.** `LocalTransport` runs it, so a private table
  and the host of an online one work the same way. It counts only while
  the table is open, and a save keeps the time used.
- **It pauses while a seat is dropped** (6.1), as a judge extends a
  table's time for a ruling or a break (2.8, 3.3.3).
- At zero, the transport sends `table:timeUp` once.
- `SyncMsg.timeLeft` carries what's left and whether it's running,
  measured as the message is built, as `passIn` is.
- The table header shows the time left, and the log says when time is
  called.

#### 9.4.5 Draw by agreement

- **Offer a draw** is in the table's menu when tournament scoring is on,
  the game is online, and every seat still in is played by a person.
- Any seated player can offer. Every other seat still in is asked, with
  30 seconds to answer. **Silence refuses** (3.6 needs agreement); one
  refusal cancels it. When everyone accepts, the host sends `table:draw`.
- **Bots don't agree to draws.** A bot plays to win (4.8), so a table
  with a bot still in has no draw button. A private table always has
  one, so its draw button never appears.

#### 9.4.6 The end screen

Under tournament scoring, the end screen marks the game win, shows
½ VPs as "½", and adds a **TP** column at a four- or five-player table
(3.7.3). The heading says "Time ran out" or "A draw by agreement" when
the game ended that way.

#### 9.4.7 Left out

- **Concession (3.5).** It needs all but one player to agree. **Queued**
  (owner, December 11, 2026) after 8.5: a draw splits the result, but a
  concession gives the win to one player, so a draw does not cover it.
  It can reuse the draw's agreement step. Bots refuse it, as they refuse
  a draw. **Built in 0.12.85 (§9.4.9).**
- **Seating rules (3.1.2).** The deal already seats players at random.
- **Final-round rules (3.1.3, 3.7.5).** A single game has no rounds.
  **Kept on record** (owner, December 11, 2026): revisit them if the
  platform gains a multi-round tournament mode.

#### 9.4.8 As built (0.12.77)

- **Engine:** `TIME_UP`, `AGREED_DRAW`, `isTableCommand` and `gameWinner`
  in `state.ts`. `tableCommand`, `timeIsUp` and `endOnTime` in
  `engine.ts`. Time is checked in `settleTurn` after `processOusts`, so a
  seat the last action ousted isn't paid as still in, and at the top of
  `endTurn`. Under tournament scoring, `endGame` always names the game
  win, so a last seat standing with fewer than 2 VP doesn't win.
- **A table command keeps `decisionSeq`.** The seat that was asked is
  still asked the same question, so a peer's pending click isn't refused.
- **Clock:** `TimeLimitClock` in `src/ui/tournament.ts`, run by
  `LocalTransport` (`timeLeft`, `pauseTimeLimit`, `close`). The host
  pauses it in `emitDrop`. A save carries `timeUsedMs`.
- **`LocalTransport.close()`** is new: leaving a table now stops its
  bots, pass clock and time limit, so no timer ends a game nobody is at.
- **Draw:** `drawAsks` is the one question, asked by the host for every
  seat and sent as `SyncMsg.mayOfferDraw`. A drop calls off an open
  offer. On a tournament table, a player joining re-syncs everyone,
  because who is a person decides whether a draw can be offered.
- **Deck check:** `bannedCards` in `newgame.ts` reads KRCG's `banned`
  dates from the catalogue. Twenty cards are banned; Temptation of
  Greater Power, Gypsies and Rom Gypsy are the three in our pool.
- **Confirmed by the owner, December 11, 2026:** bots never agree to a
  draw, and under tournament scoring `endGame` always names the game win
  (3.7.1), as built here. Both stay.

#### 9.4.9 Concession

**Status:** drafted December 11, 2026. The owner approved all four
recommendations the same day, and it was built in 0.12.85 (see "As
built", at the end of this section).

##### What VEKN 3.5 says

From the VEKN Tournament Rules, "Conceding Games" (3.5):

- Any player may concede at any time, provided all but one of the
  players agree to concede.
- The concession must not break the play-to-win rule (4.8).
- The game is recorded "as if the remaining player had succeeded in
  ousting the conceding players in sequence."
- Bribing, coercing or otherwise improperly inducing an opponent to
  concede falls under the VEKN Penalty Guidelines.

3.5 doesn't list the points. They follow from the oust:

- The remaining player gains 1 VP for each conceding player (p. 44,
  3.7.2), because each is the remaining player's prey when it goes out
  "in sequence".
- The remaining player gains 1 more VP for being the last Methuselah in
  the game (p. 44, 3.7.2).
- Each conceding player keeps the VPs they already have, and gains no
  ½ VP, because they are ousted, not still in.
- The game win follows 3.7.1 as always: at least 2 VP and more than
  anyone else. **The remaining player doesn't always have it.** A
  conceding player with 4 VP has the game win over a remaining player who
  reaches 3, and a tie at the top is no game win. `gameWinner` already
  answers this.

##### Recommendations

1. **Tournament scoring only.** 3.5 is a VEKN rule, not a rulebook rule,
   so it's offered only when **Tournament rules** is on, like the draw.
   Without it, the rulebook's withdrawal (p. 38) and leaving the table
   are the ways out.
2. **The player who offers is always a conceding player.** The menu item
   is **Concede to…**, and the offerer picks the remaining player from
   the seats still in. A player can't ask everyone else to concede to
   them, which is the inducement 3.5 warns about.
3. **The agreement step is the draw's (§9.4.5).**
   - It asks every seat still in except the offerer and the remaining
     player.
   - Each seat has 30 seconds to answer. Silence refuses, and one
     refusal cancels it.
   - The remaining player isn't asked, because 3.5 asks agreement only
     of the players who concede. They see the offer and its progress.
   - With two players left, nobody is asked. The offerer confirms in a
     dialog, and the game ends.
   - One offer at a time: a draw offer and a concession offer share the
     slot, and a drop calls off either (§9.4.8).
4. **Bots never concede, but a bot can be the remaining player.** A bot
   plays to win (4.8), so it refuses, and the menu item appears only when
   every seat still in, except the remaining player, is a person.
   - On a private table this means one case: you and one bot are left,
     and you concede to the bot. It ends the game as the bot ousting you
     would.
   - The remaining-player list shows only the seats that make the offer
     possible, so you can't pick a choice that a bot would refuse.
5. **It ends the game at once**, mid-action included, like the draw.
   "At any time" (3.5) includes after time is called and before the game
   has ended on time (§9.4.3).

##### The engine

- **A third table command:** `table:concede:<seat>`, where `<seat>` is
  the remaining player. Everyone else still in concedes. It goes through
  `tableCommand`, so it's logged like any choice, keeps `decisionSeq`,
  and is refused when the table has no tournament rules or the game is
  over. A peer can't send it, for the same reason it can't send the
  other two (§9.4.3).
- `isTableCommand` gains the `table:concede:` prefix. It also refuses a
  `<seat>` that is ousted or isn't a seat.
- **`endByConcession(winner)`** does this:
  1. Logs `ConcessionAgreed { winner, conceded: SeatId[] }`. The list is
     in prey order from the remaining player, which is the "sequence".
     `wire.ts` marks it `PUBLIC`.
  2. Sets `beingOusted` to every conceding seat, so a Life Boon its
     controller holds stops claiming, as it does in a real oust ("until
     you are BEING ousted").
  3. For each conceding seat in order: emits `Ousted`, then
     `gainVictoryPoint(winner)`, the one path every VP takes. Every
     other seat still in is conceding, so step 2 means no boon claims.
  4. Calls `gainVictoryPoint(winner)` for the last Methuselah.
  5. Calls `endGame(winner)`, which runs the "at the end of the game"
     cards (Gambit Accepted) and then names the game win (3.7.1).
- **Left out of the oust:** the 6 pool (p. 37), `onSeatOusted` (War of
  Ages' pool) and `burnCountedOutCards`. The game is over, so pool
  changes nothing, and 3.5 says the game is *recorded* as ousted.
  Running them would only add log lines.

##### The table

- **`src/ui/tournament.ts`:** `drawAsks` becomes `agreementAsks(kind,
  …)`. For a concession it takes the remaining player and applies
  recommendation 4. `DrawOffer` and `DrawView` gain `kind` and, for a
  concession, `winner`. `drawVerdict` and `drawNote` keep their logic,
  with the note's wording per kind.
- **Network:** `DrawOfferMsg` gains an optional `concedeTo`. `WireDraw`
  gains `kind` and `winner`. `SyncMsg.mayOfferDraw` gets a sibling,
  `mayConcedeTo: SeatId[]`, so the host stays the one place that
  decides.
- **`LocalTransport.concede(winner)`** sends the command, as the draw's
  method does.
- **Menu:** **Concede to…** opens a picker of the allowed seats, with
  the line "You and every other player except them concede. They win
  as if they had ousted you all."
- **Log:** "Bea, Carl and Dee concede to Ann."
- **End screen:** the heading reads "Ann wins by concession", or "A
  concession" when nobody has the game win. The VP and TP columns are
  unchanged (§9.4.6).
- **Report viewer:** nothing new, because the command replays.

##### Tests

- **Scoring at 5, 4, 3 and 2 seats.**
  - The remaining player gains conceders + 1 VP.
  - Conceders keep their VPs and gain no ½ VP.
- **No game win.** A conceder with more VP leaves `GameEnded.winner`
  null.
- **Life Boon.** A boon a conceding seat played on the remaining player
  doesn't claim, and the remaining player gets every point.
- **Refusals.**
  - No tournament rules.
  - The game is over.
  - The remaining player is ousted.
  - A peer sends it as a choice.
- **Agreement.**
  - Silence refuses, and one refusal cancels.
  - The remaining player isn't asked.
  - With two players left, nobody is asked.
  - A bot seat as a conceder hides the item; a bot as the remaining
    player doesn't.
- **Replay.** A saved game with a concession ends the same way when
  loaded and in the report viewer.

##### Owner decisions (December 11, 2026)

The owner answered yes to all four:

1. Tournament scoring only (recommendation 1).
2. The offerer is always a conceding player (recommendation 2).
3. On a private table, you may concede to the last bot
   (recommendation 4).
4. The oust's pool and card hooks are skipped, and Life Boon's rule is
   kept ("The engine", above).

##### As built (0.12.85)

- **Engine:** `CONCEDE`, `concedeTo` and the `table:concede:` prefix in
  `isTableCommand` (`state.ts`). `tableCommand` refuses a remaining player
  who is ousted, at 0 pool or not a seat. `endByConcession` in
  `engine.ts`; `ConcessionAgreed` is `PUBLIC` in `wire.ts`.
- **Agreement:** a sibling of `drawAsks` rather than a rename:
  `concedeAsks` and `concedeTargets` in `src/ui/tournament.ts`.
  `DrawOffer` and `DrawView` carry `winner`, which is absent or null on a
  draw. `drawNote` returns null for an agreed concession, because the
  engine's `ConcessionAgreed` line says it.
- **Host:** `concedeAsksFor`, `concedeTargetsFor` and `offerConcession`
  in `src/net/host.ts`. An offer that asks nobody settles at once.
  `DrawOfferMsg.concedeTo`, `WireDraw.winner` and `SyncMsg.mayConcedeTo`.
- **Guest:** `PeerTransport.concedeTargets()` and `concede(winner)`.
- **Private table:** `privateConcedeTargets` in `shell.ts` offers only
  the seats that ask nobody, and sends `LocalTransport.concede` at once.
- **Table:** **Concede to…** and `concedeDialog` in `render.ts`; the
  draw banner names the remaining player. The end-screen heading is
  "Bob wins by concession", "A concession to Bob. Alice wins" when a
  conceder has the game win, or "A concession. No game win".
  `tournamentEnding` returns `concededTo`.
- **Tests:** `tests/engine/concession.test.ts`, and new cases in
  `tests/net/tournament.test.ts`, `tests/ui/tournament.test.ts` and
  `tests/ui/render.test.ts`.

## 10. Deck builder

### 10.1 Import fixer

**From:** comparison §6.9. **Cost:** low. **Engine:** no change.

**Today:** `importDeck` reports each line it can't read as an
`ImportProblem`, with its line number, text, and reason.

**Design:** each problem line becomes an editable box with up to three
"did you mean" names, the catalogue's closest by edit distance on
normalized names. Each edit runs the import again. Check which formats
`importDeck` reads today (`deck-import-design.md`) before adding TWDA,
Amaranth, or Lackey.

**Built (0.13.64):** it attaches to `parseDraft` (`src/ui/deckbuild.ts`), the
paste path players use (Paste a deck, and a saved deck reopened), not to
`importDeck`, which has no production caller. `parseDraft` keeps its
`unreadable: string[]` and adds `unreadableLines: { index, text }[]`, the
index counting from 0 in the text split on line breaks. The logic is pure, in
`src/ui/importfix.ts`: `suggestNames(text, byName, limit = 3)`, `replaceName`,
`editedLine`, `replaceDeckLine`, `applyImportDelta` and `fixerMarkup`.
Suggestions are drawn from the keys of the `byName` map `parseDraft` itself
reads (printed names such as "Anneke" and full ones such as "Anneke (G4)"), so
a name that is taken is read, never reported again. Names are compared after
`normalise` (`deckimport.ts`, now exported, so there is one copy): accents,
case, curly quotes and spaces make no difference, and the suggestion carries
the card's own spelling ("3 auto-da-fe" offers "Auto-da-fé"). The distance
is Damerau-Levenshtein (a swap of neighbours counts as one) with an early
cutoff. The line is compared with each candidate's first words, so a vampire
line with stat columns after the name still finds its card. A name may be
off by one letter for each four of its letters, at least one and at most
four, and by none when it has three letters or fewer; nothing close enough
means no suggestion. Ties go to the name that starts like the line ("Dodg"
offers "Dodge" before "Dodd"), then alphabetically.

In the builder, the note that listed lines left out now holds one box per
line (the first 8; fixing one shows the next), each with up to three "did you
mean" buttons. A button replaces the name words on that line and keeps the
count, the "SB:" mark and whatever follows the name (a group column picks the
printing). Editing a box and pressing Enter, or leaving it, replaces the whole
line; a bare name gets the old count back, and a cleared box drops the line.
Either way the text is read again and the deck gets the DIFFERENCE between the
two readings (`applyImportDelta`), not a rebuilt draft, so cards added or
removed in the builder since the paste are kept. The text the deck was read
from is held in `draftFix` in `shell.ts`, set by Load and by reopening a saved
deck, cleared when a deck is closed or replaced. Tests:
`tests/ui/importfix.test.ts`. Not done: the lobby's paste box, which calls
`importDeck` and has no line list to fix; no new deck formats were added.

### 10.2 Cancelling off-screen images

**From:** comparison §6.9. **Measure first.**

Images already load only when needed: the table, the card search, and
the menus use `loading="lazy"`. Meia Lua also cancels requests for
images scrolled out of view. Build that only if a slow search page is
measured.

### 10.3 Crypt makeup

**From:** comparison §6.9. **Cost:** low. **Engine:** no change.

Low value next to the discipline table: one line under CRYPT with each
clan's share and the spread of capacities.

## 11. Sound

**From:** comparison §6.9. **Cost:** medium. **Engine:** no change.

**Today:** the platform makes no sound.

**Design:** `src/ui/sound.ts`, on the Web Audio API.

- **Sounds come from comparing two views,** not from events: a draw,
  blood lost, an oust, your decision. Joining a game or reloading
  doesn't replay old sounds.
- Each effect has two or three takes, played with a small random change
  in pitch, so a repeat doesn't grate.
- A volume slider and **Mute** in **Settings > General**. Sound is off
  until the player turns it on, so nobody is surprised.
- **Sound files come from Patch's asset library first** (the owner's
  standing rule), CC0 where possible. Keep each file's licence and
  credit in a credits file, shown beside the Dark Pack attribution.
- Load sounds after the first paint, so first paint stays about 2.5 MB.
- Music layers that cross-fade are left out until someone asks.

### 11.1 Owner answers (December 11, 2026)

- **Every group of sounds offered is in:** draws and cards played, blood
  and pool, ousts and the game start, and combat hits.
- **The decision alert's tone (5.1) is folded in.** It becomes the
  **decision** sound, under the same **Sound** switch and volume as the
  rest, so it is off until the player turns sound on. Its own switch
  (`alertSound`) goes away. It still plays only when 5.1 would have
  played its tone, so the **Alerts** switch still silences it.

### 11.2 As built (0.12.88)

`src/ui/sound.ts`. Each cue is worked out by `cuesBetween`, from two
snapshots of the painted view (`soundSnap`), never from events:

| Cue | When | Sound (Kenney, CC0) |
| --- | --- | --- |
| draw | The viewing seat's library got smaller. | Card slide |
| place | A card id is in play that wasn't (minions, seat permanents, cards on minions), or an ash heap grew. | Card place |
| lose / gain / move | A pool or a minion's blood fell, rose, or both. | Poker chips |
| hit | A minion's blood or life fell while a combat frame was open, in either view. It replaces the chips for that paint. | Punch |
| oust | A seat became ousted. | Heavy bell |
| shuffle | The first paint, while the game is still in its first turn (one `TurnBegan` or none). Reloading in turn 1 plays it again; nothing tells a reload from a new game there. | Card shuffle |
| decision | 5.1's tone. | Glass chime |

- **Each kind plays at most once a paint,** in one of 1 to 3 takes, at a
  random pitch between 0.94 and 1.06.
- **The viewing seat** is the table's local seat, else the seat being
  asked (hotseat), as for the hand strip. With no viewing seat
  (a spectator), no draw sound plays.
- **A nudge (5.2)** still shows its notice and blinks the tab, but plays
  the decision sound only while sound is on. 5.2 played the tone with
  no switch asked; the owner's fold-in puts every sound under one switch.
- **Loading:** the files are fetched only after sound is turned on, after
  the first paint. A cue that comes before its file is loaded is skipped.
- **Settings > General** has a **Sound** switch (off by default) and a
  **Volume** slider (default 60%). A browser that can't decode Ogg
  Vorbis plays nothing and reports no error.
- **Credits:** `src/ui/sounds/CREDITS.md`, and one line in the How to
  Play credits.

## 12. Owner questions

The comparison's §5 questions 1 to 4, 6, and 7 are folded in here;
question 5 was answered with stand-in IDs.

Questions 1 to 15 were answered on December 4, 2026, and question 16
on December 5, 2026.

1. **Answered.** The build order in §1 stands as written. (Comparison
   question 1.)
2. **Answered December 4, 2026.** A peer's silence on an undo request
   accepts, as in Meia Lua (2.1). This doc had recommended that it
   refuse. (Part of comparison question 7.)
3. **Answered December 4, 2026.** **Load** is hidden while a game is
   shared (2.1). (Part of comparison question 7.)
4. **Answered December 4, 2026.** Shape A for the two referendum
   windows, and shape B for the after-action and damage windows (2.2).
   (Comparison question 6.)
5. **Answered December 4, 2026.** An automatic pass waits a random 1 to
   3 seconds (2.2).
6. **Answered.** **Wait** gives one more interval, once per decision, as
   recommended (4.7). (Comparison question 2.)
7. **Answered.** Bot explanations go to the game log and are **on** by
   default. This doc had recommended off (7.1). (Comparison question 3.)
8. **Answered.** **Never auto-skip a player** allows **End my phase when
   there's nothing to do**, an opt-in for your own seat, off by default
   (4.8). (Comparison question 4.)
9. **Answered.** A decision appears at once while events play, as
   recommended. The owner added an in-game setting that makes the
   decision wait for the events instead (3.2).
10. **Answered.** Hints in a shared game are the host's choice, off by
    default, as recommended (7.3).
11. **Answered.** A dropped seat gets 2 minutes, then a majority vote
    with the host breaking ties, as designed (6.1).
12. **Answered.** Each player chooses in the lobby whether their deck
    list is shared after the game, on by default (9.3).
13. **Answered.** Build the tournament options, as opt-in lobby settings
    (9.4).
14. **Answered.** **Never auto-skip a player** allows the standing
    auto-pass switches, as opt-in switches for your own seat (4.4).
15. **Answered December 4, 2026.** When a combat or a referendum ends,
    its window closes at once, as recommended, and 3.2's banner then
    says what happened (3.10, 3.11).
16. **Answered December 5, 2026: B, as recommended. Built in 0.12.15.**
    The settled flag reads cards in hand. To decide whether
    any remaining vote could change a referendum, `referendumDecided`
    counts political action cards in other players' hands, and the
    answer is stamped on every vote option (`castVote.decided`). Options
    reach a remote voter, and the bots read the flag. So a flag that
    stays off can tell a player that someone holds a vote card, and the
    bots get information a player can't see. Found while building 3.11;
    the comparison's §7.6 records it. The ways to fix it:
    - **A.** Count any seat with cards in hand as possibly holding a vote
      card. This uses only public information, but nearly every seat
      always has cards, so the flag would almost never fire, and the bots
      would pay into settled referendums again.
    - **B.** Count a seat when its hand or library could hold a vote
      card, by name, like 2.2's shape B. This reveals something about a
      deck, never a hand.
    - **C.** Leave it.

    This doc recommends B, for the same reason the owner chose shape B
    in 2.2.

    **Built in 0.12.15.** `referendumDecided` no longer reads a rival's
    hand. `votesNotCast` is now asked with no hand cards, and the new
    `cardVotesNotCast` adds the card votes back, by deck. The build made
    these choices where the question was silent:
    - **One card vote per seat.** p. 28 allows "no more than 1 vote from
      political action cards", and the engine already spends it as
      `cardvote:<seat>`. The old count gave one vote per political
      action card in hand, so it overcounted.
    - **An empty hand counts no card vote.** Hand size is public.
    - **The caller is skipped.** The calling card's vote spends the same
      allowance, and `votesNotCast` already counts it.
    - **The viewer's own hand is read as it is.** The flag is stamped for
      the deciding seat (`referendumDecided(rf, seat)`), and a seat knows
      its own hand.

    Tests: `tests/ai/vote-economy.test.ts`, "the settled check reads no
    rival's hand".

## 13. What this doc didn't check

Each item is marked "check" in its section. They're collected here so a
build session can clear them first.

- **Checked (3.1):** `actionStrip` draws each `cardPlay` frame's card,
  then the action's kind, its target, the raw step id, the acting
  minion's stealth, and each possible blocker's intercept. `combatStrip`
  draws the round, the range, the raw step id, both combatants (scan,
  blood, name), the strikes, and pending damage. `voteStrip` printed the
  raw step id too. All three read the OUTERMOST frame of their kind
  (`state.frames.find`); the inner frame is the last one
  (`frames.at(-1)`). The tracker replaced the raw step ids.
- **Checked (4.1):** the strike window draws its hand strike, maneuvers
  and press as bar buttons, grouped **Strike**, **Maneuver** and
  **Press**. A weapon's strike is a `useAbility` on the weapon, so it's
  drawn on the weapon's card on the table and the bar says "click a lit
  card on the table". A combat card in hand is lit on the hand card, and
  the bar showed only the "From hand" hint, so nothing in the bar named
  the card. §4.1's row replaces that hint in its windows.
- **Checked (3.1):** the `sync` message tells a guest who is deciding,
  by name (`SyncMsg.deciding`, public), and nothing else about a
  decision that isn't theirs. "For how long" travels only for the
  guest's own decision (`passIn`, the pass clock's time left). Still to
  check for 5.2.
- Whether the transfer options say what they cost (4.2).
- **Checked:** the host's **Omniscient** switch works in a shared game,
  so it leaks (2.1).
- **Checked:** only `tests/engine/autopass.test.ts` turns
  `autoPassWhenOnlyPass` on. The field is also set to `false` in
  `src/ui/decks.ts`, `tests/engine/fixtures.ts` and
  `tests/engine/fuzz.test.ts`, and read once in `engine.ts` (2.2).
- Which phases already move on by themselves (4.8).
- Where hand order is kept, and whether it survives a reload (4.5).
- The host function that hands a removed seat to a bot (6.1).
- What `peer.ts` and the table show while connecting (6.2).
- Whether chat lines go through `linkifyCards` (6.4).
- Whether `HeuristicAgent` runs on a guest's masked view with stand-in
  ids, and whether the bot plays the same moves for a fixed seed (7.3,
  8.3).
- Whether KRCG's permission covers the rulings text (8.1).
- Whether static.krcg.org lets a canvas save its scans (9.2).
- Which formats `importDeck` reads (10.1).
- **Checked:** the inner frame is `state.frames.at(-1)`. The engine's
  `top()` reads it and `pop()` removes it. The strips read the outermost
  frame of their kind (`frames.find`), so `innerStageFrame` walks from the
  end on purpose (3.10).
- **Checked:** `actionsByTableCard` indexes an option under the table card
  it's about, and only a card the table draws: `takeAction`, blocks,
  intercept and unlock burns, `cancelVotes`, transfers and `influenceOut`
  under their minion, `useAbility` under its source, `useEntryAction`
  under both, and `castVote` under its vampire or hand card (the Edge and
  the calling card stay in the bar). `decisionBar` skips every option in
  that index (`onTable`), so each one is drawn only on a table card. The
  window takes the whole index: an option on a combatant or a card on it
  is drawn on that side, and every other one is listed in **On the
  table** (3.10).
- **Checked:** `referendumDecided` counted the votes still to come by
  walking the engine's private `pollingOptions` for every seat still in
  the game, which reads hands and the engine's own `voteGroup` and
  registry. The count moved whole into `derived.ts`: `pollingOptionsFor`
  (the registry check passed in as a predicate), `votesNotCast`,
  `referendumTally`, `referendumPasses`, `referendumSettled`,
  `unownedVotesIn` and `voteGroup`. The engine and the window both call
  `votesNotCast`. The move is behaviour-neutral: 3,564 tests in
  `tests/engine`, `tests/cards` and `tests/ai` pass, and
  `npm run simulate:politics` still plays 20 games with no errors (3.11).
- **Checked, from the CSS only:** the header fits the phase bar at
  1,280 px wide (3.12). The host's full row of buttons, the gaps, and the
  padding take about 890 px, which leaves about 390 px; the five cells
  with both counts need about 330 px. Not seen in a browser yet. Below
  1,280 px, the cells shrink to their first letters.
