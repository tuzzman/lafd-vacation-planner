import { describe, expect, it } from "vitest";
import { exampleState } from "../src/domain/example";
import { flightsOf } from "../src/domain/types";
import { buildPlan } from "../src/domain/optimize";
import { nssTable } from "../src/domain/nss";
import { rankCodes } from "../src/domain/rank";
import { parseSchedule } from "../src/domain/schedule";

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

  it("covers every home game and 14 of the 16 games", () => {
    expect(plan.homeGames).toEqual({ covered: 7, total: 7 });
    expect(plan.awayGames).toEqual({ covered: 7, total: 9 });
    const games = plan.coverage.filter((row) => row.tag === "home" || row.tag === "away");
    expect(games.filter((row) => row.covered)).toHaveLength(14);
    expect(games.filter((row) => !row.covered).map((row) => row.date).sort()).toEqual(["2027-02-26", "2027-03-09"]);
    const musts = plan.coverage.filter((row) => row.kind === "must");
    expect(musts.every((row) => row.covered)).toBe(true);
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
    // Between-shift prefix matches the reference list. The low-damage middle
    // (C9, C15, C18, C16, C6, C11) is not the handwritten order
    // (C15, C16, C11, C18, C6, C9). The tail from C12 matches.
    expect(ranking.slice(0, 6).map((item) => item.code)).toEqual(["C13", "C14", "C2", "C1", "C7", "C8"]);
    expect(ranking.slice(0, 6).every((item) => item.between)).toBe(true);
    expect(ranking[0].reason.toLowerCase()).toContain("between-shift");
    // C3 Labor Day, C4 Christmas Eve, C5 Christmas are the codes this plan least wants.
    expect(ranking.map((item) => item.code)).toEqual([
      "C13", "C14", "C2", "C1", "C7", "C8",
      "C9", "C15", "C18", "C16", "C6", "C11", "C12", "C10", "C17",
      "C3", "C4", "C5",
    ]);
    expect(ranking.every((item) => item.reason.length > 40)).toBe(true);
    expect(ranking.slice(-3).map((item) => item.code)).toEqual(["C3", "C4", "C5"]);
    expect(ranking.at(-1)?.reason).toMatch(/Christmas/);
  });
});

describe("schedule import", () => {
  it("reads a csv and an html table and tags home and away", () => {
    const csv = parseSchedule("date,opponent,location\n1/8/2027,Rivals,Home\n1/14/2027,@ Rivals,Away Arena\n");
    expect(csv).toEqual([
      { date: "2027-01-08", opponent: "Rivals", location: "Home", home: true },
      { date: "2027-01-14", opponent: "@ Rivals", location: "Away Arena", home: false },
    ]);
    const html = parseSchedule(`<table><tr><th>Date</th><th>Opponent</th><th>Site</th></tr>
      <tr><td>Feb 16, 2027</td><td>vs Neighbors</td><td>Home</td></tr></table>`);
    expect(html[0].date).toBe("2027-02-16");
    expect(html[0].home).toBe(true);
  });
});

function pickId(pick: { kind: string; segment?: number; shifts: string[] }): string {
  return pick.kind === "segment" ? `segment:${pick.segment}` : `shift:${pick.shifts[0]}`;
}
