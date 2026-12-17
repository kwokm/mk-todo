import { addDays } from "./utils";

const months = "january february march april may june july august september october november december".split(" ");
const weekdays = "sunday monday tuesday wednesday thursday friday saturday".split(" ");

function nameIndex(names: string[], word: string) {
  return names.findIndex((name) => word === name || word === name.slice(0, 3));
}

/** A calendar destination, independent of whether that day has tasks. */
export function searchDate(input: string, now = new Date()): Date | null {
  const query = input.trim().toLowerCase().replace(/\s+/g, " ");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (query === "today") return today;
  if (query === "yesterday") return addDays(today, -1);
  if (query === "tomorrow") return addDays(today, 1);
  if (query === "next week") return addDays(today, 7);
  const relative = /^in (\d{1,4}) (days?|weeks?)$/.exec(query);
  if (relative) return addDays(today, Number(relative[1]) * (relative[2].startsWith("week") ? 7 : 1));

  const weekday = nameIndex(weekdays, query.replace(/^next /, ""));
  if (weekday >= 0) {
    const offset = (weekday - today.getDay() + 7) % 7;
    return addDays(today, offset || (query.startsWith("next ") ? 7 : 0));
  }

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(query);
  const numeric = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?$/.exec(query);
  const named = query.replace(/(\d)(?:st|nd|rd|th)\b/, "$1").replace(/\bsept\b/, "sep");
  const monthFirst = /^([a-z]+)\.? (\d{1,2})(?:,? (\d{4}|\d{2}))?$/.exec(named);
  const dayFirst = /^(\d{1,2}) ([a-z]+)\.?(?:,? (\d{4}|\d{2}))?$/.exec(named);
  if (iso) return calendarDate(Number(iso[2]), Number(iso[3]), iso[1], today);
  if (numeric) return calendarDate(Number(numeric[1]), Number(numeric[2]), numeric[3], today);
  if (monthFirst) return calendarDate(nameIndex(months, monthFirst[1]) + 1, Number(monthFirst[2]), monthFirst[3], today);
  if (dayFirst) return calendarDate(nameIndex(months, dayFirst[2]) + 1, Number(dayFirst[1]), dayFirst[3], today);
  return null;
}

function calendarDate(month: number, day: number, year: string | undefined, today: Date) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const start = year ? Number(year) + (year.length === 2 ? 2000 : 0) : today.getFullYear();
  if (start < 1000) return null;
  // A yearless Feb 29 may be eight years away across a skipped century.
  for (let y = start; y <= start + (year ? 0 : 8); y++) {
    const date = new Date(y, month - 1, day);
    if (date.getMonth() === month - 1 && (year || date >= today)) return date;
  }
  return null;
}
