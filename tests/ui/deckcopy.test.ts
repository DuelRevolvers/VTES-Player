/**
 * Copy a deck after the game (docs/meialua-ideas-design.md §9.3).
 *
 * The copy is rebuilt from the deck that was DEALT, so the one thing that
 * matters is that it reads back into the same deck. Every supported
 * precon is the fixture: they are real decks of every clan in the pool.
 *
 * Needs a `localStorage` for `copyDeck`, so it carries the same small shim
 * as decklibrary.test.ts.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { importDeck, preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import type { DeckList } from "../../src/ui/decks.ts";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

const store = new MemoryStorage();
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = store;

const { copyDeck, copyName, dealtDecks, deckListText } = await import("../../src/ui/deckcopy.ts");
const { loadDecks, MAX_DECK_NAME, saveDeck } = await import("../../src/ui/decklibrary.ts");

beforeEach(() => store.clear());

const sorted = (d: DeckList) => ({
  crypt: d.crypt.map((v) => v.id).sort((a, b) => a - b),
  library: [...d.library].sort(),
});

const precons = supportedPrecons();

describe("deckListText reads back into the deck that was dealt", () => {
  it("has precons to test with", () => {
    expect(precons.length).toBeGreaterThan(5);
  });

  for (const p of precons) {
    it(`${p.name} — ${p.set}`, () => {
      const dealt = preconDeck(p.set, p.name, "Bea")!;
      expect(dealt).not.toBeNull();
      const { deck, report } = importDeck(deckListText(dealt, "Copy"), "Bea");
      expect(report.unknown).toEqual([]);
      expect(report.illegal).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.deckName).toBe("Copy");
      expect(sorted(deck!)).toEqual(sorted(dealt));
    });
  }

  it("declares a half deck only when the deck is under p. 14's minimums", () => {
    const full = preconDeck(precons[0]!.set, precons[0]!.name, "Bea")!;
    expect(deckListText(full)).not.toContain("Half deck");
    const half: DeckList = { ...full, crypt: full.crypt.slice(0, 6), library: full.library.slice(0, 40) };
    const text = deckListText(half);
    expect(text).toContain("Half deck: yes");
    expect(importDeck(text, "Bea").report.halfDeck).toBe(true);
  });

  it("names a vampire the registry lacks from the setup's own record", () => {
    const full = preconDeck(precons[0]!.set, precons[0]!.name, "Bea")!;
    const odd: DeckList = {
      ...full,
      crypt: [...full.crypt.slice(1), { id: 999999 }],
      handVampires: [{ id: 999999, name: "Nobody In Particular" } as never],
    };
    expect(deckListText(odd)).toContain("1x Nobody In Particular");
  });
});

describe("dealtDecks", () => {
  it("keeps real decks by seat and leaves out a hand-authored snapshot", () => {
    const a = preconDeck(precons[0]!.set, precons[0]!.name, "Ann")!;
    const snapshot = { seat: "Bob", ready: [], uncontrolled: [], crypt: [], library: [], pool: 30 };
    const out = dealtDecks([a, snapshot]);
    expect(Object.keys(out)).toEqual(["Ann"]);
    expect(out.Ann).toBe(a);
  });
});

describe("copyName", () => {
  it("is the lobby label and whose deck it was", () => {
    expect(copyName("Bea", "Brujah — Fifth Edition", [])).toBe("Brujah — Fifth Edition (Bea)");
  });

  it("is whose deck it was when there is no label", () => {
    expect(copyName("Bea", null, [])).toBe("Bea's deck");
  });

  it("numbers a name already in My decks, ignoring case", () => {
    const existing = [
      { name: "bea's deck", source: { kind: "paste", text: "" }, created: "" },
      { name: "Bea's deck 2", source: { kind: "paste", text: "" }, created: "" },
    ] as never;
    expect(copyName("Bea", null, existing)).toBe("Bea's deck 3");
  });

  it("cuts a long label so the whole name fits, keeping the owner", () => {
    const n = copyName("Bea", "x".repeat(80), []);
    expect(n.length).toBeLessThanOrEqual(MAX_DECK_NAME);
    expect(n.endsWith(" (Bea)")).toBe(true);
  });
});

describe("copyDeck", () => {
  it("saves the list to My decks under its copy name", () => {
    const dealt = preconDeck(precons[0]!.set, precons[0]!.name, "Bea")!;
    const r = copyDeck("Bea", { deck: dealt, label: null });
    expect(r).toEqual({ ok: true, name: "Bea's deck" });
    const saved = loadDecks();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.source.kind).toBe("paste");
    const text = (saved[0]!.source as { text: string }).text;
    expect(sorted(importDeck(text, "Bea").deck!)).toEqual(sorted(dealt));
  });

  it("copies the same deck twice as two decks", () => {
    const dealt = preconDeck(precons[0]!.set, precons[0]!.name, "Bea")!;
    copyDeck("Bea", { deck: dealt, label: null });
    expect(copyDeck("Bea", { deck: dealt, label: null })).toEqual({ ok: true, name: "Bea's deck 2" });
  });

  it("says why when My decks is full", () => {
    for (let i = 0; i < 60; i++) saveDeck(`Deck ${i}`, { kind: "paste", text: "" });
    const dealt = preconDeck(precons[0]!.set, precons[0]!.name, "Bea")!;
    const r = copyDeck("Bea", { deck: dealt, label: null });
    expect(r.ok).toBe(false);
    expect(loadDecks()).toHaveLength(60);
  });
});
