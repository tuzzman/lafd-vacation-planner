import { ahCode, isWorkday, type Platoon } from "./cycle";
import { weekdayName } from "./dates";

export interface Holiday {
  id: string;
  name: string;
  date: string;
  /** Higher means a member least wants this date as an Assign-Hire code. */
  severity: number;
  /** Listed in the LBFO as a day an FLSA-period exemption cannot be used. */
  exemptionExcluded: boolean;
}

/**
 * 2027 dates members plan around. The eight "planning holidays" match the
 * set called out for C shift (New Year's through New Year's Eve). Easter,
 * Mother's Day, Father's Day, and Halloween are included because the coded
 * Assign-Hire procedures bar FLSA-period exemptions on those days too.
 */
export const HOLIDAYS_2027: readonly Holiday[] = [
  { id: "nyd", name: "New Year's Day", date: "2027-01-01", severity: 80, exemptionExcluded: true },
  { id: "easter", name: "Easter", date: "2027-03-28", severity: 20, exemptionExcluded: true },
  { id: "mothers", name: "Mother's Day", date: "2027-05-09", severity: 15, exemptionExcluded: true },
  { id: "memorial", name: "Memorial Day", date: "2027-05-31", severity: 50, exemptionExcluded: true },
  { id: "fathers", name: "Father's Day", date: "2027-06-20", severity: 15, exemptionExcluded: true },
  { id: "july4", name: "Independence Day", date: "2027-07-04", severity: 70, exemptionExcluded: true },
  { id: "labor", name: "Labor Day", date: "2027-09-06", severity: 65, exemptionExcluded: true },
  { id: "halloween", name: "Halloween", date: "2027-10-31", severity: 20, exemptionExcluded: true },
  { id: "thanksgiving", name: "Thanksgiving", date: "2027-11-25", severity: 75, exemptionExcluded: true },
  { id: "eve", name: "Christmas Eve", date: "2027-12-24", severity: 90, exemptionExcluded: true },
  { id: "christmas", name: "Christmas", date: "2027-12-25", severity: 100, exemptionExcluded: true },
  { id: "nye", name: "New Year's Eve", date: "2027-12-31", severity: 80, exemptionExcluded: true },
];

/** The eight holidays the planner treats as the main on/off table. */
export const PLANNING_HOLIDAY_IDS = ["nyd", "memorial", "july4", "labor", "thanksgiving", "eve", "christmas", "nye"] as const;

export interface PlatoonHoliday {
  holiday: Holiday;
  platoon: Platoon;
  works: boolean;
  /** Set when the platoon is off. That code is the one that would be worked if assigned. */
  code: string | null;
  weekday: string;
}

export function holidayStatus(platoon: Platoon, holiday: Holiday): PlatoonHoliday {
  const works = isWorkday(platoon, holiday.date);
  return {
    holiday,
    platoon,
    works,
    code: works ? null : ahCode(platoon, holiday.date),
    weekday: weekdayName(holiday.date),
  };
}

export function planningHolidays(platoon: Platoon): PlatoonHoliday[] {
  return HOLIDAYS_2027.filter((holiday) => (PLANNING_HOLIDAY_IDS as readonly string[]).includes(holiday.id)).map((holiday) =>
    holidayStatus(platoon, holiday),
  );
}

export function holidayOn(iso: string): Holiday | null {
  return HOLIDAYS_2027.find((holiday) => holiday.date === iso) ?? null;
}

/** Holidays the platoon works, offered as low-weight nice-to-haves when the holiday rule is on. */
export function workedPlanningHolidays(platoon: Platoon): PlatoonHoliday[] {
  return planningHolidays(platoon).filter((item) => item.works);
}
