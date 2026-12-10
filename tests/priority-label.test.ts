import { describe, expect, it } from "vitest";
import { priorityBadge, priorityPlain } from "../src/domain/priorityLabel";

describe("priority labels", () => {
  it("uses one badge helper with readable text for both choices", () => {
    expect(priorityBadge("need")).toBe('<span class="prio prio-need">Need</span>');
    expect(priorityBadge("want")).toBe('<span class="prio prio-want">Want</span>');
    expect(priorityPlain("need")).toBe("[Need]");
    expect(priorityPlain("want")).toBe("[Want]");
  });
});
