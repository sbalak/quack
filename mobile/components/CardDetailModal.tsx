import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { cardAutoPayLabel, cardPaymentAmount, nextCardDueLabel, utilization } from "../lib/cards";
import { todayIso } from "../lib/loans";
import { formatInr, formatPercent } from "../lib/money";
import { currentMonth, formatMonth } from "../lib/months";
import type { CreditCard, CreditCardEvent, CreditCardEventInput } from "../lib/types";
import { PAY_MODE_LABEL } from "../lib/types";
import { colors, fonts } from "./theme";
import { ActionButton, UtilizationBar } from "./ui";

export function CardDetailModal({
  visible,
  card,
  events,
  onClose,
  onEdit,
  onCreateEvent,
}: {
  visible: boolean;
  card: CreditCard | null;
  events: CreditCardEvent[];
  onClose: () => void;
  onEdit: (card: CreditCard) => void;
  onCreateEvent: (cardId: string, input: CreditCardEventInput) => Promise<void>;
}) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const now = currentMonth();

  useEffect(() => {
    if (!visible) return;
    setNotice("");
    setBusy(false);
  }, [visible, card?.id]);

  const cardEvents = useMemo(() => {
    if (!card) return [];
    return events
      .filter((ev) => ev.creditCardId === card.id && ev.eventType === "payment")
      .slice()
      .sort((a, b) => {
        const cmp = b.effectiveDate.localeCompare(a.effectiveDate);
        if (cmp !== 0) return cmp;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [card, events]);

  if (!card) return null;

  const due = nextCardDueLabel(card);
  const util = utilization(card);
  const payAmount = cardPaymentAmount(card);
  const autoLabel = cardAutoPayLabel(card);

  async function handleMarkPaid() {
    if (!card || busy) return;
    if (payAmount <= 0) {
      setNotice("Outstanding is already zero.");
      return;
    }
    setNotice("");
    setBusy(true);
    try {
      await onCreateEvent(card.id, {
        eventType: "payment",
        effectiveDate: todayIso(),
        billingMonth: now,
        amount: payAmount,
        payMode: card.payMode,
        note: card.autoPay ? "Auto-pay" : "",
      });
      onClose();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not record payment.");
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
                  {card.name}
                </Text>
                <Text style={styles.subtitle}>
                  {[card.lender, PAY_MODE_LABEL[card.payMode], autoLabel].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable onPress={() => onEdit(card)} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="create-outline" size={18} color={colors.emeraldDeep} />
                </Pressable>
                <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="close" size={20} color={colors.muted} />
                </Pressable>
              </View>
            </View>

            <View style={styles.heroCard}>
              <Text style={styles.heroLabel}>OUTSTANDING</Text>
              <Text style={styles.heroAmount}>{formatInr(card.used)}</Text>
              <View style={styles.keyStrip}>
                <View style={styles.keyStat}>
                  <Text style={styles.keyLabel}>LIMIT</Text>
                  <Text style={styles.keyValue}>{card.limit > 0 ? formatInr(card.limit) : "—"}</Text>
                </View>
                <View style={styles.keyStat}>
                  <Text style={styles.keyLabel}>DUE</Text>
                  <Text style={styles.keyValue}>
                    {due.days === 0 ? "Today" : `in ${due.days}d`}
                  </Text>
                </View>
                <View style={styles.keyStat}>
                  <Text style={styles.keyLabel}>PAY</Text>
                  <Text style={styles.keyValue}>{formatInr(payAmount)}</Text>
                </View>
              </View>
              {card.limit > 0 ? (
                <>
                  <UtilizationBar used={card.used} limit={card.limit} />
                  <Text style={styles.heroFootnote}>{formatPercent(util * 100)} used</Text>
                </>
              ) : null}
            </View>

            {card.autoPay ? (
              <View style={styles.autoPayCue}>
                <Ionicons name="sync-outline" size={15} color={colors.emerald} />
                <Text style={styles.autoPayCueText}>
                  {autoLabel || "Auto-pay on"} · due in {due.days}d
                </Text>
              </View>
            ) : null}

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            {card.active && payAmount > 0 ? (
              <ActionButton
                label={busy ? "Recording…" : `Mark paid · ${formatInr(payAmount)}`}
                icon="checkmark-circle-outline"
                variant="primary"
                disabled={busy}
                onPress={() => void handleMarkPaid()}
              />
            ) : null}

            <View style={styles.historySection}>
              <Text style={styles.sectionKicker}>RECENT PAYMENTS</Text>
              {cardEvents.length === 0 ? (
                <Text style={styles.emptyHistory}>No payments recorded yet.</Text>
              ) : (
                cardEvents.slice(0, 8).map((ev, index) => (
                  <View key={ev.id} style={[styles.eventRow, index > 0 && styles.eventDivider]}>
                    <View style={styles.eventCopy}>
                      <Text style={styles.eventTitle}>
                        {ev.billingMonth ? formatMonth(ev.billingMonth) : ev.effectiveDate}
                      </Text>
                      <Text style={styles.eventMeta}>
                        {[ev.effectiveDate, ev.payMode ? PAY_MODE_LABEL[ev.payMode as keyof typeof PAY_MODE_LABEL] : "", ev.note]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                    <Text style={styles.eventAmount}>{formatInr(ev.amount)}</Text>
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
    gap: 10,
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
  keyStrip: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingTop: 2 },
  keyStat: { minWidth: 86, gap: 1 },
  keyLabel: { color: colors.gold, fontSize: 10, lineHeight: 14, letterSpacing: 1.2, fontFamily: fonts.uiSemi },
  keyValue: {
    color: colors.ivory,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiSemi,
  },
  heroFootnote: { color: "rgba(250,248,242,0.78)", fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
  autoPayCue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.sage,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderGood,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  autoPayCueText: { flex: 1, color: colors.emeraldDeep, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiSemi },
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
  eventDivider: { borderTopWidth: 1, borderTopColor: colors.divider, marginTop: 4, paddingTop: 10 },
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
