import type { LineCategory, LineGroup } from "./types";

/** Shown only before the API returns the user's categories. */
export const BUILTIN_CATEGORIES: LineCategory[] = [
  { id: "builtin-income", key: "income", label: "Income", kind: "income", sort: 0, builtin: true, createdAt: "", updatedAt: "" },
  { id: "builtin-housing", key: "housing", label: "Housing", kind: "expense", sort: 1, builtin: true, createdAt: "", updatedAt: "" },
  { id: "builtin-groceries", key: "groceries", label: "Groceries", kind: "expense", sort: 2, builtin: true, createdAt: "", updatedAt: "" },
];

export const INCOME_SECTION_HELP =
  "Money that comes in. Salary is one line — add another for anything else you receive.";

export const EXPENSE_SECTION_HELP =
  "Money that goes out each month. A category groups related costs. Rename a sample, or remove it and add your own.";

export const CATEGORY_HELP =
  "Income is money in. Expenses are money out, grouped by category. Rename a category to match how you spend, or remove it and add your own.";

/** One-line hint next to the Add category control. */
export const CATEGORY_HELP_SHORT = "Categories group expenses, like Housing or Groceries. Income lines stay under Income.";

export function canRenameCategory(category: { id: string }): boolean {
  return !category.id.startsWith("builtin-");
}

export function canRemoveCategory(category: { id: string; builtin: boolean }): boolean {
  return canRenameCategory(category) && !category.builtin;
}

/** Hide an empty built-in expense bucket so samples and categories the user added stay in front. */
export function showExpenseCategory(category: LineCategory, hasLines: boolean): boolean {
  if (hasLines) return true;
  return canRemoveCategory(category);
}

export function categoriesForLinePicker(
  categories: LineCategory[] | undefined | null,
  groupsInUse: Iterable<string>,
): LineCategory[] {
  const used = new Set(groupsInUse);
  return categoriesOrBuiltin(categories).filter(
    (item) => isIncomeGroup(categories, item.key) || showExpenseCategory(item, used.has(item.key)),
  );
}

export function categoriesOrBuiltin(categories: LineCategory[] | undefined | null): LineCategory[] {
  if (categories && categories.length > 0) {
    return [...categories].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
  }
  return BUILTIN_CATEGORIES;
}

export function expenseCategories(categories: LineCategory[] | undefined | null): LineCategory[] {
  return categoriesOrBuiltin(categories).filter((item) => item.kind === "expense");
}

export function categoryLabel(categories: LineCategory[] | undefined | null, key: string): string {
  const found = categoriesOrBuiltin(categories).find((item) => item.key === key);
  return found?.label ?? key;
}

export function isIncomeGroup(categories: LineCategory[] | undefined | null, group: LineGroup): boolean {
  const found = categoriesOrBuiltin(categories).find((item) => item.key === group);
  if (found) return found.kind === "income";
  return group === "income";
}

/** Turn a display label into a stable category key. */
export function slugifyCategoryKey(label: string): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .slice(0, 32);
  if (!base) return "category";
  if (!/^[a-z]/.test(base)) return `c_${base}`.slice(0, 32);
  return base;
}
