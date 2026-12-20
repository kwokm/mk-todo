import { searchDate } from "./search-date";
import { formatDateKey } from "./utils";
import type { TaskChanges } from "./types";

export type ListTarget = { name: string; destination: string };

export function clockTime(value: string) {
  // In compact 24-hour notation, the last two digits of HMM or HHMM are minutes.
  const normalized = value.replace(/^(\d{1,2})(\d{2})$/, "$1:$2");
  const match = /^(\d{1,2})(?::([0-5]\d))?(am|pm)?$/i.exec(normalized);
  if (!match) return null;
  let hours = Number(match[1]);
  if (match[3]) {
    if (!hours || hours > 12) return null;
    hours = hours % 12 + (match[3].toLowerCase() === "pm" ? 12 : 0);
  } else if (hours > 23) return null;
  return String(hours).padStart(2, "0") + ":" + (match[2] ?? "00");
}

export function timeLabel(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h % 12 || 12) + (m ? ":" + time.slice(3) : "") + (h >= 12 ? " PM" : " AM");
}

export function listSlug(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

// Keep shorthand in scheduling contexts so a search for "Tom" stays a name.
export function scheduleDate(input: string, today: Date) {
  const word = input.toLowerCase();
  if (word === "tom" || word === "tomo") return searchDate("tomorrow", today);
  if (word === "yday") return searchDate("yesterday", today);
  const date = word.replace(/^\+(\d+)$/, "in $1 days").replace(/^([a-z]+)(\d{1,2})$/, "$1 $2");
  return searchDate(date, today);
}

export function scheduleCommand(token: string, today: Date, lists: ListTarget[]): TaskChanges | null {
  if (!token.startsWith("@")) return null;
  const word = token.slice(1).toLowerCase();
  if (word === "off") return { time: null };
  const time = clockTime(word);
  if (time) return { time };
  const date = scheduleDate(word, today);
  if (date) return { destination: "day:" + formatDateKey(date) };
  const targets = lists.filter(l => listSlug(l.name) === word);
  return targets.length === 1 ? { destination: targets[0].destination } : null;
}

export function calendarToday(timeZone?: string) {
  const now = new Date();
  if (!timeZone) return now;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(now);
  const part = (name: string) => Number(parts.find(p => p.type === name)?.value);
  return new Date(part("year"), part("month") - 1, part("day"));
}
