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
  /** One code, or several codes worked in the same year. */
  codes: readonly string[];
  vacationShifts: readonly string[];
  exempt: ReadonlySet<string>;
}): WorkRun {
  const hiredCodes = new Set(args.codes);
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
    const hiredCode = ahCode(args.platoon, cursor);
    const hired = hiredCode !== null && hiredCodes.has(hiredCode) && !args.exempt.has(cursor);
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

function limitHours(limit: 2 | 3): 48 | 72 {
  return limit === 2 ? 48 : 72;
}

export interface StretchPlacement {
  order: string[];
  notes: Map<string, string>;
}

/**
 * Walk the current ranking top-down. A code that runs too long on its own, or
 * together with a code already kept above it, moves below the codes that fit.
 * Demoted codes keep their relative order and are checked again.
 */
export function placeStretchOrder(args: {
  order: readonly string[];
  platoon: Platoon;
  vacationShifts: readonly string[];
  exempt: ReadonlySet<string>;
  limit: 2 | 3;
}): StretchPlacement {
  const hours = limitHours(args.limit);
  const notes = new Map<string, string>();
  const longestOf = (codes: readonly string[]) =>
    workRuns({
      platoon: args.platoon,
      codes,
      vacationShifts: args.vacationShifts,
      exempt: args.exempt,
    }).longest;

  let pending = [...args.order];
  const kept: string[] = [];
  for (let pass = 0; pending.length > 0 && pass < args.order.length; pass += 1) {
    const demoted: string[] = [];
    let accepted = 0;
    for (const code of pending) {
      const alone = longestOf([code]);
      let worst: { partner: string; longest: number } | null = null;
      for (const partner of kept) {
        const longest = longestOf([code, partner]);
        if (longest > args.limit && (!worst || longest > worst.longest)) worst = { partner, longest };
      }
      if (worst) {
        demoted.push(code);
        notes.set(
          code,
          `With ${worst.partner} above it, this makes ${worst.longest} shifts in a row (${worst.longest * 24} hours), over your ${hours}-hour limit.`,
        );
      } else if (alone > args.limit) {
        demoted.push(code);
        notes.set(
          code,
          stretchNote(
            workRuns({
              platoon: args.platoon,
              codes: [code],
              vacationShifts: args.vacationShifts,
              exempt: args.exempt,
            }).runs,
            args.limit,
          ),
        );
      } else {
        kept.push(code);
        accepted += 1;
        notes.set(code, `Stays within your ${hours}-hour limit.`);
      }
    }
    if (accepted === 0) {
      kept.push(...demoted);
      break;
    }
    pending = demoted;
  }
  return { order: kept, notes };
}
