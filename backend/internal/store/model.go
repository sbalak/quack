package store

import (
	"bytes"
	"encoding/json"
	"time"

	"quack/server/internal/money"
)

// Opt distinguishes an omitted JSON field from an explicit null or value.
type Opt[T any] struct {
	Set   bool
	Value *T
}

func (o *Opt[T]) UnmarshalJSON(raw []byte) error {
	o.Set = true
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		o.Value = nil
		return nil
	}
	var v T
	if err := json.Unmarshal(trimmed, &v); err != nil {
		return err
	}
	o.Value = &v
	return nil
}

func (o Opt[T]) MarshalJSON() ([]byte, error) {
	if o.Value == nil {
		return []byte("null"), nil
	}
	return json.Marshal(*o.Value)
}

type Position struct {
	ID        string      `json:"id"`
	Kind      string      `json:"kind"`
	Name      string      `json:"name"`
	Invested  money.Money `json:"invested"`
	Current   money.Money `json:"current"`
	SIP       money.Money `json:"sip"`
	Status    string      `json:"status"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type PositionInput struct {
	ID       string      `json:"id"`
	Kind     string      `json:"kind"`
	Name     string      `json:"name"`
	Invested money.Money `json:"invested"`
	Current  money.Money `json:"current"`
	SIP      money.Money `json:"sip"`
}

type SavingsAccount struct {
	ID             string       `json:"id"`
	Kind           string       `json:"kind"`
	Name           string       `json:"name"`
	Institution    string       `json:"institution"`
	Branch         string       `json:"branch"`
	IFSC           string       `json:"ifsc"`
	AccountRef     string       `json:"accountRef"`
	HolderName     string       `json:"holderName"`
	Nominee        string       `json:"nominee"`
	Principal      money.Money  `json:"principal"`
	Installment    money.Money  `json:"installment"`
	InstallmentDay *int         `json:"installmentDay"`
	Deposited      money.Money  `json:"deposited"`
	Current        money.Money  `json:"current"`
	Rate           *float64     `json:"rate"`
	Compounding    string       `json:"compounding"`
	Payout         string       `json:"payout"`
	StartDate      string       `json:"startDate"`
	TenureMonths   *int         `json:"tenureMonths"`
	MaturityDate   string       `json:"maturityDate"`
	MaturityAmount *money.Money `json:"maturityAmount"`
	TaxSaver       bool         `json:"taxSaver"`
	SeniorCitizen  bool         `json:"seniorCitizen"`
	AutoRenew      string       `json:"autoRenew"`
	Status         string       `json:"status"`
	RenewedFromID  string       `json:"renewedFromId"`
	ClosedOn       string       `json:"closedOn"`
	Note           string       `json:"note"`
	CreatedAt      time.Time    `json:"createdAt"`
	UpdatedAt      time.Time    `json:"updatedAt"`
}

type SavingsInput struct {
	Kind           string       `json:"kind"`
	Name           string       `json:"name"`
	Institution    string       `json:"institution"`
	Branch         string       `json:"branch"`
	IFSC           string       `json:"ifsc"`
	AccountRef     string       `json:"accountRef"`
	HolderName     string       `json:"holderName"`
	Nominee        string       `json:"nominee"`
	Principal      money.Money  `json:"principal"`
	Installment    money.Money  `json:"installment"`
	InstallmentDay *int         `json:"installmentDay"`
	Deposited      money.Money  `json:"deposited"`
	Current        money.Money  `json:"current"`
	Rate           *float64     `json:"rate"`
	Compounding    string       `json:"compounding"`
	Payout         string       `json:"payout"`
	StartDate      string       `json:"startDate"`
	TenureMonths   *int         `json:"tenureMonths"`
	MaturityDate   string       `json:"maturityDate"`
	MaturityAmount *money.Money `json:"maturityAmount"`
	TaxSaver       bool         `json:"taxSaver"`
	SeniorCitizen  bool         `json:"seniorCitizen"`
	AutoRenew      string       `json:"autoRenew"`
	Note           string       `json:"note"`
}

type WealthEvent struct {
	ID                string      `json:"id"`
	EntityType        string      `json:"entityType"`
	EntityID          string      `json:"entityId"`
	EventType         string      `json:"eventType"`
	EffectiveDate     string      `json:"effectiveDate"`
	Amount            money.Money `json:"amount"`
	BalanceAfter      money.Money `json:"balanceAfter"`
	RateAfter         *float64    `json:"rateAfter"`
	MaturityDateAfter string      `json:"maturityDateAfter"`
	OpenedSavingsID   string      `json:"openedSavingsId"`
	Note              string      `json:"note"`
	CreatedAt         time.Time   `json:"createdAt"`
	UpdatedAt         time.Time   `json:"updatedAt"`
}

type WealthEventInput struct {
	EventType     string      `json:"eventType"`
	EffectiveDate string      `json:"effectiveDate"`
	Amount        money.Money `json:"amount"`
	RateAfter     *float64    `json:"rateAfter"`
	TenureMonths  *int        `json:"tenureMonths"`
	Note          string      `json:"note"`
}

type SavingsEventResult struct {
	Account SavingsAccount  `json:"account"`
	Event   WealthEvent     `json:"event"`
	Opened  *SavingsAccount `json:"opened,omitempty"`
}

type PositionEventResult struct {
	Position Position    `json:"position"`
	Event    WealthEvent `json:"event"`
}

type WealthLine struct {
	EntityType string      `json:"entityType"`
	EntityID   string      `json:"entityId"`
	Name       string      `json:"name"`
	Kind       string      `json:"kind"`
	Amount     money.Money `json:"amount"`
}

type WealthPoint struct {
	Period string       `json:"period"`
	Total  money.Money  `json:"total"`
	Lines  []WealthLine `json:"lines"`
}

type WealthTimeline struct {
	Months []WealthPoint `json:"months"`
	Years  []WealthPoint `json:"years"`
}

type Retirement struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Balance   money.Money `json:"balance"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type RetirementInput struct {
	ID      string      `json:"id"`
	Name    string      `json:"name"`
	Balance money.Money `json:"balance"`
}

type Liability struct {
	ID                   string       `json:"id"`
	Name                 string       `json:"name"`
	Paid                 money.Money  `json:"paid"`
	Balance              money.Money  `json:"balance"`
	EMI                  money.Money  `json:"emi"`
	Closed               bool         `json:"closed"`
	LoanType             string       `json:"loanType"`
	RateType             string       `json:"rateType"`
	Lender               string       `json:"lender"`
	OriginalPrincipal    *money.Money `json:"originalPrincipal"`
	InterestRate         *float64     `json:"interestRate"`
	StartMonth           string       `json:"startMonth"`
	EMIDay               *int         `json:"emiDay"`
	OriginalTenureMonths *int         `json:"originalTenureMonths"`
	BalanceAsOfMonth     string       `json:"balanceAsOfMonth"`
	ClosedMonth          string       `json:"closedMonth"`
	PriorEMIsPaid        int          `json:"priorEmisPaid"`
	PriorPrincipalPaid   money.Money  `json:"priorPrincipalPaid"`
	PriorInterestPaid    money.Money  `json:"priorInterestPaid"`
	AutoPay              bool         `json:"autoPay"`
	AutoPaySince         string       `json:"-"`
	CreatedAt            time.Time    `json:"createdAt"`
	UpdatedAt            time.Time    `json:"updatedAt"`
}

type LiabilityInput struct {
	ID                   string           `json:"id"`
	Name                 string           `json:"name"`
	Paid                 money.Money      `json:"paid"`
	Balance              money.Money      `json:"balance"`
	EMI                  money.Money      `json:"emi"`
	Closed               bool             `json:"closed"`
	LoanType             Opt[string]      `json:"loanType"`
	RateType             Opt[string]      `json:"rateType"`
	Lender               Opt[string]      `json:"lender"`
	OriginalPrincipal    Opt[money.Money] `json:"originalPrincipal"`
	InterestRate         Opt[float64]     `json:"interestRate"`
	StartMonth           Opt[string]      `json:"startMonth"`
	EMIDay               Opt[int]         `json:"emiDay"`
	OriginalTenureMonths Opt[int]         `json:"originalTenureMonths"`
	BalanceAsOfMonth     Opt[string]      `json:"balanceAsOfMonth"`
	ClosedMonth          Opt[string]      `json:"closedMonth"`
	PriorEMIsPaid        Opt[int]         `json:"priorEmisPaid"`
	PriorPrincipalPaid   Opt[money.Money] `json:"priorPrincipalPaid"`
	PriorInterestPaid    Opt[money.Money] `json:"priorInterestPaid"`
	AutoPay              Opt[bool]        `json:"autoPay"`
}

type LiabilityEvent struct {
	ID              string       `json:"id"`
	LiabilityID     string       `json:"liabilityId"`
	EventType       string       `json:"eventType"`
	EffectiveDate   string       `json:"effectiveDate"`
	BillingMonth    string       `json:"billingMonth"`
	Amount          money.Money  `json:"amount"`
	PrincipalAmount money.Money  `json:"principalAmount"`
	InterestAmount  money.Money  `json:"interestAmount"`
	RateAfter       *float64     `json:"rateAfter"`
	EMIAfter        *money.Money `json:"emiAfter"`
	RecalcMode      string       `json:"recalcMode"`
	BalanceAfter    *money.Money `json:"balanceAfter"`
	Note            string       `json:"note"`
	CreatedAt       time.Time    `json:"createdAt"`
	UpdatedAt       time.Time    `json:"updatedAt"`
}

type LiabilityEventInput struct {
	ID              string       `json:"id"`
	LiabilityID     string       `json:"liabilityId"`
	EventType       string       `json:"eventType"`
	EffectiveDate   string       `json:"effectiveDate"`
	BillingMonth    string       `json:"billingMonth"`
	Amount          money.Money  `json:"amount"`
	PrincipalAmount money.Money  `json:"principalAmount"`
	InterestAmount  money.Money  `json:"interestAmount"`
	RateAfter       *float64     `json:"rateAfter"`
	EMIAfter        *money.Money `json:"emiAfter"`
	RecalcMode      string       `json:"recalcMode"`
	BalanceAfter    *money.Money `json:"balanceAfter"`
	Note            string       `json:"note"`
}

type LiabilityEventResult struct {
	Event     LiabilityEvent `json:"event"`
	Liability Liability      `json:"liability"`
}

type Commitment struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Direction string      `json:"direction"`
	Amount    money.Money `json:"amount"`
	Cadence   string      `json:"cadence"`
	NextDue   string      `json:"nextDue"`
	SetAside  money.Money `json:"setAside"`
	Active    bool        `json:"active"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type CommitmentInput struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Direction string      `json:"direction"`
	Amount    money.Money `json:"amount"`
	Cadence   string      `json:"cadence"`
	NextDue   string      `json:"nextDue"`
	SetAside  money.Money `json:"setAside"`
	Active    bool        `json:"active"`
}

type Line struct {
	ID         string      `json:"id"`
	Group      string      `json:"group"`
	Name       string      `json:"name"`
	Amount     money.Money `json:"amount"`
	Sort       int         `json:"sort"`
	StartMonth string      `json:"startMonth"`
	CreatedAt  time.Time   `json:"createdAt"`
	UpdatedAt  time.Time   `json:"updatedAt"`
}

type LineInput struct {
	ID         string      `json:"id"`
	Group      string      `json:"group"`
	Name       string      `json:"name"`
	Amount     money.Money `json:"amount"`
	Sort       int         `json:"sort"`
	StartMonth string      `json:"startMonth"`
}

type LineCategory struct {
	ID        string    `json:"id"`
	Key       string    `json:"key"`
	Label     string    `json:"label"`
	Kind      string    `json:"kind"` // income|expense
	Sort      int       `json:"sort"`
	Builtin   bool      `json:"builtin"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type LineCategoryInput struct {
	ID    string `json:"id"`
	Key   string `json:"key"` // optional on create — server can slugify from label
	Label string `json:"label"`
	Kind  string `json:"kind"`
	Sort  int    `json:"sort"`
}

type MonthAmount struct {
	ID        string      `json:"id"`
	Month     string      `json:"month"`
	LineID    string      `json:"lineId"`
	Amount    money.Money `json:"amount"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type AmountInput struct {
	Amount money.Money `json:"amount"`
}

type CreditCard struct {
	ID           string      `json:"id"`
	Name         string      `json:"name"`
	Limit        money.Money `json:"limit"`
	Used         money.Money `json:"used"`
	DueDay       int         `json:"dueDay"`
	StatementDay int         `json:"statementDay"`
	MinPay       money.Money `json:"minPay"`
	PayMode      string      `json:"payMode"`
	Active       bool        `json:"active"`
	InterestRate *float64    `json:"interestRate"`
	Lender       string      `json:"lender"`
	AutoPay      bool        `json:"autoPay"`
	AutoPaySince string      `json:"-"`
	CreatedAt    time.Time   `json:"createdAt"`
	UpdatedAt    time.Time   `json:"updatedAt"`
}

type CreditCardInput struct {
	ID           string       `json:"id"`
	Name         string       `json:"name"`
	Limit        money.Money  `json:"limit"`
	Used         money.Money  `json:"used"`
	DueDay       int          `json:"dueDay"`
	StatementDay int          `json:"statementDay"`
	MinPay       money.Money  `json:"minPay"`
	PayMode      string       `json:"payMode"`
	Active       bool         `json:"active"`
	InterestRate Opt[float64] `json:"interestRate"`
	Lender       Opt[string]  `json:"lender"`
	AutoPay      Opt[bool]    `json:"autoPay"`
}

type CreditCardEvent struct {
	ID            string       `json:"id"`
	CreditCardID  string       `json:"creditCardId"`
	EventType     string       `json:"eventType"`
	EffectiveDate string       `json:"effectiveDate"`
	BillingMonth  string       `json:"billingMonth"`
	Amount        money.Money  `json:"amount"`
	PayMode       string       `json:"payMode"`
	UsedAfter     *money.Money `json:"usedAfter"`
	Note          string       `json:"note"`
	CreatedAt     time.Time    `json:"createdAt"`
	UpdatedAt     time.Time    `json:"updatedAt"`
}

type CreditCardEventInput struct {
	ID            string      `json:"id"`
	CreditCardID  string      `json:"creditCardId"`
	EventType     string      `json:"eventType"`
	EffectiveDate string      `json:"effectiveDate"`
	BillingMonth  string      `json:"billingMonth"`
	Amount        money.Money `json:"amount"`
	PayMode       string      `json:"payMode"`
	Note          string      `json:"note"`
}

type CreditCardEventResult struct {
	Event CreditCardEvent `json:"event"`
	Card  CreditCard      `json:"card"`
}

type Subscription struct {
	ID           string      `json:"id"`
	Name         string      `json:"name"`
	Amount       money.Money `json:"amount"`
	Cadence      string      `json:"cadence"`
	CustomDays   *int        `json:"customDays"`
	NextDue      string      `json:"nextDue"`
	Active       bool        `json:"active"`
	AutoPay      bool        `json:"autoPay"`
	AutoPaySince string      `json:"-"`
	AppTag       string      `json:"appTag"`
	PaidVia      string      `json:"paidVia"`
	CreatedAt    time.Time   `json:"createdAt"`
	UpdatedAt    time.Time   `json:"updatedAt"`
}

type SubscriptionInput struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Amount     money.Money `json:"amount"`
	Cadence    string      `json:"cadence"`
	CustomDays Opt[int]    `json:"customDays"`
	NextDue    string      `json:"nextDue"`
	Active     bool        `json:"active"`
	AutoPay    Opt[bool]   `json:"autoPay"`
	AppTag     Opt[string] `json:"appTag"`
	PaidVia    Opt[string] `json:"paidVia"`
}

type SubscriptionPayment struct {
	ID             string      `json:"id"`
	SubscriptionID string      `json:"subscriptionId"`
	PaidOn         string      `json:"paidOn"`
	Amount         money.Money `json:"amount"`
	PeriodStart    string      `json:"periodStart"`
	Note           string      `json:"note"`
	CreatedAt      time.Time   `json:"createdAt"`
	UpdatedAt      time.Time   `json:"updatedAt"`
}

type SubscriptionPaymentInput struct {
	PaidOn string      `json:"paidOn"`
	Amount money.Money `json:"amount"`
	Note   string      `json:"note"`
}

type SubscriptionPaymentResult struct {
	Payment      SubscriptionPayment `json:"payment"`
	Subscription Subscription        `json:"subscription"`
}

type Scenario struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Pinned    bool      `json:"pinned"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type ScenarioInput struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Pinned bool   `json:"pinned"`
}

type Placement struct {
	ScenarioID   string    `json:"scenarioId"`
	CommitmentID string    `json:"commitmentId"`
	Month        string    `json:"month"`
	CreatedAt    time.Time `json:"createdAt"`
}

type PlacementInput struct {
	ScenarioID   string `json:"scenarioId"`
	CommitmentID string `json:"commitmentId"`
	Month        string `json:"month"`
}

type Spend struct {
	ID        string      `json:"id"`
	SpentOn   string      `json:"spentOn"`
	LineID    *string     `json:"lineId"`
	Amount    money.Money `json:"amount"`
	Note      string      `json:"note"`
	AppTag    string      `json:"appTag"`
	PaidVia   string      `json:"paidVia"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type SpendInput struct {
	ID      string      `json:"id"`
	SpentOn string      `json:"spentOn"`
	LineID  *string     `json:"lineId"`
	Amount  money.Money `json:"amount"`
	Note    string      `json:"note"`
	AppTag  string      `json:"appTag"`
	PaidVia string      `json:"paidVia"`
}

type Book struct {
	Positions            []Position            `json:"positions"`
	Savings              []SavingsAccount      `json:"savings"`
	WealthEvents         []WealthEvent         `json:"wealthEvents"`
	WealthTimeline       WealthTimeline        `json:"wealthTimeline"`
	Retirement           []Retirement          `json:"retirement"`
	Liabilities          []Liability           `json:"liabilities"`
	LiabilityEvents      []LiabilityEvent      `json:"liabilityEvents"`
	Commitments          []Commitment          `json:"commitments"`
	Categories           []LineCategory        `json:"categories"`
	Lines                []Line                `json:"lines"`
	Overrides            []MonthAmount         `json:"overrides"`
	Paid                 []MonthAmount         `json:"paid"`
	Actuals              []MonthAmount         `json:"actuals,omitempty"` // legacy alias; prefer Paid
	CreditCards          []CreditCard          `json:"creditCards"`
	CreditCardEvents     []CreditCardEvent     `json:"creditCardEvents"`
	Subscriptions        []Subscription        `json:"subscriptions"`
	SubscriptionPayments []SubscriptionPayment `json:"subscriptionPayments"`
	Scenarios            []Scenario            `json:"scenarios"`
	Placements           []Placement           `json:"placements"`
	Spends               []Spend               `json:"spends"`
	PinnedScenarioID     *string               `json:"pinnedScenarioId"`
}

type ImportBook struct {
	Positions            []PositionInput            `json:"positions"`
	Retirement           []RetirementInput          `json:"retirement"`
	Liabilities          []LiabilityInput           `json:"liabilities"`
	LiabilityEvents      []LiabilityEventInput      `json:"liabilityEvents"`
	Commitments          []CommitmentInput          `json:"commitments"`
	Lines                []LineInput                `json:"lines"`
	Overrides            []monthImport              `json:"overrides"`
	Paid                 []monthImport              `json:"paid"`
	Actuals              []monthImport              `json:"actuals"` // legacy import alias
	CreditCards          []CreditCardInput          `json:"creditCards"`
	CreditCardEvents     []CreditCardEventInput     `json:"creditCardEvents"`
	Subscriptions        []SubscriptionInput        `json:"subscriptions"`
	SubscriptionPayments []SubscriptionPaymentInput `json:"subscriptionPayments"`
	Scenarios            []ScenarioInput            `json:"scenarios"`
	Placements           []PlacementInput           `json:"placements"`
	Spends               []SpendInput               `json:"spends"`
	PinnedScenarioID     *string                    `json:"pinnedScenarioId"`
}

type monthImport struct {
	Month  string      `json:"month"`
	LineID string      `json:"lineId"`
	Amount money.Money `json:"amount"`
}

type BalanceEvent struct {
	ID             string       `json:"id"`
	EntityType     string       `json:"entityType"`
	EntityID       string       `json:"entityId"`
	Field          string       `json:"field"`
	Amount         money.Money  `json:"amount"`
	PreviousAmount *money.Money `json:"previousAmount"`
	RecordedAt     time.Time    `json:"recordedAt"`
	Source         string       `json:"source"`
}

type PeriodRollup struct {
	Period     string      `json:"period"`
	PeriodKind string      `json:"periodKind"`
	EntityType string      `json:"entityType"`
	EntityID   string      `json:"entityId"`
	Metric     string      `json:"metric"`
	Amount     money.Money `json:"amount"`
	UpdatedAt  time.Time   `json:"updatedAt"`
}

type Export struct {
	Book
	BalanceEvents []BalanceEvent `json:"balanceEvents"`
	PeriodRollups []PeriodRollup `json:"periodRollups"`
}

type ResetResult struct {
	Backup Export `json:"backup"`
	Book   Book   `json:"book"`
}

func emptyBook() Book {
	return Book{
		Positions:            []Position{},
		Savings:              []SavingsAccount{},
		WealthEvents:         []WealthEvent{},
		WealthTimeline:       WealthTimeline{Months: []WealthPoint{}, Years: []WealthPoint{}},
		Retirement:           []Retirement{},
		Liabilities:          []Liability{},
		LiabilityEvents:      []LiabilityEvent{},
		Commitments:          []Commitment{},
		Categories:           []LineCategory{},
		Lines:                []Line{},
		Overrides:            []MonthAmount{},
		Paid:                 []MonthAmount{},
		CreditCards:          []CreditCard{},
		CreditCardEvents:     []CreditCardEvent{},
		Subscriptions:        []Subscription{},
		SubscriptionPayments: []SubscriptionPayment{},
		Scenarios:            []Scenario{},
		Placements:           []Placement{},
		Spends:               []Spend{},
	}
}
