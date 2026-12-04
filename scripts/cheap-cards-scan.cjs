// Report only: which missing legacy-precon cards are made entirely of sentences
// the engine already plays (docs/data-cards-plan.md). Admits nothing.
// Usage: node scripts/cheap-cards-scan.cjs OUT.json
// Which missing precon cards are made of sentences the engine already plays?
// Run from the repo root: node <this> > out.json
const fs = require("fs");
const raw = JSON.parse(fs.readFileSync("data/vtes-raw.json", "utf8"));
const cards = Array.isArray(raw) ? raw : raw.cards ?? Object.values(raw);
const reg = JSON.parse(fs.readFileSync("src/cards/registry.json", "utf8")).entries;
const v5 = new Set(JSON.parse(fs.readFileSync("config/v5-sets.json", "utf8")));
const groupsCfg = JSON.parse(fs.readFileSync("config/crypt-groups.json", "utf8"));
const open = new Map(groupsCfg.open.map((o) => [o.clan, new Set(o.groups.map(Number))]));
const POOL_DISC = new Set("ani aus cel chi dem dom for obf obl obt pot pre pro qui ser tha vic".split(" "));
const isCrypt = (c) => c.types.includes("Vampire") || c.types.includes("Imbued");
const byId = new Map(cards.map((c) => [c.id, c]));

// --- pool clans: every clan of a crypt card in the registry
const poolClans = new Set();
for (const e of Object.values(reg)) if (e.card.kind === "crypt" && e.card.clans) e.card.clans.forEach((c) => poolClans.add(c));
for (const e of Object.values(reg)) if (e.card.kind === "crypt" && e.card.clan) poolClans.add(e.card.clan);

// --- normalisation
const allClans = new Set();
for (const c of cards) (c.clans || []).forEach((x) => allClans.add(x));
const clanRe = new RegExp("\\b(" + [...allClans, "Assamite", "Follower of Set", "Followers of Set", "Giovanni", "Setite"].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")s?\\b", "g");
const titleRe = /\b(prince|justicar|bishop|archbishop|priscus|cardinal|baron|primogen|inner circle member|inner circle|regent|magaji|kholo)s?\b/gi;
const sectRe = /\b(Camarilla|Sabbat|Anarch|Independent|Laibon)s?\b/g;
function norm(text, name, crypt) {
  let t = (text || "").replace(/\s+/g, " ").trim();
  if (crypt) t = t.replace(/^Advanced,\s*/i, "").replace(/^[^:.]{0,80}:\s*/, "");
  t = t.replace(/\{[^}]*\}/g, "CARD");
  const base = name.replace(/\s*\(G\d+A?\)\s*$/, "").replace(/\s*\(ADV\)\s*$/, "");
  const toks = base.split(/[\s,]+/).filter((w) => w.length >= 3 && !/^(The|of|and|de|du|von|van|der|la|le)$/i.test(w));
  t = t.split(base).join("X");
  for (const w of toks) t = t.replace(new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g"), "X");
  t = t.replace(/X(\s+X)+/g, "X").replace(/X's/g, "X");
  t = t.replace(clanRe, "CLAN").replace(sectRe, "SECT").replace(titleRe, "TITLE");
  t = t.replace(/\[([a-z]{3})\]/g, "[d]").replace(/\[([A-Z]{3})\]/g, "[D]");
  t = t.replace(/[+-]?\d+/g, (m) => (m[0] === "+" ? "+N" : m[0] === "-" ? "-N" : "N"));
  t = t.replace(/\b(one|two|three|four|five)\b/gi, "N");
  t = t.toLowerCase();
  // clauses: sentences, and discipline-level markers
  return t
    .split(/(?<=\.)\s+|\s+(?=\[d\]|\[D\])/i)
    .map((s) => s.replace(/[.\s]+$/, "").trim())
    .filter((s) => s.length > 0);
}

// --- the corpus: every card the engine plays today
const corpus = new Map(); // clause -> example names
for (const [id, e] of Object.entries(reg)) {
  const c = byId.get(Number(id));
  if (!c) continue;
  const built = e.card.kind === "crypt" || e.supported;
  if (!built) continue;
  for (const cl of norm(c.card_text, c.name, isCrypt(c))) {
    const arr = corpus.get(cl) ?? [];
    if (arr.length < 3) arr.push(c.name);
    corpus.set(cl, arr);
  }
}

// --- the unfinished legacy decks (card-status-by-set.cjs's rules)
const NOT_DECKS = new Set(["2018 Humble Bundle", "Anthology", "Heirs to the Blood Reprint", "Keepers of Tradition Reprint", "Print on Demand", "Tenth Anniversary", "The Unaligned"]);
const RERELEASED_BY = { "Camarilla Edition": "First Blood", "Final Nights": "Lords of the Night" };
const decks = new Map();
for (const c of cards) for (const [set, ps] of Object.entries(c.sets ?? {})) {
  if (v5.has(set) || NOT_DECKS.has(set)) continue;
  for (const p of ps) {
    if (typeof p.precon !== "string" || !p.precon || typeof p.copies !== "number") continue;
    const key = `${set} :: ${p.precon}`;
    let d = decks.get(key);
    if (!d) decks.set(key, (d = { key, set, name: p.precon, copies: 0, built: 0, missing: [] }));
    d.copies += p.copies;
    const e = reg[c.id];
    if (e && (e.card.kind === "crypt" || e.supported)) d.built += p.copies;
    else d.missing.push({ id: c.id, copies: p.copies });
  }
}
for (const [k, d] of [...decks]) {
  const newer = RERELEASED_BY[d.set];
  if (newer && decks.has(`${newer} :: ${d.name}`)) decks.delete(k);
}
const unfinished = [...decks.values()].filter((d) => d.missing.length > 0);

// --- classify each missing card
const cls = new Map();
function classify(id) {
  if (cls.has(id)) return cls.get(id);
  const c = byId.get(id);
  const crypt = isCrypt(c);
  const clauses = norm(c.card_text, c.name, crypt);
  const r = { id, name: c.name, types: c.types.join("/"), crypt, clauses: clauses.length, matched: [], unmatched: [], notes: [] };
  if (c.types.includes("Imbued")) r.notes.push("imbued");
  if (c.types.includes("Conviction") || c.types.includes("Power")) r.notes.push("imbued-only");
  for (const cl of clauses) {
    const hit = corpus.get(cl);
    if (hit) r.matched.push({ cl, like: hit[0] });
    else r.unmatched.push(cl);
  }
  if (crypt) {
    const clan = (c.clans || [])[0];
    const g = Number(c.group);
    r.clan = clan;
    r.group = c.group;
    r.open = open.get(clan)?.has(g) ?? false;
    // Prints no ability: card-status-by-set.cjs's rule ("Sabbat." alone).
    const t = (c.card_text || "").trim().replace(/^Advanced,\s*/i, "");
    r.free = /^[^.:]*\.\s*$/.test(t);
  } else {
    const disc = (c.disciplines || []).map((d) => d.toLowerCase());
    r.legacyDisc = disc.filter((d) => !POOL_DISC.has(d));
    const clan = c.clans || [];
    r.clanIcon = clan;
    r.inertClan = clan.filter((x) => !poolClans.has(x));
  }
  r.cheap = !r.free && clauses.length > 0 && r.unmatched.length === 0;
  r.near = clauses.length > 1 && r.unmatched.length === 1;
  cls.set(id, r);
  return r;
}
const out = { decks: [], cards: {} };
for (const d of unfinished) {
  const ms = d.missing.map((m) => ({ ...m, ...classify(m.id) }));
  out.decks.push({ key: d.key, pct: Math.round((100 * d.built) / d.copies), copies: d.copies, missing: ms.map((m) => m.id) });
}
for (const [id, r] of cls) out.cards[id] = r;
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
const all = [...cls.values()];
console.log("decks", unfinished.length, "distinct missing", all.length);
console.log("library", all.filter((r) => !r.crypt).length, "cheap", all.filter((r) => !r.crypt && r.cheap).length, "near", all.filter((r) => !r.crypt && r.near).length);
console.log("crypt", all.filter((r) => r.crypt).length, "free", all.filter((r) => r.crypt && r.free).length, "cheap", all.filter((r) => r.crypt && r.cheap).length, "near", all.filter((r) => r.crypt && r.near).length);
console.log("corpus clauses", corpus.size);
