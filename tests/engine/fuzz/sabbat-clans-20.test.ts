import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

fuzzDecks(SABBAT_CLANS, 20, [
  "Kindred Manipulation", "Antediluvian Awakening", "Shadow of the Beast", "Patronage", "Zillah's Tears", "Quick Meld",
  "Inquisition",
]);
