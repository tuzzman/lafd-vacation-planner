import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/domain/optimize";
import { CSV_TEMPLATE, parseCsv, parseDateList, parseDates, parseIcs } from "../src/domain/schedule";
import type { Rules, Target } from "../src/domain/types";

const rules: Rules = {
  preferShiftTiedToBreak: true,
  betweenShiftTakesSegment: true,
  considerHolidays: false,
  commuterHomeModel: true,
  workStretch: "none",
};

describe("date import", () => {
  it("reads a CSV with an optional label and Need or Want", () => {
    const rows = parseCsv(CSV_TEMPLATE);
    expect(rows).toEqual([
      { date: "2027-02-16", label: "Family event", priority: "need" },
      { date: "2027-04-20", label: "Wedding", priority: "need" },
      { date: "2027-08-22", label: "Appointment", priority: "want" },
    ]);
    const bare = parseCsv("2027-12-25,Christmas\n");
    expect(bare[0]).toEqual({ date: "2027-12-25", label: "Christmas", priority: null });
  });

  it("reads a pasted list in common US formats", () => {
    const rows = parseDateList("2/16/2027\n2027-02-16 Wedding\nFeb 16 family event\n1/8/27 Appointment\n# comment\n");
    expect(rows.map((row) => row.date)).toEqual(["2027-02-16", "2027-02-16", "2027-02-16", "2027-01-08"]);
    expect(rows[1].label).toBe("Wedding");
    expect(rows[2].label.toLowerCase()).toContain("family");
    expect(rows[3].label).toBe("Appointment");
    expect(rows.every((row) => row.priority === null)).toBe(true);
  });

  it("reads each date of an ics event", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:20270216
DTEND;VALUE=DATE:20270218
SUMMARY:Family event
END:VEVENT
BEGIN:VEVENT
DTSTART:20270420T090000
SUMMARY:Appointment
END:VEVENT
BEGIN:VEVENT
DTSTART:20270114T180000
DTEND:20270116T100000
SUMMARY:Out of town
END:VEVENT
END:VCALENDAR`;
    expect(parseIcs(text)).toEqual([
      { date: "2027-02-16", label: "Family event", priority: null },
      { date: "2027-02-17", label: "Family event", priority: null },
      { date: "2027-04-20", label: "Appointment", priority: null },
      { date: "2027-01-14", label: "Out of town", priority: null },
      { date: "2027-01-15", label: "Out of town", priority: null },
      { date: "2027-01-16", label: "Out of town", priority: null },
    ]);
  });

  it("detects csv, a pasted list, ics, and an html table", () => {
    expect(parseDates("Feb 16, 2027 Wedding")[0].date).toBe("2027-02-16");
    expect(parseDates("date,priority\n3/2/2027,Want")[0].priority).toBe("want");
    expect(parseDates("BEGIN:VEVENT\nDTSTART;VALUE=DATE:20270822\nSUMMARY:Visit\nEND:VEVENT")[0].label).toBe("Visit");
    const html = parseDates(`<table><tr><th>Date</th><th>Label</th><th>Priority</th></tr>
      <tr><td>10/27/2027</td><td>Appointment</td><td>Need</td></tr></table>`);
    expect(html[0]).toEqual({ date: "2027-10-27", label: "Appointment", priority: "need" });
  });
});

describe("Needs before Wants", () => {
  it("keeps a Need that uses the whole budget instead of several Wants", () => {
    const targets: Target[] = [
      { date: "2027-10-27", priority: "need", label: "Appointment" },
      { date: "2027-01-14", priority: "want", label: "Personal" },
      { date: "2027-01-22", priority: "want", label: "Personal" },
      { date: "2027-01-29", priority: "want", label: "Personal" },
    ];
    const plan = buildPlan({
      platoon: "C",
      budget: 6,
      targets,
      rules,
      flights: { flyOutMorning: true, lateFlightBack: true },
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual(["segment:34"]);
    expect(plan.needs).toEqual({ covered: 1, total: 1 });
    expect(plan.wants.covered).toBe(0);
    expect(plan.wants.total).toBe(3);
  });

  it("spends a single shift on a Need rather than a Want", () => {
    const plan = buildPlan({
      platoon: "C",
      budget: 2,
      targets: [
        { date: "2027-03-09", priority: "need", label: "Appointment" },
        { date: "2027-01-14", priority: "want", label: "Personal" },
      ],
      rules,
      flights: { flyOutMorning: true, lateFlightBack: true },
    });
    expect(plan.primary.map((pick) => pick.id)).toEqual(["shift:2027-03-09"]);
    expect(plan.needs.covered).toBe(1);
    expect(plan.wants.covered).toBe(0);
  });
});
