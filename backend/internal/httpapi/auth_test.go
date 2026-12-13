package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/money"
	"quack/server/internal/store"
)

type memUser struct {
	id           string
	email        string
	passwordHash *string
	authProvider string
	imported     bool
}

type memSession struct {
	tokenHash string
	userID    string
	expiresAt time.Time
}

type memBookMember struct {
	ownerUserID  string
	memberUserID string
	createdAt    time.Time
}

type memAuthStore struct {
	mu       sync.Mutex
	now      func() time.Time
	seq      int
	users    map[string]*memUser      // by id
	byEmail  map[string]string        // email -> id
	sessions map[string]memSession    // token_hash -> session
	lines    map[string][]store.Line
	members  map[string]memBookMember // member_user_id -> membership
}

func newMemAuthStore(now func() time.Time) *memAuthStore {
	return &memAuthStore{
		now:      now,
		users:    make(map[string]*memUser),
		byEmail:  make(map[string]string),
		sessions: make(map[string]memSession),
		lines:    make(map[string][]store.Line),
		members:  make(map[string]memBookMember),
	}
}

func (m *memAuthStore) nextID() string {
	m.seq++
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", m.seq)
}

func (m *memAuthStore) seedLegacyUser(email string, lines ...store.Line) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	id := m.nextID()
	m.users[id] = &memUser{id: id, email: email, passwordHash: nil, authProvider: "email"}
	m.byEmail[email] = id
	if len(lines) > 0 {
		m.lines[id] = append([]store.Line(nil), lines...)
	}
	return id
}

func (m *memAuthStore) RegisterUser(_ context.Context, email, passwordHash, tokenHash string, expiresAt time.Time) (store.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if existingID, ok := m.byEmail[email]; ok {
		u := m.users[existingID]
		if u.passwordHash != nil {
			return store.User{}, &store.Error{
				Status: http.StatusConflict,
				Msg:    "An account with this email already exists. Please sign in.",
			}
		}
		h := passwordHash
		u.passwordHash = &h
		u.authProvider = "email"
		m.sessions[tokenHash] = memSession{tokenHash: tokenHash, userID: u.id, expiresAt: expiresAt}
		return store.User{ID: u.id, Email: u.email}, nil
	}

	id := m.nextID()
	h := passwordHash
	m.users[id] = &memUser{id: id, email: email, passwordHash: &h, authProvider: "email"}
	m.byEmail[email] = id
	m.sessions[tokenHash] = memSession{tokenHash: tokenHash, userID: id, expiresAt: expiresAt}
	return store.User{ID: id, Email: email}, nil
}

func (m *memAuthStore) FindUserForLogin(_ context.Context, email string) (store.UserCredentials, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	id, ok := m.byEmail[email]
	if !ok {
		return store.UserCredentials{}, false, nil
	}
	u := m.users[id]
	var hashCopy *string
	if u.passwordHash != nil {
		v := *u.passwordHash
		hashCopy = &v
	}
	return store.UserCredentials{
		User:         store.User{ID: u.id, Email: u.email},
		PasswordHash: hashCopy,
	}, true, nil
}

func (m *memAuthStore) CreateSession(_ context.Context, userID, tokenHash string, expiresAt time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[tokenHash] = memSession{tokenHash: tokenHash, userID: userID, expiresAt: expiresAt}
	return nil
}

func (m *memAuthStore) SessionUser(_ context.Context, tokenHash string) (store.User, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	sess, ok := m.sessions[tokenHash]
	if !ok || !sess.expiresAt.After(m.now()) {
		return store.User{}, false, nil
	}
	u, ok := m.users[sess.userID]
	if !ok {
		return store.User{}, false, nil
	}
	return store.User{ID: u.id, Email: u.email}, true, nil
}

func (m *memAuthStore) DeleteSession(_ context.Context, tokenHash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, tokenHash)
	return nil
}

func (m *memAuthStore) DeleteUser(_ context.Context, userID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	u, ok := m.users[userID]
	if !ok {
		return &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
	}
	delete(m.byEmail, u.email)
	delete(m.users, userID)
	delete(m.lines, userID)
	// Simulate ON DELETE CASCADE on user_sessions and book_members.
	for tokHash, sess := range m.sessions {
		if sess.userID == userID {
			delete(m.sessions, tokHash)
		}
	}
	delete(m.members, userID)
	for memberID, bm := range m.members {
		if bm.ownerUserID == userID {
			delete(m.members, memberID)
		}
	}
	return nil
}

func (m *memAuthStore) ResolveBook(_ context.Context, user store.User) (store.BookInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if bm, ok := m.members[user.ID]; ok {
		if owner, ok := m.users[bm.ownerUserID]; ok {
			return store.BookInfo{
				OwnerID:    owner.id,
				OwnerEmail: owner.email,
				Role:       store.BookRoleMember,
			}, nil
		}
	}
	return store.BookInfo{
		OwnerID:    user.ID,
		OwnerEmail: user.Email,
		Role:       store.BookRoleOwner,
	}, nil
}

func (m *memAuthStore) GetSharing(_ context.Context, userID string) (store.SharingInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	out := store.SharingInfo{Members: []store.BookMember{}}
	if bm, ok := m.members[userID]; ok {
		if owner, ok := m.users[bm.ownerUserID]; ok {
			out.SharedBook = &store.SharedBookInfo{
				OwnerID:    owner.id,
				OwnerEmail: owner.email,
			}
			return out, nil
		}
	}
	for _, bm := range m.members {
		if bm.ownerUserID != userID {
			continue
		}
		u, ok := m.users[bm.memberUserID]
		if !ok {
			continue
		}
		out.Members = append(out.Members, store.BookMember{
			UserID:  u.id,
			Email:   u.email,
			AddedAt: bm.createdAt,
		})
	}
	sort.Slice(out.Members, func(i, j int) bool {
		if !out.Members[i].AddedAt.Equal(out.Members[j].AddedAt) {
			return out.Members[i].AddedAt.Before(out.Members[j].AddedAt)
		}
		return out.Members[i].UserID < out.Members[j].UserID
	})
	return out, nil
}

func (m *memAuthStore) AddBookMember(_ context.Context, ownerUserID, rawEmail string) (store.BookMember, error) {
	email, ok := store.NormalizeEmail(rawEmail)
	if !ok {
		return store.BookMember{}, &store.Error{Status: http.StatusBadRequest, Msg: "Enter a valid email."}
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	if _, isMember := m.members[ownerUserID]; isMember {
		return store.BookMember{}, &store.Error{Status: http.StatusForbidden, Msg: store.ErrOnlyOwnerCanAdd}
	}
	targetID, ok := m.byEmail[email]
	if !ok {
		return store.BookMember{}, &store.Error{Status: http.StatusNotFound, Msg: store.ErrMemberNotFound}
	}
	if targetID == ownerUserID {
		return store.BookMember{}, &store.Error{Status: http.StatusBadRequest, Msg: store.ErrAlreadyOwnBook}
	}
	if existing, isMember := m.members[targetID]; isMember {
		if existing.ownerUserID == ownerUserID {
			return store.BookMember{}, &store.Error{Status: http.StatusConflict, Msg: store.ErrAlreadyHasAccess}
		}
		return store.BookMember{}, &store.Error{Status: http.StatusConflict, Msg: store.ErrAlreadySharesAnotherBook}
	}
	for _, bm := range m.members {
		if bm.ownerUserID == targetID {
			return store.BookMember{}, &store.Error{Status: http.StatusConflict, Msg: store.ErrAlreadySharesAnotherBook}
		}
	}

	addedAt := m.now()
	m.members[targetID] = memBookMember{
		ownerUserID:  ownerUserID,
		memberUserID: targetID,
		createdAt:    addedAt,
	}
	return store.BookMember{
		UserID:  targetID,
		Email:   m.users[targetID].email,
		AddedAt: addedAt,
	}, nil
}

func (m *memAuthStore) RemoveBookMember(_ context.Context, ownerUserID, memberUserID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, isMember := m.members[ownerUserID]; isMember {
		return &store.Error{Status: http.StatusForbidden, Msg: store.ErrOnlyOwnerCanRemove}
	}
	if !store.ValidID(memberUserID) {
		return &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
	}
	bm, ok := m.members[memberUserID]
	if !ok || bm.ownerUserID != ownerUserID {
		return &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
	}
	delete(m.members, memberUserID)
	return nil
}

func (m *memAuthStore) LeaveSharedBook(_ context.Context, memberUserID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.members[memberUserID]; !ok {
		return &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
	}
	delete(m.members, memberUserID)
	return nil
}

func (m *memAuthStore) Import(ctx context.Context, userID string, book store.ImportBook) (store.Book, error) {
	m.mu.Lock()
	u, ok := m.users[userID]
	if !ok {
		m.mu.Unlock()
		return store.Book{}, &store.Error{Status: http.StatusNotFound, Msg: "Not found."}
	}
	if u.imported {
		m.mu.Unlock()
		return store.Book{}, &store.Error{Status: http.StatusConflict, Msg: "This book was already imported."}
	}
	u.imported = true
	now := m.now()
	for _, in := range book.Lines {
		m.lines[userID] = append(m.lines[userID], store.Line{
			ID:        m.nextID(),
			Group:     in.Group,
			Name:      in.Name,
			Amount:    in.Amount,
			Sort:      in.Sort,
			CreatedAt: now,
			UpdatedAt: now,
		})
	}
	m.mu.Unlock()
	return m.Books(ctx, userID)
}

func (m *memAuthStore) Books(_ context.Context, userID string) (store.Book, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	lines := append([]store.Line{}, m.lines[userID]...)
	return store.Book{
		Lines:           lines,
		Categories:      []store.LineCategory{},
		Positions:       []store.Position{},
		Retirement:      []store.Retirement{},
		Liabilities:     []store.Liability{},
		LiabilityEvents: []store.LiabilityEvent{},
		Commitments:     []store.Commitment{},
		Overrides:       []store.MonthAmount{},
		Actuals:         []store.MonthAmount{},
		CreditCards:     []store.CreditCard{},
		Scenarios:       []store.Scenario{},
		Placements:      []store.Placement{},
		Spends:          []store.Spend{},
	}, nil
}

func (m *memAuthStore) ResetBook(_ context.Context, _ string) (store.ResetResult, error) {
	return store.ResetResult{}, &store.Error{Status: http.StatusNotImplemented, Msg: "Not in mem test store."}
}

func (m *memAuthStore) Export(ctx context.Context, userID string) (store.Export, error) {
	book, err := m.Books(ctx, userID)
	if err != nil {
		return store.Export{}, err
	}
	return store.Export{
		Book:          book,
		BalanceEvents: []store.BalanceEvent{},
		PeriodRollups: []store.PeriodRollup{},
	}, nil
}

type testEnv struct {
	now     time.Time
	store   *memAuthStore
	limiter *rateLimiter
	router  http.Handler
}

func newTestEnv(t *testing.T, cost int, rateLimit int) *testEnv {
	t.Helper()
	env := &testEnv{
		now: time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC),
	}
	clock := func() time.Time { return env.now }
	env.store = newMemAuthStore(clock)
	if rateLimit <= 0 {
		rateLimit = 100
	}
	env.limiter = newRateLimiter(rateLimit, time.Minute, defaultAuthRateMaxEntries, clock)
	env.router = newRouter(&handler{
		auth:        env.store,
		store:       &testLineStore{mem: env.store},
		authLimiter: env.limiter,
		now:         clock,
		cost:        cost,
	})
	return env
}

func doJSON(t *testing.T, router http.Handler, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		switch v := body.(type) {
		case string:
			buf.WriteString(v)
		default:
			if err := json.NewEncoder(&buf).Encode(v); err != nil {
				t.Fatalf("encode body: %v", err)
			}
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.RemoteAddr = "198.51.100.10:12345"
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func decodeMap(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode JSON %q: %v", rec.Body.String(), err)
	}
	return out
}

func TestRegisterSuccessValidationAndBcryptCost12(t *testing.T) {
	// Exercise real production bcrypt cost 12.
	env := newTestEnv(t, store.BcryptCost, 100)

	// Invalid email
	rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "not-an-email", "password": "password123",
	}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid email status = %d, want 400", rec.Code)
	}

	// Short password (< 8 chars)
	rec = doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "alice@example.com", "password": "short7!",
	}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("short password status = %d, want 400", rec.Code)
	}

	// Password > 72 bytes (ASCII and multibyte)
	rec = doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "alice@example.com", "password": strings.Repeat("a", 73),
	}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("73-byte password status = %d, want 400", rec.Code)
	}
	rec = doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "alice@example.com", "password": strings.Repeat("🔒", 19),
	}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("76-byte multibyte password status = %d, want 400", rec.Code)
	}

	// Malformed JSON
	rec = doJSON(t, env.router, http.MethodPost, "/v1/auth/register", "{bad json", nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad json status = %d, want 400", rec.Code)
	}

	// Valid registration with untrimmed mixed-case email
	rec = doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email":    "  Alice@Example.COM ",
		"password": "correct horse battery staple",
	}, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("register status = %d, want 201; body=%s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", rec.Header().Get("Cache-Control"))
	}
	var res store.AuthResult
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
		t.Fatalf("decode auth result: %v", err)
	}
	if res.Token == "" || res.User.ID == "" || res.User.Email != "alice@example.com" {
		t.Fatalf("unexpected auth result: %+v", res)
	}

	// Verify bcrypt cost 12 and hashed session storage (not raw token).
	u := env.store.users[res.User.ID]
	if u == nil || u.passwordHash == nil {
		t.Fatalf("expected stored password hash")
	}
	cost, err := bcrypt.Cost([]byte(*u.passwordHash))
	if err != nil || cost != store.BcryptCost {
		t.Fatalf("bcrypt cost = %d (err=%v), want %d", cost, err, store.BcryptCost)
	}
	if _, rawStored := env.store.sessions[res.Token]; rawStored {
		t.Fatalf("raw session token must never be stored directly")
	}
	sess, ok := env.store.sessions[store.HashSessionToken(res.Token)]
	if !ok {
		t.Fatalf("expected SHA-256 hashed session token stored")
	}
	if !sess.expiresAt.Equal(env.now.Add(store.SessionDuration)) {
		t.Fatalf("session expiresAt = %v, want %v", sess.expiresAt, env.now.Add(store.SessionDuration))
	}

	// Token works immediately on protected /v1/me.
	meRec := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, map[string]string{
		"Authorization": "Bearer " + res.Token,
	})
	if meRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/me status = %d, want 200; body=%s", meRec.Code, meRec.Body.String())
	}
	meBody := decodeMap(t, meRec)
	if meBody["id"] != res.User.ID || meBody["email"] != "alice@example.com" {
		t.Fatalf("unexpected /v1/me body: %+v", meBody)
	}
	meBook, _ := meBody["book"].(map[string]any)
	if meBook["ownerId"] != res.User.ID || meBook["ownerEmail"] != "alice@example.com" || meBook["role"] != "owner" {
		t.Fatalf("unexpected /v1/me book: %+v", meBody["book"])
	}

	// Password of exact 72 bytes succeeds.
	rec72 := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "max72@example.com", "password": strings.Repeat("p", 72),
	}, nil)
	if rec72.Code != http.StatusCreated {
		t.Fatalf("72-byte password register status = %d, want 201", rec72.Code)
	}
}

func TestRegisterDuplicateConflict(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	rec1 := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "dup@example.com", "password": "password123",
	}, nil)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("first register status = %d, want 201", rec1.Code)
	}

	rec2 := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "  DUP@EXAMPLE.COM ", "password": "otherpassword123",
	}, nil)
	if rec2.Code != http.StatusConflict {
		t.Fatalf("duplicate register status = %d, want 409; body=%s", rec2.Code, rec2.Body.String())
	}
	body := decodeMap(t, rec2)
	want := "An account with this email already exists. Please sign in."
	if body["error"] != want {
		t.Fatalf("duplicate error = %q, want %q", body["error"], want)
	}
}

func TestLegacyAccountClaimPreservesExistingData(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	amt, _ := money.Parse("25000.00")
	legacyID := env.store.seedLegacyUser("sidharth@example.com", store.Line{
		ID:     "11111111-1111-4111-8111-111111111111",
		Group:  "miscellaneous",
		Name:   "Legacy Groceries",
		Amount: amt,
		Sort:   1,
	})

	// 1. Login before password setup -> 403 with password_setup_required code.
	loginBefore := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "Sidharth@Example.com", "password": "any-password",
	}, nil)
	if loginBefore.Code != http.StatusForbidden {
		t.Fatalf("legacy login status = %d, want 403; body=%s", loginBefore.Code, loginBefore.Body.String())
	}
	errBody := decodeMap(t, loginBefore)
	if errBody["code"] != "password_setup_required" {
		t.Fatalf("legacy login code = %v, want password_setup_required", errBody["code"])
	}
	wantErr := "This account needs a password set first. Switch to Create account with the same email to keep your existing data."
	if errBody["error"] != wantErr {
		t.Fatalf("legacy login error = %q, want %q", errBody["error"], wantErr)
	}

	// 2. Register with same email claims the legacy row atomically.
	claimRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "  SIDHARTH@example.com ", "password": "new-strong-password",
	}, nil)
	if claimRec.Code != http.StatusCreated {
		t.Fatalf("legacy register status = %d, want 201; body=%s", claimRec.Code, claimRec.Body.String())
	}
	var claimed store.AuthResult
	if err := json.Unmarshal(claimRec.Body.Bytes(), &claimed); err != nil {
		t.Fatalf("decode claim: %v", err)
	}
	if claimed.User.ID != legacyID {
		t.Fatalf("legacy claim changed user ID: got %s want %s", claimed.User.ID, legacyID)
	}

	// 3. Existing book data is preserved under the claimed account.
	booksRec := doJSON(t, env.router, http.MethodGet, "/v1/books", nil, map[string]string{
		"Authorization": "Bearer " + claimed.Token,
	})
	if booksRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/books status = %d, want 200", booksRec.Code)
	}
	var book store.Book
	if err := json.Unmarshal(booksRec.Body.Bytes(), &book); err != nil {
		t.Fatalf("decode book: %v", err)
	}
	if len(book.Lines) != 1 || book.Lines[0].Name != "Legacy Groceries" || book.Lines[0].Amount.String() != "25000.00" {
		t.Fatalf("legacy book data not preserved: %+v", book.Lines)
	}

	// 4. Re-registering the now-claimed account fails with 409.
	reReg := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "sidharth@example.com", "password": "another-password",
	}, nil)
	if reReg.Code != http.StatusConflict {
		t.Fatalf("re-register after claim status = %d, want 409", reReg.Code)
	}

	// 5. Logging in with the newly set password returns 200 OK.
	loginAfter := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "sidharth@example.com", "password": "new-strong-password",
	}, nil)
	if loginAfter.Code != http.StatusOK {
		t.Fatalf("login after claim status = %d, want 200; body=%s", loginAfter.Code, loginAfter.Body.String())
	}
}

func TestLoginSuccessAndFailureCases(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	regRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "bob@example.com", "password": "super-secret-password",
	}, nil)
	if regRec.Code != http.StatusCreated {
		t.Fatalf("register status = %d", regRec.Code)
	}

	// Correct credentials (case-insensitive email)
	okRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "  BOB@Example.com ", "password": "super-secret-password",
	}, nil)
	if okRec.Code != http.StatusOK {
		t.Fatalf("login status = %d, want 200; body=%s", okRec.Code, okRec.Body.String())
	}
	var authRes store.AuthResult
	if err := json.Unmarshal(okRec.Body.Bytes(), &authRes); err != nil {
		t.Fatalf("decode login: %v", err)
	}
	if authRes.Token == "" || authRes.User.Email != "bob@example.com" {
		t.Fatalf("unexpected login result: %+v", authRes)
	}

	// Wrong password, unknown email, invalid email, >72-byte password -> all 401 with exact message.
	badCases := []struct {
		name     string
		email    string
		password string
	}{
		{"wrong password", "bob@example.com", "wrong-password"},
		{"unknown email", "nobody@example.com", "super-secret-password"},
		{"invalid email", "not-an-email", "super-secret-password"},
		{"over 72 bytes", "bob@example.com", strings.Repeat("z", 80)},
	}
	for _, tc := range badCases {
		rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
			"email": tc.email, "password": tc.password,
		}, nil)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s: status = %d, want 401; body=%s", tc.name, rec.Code, rec.Body.String())
		}
		body := decodeMap(t, rec)
		if body["error"] != "Invalid email or password" {
			t.Fatalf("%s: error = %q, want %q", tc.name, body["error"], "Invalid email or password")
		}
	}
}

func TestProtectedRoutesRejectMissingExpiredAndXQuackEmail(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	// Health stays public.
	healthRec := doJSON(t, env.router, http.MethodGet, "/v1/health", nil, nil)
	if healthRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/health status = %d, want 200", healthRec.Code)
	}

	// Register a real user so even an existing email in X-Quack-Email is tested.
	regRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "carol@example.com", "password": "password1234",
	}, nil)
	if regRec.Code != http.StatusCreated {
		t.Fatalf("register status = %d", regRec.Code)
	}
	var regRes store.AuthResult
	_ = json.Unmarshal(regRec.Body.Bytes(), &regRes)

	protectedRoutes := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/v1/me"},
		{http.MethodDelete, "/v1/me"},
		{http.MethodGet, "/v1/sharing"},
		{http.MethodPost, "/v1/sharing/members"},
		{http.MethodDelete, "/v1/sharing/members/00000000-0000-4000-8000-000000000001"},
		{http.MethodDelete, "/v1/sharing/membership"},
		{http.MethodGet, "/v1/books"},
		{http.MethodGet, "/v1/export"},
		{http.MethodPost, "/v1/import"},
		{http.MethodPost, "/v1/lines"},
		{http.MethodPost, "/v1/liabilities"},
	}

	badHeaders := []struct {
		name    string
		headers map[string]string
	}{
		{"no header", nil},
		{"legacy X-Quack-Email only", map[string]string{"X-Quack-Email": "carol@example.com"}},
		{"invalid bearer token", map[string]string{"Authorization": "Bearer totally-bogus-token"}},
		{"empty bearer token", map[string]string{"Authorization": "Bearer "}},
		{"wrong auth scheme", map[string]string{"Authorization": "Basic dXNlcjpwYXNz"}},
		{"whitespace in token", map[string]string{"Authorization": "Bearer tok with spaces"}},
	}

	for _, route := range protectedRoutes {
		for _, bh := range badHeaders {
			rec := doJSON(t, env.router, route.method, route.path, nil, bh.headers)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s %s (%s): status = %d, want 401; body=%s", route.method, route.path, bh.name, rec.Code, rec.Body.String())
			}
			body := decodeMap(t, rec)
			if body["error"] != "Unauthorized" {
				t.Fatalf("%s %s (%s): error = %q, want %q", route.method, route.path, bh.name, body["error"], "Unauthorized")
			}
		}
	}

	// Expired session returns 401 Unauthorized.
	env.now = env.now.Add(store.SessionDuration + time.Second)
	expRec := doJSON(t, env.router, http.MethodGet, "/v1/books", nil, map[string]string{
		"Authorization": "Bearer " + regRes.Token,
	})
	if expRec.Code != http.StatusUnauthorized {
		t.Fatalf("expired token status = %d, want 401", expRec.Code)
	}
	if decodeMap(t, expRec)["error"] != "Unauthorized" {
		t.Fatalf("expired token error = %q, want Unauthorized", expRec.Body.String())
	}
}

func TestLogoutRevokesOnlyMatchingSession(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	regRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "dave@example.com", "password": "password1234",
	}, nil)
	var sess1 store.AuthResult
	_ = json.Unmarshal(regRec.Body.Bytes(), &sess1)

	loginRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "dave@example.com", "password": "password1234",
	}, nil)
	var sess2 store.AuthResult
	_ = json.Unmarshal(loginRec.Body.Bytes(), &sess2)

	// Logout sess1 -> 204 No Content.
	logoutRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/logout", nil, map[string]string{
		"Authorization": "Bearer " + sess1.Token,
	})
	if logoutRec.Code != http.StatusNoContent {
		t.Fatalf("logout status = %d, want 204", logoutRec.Code)
	}

	// sess1 is revoked -> 401.
	revokedRec := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, map[string]string{
		"Authorization": "Bearer " + sess1.Token,
	})
	if revokedRec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked token status = %d, want 401", revokedRec.Code)
	}

	// sess2 still works -> 200.
	activeRec := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, map[string]string{
		"Authorization": "Bearer " + sess2.Token,
	})
	if activeRec.Code != http.StatusOK {
		t.Fatalf("second session status = %d, want 200", activeRec.Code)
	}

	// Logout without token or with already-revoked token -> still 204 No Content.
	if rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/logout", nil, nil); rec.Code != http.StatusNoContent {
		t.Fatalf("logout without header status = %d, want 204", rec.Code)
	}
	if rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/logout", nil, map[string]string{
		"Authorization": "Bearer " + sess1.Token,
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("idempotent logout status = %d, want 204", rec.Code)
	}
}

func TestDeleteMeCascadesAllUserSessions(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	// User 1 gets two sessions; User 2 gets one session.
	u1Reg := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "eve@example.com", "password": "password1234",
	}, nil)
	var u1s1 store.AuthResult
	_ = json.Unmarshal(u1Reg.Body.Bytes(), &u1s1)

	u1Login := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "eve@example.com", "password": "password1234",
	}, nil)
	var u1s2 store.AuthResult
	_ = json.Unmarshal(u1Login.Body.Bytes(), &u1s2)

	u2Reg := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "frank@example.com", "password": "password1234",
	}, nil)
	var u2s1 store.AuthResult
	_ = json.Unmarshal(u2Reg.Body.Bytes(), &u2s1)

	// DELETE /v1/me for User 1.
	delRec := doJSON(t, env.router, http.MethodDelete, "/v1/me", nil, map[string]string{
		"Authorization": "Bearer " + u1s1.Token,
	})
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("DELETE /v1/me status = %d, want 204", delRec.Code)
	}

	// Both of User 1's sessions are gone and return 401.
	for i, tok := range []string{u1s1.Token, u1s2.Token} {
		rec := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, map[string]string{
			"Authorization": "Bearer " + tok,
		})
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("user 1 session %d after deleteMe: status = %d, want 401", i+1, rec.Code)
		}
	}
	if len(env.store.sessions) != 1 {
		t.Fatalf("expected only user 2's session remaining, got %d", len(env.store.sessions))
	}

	// User 2 is unaffected.
	u2Me := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, map[string]string{
		"Authorization": "Bearer " + u2s1.Token,
	})
	if u2Me.Code != http.StatusOK {
		t.Fatalf("user 2 /v1/me status = %d, want 200", u2Me.Code)
	}
}

func TestNoPasswordHashOrSessionsLeakedInResponsesOrExport(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	regRec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email": "grace@example.com", "password": "password1234",
	}, nil)
	var authRes store.AuthResult
	_ = json.Unmarshal(regRec.Body.Bytes(), &authRes)

	storedHash := *env.store.users[authRes.User.ID].passwordHash
	tokenHash := store.HashSessionToken(authRes.Token)
	authHdr := map[string]string{"Authorization": "Bearer " + authRes.Token}

	// Create a line so book/export are non-empty.
	lineRec := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Groceries", "amount": 1000, "sort": 1,
	}, authHdr)
	if lineRec.Code != http.StatusCreated {
		t.Fatalf("create line status = %d; body=%s", lineRec.Code, lineRec.Body.String())
	}

	for _, path := range []string{"/v1/me", "/v1/sharing", "/v1/books", "/v1/export"} {
		rec := doJSON(t, env.router, http.MethodGet, path, nil, authHdr)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d", path, rec.Code)
		}
		raw := rec.Body.String()
		for _, forbidden := range []string{
			"password_hash",
			"passwordHash",
			"user_sessions",
			"userSessions",
			"token_hash",
			"tokenHash",
			storedHash,
			authRes.Token,
			tokenHash,
		} {
			if strings.Contains(raw, forbidden) {
				t.Fatalf("GET %s leaked sensitive string %q", path, forbidden)
			}
		}
	}
}

func TestCORSHeadersAllowAuthorizationAndContentType(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)

	for _, path := range []string{"/v1/auth/login", "/v1/auth/register", "/v1/books"} {
		rec := doJSON(t, env.router, http.MethodOptions, path, nil, nil)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("OPTIONS %s status = %d, want 204", path, rec.Code)
		}
		allowHeaders := rec.Header().Get("Access-Control-Allow-Headers")
		if !strings.Contains(allowHeaders, "Authorization") || !strings.Contains(allowHeaders, "Content-Type") {
			t.Fatalf("OPTIONS %s Access-Control-Allow-Headers = %q, want Authorization and Content-Type", path, allowHeaders)
		}
		if strings.Contains(allowHeaders, "X-Quack-Email") {
			t.Fatalf("OPTIONS %s should not advertise removed X-Quack-Email header: %q", path, allowHeaders)
		}
	}
}

func TestAuthRateLimitingAndBoundedEntries(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 3)
	env.limiter.maxEntries = 5

	ip1 := map[string]string{"X-Forwarded-For": "203.0.113.10"}
	ip2 := map[string]string{"X-Forwarded-For": "203.0.113.11"}

	// Preflight OPTIONS should not count against rate limit.
	for i := 0; i < 5; i++ {
		if rec := doJSON(t, env.router, http.MethodOptions, "/v1/auth/login", nil, ip1); rec.Code != http.StatusNoContent {
			t.Fatalf("OPTIONS status = %d", rec.Code)
		}
	}

	// First 3 attempts from ip1 pass through to auth handler (401 on unknown email).
	for i := 0; i < 3; i++ {
		rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
			"email": "unknown@example.com", "password": "password123",
		}, ip1)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d, want 401", i+1, rec.Code)
		}
	}

	// 4th attempt from ip1 hits 429 on both login and register.
	for _, path := range []string{"/v1/auth/login", "/v1/auth/register"} {
		rec := doJSON(t, env.router, http.MethodPost, path, map[string]string{
			"email": "unknown@example.com", "password": "password123",
		}, ip1)
		if rec.Code != http.StatusTooManyRequests {
			t.Fatalf("rate-limited %s status = %d, want 429; body=%s", path, rec.Code, rec.Body.String())
		}
		wantErr := "Too many attempts. Please try again in a minute."
		if decodeMap(t, rec)["error"] != wantErr {
			t.Fatalf("rate-limit error = %q, want %q", rec.Body.String(), wantErr)
		}
		if rec.Header().Get("Retry-After") == "" {
			t.Fatalf("expected Retry-After header on 429")
		}
	}

	// Different IP is unaffected.
	recOther := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "unknown@example.com", "password": "password123",
	}, ip2)
	if recOther.Code != http.StatusUnauthorized {
		t.Fatalf("different IP status = %d, want 401", recOther.Code)
	}

	// Advancing clock by 1 minute resets the window for ip1.
	env.now = env.now.Add(time.Minute)
	recReset := doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
		"email": "unknown@example.com", "password": "password123",
	}, ip1)
	if recReset.Code != http.StatusUnauthorized {
		t.Fatalf("after window reset status = %d, want 401", recReset.Code)
	}

	// Bounded memory: flooding 50 unique IPs never exceeds maxEntries (5).
	for i := 0; i < 50; i++ {
		hdr := map[string]string{"X-Forwarded-For": fmt.Sprintf("198.51.100.%d", i+1)}
		doJSON(t, env.router, http.MethodPost, "/v1/auth/login", map[string]string{
			"email": "unknown@example.com", "password": "password123",
		}, hdr)
	}
	env.limiter.mu.Lock()
	nEntries := len(env.limiter.entries)
	env.limiter.mu.Unlock()
	if nEntries > 5 {
		t.Fatalf("rate limiter map size = %d, exceeds maxEntries 5", nEntries)
	}
}
