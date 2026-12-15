import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiError } from "../lib/api";
import { useStore } from "../lib/store";
import { normalizeEmail } from "./SignInScreen";
import { colors, fonts } from "./theme";
import { Card, Section } from "./ui";

function formatAddedDate(raw: string): string {
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return `Added ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  } catch {
    return "";
  }
}

export function SharingSection() {
  const store = useStore();
  const [email, setEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (store.me?.book.role === "member") return null;

  const members = store.sharing?.members ?? [];

  async function handleAdd() {
    if (adding) return;
    setError("");
    setConfirmRemoveId(null);

    const clean = normalizeEmail(email);
    if (!clean) {
      setError("Enter a valid email address.");
      return;
    }

    setAdding(true);
    try {
      await store.addSharingMember(clean);
      setEmail("");
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.status === 401) return;
      setError(cause instanceof Error ? cause.message : "Could not add that account right now.");
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(userId: string) {
    if (removingId) return;
    setError("");
    setRemovingId(userId);
    try {
      await store.removeSharingMember(userId);
      setConfirmRemoveId(null);
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.status === 401) return;
      setError(cause instanceof Error ? cause.message : "Could not remove member.");
    } finally {
      setRemovingId(null);
    }
  }

  const canSubmit = !adding && email.trim().length > 0;

  return (
    <Section title="Share with your spouse">
      <Card>
        <View style={styles.formRow}>
          <TextInput
            value={email}
            onChangeText={(next) => {
              setEmail(next);
              if (error) setError("");
            }}
            editable={!adding}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            keyboardType="email-address"
            returnKeyType="done"
            onSubmitEditing={() => void handleAdd()}
            placeholder="spouse@example.com"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <Pressable
            disabled={!canSubmit}
            onPress={() => void handleAdd()}
            style={({ pressed }) => [
              styles.addBtn,
              !canSubmit && styles.disabled,
              pressed && canSubmit && styles.pressed,
            ]}
          >
            <Text style={styles.addBtnText}>{adding ? "Adding…" : "Add"}</Text>
          </Pressable>
        </View>

        <Text style={styles.helper}>They need their own Quack account first.</Text>

        {error ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Ionicons name="alert-circle-outline" size={15} color={colors.coral} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {members.length > 0 ? (
          <View style={styles.memberList}>
            {members.map((member, index) => {
              const confirming = confirmRemoveId === member.userId;
              const removing = removingId === member.userId;
              const addedLabel = formatAddedDate(member.addedAt);

              return (
                <View
                  key={member.userId}
                  style={[styles.memberRow, index > 0 && styles.memberRowDivider]}
                >
                  <View style={styles.memberCopy}>
                    <Text style={styles.memberEmail}>{member.email}</Text>
                    <Text style={styles.memberMeta}>{addedLabel || "Shared access"}</Text>
                  </View>

                  {confirming ? (
                    <View style={styles.confirmActions}>
                      <Pressable
                        disabled={removing}
                        onPress={() => setConfirmRemoveId(null)}
                        style={({ pressed }) => [styles.quietBtn, removing && styles.disabled, pressed && styles.pressed]}
                      >
                        <Text style={styles.quietBtnText}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        disabled={removing}
                        onPress={() => void handleRemove(member.userId)}
                        style={({ pressed }) => [
                          styles.removeConfirmBtn,
                          removing && styles.disabled,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.removeConfirmText}>{removing ? "Removing…" : "Remove"}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      disabled={Boolean(removingId)}
                      onPress={() => {
                        setError("");
                        setConfirmRemoveId(member.userId);
                      }}
                      style={({ pressed }) => [
                        styles.quietBtn,
                        Boolean(removingId) && styles.disabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.quietBtnText}>Remove</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        ) : null}
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  formRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    overflow: "hidden",
  },
  input: {
    flex: 1,
    minWidth: 160,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
  },
  addBtn: {
    backgroundColor: colors.emeraldDeep,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  addBtnText: {
    color: colors.ivory,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.uiSemi,
  },
  helper: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: fonts.ui,
    flexShrink: 1,
  },
  errorBanner: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.borderBad,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    overflow: "hidden",
  },
  errorText: {
    flex: 1,
    minWidth: 0,
    color: colors.coral,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  memberList: {
    width: "100%",
    minWidth: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    marginTop: 2,
    paddingTop: 6,
    overflow: "hidden",
  },
  memberRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 6,
    overflow: "hidden",
  },
  memberRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 10,
  },
  memberCopy: {
    flex: 1,
    minWidth: 150,
    gap: 2,
  },
  memberEmail: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  memberMeta: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.ui,
    flexShrink: 1,
  },
  confirmActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  quietBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.mist,
    flexShrink: 0,
  },
  quietBtnText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  removeConfirmBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderBad,
    backgroundColor: colors.coralSoft,
    flexShrink: 0,
  },
  removeConfirmText: {
    color: colors.coral,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.78 },
});
