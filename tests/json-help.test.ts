import { describe, expect, it } from "vitest";
import { hasPlannerContents, IMPORT_REPLACE_CONFIRM, JSON_BACKUP_INTRO, JSON_BACKUP_POINTS } from "../src/domain/jsonHelp";
import { defaultState } from "../src/domain/types";

describe("JSON backup explanation", () => {
  const copy = [JSON_BACKUP_INTRO, ...JSON_BACKUP_POINTS, IMPORT_REPLACE_CONFIRM].join(" ");

  it("explains local storage, backup, replace, and sharing in plain words", () => {
    expect(copy).toMatch(/this browser/i);
    expect(copy).toMatch(/nothing is sent/i);
    expect(copy).toMatch(/private or incognito/i);
    expect(copy).toMatch(/Export JSON downloads/i);
    expect(copy).toMatch(/replaces what is currently/i);
    expect(copy).toMatch(/phone and computer/i);
    expect(copy).toMatch(/backup before you try changes/i);
    expect(copy).toMatch(/somewhere safe/i);
    expect(copy).not.toMatch(/must-have|nice-to-have|home game|away game/i);
  });

  it("asks before import only when the planner already has a setup", () => {
    expect(hasPlannerContents(defaultState())).toBe(false);
    const withDate = defaultState();
    withDate.targets.push({ date: "2027-02-16", priority: "need", label: "Family event" });
    expect(hasPlannerContents(withDate)).toBe(true);
    expect(IMPORT_REPLACE_CONFIRM).toMatch(/replaces/i);
  });
});
