import { describe, expect, it } from "vitest";
import { minionName } from "../../src/ui/narrate";
import type { GameState } from "../../src/engine/state";

/**
 * The log is narrated against the CURRENT state, so "Bot 2 brings X into
 * play" for a vampire that has since burned read "Bot 2-c9" — its id. The
 * ash heap is public (p. 16) and keeps the card's id, so it can name it.
 */
function table(ash: Array<{ id: string; name: string }>): GameState {
  return {
    seats: [{ id: "Bot 2", minions: [], uncontrolled: [], crypt: [], ashHeap: ash }],
    eventLog: [],
  } as unknown as GameState;
}

describe("minionName for a vampire that has left play", () => {
  it("names a burned vampire from its owner's ash heap", () => {
    expect(minionName(table([{ id: "Bot 2-c9", name: "Nikolaus Vermeulen" }]), "Bot 2-c9")).toBe(
      "Nikolaus Vermeulen",
    );
  });

  it("does not take another card's name from the ash heap", () => {
    expect(minionName(table([{ id: "Bot 2-c8", name: "Nikolaus Vermeulen" }]), "Bot 2-c9")).toBe("Bot 2-c9");
  });
});
