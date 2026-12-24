import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 53 until Bundle H's wave H2 moved every random game, and seed 942 until
// wave H5 did.
fuzzDecks(LASOMBRA, 7, [
  "Alvaro, The Scion of Angelica (G2)", "Shadow Twin", "Nocturn", "Absorb the Mind",
  "Tinglestripe", "Zaire River Ferry", "Covincraft", "Goblinism",
]);
