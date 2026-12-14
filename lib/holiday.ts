// Holiday themes. Pure functions, no React and no DOM, so they run in node
// tests. Dates are computed by rule from the visitor's local date: no yearly
// upkeep, nothing sent and nothing stored.

export const HOLIDAY_IDS = [
  "newyears",
  "christmas",
  "halloween",
  "easter",
  "thanksgiving",
] as const;

export type HolidayId = (typeof HOLIDAY_IDS)[number];

export type Holiday = { id: HolidayId; greeting: string };

// Secular, festive, one short line each.
export const HOLIDAY_GREETINGS: Record<HolidayId, string> = {
  newyears: "Happy New Year",
  christmas: "Happy Holidays",
  halloween: "Happy Halloween",
  easter: "Happy Easter",
  thanksgiving: "Happy Thanksgiving",
};

const DAY_MS = 86_400_000;

// A whole-day number for a calendar date, so ranges compare without time of
// day or daylight-saving shifts. month is 0-11, as in Date.
function dayNumber(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day) / DAY_MS;
}

// Easter Sunday in the Gregorian calendar (the anonymous algorithm, as given
// by Meeus). month is 1-12.
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return { month: Math.floor(n / 31), day: (n % 31) + 1 };
}

// The day in November of the fourth Thursday.
export function thanksgivingDay(year: number): number {
  const novemberFirst = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - novemberFirst + 7) % 7);
  return firstThursday + 21;
}

function holidayId(date: Date): HolidayId | null {
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const today = dayNumber(year, month, day);

  // New Year's: Dec 30 - Jan 6, across the year boundary.
  if ((month === 11 && day >= 30) || (month === 0 && day <= 6)) return "newyears";
  // Christmas: Dec 20 - 29.
  if (month === 11 && day >= 20 && day <= 29) return "christmas";
  // Halloween: Oct 25 - 31.
  if (month === 9 && day >= 25) return "halloween";

  // Easter: Good Friday through Easter Sunday.
  const easter = easterSunday(year);
  const sunday = dayNumber(year, easter.month - 1, easter.day);
  if (today >= sunday - 2 && today <= sunday) return "easter";

  // Thanksgiving: Monday through Sunday of the week with the fourth Thursday
  // of November. The Sunday can fall on Dec 1.
  const thursday = dayNumber(year, 10, thanksgivingDay(year));
  if (today >= thursday - 3 && today <= thursday + 3) return "thanksgiving";

  return null;
}

// The holiday active on the visitor's local date, or null.
export function getHoliday(date: Date): Holiday | null {
  const id = holidayId(date);
  return id === null ? null : { id, greeting: HOLIDAY_GREETINGS[id] };
}

function isHolidayId(value: string): value is HolidayId {
  return (HOLIDAY_IDS as readonly string[]).includes(value);
}

// ?holiday=<name> previews a theme on any day, lowercase-matched. An unknown
// or empty value is no preview.
export function parseHolidayParam(search: string): HolidayId | null {
  const value = new URLSearchParams(search).get("holiday");
  if (value === null) return null;
  const id = value.toLowerCase();
  return isHolidayId(id) ? id : null;
}

// The preview if there is one, else the holiday for the date.
export function activeHolidayId(search: string, date: Date): HolidayId | null {
  return parseHolidayParam(search) ?? holidayId(date);
}
