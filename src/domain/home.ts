import { addDays, eachDate } from "./dates";
import { isWorkday, type Platoon } from "./cycle";

export interface FlightOptions {
  /** Morning flight out after a shift: the first day of a 3+ day break counts as home. */
  flyOutMorning: boolean;
  /** Late flight back the night before the next shift: the last break day counts as home. */
  lateFlightBack: boolean;
}

export const WINDOW_START = "2026-12-01";
export const WINDOW_END = "2028-01-31";

/**
 * Days the member can count as home (commuter) or simply off (local).
 * `vacationShifts` are 24-hour shift dates taken off. A commuter only counts
 * days inside a run of 3 or more off days, trimmed by the flight options.
 */
export function coveredDates(
  platoon: Platoon,
  vacationShifts: readonly string[],
  commuter: boolean,
  flights: FlightOptions,
): Set<string> {
  const vacation = new Set(vacationShifts);
  const off = (iso: string) => vacation.has(iso) || !isWorkday(platoon, iso);
  const covered = new Set<string>();
  const days = eachDate(WINDOW_START, WINDOW_END);
  let i = 0;
  while (i < days.length) {
    if (!off(days[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < days.length && off(days[i])) i += 1;
    const end = i - 1;
    const length = end - start + 1;
    if (!commuter) {
      for (let k = start; k <= end; k += 1) covered.add(days[k]);
      continue;
    }
    if (length < 3) continue;
    const homeStart = flights.flyOutMorning ? start : start + 1;
    const homeEnd = flights.lateFlightBack ? end : end - 1;
    for (let k = homeStart; k <= homeEnd; k += 1) covered.add(days[k]);
  }
  return covered;
}

export function isCovered(
  platoon: Platoon,
  vacationShifts: readonly string[],
  iso: string,
  commuter: boolean,
  flights: FlightOptions,
): boolean {
  return coveredDates(platoon, vacationShifts, commuter, flights).has(iso);
}

/** Shift dates removed from the off pattern, used when scoring an AH code. */
export function coveredWithout(
  platoon: Platoon,
  vacationShifts: readonly string[],
  removedOffDays: readonly string[],
  commuter: boolean,
  flights: FlightOptions,
): Set<string> {
  const vacation = new Set(vacationShifts);
  const removed = new Set(removedOffDays);
  const off = (iso: string) => !removed.has(iso) && (vacation.has(iso) || !isWorkday(platoon, iso));
  const covered = new Set<string>();
  const days = eachDate(WINDOW_START, WINDOW_END);
  let i = 0;
  while (i < days.length) {
    if (!off(days[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < days.length && off(days[i])) i += 1;
    const end = i - 1;
    const length = end - start + 1;
    if (!commuter) {
      for (let k = start; k <= end; k += 1) covered.add(days[k]);
      continue;
    }
    if (length < 3) continue;
    const homeStart = flights.flyOutMorning ? start : start + 1;
    const homeEnd = flights.lateFlightBack ? end : end - 1;
    for (let k = homeStart; k <= homeEnd; k += 1) covered.add(days[k]);
  }
  return covered;
}

export function defaultFlights(commuter: boolean): FlightOptions {
  return commuter
    ? { flyOutMorning: true, lateFlightBack: true }
    : { flyOutMorning: true, lateFlightBack: true };
}

export function shiftBefore(iso: string): string {
  return addDays(iso, -1);
}
