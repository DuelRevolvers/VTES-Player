import { fuzzDecks, LAIBON } from "../fuzz-decks.ts";

// Seeds 2, 16, 32, 36, 247, and 310 play every card of the list between them.
// The list leaves out Legendary Vampire, which no seed from 1 to 400 played:
// see `LAIBON`. No set of seeds up to 40 plays the whole list, because none of
// those plays New in Town, and 310 does.
//
// Seeds 1 to 40 all finish. Seed 4 is here because it used to fail: see
// laibon-4.test.ts.
fuzzDecks(LAIBON, 2, ["Reliquary: Akunanse Remains", "Riposte", "Overseer", "Charming Lobby"]);
