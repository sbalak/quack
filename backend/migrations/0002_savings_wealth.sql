-- Savings accounts (FD, RD, recurring) and the wealth audit used for year and month tracking.
ALTER TABLE dbo.positions ADD status nvarchar(20) NOT NULL CONSTRAINT DF_positions_status DEFAULT N'active';

ALTER TABLE dbo.positions ADD CONSTRAINT CK_positions_status CHECK (status IN (N'active', N'withdrawn'));

ALTER TABLE dbo.balance_events DROP CONSTRAINT CK_balance_events_entity;

ALTER TABLE dbo.balance_events ADD CONSTRAINT CK_balance_events_entity CHECK (entity_type IN (
    N'position', N'retirement', N'liability', N'credit_card', N'line', N'commitment', N'subscription', N'savings'
));

ALTER TABLE dbo.period_rollups DROP CONSTRAINT CK_period_rollups_kind;

ALTER TABLE dbo.period_rollups ADD CONSTRAINT CK_period_rollups_kind CHECK (period_kind IN (N'day', N'month', N'year'));

ALTER TABLE dbo.period_rollups DROP CONSTRAINT CK_period_rollups_entity;

ALTER TABLE dbo.period_rollups ADD CONSTRAINT CK_period_rollups_entity CHECK (entity_type IN (
    N'position', N'retirement', N'liability', N'credit_card', N'line', N'commitment', N'subscription', N'savings'
));

CREATE TABLE dbo.savings_accounts (
    id uniqueidentifier NOT NULL CONSTRAINT DF_savings_accounts_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    kind nvarchar(20) NOT NULL,
    name nvarchar(200) NOT NULL,
    institution nvarchar(200) NOT NULL CONSTRAINT DF_savings_accounts_institution DEFAULT N'',
    branch nvarchar(200) NOT NULL CONSTRAINT DF_savings_accounts_branch DEFAULT N'',
    ifsc nvarchar(11) NOT NULL CONSTRAINT DF_savings_accounts_ifsc DEFAULT N'',
    account_ref nvarchar(40) NOT NULL CONSTRAINT DF_savings_accounts_account_ref DEFAULT N'',
    holder_name nvarchar(200) NOT NULL CONSTRAINT DF_savings_accounts_holder DEFAULT N'',
    nominee nvarchar(200) NOT NULL CONSTRAINT DF_savings_accounts_nominee DEFAULT N'',
    principal decimal(14, 2) NOT NULL CONSTRAINT DF_savings_accounts_principal DEFAULT 0,
    installment decimal(14, 2) NOT NULL CONSTRAINT DF_savings_accounts_installment DEFAULT 0,
    installment_day int NULL,
    deposited decimal(14, 2) NOT NULL CONSTRAINT DF_savings_accounts_deposited DEFAULT 0,
    [current] decimal(14, 2) NOT NULL CONSTRAINT DF_savings_accounts_current DEFAULT 0,
    rate decimal(7, 4) NULL,
    compounding nvarchar(20) NOT NULL CONSTRAINT DF_savings_accounts_compounding DEFAULT N'quarterly',
    payout nvarchar(20) NOT NULL CONSTRAINT DF_savings_accounts_payout DEFAULT N'cumulative',
    start_date date NOT NULL,
    tenure_months int NULL,
    maturity_date date NULL,
    maturity_amount decimal(14, 2) NULL,
    tax_saver bit NOT NULL CONSTRAINT DF_savings_accounts_tax_saver DEFAULT 0,
    senior_citizen bit NOT NULL CONSTRAINT DF_savings_accounts_senior DEFAULT 0,
    auto_renew nvarchar(20) NOT NULL CONSTRAINT DF_savings_accounts_auto_renew DEFAULT N'none',
    status nvarchar(20) NOT NULL CONSTRAINT DF_savings_accounts_status DEFAULT N'active',
    renewed_from_id uniqueidentifier NULL,
    closed_on date NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_savings_accounts_note DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_savings_accounts_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_savings_accounts_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_savings_accounts PRIMARY KEY (id),
    CONSTRAINT UQ_savings_accounts_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_savings_accounts_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_savings_accounts_kind CHECK (kind IN (N'fd', N'rd', N'recurring')),
    CONSTRAINT CK_savings_accounts_principal CHECK (principal >= 0),
    CONSTRAINT CK_savings_accounts_installment CHECK (installment >= 0),
    CONSTRAINT CK_savings_accounts_installment_day CHECK (installment_day IS NULL OR installment_day BETWEEN 1 AND 31),
    CONSTRAINT CK_savings_accounts_deposited CHECK (deposited >= 0),
    CONSTRAINT CK_savings_accounts_current CHECK ([current] >= 0),
    CONSTRAINT CK_savings_accounts_rate CHECK (rate IS NULL OR (rate >= 0 AND rate <= 100)),
    CONSTRAINT CK_savings_accounts_compounding CHECK (compounding IN (N'simple', N'monthly', N'quarterly', N'half_yearly', N'yearly')),
    CONSTRAINT CK_savings_accounts_payout CHECK (payout IN (N'cumulative', N'monthly', N'quarterly', N'half_yearly', N'on_maturity')),
    CONSTRAINT CK_savings_accounts_tenure CHECK (tenure_months IS NULL OR (tenure_months > 0 AND tenure_months <= 600)),
    CONSTRAINT CK_savings_accounts_maturity_amount CHECK (maturity_amount IS NULL OR maturity_amount >= 0),
    CONSTRAINT CK_savings_accounts_auto_renew CHECK (auto_renew IN (N'none', N'principal', N'principal_interest')),
    CONSTRAINT CK_savings_accounts_status CHECK (status IN (N'active', N'matured', N'withdrawn', N'renewed'))
);

CREATE INDEX IX_savings_accounts_user_id ON dbo.savings_accounts (user_id);

CREATE TABLE dbo.wealth_events (
    id uniqueidentifier NOT NULL CONSTRAINT DF_wealth_events_id DEFAULT NEWID(),
    user_id uniqueidentifier NOT NULL,
    entity_type nvarchar(20) NOT NULL,
    entity_id uniqueidentifier NOT NULL,
    event_type nvarchar(30) NOT NULL,
    effective_date date NOT NULL,
    amount decimal(14, 2) NOT NULL CONSTRAINT DF_wealth_events_amount DEFAULT 0,
    balance_after decimal(14, 2) NOT NULL CONSTRAINT DF_wealth_events_balance DEFAULT 0,
    rate_after decimal(7, 4) NULL,
    maturity_date_after date NULL,
    opened_savings_id uniqueidentifier NULL,
    note nvarchar(500) NOT NULL CONSTRAINT DF_wealth_events_note DEFAULT N'',
    created_at datetime2 NOT NULL CONSTRAINT DF_wealth_events_created_at DEFAULT SYSUTCDATETIME(),
    updated_at datetime2 NOT NULL CONSTRAINT DF_wealth_events_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_wealth_events PRIMARY KEY (id),
    CONSTRAINT UQ_wealth_events_user_id UNIQUE (user_id, id),
    CONSTRAINT FK_wealth_events_user FOREIGN KEY (user_id) REFERENCES dbo.users (id) ON DELETE CASCADE,
    CONSTRAINT CK_wealth_events_entity CHECK (entity_type IN (N'position', N'retirement', N'savings')),
    CONSTRAINT CK_wealth_events_type CHECK (event_type IN (
        N'open', N'value_update', N'contribution', N'withdrawal',
        N'installment', N'interest', N'topup', N'partial_withdrawal',
        N'premature_withdrawal', N'maturity_keep', N'maturity_withdraw', N'renew'
    )),
    CONSTRAINT CK_wealth_events_amount CHECK (amount >= 0),
    CONSTRAINT CK_wealth_events_balance CHECK (balance_after >= 0),
    CONSTRAINT CK_wealth_events_rate CHECK (rate_after IS NULL OR (rate_after >= 0 AND rate_after <= 100))
);

CREATE INDEX IX_wealth_events_user_id ON dbo.wealth_events (user_id);
CREATE INDEX IX_wealth_events_entity ON dbo.wealth_events (user_id, entity_type, entity_id, effective_date, created_at);
