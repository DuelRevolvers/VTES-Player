/**
 * What the loop decides about a clicked card's menu and the choice lists:
 * the large preview, where the menu goes, and which scroll positions a new
 * decision forgets. `loop.ts` needs a browser, so these are its pure parts.
 */

import { describe, expect, it } from "vitest";
import { menuHidesPreview, placeMenu } from "../../src/ui/menuplace.ts";
import { staleScrolls } from "../../src/ui/viewstate.ts";
import { repeatsQuestion, sceneBannerMarkup } from "../../src/ui/render.ts";

describe("the large preview over a card's menu", () => {
  const scan = "the card's scan";
  const tile = "a tile in the menu";
  const elsewhere = "another card";
  const menu = {
    contains: (n: string) => n === tile,
    parentElement: { querySelector: () => scan },
  };

  it("is held back for that card only", () => {
    expect(menuHidesPreview<string>(scan, [menu])).toBe(true);
    expect(menuHidesPreview<string>(tile, [menu])).toBe(false);
    expect(menuHidesPreview<string>(elsewhere, [menu])).toBe(false);
    expect(menuHidesPreview<string>(scan, [])).toBe(false);
  });
});

describe("where a table card's menu goes", () => {
  const bounds = { left: 0, right: 1000, top: 0, bottom: 400 };
  const card = (left: number, top: number) => ({ left, right: left + 100, top, bottom: top + 140 });
  const menu = { width: 300, height: 150 };

  it("is to the right first, level with the card", () => {
    expect(placeMenu(menu, card(400, 20), bounds)).toMatchObject({ left: 510, top: 20 });
    // Pulled up when the card is near the bottom.
    expect(placeMenu(menu, card(400, 300), bounds)).toMatchObject({ left: 510, top: 250 });
  });

  it("is to the left when the right has no room", () => {
    expect(placeMenu(menu, card(800, 20), bounds)).toMatchObject({ left: 490, top: 20 });
  });

  it("is below, then above, when neither side has room", () => {
    const narrow = { ...bounds, right: 340 };
    expect(placeMenu(menu, card(120, 20), narrow)).toMatchObject({ left: 20, top: 170 });
    expect(placeMenu(menu, card(120, 240), narrow)).toMatchObject({ left: 20, top: 80 });
  });
});

describe("choice list scroll", () => {
  it("is kept for the same decision and forgotten for a new one", () => {
    expect(staleScrolls(4, 4)).toEqual([]);
    for (const id of ["choice-list", "picker-grid", "hint-panel", "picks"]) {
      expect(staleScrolls(4, 5)).toContain(id);
    }
    expect(staleScrolls(4, 5)).not.toContain("table");
  });
});

describe("words", () => {
  it("drops a turn heading's dashes in Latest event", () => {
    const scene = { line: { text: "— Alice's turn 15 —", weight: "major" }, minor: [], card: null } as never;
    expect(sceneBannerMarkup(scene, 0)).toContain("turn 15</div>");
    expect(sceneBannerMarkup(scene, 0)).not.toContain("—");
  });

  it("knows a label that only repeats the question", () => {
    expect(repeatsQuestion("Choose your strike", "Choose a strike")).toBe(true);
    expect(repeatsQuestion("Your answer", "Choose an answer")).toBe(true);
    expect(repeatsQuestion("Vote against", "How do you vote?")).toBe(false);
    expect(repeatsQuestion("Move pool to a vampire", "Where do your transfers go?")).toBe(false);
  });
});
