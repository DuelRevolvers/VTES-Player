import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 258 until Bundle H's wave H2 moved every random game, and seed 519 until
// wave H5 did. Seed 928 until December 24, 2026, when actions became directed by
// their target, and seed 913 until replacements waited for the as-played window.
// Seed 1014 plays the cards of the earlier lists that this one doesn't, Song of
// Pan included.
fuzzDecks(LASOMBRA, 6056, [
  "Legacy of Caine", "Lord Leopold Valdemar (G5)",
  "Aurora Van Brande, Paladin (G2)", "Vicissitude Poisoning", "Entombment",
]);
