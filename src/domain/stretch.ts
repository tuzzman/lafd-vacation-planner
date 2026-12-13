import { addDays } from "./dates";
import { ahCode, isWorkday, type Platoon } from "./cycle";

/** No limit keeps today's order. 72 allows 3 shifts in a row. 48 allows 2. */
export type WorkStretch = "none" | "72" | "48";

export function stretchShiftLimit(value: WorkStretch | undefined): 2 | 3 | null {
  if (value === "48") return 2;
  if (value === "72") return 3;
  return null;
}

export interface WorkRun {
  /** Consecutive on-duty days. One day is one 24-hour shift. */
  runs: number[];
  longest: number;
  violations: number;
}

/**
 * On-duty runs for one Assign-Hire code in 2027.
 * A regular platoon shift counts unless it is a planned vacation shift.
 * An Assign-Hire day counts unless it sits in a planned vacation exemption.
 * The walk includes a few days outside 2027 so a run that crosses New Year
 * is not split, and only runs that touch 2027 are kept.
 */
export function workRuns(args: {
  platoon: Platoon;
  code: string;
  vacationShifts: readonly string[];
  exempt: ReadonlySet<string>;
}): WorkRun {
  const vacation = new Set(args.vacationShifts);
  const runs: number[] = [];
  let length = 0;
  let touches2027 = false;
  const flush = () => {
    if (length > 0 && touches2027) runs.push(length);
    length = 0;
    touches2027 = false;
  };
  for (let cursor = "2026-12-15"; cursor <= "2028-01-15"; cursor = addDays(cursor, 1)) {
    const regular = isWorkday(args.platoon, cursor) && !vacation.has(cursor);
    const hired = ahCode(args.platoon, cursor) === args.code && !args.exempt.has(cursor);
    if (regular || hired) {
      length += 1;
      if (cursor >= "2027-01-01" && cursor <= "2027-12-31") touches2027 = true;
    } else {
      flush();
    }
  }
  flush();
  const longest = runs.reduce((max, run) => Math.max(max, run), 0);
  return { runs, longest, violations: 0 };
}

export function countViolations(runs: number[], limit: 2 | 3): number {
  return runs.filter((run) => run > limit).length;
}

/** User-facing sentence. A limit of 3 is 72 hours; a limit of 2 is 48 hours. */
export function stretchNote(runs: number[], limit: 2 | 3): string {
  const hours = limit === 2 ? 48 : 72;
  const over = runs.filter((run) => run > limit);
  if (over.length === 0) return `Stays within your ${hours}-hour limit.`;
  const longest = Math.max(...over);
  const count = over.length;
  const stretch = count === 1 ? "stretch" : "stretches";
  const shifts = (n: number) => (n === 1 ? "shift" : "shifts");
  if (over.every((run) => run === longest)) {
    return `Creates ${count} ${stretch} of ${longest} ${shifts(longest)} in a row (over your ${hours}-hour limit).`;
  }
  return `Creates ${count} ${stretch} longer than ${limit} ${shifts(limit)} (longest is ${longest}, over your ${hours}-hour limit).`;
}
