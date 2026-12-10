import { addDays } from "./dates";
import { isWorkday, type Platoon } from "./cycle";

export const SEGMENT_COUNT = 41;

/**
 * First day of segment 1. A segment is 13 days (the 4-day break, the three
 * shifts with their single offs, and the next 4-day break) and the next
 * segment starts 9 days later, so neighbors overlap by 4 days.
 *
 * Anchors are the start of each platoon's 4-day break:
 * A works residues 7, 0, 2 so the break starts on residue 3 → 2026-12-31.
 * B works residues 1, 3, 5 so the break starts on residue 6 → 2026-12-25.
 * C works residues 4, 6, 8 so the break starts on residue 0 → 2026-12-28.
 */
export const SEGMENT_ANCHOR: Record<Platoon, string> = {
  A: "2026-12-31",
  B: "2026-12-25",
  C: "2026-12-28",
};

export interface VacationSegment {
  platoon: Platoon;
  number: number;
  start: string;
  end: string;
  /** The three 24-hour shifts, at offsets +4, +6, +8 from the start. */
  shifts: readonly [string, string, string];
  /** The two between-shift off days inside the segment, at +5 and +7. */
  between: readonly [string, string];
}

export function segment(platoon: Platoon, number: number): VacationSegment {
  if (number < 1 || number > SEGMENT_COUNT) {
    throw new Error(`Segment ${number} is outside 1..${SEGMENT_COUNT}`);
  }
  const start = addDays(SEGMENT_ANCHOR[platoon], 9 * (number - 1));
  const end = addDays(start, 12);
  const shifts = [addDays(start, 4), addDays(start, 6), addDays(start, 8)] as const;
  const between = [addDays(start, 5), addDays(start, 7)] as const;
  return { platoon, number, start, end, shifts, between };
}

export function allSegments(platoon: Platoon): VacationSegment[] {
  return Array.from({ length: SEGMENT_COUNT }, (_, i) => segment(platoon, i + 1));
}

export function segmentForShift(platoon: Platoon, iso: string): VacationSegment | null {
  for (const item of allSegments(platoon)) {
    if (item.shifts.includes(iso)) return item;
  }
  return null;
}

export function segmentForBetween(platoon: Platoon, iso: string): VacationSegment | null {
  for (const item of allSegments(platoon)) {
    if (item.between.includes(iso)) return item;
  }
  return null;
}

export function segmentsCovering(platoon: Platoon, iso: string): VacationSegment[] {
  return allSegments(platoon).filter((item) => iso >= item.start && iso <= item.end);
}

export function segmentShiftsAreWorkdays(item: VacationSegment): boolean {
  return item.shifts.every((iso) => isWorkday(item.platoon, iso));
}

/** A 24-hour shift is 2 of the member's 12-hour vacation days. A segment is three shifts. */
export const SEGMENT_DAY_COST = 6;
export const SHIFT_DAY_COST = 2;
