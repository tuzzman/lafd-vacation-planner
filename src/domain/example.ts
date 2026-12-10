import type { AppState, Target } from "./types";
import { AWAY_WEIGHT, HOME_WEIGHT, MUST_WEIGHT } from "./types";

/**
 * Anonymized C-shift reference case. No name, employee id, or station.
 * Apparatus operator, 24 vacation days, commuter with both flight options.
 */
export function exampleState(): AppState {
  const must: Array<[string, string]> = [
    ["2027-02-16", "Must-have"],
    ["2027-12-25", "Christmas"],
    ["2027-10-27", "Must-have"],
    ["2027-04-20", "Must-have"],
    ["2027-08-22", "Must-have"],
  ];
  const home = ["2027-01-08", "2027-01-26", "2027-02-02", "2027-02-12", "2027-02-16", "2027-02-23", "2027-03-02"];
  const away = ["2027-01-14", "2027-01-15", "2027-01-16", "2027-01-22", "2027-01-29", "2027-02-05", "2027-02-19", "2027-02-26", "2027-03-09"];
  const targets: Target[] = [];
  const seen = new Set<string>();
  for (const [date, label] of must) {
    seen.add(date);
    const alsoHome = home.includes(date);
    targets.push({
      date,
      kind: "must",
      weight: MUST_WEIGHT + (alsoHome ? HOME_WEIGHT : 0),
      label: alsoHome ? "Must-have home game" : label,
      tag: alsoHome ? "home" : "other",
    });
  }
  for (const date of home) {
    if (seen.has(date)) continue;
    seen.add(date);
    targets.push({ date, kind: "nice", weight: HOME_WEIGHT, label: "Home game", tag: "home" });
  }
  for (const date of away) {
    if (seen.has(date)) continue;
    targets.push({ date, kind: "nice", weight: AWAY_WEIGHT, label: "Away game", tag: "away" });
  }
  targets.sort((a, b) => a.date.localeCompare(b.date));
  return {
    profile: {
      platoon: "C",
      rank: "Apparatus Operator",
      vacationDays: 24,
      seniority: null,
      travel: "commuter",
      flyOutMorning: true,
      lateFlightBack: true,
    },
    targets,
    rules: {
      preferShiftTiedToBreak: true,
      betweenShiftTakesSegment: true,
      considerHolidays: true,
      commuterHomeModel: true,
    },
    month: "2027-02",
  };
}
