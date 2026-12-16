/** The only shared spend app. Everything else comes from this person’s own logs. */
export const STANDARD_SPEND_APPS = ["Amazon"] as const;

function sameApp(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Apps this user has already logged, aside from the shared Amazon chip. */
export function userSpendApps(used: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of used) {
    const label = value.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    if (STANDARD_SPEND_APPS.some((item) => sameApp(item, label))) continue;
    seen.add(key);
    out.push(label);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function isStandardOrSavedApp(value: string, yours: string[]) {
  const key = value.trim().toLowerCase();
  if (!key) return false;
  return STANDARD_SPEND_APPS.some((item) => item.toLowerCase() === key) || yours.some((item) => item.toLowerCase() === key);
}
