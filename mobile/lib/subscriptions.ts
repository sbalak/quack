import { monthOfDay } from "./books";
import type { ForecastMode, Subscription, SubscriptionPayment } from "./types";

export type MonthSubscriptionRow = {
  subscription: Subscription;
  payment?: SubscriptionPayment;
  planAmount: number;
  paidAmount: number | null;
};

export function paymentForSubscriptionMonth(
  payments: SubscriptionPayment[],
  subscriptionId: string,
  month: string,
): SubscriptionPayment | undefined {
  return payments.find(
    (payment) => payment.subscriptionId === subscriptionId && monthOfDay(payment.periodStart) === month,
  );
}

/** True when this sub has a due period attributed to the month (unpaid nextDue or paid periodStart). */
export function subscriptionPlanInMonth(
  sub: Subscription,
  payments: SubscriptionPayment[],
  month: string,
): boolean {
  if (paymentForSubscriptionMonth(payments, sub.id, month)) return true;
  if (!sub.active || !sub.nextDue) return false;
  return monthOfDay(sub.nextDue) === month;
}

export function subscriptionsForMonth(
  subscriptions: Subscription[],
  payments: SubscriptionPayment[],
  month: string,
): MonthSubscriptionRow[] {
  const rows: MonthSubscriptionRow[] = [];
  for (const subscription of subscriptions) {
    const payment = paymentForSubscriptionMonth(payments, subscription.id, month);
    const inPlan = subscriptionPlanInMonth(subscription, payments, month);
    if (!inPlan) continue;
    // History for paused subs only if a payment exists that month.
    if (!subscription.active && !payment) continue;
    rows.push({
      subscription,
      payment,
      planAmount: subscription.amount,
      paidAmount: payment ? payment.amount : null,
    });
  }
  return rows.sort((a, b) => {
    const aDue = a.payment?.periodStart || a.subscription.nextDue || "";
    const bDue = b.payment?.periodStart || b.subscription.nextDue || "";
    return aDue.localeCompare(bDue) || a.subscription.name.localeCompare(b.subscription.name);
  });
}

export function subscriptionsPlannedTotal(
  subscriptions: Subscription[],
  payments: SubscriptionPayment[],
  month: string,
): number {
  return subscriptionsForMonth(subscriptions, payments, month).reduce((sum, row) => sum + row.planAmount, 0);
}

export function subscriptionsPaidTotal(
  subscriptions: Subscription[],
  payments: SubscriptionPayment[],
  month: string,
): number {
  return subscriptionsForMonth(subscriptions, payments, month).reduce(
    (sum, row) => sum + (row.paidAmount ?? 0),
    0,
  );
}

export function displaySubscriptionAmount(row: MonthSubscriptionRow, mode: ForecastMode): number {
  if (mode === "paid") {
    return row.paidAmount ?? row.planAmount;
  }
  return row.planAmount;
}
