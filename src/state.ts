import type { Platoon } from "./domain/cycle";
import { exampleState } from "./domain/example";
import { defaultState, RANKS, type AppState, type Profile, type Rules, type Target, type Travel } from "./domain/types";

const KEY = "lafd-2027-planner-v1";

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

export function loadExample(): void {
  const example = exampleState();
  state = { ...example, month: example.month };
  persist();
  emit();
}

export function exportPayload(): string {
  const { profile, targets, rules } = state;
  return JSON.stringify({ version: 1, profile, targets, rules }, null, 2);
}

export function importPayload(text: string): string {
  const raw = JSON.parse(text) as unknown;
  if (!raw || typeof raw !== "object") throw new Error("That file is not a planner export.");
  const data = raw as { version?: number; profile?: Profile; targets?: Target[]; rules?: Rules };
  if (data.version !== 1 || !data.profile || !data.targets || !data.rules) {
    throw new Error("That file is not a version 1 planner export.");
  }
  state = sanitize({ ...defaultState(), profile: data.profile, targets: data.targets, rules: data.rules });
  persist();
  emit();
  return "Plan imported on this device.";
}

function emit(): void {
  for (const listener of listeners) listener();
}

function persist(): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    return sanitize(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

function sanitize(raw: unknown): AppState {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Partial<AppState>;
  return {
    profile: sanitizeProfile(data.profile, base.profile),
    targets: sanitizeTargets(data.targets),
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
  };
}

function sanitizeTargets(raw: Target[] | undefined): Target[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, Target>();
  for (const item of raw) {
    if (!item || typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    if (!item.date.startsWith("2027")) continue;
    const kind = item.kind === "must" ? "must" : "nice";
    const tag = item.tag === "home" || item.tag === "away" ? item.tag : "other";
    const weight = Number(item.weight);
    byDate.set(item.date, {
      date: item.date,
      kind,
      tag,
      weight: Number.isFinite(weight) ? Math.max(1, Math.min(500, Math.round(weight))) : kind === "must" ? 100 : 5,
      label: String(item.label || "Target").slice(0, 80),
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
