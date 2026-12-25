import { ANARCHS, fuzzDecks, MERGE } from "../fuzz-decks.ts";

// Seed 80 until replacements waited for the as-played window. Seed 7201 plays
// the card of its list that this one doesn't, Uncontrollable Rage.
fuzzDecks(ANARCHS, 6607, [
  MERGE, "Jeremy MacNeil (G3 ADV)", "Improvised Tactics", "Ira Rivers (G3)",
  "Border Skirmish", "Frenzy", "Smash and Grab",
]);
