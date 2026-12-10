import type { Priority } from "./types";

/** Plain-text priority label, so it cannot be read as the verb. */
export function priorityPlain(priority: Priority): "[Need]" | "[Want]" {
  return priority === "need" ? "[Need]" : "[Want]";
}

/** Visual priority label. The word is in the text, not color alone. */
export function priorityBadge(priority: Priority): string {
  const name = priority === "need" ? "Need" : "Want";
  return `<span class="prio prio-${priority}">${name}</span>`;
}
