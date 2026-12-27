import { fuzzDecks, RED_LIST } from "../fuzz-decks.ts";

// Seeds 1, 4, 5, and 7 of 1 to 40 play every card of the list between them,
// except two that no seed up to 40 plays: Heidelberg Castle and Rebirth, each
// one copy in one deck. Seeds 15 and 38 fail, not because of the bundle's cards:
// Christanius Lionel burns while his controller holds an eighth card, the bug
// that `sabbat-clans-13.test.ts` describes.
//
// Seeds 26, 30, and 33 failed until Bundle K's wave K1. Muhsin Samir becomes the
// prince of Barcelona in them, which gives a Tremere +1 capacity, and the
// capacity check in `fuzz-game.ts` didn't know `capacityBonusIfClan`.
fuzzDecks(RED_LIST, 1, [
  "Forced March", "Trumped-Up Charges", "Big Game", "Sleep Unseen", "Alexis Sorokin (G4)", "Lucas Halton (G3)",
]);
