import { describe, expect, it } from "vitest";
import { diffDays } from "../src/domain/dates";
import { allSegments, segment, segmentShiftsAreWorkdays } from "../src/domain/segments";
import type { Platoon } from "../src/domain/cycle";

/** Rows read from Special Order No. 2. B1 and A41 are the derived ranges; the order prints only the in-year shift. */
const PDF: Array<[Platoon, number, string, string]> = [
  ["A", 1, "2026-12-31", "2027-01-12"],
  ["A", 2, "2027-01-09", "2027-01-21"],
  ["A", 6, "2027-02-14", "2027-02-26"],
  ["A", 13, "2027-04-18", "2027-04-30"],
  ["A", 20, "2027-06-20", "2027-07-02"],
  ["A", 26, "2027-08-13", "2027-08-25"],
  ["A", 34, "2027-10-24", "2027-11-05"],
  ["A", 40, "2027-12-17", "2027-12-29"],
  ["B", 2, "2027-01-03", "2027-01-15"],
  ["B", 6, "2027-02-08", "2027-02-20"],
  ["B", 13, "2027-04-12", "2027-04-24"],
  ["B", 20, "2027-06-14", "2027-06-26"],
  ["B", 28, "2027-08-25", "2027-09-06"],
  ["B", 34, "2027-10-18", "2027-10-30"],
  ["B", 40, "2027-12-11", "2027-12-23"],
  ["B", 41, "2027-12-20", "2028-01-01"],
  ["C", 1, "2026-12-28", "2027-01-09"],
  ["C", 6, "2027-02-11", "2027-02-23"],
  ["C", 13, "2027-04-15", "2027-04-27"],
  ["C", 34, "2027-10-21", "2027-11-02"],
  ["C", 35, "2027-10-30", "2027-11-11"],
  ["C", 36, "2027-11-08", "2027-11-20"],
  ["C", 40, "2027-12-14", "2027-12-26"],
  ["C", 41, "2027-12-23", "2028-01-04"],
];

describe("vacation segments", () => {
  it("matches Special Order No. 2 for A, B, and C sample rows", () => {
    for (const [platoon, number, start, end] of PDF) {
      const item = segment(platoon, number);
      expect(item.start, `${platoon} ${number}`).toBe(start);
      expect(item.end, `${platoon} ${number}`).toBe(end);
    }
  });

  it("uses the C formula from the brief: start 2026-12-28 + 9(n-1), length 13, shifts at +4/+6/+8", () => {
    for (let number = 1; number <= 41; number += 1) {
      const item = segment("C", number);
      expect(diffDays(item.start, item.end)).toBe(12);
      expect(diffDays(item.start, item.shifts[0])).toBe(4);
      expect(diffDays(item.start, item.shifts[1])).toBe(6);
      expect(diffDays(item.start, item.shifts[2])).toBe(8);
      expect(segmentShiftsAreWorkdays(item)).toBe(true);
    }
    expect(segment("C", 6).start).toBe("2027-02-11");
    expect(segment("C", 6).end).toBe("2027-02-23");
  });

  it("keeps A and B shifts on those platoons and steps segments by 9 days", () => {
    for (const platoon of ["A", "B", "C"] as const) {
      const items = allSegments(platoon);
      expect(items).toHaveLength(41);
      for (const item of items) expect(segmentShiftsAreWorkdays(item)).toBe(true);
      for (let i = 1; i < items.length; i += 1) {
        expect(diffDays(items[i - 1].start, items[i].start)).toBe(9);
      }
    }
  });

  it("derives the two ranges the Special Order prints as a single in-year shift", () => {
    // B period 1 is printed as "1/2/2027" only. That is the last shift of the derived segment.
    const b1 = segment("B", 1);
    expect(b1.start).toBe("2026-12-25");
    expect(b1.end).toBe("2027-01-06");
    expect(b1.shifts).toEqual(["2026-12-29", "2026-12-31", "2027-01-02"]);
    // A period 41 is printed as "12/30" only. That is the first shift of the derived segment.
    const a41 = segment("A", 41);
    expect(a41.start).toBe("2027-12-26");
    expect(a41.end).toBe("2028-01-07");
    expect(a41.shifts[0]).toBe("2027-12-30");
  });
});
