import { ahCode, isBetweenShift, isWorkday, shiftRole, type Platoon } from "./domain/cycle";
import { friendly, friendlyShort, monthDay, monthName, weekdayName, weekdayShort } from "./domain/dates";
import { flowCard, stepMarks } from "./domain/flow";
import { buildPlan, type PlanPick, type PlanResult } from "./domain/optimize";
import { nssTable } from "./domain/nss";
import { rankCodes, type RankedCode } from "./domain/rank";
import { CSV_TEMPLATE, parseDates } from "./domain/schedule";
import { planningHolidays } from "./domain/holidays";
import { segment } from "./domain/segments";
import { priorityBadge, priorityPlain } from "./domain/priorityLabel";
import { CLEAR_ALL_CONFIRM, hasPlannerContents, IMPORT_REPLACE_CONFIRM, JSON_BACKUP_INTRO, JSON_BACKUP_POINTS } from "./domain/jsonHelp";
import { flightsOf, RANKS, type AppState, type Priority, type Target } from "./domain/types";
import { confirmClearAll, exitExample, exportPayload, getState, importPayload, isExampleMode, loadExample, replaceState, update } from "./state";

type Tab = "profile" | "dates" | "plan" | "guide";
type GuidePane = "nss" | "ah" | "holidays";
type MarkMode = "need" | "want" | "clear";

let tab: Tab = "profile";
let pane: GuidePane = "nss";
let markMode: MarkMode = "need";
let importPriority: Priority = "need";
let segmentPriority: Priority = "need";
let segmentDraft = "";
let message = "";
let focusedDay = "2027-02-16";
let cacheKey = "";
let cache: { plan: PlanResult; ranking: RankedCode[] } | null = null;
let renderToken = 0;

export function mount(root: HTMLElement): void {
  root.addEventListener("click", onClick);
  // Selects use change only. An input listener as well would render twice and reopen the iOS menu.
  root.addEventListener("change", onChange);
  root.addEventListener("keydown", onKey);
  render(root, { preserveScroll: false, focusKey: null });
}

/**
 * The view is one HTML string, so a selection replaces the DOM. Scroll and
 * focus are put back unless the user actually changed screens. Restoring
 * again on the next frames beats mobile browsers that reset scroll after the
 * click. A select, date, or time control is never focused: on iOS Safari that
 * opens the native menu again.
 */
function render(root: HTMLElement, options?: { preserveScroll?: boolean; focusKey?: string | null }): void {
  const preserveScroll = options?.preserveScroll ?? true;
  const y = preserveScroll ? window.scrollY : 0;
  const focusKey = options && "focusKey" in options ? options.focusKey ?? null : currentFocusKey();
  const token = ++renderToken;
  const picker = detachNativePicker(root);
  root.innerHTML = shell(getState());
  if (picker?.dataset.key) {
    const fresh = root.querySelector(`[data-key="${cssEscape(picker.dataset.key)}"]`);
    fresh?.replaceWith(picker);
  }
  const apply = () => {
    if (token !== renderToken) return;
    window.scrollTo(0, y);
    if (focusKey) {
      const next = root.querySelector<HTMLElement>(`[data-key="${cssEscape(focusKey)}"]`);
      if (next && document.activeElement !== next && !opensNativePicker(next)) next.focus({ preventScroll: true });
    }
    window.scrollTo(0, y);
  };
  apply();
  requestAnimationFrame(() => {
    apply();
    requestAnimationFrame(apply);
  });
  setTimeout(apply, 0);
}

/** Select, date, and time open a system menu. Focusing one on iOS opens it again. */
function opensNativePicker(element: HTMLElement): boolean {
  if (element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) return /^(date|time|datetime-local|month|week)$/.test(element.type);
  return false;
}

function detachNativePicker(root: HTMLElement): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active) || !opensNativePicker(active) || !active.dataset.key) return null;
  active.remove();
  return active;
}

let pickerRenderQueued = false;

/** One render after the native menu has closed. A second change in the same turn does not schedule another. */
function renderAfterNativePicker(root: HTMLElement): void {
  if (pickerRenderQueued) return;
  pickerRenderQueued = true;
  const active = document.activeElement;
  if (active instanceof HTMLElement && opensNativePicker(active)) active.blur();
  window.setTimeout(() => {
    pickerRenderQueued = false;
    render(root, { preserveScroll: true, focusKey: null });
  }, 0);
}

function currentFocusKey(): string | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active.dataset.key ?? null;
}

function renderLabeledText(text: string): string {
  return esc(text).replaceAll("[Need]", priorityBadge("need")).replaceAll("[Want]", priorityBadge("want"));
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function shell(state: AppState): string {
  const computed = ensureComputed(state);
  const plan = tab === "plan" || tab === "guide" ? computed : null;
  const planPicks = computed.plan.primary.length;
  return `
    <a class="skip" href="#main">Skip to content</a>
    <div class="app">
      <header class="top">
        <div class="brand">
          <p class="eyebrow">Unofficial planning aid</p>
          <h1>LAFD 2027 Vacation &amp; AH Planner</h1>
          <p class="sub">Platoon duty · vacation segments and Assign-Hire codes</p>
        </div>
        <button class="pill" data-key="jump:profile" data-platoon="${state.profile.platoon}" data-action="jump" data-tab="profile" type="button">
          ${state.profile.platoon} shift
        </button>
      </header>
      <p class="banner" role="note">
        <strong>Not an LAFD system.</strong> This is an unofficial planning aid. Verify every segment, frag day, and Assign-Hire code against the official Special Orders and NSS before you submit. Rules and dates can change.
      </p>
      ${isExampleMode() ? `
      <div class="example-banner" role="status">
        <p>You're viewing the anonymized C-shift example. Changes here won't affect your own plan. Edits are discarded when you exit. Export JSON downloads this example, not your own plan.</p>
        <button class="primary" type="button" data-key="exit-example" data-action="exit-example">Exit example</button>
      </div>` : ""}
      <main id="main">
        <section class="tab ${tab === "profile" ? "active" : ""}" data-panel="profile">${profileView(state, planPicks)}</section>
        <section class="tab ${tab === "dates" ? "active" : ""}" data-panel="dates">${datesView(state, planPicks)}</section>
        <section class="tab ${tab === "plan" ? "active" : ""}" data-panel="plan">${plan ? planView(state, plan.plan) : ""}</section>
        <section class="tab print-source ${tab === "guide" ? "active" : ""}" data-panel="guide">${plan ? guideView(state, plan.plan, plan.ranking) : ""}</section>
      </main>
      <nav class="nav" aria-label="Steps">
        ${stepMarks({
          vacationDays: state.profile.vacationDays,
          dateCount: state.targets.length,
          segmentCount: state.segments.length,
          planPicks,
        }).map((step) => navButton(step.tab, step.label, step.number, step.done)).join("")}
      </nav>
    </div>`;
}

function navButton(id: Tab, label: string, number: number, done: boolean): string {
  const current = tab === id;
  const mark = done && !current ? "✓" : String(number);
  return `<button type="button" data-key="tab:${id}" data-action="tab" data-tab="${id}" data-done="${done}" ${current ? 'aria-current="page"' : ""} aria-label="Step ${number} of 4, ${label}${done ? ", complete" : ""}"><span class="step-no" aria-hidden="true">${mark}</span><span>${label}</span></button>`;
}

function nextStep(state: AppState, which: Tab, planPicks: number): string {
  const card = flowCard({
    tab: which,
    vacationDays: state.profile.vacationDays,
    dateCount: state.targets.length,
    segmentCount: state.segments.length,
    planPicks,
  });
  const next = card.next
    ? `<button class="primary" type="button" data-key="next:${card.next.tab}" data-action="tab" data-tab="${card.next.tab}">${card.next.label}</button>`
    : "";
  const back = card.back
    ? `<button class="back-link" type="button" data-key="back:${card.back.tab}" data-action="tab" data-tab="${card.back.tab}">${card.back.label}</button>`
    : "";
  const extras = card.printExport
    ? `<div class="row">
        <button class="primary" type="button" data-key="guide-print" data-action="print">Print this guide</button>
        <button class="ghost" type="button" data-key="guide-export" data-action="export">Export JSON</button>
      </div>`
    : "";
  return `
    <aside class="next-step no-print">
      <p class="eyebrow">Step ${card.step} of 4</p>
      <p>${card.body}</p>
      ${extras}
      ${next}
      ${back}
    </aside>`;
}

function profileView(state: AppState, planPicks: number): string {
  const { profile, rules } = state;
  return `
    <article class="card">
      <h2>Who is planning</h2>
      <p class="help">Nothing here is sent anywhere. It stays in this browser. Do not put your name, employee id, or address in the labels.</p>
      ${message ? `<p class="msg" role="status">${esc(message)}</p>` : ""}
      <fieldset class="field">
        <legend>Platoon</legend>
        <div class="segmented" role="radiogroup" aria-label="Platoon">
          ${(["A", "B", "C"] as const).map((platoon) => `
            <button type="button" class="choice" data-key="platoon:${platoon}" data-platoon="${platoon}" data-action="platoon" data-value="${platoon}" aria-pressed="${profile.platoon === platoon}">${platoon} shift</button>
          `).join("")}
        </div>
      </fieldset>
      <label class="field">
        <span>Rank</span>
        <select data-key="field:rank" data-field="rank">
          ${RANKS.map((rank) => `<option ${rank === profile.rank ? "selected" : ""}>${esc(rank)}</option>`).join("")}
        </select>
      </label>
      <div class="field">
        <span id="days-label">Vacation days</span>
        <div class="stepper">
          <button type="button" data-key="days:-1" data-action="days" data-value="-1" aria-label="Fewer vacation days">−</button>
          <input id="days" aria-labelledby="days-label" data-key="field:days" data-field="days" type="number" min="0" max="96" inputmode="numeric" value="${profile.vacationDays}" />
          <button type="button" data-key="days:1" data-action="days" data-value="1" aria-label="More vacation days">+</button>
        </div>
        <p class="help">Counted in 12-hour days. One 24-hour shift costs 2. One segment (three shifts) costs 6.</p>
      </div>
      <label class="field">
        <span>Seniority position in rank <span class="tag">optional</span></span>
        <input data-key="field:seniority" data-field="seniority" type="number" min="1" inputmode="numeric" placeholder="Leave blank" value="${profile.seniority ?? ""}" />
        <p class="help">Used only as a reminder. The 10% vacation quota is per rank at the battalion, and this planner cannot see who else picked the same segment.</p>
      </label>
      <fieldset class="field">
        <legend>Travel</legend>
        <div class="segmented">
          <button type="button" data-key="travel:local" data-action="travel" data-value="local" aria-pressed="${profile.travel === "local"}">Local</button>
          <button type="button" data-key="travel:commuter" data-action="travel" data-value="commuter" aria-pressed="${profile.travel === "commuter"}">Commuter</button>
        </div>
        <p class="help">${profile.travel === "commuter"
          ? "Out of state. A day counts as home only inside a break of 3 or more off days."
          : "Any day you are off counts, including a single day between shifts."}</p>
      </fieldset>
      <div class="${profile.travel === "commuter" ? "" : "visually-hidden"}">
        <label class="check"><input data-key="field:flyOutMorning" data-field="flyOutMorning" type="checkbox" ${profile.flyOutMorning ? "checked" : ""} /><span>Fly out the morning after a shift<small>The first day of a long break counts as home.</small></span></label>
        <label class="check"><input data-key="field:lateFlightBack" data-field="lateFlightBack" type="checkbox" ${profile.lateFlightBack ? "checked" : ""} /><span>Late flight back the night before the next shift<small>The last day of a long break counts as home.</small></span></label>
      </div>
      <h3>How the plan chooses</h3>
      <label class="check"><input data-key="field:preferShiftTiedToBreak" data-field="preferShiftTiedToBreak" type="checkbox" ${rules.preferShiftTiedToBreak ? "checked" : ""} /><span>Prefer single shifts tied to a 4-day<small>A ${priorityBadge("need")} date on the middle shift takes the whole segment instead of an isolated day.</small></span></label>
      <label class="check"><input data-key="field:betweenShiftTakesSegment" data-field="betweenShiftTakesSegment" type="checkbox" ${rules.betweenShiftTakesSegment ? "checked" : ""} /><span>A ${priorityBadge("need")} date on a between-shift day takes the segment<small>That single off day is not a long enough break until the shifts around it are off too.</small></span></label>
      <label class="check"><input data-key="field:considerHolidays" data-field="considerHolidays" type="checkbox" ${rules.considerHolidays ? "checked" : ""} /><span>Factor in 2027 holidays<small>Worked holidays are light extras. Holiday off-days sink to the bottom of the Assign-Hire list.</small></span></label>
      <label class="check"><input data-key="field:commuterHomeModel" data-field="commuterHomeModel" type="checkbox" ${rules.commuterHomeModel ? "checked" : ""} /><span>Commuter home model<small>Only breaks of 3 or more off days count as covered.</small></span></label>
      <fieldset class="field">
        <legend>Most shifts in a row I'm willing to work</legend>
        <p class="help">This reorders Assign-Hire codes. Each code is checked against your regular shifts for 2027, and a day already covered by planned vacation is not counted as worked. You are assigned two codes, so a code is also checked together with each code ranked above it. A code that would run longer than the limit is listed after codes that stay within it. No limit keeps the current order.</p>
        <div class="segmented stretch" role="radiogroup" aria-label="Most shifts in a row I'm willing to work">
          <button type="button" data-key="stretch:none" data-action="work-stretch" data-value="none" aria-pressed="${rules.workStretch === "none"}">No limit</button>
          <button type="button" data-key="stretch:72" data-action="work-stretch" data-value="72" aria-pressed="${rules.workStretch === "72"}">3 shifts / 72 hours</button>
          <button type="button" data-key="stretch:48" data-action="work-stretch" data-value="48" aria-pressed="${rules.workStretch === "48"}">2 shifts / 48 hours</button>
        </div>
      </fieldset>
      <div class="stack" style="margin-top:0.8rem">
        <button class="primary" type="button" data-key="example" data-action="example">Load the anonymized C-shift example</button>
        <details class="json-help">
          <summary>What is Export / Import JSON?</summary>
          <p>${renderLabeledText(JSON_BACKUP_INTRO)}</p>
          <ul>
            ${JSON_BACKUP_POINTS.map((point) => `<li>${renderLabeledText(point)}</li>`).join("")}
          </ul>
        </details>
        <button class="ghost" type="button" data-key="export" data-action="export">Export JSON</button>
        <label class="ghost" style="display:block;text-align:center;padding:0.7rem">Import JSON
          <input class="visually-hidden" data-key="field:import-json" data-field="import-json" type="file" accept="application/json,.json" />
        </label>
        <button class="danger" type="button" data-key="clear-all" data-action="clear-all">Clear all data</button>
      </div>
    </article>
    <article class="card">
      <h2>What this will not do</h2>
      <p class="help">It does not log in to NSS, does not know your battalion’s quota, and does not assign codes. Six rounds can award six choices. The first six lines of the guide are sized to your day balance. Anything after that is a substitute if an earlier choice is gone. Linked segment lines (Segment #2, or consecutive segments) are all-or-nothing, so the guide keeps every segment on Segment #1 alone.</p>
    </article>
    ${nextStep(state, "profile", planPicks)}`;
}

function datesView(state: AppState, planPicks: number): string {
  const [year, month] = state.month.split("-").map(Number);
  const cells = monthCells(year, month);
  const targetByDate = new Map(state.targets.map((target) => [target.date, target]));
  const focus = targetByDate.get(focusedDay);
  const platoon = state.profile.platoon;
  return `
    <article class="card">
      <div class="cal-head">
        <button class="icon-btn" type="button" data-key="month:-1" data-action="month" data-value="-1" aria-label="Previous month">‹</button>
        <h2>${monthName(month - 1)} ${year}</h2>
        <button class="icon-btn" type="button" data-key="month:1" data-action="month" data-value="1" aria-label="Next month">›</button>
      </div>
      <p class="help">${platoon} shift work days are shaded. Add the dates you'd like off, then mark each one with a priority. Or pick whole segments below, in the order you want them awarded. Off days show that day’s Assign-Hire code.</p>
      <div class="mode" role="radiogroup" aria-label="Priority for the next date you tap">
        <button type="button" data-key="mark:need" data-action="mark" data-value="need" aria-pressed="${markMode === "need"}" aria-label="Set the next date to priority Need">${priorityBadge("need")}</button>
        <button type="button" data-key="mark:want" data-action="mark" data-value="want" aria-pressed="${markMode === "want"}" aria-label="Set the next date to priority Want">${priorityBadge("want")}</button>
        <button type="button" data-key="mark:clear" data-action="mark" data-value="clear" aria-pressed="${markMode === "clear"}">Clear</button>
      </div>
      <p class="priority-legend">${priorityBadge("need")} is must-have and is covered first. ${priorityBadge("want")} is nice-to-have and is covered if days remain.</p>
      <div class="dow" aria-hidden="true">${["S", "M", "T", "W", "T", "F", "S"].map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="grid" role="grid" aria-label="${monthName(month - 1)} ${year}">
        ${cells.map((iso) => iso ? dayButton(iso, platoon, targetByDate.get(iso)) : `<span class="blank"></span>`).join("")}
      </div>
      <ul class="legend">
        <li><i class="swatch ${platoon.toLowerCase()}"></i> ${platoon} works</li>
      </ul>
      <div class="detail" aria-live="polite">
        <strong>${weekdayName(focusedDay)}, ${friendly(focusedDay)}</strong>
        <p class="help" style="margin:0.3rem 0 0">${dayDetail(platoon, focusedDay, focus)}</p>
      </div>
    </article>
    ${segmentsCard(state)}
    <article class="card">
      <h2>Marked dates</h2>
      ${state.targets.length === 0 ? `<p class="help">None yet. Tap a day, or import a list.</p>` : `
        <ul class="chips">
          ${state.targets.map((target) => `
            <li>
              <div class="row">
                <strong>${friendlyShort(target.date)}</strong>
                <button class="text-btn" type="button" data-key="priority:${target.date}" data-action="priority" data-date="${target.date}" data-value="${target.priority === "need" ? "want" : "need"}" aria-label="Change ${friendly(target.date)} to priority ${target.priority === "need" ? "Want" : "Need"}">${priorityBadge(target.priority)}</button>
                <button class="text-btn" type="button" data-key="remove:${target.date}" data-action="remove" data-date="${target.date}">Remove</button>
              </div>
              <label class="visually-hidden" for="label-${target.date}">Label for ${friendly(target.date)}</label>
              <input id="label-${target.date}" data-key="label:${target.date}" data-field="label" data-date="${target.date}" value="${esc(target.label)}" />
            </li>`).join("")}
        </ul>`}
    </article>
    <article class="card">
      <h2>Import dates</h2>
      <p class="help">Paste a CSV, one date per line, an .ics calendar, or an HTML table. A line can be 2/16/2027, 2027-02-16, or Feb 16. Dates outside 2027 are skipped. If the file names a priority, that ${priorityBadge("need")} or ${priorityBadge("want")} label is used instead of the default below.</p>
      <fieldset class="field">
        <legend>Default priority for dates in this import</legend>
        <div class="segmented">
          <button type="button" data-key="import-priority:need" data-action="import-priority" data-value="need" aria-pressed="${importPriority === "need"}" aria-label="Default import priority Need">${priorityBadge("need")}</button>
          <button type="button" data-key="import-priority:want" data-action="import-priority" data-value="want" aria-pressed="${importPriority === "want"}" aria-label="Default import priority Want">${priorityBadge("want")}</button>
        </div>
      </fieldset>
      <label class="field"><span>Paste dates, CSV, ICS, or a table</span><textarea data-key="field:schedule" data-field="schedule" placeholder="2/16/2027 Family event&#10;2027-04-20 Wedding&#10;Feb 16"></textarea></label>
      <div class="row">
        <button class="primary" type="button" data-key="import-text" data-action="import-text">Add these dates</button>
        <label class="ghost">Choose a file
          <input class="visually-hidden" data-field="schedule-file" type="file" accept=".csv,.ics,.ical,.html,.htm,.txt,text/calendar,text/csv,text/html,text/plain" />
        </label>
        <button class="ghost" type="button" data-key="template" data-action="template">CSV template</button>
      </div>
      ${message ? `<p class="msg" role="status">${esc(message)}</p>` : ""}
    </article>
    ${nextStep(state, "dates", planPicks)}`;
}

function segmentsCard(state: AppState): string {
  const platoon = state.profile.platoon;
  const rows = state.segments.map((item, index) => {
    const range = segment(platoon, item.number);
    const label = `Segment ${item.number} · ${monthDay(range.start)}–${monthDay(range.end)}`;
    return `
      <li class="segment-row">
        <span class="rank-no">${index + 1}</span>
        <div class="segment-copy">
          <strong>${label}</strong>
          <span class="help">6 days</span>
        </div>
        <div class="segment-actions">
          <button class="text-btn" type="button" data-key="segment-priority:${item.number}" data-action="segment-priority" data-index="${index}" data-value="${item.priority === "need" ? "want" : "need"}" aria-label="Change segment ${item.number} to priority ${item.priority === "need" ? "Want" : "Need"}">${priorityBadge(item.priority)}</button>
          <button class="text-btn" type="button" data-key="segment-up:${item.number}" data-action="segment-move" data-index="${index}" data-value="-1" ${index === 0 ? "disabled" : ""} aria-label="Move segment ${item.number} up">Up</button>
          <button class="text-btn" type="button" data-key="segment-down:${item.number}" data-action="segment-move" data-index="${index}" data-value="1" ${index === state.segments.length - 1 ? "disabled" : ""} aria-label="Move segment ${item.number} down">Down</button>
          <button class="text-btn" type="button" data-key="segment-remove:${item.number}" data-action="segment-remove" data-index="${index}" aria-label="Remove segment ${item.number}">Remove</button>
        </div>
      </li>`;
  }).join("");
  return `
    <article class="card">
      <h2>My segments</h2>
      <p class="help">Add segments by number, from 1 to 41, in the order you would like them awarded. Each one costs 6 vacation days and is entered on Segment #1 only. ${priorityBadge("need")} segments are taken before ${priorityBadge("want")} segments, and both come ahead of a segment the planner would choose from a date. Up and Down change that order.</p>
      <div class="segmented" role="radiogroup" aria-label="Priority for the next segment">
        <button type="button" data-key="segment-priority-mode:need" data-action="segment-priority-mode" data-value="need" aria-pressed="${segmentPriority === "need"}" aria-label="New segments use priority Need">${priorityBadge("need")}</button>
        <button type="button" data-key="segment-priority-mode:want" data-action="segment-priority-mode" data-value="want" aria-pressed="${segmentPriority === "want"}" aria-label="New segments use priority Want">${priorityBadge("want")}</button>
      </div>
      <div class="row add-segment">
        <label class="field grow"><span>Segment number</span>
          <input data-key="field:segment-number" data-field="segment-number" type="number" min="1" max="41" inputmode="numeric" placeholder="1–41" value="${esc(segmentDraft)}" />
        </label>
        <button class="primary" type="button" data-key="add-segment" data-action="add-segment">Add segment</button>
      </div>
      ${state.segments.length === 0 ? `<p class="help">None yet. The plan can still be built from dates alone.</p>` : `<ol class="segment-list">${rows}</ol>`}
    </article>`;
}

function dayButton(iso: string, platoon: Platoon, target: Target | undefined): string {
  const work = isWorkday(platoon, iso);
  const code = ahCode(platoon, iso);
  const mark = target ? (target.priority === "need" ? "marked-must" : "marked-nice") : "";
  const label = `${weekdayName(iso)} ${friendly(iso)}. ${work ? `${platoon} works` : `Off, code ${code}`}${target ? `. ${target.label}` : ""}`;
  return `<button type="button" class="day ${work ? `work-${platoon}` : "off-day"} ${mark}" role="gridcell" data-key="day:${iso}" data-action="day" data-date="${iso}" aria-label="${esc(label)}" aria-pressed="${target ? "true" : "false"}">
    <span class="num">${Number(iso.slice(8))}</span>
    <span class="meta">${work ? "Work" : esc(code ?? "")}</span>
    ${target ? `<span class="flag"></span>` : ""}
  </button>`;
}

function dayDetail(platoon: Platoon, iso: string, target: Target | undefined): string {
  if (isWorkday(platoon, iso)) {
    const role = shiftRole(platoon, iso);
    const tied = role === "first" || role === "last";
    return `${platoon} shift works this day (${role} shift of the three${tied ? ", next to a 4-day" : ", the middle shift"}).${target ? ` Marked: ${target.label}.` : ""}`;
  }
  const code = ahCode(platoon, iso);
  const between = isBetweenShift(platoon, iso);
  return `Off. Assign-Hire code ${code}. ${between ? "Single day between two shifts." : "Inside the 4-day."}${target ? ` Marked: ${target.label}.` : ""}`;
}

function planView(state: AppState, plan: PlanResult): string {
  return `
    <article class="card">
      <h2>Your ${state.profile.vacationDays}-day plan</h2>
      <p class="help">${state.profile.platoon} shift · ${state.profile.rank} · ${state.profile.travel === "commuter" ? "commuter" : "local"}. Ranked ${priorityBadge("need")} segments come first, then ${priorityBadge("need")} dates, then ranked ${priorityBadge("want")} segments, then ${priorityBadge("want")} dates. Change the rules on Profile and this rebuilds.</p>
      <div class="stats">
        <div class="stat"><b>${plan.daysUsed}/${plan.budget}</b><span>days in the plan</span></div>
        <div class="stat"><b>${plan.needs.covered}/${plan.needs.total}</b><span>${priorityBadge("need")} covered</span></div>
        <div class="stat"><b>${plan.wants.covered}/${plan.wants.total}</b><span>${priorityBadge("want")} covered</span></div>
      </div>
      <div class="stack">
        ${plan.primary.map((pick, index) => pickCard(pick, index + 1, state)).join("")}
        ${plan.backups.length ? `<h3>Backups, if an earlier choice is gone</h3>` : ""}
        ${plan.backups.map((pick, index) => pickCard(pick, plan.primary.length + index + 1, state)).join("")}
      </div>
      <ul class="notes">${plan.notes.map((note) => `<li>${renderLabeledText(note)}</li>`).join("")}</ul>
    </article>
    <article class="card">
      <h2>Coverage</h2>
      <ul class="chips">
        ${plan.coverage.map((row) => `
          <li>
            <div><strong>${friendlyShort(row.date)}</strong> ${esc(row.label)}${row.natural ? " · already off" : ""}</div>
            <span class="tag ${row.covered ? "want" : "must"}">${row.covered ? "Covered" : "Open"} ${priorityBadge(row.priority)}</span>
          </li>`).join("")}
        ${plan.uncovered.length ? `<p class="help">${renderLabeledText(`Still open: ${plan.uncovered.map((row) => `${friendlyShort(row.date)} ${priorityPlain(row.priority)}`).join(", ")}.`)}</p>` : `<p class="help">Every marked date is covered.</p>`}
      </ul>
    </article>
    ${nextStep(state, "plan", plan.primary.length)}`;
}

function pickCard(pick: PlanPick, index: number, state: AppState): string {
  const labels = new Map(state.targets.map((target) => [target.date, target.label]));
  const title = pick.kind === "segment"
    ? `Segment ${pick.segment}`
    : `${weekdayShort(pick.shifts[0])} ${friendlyShort(pick.shifts[0])} shift`;
  const range = pick.kind === "segment" ? `${friendlyShort(pick.segmentStart!)}–${friendlyShort(pick.segmentEnd!)} · ` : "";
  const covers = pick.covers.length
    ? pick.covers.map((date) => `${friendlyShort(date)} ${labels.get(date) ?? ""}`.trim()).join(", ")
    : `No extra date. It still protects the break around a ${priorityPlain("need")} date.`;
  return `
    <article class="pick ${pick.role === "backup" ? "backup" : ""}">
      <header>
        <h3>${index}. ${title}</h3>
        <span class="tag">${pick.role === "backup" ? "Backup" : `${pick.dayCost} days`}</span>
      </header>
      <p class="help" style="margin:0">${range}${pick.kind === "segment" ? `shifts ${pick.shifts.map(friendlyShort).join(", ")}` : pick.shiftRole === "middle" ? "Middle shift" : "Tied to a 4-day"}</p>
      <p class="entry"><span class="visually-hidden">NSS line. </span>${esc(pick.line)} → ${esc(pick.entry)}</p>
      <p class="help" style="margin:0">${renderLabeledText(covers.startsWith("No extra") ? covers : `Covers ${covers}`)}</p>
    </article>`;
}

function stretchLimitLine(value: AppState["rules"]["workStretch"]): string {
  if (value === "72") return "Limit: 3 shifts in a row (72 hours).";
  if (value === "48") return "Limit: 2 shifts in a row (48 hours).";
  return "Limit: no cap on shifts in a row.";
}

function guideView(state: AppState, plan: PlanResult, ranking: RankedCode[]): string {
  const holidays = planningHolidays(state.profile.platoon);
  return `
    <article class="card">
      <h2>One-page card</h2>
      <p class="help">${esc(state.profile.rank)} · ${state.profile.platoon} shift · ${state.profile.vacationDays} days · ${state.profile.travel}. Unofficial. Check Special Orders and NSS.</p>
      <div class="no-print row">
        <button class="primary" type="button" data-key="print" data-action="print">Print this guide</button>
      </div>
      <ol class="chips" style="margin-top:0.8rem">
        ${plan.picks.map((pick) => `<li><div><strong>${pick.kind === "segment" ? `Segment ${pick.segment}` : friendly(pick.shifts[0])}</strong><div class="entry">${esc(pick.line)} → ${esc(pick.entry)}</div></div><span class="tag">${pick.role}</span></li>`).join("")}
      </ol>
      <p class="help">Round k, choice 1 is master-list item k. If every earlier choice is open, rounds 1–6 award the first six lines. Later lines are substitutes. Leave Segment #2 blank.</p>
    </article>
    <div class="tabs no-print" role="tablist" aria-label="Guide sections">
      <button type="button" data-key="pane:nss" data-action="pane" data-value="nss" aria-pressed="${pane === "nss"}">NSS form</button>
      <button type="button" data-key="pane:ah" data-action="pane" data-value="ah" aria-pressed="${pane === "ah"}">AH codes</button>
      <button type="button" data-key="pane:holidays" data-action="pane" data-value="holidays" aria-pressed="${pane === "holidays"}">Holidays</button>
    </div>
    <section class="pane ${pane === "nss" ? "active" : ""}" id="pane-nss">
      <article class="card">
        <h2>NSS rounds</h2>
        <p class="help">Six rounds, ten choices. A segment goes on Segment #1 only. A shift is a Frag. Day with 24 selected and AM/PM left blank.</p>
        <div class="table-wrap">
          <table>
            <caption class="visually-hidden">Vacation request rounds</caption>
            <thead><tr><th scope="col">Round</th>${Array.from({ length: 10 }, (_, i) => `<th scope="col">Choice ${i + 1}</th>`).join("")}</tr></thead>
            <tbody>
              ${roundRows(plan.picks)}
            </tbody>
          </table>
        </div>
      </article>
    </section>
    <section class="pane ${pane === "ah" ? "active" : ""}" id="pane-ah">
      <article class="card">
        <h2>${state.profile.platoon}-shift Assign-Hire order</h2>
        <p class="help">${stretchLimitLine(state.rules.workStretch)} Most preferred to work is 1. Least preferred is 18. NSS Related asks you to rank all 18. You are assigned two. Neighboring codes in one work block can stack: on C shift the between-shift pairs C7+C8, C13+C14, and C1+C2 make 120 hours, and a between-shift code plus the near-edge 4-day code makes 96 hours. Between-shift codes come first because those days do not build a home block.</p>
        <div class="stack">
          ${ranking.map((item) => `
            <article class="code-row">
              <div class="code-no">${item.rank}</div>
              <div class="code-body">
                <div class="code-name">${item.code}</div>
                <p class="reason">${renderLabeledText(item.reason)}</p>
              </div>
            </article>`).join("")}
        </div>
      </article>
    </section>
    <section class="pane ${pane === "holidays" ? "active" : ""}" id="pane-holidays">
      <article class="card">
        <h2>2027 holidays for ${state.profile.platoon} shift</h2>
        <p class="help">“Off” means that date is already your platoon’s day off, and the code is the Assign-Hire code for it. “Work” means it is a regular shift.</p>
        <div class="stack">
          ${holidays.map((row) => `
            <article class="hol-row">
              <div>
                <strong>${esc(row.holiday.name)}</strong>
                <div class="help" style="margin:0">${row.weekday}, ${friendly(row.holiday.date)}</div>
              </div>
              <div class="${row.works ? "on" : "off"}">${row.works ? "Work" : `Off ${row.code}`}</div>
            </article>`).join("")}
        </div>
        <p class="help">A segment that includes Thanksgiving, Christmas Eve, or Christmas requires a work guarantor, and so does a single vacation day on New Year’s Day, Easter, July 4, Thanksgiving, Christmas Eve, or Christmas. This planner does not find a guarantor for you.</p>
        <p class="help">B segment 1 and A segment 41 are printed in Special Order No. 2 as a single in-year shift (1/2/2027 and 12/30). The planner uses the full 13-day range so all three shifts stay with the segment.</p>
      </article>
    </section>
    ${nextStep(state, "guide", plan.primary.length)}`;
}

function roundRows(picks: PlanPick[]): string {
  const cells = nssTable(picks);
  let html = "";
  for (let round = 1; round <= 6; round += 1) {
    html += `<tr><th scope="row">Round ${round}</th>`;
    for (let choice = 1; choice <= 10; choice += 1) {
      const cell = cells.find((item) => item.round === round && item.choice === choice);
      const pick = cell?.pick;
      html += pick
        ? `<td><strong>${esc(pick.line)}</strong><br>${esc(pick.entry)}</td>`
        : `<td class="blank-cell">—</td>`;
    }
    html += `</tr>`;
  }
  return html;
}

function ensureComputed(state: AppState): { plan: PlanResult; ranking: RankedCode[] } {
  const key = JSON.stringify({ profile: state.profile, targets: state.targets, rules: state.rules, segments: state.segments });
  if (cache && cacheKey === key) return cache;
  const plan = buildPlan({
    platoon: state.profile.platoon,
    budget: state.profile.vacationDays,
    targets: state.targets,
    segments: state.segments,
    rules: state.rules,
    flights: flightsOf(state.profile),
  });
  const ranking = rankCodes({
    platoon: state.profile.platoon,
    vacationShifts: plan.primary.flatMap((pick) => pick.shifts),
    segments: plan.primary.flatMap((pick) => (pick.segment ? [pick.segment] : [])),
    targets: state.targets,
    commuter: state.rules.commuterHomeModel,
    flights: flightsOf(state.profile),
    considerHolidays: state.rules.considerHolidays,
    workStretch: state.rules.workStretch,
  });
  cache = { plan, ranking };
  cacheKey = key;
  return cache;
}

function onClick(event: Event): void {
  const target = (event.target as HTMLElement).closest<HTMLElement>("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  const root = document.getElementById("app");
  if (!root) return;
  if (action === "tab" || action === "jump") {
    const next = (target.dataset.tab as Tab) || "profile";
    const changed = next !== tab;
    tab = next;
    render(root, { preserveScroll: !changed, focusKey: `tab:${next}` });
    return;
  }
  if (action === "pane") {
    pane = target.dataset.value as GuidePane;
    render(root);
    return;
  }
  if (action === "work-stretch") {
    const value = target.dataset.value === "72" || target.dataset.value === "48" ? target.dataset.value : "none";
    update((draft) => { draft.rules.workStretch = value; });
    render(root);
    return;
  }
  if (action === "platoon") {
    const platoon = target.dataset.value as Platoon;
    update((draft) => { draft.profile.platoon = platoon; });
    render(root);
    return;
  }
  if (action === "travel") {
    const travel = target.dataset.value === "commuter" ? "commuter" : "local";
    update((draft) => {
      draft.profile.travel = travel;
      if (travel === "commuter") {
        draft.rules.commuterHomeModel = true;
        draft.rules.betweenShiftTakesSegment = true;
        draft.rules.preferShiftTiedToBreak = true;
        draft.profile.flyOutMorning = true;
        draft.profile.lateFlightBack = true;
      } else {
        draft.rules.commuterHomeModel = false;
        draft.rules.betweenShiftTakesSegment = false;
      }
    });
    render(root);
    return;
  }
  if (action === "days") {
    const delta = Number(target.dataset.value);
    update((draft) => { draft.profile.vacationDays = clamp(draft.profile.vacationDays + delta, 0, 96); });
    render(root);
    return;
  }
  if (action === "mark") {
    markMode = target.dataset.value as MarkMode;
    render(root);
    return;
  }
  if (action === "month") {
    shiftMonth(Number(target.dataset.value));
    render(root);
    return;
  }
  if (action === "day") {
    const date = target.dataset.date!;
    focusedDay = date;
    applyMark(date);
    render(root);
    return;
  }
  if (action === "import-priority") {
    importPriority = target.dataset.value === "want" ? "want" : "need";
    render(root);
    return;
  }
  if (action === "priority") {
    const date = target.dataset.date!;
    const priority: Priority = target.dataset.value === "want" ? "want" : "need";
    update((draft) => {
      const item = draft.targets.find((entry) => entry.date === date);
      if (item) item.priority = priority;
    });
    render(root);
    return;
  }
  if (action === "template") {
    download("dates-template.csv", CSV_TEMPLATE, "text/csv");
    return;
  }
  if (action === "segment-priority-mode") {
    segmentPriority = target.dataset.value === "want" ? "want" : "need";
    render(root);
    return;
  }
  if (action === "add-segment") {
    const number = Number(segmentDraft);
    if (!Number.isInteger(number) || number < 1 || number > 41) {
      message = "Enter a segment number from 1 to 41.";
      render(root);
      return;
    }
    if (getState().segments.some((item) => item.number === number)) {
      message = `Segment ${number} is already in your list.`;
      render(root);
      return;
    }
    update((draft) => {
      draft.segments.push({ number, priority: segmentPriority });
    });
    segmentDraft = "";
    message = `Added segment ${number}.`;
    render(root);
    return;
  }
  if (action === "segment-move") {
    const index = Number(target.dataset.index);
    const dir = Number(target.dataset.value);
    update((draft) => {
      const next = index + dir;
      if (next < 0 || next >= draft.segments.length) return;
      const [item] = draft.segments.splice(index, 1);
      draft.segments.splice(next, 0, item);
    });
    render(root);
    return;
  }
  if (action === "segment-priority") {
    const index = Number(target.dataset.index);
    const priority: Priority = target.dataset.value === "want" ? "want" : "need";
    update((draft) => {
      const item = draft.segments[index];
      if (item) item.priority = priority;
    });
    render(root);
    return;
  }
  if (action === "segment-remove") {
    const index = Number(target.dataset.index);
    update((draft) => {
      if (index >= 0 && index < draft.segments.length) draft.segments.splice(index, 1);
    });
    render(root);
    return;
  }
  if (action === "remove") {
    const date = target.dataset.date!;
    update((draft) => { draft.targets = draft.targets.filter((item) => item.date !== date); });
    render(root);
    return;
  }
  if (action === "example") {
    loadExample();
    segmentDraft = "";
    message = "Loaded the anonymized C-shift example. No name is stored. Exit example to return to your own plan.";
    tab = "plan";
    render(root, { preserveScroll: false, focusKey: "tab:plan" });
    return;
  }
  if (action === "exit-example") {
    exitExample();
    message = "Back to your own plan.";
    render(root, { preserveScroll: true, focusKey: "example" });
    return;
  }
  if (action === "clear-all") {
    if (!confirmClearAll(window.confirm(CLEAR_ALL_CONFIRM))) return;
    segmentDraft = "";
    message = "Cleared. This browser is back to a fresh planner.";
    tab = "profile";
    render(root, { preserveScroll: false, focusKey: "clear-all" });
    return;
  }
  if (action === "export") {
    download("lafd-2027-plan.json", exportPayload());
    message = isExampleMode()
      ? "Exported the example. This file is not your own plan."
      : "Exported. That file is a backup of your setup. Keep it somewhere safe.";
    render(root);
    return;
  }
  if (action === "import-text") {
    const box = root.querySelector<HTMLTextAreaElement>("[data-field=schedule]");
    ingest(box?.value ?? "");
    render(root);
    return;
  }
  if (action === "print") {
    window.print();
  }
}

function onChange(event: Event): void {
  const input = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const field = input.dataset.field;
  const root = document.getElementById("app");
  if (!field || !root) return;
  if (field === "segment-number") {
    segmentDraft = input.value;
    return;
  }
  if (field === "rank") {
    update((draft) => { draft.profile.rank = input.value; });
    renderAfterNativePicker(root);
    return;
  }
  if (field === "days") {
    update((draft) => { draft.profile.vacationDays = clamp(Number(input.value), 0, 96); });
    render(root);
    return;
  }
  if (field === "seniority") {
    update((draft) => {
      const value = input.value.trim();
      draft.profile.seniority = value ? clamp(Number(value), 1, 9999) : null;
    });
    return;
  }
  if (field === "flyOutMorning" || field === "lateFlightBack") {
    const checked = (input as HTMLInputElement).checked;
    update((draft) => { draft.profile[field] = checked; });
    render(root);
    return;
  }
  if (field === "label") {
    const date = input.dataset.date;
    if (!date) return;
    update((draft) => {
      const item = draft.targets.find((entry) => entry.date === date);
      if (item) item.label = input.value.slice(0, 80);
    });
    return;
  }
  if (field === "preferShiftTiedToBreak" || field === "betweenShiftTakesSegment" || field === "considerHolidays" || field === "commuterHomeModel") {
    const checked = (input as HTMLInputElement).checked;
    update((draft) => { draft.rules[field] = checked; });
    render(root);
    return;
  }
  if (field === "import-json" || field === "schedule-file") {
    const file = (input as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      if (field === "import-json") {
        try {
          const replacingExample = isExampleMode();
          const confirmText = replacingExample
            ? "Import JSON replaces everything, leaves the example, and discards the saved copy of your own plan. Continue?"
            : IMPORT_REPLACE_CONFIRM;
          if ((replacingExample || hasPlannerContents(getState())) && !window.confirm(confirmText)) {
            input.value = "";
            return;
          }
          message = importPayload(text);
          tab = "plan";
          render(root, { preserveScroll: false, focusKey: "tab:plan" });
          return;
        } catch (error) {
          message = error instanceof Error ? error.message : "Could not import that file.";
          input.value = "";
        }
      } else ingest(text);
      render(root);
    };
    reader.readAsText(file);
  }
}

function onKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  if (!target.dataset.date || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
  event.preventDefault();
  const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" ? -7 : 7;
  const next = shiftIso(target.dataset.date, step);
  if (!next.startsWith("2027")) return;
  const root = document.getElementById("app");
  if (!root) return;
  focusedDay = next;
  update((draft) => { draft.month = next.slice(0, 7); });
  render(root, { preserveScroll: true, focusKey: `day:${next}` });
}

function applyMark(date: string): void {
  update((draft) => {
    const index = draft.targets.findIndex((item) => item.date === date);
    if (markMode === "clear") {
      if (index >= 0) draft.targets.splice(index, 1);
      return;
    }
    const existing = index >= 0 ? draft.targets[index] : undefined;
    const next: Target = existing
      ? { ...existing, priority: markMode }
      : { date, priority: markMode, label: markMode === "need" ? "Need" : "Want" };
    if (index >= 0) draft.targets[index] = next;
    else draft.targets.push(next);
    draft.targets.sort((a, b) => a.date.localeCompare(b.date));
  });
}

function ingest(text: string): void {
  const events = parseDates(text);
  if (!events.length) {
    message = "No 2027 dates found. Use one date per line, a CSV, or a calendar file.";
    return;
  }
  let added = 0;
  update((draft) => {
    const have = new Set(draft.targets.map((item) => item.date));
    for (const event of events) {
      if (have.has(event.date)) continue;
      const priority = event.priority ?? importPriority;
      draft.targets.push({
        date: event.date,
        priority,
        label: event.label || (priority === "need" ? "Need" : "Want"),
      });
      have.add(event.date);
      added += 1;
    }
    draft.targets.sort((a, b) => a.date.localeCompare(b.date));
  });
  message = added ? `Added ${added} date${added === 1 ? "" : "s"}.` : "Those dates were already marked.";
}

function shiftMonth(delta: number): void {
  update((draft) => {
    const [year, month] = draft.month.split("-").map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    if (date.getFullYear() !== 2027) return;
    draft.month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    focusedDay = `${draft.month}-01`;
  });
}

function monthCells(year: number, month: number): Array<string | null> {
  const first = new Date(year, month - 1, 1).getDay();
  const count = new Date(year, month, 0).getDate();
  const cells: Array<string | null> = Array.from({ length: first }, () => null);
  for (let day = 1; day <= count; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function shiftIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function download(filename: string, text: string, type = "application/json"): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export function resetViewForTests(): void {
  tab = "profile";
  replaceState(getState());
}
