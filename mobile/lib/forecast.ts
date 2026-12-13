import { entityStartMonth } from "./books";
import { cardPaymentAmount } from "./cards";
import { loanEmiForMonth } from "./loans";
import { formatInr } from "./money";
import { formatMonth, isMonth, monthIndex, shiftMonth } from "./months";
import { subscriptionsPlannedTotal } from "./subscriptions";
import type {
  Commitment,
  CreditCard,
  Liability,
  LiabilityEvent,
  Subscription,
  SubscriptionPayment,
  TemplateLine,
} from "./types";

const CADENCE_STEPS = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  yearly: 12,
  once: 0,
} as const;

export type DueItem = {
  id: string;
  name: string;
  direction: Commitment["direction"];
  cadence: Commitment["cadence"];
  amount: number;
  covered: number;
  shortfall: number;
};

export type ReceiptHit = {
  id: string;
  name: string;
  amount: number;
  scheduled: boolean;
  placed: boolean;
};

export type FloorGap = {
  name: string;
  balance: number;
  floor: number;
  gap: number;
};

export type CardDue = {
  id: string;
  name: string;
  amount: number;
  used: number;
  limit: number;
};

export type Forecast = {
  income: number;
  spend: number;
  setAsides: number;
  emis: number;
  subscriptions: number;
  cardPayments: number;
  cardsDue: CardDue[];
  headroom: number;
  bankCash: number;
  floorGaps: FloorGap[];
  due: DueItem[];
  shortfallTotal: number;
  receipts: ReceiptHit[];
  surplus: number;
  rolled: boolean;
};

export type CommitRoomItem = {
  commitment: Commitment;
  dueMonth: string;
  receiptMonth: string | null;
  receiptAmount: number;
  coveredByReceipt: number;
  shortfall: number;
  status: "covered" | "partial" | "unfunded" | "undated";
};

export function occursInMonth(commitment: Commitment, month: string) {
  if (!commitment.active) return false;
  if (commitment.cadence === "monthly") {
    if (!commitment.nextDue) return true;
    return monthIndex(month) >= monthIndex(commitment.nextDue);
  }
  if (!commitment.nextDue) return false;
  const due = monthIndex(commitment.nextDue);
  const current = monthIndex(month);
  if (current < due) return false;
  if (commitment.cadence === "once") return current === due;
  const step = CADENCE_STEPS[commitment.cadence];
  return (current - due) % step === 0;
}

export function coveredAmount(commitment: Commitment) {
  if (commitment.direction === "in") return 0;
  if (commitment.cadence === "monthly") return commitment.setAside || commitment.amount;
  if (commitment.cadence === "once") return Math.min(commitment.amount, commitment.setAside);
  const periods = CADENCE_STEPS[commitment.cadence];
  return Math.min(commitment.amount, commitment.setAside * periods);
}

export function monthlyReserve(commitment: Commitment, month?: string) {
  if (!commitment.active || commitment.direction === "in") return 0;
  if (month && isMonth(month)) {
    const start = entityStartMonth(commitment);
    if (start && monthIndex(month) < monthIndex(start)) return 0;
  }
  if (commitment.cadence === "monthly") return commitment.setAside || commitment.amount;
  return commitment.setAside;
}

export function forecastMonth(input: {
  month: string;
  lines: TemplateLine[];
  liabilities: Liability[];
  liabilityEvents?: LiabilityEvent[];
  commitments: Commitment[];
  subscriptions?: Subscription[];
  subscriptionPayments?: SubscriptionPayment[];
  creditCards?: CreditCard[];
  placed?: Record<string, string[]>;
  /** Approximate cash roll: prior months' operating surplus. */
  priorSurplusSum?: number;
}): Forecast {
  const rolled = (input.priorSurplusSum ?? 0) !== 0;
  const headroom = input.priorSurplusSum ?? 0;
  const bankCash = 0;
  const floorGaps: FloorGap[] = [];

  const income = input.lines
    .filter((line) => line.group === "income")
    .reduce((sum, line) => sum + line.amount, 0);
  const spend = input.lines
    .filter((line) => line.group !== "income")
    .reduce((sum, line) => sum + line.amount, 0);
  const events = input.liabilityEvents ?? [];
  const emis = input.liabilities.reduce(
    (sum, loan) => sum + loanEmiForMonth(loan, events, input.month),
    0,
  );
  const setAsides = input.commitments.reduce((sum, commitment) => sum + monthlyReserve(commitment, input.month), 0);
  const subscriptions = subscriptionsPlannedTotal(
    input.subscriptions ?? [],
    input.subscriptionPayments ?? [],
    input.month,
  );

  const cards = (input.creditCards ?? []).filter((card) => card.active && card.used > 0);
  const cardsDue: CardDue[] = cards.map((card) => ({
    id: card.id,
    name: card.name,
    amount: cardPaymentAmount(card),
    used: card.used,
    limit: card.limit,
  }));
  const cardPayments = cardsDue.reduce((sum, card) => sum + card.amount, 0);

  const due = input.commitments
    .filter((commitment) => commitment.cadence !== "monthly" && occursInMonth(commitment, input.month))
    .map((commitment) => {
      const covered = coveredAmount(commitment);
      const shortfall = commitment.direction === "out" ? Math.max(0, commitment.amount - covered) : 0;
      return {
        id: commitment.id,
        name: commitment.name,
        direction: commitment.direction,
        cadence: commitment.cadence,
        amount: commitment.amount,
        covered,
        shortfall,
      };
    });
  const shortfallTotal = due.reduce((sum, item) => sum + item.shortfall, 0);

  const receipts = input.commitments
    .filter((commitment) => commitment.active && commitment.direction === "in")
    .map((commitment) => {
      const scheduled = occursInMonth(commitment, input.month);
      const placed = input.placed?.[commitment.id]?.includes(input.month) ?? false;
      return { id: commitment.id, name: commitment.name, amount: commitment.amount, scheduled, placed };
    })
    .filter((receipt) => receipt.scheduled || receipt.placed);
  const receiptTotal = receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
  const surplus =
    income +
    headroom -
    spend -
    setAsides -
    emis -
    subscriptions -
    shortfallTotal -
    cardPayments +
    receiptTotal;

  return {
    income,
    spend,
    setAsides,
    emis,
    subscriptions,
    cardPayments,
    cardsDue,
    headroom,
    bankCash,
    floorGaps,
    due,
    shortfallTotal,
    receipts,
    surplus,
    rolled,
  };
}

/** Roll approximate surplus across a horizon so later months don't reuse the same static cash. */
export function forecastHorizon(input: {
  start: string;
  months: number;
  linesFor: (month: string) => TemplateLine[];
  liabilities: Liability[];
  liabilityEvents?: LiabilityEvent[];
  commitments: Commitment[];
  subscriptions?: Subscription[];
  subscriptionPayments?: SubscriptionPayment[];
  creditCards?: CreditCard[];
  placed?: Record<string, string[]>;
}) {
  const results: { month: string; forecast: Forecast }[] = [];
  let prior = 0;
  for (let offset = 0; offset < input.months; offset += 1) {
    const month = shiftMonth(input.start, offset);
    const forecast = forecastMonth({
      month,
      lines: input.linesFor(month),
      liabilities: input.liabilities,
      liabilityEvents: input.liabilityEvents,
      commitments: input.commitments,
      subscriptions: input.subscriptions,
      subscriptionPayments: input.subscriptionPayments,
      creditCards: offset === 0 ? input.creditCards : [],
      placed: input.placed,
      priorSurplusSum: prior,
    });
    // Carry only the month's operating surplus change without double-counting rolled headroom.
    const operating =
      forecast.income -
      forecast.spend -
      forecast.setAsides -
      forecast.emis -
      forecast.subscriptions -
      forecast.shortfallTotal -
      forecast.cardPayments +
      forecast.receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
    prior += operating;
    results.push({ month, forecast });
  }
  return results;
}

export function commitRoom(input: {
  start: string;
  horizon?: number;
  commitments: Commitment[];
  placed: Record<string, string[]>;
  receiptIds?: string[];
}): CommitRoomItem[] {
  const horizon = input.horizon ?? 12;
  const receipts = input.commitments.filter(
    (item) =>
      item.active &&
      item.direction === "in" &&
      (!input.receiptIds || input.receiptIds.includes(item.id)),
  );

  const receiptMonths: { commitmentId: string; month: string; amount: number }[] = [];
  for (const receipt of receipts) {
    const placed = input.placed[receipt.id] ?? [];
    for (let offset = 0; offset < horizon; offset += 1) {
      const month = shiftMonth(input.start, offset);
      if (occursInMonth(receipt, month) || placed.includes(month)) {
        receiptMonths.push({ commitmentId: receipt.id, month, amount: receipt.amount });
      }
    }
  }

  const expenses = input.commitments.filter(
    (item) => item.active && item.direction === "out" && item.cadence !== "monthly",
  );

  return expenses.map((commitment) => {
    if (!commitment.nextDue) {
      return {
        commitment,
        dueMonth: "",
        receiptMonth: null,
        receiptAmount: 0,
        coveredByReceipt: 0,
        shortfall: commitment.amount,
        status: "undated" as const,
      };
    }
    const dueIdx = monthIndex(commitment.nextDue);
    const startIdx = monthIndex(input.start);
    const endIdx = startIdx + horizon - 1;
    if (dueIdx < startIdx || dueIdx > endIdx) {
      return {
        commitment,
        dueMonth: commitment.nextDue,
        receiptMonth: null,
        receiptAmount: 0,
        coveredByReceipt: 0,
        shortfall: Math.max(0, commitment.amount - coveredAmount(commitment)),
        status: "unfunded" as const,
      };
    }
    const setAside = coveredAmount(commitment);
    const need = Math.max(0, commitment.amount - setAside);
    const eligible = receiptMonths
      .filter((row) => monthIndex(row.month) <= dueIdx)
      .sort((a, b) => monthIndex(b.month) - monthIndex(a.month));
    const best = eligible[0];
    if (!best) {
      return {
        commitment,
        dueMonth: commitment.nextDue,
        receiptMonth: null,
        receiptAmount: 0,
        coveredByReceipt: 0,
        shortfall: need,
        status: need <= 0 ? ("covered" as const) : ("unfunded" as const),
      };
    }
    const coveredByReceipt = Math.min(need, best.amount);
    const shortfall = Math.max(0, need - best.amount);
    return {
      commitment,
      dueMonth: commitment.nextDue,
      receiptMonth: best.month,
      receiptAmount: best.amount,
      coveredByReceipt,
      shortfall,
      status: shortfall <= 0 ? ("covered" as const) : coveredByReceipt > 0 ? ("partial" as const) : ("unfunded" as const),
    };
  });
}

export function buildAdvice(current: Forecast, next: Forecast | null, room?: CommitRoomItem[]) {
  const lines: string[] = [];
  for (const gap of current.floorGaps) {
    lines.push(`${gap.name} is ${formatInr(gap.gap)} under its ${formatInr(gap.floor)} floor.`);
  }
  for (const card of current.cardsDue) {
    lines.push(`${card.name} payment of ${formatInr(card.amount)} is in this month's plan.`);
  }
  for (const item of current.due.filter((entry) => entry.direction === "out")) {
    if (item.shortfall > 0) {
      lines.push(
        `${item.name} needs ${formatInr(item.shortfall)} more this month. The set-aside covers ${formatInr(item.covered)} of ${formatInr(item.amount)}.`,
      );
    } else {
      lines.push(`${item.name} (${formatInr(item.amount)}) is covered by its monthly set-aside.`);
    }
  }
  if (room) {
    for (const item of room.filter((entry) => entry.status === "covered" && entry.receiptMonth)) {
      lines.push(
        `${item.commitment.name} can be committed against the ${formatMonth(item.receiptMonth!)} receipt.`,
      );
    }
    for (const item of room.filter((entry) => entry.status === "partial")) {
      lines.push(
        `${item.commitment.name} is only partly covered — short ${formatInr(item.shortfall)} after the receipt.`,
      );
    }
  }
  if (next) {
    const upcoming = next.due.filter((item) => item.direction === "out" && item.shortfall > 0);
    const extra = upcoming.reduce((sum, item) => sum + item.shortfall, 0);
    if (extra > 0) {
      const names = upcoming.map((item) => item.name).join(", ");
      const left = current.surplus - extra;
      lines.push(
        `Next month still needs ${formatInr(extra)} for ${names}. After committing that from this month, ${formatInr(left)} remains.`,
      );
    } else {
      lines.push(`${formatInr(current.surplus)} stays uncommitted.`);
    }
  }
  if (current.setAsides > 0) {
    lines.push(`${formatInr(current.setAsides)} is already committed each month to SIPs and set-asides.`);
  }
  return lines;
}
