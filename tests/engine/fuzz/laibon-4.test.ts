import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Failed until a hand size followed who is ready: Nangila Were went to torpor,
// and her controller kept the eighth card that she had let them hold
// (docs/engine-bugs-stage-1-design.md §1).
fuzzDecks(LAIBON, 4, ["Nangila Were (G4)", "Ancestor's Insight", "Jungle Hunting Ground", "Political Flux"]);
