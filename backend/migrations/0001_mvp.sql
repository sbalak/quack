-- Quack MVP schema (squashed). users.id is the internal id. email is the login.
-- The client never sends user_id. Money is rupees, numeric(14,2).
-- No accounts table. template_lines.grp is free-form (backed by line_categories).

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    password_hash text,
    auth_provider text NOT NULL DEFAULT 'email',
    imported_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX user_sessions_user_id_idx ON user_sessions (user_id);
CREATE INDEX user_sessions_expires_at_idx ON user_sessions (expires_at);

CREATE TABLE book_members (
    owner_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    member_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_user_id, member_user_id),
    UNIQUE (member_user_id),
    CHECK (owner_user_id <> member_user_id)
);

CREATE TABLE positions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('mutual_fund', 'stock', 'gold', 'property')),
    name text NOT NULL,
    invested numeric(14, 2) NOT NULL,
    current numeric(14, 2) NOT NULL,
    sip numeric(14, 2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX positions_user_id_idx ON positions (user_id);

CREATE TABLE retirement (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    balance numeric(14, 2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX retirement_user_id_idx ON retirement (user_id);

CREATE TABLE liabilities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    paid numeric(14, 2) NOT NULL,
    balance numeric(14, 2) NOT NULL,
    emi numeric(14, 2) NOT NULL,
    closed boolean NOT NULL,
    loan_type text NOT NULL DEFAULT 'other'
        CHECK (loan_type IN ('home', 'car', 'personal', 'education', 'gold', 'other')),
    rate_type text NOT NULL DEFAULT 'floating'
        CHECK (rate_type IN ('floating', 'fixed')),
    lender text NOT NULL DEFAULT '',
    original_principal numeric(14, 2)
        CHECK (original_principal IS NULL OR original_principal >= 0),
    interest_rate numeric(6, 4)
        CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100)),
    start_month text
        CHECK (start_month IS NULL OR start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    emi_day integer
        CHECK (emi_day IS NULL OR emi_day BETWEEN 1 AND 31),
    original_tenure_months integer
        CHECK (original_tenure_months IS NULL OR original_tenure_months > 0),
    balance_as_of_month text
        CHECK (balance_as_of_month IS NULL OR balance_as_of_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    closed_month text
        CHECK (closed_month IS NULL OR closed_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    prior_emis_paid integer NOT NULL DEFAULT 0
        CHECK (prior_emis_paid >= 0),
    prior_principal_paid numeric(14, 2) NOT NULL DEFAULT 0
        CHECK (prior_principal_paid >= 0),
    prior_interest_paid numeric(14, 2) NOT NULL DEFAULT 0
        CHECK (prior_interest_paid >= 0),
    auto_pay boolean NOT NULL DEFAULT false,
    auto_pay_since date,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX liabilities_user_id_idx ON liabilities (user_id);

CREATE TABLE liability_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    liability_id uuid NOT NULL,
    event_type text NOT NULL CHECK (event_type IN (
        'emi_payment', 'prepayment', 'rate_change', 'emi_change', 'closure'
    )),
    effective_date date NOT NULL,
    billing_month text CHECK (billing_month IS NULL OR billing_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    principal_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (principal_amount >= 0),
    interest_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
    rate_after numeric(6, 4) CHECK (rate_after IS NULL OR (rate_after >= 0 AND rate_after <= 100)),
    emi_after numeric(14, 2) CHECK (emi_after IS NULL OR emi_after >= 0),
    recalc_mode text CHECK (recalc_mode IS NULL OR recalc_mode IN ('keep_emi', 'keep_tenure', 'manual')),
    balance_after numeric(14, 2) CHECK (balance_after IS NULL OR balance_after >= 0),
    note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id, liability_id) REFERENCES liabilities (user_id, id) ON DELETE CASCADE
);

CREATE INDEX liability_events_user_id_idx
    ON liability_events (user_id);

CREATE INDEX liability_events_loan_date_idx
    ON liability_events (user_id, liability_id, effective_date DESC, created_at DESC);

CREATE UNIQUE INDEX liability_events_unique_emi_month_idx
    ON liability_events (user_id, liability_id, billing_month)
    WHERE event_type = 'emi_payment' AND billing_month IS NOT NULL;

CREATE TABLE commitments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    direction text NOT NULL CHECK (direction IN ('in', 'out')),
    amount numeric(14, 2) NOT NULL,
    cadence text NOT NULL CHECK (cadence IN ('monthly', 'quarterly', 'half_yearly', 'yearly', 'once')),
    next_due text NOT NULL DEFAULT '',
    set_aside numeric(14, 2) NOT NULL,
    active boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX commitments_user_id_idx ON commitments (user_id);

CREATE TABLE line_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    key text NOT NULL,
    label text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('income', 'expense')),
    sort integer NOT NULL DEFAULT 0,
    builtin boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, key),
    UNIQUE (user_id, id),
    CHECK (key ~ '^[a-z][a-z0-9_]{0,31}$')
);

CREATE INDEX line_categories_user_id_idx ON line_categories (user_id);

CREATE TABLE template_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    grp text NOT NULL,
    name text NOT NULL,
    amount numeric(14, 2) NOT NULL,
    sort integer NOT NULL,
    start_month text
        CHECK (start_month IS NULL OR start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX template_lines_user_id_idx ON template_lines (user_id);

CREATE TABLE month_overrides (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    line_id uuid NOT NULL,
    month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    amount numeric(14, 2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, line_id, month),
    FOREIGN KEY (user_id, line_id) REFERENCES template_lines (user_id, id) ON DELETE CASCADE
);

CREATE INDEX month_overrides_user_id_idx ON month_overrides (user_id);

CREATE TABLE month_actuals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    line_id uuid NOT NULL,
    month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    amount numeric(14, 2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, line_id, month),
    FOREIGN KEY (user_id, line_id) REFERENCES template_lines (user_id, id) ON DELETE CASCADE
);

CREATE INDEX month_actuals_user_id_idx ON month_actuals (user_id);

CREATE TABLE credit_cards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    card_limit numeric(14, 2) NOT NULL,
    used numeric(14, 2) NOT NULL,
    due_day integer NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    statement_day integer NOT NULL CHECK (statement_day BETWEEN 1 AND 31),
    min_pay numeric(14, 2) NOT NULL,
    pay_mode text NOT NULL CHECK (pay_mode IN ('minimum', 'statement', 'full')),
    active boolean NOT NULL,
    interest_rate numeric(6, 4)
        CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100)),
    lender text NOT NULL DEFAULT '',
    auto_pay boolean NOT NULL DEFAULT false,
    auto_pay_since date,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX credit_cards_user_id_idx ON credit_cards (user_id);

CREATE TABLE credit_card_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    credit_card_id uuid NOT NULL,
    event_type text NOT NULL CHECK (event_type IN ('payment')),
    effective_date date NOT NULL,
    billing_month text CHECK (billing_month IS NULL OR billing_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    pay_mode text NOT NULL DEFAULT '' CHECK (pay_mode = '' OR pay_mode IN ('minimum', 'statement', 'full')),
    used_after numeric(14, 2) CHECK (used_after IS NULL OR used_after >= 0),
    note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id, credit_card_id) REFERENCES credit_cards (user_id, id) ON DELETE CASCADE
);

CREATE INDEX credit_card_events_user_id_idx
    ON credit_card_events (user_id);

CREATE INDEX credit_card_events_card_date_idx
    ON credit_card_events (user_id, credit_card_id, effective_date DESC, created_at DESC);

CREATE UNIQUE INDEX credit_card_events_unique_payment_month_idx
    ON credit_card_events (user_id, credit_card_id, billing_month)
    WHERE event_type = 'payment' AND billing_month IS NOT NULL;

CREATE TABLE scenarios (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    pinned boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);

CREATE INDEX scenarios_user_id_idx ON scenarios (user_id);

CREATE TABLE scenario_placements (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    scenario_id uuid NOT NULL,
    commitment_id uuid NOT NULL,
    month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, scenario_id, commitment_id, month),
    FOREIGN KEY (user_id, scenario_id) REFERENCES scenarios (user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, commitment_id) REFERENCES commitments (user_id, id) ON DELETE CASCADE
);

CREATE INDEX scenario_placements_user_id_idx ON scenario_placements (user_id);

CREATE TABLE spends (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    spent_on date NOT NULL,
    line_id uuid,
    amount numeric(14, 2) NOT NULL,
    note text NOT NULL DEFAULT '',
    app_tag text NOT NULL DEFAULT '',
    paid_via text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id, line_id) REFERENCES template_lines (user_id, id) ON DELETE SET NULL (line_id)
);

CREATE INDEX spends_user_id_idx ON spends (user_id);
CREATE INDEX spends_user_spent_on_idx ON spends (user_id, spent_on);
CREATE INDEX spends_user_line_spent_on_idx ON spends (user_id, line_id, spent_on);

CREATE TABLE subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name text NOT NULL,
    amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
    cadence text NOT NULL CHECK (cadence IN ('monthly', 'quarterly', 'half_yearly', 'yearly', 'custom')),
    custom_days integer CHECK (custom_days IS NULL OR custom_days > 0),
    next_due date NOT NULL,
    active boolean NOT NULL DEFAULT true,
    auto_pay boolean NOT NULL DEFAULT false,
    auto_pay_since date,
    app_tag text NOT NULL DEFAULT '',
    paid_via text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    CHECK (
        (cadence <> 'custom' AND custom_days IS NULL)
        OR (cadence = 'custom' AND custom_days IS NOT NULL AND custom_days > 0)
    )
);

CREATE INDEX subscriptions_user_id_idx ON subscriptions (user_id);
CREATE INDEX subscriptions_user_next_due_idx ON subscriptions (user_id, next_due);

CREATE TABLE subscription_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    subscription_id uuid NOT NULL,
    paid_on date NOT NULL,
    amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
    period_start date NOT NULL,
    note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id, subscription_id) REFERENCES subscriptions (user_id, id) ON DELETE CASCADE
);

CREATE INDEX subscription_payments_user_id_idx
    ON subscription_payments (user_id);

CREATE INDEX subscription_payments_sub_date_idx
    ON subscription_payments (user_id, subscription_id, paid_on DESC, created_at DESC);

CREATE UNIQUE INDEX subscription_payments_unique_period_idx
    ON subscription_payments (user_id, subscription_id, period_start);

CREATE TABLE balance_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    entity_type text NOT NULL CHECK (entity_type IN (
        'position', 'retirement', 'liability', 'credit_card', 'line', 'commitment', 'subscription'
    )),
    entity_id uuid NOT NULL,
    field text NOT NULL,
    amount numeric(14, 2) NOT NULL,
    previous_amount numeric(14, 2),
    recorded_at timestamptz NOT NULL,
    source text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX balance_events_user_id_idx ON balance_events (user_id);
CREATE INDEX balance_events_entity_idx ON balance_events (user_id, entity_type, entity_id, recorded_at DESC);

CREATE TABLE period_rollups (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    period text NOT NULL,
    period_kind text NOT NULL CHECK (period_kind IN ('day', 'month')),
    entity_type text NOT NULL CHECK (entity_type IN (
        'position', 'retirement', 'liability', 'credit_card', 'line', 'commitment', 'subscription'
    )),
    entity_id uuid NOT NULL,
    metric text NOT NULL,
    amount numeric(14, 2) NOT NULL,
    updated_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, period, period_kind, entity_type, entity_id, metric)
);

CREATE INDEX period_rollups_user_id_idx ON period_rollups (user_id);
