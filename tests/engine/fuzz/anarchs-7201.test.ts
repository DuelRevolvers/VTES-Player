import { ANARCHS, fuzzDecks, MERGE } from "../fuzz-decks.ts";

// Seed 98 until replacements waited for the as-played window. Seed 6607 plays
// the card of its list that this one doesn't, Border Skirmish.
fuzzDecks(ANARCHS, 7201, [
  MERGE, "Jeremy MacNeil (G3 ADV)", "Uncontrollable Rage", "Ecstatic Agony", "Frenzy", "Smash and Grab",
]);
