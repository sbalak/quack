package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/store"
)

func registerUser(t *testing.T, env *testEnv, email string) (store.AuthResult, map[string]string) {
	t.Helper()
	rec := doJSON(t, env.router, http.MethodPost, "/v1/auth/register", map[string]string{
		"email":    email,
		"password": "password1234",
	}, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("register %s status = %d, want 201; body=%s", email, rec.Code, rec.Body.String())
	}
	var res store.AuthResult
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
		t.Fatalf("decode register %s: %v", email, err)
	}
	return res, map[string]string{"Authorization": "Bearer " + res.Token}
}

func TestResolveBookOwnerVsMember(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	owner, ownerHdr := registerUser(t, env, "sidharth@example.com")
	wife, wifeHdr := registerUser(t, env, "wife@example.com")

	// Before sharing: both resolve to themselves as owner.
	ownerInfo, err := env.store.ResolveBook(context.Background(), store.User{ID: owner.User.ID, Email: owner.User.Email})
	if err != nil {
		t.Fatalf("ResolveBook owner: %v", err)
	}
	if ownerInfo.OwnerID != owner.User.ID || ownerInfo.OwnerEmail != owner.User.Email || ownerInfo.Role != store.BookRoleOwner {
		t.Fatalf("owner ResolveBook = %+v", ownerInfo)
	}

	wifeBefore, err := env.store.ResolveBook(context.Background(), store.User{ID: wife.User.ID, Email: wife.User.Email})
	if err != nil {
		t.Fatalf("ResolveBook wife before: %v", err)
	}
	if wifeBefore.OwnerID != wife.User.ID || wifeBefore.OwnerEmail != wife.User.Email || wifeBefore.Role != store.BookRoleOwner {
		t.Fatalf("wife before ResolveBook = %+v", wifeBefore)
	}

	// Owner adds wife.
	addRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{
		"email": "  WIFE@Example.COM ",
	}, ownerHdr)
	if addRec.Code != http.StatusCreated {
		t.Fatalf("add member status = %d, want 201; body=%s", addRec.Code, addRec.Body.String())
	}

	// After sharing: wife resolves to owner as member.
	wifeAfter, err := env.store.ResolveBook(context.Background(), store.User{ID: wife.User.ID, Email: wife.User.Email})
	if err != nil {
		t.Fatalf("ResolveBook wife after: %v", err)
	}
	if wifeAfter.OwnerID != owner.User.ID || wifeAfter.OwnerEmail != owner.User.Email || wifeAfter.Role != store.BookRoleMember {
		t.Fatalf("wife after ResolveBook = %+v", wifeAfter)
	}

	// Verify GET /v1/me contract for both owner and member.
	ownerMe := decodeMap(t, doJSON(t, env.router, http.MethodGet, "/v1/me", nil, ownerHdr))
	ownerBook, _ := ownerMe["book"].(map[string]any)
	if ownerMe["id"] != owner.User.ID || ownerMe["email"] != "sidharth@example.com" ||
		ownerBook["ownerId"] != owner.User.ID || ownerBook["ownerEmail"] != "sidharth@example.com" || ownerBook["role"] != "owner" {
		t.Fatalf("unexpected owner /v1/me: %+v", ownerMe)
	}

	wifeMe := decodeMap(t, doJSON(t, env.router, http.MethodGet, "/v1/me", nil, wifeHdr))
	wifeBook, _ := wifeMe["book"].(map[string]any)
	if wifeMe["id"] != wife.User.ID || wifeMe["email"] != "wife@example.com" ||
		wifeBook["ownerId"] != owner.User.ID || wifeBook["ownerEmail"] != "sidharth@example.com" || wifeBook["role"] != "member" {
		t.Fatalf("unexpected member /v1/me: %+v", wifeMe)
	}
}

func TestSharingEndpointsAndErrorStatuses(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	owner, ownerHdr := registerUser(t, env, "owner@example.com")
	member, memberHdr := registerUser(t, env, "member@example.com")
	otherOwner, otherOwnerHdr := registerUser(t, env, "other-owner@example.com")
	otherMember, _ := registerUser(t, env, "other-member@example.com")
	plainUser, _ := registerUser(t, env, "plain@example.com")

	// Initial GET /v1/sharing for owner -> empty members array, sharedBook null.
	rec := doJSON(t, env.router, http.MethodGet, "/v1/sharing", nil, ownerHdr)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /v1/sharing status = %d, want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"members":[]`) || !strings.Contains(rec.Body.String(), `"sharedBook":null`) {
		t.Fatalf("expected empty members array and null sharedBook, got %s", rec.Body.String())
	}

	// Owner calling DELETE /v1/sharing/membership -> 404.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/membership", nil, ownerHdr); r.Code != http.StatusNotFound {
		t.Fatalf("owner DELETE /v1/sharing/membership status = %d, want 404", r.Code)
	}

	// 400 malformed email & invalid JSON.
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", "{bad", ownerHdr); r.Code != http.StatusBadRequest {
		t.Fatalf("bad json status = %d, want 400", r.Code)
	}
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "not-an-email"}, ownerHdr); r.Code != http.StatusBadRequest {
		t.Fatalf("malformed email status = %d, want 400", r.Code)
	}

	// 400 own email.
	ownRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "  OWNER@example.com "}, ownerHdr)
	if ownRec.Code != http.StatusBadRequest {
		t.Fatalf("own email status = %d, want 400; body=%s", ownRec.Code, ownRec.Body.String())
	}
	if decodeMap(t, ownRec)["error"] != "You already own this book." {
		t.Fatalf("own email error = %q", ownRec.Body.String())
	}

	// 404 non-existent email.
	nfRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "ghost@example.com"}, ownerHdr)
	if nfRec.Code != http.StatusNotFound {
		t.Fatalf("missing user status = %d, want 404; body=%s", nfRec.Code, nfRec.Body.String())
	}
	if decodeMap(t, nfRec)["error"] != "No Quack account found for that email. Ask them to sign up first." {
		t.Fatalf("missing user error = %q", nfRec.Body.String())
	}

	// 201 add member.
	addRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "Member@Example.COM"}, ownerHdr)
	if addRec.Code != http.StatusCreated {
		t.Fatalf("add member status = %d, want 201; body=%s", addRec.Code, addRec.Body.String())
	}
	var added store.BookMember
	if err := json.Unmarshal(addRec.Body.Bytes(), &added); err != nil {
		t.Fatalf("decode added member: %v", err)
	}
	if added.UserID != member.User.ID || added.Email != "member@example.com" || added.AddedAt.IsZero() {
		t.Fatalf("unexpected added member: %+v", added)
	}

	// 409 already a member of this book.
	dupRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "member@example.com"}, ownerHdr)
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate member status = %d, want 409; body=%s", dupRec.Code, dupRec.Body.String())
	}
	if decodeMap(t, dupRec)["error"] != "This person already has access." {
		t.Fatalf("duplicate member error = %q", dupRec.Body.String())
	}

	// 409 target is already a member of a different owner's book.
	stealRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": "member@example.com"}, otherOwnerHdr)
	if stealRec.Code != http.StatusConflict {
		t.Fatalf("add member of another book status = %d, want 409; body=%s", stealRec.Code, stealRec.Body.String())
	}
	if decodeMap(t, stealRec)["error"] != "They already share another book." {
		t.Fatalf("add member of another book error = %q", stealRec.Body.String())
	}

	// 409 target is an owner who has members of their own.
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": otherMember.User.Email}, otherOwnerHdr); r.Code != http.StatusCreated {
		t.Fatalf("otherOwner add otherMember status = %d, want 201", r.Code)
	}
	ownerTargetRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": otherOwner.User.Email}, ownerHdr)
	if ownerTargetRec.Code != http.StatusConflict {
		t.Fatalf("add owner with members status = %d, want 409; body=%s", ownerTargetRec.Code, ownerTargetRec.Body.String())
	}
	if decodeMap(t, ownerTargetRec)["error"] != "They already share another book." {
		t.Fatalf("add owner with members error = %q", ownerTargetRec.Body.String())
	}

	// 403 caller is a member trying to add someone.
	for _, targetEmail := range []string{plainUser.User.Email, "ghost@example.com", "bad-email"} {
		forbidRec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": targetEmail}, memberHdr)
		if forbidRec.Code != http.StatusForbidden {
			t.Fatalf("member add (%s) status = %d, want 403; body=%s", targetEmail, forbidRec.Code, forbidRec.Body.String())
		}
		if decodeMap(t, forbidRec)["error"] != "Only the owner can add people." {
			t.Fatalf("member add error = %q", forbidRec.Body.String())
		}
	}

	// 403 caller is a member trying to remove someone.
	forbidDel := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/members/"+member.User.ID, nil, memberHdr)
	if forbidDel.Code != http.StatusForbidden {
		t.Fatalf("member DELETE /v1/sharing/members status = %d, want 403", forbidDel.Code)
	}

	// GET /v1/sharing for owner lists member; sharedBook is null.
	ownerShareRec := doJSON(t, env.router, http.MethodGet, "/v1/sharing", nil, ownerHdr)
	if ownerShareRec.Code != http.StatusOK {
		t.Fatalf("owner GET /v1/sharing status = %d", ownerShareRec.Code)
	}
	var ownerShare store.SharingInfo
	if err := json.Unmarshal(ownerShareRec.Body.Bytes(), &ownerShare); err != nil {
		t.Fatalf("decode owner sharing: %v", err)
	}
	if ownerShare.SharedBook != nil || len(ownerShare.Members) != 1 || ownerShare.Members[0].UserID != member.User.ID || ownerShare.Members[0].Email != "member@example.com" {
		t.Fatalf("unexpected owner sharing: %+v", ownerShare)
	}

	// GET /v1/sharing for member has empty members array and populated sharedBook.
	memberShareRec := doJSON(t, env.router, http.MethodGet, "/v1/sharing", nil, memberHdr)
	if memberShareRec.Code != http.StatusOK {
		t.Fatalf("member GET /v1/sharing status = %d", memberShareRec.Code)
	}
	if !strings.Contains(memberShareRec.Body.String(), `"members":[]`) {
		t.Fatalf("member GET /v1/sharing must return empty members array, got %s", memberShareRec.Body.String())
	}
	var memberShare store.SharingInfo
	if err := json.Unmarshal(memberShareRec.Body.Bytes(), &memberShare); err != nil {
		t.Fatalf("decode member sharing: %v", err)
	}
	if len(memberShare.Members) != 0 || memberShare.SharedBook == nil ||
		memberShare.SharedBook.OwnerID != owner.User.ID || memberShare.SharedBook.OwnerEmail != "owner@example.com" {
		t.Fatalf("unexpected member sharing: %+v", memberShare)
	}

	// DELETE /v1/sharing/members/{userId}: 404 for non-member UUID, invalid UUID, and owner's own ID.
	for _, badID := range []string{"not-a-uuid", plainUser.User.ID, owner.User.ID, otherMember.User.ID} {
		if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/members/"+badID, nil, ownerHdr); r.Code != http.StatusNotFound {
			t.Fatalf("DELETE /v1/sharing/members/%s status = %d, want 404", badID, r.Code)
		}
	}

	// Verify no secrets leaked in sharing responses.
	memberHash := *env.store.users[member.User.ID].passwordHash
	ownerHash := *env.store.users[owner.User.ID].passwordHash
	for _, raw := range []string{ownerShareRec.Body.String(), memberShareRec.Body.String(), addRec.Body.String()} {
		for _, forbidden := range []string{"password_hash", "passwordHash", memberHash, ownerHash} {
			if strings.Contains(raw, forbidden) {
				t.Fatalf("sharing response leaked %q", forbidden)
			}
		}
	}
}

func TestMemberReadsWritesExportsImportsOwnersBookAndSeparationOnRemoveOrLeave(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	_, ownerHdr := registerUser(t, env, "sidharth@example.com")
	wife, wifeHdr := registerUser(t, env, "wife@example.com")

	// Owner creates a line in owner's book.
	ownerLineRec := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Owner HDFC", "amount": 50000, "sort": 1,
	}, ownerHdr)
	if ownerLineRec.Code != http.StatusCreated {
		t.Fatalf("owner create line status = %d", ownerLineRec.Code)
	}
	var ownerLine store.Line
	_ = json.Unmarshal(ownerLineRec.Body.Bytes(), &ownerLine)

	// Wife creates a pre-existing personal line in her own book before joining.
	wifePersonalRec := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Wife Personal", "amount": 12000, "sort": 1,
	}, wifeHdr)
	if wifePersonalRec.Code != http.StatusCreated {
		t.Fatalf("wife create personal line status = %d", wifePersonalRec.Code)
	}

	// Owner adds wife to shared book.
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": wife.User.Email}, ownerHdr); r.Code != http.StatusCreated {
		t.Fatalf("add wife status = %d", r.Code)
	}

	// Wife reads /v1/books and sees Owner's line (not her hidden personal line).
	booksRec := doJSON(t, env.router, http.MethodGet, "/v1/books", nil, wifeHdr)
	if booksRec.Code != http.StatusOK {
		t.Fatalf("wife GET /v1/books status = %d", booksRec.Code)
	}
	var sharedBook store.Book
	_ = json.Unmarshal(booksRec.Body.Bytes(), &sharedBook)
	if len(sharedBook.Lines) != 1 || sharedBook.Lines[0].Name != "Owner HDFC" {
		t.Fatalf("expected wife to see Owner HDFC, got %+v", sharedBook.Lines)
	}

	// Wife updates Owner's line and creates a new line in Owner's book.
	updRec := doJSON(t, env.router, http.MethodPut, "/v1/lines/"+ownerLine.ID, map[string]any{
		"group": "miscellaneous", "name": "Owner HDFC Updated", "amount": 75000, "sort": 1,
	}, wifeHdr)
	if updRec.Code != http.StatusOK {
		t.Fatalf("wife PUT /v1/lines status = %d; body=%s", updRec.Code, updRec.Body.String())
	}

	jointRec := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Joint Savings", "amount": 30000, "sort": 2,
	}, wifeHdr)
	if jointRec.Code != http.StatusCreated {
		t.Fatalf("wife POST /v1/lines status = %d", jointRec.Code)
	}
	var jointLine store.Line
	_ = json.Unmarshal(jointRec.Body.Bytes(), &jointLine)

	// Wife exports -> gets Owner's book.
	expRec := doJSON(t, env.router, http.MethodGet, "/v1/export", nil, wifeHdr)
	if expRec.Code != http.StatusOK {
		t.Fatalf("wife GET /v1/export status = %d", expRec.Code)
	}
	var exp store.Export
	_ = json.Unmarshal(expRec.Body.Bytes(), &exp)
	if len(exp.Lines) != 2 {
		t.Fatalf("wife export lines = %d, want 2", len(exp.Lines))
	}

	// Wife imports -> imports into Owner's book (and second import conflicts on Owner's book).
	impRec := doJSON(t, env.router, http.MethodPost, "/v1/import", map[string]any{
		"lines": []map[string]any{
			{"id": "1", "group": "miscellaneous", "name": "Imported Line", "amount": 10000, "sort": 3},
		},
	}, wifeHdr)
	if impRec.Code != http.StatusOK {
		t.Fatalf("wife POST /v1/import status = %d; body=%s", impRec.Code, impRec.Body.String())
	}
	// Owner calling import now sees 409 because the shared book was already imported.
	impAgain := doJSON(t, env.router, http.MethodPost, "/v1/import", map[string]any{}, ownerHdr)
	if impAgain.Code != http.StatusConflict {
		t.Fatalf("owner second import status = %d, want 409", impAgain.Code)
	}

	// Owner sees all 3 lines (updated Owner HDFC, Joint Savings, Imported Line).
	var ownerView store.Book
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/books", nil, ownerHdr).Body.Bytes(), &ownerView)
	if len(ownerView.Lines) != 3 || ownerView.Lines[0].Name != "Owner HDFC Updated" {
		t.Fatalf("owner view = %+v", ownerView.Lines)
	}

	// Wife deletes Joint Savings -> removed from Owner's book.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/lines/"+jointLine.ID, nil, wifeHdr); r.Code != http.StatusNoContent {
		t.Fatalf("wife DELETE /v1/lines status = %d, want 204", r.Code)
	}

	// Owner removes wife -> 204.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/members/"+wife.User.ID, nil, ownerHdr); r.Code != http.StatusNoContent {
		t.Fatalf("remove member status = %d, want 204", r.Code)
	}
	// Removing again -> 404.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/members/"+wife.User.ID, nil, ownerHdr); r.Code != http.StatusNotFound {
		t.Fatalf("remove member again status = %d, want 404", r.Code)
	}

	// Wife immediately sees her own pre-existing personal line again, and role="owner".
	var wifeAfterRemove store.Book
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/books", nil, wifeHdr).Body.Bytes(), &wifeAfterRemove)
	if len(wifeAfterRemove.Lines) != 1 || wifeAfterRemove.Lines[0].Name != "Wife Personal" {
		t.Fatalf("wife after remove should see her own book, got %+v", wifeAfterRemove.Lines)
	}
	wifeMe := decodeMap(t, doJSON(t, env.router, http.MethodGet, "/v1/me", nil, wifeHdr))
	if wifeMe["book"].(map[string]any)["role"] != "owner" {
		t.Fatalf("wife after remove should have role=owner, got %+v", wifeMe)
	}

	// Owner still has the remaining 2 lines untouched.
	var ownerAfterRemove store.Book
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/books", nil, ownerHdr).Body.Bytes(), &ownerAfterRemove)
	if len(ownerAfterRemove.Lines) != 2 {
		t.Fatalf("owner after remove lines = %d, want 2", len(ownerAfterRemove.Lines))
	}

	// Re-add wife, then wife leaves via DELETE /v1/sharing/membership -> 204.
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": wife.User.Email}, ownerHdr); r.Code != http.StatusCreated {
		t.Fatalf("re-add wife status = %d, want 201", r.Code)
	}
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/membership", nil, wifeHdr); r.Code != http.StatusNoContent {
		t.Fatalf("wife leave status = %d, want 204", r.Code)
	}
	// Leaving again -> 404.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/sharing/membership", nil, wifeHdr); r.Code != http.StatusNotFound {
		t.Fatalf("wife leave again status = %d, want 404", r.Code)
	}
	// Wife immediately gets her own book again.
	var wifeAfterLeave store.Book
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/books", nil, wifeHdr).Body.Bytes(), &wifeAfterLeave)
	if len(wifeAfterLeave.Lines) != 1 || wifeAfterLeave.Lines[0].Name != "Wife Personal" {
		t.Fatalf("wife after leave should see her own book, got %+v", wifeAfterLeave.Lines)
	}
}

func TestMemberDeleteMeDoesNotDeleteOwnersBook(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	_, ownerHdr := registerUser(t, env, "owner@example.com")
	member, memberHdr := registerUser(t, env, "member@example.com")

	if r := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Owner Primary", "amount": 10000, "sort": 1,
	}, ownerHdr); r.Code != http.StatusCreated {
		t.Fatalf("owner create line status = %d", r.Code)
	}
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": member.User.Email}, ownerHdr); r.Code != http.StatusCreated {
		t.Fatalf("add member status = %d", r.Code)
	}
	// Member writes a line to the shared book.
	if r := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Added By Member", "amount": 5000, "sort": 2,
	}, memberHdr); r.Code != http.StatusCreated {
		t.Fatalf("member create line status = %d", r.Code)
	}

	// Member deletes their own account -> 204.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/me", nil, memberHdr); r.Code != http.StatusNoContent {
		t.Fatalf("member DELETE /v1/me status = %d, want 204", r.Code)
	}

	// Member's token is revoked -> 401.
	if r := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, memberHdr); r.Code != http.StatusUnauthorized {
		t.Fatalf("deleted member GET /v1/me status = %d, want 401", r.Code)
	}

	// Owner's book records are completely intact.
	var ownerBook store.Book
	bookRec := doJSON(t, env.router, http.MethodGet, "/v1/books", nil, ownerHdr)
	if bookRec.Code != http.StatusOK {
		t.Fatalf("owner GET /v1/books after member delete status = %d", bookRec.Code)
	}
	_ = json.Unmarshal(bookRec.Body.Bytes(), &ownerBook)
	if len(ownerBook.Lines) != 2 {
		t.Fatalf("owner lines after member delete = %+v, want 2", ownerBook.Lines)
	}

	// Owner's sharing list is now empty.
	var share store.SharingInfo
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/sharing", nil, ownerHdr).Body.Bytes(), &share)
	if len(share.Members) != 0 {
		t.Fatalf("expected 0 members after member deleted account, got %+v", share.Members)
	}
}

func TestOwnerDeleteMeCascadesMembershipLeavingMemberIntact(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	_, ownerHdr := registerUser(t, env, "owner@example.com")
	member, memberHdr := registerUser(t, env, "member@example.com")

	if r := doJSON(t, env.router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Member Own Line", "amount": 2000, "sort": 1,
	}, memberHdr); r.Code != http.StatusCreated {
		t.Fatalf("member create own line status = %d", r.Code)
	}
	if r := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": member.User.Email}, ownerHdr); r.Code != http.StatusCreated {
		t.Fatalf("add member status = %d", r.Code)
	}

	// Owner deletes their account -> 204.
	if r := doJSON(t, env.router, http.MethodDelete, "/v1/me", nil, ownerHdr); r.Code != http.StatusNoContent {
		t.Fatalf("owner DELETE /v1/me status = %d, want 204", r.Code)
	}

	// Member still works and reverts to owning their own book.
	meRec := doJSON(t, env.router, http.MethodGet, "/v1/me", nil, memberHdr)
	if meRec.Code != http.StatusOK {
		t.Fatalf("member GET /v1/me after owner delete status = %d", meRec.Code)
	}
	meBody := decodeMap(t, meRec)
	bookMap := meBody["book"].(map[string]any)
	if bookMap["role"] != "owner" || bookMap["ownerId"] != member.User.ID {
		t.Fatalf("member should revert to owner after owner delete, got %+v", meBody)
	}
	var memberBook store.Book
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/books", nil, memberHdr).Body.Bytes(), &memberBook)
	if len(memberBook.Lines) != 1 || memberBook.Lines[0].Name != "Member Own Line" {
		t.Fatalf("member own line should remain intact, got %+v", memberBook.Lines)
	}
}

func TestConcurrentAddSameMemberDoesNotDuplicate(t *testing.T) {
	env := newTestEnv(t, bcrypt.MinCost, 100)
	_, ownerHdr := registerUser(t, env, "owner@example.com")
	member, _ := registerUser(t, env, "member@example.com")

	const workers = 8
	codes := make([]int, workers)
	var wg sync.WaitGroup
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		go func(idx int) {
			defer wg.Done()
			rec := doJSON(t, env.router, http.MethodPost, "/v1/sharing/members", map[string]string{
				"email": member.User.Email,
			}, ownerHdr)
			codes[idx] = rec.Code
		}(i)
	}
	wg.Wait()

	created := 0
	conflicts := 0
	for _, c := range codes {
		switch c {
		case http.StatusCreated:
			created++
		case http.StatusConflict:
			conflicts++
		default:
			t.Fatalf("unexpected concurrent status code %d", c)
		}
	}
	if created != 1 || conflicts != workers-1 {
		t.Fatalf("expected 1 created and %d conflicts, got created=%d conflicts=%d", workers-1, created, conflicts)
	}

	var share store.SharingInfo
	_ = json.Unmarshal(doJSON(t, env.router, http.MethodGet, "/v1/sharing", nil, ownerHdr).Body.Bytes(), &share)
	if len(share.Members) != 1 {
		t.Fatalf("expected 1 member after concurrent adds, got %d", len(share.Members))
	}
}

func TestHTTPSharingEndToEndSQLServer(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)

	router := New(Deps{Pool: pool})
	emails := []string{
		"http-share-owner@quack.local",
		"http-share-wife@quack.local",
	}
	for _, e := range emails {
		_, _ = pool.Exec(ctx, `DELETE FROM book_members WHERE owner_user_id IN (SELECT id FROM users WHERE email = ?) OR member_user_id IN (SELECT id FROM users WHERE email = ?)`, e, e)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = ?`, e)
	}
	defer func() {
		for _, e := range emails {
			_, _ = pool.Exec(ctx, `DELETE FROM book_members WHERE owner_user_id IN (SELECT id FROM users WHERE email = ?) OR member_user_id IN (SELECT id FROM users WHERE email = ?)`, e, e)
			_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = ?`, e)
		}
	}()

	reg := func(email string) (store.AuthResult, map[string]string) {
		t.Helper()
		rec := doJSON(t, router, http.MethodPost, "/v1/auth/register", map[string]string{
			"email": email, "password": "password1234",
		}, nil)
		if rec.Code != http.StatusCreated {
			t.Fatalf("register %s status = %d; body=%s", email, rec.Code, rec.Body.String())
		}
		var res store.AuthResult
		if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
			t.Fatalf("decode register %s: %v", email, err)
		}
		return res, map[string]string{"Authorization": "Bearer " + res.Token}
	}

	owner, ownerHdr := reg(emails[0])
	wife, wifeHdr := reg(emails[1])

	// Owner adds wife.
	if rec := doJSON(t, router, http.MethodPost, "/v1/sharing/members", map[string]string{"email": wife.User.Email}, ownerHdr); rec.Code != http.StatusCreated {
		t.Fatalf("add member status = %d; body=%s", rec.Code, rec.Body.String())
	}

	// Verify /v1/me for wife reflects shared book.
	meBody := decodeMap(t, doJSON(t, router, http.MethodGet, "/v1/me", nil, wifeHdr))
	bookObj := meBody["book"].(map[string]any)
	if bookObj["ownerId"] != owner.User.ID || bookObj["ownerEmail"] != owner.User.Email || bookObj["role"] != "member" {
		t.Fatalf("wife /v1/me = %+v", meBody)
	}

	// Owner creates a liability; wife logs an EMI event, creates a line, override, spend, scenario, and placement on owner's book.
	loanRec := doJSON(t, router, http.MethodPost, "/v1/liabilities", map[string]any{
		"name": "Home Loan", "paid": 0, "balance": 1000000, "emi": 20000, "closed": false, "interestRate": 8.5,
	}, ownerHdr)
	if loanRec.Code != http.StatusCreated {
		t.Fatalf("create liability status = %d; body=%s", loanRec.Code, loanRec.Body.String())
	}
	var loan store.Liability
	_ = json.Unmarshal(loanRec.Body.Bytes(), &loan)

	evRec := doJSON(t, router, http.MethodPost, "/v1/liabilities/"+loan.ID+"/events", map[string]any{
		"eventType": "emi_payment", "effectiveDate": "2026-11-10", "billingMonth": "2026-11",
	}, wifeHdr)
	if evRec.Code != http.StatusCreated {
		t.Fatalf("wife create liability event status = %d; body=%s", evRec.Code, evRec.Body.String())
	}

	lineRec := doJSON(t, router, http.MethodPost, "/v1/lines", map[string]any{
		"group": "miscellaneous", "name": "Groceries", "amount": 15000, "sort": 1,
	}, wifeHdr)
	if lineRec.Code != http.StatusCreated {
		t.Fatalf("wife create line status = %d; body=%s", lineRec.Code, lineRec.Body.String())
	}
	var line store.Line
	_ = json.Unmarshal(lineRec.Body.Bytes(), &line)

	if rec := doJSON(t, router, http.MethodPut, "/v1/lines/"+line.ID+"/overrides/2026-11", map[string]any{"amount": 18000}, wifeHdr); rec.Code != http.StatusOK {
		t.Fatalf("wife set override status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, router, http.MethodPost, "/v1/spends", map[string]any{
		"spentOn": "2026-11-12", "lineId": line.ID, "amount": 2500, "note": "Supermarket",
	}, wifeHdr); rec.Code != http.StatusCreated {
		t.Fatalf("wife create spend status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, router, http.MethodPost, "/v1/lines/"+line.ID+"/actuals/2026-11/from-logged", nil, wifeHdr); rec.Code != http.StatusOK {
		t.Fatalf("wife from-logged status = %d; body=%s", rec.Code, rec.Body.String())
	}

	scenRec := doJSON(t, router, http.MethodPost, "/v1/scenarios", map[string]any{"name": "Base", "pinned": false}, wifeHdr)
	if scenRec.Code != http.StatusCreated {
		t.Fatalf("wife create scenario status = %d; body=%s", scenRec.Code, scenRec.Body.String())
	}
	var scen store.Scenario
	_ = json.Unmarshal(scenRec.Body.Bytes(), &scen)
	if rec := doJSON(t, router, http.MethodPost, "/v1/scenarios/"+scen.ID+"/pin", nil, wifeHdr); rec.Code != http.StatusOK {
		t.Fatalf("wife pin scenario status = %d; body=%s", rec.Code, rec.Body.String())
	}

	// Owner fetches GET /v1/books and sees every single item wife wrote.
	ownerBookRec := doJSON(t, router, http.MethodGet, "/v1/books", nil, ownerHdr)
	if ownerBookRec.Code != http.StatusOK {
		t.Fatalf("owner GET /v1/books status = %d", ownerBookRec.Code)
	}
	var ownerBook store.Book
	_ = json.Unmarshal(ownerBookRec.Body.Bytes(), &ownerBook)
	if len(ownerBook.Liabilities) != 1 || len(ownerBook.LiabilityEvents) != 1 ||
		len(ownerBook.Lines) != 2 || len(ownerBook.Overrides) != 1 ||
		len(ownerBook.Actuals) != 1 || len(ownerBook.Spends) != 1 ||
		len(ownerBook.Scenarios) != 1 || ownerBook.PinnedScenarioID == nil || *ownerBook.PinnedScenarioID != scen.ID {
		t.Fatalf("owner book did not reflect all member writes: %+v", ownerBook)
	}

	// Wife deletes her own account -> owner's book stays intact.
	if rec := doJSON(t, router, http.MethodDelete, "/v1/me", nil, wifeHdr); rec.Code != http.StatusNoContent {
		t.Fatalf("wife DELETE /v1/me status = %d, want 204", rec.Code)
	}
	var afterDel store.Book
	_ = json.Unmarshal(doJSON(t, router, http.MethodGet, "/v1/books", nil, ownerHdr).Body.Bytes(), &afterDel)
	if len(afterDel.Liabilities) != 1 || len(afterDel.Spends) != 1 {
		t.Fatalf("owner book lost data after member DELETE /v1/me: %+v", afterDel)
	}
}
