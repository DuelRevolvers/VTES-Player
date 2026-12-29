import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Chosen with seeds 2, 16, 247, and 310: see laibon-2.test.ts.
fuzzDecks(LAIBON, 155, ["Marijava Ghoul", "King's Favor", "Rumors of Gehenna", "Osebo Kholo"]);
