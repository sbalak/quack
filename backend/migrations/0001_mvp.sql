-- Quack MVP schema for SQL Server / LocalDB.
-- users.id is the internal id. email is the login.
-- The client never sends user_id. Money is rupees, decimal(14,2).

CREATE TABLE dbo.users (
    id uniqueidentifier NOT NULL CONSTRAINT DF_users_id DEFAULT NEWID(),
    email nvarchar(320) NOT NULL,
    password_hash nvarchar(100) NULL,
    auth_provider nvarchar(20) NOT NULL CONSTRAINT DF_users_auth_provider DEFAULT N'email',
    imported_at datetime2 NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_users_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_users_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_users PRIMARY KEY (id),
    CONSTRAINT UQ_users_email UNIQUE (email)
);

CREATE TABLE dbo.user_sessions (
    token_hash nvarchar(64) NOT NULL,
    user_id uniqueidentifier NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_user_sessions_created_at DEFAULT SYSUTCDATETIME(),
    expires_at datetime2 NOT NULL,
    last_used_at datetime2 NOT NULL CONSTRAINT DF_user_sessions_last_used_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_user_sessions PRIMARY KEY (token_hash),
    CONSTRAINT FK_user_sessions_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE
);

CREATE INDEX IX_user_sessions_user_id ON dbo.user_sessions (user_id);
CREATE INDEX IX_user_sessions_expires_at ON dbo.user_sessions (expires_at);

CREATE TABLE dbo.book_members (
    owner_user_id uniqueidentifier NOT NULL,
    member_user_id uniqueidentifier NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_book_members_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_book_members PRIMARY KEY (owner_user_id, member_user_id),
    CONSTRAINT UQ_book_members_member UNIQUE (member_user_id),
    CONSTRAINT FK_book_members_owner FOREIGN KEY (owner_user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_book_members_member FOREIGN KEY (member_user_id) REFERENCES dbo.users (id),
    CONSTRAINT CK_book_members_distinct CHECK (owner_user_id <> member_user_id)
);

CREATE TABLE dbo.positions (
    id uniqueidentifier NOT NULL CONSTRAINT DF_positions_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    kind nvarchar(20) NOT NULL,
    name nvarchar(200) NOT NULL,
    invested decimal(14, 2) NOT NULL,
    [current] decimal(14, 2) NOT NULL,
    sip decimal(14, 2) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_positions_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_positions_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_positions PRIMARY KEY (id),
    CONSTRAINT UQ_positions_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_positions_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_positions_kind CHECK (kind IN (N'mutual_fund', N'stock', N'gold', N'property'))
);

CREATE INDEX IX_positions_user_id ON dbo.positions (user_id);

CREATE TABLE dbo.retirement (
    id uniqueidentifier NOT NULL CONSTRAINT DF_retirement_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    balance decimal(14, 2) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_retirement_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_retirement_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_retirement PRIMARY KEY (id),
    CONSTRAINT UQ_retirement_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_retirement_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE
);

CREATE INDEX IX_retirement_user_id ON dbo.retirement (user_id);

CREATE TABLE dbo.liabilities (
    id uniqueidentifier NOT NULL CONSTRAINT DF_liabilities_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    paid decimal(14, 2) NOT NULL,
    balance decimal(14, 2) NOT NULL,
    emi decimal(14, 2) NOT NULL,
    closed bit NOT NULL,
    loan_type nvarchar(20) NOT NULL CONSTRAINT DF_liabilities_loan_type DEFAULT N'other',
    rate_type nvarchar(20) NOT NULL CONSTRAINT DF_liabilities_rate_type DEFAULT N'floating',
    lender nvarchar(200) NOT NULL CONSTRAINT DF_liabilities_lender DEFAULT N'',
    original_principal decimal(14, 2) NULL,
    interest_rate decimal(6, 4) NULL,
    start_month nvarchar(7) NULL,
    emi_day int NULL,
    original_tenure_months int NULL,
    balance_as_of_month nvarchar(7) NULL,
    closed_month nvarchar(7) NULL,
    prior_emis_paid int NOT NULL CONSTRAINT DF_liabilities_prior_emis_paid DEFAULT 0,
    prior_principal_paid decimal(14, 2) NOT NULL CONSTRAINT DF_liabilities_prior_principal_paid DEFAULT 0,
    prior_interest_paid decimal(14, 2) NOT NULL CONSTRAINT DF_liabilities_prior_interest_paid DEFAULT 0,
    auto_pay bit NOT NULL CONSTRAINT DF_liabilities_auto_pay DEFAULT 0,
    auto_pay_since date NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_liabilities_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_liabilities_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_liabilities PRIMARY KEY (id),
    CONSTRAINT UQ_liabilities_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_liabilities_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_liabilities_loan_type CHECK (loan_type IN (N'home', N'car', N'personal', N'education', N'gold', N'other')),
    CONSTRAINT CK_liabilities_rate_type CHECK (rate_type IN (N'floating', N'fixed')),
    CONSTRAINT CK_liabilities_original_principal CHECK (original_principal IS NULL OR original_principal >= 0),
    CONSTRAINT CK_liabilities_interest_rate CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100)),
    CONSTRAINT CK_liabilities_start_month CHECK (start_month IS NULL OR (LEN(start_month) = 7 AND start_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(start_month, 6, 2) BETWEEN '01' AND '12')),
    CONSTRAINT CK_liabilities_emi_day CHECK (emi_day IS NULL OR emi_day BETWEEN 1 AND 31),
    CONSTRAINT CK_liabilities_tenure CHECK (original_tenure_months IS NULL OR original_tenure_months > 0),
    CONSTRAINT CK_liabilities_balance_as_of CHECK (balance_as_of_month IS NULL OR (LEN(balance_as_of_month) = 7 AND balance_as_of_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(balance_as_of_month, 6, 2) BETWEEN '01' AND '12')),
    CONSTRAINT CK_liabilities_closed_month CHECK (closed_month IS NULL OR (LEN(closed_month) = 7 AND closed_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(closed_month, 6, 2) BETWEEN '01' AND '12')),
    CONSTRAINT CK_liabilities_prior_emis CHECK (prior_emis_paid >= 0),
    CONSTRAINT CK_liabilities_prior_principal CHECK (prior_principal_paid >= 0),
    CONSTRAINT CK_liabilities_prior_interest CHECK (prior_interest_paid >= 0)
);

CREATE INDEX IX_liabilities_user_id ON dbo.liabilities (user_id);

CREATE TABLE dbo.liability_events (
    id uniqueidentifier NOT NULL CONSTRAINT DF_liability_events_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    liability_id uniqueidentifier NOT NULL,
    event_type nvarchar(20) NOT NULL,
    effective_date date NOT NULL,
    billing_month nvarchar(7) NULL,
    amount decimal(14, 2) NOT NULL CONSTRAINT DF_liability_events_amount DEFAULT 0,
    principal_amount decimal(14, 2) NOT NULL CONSTRAINT DF_liability_events_principal DEFAULT 0,
    interest_amount decimal(14, 2) NOT NULL CONSTRAINT DF_liability_events_interest DEFAULT 0,
    rate_after decimal(6, 4) NULL,
    emi_after decimal(14, 2) NULL,
    recalc_mode nvarchar(20) NULL,
    balance_after decimal(14, 2) NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_liability_events_note DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_liability_events_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_liability_events_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_liability_events PRIMARY KEY (id),
    CONSTRAINT UQ_liability_events_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_liability_events_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_liability_events_loan FOREIGN KEY (user_id, liability_id) REFERENCES dbo.liabilities (user_id, id),
    CONSTRAINT CK_liability_events_type CHECK (event_type IN (N'emi_payment', N'prepayment', N'rate_change', N'emi_change', N'closure')),
    CONSTRAINT CK_liability_events_billing CHECK (billing_month IS NULL OR (LEN(billing_month) = 7 AND billing_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(billing_month, 6, 2) BETWEEN '01' AND '12')),
    CONSTRAINT CK_liability_events_amount CHECK (amount >= 0),
    CONSTRAINT CK_liability_events_principal CHECK (principal_amount >= 0),
    CONSTRAINT CK_liability_events_interest CHECK (interest_amount >= 0),
    CONSTRAINT CK_liability_events_rate CHECK (rate_after IS NULL OR (rate_after >= 0 AND rate_after <= 100)),
    CONSTRAINT CK_liability_events_emi CHECK (emi_after IS NULL OR emi_after >= 0),
    CONSTRAINT CK_liability_events_recalc CHECK (recalc_mode IS NULL OR recalc_mode IN (N'keep_emi', N'keep_tenure', N'manual')),
    CONSTRAINT CK_liability_events_balance CHECK (balance_after IS NULL OR balance_after >= 0)
);

CREATE INDEX IX_liability_events_user_id ON dbo.liability_events (user_id);
CREATE INDEX IX_liability_events_loan_date ON dbo.liability_events (user_id, liability_id, effective_date DESC, created_at DESC);
CREATE UNIQUE INDEX UX_liability_events_emi_month ON dbo.liability_events (user_id, liability_id, billing_month)
    WHERE event_type = N'emi_payment' AND billing_month IS NOT NULL;

CREATE TABLE dbo.commitments (
    id uniqueidentifier NOT NULL CONSTRAINT DF_commitments_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    direction nvarchar(10) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    cadence nvarchar(20) NOT NULL,
    next_due nvarchar(20) NOT NULL CONSTRAINT DF_commitments_next_due DEFAULT N'',
    set_aside decimal(14, 2) NOT NULL,
    active bit NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_commitments_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_commitments_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_commitments PRIMARY KEY (id),
    CONSTRAINT UQ_commitments_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_commitments_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_commitments_direction CHECK (direction IN (N'in', N'out')),
    CONSTRAINT CK_commitments_cadence CHECK (cadence IN (N'monthly', N'quarterly', N'half_yearly', N'yearly', N'once'))
);

CREATE INDEX IX_commitments_user_id ON dbo.commitments (user_id);

CREATE TABLE dbo.line_categories (
    id uniqueidentifier NOT NULL CONSTRAINT DF_line_categories_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    [key] nvarchar(32) NOT NULL,
    label nvarchar(80) NOT NULL,
    kind nvarchar(20) NOT NULL,
    sort int NOT NULL CONSTRAINT DF_line_categories_sort DEFAULT 0,
    builtin bit NOT NULL CONSTRAINT DF_line_categories_builtin DEFAULT 0,
    created_at datetime2 NOT NULL CONSTRAINT DF_line_categories_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_line_categories_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_line_categories PRIMARY KEY (id),
    CONSTRAINT UQ_line_categories_user_key UNIQUE (user_id, [key]),
    CONSTRAINT UQ_line_categories_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_line_categories_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_line_categories_kind CHECK (kind IN (N'income', N'expense')),
    CONSTRAINT CK_line_categories_key CHECK (LEN([key]) BETWEEN 1 AND 32 AND [key] LIKE '[a-z]%' AND [key] NOT LIKE '%[^a-z0-9_]%')
);

CREATE INDEX IX_line_categories_user_id ON dbo.line_categories (user_id);

CREATE TABLE dbo.template_lines (
    id uniqueidentifier NOT NULL CONSTRAINT DF_template_lines_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    grp nvarchar(32) NOT NULL,
    name nvarchar(200) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    sort int NOT NULL,
    start_month nvarchar(7) NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_template_lines_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_template_lines_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_template_lines PRIMARY KEY (id),
    CONSTRAINT UQ_template_lines_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_template_lines_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_template_lines_start_month CHECK (start_month IS NULL OR (LEN(start_month) = 7 AND start_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(start_month, 6, 2) BETWEEN '01' AND '12'))
);

CREATE INDEX IX_template_lines_user_id ON dbo.template_lines (user_id);

CREATE TABLE dbo.month_overrides (
    id uniqueidentifier NOT NULL CONSTRAINT DF_month_overrides_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    line_id uniqueidentifier NOT NULL,
    month nvarchar(7) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_month_overrides_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_month_overrides_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_month_overrides PRIMARY KEY (id),
    CONSTRAINT UQ_month_overrides_line_month UNIQUE (user_id, line_id, month),
    CONSTRAINT FK_month_overrides_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_month_overrides_line FOREIGN KEY (user_id, line_id) REFERENCES dbo.template_lines (user_id, id),
    CONSTRAINT CK_month_overrides_month CHECK (LEN(month) = 7 AND month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(month, 6, 2) BETWEEN '01' AND '12')
);

CREATE INDEX IX_month_overrides_user_id ON dbo.month_overrides (user_id);

CREATE TABLE dbo.month_actuals (
    id uniqueidentifier NOT NULL CONSTRAINT DF_month_actuals_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    line_id uniqueidentifier NOT NULL,
    month nvarchar(7) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_month_actuals_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_month_actuals_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_month_actuals PRIMARY KEY (id),
    CONSTRAINT UQ_month_actuals_line_month UNIQUE (user_id, line_id, month),
    CONSTRAINT FK_month_actuals_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_month_actuals_line FOREIGN KEY (user_id, line_id) REFERENCES dbo.template_lines (user_id, id),
    CONSTRAINT CK_month_actuals_month CHECK (LEN(month) = 7 AND month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(month, 6, 2) BETWEEN '01' AND '12')
);

CREATE INDEX IX_month_actuals_user_id ON dbo.month_actuals (user_id);

CREATE TABLE dbo.credit_cards (
    id uniqueidentifier NOT NULL CONSTRAINT DF_credit_cards_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    card_limit decimal(14, 2) NOT NULL,
    used decimal(14, 2) NOT NULL,
    due_day int NOT NULL,
    statement_day int NOT NULL,
    min_pay decimal(14, 2) NOT NULL,
    pay_mode nvarchar(20) NOT NULL,
    active bit NOT NULL,
    interest_rate decimal(6, 4) NULL,
    lender nvarchar(200) NOT NULL CONSTRAINT DF_credit_cards_lender DEFAULT N'',
    auto_pay bit NOT NULL CONSTRAINT DF_credit_cards_auto_pay DEFAULT 0,
    auto_pay_since date NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_credit_cards_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_credit_cards_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_credit_cards PRIMARY KEY (id),
    CONSTRAINT UQ_credit_cards_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_credit_cards_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_credit_cards_due_day CHECK (due_day BETWEEN 1 AND 31),
    CONSTRAINT CK_credit_cards_statement_day CHECK (statement_day BETWEEN 1 AND 31),
    CONSTRAINT CK_credit_cards_pay_mode CHECK (pay_mode IN (N'minimum', N'statement', N'full')),
    CONSTRAINT CK_credit_cards_interest CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100))
);

CREATE INDEX IX_credit_cards_user_id ON dbo.credit_cards (user_id);

CREATE TABLE dbo.credit_card_events (
    id uniqueidentifier NOT NULL CONSTRAINT DF_credit_card_events_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    credit_card_id uniqueidentifier NOT NULL,
    event_type nvarchar(20) NOT NULL,
    effective_date date NOT NULL,
    billing_month nvarchar(7) NULL,
    amount decimal(14, 2) NOT NULL CONSTRAINT DF_credit_card_events_amount DEFAULT 0,
    pay_mode nvarchar(20) NOT NULL CONSTRAINT DF_credit_card_events_pay_mode DEFAULT N'',
    used_after decimal(14, 2) NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_credit_card_events_note DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_credit_card_events_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_credit_card_events_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_credit_card_events PRIMARY KEY (id),
    CONSTRAINT UQ_credit_card_events_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_credit_card_events_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_credit_card_events_card FOREIGN KEY (user_id, credit_card_id) REFERENCES dbo.credit_cards (user_id, id),
    CONSTRAINT CK_credit_card_events_type CHECK (event_type IN (N'payment')),
    CONSTRAINT CK_credit_card_events_billing CHECK (billing_month IS NULL OR (LEN(billing_month) = 7 AND billing_month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(billing_month, 6, 2) BETWEEN '01' AND '12')),
    CONSTRAINT CK_credit_card_events_amount CHECK (amount >= 0),
    CONSTRAINT CK_credit_card_events_pay_mode CHECK (pay_mode = N'' OR pay_mode IN (N'minimum', N'statement', N'full')),
    CONSTRAINT CK_credit_card_events_used CHECK (used_after IS NULL OR used_after >= 0)
);

CREATE INDEX IX_credit_card_events_user_id ON dbo.credit_card_events (user_id);
CREATE INDEX IX_credit_card_events_card_date ON dbo.credit_card_events (user_id, credit_card_id, effective_date DESC, created_at DESC);
CREATE UNIQUE INDEX UX_credit_card_events_payment_month ON dbo.credit_card_events (user_id, credit_card_id, billing_month)
    WHERE event_type = N'payment' AND billing_month IS NOT NULL;

CREATE TABLE dbo.scenarios (
    id uniqueidentifier NOT NULL CONSTRAINT DF_scenarios_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    pinned bit NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_scenarios_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_scenarios_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_scenarios PRIMARY KEY (id),
    CONSTRAINT UQ_scenarios_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_scenarios_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE
);

CREATE INDEX IX_scenarios_user_id ON dbo.scenarios (user_id);

CREATE TABLE dbo.scenario_placements (
    user_id uniqueidentifier NOT NULL,
    scenario_id uniqueidentifier NOT NULL,
    commitment_id uniqueidentifier NOT NULL,
    month nvarchar(7) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_scenario_placements_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_scenario_placements PRIMARY KEY (user_id, scenario_id, commitment_id, month),
    CONSTRAINT FK_scenario_placements_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_scenario_placements_scenario FOREIGN KEY (user_id, scenario_id) REFERENCES dbo.scenarios (user_id, id),
    CONSTRAINT FK_scenario_placements_commitment FOREIGN KEY (user_id, commitment_id) REFERENCES dbo.commitments (user_id, id),
    CONSTRAINT CK_scenario_placements_month CHECK (LEN(month) = 7 AND month LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND SUBSTRING(month, 6, 2) BETWEEN '01' AND '12')
);

CREATE INDEX IX_scenario_placements_user_id ON dbo.scenario_placements (user_id);

CREATE TABLE dbo.spends (
    id uniqueidentifier NOT NULL CONSTRAINT DF_spends_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    spent_on date NOT NULL,
    line_id uniqueidentifier NULL,
    amount decimal(14, 2) NOT NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_spends_note DEFAULT N'',
    app_tag nvarchar(80) NOT NULL CONSTRAINT DF_spends_app_tag DEFAULT N'',
    paid_via nvarchar(40) NOT NULL CONSTRAINT DF_spends_paid_via DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_spends_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_spends_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_spends PRIMARY KEY (id),
    CONSTRAINT UQ_spends_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_spends_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_spends_line FOREIGN KEY (user_id, line_id) REFERENCES dbo.template_lines (user_id, id)
);

CREATE INDEX IX_spends_user_id ON dbo.spends (user_id);
CREATE INDEX IX_spends_user_spent_on ON dbo.spends (user_id, spent_on);
CREATE INDEX IX_spends_user_line_spent_on ON dbo.spends (user_id, line_id, spent_on);

CREATE TABLE dbo.subscriptions (
    id uniqueidentifier NOT NULL CONSTRAINT DF_subscriptions_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    name nvarchar(200) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    cadence nvarchar(20) NOT NULL,
    custom_days int NULL,
    next_due date NOT NULL,
    active bit NOT NULL CONSTRAINT DF_subscriptions_active DEFAULT 1,
    auto_pay bit NOT NULL CONSTRAINT DF_subscriptions_auto_pay DEFAULT 0,
    auto_pay_since date NULL,
    app_tag nvarchar(80) NOT NULL CONSTRAINT DF_subscriptions_app_tag DEFAULT N'',
    paid_via nvarchar(40) NOT NULL CONSTRAINT DF_subscriptions_paid_via DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_subscriptions_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_subscriptions_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_subscriptions PRIMARY KEY (id),
    CONSTRAINT UQ_subscriptions_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_subscriptions_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_subscriptions_amount CHECK (amount >= 0),
    CONSTRAINT CK_subscriptions_cadence CHECK (cadence IN (N'monthly', N'quarterly', N'half_yearly', N'yearly', N'custom')),
    CONSTRAINT CK_subscriptions_custom_days CHECK (custom_days IS NULL OR custom_days > 0),
    CONSTRAINT CK_subscriptions_cadence_days CHECK (
        (cadence <> N'custom' AND custom_days IS NULL)
        OR (cadence = N'custom' AND custom_days IS NOT NULL AND custom_days > 0)
    )
);

CREATE INDEX IX_subscriptions_user_id ON dbo.subscriptions (user_id);
CREATE INDEX IX_subscriptions_user_next_due ON dbo.subscriptions (user_id, next_due);

CREATE TABLE dbo.subscription_payments (
    id uniqueidentifier NOT NULL CONSTRAINT DF_subscription_payments_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    subscription_id uniqueidentifier NOT NULL,
    paid_on date NOT NULL,
    amount decimal(14, 2) NOT NULL,
    period_start date NOT NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_subscription_payments_note DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_subscription_payments_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_subscription_payments_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_subscription_payments PRIMARY KEY (id),
    CONSTRAINT UQ_subscription_payments_user_id UNIQUE (user_id, id),
    CONSTRAINT UQ_subscription_payments_period UNIQUE (user_id, subscription_id, period_start),
    CONSTRAINT FK_subscription_payments_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT FK_subscription_payments_sub FOREIGN KEY (user_id, subscription_id) REFERENCES dbo.subscriptions (user_id, id),
    CONSTRAINT CK_subscription_payments_amount CHECK (amount >= 0)
);

CREATE INDEX IX_subscription_payments_user_id ON dbo.subscription_payments (user_id);
CREATE INDEX IX_subscription_payments_sub_date ON dbo.subscription_payments (user_id, subscription_id, paid_on DESC, created_at DESC);

CREATE TABLE dbo.balance_events (
    id uniqueidentifier NOT NULL CONSTRAINT DF_balance_events_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    entity_type nvarchar(20) NOT NULL,
    entity_id uniqueidentifier NOT NULL,
    field nvarchar(40) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    previous_amount decimal(14, 2) NULL,
    recorded_at datetime2 NOT NULL,
    source nvarchar(40) NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_balance_events_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_balance_events PRIMARY KEY (id),
    CONSTRAINT FK_balance_events_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_balance_events_entity CHECK (entity_type IN (
        N'position', N'retirement', N'liability', N'credit_card', N'line', N'commitment', N'subscription'
    ))
);

CREATE INDEX IX_balance_events_user_id ON dbo.balance_events (user_id);
CREATE INDEX IX_balance_events_entity ON dbo.balance_events (user_id, entity_type, entity_id, recorded_at DESC);

CREATE TABLE dbo.period_rollups (
    user_id uniqueidentifier NOT NULL,
    period nvarchar(10) NOT NULL,
    period_kind nvarchar(10) NOT NULL,
    entity_type nvarchar(20) NOT NULL,
    entity_id uniqueidentifier NOT NULL,
    metric nvarchar(40) NOT NULL,
    amount decimal(14, 2) NOT NULL,
    updated_at datetime2 NOT NULL,
    created_at datetime2 NOT NULL CONSTRAINT DF_period_rollups_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_period_rollups PRIMARY KEY (user_id, period, period_kind, entity_type, entity_id, metric),
    CONSTRAINT FK_period_rollups_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_period_rollups_kind CHECK (period_kind IN (N'day', N'month')),
    CONSTRAINT CK_period_rollups_entity CHECK (entity_type IN (
        N'position', N'retirement', N'liability', N'credit_card', N'line', N'commitment', N'subscription'
    ))
);

CREATE INDEX IX_period_rollups_user_id ON dbo.period_rollups (user_id);
