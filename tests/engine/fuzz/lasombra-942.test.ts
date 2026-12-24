import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 53 until Bundle H's wave H2 moved every random game.
fuzzDecks(LASOMBRA, 942, [
  "Alvaro, The Scion of Angelica (G2)", "Shadow Twin", "Nocturn", "Absorb the Mind",
  "Tinglestripe", "Zaire River Ferry", "Covincraft", "Goblinism",
]);
