import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

// Failed until a hand size followed who is ready: a blood hunt burned
// Christanius Lionel, and his controller kept the eighth card that he had let
// them hold (docs/engine-bugs-stage-1-design.md §1).
fuzzDecks(SABBAT_CLANS, 28, ["Enkidu, The Noah (G4)", "Demonstration", "Patronage", "Courier", "Poker"]);
