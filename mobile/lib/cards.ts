import { formatInr } from "./money";
import { toMonth } from "./months";
import type { CreditCard } from "./types";
import { PAY_MODE_LABEL } from "./types";
import { formatOrdinal } from "./loans";

export function cardPaymentAmount(card: CreditCard) {
  if (card.payMode === "minimum") return Math.min(card.used, card.minPay || card.used);
  return card.used;
}

export function nextCardDueLabel(card: CreditCard, today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const year = start.getFullYear();
  const month = start.getMonth();
  const day = start.getDate();
  const dueThis = new Date(year, month, Math.min(card.dueDay, 28));
  const due = day <= card.dueDay ? dueThis : new Date(year, month + 1, Math.min(card.dueDay, 28));
  const days = Math.max(0, Math.ceil((due.getTime() - start.getTime()) / 86400000));
  return { month: toMonth(due.getFullYear(), due.getMonth() + 1), days, date: due };
}

export function utilization(card: CreditCard) {
  if (card.limit <= 0) return 0;
  return card.used / card.limit;
}

/** Short label for card auto-pay cue (e.g. "Auto-pay · 7th"). */
export function cardAutoPayLabel(card: CreditCard): string {
  if (!card.autoPay) return "";
  if (card.dueDay >= 1 && card.dueDay <= 28) return `Auto-pay · ${formatOrdinal(card.dueDay)}`;
  return "Auto-pay";
}

/** One-line payment summary for list/detail rows. */
export function cardPaymentSummary(card: CreditCard): string {
  const amount = cardPaymentAmount(card);
  const mode = PAY_MODE_LABEL[card.payMode];
  const auto = cardAutoPayLabel(card);
  return [mode, amount > 0 ? formatInr(amount) : "", auto].filter(Boolean).join(" · ");
}

export function daysUntilCardDue(card: CreditCard, today = new Date()): number {
  return nextCardDueLabel(card, today).days;
}
