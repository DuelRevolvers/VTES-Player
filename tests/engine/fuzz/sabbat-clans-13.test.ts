import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

// Seeds 13, 15, 20, 40, and 47 play every card of the list between them,
// except three that no seed up to 40 plays: Matteus, Venere (who needs torpor),
// and Out of Control (it burns a Brujah antitribu, and these decks have none).
// Seeds 1 to 40 all finish. Seed 28 is here because it used to fail: see
// sabbat-clans-28.test.ts.
fuzzDecks(SABBAT_CLANS, 13, [
  "Nosferatu Kingdom", "The Path of the Feral Heart", "Michael diCarlo (G4)", "City Gangrel Connections",
  "Demonstration", "Cailean (G2)", "Marijava Thuggee", "Inquisition",
]);
