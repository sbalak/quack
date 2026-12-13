import { entityStartMonth } from "./books";
import { currentMonth, isMonth, monthIndex, shiftMonth } from "./months";
import type { Liability, LiabilityEvent, LoanRecalcMode } from "./types";

export const MAX_LOAN_MONTHS = 600;

function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function monthlyInterest(balance: number, annualRatePct: number): number {
  const balP = toPaise(balance);
  if (balP <= 0 || annualRatePct <= 0) return 0;
  const interestP = Math.round((balP * (annualRatePct / 100)) / 12);
  return fromPaise(interestP);
}

export function splitEmi(
  balance: number,
  emi: number,
  annualRatePct: number,
): { emi: number; principal: number; interest: number; balanceAfter: number; negativeAmortization: boolean } {
  const balP = toPaise(balance);
  const emiP = toPaise(emi);
  if (balP <= 0 || emiP <= 0) {
    return { emi: 0, principal: 0, interest: 0, balanceAfter: Math.max(0, fromPaise(balP)), negativeAmortization: false };
  }
  const interestP = annualRatePct > 0 ? Math.round((balP * (annualRatePct / 100)) / 12) : 0;
  if (emiP <= interestP) {
    return {
      emi: fromPaise(emiP),
      principal: 0,
      interest: fromPaise(emiP),
      balanceAfter: fromPaise(balP),
      negativeAmortization: true,
    };
  }
  let principalP = emiP - interestP;
  let actualEmiP = emiP;
  if (principalP > balP) {
    principalP = balP;
    actualEmiP = principalP + interestP;
  }
  return {
    emi: fromPaise(actualEmiP),
    principal: fromPaise(principalP),
    interest: fromPaise(interestP),
    balanceAfter: fromPaise(balP - principalP),
    negativeAmortization: false,
  };
}

/** Standard reducing-balance EMI rounded up to the next whole rupee so payoff never spills to month N+1. */
export function calculateEmi(principal: number, annualRatePct: number, tenureMonths: number): number {
  const p = toPaise(principal);
  if (p <= 0 || tenureMonths <= 0) return 0;
  if (annualRatePct <= 0) {
    return Math.ceil(principal / tenureMonths);
  }
  const r = annualRatePct / 100 / 12;
  const factor = Math.pow(1 + r, tenureMonths);
  const emiRupees = (principal * r * factor) / (factor - 1);
  return Math.ceil(emiRupees);
}

export type ScheduleRow = {
  index: number;
  month: string;
  emi: number;
  principal: number;
  interest: number;
  balanceAfter: number;
};

export type LoanSimulation = {
  rows: ScheduleRow[];
  remainingMonths: number;
  totalInterest: number;
  totalPayable: number;
  payoffMonth: string;
  negativeAmortization: boolean;
  capped: boolean;
  finalEmi: number;
};

export function simulateLoan(
  balance: number,
  emi: number,
  annualRatePct: number,
  firstMonth: string,
): LoanSimulation {
  if (balance <= 0 || emi <= 0) {
    return {
      rows: [],
      remainingMonths: 0,
      totalInterest: 0,
      totalPayable: 0,
      payoffMonth: "",
      negativeAmortization: false,
      capped: false,
      finalEmi: 0,
    };
  }
  const rows: ScheduleRow[] = [];
  let remP = toPaise(balance);
  const emiP = toPaise(emi);
  let totalIntP = 0;
  let totalPayP = 0;
  let negativeAmortization = false;
  let capped = false;
  let finalEmiP = 0;

  for (let i = 0; i < MAX_LOAN_MONTHS && remP > 0; i += 1) {
    const interestP = annualRatePct > 0 ? Math.round((remP * (annualRatePct / 100)) / 12) : 0;
    if (emiP <= interestP) {
      negativeAmortization = true;
      break;
    }
    let principalP = emiP - interestP;
    let actualEmiP = emiP;
    if (principalP > remP) {
      principalP = remP;
      actualEmiP = principalP + interestP;
    }
    remP -= principalP;
    totalIntP += interestP;
    totalPayP += actualEmiP;
    finalEmiP = actualEmiP;
    const month = isMonth(firstMonth) ? shiftMonth(firstMonth, i) : "";
    rows.push({
      index: i + 1,
      month,
      emi: fromPaise(actualEmiP),
      principal: fromPaise(principalP),
      interest: fromPaise(interestP),
      balanceAfter: fromPaise(remP),
    });
  }

  if (remP > 0 && !negativeAmortization) {
    capped = true;
  }

  return {
    rows,
    remainingMonths: rows.length,
    totalInterest: fromPaise(totalIntP),
    totalPayable: fromPaise(totalPayP),
    payoffMonth: rows.length > 0 ? rows[rows.length - 1].month : "",
    negativeAmortization,
    capped,
    finalEmi: fromPaise(finalEmiP),
  };
}

export type LoanChangePreview = {
  before: LoanSimulation;
  after: LoanSimulation;
  newBalance: number;
  newEmi: number;
  newRate: number;
  monthsDelta: number;
  interestDelta: number;
  emiDelta: number;
};

export function previewRateChange(input: {
  balance: number;
  currentEmi: number;
  currentRate: number;
  newRate: number;
  mode: Exclude<LoanRecalcMode, "">;
  firstMonth: string;
}): LoanChangePreview {
  const before = simulateLoan(input.balance, input.currentEmi, input.currentRate, input.firstMonth);
  let newEmi = input.currentEmi;
  if (input.mode === "keep_tenure" && before.remainingMonths > 0) {
    newEmi = calculateEmi(input.balance, input.newRate, before.remainingMonths);
  }
  const after = simulateLoan(input.balance, newEmi, input.newRate, input.firstMonth);
  return {
    before,
    after,
    newBalance: input.balance,
    newEmi,
    newRate: input.newRate,
    monthsDelta: after.remainingMonths - before.remainingMonths,
    interestDelta: fromPaise(toPaise(after.totalInterest) - toPaise(before.totalInterest)),
    emiDelta: fromPaise(toPaise(newEmi) - toPaise(input.currentEmi)),
  };
}

export function previewPrepayment(input: {
  balance: number;
  currentEmi: number;
  rate: number;
  prepayAmount: number;
  mode: Exclude<LoanRecalcMode, "">;
  firstMonth: string;
}): LoanChangePreview {
  const before = simulateLoan(input.balance, input.currentEmi, input.rate, input.firstMonth);
  const newBalance = Math.max(0, fromPaise(toPaise(input.balance) - toPaise(input.prepayAmount)));
  let newEmi = input.currentEmi;
  if (newBalance <= 0) {
    newEmi = 0;
  } else if (input.mode === "keep_tenure" && before.remainingMonths > 0) {
    newEmi = calculateEmi(newBalance, input.rate, before.remainingMonths);
  }
  const after = simulateLoan(newBalance, newEmi, input.rate, input.firstMonth);
  return {
    before,
    after,
    newBalance,
    newEmi,
    newRate: input.rate,
    monthsDelta: after.remainingMonths - before.remainingMonths,
    interestDelta: fromPaise(toPaise(after.totalInterest) - toPaise(before.totalInterest)),
    emiDelta: fromPaise(toPaise(newEmi) - toPaise(input.currentEmi)),
  };
}

export function previewEmiChange(input: {
  balance: number;
  currentEmi: number;
  newEmi: number;
  rate: number;
  firstMonth: string;
}): LoanChangePreview {
  const before = simulateLoan(input.balance, input.currentEmi, input.rate, input.firstMonth);
  const after = simulateLoan(input.balance, input.newEmi, input.rate, input.firstMonth);
  return {
    before,
    after,
    newBalance: input.balance,
    newEmi: input.newEmi,
    newRate: input.rate,
    monthsDelta: after.remainingMonths - before.remainingMonths,
    interestDelta: fromPaise(toPaise(after.totalInterest) - toPaise(before.totalInterest)),
    emiDelta: fromPaise(toPaise(input.newEmi) - toPaise(input.currentEmi)),
  };
}

export function loanStartMonth(loan: Liability): string {
  if (loan.startMonth && isMonth(loan.startMonth)) return loan.startMonth;
  return entityStartMonth(loan);
}

export function loanEventsFor(loanId: string, events: LiabilityEvent[]): LiabilityEvent[] {
  return events.filter((event) => event.liabilityId === loanId);
}

/** First month whose EMI is not yet reflected in loan.balance. */
export function nextUnpaidMonth(loan: Liability, events: LiabilityEvent[] = [], now = currentMonth()): string {
  const loggedMonths = events
    .filter((e) => e.liabilityId === loan.id && e.eventType === "emi_payment" && isMonth(e.billingMonth))
    .map((e) => e.billingMonth)
    .sort((a, b) => monthIndex(a) - monthIndex(b));
  const latestLogged = loggedMonths.length > 0 ? loggedMonths[loggedMonths.length - 1] : "";
  const asOf = loan.balanceAsOfMonth && isMonth(loan.balanceAsOfMonth) ? loan.balanceAsOfMonth : "";

  let anchor = "";
  if (latestLogged && asOf) {
    anchor = monthIndex(latestLogged) >= monthIndex(asOf) ? latestLogged : asOf;
  } else {
    anchor = latestLogged || asOf;
  }

  if (anchor) {
    return shiftMonth(anchor, 1);
  }
  const start = loanStartMonth(loan);
  if (start && monthIndex(start) > monthIndex(now)) return start;
  return now;
}

/** Months up through upToMonth that have not been logged as EMI payments yet.
 * For the current month, if emiDay is set, the month is only considered due once emiDay has arrived.
 */
export function dueUnloggedMonths(
  loan: Liability,
  events: LiabilityEvent[] = [],
  upToMonth = currentMonth(),
  today = todayIso(),
): string[] {
  if (loan.closed || loan.balance <= 0 || loan.emi <= 0) return [];
  const logged = new Set(
    events
      .filter((e) => e.liabilityId === loan.id && e.eventType === "emi_payment" && isMonth(e.billingMonth))
      .map((e) => e.billingMonth),
  );
  const firstDue = nextUnpaidMonth(loan, events, upToMonth);
  const startIdx = monthIndex(firstDue);
  const endIdx = monthIndex(upToMonth);
  if (endIdx < startIdx) return [];
  const todayMonth = today.slice(0, 7);
  const count = Math.min(24, endIdx - startIdx + 1);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const m = shiftMonth(firstDue, i);
    if (logged.has(m)) continue;
    if (m === todayMonth && loan.emiDay !== null && loan.emiDay >= 1) {
      const debitDate = clampedDayInMonth(m, loan.emiDay);
      if (today < debitDate) continue;
    }
    out.push(m);
  }
  return out;
}

export function simulateLiability(loan: Liability, events: LiabilityEvent[] = [], now = currentMonth()): LoanSimulation | null {
  if (loan.closed || loan.balance <= 0 || loan.emi <= 0 || loan.interestRate === null) return null;
  const firstMonth = nextUnpaidMonth(loan, events, now);
  return simulateLoan(loan.balance, loan.emi, loan.interestRate, firstMonth);
}

/**
 * Planned or recorded EMI outflow for one loan in a given YYYY-MM month.
 * Honors logged payments, startMonth, closedMonth, and payoff month/final fractional EMI.
 */
export function loanEmiForMonth(
  loan: Liability,
  events: LiabilityEvent[],
  month: string,
  now = currentMonth(),
): number {
  if (!isMonth(month)) return loan.closed ? 0 : loan.emi;

  const logged = events.find(
    (e) => e.liabilityId === loan.id && e.eventType === "emi_payment" && e.billingMonth === month,
  );
  if (logged) return logged.amount;

  const start = loanStartMonth(loan);
  if (start && monthIndex(month) < monthIndex(start)) return 0;

  if (loan.closed) {
    if (monthIndex(month) >= monthIndex(now)) return 0;
    if (loan.closedMonth && isMonth(loan.closedMonth) && monthIndex(month) <= monthIndex(loan.closedMonth)) {
      return loan.emi;
    }
    return 0;
  }

  if (loan.emi <= 0) return 0;
  if (monthIndex(month) < monthIndex(now)) return loan.emi;
  if (loan.balance <= 0) return 0;

  if (loan.interestRate === null) return loan.emi;

  const firstUnpaid = nextUnpaidMonth(loan, events, now);
  if (monthIndex(month) < monthIndex(firstUnpaid)) {
    // Balance was entered as-of this month (after this month's EMI), still count this month's EMI in current month plan.
    return month === now ? loan.emi : 0;
  }

  const sim = simulateLoan(loan.balance, loan.emi, loan.interestRate, firstUnpaid);
  if (sim.negativeAmortization) return loan.emi;
  const row = sim.rows.find((entry) => entry.month === month);
  if (row) return row.emi;
  if (sim.capped) return loan.emi;
  // Month is after payoffMonth.
  return 0;
}

export function formatTenure(months: number): string {
  if (months <= 0) return "Paid off";
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return `${rem}m`;
  if (rem === 0) return `${years}y`;
  return `${years}y ${rem}m`;
}

export function formatRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return "Rate not set";
  const rounded = Math.round(rate * 100) / 100;
  return `${rounded}%`;
}

/** Returns starting calendar year of the Indian Financial Year (Apr–Mar), e.g. 2026 for FY 2026–27. */
export function indianFyStartYear(dateOrMonth: string): number {
  const parts = dateOrMonth.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    const today = new Date();
    return today.getMonth() + 1 >= 4 ? today.getFullYear() : today.getFullYear() - 1;
  }
  return month >= 4 ? year : year - 1;
}

export function formatIndianFy(fyStartYear: number): string {
  const nextShort = String((fyStartYear + 1) % 100).padStart(2, "0");
  return `FY ${fyStartYear}–${nextShort}`;
}

export type TotalsPeriod =
  | { kind: "fy"; fyStartYear: number }
  | { kind: "cy"; year: number }
  | { kind: "lifetime" };

export type LoanTotals = {
  emiPaid: number;
  prepaymentsPaid: number;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  emisCompleted: number;
  includesPriorSeed: boolean;
};

function eventDateKey(event: LiabilityEvent): string {
  if (event.eventType === "emi_payment" && isMonth(event.billingMonth)) return event.billingMonth;
  return event.effectiveDate.slice(0, 7);
}

export function computeLoanTotals(
  loan: Liability,
  events: LiabilityEvent[],
  period: TotalsPeriod,
): LoanTotals {
  const mine = events.filter((e) => e.liabilityId === loan.id);
  const inPeriod = mine.filter((e) => {
    if (period.kind === "lifetime") return true;
    const key = eventDateKey(e);
    if (!isMonth(key)) return false;
    if (period.kind === "cy") {
      return Number(key.slice(0, 4)) === period.year;
    }
    return indianFyStartYear(key) === period.fyStartYear;
  });

  let emiPaidP = 0;
  let prepayP = 0;
  let principalP = 0;
  let interestP = 0;
  let emisCompleted = 0;

  for (const ev of inPeriod) {
    if (ev.eventType === "emi_payment") {
      emiPaidP += toPaise(ev.amount);
      principalP += toPaise(ev.principalAmount);
      interestP += toPaise(ev.interestAmount);
      emisCompleted += 1;
    } else if (ev.eventType === "prepayment" || ev.eventType === "closure") {
      prepayP += toPaise(ev.amount);
      principalP += toPaise(ev.principalAmount || ev.amount);
      interestP += toPaise(ev.interestAmount);
    }
  }

  let includesPriorSeed = false;
  if (period.kind === "lifetime") {
    if (loan.priorEmisPaid > 0 || loan.priorPrincipalPaid > 0 || loan.priorInterestPaid > 0) {
      includesPriorSeed = true;
      emisCompleted += loan.priorEmisPaid;
      principalP += toPaise(loan.priorPrincipalPaid);
      interestP += toPaise(loan.priorInterestPaid);
      emiPaidP += toPaise(loan.priorPrincipalPaid) + toPaise(loan.priorInterestPaid);
    } else if (loan.paid > 0 && inPeriod.length === 0) {
      includesPriorSeed = true;
      emiPaidP += toPaise(loan.paid);
    }
  }

  return {
    emiPaid: fromPaise(emiPaidP),
    prepaymentsPaid: fromPaise(prepayP),
    totalPaid: fromPaise(emiPaidP + prepayP),
    principalPaid: fromPaise(principalP),
    interestPaid: fromPaise(interestP),
    emisCompleted,
    includesPriorSeed,
  };
}

/** Estimate prior EMIs, principal, and interest paid from original statement figures. */
export function estimatePriorHistory(input: {
  originalPrincipal: number;
  currentBalance: number;
  emi: number;
  interestRate: number;
  startMonth: string;
  asOfMonth: string;
}): { emisPaid: number; principalPaid: number; interestPaid: number } | null {
  const { originalPrincipal, currentBalance, emi, interestRate, startMonth, asOfMonth } = input;
  if (originalPrincipal <= 0 || currentBalance < 0 || emi <= 0 || interestRate < 0) return null;
  if (currentBalance > originalPrincipal) return null;

  const principalPaid = fromPaise(toPaise(originalPrincipal) - toPaise(currentBalance));
  const targetMonths =
    isMonth(startMonth) && isMonth(asOfMonth) && monthIndex(asOfMonth) >= monthIndex(startMonth)
      ? monthIndex(asOfMonth) - monthIndex(startMonth) + 1
      : 0;

  let remP = toPaise(originalPrincipal);
  const targetRemP = toPaise(currentBalance);
  const emiP = toPaise(emi);
  let months = 0;
  let intP = 0;
  const maxSteps = targetMonths > 0 ? Math.min(MAX_LOAN_MONTHS, targetMonths) : MAX_LOAN_MONTHS;

  for (let i = 0; i < maxSteps && remP > targetRemP; i += 1) {
    const mInt = interestRate > 0 ? Math.round((remP * (interestRate / 100)) / 12) : 0;
    if (emiP <= mInt) break;
    let mPrin = emiP - mInt;
    if (remP - mPrin < targetRemP) {
      mPrin = remP - targetRemP;
    }
    remP -= mPrin;
    intP += mInt;
    months += 1;
  }

  return {
    emisPaid: targetMonths > 0 ? targetMonths : months,
    principalPaid,
    interestPaid: fromPaise(intP),
  };
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatOrdinal(day: number): string {
  const n = Math.round(day);
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** Clamps a 1..31 day to the last valid calendar day of a YYYY-MM month (e.g. Feb 28/29, Apr 30). */
export function clampedDayInMonth(month: string, day: number): string {
  if (!isMonth(month)) return todayIso();
  const [y, m] = month.split("-").map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const clamped = Math.min(Math.max(1, Math.round(day)), maxDay);
  return `${month}-${String(clamped).padStart(2, "0")}`;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats YYYY-MM-DD as "Dec 5". */
export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return isoDate;
  const [, m, d] = parts;
  if (m < 1 || m > 12 || d < 1 || d > 31) return isoDate;
  return `${SHORT_MONTHS[m - 1]} ${d}`;
}

/** Returns the upcoming YYYY-MM-DD auto-pay debit date for an open auto-pay loan, or null. */
export function nextAutoPayDate(loan: Liability, events: LiabilityEvent[] = [], today = todayIso()): string | null {
  if (!loan.autoPay || loan.closed || loan.balance <= 0 || loan.emi <= 0 || !loan.emiDay) return null;
  const nowMonth = today.slice(0, 7);
  if (!isMonth(nowMonth)) return null;
  const loggedThisMonth = events.some(
    (e) => e.liabilityId === loan.id && e.eventType === "emi_payment" && e.billingMonth === nowMonth,
  );
  const thisMonthDebit = clampedDayInMonth(nowMonth, loan.emiDay);
  if (!loggedThisMonth && thisMonthDebit > today) {
    return thisMonthDebit;
  }
  return clampedDayInMonth(shiftMonth(nowMonth, 1), loan.emiDay);
}

/** Returns this month's clamped debit date (YYYY-MM-DD) if auto-pay is scheduled later this month. */
export function scheduledAutoPayThisMonth(
  loan: Liability,
  events: LiabilityEvent[] = [],
  today = todayIso(),
): string | null {
  if (!loan.autoPay || loan.closed || loan.balance <= 0 || loan.emi <= 0 || !loan.emiDay) return null;
  const nowMonth = today.slice(0, 7);
  if (!isMonth(nowMonth)) return null;
  const loggedThisMonth = events.some(
    (e) => e.liabilityId === loan.id && e.eventType === "emi_payment" && e.billingMonth === nowMonth,
  );
  if (loggedThisMonth) return null;
  const thisMonthDebit = clampedDayInMonth(nowMonth, loan.emiDay);
  return thisMonthDebit > today ? thisMonthDebit : null;
}

export function defaultDateForMonth(month: string, emiDay: number | null): string {
  if (!isMonth(month)) return todayIso();
  return clampedDayInMonth(month, emiDay && emiDay >= 1 ? emiDay : 5);
}
