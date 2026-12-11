export type FlowTab = "profile" | "dates" | "plan" | "guide";

export interface FlowLink {
  tab: FlowTab;
  label: string;
}

export interface FlowCard {
  step: 1 | 2 | 3 | 4;
  missing: boolean;
  body: string;
  next: FlowLink | null;
  back: FlowLink | null;
  /** Guide is the last step. Offer print and export instead of another tab. */
  printExport: boolean;
}

export interface FlowInput {
  tab: FlowTab;
  vacationDays: number;
  dateCount: number;
  segmentCount: number;
  planPicks: number;
}

export interface StepMark {
  tab: FlowTab;
  label: string;
  number: number;
  done: boolean;
}

const BACK: Record<FlowTab, FlowLink | null> = {
  profile: null,
  dates: { tab: "profile", label: "← Back" },
  plan: { tab: "dates", label: "← Back" },
  guide: { tab: "plan", label: "← Back" },
};

/** What the bottom card should say, and which tab the Next button opens. */
export function flowCard(input: FlowInput): FlowCard {
  const hasChoices = input.dateCount + input.segmentCount > 0;
  const back = BACK[input.tab];
  if (input.tab === "profile") {
    if (input.vacationDays <= 0) {
      return {
        step: 1,
        missing: true,
        body: "Set a vacation-day balance above zero before moving on.",
        next: null,
        back,
        printExport: false,
      };
    }
    return {
      step: 1,
      missing: false,
      body: "Profile is set. Next, add the dates you'd like off, or pick segments in the order you want them.",
      next: { tab: "dates", label: "Next: Dates →" },
      back,
      printExport: false,
    };
  }
  if (input.tab === "dates") {
    if (!hasChoices) {
      return {
        step: 2,
        missing: true,
        body: "Add the dates you'd like off, or add at least one segment, before the plan can be built.",
        next: null,
        back,
        printExport: false,
      };
    }
    return {
      step: 2,
      missing: false,
      body: "Dates are in. Next, review the plan. Segments you ranked are used in your order, ahead of segments chosen from dates.",
      next: { tab: "plan", label: "Next: Plan →" },
      back,
      printExport: false,
    };
  }
  if (input.tab === "plan") {
    if (!hasChoices) {
      return {
        step: 3,
        missing: true,
        body: "Add dates or segments on the Dates tab before this plan can move forward.",
        next: null,
        back,
        printExport: false,
      };
    }
    if (input.planPicks <= 0) {
      return {
        step: 3,
        missing: true,
        body: "Nothing fits the day balance yet. Add vacation days on Profile, or remove a segment.",
        next: null,
        back,
        printExport: false,
      };
    }
    return {
      step: 3,
      missing: false,
      body: "The plan is ready. Next, open the guide to print it or copy the NSS lines.",
      next: { tab: "guide", label: "Next: Guide →" },
      back,
      printExport: false,
    };
  }
  return {
    step: 4,
    missing: input.planPicks <= 0,
    body: input.planPicks > 0
      ? "This is the last step. Print this guide, or export JSON to keep a copy of your setup."
      : "The plan is empty, so there is nothing to print yet. You can still export JSON to keep your setup.",
    next: null,
    back,
    printExport: true,
  };
}

/** Compact 1–4 marks for the tab bar. Guide is the destination, not an input step. */
export function stepMarks(input: Omit<FlowInput, "tab">): StepMark[] {
  const hasChoices = input.dateCount + input.segmentCount > 0;
  return [
    { tab: "profile", label: "Profile", number: 1, done: input.vacationDays > 0 },
    { tab: "dates", label: "Dates", number: 2, done: hasChoices },
    { tab: "plan", label: "Plan", number: 3, done: hasChoices && input.planPicks > 0 },
    { tab: "guide", label: "Guide", number: 4, done: false },
  ];
}
