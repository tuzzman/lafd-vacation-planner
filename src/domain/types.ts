import type { Platoon } from "./cycle";
import type { FlightOptions } from "./home";
import type { RankedSegment } from "./rankedSegments";
import type { WorkStretch } from "./stretch";

export type Travel = "local" | "commuter";
/** Need: must have the day off. Want: nice to have off. */
export type Priority = "need" | "want";

export interface Profile {
  platoon: Platoon;
  rank: string;
  /** 12-hour vacation days. A 24-hour shift costs 2. */
  vacationDays: number;
  /** Optional seniority position within rank. Not a name or employee id. */
  seniority: number | null;
  travel: Travel;
  flyOutMorning: boolean;
  lateFlightBack: boolean;
}

export interface Target {
  date: string;
  priority: Priority;
  label: string;
}

export interface Rules {
  /** Single shifts should extend a 4-day break. A Need on the middle shift takes the segment. */
  preferShiftTiedToBreak: boolean;
  /** A Need on a between-shift off day takes that whole segment. */
  betweenShiftTakesSegment: boolean;
  /** Offer worked holidays as low-weight targets, and protect holiday off-codes in the AH list. */
  considerHolidays: boolean;
  /** Commuter home model: only 3+ day breaks count. Off when the member is local. */
  commuterHomeModel: boolean;
  /** Longest on-duty run an Assign-Hire code may create. "none" does not reorder codes. */
  workStretch: WorkStretch;
}

export interface AppState {
  profile: Profile;
  targets: Target[];
  /** Segments the member picked, in priority order. */
  segments: RankedSegment[];
  rules: Rules;
  /** ISO date shown in the dates calendar. */
  month: string;
}

export function flightsOf(profile: Profile): FlightOptions {
  return { flyOutMorning: profile.flyOutMorning, lateFlightBack: profile.lateFlightBack };
}

export const RANKS = [
  "Firefighter",
  "Firefighter/Paramedic",
  "Firefighter/EIT",
  "Engineer",
  "Apparatus Operator",
  "Captain I",
  "Captain II",
  "Other",
] as const;

export function defaultState(): AppState {
  return {
    profile: {
      platoon: "C",
      rank: "Firefighter",
      vacationDays: 24,
      seniority: null,
      travel: "local",
      flyOutMorning: true,
      lateFlightBack: true,
    },
    targets: [],
    segments: [],
    rules: {
      preferShiftTiedToBreak: true,
      betweenShiftTakesSegment: false,
      considerHolidays: true,
      commuterHomeModel: false,
      workStretch: "none",
    },
    month: "2027-01",
  };
}

export function isPriority(value: string): value is Priority {
  return value === "need" || value === "want";
}
