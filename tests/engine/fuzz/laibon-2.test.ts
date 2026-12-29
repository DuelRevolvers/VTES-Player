import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Seeds 2, 16, 155, 247, and 310 play every card of the list between them. The
// list leaves out Legendary Vampire, which no seed from 1 to 400 plays: see
// `LAIBON`. No set of seeds up to 40 plays the whole list, because none of
// those plays New in Town. Of the seeds up to 310 that finish, only 310 does.
//
// Of seeds 1 to 40, only seed 4 fails, not because of the bundle's cards:
// Nangila Were goes to torpor and then burns, and her controller keeps the
// eighth card that she let them hold (docs/laibon-design.md §2, K1).
fuzzDecks(LAIBON, 2, ["Reliquary: Akunanse Remains", "Riposte", "Overseer", "Charming Lobby"]);
