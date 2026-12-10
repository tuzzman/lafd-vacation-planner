import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { exampleState } from "../src/domain/example";
import type { AppState } from "../src/domain/types";

function installMemoryStorage(): void {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
}

installMemoryStorage();

type StateApi = typeof import("../src/state");
let api: StateApi;

beforeAll(async () => {
  api = await import("../src/state");
});

beforeEach(() => {
  localStorage.clear();
  api.reloadFromStorage();
});

describe("example mode", () => {
  it("snapshots the current plan, then restores it on exit", () => {
    api.update((draft) => {
      draft.profile.seniority = 4;
      draft.profile.vacationDays = 18;
      draft.targets.push({ date: "2027-06-01", priority: "need", label: "Family event" });
    });
    api.loadExample();
    expect(api.isExampleMode()).toBe(true);
    expect(api.getState().profile.rank).toBe("Apparatus Operator");
    expect(api.getState().targets.some((item) => item.date === "2027-06-01")).toBe(false);

    api.update((draft) => {
      draft.profile.vacationDays = 6;
      draft.targets.push({ date: "2027-07-04", priority: "want", label: "Example only" });
    });
    api.exitExample();

    expect(api.isExampleMode()).toBe(false);
    expect(api.getState().profile.seniority).toBe(4);
    expect(api.getState().profile.vacationDays).toBe(18);
    expect(api.getState().targets).toEqual([{ date: "2027-06-01", priority: "need", label: "Family event" }]);
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBeNull();
    expect(localStorage.getItem("lafd-2027-example-mode-v1")).toBeNull();
  });

  it("keeps example mode and example edits across a reload", () => {
    api.update((draft) => {
      draft.profile.seniority = 9;
    });
    api.loadExample();
    api.update((draft) => {
      draft.profile.vacationDays = 10;
    });
    api.reloadFromStorage();
    expect(api.isExampleMode()).toBe(true);
    expect(api.getState().profile.vacationDays).toBe(10);
    expect(api.getState().profile.rank).toBe(exampleState().profile.rank);
    const saved = JSON.parse(localStorage.getItem("lafd-2027-own-plan-v1") ?? "{}") as AppState;
    expect(saved.profile.seniority).toBe(9);
  });

  it("does not overwrite the snapshot when the example is loaded again", () => {
    api.update((draft) => {
      draft.profile.seniority = 2;
      draft.targets.push({ date: "2027-03-03", priority: "need", label: "Appointment" });
    });
    api.loadExample();
    const snapshot = localStorage.getItem("lafd-2027-own-plan-v1");
    api.update((draft) => {
      draft.profile.seniority = 40;
      draft.targets.push({ date: "2027-08-01", priority: "want", label: "Scratch" });
    });
    api.loadExample();
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBe(snapshot);
    expect(api.getState().profile.seniority).toBeNull();
    expect(api.getState().targets.some((item) => item.date === "2027-08-01")).toBe(false);
    api.exitExample();
    expect(api.getState().profile.seniority).toBe(2);
    expect(api.getState().targets.map((item) => item.date)).toEqual(["2027-03-03"]);
  });

  it("returns to the empty default when there was no saved plan", () => {
    api.loadExample();
    expect(api.getState().targets.length).toBeGreaterThan(0);
    api.exitExample();
    expect(api.isExampleMode()).toBe(false);
    expect(api.getState().targets).toEqual([]);
    expect(api.getState().profile.rank).toBe("Firefighter");
    expect(api.getState().profile.vacationDays).toBe(24);
    expect(api.getState().profile.travel).toBe("local");
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBeNull();
  });

  it("import leaves example mode and drops the saved plan", () => {
    api.update((draft) => {
      draft.profile.seniority = 3;
    });
    api.loadExample();
    const imported = {
      version: 2,
      profile: { ...exampleState().profile, rank: "Captain I", vacationDays: 30, travel: "local", seniority: null },
      targets: [{ date: "2027-05-01", priority: "need", label: "Wedding" }],
      rules: exampleState().rules,
    };
    api.importPayload(JSON.stringify(imported));
    expect(api.isExampleMode()).toBe(false);
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBeNull();
    expect(api.getState().profile.rank).toBe("Captain I");
    expect(api.getState().profile.vacationDays).toBe(30);
    expect(api.getState().profile.seniority).toBeNull();
    expect(api.getState().targets.map((item) => item.date)).toEqual(["2027-05-01"]);
  });

  it("confirm erases the plan, the example snapshot, and example mode", () => {
    api.update((draft) => {
      draft.profile.seniority = 8;
      draft.targets.push({ date: "2027-09-01", priority: "need", label: "Wedding" });
    });
    api.loadExample();
    expect(api.confirmClearAll(true)).toBe(true);
    expect(api.isExampleMode()).toBe(false);
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBeNull();
    expect(localStorage.getItem("lafd-2027-example-mode-v1")).toBeNull();
    expect(api.getState().profile.seniority).toBeNull();
    expect(api.getState().profile.rank).toBe("Firefighter");
    expect(api.getState().targets).toEqual([]);
    const stored = JSON.parse(localStorage.getItem("lafd-2027-planner-v1") ?? "{}") as AppState;
    expect(stored.targets).toEqual([]);
    expect(stored.profile.seniority).toBeNull();
  });

  it("cancel leaves the plan and the example snapshot untouched", () => {
    api.update((draft) => {
      draft.profile.seniority = 5;
    });
    api.loadExample();
    const snapshot = localStorage.getItem("lafd-2027-own-plan-v1");
    const current = JSON.stringify(api.getState());
    expect(api.confirmClearAll(false)).toBe(false);
    expect(api.isExampleMode()).toBe(true);
    expect(localStorage.getItem("lafd-2027-own-plan-v1")).toBe(snapshot);
    expect(JSON.stringify(api.getState())).toBe(current);
    api.exitExample();
    expect(api.getState().profile.seniority).toBe(5);
  });
});
