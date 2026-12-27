import { fuzzDecks, RED_LIST } from "../fuzz-decks.ts";

// Chosen with seeds 1, 5, and 7: see red-list-1.test.ts.
fuzzDecks(RED_LIST, 4, ["Red List", "Hidden Lurker", "Marcus Vitel (G3 ADV)", "Juggler (G3)"]);
