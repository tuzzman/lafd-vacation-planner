import { describe, expect, it } from "vitest";
import { allCodes, betweenShiftCodes, datesForCode, isBetweenShift } from "../src/domain/cycle";
import { exampleState } from "../src/domain/example";
import { buildPlan } from "../src/domain/optimize";
import { exemptionDates, rankCodes, type RankInput } from "../src/domain/rank";
import { countViolations, workRuns } from "../src/domain/stretch";
import { flightsOf } from "../src/domain/types";

const REFERENCE = [
  "C13", "C14", "C2", "C1", "C7", "C8",
  "C9", "C15", "C18", "C16", "C6", "C11", "C10", "C12", "C17",
  "C3", "C4", "C5",
];

function rankInput(workStretch?: "none" | "72" | "48"): RankInput {
  const state = exampleState();
  const plan = buildPlan({
    platoon: state.profile.platoon,
    budget: state.profile.vacationDays,
    targets: state.targets,
    segments: state.segments,
    rules: state.rules,
    flights: flightsOf(state.profile),
  });
  return {
    platoon: "C",
    vacationShifts: plan.primary.flatMap((pick) => pick.shifts),
    segments: plan.primary.flatMap((pick) => (pick.segment ? [pick.segment] : [])),
    targets: state.targets,
    commuter: true,
    flights: flightsOf(state.profile),
    considerHolidays: true,
    workStretch,
  };
}

describe("work stretches", () => {
  it("finds runs of 1, 2, or 3 shifts and never 4 on the plain C schedule", () => {
    const between = new Set(betweenShiftCodes("C"));
    const empty = new Set<string>();
    const lengths = allCodes("C").map((code) => {
      const run = workRuns({ platoon: "C", codes: [code], vacationShifts: [], exempt: empty });
      return { code, longest: run.longest, between: between.has(code), sample: datesForCode(code)[0] };
    });
    expect(lengths.every((row) => row.longest >= 1 && row.longest <= 3)).toBe(true);
    expect(lengths.filter((row) => row.between).every((row) => row.longest === 3)).toBe(true);
    expect(lengths.filter((row) => !row.between).every((row) => row.longest <= 2)).toBe(true);
    for (const row of lengths) {
      if (row.between) expect(isBetweenShift("C", row.sample)).toBe(true);
    }
    const over72 = lengths.filter((row) => countViolations(
      workRuns({ platoon: "C", codes: [row.code], vacationShifts: [], exempt: empty }).runs,
      3,
    ) > 0);
    expect(over72).toEqual([]);
  });

  it("keeps No limit identical to the reference C-shift order", () => {
    const plain = rankCodes({ ...rankInput(), workStretch: undefined });
    const none = rankCodes(rankInput("none"));
    expect(plain.map((item) => item.code)).toEqual(REFERENCE);
    expect(none.map((item) => item.code)).toEqual(REFERENCE);
    expect(none[0].reason).not.toMatch(/hour limit/);
    expect(none.every((item) => item.reason.length > 40)).toBe(true);
  });

  it("reorders only codes that exceed the 48-hour and 72-hour limits", () => {
    const input = rankInput();
    const exempt = exemptionDates(input.platoon, input.vacationShifts, input.segments);
    const rows = allCodes("C").map((code) => {
      const run = workRuns({
        platoon: "C",
        codes: [code],
        vacationShifts: input.vacationShifts,
        exempt,
      });
      return {
        code,
        longest: run.longest,
        over72: countViolations(run.runs, 3),
        over48: countViolations(run.runs, 2),
      };
    });
    expect(rows.every((row) => row.longest <= 3 && row.over72 === 0)).toBe(true);
    expect(rows.filter((row) => row.over48 > 0).map((row) => row.code).sort()).toEqual(
      ["C1", "C13", "C14", "C2", "C7", "C8"].sort(),
    );

    const at72 = rankCodes({ ...input, workStretch: "72" });
    const at48 = rankCodes({ ...input, workStretch: "48" });
    expect(at72.map((item) => item.code).slice(0, 2)).not.toEqual(["C13", "C14"]);
    expect(at72.map((item) => item.code)).toEqual([
      "C13", "C2", "C7", "C9", "C15", "C18", "C16", "C11", "C10", "C17", "C4", "C5",
      "C14", "C1", "C8", "C6", "C12", "C3",
    ]);
    expect(at72.find((item) => item.code === "C14")?.reason).toContain(
      "With C13 above it, this makes 5 shifts in a row (120 hours), over your 72-hour limit.",
    );
    expect(at72.find((item) => item.code === "C15")?.reason).toContain("Stays within your 72-hour limit.");
    expect(workRuns({
      platoon: "C",
      codes: ["C14", "C15"],
      vacationShifts: input.vacationShifts,
      exempt,
    }).longest).toBe(4);
    expect(workRuns({
      platoon: "C",
      codes: ["C13", "C14"],
      vacationShifts: input.vacationShifts,
      exempt,
    }).longest).toBe(5);

    expect(at72.find((item) => item.code === "C6")?.reason).toContain(
      "With C7 above it, this makes 4 shifts in a row (96 hours), over your 72-hour limit.",
    );
    const order48 = [
      "C9", "C15", "C18", "C6", "C11", "C3",
      "C16", "C10", "C12", "C17", "C4", "C5",
      "C13", "C14", "C2", "C1", "C7", "C8",
    ];
    expect(at48.map((item) => item.code)).toEqual(order48);
    const solo48 = ["C13", "C14", "C2", "C1", "C7", "C8"];
    expect(order48.slice(-solo48.length)).toEqual(solo48);
    expect(order48.slice(0, -solo48.length).some((code) => solo48.includes(code))).toBe(false);
    expect(at48.find((item) => item.code === "C13")?.reason).toContain("over your 48-hour limit");
    expect(at48.find((item) => item.code === "C16")?.reason).toContain(
      "With C15 above it, this makes 3 shifts in a row (72 hours), over your 48-hour limit.",
    );
    expect(at48.find((item) => item.code === "C9")?.reason).toContain("Stays within your 48-hour limit.");
  });
});

describe("work stretch persistence", () => {
  it("defaults an older export to no limit and round-trips 48 hours", async () => {
    const memory = new Map<string, string>();
    const storage: Storage = {
      get length() { return memory.size; },
      clear: () => memory.clear(),
      getItem: (key) => memory.get(key) ?? null,
      key: (index) => [...memory.keys()][index] ?? null,
      removeItem: (key) => { memory.delete(key); },
      setItem: (key, value) => { memory.set(key, String(value)); },
    };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    const api = await import("../src/state");
    api.reloadFromStorage();
    const { workStretch: _ignored, ...oldRules } = exampleState().rules;
    api.importPayload(JSON.stringify({
      version: 2,
      profile: exampleState().profile,
      targets: [],
      rules: oldRules,
    }));
    expect(api.getState().rules.workStretch).toBe("none");
    api.update((draft) => { draft.rules.workStretch = "48"; });
    const saved = api.exportPayload();
    expect(JSON.parse(saved).rules.workStretch).toBe("48");
    api.confirmClearAll(true);
    expect(api.getState().rules.workStretch).toBe("none");
    api.importPayload(saved);
    expect(api.getState().rules.workStretch).toBe("48");
  });
});
