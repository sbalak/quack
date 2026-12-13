import { currentMonth, isMonth, monthFromIso, monthIndex, shiftMonth } from "./months";
import type {
  Cadence,
  Commitment,
  EntityId,
  ForecastMode,
  Liability,
  MonthActual,
  MonthOverride,
  Spend,
  Subscription,
  SubscriptionPayment,
  TemplateLine,
} from "./types";

const STEPS: Record<Cadence, number> = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  yearly: 12,
  once: 0,
};

/** Effective month when a plan line begins applying (explicit startMonth or createdAt month). */
export function lineStartMonth(line: Pick<TemplateLine, "startMonth" | "createdAt">): string {
  if (line.startMonth && isMonth(line.startMonth)) return line.startMonth;
  return monthFromIso(line.createdAt);
}

/** Effective month when a commitment or loan began existing in the book. */
export function entityStartMonth(item: { createdAt?: string; nextDue?: string }): string {
  const created = monthFromIso(item.createdAt);
  const due = item.nextDue && isMonth(item.nextDue) ? item.nextDue : "";
  if (created && due) return monthIndex(due) < monthIndex(created) ? due : created;
  return created || due;
}

/** True when a template line should appear in the given month (never backfilling before its start month unless explicit actual/spend exists). */
export function isLineActiveInMonth(
  line: TemplateLine,
  month: string,
  actuals: MonthActual[] = [],
  spends: Spend[] = [],
): boolean {
  const start = lineStartMonth(line);
  if (!start || !isMonth(month)) return true;
  if (monthIndex(month) >= monthIndex(start)) return true;
  if (actuals.some((entry) => entry.lineId === line.id && entry.month === month)) return true;
  if (spends.some((spend) => spend.lineId === line.id && monthOfDay(spend.spentOn) === month)) return true;
  return false;
}

/** Earliest month the user actually started adding data in Quack. */
export function bookStartMonth(
  book: {
    lines: TemplateLine[];
    actuals: MonthActual[];
    spends: Spend[];
    commitments: Commitment[];
    liabilities: Liability[];
    subscriptions?: Subscription[];
    subscriptionPayments?: SubscriptionPayment[];
  },
  fallback = currentMonth(),
): string {
  const candidates: string[] = [];
  for (const line of book.lines) {
    const start = lineStartMonth(line);
    if (start) candidates.push(start);
  }
  for (const actual of book.actuals) {
    if (isMonth(actual.month)) candidates.push(actual.month);
  }
  for (const spend of book.spends) {
    const m = monthOfDay(spend.spentOn);
    if (isMonth(m)) candidates.push(m);
  }
  for (const commitment of book.commitments) {
    const created = monthFromIso(commitment.createdAt);
    if (created) candidates.push(created);
  }
  for (const liability of book.liabilities) {
    const created = monthFromIso(liability.createdAt);
    if (created) candidates.push(created);
  }
  for (const sub of book.subscriptions ?? []) {
    const created = monthFromIso(sub.createdAt);
    if (created) candidates.push(created);
    if (sub.nextDue) {
      const dueMonth = monthOfDay(sub.nextDue);
      if (isMonth(dueMonth)) candidates.push(dueMonth);
    }
  }
  for (const payment of book.subscriptionPayments ?? []) {
    const dueMonth = monthOfDay(payment.periodStart);
    if (isMonth(dueMonth)) candidates.push(dueMonth);
  }
  if (candidates.length === 0) return fallback;
  candidates.sort((a, b) => monthIndex(a) - monthIndex(b));
  const earliest = candidates[0];
  return monthIndex(earliest) > monthIndex(fallback) ? fallback : earliest;
}

export function plannedLinesForMonth(
  lines: TemplateLine[],
  overrides: MonthOverride[],
  month: string,
  actuals: MonthActual[] = [],
  spends: Spend[] = [],
) {
  return lines
    .filter((line) => isLineActiveInMonth(line, month, actuals, spends))
    .map((line) => {
      const override = overrides.find((item) => item.lineId === line.id && item.month === month);
      return override ? { ...line, amount: override.amount } : line;
    });
}

/** Prefer actual amounts when mode is actual and a row exists; otherwise planned. */
export function linesForMonth(
  lines: TemplateLine[],
  overrides: MonthOverride[],
  month: string,
  actuals: MonthActual[] = [],
  mode: ForecastMode = "plan",
  spends: Spend[] = [],
) {
  const planned = plannedLinesForMonth(lines, overrides, month, actuals, spends);
  if (mode !== "paid" && mode !== ("actual" as ForecastMode)) return planned;
  return planned.map((line) => {
    const actual = actuals.find((item) => item.lineId === line.id && item.month === month);
    return actual ? { ...line, amount: actual.amount } : line;
  });
}

export function nextDueAfter(cadence: Cadence, paidMonth: string) {
  const step = STEPS[cadence];
  if (!step) return "";
  return shiftMonth(paidMonth, step);
}

export function monthOfDay(day: string) {
  return day.slice(0, 7);
}

/** Sum of spends for one line in a month. Pass lineId null for spends that were not tagged. */
export function loggedAmount(spends: Spend[], month: string, lineId: EntityId | null) {
  return spends.reduce((sum, spend) => {
    if (monthOfDay(spend.spentOn) !== month) return sum;
    if ((spend.lineId ?? null) !== lineId) return sum;
    return sum + spend.amount;
  }, 0);
}

export function placementsFromScenario(
  scenarioId: string | null | undefined,
  placements: { scenarioId: string; commitmentId: string; month: string }[],
): Record<string, string[]> {
  if (!scenarioId) return {};
  const map: Record<string, string[]> = {};
  for (const row of placements.filter((item) => item.scenarioId === scenarioId)) {
    if (!map[row.commitmentId]) map[row.commitmentId] = [];
    map[row.commitmentId].push(row.month);
  }
  return map;
}
