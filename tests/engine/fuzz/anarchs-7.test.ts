import { ANARCHS, fuzzDecks, MERGE } from "../fuzz-decks.ts";

// Seed 37 until December 24, 2026, when actions became directed by their target
// and moved the game.
fuzzDecks(ANARCHS, 7, [MERGE, "Gengis (G3)", "Lord Ashton (G3)", "Free States Rant", "The Kiss of Ra", "Go Anarch"]);
