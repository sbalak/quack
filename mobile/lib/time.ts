/** Shared ISO timestamp helper for DB writes. */
export function nowIso(date = new Date()) {
  return date.toISOString();
}
