import type { PlanPick } from "./optimize";

export const ROUNDS = 6;
export const CHOICES = 10;

export interface NssCell {
  round: number;
  choice: number;
  pick: PlanPick | null;
}

/** Round k lists master-list items k through k+9. Empty cells stay blank. */
export function nssTable(master: readonly PlanPick[]): NssCell[] {
  const cells: NssCell[] = [];
  for (let round = 1; round <= ROUNDS; round += 1) {
    for (let choice = 1; choice <= CHOICES; choice += 1) {
      cells.push({
        round,
        choice,
        pick: master[round - 1 + choice - 1] ?? null,
      });
    }
  }
  return cells;
}
