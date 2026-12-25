import { fuzzDecks, SABBAT_CLANS } from "../fuzz-decks.ts";

// Seeds 13, 15, 20, and 40 of 1 to 40 play every card of the list between them,
// except three that no seed up to 40 plays: Matteus, Venere (who needs torpor),
// and Out of Control (it burns a Brujah antitribu, and these decks have none).
// Seed 28 fails: a blood hunt burns Christanius
// while he's ready, and his controller keeps an eighth card, because
// `MinionBurned` isn't one of the engine's `HAND_SIZE_EVENTS`. Carmelita
// Neillson has the same bug, which is older than the bundle.
fuzzDecks(SABBAT_CLANS, 13, [
  "Nosferatu Kingdom", "The Path of the Feral Heart", "Michael diCarlo (G4)", "City Gangrel Connections",
  "Demonstration", "Cailean (G2)", "Marijava Thuggee", "Inquisition",
]);
