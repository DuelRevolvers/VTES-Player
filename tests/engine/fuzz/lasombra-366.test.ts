import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 139 until Bundle H's wave H2 moved every random game, and seed 902 until
// wave H5 did.
fuzzDecks(LASOMBRA, 366, [
  "Political Seizure", "Jake Washington", "Autonomic Mastery", "Zaire River Ferry",
  "Blind Spot", "Covincraft", "Political Struggle", "Darkness Within",
]);
