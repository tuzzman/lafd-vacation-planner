import { defaultState, type AppState } from "./types";

/** True when import would wipe a setup the member already entered. */
export function hasPlannerContents(current: AppState): boolean {
  const fresh = defaultState();
  return JSON.stringify({
    profile: current.profile,
    targets: current.targets,
    segments: current.segments,
    rules: current.rules,
  }) !== JSON.stringify({
    profile: fresh.profile,
    targets: fresh.targets,
    segments: fresh.segments,
    rules: fresh.rules,
  });
}

/** Plain-language copy shown next to Export JSON and Import JSON. */
export const JSON_BACKUP_INTRO =
  "Everything stays in this browser on this device. Nothing is sent to a server or shared.";

export const JSON_BACKUP_POINTS = [
  "Clearing browser data, using a private or incognito window, or switching devices or browsers means starting over.",
  "Export JSON downloads one backup file of your whole setup: profile and seniority, dates marked [Need] or [Want], segments you ranked, and the rules behind your plan and Assign-Hire ranking.",
  "Import JSON loads that file and replaces what is currently in the planner.",
  "Use it to move between your phone and computer, keep a backup before you try changes, or share your setup with someone to review.",
  "The file holds only your planner inputs. Keep it somewhere safe.",
] as const;

export const IMPORT_REPLACE_CONFIRM =
  "Import JSON replaces the profile, dates, and rules currently in this planner. Continue?";

export const CLEAR_ALL_CONFIRM =
  "This permanently erases everything in this browser: your profile, dates marked [Need] or [Want], ranked segments, plan, Assign-Hire ranking, and any saved copy of your own plan from example mode. Export a JSON backup first if you would like a copy. Continue?";
