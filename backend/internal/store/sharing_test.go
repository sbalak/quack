package store

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/money"
)

func TestStoreSharingEndToEndSQLServer(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)

	now := time.Now().UTC().Truncate(time.Second)
	st := New(pool)
	st.now = func() time.Time { return now }

	emails := []string{
		"share-owner-e2e@quack.local",
		"share-wife-e2e@quack.local",
		"share-other-owner-e2e@quack.local",
		"share-other-member-e2e@quack.local",
		"share-delete-member-e2e@quack.local",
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

	hashBytes, err := bcrypt.GenerateFromPassword([]byte("sharing-e2e-pass"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("bcrypt: %v", err)
	}
	mkUser := func(email string) User {
		t.Helper()
		_, tokHash, err := GenerateSessionToken()
		if err != nil {
			t.Fatalf("GenerateSessionToken: %v", err)
		}
		u, err := st.RegisterUser(ctx, email, string(hashBytes), tokHash, now.Add(SessionDuration))
		if err != nil {
			t.Fatalf("RegisterUser %s: %v", email, err)
		}
		return u
	}

	owner := mkUser(emails[0])
	wife := mkUser(emails[1])
	otherOwner := mkUser(emails[2])
	otherMember := mkUser(emails[3])
	delMember := mkUser(emails[4])

	// Seed pre-existing personal data for owner and wife.
	amtOwner, _ := money.Parse("15000.00")
	amtWife, _ := money.Parse("8000.00")
	ownerLine, err := st.CreateLine(ctx, owner.ID, LineInput{Group: "miscellaneous", Name: "Owner Groceries", Amount: amtOwner, Sort: 1})
	if err != nil {
		t.Fatalf("owner CreateLine: %v", err)
	}
	if _, err := st.CreateLine(ctx, wife.ID, LineInput{Group: "miscellaneous", Name: "Wife Own Line", Amount: amtWife, Sort: 1}); err != nil {
		t.Fatalf("wife CreateLine: %v", err)
	}

	// 1. ResolveBook before sharing -> both are owners of themselves.
	if info, err := st.ResolveBook(ctx, owner); err != nil || info.OwnerID != owner.ID || info.Role != BookRoleOwner {
		t.Fatalf("ResolveBook owner = %+v, err=%v", info, err)
	}
	if info, err := st.ResolveBook(ctx, wife); err != nil || info.OwnerID != wife.ID || info.Role != BookRoleOwner {
		t.Fatalf("ResolveBook wife before = %+v, err=%v", info, err)
	}

	// 2. Error cases: non-existent (404), self (400), malformed (400).
	expectStoreErr := func(err error, wantStatus int, wantMsg string) {
		t.Helper()
		var se *Error
		if !errors.As(err, &se) || se.Status != wantStatus || se.Msg != wantMsg {
			t.Fatalf("got err=%v, want status=%d msg=%q", err, wantStatus, wantMsg)
		}
	}
	_, err = st.AddBookMember(ctx, owner.ID, "nobody-e2e@quack.local")
	expectStoreErr(err, 404, ErrMemberNotFound)
	_, err = st.AddBookMember(ctx, owner.ID, owner.Email)
	expectStoreErr(err, 400, ErrAlreadyOwnBook)
	_, err = st.AddBookMember(ctx, owner.ID, "bad-email")
	expectStoreErr(err, 400, "Enter a valid email.")

	// 3. Concurrent add of the same member -> exactly one succeeds, rest get 409.
	const workers = 6
	errs := make([]error, workers)
	var wg sync.WaitGroup
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		go func(idx int) {
			defer wg.Done()
			_, errs[idx] = st.AddBookMember(ctx, owner.ID, "  "+wife.Email+" ")
		}(i)
	}
	wg.Wait()
	succeeded := 0
	conflicts := 0
	for _, e := range errs {
		if e == nil {
			succeeded++
		} else {
			var se *Error
			if errors.As(e, &se) && se.Status == 409 && se.Msg == ErrAlreadyHasAccess {
				conflicts++
			} else {
				t.Fatalf("unexpected concurrent AddBookMember error: %v", e)
			}
		}
	}
	if succeeded != 1 || conflicts != workers-1 {
		t.Fatalf("concurrent AddBookMember: succeeded=%d conflicts=%d", succeeded, conflicts)
	}

	// 4. ResolveBook for wife now resolves to owner as member.
	wifeInfo, err := st.ResolveBook(ctx, wife)
	if err != nil || wifeInfo.OwnerID != owner.ID || wifeInfo.OwnerEmail != owner.Email || wifeInfo.Role != BookRoleMember {
		t.Fatalf("ResolveBook wife after = %+v, err=%v", wifeInfo, err)
	}

	// 5. GetSharing for owner and member.
	ownerShare, err := st.GetSharing(ctx, owner.ID)
	if err != nil || ownerShare.SharedBook != nil || len(ownerShare.Members) != 1 || ownerShare.Members[0].UserID != wife.ID {
		t.Fatalf("owner GetSharing = %+v, err=%v", ownerShare, err)
	}
	wifeShare, err := st.GetSharing(ctx, wife.ID)
	if err != nil || len(wifeShare.Members) != 0 || wifeShare.SharedBook == nil || wifeShare.SharedBook.OwnerID != owner.ID {
		t.Fatalf("wife GetSharing = %+v, err=%v", wifeShare, err)
	}

	// 6. Member cannot add anyone (403); another owner cannot add wife (409); owner cannot add owner with members (409).
	_, err = st.AddBookMember(ctx, wife.ID, otherMember.Email)
	expectStoreErr(err, 403, ErrOnlyOwnerCanAdd)
	_, err = st.AddBookMember(ctx, otherOwner.ID, wife.Email)
	expectStoreErr(err, 409, ErrAlreadySharesAnotherBook)
	if _, err := st.AddBookMember(ctx, otherOwner.ID, otherMember.Email); err != nil {
		t.Fatalf("otherOwner AddBookMember: %v", err)
	}
	_, err = st.AddBookMember(ctx, owner.ID, otherOwner.Email)
	expectStoreErr(err, 409, ErrAlreadySharesAnotherBook)

	// 7. Member reads and writes across the effective bookOwnerID (lines, spends, liabilities, scenarios, export).
	book, err := st.Books(ctx, wifeInfo.OwnerID)
	foundOwnerLine := false
	for _, item := range book.Lines {
		if item.ID == ownerLine.ID {
			foundOwnerLine = true
			break
		}
	}
	if err != nil || !foundOwnerLine {
		t.Fatalf("member Books = %+v, err=%v", book.Lines, err)
	}
	lineAmt, _ := money.Parse("15000.00")
	line, err := st.CreateLine(ctx, wifeInfo.OwnerID, LineInput{Group: "miscellaneous", Name: "Groceries", Amount: lineAmt})
	if err != nil {
		t.Fatalf("member CreateLine: %v", err)
	}
	spendAmt, _ := money.Parse("1200.00")
	if _, err := st.CreateSpend(ctx, wifeInfo.OwnerID, SpendInput{SpentOn: "2026-11-27", LineID: &line.ID, Amount: spendAmt, Note: "Market"}); err != nil {
		t.Fatalf("member CreateSpend: %v", err)
	}
	exp, err := st.Export(ctx, wifeInfo.OwnerID)
	if err != nil || len(exp.Lines) != 3 || len(exp.Spends) != 1 {
		t.Fatalf("member Export unexpected: lines=%d spends=%d err=%v", len(exp.Lines), len(exp.Spends), err)
	}

	// 8. Member deleting their account does NOT delete owner's book.
	if _, err := st.AddBookMember(ctx, owner.ID, delMember.Email); err != nil {
		t.Fatalf("add delMember: %v", err)
	}
	if err := st.DeleteUser(ctx, delMember.ID); err != nil {
		t.Fatalf("DeleteUser delMember: %v", err)
	}
	ownerBookAfterDel, err := st.Books(ctx, owner.ID)
	if err != nil || len(ownerBookAfterDel.Lines) != 3 || len(ownerBookAfterDel.Spends) != 1 {
		t.Fatalf("owner book damaged by member DeleteUser: %+v err=%v", ownerBookAfterDel, err)
	}

	// 9. RemoveBookMember restores wife's separation without touching her pre-existing records.
	if err := st.RemoveBookMember(ctx, owner.ID, wife.ID); err != nil {
		t.Fatalf("RemoveBookMember: %v", err)
	}
	wifeAfterRemove, err := st.ResolveBook(ctx, wife)
	if err != nil || wifeAfterRemove.OwnerID != wife.ID || wifeAfterRemove.Role != BookRoleOwner {
		t.Fatalf("ResolveBook wife after remove = %+v, err=%v", wifeAfterRemove, err)
	}
	wifeOwnBook, err := st.Books(ctx, wifeAfterRemove.OwnerID)
	foundWifeLine := false
	for _, item := range wifeOwnBook.Lines {
		if item.Name == "Wife Own Line" {
			foundWifeLine = true
			break
		}
	}
	if err != nil || !foundWifeLine {
		t.Fatalf("wife pre-existing book should be intact, got %+v err=%v", wifeOwnBook.Lines, err)
	}

	// 10. Re-add wife and LeaveSharedBook -> 204 equivalent, second leave -> 404.
	if _, err := st.AddBookMember(ctx, owner.ID, wife.Email); err != nil {
		t.Fatalf("re-add wife: %v", err)
	}
	if err := st.LeaveSharedBook(ctx, wife.ID); err != nil {
		t.Fatalf("LeaveSharedBook: %v", err)
	}
	expectStoreErr(st.LeaveSharedBook(ctx, wife.ID), 404, "Not found.")

	// 11. Owner deleting their user cascades memberships without deleting member's book.
	if _, err := st.AddBookMember(ctx, owner.ID, wife.Email); err != nil {
		t.Fatalf("re-add wife before owner delete: %v", err)
	}
	if err := st.DeleteUser(ctx, owner.ID); err != nil {
		t.Fatalf("DeleteUser owner: %v", err)
	}
	wifeAfterOwnerDel, err := st.ResolveBook(ctx, wife)
	if err != nil || wifeAfterOwnerDel.OwnerID != wife.ID || wifeAfterOwnerDel.Role != BookRoleOwner {
		t.Fatalf("wife should revert to owner after owner deleted, got %+v err=%v", wifeAfterOwnerDel, err)
	}
	wifeBookFinal, err := st.Books(ctx, wife.ID)
	foundWifeLine = false
	for _, item := range wifeBookFinal.Lines {
		if item.Name == "Wife Own Line" {
			foundWifeLine = true
			break
		}
	}
	if err != nil || !foundWifeLine {
		t.Fatalf("wife own book should be intact after owner deleted, got %+v err=%v", wifeBookFinal.Lines, err)
	}
}
