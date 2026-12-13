package httpapi

import (
	"log/slog"
	"net/http"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/store"
)

type credentialsRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *handler) bcryptCost() int {
	if h.cost > 0 {
		return h.cost
	}
	return store.BcryptCost
}

func (h *handler) dummyCompare(password string) {
	h.dummyHashOnce.Do(func() {
		hash, err := bcrypt.GenerateFromPassword([]byte("quack-dummy-timing-password"), h.bcryptCost())
		if err == nil {
			h.dummyHash = hash
		}
	})
	if len(h.dummyHash) > 0 {
		_ = bcrypt.CompareHashAndPassword(h.dummyHash, []byte(password))
	}
}

func (h *handler) register(w http.ResponseWriter, r *http.Request) {
	var body credentialsRequest
	if !h.decode(w, r, &body) {
		return
	}
	email, ok := store.NormalizeEmail(body.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "Enter a valid email.")
		return
	}
	if err := store.ValidatePassword(body.Password); err != nil {
		writeStoreErr(w, err)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), h.bcryptCost())
	if err != nil {
		slog.Error("hash password", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong.")
		return
	}
	token, tokenHash, err := store.GenerateSessionToken()
	if err != nil {
		slog.Error("generate session token", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong.")
		return
	}
	expiresAt := h.clock().Add(store.SessionDuration)
	user, err := h.auth.RegisterUser(r.Context(), email, string(hash), tokenHash, expiresAt)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, store.AuthResult{
		Token: token,
		User:  store.AuthUser{ID: user.ID, Email: user.Email},
	})
}

func (h *handler) login(w http.ResponseWriter, r *http.Request) {
	var body credentialsRequest
	if !h.decode(w, r, &body) {
		return
	}
	email, ok := store.NormalizeEmail(body.Email)
	if !ok {
		h.dummyCompare(body.Password)
		writeError(w, http.StatusUnauthorized, "Invalid email or password")
		return
	}
	creds, found, err := h.auth.FindUserForLogin(r.Context(), email)
	if err != nil {
		slog.Error("find user for login", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong.")
		return
	}
	if !found {
		h.dummyCompare(body.Password)
		writeError(w, http.StatusUnauthorized, "Invalid email or password")
		return
	}
	if creds.PasswordHash == nil || *creds.PasswordHash == "" {
		writeJSON(w, http.StatusForbidden, map[string]string{
			"error": "This account needs a password set first. Switch to Create account with the same email to keep your existing data.",
			"code":  "password_setup_required",
		})
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(*creds.PasswordHash), []byte(body.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "Invalid email or password")
		return
	}
	token, tokenHash, err := store.GenerateSessionToken()
	if err != nil {
		slog.Error("generate session token", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong.")
		return
	}
	expiresAt := h.clock().Add(store.SessionDuration)
	if err := h.auth.CreateSession(r.Context(), creds.User.ID, tokenHash, expiresAt); err != nil {
		slog.Error("create session", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, store.AuthResult{
		Token: token,
		User:  store.AuthUser{ID: creds.User.ID, Email: creds.User.Email},
	})
}

func (h *handler) logout(w http.ResponseWriter, r *http.Request) {
	if token, ok := bearerToken(r); ok {
		if err := h.auth.DeleteSession(r.Context(), store.HashSessionToken(token)); err != nil {
			slog.Error("delete session", "err", err)
			writeError(w, http.StatusInternalServerError, "Something went wrong.")
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		token, ok := bearerToken(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "Unauthorized")
			return
		}
		user, valid, err := h.auth.SessionUser(r.Context(), store.HashSessionToken(token))
		if err != nil {
			slog.Error("session lookup", "err", err)
			writeError(w, http.StatusInternalServerError, "Something went wrong.")
			return
		}
		if !valid {
			writeError(w, http.StatusUnauthorized, "Unauthorized")
			return
		}
		book, err := h.auth.ResolveBook(r.Context(), user)
		if err != nil {
			slog.Error("book owner lookup", "err", err)
			writeError(w, http.StatusInternalServerError, "Something went wrong.")
			return
		}
		ctx := withUser(r.Context(), user)
		ctx = withBook(ctx, book)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func bearerToken(r *http.Request) (string, bool) {
	header := strings.TrimSpace(r.Header.Get("Authorization"))
	if header == "" {
		return "", false
	}
	scheme, rest, ok := strings.Cut(header, " ")
	if !ok || !strings.EqualFold(scheme, "bearer") {
		return "", false
	}
	token := strings.TrimSpace(rest)
	if token == "" || strings.ContainsAny(token, " \t\r\n") {
		return "", false
	}
	return token, true
}
