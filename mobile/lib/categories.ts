import type { LineCategory, LineGroup } from "./types";

/** Built-in starter categories used before the API returns user categories. */
export const BUILTIN_CATEGORIES: LineCategory[] = [
  { id: "builtin-income", key: "income", label: "Income", kind: "income", sort: 0, builtin: true, createdAt: "", updatedAt: "" },
  {
    id: "builtin-miscellaneous",
    key: "miscellaneous",
    label: "Misc expenses",
    kind: "expense",
    sort: 1,
    builtin: true,
    createdAt: "",
    updatedAt: "",
  },
];

export const CATEGORY_HELP =
  "Add categories that match how you spend (Work, Groceries…). Income is for salary and other money in. Misc expenses is a catch-all until you add your own.";

/** One-line hint next to the Add category control. */
export const CATEGORY_HELP_SHORT = "A category groups related items — e.g. Work or Groceries.";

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
