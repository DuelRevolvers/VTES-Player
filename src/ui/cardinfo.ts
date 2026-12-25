/**
 * Registry lookups for the debug UI: card scans, card text, and the crypt
 * side of deck building.
 *
 * Card images are the official KRCG scans (static.krcg.org) already
 * recorded in the registry by the phase-1 pipeline — the same source and
 * the same permission the card data comes under (CLAUDE.md, "What this
 * is"). Nothing is fetched at build time; the browser loads them directly.
 */

import registry from "../cards/registry.json";
import type { CardRegistry, CryptCardDef } from "../cards/types.ts";
import type { DisciplineLevel, HandCardDef, HandVampireDef, Sect, VampireTitle } from "../engine/index.ts";
import { CITY_TITLES } from "../engine/index.ts";
import { scanUrl } from "./localcards.ts";

const reg = registry as unknown as CardRegistry;

const byName = new Map<string, { image: string; cardText: string; supported: boolean }>();
const cryptById = new Map<number, CryptCardDef>();

for (const entry of Object.values(reg.entries)) {
  byName.set(entry.card.name, {
    image: entry.card.image,
    cardText: entry.card.cardText,
    supported: entry.supported,
  });
  if (entry.card.kind === "crypt") cryptById.set(entry.card.id, entry.card);
}

/**
 * THE CARDS PLAYED BY HAND at the table on screen (docs/hand-play-design.md
 * §9, step 3). A hand card has no registry entry, so every lookup in this
 * file missed it: its scan, its zoom text and its name in the log. Its
 * printed face rides in the game state instead (`GameState.handPlay`, public
 * to every seat), and `render` hands it here on every paint.
 *
 * The registry still wins for a name it has, so a hand def can never
 * repaint a built card. Names are kept across games: a def is a card's
 * printed face, the same in every game that deals it.
 */
const handByName = new Map<string, HandFace>();

interface HandFace {
  image: string | null;
  cardText: string;
  /** An advanced vampire's merge: whether this game's def has one, or why it
   *  doesn't. A game saved before December 24, 2026 has neither. */
  merges: boolean;
  mergeRefused: string | null;
}

export function rememberHandCards(
  handPlay: { cards: Record<string, HandCardDef>; vampires?: Record<string, HandVampireDef> } | undefined,
): void {
  if (!handPlay) return;
  // A hand vampire's face too (step 5): its scan and text, by its name.
  const faces: Array<Pick<HandVampireDef, "name" | "image" | "text" | "merged" | "mergeRefused">> = [
    ...Object.values(handPlay.cards),
    ...Object.values(handPlay.vampires ?? {}),
  ];
  for (const def of faces) {
    if (byName.has(def.name)) continue;
    // A def saved before step 3 carries no scan; a text tile stands in.
    const next: HandFace = {
      image: def.image ?? null,
      cardText: def.text,
      merges: def.merged !== undefined,
      mergeRefused: def.mergeRefused ?? null,
    };
    const had = handByName.get(def.name);
    if (
      had &&
      had.image === next.image &&
      had.cardText === next.cardText &&
      had.merges === next.merges &&
      had.mergeRefused === next.mergeRefused
    ) {
      continue;
    }
    // A NEW name must reach the log's link pattern, which is built once.
    if (!had) namePattern = null;
    handByName.set(def.name, next);
  }
}

/** KRCG scan URL for a card, by exact registry name, or a hand card's. */
export function imageFor(name: string): string | null {
  const url = byName.get(name)?.image ?? handByName.get(name)?.image ?? null;
  // Through the card-database switch, so a local folder serves the table.
  return url ? scanUrl(url) : null;
}

/** Is this card in the pool, so that it does all that it prints? A card
 *  played by hand isn't. */
export function isBuiltCard(name: string): boolean {
  return byName.get(name)?.supported === true;
}

/** Can this advanced vampire merge with its base card? The table's side of
 *  the engine's question (`CardHandler.merged`): it's built, or it's played
 *  by hand and its def has a merge. docs/hand-play-merge-design.md §5 */
export function canMerge(advanced: string): boolean {
  return isBuiltCard(advanced) || handByName.get(advanced)?.merges === true;
}

/** Why this hand-played advanced vampire can't merge, or null. */
export function mergeRefusal(advanced: string): string | null {
  return handByName.get(advanced)?.mergeRefused ?? null;
}

export function cardText(name: string): string | null {
  return byName.get(name)?.cardText ?? handByName.get(name)?.cardText ?? null;
}

/**
 * Every card name in the registry, LONGEST FIRST, as one regex.
 *
 * Longest first is the whole trick: "Vessel" is a substring of nothing,
 * but "Praxis Seizure: Berlin" contains "Berlin" and "Target Head"
 * contains "Target", so a shorter name matching first would cut a longer
 * one in half. Alternation is ordered in JavaScript, so sorting by length
 * makes the regex prefer the longest match at each position.
 *
 * Built once, lazily — it is ~800 alternatives and the log rebuilds on
 * every repaint.
 */
let namePattern: RegExp | null = null;
export function cardNamePattern(): RegExp {
  if (!namePattern) {
    const names = [...byName.keys(), ...handByName.keys()]
      .filter((n) => n.length >= 4)
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    namePattern = new RegExp(`(${names.join("|")})`, "g");
  }
  return namePattern;
}

export function isSupported(name: string): boolean {
  return byName.get(name)?.supported ?? false;
}

// ---------------------------------------------------------------------------
// Crypt import (the parse phase 7 needs, minus the abilities)
// ---------------------------------------------------------------------------

const SECTS: Record<string, Sect> = {
  Camarilla: "camarilla",
  Sabbat: "sabbat",
  Anarch: "anarch",
  Independent: "independent",
  Laibon: "laibon",
};

/** "1 vote (titled):", "The Baron has 2 votes (titled).": a printed vote
 *  count, which p. 40 treats as a title. Anchored to the ability's start. */
const PRINTED_VOTES = /^(?:[^.:]*? has )?([12]) votes? \(titled\)[.:]?\s*/;

const TITLES: Record<string, VampireTitle> = {
  magaji: "magaji",
  kholo: "kholo",
  primogen: "primogen",
  prince: "prince",
  baron: "baron",
  justicar: "justicar",
  bishop: "bishop",
  archbishop: "archbishop",
  priscus: "priscus",
  cardinal: "cardinal",
  regent: "regent",
};

export interface CryptImport {
  id: number;
  name: string;
  capacity: number;
  clan: string;
  /** Lowercased to the engine's 3-letter codes — the registry stores crypt
   *  disciplines capitalised ("Dom"), the card specs use "dom". */
  disciplines: Record<string, DisciplineLevel>;
  sect: Sect | null;
  title: VampireTitle | null;
  /** The city a prince/baron/archbishop holds their title in — "Camarilla
   *  Prince of MELBOURNE". Undefined for every other title, and it is the
   *  key a title contest turns on. docs/contested-design.md §6 */
  titleCity?: string;
  /** The Path of Enlightenment, for the six library cards that filter on
   *  one. A PRINTED trait read straight off the card, exactly like clan and
   *  sect — undefined for every vampire outside the Sabbat V5 crypt, which
   *  is most of the pool (docs/path-cards-design.md §1). */
  path?: string;
  image: string;
  cardText: string;
  /** True when the card has rules text beyond its sect/title line. Those
   *  abilities are NOT implemented (crypt is 0/217, phase 7), so the UI
   *  marks the vampire rather than letting a playtest silently assume it
   *  works. */
  hasUnimplementedAbility: boolean;
}

/**
 * Read a real V5 crypt card into the fields `MinionState` needs. Sect and
 * title come from the card text prefix — "Camarilla Prince of Melbourne:",
 * "Sabbat bishop:", "Anarch Baron of Columbus." — which every card in the
 * V5 crypt carries.
 */
export function importCryptCard(id: number): CryptImport {
  const card = cryptById.get(id);
  if (!card) throw new Error(`no crypt card with id ${id} in the V5 pool`);

  const disciplines: Record<string, DisciplineLevel> = {};
  for (const [key, level] of Object.entries(card.disciplines)) {
    disciplines[key.toLowerCase()] = level;
  }
  const { sect, title, titleCity, ability } = readCryptClause(card.cardText);
  const hasUnimplementedAbility = ability !== null && !isSupported(card.name);

  const out: CryptImport = {
    id: card.id,
    name: card.name,
    capacity: card.capacity,
    clan: card.clan,
    disciplines,
    sect,
    title,
    image: card.image,
    cardText: card.cardText,
    hasUnimplementedAbility,
  };
  if (card.path !== undefined) out.path = card.path;
  if (titleCity !== undefined) out.titleCity = titleCity;
  return out;
}

/**
 * A crypt card's sect, title and city, and the ability text after them:
 * THE one reading of the clause, for a built vampire (`importCryptCard`)
 * and a hand-played one (`handVampireDef`), so the two can't drift
 * (docs/hand-play-design.md §9.5 step 5). Pure: it reads the printed text.
 * `ability` is null when the card prints nothing past the clause.
 */
export function readCryptClause(cardText: string): {
  sect: Sect | null;
  title: VampireTitle | null;
  titleCity?: string;
  ability: string | null;
} {
  // AN ADVANCED VAMPIRE'S TEXT OPENS "Advanced, Sabbat bishop", and the
  // sect clause is anchored to the start — so the prefix hid the sect AND
  // the title on every advanced card in the pool. It cost nothing while
  // the pool was V5-only (no advanced vampires there); admitting the
  // legacy groups brought in 22, four of them titled, and a lost title is
  // lost VOTES. "Advanced" is a card-type marker, not part of the clause
  // (p. 6, "An advanced card is a type of vampire card for your crypt"),
  // so it is stripped before the clause is read rather than being taught
  // to the regex. docs/pool-widening-design.md §5
  const text = cardText.trim().replace(/^Advanced,\s*/i, "");
  // A city's initials keep their full stops: "Prince of Washington, D.C.:"
  // names the city that Praxis Seizure: Washington, D.C. does, and a title
  // contest compares the two names.
  const prefix = /^(Camarilla|Sabbat|Anarch|Independent|Laibon)\b((?:, (?:[A-Z]\.){2,}|[^.:])*)/.exec(text);
  const sect = prefix ? (SECTS[prefix[1]!] ?? null) : null;

  let title: VampireTitle | null = null;
  let titleCity: string | undefined;
  if (prefix?.[2]) {
    // "Prince of Melbourne" / "bishop" / "Assamite Justicar" → the title word.
    const clause = prefix[2].replace(/\s+of\s+.*$/i, "").trim();
    // INNER CIRCLE IS THE ONE TITLE THAT IS TWO WORDS, so the word-by-word
    // scan below can never see it — and it is the biggest title there is
    // (4 votes, `TITLE_VOTES`). No V5 crypt card prints it, so this has
    // never mattered; a card in the pool already asks for one ("Requires a
    // prince, justicar or Inner Circle member"), so the first legacy
    // Inner Circle vampire admitted would otherwise arrive titleless and
    // silently lose four votes. docs/pool-widening-design.md §2.5
    if (/\binner\s+circle\b/i.test(clause)) {
      title = "innerCircle";
    } else {
      for (const w of clause.split(/\s+/)) {
        const found = TITLES[w.toLowerCase()];
        if (found) {
          title = found;
          break;
        }
      }
    }
    // "…of Melbourne" — the CITY, which is the whole key of a title
    // contest (p. 18, p. 39–40): prince, baron and archbishop of the same
    // city contest each other. A printed trait read straight off the card
    // like clan, sect and path, and dropped here until 2026-09-06 — the
    // same shape of gap as `path` (docs/contested-design.md §6).
    const city = /\bof\s+(.+)$/i.exec(prefix[2].trim());
    if (city && title !== null && CITY_TITLES.includes(title)) {
      // One card prints the same initials without their stops: Emerson Bridges
      // is "Prince of Washington, DC", the city that the others write as
      // "Washington, D.C." (the owner, December 24, 2026).
      titleCity = city[1]!
        .trim()
        .replace(/, ([A-Z]{2,})$/, (_, initials: string) => `, ${[...initials].join(".")}.`);
    }
  }

  // Anything after the sect/title clause is a real ability.
  // Ability text beyond the sect/title line — AND no implementation for
  // it. Until the crypt waves this was simply "has ability text", because
  // no crypt card had an implementation; a supported vampire now carries
  // its ability for real and must not be reported as inert
  // (docs/crypt-wave-2.md §5).
  const hasText = !/^[^.:]*\.\s*$/.test(text);
  // The ability starts after the clause's own ":" or "."; a card with no
  // sect clause is all ability.
  let ability = !hasText ? null : prefix ? text.slice(prefix[0].length + 1).trim() : text;
  // "Independent. 2 votes (titled):" and "Xaviar has 2 votes (titled).":
  // a title of its own, not tied to a sect (p. 40). Read off the front of
  // the ability, so the rest is the ability alone (docs/hand-play-design.md
  // §9.7 group 1).
  const votes = ability === null || title !== null ? null : PRINTED_VOTES.exec(ability);
  if (votes) {
    title = votes[1] === "1" ? "votes1" : "votes2";
    ability = ability!.slice(votes[0].length).trim();
  }
  return {
    sect,
    title,
    ...(titleCity !== undefined ? { titleCity } : {}),
    ability: ability === "" ? null : ability,
  };
}
