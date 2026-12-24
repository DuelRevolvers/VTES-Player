import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Seed 258 until Bundle H's wave H2 moved every random game.
fuzzDecks(LASOMBRA, 519, [
  "Legacy of Caine", "Song of Pan", "Luca Italicus (G4)", "Lord Leopold Valdemar (G5)",
  "Entombment", "Aurora Van Brande, Paladin (G2)", "Vicissitude Poisoning", "Goblinism",
]);
