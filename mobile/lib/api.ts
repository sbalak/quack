import { apiBaseUrl } from "./config";
import type {
  BookAccess,
  BookRole,
  Books,
  Cadence,
  CardEventType,
  CardPayMode,
  Commitment,
  CommitmentInput,
  CreditCard,
  CreditCardEvent,
  CreditCardEventInput,
  CreditCardInput,
  Direction,
  EntityId,
  Liability,
  LiabilityEvent,
  LiabilityEventInput,
  LiabilityEventType,
  LiabilityInput,
  LineCategory,
  LineCategoryInput,
  LineGroup,
  LineInput,
  LoanRecalcMode,
  LoanType,
  Me,
  MonthActual,
  MonthOverride,
  MonthPaid,
  Position,
  PositionInput,
  PositionKind,
  SavingsAccount,
  SavingsAutoRenew,
  SavingsCompounding,
  SavingsInput,
  SavingsKind,
  SavingsPayout,
  SavingsStatus,
  RateType,
  RetirementAccount,
  RetirementInput,
  Scenario,
  ScenarioInput,
  ScenarioPlacement,
  SharedBookInfo,
  SharingMember,
  SharingState,
  Spend,
  SpendInput,
  Subscription,
  SubscriptionCadence,
  SubscriptionInput,
  SubscriptionPayment,
  SubscriptionPaymentInput,
  TemplateLine,
  Timestamps,
  WealthEvent,
  WealthEventInput,
  WealthPoint,
  WealthTimeline,
} from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type AuthResult = {
  token: string;
  user: {
    id: EntityId;
    email: string;
    book?: BookAccess;
  };
};

let apiToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiToken(token: string | null) {
  apiToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export type WriteResult<T> = { kind: "book"; book: Books } | { kind: "row"; row: T } | { kind: "empty" };

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(row: JsonRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function money(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function flag(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value === "1" || value.toLowerCase() === "true";
  return fallback;
}

function text(value: unknown, fallback = "") {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function stamps(row: JsonRecord): Timestamps {
  return {
    createdAt: text(pick(row, "createdAt", "created_at")),
    updatedAt: text(pick(row, "updatedAt", "updated_at")),
  };
}

function rows(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

function isBookShape(value: unknown): value is JsonRecord {
  if (!isRecord(value)) return false;
  const keys = ["lines", "commitments", "spends", "scenarios", "creditCards", "credit_cards", "positions"];
  return keys.filter((key) => Array.isArray(value[key])).length >= 2;
}

function unwrapEntity(body: unknown, keys: string[]): JsonRecord | null {
  if (!isRecord(body)) return null;
  if (body.id !== undefined && body.id !== null) return body;
  for (const key of keys) {
    const nested = body[key];
    if (isRecord(nested) && nested.id !== undefined && nested.id !== null) return nested;
  }
  return null;
}

function optionalNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalInt(value: unknown): number | null {
  const num = optionalNumber(value);
  return num === null ? null : Math.round(num);
}

const POSITION_KINDS = ["mutual_fund", "stock", "gold", "property"] as const;
const POSITION_STATUSES = ["active", "withdrawn"] as const;
const SAVINGS_KINDS = ["fd", "rd", "recurring"] as const;
const SAVINGS_COMPOUNDING = ["simple", "monthly", "quarterly", "half_yearly", "yearly"] as const;
const SAVINGS_PAYOUT = ["cumulative", "monthly", "quarterly", "half_yearly", "on_maturity"] as const;
const SAVINGS_AUTO_RENEW = ["none", "principal", "principal_interest"] as const;
const SAVINGS_STATUSES = ["active", "matured", "withdrawn", "renewed"] as const;
const WEALTH_EVENT_TYPES = [
  "open",
  "value_update",
  "contribution",
  "withdrawal",
  "installment",
  "interest",
  "topup",
  "partial_withdrawal",
  "premature_withdrawal",
  "maturity_keep",
  "maturity_withdraw",
  "renew",
] as const;
const WEALTH_ENTITY_TYPES = ["position", "retirement", "savings"] as const;
const CADENCES = ["monthly", "quarterly", "half_yearly", "yearly", "once"] as const;
const SUBSCRIPTION_CADENCES = ["monthly", "quarterly", "half_yearly", "yearly", "custom"] as const;
const DIRECTIONS = ["in", "out"] as const;
const BUILTIN_LINE_GROUPS = ["income", "miscellaneous"] as const;
const PAY_MODES = ["minimum", "statement", "full"] as const;
const CARD_EVENT_TYPES = ["payment"] as const;
const LOAN_TYPES = ["home", "car", "personal", "education", "gold", "other"] as const;
const RATE_TYPES = ["floating", "fixed"] as const;
const LIABILITY_EVENT_TYPES = ["emi_payment", "prepayment", "rate_change", "emi_change", "closure"] as const;
const LOAN_RECALC_MODES = ["", "keep_emi", "keep_tenure"] as const;
const BOOK_ROLES = ["owner", "member"] as const;

function parseBookAccessOptional(
  value: unknown,
  fallbackOwnerId: string,
  fallbackOwnerEmail: string,
): BookAccess | undefined {
  if (!isRecord(value)) return undefined;
  const ownerId = text(pick(value, "ownerId", "owner_id"), fallbackOwnerId).trim();
  const ownerEmail = text(pick(value, "ownerEmail", "owner_email"), fallbackOwnerEmail).trim().toLowerCase();
  const inferredRole: BookRole =
    ownerId && fallbackOwnerId && ownerId !== fallbackOwnerId ? "member" : "owner";
  const role = oneOf<BookRole>(pick(value, "role"), BOOK_ROLES, inferredRole);
  if (!ownerId && !ownerEmail) return undefined;
  return {
    ownerId: ownerId || fallbackOwnerId,
    ownerEmail: ownerEmail || fallbackOwnerEmail,
    role,
  };
}

function normalizeBookAccess(
  value: unknown,
  fallbackOwnerId: string,
  fallbackOwnerEmail: string,
): BookAccess {
  return (
    parseBookAccessOptional(value, fallbackOwnerId, fallbackOwnerEmail) ?? {
      ownerId: fallbackOwnerId,
      ownerEmail: fallbackOwnerEmail,
      role: "owner",
    }
  );
}

function normalizeSharingMember(row: JsonRecord): SharingMember {
  return {
    userId: text(pick(row, "userId", "user_id", "id")).trim(),
    email: text(pick(row, "email")).trim().toLowerCase(),
    addedAt: text(pick(row, "addedAt", "added_at")),
  };
}

function normalizeSharedBook(value: unknown): SharedBookInfo | null {
  if (!isRecord(value)) return null;
  const ownerId = text(pick(value, "ownerId", "owner_id")).trim();
  const ownerEmail = text(pick(value, "ownerEmail", "owner_email")).trim().toLowerCase();
  if (!ownerId && !ownerEmail) return null;
  return { ownerId, ownerEmail };
}

function normalizePosition(row: JsonRecord): Position {
  return {
    id: text(pick(row, "id")),
    kind: oneOf<PositionKind>(pick(row, "kind"), POSITION_KINDS, "mutual_fund"),
    name: text(pick(row, "name")),
    invested: money(pick(row, "invested")),
    current: money(pick(row, "current")),
    sip: money(pick(row, "sip")),
    status: oneOf(pick(row, "status"), POSITION_STATUSES, "active"),
    ...stamps(row),
  };
}

function normalizeSavings(row: JsonRecord): SavingsAccount {
  return {
    id: text(pick(row, "id")),
    kind: oneOf<SavingsKind>(pick(row, "kind"), SAVINGS_KINDS, "fd"),
    name: text(pick(row, "name")),
    institution: text(pick(row, "institution")),
    branch: text(pick(row, "branch")),
    ifsc: text(pick(row, "ifsc")),
    accountRef: text(pick(row, "accountRef", "account_ref")),
    holderName: text(pick(row, "holderName", "holder_name")),
    nominee: text(pick(row, "nominee")),
    principal: money(pick(row, "principal")),
    installment: money(pick(row, "installment")),
    installmentDay: optionalInt(pick(row, "installmentDay", "installment_day")),
    deposited: money(pick(row, "deposited")),
    current: money(pick(row, "current")),
    rate: optionalNumber(pick(row, "rate")),
    compounding: oneOf(pick(row, "compounding"), SAVINGS_COMPOUNDING, "quarterly"),
    payout: oneOf(pick(row, "payout"), SAVINGS_PAYOUT, "cumulative"),
    startDate: text(pick(row, "startDate", "start_date")),
    tenureMonths: optionalInt(pick(row, "tenureMonths", "tenure_months")),
    maturityDate: text(pick(row, "maturityDate", "maturity_date")),
    maturityAmount: optionalNumber(pick(row, "maturityAmount", "maturity_amount")),
    taxSaver: flag(pick(row, "taxSaver", "tax_saver")),
    seniorCitizen: flag(pick(row, "seniorCitizen", "senior_citizen")),
    autoRenew: oneOf(pick(row, "autoRenew", "auto_renew"), SAVINGS_AUTO_RENEW, "none"),
    status: oneOf(pick(row, "status"), SAVINGS_STATUSES, "active"),
    renewedFromId: text(pick(row, "renewedFromId", "renewed_from_id")),
    closedOn: text(pick(row, "closedOn", "closed_on")),
    note: text(pick(row, "note")),
    ...stamps(row),
  };
}

function normalizeWealthEvent(row: JsonRecord): WealthEvent {
  return {
    id: text(pick(row, "id")),
    entityType: oneOf(pick(row, "entityType", "entity_type"), WEALTH_ENTITY_TYPES, "savings"),
    entityId: text(pick(row, "entityId", "entity_id")),
    eventType: oneOf(pick(row, "eventType", "event_type"), WEALTH_EVENT_TYPES, "open"),
    effectiveDate: text(pick(row, "effectiveDate", "effective_date")),
    amount: money(pick(row, "amount")),
    balanceAfter: money(pick(row, "balanceAfter", "balance_after")),
    rateAfter: optionalNumber(pick(row, "rateAfter", "rate_after")),
    maturityDateAfter: text(pick(row, "maturityDateAfter", "maturity_date_after")),
    openedSavingsId: text(pick(row, "openedSavingsId", "opened_savings_id")),
    note: text(pick(row, "note")),
    ...stamps(row),
  };
}

function normalizeWealthPoint(row: JsonRecord): WealthPoint {
  return {
    period: text(pick(row, "period")),
    total: money(pick(row, "total")),
    lines: rows(pick(row, "lines")).map((line) => ({
      entityType: text(pick(line, "entityType", "entity_type")),
      entityId: text(pick(line, "entityId", "entity_id")),
      name: text(pick(line, "name")),
      kind: text(pick(line, "kind")),
      amount: money(pick(line, "amount")),
    })),
  };
}

function normalizeTimeline(value: unknown): WealthTimeline {
  const row = isRecord(value) ? value : {};
  return {
    months: rows(pick(row, "months"))
      .map(normalizeWealthPoint)
      .filter((item) => item.period),
    years: rows(pick(row, "years"))
      .map(normalizeWealthPoint)
      .filter((item) => item.period),
  };
}

function normalizeRetirement(row: JsonRecord): RetirementAccount {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    balance: money(pick(row, "balance")),
    ...stamps(row),
  };
}

function normalizeLiability(row: JsonRecord): Liability {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    paid: money(pick(row, "paid")),
    balance: money(pick(row, "balance")),
    emi: money(pick(row, "emi")),
    closed: flag(pick(row, "closed")),
    loanType: oneOf<LoanType>(pick(row, "loanType", "loan_type"), LOAN_TYPES, "other"),
    rateType: oneOf<RateType>(pick(row, "rateType", "rate_type"), RATE_TYPES, "floating"),
    lender: text(pick(row, "lender")),
    originalPrincipal: optionalNumber(pick(row, "originalPrincipal", "original_principal")),
    interestRate: optionalNumber(pick(row, "interestRate", "interest_rate")),
    startMonth: text(pick(row, "startMonth", "start_month")),
    emiDay: optionalInt(pick(row, "emiDay", "emi_day")),
    autoPay: flag(pick(row, "autoPay", "auto_pay"), false),
    originalTenureMonths: optionalInt(pick(row, "originalTenureMonths", "original_tenure_months")),
    balanceAsOfMonth: text(pick(row, "balanceAsOfMonth", "balance_as_of_month")),
    closedMonth: text(pick(row, "closedMonth", "closed_month")),
    priorEmisPaid: Math.max(0, Math.round(money(pick(row, "priorEmisPaid", "prior_emis_paid")))),
    priorPrincipalPaid: money(pick(row, "priorPrincipalPaid", "prior_principal_paid")),
    priorInterestPaid: money(pick(row, "priorInterestPaid", "prior_interest_paid")),
    ...stamps(row),
  };
}

function normalizeLiabilityEvent(row: JsonRecord): LiabilityEvent {
  return {
    id: text(pick(row, "id")),
    liabilityId: text(pick(row, "liabilityId", "liability_id")),
    eventType: oneOf<LiabilityEventType>(
      pick(row, "eventType", "event_type"),
      LIABILITY_EVENT_TYPES,
      "emi_payment",
    ),
    effectiveDate: text(pick(row, "effectiveDate", "effective_date")),
    billingMonth: text(pick(row, "billingMonth", "billing_month")),
    amount: money(pick(row, "amount")),
    principalAmount: money(pick(row, "principalAmount", "principal_amount")),
    interestAmount: money(pick(row, "interestAmount", "interest_amount")),
    rateAfter: optionalNumber(pick(row, "rateAfter", "rate_after")),
    emiAfter: optionalNumber(pick(row, "emiAfter", "emi_after")),
    recalcMode: oneOf<LoanRecalcMode>(pick(row, "recalcMode", "recalc_mode"), LOAN_RECALC_MODES, ""),
    balanceAfter: optionalNumber(pick(row, "balanceAfter", "balance_after")),
    note: text(pick(row, "note")),
    ...stamps(row),
  };
}

function normalizeCommitment(row: JsonRecord): Commitment {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    direction: oneOf<Direction>(pick(row, "direction"), DIRECTIONS, "out"),
    amount: money(pick(row, "amount")),
    cadence: oneOf<Cadence>(pick(row, "cadence"), CADENCES, "yearly"),
    nextDue: text(pick(row, "nextDue", "next_due")),
    setAside: money(pick(row, "setAside", "set_aside")),
    active: flag(pick(row, "active"), true),
    ...stamps(row),
  };
}

function normalizeGroupKey(value: unknown, fallback = "miscellaneous"): LineGroup {
  const raw = text(value, fallback).trim().toLowerCase();
  if (/^[a-z][a-z0-9_]{0,31}$/.test(raw)) return raw;
  return oneOf<LineGroup>(raw, BUILTIN_LINE_GROUPS, fallback);
}

function normalizeCategory(row: JsonRecord): LineCategory {
  const kindRaw = text(pick(row, "kind"), "expense").toLowerCase();
  return {
    id: text(pick(row, "id")),
    key: normalizeGroupKey(pick(row, "key"), "miscellaneous"),
    label: text(pick(row, "label", "name")),
    kind: kindRaw === "income" ? "income" : "expense",
    sort: Math.round(money(pick(row, "sort"))),
    builtin: flag(pick(row, "builtin"), false),
    ...stamps(row),
  };
}

function normalizeLine(row: JsonRecord): TemplateLine {
  return {
    id: text(pick(row, "id")),
    group: normalizeGroupKey(pick(row, "group", "grp")),
    name: text(pick(row, "name")),
    amount: money(pick(row, "amount")),
    sort: money(pick(row, "sort")),
    startMonth: text(pick(row, "startMonth", "start_month")),
    ...stamps(row),
  };
}

function normalizeOverride(row: JsonRecord, fallback?: { month: string; lineId: string }): MonthOverride {
  return {
    month: text(pick(row, "month"), fallback?.month),
    lineId: text(pick(row, "lineId", "line_id"), fallback?.lineId),
    amount: money(pick(row, "amount")),
    createdAt: text(pick(row, "createdAt", "created_at")),
    updatedAt: text(pick(row, "updatedAt", "updated_at")),
  };
}

function normalizePaid(row: JsonRecord, fallback?: { month: string; lineId: string }): MonthPaid {
  return normalizeOverride(row, fallback);
}

function normalizeActual(row: JsonRecord, fallback?: { month: string; lineId: string }): MonthActual {
  return normalizePaid(row, fallback);
}

function normalizeCard(row: JsonRecord): CreditCard {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    limit: money(pick(row, "limit", "cardLimit", "card_limit")),
    used: money(pick(row, "used")),
    dueDay: money(pick(row, "dueDay", "due_day")) || 1,
    statementDay: money(pick(row, "statementDay", "statement_day")) || 1,
    minPay: money(pick(row, "minPay", "min_pay")),
    payMode: oneOf<CardPayMode>(pick(row, "payMode", "pay_mode"), PAY_MODES, "full"),
    active: flag(pick(row, "active"), true),
    interestRate: optionalNumber(pick(row, "interestRate", "interest_rate")),
    lender: text(pick(row, "lender")),
    autoPay: flag(pick(row, "autoPay", "auto_pay"), false),
    ...stamps(row),
  };
}

function normalizeCardEvent(row: JsonRecord): CreditCardEvent {
  const usedAfterRaw = pick(row, "usedAfter", "used_after");
  return {
    id: text(pick(row, "id")),
    creditCardId: text(pick(row, "creditCardId", "credit_card_id")),
    eventType: oneOf<CardEventType>(pick(row, "eventType", "event_type"), CARD_EVENT_TYPES, "payment"),
    effectiveDate: text(pick(row, "effectiveDate", "effective_date")),
    billingMonth: text(pick(row, "billingMonth", "billing_month")),
    amount: money(pick(row, "amount")),
    payMode: oneOf<CardPayMode | "">(pick(row, "payMode", "pay_mode"), [...PAY_MODES, ""] as const, ""),
    usedAfter: usedAfterRaw === undefined || usedAfterRaw === null || text(usedAfterRaw) === "" ? null : money(usedAfterRaw),
    note: text(pick(row, "note")),
    ...stamps(row),
  };
}

function normalizeSubscription(row: JsonRecord): Subscription {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    amount: money(pick(row, "amount")),
    cadence: oneOf<SubscriptionCadence>(pick(row, "cadence"), SUBSCRIPTION_CADENCES, "monthly"),
    customDays: optionalInt(pick(row, "customDays", "custom_days")),
    nextDue: text(pick(row, "nextDue", "next_due")),
    active: flag(pick(row, "active"), true),
    autoPay: flag(pick(row, "autoPay", "auto_pay"), false),
    appTag: text(pick(row, "appTag", "app_tag")),
    paidVia: text(pick(row, "paidVia", "paid_via")).trim(),
    ...stamps(row),
  };
}

function normalizeSubscriptionPayment(row: JsonRecord): SubscriptionPayment {
  return {
    id: text(pick(row, "id")),
    subscriptionId: text(pick(row, "subscriptionId", "subscription_id")),
    paidOn: text(pick(row, "paidOn", "paid_on")),
    amount: money(pick(row, "amount")),
    periodStart: text(pick(row, "periodStart", "period_start")),
    note: text(pick(row, "note")),
    ...stamps(row),
  };
}

function normalizeScenario(row: JsonRecord): Scenario {
  return {
    id: text(pick(row, "id")),
    name: text(pick(row, "name")),
    pinned: flag(pick(row, "pinned")),
    ...stamps(row),
  };
}

function normalizePlacement(row: JsonRecord, scenarioId?: string): ScenarioPlacement | null {
  const commitmentId = text(pick(row, "commitmentId", "commitment_id"));
  const month = text(pick(row, "month"));
  const resolvedScenario = text(pick(row, "scenarioId", "scenario_id"), scenarioId);
  if (!commitmentId || !month || !resolvedScenario) return null;
  const createdAt = text(pick(row, "createdAt", "created_at"));
  return createdAt
    ? { scenarioId: resolvedScenario, commitmentId, month, createdAt }
    : { scenarioId: resolvedScenario, commitmentId, month };
}

function normalizeSpend(row: JsonRecord): Spend {
  const line = pick(row, "lineId", "line_id");
  return {
    id: text(pick(row, "id")),
    spentOn: text(pick(row, "spentOn", "spent_on")),
    lineId: line === undefined || text(line) === "" ? null : text(line),
    amount: money(pick(row, "amount")),
    note: text(pick(row, "note")),
    appTag: text(pick(row, "appTag", "app_tag")),
    paidVia: text(pick(row, "paidVia", "paid_via")).trim(),
    ...stamps(row),
  };
}

function collectPlacements(payload: JsonRecord): ScenarioPlacement[] {
  const top = rows(pick(payload, "placements", "scenarioPlacements", "scenario_placements"))
    .map((row) => normalizePlacement(row))
    .filter((row): row is ScenarioPlacement => row !== null);
  if (top.length > 0) return top;
  const nested: ScenarioPlacement[] = [];
  for (const scenario of rows(pick(payload, "scenarios"))) {
    const scenarioId = text(pick(scenario, "id"));
    for (const place of rows(pick(scenario, "placements"))) {
      const row = normalizePlacement(place, scenarioId);
      if (row) nested.push(row);
    }
  }
  return nested;
}

export function normalizeBook(payload: unknown): Books {
  const row = isRecord(payload) ? payload : {};
  let scenarios = rows(pick(row, "scenarios")).map(normalizeScenario).filter((item) => item.id);
  const pinnedRaw = pick(row, "pinnedScenarioId", "pinned_scenario_id");
  const pinnedId = pinnedRaw === undefined ? null : text(pinnedRaw);
  if (pinnedId) {
    scenarios = scenarios.map((scenario) => ({ ...scenario, pinned: scenario.id === pinnedId }));
  }
  return {
    positions: rows(pick(row, "positions")).map(normalizePosition).filter((item) => item.id),
    savings: rows(pick(row, "savings")).map(normalizeSavings).filter((item) => item.id),
    wealthEvents: rows(pick(row, "wealthEvents", "wealth_events"))
      .map(normalizeWealthEvent)
      .filter((item) => item.id && item.entityId),
    wealthTimeline: normalizeTimeline(pick(row, "wealthTimeline", "wealth_timeline")),
    retirement: rows(pick(row, "retirement")).map(normalizeRetirement).filter((item) => item.id),
    liabilities: rows(pick(row, "liabilities")).map(normalizeLiability).filter((item) => item.id),
    liabilityEvents: rows(pick(row, "liabilityEvents", "liability_events"))
      .map(normalizeLiabilityEvent)
      .filter((item) => item.id && item.liabilityId),
    commitments: rows(pick(row, "commitments")).map(normalizeCommitment).filter((item) => item.id),
    categories: rows(pick(row, "categories")).map(normalizeCategory).filter((item) => item.id && item.key),
    lines: rows(pick(row, "lines")).map(normalizeLine).filter((item) => item.id),
    overrides: rows(pick(row, "overrides")).map((item) => normalizeOverride(item)).filter((item) => item.lineId && item.month),
    paid: (() => {
      const paidRows = rows(pick(row, "paid")).map((item) => normalizePaid(item)).filter((item) => item.lineId && item.month);
      if (paidRows.length > 0) return paidRows;
      return rows(pick(row, "actuals")).map((item) => normalizePaid(item)).filter((item) => item.lineId && item.month);
    })(),
    actuals: (() => {
      const paidRows = rows(pick(row, "paid")).map((item) => normalizePaid(item)).filter((item) => item.lineId && item.month);
      if (paidRows.length > 0) return paidRows;
      return rows(pick(row, "actuals")).map((item) => normalizePaid(item)).filter((item) => item.lineId && item.month);
    })(),
    creditCards: rows(pick(row, "creditCards", "credit_cards")).map(normalizeCard).filter((item) => item.id),
    creditCardEvents: rows(pick(row, "creditCardEvents", "credit_card_events"))
      .map(normalizeCardEvent)
      .filter((item) => item.id && item.creditCardId),
    subscriptions: rows(pick(row, "subscriptions")).map(normalizeSubscription).filter((item) => item.id),
    subscriptionPayments: rows(pick(row, "subscriptionPayments", "subscription_payments"))
      .map(normalizeSubscriptionPayment)
      .filter((item) => item.id && item.subscriptionId),
    scenarios,
    scenarioPlacements: collectPlacements(row),
    spends: rows(pick(row, "spends")).map(normalizeSpend).filter((item) => item.id),
  };
}

export function toWireBook(books: Books) {
  const pinnedScenarioId = books.scenarios.find((scenario) => scenario.pinned)?.id ?? null;
  return {
    positions: books.positions,
    retirement: books.retirement,
    liabilities: books.liabilities,
    liabilityEvents: books.liabilityEvents,
    commitments: books.commitments,
    lines: books.lines,
    overrides: books.overrides,
    paid: books.paid?.length ? books.paid : books.actuals,
    creditCards: books.creditCards,
    creditCardEvents: books.creditCardEvents,
    subscriptions: books.subscriptions,
    subscriptionPayments: books.subscriptionPayments,
    scenarios: books.scenarios,
    placements: books.scenarioPlacements,
    spends: books.spends,
    pinnedScenarioId,
  };
}

type RequestOptions = {
  body?: unknown;
  auth?: boolean;
  notifyUnauthorized?: boolean;
};

async function sendRequest(method: string, path: string, options: RequestOptions = {}): Promise<unknown> {
  const { body, auth = true, notifyUnauthorized = true } = options;
  const sentToken = auth ? apiToken : null;
  if (auth && !sentToken) {
    throw new ApiError("Sign in required.", 401);
  }
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (sentToken) {
    headers.Authorization = `Bearer ${sentToken}`;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller?.signal,
    });
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") {
      throw new Error("The request timed out. Try again.");
    }
    throw new Error(`Could not reach ${apiBaseUrl()}.`);
  } finally {
    if (timer) clearTimeout(timer);
  }
  // RN/web fetch can hang on response.text() for empty bodies (esp. 204/205).
  const contentLength = response.headers.get("content-length");
  if (response.status === 204 || response.status === 205 || contentLength === "0") {
    if (!response.ok) {
      throw new ApiError(`Request failed (${response.status}).`, response.status);
    }
    return null;
  }
  const textBody = await response.text();
  if (!response.ok) {
    let message = textBody || response.statusText;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(textBody) as { error?: string; message?: string; code?: string };
      message = parsed.error || parsed.message || message;
      if (typeof parsed.code === "string" && parsed.code.length > 0) {
        code = parsed.code;
      }
    } catch {
      // The API returned a plain-text error.
    }
    if (response.status === 401 && auth && notifyUnauthorized && apiToken === sentToken) {
      unauthorizedHandler?.();
    }
    throw new ApiError(message || `Request failed (${response.status}).`, response.status, code);
  }
  if (!textBody) return null;
  try {
    return JSON.parse(textBody) as unknown;
  } catch {
    return textBody;
  }
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  return sendRequest(method, path, { body, auth: true, notifyUnauthorized: true });
}

function parseAuthResult(body: unknown, fallbackEmail: string): AuthResult {
  if (!isRecord(body)) throw new Error("The API returned an unreadable sign-in response.");
  const token = text(pick(body, "token")).trim();
  if (!token) throw new Error("The API did not return a session token.");
  const userRow = isRecord(body.user) ? body.user : null;
  const id = userRow ? text(pick(userRow, "id")) : "";
  const email = ((userRow ? text(pick(userRow, "email")) : "") || fallbackEmail).trim().toLowerCase();
  const rawBook =
    (userRow && pick(userRow, "book") !== undefined ? pick(userRow, "book") : undefined) ??
    pick(body, "book");
  const book = parseBookAccessOptional(rawBook, id, email);
  return { token, user: book ? { id, email, book } : { id, email } };
}

export async function register(email: string, password: string): Promise<AuthResult> {
  const body = await sendRequest("POST", "/v1/auth/register", {
    body: { email, password },
    auth: false,
    notifyUnauthorized: false,
  });
  return parseAuthResult(body, email);
}

export async function login(email: string, password: string): Promise<AuthResult> {
  const body = await sendRequest("POST", "/v1/auth/login", {
    body: { email, password },
    auth: false,
    notifyUnauthorized: false,
  });
  return parseAuthResult(body, email);
}

export async function logout(token?: string | null): Promise<void> {
  const activeToken = token ?? apiToken;
  if (!activeToken) return;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
  try {
    await fetch(`${apiBaseUrl()}/v1/auth/logout`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${activeToken}`,
      },
      cache: "no-store",
      signal: controller?.signal,
    });
  } catch {
    // Logout is best-effort; always clear the local session even if offline.
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function interpret<T>(body: unknown, parse: (row: JsonRecord) => T, wrapKeys: string[]): WriteResult<T> {
  if (body == null || body === "") return { kind: "empty" };
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  const row = unwrapEntity(body, wrapKeys);
  if (!row) return { kind: "empty" };
  return { kind: "row", row: parse(row) };
}

function idPath(collection: string, id: string) {
  return `/v1/${collection}/${encodeURIComponent(id)}`;
}

export async function getMe(): Promise<Me> {
  const body = await request("GET", "/v1/me");
  const row = unwrapEntity(body, ["user", "me"]) ?? (isRecord(body) ? body : null);
  if (!row) throw new Error("Could not load the signed-in account.");
  const id = text(pick(row, "id")).trim();
  const email = text(pick(row, "email")).trim().toLowerCase();
  const rawBook =
    (isRecord(body) && pick(body, "book") !== undefined ? pick(body, "book") : undefined) ??
    pick(row, "book");
  return {
    id,
    email,
    book: normalizeBookAccess(rawBook, id, email),
  };
}

export async function getSharing(): Promise<SharingState> {
  const body = await request("GET", "/v1/sharing");
  const row = isRecord(body) ? body : {};
  return {
    members: rows(pick(row, "members"))
      .map(normalizeSharingMember)
      .filter((member) => Boolean(member.userId && member.email)),
    sharedBook: normalizeSharedBook(pick(row, "sharedBook", "shared_book")),
  };
}

export async function addSharingMember(email: string): Promise<SharingMember> {
  const clean = email.trim().toLowerCase();
  const body = await request("POST", "/v1/sharing/members", { email: clean });
  const row =
    isRecord(body) && isRecord(body.member)
      ? body.member
      : isRecord(body)
        ? body
        : null;
  if (!row) throw new Error("The API did not return the added member.");
  const member = normalizeSharingMember(row);
  if (!member.userId) throw new Error("The API did not return the added member.");
  return { ...member, email: member.email || clean };
}

export async function removeSharingMember(userId: string): Promise<void> {
  await request("DELETE", `/v1/sharing/members/${encodeURIComponent(userId)}`);
}

export async function leaveSharedBook(): Promise<void> {
  await request("DELETE", "/v1/sharing/membership");
}

export async function deleteMe() {
  await request("DELETE", "/v1/me");
}

export async function exportText() {
  const body = await request("GET", "/v1/export");
  if (typeof body === "string") {
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }
  return JSON.stringify(body, null, 2);
}

export async function getBooks() {
  const body = await request("GET", "/v1/books");
  if (!isRecord(body)) throw new Error("The API returned an unreadable book.");
  return normalizeBook(body);
}

export async function importBooks(books: Books): Promise<WriteResult<never>> {
  const body = await request("POST", "/v1/import", toWireBook(books));
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  return { kind: "empty" };
}

export function createPosition(input: PositionInput) {
  return request("POST", "/v1/positions", input).then((body) => interpret(body, normalizePosition, ["position"]));
}
export function updatePosition(id: string, input: PositionInput) {
  return request("PUT", idPath("positions", id), input).then((body) => interpret(body, normalizePosition, ["position"]));
}
export function deletePosition(id: string) {
  return request("DELETE", idPath("positions", id)).then((body) => interpret(body, normalizePosition, ["position"]));
}

export function createRetirement(input: RetirementInput) {
  return request("POST", "/v1/retirement", input).then((body) => interpret(body, normalizeRetirement, ["retirement"]));
}
export function updateRetirement(id: string, input: RetirementInput) {
  return request("PUT", idPath("retirement", id), input).then((body) =>
    interpret(body, normalizeRetirement, ["retirement"]),
  );
}
export function deleteRetirement(id: string) {
  return request("DELETE", idPath("retirement", id)).then((body) => interpret(body, normalizeRetirement, ["retirement"]));
}

export function createSavings(input: SavingsInput) {
  return request("POST", "/v1/savings", input).then((body) => interpret(body, normalizeSavings, ["savings", "account"]));
}
export function updateSavings(id: string, input: SavingsInput) {
  return request("PUT", idPath("savings", id), input).then((body) => interpret(body, normalizeSavings, ["savings", "account"]));
}
export function deleteSavings(id: string) {
  return request("DELETE", idPath("savings", id)).then((body) => interpret(body, normalizeSavings, ["savings", "account"]));
}
export function createSavingsEvent(id: string, input: WealthEventInput) {
  return request("POST", `${idPath("savings", id)}/events`, input);
}
export function createPositionEvent(id: string, input: WealthEventInput) {
  return request("POST", `${idPath("positions", id)}/events`, input);
}

export function createLiability(input: LiabilityInput) {
  return request("POST", "/v1/liabilities", input).then((body) => interpret(body, normalizeLiability, ["liability"]));
}
export function updateLiability(id: string, input: LiabilityInput) {
  return request("PUT", idPath("liabilities", id), input).then((body) => interpret(body, normalizeLiability, ["liability"]));
}
export function deleteLiability(id: string) {
  return request("DELETE", idPath("liabilities", id)).then((body) => interpret(body, normalizeLiability, ["liability"]));
}

export async function createLiabilityEvent(
  liabilityId: string,
  input: LiabilityEventInput,
): Promise<{ kind: "book"; book: Books } | { kind: "result"; event: LiabilityEvent; liability: Liability }> {
  const body = await request("POST", `${idPath("liabilities", liabilityId)}/events`, input);
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  if (isRecord(body) && isRecord(body.event) && isRecord(body.liability)) {
    return {
      kind: "result",
      event: normalizeLiabilityEvent(body.event),
      liability: normalizeLiability(body.liability),
    };
  }
  throw new Error("The API did not return the recorded loan event.");
}

export async function deleteLiabilityEvent(
  liabilityId: string,
  eventId: string,
): Promise<{ kind: "book"; book: Books } | { kind: "liability"; liability: Liability } | { kind: "empty" }> {
  const body = await request(
    "DELETE",
    `${idPath("liabilities", liabilityId)}/events/${encodeURIComponent(eventId)}`,
  );
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  const row = unwrapEntity(body, ["liability"]);
  if (row) return { kind: "liability", liability: normalizeLiability(row) };
  return { kind: "empty" };
}

export function createCommitment(input: CommitmentInput) {
  return request("POST", "/v1/commitments", input).then((body) => interpret(body, normalizeCommitment, ["commitment"]));
}
export function updateCommitment(id: string, input: CommitmentInput) {
  return request("PUT", idPath("commitments", id), input).then((body) =>
    interpret(body, normalizeCommitment, ["commitment"]),
  );
}
export function deleteCommitment(id: string) {
  return request("DELETE", idPath("commitments", id)).then((body) => interpret(body, normalizeCommitment, ["commitment"]));
}

export function createLine(input: LineInput) {
  return request("POST", "/v1/lines", input).then((body) => interpret(body, normalizeLine, ["line"]));
}
export function updateLine(id: string, input: LineInput) {
  return request("PUT", idPath("lines", id), input).then((body) => interpret(body, normalizeLine, ["line"]));
}
export function deleteLine(id: string) {
  return request("DELETE", idPath("lines", id)).then((body) => interpret(body, normalizeLine, ["line"]));
}

export function createCategory(input: LineCategoryInput) {
  return request("POST", "/v1/categories", input).then((body) => interpret(body, normalizeCategory, ["category"]));
}
export function updateCategory(id: string, input: LineCategoryInput) {
  return request("PUT", idPath("categories", id), input).then((body) => interpret(body, normalizeCategory, ["category"]));
}
export function deleteCategory(id: string) {
  return request("DELETE", idPath("categories", id)).then((body) => interpret(body, normalizeCategory, ["category"]));
}

export type ResetBookResult = {
  backup: unknown;
  book: Books;
};

export async function resetBook(): Promise<ResetBookResult> {
  const body = await request("POST", "/v1/books/reset");
  if (!isRecord(body)) throw new Error("The API returned an unreadable reset result.");
  const bookRaw = pick(body, "book");
  if (!isBookShape(bookRaw) && !isRecord(bookRaw)) {
    throw new Error("The API returned an unreadable book after reset.");
  }
  return {
    backup: pick(body, "backup") ?? body,
    book: normalizeBook(isBookShape(bookRaw) || isRecord(bookRaw) ? bookRaw : body),
  };
}

export function setOverride(month: string, lineId: string, amount: number) {
  return request("PUT", `${idPath("lines", lineId)}/overrides/${encodeURIComponent(month)}`, { amount }).then((body) =>
    interpret(body, (row) => normalizeOverride(row, { month, lineId }), ["override"]),
  );
}
export function clearOverride(month: string, lineId: string) {
  return request("DELETE", `${idPath("lines", lineId)}/overrides/${encodeURIComponent(month)}`).then((body) =>
    interpret(body, (row) => normalizeOverride(row, { month, lineId }), ["override"]),
  );
}
export function setPaid(month: string, lineId: string, amount: number) {
  return request("PUT", `${idPath("lines", lineId)}/paid/${encodeURIComponent(month)}`, { amount }).then((body) =>
    interpret(body, (row) => normalizePaid(row, { month, lineId }), ["paid", "actual"]),
  );
}
export function setActual(month: string, lineId: string, amount: number) {
  return setPaid(month, lineId, amount);
}
export function clearPaid(month: string, lineId: string) {
  return request("DELETE", `${idPath("lines", lineId)}/paid/${encodeURIComponent(month)}`).then((body) =>
    interpret(body, (row) => normalizePaid(row, { month, lineId }), ["paid", "actual"]),
  );
}
export function clearActual(month: string, lineId: string) {
  return clearPaid(month, lineId);
}
export function useLoggedAsPaid(lineId: string, month: string) {
  return request("POST", `${idPath("lines", lineId)}/paid/${encodeURIComponent(month)}/from-logged`).then((body) =>
    interpret(body, (row) => normalizePaid(row, { month, lineId }), ["paid", "actual"]),
  );
}
export function useLoggedAsActual(lineId: string, month: string) {
  return useLoggedAsPaid(lineId, month);
}

export function createCard(input: CreditCardInput) {
  return request("POST", "/v1/credit-cards", input).then((body) => interpret(body, normalizeCard, ["creditCard", "card"]));
}
export function updateCard(id: string, input: CreditCardInput) {
  return request("PUT", idPath("credit-cards", id), input).then((body) =>
    interpret(body, normalizeCard, ["creditCard", "card"]),
  );
}
export function deleteCard(id: string) {
  return request("DELETE", idPath("credit-cards", id)).then((body) => interpret(body, normalizeCard, ["creditCard", "card"]));
}

export async function createCardEvent(
  cardId: string,
  input: CreditCardEventInput,
): Promise<
  | { kind: "book"; book: Books }
  | { kind: "result"; event: CreditCardEvent; card: CreditCard }
> {
  const body = await request("POST", `${idPath("credit-cards", cardId)}/events`, input);
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  if (isRecord(body) && isRecord(body.event) && isRecord(body.card)) {
    return {
      kind: "result",
      event: normalizeCardEvent(body.event),
      card: normalizeCard(body.card),
    };
  }
  throw new Error("The API did not return the recorded card payment.");
}

export async function deleteCardEvent(
  cardId: string,
  eventId: string,
): Promise<{ kind: "book"; book: Books } | { kind: "card"; card: CreditCard } | { kind: "empty" }> {
  const body = await request("DELETE", `${idPath("credit-cards", cardId)}/events/${encodeURIComponent(eventId)}`);
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  const row = unwrapEntity(body, ["card", "creditCard"]);
  if (row) return { kind: "card", card: normalizeCard(row) };
  return { kind: "empty" };
}

export function createSubscription(input: SubscriptionInput) {
  return request("POST", "/v1/subscriptions", input).then((body) =>
    interpret(body, normalizeSubscription, ["subscription"]),
  );
}
export function updateSubscription(id: string, input: SubscriptionInput) {
  return request("PUT", idPath("subscriptions", id), input).then((body) =>
    interpret(body, normalizeSubscription, ["subscription"]),
  );
}
export function deleteSubscription(id: string) {
  return request("DELETE", idPath("subscriptions", id)).then((body) =>
    interpret(body, normalizeSubscription, ["subscription"]),
  );
}

export async function markSubscriptionPaid(
  id: string,
  input: SubscriptionPaymentInput = {},
): Promise<
  | { kind: "book"; book: Books }
  | { kind: "result"; payment: SubscriptionPayment; subscription: Subscription }
> {
  const body = await request("POST", `${idPath("subscriptions", id)}/payments`, input);
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  if (isRecord(body) && isRecord(body.payment) && isRecord(body.subscription)) {
    return {
      kind: "result",
      payment: normalizeSubscriptionPayment(body.payment),
      subscription: normalizeSubscription(body.subscription),
    };
  }
  throw new Error("The API did not return the subscription payment.");
}

export async function deleteSubscriptionPayment(
  subscriptionId: string,
  paymentId: string,
): Promise<{ kind: "book"; book: Books } | { kind: "subscription"; subscription: Subscription } | { kind: "empty" }> {
  const body = await request(
    "DELETE",
    `${idPath("subscriptions", subscriptionId)}/payments/${encodeURIComponent(paymentId)}`,
  );
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  const row = unwrapEntity(body, ["subscription"]);
  if (row) return { kind: "subscription", subscription: normalizeSubscription(row) };
  return { kind: "empty" };
}

export function createScenario(input: ScenarioInput) {
  return request("POST", "/v1/scenarios", input).then((body) => interpret(body, normalizeScenario, ["scenario"]));
}
export function updateScenario(id: string, input: ScenarioInput) {
  return request("PUT", idPath("scenarios", id), input).then((body) => interpret(body, normalizeScenario, ["scenario"]));
}
export function deleteScenario(id: string) {
  return request("DELETE", idPath("scenarios", id)).then((body) => interpret(body, normalizeScenario, ["scenario"]));
}
export function pinScenario(id: string) {
  return request("POST", `${idPath("scenarios", id)}/pin`).then((body) => interpret(body, normalizeScenario, ["scenario"]));
}

export async function replacePlacements(
  scenarioId: string,
  placements: { commitmentId: string; month: string }[],
): Promise<WriteResult<ScenarioPlacement[]>> {
  const body = await request("PUT", `${idPath("scenarios", scenarioId)}/placements`, { placements });
  if (isBookShape(body)) return { kind: "book", book: normalizeBook(body) };
  const list = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.placements) ? body.placements : null;
  if (list) {
    return {
      kind: "row",
      row: list
        .filter(isRecord)
        .map((row) => normalizePlacement(row, scenarioId))
        .filter((row): row is ScenarioPlacement => row !== null),
    };
  }
  return {
    kind: "row",
    row: placements.map((placement) => ({ scenarioId, commitmentId: placement.commitmentId, month: placement.month })),
  };
}

export function createSpend(input: SpendInput) {
  return request("POST", "/v1/spends", input).then((body) => interpret(body, normalizeSpend, ["spend"]));
}
export function updateSpend(id: string, input: SpendInput) {
  return request("PATCH", idPath("spends", id), input).then((body) => interpret(body, normalizeSpend, ["spend"]));
}
export function deleteSpend(id: string) {
  return request("DELETE", idPath("spends", id)).then((body) => interpret(body, normalizeSpend, ["spend"]));
}
