import { parseLooseDate } from "./dates";

export interface ImportedEvent {
  date: string;
  opponent: string;
  location: string;
  /** null when the file does not say. */
  home: boolean | null;
}

const HOME_WORDS = /^(home|h|vs\.?|versus)$/i;
const AWAY_WORDS = /^(away|a|@|at)$/i;

export function parseSchedule(text: string): ImportedEvent[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (/<[a-z][\s\S]*>/i.test(trimmed) && /<table/i.test(trimmed)) return parseHtmlTable(trimmed);
  return parseCsv(trimmed);
}

export function parseCsv(text: string): ImportedEvent[] {
  const rows = splitRows(text).map(splitCsvLine).filter((row) => row.some((cell) => cell.trim()));
  if (!rows.length) return [];
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const dated = header.findIndex((cell) => /date|day/.test(cell));
  const hasHeader = dated >= 0 || header.some((cell) => /opponent|team|location|site|home|away/.test(cell));
  const body = hasHeader ? rows.slice(1) : rows;
  const columns = hasHeader
    ? {
        date: dated >= 0 ? dated : 0,
        opponent: findCol(header, /opponent|team|versus|vs|match/),
        location: findCol(header, /location|site|venue|place|arena|city/),
        home: findCol(header, /^home$|away|ha|site type/),
      }
    : { date: 0, opponent: 1, location: 2, home: -1 };
  const events: ImportedEvent[] = [];
  for (const row of body) {
    const date = parseLooseDate(row[columns.date] ?? "");
    if (!date || !date.startsWith("2027")) continue;
    const opponent = clean(row[columns.opponent] ?? "");
    const location = clean(row[columns.location] ?? "");
    const homeCell = columns.home >= 0 ? row[columns.home] ?? "" : "";
    events.push({
      date,
      opponent: opponent || "Event",
      location,
      home: inferHome(homeCell, location, opponent),
    });
  }
  return events;
}

function parseHtmlTable(html: string): ImportedEvent[] {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) =>
    [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      decode(cell[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()),
    ),
  );
  return parseCsv(rows.map((row) => row.map(csvEscape).join(",")).join("\n"));
}

function inferHome(flag: string, location: string, opponent: string): boolean | null {
  const token = flag.trim();
  if (HOME_WORDS.test(token) || /^home\b/i.test(token)) return true;
  if (AWAY_WORDS.test(token) || /^away\b/i.test(token)) return false;
  const blob = `${location} ${opponent}`;
  if (/@/.test(opponent) || /^\s*@/.test(location) || /\baway\b/i.test(blob)) return false;
  if (/\bhome\b/i.test(blob) || /^\s*vs\.?\b/i.test(opponent)) return true;
  return null;
}

function findCol(header: string[], pattern: RegExp): number {
  return header.findIndex((cell) => pattern.test(cell));
}

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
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
