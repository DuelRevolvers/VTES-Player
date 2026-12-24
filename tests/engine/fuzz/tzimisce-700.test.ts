import { fuzzDecks, TZIMISCE } from "../fuzz-decks.ts";

// Seed 25 until Bundle H's wave H2 moved every random game.
fuzzDecks(TZIMISCE, 700, ["Primal Instincts", "Kraken's Kiss", "Reform Body", "Blood of Acid"]);
