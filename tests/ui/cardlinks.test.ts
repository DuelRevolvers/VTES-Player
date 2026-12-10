/**
 * Card links in chat (docs/meialua-ideas-design.md §6.4): the `/` query,
 * the suggestions, the text a pick leaves, and chat lines linking names.
 */
import { afterEach, describe, expect, it } from "vitest";
import { addChat, addChatSystem, clearChat } from "../../src/ui/chat.ts";
import {
  applySuggestion,
  fold,
  nameIndex,
  slashQuery,
  SUGGEST_LIMIT,
  suggestCards,
} from "../../src/ui/cardlinks.ts";
import { chatLinesMarkup } from "../../src/ui/render.ts";

describe("slashQuery", () => {
  it("reads the name being typed after a slash at the caret", () => {
    expect(slashQuery("/gov", 4)).toEqual({ start: 0, query: "gov" });
    expect(slashQuery("play /bum's r", 13)).toEqual({ start: 5, query: "bum's r" });
  });

  it("stops at the caret, not the end of the box", () => {
    expect(slashQuery("/govern then more", 7)).toEqual({ start: 0, query: "govern" });
  });

  it("ignores a slash inside a word, a URL, or before a space", () => {
    expect(slashQuery("and/or", 6)).toBeNull();
    expect(slashQuery("see https://x.org/abc", 21)).toBeNull();
    expect(slashQuery("/ hello", 7)).toBeNull();
    expect(slashQuery("no slash here", 13)).toBeNull();
  });

  it("gives up on a query longer than any card name", () => {
    expect(slashQuery(`/${"a".repeat(49)}`, 50)).toBeNull();
  });
});

describe("suggestCards", () => {
  const index = nameIndex([
    "Govern the Unaligned",
    "Deflection",
    "Bum's Rush",
    "Rush Job",
    "Étienne Fauberge",
    "Ignore the Rush",
    "Deflection", // a duplicate name is listed once
  ]);

  it("lists each name once", () => {
    expect(index.names.filter((n) => n === "Deflection")).toHaveLength(1);
  });

  it("ranks a name that starts with the query, then a word, then a substring", () => {
    expect(suggestCards(index, "rush")).toEqual(["Rush Job", "Bum's Rush", "Ignore the Rush"]);
    expect(suggestCards(index, "ush")).toEqual(["Rush Job", "Bum's Rush", "Ignore the Rush"]);
  });

  it("ignores case and accents", () => {
    expect(fold("Étienne")).toBe("etienne");
    expect(suggestCards(index, "ETIEN")).toEqual(["Étienne Fauberge"]);
  });

  it("waits for two letters, and finds nothing for a miss", () => {
    expect(suggestCards(index, "d")).toEqual([]);
    expect(suggestCards(index, "  ")).toEqual([]);
    expect(suggestCards(index, "zzz")).toEqual([]);
  });

  it("caps the list", () => {
    const many = nameIndex(Array.from({ length: 30 }, (_, i) => `Card ${i}`));
    expect(suggestCards(many, "card")).toHaveLength(SUGGEST_LIMIT);
  });
});

describe("applySuggestion", () => {
  it("replaces the /query with the name and a space", () => {
    expect(applySuggestion("play /gov", 5, 9, "Govern the Unaligned")).toEqual({
      value: "play Govern the Unaligned ",
      caret: 26,
    });
  });

  it("keeps the text after the caret, without doubling a space", () => {
    expect(applySuggestion("/def now", 0, 4, "Deflection")).toEqual({ value: "Deflection now", caret: 10 });
  });
});

describe("chat lines link card names", () => {
  afterEach(() => clearChat());

  it("links a pool card's name with its scan and name, like the log", () => {
    addChat({ from: "Ana", text: "watch for Deflection", at: 1 });
    const html = chatLinesMarkup();
    expect(html).toMatch(/<span class="cardref" data-zoom="[^"]+" data-name="Deflection">Deflection<\/span>/);
  });

  it("links nothing in a line that names no card", () => {
    addChat({ from: "Ana", text: "good game everyone", at: 1 });
    expect(chatLinesMarkup()).not.toContain("cardref");
  });

  it("still escapes the line: a card name can't forge a tag", () => {
    addChat({ from: "<i>Ana</i>", text: "<b>Deflection</b>", at: 1 });
    const html = chatLinesMarkup();
    expect(html).not.toContain("<b>Deflection");
    expect(html).not.toContain("<i>Ana");
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain('data-name="Deflection"');
  });

  it("leaves system lines as plain text", () => {
    addChatSystem("Deflection joined");
    expect(chatLinesMarkup()).not.toContain("cardref");
  });
});
