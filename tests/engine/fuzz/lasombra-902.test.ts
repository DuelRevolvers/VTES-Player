import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 139 until Bundle H's wave H2 moved every random game.
fuzzDecks(LASOMBRA, 902, [
  "Political Seizure", "Jake Washington", "Autonomic Mastery", "Zaire River Ferry",
  "Blind Spot", "Covincraft", "Political Struggle", "Darkness Within",
]);
