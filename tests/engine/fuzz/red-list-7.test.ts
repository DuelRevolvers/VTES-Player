import { fuzzDecks, RED_LIST } from "../fuzz-decks.ts";

// Chosen with seeds 1, 4, and 5: see red-list-1.test.ts.
fuzzDecks(RED_LIST, 7, [
  "Sabbat Threat", "Count Germaine (G4)", "Lucinde, Alastor (G3)", "Anastasz di Zagreb (G3)", "Jaroslav Pascek (G3)",
]);
