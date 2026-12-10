# LAFD 2027 Vacation & AH Planner

An unofficial, phone-friendly planner for Los Angeles Fire Department platoon-duty members choosing **2027 vacation segments** and ranking the **18 Coded Assign-Hire codes** for their shift.

It runs entirely in the browser. There is no account, no server, and no analytics. Plans stay in `localStorage` on the device. Export JSON downloads a backup of that setup. Import JSON loads the file and replaces what is currently in the planner. Clearing browser data, using a private window, or switching devices starts you over.

**This is not an LAFD system and not NSS.** Segment numbers, the FLSA cycle, and holiday patterns are planning aids derived from the 2027 Special Order and coded Assign-Hire materials. Confirm every choice against the official Special Orders and the Network Staffing System before you submit.

## What you can do

1. **Profile.** Pick A, B, or C shift, your rank, and how many vacation days you have. Days are 12-hour days: a 24-hour shift costs 2, and a segment (three shifts) costs 6. Optional seniority position is only a reminder of the 10% quota. It is not a name or an employee id.
2. **Travel.** Local members count any day off. Commuters (out of state) only count a day as home when it sits in a break of **3 or more** off days. “Fly out the morning after a shift” and “late flight back the night before the next shift” make the first and last days of that break count.
3. **Dates.** The 2027 calendar shades your platoon’s work days and shows the Assign-Hire code on off days. Add the dates you'd like off, then mark each one as **[Need]** or **[Want]**. A [Need] date is must-have and is covered first. A [Want] date is nice-to-have and is covered if days remain. You can paste one date per line (`2/16/2027`, `2027-02-16`, `Feb 16`), a CSV (`date`, optional `label`, optional `priority`), an `.ics` calendar, or an HTML table. A downloadable CSV template is on that screen. Change any label or priority after import.
4. **Plan.** [Need] dates are covered first. A [Need] date is never dropped to cover any number of [Want] dates. [Want] dates fill the days that remain, then backups are listed for dates that still do not fit. A [Need] date on a between-shift day can take the whole segment. A [Need] date on the middle shift takes the segment too, when “prefer shifts tied to a 4-day break” is on. The summary reads like “[Need] covered 11/11. [Want] covered 7/9”.
5. **Guide.**
   - An NSS-style grid: 6 rounds × 10 choices. Round *k* starts at master-list item *k*. Segments are entered on **Segment #1 only** (Segment #2 or a consecutive-segment line would link them into one all-or-nothing choice). A 24-hour shift is a **Frag. Day** with the date, **24**, and AM/PM left blank.
   - All 18 Assign-Hire codes, most preferred to work first, each with a short reason.
   - The 2027 holiday table for your platoon.
   - A print stylesheet for a one-page card.

An anonymized C-shift example (Apparatus Operator, 24 days, commuter) is built in. It has no name. Loading it saves your current plan on this device and shows a banner. Exit example puts your plan back. Edits made in the example are discarded.

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`).

```bash
npm run build
npm run preview
```

`npm test` runs Vitest. The suite checks the 27-day FLSA map, segment dates for A, B, and C, the holiday table, and the reference C-shift plan.

## Install on a phone

The production build is a Progressive Web App. After it is hosted over HTTPS, use the browser’s **Install** or **Add to Home Screen** action. A service worker caches the app shell so the planner opens offline after the first visit.

## Deploy to Firebase Hosting

This repo includes `firebase.json` and `.firebaserc`. The default project id is the placeholder `your-firebase-project`. **Nothing here deploys for you.**

1. Create a Firebase project and turn on Hosting.
2. Put that project id in `.firebaserc` in place of `your-firebase-project`.
3. Install the [Firebase CLI](https://firebase.google.com/docs/cli) and log in.
4. Build, then deploy only hosting:

```bash
npm run build
npx firebase-tools deploy --only hosting --project your-firebase-project
```

The site is a static `dist/` folder. Do not add a backend for this app.

## How the calendar is derived

- **FLSA cycle.** Day 1 of the anchor cycle is 2027-01-05. Day 27 is 2027-01-04. Each day the working platoon is on duty and the other two platoons each carry one Assign-Hire code. The map matches the platoon-duty coded Assign-Hire calendar.
- **9-day platoon pattern.** Relative to 2026-12-28, the working platoon repeats every 9 days: A, B, A, B, C, B, C, A, C. Each platoon works three shifts in that cycle (work, off, work, off, work) and then has four days off. The single off days between shifts are the between-shift codes. For C shift those are C7, C8, C13, C14, C1, and C2.
- **Segments.** Segment *n* is 13 days and starts 9 days after segment *n*−1. The three shifts are at offsets +4, +6, and +8. Anchors: A 2026-12-31, B 2026-12-25, C 2026-12-28. C shift matches the published rule (segment *n* starts 2026-12-28 + 9(*n*−1)).
- **Assign-Hire exemption.** A vacation segment exempts the member from 4 days before the segment through 4 days after it. A single vacation shift exempts the day before and the day after.
- **Holidays.** For C shift the planner matches the checked list: works New Year’s Day, July 4, Thanksgiving, and New Year’s Eve; off Memorial Day (C10), Labor Day (C3), Christmas Eve (C4), and Christmas (C5). A and B are computed from the same cycle.

## Notes on the source documents

Special Order No. 2 prints **B segment 1** as the single token `1/2/2027` and **A segment 41** as `12/30`, not as ranges. Every other row matches the 13-day formula. Those two cells are the only 2027 shift of a segment that otherwise falls in 2026 (B1: 12/29, 12/31, and 1/2) or 2028 (A41: 12/30, 1/1, and 1/3). The planner uses the full derived range so the three shifts stay with the segment.

Assign-Hire codes are ranked from the one you would most like to work to the one you would least like to work. Between-shift codes come first. After that, a live holiday, a [Need] date, a [Want] date, or a split in a long break pushes a code down. The anonymized example uses family events, a wedding, and appointments. It does not use a sports schedule.

## Privacy

Do not put names, employee identification numbers, addresses, or a personal duty schedule into the repository. The example dates are an anonymized fixture. Your own marks never leave the browser unless you export the JSON yourself.
