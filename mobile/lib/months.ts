const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function currentMonth(date = new Date()) {
  return toMonth(date.getFullYear(), date.getMonth() + 1);
}

export function toMonth(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function shiftMonth(month: string, delta: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1);
  return toMonth(date.getFullYear(), date.getMonth() + 1);
}

export function monthIndex(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return year * 12 + (monthNumber - 1);
}

export function formatMonth(month: string) {
  if (!isMonth(month)) return "No due month";
  const [year, monthNumber] = month.split("-").map(Number);
  return `${MONTHS[monthNumber - 1]} ${year}`;
}

export function formatMonthShort(month: string) {
  if (!isMonth(month)) return month;
  const [year, monthNumber] = month.split("-").map(Number);
  return `${MONTHS[monthNumber - 1].slice(0, 3)} ${String(year).slice(2)}`;
}

export function isMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Convert an ISO timestamp string to local YYYY-MM (or empty string if invalid). */
export function monthFromIso(iso: string | null | undefined): string {
  if (!iso) return "";
  const trimmed = iso.trim();
  if (!trimmed) return "";
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return toMonth(parsed.getFullYear(), parsed.getMonth() + 1);
  }
  const prefix = trimmed.slice(0, 7);
  return isMonth(prefix) ? prefix : "";
}

/** Inclusive list of YYYY-MM months from start through end. */
export function monthsBetween(start: string, end: string): string[] {
  if (!isMonth(start) || !isMonth(end)) return [];
  const startIdx = monthIndex(start);
  const endIdx = monthIndex(end);
  if (endIdx < startIdx) return [];
  const out: string[] = [];
  for (let offset = 0; offset <= endIdx - startIdx; offset += 1) {
    out.push(shiftMonth(start, offset));
  }
  return out;
}

export function formatMonthNarrow(month: string, includeYear = false) {
  if (!isMonth(month)) return month;
  const [year, monthNumber] = month.split("-").map(Number);
  const abbr = MONTHS[monthNumber - 1].slice(0, 3);
  return includeYear ? `${abbr} '${String(year).slice(2)}` : abbr;
}
