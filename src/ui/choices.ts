/**
 * A decision's options as labeled groups of tiles (docs/table-bars-design.md
 * §2a). Pure and derived: every option goes into exactly one tile, and no
 * option id is built or changed. All text is plain; the caller escapes it.
 */

import type {
  DecisionPoint,
  GameState,
  LegalOption,
  MinionState,
  SeatId,
  VampireTitle,
} from "../engine/index.ts";
import { capacityOf, effectiveTitle, isFaceDown, isOwnCard, predatorOf, preyOf } from "../engine/index.ts";

/** `card` is the name for the scan, or null when there is none to show. */
export interface ChoiceTile {
  option: LegalOption;
  title: string;
  detail: string | null;
  card: string | null;
}

export interface ChoiceGroup {
  key: string;
  label: string;
  note: string | null;
  tiles: ChoiceTile[];
}

/** The groups for a decision: by player when the choices are cards or players
 *  at the table, otherwise by what each choice does. */
export function groupChoices(
  state: GameState,
  dp: DecisionPoint,
  options: LegalOption[],
  you: SeatId | null,
): ChoiceGroup[] {
  const wording = answerWording(options);
  const ctx: Ctx = { state, you, viewer: you ?? dp.seat, menu: false, wording };
  const targets = new Map<LegalOption, Target>();
  for (const o of options) {
    const t = targetOf(ctx, o);
    if (t) targets.set(o, t);
  }
  const rest = options.filter((o) => o.kind !== "pass" && o.kind !== "endMinionPhase");
  const byPlayer =
    targets.size * 2 > rest.length && new Set([...targets.values()].map((t) => t.id)).size > 1;
  const groups = byPlayer ? playerGroups(ctx, options, targets) : kindGroups(ctx, options);
  tellApart(ctx, groups);
  shorten(state, groups);
  return groups;
}

/** The menu on one clicked card: the card is the header, so tiles don't
 *  repeat its name. */
export function groupCardMenu(
  state: GameState,
  options: LegalOption[],
  you: SeatId | null,
): ChoiceGroup[] {
  const ctx: Ctx = { state, you, viewer: you, menu: true, wording: answerWording(options) };
  const groups = kindGroups(ctx, options);
  tellApart(ctx, groups);
  shorten(state, groups);
  return groups;
}

// ---------------------------------------------------------------------------
// The table, as this viewer may see it
// ---------------------------------------------------------------------------

interface Ctx {
  state: GameState;
  you: SeatId | null;
  /** Whose uncontrolled cards may be named; null leaves it to redaction. */
  viewer: SeatId | null;
  menu: boolean;
  wording: AnswerWording | null;
}

// ---------------------------------------------------------------------------
// Words the question and the tiles share
// ---------------------------------------------------------------------------

export interface AnswerWording {
  /** The question, with everything the titles leave out. */
  q: string;
  /** The tile title, or null where the option keeps its engine label. */
  title: (o: LegalOption) => string | null;
}

/** Answers that sit beside a question without answering it. */
const DECLINE = /^(?:[^:]+: )?(no\b|none\b|take no\b|gain no\b|keep\b|decline\b|done\b)/i;

/** Longer than this, the bar cuts a question off. */
const QUESTION_MAX = 45;

/** One label split into the question it answers and what it picks. */
function splitAnswer(label: string): [q: string, pick: string] | null {
  const hand = /^Discard down to hand size: (.+)$/.exec(label);
  if (hand) return ["Discard which card to reach hand size?", hand[1]!];
  // A choice of Discipline: up to 32 answers that differ by one word.
  // The bar fits about 35 characters, so the question is short too.
  const discipline =
    /^([^:]+): play (.+) cards as though superior$/.exec(label) ??
    /^(.+): the vampire with this card has superior (.+)$/.exec(label) ??
    /^([^:]+): .*\blevel of (.+)$/.exec(label);
  if (discipline) return [`${discipline[1]}: which Discipline?`, discipline[2]!];
  const level = /^Gain a level of (.+)$/.exec(label);
  if (level) return ["Gain a level of which Discipline?", level[1]!];
  const [, card, body = ""] = /^(?:([^:]+): )?(.*)$/.exec(label)!;
  const ask = (words: string): string =>
    card ? `${card}: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
  const from = /^(burn|steal) (\d+) (blood|pool) from (.+)$/i.exec(body);
  if (from) return [ask(`${cap(from[1]!)} ${from[2]} ${from[3]} from whom?`), from[4]!];
  const moved = /^move it to (.+)$/i.exec(body);
  if (moved) return [ask("Move it to whom?"), moved[1]!];
  const pick = /^(choose|discard|destroy) (.+)$/i.exec(body);
  if (pick) return [ask(`${cap(pick[1]!)} which?`), pick[2]!];
  return null;
}

/**
 * What a set of answers shares, for the question and the tiles alike, so they
 * can't disagree. Null where no clearly correct question can be built.
 */
export function answerWording(options: LegalOption[]): AnswerWording | null {
  const picks = new Map<string, string>();
  const questions = new Set<string>();
  for (const o of options) {
    if (o.kind !== "answerChoice" || DECLINE.test(o.label)) continue;
    const split = splitAnswer(o.label);
    if (!split) return null;
    questions.add(split[0]);
    picks.set(o.id, cap(split[1]));
  }
  const [q] = questions;
  if (questions.size !== 1 || q!.length > QUESTION_MAX) return null;
  return { q: q!, title: (o) => picks.get(o.id) ?? null };
}

/**
 * Leaves the group number off vampire names ("(G6)"), except where two
 * different cards among `texts` would then read the same.
 */
export function shortNames(state: GameState, texts: Array<string | null>): (text: string) => string {
  const all = state.seats.flatMap((s) => [
    ...s.minions.flatMap((m) => [m.name, ...m.attached.map((p) => p.card.name)]),
    ...s.uncontrolled.map((u) => u.card.name),
    ...s.crypt.map((m) => m.name),
    ...(s.ashHeap ?? []).map((card) => card.name),
  ]);
  const short = (name: string): string =>
    name.replace(/ \(G\d+( ADV)?\)/, (_, adv?: string) => (adv ? " (ADV)" : ""));
  const present = [...new Set(all)].filter(
    (name) => short(name) !== name && texts.some((t) => t?.includes(name)),
  );
  const safe = present.filter((name) => present.filter((n) => short(n) === short(name)).length === 1);
  return (text) => safe.reduce((out, name) => out.split(name).join(short(name)), text);
}

function shorten(state: GameState, groups: ChoiceGroup[]): void {
  const tiles = groups.flatMap((x) => x.tiles);
  const s = shortNames(state, tiles.flatMap((t) => [t.title, t.detail]));
  for (const t of tiles) {
    t.title = s(t.title);
    if (t.detail !== null) t.detail = s(t.detail);
  }
}

export interface TableCard {
  seat: SeatId;
  /** Null when face down to this viewer. */
  name: string | null;
  minion?: MinionState;
  counters?: number;
  bearer?: string;
  location?: boolean;
}

export function findCard(ctx: Pick<Ctx, "state" | "viewer">, id: string): TableCard | null {
  const shown = (name: string): string | null => (isFaceDown({ name }) ? null : name);
  for (const s of ctx.state.seats) {
    for (const m of s.minions) {
      if (isOwnCard(m, id)) return { seat: s.id, name: shown(m.name), minion: m };
      for (const p of m.attached) {
        if (p.card.id === id) {
          const bearer = shown(m.name);
          return { seat: s.id, name: shown(p.card.name), ...(bearer ? { bearer } : {}) };
        }
      }
    }
    for (const p of s.permanents) {
      if (p.card.id === id) {
        return { seat: s.id, name: shown(p.card.name), location: p.tags.includes("location") };
      }
    }
    for (const u of s.uncontrolled) {
      if (u.card.id !== id) continue;
      const hidden = isFaceDown(u.card) || (ctx.viewer !== null && s.id !== ctx.viewer);
      return {
        seat: s.id,
        name: hidden ? null : u.card.name,
        counters: u.counters,
        ...(hidden ? {} : { minion: u.card }),
      };
    }
  }
  return null;
}

const HIDDEN_NAME = "A face-down card";

function nameOf(ctx: Ctx, id: string): string {
  const c = findCard(ctx, id);
  if (c) return c.name ?? (c.counters === undefined ? HIDDEN_NAME : "A face-down vampire");
  for (const s of ctx.state.seats) {
    for (const h of s.hand) if (h.id === id && !isFaceDown(h)) return h.name;
  }
  return "a card";
}

const seatName = (ctx: Ctx, seat: SeatId): string => (seat === ctx.you ? "You" : seat);
const isSeat = (ctx: Ctx, v: string): boolean => ctx.state.seats.some((s) => s.id === v);

// ---------------------------------------------------------------------------
// Targets: the one card or player an option picks
// ---------------------------------------------------------------------------

interface Target {
  id: string;
  seat: SeatId;
  card: TableCard | null;
}

const HIDDEN_PARAMS = new Set(["variant", "fmode", "mode", "act", "do"]);

function targetOf(ctx: Ctx, o: LegalOption): Target | null {
  switch (o.kind) {
    case "answerChoice":
    case "chooseTerms":
    case "playCard":
    case "useAbility":
    case "useEntryAction":
    case "payToCancel":
      break;
    default:
      return null;
  }
  const found = new Map<string, Target>();
  for (const [key, v] of Object.entries(o.params ?? {})) {
    if (HIDDEN_PARAMS.has(key)) continue;
    if (isSeat(ctx, v)) found.set(v, { id: v, seat: v, card: null });
    else {
      const card = findCard(ctx, v);
      if (card) found.set(v, { id: v, seat: card.seat, card });
    }
  }
  return found.size === 1 ? [...found.values()][0]! : null;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

interface GroupName {
  key: string;
  label: string;
}

const g = (key: string, label: string): GroupName => ({ key, label });
const CARDS = g("cards", "Play or use a card");
const PREVENT = g("prevent", "Prevent damage");
const MOVE_ON = g("moveOn", "Move on");

/** A new option kind is a compile error here until it has a group. */
const KIND_GROUP: Record<LegalOption["kind"], GroupName> = {
  pass: MOVE_ON,
  takeAction: g("actions", "Actions"),
  endMinionPhase: MOVE_ON,
  announceWithdrawal: g("withdraw", "Withdraw"),
  gainEdgePool: g("edge", "The Edge"),
  discard: g("discard", "Discard"),
  burnOptionDiscard: g("discard", "Discard"),
  playCard: CARDS,
  answerChoice: g("answer", "Your answer"),
  declareBlock: g("block", "Block with"),
  chooseStrike: g("strike", "Choose your strike"),
  usePress: g("press", "Press"),
  useManeuver: g("maneuver", "Maneuver"),
  useAbility: CARDS,
  useEntryAction: g("actions", "Actions"),
  preventCredit: PREVENT,
  initialStrikeBuy: PREVENT,
  strikeEscape: PREVENT,
  burnForIntercept: g("intercept", "Add intercept"),
  burnForPenalty: g("penalty", "Lower their intercept"),
  burnForBleed: g("bleed", "Add bleed"),
  burnForUnlock: g("unlock", "Unlock"),
  markRedList: g("redlist", "Red List"),
  cancelBlock: g("cancelBlock", "Your block"),
  cancelVotes: g("cancelVotes", "Cancel votes"),
  payToCancel: g("cancel", "Cancel the card"),
  chooseTerms: g("terms", "Referendum terms"),
  castVote: g("vote", "Votes"),
  diablerizeOffer: g("diablerie", "Diablerie"),
  transferToVampire: g("toVampire", "Move pool to a vampire"),
  transferToPool: g("toPool", "Take pool back"),
  cryptDraw: g("draw", "Draw"),
  influenceOut: g("out", "Bring into play"),
  mergeVampires: g("merge", "Merge two versions of a vampire"),
};

function kindGroup(ctx: Ctx, o: LegalOption): GroupName {
  if (o.kind === "castVote") {
    return o.inFavor ? g("for", "Vote for") : g("against", "Vote against");
  }
  if (o.kind === "useAbility") {
    if (o.strikeReaches) return KIND_GROUP.chooseStrike;
    if (ctx.menu) return g("text", "Card text");
  }
  if (ctx.menu && o.kind === "playCard") return g("play", "Play");
  return KIND_GROUP[o.kind];
}

/** These stay as their own group even with a single tile. */
const KEPT_ALONE = new Set(["for", "against", "toVampire", "toPool", "draw", "out", "moveOn"]);

function kindGroups(ctx: Ctx, options: LegalOption[]): ChoiceGroup[] {
  const by = new Map<string, ChoiceGroup>();
  for (const o of options) {
    const { key, label } = kindGroup(ctx, o);
    const group = by.get(key) ?? { key, label, note: null, tiles: [] };
    group.tiles.push(tileFor(ctx, o));
    by.set(key, group);
  }
  let groups = [...by.values()];
  // Several headings over one tile each say less than one plain heading.
  const lone = groups.filter((x) => x.tiles.length === 1 && !KEPT_ALONE.has(x.key));
  if (lone.length >= 3) {
    const tiles = options.flatMap((o) => lone.flatMap((x) => x.tiles).filter((t) => t.option === o));
    const merged: ChoiceGroup = {
      key: "other",
      label: lone.length === groups.length ? "Your choices" : "Other choices",
      note: null,
      tiles,
    };
    groups = groups.flatMap((x) => (x === lone[0] ? [merged] : lone.includes(x) ? [] : [x]));
  }
  // Moving on goes last.
  return groups.sort((a, b) => Number(a.key === "moveOn") - Number(b.key === "moveOn"));
}

/** Every seat in table order, you first. */
export function seatsFromYou(state: GameState, you: SeatId | null): SeatId[] {
  const ids = state.seats.map((s) => s.id);
  const from = you === null ? 0 : Math.max(0, ids.indexOf(you));
  return [...ids.slice(from), ...ids.slice(0, from)];
}

/** "your prey", "your predator", both, or null. */
export function seatNote(state: GameState, you: SeatId | null, seat: SeatId): string | null {
  if (you === null || seat === you || !state.seats.some((s) => s.id === you)) return null;
  const prey = preyOf(state, you) === seat;
  const predator = predatorOf(state, you) === seat;
  if (prey && predator) return "your prey and predator";
  return prey ? "your prey" : predator ? "your predator" : null;
}

function playerGroups(
  ctx: Ctx,
  options: LegalOption[],
  targets: Map<LegalOption, Target>,
): ChoiceGroup[] {
  const { state, you } = ctx;
  const order = seatsFromYou(state, you);
  const noteFor = (seat: SeatId): string | null => seatNote(state, you, seat);
  const tile = (o: LegalOption): ChoiceTile => {
    const base = tileFor(ctx, o);
    const t = targets.get(o);
    if (!t) return base;
    const title = t.card ? nameOf(ctx, t.id) : seatName(ctx, t.id);
    const facts = t.card ? cardFacts(ctx, t.card) : poolOf(ctx, t.id);
    const scan = t.card ? t.card.name : base.card;
    if (o.kind === "answerChoice") return { ...base, detail: base.detail ?? facts, card: scan };
    if (o.kind === "playCard") {
      return { option: o, title, detail: join(o.name, levelOf(o), costText(o)), card: scan };
    }
    return { ...base, detail: base.detail ?? join(title, facts), card: scan };
  };
  const groups: ChoiceGroup[] = order
    .map((seat) => ({
      key: `seat:${seat}`,
      label: seatName(ctx, seat),
      note: noteFor(seat),
      tiles: options.filter((o) => targets.get(o)?.seat === seat).map(tile),
    }))
    .filter((x) => x.tiles.length > 0);
  const others = options.filter((o) => !targets.has(o)).map((o) => tileFor(ctx, o));
  if (others.length > 0) groups.push({ key: "other", label: "Other", note: null, tiles: others });
  return groups;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const TITLE_WORD: Record<VampireTitle, string> = {
  primogen: "Primogen",
  prince: "Prince",
  baron: "Baron",
  justicar: "Justicar",
  innerCircle: "Inner Circle",
  bishop: "Bishop",
  archbishop: "Archbishop",
  priscus: "Priscus",
  cardinal: "Cardinal",
  regent: "Regent",
  votes1: "1 vote",
  votes2: "2 votes",
  magaji: "Magaji",
  kholo: "Kholo",
};

const join = (...parts: Array<string | null | undefined>): string | null =>
  parts.filter(Boolean).join(" · ") || null;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function poolOf(ctx: Ctx, seat: SeatId): string | null {
  const s = ctx.state.seats.find((x) => x.id === seat);
  return s ? `${s.pool} pool` : null;
}

function cardFacts(ctx: Ctx, c: TableCard): string | null {
  if (c.counters !== undefined) {
    if (!c.minion) return plural(c.counters, "counter");
    const size = capacityOf(c.minion);
    return c.counters > size
      ? `${c.counters} blood, capacity ${size}`
      : `${c.counters} of ${size} blood`;
  }
  const m = c.minion;
  if (m) {
    if (c.name === null) return null;
    return join(
      m.inTorpor ? "Torpor" : m.locked ? "Locked" : "Ready",
      // A title that doesn't fit the sect gives nothing (p. 39).
      m.title ? `${TITLE_WORD[m.title]}${effectiveTitle(m) === null ? " (dormant)" : ""}` : null,
      m.kind === "vampire" ? `${m.blood} of ${capacityOf(m)} blood` : `${m.blood} life`,
    );
  }
  if (c.bearer) return `On ${c.bearer}`;
  return c.location ? "Location" : "In play";
}

function levelOf(o: Extract<LegalOption, { kind: "playCard" }>): string | null {
  return o.mode === "superior" ? "Superior" : o.mode === "basic" ? "Basic" : null;
}

/** The referendum that an action calls for another card (Charming Lobby). */
export function callText(calls: { name: string; inPlayOf?: SeatId }): string {
  const whose = calls.inPlayOf === undefined ? "" : `, ${calls.inPlayOf}'s card in play`;
  return `call the referendum of ${calls.name}${whose}`;
}

/** What a directed action costs this vampire extra (Talons of the Dead). */
function surchargeText(o: { surcharge?: number }): string | null {
  return o.surcharge ? `Costs ${o.surcharge} extra blood` : null;
}

function costText(o: Extract<LegalOption, { kind: "playCard" }>): string | null {
  const blood = (o.cost?.blood ?? 0) + (o.more?.blood ?? 0) + (o.surcharge ?? 0);
  const pool = (o.cost?.pool ?? 0) + (o.more?.pool ?? 0);
  return (
    [blood > 0 ? `${blood} blood` : "", pool > 0 ? `${pool} pool` : ""].filter(Boolean).join(", ") ||
    null
  );
}

/** A label without a leading "Name:" or "Name —". */
function unprefixed(label: string, name: string | null | undefined): string {
  if (!name) return label;
  for (const sep of [": ", " — ", " - "]) {
    if (label.startsWith(name + sep)) return cap(label.slice(name.length + sep.length));
  }
  return label;
}

/** An option's table card ids, to keep a hidden name out of a label. */
function namedCards(o: LegalOption): string[] {
  const rec = o as unknown as Record<string, unknown>;
  const values = Object.entries(rec).flatMap(([k, v]) =>
    k === "params" && v ? Object.values(v as Record<string, unknown>) : k === "id" ? [] : [v],
  );
  return values.filter((v): v is string => typeof v === "string");
}

function tileFor(ctx: Ctx, o: LegalOption): ChoiceTile {
  const make = (title: string, detail: string | null = null, card: string | null = null): ChoiceTile => ({
    option: o,
    title,
    detail,
    card,
  });
  const scan = (id: string): string | null => findCard(ctx, id)?.name ?? null;
  const factsOf = (id: string): string | null => {
    const c = findCard(ctx, id);
    return c ? cardFacts(ctx, c) : null;
  };
  // The engine's labels name cards, so a label about a hidden one is unusable.
  const hidden = namedCards(o).find((id) => {
    const c = findCard(ctx, id);
    return c !== null && c.name === null;
  });
  if (hidden !== undefined) {
    const verb: Partial<Record<LegalOption["kind"], string>> = {
      transferToVampire: "Move 1 pool to",
      transferToPool: "Take back from",
      influenceOut: "Bring out",
    };
    const name = nameOf(ctx, hidden);
    // The question has the verb when there is shared wording.
    const own = o.kind === "answerChoice" && !ctx.wording
      ? `${cap(o.label.replace(/^[^:]+: /, "").split(" ")[0]!)}:`
      : verb[o.kind];
    return make(own ? `${own} ${name.toLowerCase()}` : name, factsOf(hidden));
  }

  // "Braden White: " in a list; nothing in the card's own menu.
  const who = (id: string, what: string): string =>
    ctx.menu ? what : `${nameOf(ctx, id)}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`;

  switch (o.kind) {
    case "pass":
      return make(o.label === "pass" ? "Pass" : o.label);
    case "takeAction": {
      const m = o.minion;
      const extra = surchargeText(o);
      const must = join(o.label.includes("(mandatory)") ? "Mandatory" : null, extra);
      const owner = findCard(ctx, m)?.seat;
      if (o.action === "bleed" && owner) {
        const prey = preyOf(ctx.state, owner);
        const amount = o.bleed === undefined ? null : `For ${o.bleed}`;
        return make(who(m, `Bleed ${seatName(ctx, prey)}`), join(amount, must), scan(m));
      }
      if (o.action === "hunt" && o.targetMinion) {
        const t = o.targetMinion;
        const by = ctx.menu ? null : nameOf(ctx, m);
        return make(`Hunt: steal blood from ${nameOf(ctx, t)}`, join(by, must), scan(t));
      }
      if (o.action === "hunt") {
        const gain = o.gain === undefined ? null : `Gain ${o.gain} blood`;
        return make(who(m, "Hunt"), join(gain, must), scan(m));
      }
      if (o.action === "becomeAnarch") {
        return make(who(m, "Become Anarch"), `Costs ${o.cost?.blood ?? 0} blood`, scan(m));
      }
      if (o.action === "leaveTorpor") return make(who(m, "Leave torpor"), factsOf(m), scan(m));
      if (o.targetMinion && o.action === "diablerize") {
        const t = o.targetMinion;
        return make(who(m, `Diablerise ${nameOf(ctx, t)}`), join(factsOf(t), must), scan(t));
      }
      if (o.targetMinion && o.action === "rescue") {
        const t = o.targetMinion;
        const pay = /\(pay (\d+)\/(\d+)\)/.exec(o.label);
        return make(
          who(m, `Rescue ${nameOf(ctx, t)}`),
          join(pay ? `Blood: rescuer ${pay[1]}, rescued ${pay[2]}` : factsOf(t), extra),
          scan(t),
        );
      }
      return make(ctx.menu ? unprefixed(o.label, scan(m)) : o.label, null, scan(m));
    }
    case "playCard": {
      const by = o.minion && !ctx.menu ? nameOf(ctx, o.minion) : null;
      const bits = Object.entries(o.params)
        .filter(([k]) => !HIDDEN_PARAMS.has(k))
        .flatMap(([k, v]) => {
          if (isSeat(ctx, v)) return [`at ${seatName(ctx, v)}`];
          if (findCard(ctx, v)) return [nameOf(ctx, v)];
          if (/^-?\d+$/.test(v)) return [`${k} ${v}`];
          return [];
        });
      // Which referendum it calls (Charming Lobby), and whose card in play
      // that is.
      if (o.calls) bits.push(callText(o.calls));
      const generic = o.label.startsWith(`${o.name} (`);
      const level = levelOf(o);
      const variant = o.params["variant"] ?? null;
      const mode = generic ? join(level, variant) : unprefixed(o.label, o.name);
      const extra = join(by, bits.join(", "), costText(o));
      if (ctx.menu) return make(mode ?? "Play it", extra, o.name);
      return make(o.name, join(mode === o.name ? null : mode, extra), o.name);
    }
    case "discard":
    case "burnOptionDiscard": {
      const name = nameOf(ctx, o.card);
      return make(
        name,
        o.kind === "burnOptionDiscard" ? "Burn option: discard and replace" : "From your hand",
        name === "a card" ? null : name,
      );
    }
    case "declareBlock":
      return make(
        nameOf(ctx, o.minion),
        join(
          o.wouldSucceed
            ? "Would succeed now"
            : `Fails now: intercept ${o.intercept}, stealth ${o.stealth}`,
          o.toll > 0 ? `costs ${o.toll} blood` : null,
        ),
        scan(o.minion),
      );
    case "chooseStrike": {
      const card = o.params?.["equipment"];
      return make(cap(o.label.replace(/^Strike: /, "")), null, card ? scan(card) : null);
    }
    case "useAbility":
    case "useEntryAction": {
      const source = scan(o.source);
      const actor = o.kind === "useEntryAction" ? scan(o.minion) : null;
      const title = unprefixed(unprefixed(o.label, source), ctx.menu ? actor : null);
      const on = !ctx.menu && source && !title.includes(source) ? `On ${source}` : null;
      return make(title, o.kind === "useEntryAction" ? join(on, surchargeText(o)) : on, source);
    }
    case "castVote": {
      const cut = o.label.lastIndexOf(": ");
      let name = cut > 0 ? o.label.slice(0, cut) : o.label;
      const burns = /^(.*): burn 1 blood for /.exec(o.label);
      if (burns) name = burns[1]!;
      // "Nik Sikko (titled by a card)": the name, then where its votes come from.
      // A group suffix, "(G6)", is part of the name.
      const from = /^(.+?) \((?!G\d)([^()]+)\)$/.exec(name);
      if (from) name = from[1]!;
      // The side is said too: the bar lists tiles without their group labels.
      const votes = `${plural(o.count, o.ballot ? "ballot" : "vote")} ${o.inFavor ? "for" : "against"}`;
      const source = o.source.startsWith("card:") ? o.source.slice(5) : (o.minion ?? o.source);
      return make(
        name,
        join(
          burns ? `Burn 1 blood for ${votes}` : votes,
          from ? from[2]! : null,
          o.toll ? `costs ${o.toll} blood` : null,
          o.tallyTax ? `burns ${o.tallyTax} blood at the tally` : null,
        ),
        scan(source),
      );
    }
    case "chooseTerms": {
      const pool = Object.entries(o.perSeat ?? {})
        .filter(([, n]) => n !== 0)
        .map(([s, n]) => `${seatName(ctx, s)} ${n > 0 ? "+" : "−"}${Math.abs(n)}`)
        .join(", ");
      // "Allocate: Bob=1,Carol=3" reads as "Bob 1, Carol 3".
      const title = o.label
        .replace(/^Allocate: /, "")
        .replace(/=(\d)/g, " $1")
        .replace(/,(?=\S)/g, ", ");
      return make(title, pool ? `Pool: ${pool}` : null);
    }
    case "answerChoice": {
      const picked = o.card && !isFaceDown({ name: o.card }) ? o.card : null;
      const onTable = namedCards(o)
        .map(scan)
        .find((n) => n !== null);
      return make(ctx.wording?.title(o) ?? o.label, null, picked ?? onTable ?? null);
    }
    case "transferToVampire":
      return make(nameOf(ctx, o.minion), factsOf(o.minion), scan(o.minion));
    case "transferToPool": {
      const n = findCard(ctx, o.minion)?.counters;
      return make(
        `Take back from ${nameOf(ctx, o.minion)}`,
        n === undefined ? null : `${n} blood there`,
        scan(o.minion),
      );
    }
    case "cryptDraw":
      return make("Draw a crypt card", "4 transfers and 1 pool");
    case "influenceOut":
      return make(nameOf(ctx, o.minion), factsOf(o.minion), scan(o.minion));
    case "mergeVampires":
      // "Merge Jeremy MacNeil (ADV)": the price, then what they become.
      return make(
        `Merge ${nameOf(ctx, o.minion)}`,
        join(
          `${plural(o.transfers, "transfer")} and 1 pool`,
          `capacity ${o.capacity}`,
          o.sect ? cap(o.sect) : null,
          o.title ? `${TITLE_WORD[o.title]}${o.city ? ` of ${o.city}` : ""}` : null,
        ),
        scan(o.minion),
      );
    case "burnForIntercept":
      return make(
        nameOf(ctx, o.minion),
        o.currency === "pool" ? "Burn 1 pool for +1 intercept" : "Burn 1 blood for +1 intercept",
        scan(o.minion),
      );
    case "cancelVotes":
      return make(
        `Cancel ${nameOf(ctx, o.target)}'s votes`,
        `Lock ${nameOf(ctx, o.minion)}`,
        scan(o.target),
      );
    case "burnForPenalty":
    case "burnForBleed":
    case "burnForUnlock":
    case "markRedList":
    case "cancelBlock":
      return make(o.label, factsOf(o.minion), scan(o.minion));
    case "endMinionPhase":
    case "announceWithdrawal":
    case "gainEdgePool":
    case "usePress":
    case "useManeuver":
    case "preventCredit":
    case "initialStrikeBuy":
    case "strikeEscape":
    case "payToCancel":
    case "diablerizeOffer":
      return make(o.label);
  }
}

// ---------------------------------------------------------------------------
// Tiles that would read the same
// ---------------------------------------------------------------------------

function tellApart(ctx: Ctx, groups: ChoiceGroup[]): void {
  const tiles = groups.flatMap((x) => x.tiles);
  const same = (): ChoiceTile[][] => {
    const by = new Map<string, ChoiceTile[]>();
    for (const t of tiles) {
      const key = JSON.stringify([t.title, t.detail]);
      by.set(key, [...(by.get(key) ?? []), t]);
    }
    return [...by.values()].filter((list) => list.length > 1);
  };
  /** Each reads public state or the viewer's own, never a hidden name. */
  const marks: Array<(t: ChoiceTile) => string | null> = [
    (t) => ("minion" in t.option && t.option.minion ? nameOf(ctx, t.option.minion) : null),
    (t) => ("source" in t.option && findCard(ctx, t.option.source) ? nameOf(ctx, t.option.source) : null),
    (t) => {
      const owner = namedCards(t.option)
        .map((id) => findCard(ctx, id)?.seat)
        .find((s) => s !== undefined);
      return owner === undefined ? null : owner === ctx.you ? "yours" : `${owner}'s`;
    },
    (t) => {
      // Some engine labels carry a raw id, which reads as noise.
      const usable = namedCards(t.option).every(
        (id) => findCard(ctx, id)?.name !== null && !(findCard(ctx, id) && t.option.label.includes(id)),
      );
      return usable && t.option.label !== t.title ? t.option.label : null;
    },
  ];
  for (const mark of marks) {
    for (const list of same()) {
      const values = list.map(mark);
      if (new Set(values).size < 2) continue;
      list.forEach((t, i) => {
        const v = values[i];
        if (v && !t.title.includes(v)) t.detail = join(t.detail, v);
      });
    }
  }
  for (const list of same()) {
    list.forEach((t, i) => (t.detail = join(t.detail, `copy ${i + 1}`)));
  }
}
