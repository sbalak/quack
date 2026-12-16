// Package httpapi is the HTTP edge of the API.
//
// GET /v1/health and /v1/auth/* are public (register and login are rate-limited).
// Every other /v1 route runs authenticate first:
// Authorization: Bearer <token> -> SHA-256 lookup in user_sessions -> users.id
// plus effective book owner resolution (shared book owner if member, else caller) on the context.
// Book-data routes use the effective shared-book owner id when the caller is a member.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"quack/server/internal/database"
	"quack/server/internal/money"
	"quack/server/internal/plan"
	"quack/server/internal/store"
)

type Deps struct {
	Pool *database.Pool
}

type authStore interface {
	RegisterUser(ctx context.Context, email, passwordHash, tokenHash string, expiresAt time.Time) (store.User, error)
	FindUserForLogin(ctx context.Context, email string) (store.UserCredentials, bool, error)
	CreateSession(ctx context.Context, userID, tokenHash string, expiresAt time.Time) error
	SessionUser(ctx context.Context, tokenHash string) (store.User, bool, error)
	DeleteSession(ctx context.Context, tokenHash string) error
	DeleteUser(ctx context.Context, userID string) error
	ResolveBook(ctx context.Context, user store.User) (store.BookInfo, error)
	GetSharing(ctx context.Context, userID string) (store.SharingInfo, error)
	AddBookMember(ctx context.Context, ownerUserID, targetEmail string) (store.BookMember, error)
	RemoveBookMember(ctx context.Context, ownerUserID, memberUserID string) error
	LeaveSharedBook(ctx context.Context, memberUserID string) error
	Books(ctx context.Context, userID string) (store.Book, error)
	Export(ctx context.Context, userID string) (store.Export, error)
	Import(ctx context.Context, userID string, book store.ImportBook) (store.Book, error)
	ResetBook(ctx context.Context, userID string) (store.ResetResult, error)
}

var _ authStore = (*store.Store)(nil)

type handler struct {
	pool          *database.Pool
	store         routeStore
	auth          authStore
	authLimiter   *rateLimiter
	now           func() time.Time
	cost          int
	dummyHashOnce sync.Once
	dummyHash     []byte
}

func (h *handler) clock() time.Time {
	if h != nil && h.now != nil {
		return h.now()
	}
	return time.Now()
}

func New(deps Deps) http.Handler {
	st := store.New(deps.Pool)
	h := &handler{
		pool:        deps.Pool,
		store:       st,
		auth:        st,
		authLimiter: newRateLimiter(defaultAuthRateLimit, defaultAuthRateWindow, defaultAuthRateMaxEntries, nil),
		now:         time.Now,
		cost:        store.BcryptCost,
	}
	return newRouter(h)
}

func newRouter(h *handler) http.Handler {
	if h.authLimiter == nil {
		h.authLimiter = newRateLimiter(defaultAuthRateLimit, defaultAuthRateWindow, defaultAuthRateMaxEntries, h.now)
	}
	r := chi.NewRouter()
	r.Use(recoverJSON, cors)
	r.NotFound(func(w http.ResponseWriter, r *http.Request) { writeError(w, http.StatusNotFound, "Not found.") })
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
	})
	r.Route("/v1", func(r chi.Router) {
		r.Get("/health", h.health) // no auth; safe to open in a browser
		r.With(h.authLimiter.middleware).Post("/auth/register", h.register)
		r.With(h.authLimiter.middleware).Post("/auth/login", h.login)
		r.Post("/auth/logout", h.logout)

		r.Group(func(r chi.Router) {
			r.Use(h.authenticate)
			r.Get("/me", h.me)
			r.Delete("/me", h.deleteMe)

			r.Get("/sharing", h.sharing)
			r.Post("/sharing/members", h.addMember)
			r.Delete("/sharing/members/{userId}", h.removeMember)
			r.Delete("/sharing/membership", h.leaveSharedBook)

			r.Get("/export", h.export)
			r.Get("/books", h.books)
			r.Post("/books/reset", h.resetBook)
			r.Post("/import", h.importBook)

			r.Post("/positions", handleCreate(h, h.store.CreatePosition))
			r.Put("/positions/{id}", handleUpdate(h, h.store.UpdatePosition))
			r.Delete("/positions/{id}", handleDelete(h, h.store.DeletePosition))
			r.Post("/positions/{id}/events", h.createPositionEvent)

			r.Post("/savings", handleCreate(h, h.store.CreateSavings))
			r.Put("/savings/{id}", handleUpdate(h, h.store.UpdateSavings))
			r.Delete("/savings/{id}", handleDelete(h, h.store.DeleteSavings))
			r.Post("/savings/{id}/events", h.createSavingsEvent)

			r.Post("/retirement", handleCreate(h, h.store.CreateRetirement))
			r.Put("/retirement/{id}", handleUpdate(h, h.store.UpdateRetirement))
			r.Delete("/retirement/{id}", handleDelete(h, h.store.DeleteRetirement))

			r.Post("/liabilities", handleCreate(h, h.store.CreateLiability))
			r.Put("/liabilities/{id}", handleUpdate(h, h.store.UpdateLiability))
			r.Delete("/liabilities/{id}", handleDelete(h, h.store.DeleteLiability))
			r.Post("/liabilities/{id}/events", h.createLiabilityEvent)
			r.Delete("/liabilities/{id}/events/{eventId}", h.deleteLiabilityEvent)

			r.Post("/commitments", handleCreate(h, h.store.CreateCommitment))
			r.Put("/commitments/{id}", handleUpdate(h, h.store.UpdateCommitment))
			r.Delete("/commitments/{id}", handleDelete(h, h.store.DeleteCommitment))

			r.Post("/lines", handleCreate(h, h.store.CreateLine))
			r.Put("/lines/{id}", handleUpdate(h, h.store.UpdateLine))
			r.Delete("/lines/{id}", handleDelete(h, h.store.DeleteLine))

			r.Post("/categories", handleCreate(h, h.store.CreateCategory))
			r.Put("/categories/{id}", handleUpdate(h, h.store.UpdateCategory))
			r.Delete("/categories/{id}", handleDelete(h, h.store.DeleteCategory))
			r.Put("/lines/{id}/overrides/{month}", h.setOverride)
			r.Delete("/lines/{id}/overrides/{month}", h.clearOverride)
			r.Put("/lines/{id}/actuals/{month}", h.setActual)
			r.Delete("/lines/{id}/actuals/{month}", h.clearActual)
			r.Post("/lines/{id}/actuals/{month}/from-logged", h.fromLogged)
			r.Put("/lines/{id}/paid/{month}", h.setPaid)
			r.Delete("/lines/{id}/paid/{month}", h.clearPaid)
			r.Post("/lines/{id}/paid/{month}/from-logged", h.fromLoggedPaid)

			r.Post("/credit-cards", handleCreate(h, h.store.CreateCard))
			r.Put("/credit-cards/{id}", handleUpdate(h, h.store.UpdateCard))
			r.Delete("/credit-cards/{id}", handleDelete(h, h.store.DeleteCard))
			r.Post("/credit-cards/{id}/events", h.createCardEvent)
			r.Delete("/credit-cards/{id}/events/{eventId}", h.deleteCardEvent)

			r.Post("/subscriptions", handleCreate(h, h.store.CreateSubscription))
			r.Put("/subscriptions/{id}", handleUpdate(h, h.store.UpdateSubscription))
			r.Delete("/subscriptions/{id}", handleDelete(h, h.store.DeleteSubscription))
			r.Post("/subscriptions/{id}/payments", h.markSubscriptionPaid)
			r.Delete("/subscriptions/{id}/payments/{paymentId}", h.deleteSubscriptionPayment)

			r.Post("/scenarios", handleCreate(h, h.store.CreateScenario))
			r.Put("/scenarios/{id}", handleUpdate(h, h.store.UpdateScenario))
			r.Delete("/scenarios/{id}", handleDelete(h, h.store.DeleteScenario))
			r.Post("/scenarios/{id}/pin", h.pinScenario)
			r.Put("/scenarios/{id}/placements", h.replacePlacements)

			r.Post("/spends", handleCreate(h, h.store.CreateSpend))
			r.Patch("/spends/{id}", handleUpdate(h, h.store.UpdateSpend))
			r.Delete("/spends/{id}", handleDelete(h, h.store.DeleteSpend))
		})
	})
	return r
}

// health does not require a token. The body is {"ok":true} when SQL Server answers.
func (h *handler) health(w http.ResponseWriter, r *http.Request) {
	if h.pool != nil {
		ctx, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		if err := h.pool.PingContext(ctx); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false})
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type meResponse struct {
	ID    string         `json:"id"`
	Email string         `json:"email"`
	Book  store.BookInfo `json:"book"`
}

func (h *handler) me(w http.ResponseWriter, r *http.Request) {
	user := currentUser(r.Context())
	writeJSON(w, http.StatusOK, meResponse{
		ID:    user.ID,
		Email: user.Email,
		Book:  currentBook(r.Context()),
	})
}

func (h *handler) deleteMe(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.DeleteUser(r.Context(), currentUser(r.Context()).ID); err != nil {
		writeStoreErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) export(w http.ResponseWriter, r *http.Request) {
	out, err := h.auth.Export(r.Context(), bookOwnerID(r.Context()))
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) books(w http.ResponseWriter, r *http.Request) {
	out, err := h.auth.Books(r.Context(), bookOwnerID(r.Context()))
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) resetBook(w http.ResponseWriter, r *http.Request) {
	if currentBook(r.Context()).Role != store.BookRoleOwner {
		writeError(w, http.StatusForbidden, store.ErrOnlyOwnerCanReset)
		return
	}
	out, err := h.auth.ResetBook(r.Context(), bookOwnerID(r.Context()))
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) importBook(w http.ResponseWriter, r *http.Request) {
	var body store.ImportBook
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.auth.Import(r.Context(), bookOwnerID(r.Context()), body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) pinScenario(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	out, err := h.store.PinScenario(r.Context(), bookOwnerID(r.Context()), id)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) replacePlacements(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body struct {
		Placements []store.PlacementInput `json:"placements"`
	}
	if !h.decode(w, r, &body) {
		return
	}
	if body.Placements == nil {
		body.Placements = []store.PlacementInput{}
	}
	rows, err := h.store.ReplacePlacements(r.Context(), bookOwnerID(r.Context()), id, body.Placements)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"placements": rows})
}

func (h *handler) setOverride(w http.ResponseWriter, r *http.Request) {
	h.putMonth(w, r, h.store.SetOverride)
}
func (h *handler) setActual(w http.ResponseWriter, r *http.Request) {
	h.putMonth(w, r, h.store.SetActual)
}
func (h *handler) setPaid(w http.ResponseWriter, r *http.Request) {
	h.putMonth(w, r, h.store.SetPaid)
}

func (h *handler) putMonth(w http.ResponseWriter, r *http.Request, fn func(context.Context, string, string, string, money.Money) (store.MonthAmount, error)) {
	id, month, ok := h.lineMonth(w, r)
	if !ok {
		return
	}
	var body store.AmountInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := fn(r.Context(), bookOwnerID(r.Context()), id, month, body.Amount)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) clearOverride(w http.ResponseWriter, r *http.Request) {
	h.deleteMonth(w, r, h.store.ClearOverride)
}
func (h *handler) clearActual(w http.ResponseWriter, r *http.Request) {
	h.deleteMonth(w, r, h.store.ClearActual)
}
func (h *handler) clearPaid(w http.ResponseWriter, r *http.Request) {
	h.deleteMonth(w, r, h.store.ClearPaid)
}

func (h *handler) deleteMonth(w http.ResponseWriter, r *http.Request, fn func(context.Context, string, string, string) error) {
	id, month, ok := h.lineMonth(w, r)
	if !ok {
		return
	}
	if err := fn(r.Context(), bookOwnerID(r.Context()), id, month); err != nil {
		writeStoreErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) fromLogged(w http.ResponseWriter, r *http.Request) {
	id, month, ok := h.lineMonth(w, r)
	if !ok {
		return
	}
	out, err := h.store.UseLoggedAsActual(r.Context(), bookOwnerID(r.Context()), id, month)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) fromLoggedPaid(w http.ResponseWriter, r *http.Request) {
	id, month, ok := h.lineMonth(w, r)
	if !ok {
		return
	}
	out, err := h.store.UseLoggedAsPaid(r.Context(), bookOwnerID(r.Context()), id, month)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *handler) createCardEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body store.CreditCardEventInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.store.CreateCardEvent(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *handler) deleteCardEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	eventID := chi.URLParam(r, "eventId")
	if !store.ValidID(eventID) {
		writeError(w, http.StatusNotFound, "Not found.")
		return
	}
	card, err := h.store.DeleteCardEvent(r.Context(), bookOwnerID(r.Context()), id, eventID)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, card)
}

func (h *handler) markSubscriptionPaid(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body store.SubscriptionPaymentInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.store.MarkSubscriptionPaid(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *handler) deleteSubscriptionPayment(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	paymentID := chi.URLParam(r, "paymentId")
	if !store.ValidID(paymentID) {
		writeError(w, http.StatusNotFound, "Not found.")
		return
	}
	sub, err := h.store.DeleteSubscriptionPayment(r.Context(), bookOwnerID(r.Context()), id, paymentID)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

func (h *handler) createPositionEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body store.WealthEventInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.store.CreatePositionEvent(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *handler) createSavingsEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body store.WealthEventInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.store.CreateSavingsEvent(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *handler) createLiabilityEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body store.LiabilityEventInput
	if !h.decode(w, r, &body) {
		return
	}
	out, err := h.store.CreateLiabilityEvent(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *handler) deleteLiabilityEvent(w http.ResponseWriter, r *http.Request) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	eventID := chi.URLParam(r, "eventId")
	if !store.ValidID(eventID) {
		writeError(w, http.StatusNotFound, "Not found.")
		return
	}
	loan, err := h.store.DeleteLiabilityEvent(r.Context(), bookOwnerID(r.Context()), id, eventID)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"liability": loan})
}

func handleCreate[In any, Out any](h *handler, fn func(context.Context, string, In) (Out, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		create(h, w, r, fn)
	}
}

func handleUpdate[In any, Out any](h *handler, fn func(context.Context, string, string, In) (Out, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		update(h, w, r, fn)
	}
}

func handleDelete(h *handler, fn func(context.Context, string, string) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		remove(h, w, r, fn)
	}
}

func create[In any, Out any](h *handler, w http.ResponseWriter, r *http.Request, fn func(context.Context, string, In) (Out, error)) {
	var body In
	if !h.decode(w, r, &body) {
		return
	}
	out, err := fn(r.Context(), bookOwnerID(r.Context()), body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func update[In any, Out any](h *handler, w http.ResponseWriter, r *http.Request, fn func(context.Context, string, string, In) (Out, error)) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	var body In
	if !h.decode(w, r, &body) {
		return
	}
	out, err := fn(r.Context(), bookOwnerID(r.Context()), id, body)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func remove(h *handler, w http.ResponseWriter, r *http.Request, fn func(context.Context, string, string) error) {
	id, ok := h.pathID(w, r)
	if !ok {
		return
	}
	if err := fn(r.Context(), bookOwnerID(r.Context()), id); err != nil {
		writeStoreErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) pathID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := chi.URLParam(r, "id")
	if !store.ValidID(id) {
		writeError(w, http.StatusNotFound, "Not found.")
		return "", false
	}
	return id, true
}

func (h *handler) lineMonth(w http.ResponseWriter, r *http.Request) (string, string, bool) {
	id, ok := h.pathID(w, r)
	if !ok {
		return "", "", false
	}
	month := chi.URLParam(r, "month")
	if err := plan.ParseMonth(month); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return "", "", false
	}
	return id, month, true
}

func (h *handler) decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		var parse *money.ParseError
		if errors.As(err, &parse) {
			writeError(w, http.StatusBadRequest, parse.Error())
			return false
		}
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, "Request is too large.")
			return false
		}
		writeError(w, http.StatusBadRequest, "Invalid JSON.")
		return false
	}
	return true
}

type ctxKey struct{}
type bookCtxKey struct{}

func withUser(ctx context.Context, user store.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, user)
}

func currentUser(ctx context.Context) store.User {
	user, _ := ctx.Value(ctxKey{}).(store.User)
	return user
}

func withBook(ctx context.Context, book store.BookInfo) context.Context {
	return context.WithValue(ctx, bookCtxKey{}, book)
}

func currentBook(ctx context.Context) store.BookInfo {
	book, _ := ctx.Value(bookCtxKey{}).(store.BookInfo)
	return book
}

func bookOwnerID(ctx context.Context) string {
	if id := currentBook(ctx).OwnerID; id != "" {
		return id
	}
	return currentUser(ctx).ID
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func writeStoreErr(w http.ResponseWriter, err error) {
	var se *store.Error
	if errors.As(err, &se) {
		if se.Code != "" {
			writeJSON(w, se.Status, map[string]string{"error": se.Msg, "code": se.Code})
			return
		}
		writeError(w, se.Status, se.Msg)
		return
	}
	slog.Error("request failed", "err", err)
	writeError(w, http.StatusInternalServerError, "Something went wrong.")
}

func recoverJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if recovered := recover(); recovered != nil {
				slog.Error("panic", "err", recovered)
				writeError(w, http.StatusInternalServerError, "Something went wrong.")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Max-Age", "86400")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
