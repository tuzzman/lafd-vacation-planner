import type { Priority } from "./types";

/** A vacation segment the member picked, in the order they want it considered. */
export interface RankedSegment {
  number: number;
  priority: Priority;
}

/** Keep 1–41, drop duplicates (first one wins), and keep Need / Want. */
export function normalizeRanked(raw: unknown): RankedSegment[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: RankedSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as { number?: unknown; priority?: unknown };
    const number = Number(record.number);
    if (!Number.isInteger(number) || number < 1 || number > 41) continue;
    if (seen.has(number)) continue;
    seen.add(number);
    out.push({ number, priority: record.priority === "need" ? "need" : "want" });
  }
  return out;
}
