import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

// Seed 40 played Bay and Howl until Daring the Dawn began to stop a block
// attempt under way there, which moved the game (docs/laibon-design.md §8).
fuzzDecks(SABBAT_CLANS, 47, [
  "Bay and Howl", "Talons of the Dead", "Shakar", "Poker", "Shadow Feint",
]);
