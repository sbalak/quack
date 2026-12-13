import {
  bookStartMonth,
  loggedAmount,
  monthOfDay,
  plannedLinesForMonth,
} from "./books";
import { categoriesOrBuiltin, isIncomeGroup } from "./categories";
import { coveredAmount, monthlyReserve, occursInMonth } from "./forecast";
import { loanEmiForMonth } from "./loans";
import { currentMonth, monthIndex, monthsBetween, shiftMonth } from "./months";
import { subscriptionsPaidTotal, subscriptionsPlannedTotal } from "./subscriptions";
import type { Books, LineCategory, LineGroup, TemplateLine } from "./types";

export type ComparisonHorizon = 1 | 3 | 6 | 12;
export type ComparisonScope = "overall" | "category" | "item";
/** @deprecated section scope removed from UI — kept for type compat during transition. */
export type SectionFilter = "income" | "essentials" | "lifestyle" | "commitments" | "savings";
export type CategoryFilter = LineGroup | "untagged";

export const SECTION_OPTIONS: { id: SectionFilter; label: string }[] = [
  { id: "income", label: "Income" },
  { id: "essentials", label: "Essentials" },
  { id: "lifestyle", label: "Lifestyle" },
  { id: "commitments", label: "Commitments" },
  { id: "savings", label: "Savings" },
];

export function categoryFilterOptions(categories: LineCategory[] | undefined | null): { id: CategoryFilter; label: string }[] {
  const opts = categoriesOrBuiltin(categories).map((item) => ({ id: item.key as CategoryFilter, label: item.label }));
  return [...opts, { id: "untagged", label: "Untagged" }];
}

/** @deprecated use categoryFilterOptions(store.categories) */
export const CATEGORY_OPTIONS: { id: CategoryFilter; label: string }[] = categoryFilterOptions(null);

export type ComparisonPoint = {
  month: string;
  planned: number;
  logged: number | null;
  paid: number | null;
  /** @deprecated use paid */
  actual: number | null;
  paidCount: number;
  /** @deprecated use paidCount */
  actualCount: number;
  lineCount: number;
};

export type ComparisonSeries = {
  startMonth: string;
  months: string[];
  points: ComparisonPoint[];
  /** True when higher paid/logged than planned is positive (Income). */
  higherIsBetter: boolean;
  showLogged: boolean;
  /** True when Paid applies to this scope. */
  showPaid: boolean;
  /** @deprecated use showPaid */
  showActual: boolean;
  subtitle: string;
};

function paidRows(book: Books) {
  return book.paid?.length ? book.paid : book.actuals;
}

export function availableHorizonMonths(book: Books, endMonth = currentMonth()): number {
  const startMonth = bookStartMonth(book, endMonth);
  return Math.max(1, monthsBetween(startMonth, endMonth).length);
}

export function defaultComparisonHorizon(book: Books, endMonth = currentMonth()): ComparisonHorizon {
  const span = availableHorizonMonths(book, endMonth);
  if (span <= 1) return 1;
  if (span <= 3) return 3;
  if (span <= 6) return 6;
  return 12;
}

export function resolveComparisonMonths(book: Books, horizon: ComparisonHorizon, endMonth = currentMonth()): {
  startMonth: string;
  months: string[];
} {
  const startMonth = bookStartMonth(book, endMonth);
  const windowStart = shiftMonth(endMonth, -(horizon - 1));
  const effectiveStart = monthIndex(startMonth) > monthIndex(windowStart) ? startMonth : windowStart;
  const months = monthsBetween(effectiveStart, endMonth);
  return {
    startMonth,
    months: months.length > 0 ? months : [endMonth],
  };
}

function sumRecordedPaid(
  lines: TemplateLine[],
  paid: Books["paid"],
  month: string,
): { total: number | null; count: number } {
  let count = 0;
  let total = 0;
  for (const line of lines) {
    const entry = paid.find((item) => item.lineId === line.id && item.month === month);
    if (entry) {
      count += 1;
      total += entry.amount;
    }
  }
  return { total: count > 0 ? total : null, count };
}

function sumLogged(
  spends: Books["spends"],
  lines: TemplateLine[],
  month: string,
): { total: number | null; count: number } {
  let count = 0;
  let total = 0;
  for (const line of lines) {
    const amount = loggedAmount(spends, month, line.id);
    if (amount > 0) {
      count += 1;
      total += amount;
    }
  }
  return { total: count > 0 ? total : null, count };
}

function sumUntaggedLogged(spends: Books["spends"], month: string): number | null {
  const total = loggedAmount(spends, month, null);
  return total > 0 ? total : null;
}

function commitmentsPlannedInMonth(book: Books, month: string) {
  const emis = book.liabilities.reduce(
    (sum, loan) => sum + loanEmiForMonth(loan, book.liabilityEvents, month),
    0,
  );
  const reserves = book.commitments.reduce((sum, item) => sum + monthlyReserve(item, month), 0);
  const shortfalls = book.commitments
    .filter((item) => item.active && item.direction === "out" && item.cadence !== "monthly" && occursInMonth(item, month))
    .reduce((sum, item) => sum + Math.max(0, item.amount - coveredAmount(item)), 0);
  const subs = subscriptionsPlannedTotal(book.subscriptions ?? [], book.subscriptionPayments ?? [], month);
  return emis + reserves + shortfalls + subs;
}

function commitmentsPaidInMonth(book: Books, month: string): { total: number | null; count: number } {
  let total = 0;
  let count = 0;
  for (const ev of book.liabilityEvents ?? []) {
    if (ev.eventType === "emi_payment" && ev.billingMonth === month) {
      total += ev.amount;
      count += 1;
    }
  }
  const subs = subscriptionsPaidTotal(book.subscriptions ?? [], book.subscriptionPayments ?? [], month);
  const subRows = (book.subscriptionPayments ?? []).filter((payment) => monthOfDay(payment.periodStart) === month);
  if (subRows.length > 0) {
    total += subs;
    count += subRows.length;
  }
  return { total: count > 0 ? total : null, count };
}

function point(
  planned: number,
  paid: number | null,
  paidCount: number,
  lineCount: number,
  logged: number | null = null,
): ComparisonPoint {
  return {
    month: "",
    planned,
    logged,
    paid,
    actual: paid,
    paidCount,
    actualCount: paidCount,
    lineCount,
  };
}

function expenseLinesOf(book: Books, lines: TemplateLine[]) {
  return lines.filter((line) => !isIncomeGroup(book.categories, line.group));
}

function incomeLinesOf(book: Books, lines: TemplateLine[]) {
  return lines.filter((line) => isIncomeGroup(book.categories, line.group));
}

export function buildComparisonSeries(input: {
  book: Books;
  horizon: ComparisonHorizon;
  scope: ComparisonScope;
  category: CategoryFilter;
  itemId: string | null;
  endMonth?: string;
  /** ignored — section scope removed */
  section?: SectionFilter;
}): ComparisonSeries {
  const { book, horizon, scope, category, itemId, endMonth = currentMonth() } = input;
  const { startMonth, months } = resolveComparisonMonths(book, horizon, endMonth);
  const paid = paidRows(book);
  const cats = categoriesOrBuiltin(book.categories);

  const points: ComparisonPoint[] = months.map((month) => {
    const activeLines = plannedLinesForMonth(book.lines, book.overrides, month, paid, book.spends);
    const incomeLines = incomeLinesOf(book, activeLines);
    const expenseLines = expenseLinesOf(book, activeLines);

    if (scope === "overall") {
      const planned = expenseLines.reduce((sum, line) => sum + line.amount, 0);
      const paidSum = sumRecordedPaid(expenseLines, paid, month);
      const loggedSum = sumLogged(book.spends, expenseLines, month);
      return { ...point(planned, paidSum.total, paidSum.count, expenseLines.length, loggedSum.total), month };
    }

    if (scope === "category") {
      if (category === "untagged") {
        const logged = sumUntaggedLogged(book.spends, month);
        return { ...point(0, null, 0, 0, logged), month };
      }
      const lines = activeLines.filter((line) => line.group === category);
      const planned = lines.reduce((sum, line) => sum + line.amount, 0);
      const paidSum = sumRecordedPaid(lines, paid, month);
      const loggedSum = sumLogged(book.spends, lines, month);
      return { ...point(planned, paidSum.total, paidSum.count, lines.length, loggedSum.total), month };
    }

    if (itemId === "__untagged__") {
      const logged = sumUntaggedLogged(book.spends, month);
      return { ...point(0, null, 0, 0, logged), month };
    }
    const target = activeLines.find((line) => line.id === itemId);
    const planned = target?.amount ?? 0;
    const paidRow = itemId ? paid.find((entry) => entry.lineId === itemId && entry.month === month) : undefined;
    const logged = itemId ? loggedAmount(book.spends, month, itemId) : 0;
    return {
      ...point(planned, paidRow ? paidRow.amount : null, paidRow ? 1 : 0, target ? 1 : 0, logged > 0 ? logged : null),
      month,
    };
  });

  const selectedLine = itemId && itemId !== "__untagged__" ? book.lines.find((line) => line.id === itemId) : null;
  const higherIsBetter =
    (scope === "category" && isIncomeGroup(book.categories, category === "untagged" ? "" : category)) ||
    (scope === "item" && selectedLine != null && isIncomeGroup(book.categories, selectedLine.group));

  const showLogged = true;
  const showPaid =
    !(
      (scope === "category" && category === "untagged") ||
      (scope === "item" && itemId === "__untagged__")
    );

  let subtitle = "All monthly expenses · Plan, Logged, Paid";
  if (scope === "category") {
    if (category === "untagged") subtitle = "Untagged spends (logged only)";
    else {
      const label = cats.find((item) => item.key === category)?.label ?? category;
      subtitle = `${label} · Plan, Logged, Paid`;
    }
  } else if (scope === "item") {
    if (itemId === "__untagged__") subtitle = "Untagged spends";
    else if (selectedLine) {
      const label = cats.find((item) => item.key === selectedLine.group)?.label ?? selectedLine.group;
      subtitle = `${selectedLine.name} · ${label}`;
    } else subtitle = "Pick an item to compare month by month";
  }

  return {
    startMonth,
    months,
    points,
    higherIsBetter,
    showLogged,
    showPaid,
    showActual: showPaid,
    subtitle,
  };
}
