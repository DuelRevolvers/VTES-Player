import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Chosen with seeds 2, 155, 247, and 310: see laibon-2.test.ts.
fuzzDecks(LAIBON, 16, ["The Parthenon", "Jungle Hunting Ground", "Awe", "Charming Lobby"]);
