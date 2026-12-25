import { fuzzDecks, LASOMBRA } from "../fuzz-decks.ts";

// Beside seeds 6056 and 4009, for the cards of the earlier lists that they don't play.
fuzzDecks(LASOMBRA, 1014, [
  "Legacy of Caine", "Song of Pan", "Luca Italicus (G4)", "Lord Leopold Valdemar (G5)",
  "Entombment", "Goblinism", "Autonomic Mastery",
]);
