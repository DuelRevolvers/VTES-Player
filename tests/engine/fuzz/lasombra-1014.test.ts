import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Beside seed 928, for the two cards of seed 519's list that it doesn't play,
// and beside seed 4009 for Autonomic Mastery.
fuzzDecks(LASOMBRA, 1014, [
  "Legacy of Caine", "Song of Pan", "Luca Italicus (G4)", "Lord Leopold Valdemar (G5)",
  "Entombment", "Goblinism", "Autonomic Mastery",
]);
