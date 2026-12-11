/** Local calendar dates as YYYY-MM-DD. Never parse with `new Date(iso)` (that is UTC). */

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function fmt(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const date = parseISO(iso);
  date.setDate(date.getDate() + days);
  return fmt(date);
}

export function diffDays(a: string, b: string): number {
  const ms = parseISO(b).getTime() - parseISO(a).getTime();
  return Math.round(ms / 86_400_000);
}

export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

export function inRange(iso: string, start: string, end: string): boolean {
  return iso >= start && iso <= end;
}

export function eachDate(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export function weekday(iso: string): number {
  return parseISO(iso).getDay();
}

export function weekdayName(iso: string): string {
  return WEEKDAYS[weekday(iso)];
}

export function weekdayShort(iso: string): string {
  return WEEKDAYS_SHORT[weekday(iso)];
}

export function monthName(monthIndex: number): string {
  return MONTHS[monthIndex];
}

/** Friendly M/D/YYYY used on the NSS frag-day line. */
export function friendly(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}/${y}`;
}

export function friendlyShort(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Apr 3, for a segment range. */
export function monthDay(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${SHORT_MONTHS[Number(m) - 1]} ${Number(d)}`;
}

export function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

/** Accept common schedule-export date spellings. Returns ISO or null. */
export function parseLooseDate(raw: string, defaultYear = 2027): string | null {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (m) return normalize(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    return normalize(year, Number(m[1]), Number(m[2]));
  }
  m = /^(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (m) return normalize(defaultYear, Number(m[1]), Number(m[2]));
  const months: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  m = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(text);
  if (m && months[m[1].toLowerCase()]) {
    return normalize(m[3] ? Number(m[3]) : defaultYear, months[m[1].toLowerCase()], Number(m[2]));
  }
  return null;
}

function normalize(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return fmt(date);
}
