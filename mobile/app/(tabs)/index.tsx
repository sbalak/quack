import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ComparisonChart } from "../../components/ComparisonChart";
import { CurrencyPicker } from "../../components/CurrencyPicker";
import { useCurrency } from "../../components/CurrencyProvider";
import { ScenarioBoard } from "../../components/ScenarioBoard";
import { SharingSection } from "../../components/SharingSection";
import { UpcomingReminders } from "../../components/UpcomingReminders";
import {
  ActionButton,
  Card,
  EmptyState,
  HeroMoney,
  Muted,
  PulseStat,
  Screen,
  Section,
  UtilizationBar,
} from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import { ApiError } from "../../lib/api";
import { linesForMonth, placementsFromScenario } from "../../lib/books";
import { nextCardDueLabel, utilization } from "../../lib/cards";
import { buildAdvice, commitRoom, forecastMonth } from "../../lib/forecast";
import { formatInr, formatPercent } from "../../lib/money";
import { downloadExport, downloadJsonBackup } from "../../lib/exportFile";
import { currentMonth, formatMonth, shiftMonth } from "../../lib/months";
import { useSession } from "../../lib/session";
import { useStore } from "../../lib/store";

export default function DashboardScreen() {
  const store = useStore();
  const session = useSession();
  const currency = useCurrency();
  const [accountNote, setAccountNote] = useState("");
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [confirmResetBook, setConfirmResetBook] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [resettingBook, setResettingBook] = useState(false);
  const isMember = store.me?.book.role === "member";
  const ownerEmail = store.me?.book.ownerEmail || store.sharing?.sharedBook?.ownerEmail || "";
  const month = currentMonth();
  const next = shiftMonth(month, 1);
  const placed = store.placements;

  const paidRows = store.paid?.length ? store.paid : store.actuals;
  const currentForecast = forecastMonth({
    month,
    lines: linesForMonth(store.lines, store.overrides, month, paidRows, "plan", store.spends),
    liabilities: store.liabilities,
    liabilityEvents: store.liabilityEvents,
    commitments: store.commitments,
    subscriptions: store.subscriptions,
    subscriptionPayments: store.subscriptionPayments,
    creditCards: store.creditCards,
    placed,
  });
  const nextForecast = forecastMonth({
    month: next,
    lines: linesForMonth(store.lines, store.overrides, next, paidRows, "plan", store.spends),
    liabilities: store.liabilities,
    liabilityEvents: store.liabilityEvents,
    commitments: store.commitments,
    subscriptions: store.subscriptions,
    subscriptionPayments: store.subscriptionPayments,
    creditCards: [],
    placed,
  });

  const room = useMemo(
    () =>
      commitRoom({
        start: month,
        commitments: store.commitments,
        placed: placementsFromScenario(store.pinnedScenarioId, store.scenarioPlacements),
      }),
    [month, store.commitments, store.pinnedScenarioId, store.scenarioPlacements],
  );

  const advice = buildAdvice(currentForecast, nextForecast, room);

  const funds = sum(
    store.positions.filter((position) => position.kind === "mutual_fund"),
    (position) => position.current,
  );
  const equities = sum(
    store.positions.filter((position) => position.kind === "stock"),
    (position) => position.current,
  );
  const gold = sum(
    store.positions.filter((position) => position.kind === "gold"),
    (position) => position.current,
  );
  const property = sum(
    store.positions.filter((position) => position.kind === "property"),
    (position) => position.current,
  );
  const retirementTotal = sum(store.retirement, (account) => account.balance);
  const loanTotal = sum(
    store.liabilities.filter((loan) => !loan.closed),
    (loan) => loan.balance,
  );
  const cardDebt = sum(
    store.creditCards.filter((card) => card.active),
    (card) => card.used,
  );
  const assets = funds + equities + gold + property + retirementTotal;
  const net = assets - loanTotal - cardDebt;
  const pinned = store.scenarios.find((item) => item.id === store.pinnedScenarioId);
  const activeCards = store.creditCards.filter((card) => card.active);
  const hasLines = store.lines.length > 0;
  const hasBalances =
    store.positions.length + store.retirement.length + store.liabilities.length + store.creditCards.length > 0;
  const fresh =
    !hasLines &&
    !hasBalances &&
    store.commitments.length === 0 &&
    store.spends.length === 0 &&
    (store.subscriptions ?? []).length === 0;
  const mix = (
    [
      ["Mutual funds", funds],
      ["Equities", equities],
      ["Gold", gold],
      ["Property", property],
      ["Retirement", retirementTotal],
    ] as const
  ).filter(([, value]) => value !== 0);

  return (
    <Screen>
      <View style={styles.brandHeader}>
        <Text style={styles.brand}>Quack</Text>
        <Text style={styles.kicker}>{formatMonth(month)}</Text>
      </View>

      {fresh ? (
        <Card>
          <EmptyState
            title="Your book is empty"
            body="On Month, income is money that comes in and expenses are money that goes out, grouped into categories. Log a purchase on Spend. Add investments on Wealth when you want net worth."
          />
        </Card>
      ) : hasBalances ? (
        <View style={styles.heroBlock}>
          <HeroMoney label="Net worth" value={formatInr(net)} tone={net < 0 ? "bad" : "neutral"} />
          <View style={styles.heroFootnote}>
            <Muted>Balances you last entered. Cards count as debt.</Muted>
          </View>
        </View>
      ) : (
        <Card>
          <EmptyState
            title="No balances yet"
            body="Add an investment on Wealth, or a loan/card on Bills. Net worth stays off this screen until one of those exists."
          />
        </Card>
      )}

      {!fresh && hasLines ? (
        <View style={styles.pulseRow}>
          <PulseStat
            label="This month"
            value={formatInr(currentForecast.surplus)}
            hint={pinned ? pinned.name : "No scenario pinned"}
            tone={currentForecast.surplus < 0 ? "bad" : "good"}
          />
          <PulseStat
            label="Next month"
            value={formatInr(nextForecast.surplus)}
            hint={formatMonth(next)}
            tone={nextForecast.surplus < 0 ? "bad" : "good"}
          />
        </View>
      ) : !fresh ? (
        <Card>
          <EmptyState
            title="No month plan"
            body="Open Month. Income is money in. Expenses are money out, grouped into categories you can rename. Surplus shows up after those amounts exist."
          />
        </Card>
      ) : null}

      {!fresh && (hasLines || store.spends.length > 0 || store.commitments.length > 0) ? (
        <ComparisonChart title="Plan vs Paid" defaultExpanded={true} endMonth={month} />
      ) : null}

      <UpcomingReminders />

      {activeCards.length > 0 ? (
        <Section title="Credit cards">
          <View style={styles.cardStrip}>
            {activeCards.map((card) => {
              const due = nextCardDueLabel(card);
              const util = utilization(card);
              return (
                <Card key={card.id} style={styles.cardTile}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardCopy}>
                      <Text style={styles.cardName}>{card.name}</Text>
                      <Text style={styles.cardMeta}>
                        Due in {due.days}d · {formatPercent(util * 100)} used
                      </Text>
                    </View>
                    <Text style={styles.cardAmount}>{formatInr(card.used)}</Text>
                  </View>
                  {card.limit > 0 ? (
                    <UtilizationBar used={card.used} limit={card.limit} />
                  ) : (
                    <Muted>No credit limit on this card. Set one under Bills before a used-balance bar can show.</Muted>
                  )}
                  <Muted>Edit under Bills, Credit cards.</Muted>
                </Card>
              );
            })}
          </View>
        </Section>
      ) : null}

      <ScenarioBoard start={month} />

      {!fresh && (hasLines || activeCards.length > 0 || store.commitments.length > 0) ? (
        <Section title="Advice">
          <Card>
            {advice.length === 0 ? (
              <EmptyState title="Nothing to flag" body="This month’s plan has no shortfall, card pressure, or uncovered bill." />
            ) : (
              advice.map((line, index) => (
                <Text key={line} style={[styles.advice, index > 0 && styles.adviceDivider]}>
                  {line}
                </Text>
              ))
            )}
          </Card>
        </Section>
      ) : null}

      {hasBalances ? (
        <Section title="Mix">
          <Card>
            {mix.length === 0 && loanTotal === 0 && cardDebt === 0 ? (
              <EmptyState
                title="Nothing in the mix"
                body="Rows appear when a balance is above zero. Update an investment on Wealth."
              />
            ) : (
              <>
                {mix.map(([label, value], index) => (
                  <View key={label} style={[styles.split, index > 0 && styles.splitDivider]}>
                    <Text style={styles.label}>{label}</Text>
                    <Text style={styles.amount}>{formatInr(value)}</Text>
                    <Text style={styles.share}>{formatPercent(assets ? (value / assets) * 100 : 0)}</Text>
                  </View>
                ))}
                {loanTotal > 0 ? (
                  <View style={[styles.split, mix.length > 0 && styles.splitDivider]}>
                    <Text style={styles.label}>Loans</Text>
                    <Text style={[styles.amount, styles.bad]}>{formatInr(loanTotal)}</Text>
                    <Text style={styles.share} />
                  </View>
                ) : null}
                {cardDebt > 0 ? (
                  <View style={[styles.split, (mix.length > 0 || loanTotal > 0) && styles.splitDivider]}>
                    <Text style={styles.label}>Cards</Text>
                    <Text style={[styles.amount, styles.bad]}>{formatInr(cardDebt)}</Text>
                    <Text style={styles.share} />
                  </View>
                ) : null}
              </>
            )}
          </Card>
        </Section>
      ) : null}

      <SharingSection />

      <Section title="Account">
        <Card>
          {store.me?.email ? <Muted>{store.me.email}</Muted> : <Muted>{session.email}</Muted>}
          <Muted>
            {isMember
              ? `Viewing ${ownerEmail ? `${ownerEmail}’s` : "a"} shared book. You keep your own sign-in and can edit everything here.`
              : "Your books stay on this email. There is no public profile."}
          </Muted>
          <CurrencyPicker
            value={currency.code}
            disabled={deletingAccount || resettingBook}
            onChange={currency.setCurrency}
          />
          <View style={styles.accountActions}>
            <ActionButton
              label="Export"
              icon="download-outline"
              variant="secondary"
              disabled={deletingAccount || resettingBook}
              onPress={() => {
                setAccountNote("");
                setConfirmDeleteAccount(false);
                setConfirmResetBook(false);
                void downloadExport()
                  .then(() => setAccountNote("Export ready."))
                  .catch((cause: unknown) => {
                    if (cause instanceof ApiError && cause.status === 401) return;
                    setAccountNote(cause instanceof Error ? cause.message : "Could not export your books.");
                  });
              }}
            />
            {!isMember ? (
              <ActionButton
                label="Start fresh"
                icon="refresh-outline"
                variant="secondary"
                disabled={deletingAccount || resettingBook}
                onPress={() => {
                  setAccountNote("");
                  setConfirmDeleteAccount(false);
                  setConfirmResetBook(true);
                }}
              />
            ) : null}
            <ActionButton
              label="Sign out"
              icon="log-out-outline"
              variant="secondary"
              disabled={deletingAccount || resettingBook}
              onPress={() => void session.signOut()}
            />
            <ActionButton
              label="Delete account"
              icon="trash-outline"
              variant="danger"
              disabled={deletingAccount || resettingBook}
              onPress={() => {
                setAccountNote("");
                setConfirmResetBook(false);
                setConfirmDeleteAccount(true);
              }}
            />
          </View>
          {confirmResetBook ? (
            <View style={styles.deleteConfirmBox}>
              <Text style={styles.deleteConfirmText}>
                This wipes your book and loads a starter: Salary under Income, plus sample expenses under Housing and
                Groceries. You can rename or replace those categories. A JSON backup downloads first.
              </Text>
              <View style={styles.deleteConfirmActions}>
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
                    setAccountNote("");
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
                        setAccountNote("Backup saved. Fresh starter template loaded.");
                      } catch (cause: unknown) {
                        if (cause instanceof ApiError && cause.status === 401) return;
                        setAccountNote(cause instanceof Error ? cause.message : "Could not reset your book.");
                      } finally {
                        setResettingBook(false);
                      }
                    })();
                  }}
                />
              </View>
            </View>
          ) : null}
          {confirmDeleteAccount ? (
            <View style={styles.deleteConfirmBox}>
              <Text style={styles.deleteConfirmText}>
                {isMember
                  ? `This permanently deletes your Quack account and removes your access. ${
                      ownerEmail ? `${ownerEmail}’s` : "The owner’s"
                    } shared book will not be affected.`
                  : "This permanently deletes your Quack account and books."}
              </Text>
              <View style={styles.deleteConfirmActions}>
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
                    setAccountNote("");
                    setDeletingAccount(true);
                    void store
                      .deleteMe()
                      .then(() => session.signOut({ skipServerLogout: true }))
                      .catch((cause: unknown) => {
                        setDeletingAccount(false);
                        setConfirmDeleteAccount(false);
                        if (cause instanceof ApiError && cause.status === 401) return;
                        setAccountNote(cause instanceof Error ? cause.message : "Could not delete the account.");
                      });
                  }}
                />
              </View>
            </View>
          ) : null}
          {accountNote ? <Text style={styles.accountNote}>{accountNote}</Text> : null}
        </Card>
      </Section>
    </Screen>
  );
}

function sum<T>(items: T[], read: (item: T) => number) {
  return items.reduce((total, item) => total + read(item), 0);
}

const styles = StyleSheet.create({
  brandHeader: { width: "100%", paddingHorizontal: 4, gap: 2 },
  brand: {
    color: colors.emeraldDeep,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -0.8,
    fontFamily: fonts.wordmark,
  },
  kicker: {
    color: colors.amber,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 2.2,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  heroBlock: { width: "100%", gap: 6 },
  heroFootnote: { paddingHorizontal: 4 },
  pulseRow: { width: "100%", flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cardStrip: { width: "100%", gap: 10 },
  cardTile: { gap: 6 },
  cardTop: { width: "100%", minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  cardCopy: { flex: 1, minWidth: 0, gap: 2 },
  cardName: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiMedium },
  cardMeta: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  cardAmount: {
    color: colors.ink,
    fontFamily: fonts.uiBold,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  advice: { color: colors.ink, fontSize: 14, lineHeight: 21, fontFamily: fonts.ui },
  adviceDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    marginTop: 8,
    paddingTop: 8,
  },
  split: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 5,
  },
  splitDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 7,
  },
  label: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 14, lineHeight: 20, fontFamily: fonts.ui },
  amount: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiMedium,
    flexShrink: 0,
  },
  share: {
    minWidth: 48,
    textAlign: "right",
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.ui,
    flexShrink: 0,
  },
  bad: { color: colors.coral },
  accountActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  deleteConfirmBox: {
    width: "100%",
    minWidth: 0,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.borderBad,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
    marginTop: 4,
    overflow: "hidden",
  },
  deleteConfirmText: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  deleteConfirmActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  accountNote: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
});
