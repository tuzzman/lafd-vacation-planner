import { describe, expect, it } from "vitest";
import { flowCard, stepMarks } from "../src/domain/flow";

const ready = { vacationDays: 24, dateCount: 2, segmentCount: 1, planPicks: 4 };

describe("next-step cards", () => {
  it("sends a finished profile to Dates and blocks a zero-day profile", () => {
    const next = flowCard({ tab: "profile", ...ready });
    expect(next.next).toEqual({ tab: "dates", label: "Next: Dates →" });
    expect(next.back).toBeNull();
    expect(next.missing).toBe(false);

    const blocked = flowCard({ tab: "profile", ...ready, vacationDays: 0 });
    expect(blocked.missing).toBe(true);
    expect(blocked.next).toBeNull();
    expect(blocked.body).toMatch(/vacation-day balance/i);
  });

  it("asks for dates or segments before opening the plan", () => {
    const empty = flowCard({ tab: "dates", ...ready, dateCount: 0, segmentCount: 0 });
    expect(empty.missing).toBe(true);
    expect(empty.next).toBeNull();
    expect(empty.back).toEqual({ tab: "profile", label: "← Back" });
    expect(empty.body).toMatch(/segment/i);

    const filled = flowCard({ tab: "dates", ...ready, dateCount: 0, segmentCount: 1 });
    expect(filled.next).toEqual({ tab: "plan", label: "Next: Plan →" });
  });

  it("opens the guide only when the plan has picks", () => {
    const plan = flowCard({ tab: "plan", ...ready });
    expect(plan.next).toEqual({ tab: "guide", label: "Next: Guide →" });
    expect(plan.back?.tab).toBe("dates");

    const empty = flowCard({ tab: "plan", ...ready, dateCount: 0, segmentCount: 0, planPicks: 0 });
    expect(empty.next).toBeNull();
    expect(empty.missing).toBe(true);
  });

  it("ends on the guide with print and export, and marks finished steps", () => {
    const guide = flowCard({ tab: "guide", ...ready });
    expect(guide.next).toBeNull();
    expect(guide.printExport).toBe(true);
    expect(guide.back).toEqual({ tab: "plan", label: "← Back" });
    expect(guide.body).toMatch(/print/i);
    expect(guide.body).toMatch(/export JSON/i);

    const marks = stepMarks(ready);
    expect(marks.map((step) => [step.number, step.label, step.done])).toEqual([
      [1, "Profile", true],
      [2, "Dates", true],
      [3, "Plan", true],
      [4, "Guide", false],
    ]);
    expect(stepMarks({ ...ready, vacationDays: 0, dateCount: 0, segmentCount: 0, planPicks: 0 }).every((step) => !step.done)).toBe(true);
    expect(stepMarks({ vacationDays: 24, dateCount: 0, segmentCount: 0, planPicks: 4 }).find((step) => step.tab === "plan")?.done).toBe(false);
  });
});
