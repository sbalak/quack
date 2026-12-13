import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../lib/api";
import { useStore } from "../lib/store";
import { colors, fonts } from "./theme";

export function SharedBookBanner() {
  const store = useStore();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");

  if (store.me?.book.role !== "member") return null;

  const ownerEmail = store.me.book.ownerEmail || store.sharing?.sharedBook?.ownerEmail || "another account";

  async function handleLeave() {
    if (leaving) return;
    setError("");
    setLeaving(true);
    try {
      await store.leaveSharedBook();
      setConfirming(false);
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.status === 401) return;
      setError(cause instanceof Error ? cause.message : "Could not leave the shared book.");
    } finally {
      setLeaving(false);
    }
  }

  return (
    <View style={styles.banner}>
      <View style={styles.topRow}>
        <View style={styles.copyRow}>
          <Ionicons name="people-outline" size={15} color={colors.emerald} />
          <Text style={styles.text}>
            Viewing <Text style={styles.owner}>{ownerEmail}</Text>&rsquo;s records
          </Text>
        </View>
        {!confirming ? (
          <Pressable
            onPress={() => {
              setError("");
              setConfirming(true);
            }}
            style={({ pressed }) => [styles.leaveLink, pressed && styles.pressed]}
          >
            <Text style={styles.leaveLinkText}>Leave shared book</Text>
          </Pressable>
        ) : null}
      </View>

      {confirming ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>
            Leave {ownerEmail}&rsquo;s shared book? You&rsquo;ll switch back to your own records. Their records
            won&rsquo;t be changed.
          </Text>
          <View style={styles.confirmActions}>
            <Pressable
              disabled={leaving}
              onPress={() => {
                setConfirming(false);
                setError("");
              }}
              style={({ pressed }) => [styles.cancelBtn, leaving && styles.disabled, pressed && styles.pressed]}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={leaving}
              onPress={() => void handleLeave()}
              style={({ pressed }) => [styles.confirmBtn, leaving && styles.disabled, pressed && styles.pressed]}
            >
              <Text style={styles.confirmBtnText}>{leaving ? "Leaving…" : "Leave shared book"}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {error ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    backgroundColor: colors.ivory,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    overflow: "hidden",
  },
  topRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  copyRow: {
    flex: 1,
    minWidth: 160,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  text: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.ui,
    flexShrink: 1,
  },
  owner: {
    color: colors.emeraldDeep,
    fontFamily: fonts.uiSemi,
  },
  leaveLink: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderNeutral,
    backgroundColor: colors.card,
    flexShrink: 0,
    maxWidth: "100%",
  },
  leaveLinkText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  confirmBox: {
    width: "100%",
    minWidth: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 9,
    gap: 8,
    overflow: "hidden",
  },
  confirmText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.ui,
    flexShrink: 1,
  },
  confirmActions: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  cancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cancelText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  confirmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.borderBad,
  },
  confirmBtnText: {
    color: colors.coral,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  errorText: {
    color: colors.coral,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.78 },
});
