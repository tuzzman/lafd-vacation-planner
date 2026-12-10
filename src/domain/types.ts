import type { Platoon } from "./cycle";
import type { FlightOptions } from "./home";

export type Travel = "local" | "commuter";
export type TargetKind = "must" | "nice";
export type TargetTag = "home" | "away" | "other";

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
  kind: TargetKind;
  /** Relative importance. Must-haves are also treated as hard requirements. */
  weight: number;
  label: string;
  tag: TargetTag;
}

export interface Rules {
  /** Single shifts should extend a 4-day break. A must-have on the middle shift takes the segment. */
  preferShiftTiedToBreak: boolean;
  /** A must-have on a between-shift off day takes that whole segment. */
  betweenShiftTakesSegment: boolean;
  /** Offer worked holidays as low-weight targets, and protect holiday off-codes in the AH list. */
  considerHolidays: boolean;
  /** Commuter home model: only 3+ day breaks count. Off when the member is local. */
  commuterHomeModel: boolean;
}

export interface AppState {
  profile: Profile;
  targets: Target[];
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
    rules: {
      preferShiftTiedToBreak: true,
      betweenShiftTakesSegment: false,
      considerHolidays: true,
      commuterHomeModel: false,
    },
    month: "2027-01",
  };
}

export const HOME_WEIGHT = 10;
export const AWAY_WEIGHT = 4;
export const NICE_WEIGHT = 5;
export const MUST_WEIGHT = 100;
export const HOLIDAY_WEIGHT = 1;
