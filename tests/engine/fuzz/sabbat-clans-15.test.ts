import { fuzzDecks, MERGE, SABBAT_CLANS } from "../fuzz-decks.ts";

// Phillipe must diablerize twice in this game.
fuzzDecks(SABBAT_CLANS, 15, [
  MERGE, "Hartmut Stover (G3)", "Ventrue Investment", "Dominique (G2)", "Steam Tunnels", "Thoughts Betrayed",
  "Black Spiral Buddy", "Confusion of the Eye",
]);
