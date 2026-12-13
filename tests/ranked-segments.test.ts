import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { segment } from "../src/domain/segments";
import { buildPlan } from "../src/domain/optimize";
import { rankCodes } from "../src/domain/rank";
import { exampleState, } from "../src/domain/example";
import { flightsOf, type Rules } from "../src/domain/types";
import { normalizeRanked } from "../src/domain/rankedSegments";

const rules: Rules = {
  preferShiftTiedToBreak: true,
  betweenShiftTakesSegment: true,
  considerHolidays: false,
  commuterHomeModel: true,
  workStretch: "none",
};
const flights = { flyOutMorning: true, lateFlightBack: true };

describe("ranked segments", () => {
  it("places ranked Needs, then date-derived Needs, then ranked Wants, in list order", () => {
    const dateNeed = segment("C", 10).between[0];
    const plan = buildPlan({
      platoon: "C",
      budget: 24,
      targets: [{ date: dateNeed, priority: "need", label: "Appointment" }],
      rules,
      flights,
      segments: [
        { number: 30, priority: "want" },
        { number: 2, priority: "need" },
        { number: 12, priority: "need" },
      ],
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual(["segment:2", "segment:12", "segment:10", "segment:30"]);
    expect(plan.daysUsed).toBe(24);
    expect(plan.primary.every((pick) => pick.line === "Segment #1")).toBe(true);
  });

  it("keeps the member's Need order and does not sort by segment number", () => {
    const plan = buildPlan({
      platoon: "C",
      budget: 12,
      targets: [],
      rules,
      flights,
      segments: [
        { number: 12, priority: "need" },
        { number: 5, priority: "need" },
        { number: 8, priority: "need" },
      ],
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual(["segment:12", "segment:5"]);
    expect(plan.backups.map((pick) => pick.id)).toEqual(["segment:8"]);
    expect(plan.daysUsed).toBe(12);
  });

  it("uses a ranked segment once when a date would pick the same segment", () => {
    const dateNeed = segment("C", 10).between[0];
    const plan = buildPlan({
      platoon: "C",
      budget: 24,
      targets: [{ date: dateNeed, priority: "need", label: "Appointment" }],
      rules,
      flights,
      segments: [{ number: 10, priority: "need" }],
    });
    expect(plan.primary.filter((pick) => pick.id === "segment:10")).toHaveLength(1);
    expect(plan.daysUsed).toBe(6);
    expect(plan.picks.filter((pick) => pick.id === "segment:10")).toHaveLength(1);
  });

  it("puts ranked Needs ahead of ranked Wants even when a Want is listed first", () => {
    const plan = buildPlan({
      platoon: "C",
      budget: 12,
      targets: [],
      rules,
      flights,
      segments: [
        { number: 7, priority: "want" },
        { number: 4, priority: "need" },
      ],
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual(["segment:4", "segment:7"]);
  });

  it("feeds the final segment list to the Assign-Hire ranking", () => {
    const plan = buildPlan({
      platoon: "C",
      budget: 12,
      targets: [],
      rules,
      flights,
      segments: [
        { number: 4, priority: "need" },
        { number: 7, priority: "want" },
      ],
    });
    const segments = plan.primary.flatMap((pick) => (pick.segment ? [pick.segment] : []));
    expect(segments).toEqual([4, 7]);
    const ranking = rankCodes({
      platoon: "C",
      vacationShifts: plan.primary.flatMap((pick) => pick.shifts),
      segments,
      targets: [],
      commuter: false,
      flights: { flyOutMorning: false, lateFlightBack: false },
      considerHolidays: false,
    });
    expect(ranking).toHaveLength(18);
    expect(new Set(ranking.map((item) => item.code)).size).toBe(18);
    expect(ranking.find((item) => item.between)?.reason ?? "").toMatch(/segment 4/);
  });

  it("leaves the reference C-shift case on the date-only path", () => {
    const state = exampleState();
    expect(state.segments).toEqual([]);
    const plan = buildPlan({
      platoon: state.profile.platoon,
      budget: state.profile.vacationDays,
      targets: state.targets,
      segments: state.segments,
      rules: state.rules,
      flights: flightsOf(state.profile),
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual([
      "segment:6",
      "segment:13",
      "segment:34",
      "shift:2027-01-14",
      "shift:2027-01-23",
      "shift:2027-01-28",
    ]);
  });
});

describe("ranked segment persistence", () => {
  it("drops bad numbers and duplicate segments", () => {
    expect(normalizeRanked([
      { number: 12, priority: "need" },
      { number: 12, priority: "want" },
      { number: 0, priority: "need" },
      { number: 42, priority: "need" },
      { number: 3.5, priority: "need" },
      { number: 3, priority: "want" },
    ])).toEqual([
      { number: 12, priority: "need" },
      { number: 3, priority: "want" },
    ]);
  });
});

function installMemoryStorage(): void {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
}

installMemoryStorage();

describe("ranked segments in JSON", () => {
  let api: typeof import("../src/state");

  beforeAll(async () => {
    api = await import("../src/state");
  });

  beforeEach(() => {
    localStorage.clear();
    api.reloadFromStorage();
  });

  it("round-trips ranked segments and still accepts an older export", () => {
    api.update((draft) => {
      draft.segments.push({ number: 12, priority: "need" }, { number: 5, priority: "want" });
    });
    const raw = api.exportPayload();
    const parsed = JSON.parse(raw) as { version: number; segments: unknown };
    expect(parsed.version).toBe(3);
    expect(parsed.segments).toEqual([
      { number: 12, priority: "need" },
      { number: 5, priority: "want" },
    ]);

    api.confirmClearAll(true);
    expect(api.getState().segments).toEqual([]);

    api.importPayload(raw);
    expect(api.getState().segments).toEqual([
      { number: 12, priority: "need" },
      { number: 5, priority: "want" },
    ]);

    api.importPayload(JSON.stringify({
      version: 2,
      profile: exampleState().profile,
      targets: [],
      rules: exampleState().rules,
    }));
    expect(api.getState().segments).toEqual([]);
  });
});
