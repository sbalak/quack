package httpapi

import (
	"context"
	"net/http"

	"quack/server/internal/money"
	"quack/server/internal/store"
)

// testLineStore implements routeStore for in-memory HTTP tests (line CRUD only).
type testLineStore struct {
	mem *memAuthStore
}

func (t *testLineStore) memNotImpl() error {
	return &store.Error{Status: http.StatusNotImplemented, Msg: "Not in mem test store."}
}

func (t *testLineStore) CreateLine(_ context.Context, userID string, in store.LineInput) (store.Line, error) {
	return t.mem.memCreateLine(userID, in)
}
func (t *testLineStore) UpdateLine(_ context.Context, userID, id string, in store.LineInput) (store.Line, error) {
	return t.mem.memUpdateLine(userID, id, in)
}
func (t *testLineStore) DeleteLine(_ context.Context, userID, id string) error {
	return t.mem.memDeleteLine(userID, id)
}

func (t *testLineStore) CreateCategory(context.Context, string, store.LineCategoryInput) (store.LineCategory, error) {
	return store.LineCategory{}, t.memNotImpl()
}
func (t *testLineStore) UpdateCategory(context.Context, string, string, store.LineCategoryInput) (store.LineCategory, error) {
	return store.LineCategory{}, t.memNotImpl()
}
func (t *testLineStore) DeleteCategory(context.Context, string, string) error { return t.memNotImpl() }

func (t *testLineStore) CreatePosition(context.Context, string, store.PositionInput) (store.Position, error) {
	return store.Position{}, t.memNotImpl()
}
func (t *testLineStore) UpdatePosition(context.Context, string, string, store.PositionInput) (store.Position, error) {
	return store.Position{}, t.memNotImpl()
}
func (t *testLineStore) DeletePosition(context.Context, string, string) error { return t.memNotImpl() }
func (t *testLineStore) CreatePositionEvent(context.Context, string, string, store.WealthEventInput) (store.PositionEventResult, error) {
	return store.PositionEventResult{}, t.memNotImpl()
}
func (t *testLineStore) CreateSavings(context.Context, string, store.SavingsInput) (store.SavingsAccount, error) {
	return store.SavingsAccount{}, t.memNotImpl()
}
func (t *testLineStore) UpdateSavings(context.Context, string, string, store.SavingsInput) (store.SavingsAccount, error) {
	return store.SavingsAccount{}, t.memNotImpl()
}
func (t *testLineStore) DeleteSavings(context.Context, string, string) error { return t.memNotImpl() }
func (t *testLineStore) CreateSavingsEvent(context.Context, string, string, store.WealthEventInput) (store.SavingsEventResult, error) {
	return store.SavingsEventResult{}, t.memNotImpl()
}

func (t *testLineStore) CreateRetirement(context.Context, string, store.RetirementInput) (store.Retirement, error) {
	return store.Retirement{}, t.memNotImpl()
}
func (t *testLineStore) UpdateRetirement(context.Context, string, string, store.RetirementInput) (store.Retirement, error) {
	return store.Retirement{}, t.memNotImpl()
}
func (t *testLineStore) DeleteRetirement(context.Context, string, string) error {
	return t.memNotImpl()
}

func (t *testLineStore) CreateLiability(context.Context, string, store.LiabilityInput) (store.Liability, error) {
	return store.Liability{}, t.memNotImpl()
}
func (t *testLineStore) UpdateLiability(context.Context, string, string, store.LiabilityInput) (store.Liability, error) {
	return store.Liability{}, t.memNotImpl()
}
func (t *testLineStore) DeleteLiability(context.Context, string, string) error { return t.memNotImpl() }
func (t *testLineStore) CreateLiabilityEvent(context.Context, string, string, store.LiabilityEventInput) (store.LiabilityEventResult, error) {
	return store.LiabilityEventResult{}, t.memNotImpl()
}
func (t *testLineStore) DeleteLiabilityEvent(context.Context, string, string, string) (store.Liability, error) {
	return store.Liability{}, t.memNotImpl()
}

func (t *testLineStore) CreateCommitment(context.Context, string, store.CommitmentInput) (store.Commitment, error) {
	return store.Commitment{}, t.memNotImpl()
}
func (t *testLineStore) UpdateCommitment(context.Context, string, string, store.CommitmentInput) (store.Commitment, error) {
	return store.Commitment{}, t.memNotImpl()
}
func (t *testLineStore) DeleteCommitment(context.Context, string, string) error {
	return t.memNotImpl()
}

func (t *testLineStore) CreateCard(context.Context, string, store.CreditCardInput) (store.CreditCard, error) {
	return store.CreditCard{}, t.memNotImpl()
}
func (t *testLineStore) UpdateCard(context.Context, string, string, store.CreditCardInput) (store.CreditCard, error) {
	return store.CreditCard{}, t.memNotImpl()
}
func (t *testLineStore) DeleteCard(context.Context, string, string) error { return t.memNotImpl() }
func (t *testLineStore) CreateCardEvent(context.Context, string, string, store.CreditCardEventInput) (store.CreditCardEventResult, error) {
	return store.CreditCardEventResult{}, t.memNotImpl()
}
func (t *testLineStore) DeleteCardEvent(context.Context, string, string, string) (store.CreditCard, error) {
	return store.CreditCard{}, t.memNotImpl()
}

func (t *testLineStore) CreateSubscription(context.Context, string, store.SubscriptionInput) (store.Subscription, error) {
	return store.Subscription{}, t.memNotImpl()
}
func (t *testLineStore) UpdateSubscription(context.Context, string, string, store.SubscriptionInput) (store.Subscription, error) {
	return store.Subscription{}, t.memNotImpl()
}
func (t *testLineStore) DeleteSubscription(context.Context, string, string) error {
	return t.memNotImpl()
}
func (t *testLineStore) MarkSubscriptionPaid(context.Context, string, string, store.SubscriptionPaymentInput) (store.SubscriptionPaymentResult, error) {
	return store.SubscriptionPaymentResult{}, t.memNotImpl()
}
func (t *testLineStore) DeleteSubscriptionPayment(context.Context, string, string, string) (store.Subscription, error) {
	return store.Subscription{}, t.memNotImpl()
}

func (t *testLineStore) CreateScenario(context.Context, string, store.ScenarioInput) (store.Scenario, error) {
	return store.Scenario{}, t.memNotImpl()
}
func (t *testLineStore) UpdateScenario(context.Context, string, string, store.ScenarioInput) (store.Scenario, error) {
	return store.Scenario{}, t.memNotImpl()
}
func (t *testLineStore) DeleteScenario(context.Context, string, string) error { return t.memNotImpl() }
func (t *testLineStore) PinScenario(context.Context, string, string) (store.Scenario, error) {
	return store.Scenario{}, t.memNotImpl()
}
func (t *testLineStore) ReplacePlacements(context.Context, string, string, []store.PlacementInput) ([]store.Placement, error) {
	return nil, t.memNotImpl()
}

func (t *testLineStore) CreateSpend(context.Context, string, store.SpendInput) (store.Spend, error) {
	return store.Spend{}, t.memNotImpl()
}
func (t *testLineStore) UpdateSpend(context.Context, string, string, store.SpendInput) (store.Spend, error) {
	return store.Spend{}, t.memNotImpl()
}
func (t *testLineStore) DeleteSpend(context.Context, string, string) error { return t.memNotImpl() }

func (t *testLineStore) SetOverride(context.Context, string, string, string, money.Money) (store.MonthAmount, error) {
	return store.MonthAmount{}, t.memNotImpl()
}
func (t *testLineStore) ClearOverride(context.Context, string, string, string) error {
	return t.memNotImpl()
}
func (t *testLineStore) SetActual(context.Context, string, string, string, money.Money) (store.MonthAmount, error) {
	return store.MonthAmount{}, t.memNotImpl()
}
func (t *testLineStore) ClearActual(context.Context, string, string, string) error {
	return t.memNotImpl()
}
func (t *testLineStore) SetPaid(context.Context, string, string, string, money.Money) (store.MonthAmount, error) {
	return store.MonthAmount{}, t.memNotImpl()
}
func (t *testLineStore) ClearPaid(context.Context, string, string, string) error {
	return t.memNotImpl()
}
func (t *testLineStore) UseLoggedAsActual(context.Context, string, string, string) (store.MonthAmount, error) {
	return store.MonthAmount{}, t.memNotImpl()
}
func (t *testLineStore) UseLoggedAsPaid(context.Context, string, string, string) (store.MonthAmount, error) {
	return store.MonthAmount{}, t.memNotImpl()
}

func (m *memAuthStore) memCreateLine(userID string, in store.LineInput) (store.Line, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	line := store.Line{
		ID:        m.nextID(),
		Group:     in.Group,
		Name:      in.Name,
		Amount:    in.Amount,
		Sort:      in.Sort,
		CreatedAt: now,
		UpdatedAt: now,
	}
	m.lines[userID] = append(m.lines[userID], line)
	return line, nil
}

func (m *memAuthStore) memUpdateLine(userID, id string, in store.LineInput) (store.Line, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := m.lines[userID]
	for i := range list {
		if list[i].ID == id {
			list[i].Name = in.Name
			list[i].Group = in.Group
			list[i].Amount = in.Amount
			list[i].Sort = in.Sort
			list[i].UpdatedAt = m.now()
			m.lines[userID] = list
			return list[i], nil
		}
	}
	return store.Line{}, &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
}

func (m *memAuthStore) memDeleteLine(userID, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := m.lines[userID]
	for i := range list {
		if list[i].ID == id {
			m.lines[userID] = append(list[:i], list[i+1:]...)
			return nil
		}
	}
	return &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
}
