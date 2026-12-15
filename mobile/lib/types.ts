export type PositionKind = "mutual_fund" | "stock" | "gold" | "property";
export type Cadence = "monthly" | "quarterly" | "half_yearly" | "yearly" | "once";
export type SubscriptionCadence = "monthly" | "quarterly" | "half_yearly" | "yearly" | "custom";
export type Direction = "in" | "out";
/** Category key on a plan line — builtins plus per-user custom keys. */
export type LineGroup = string;
export type CategoryKind = "income" | "expense";
export type ForecastMode = "plan" | "paid";
export type CardPayMode = "minimum" | "statement" | "full";
export type LoanType = "home" | "car" | "personal" | "education" | "gold" | "other";
export type RateType = "floating" | "fixed";
export type LiabilityEventType = "emi_payment" | "prepayment" | "rate_change" | "emi_change" | "closure";
export type LoanRecalcMode = "" | "keep_emi" | "keep_tenure";
export type CardEventType = "payment";
export type PaidVia = "" | "gpay" | "paytm" | "card" | "upi_other" | "cash";
export type SpendAppTag =
  | ""
  | "Zepto"
  | "Instamart"
  | "Swiggy"
  | "Zomato"
  | "Apollo 24x7"
  | "Ajio"
  | "Spotify"
  | "Amazon"
  | "Netflix"
  | "Hotstar"
  | (string & {});

export type Timestamps = {
  createdAt: string;
  updatedAt: string;
};

/** Server-issued uuid. The client never invents ids and never sends user_id. */
export type EntityId = string;

export type Position = {
  id: EntityId;
  kind: PositionKind;
  name: string;
  invested: number;
  current: number;
  sip: number;
} & Timestamps;

export type RetirementAccount = {
  id: EntityId;
  name: string;
  balance: number;
} & Timestamps;

export type Liability = {
  id: EntityId;
  name: string;
  paid: number;
  balance: number;
  emi: number;
  closed: boolean;
  loanType: LoanType;
  rateType: RateType;
  lender: string;
  originalPrincipal: number | null;
  interestRate: number | null;
  startMonth: string;
  emiDay: number | null;
  autoPay: boolean;
  originalTenureMonths: number | null;
  balanceAsOfMonth: string;
  closedMonth: string;
  priorEmisPaid: number;
  priorPrincipalPaid: number;
  priorInterestPaid: number;
} & Timestamps;

export type LiabilityEvent = {
  id: EntityId;
  liabilityId: EntityId;
  eventType: LiabilityEventType;
  /** YYYY-MM-DD */
  effectiveDate: string;
  /** YYYY-MM (for emi_payment) or "" */
  billingMonth: string;
  amount: number;
  principalAmount: number;
  interestAmount: number;
  rateAfter: number | null;
  emiAfter: number | null;
  recalcMode: LoanRecalcMode;
  balanceAfter: number | null;
  note: string;
} & Timestamps;

export type Commitment = {
  id: EntityId;
  name: string;
  direction: Direction;
  amount: number;
  cadence: Cadence;
  nextDue: string;
  setAside: number;
  active: boolean;
} & Timestamps;

export type LineCategory = {
  id: EntityId;
  key: LineGroup;
  label: string;
  kind: CategoryKind;
  sort: number;
  builtin: boolean;
} & Timestamps;

export type TemplateLine = {
  id: EntityId;
  group: LineGroup;
  name: string;
  amount: number;
  sort: number;
  startMonth?: string;
} & Timestamps;

export type MonthOverride = {
  month: string;
  lineId: EntityId;
  amount: number;
  createdAt: string;
  updatedAt: string;
};

export type MonthPaid = {
  month: string;
  lineId: EntityId;
  amount: number;
  createdAt: string;
  updatedAt: string;
};

/** @deprecated Prefer MonthPaid — kept as alias during Actual→Paid rename. */
export type MonthActual = MonthPaid;

export type CreditCard = {
  id: EntityId;
  name: string;
  limit: number;
  used: number;
  dueDay: number;
  statementDay: number;
  minPay: number;
  payMode: CardPayMode;
  active: boolean;
  interestRate: number | null;
  lender: string;
  autoPay: boolean;
} & Timestamps;

export type CreditCardEvent = {
  id: EntityId;
  creditCardId: EntityId;
  eventType: CardEventType;
  /** YYYY-MM-DD */
  effectiveDate: string;
  /** YYYY-MM */
  billingMonth: string;
  amount: number;
  payMode: CardPayMode | "";
  usedAfter: number | null;
  note: string;
} & Timestamps;

export type Subscription = {
  id: EntityId;
  name: string;
  amount: number;
  cadence: SubscriptionCadence;
  customDays: number | null;
  /** YYYY-MM-DD */
  nextDue: string;
  active: boolean;
  autoPay: boolean;
  appTag: string;
  paidVia: PaidVia;
} & Timestamps;

export type SubscriptionPayment = {
  id: EntityId;
  subscriptionId: EntityId;
  /** YYYY-MM-DD */
  paidOn: string;
  amount: number;
  /** YYYY-MM-DD */
  periodStart: string;
  note: string;
} & Timestamps;

export type Scenario = {
  id: EntityId;
  name: string;
  pinned: boolean;
} & Timestamps;

export type Spend = {
  id: EntityId;
  /** YYYY-MM-DD */
  spentOn: string;
  lineId: EntityId | null;
  amount: number;
  note: string;
  appTag: string;
  paidVia: PaidVia;
} & Timestamps;

export type BalanceEntityType =
  | "account"
  | "position"
  | "retirement"
  | "liability"
  | "credit_card"
  | "line"
  | "commitment";

export type PeriodKind = "day" | "month";

export type BalanceEvent = {
  id: EntityId;
  entityType: BalanceEntityType;
  entityId: EntityId;
  field: string;
  amount: number;
  previousAmount: number | null;
  recordedAt: string;
  source: string;
};

export type PeriodRollup = {
  period: string;
  periodKind: PeriodKind;
  entityType: BalanceEntityType;
  entityId: EntityId;
  metric: string;
  amount: number;
  updatedAt: string;
};

export type ScenarioPlacement = {
  scenarioId: EntityId;
  commitmentId: EntityId;
  month: string;
  createdAt?: string;
};

export type BookRole = "owner" | "member";

export type BookAccess = {
  ownerId: EntityId;
  ownerEmail: string;
  role: BookRole;
};

export type Me = {
  id: EntityId;
  email: string;
  book: BookAccess;
};

export type SharingMember = {
  userId: EntityId;
  email: string;
  addedAt: string;
};

export type SharedBookInfo = {
  ownerId: EntityId;
  ownerEmail: string;
};

export type SharingState = {
  members: SharingMember[];
  sharedBook: SharedBookInfo | null;
};

/** One user's books, in the names the screens already use. */
export type Books = {
  positions: Position[];
  retirement: RetirementAccount[];
  liabilities: Liability[];
  liabilityEvents: LiabilityEvent[];
  commitments: Commitment[];
  categories: LineCategory[];
  lines: TemplateLine[];
  overrides: MonthOverride[];
  /** Plan vs Paid amounts (formerly actuals). */
  paid: MonthPaid[];
  /** @deprecated mirrored from paid for older call sites during rename. */
  actuals: MonthPaid[];
  creditCards: CreditCard[];
  creditCardEvents: CreditCardEvent[];
  subscriptions: Subscription[];
  subscriptionPayments: SubscriptionPayment[];
  scenarios: Scenario[];
  scenarioPlacements: ScenarioPlacement[];
  spends: Spend[];
};

export type PositionInput = Omit<Position, "id" | "createdAt" | "updatedAt">;
export type RetirementInput = Omit<RetirementAccount, "id" | "createdAt" | "updatedAt">;
export type LiabilityInput = Omit<Liability, "id" | "createdAt" | "updatedAt">;
export type LiabilityEventInput = {
  eventType: LiabilityEventType;
  effectiveDate: string;
  billingMonth?: string;
  amount?: number;
  principalAmount?: number;
  interestAmount?: number;
  rateAfter?: number | null;
  emiAfter?: number | null;
  recalcMode?: LoanRecalcMode;
  balanceAfter?: number | null;
  note?: string;
};
export type CommitmentInput = Omit<Commitment, "id" | "createdAt" | "updatedAt">;
export type LineInput = Omit<TemplateLine, "id" | "createdAt" | "updatedAt">;
export type LineCategoryInput = {
  label: string;
  kind: CategoryKind;
  key?: string;
  sort?: number;
};
export type CreditCardInput = Omit<CreditCard, "id" | "createdAt" | "updatedAt">;
export type CreditCardEventInput = {
  eventType: CardEventType;
  effectiveDate: string;
  billingMonth?: string;
  amount?: number;
  payMode?: CardPayMode | "";
  note?: string;
};
export type SubscriptionInput = Omit<Subscription, "id" | "createdAt" | "updatedAt">;
export type SubscriptionPaymentInput = {
  paidOn?: string;
  amount?: number;
  note?: string;
};
export type ScenarioInput = Omit<Scenario, "id" | "createdAt" | "updatedAt">;
export type SpendInput = Omit<Spend, "id" | "createdAt" | "updatedAt">;

export type YearSnapshot = {
  year: number;
  cash: number;
  deposits: number;
  mutualFunds: number;
  equities: number;
  retirement: number;
  loans: number;
};

/** @deprecated Prefer store.categories / categoriesOrBuiltin — kept for older call sites. */
export const LINE_GROUPS: { id: LineGroup; label: string }[] = [
  { id: "income", label: "Income" },
  { id: "housing", label: "Housing" },
  { id: "groceries", label: "Groceries" },
];

export const CADENCE_LABEL: Record<Cadence, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  yearly: "Yearly",
  once: "One-off",
};

export const POSITION_LABEL: Record<PositionKind, string> = {
  mutual_fund: "Mutual fund",
  stock: "Stock",
  gold: "Gold",
  property: "Property",
};

export const PAY_MODE_LABEL: Record<CardPayMode, string> = {
  minimum: "Minimum due",
  statement: "Statement balance",
  full: "Full outstanding",
};

export const PAID_VIA_LABEL: Record<Exclude<PaidVia, "">, string> = {
  gpay: "GPay",
  paytm: "Paytm",
  card: "Card",
  upi_other: "UPI (other)",
  cash: "Cash",
};

export const SPEND_APP_OPTIONS = [
  "Zepto",
  "Instamart",
  "Swiggy",
  "Zomato",
  "Apollo 24x7",
  "Ajio",
  "Spotify",
  "Amazon",
  "Netflix",
  "Hotstar",
] as const;

export const SUBSCRIPTION_CADENCE_LABEL: Record<SubscriptionCadence, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  yearly: "Yearly",
  custom: "Custom days",
};

export const HDFC_REGALIA_PRESET: Omit<CreditCardInput, "used" | "active"> = {
  name: "HDFC Regalia",
  lender: "HDFC",
  limit: 500000,
  dueDay: 7,
  statementDay: 18,
  minPay: 0,
  payMode: "full",
  interestRate: 42,
  autoPay: false,
};

export const LOAN_TYPE_LABEL: Record<LoanType, string> = {
  home: "Home loan",
  car: "Car loan",
  personal: "Personal loan",
  education: "Education loan",
  gold: "Gold loan",
  other: "Other loan",
};

export const RATE_TYPE_LABEL: Record<RateType, string> = {
  floating: "Floating",
  fixed: "Fixed",
};
