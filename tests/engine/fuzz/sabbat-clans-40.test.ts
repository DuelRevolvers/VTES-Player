import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

fuzzDecks(SABBAT_CLANS, 40, [
  "Bay and Howl", "Deploy the Hand", "Talons of the Dead", "Shakar", "Quicken Sight", "Poker", "Shadow Feint",
]);
