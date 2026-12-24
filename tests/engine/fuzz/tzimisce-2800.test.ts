import { fuzzDecks, TZIMISCE } from "../fuzz-decks.ts";

// Seed 25 until Bundle H's wave H2 moved every random game, and seed 700 until
// replacements waited for the as-played window.
fuzzDecks(TZIMISCE, 2800, ["Primal Instincts", "Kraken's Kiss", "Reform Body", "Blood of Acid"]);
