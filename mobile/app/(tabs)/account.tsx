import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CurrencyPicker } from "../../components/CurrencyPicker";
import { useCurrency } from "../../components/CurrencyProvider";
import { ActionButton, Card, Muted, Screen, Section } from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import { ApiError } from "../../lib/api";
import { downloadExport, downloadJsonBackup } from "../../lib/exportFile";
import { useSession } from "../../lib/session";
import { useStore } from "../../lib/store";

export default function AccountScreen() {
  const store = useStore();
  const session = useSession();
  const currency = useCurrency();
  const [booksNote, setBooksNote] = useState("");
  const [signInNote, setSignInNote] = useState("");
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [confirmResetBook, setConfirmResetBook] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [resettingBook, setResettingBook] = useState(false);
  const busy = deletingAccount || resettingBook;
  const isMember = store.me?.book.role === "member";
  const email = store.me?.email || session.email;
  const ownerEmail = store.me?.book.ownerEmail || store.sharing?.sharedBook?.ownerEmail || "";

  return (
    <Screen>
      <Card>
        <Text style={styles.kicker}>Signed in</Text>
        <Text style={styles.email}>{email}</Text>
        <Muted>
          {isMember
            ? `Viewing ${ownerEmail ? `${ownerEmail}’s` : "a"} shared book. You keep your own sign-in and can edit everything here.`
            : "Your books stay on this email. There is no public profile."}
        </Muted>
      </Card>

      <Section title="Currency">
        <Card>
          <CurrencyPicker heading={false} value={currency.code} disabled={busy} onChange={currency.setCurrency} />
        </Card>
      </Section>

      <Section title="Books">
        <Card>
          <Muted>
            {isMember
              ? "Download a copy of the book you are viewing."
              : "Download a copy, or wipe this book and load the starter categories."}
          </Muted>
          <View style={styles.actions}>
            <ActionButton
              label="Export"
              icon="download-outline"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setBooksNote("");
                setSignInNote("");
                setConfirmDeleteAccount(false);
                setConfirmResetBook(false);
                void downloadExport()
                  .then(() => setBooksNote("Export ready."))
                  .catch((cause: unknown) => {
                    if (cause instanceof ApiError && cause.status === 401) return;
                    setBooksNote(cause instanceof Error ? cause.message : "Could not export your books.");
                  });
              }}
            />
            {!isMember ? (
              <ActionButton
                label="Start fresh"
                icon="refresh-outline"
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  setBooksNote("");
                  setSignInNote("");
                  setConfirmDeleteAccount(false);
                  setConfirmResetBook(true);
                }}
              />
            ) : null}
          </View>
          {confirmResetBook ? (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmText}>
                This wipes your book and loads a starter: Salary under Income, plus sample expenses under Housing and
                Groceries. You can rename or replace those categories. A JSON backup downloads first.
              </Text>
              <View style={styles.confirmActions}>
                <ActionButton
                  label="Cancel"
                  variant="secondary"
                  disabled={resettingBook}
                  onPress={() => setConfirmResetBook(false)}
                />
                <ActionButton
                  label={resettingBook ? "Resetting…" : "Wipe and start fresh"}
                  icon="refresh-outline"
                  variant="danger"
                  disabled={resettingBook}
                  onPress={() => {
                    if (resettingBook) return;
                    setResettingBook(true);
                    setBooksNote("");
                    void (async () => {
                      try {
                        await downloadExport();
                        const backup = await store.resetBook();
                        try {
                          await downloadJsonBackup(backup, "quack-backup-before-reset.json");
                        } catch {
                          // Primary export already saved; nested backup is optional.
                        }
                        setConfirmResetBook(false);
                        setBooksNote("Backup saved. Fresh starter template loaded.");
                      } catch (cause: unknown) {
                        if (cause instanceof ApiError && cause.status === 401) return;
                        setBooksNote(cause instanceof Error ? cause.message : "Could not reset your book.");
                      } finally {
                        setResettingBook(false);
                      }
                    })();
                  }}
                />
              </View>
            </View>
          ) : null}
          {booksNote ? <Text style={styles.note}>{booksNote}</Text> : null}
        </Card>
      </Section>

      <Section title="Sign-in">
        <Card>
          <View style={styles.actions}>
            <ActionButton
              label="Sign out"
              icon="log-out-outline"
              variant="secondary"
              disabled={busy}
              onPress={() => void session.signOut()}
            />
            <ActionButton
              label="Delete account"
              icon="trash-outline"
              variant="danger"
              disabled={busy}
              onPress={() => {
                setBooksNote("");
                setSignInNote("");
                setConfirmResetBook(false);
                setConfirmDeleteAccount(true);
              }}
            />
          </View>
          {confirmDeleteAccount ? (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmText}>
                {isMember
                  ? `This permanently deletes your Quack account and removes your access. ${
                      ownerEmail ? `${ownerEmail}’s` : "The owner’s"
                    } shared book will not be affected.`
                  : "This permanently deletes your Quack account and books."}
              </Text>
              <View style={styles.confirmActions}>
                <ActionButton
                  label="Cancel"
                  variant="secondary"
                  disabled={deletingAccount}
                  onPress={() => setConfirmDeleteAccount(false)}
                />
                <ActionButton
                  label={deletingAccount ? "Deleting…" : "Confirm delete"}
                  variant="danger"
                  disabled={deletingAccount}
                  onPress={() => {
                    if (deletingAccount) return;
                    setSignInNote("");
                    setDeletingAccount(true);
                    void store
                      .deleteMe()
                      .then(() => session.signOut({ skipServerLogout: true }))
                      .catch((cause: unknown) => {
                        setDeletingAccount(false);
                        setConfirmDeleteAccount(false);
                        if (cause instanceof ApiError && cause.status === 401) return;
                        setSignInNote(cause instanceof Error ? cause.message : "Could not delete the account.");
                      });
                  }}
                />
              </View>
            </View>
          ) : null}
          {signInNote ? <Text style={styles.note}>{signInNote}</Text> : null}
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  kicker: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  email: {
    color: colors.ink,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: fonts.display,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  confirmBox: {
    width: "100%",
    minWidth: 0,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.borderBad,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
    overflow: "hidden",
  },
  confirmText: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  confirmActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  note: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
});
