import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 258 until Bundle H's wave H2 moved every random game, and seed 519 until
// wave H5 did. Seed 1014 plays the two cards of its list that this one doesn't.
fuzzDecks(LASOMBRA, 928, [
  "Legacy of Caine", "Song of Pan", "Lord Leopold Valdemar (G5)",
  "Aurora Van Brande, Paladin (G2)", "Vicissitude Poisoning", "Entombment",
]);
