import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { CardDetailModal } from "../../components/CardDetailModal";
import { useCurrency } from "../../components/CurrencyProvider";
import { CardFormModal } from "../../components/CardFormModal";
import { LoanDetailModal } from "../../components/LoanDetailModal";
import { LoanFormModal } from "../../components/LoanFormModal";
import { SubscriptionDetailModal } from "../../components/SubscriptionDetailModal";
import { SubscriptionFormModal } from "../../components/SubscriptionFormModal";
import { AddButton, Card, EmptyState, Muted, RowButton, Screen, Section, UtilizationBar } from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import { cardAutoPayLabel, nextCardDueLabel, utilization } from "../../lib/cards";
import {
  dueUnloggedMonths,
  formatOrdinal,
  formatRate,
  formatShortDate,
  loanEventsFor,
  scheduledAutoPayThisMonth,
  simulateLiability,
  todayIso,
} from "../../lib/loans";
import { formatInr } from "../../lib/money";
import { currentMonth, formatMonthShort } from "../../lib/months";
import { useStore } from "../../lib/store";
import type { CreditCard, Liability, Subscription } from "../../lib/types";
import { PAY_MODE_LABEL, SUBSCRIPTION_CADENCE_LABEL } from "../../lib/types";

export default function BalancesScreen() {
  const store = useStore();
  useCurrency();
  const now = currentMonth();
  const today = todayIso();
  const [detailCardId, setDetailCardId] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<CreditCard | "new" | null>(null);
  const [detailLoanId, setDetailLoanId] = useState<string | null>(null);
  const [editingLoan, setEditingLoan] = useState<Liability | "new" | null>(null);
  const [detailSubId, setDetailSubId] = useState<string | null>(null);
  const [editingSub, setEditingSub] = useState<Subscription | "new" | null>(null);
  const [showClosedLoans, setShowClosedLoans] = useState(false);

  const detailLoan = detailLoanId ? store.liabilities.find((item) => item.id === detailLoanId) ?? null : null;
  const detailCard = detailCardId ? store.creditCards.find((item) => item.id === detailCardId) ?? null : null;
  const detailSub = detailSubId ? store.subscriptions.find((item) => item.id === detailSubId) ?? null : null;

  const openLoans = store.liabilities.filter((item) => !item.closed);
  const closedLoans = store.liabilities.filter((item) => item.closed);
  const cards = store.creditCards.filter((item) => item.active);
  const closedCards = store.creditCards.filter((item) => !item.active);
  const activeSubs = (store.subscriptions ?? []).filter((item) => item.active);
  const pausedSubs = (store.subscriptions ?? []).filter((item) => !item.active);

  return (
    <Screen>
      {cards.length + openLoans.length + activeSubs.length > 0 ? (
        <View style={styles.introPad}>
          <Muted>Tap any row to update it.</Muted>
        </View>
      ) : null}

      <Section title="Credit cards">
        <Card>
          {cards.map((item, index) => {
            const due = nextCardDueLabel(item);
            const util = utilization(item);
            const auto = cardAutoPayLabel(item);
            return (
              <View key={item.id} style={[styles.cardBlock, index > 0 && styles.stackedItem]}>
                <RowButton
                  divider={false}
                  title={item.name}
                  detail={[`Due in ${due.days}d`, PAY_MODE_LABEL[item.payMode], auto].filter(Boolean).join(" · ")}
                  meta={formatInr(item.used)}
                  tone={util >= 0.7 ? "bad" : undefined}
                  onPress={() => setDetailCardId(item.id)}
                />
                {item.limit > 0 ? (
                  <>
                    <UtilizationBar used={item.used} limit={item.limit} />
                    <Text style={styles.utilLabel}>
                      {Math.round(util * 100)}% of {formatInr(item.limit)} · tap to mark paid or edit
                    </Text>
                  </>
                ) : (
                  <Text style={styles.utilLabel}>No credit limit yet. Tap the card and enter one before a bar can show.</Text>
                )}
              </View>
            );
          })}
          {cards.length === 0 ? (
            <EmptyState
              title="No active cards"
              body="Add a card to track what you’ve used, the limit, and the due day."
            />
          ) : null}
          <AddButton label="Add credit card" icon="add-circle-outline" onPress={() => setEditingCard("new")} />
          {closedCards.length > 0 ? (
            <View style={styles.closedGroup}>
              <Muted>Closed cards</Muted>
              {closedCards.map((item, index) => (
                <RowButton
                  key={item.id}
                  divider={index > 0}
                  title={item.name}
                  detail="Closed"
                  meta={formatInr(item.used)}
                  onPress={() => setDetailCardId(item.id)}
                />
              ))}
            </View>
          ) : null}
        </Card>
      </Section>

      <Section title="Subscriptions">
        <Card>
          {activeSubs.map((item, index) => (
            <RowButton
              key={item.id}
              divider={index > 0}
              title={item.name}
              detail={[
                SUBSCRIPTION_CADENCE_LABEL[item.cadence],
                item.nextDue ? `next ${item.nextDue}` : "no due date",
                item.autoPay ? "Auto-pay" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              meta={formatInr(item.amount)}
              onPress={() => setDetailSubId(item.id)}
            />
          ))}
          {activeSubs.length === 0 ? (
            <EmptyState
              title="No subscriptions"
              body="Track Netflix, Spotify, or any recurring charge with a next due date."
            />
          ) : null}
          <AddButton label="Add subscription" icon="add-circle-outline" onPress={() => setEditingSub("new")} />
          {pausedSubs.length > 0 ? (
            <View style={styles.closedGroup}>
              <Muted>Paused</Muted>
              {pausedSubs.map((item, index) => (
                <RowButton
                  key={item.id}
                  divider={index > 0}
                  title={item.name}
                  detail="Paused"
                  meta={formatInr(item.amount)}
                  onPress={() => setDetailSubId(item.id)}
                />
              ))}
            </View>
          ) : null}
        </Card>
      </Section>

      <Section title="Loans">
        <Card>
          {openLoans.length === 0 ? (
            <EmptyState
              title="No open loans"
              body="Add a loan with your remaining balance, EMI, and interest rate to track payoff, rate updates, and prepayments."
            />
          ) : null}
          {openLoans.map((item, index) => {
            const events = loanEventsFor(item.id, store.liabilityEvents);
            const sim = simulateLiability(item, events, now);
            const dueMonths = dueUnloggedMonths(item, events, now, today);
            const scheduledThisMonth = scheduledAutoPayThisMonth(item, events, today);
            const detailParts = [
              `EMI ${formatInr(item.emi)}`,
              item.interestRate !== null ? formatRate(item.interestRate) : "",
              item.autoPay && item.emiDay ? `Auto-pay · ${formatOrdinal(item.emiDay)}` : "",
              sim && !sim.negativeAmortization
                ? sim.capped
                  ? "50+ yrs left"
                  : `${sim.remainingMonths} EMIs left${sim.payoffMonth ? ` (${formatMonthShort(sim.payoffMonth)})` : ""}`
                : "",
            ].filter(Boolean);

            return (
              <Pressable
                key={item.id}
                onPress={() => setDetailLoanId(item.id)}
                style={({ pressed }) => [styles.loanCard, index > 0 && styles.stackedItem, pressed && styles.loanPressed]}
              >
                <View style={styles.loanTop}>
                  <View style={styles.loanCopy}>
                    <Text style={styles.loanName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.loanSubtitle} numberOfLines={2}>
                      {detailParts.join(" · ")}
                    </Text>
                  </View>
                  <View style={styles.loanRight}>
                    <Text style={styles.loanBalance} numberOfLines={1}>
                      {formatInr(item.balance)}
                    </Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.muted} />
                  </View>
                </View>

                {sim?.negativeAmortization ? (
                  <Text style={styles.loanAlertInline}>EMI is below monthly interest — tap to adjust</Text>
                ) : item.interestRate === null ? (
                  <Text style={styles.loanHintInline}>Tap to add interest rate</Text>
                ) : item.autoPay ? (
                  scheduledThisMonth ? (
                    <Text style={styles.loanScheduledInline}>
                      Auto-pay on {formatShortDate(scheduledThisMonth)}
                    </Text>
                  ) : null
                ) : dueMonths.length > 0 ? (
                  <Text style={styles.loanDueInline}>
                    {dueMonths.length === 1
                      ? `${formatMonthShort(dueMonths[0])} EMI due`
                      : `${dueMonths.length} EMIs due`}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          <AddButton label="Add loan" icon="add-circle-outline" onPress={() => setEditingLoan("new")} />
        </Card>
      </Section>

      {closedLoans.length > 0 ? (
        <Section
          title={`Closed loans (${closedLoans.length})`}
          icon="archive-outline"
          expanded={showClosedLoans}
          onPress={() => setShowClosedLoans((prev) => !prev)}
        >
          {showClosedLoans ? (
            <Card>
              {closedLoans.map((item, index) => (
                <RowButton
                  key={item.id}
                  divider={index > 0}
                  title={item.name}
                  detail={item.closedMonth ? `Closed ${formatMonthShort(item.closedMonth)}` : "Closed"}
                  meta={formatInr(item.balance)}
                  onPress={() => setDetailLoanId(item.id)}
                />
              ))}
            </Card>
          ) : null}
        </Section>
      ) : null}

      <CardDetailModal
        visible={detailCard !== null}
        card={detailCard}
        events={store.creditCardEvents}
        onClose={() => setDetailCardId(null)}
        onEdit={(target) => {
          setDetailCardId(null);
          setEditingCard(target);
        }}
        onCreateEvent={store.createCardEvent}
      />

      <CardFormModal
        visible={editingCard !== null}
        card={editingCard === "new" ? null : editingCard}
        onClose={() => setEditingCard(null)}
        onSave={store.saveCreditCard}
        onDelete={store.deleteCreditCard}
      />

      <SubscriptionDetailModal
        visible={detailSub !== null}
        subscription={detailSub}
        payments={store.subscriptionPayments}
        onClose={() => setDetailSubId(null)}
        onEdit={(target) => {
          setDetailSubId(null);
          setEditingSub(target);
        }}
        onMarkPaid={store.markSubscriptionPaid}
      />

      <SubscriptionFormModal
        visible={editingSub !== null}
        subscription={editingSub === "new" ? null : editingSub}
        onClose={() => setEditingSub(null)}
        onSave={store.saveSubscription}
        onDelete={store.deleteSubscription}
      />

      <LoanDetailModal
        visible={detailLoan !== null}
        loan={detailLoan}
        events={store.liabilityEvents}
        onClose={() => setDetailLoanId(null)}
        onEdit={(target) => {
          setDetailLoanId(null);
          setEditingLoan(target);
        }}
        onCreateEvent={store.createLiabilityEvent}
        onDeleteEvent={store.deleteLiabilityEvent}
      />

      <LoanFormModal
        visible={editingLoan !== null}
        loan={editingLoan === "new" ? null : editingLoan}
        onClose={() => setEditingLoan(null)}
        onSave={store.saveLiability}
        onDelete={store.deleteLiability}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  introPad: { width: "100%", paddingHorizontal: 4 },
  cardBlock: {
    width: "100%",
    minWidth: 0,
    overflow: "hidden",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.mist,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  stackedItem: { marginTop: 10 },
  utilLabel: { color: colors.muted, fontSize: 11, lineHeight: 16, fontFamily: fonts.ui },
  closedGroup: { width: "100%", gap: 4, paddingTop: 6 },
  loanCard: {
    width: "100%",
    minWidth: 0,
    overflow: "hidden",
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 13,
    backgroundColor: colors.mist,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  loanPressed: { opacity: 0.78 },
  loanTop: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  loanCopy: { flex: 1, minWidth: 0, gap: 2 },
  loanName: { color: colors.ink, fontSize: 16, lineHeight: 21, fontFamily: fonts.uiBold },
  loanSubtitle: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  loanRight: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0, maxWidth: "46%" },
  loanBalance: {
    color: colors.emeraldDeep,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiBold,
  },
  loanAlertInline: { color: colors.coral, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium },
  loanHintInline: { color: colors.amber, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium },
  loanDueInline: { color: colors.emerald, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiSemi },
  loanScheduledInline: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium },
});
