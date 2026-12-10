import { addDays, diffDays } from "./dates";

export type Platoon = "A" | "B" | "C";

/** FLSA day 1 of the 2027 anchor cycle. Day 27 of the previous cycle is 2027-01-04. */
export const FLSA_DAY1 = "2027-01-05";

/**
 * (date − 2026-12-28) mod 9. That residue selects the working platoon.
 * The 9-day platoon pattern is work, off, work, off, work, then four off.
 */
export const CYCLE_ANCHOR = "2026-12-28";

/** Working platoon for cycle residue 0..8. */
export const WORK_BY_MOD: readonly Platoon[] = ["A", "B", "A", "B", "C", "B", "C", "A", "C"];

export interface FlsaSlot {
  /** 1..27 */
  day: number;
  work: Platoon;
  /** The two Assign-Hire codes of the platoons that are off, in the order printed on the calendar. */
  codes: readonly [string, string];
}

/**
 * 27-day FLSA map. Each day the working platoon is on duty and the other two
 * platoons each carry one AH code. Verified against the platoon duty calendar.
 */
export const FLSA_SLOTS: readonly FlsaSlot[] = [
  { day: 1, work: "C", codes: ["A1", "B17"] },
  { day: 2, work: "A", codes: ["C3", "B18"] },
  { day: 3, work: "B", codes: ["A2", "C4"] },
  { day: 4, work: "A", codes: ["B1", "C5"] },
  { day: 5, work: "B", codes: ["A3", "C6"] },
  { day: 6, work: "C", codes: ["A4", "B2"] },
  { day: 7, work: "B", codes: ["A5", "C7"] },
  { day: 8, work: "C", codes: ["A6", "B3"] },
  { day: 9, work: "A", codes: ["C8", "B4"] },
  { day: 10, work: "C", codes: ["A7", "B5"] },
  { day: 11, work: "A", codes: ["B6", "C9"] },
  { day: 12, work: "B", codes: ["A8", "C10"] },
  { day: 13, work: "A", codes: ["B7", "C11"] },
  { day: 14, work: "B", codes: ["A9", "C12"] },
  { day: 15, work: "C", codes: ["A10", "B8"] },
  { day: 16, work: "B", codes: ["A11", "C13"] },
  { day: 17, work: "C", codes: ["A12", "B9"] },
  { day: 18, work: "A", codes: ["B10", "C14"] },
  { day: 19, work: "C", codes: ["A13", "B11"] },
  { day: 20, work: "A", codes: ["B12", "C15"] },
  { day: 21, work: "B", codes: ["A14", "C16"] },
  { day: 22, work: "A", codes: ["B13", "C17"] },
  { day: 23, work: "B", codes: ["A15", "C18"] },
  { day: 24, work: "C", codes: ["A16", "B14"] },
  { day: 25, work: "B", codes: ["A17", "C1"] },
  { day: 26, work: "C", codes: ["A18", "B15"] },
  { day: 27, work: "A", codes: ["C2", "B16"] },
];

const SLOT_BY_DAY = new Map(FLSA_SLOTS.map((slot) => [slot.day, slot]));

const CODE_FLSA = new Map<string, number>();
for (const slot of FLSA_SLOTS) {
  for (const code of slot.codes) CODE_FLSA.set(code, slot.day);
}

export function flsaDay(iso: string): number {
  return ((diffDays(FLSA_DAY1, iso) % 27) + 27) % 27 + 1;
}

export function cycleMod(iso: string): number {
  return ((diffDays(CYCLE_ANCHOR, iso) % 9) + 9) % 9;
}

export function workingPlatoon(iso: string): Platoon {
  return WORK_BY_MOD[cycleMod(iso)];
}

export function isWorkday(platoon: Platoon, iso: string): boolean {
  return workingPlatoon(iso) === platoon;
}

export function slotFor(iso: string): FlsaSlot {
  const slot = SLOT_BY_DAY.get(flsaDay(iso));
  if (!slot) throw new Error(`No FLSA slot for ${iso}`);
  return slot;
}

/** AH code carried by this platoon on this date, or null when the platoon is working. */
export function ahCode(platoon: Platoon, iso: string): string | null {
  if (isWorkday(platoon, iso)) return null;
  const code = slotFor(iso).codes.find((item) => item.startsWith(platoon));
  return code ?? null;
}

export function codePlatoon(code: string): Platoon {
  const letter = code[0];
  if (letter !== "A" && letter !== "B" && letter !== "C") throw new Error(`Bad code ${code}`);
  return letter;
}

export function codeNumber(code: string): number {
  return Number(code.slice(1));
}

export function flsaDayOfCode(code: string): number {
  const day = CODE_FLSA.get(code);
  if (!day) throw new Error(`Unknown AH code ${code}`);
  return day;
}

export function allCodes(platoon: Platoon): string[] {
  const codes = FLSA_SLOTS.flatMap((slot) => slot.codes.filter((code) => code.startsWith(platoon)));
  return codes.sort((a, b) => codeNumber(a) - codeNumber(b));
}

/** Single off day sitting between two worked shifts (the X in work-off-work). */
export function isBetweenShift(platoon: Platoon, iso: string): boolean {
  return !isWorkday(platoon, iso) && isWorkday(platoon, addDays(iso, -1)) && isWorkday(platoon, addDays(iso, 1));
}

export type ShiftRole = "first" | "middle" | "last";

/**
 * Where a worked shift sits in work / off / work / off / work.
 * First and last border the 4-day break. Middle does not.
 */
export function shiftRole(platoon: Platoon, iso: string): ShiftRole | null {
  if (!isWorkday(platoon, iso)) return null;
  const prevIsBreak = !isWorkday(platoon, addDays(iso, -2));
  const nextIsBreak = !isWorkday(platoon, addDays(iso, 2));
  if (prevIsBreak && !nextIsBreak) return "first";
  if (!prevIsBreak && nextIsBreak) return "last";
  return "middle";
}

/** 0..3 index inside the 4-day break, or null when the day is worked or between shifts. */
export function breakIndex(platoon: Platoon, iso: string): 0 | 1 | 2 | 3 | null {
  if (isWorkday(platoon, iso) || isBetweenShift(platoon, iso)) return null;
  let index = 0;
  let cursor = addDays(iso, -1);
  while (!isWorkday(platoon, cursor) && !isBetweenShift(platoon, cursor) && index < 4) {
    index += 1;
    cursor = addDays(cursor, -1);
  }
  if (index > 3) return null;
  return index as 0 | 1 | 2 | 3;
}

export function datesForCode(code: string, year = 2027): string[] {
  const out: string[] = [];
  let cursor = `${year}-01-01`;
  const end = `${year}-12-31`;
  const platoon = codePlatoon(code);
  while (cursor <= end) {
    if (ahCode(platoon, cursor) === code) out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

export function betweenShiftCodes(platoon: Platoon): string[] {
  const seen = new Set<string>();
  // One FLSA cycle is enough: the between/break class repeats every 9 days, codes every 27.
  let cursor = FLSA_DAY1;
  for (let i = 0; i < 27; i += 1) {
    const code = ahCode(platoon, cursor);
    if (code && isBetweenShift(platoon, cursor)) seen.add(code);
    cursor = addDays(cursor, 1);
  }
  return [...seen].sort((a, b) => flsaDayOfCode(a) - flsaDayOfCode(b));
}
