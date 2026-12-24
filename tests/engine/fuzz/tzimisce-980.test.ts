import { fuzzDecks, TZIMISCE } from "../fuzz-decks.ts";

// Seed 252 until Bundle H's wave H2 moved every random game.
fuzzDecks(TZIMISCE, 980, ["Primal Instincts", "Kraken's Kiss", "Reform Body", "Blood of Acid"]);
