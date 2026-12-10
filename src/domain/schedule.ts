import { parseLooseDate } from "./dates";
import type { Priority } from "./types";

export interface ImportedDate {
  date: string;
  /** Empty when the file did not name the day. */
  label: string;
  /** Null when the file did not say Need or Want. The screen default applies. */
  priority: Priority | null;
}

export const CSV_TEMPLATE = `date,label,priority
2/16/2027,Family event,Need
4/20/2027,Wedding,Need
8/22/2027,Appointment,Want
`;

/** CSV, a pasted list of dates, an .ics calendar, or an HTML table. */
export function parseDates(text: string): ImportedDate[] {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return [];
  if (/BEGIN:VCALENDAR|BEGIN:VEVENT/i.test(trimmed)) return parseIcs(trimmed);
  if (/<table\b/i.test(trimmed)) return parseHtmlTable(trimmed);
  if (looksLikeCsv(trimmed)) return parseCsv(trimmed);
  return parseDateList(trimmed);
}

export function parseCsv(text: string): ImportedDate[] {
  const rows = splitRows(text).map(splitCsvLine).filter((row) => row.some((cell) => cell.trim()));
  if (!rows.length) return [];
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const dateCol = header.findIndex((cell) => /^date$|day/.test(cell));
  const hasHeader = dateCol >= 0 || header.some((cell) => /label|note|priority|need|want/.test(cell));
  const body = hasHeader ? rows.slice(1) : rows;
  const columns = hasHeader
    ? {
        date: dateCol >= 0 ? dateCol : 0,
        label: findCol(header, /label|note|title|summary|name|event/),
        priority: findCol(header, /priority|need|want|importance/),
      }
    : { date: 0, label: 1, priority: 2 };
  const events: ImportedDate[] = [];
  for (const row of body) {
    const date = parseLooseDate(row[columns.date] ?? "");
    if (!date || !date.startsWith("2027")) continue;
    const label = clean(row[columns.label] ?? "");
    const priority = columns.priority >= 0 ? parsePriority(row[columns.priority] ?? "") : null;
    events.push({ date, label, priority });
  }
  return events;
}

/** One date per line. Optional words after the date become the label. */
export function parseDateList(text: string): ImportedDate[] {
  const events: ImportedDate[] = [];
  for (const line of splitRows(text)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parsed = splitDateAndLabel(trimmed);
    if (!parsed || !parsed.date.startsWith("2027")) continue;
    events.push(parsed);
  }
  return events;
}

export function parseIcs(text: string): ImportedDate[] {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "");
  const events: ImportedDate[] = [];
  for (const block of unfolded.split(/BEGIN:VEVENT/i).slice(1)) {
    const body = block.split(/END:VEVENT/i)[0] ?? "";
    const summary = icsValue(body, "SUMMARY");
    const start = icsStamp(body, "DTSTART");
    if (!start) continue;
    const end = icsStamp(body, "DTEND");
    for (const date of expandEvent(start, end)) {
      if (date.startsWith("2027")) events.push({ date, label: clean(summary), priority: null });
    }
  }
  return events;
}

export interface IcsStamp {
  date: string;
  /** True for VALUE=DATE (end is exclusive). */
  allDay: boolean;
}

function expandEvent(start: IcsStamp, end: IcsStamp | null): string[] {
  if (!end) return [start.date];
  const last = end.allDay || start.allDay ? addIsoDays(end.date, -1) : end.date;
  if (last < start.date) return [start.date];
  const dates: string[] = [];
  for (let cursor = start.date; cursor <= last && dates.length < 40; cursor = addIsoDays(cursor, 1)) dates.push(cursor);
  return dates.length ? dates : [start.date];
}

function icsStamp(block: string, name: string): IcsStamp | null {
  const match = new RegExp(`^${name}(?:;[^:\\n]*)?:([^\\n]+)`, "im").exec(block);
  if (!match) return null;
  const raw = match[1].trim();
  const head = match[0];
  const allDay = /VALUE=DATE/i.test(head) || /^\d{8}$/.test(raw);
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8) return null;
  const year = digits.slice(0, 4);
  const month = digits.slice(4, 6);
  const day = digits.slice(6, 8);
  const date = `${year}-${month}-${day}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { date, allDay };
}

function icsValue(block: string, name: string): string {
  const match = new RegExp(`^${name}(?:;[^:\\n]*)?:([^\\n]+)`, "im").exec(block);
  return match ? decodeIcs(match[1].trim()) : "";
}

function decodeIcs(value: string): string {
  return value.replace(/\\n/gi, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

function parseHtmlTable(html: string): ImportedDate[] {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) =>
    [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      decode(cell[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()),
    ),
  );
  return parseCsv(rows.map((row) => row.map(csvEscape).join(",")).join("\n"));
}

function looksLikeCsv(text: string): boolean {
  const first = splitRows(text).find((line) => line.trim()) ?? "";
  if (!first.includes(",")) return false;
  const cells = splitCsvLine(first).map((cell) => cell.trim().toLowerCase());
  if (cells.some((cell) => /date|label|note|priority/.test(cell))) return true;
  return cells.length >= 2 && parseLooseDate(cells[0]) !== null;
}

function splitDateAndLabel(line: string): ImportedDate | null {
  const patterns = [
    /^(\d{4}-\d{1,2}-\d{1,2})\b[,;\s-]*(.*)$/,
    /^(\d{1,2}\/\d{1,2}\/\d{2,4})\b[,;\s-]*(.*)$/,
    /^(\d{1,2}\/\d{1,2})\b[,;\s-]*(.*)$/,
    /^([A-Za-z]+\.?\s+\d{1,2}(?:,?\s+\d{4})?)\b[,;\s-]*(.*)$/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(line);
    if (!match) continue;
    const date = parseLooseDate(match[1]);
    if (!date) continue;
    return { date, label: clean(match[2] ?? ""), priority: null };
  }
  const only = parseLooseDate(line);
  return only ? { date: only, label: "", priority: null } : null;
}

export function parsePriority(raw: string): Priority | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  if (/^(need|must|required|n|yes)$/.test(text)) return "need";
  if (/^(want|nice|optional|w|no)$/.test(text)) return "want";
  return null;
}

function findCol(header: string[], pattern: RegExp): number {
  return header.findIndex((cell) => pattern.test(cell));
}

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

function decode(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function splitRows(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  return cells;
}

function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}
