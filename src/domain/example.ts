import type { AppState, Target } from "./types";

/**
 * Anonymized C-shift reference case. No name, employee id, or station.
 * Apparatus operator, 24 vacation days, commuter with both flight options.
 * Needs are the dates that must be off. Wants are the dates that are nice to have off.
 */
export function exampleState(): AppState {
  const needs: Array<[string, string]> = [
    ["2027-02-16", "Family event"],
    ["2027-12-25", "Christmas"],
    ["2027-10-27", "Appointment"],
    ["2027-04-20", "Wedding"],
    ["2027-08-22", "Family visit"],
    ["2027-01-08", "Appointment"],
    ["2027-01-26", "Family event"],
    ["2027-02-02", "Family event"],
    ["2027-02-12", "Appointment"],
    ["2027-02-23", "Family event"],
    ["2027-03-02", "Appointment"],
  ];
  const wants = ["2027-01-14", "2027-01-15", "2027-01-16", "2027-01-22", "2027-01-29", "2027-02-05", "2027-02-19", "2027-02-26", "2027-03-09"];
  const targets: Target[] = [
    ...needs.map(([date, label]) => ({ date, priority: "need" as const, label })),
    ...wants.map((date) => ({ date, priority: "want" as const, label: "Personal" })),
  ];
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
    segments: [],
    rules: {
      preferShiftTiedToBreak: true,
      betweenShiftTakesSegment: true,
      considerHolidays: true,
      commuterHomeModel: true,
      workStretch: "none",
    },
    month: "2027-02",
  };
}
