import { fuzzDecks, RED_LIST } from "../fuzz-decks.ts";

// Chosen with seeds 1, 4, and 7: see red-list-1.test.ts.
fuzzDecks(RED_LIST, 5, ["Society of Leopold", "Jayne Jonestown (G4)", "Rabbat, The Sewer Goddess (G4)"]);
