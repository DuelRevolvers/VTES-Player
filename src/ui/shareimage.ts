/**
 * The share image: the end screen drawn to a 1200 × 630 PNG
 * (docs/meialua-ideas-design.md §9.2).
 *
 * THREE LAYERS, so the parts that can be tested are tested:
 *
 * - `bestVampires` and `shareInputFrom` read the finished game into plain
 *   data. Pure.
 * - `shareLayout` places the columns. Pure.
 * - `saveShareImage` draws, saves and downloads. Browser only.
 *
 * CARD SCANS ON A CANVAS. A canvas that draws another site's picture can
 * be saved only if that site says so. static.krcg.org answers every scan
 * with `Access-Control-Allow-Origin: *` (checked 2026-12-10), so the scans
 * are drawn with `crossOrigin = "anonymous"`. If the browser refuses
 * anyway (an old cached copy without the header, a local folder that
 * misbehaves), the image is drawn again WITHOUT scans and saved — a text
 * image, never a failure.
 */
import type { GameState, MinionId, SeatId } from "../engine/index.ts";
import { isFaceDown } from "../engine/index.ts";
import { imageFor } from "./cardinfo.ts";
import type { FinishedView } from "./render.ts";
import { DARK_PACK_NOTICE, KRCG_NOTICE } from "./rules.ts";
import { lengthText } from "./stats.ts";

export const SHARE_W = 1200;
export const SHARE_H = 630;

export interface ShareVampire {
  name: string;
  capacity: number;
  /** Its scan, or null when there is none (a hand vampire saved without one). */
  image: string | null;
}

export interface ShareSeat {
  seat: SeatId;
  won: boolean;
  victoryPoints: number;
  poolBled: number;
  preyOusted: number;
  /** "Ousted, turn 7", "Withdrew, turn 9", or "" for a seat still in. */
  left: string;
  vampire: ShareVampire | null;
}

export interface ShareInput {
  title: string;
  /** "12 turns · 48 minutes · 2026-12-10". */
  subtitle: string;
  /** The save date, YYYY-MM-DD, for the file name. */
  day: string;
  seats: ShareSeat[];
}

/**
 * Each seat's highest-capacity vampire that came into play (owner
 * decision, 2026-12-10), or null if it never brought one out.
 *
 * Read from `VampireEnteredPlay`, which is public, so a guest picks the
 * same vampire as the host. The seat is the one that brought it out. Its
 * name and capacity come from wherever it is now: in play (printed
 * capacity) or, once burned, its card in the ash heap (the capacity it had
 * as it burned — `CardInstance.capacity`). Ties go to the one that came
 * out first. A vampire that left play some other way is not found and is
 * skipped.
 */
export function bestVampires(
  state: GameState,
): Map<SeatId, { name: string; capacity: number } | null> {
  const found = new Map<MinionId, { name: string; capacity: number }>();
  for (const seat of state.seats) {
    for (const m of seat.minions) {
      if (m.kind === "vampire" && !isFaceDown(m)) found.set(m.id, { name: m.name, capacity: m.capacity });
    }
    for (const c of seat.ashHeap ?? []) {
      if (c.crypt && !found.has(c.id)) found.set(c.id, { name: c.name, capacity: c.capacity ?? 0 });
    }
  }
  const best = new Map<SeatId, { name: string; capacity: number } | null>(
    state.seats.map((s) => [s.id, null]),
  );
  for (const ev of state.eventLog) {
    if (ev.type !== "VampireEnteredPlay") continue;
    const v = found.get(ev.minion);
    if (!v) continue;
    const had = best.get(ev.seat);
    if (!had || v.capacity > had.capacity) best.set(ev.seat, v);
  }
  return best;
}

/** The finished game as the image draws it. `date` is when it is saved. */
export function shareInputFrom(
  state: GameState,
  f: FinishedView,
  date: Date,
  scanOf: (name: string) => string | null = imageFor,
): ShareInput {
  const stat = new Map(f.stats.map((s) => [s.seat, s]));
  const vamps = bestVampires(state);
  const day = date.toISOString().slice(0, 10);
  return {
    title: f.winner ? `${f.winner} wins` : "A draw",
    subtitle: `${lengthText(f.turns, f.playedMs)} · ${day}`,
    day,
    seats: f.standings.map((s) => {
      const st = stat.get(s.seat);
      const v = vamps.get(s.seat) ?? null;
      const how = st?.left === "withdrew" ? "Withdrew" : "Ousted";
      return {
        seat: s.seat,
        won: s.seat === f.winner,
        victoryPoints: s.victoryPoints,
        poolBled: st?.poolBled ?? 0,
        preyOusted: st?.preyOusted ?? 0,
        left: st?.left ? `${how}${st.leftOnTurn ? `, turn ${st.leftOnTurn}` : ""}` : "",
        vampire: v ? { ...v, image: scanOf(v.name) } : null,
      };
    }),
  };
}

export interface ShareColumn {
  x: number;
  w: number;
  card: { x: number; y: number; w: number; h: number };
  /** Baselines of the four text lines under the card. */
  lines: [number, number, number, number];
}

/** Where the footer's rule sits; everything above it is the result. */
export const FOOTER_Y = 548;
const MARGIN = 40;
const GAP = 16;
const CARD_TOP = 136;

/** One column per seat, centred, in standings order. Pure. */
export function shareLayout(seats: number): ShareColumn[] {
  const n = Math.max(1, seats);
  const w = Math.min(220, Math.floor((SHARE_W - 2 * MARGIN - GAP * (n - 1)) / n));
  const total = n * w + GAP * (n - 1);
  const x0 = Math.round((SHARE_W - total) / 2);
  // KRCG scans are 358 × 500.
  const cardW = Math.min(w - 24, 160);
  const cardH = Math.round((cardW * 500) / 358);
  return Array.from({ length: n }, (_, i) => {
    const x = x0 + i * (w + GAP);
    const below = CARD_TOP + cardH;
    return {
      x,
      w,
      card: { x: x + Math.round((w - cardW) / 2), y: CARD_TOP, w: cardW, h: cardH },
      lines: [below + 32, below + 60, below + 86, below + 110],
    };
  });
}

// ---------------------------------------------------------------- drawing

const GOLD = "#d8b45a";
const TEXT = "#ece4e1";
const DIM = "#a89c98";

/** Words onto lines no wider than `width`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function draw(
  ctx: CanvasRenderingContext2D,
  input: ShareInput,
  scans: ReadonlyMap<string, HTMLImageElement>,
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, SHARE_H);
  bg.addColorStop(0, "#220c10");
  bg.addColorStop(1, "#0b0607");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = GOLD;
  ctx.font = "bold 46px Georgia, 'Times New Roman', serif";
  ctx.fillText(input.title, MARGIN, 76, SHARE_W - 2 * MARGIN);
  ctx.fillStyle = DIM;
  ctx.font = "20px system-ui, 'Segoe UI', sans-serif";
  ctx.fillText(input.subtitle, MARGIN, 108, SHARE_W - 2 * MARGIN);

  const cols = shareLayout(input.seats.length);
  input.seats.forEach((s, i) => {
    const c = cols[i]!;
    const mid = c.x + c.w / 2;
    if (s.won) {
      ctx.fillStyle = "rgba(216, 180, 90, 0.12)";
      ctx.fillRect(c.x, CARD_TOP - 12, c.w, FOOTER_Y - CARD_TOP - 4);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x + 1, CARD_TOP - 11, c.w - 2, FOOTER_Y - CARD_TOP - 6);
    }
    const scan = s.vampire?.image ? scans.get(s.vampire.image) : undefined;
    const { x, y, w, h } = c.card;
    if (scan) {
      ctx.drawImage(scan, x, y, w, h);
    } else {
      // A tile with the vampire's name, or a plain one for a seat that
      // never brought a vampire out.
      ctx.fillStyle = "#2a1418";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "#5a2f35";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = s.vampire ? TEXT : DIM;
      ctx.textAlign = "center";
      ctx.font = s.vampire ? "bold 17px Georgia, serif" : "italic 15px Georgia, serif";
      const lines = wrap(ctx, s.vampire ? s.vampire.name : "No vampire in play", w - 16);
      lines.forEach((l, k) => ctx.fillText(l, x + w / 2, y + h / 2 - ((lines.length - 1) * 22) / 2 + k * 22));
    }

    ctx.textAlign = "center";
    ctx.fillStyle = s.won ? GOLD : TEXT;
    ctx.font = "bold 22px system-ui, 'Segoe UI', sans-serif";
    ctx.fillText(s.seat, mid, c.lines[0], c.w - 8);
    ctx.font = "20px system-ui, 'Segoe UI', sans-serif";
    ctx.fillText(`${s.victoryPoints} VP`, mid, c.lines[1], c.w - 8);
    ctx.fillStyle = TEXT;
    ctx.font = "15px system-ui, 'Segoe UI', sans-serif";
    ctx.fillText(`Bled ${s.poolBled} · Prey ousted ${s.preyOusted}`, mid, c.lines[2], c.w - 8);
    ctx.fillStyle = DIM;
    ctx.fillText(s.left || "In at the end", mid, c.lines[3], c.w - 8);
  });

  ctx.strokeStyle = "#4a2a2e";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(MARGIN, FOOTER_Y + 0.5);
  ctx.lineTo(SHARE_W - MARGIN, FOOTER_Y + 0.5);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = DIM;
  ctx.font = "12px system-ui, 'Segoe UI', sans-serif";
  const foot = [...wrap(ctx, DARK_PACK_NOTICE, SHARE_W - 2 * MARGIN), KRCG_NOTICE];
  foot.forEach((l, k) => ctx.fillText(l, MARGIN, FOOTER_Y + 22 + k * 17, SHARE_W - 2 * MARGIN));
}

function loadScan(url: string, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

/** The PNG, or null when the canvas may not be saved (a tainted canvas
 *  throws rather than calling back). */
function toPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/png");
    } catch {
      resolve(null);
    }
  });
}

/**
 * Draw the image and download it. Says which it saved: `"scans"` when at
 * least one card scan is on it, `"text"` when it fell back to names.
 */
export async function saveShareImage(input: ShareInput): Promise<"scans" | "text"> {
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("this browser cannot draw the image");

  const urls = [...new Set(input.seats.flatMap((s) => (s.vampire?.image ? [s.vampire.image] : [])))];
  const loaded = await Promise.all(urls.map(async (u) => [u, await loadScan(u)] as const));
  const scans = new Map(loaded.filter((e): e is readonly [string, HTMLImageElement] => e[1] !== null));

  draw(ctx, input, scans);
  let png = await toPng(canvas);
  let kind: "scans" | "text" = scans.size > 0 ? "scans" : "text";
  if (!png) {
    // The browser would not let a canvas with these scans be saved. Start
    // a clean canvas — a tainted one stays tainted — and draw names.
    const clean = document.createElement("canvas");
    clean.width = SHARE_W;
    clean.height = SHARE_H;
    draw(clean.getContext("2d")!, input, new Map());
    png = await toPng(clean);
    kind = "text";
  }
  if (!png) throw new Error("the browser would not save the image");

  const url = URL.createObjectURL(png);
  const a = document.createElement("a");
  a.href = url;
  a.download = `vtes-result-${input.day}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return kind;
}
