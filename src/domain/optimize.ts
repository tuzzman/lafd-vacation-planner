import { addDays, cmp, friendly, friendlyShort } from "./dates";
import { breakIndex, isBetweenShift, isWorkday, shiftRole, type Platoon, type ShiftRole } from "./cycle";
import { coveredDates, type FlightOptions } from "./home";
import { workedPlanningHolidays } from "./holidays";
import { segment, segmentForBetween, segmentForShift, SEGMENT_DAY_COST, SHIFT_DAY_COST, type VacationSegment } from "./segments";
import { priorityPlain } from "./priorityLabel";
import { normalizeRanked, type RankedSegment } from "./rankedSegments";
import type { Priority, Rules, Target } from "./types";

export const MAX_ROUNDS = 6;

export interface PlanInput {
  platoon: Platoon;
  budget: number;
  targets: Target[];
  /** Member-ranked segments. Empty keeps the date-only planner. */
  segments?: RankedSegment[];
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
  priority: Priority;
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
  needs: { covered: number; total: number };
  wants: { covered: number; total: number };
  uncovered: CoverageRow[];
  notes: string[];
}

type Tier = Priority | "holiday";

interface PlanTarget {
  date: string;
  label: string;
  tier: Tier;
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
  const ranked = normalizeRanked(input.segments);
  if (ranked.length === 0) return buildPlanFromDates(input);
  return buildPlanFromRanked(input, ranked);
}

function buildPlanFromDates(input: PlanInput): PlanResult {
  const notes: string[] = [];
  const commuter = input.rules.commuterHomeModel;
  const flights = input.flights;
  const targets = mergeHolidayTargets(input);
  const natural = coveredDates(input.platoon, [], commuter, flights);

  const forced: Option[] = [];
  const forcedIds = new Set<string>();
  for (const target of targets.filter((item) => item.tier === "need")) {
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
    notes.push(`The segments for ${priorityPlain("need")} dates do not all fit in the day budget and the six NSS rounds. The ones that cover the most ${priorityPlain("need")} dates were kept.`);
  }

  const baseShifts = forcedFit.flatMap((option) => option.shifts);
  const baseCovered = coveredDates(input.platoon, baseShifts, commuter, flights);
  const openTargets = targets.filter((target) => !baseCovered.has(target.date));

  const candidates = candidatesFor(input, openTargets, new Set(forcedFit.map((option) => option.id)));
  const chosen = search(input, candidates, baseShifts, input.budget - forcedDays, MAX_ROUNDS - forcedFit.length, targets, commuter, flights);

  const primaryOptions = [...forcedFit, ...chosen];
  const primaryShifts = primaryOptions.flatMap((option) => option.shifts);
  const primaryCovered = coveredDates(input.platoon, primaryShifts, commuter, flights);
  const stillOpen = targets.filter((target) => !primaryCovered.has(target.date) && target.tier !== "holiday");

  const backups = backupOptions(input, stillOpen, new Set(primaryOptions.map((option) => option.id)));

  const primaryPicks = toPicks(primaryOptions, "primary", input, targets, commuter, flights);
  const backupPicks = toPicks(backups, "backup", input, targets, commuter, flights, primaryShifts);
  const picks = [...primaryPicks, ...backupPicks];

  const coverage = targets
    .filter((target) => target.tier !== "holiday")
    .map((target) => ({
      date: target.date,
      label: target.label,
      priority: target.tier as Priority,
      covered: primaryCovered.has(target.date),
      natural: natural.has(target.date),
    }))
    .sort((a, b) => cmp(a.date, b.date));

  const count = (priority: Priority) => {
    const rows = coverage.filter((row) => row.priority === priority);
    return { covered: rows.filter((row) => row.covered).length, total: rows.length };
  };
  const needs = count("need");
  const wants = count("want");
  const uncovered = coverage.filter((row) => !row.covered);

  if (input.budget <= 0) notes.push("Set a vacation-day balance above zero to build a plan.");
  if (!coverage.length) notes.push(`Mark dates on the Dates screen as ${priorityPlain("need")} or ${priorityPlain("want")}. Worked holidays are light extras and never take the place of either label.`);
  if (uncovered.some((row) => row.priority === "need")) {
    notes.push(`Still open ${priorityPlain("need")} dates: ${uncovered.filter((row) => row.priority === "need").map((row) => friendlyShort(row.date)).join(", ")}.`);
  }
  notes.push(
    `${priorityPlain("need")} covered ${needs.covered}/${needs.total}. ${priorityPlain("want")} covered ${wants.covered}/${wants.total}. A ${priorityPlain("need")} date is never dropped to cover ${priorityPlain("want")} dates.`,
  );
  notes.push(
    "NSS awards one choice per round. With all six rounds open you receive master-list items 1 through 6, which are the picks sized to the day budget. Later items are substitutes if an earlier choice is gone.",
  );

  return {
    picks,
    primary: primaryPicks,
    backups: backupPicks,
    daysUsed: sumCost(primaryOptions),
    budget: input.budget,
    coverage,
    needs,
    wants,
    uncovered,
    notes,
  };
}

function mergeHolidayTargets(input: PlanInput): PlanTarget[] {
  const targets: PlanTarget[] = input.targets.map((target) => ({
    date: target.date,
    label: target.label,
    tier: target.priority,
  }));
  if (!input.rules.considerHolidays) return targets;
  const have = new Set(targets.map((target) => target.date));
  for (const holiday of workedPlanningHolidays(input.platoon)) {
    if (have.has(holiday.holiday.date)) continue;
    targets.push({ date: holiday.holiday.date, label: holiday.holiday.name, tier: "holiday" });
  }
  return targets;
}

function forcedOption(input: PlanInput, target: PlanTarget): Option | null {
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

function packForced(options: Option[], targets: PlanTarget[], budget: number, roundLimit = MAX_ROUNDS): Option[] {
  const needs = new Set(targets.filter((target) => target.tier === "need").map((target) => target.date));
  const value = (option: Option) => option.shifts.filter((iso) => needs.has(iso)).length + option.shifts.filter((iso) => needs.has(addDays(iso, 1)) || needs.has(addDays(iso, -1))).length;
  const ranked = [...options].sort((a, b) => value(b) - value(a) || a.serves.localeCompare(b.serves));
  const kept: Option[] = [];
  let days = 0;
  for (const option of ranked) {
    if (kept.length >= roundLimit) break;
    if (days + option.dayCost > budget) continue;
    kept.push(option);
    days += option.dayCost;
  }
  return kept;
}

function candidatesFor(input: PlanInput, uncovered: PlanTarget[], skip: Set<string>): Option[] {
  const byId = new Map<string, Option>();
  const add = (option: Option | null) => {
    if (!option || skip.has(option.id) || byId.has(option.id)) return;
    byId.set(option.id, option);
  };
  for (const target of uncovered) {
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

function optionsCovering(input: PlanInput, target: PlanTarget, allowMiddle: boolean): Option[] {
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

function backupOptions(input: PlanInput, open: PlanTarget[], skip: Set<string>): Option[] {
  const byId = new Map<string, Option>();
  const tierOf = new Map(open.map((target) => [target.date, target.tier]));
  const rankedTargets = [...open].sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || a.date.localeCompare(b.date));
  for (const target of rankedTargets) {
    const choices = optionsCovering(input, target, true).sort((a, b) => roleRank(a.shiftRole) - roleRank(b.shiftRole) || a.id.localeCompare(b.id));
    const best = choices.find((option) => !skip.has(option.id) && !byId.has(option.id));
    if (best) byId.set(best.id, best);
  }
  return [...byId.values()].sort((a, b) => {
    const tier = tierRank(tierOf.get(a.serves) ?? "want") - tierRank(tierOf.get(b.serves) ?? "want");
    if (tier !== 0) return tier;
    const role = roleRank(a.shiftRole) - roleRank(b.shiftRole);
    if (role !== 0) return role;
    return a.serves.localeCompare(b.serves);
  });
}

function tierRank(tier: Tier): number {
  if (tier === "need") return 0;
  if (tier === "want") return 1;
  return 2;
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
  targets: PlanTarget[],
  commuter: boolean,
  flights: FlightOptions,
): Option[] {
  if (dayBudget <= 0 || pickBudget <= 0 || candidates.length === 0) return [];
  let bestNeeds = -1;
  let bestWants = -1;
  let bestHolidays = -1;
  let bestKey = "\uffff";
  let bestDays = Number.POSITIVE_INFINITY;
  let bestIds = "\uffff";
  let bestChosen: number[] = [];

  const consider = (chosen: number[], shifts: string[]) => {
    const covered = coveredDates(input.platoon, shifts, commuter, flights);
    let needs = 0;
    let wants = 0;
    let holidays = 0;
    const hit: string[] = [];
    for (const target of targets) {
      if (!covered.has(target.date)) continue;
      if (target.tier === "need") needs += 1;
      else if (target.tier === "want") wants += 1;
      else holidays += 1;
      if (target.tier !== "holiday") hit.push(target.date);
    }
    hit.sort();
    const key = hit.join(",");
    const days = chosen.reduce((sum, index) => sum + candidates[index].dayCost, 0);
    const ids = chosen.map((index) => candidates[index].id).sort().join(",");
    const better =
      needs > bestNeeds ||
      (needs === bestNeeds && wants > bestWants) ||
      (needs === bestNeeds && wants === bestWants && holidays > bestHolidays) ||
      (needs === bestNeeds && wants === bestWants && holidays === bestHolidays && key < bestKey) ||
      (needs === bestNeeds && wants === bestWants && holidays === bestHolidays && key === bestKey && days < bestDays) ||
      (needs === bestNeeds && wants === bestWants && holidays === bestHolidays && key === bestKey && days === bestDays && ids < bestIds);
    if (better) {
      bestNeeds = needs;
      bestWants = wants;
      bestHolidays = holidays;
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
  targets: PlanTarget[],
  commuter: boolean,
  flights: FlightOptions,
  already: string[] = [],
  preserveOrder = false,
): PlanPick[] {
  const segments = options.filter((option) => option.kind === "segment").sort((a, b) => (a.segment?.number ?? 0) - (b.segment?.number ?? 0));
  const shifts = options.filter((option) => option.kind === "shift").sort((a, b) => a.shifts[0].localeCompare(b.shifts[0]));
  // Backups stay in preference order (a break-tied shift ahead of a middle shift).
  const ordered = role === "backup" || preserveOrder ? options : [...segments, ...shifts];
  const running = already.slice();
  return ordered.map((option) => {
    const before = coveredDates(input.platoon, running, commuter, flights);
    running.push(...option.shifts);
    const after = coveredDates(input.platoon, running, commuter, flights);
    const covers = targets
      .filter((target) => target.tier !== "holiday" && !before.has(target.date) && after.has(target.date))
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

function rankedOption(platoon: Platoon, item: RankedSegment): Option {
  return segmentOption(segment(platoon, item.number), `ranked:${item.number}`);
}

function orderDatePicks(options: Option[]): Option[] {
  const segments = options.filter((option) => option.kind === "segment").sort((a, b) => (a.segment?.number ?? 0) - (b.segment?.number ?? 0));
  const shifts = options.filter((option) => option.kind === "shift").sort((a, b) => a.shifts[0].localeCompare(b.shifts[0]));
  return [...segments, ...shifts];
}

/** Date-derived picks for the requested tiers, using only the rounds and days still open. */
function dateDerived(input: PlanInput, placed: Option[], skip: Set<string>, tiers: Tier[]): Option[] {
  const roundsLeft = MAX_ROUNDS - placed.length;
  const daysLeft = input.budget - sumCost(placed);
  if (roundsLeft <= 0 || daysLeft <= 0) return [];
  const tierSet = new Set(tiers);
  const wantHolidays = tierSet.has("holiday") && input.rules.considerHolidays;
  const targets = mergeHolidayTargets({
    ...input,
    rules: { ...input.rules, considerHolidays: wantHolidays },
  }).filter((target) => tierSet.has(target.tier));
  const commuter = input.rules.commuterHomeModel;
  const flights = input.flights;
  const natural = coveredDates(input.platoon, [], commuter, flights);
  const forced: Option[] = [];
  if (tierSet.has("need")) {
    for (const target of targets.filter((item) => item.tier === "need")) {
      if (natural.has(target.date)) continue;
      const option = forcedOption(input, target);
      if (option && !skip.has(option.id) && !forced.some((item) => item.id === option.id)) forced.push(option);
    }
  }
  let forcedFit = forced;
  if (sumCost(forced) > daysLeft || forced.length > roundsLeft) {
    forcedFit = packForced(forced, targets, daysLeft, roundsLeft);
  }
  const baseShifts = [...placed, ...forcedFit].flatMap((option) => option.shifts);
  const blocked = new Set([...skip, ...forcedFit.map((option) => option.id)]);
  const baseCovered = coveredDates(input.platoon, baseShifts, commuter, flights);
  const openTargets = targets.filter((target) => !baseCovered.has(target.date));
  const candidates = candidatesFor(input, openTargets, blocked);
  const chosen = search(
    input,
    candidates,
    baseShifts,
    daysLeft - sumCost(forcedFit),
    roundsLeft - forcedFit.length,
    targets,
    commuter,
    flights,
  );
  return orderDatePicks([...forcedFit, ...chosen]);
}

/**
 * Ranked Needs, then date-derived Needs, then ranked Wants, then date-derived Wants.
 * A segment number is used at most once. Overflow becomes a substitute.
 */
function buildPlanFromRanked(input: PlanInput, ranked: RankedSegment[]): PlanResult {
  const notes: string[] = [];
  const commuter = input.rules.commuterHomeModel;
  const flights = input.flights;
  const targets = mergeHolidayTargets(input);
  const natural = coveredDates(input.platoon, [], commuter, flights);
  const placed: Option[] = [];
  const skip = new Set<string>();
  const overflow: Option[] = [];

  const takeRanked = (item: RankedSegment) => {
    const option = rankedOption(input.platoon, item);
    if (skip.has(option.id)) return;
    const roundsLeft = MAX_ROUNDS - placed.length;
    const daysLeft = input.budget - sumCost(placed);
    if (roundsLeft <= 0 || daysLeft < option.dayCost) {
      overflow.push(option);
      skip.add(option.id);
      return;
    }
    placed.push(option);
    skip.add(option.id);
  };

  for (const item of ranked.filter((entry) => entry.priority === "need")) takeRanked(item);
  for (const option of dateDerived(input, placed, skip, ["need"])) {
    if (skip.has(option.id)) continue;
    placed.push(option);
    skip.add(option.id);
  }
  for (const item of ranked.filter((entry) => entry.priority === "want")) takeRanked(item);
  for (const option of dateDerived(input, placed, skip, ["want", "holiday"])) {
    if (skip.has(option.id)) continue;
    placed.push(option);
    skip.add(option.id);
  }

  const primaryShifts = placed.flatMap((option) => option.shifts);
  const primaryCovered = coveredDates(input.platoon, primaryShifts, commuter, flights);
  const stillOpen = targets.filter((target) => !primaryCovered.has(target.date) && target.tier !== "holiday");
  const extraBackups = backupOptions(input, stillOpen, skip);
  const backups = [...overflow, ...extraBackups.filter((option) => !skip.has(option.id))];

  const primaryPicks = toPicks(placed, "primary", input, targets, commuter, flights, [], true);
  const backupPicks = toPicks(backups, "backup", input, targets, commuter, flights, primaryShifts);
  const picks = [...primaryPicks, ...backupPicks];

  const coverage = targets
    .filter((target) => target.tier !== "holiday")
    .map((target) => ({
      date: target.date,
      label: target.label,
      priority: target.tier as Priority,
      covered: primaryCovered.has(target.date),
      natural: natural.has(target.date),
    }))
    .sort((a, b) => cmp(a.date, b.date));
  const count = (priority: Priority) => {
    const rows = coverage.filter((row) => row.priority === priority);
    return { covered: rows.filter((row) => row.covered).length, total: rows.length };
  };
  const needs = count("need");
  const wants = count("want");
  const uncovered = coverage.filter((row) => !row.covered);

  notes.push(`Ranked segments are placed in your order: ${priorityPlain("need")} segments first, then segments chosen from dates, then ${priorityPlain("want")} segments.`);
  if (overflow.length) {
    notes.push(`Some ranked segments do not fit in the day balance or the six NSS rounds. They are listed after line 6 as substitutes.`);
  }
  if (input.budget <= 0) notes.push("Set a vacation-day balance above zero to build a plan.");
  if (!coverage.length) notes.push(`Your ranked segments are in the plan. Mark dates too if you have specific days off.`);
  if (uncovered.some((row) => row.priority === "need")) {
    notes.push(`Still open ${priorityPlain("need")} dates: ${uncovered.filter((row) => row.priority === "need").map((row) => friendlyShort(row.date)).join(", ")}.`);
  }
  notes.push(
    `${priorityPlain("need")} covered ${needs.covered}/${needs.total}. ${priorityPlain("want")} covered ${wants.covered}/${wants.total}. A ${priorityPlain("need")} date is never dropped to cover ${priorityPlain("want")} dates.`,
  );
  notes.push(
    "NSS awards one choice per round. With all six rounds open you receive master-list items 1 through 6, which are the picks sized to the day budget. Later items are substitutes if an earlier choice is gone.",
  );

  return {
    picks,
    primary: primaryPicks,
    backups: backupPicks,
    daysUsed: sumCost(placed),
    budget: input.budget,
    coverage,
    needs,
    wants,
    uncovered,
    notes,
  };
}
