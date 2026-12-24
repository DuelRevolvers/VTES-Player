import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 139 until Bundle H's wave H2 moved every random game, seed 902 until wave
// H5 did, and seed 366 until replacements waited for the as-played window. Seed
// 1014 plays the card of its list that this one doesn't, Autonomic Mastery.
fuzzDecks(LASOMBRA, 4009, [
  "Political Seizure", "Jake Washington", "Zaire River Ferry",
  "Blind Spot", "Covincraft", "Political Struggle", "Darkness Within",
]);
