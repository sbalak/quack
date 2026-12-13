import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { formatInr } from "../lib/money";
import type { Subscription, SubscriptionPayment, SubscriptionPaymentInput } from "../lib/types";
import { PAID_VIA_LABEL, SUBSCRIPTION_CADENCE_LABEL } from "../lib/types";
import { colors, fonts } from "./theme";
import { ActionButton } from "./ui";

export function SubscriptionDetailModal({
  visible,
  subscription,
  payments,
  onClose,
  onEdit,
  onMarkPaid,
}: {
  visible: boolean;
  subscription: Subscription | null;
  payments: SubscriptionPayment[];
  onClose: () => void;
  onEdit: (subscription: Subscription) => void;
  onMarkPaid: (id: string, input?: SubscriptionPaymentInput) => Promise<void>;
}) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setNotice("");
    setBusy(false);
  }, [visible, subscription?.id]);

  const recent = useMemo(() => {
    if (!subscription) return [];
    return payments
      .filter((p) => p.subscriptionId === subscription.id)
      .slice()
      .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.createdAt.localeCompare(a.createdAt));
  }, [subscription, payments]);

  if (!subscription) return null;

  async function handleMarkPaid() {
    if (!subscription || busy) return;
    setNotice("");
    setBusy(true);
    try {
      await onMarkPaid(subscription.id, { amount: subscription.amount });
      onClose();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not mark paid.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <View style={styles.headerRow}>
              <View style={styles.headerCopy}>
                <Text style={styles.title} numberOfLines={2}>
                  {subscription.name}
                </Text>
                <Text style={styles.subtitle}>
                  {[
                    SUBSCRIPTION_CADENCE_LABEL[subscription.cadence],
                    subscription.autoPay ? "Auto-pay" : "",
                    subscription.appTag,
                    subscription.paidVia ? PAID_VIA_LABEL[subscription.paidVia as Exclude<typeof subscription.paidVia, "">] : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable onPress={() => onEdit(subscription)} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="create-outline" size={18} color={colors.emeraldDeep} />
                </Pressable>
                <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="close" size={20} color={colors.muted} />
                </Pressable>
              </View>
            </View>

            <View style={styles.heroCard}>
              <Text style={styles.heroLabel}>AMOUNT</Text>
              <Text style={styles.heroAmount}>{formatInr(subscription.amount)}</Text>
              <Text style={styles.heroFootnote}>
                {subscription.nextDue ? `Next due ${subscription.nextDue}` : "No next due set"}
                {!subscription.active ? " · Paused" : ""}
              </Text>
            </View>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            {subscription.active ? (
              <ActionButton
                label={busy ? "Recording…" : `Mark paid · ${formatInr(subscription.amount)}`}
                icon="checkmark-circle-outline"
                variant="primary"
                disabled={busy}
                onPress={() => void handleMarkPaid()}
              />
            ) : null}

            <View style={styles.historySection}>
              <Text style={styles.sectionKicker}>RECENT PAYMENTS</Text>
              {recent.length === 0 ? (
                <Text style={styles.emptyHistory}>No payments yet.</Text>
              ) : (
                recent.slice(0, 8).map((p, index) => (
                  <View key={p.id} style={[styles.eventRow, index > 0 && styles.eventDivider]}>
                    <View style={styles.eventCopy}>
                      <Text style={styles.eventTitle}>{p.paidOn}</Text>
                      {p.note ? <Text style={styles.eventMeta}>{p.note}</Text> : null}
                    </View>
                    <Text style={styles.eventAmount}>{formatInr(p.amount)}</Text>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", alignItems: "center", backgroundColor: "rgba(11,18,32,0.45)" },
  sheet: {
    width: "100%",
    maxWidth: 640,
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "92%",
    overflow: "hidden",
  },
  sheetContent: { padding: 20, gap: 14, paddingBottom: 34 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.4, color: colors.ink, fontFamily: fonts.display },
  subtitle: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCard: {
    backgroundColor: colors.emeraldDeep,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.gold,
    padding: 16,
    gap: 6,
    overflow: "hidden",
  },
  heroLabel: { color: colors.gold, fontSize: 10, lineHeight: 14, letterSpacing: 2, fontFamily: fonts.uiSemi },
  heroAmount: {
    color: colors.ivory,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.6,
    fontFamily: fonts.display,
  },
  heroFootnote: { color: "rgba(250,248,242,0.78)", fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
  notice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  historySection: { gap: 8, paddingTop: 4 },
  sectionKicker: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.8,
    fontFamily: fonts.uiSemi,
  },
  emptyHistory: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui },
  eventRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 8,
  },
  eventDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  eventCopy: { flex: 1, minWidth: 0, gap: 2 },
  eventTitle: { color: colors.ink, fontSize: 14, lineHeight: 19, fontFamily: fonts.uiSemi },
  eventMeta: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  eventAmount: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiBold,
    flexShrink: 0,
  },
});
