import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Chosen with seeds 2, 16, 155, and 247: see laibon-2.test.ts.
fuzzDecks(LAIBON, 310, ["New in Town", "Secret Passage", "Palace Hunting Ground", "Charming Lobby"]);
