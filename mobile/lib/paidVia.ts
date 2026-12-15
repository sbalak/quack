/** Ways to pay that every book starts with. */
export const STANDARD_PAID_VIA = ["Cash", "Credit Card", "Debit Card"] as const;

/** Optional ideas. They stay suggestions until this user actually uses one. */
export const SUGGESTED_PAID_VIA = ["UPI", "Google Pay", "Apple Pay"] as const;

const LEGACY_LABEL: Record<string, string> = {
  cash: "Cash",
  gpay: "Google Pay",
  paytm: "Paytm",
  card: "Card",
  upi_other: "UPI",
  credit_card: "Credit Card",
  debit_card: "Debit Card",
  google_pay: "Google Pay",
  apple_pay: "Apple Pay",
  upi: "UPI",
};

export function paidViaLabel(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  return LEGACY_LABEL[raw.toLowerCase()] ?? raw;
}

function sameMode(a: string, b: string) {
  return paidViaLabel(a).toLowerCase() === paidViaLabel(b).toLowerCase();
}

export function userPaidViaModes(used: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of used) {
    const label = paidViaLabel(value);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    if (STANDARD_PAID_VIA.some((item) => sameMode(item, label))) continue;
    seen.add(key);
    out.push(label);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function suggestedPaidVia(used: Iterable<string>): string[] {
  const labels = [...used].map(paidViaLabel);
  return SUGGESTED_PAID_VIA.filter((item) => !labels.some((label) => sameMode(label, item)));
}
