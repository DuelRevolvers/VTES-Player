import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Chosen with seeds 2, 16, 32, 247, and 310: see laibon-2.test.ts.
fuzzDecks(LAIBON, 36, ["Marijava Ghoul", "Rumors of Gehenna", "Osebo Kholo"]);
