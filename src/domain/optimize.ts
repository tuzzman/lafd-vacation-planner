import { addDays, cmp, friendly, friendlyShort } from "./dates";
import { breakIndex, isBetweenShift, isWorkday, shiftRole, type Platoon, type ShiftRole } from "./cycle";
import { coveredDates, type FlightOptions } from "./home";
import { workedPlanningHolidays } from "./holidays";
import { segment, segmentForBetween, segmentForShift, SEGMENT_DAY_COST, SHIFT_DAY_COST, type VacationSegment } from "./segments";
import { HOLIDAY_WEIGHT, type Rules, type Target } from "./types";

export const MAX_ROUNDS = 6;

export interface PlanInput {
  platoon: Platoon;
  budget: number;
  targets: Target[];
  rules: Rules;
  flights: FlightOptions;
}

export interface PlanPick {
  id: string;
  kind: "segment" | "shift";
  role: "primary" | "backup";
  dayCost: number;
  segment?: number;
  /** Inclusive segment range, for display. */
  segmentStart?: string;
  segmentEnd?: string;
  /** The 24-hour shift date, or the three segment shifts. */
  shifts: string[];
  shiftRole?: ShiftRole;
  /** Target dates this pick adds, given the picks ahead of it. */
  covers: string[];
  line: "Segment #1" | "Frag. Day (24/12)";
  /** What to type or select on that NSS line. */
  entry: string;
  note: string;
}

export interface CoverageRow {
  date: string;
  label: string;
  kind: Target["kind"];
  tag: Target["tag"];
  weight: number;
  covered: boolean;
  natural: boolean;
}

export interface PlanResult {
  picks: PlanPick[];
  primary: PlanPick[];
  backups: PlanPick[];
  daysUsed: number;
  budget: number;
  coverage: CoverageRow[];
  homeGames: { covered: number; total: number };
  awayGames: { covered: number; total: number };
  allTargets: { covered: number; total: number };
  notes: string[];
}

interface Option {
  id: string;
  kind: "segment" | "shift";
  dayCost: number;
  shifts: string[];
  segment?: VacationSegment;
  shiftRole?: ShiftRole;
  /** Target this option was generated to cover. */
  serves: string;
}

export function buildPlan(input: PlanInput): PlanResult {
  const notes: string[] = [];
  const commuter = input.rules.commuterHomeModel;
  const flights = input.flights;
  const targets = mergeHolidayTargets(input);
  const natural = coveredDates(input.platoon, [], commuter, flights);

  const forced: Option[] = [];
  const forcedIds = new Set<string>();
  for (const target of targets.filter((item) => item.kind === "must")) {
    if (natural.has(target.date)) continue;
    const option = forcedOption(input, target);
    if (option && !forcedIds.has(option.id)) {
      forced.push(option);
      forcedIds.add(option.id);
    }
  }

  let forcedFit = forced;
  let forcedDays = sumCost(forced);
  if (forcedDays > input.budget || forced.length > MAX_ROUNDS) {
    forcedFit = packForced(forced, targets, input.budget);
    forcedDays = sumCost(forcedFit);
    notes.push("The must-have segments do not all fit in the day budget and the six NSS rounds. The highest-weight ones that fit were kept.");
  }

  const baseShifts = forcedFit.flatMap((option) => option.shifts);
  const baseCovered = coveredDates(input.platoon, baseShifts, commuter, flights);
  const uncovered = targets.filter((target) => !baseCovered.has(target.date));

  const candidates = candidatesFor(input, uncovered, new Set(forcedFit.map((option) => option.id)));
  const chosen = search(input, candidates, baseShifts, input.budget - forcedDays, MAX_ROUNDS - forcedFit.length, targets, commuter, flights);

  const primaryOptions = [...forcedFit, ...chosen];
  const primaryShifts = primaryOptions.flatMap((option) => option.shifts);
  const primaryCovered = coveredDates(input.platoon, primaryShifts, commuter, flights);
  // Soft holiday extras fill leftover budget inside the search. They are not backups.
  const stillOpen = targets.filter((target) => !primaryCovered.has(target.date) && target.weight > HOLIDAY_WEIGHT);

  const backups = backupOptions(input, stillOpen, new Set(primaryOptions.map((option) => option.id)));

  const primaryPicks = toPicks(primaryOptions, "primary", input, targets, commuter, flights);
  const backupPicks = toPicks(backups, "backup", input, targets, commuter, flights, primaryShifts);
  const picks = [...primaryPicks, ...backupPicks];

  const coverage = targets
    .filter((target) => target.weight >= HOLIDAY_WEIGHT)
    .map((target) => ({
      date: target.date,
      label: target.label,
      kind: target.kind,
      tag: target.tag,
      weight: target.weight,
      covered: primaryCovered.has(target.date),
      natural: natural.has(target.date),
    }))
    .sort((a, b) => cmp(a.date, b.date));

  const count = (tag: Target["tag"]) => {
    const rows = coverage.filter((row) => row.tag === tag);
    return { covered: rows.filter((row) => row.covered).length, total: rows.length };
  };

  if (input.budget <= 0) notes.push("Set a vacation-day balance above zero to build a plan.");
  if (targets.filter((target) => target.kind === "must" || target.tag !== "other" || target.weight > HOLIDAY_WEIGHT).length === 0) {
    notes.push("Mark must-haves and nice-to-haves on the Dates tab. Worked holidays are included only as light extras.");
  }
  const missedMust = coverage.filter((row) => row.kind === "must" && !row.covered);
  if (missedMust.length) {
    notes.push(`Still short of must-haves: ${missedMust.map((row) => friendlyShort(row.date)).join(", ")}. Raise the day balance or drop a lower must-have.`);
  }
  notes.push(
    "NSS awards one choice per round. With all six rounds open you receive master-list items 1 through 6, which are the picks sized to the day budget. Later items are substitutes if an earlier choice is gone.",
  );

  const userTargets = coverage.filter((row) => row.weight > HOLIDAY_WEIGHT || row.kind === "must");
  return {
    picks,
    primary: primaryPicks,
    backups: backupPicks,
    daysUsed: sumCost(primaryOptions),
    budget: input.budget,
    coverage,
    homeGames: count("home"),
    awayGames: count("away"),
    allTargets: {
      covered: userTargets.filter((row) => row.covered).length,
      total: userTargets.length,
    },
    notes,
  };
}

function mergeHolidayTargets(input: PlanInput): Target[] {
  const targets = input.targets.map((target) => ({ ...target }));
  if (!input.rules.considerHolidays) return targets;
  const have = new Set(targets.map((target) => target.date));
  for (const holiday of workedPlanningHolidays(input.platoon)) {
    if (have.has(holiday.holiday.date)) continue;
    targets.push({
      date: holiday.holiday.date,
      kind: "nice",
      weight: HOLIDAY_WEIGHT,
      label: holiday.holiday.name,
      tag: "other",
    });
  }
  return targets;
}

function forcedOption(input: PlanInput, target: Target): Option | null {
  const { platoon, rules } = input;
  if (rules.betweenShiftTakesSegment && isBetweenShift(platoon, target.date)) {
    const item = segmentForBetween(platoon, target.date);
    if (item) return segmentOption(item, target.date);
  }
  if (
    rules.preferShiftTiedToBreak &&
    rules.commuterHomeModel &&
    isWorkday(platoon, target.date) &&
    shiftRole(platoon, target.date) === "middle"
  ) {
    const item = segmentForShift(platoon, target.date);
    if (item) return segmentOption(item, target.date);
  }
  return null;
}

function packForced(options: Option[], targets: Target[], budget: number): Option[] {
  const weight = new Map<string, number>();
  for (const target of targets) weight.set(target.date, (weight.get(target.date) ?? 0) + (target.kind === "must" ? 1_000_000 : target.weight));
  const ranked = [...options].sort((a, b) => (weight.get(b.serves) ?? 0) - (weight.get(a.serves) ?? 0) || a.serves.localeCompare(b.serves));
  const kept: Option[] = [];
  let days = 0;
  for (const option of ranked) {
    if (kept.length >= MAX_ROUNDS) break;
    if (days + option.dayCost > budget) continue;
    kept.push(option);
    days += option.dayCost;
  }
  return kept;
}

function candidatesFor(input: PlanInput, uncovered: Target[], skip: Set<string>): Option[] {
  const byId = new Map<string, Option>();
  const add = (option: Option | null) => {
    if (!option || skip.has(option.id) || byId.has(option.id)) return;
    byId.set(option.id, option);
  };
  for (const target of uncovered) {
    if (target.weight <= 0) continue;
    for (const option of optionsCovering(input, target, false)) add(option);
  }
  // A segment that sweeps up two or more remaining targets can beat two separate shifts.
  const interesting = new Set(uncovered.map((target) => target.date));
  for (let number = 1; number <= 41; number += 1) {
    const item = segment(input.platoon, number);
    const hits = item.shifts.filter((iso) => interesting.has(iso)).length
      + item.between.filter((iso) => interesting.has(iso)).length;
    if (hits >= 2) add(segmentOption(item, item.shifts.find((iso) => interesting.has(iso)) ?? item.start));
  }
  return [...byId.values()].sort((a, b) => a.serves.localeCompare(b.serves) || a.id.localeCompare(b.id));
}

function optionsCovering(input: PlanInput, target: Target, allowMiddle: boolean): Option[] {
  const { platoon, rules } = input;
  const out: Option[] = [];
  if (isWorkday(platoon, target.date)) {
    const role = shiftRole(platoon, target.date);
    if (role && (allowMiddle || !rules.preferShiftTiedToBreak || role !== "middle")) {
      out.push(shiftOption(target.date, role, target.date));
    }
    return out;
  }
  if (isBetweenShift(platoon, target.date)) {
    for (const step of [-1, 1] as const) {
      const neighbor = addDays(target.date, step);
      if (!isWorkday(platoon, neighbor)) continue;
      const role = shiftRole(platoon, neighbor);
      if (!role) continue;
      if (!allowMiddle && rules.preferShiftTiedToBreak && role === "middle") continue;
      out.push(shiftOption(neighbor, role, target.date));
    }
    return out;
  }
  // Off day inside a break that the flight options do not count. Extend that break.
  const extension = breakExtension(platoon, target.date);
  if (extension && (allowMiddle || !rules.preferShiftTiedToBreak || extension.role !== "middle")) {
    out.push(shiftOption(extension.date, extension.role, target.date));
  }
  return out;
}

function breakExtension(platoon: Platoon, iso: string): { date: string; role: ShiftRole } | null {
  const index = breakIndex(platoon, iso);
  if (index === null) return null;
  const step = index <= 1 ? -1 : 1;
  let cursor = iso;
  for (let guard = 0; guard < 8; guard += 1) {
    cursor = addDays(cursor, step);
    if (isWorkday(platoon, cursor)) {
      const role = shiftRole(platoon, cursor);
      return role ? { date: cursor, role } : null;
    }
  }
  return null;
}

function backupOptions(input: PlanInput, open: Target[], skip: Set<string>): Option[] {
  const byId = new Map<string, Option>();
  const weightOf = new Map(open.map((target) => [target.date, target.weight]));
  const rankedTargets = [...open].sort((a, b) => b.weight - a.weight || a.date.localeCompare(b.date));
  for (const target of rankedTargets) {
    const choices = optionsCovering(input, target, true).sort((a, b) => roleRank(a.shiftRole) - roleRank(b.shiftRole) || a.id.localeCompare(b.id));
    const best = choices.find((option) => !skip.has(option.id) && !byId.has(option.id));
    if (best) byId.set(best.id, best);
  }
  return [...byId.values()].sort((a, b) => {
    const wa = weightOf.get(a.serves) ?? 0;
    const wb = weightOf.get(b.serves) ?? 0;
    if (wa !== wb) return wb - wa;
    const role = roleRank(a.shiftRole) - roleRank(b.shiftRole);
    if (role !== 0) return role;
    return a.serves.localeCompare(b.serves);
  });
}

function roleRank(role: ShiftRole | undefined): number {
  if (role === "first" || role === "last") return 0;
  if (role === "middle") return 1;
  return 2;
}

function search(
  input: PlanInput,
  candidates: Option[],
  baseShifts: string[],
  dayBudget: number,
  pickBudget: number,
  targets: Target[],
  commuter: boolean,
  flights: FlightOptions,
): Option[] {
  if (dayBudget <= 0 || pickBudget <= 0 || candidates.length === 0) return [];
  let bestScore = -1;
  let bestKey = "\uffff";
  let bestDays = Number.POSITIVE_INFINITY;
  let bestIds = "\uffff";
  let bestChosen: number[] = [];

  const consider = (chosen: number[], shifts: string[]) => {
    const covered = coveredDates(input.platoon, shifts, commuter, flights);
    let score = 0;
    const hit: string[] = [];
    for (const target of targets) {
      if (!covered.has(target.date)) continue;
      score += target.kind === "must" ? 1_000_000 + target.weight : target.weight;
      hit.push(target.date);
    }
    hit.sort();
    const key = hit.join(",");
    const days = chosen.reduce((sum, index) => sum + candidates[index].dayCost, 0);
    const ids = chosen.map((index) => candidates[index].id).sort().join(",");
    const better =
      score > bestScore ||
      (score === bestScore && key < bestKey) ||
      (score === bestScore && key === bestKey && days < bestDays) ||
      (score === bestScore && key === bestKey && days === bestDays && ids < bestIds);
    if (better) {
      bestScore = score;
      bestKey = key;
      bestDays = days;
      bestIds = ids;
      bestChosen = chosen.slice();
    }
  };

  const walk = (index: number, days: number, picks: number, chosen: number[], shifts: string[]) => {
    if (index === candidates.length) {
      consider(chosen, shifts);
      return;
    }
    walk(index + 1, days, picks, chosen, shifts);
    const option = candidates[index];
    if (picks + 1 <= pickBudget && days + option.dayCost <= dayBudget) {
      chosen.push(index);
      const added = shifts.length;
      for (const shift of option.shifts) shifts.push(shift);
      walk(index + 1, days + option.dayCost, picks + 1, chosen, shifts);
      shifts.length = added;
      chosen.pop();
    }
  };

  walk(0, 0, 0, [], baseShifts.slice());
  return bestChosen.map((index) => candidates[index]);
}

function toPicks(
  options: Option[],
  role: "primary" | "backup",
  input: PlanInput,
  targets: Target[],
  commuter: boolean,
  flights: FlightOptions,
  already: string[] = [],
): PlanPick[] {
  const segments = options.filter((option) => option.kind === "segment").sort((a, b) => (a.segment?.number ?? 0) - (b.segment?.number ?? 0));
  const shifts = options.filter((option) => option.kind === "shift").sort((a, b) => a.shifts[0].localeCompare(b.shifts[0]));
  // Backups stay in preference order (a break-tied shift ahead of a middle shift).
  const ordered = role === "backup" ? options : [...segments, ...shifts];
  const running = already.slice();
  return ordered.map((option) => {
    const before = coveredDates(input.platoon, running, commuter, flights);
    running.push(...option.shifts);
    const after = coveredDates(input.platoon, running, commuter, flights);
    const covers = targets
      .filter((target) => !before.has(target.date) && after.has(target.date) && target.weight > HOLIDAY_WEIGHT)
      .map((target) => target.date)
      .sort();
    return describe(option, role, covers);
  });
}

function describe(option: Option, role: "primary" | "backup", covers: string[]): PlanPick {
  if (option.kind === "segment" && option.segment) {
    const item = option.segment;
    return {
      id: option.id,
      kind: "segment",
      role,
      dayCost: option.dayCost,
      segment: item.number,
      segmentStart: item.start,
      segmentEnd: item.end,
      shifts: [...item.shifts],
      covers,
      line: "Segment #1",
      entry: String(item.number),
      note: "Segment #1 only. Leave Segment #2 and the consecutive-segment lines blank so this stays a single unlinked choice.",
    };
  }
  const date = option.shifts[0];
  return {
    id: option.id,
    kind: "shift",
    role,
    dayCost: option.dayCost,
    shifts: [date],
    shiftRole: option.shiftRole,
    covers,
    line: "Frag. Day (24/12)",
    entry: `${friendly(date)} · 24 · AM/PM blank`,
    note: "Frag. Day (24/12): enter the date, choose 24, and leave AM and PM unticked. That is one unlinked 24-hour shift.",
  };
}

function segmentOption(item: VacationSegment, serves: string): Option {
  return {
    id: `segment:${item.number}`,
    kind: "segment",
    dayCost: SEGMENT_DAY_COST,
    shifts: [...item.shifts],
    segment: item,
    serves,
  };
}

function shiftOption(date: string, role: ShiftRole, serves: string): Option {
  return {
    id: `shift:${date}`,
    kind: "shift",
    dayCost: SHIFT_DAY_COST,
    shifts: [date],
    shiftRole: role,
    serves,
  };
}

function sumCost(options: Option[]): number {
  return options.reduce((sum, option) => sum + option.dayCost, 0);
}
