import { friendlyShort } from "./dates";
import {
  allCodes,
  breakIndex,
  datesForCode,
  flsaDayOfCode,
  isBetweenShift,
  type Platoon,
} from "./cycle";
import { coveredDates, coveredWithout, type FlightOptions } from "./home";
import { holidayOn, PLANNING_HOLIDAY_IDS, HOLIDAYS_2027 } from "./holidays";
import { segment, segmentForBetween } from "./segments";
import { priorityPlain } from "./priorityLabel";
import { countViolations, stretchNote, stretchShiftLimit, workRuns, type WorkStretch } from "./stretch";
import type { Target } from "./types";

export interface RankedCode {
  code: string;
  rank: number;
  /** Lower is more preferred to be assigned (the code you want to work). */
  score: number;
  between: boolean;
  reason: string;
}

export interface RankInput {
  platoon: Platoon;
  /** Primary vacation shift dates. Their exemption windows are ignored when scoring damage. */
  vacationShifts: readonly string[];
  /** Segment numbers in the primary plan. */
  segments: readonly number[];
  targets: readonly Target[];
  commuter: boolean;
  flights: FlightOptions;
  considerHolidays: boolean;
  /** Omitted or "none" leaves the ranking unchanged. */
  workStretch?: WorkStretch;
}

const PLANNING = new Set<string>(PLANNING_HOLIDAY_IDS);

/**
 * Rank the 18 platoon codes from most preferred to work to least.
 *
 * Between-shift codes come first. Those days are a single off day between two
 * shifts, so they never form a home block unless the whole segment is taken
 * (and then the date is inside the vacation exemption). Within that group,
 * codes that sit in an earlier selected segment come first, and a code that
 * is not itself a target date comes before its partner that is.
 *
 * The other codes are ordered by how much a live (not vacation-exempt)
 * occurrence hurts: a planning holiday, then a Need, then a Want, then
 * collateral damage to an off block, then a plain middle-of-break split.
 * FLSA day breaks ties.
 */
export function rankCodes(input: RankInput): RankedCode[] {
  const codes = allCodes(input.platoon);
  const exempt = exemptionDates(input.platoon, input.vacationShifts, input.segments);
  const targets = input.targets;
  const targetByDate = new Map(targets.map((target) => [target.date, target]));
  const base = coveredDates(input.platoon, input.vacationShifts, input.commuter, input.flights);
  const valued = new Set([...base].filter((iso) => targetByDate.has(iso)));

  const scored = codes.map((code) => {
    const occurrences = datesForCode(code);
    const between = occurrences.length > 0 && isBetweenShift(input.platoon, occurrences[0]);
    const live = occurrences.filter((iso) => !exempt.has(iso));
    if (between) {
      const group = betweenGroup(input.platoon, occurrences, input.segments);
      const onTarget = occurrences.some((iso) => targetByDate.has(iso)) ? 1 : 0;
      // Stay under 1000 so every between-shift code sorts ahead of break codes.
      const score = group * 10 + onTarget + flsaDayOfCode(code) / 100;
      return {
        code,
        between: true,
        score,
        reason: betweenReason(input.platoon, occurrences, input.segments, targetByDate),
      };
    }
    const damage = breakDamage({
      code,
      live,
      targetByDate,
      valued,
      base,
      input,
      considerHolidays: input.considerHolidays,
    });
    return {
      code,
      between: false,
      score: 1_000 + damage.penalty * 100 + flsaDayOfCode(code) / 100,
      reason: damage.reason,
    };
  });

  const limit = stretchShiftLimit(input.workStretch);
  const stretch = limit
    ? new Map(
        scored.map((item) => {
          const run = workRuns({
            platoon: input.platoon,
            code: item.code,
            vacationShifts: input.vacationShifts,
            exempt,
          });
          return [item.code, { ...run, violations: countViolations(run.runs, limit), note: stretchNote(run.runs, limit) }] as const;
        }),
      )
    : null;
  scored.sort((a, b) => {
    if (stretch) {
      const left = stretch.get(a.code)!;
      const right = stretch.get(b.code)!;
      const over = (left.violations > 0 ? 1 : 0) - (right.violations > 0 ? 1 : 0);
      if (over !== 0) return over;
      if (left.violations > 0 && left.violations !== right.violations) return left.violations - right.violations;
      if (left.violations > 0 && left.longest !== right.longest) return left.longest - right.longest;
    }
    return a.score - b.score || a.code.localeCompare(b.code);
  });
  if (stretch) {
    for (const item of scored) item.reason = `${item.reason} ${stretch.get(item.code)!.note}`;
  }
  return scored.map((item, index) => ({
    code: item.code,
    rank: index + 1,
    score: item.score,
    between: item.between,
    reason: item.reason,
  }));
}

function betweenGroup(platoon: Platoon, occurrences: string[], segments: readonly number[]): number {
  const selected = new Set(segments);
  let best = 99;
  for (const iso of occurrences) {
    const item = segmentForBetween(platoon, iso);
    if (item && selected.has(item.number)) best = Math.min(best, item.number);
  }
  return best;
}

function betweenReason(
  platoon: Platoon,
  occurrences: string[],
  segments: readonly number[],
  targetByDate: Map<string, Target>,
): string {
  const selected = new Set(segments);
  const inside = occurrences
    .map((iso) => ({ iso, segment: segmentForBetween(platoon, iso) }))
    .filter((item) => item.segment && selected.has(item.segment.number));
  const targetHits = occurrences.filter((iso) => targetByDate.has(iso));
  const lead = "Between-shift code: one off day between two shifts, so it does not make a home block on its own.";
  if (inside.length) {
    const numbers = [...new Set(inside.map((item) => item.segment!.number))].sort((a, b) => a - b);
    const labels = targetHits.map((iso) => `${friendlyShort(iso)} ${priorityName(targetByDate.get(iso)!)}`);
    const joined = labels.length < 2 ? labels[0] ?? "" : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
    const targetNote = labels.length
      ? ` ${joined} ${labels.length === 1 ? "falls" : "fall"} on this code and ${labels.length === 1 ? "is" : "are"} exempt if that pick is awarded.`
      : " None of your target dates fall on it.";
    return `${lead} It sits in segment ${numbers.join(" and ")}.${targetNote} Prefer to be assigned this code.`;
  }
  return `${lead} It is outside your selected segments, and working it gives up a day you would not have spent at home.`;
}

interface DamageInput {
  code: string;
  live: string[];
  targetByDate: Map<string, Target>;
  valued: Set<string>;
  base: Set<string>;
  input: RankInput;
  considerHolidays: boolean;
}

function breakDamage(args: DamageInput): { penalty: number; reason: string } {
  const { live, targetByDate, considerHolidays } = args;
  let penalty = 0;
  let holiday: { name: string; date: string; severity: number } | null = null;
  let direct: { date: string; label: string; weight: number } | null = null;
  let collateral: { date: string; lost: string; priority: string } | null = null;

  for (const iso of live) {
    if (considerHolidays) {
      const day = holidayOn(iso);
      if (day && PLANNING.has(day.id) && day.severity > (holiday?.severity ?? 0)) {
        holiday = { name: day.name, date: iso, severity: day.severity };
        penalty = Math.max(penalty, day.severity);
      }
    }
    const target = targetByDate.get(iso);
    if (target) {
      const weight = target.priority === "need" ? 60 : 20;
      if (!direct || weight > direct.weight) direct = { date: iso, label: priorityName(target), weight };
      penalty = Math.max(penalty, weight);
    }
    const lost = collateralLoss(args, iso);
    if (lost) {
      const weight = lost.priority === "need" ? 40 : 18;
      if (!collateral || weight > 30) collateral = { date: iso, lost: lost.date, priority: priorityName(lost) };
      penalty = Math.max(penalty, weight);
    }
  }

  const sample = live[0] ?? datesForCode(args.code)[0];
  const index = sample ? breakIndex(args.input.platoon, sample) : null;
  const middle = index === 1 || index === 2;
  if (penalty === 0 && middle) penalty = 8;

  const bits: string[] = [];
  if (holiday) bits.push(`Includes ${holiday.name} (${friendlyShort(holiday.date)}), a day worth keeping off.`);
  if (direct) bits.push(`Lands on ${friendlyShort(direct.date)} (${direct.label}) outside a vacation exemption.`);
  if (collateral) bits.push(`Working ${friendlyShort(collateral.date)} splits an off block and drops ${friendlyShort(collateral.lost)} ${collateral.priority}.`);
  if (!bits.length && middle) {
    bits.push("Middle of a 4-day. Working it cuts it into pieces shorter than 3 days, so the home block disappears.");
  }
  if (!bits.length) {
    const edge = index === 0 ? "first" : index === 3 ? "last" : "edge";
    bits.push(
      `${edge === "first" ? "First" : edge === "last" ? "Last" : "Edge"} day of a 4-day. Working it shortens it from 4 days to 3, which still counts as home when the first and last days count. No live date hits a target or a planning holiday.`,
    );
  }
  if (holiday && (holiday.severity >= 90 || direct?.weight === 100)) {
    bits.push("Ranked toward the bottom so it is the code you would least like assigned.");
  }
  return { penalty, reason: bits.join(" ") };
}

function priorityName(target: Target): "[Need]" | "[Want]" {
  return priorityPlain(target.priority);
}

function collateralLoss(args: DamageInput, iso: string): Target | null {
  const next = coveredWithout(args.input.platoon, args.input.vacationShifts, [iso], args.input.commuter, args.input.flights);
  for (const day of args.valued) {
    if (day === iso) continue;
    if (args.base.has(day) && !next.has(day)) {
      const target = args.targetByDate.get(day);
      if (target) return target;
    }
  }
  return null;
}

/**
 * Segment exemption is 4 days before the segment through 4 days after.
 * An individual vacation shift exempts the day before and the day after.
 */
export function exemptionDates(platoon: Platoon, vacationShifts: readonly string[], segments: readonly number[]): Set<string> {
  const exempt = new Set<string>();
  const shiftSet = new Set(vacationShifts);
  for (const number of segments) {
    const item = segment(platoon, number);
    let cursor = add(item.start, -4);
    const end = add(item.end, 4);
    while (cursor <= end) {
      exempt.add(cursor);
      cursor = add(cursor, 1);
    }
    for (const shift of item.shifts) shiftSet.delete(shift);
  }
  for (const shift of shiftSet) {
    exempt.add(add(shift, -1));
    exempt.add(shift);
    exempt.add(add(shift, 1));
  }
  return exempt;
}

function add(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function holidayNamesInRanking(): string[] {
  return HOLIDAYS_2027.filter((holiday) => PLANNING.has(holiday.id)).map((holiday) => holiday.name);
}
