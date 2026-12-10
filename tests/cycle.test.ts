import { describe, expect, it } from "vitest";
import {
  FLSA_SLOTS,
  ahCode,
  allCodes,
  betweenShiftCodes,
  breakIndex,
  cycleMod,
  flsaDay,
  isBetweenShift,
  isWorkday,
  shiftRole,
  workingPlatoon,
} from "../src/domain/cycle";
import { addDays } from "../src/domain/dates";

describe("FLSA cycle and AH codes", () => {
  it("anchors day 27 on 2027-01-04 and day 1 on 2027-01-05", () => {
    expect(flsaDay("2027-01-04")).toBe(27);
    expect(flsaDay("2027-01-05")).toBe(1);
    expect(flsaDay("2027-01-31")).toBe(27);
    expect(workingPlatoon("2027-01-04")).toBe("A");
    expect(workingPlatoon("2027-01-05")).toBe("C");
  });

  it("maps all 27 days to the working platoon and the two off-platoon codes", () => {
    let date = "2027-01-05";
    for (const slot of FLSA_SLOTS) {
      expect(flsaDay(date), date).toBe(slot.day);
      expect(workingPlatoon(date)).toBe(slot.work);
      expect(slot.codes).toHaveLength(2);
      const off = ["A", "B", "C"].filter((platoon) => platoon !== slot.work);
      for (const platoon of off) {
        const code = ahCode(platoon as "A" | "B" | "C", date);
        expect(slot.codes).toContain(code);
        expect(isWorkday(platoon as "A" | "B" | "C", date)).toBe(false);
      }
      expect(ahCode(slot.work, date)).toBeNull();
      expect(isWorkday(slot.work, date)).toBe(true);
      date = addDays(date, 1);
    }
  });

  it("keeps the published C-shift between-shift codes, and the same shape for A and B", () => {
    expect(betweenShiftCodes("C")).toEqual(["C7", "C8", "C13", "C14", "C1", "C2"]);
    expect(betweenShiftCodes("A")).toEqual(["A1", "A2", "A7", "A8", "A13", "A14"]);
    expect(betweenShiftCodes("B")).toEqual(["B1", "B2", "B7", "B8", "B13", "B14"]);
    for (const code of betweenShiftCodes("C")) {
      const date = firstCodeDate(code);
      expect(isBetweenShift("C", date)).toBe(true);
      expect(breakIndex("C", date)).toBeNull();
    }
  });

  it("classifies the work / off / work / off / work roles", () => {
    // C segment 34 shifts: 10/25 first, 10/27 middle, 10/29 last.
    expect(shiftRole("C", "2027-10-25")).toBe("first");
    expect(shiftRole("C", "2027-10-27")).toBe("middle");
    expect(shiftRole("C", "2027-10-29")).toBe("last");
    expect(isBetweenShift("C", "2027-10-26")).toBe(true);
    expect(isBetweenShift("C", "2027-10-28")).toBe(true);
    expect(breakIndex("C", "2027-10-30")).toBe(0);
    expect(breakIndex("C", "2027-10-31")).toBe(1);
    expect(breakIndex("C", "2027-11-01")).toBe(2);
    expect(breakIndex("C", "2027-11-02")).toBe(3);
  });

  it("gives every platoon 18 codes and nine work days per cycle", () => {
    for (const platoon of ["A", "B", "C"] as const) {
      expect(allCodes(platoon)).toHaveLength(18);
      let works = 0;
      let date = "2027-01-05";
      for (let i = 0; i < 27; i += 1) {
        if (isWorkday(platoon, date)) works += 1;
        date = addDays(date, 1);
      }
      expect(works).toBe(9);
    }
    expect(cycleMod("2026-12-28")).toBe(0);
    expect(workingPlatoon("2026-12-28")).toBe("A");
  });
});

function firstCodeDate(code: string): string {
  let date = "2027-01-01";
  for (let i = 0; i < 40; i += 1) {
    if (ahCode(code[0] as "A" | "B" | "C", date) === code) return date;
    date = addDays(date, 1);
  }
  throw new Error(code);
}
