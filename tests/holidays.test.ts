import { describe, expect, it } from "vitest";
import { planningHolidays } from "../src/domain/holidays";

describe("2027 holiday table", () => {
  it("matches the verified C-shift on/off list", () => {
    const rows = Object.fromEntries(planningHolidays("C").map((row) => [row.holiday.id, row]));
    expect(rows.nyd.works).toBe(true);
    expect(rows.july4.works).toBe(true);
    expect(rows.thanksgiving.works).toBe(true);
    expect(rows.nye.works).toBe(true);
    expect(rows.memorial.works).toBe(false);
    expect(rows.memorial.code).toBe("C10");
    expect(rows.labor.works).toBe(false);
    expect(rows.labor.code).toBe("C3");
    expect(rows.eve.works).toBe(false);
    expect(rows.eve.code).toBe("C4");
    expect(rows.christmas.works).toBe(false);
    expect(rows.christmas.code).toBe("C5");
  });

  it("computes the A and B equivalents", () => {
    const a = Object.fromEntries(planningHolidays("A").map((row) => [row.holiday.id, row.works ? "WORK" : row.code]));
    const b = Object.fromEntries(planningHolidays("B").map((row) => [row.holiday.id, row.works ? "WORK" : row.code]));
    expect(a).toEqual({
      nyd: "A16",
      memorial: "A8",
      july4: "A13",
      labor: "WORK",
      thanksgiving: "A1",
      eve: "A2",
      christmas: "WORK",
      nye: "A7",
    });
    expect(b).toEqual({
      nyd: "B14",
      memorial: "WORK",
      july4: "B11",
      labor: "B18",
      thanksgiving: "B17",
      eve: "WORK",
      christmas: "B1",
      nye: "B5",
    });
  });
});
