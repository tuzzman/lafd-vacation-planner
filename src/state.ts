import type { Platoon } from "./domain/cycle";
import { exampleState } from "./domain/example";
import { normalizeRanked } from "./domain/rankedSegments";
import { defaultState, RANKS, type AppState, type Profile, type Rules, type Target, type Travel } from "./domain/types";

const KEY = "lafd-2027-planner-v1";
const OWN_KEY = "lafd-2027-own-plan-v1";
const EXAMPLE_FLAG = "lafd-2027-example-mode-v1";

type Listener = () => void;

let state: AppState = load();
const listeners = new Set<Listener>();

export function getState(): AppState {
  return state;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function update(mutate: (draft: AppState) => void): void {
  mutate(state);
  persist();
  emit();
}

export function replaceState(next: AppState): void {
  state = sanitize(next);
  persist();
  emit();
}

export function isExampleMode(): boolean {
  return readKey(EXAMPLE_FLAG) === "1";
}

export function loadExample(): void {
  if (!isExampleMode()) {
    writeKey(OWN_KEY, JSON.stringify(state));
    writeKey(EXAMPLE_FLAG, "1");
  }
  const example = exampleState();
  state = { ...example, month: example.month };
  persist();
  emit();
}

/** Restores the plan saved before example mode. A fresh visitor returns to the empty default. */
export function exitExample(): void {
  let next = defaultState();
  const raw = readKey(OWN_KEY);
  if (raw) {
    try {
      next = sanitize(JSON.parse(raw));
    } catch {
      next = defaultState();
    }
  }
  removeKey(OWN_KEY);
  removeKey(EXAMPLE_FLAG);
  state = next;
  persist();
  emit();
}

/** Re-read the saved plan. Used to check that example mode survives a reload. */
export function reloadFromStorage(): void {
  state = load();
  emit();
}

/** Erases every planner key in this browser, including an example-mode snapshot, and starts fresh. */
export function clearAllData(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith("lafd-2027-")) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    removeKey(KEY);
    removeKey(OWN_KEY);
    removeKey(EXAMPLE_FLAG);
  }
  state = defaultState();
  persist();
  emit();
}

/** Cancel leaves storage untouched. Confirm wipes it. */
export function confirmClearAll(confirmed: boolean): boolean {
  if (!confirmed) return false;
  clearAllData();
  return true;
}

export function exportPayload(): string {
  const { profile, targets, rules, segments } = state;
  return JSON.stringify({ version: 3, profile, targets, rules, segments }, null, 2);
}

export function importPayload(text: string): string {
  const raw = JSON.parse(text) as unknown;
  if (!raw || typeof raw !== "object") throw new Error("That file is not a planner export.");
  const data = raw as { version?: number; profile?: Profile; targets?: Target[]; rules?: Rules; segments?: unknown };
  if ((data.version !== 1 && data.version !== 2 && data.version !== 3) || !data.profile || !data.targets || !data.rules) {
    throw new Error("That file is not a planner export.");
  }
  state = sanitize({
    ...defaultState(),
    profile: data.profile,
    targets: data.targets,
    rules: data.rules,
    segments: normalizeRanked(data.segments),
  });
  removeKey(OWN_KEY);
  removeKey(EXAMPLE_FLAG);
  persist();
  emit();
  return "Imported. This replaced what was in the planner on this device.";
}

function emit(): void {
  for (const listener of listeners) listener();
}

function persist(): void {
  writeKey(KEY, JSON.stringify(state));
}

function load(): AppState {
  try {
    const raw = readKey(KEY);
    if (!raw) return defaultState();
    return sanitize(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private mode can block storage. The in-memory plan still works for this visit. */
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Same as writeKey: ignore a blocked store. */
  }
}

function sanitize(raw: unknown): AppState {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Partial<AppState>;
  return {
    profile: sanitizeProfile(data.profile, base.profile),
    targets: sanitizeTargets(data.targets),
    segments: normalizeRanked(data.segments),
    rules: sanitizeRules(data.rules, base.rules),
    month: typeof data.month === "string" && /^2027-\d{2}$/.test(data.month) ? data.month : base.month,
  };
}

function sanitizeProfile(raw: Profile | undefined, base: Profile): Profile {
  if (!raw) return base;
  const platoon: Platoon = raw.platoon === "A" || raw.platoon === "B" || raw.platoon === "C" ? raw.platoon : base.platoon;
  const travel: Travel = raw.travel === "commuter" ? "commuter" : "local";
  const rank = RANKS.includes(raw.rank as (typeof RANKS)[number]) ? raw.rank : base.rank;
  const days = Number(raw.vacationDays);
  return {
    platoon,
    rank,
    vacationDays: Number.isFinite(days) ? Math.max(0, Math.min(96, Math.round(days))) : base.vacationDays,
    seniority: raw.seniority === null || raw.seniority === undefined ? null : Math.max(1, Math.round(Number(raw.seniority))) || null,
    travel,
    flyOutMorning: Boolean(raw.flyOutMorning),
    lateFlightBack: Boolean(raw.lateFlightBack),
  };
}

function sanitizeRules(raw: Rules | undefined, base: Rules): Rules {
  if (!raw) return base;
  return {
    preferShiftTiedToBreak: Boolean(raw.preferShiftTiedToBreak),
    betweenShiftTakesSegment: Boolean(raw.betweenShiftTakesSegment),
    considerHolidays: Boolean(raw.considerHolidays),
    commuterHomeModel: Boolean(raw.commuterHomeModel),
    workStretch: raw.workStretch === "72" || raw.workStretch === "48" ? raw.workStretch : "none",
  };
}

function cleanLabel(label: string, priority: "need" | "want"): string {
  const stock = /^(must-have|nice-to-have|must-have home game|must-have away game|home game|away game|need|want)$/i;
  const trimmed = label.trim();
  if (!trimmed || stock.test(trimmed)) return priority === "need" ? "Need" : "Want";
  return trimmed.slice(0, 80);
}

function sanitizeTargets(raw: Target[] | undefined): Target[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, Target>();
  for (const item of raw) {
    const legacy = item as Target & { kind?: string };
    if (!legacy || typeof legacy.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(legacy.date)) continue;
    if (!legacy.date.startsWith("2027")) continue;
    const priority = legacy.priority === "need" || legacy.kind === "must" ? "need" : "want";
    byDate.set(legacy.date, {
      date: legacy.date,
      priority,
      label: cleanLabel(String(legacy.label || ""), priority),
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
