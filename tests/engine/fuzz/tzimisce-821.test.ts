import { fuzzDecks, TZIMISCE } from "../fuzz-decks.ts";

// Seed 138 until Bundle H's wave H2 moved every random game.
fuzzDecks(TZIMISCE, 821, ["Primal Instincts", "Kraken's Kiss", "Reform Body", "Blood of Acid"]);
