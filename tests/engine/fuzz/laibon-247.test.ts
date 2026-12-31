import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Chosen with seeds 2, 16, 32, 36, and 310: see laibon-2.test.ts.
fuzzDecks(LAIBON, 247, ["Unseen Hibernation", "Political Flux", "Akunanse Kholo"]);
