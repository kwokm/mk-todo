import { searchDate } from "@/lib/search-date";
import { formatDateKey } from "@/lib/utils";

const now = new Date(2026, 11, 16, 19, 45);

it.each([
  ["December 16", "2026-12-16"], ["DEC. 16th", "2026-12-16"],
  ["dec 16", "2026-12-16"], ["16 dec", "2026-12-16"],
  ["December 16, 2024", "2024-12-16"], ["Sep 9, 27", "2027-09-09"],
  ["9/16", "2027-09-16"], ["12/16/27", "2027-12-16"],
  ["2024-02-29", "2024-02-29"], ["2/29", "2028-02-29"],
  ["today", "2026-12-16"], ["tomorrow", "2026-12-17"],
  ["yesterday", "2026-12-15"], ["next week", "2026-12-23"],
  ["in  3 days", "2026-12-19"], ["next friday", "2026-12-18"],
  ["next wed", "2026-12-23"], ["wed", "2026-12-16"],
])("resolves %s in local time", (input, expected) => {
  expect(formatDateKey(searchDate(input, now)!)).toBe(expected);
});

it.each(["", "9", "2/30", "2025-02-29", "0/1", "13/1", "dec 32", "dec 16 party", "in 2 cats"])(
  "does not treat %s as a day", (input) => expect(searchDate(input, now)).toBeNull()
);
