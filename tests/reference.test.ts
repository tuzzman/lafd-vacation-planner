import { describe, expect, it } from "vitest";
import { exampleState } from "../src/domain/example";
import { flightsOf } from "../src/domain/types";
import { buildPlan } from "../src/domain/optimize";
import { nssTable } from "../src/domain/nss";
import { rankCodes } from "../src/domain/rank";

describe("reference C-shift case", () => {
  const state = exampleState();
  const plan = buildPlan({
    platoon: state.profile.platoon,
    budget: state.profile.vacationDays,
    targets: state.targets,
    rules: state.rules,
    flights: flightsOf(state.profile),
  });

  it("fills 24 days with segments 6, 13, and 34 plus the 1/14, 1/23, and 1/28 shifts", () => {
    expect(plan.daysUsed).toBe(24);
    expect(plan.primary.map(pickId)).toEqual([
      "segment:6",
      "segment:13",
      "segment:34",
      "shift:2027-01-14",
      "shift:2027-01-23",
      "shift:2027-01-28",
    ]);
    expect(plan.backups.map(pickId)).toEqual(["shift:2027-03-09", "shift:2027-02-26"]);
    for (const pick of plan.picks) {
      expect(pick.note.toLowerCase()).toContain("unlinked");
      if (pick.kind === "segment") expect(pick.line).toBe("Segment #1");
      else expect(pick.line).toBe("Frag. Day (24/12)");
    }
  });

  it("covers every Need before the leftover Wants", () => {
    expect(plan.needs).toEqual({ covered: 11, total: 11 });
    expect(plan.wants).toEqual({ covered: 7, total: 9 });
    expect(plan.uncovered.map((row) => row.date).sort()).toEqual(["2027-02-26", "2027-03-09"]);
    expect(plan.uncovered.every((row) => row.priority === "want")).toBe(true);
    expect(plan.notes.some((note) => note.includes("[Need] covered 11/11") && note.includes("[Want] covered 7/9"))).toBe(true);
  });

  it("lays the master list into NSS rounds, round k starting at item k", () => {
    const cells = nssTable(plan.picks);
    const cell = (round: number, choice: number) => cells.find((item) => item.round === round && item.choice === choice)!;
    expect(cell(1, 1).pick?.entry).toBe("6");
    expect(cell(1, 1).pick?.line).toBe("Segment #1");
    expect(cell(1, 4).pick?.id).toBe("shift:2027-01-14");
    expect(cell(1, 4).pick?.entry).toContain("24");
    expect(cell(1, 4).pick?.entry.toLowerCase()).toContain("blank");
    expect(cell(1, 7).pick?.id).toBe("shift:2027-03-09");
    expect(cell(1, 8).pick?.id).toBe("shift:2027-02-26");
    expect(cell(1, 9).pick).toBeNull();
    expect(cell(2, 1).pick?.id).toBe("segment:13");
    expect(cell(6, 1).pick?.id).toBe("shift:2027-01-28");
    expect(cell(6, 2).pick?.id).toBe("shift:2027-03-09");
  });

  it("ranks between-shift codes first and holiday off-codes last", () => {
    const ranking = rankCodes({
      platoon: "C",
      vacationShifts: plan.primary.flatMap((pick) => pick.shifts),
      segments: plan.primary.filter((pick) => pick.segment).map((pick) => pick.segment!),
      targets: state.targets,
      commuter: true,
      flights: flightsOf(state.profile),
      considerHolidays: true,
    });
    expect(ranking.map((item) => item.code)).toHaveLength(18);
    expect(new Set(ranking.map((item) => item.code)).size).toBe(18);
    expect(ranking.slice(0, 6).map((item) => item.code)).toEqual(["C13", "C14", "C2", "C1", "C7", "C8"]);
    expect(ranking.slice(0, 6).every((item) => item.between)).toBe(true);
    expect(ranking[0].reason.toLowerCase()).toContain("between-shift");
    expect(ranking.map((item) => item.code)).toEqual([
      "C13", "C14", "C2", "C1", "C7", "C8",
      "C9", "C15", "C18", "C16", "C6", "C11", "C10", "C12", "C17",
      "C3", "C4", "C5",
    ]);
    expect(ranking.every((item) => item.reason.length > 40)).toBe(true);
    const prose = ranking.map((item) => item.reason).join("\n");
    expect(prose).not.toMatch(/must-have|nice-to-have/i);
    expect(ranking.slice(-3).map((item) => item.code)).toEqual(["C3", "C4", "C5"]);
    expect(ranking.at(-1)?.reason).toMatch(/Christmas/);
  });
});

function pickId(pick: { kind: string; segment?: number; shifts: string[] }): string {
  return pick.kind === "segment" ? `segment:${pick.segment}` : `shift:${pick.shifts[0]}`;
}
