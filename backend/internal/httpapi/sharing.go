package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"quack/server/internal/store"
)

func (h *handler) sharing(w http.ResponseWriter, r *http.Request) {
	info, err := h.auth.GetSharing(r.Context(), currentUser(r.Context()).ID)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (h *handler) addMember(w http.ResponseWriter, r *http.Request) {
	if currentBook(r.Context()).Role != store.BookRoleOwner {
		writeError(w, http.StatusForbidden, store.ErrOnlyOwnerCanAdd)
		return
	}
	var body struct {
		Email string `json:"email"`
	}
	if !h.decode(w, r, &body) {
		return
	}
	email, ok := store.NormalizeEmail(body.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "Enter a valid email.")
		return
	}
	caller := currentUser(r.Context())
	if email == caller.Email {
		writeError(w, http.StatusBadRequest, store.ErrAlreadyOwnBook)
		return
	}
	member, err := h.auth.AddBookMember(r.Context(), caller.ID, email)
	if err != nil {
		writeStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, member)
}

func (h *handler) removeMember(w http.ResponseWriter, r *http.Request) {
	if currentBook(r.Context()).Role != store.BookRoleOwner {
		writeError(w, http.StatusForbidden, store.ErrOnlyOwnerCanRemove)
		return
	}
	memberID := chi.URLParam(r, "userId")
	if !store.ValidID(memberID) {
		writeError(w, http.StatusNotFound, "Not found.")
		return
	}
	if err := h.auth.RemoveBookMember(r.Context(), currentUser(r.Context()).ID, memberID); err != nil {
		writeStoreErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) leaveSharedBook(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.LeaveSharedBook(r.Context(), currentUser(r.Context()).ID); err != nil {
		writeStoreErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
