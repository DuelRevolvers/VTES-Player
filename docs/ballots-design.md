# Ballots: the prisci block, and who may cast

Two things the cards mean by "votes and ballots": which vampires may cast at
all (§1), and the prisci's own sub-referendum (§2).

## 1. Who may cast

Closed Session, Private Audience, and Cardinal Benediction bar vampires by
sect: "non-Camarilla vampires cannot cast votes or ballots during this
referendum."

- `ReferendumFrame.voteRestriction?: { sect }`. `vampireMayVote` refuses a
  vampire of another sect, so it's offered no votes, ballots, or votes to buy.
  Methuselah-level sources (the Edge, the calling card, a card's votes for the
  Methuselah) are unaffected, because they aren't vampires casting. Votes that
  a card gives a vampire are that vampire's, so the restriction bars them
  (`vampire-votes-design.md` §4.3).
- The op `restrictReferendumVotes(sect)` sets it.
- The primitive `restrictVotes { sect }` is a caller-only polling-step action
  modifier, playable once and only before any vote or ballot is cast.
- The spec field `requiresControlledTitle`: "Requires a prince/justicar/…" on
  these modifiers means that the controller must have a ready vampire with one
  of those titles, not the calling vampire specifically.

| Card | Who may cast | Requires |
| --- | --- | --- |
| Closed Session (100364) | Camarilla | a prince, justicar, or Inner Circle member |
| Private Audience (101490) | Sabbat | an archbishop, priscus, cardinal, or regent |
| Cardinal Benediction (100294) | Sabbat | the same field, through `referendumSetup` |

## 2. The prisci block

The rulebook (p. 40): "The prisci as a group have 3 votes." Each ready priscus
has 1 ballot in a sub-referendum that decides them. The side with more ballots
gets the 3 votes, and on a tie the block abstains.

So a ballot isn't a vote, and the two are kept apart:

| Question | Where |
| --- | --- |
| How many ballots does a title give? | `TITLE_BALLOTS` (a priscus, 1). `TITLE_VOTES.priscus` is 0 |
| How many does this vampire have now? | `vampireBallots`: the title's, and the `ballots` static that a card gives (Gratiano), which stays without the title [LSJ 20040519] |
| What was cast? | `ReferendumFrame.ballots`, beside `votes`. Read both with `castsIn` |
| Where does the block go? | `prisciBlock`, derived from the ballots on every read, never stored |
| What does the referendum stand at? | `referendumTally`, which adds the block |

- **The option.** A priscus is offered `vote:ballot:<minion>:for|against`,
  with `ballot: true`. A priscus with a vote from a card is offered that
  separately, as `vote:<minion>:…`. Every bar on a vampire's votes bars its
  ballots: not ready (p. 28, p. 34), abstaining, or silenced (§1).
- **One direction.** A vampire casts all its votes and ballots the same way
  (p. 28) [LSJ 20051113-2]. `voteGroup` reads both, so the first cast of
  either fixes the other.
- **"Votes" isn't "ballots".** Nothing that changes a vampire's votes is read
  by `vampireBallots`. A Fee Stake's −1 leaves the block at 3
  [ANK 20180307-1].

### "Decided" counts the ballots to come

One ballot can move the result by 0, 3, or 6 votes, so the votes left can't be
found by adding ballots up. `votesNotCast` gives each side the difference
between the block's votes now and its votes if every ballot left went that
way. Together with the tally, that's exactly the worst case for each side.

### Why the older choice was replaced

Until December 2026, this doc held that a ballot needs no source of its own,
because "the vote machinery already tallies whatever a titled vampire casts",
and each priscus cast 1 vote. That came from the sect-bar cards, where the
difference can't be seen. It was wrong at the tally: 1 priscus for and 4
against came to 1 for and 4 against instead of 3 against, and a single priscus
was worth 1 vote instead of 3.

## 3. Cards that read ballots

| Card | What it does with ballots |
| --- | --- |
| Scalpel Tongue, Telepathic Vote Counting, Kateline Nadasdy, and the other forced abstentions | `forceAbstain` takes back the vampire's ballots with its votes. A priscus has a voice to silence, even with no votes [LSJ 19971001] [LSJ 20100311] |
| Distant Friend, Kindred Coercion, Mustafa, The Heir | `changeVotes` turns ballots too, and a forced cast casts both |
| Cheval de Bataille | A ballot against is taxed. A vampire pays once (`referendum-blood-design.md` §2) |
| Alexander Silverson | A ballot against is tolled. A vampire pays once (`crypt-wave-6.md` §2) |
| Scorn of Adonis, and the other riders on how a Methuselah voted | A ballot counts as having voted that way |
| Disarming Presence | A priscus locks as it casts its ballot |
| Traditionalist | A ballot against counts |
| "Before votes and ballots are cast" | Closes on a ballot (`referendumOpenToPlay`) |
| Eat the Rich | A priscus gets −1 ballot, so an ordinary priscus has none. It keeps votes it has from cards |

These say only "votes", so they don't touch ballots: the Fee Stakes, Mob Rule,
Rant!, Absolute Tyranny, New Carthage, Tribunal Judgment, and every card that
gives a vampire votes.

## 4. On screen, in the log, and for bots

- The referendum window has a row for the block: its ballots by vampire, and
  where its votes go. Ballots are in no seat's row, because they aren't votes.
  "Not cast" includes 3 while the block abstains and a ballot is left.
- The log says "casts 1 ballot for. The prisci block's 3 votes go for."
- A ballot option carries `swing`, the votes it would move now, for the same
  reason that every vote carries `decided`: a bot may not read the engine's
  rules, so the engine tells it. `scoreVote` prices a ballot by its swing.

## 5. Older games

- A saved state without `ballots` reads as none cast.
- A save is a setup and a list of commands, and a priscus's old
  `vote:<minion>:for` is no longer offered. `loggedOption` in
  `src/ui/history.ts` reads it as that vampire's ballot, for Load, Undo, and
  the report viewer. The referendum can still end differently, because the
  block isn't worth what the votes were. If a later command no longer fits,
  the loader says so, as it does after any rules fix.
