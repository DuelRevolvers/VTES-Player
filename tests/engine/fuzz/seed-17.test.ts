import { fuzzSeed } from "../fuzz-game.ts";

// 17 and 88 failed "ActionAnnounced not preceded by its lock" while action
// tolls were charged between the two; kept as the regression guard for
// tolls charged after the announcement (owner, hand-play-design.md §9.5
// answer 14, 0.12.38).
fuzzSeed(17);
