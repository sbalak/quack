package httpapi

import (
	"context"

	"quack/server/internal/money"
	"quack/server/internal/store"
)

// routeStore backs authenticated book-mutation handlers (/v1/lines, /v1/spends, …).
type routeStore interface {
	CreatePosition(ctx context.Context, userID string, in store.PositionInput) (store.Position, error)
	UpdatePosition(ctx context.Context, userID, id string, in store.PositionInput) (store.Position, error)
	DeletePosition(ctx context.Context, userID, id string) error
	CreatePositionEvent(ctx context.Context, userID, positionID string, in store.WealthEventInput) (store.PositionEventResult, error)

	CreateSavings(ctx context.Context, userID string, in store.SavingsInput) (store.SavingsAccount, error)
	UpdateSavings(ctx context.Context, userID, id string, in store.SavingsInput) (store.SavingsAccount, error)
	DeleteSavings(ctx context.Context, userID, id string) error
	CreateSavingsEvent(ctx context.Context, userID, savingsID string, in store.WealthEventInput) (store.SavingsEventResult, error)

	CreateRetirement(ctx context.Context, userID string, in store.RetirementInput) (store.Retirement, error)
	UpdateRetirement(ctx context.Context, userID, id string, in store.RetirementInput) (store.Retirement, error)
	DeleteRetirement(ctx context.Context, userID, id string) error

	CreateLiability(ctx context.Context, userID string, in store.LiabilityInput) (store.Liability, error)
	UpdateLiability(ctx context.Context, userID, id string, in store.LiabilityInput) (store.Liability, error)
	DeleteLiability(ctx context.Context, userID, id string) error
	CreateLiabilityEvent(ctx context.Context, userID, liabilityID string, in store.LiabilityEventInput) (store.LiabilityEventResult, error)
	DeleteLiabilityEvent(ctx context.Context, userID, liabilityID, eventID string) (store.Liability, error)

	CreateCommitment(ctx context.Context, userID string, in store.CommitmentInput) (store.Commitment, error)
	UpdateCommitment(ctx context.Context, userID, id string, in store.CommitmentInput) (store.Commitment, error)
	DeleteCommitment(ctx context.Context, userID, id string) error

	CreateLine(ctx context.Context, userID string, in store.LineInput) (store.Line, error)
	UpdateLine(ctx context.Context, userID, id string, in store.LineInput) (store.Line, error)
	DeleteLine(ctx context.Context, userID, id string) error

	CreateCategory(ctx context.Context, userID string, in store.LineCategoryInput) (store.LineCategory, error)
	UpdateCategory(ctx context.Context, userID, id string, in store.LineCategoryInput) (store.LineCategory, error)
	DeleteCategory(ctx context.Context, userID, id string) error

	CreateCard(ctx context.Context, userID string, in store.CreditCardInput) (store.CreditCard, error)
	UpdateCard(ctx context.Context, userID, id string, in store.CreditCardInput) (store.CreditCard, error)
	DeleteCard(ctx context.Context, userID, id string) error
	CreateCardEvent(ctx context.Context, userID, cardID string, in store.CreditCardEventInput) (store.CreditCardEventResult, error)
	DeleteCardEvent(ctx context.Context, userID, cardID, eventID string) (store.CreditCard, error)

	CreateSubscription(ctx context.Context, userID string, in store.SubscriptionInput) (store.Subscription, error)
	UpdateSubscription(ctx context.Context, userID, id string, in store.SubscriptionInput) (store.Subscription, error)
	DeleteSubscription(ctx context.Context, userID, id string) error
	MarkSubscriptionPaid(ctx context.Context, userID, id string, in store.SubscriptionPaymentInput) (store.SubscriptionPaymentResult, error)
	DeleteSubscriptionPayment(ctx context.Context, userID, subscriptionID, paymentID string) (store.Subscription, error)

	CreateScenario(ctx context.Context, userID string, in store.ScenarioInput) (store.Scenario, error)
	UpdateScenario(ctx context.Context, userID, id string, in store.ScenarioInput) (store.Scenario, error)
	DeleteScenario(ctx context.Context, userID, id string) error
	PinScenario(ctx context.Context, userID, id string) (store.Scenario, error)
	ReplacePlacements(ctx context.Context, userID, scenarioID string, items []store.PlacementInput) ([]store.Placement, error)

	CreateSpend(ctx context.Context, userID string, in store.SpendInput) (store.Spend, error)
	UpdateSpend(ctx context.Context, userID, id string, in store.SpendInput) (store.Spend, error)
	DeleteSpend(ctx context.Context, userID, id string) error

	SetOverride(ctx context.Context, userID, lineID, month string, amount money.Money) (store.MonthAmount, error)
	ClearOverride(ctx context.Context, userID, lineID, month string) error
	SetActual(ctx context.Context, userID, lineID, month string, amount money.Money) (store.MonthAmount, error)
	ClearActual(ctx context.Context, userID, lineID, month string) error
	SetPaid(ctx context.Context, userID, lineID, month string, amount money.Money) (store.MonthAmount, error)
	ClearPaid(ctx context.Context, userID, lineID, month string) error
	UseLoggedAsActual(ctx context.Context, userID, lineID, month string) (store.MonthAmount, error)
	UseLoggedAsPaid(ctx context.Context, userID, lineID, month string) (store.MonthAmount, error)
}

var _ routeStore = (*store.Store)(nil)
