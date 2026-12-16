import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ComparisonChart } from "../../components/ComparisonChart";
import { useCurrency } from "../../components/CurrencyProvider";
import { Editor, type Field } from "../../components/Editor";
import {
  ActionButton,
  AddButton,
  Card,
  EmptyState,
  Muted,
  RowButton,
  Screen,
  Section,
  SegmentedControl,
} from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import {
  bookStartMonth,
  lineStartMonth,
  linesForMonth,
  loggedAmount,
  monthOfDay,
  nextDueAfter,
} from "../../lib/books";
import { forecastMonth, occursInMonth } from "../../lib/forecast";
import {
  clampedDayInMonth,
  defaultDateForMonth,
  formatOrdinal,
  formatShortDate,
  loanEmiForMonth,
  splitEmi,
  todayIso,
} from "../../lib/loans";
import { formatInr, parseMoney } from "../../lib/money";
import { currentMonth, formatMonth, isMonth, monthIndex, shiftMonth } from "../../lib/months";
import { useStore } from "../../lib/store";
import {
  displaySubscriptionAmount,
  subscriptionsForMonth,
} from "../../lib/subscriptions";
import {
  CATEGORY_HELP_SHORT,
  EXPENSE_SECTION_HELP,
  INCOME_SECTION_HELP,
  canRemoveCategory,
  canRenameCategory,
  categoriesForLinePicker,
  categoriesOrBuiltin,
  expenseCategories,
  isIncomeGroup,
  showExpenseCategory,
  slugifyCategoryKey,
} from "../../lib/categories";
import type { Cadence, Commitment, Direction, ForecastMode, LineCategory, LineGroup, TemplateLine } from "../../lib/types";
import { CADENCE_LABEL, SUBSCRIPTION_CADENCE_LABEL } from "../../lib/types";

function upcomingNote(lines: TemplateLine[]): string {
  const groups = new Map<string, string[]>();
  for (const line of lines) {
    const start = lineStartMonth(line);
    if (!start) continue;
    const names = groups.get(start) ?? [];
    names.push(line.name);
    groups.set(start, names);
  }
  const parts = [...groups.entries()]
    .sort((a, b) => monthIndex(a[0]) - monthIndex(b[0]))
    .map(([month, names]) => {
      const verb = names.length === 1 ? "starts" : "start";
      return `${names.join(", ")} ${verb} ${formatMonth(month)}`;
    });
  return `Coming up: ${parts.join(". ")}. Not in this month's surplus.`;
}

/** Call out a start that is later than the book’s first month. Lines from the beginning stay “every month”. */
function planTiming(line: TemplateLine, viewingMonth: string, bookStart: string): string {
  const start = lineStartMonth(line);
  if (!start || !isMonth(start) || !isMonth(viewingMonth) || !isMonth(bookStart)) return "";
  if (monthIndex(start) <= monthIndex(bookStart)) return "";
  const label = formatMonth(start);
  return start === viewingMonth ? `Starts ${label}` : `Since ${label}`;
}

function lineFieldsPlanFor(categories: { key: string; label: string }[]): Field[] {
  return [
    { key: "name", label: "Name", kind: "text" },
    {
      key: "group",
      label: "Category",
      kind: "select",
      options: categories.map((group) => ({ label: group.label, value: group.key })),
    },
    { key: "amount", label: "Amount", kind: "money" },
    {
      key: "startMonth",
      label: "Starts from month",
      kind: "month",
      hint: "Only applies from this month forward so earlier months stay untouched.",
    },
    {
      key: "scope",
      label: "Applies to",
      kind: "select",
      options: [
        {
          label: "Every month from start",
          value: "baseline",
        },
        { label: "This month only", value: "month" },
      ],
      hint: "Changing the baseline freezes past months since start at the old plan so history doesn’t rewrite.",
    },
  ];
}

const lineFieldsPaid: Field[] = [
  { key: "name", label: "Name", kind: "text" },
  { key: "amount", label: "Paid amount", kind: "money" },
  {
    key: "scope",
    label: "Record",
    kind: "select",
    options: [
      { label: "Save paid for this month", value: "paid" },
      { label: "Clear paid (use plan)", value: "clear" },
    ],
  },
];

const commitmentFields: Field[] = [
  { key: "name", label: "Name", kind: "text" },
  {
    key: "direction",
    label: "Direction",
    kind: "select",
    options: [
      { label: "Money out", value: "out" },
      { label: "Money in", value: "in" },
    ],
  },
  { key: "amount", label: "Amount due", kind: "money" },
  {
    key: "cadence",
    label: "Cadence",
    kind: "select",
    options: (Object.keys(CADENCE_LABEL) as Cadence[]).map((cadence) => ({
      label: CADENCE_LABEL[cadence],
      value: cadence,
    })),
  },
  {
    key: "nextDue",
    label: "Next due month",
    kind: "month",
    allowEmpty: true,
    hint: "Leave blank until you know it. The forecast skips undated bills.",
  },
  { key: "setAside", label: "Put aside every month", kind: "money" },
  {
    key: "active",
    label: "Status",
    kind: "select",
    options: [
      { label: "Active", value: "active" },
      { label: "Closed", value: "closed" },
    ],
  },
];

export default function MonthScreen() {
  const store = useStore();
  useCurrency();
  const now = currentMonth();
  const [month, setMonth] = useState(now);
  const [mode, setMode] = useState<ForecastMode>("plan");
  const [line, setLine] = useState<TemplateLine | "new" | null>(null);
  const [commitment, setCommitment] = useState<Commitment | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [lineNotice, setLineNotice] = useState("");
  const [loggingLoanId, setLoggingLoanId] = useState<string | null>(null);
  const [markingSubId, setMarkingSubId] = useState<string | null>(null);
  const [applyingLoggedLineId, setApplyingLoggedLineId] = useState<string | null>(null);
  const [lineBusy, setLineBusy] = useState(false);
  const [commitmentBusy, setCommitmentBusy] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryNotice, setCategoryNotice] = useState("");
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmRemoveCategoryId, setConfirmRemoveCategoryId] = useState<string | null>(null);

  const startMonth = useMemo(() => bookStartMonth(store, now), [store, now]);
  const activeMonth = monthIndex(month) < monthIndex(startMonth) ? startMonth : month;
  const canGoPrev = monthIndex(activeMonth) > monthIndex(startMonth);
  const isFuture = monthIndex(activeMonth) > monthIndex(now);
  const effectiveMode: ForecastMode = isFuture ? "plan" : mode;

  const paidRows = store.paid?.length ? store.paid : store.actuals;
  const planned = linesForMonth(store.lines, store.overrides, activeMonth, paidRows, "plan", store.spends);
  const effective = linesForMonth(store.lines, store.overrides, activeMonth, paidRows, effectiveMode, store.spends);
  const untagged = store.spends.filter((spend) => spend.lineId == null && spend.spentOn.slice(0, 7) === activeMonth);
  const untaggedTotal = untagged.reduce((sum, spend) => sum + spend.amount, 0);
  const forecast = forecastMonth({
    month: activeMonth,
    lines: planned,
    liabilities: store.liabilities,
    liabilityEvents: store.liabilityEvents,
    commitments: store.commitments,
    subscriptions: store.subscriptions,
    subscriptionPayments: store.subscriptionPayments,
    creditCards: activeMonth === now ? store.creditCards : [],
    placed: store.placements,
  });
  const monthLoans = store.liabilities
    .map((loan) => {
      const amount = loanEmiForMonth(loan, store.liabilityEvents, activeMonth, now);
      const loggedEvent = store.liabilityEvents.find(
        (ev) => ev.liabilityId === loan.id && ev.eventType === "emi_payment" && ev.billingMonth === activeMonth,
      );
      return { loan, amount, loggedEvent };
    })
    .filter((entry) => entry.amount > 0 || entry.loggedEvent !== undefined);
  const monthSubs = subscriptionsForMonth(store.subscriptions ?? [], store.subscriptionPayments ?? [], activeMonth);
  const bareMonth =
    planned.length === 0 &&
    monthLoans.length === 0 &&
    monthSubs.length === 0 &&
    forecast.cardsDue.length === 0 &&
    forecast.setAsides === 0;
  const pickerCategories = useMemo(
    () => categoriesForLinePicker(store.categories, store.lines.map((line) => line.group)),
    [store.categories, store.lines],
  );
  const newLineGroup = pickerCategories.find((item) => !isIncomeGroup(store.categories, item.key))?.key ?? "income";
  const incomeRows = effective.filter((item) => isIncomeGroup(store.categories, item.group));
  const expenseGroups = categoriesOrBuiltin(store.categories).filter((group) => !isIncomeGroup(store.categories, group.key));
  const upcoming = [...store.lines]
    .filter((line) => {
      const start = lineStartMonth(line);
      return Boolean(start && isMonth(start) && monthIndex(start) > monthIndex(activeMonth));
    })
    .sort(
      (a, b) =>
        monthIndex(lineStartMonth(a)) - monthIndex(lineStartMonth(b)) || a.name.localeCompare(b.name),
    );
  const upcomingIncome = upcoming.filter((line) => isIncomeGroup(store.categories, line.group));

  function beginRename(group: LineCategory) {
    setAddingCategory(false);
    setCategoryNotice("");
    setConfirmRemoveCategoryId(null);
    setRenamingCategoryId(group.id);
    setRenameValue(group.label);
  }

  function submitRename(group: LineCategory) {
    const label = renameValue.trim();
    if (!label) {
      setCategoryNotice("Enter a category name.");
      return;
    }
    const known = categoriesOrBuiltin(store.categories);
    if (known.some((item) => item.id !== group.id && item.label.toLowerCase() === label.toLowerCase())) {
      setCategoryNotice("That category already exists.");
      return;
    }
    setCategoryBusy(true);
    setCategoryNotice("");
    void store
      .saveCategory({ label, kind: group.kind, sort: group.sort }, group.id)
      .then(() => {
        setRenamingCategoryId(null);
        setRenameValue("");
        setCategoryBusy(false);
        setNotice(`Renamed category to ${label}. Lines under it stay put.`);
      })
      .catch((cause: unknown) => {
        setCategoryBusy(false);
        setCategoryNotice(cause instanceof Error ? cause.message : "Could not rename this category.");
      });
  }

  function submitRemoveCategory(group: LineCategory) {
    setCategoryBusy(true);
    setCategoryNotice("");
    void store
      .deleteCategory(group.id)
      .then(() => {
        setConfirmRemoveCategoryId(null);
        setCategoryBusy(false);
        setNotice(`Removed ${group.label}. Add a category whenever you want it back.`);
      })
      .catch((cause: unknown) => {
        setCategoryBusy(false);
        setCategoryNotice(cause instanceof Error ? cause.message : "Could not remove this category.");
      });
  }

  function renderPlanLines(rows: TemplateLine[], expense: boolean) {
    return rows.map((item, index) => {
      const override = store.overrides.some((entry) => entry.lineId === item.id && entry.month === activeMonth);
      const paid = paidRows.find((entry) => entry.lineId === item.id && entry.month === activeMonth);
      const baseline = store.lines.find((entry) => entry.id === item.id);
      const planAmount = baseline
        ? (linesForMonth([baseline], store.overrides, activeMonth, paidRows, "plan", store.spends)[0]?.amount ??
          baseline.amount)
        : item.amount;
      const logged = expense ? loggedAmount(store.spends, activeMonth, item.id) : 0;
      const timing = planTiming(baseline ?? item, activeMonth, startMonth);
      const detail = expense
        ? [
            timing,
            `Plan ${formatInr(planAmount)}${override ? " this month" : ""}`,
            paid ? `Paid ${formatInr(paid.amount)}` : "",
            logged > 0 ? `Logged ${formatInr(logged)}` : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : effectiveMode === "paid"
          ? [timing, paid ? `Paid · plan ${formatInr(planAmount)}` : "Using plan (no paid yet)"].filter(Boolean).join(" · ")
          : override && baseline
            ? [timing, `This month · usual ${formatInr(baseline.amount)}`].filter(Boolean).join(" · ")
            : timing
              ? timing.startsWith("Starts ")
                ? `${timing}, then every month`
                : `Every month · ${timing}`
              : "Every month";
      return (
        <View key={item.id} style={styles.lineItem}>
          <RowButton
            divider={index > 0}
            title={item.name}
            detail={detail}
            meta={formatInr(item.amount)}
            onPress={() => {
              setLineNotice("");
              setLineBusy(false);
              setLine(baseline ?? item);
            }}
          />
          {expense && !isFuture && logged > 0 ? (
            <View style={styles.inlineAction}>
              <ActionButton
                label={
                  applyingLoggedLineId === item.id
                    ? "Applying…"
                    : paid && Math.abs(paid.amount - logged) < 0.00001
                      ? "Logged is paid"
                      : "Use logged as paid"
                }
                icon="checkmark-done-outline"
                variant="ghost"
                disabled={applyingLoggedLineId !== null}
                onPress={() => {
                  if (applyingLoggedLineId) return;
                  setNotice("");
                  setApplyingLoggedLineId(item.id);
                  setMode("paid");
                  void store
                    .useLoggedAsPaid(activeMonth, item.id)
                    .then(() => {
                      setNotice(`Paid set to logged ${formatInr(logged)} for ${item.name}.`);
                    })
                    .catch((cause: unknown) => {
                      setNotice(cause instanceof Error ? cause.message : "Could not use the logged total.");
                    })
                    .finally(() => setApplyingLoggedLineId(null));
                }}
              />
            </View>
          ) : null}
        </View>
      );
    });
  }

  function renderUpcomingLines(rows: TemplateLine[], alreadyShown: number) {
    return rows.map((item, index) => {
      const start = lineStartMonth(item);
      return (
        <View key={item.id} style={styles.lineItem}>
          <RowButton
            divider={alreadyShown + index > 0}
            title={item.name}
            detail={`Coming up · Starts ${formatMonth(start)}. Not in this month's surplus.`}
            meta={formatInr(item.amount)}
            onPress={() => {
              setLineNotice("");
              setLineBusy(false);
              setLine(item);
            }}
          />
        </View>
      );
    });
  }

  return (
    <Screen>
      <View style={styles.switcher}>
        {canGoPrev ? (
          <Pressable
            onPress={() =>
              setMonth((value) => {
                const candidate = shiftMonth(monthIndex(value) < monthIndex(startMonth) ? startMonth : value, -1);
                return monthIndex(candidate) < monthIndex(startMonth) ? startMonth : candidate;
              })
            }
            style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}
          >
            <Ionicons name="chevron-back" size={16} color={colors.emeraldDeep} />
            <Text style={styles.arrowText}>Prev</Text>
          </Pressable>
        ) : (
          <View style={styles.arrowSpacer} />
        )}

        <View style={styles.monthCenter}>
          <Text style={styles.month}>{formatMonth(activeMonth)}</Text>
          {activeMonth !== now ? (
            <Pressable onPress={() => setMonth(now)} style={styles.todayChip}>
              <Ionicons name="today-outline" size={12} color={colors.emerald} />
              <Text style={styles.todayText}>Today</Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={() =>
            setMonth((value) => shiftMonth(monthIndex(value) < monthIndex(startMonth) ? startMonth : value, 1))
          }
          style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}
        >
          <Text style={styles.arrowText}>Next</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.emeraldDeep} />
        </Pressable>
      </View>

      {!isFuture ? (
        <SegmentedControl
          options={[
            { label: "Plan", value: "plan", icon: "list-outline" },
            { label: "Paid", value: "paid", icon: "checkmark-done-outline" },
          ]}
          value={effectiveMode}
          onChange={(value) => setMode(value as ForecastMode)}
        />
      ) : (
        <View style={styles.notePad}>
          <Muted>Future months always show the plan. Record paid amounts on this month or past months.</Muted>
        </View>
      )}

      {bareMonth && upcoming.length === 0 ? (
        <Card>
          <EmptyState
            title="No surplus yet"
            body="Income below is money that comes in. Expenses are money that goes out, grouped into categories you can rename. Surplus is income minus those lines, EMIs, card payments, and money set aside."
          />
        </Card>
      ) : (
        <Card>
          <Text style={[styles.surplus, forecast.surplus < 0 && styles.bad]}>{formatInr(forecast.surplus)}</Text>
          <Muted>
            Income {formatInr(forecast.income)} · spend {formatInr(forecast.spend)} · EMIs {formatInr(forecast.emis)}
            {forecast.subscriptions > 0 ? ` · subs ${formatInr(forecast.subscriptions)}` : ""}
            {forecast.cardPayments > 0 ? ` · cards ${formatInr(forecast.cardPayments)}` : ""} · set aside{" "}
            {formatInr(forecast.setAsides)}
          </Muted>
          {forecast.shortfallTotal > 0 ? <Muted>Bills beyond set-aside: {formatInr(forecast.shortfallTotal)}</Muted> : null}
          {forecast.receipts.length > 0 ? (
            <Muted>Includes {forecast.receipts.map((receipt) => receipt.name).join(", ")} from the pinned scenario.</Muted>
          ) : (
            <Muted>Occasional receipts stay out until you place them in a scenario on Dashboard.</Muted>
          )}
          {!isFuture ? <Muted>Surplus stays on the plan. Paid amounts are a check against it. Spend logging stays separate.</Muted> : null}
          {upcoming.length > 0 ? <Muted>{upcomingNote(upcoming)}</Muted> : null}
          {notice ? (
            <Text style={notice.startsWith("Paid set") ? styles.successNotice : styles.notice}>{notice}</Text>
          ) : null}
        </Card>
      )}

      {store.lines.length > 0 || store.spends.length > 0 ? (
        <ComparisonChart title="Compare across months" defaultExpanded={false} endMonth={isFuture ? now : activeMonth} />
      ) : null}

      {planned.length === 0 && upcoming.length === 0 && !bareMonth ? (
        <Card>
          <EmptyState
            title="No income or expense lines in this month"
            body="Income lines are money that comes in. Expense categories are money that goes out. Add a line, or open an earlier month where these amounts already apply."
          />
        </Card>
      ) : null}

      <Section title="Income">
        <View style={styles.sectionIntro}>
          <Muted>{INCOME_SECTION_HELP}</Muted>
        </View>
        <Card>
          {incomeRows.length === 0 && upcomingIncome.length === 0 ? (
            <EmptyState title="No income this month" body="Add a monthly line and choose Income. Salary is the usual starting point." />
          ) : (
            <>
              {renderPlanLines(incomeRows, false)}
              {renderUpcomingLines(upcomingIncome, incomeRows.length)}
            </>
          )}
        </Card>
      </Section>

      <Section title="Expenses">
        <View style={styles.sectionIntro}>
          <Muted>{EXPENSE_SECTION_HELP}</Muted>
        </View>
        {categoryNotice && !addingCategory ? <Text style={styles.notice}>{categoryNotice}</Text> : null}
        {expenseGroups.every((group) => {
          const rows = effective.filter((item) => item.group === group.key);
          const later = upcoming.some((line) => line.group === group.key);
          return !showExpenseCategory(group, rows.length > 0 || later);
        }) ? (
          <Card>
            <EmptyState
              title="No expense categories"
              body="Add a category such as Transport, then put monthly lines under it."
            />
          </Card>
        ) : null}
        {expenseGroups.map((group) => {
          const rows = effective.filter((item) => item.group === group.key);
          const later = upcoming.filter((line) => line.group === group.key);
          if (!showExpenseCategory(group, rows.length > 0 || later.length > 0)) return null;
          const renaming = renamingCategoryId === group.id;
          return (
            <View key={group.key} style={styles.categoryBlock}>
              {renaming ? (
                <View style={styles.categoryRename}>
                  <Muted>
                    Rename {group.label}. Type the new name, then save. Lines under it stay put.
                  </Muted>
                  <TextInput
                    value={renameValue}
                    onChangeText={setRenameValue}
                    editable={!categoryBusy}
                    placeholder="New category name"
                    placeholderTextColor={colors.muted}
                    style={styles.categoryInput}
                    autoFocus
                  />
                  <View style={styles.categoryActions}>
                    <ActionButton
                      label={categoryBusy ? "Saving…" : `Rename ${group.label}`}
                      icon="checkmark-outline"
                      variant="primary"
                      disabled={categoryBusy}
                      onPress={() => submitRename(group)}
                    />
                    <ActionButton
                      label="Cancel"
                      variant="secondary"
                      disabled={categoryBusy}
                      onPress={() => {
                        setRenamingCategoryId(null);
                        setRenameValue("");
                        setCategoryNotice("");
                      }}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.categoryHead}>
                  <Text style={styles.categoryName}>{group.label}</Text>
                  <View style={styles.categoryTools}>
                    {canRenameCategory(group) ? (
                      <Pressable
                        accessibilityLabel={`Rename ${group.label}`}
                        disabled={categoryBusy}
                        onPress={() => beginRename(group)}
                        hitSlop={8}
                        style={styles.iconBtn}
                      >
                        <Ionicons name="pencil-outline" size={16} color={colors.emerald} />
                      </Pressable>
                    ) : null}
                    {canRemoveCategory(group) ? (
                      <Pressable
                        accessibilityLabel={`Remove ${group.label}`}
                        disabled={categoryBusy}
                        onPress={() => {
                          setRenamingCategoryId(null);
                          setCategoryNotice("");
                          setConfirmRemoveCategoryId(group.id);
                        }}
                        hitSlop={8}
                        style={styles.iconBtn}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.coral} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              )}
              {confirmRemoveCategoryId === group.id ? (
                <View style={styles.categoryRename}>
                  <Muted>
                    Remove {group.label} and the lines under it? You can add a new category later.
                  </Muted>
                  <View style={styles.categoryActions}>
                    <ActionButton
                      label={categoryBusy ? "Removing…" : `Remove ${group.label}`}
                      icon="trash-outline"
                      variant="danger"
                      disabled={categoryBusy}
                      onPress={() => submitRemoveCategory(group)}
                    />
                    <ActionButton
                      label="Cancel"
                      variant="secondary"
                      disabled={categoryBusy}
                      onPress={() => setConfirmRemoveCategoryId(null)}
                    />
                  </View>
                </View>
              ) : null}
              <Card>
                {rows.length === 0 && later.length === 0 ? (
                  <EmptyState title="No items yet" body="Add a monthly line and choose this category." />
                ) : (
                  <>
                    {renderPlanLines(rows, true)}
                    {renderUpcomingLines(later, rows.length)}
                  </>
                )}
              </Card>
            </View>
          );
        })}
      </Section>

      <View style={styles.lineActions}>
        <AddButton
          label="Add monthly line"
          icon="add-circle-outline"
          onPress={() => {
            setLineNotice("");
            setLineBusy(false);
            setAddingCategory(false);
            setLine("new");
          }}
        />
        <ActionButton
          label="Add category"
          icon="add-outline"
          variant="secondary"
          disabled={categoryBusy}
          onPress={() => {
            setCategoryNotice("");
            setRenamingCategoryId(null);
            setConfirmRemoveCategoryId(null);
            setAddingCategory((prev) => !prev);
            setNewCategoryName("");
          }}
        />
      </View>
      {addingCategory ? (
        <Card>
          <Muted>{CATEGORY_HELP_SHORT}</Muted>
          <TextInput
            value={newCategoryName}
            onChangeText={setNewCategoryName}
            editable={!categoryBusy}
            placeholder="e.g. Transport"
            placeholderTextColor={colors.muted}
            style={styles.categoryInput}
            autoFocus
          />
          {categoryNotice ? <Text style={styles.notice}>{categoryNotice}</Text> : null}
          <View style={styles.categoryActions}>
            <ActionButton
              label={categoryBusy ? "Adding…" : "Add category"}
              icon="checkmark-outline"
              variant="primary"
              disabled={categoryBusy}
              onPress={() => {
                const label = newCategoryName.trim();
                if (!label) {
                  setCategoryNotice("Enter a category name like Transport.");
                  return;
                }
                const key = slugifyCategoryKey(label);
                const known = categoriesOrBuiltin(store.categories);
                if (known.some((item) => item.key === key || item.label.toLowerCase() === label.toLowerCase())) {
                  setCategoryNotice("That category already exists.");
                  return;
                }
                setCategoryBusy(true);
                setCategoryNotice("");
                const sortBase = store.categories.length > 0 ? store.categories : known;
                const expenseCount = expenseCategories(store.categories).length;
                const sort = Math.max(0, ...sortBase.map((item) => item.sort), expenseCount) + 1;
                void store
                  .saveCategory({ label, kind: "expense", key, sort })
                  .then(() => store.reload())
                  .then(() => {
                    setAddingCategory(false);
                    setNewCategoryName("");
                    setCategoryBusy(false);
                    setCategoryNotice("");
                    setNotice(`Added ${label}. Use Add monthly line to put items under it.`);
                  })
                  .catch((cause: unknown) => {
                    setCategoryBusy(false);
                    setCategoryNotice(cause instanceof Error ? cause.message : "Could not add this category.");
                  });
              }}
            />
            <ActionButton
              label="Cancel"
              variant="secondary"
              disabled={categoryBusy}
              onPress={() => {
                setAddingCategory(false);
                setNewCategoryName("");
                setCategoryNotice("");
              }}
            />
          </View>
        </Card>
      ) : null}

      {untagged.length > 0 ? (
        <Section title="Untagged spends">
          <Card>
            <RowButton
              title="Not on a line"
              detail={`${untagged.length} this month`}
              meta={formatInr(untaggedTotal)}
              interactive={false}
            />
          </Card>
        </Section>
      ) : null}

      {activeMonth === now && store.creditCards.some((card) => card.active) ? (
        <Section title="Credit cards">
          <Card>
            {forecast.cardsDue.map((card, index) => (
              <RowButton
                key={card.id}
                divider={index > 0}
                title={card.name}
                detail={`Used ${formatInr(card.used)} of ${formatInr(card.limit)}`}
                meta={formatInr(card.amount)}
                tone="bad"
                interactive={false}
              />
            ))}
            {forecast.cardsDue.length === 0 ? (
              <EmptyState
                title="No card payment this month"
                body="Update the used balance or due day on Bills if a payment should show here."
              />
            ) : null}
          </Card>
        </Section>
      ) : null}

      {monthSubs.length > 0 ? (
        <Section title="Subscriptions">
          <Card>
            {monthSubs.map((row, index) => {
              const { subscription: sub, payment } = row;
              const today = todayIso();
              const dueDay = payment?.periodStart || sub.nextDue;
              const isAutoPayScheduled = Boolean(
                !payment && sub.active && sub.autoPay && dueDay && monthOfDay(dueDay) === activeMonth && dueDay >= today,
              );
              const isAutoPayLogged = Boolean(payment && payment.note === "Auto-pay");
              const detailParts =
                effectiveMode === "paid"
                  ? payment
                    ? [
                        isAutoPayLogged ? "Auto-pay" : "Paid",
                        payment.paidOn ? formatShortDate(payment.paidOn) : "",
                        SUBSCRIPTION_CADENCE_LABEL[sub.cadence],
                      ]
                    : ["Using plan (no paid yet)", SUBSCRIPTION_CADENCE_LABEL[sub.cadence]]
                  : [
                      SUBSCRIPTION_CADENCE_LABEL[sub.cadence],
                      dueDay ? `due ${formatShortDate(dueDay)}` : "",
                      isAutoPayScheduled ? "Auto-pay scheduled" : sub.autoPay ? "Auto-pay" : "",
                      !sub.active ? "paused" : "",
                    ];
              const canMarkPaid =
                !isFuture &&
                !payment &&
                sub.active &&
                Boolean(sub.nextDue && monthOfDay(sub.nextDue) === activeMonth);
              return (
                <View key={sub.id} style={styles.lineItem}>
                  <RowButton
                    divider={index > 0}
                    title={sub.name}
                    detail={detailParts.filter(Boolean).join(" · ")}
                    meta={formatInr(displaySubscriptionAmount(row, effectiveMode))}
                    tone={payment ? "good" : undefined}
                    interactive={false}
                  />
                  {canMarkPaid ? (
                    <View style={styles.inlineAction}>
                      <ActionButton
                        label={
                          markingSubId === sub.id
                            ? "Marking..."
                            : isAutoPayScheduled
                              ? "Mark paid early"
                              : "Mark paid"
                        }
                        icon="checkmark-circle-outline"
                        variant="ghost"
                        disabled={markingSubId === sub.id}
                        onPress={() => {
                          setNotice("");
                          setMarkingSubId(sub.id);
                          void store
                            .markSubscriptionPaid(sub.id, { amount: sub.amount })
                            .catch((cause: unknown) => {
                              setNotice(cause instanceof Error ? cause.message : "Could not mark this subscription paid.");
                            })
                            .finally(() => setMarkingSubId(null));
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {monthLoans.length > 0 ? (
        <Section title="Loan EMIs">
          <Card>
            {monthLoans.map(({ loan, amount, loggedEvent }, index) => {
              const today = todayIso();
              const debitDate = loan.emiDay ? clampedDayInMonth(activeMonth, loan.emiDay) : null;
              const beforeDebitDate = Boolean(
                debitDate && (activeMonth > now || (activeMonth === now && today < debitDate)),
              );
              const isAutoPayScheduled = Boolean(!loggedEvent && !loan.closed && loan.autoPay && debitDate && beforeDebitDate);
              const isAutoPayLogged = Boolean(loggedEvent && loggedEvent.note === "Auto-pay");
              const split =
                !loggedEvent && !loan.closed && loan.interestRate !== null && loan.balance > 0
                  ? splitEmi(loan.balance, amount, loan.interestRate)
                  : null;
              const splitText =
                split && !split.negativeAmortization
                  ? `Principal ${formatInr(split.principal)} · Interest ${formatInr(split.interest)}`
                  : "";
              const detail = loggedEvent
                ? `${isAutoPayLogged ? "Auto-pay" : "Logged"} · Principal ${formatInr(loggedEvent.principalAmount)} · Interest ${formatInr(loggedEvent.interestAmount)}`
                : isAutoPayScheduled && debitDate
                  ? [`Auto-pay on ${formatShortDate(debitDate)}`, splitText].filter(Boolean).join(" · ")
                  : !loan.closed && loan.autoPay && loan.emiDay
                    ? [`Auto-pay · ${formatOrdinal(loan.emiDay)}`, splitText].filter(Boolean).join(" · ")
                    : !loan.closed && beforeDebitDate && debitDate && activeMonth === now
                      ? [`Due ${formatShortDate(debitDate)}`, splitText].filter(Boolean).join(" · ")
                      : splitText
                        ? `Planned · ${splitText}`
                        : loan.closed
                          ? "Closed loan"
                          : "From Bills";
              const canLog = !isFuture && !loggedEvent && !loan.closed && loan.balance > 0 && amount > 0;
              return (
                <View key={loan.id} style={styles.lineItem}>
                  <RowButton
                    divider={index > 0}
                    title={loan.name}
                    detail={detail}
                    meta={formatInr(loggedEvent ? loggedEvent.amount : amount)}
                    tone={loggedEvent ? "good" : undefined}
                    interactive={false}
                  />
                  {canLog ? (
                    <View style={styles.inlineAction}>
                      <ActionButton
                        label={
                          loggingLoanId === loan.id
                            ? "Logging..."
                            : isAutoPayScheduled
                              ? "Log early"
                              : "Log EMI"
                        }
                        icon="checkmark-circle-outline"
                        variant="ghost"
                        disabled={loggingLoanId === loan.id}
                        onPress={() => {
                          setNotice("");
                          setLoggingLoanId(loan.id);
                          const effectiveDate = defaultDateForMonth(activeMonth, loan.emiDay);
                          const est =
                            loan.interestRate !== null
                              ? splitEmi(loan.balance, amount, loan.interestRate)
                              : { emi: amount, principal: amount, interest: 0, balanceAfter: Math.max(0, loan.balance - amount), negativeAmortization: false };
                          void store
                            .createLiabilityEvent(loan.id, {
                              eventType: "emi_payment",
                              effectiveDate,
                              billingMonth: activeMonth,
                              amount: est.emi,
                              principalAmount: est.principal,
                              interestAmount: est.interest,
                            })
                            .catch((cause: unknown) => {
                              setNotice(cause instanceof Error ? cause.message : "Could not log the EMI.");
                            })
                            .finally(() => setLoggingLoanId(null));
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      <Section title="Commitments">
        <Card>
          {store.commitments.map((item, index) => {
            const due = occursInMonth(item, activeMonth);
            const detail = [
              CADENCE_LABEL[item.cadence],
              item.nextDue ? `next ${formatMonth(item.nextDue)}` : "no due month",
              item.setAside ? `set aside ${formatInr(item.setAside)}` : "no set-aside",
              item.active ? "" : "closed",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <View key={item.id} style={styles.lineItem}>
                <RowButton
                  divider={index > 0}
                  title={item.name}
                  detail={detail}
                  meta={formatInr(item.amount)}
                  tone={due && item.direction === "out" ? "bad" : undefined}
                  onPress={() => {
                    setCommitmentBusy(false);
                    setCommitment(item);
                  }}
                />
                {due && item.cadence !== "monthly" ? (
                  <View style={styles.inlineAction}>
                    <ActionButton
                      label={
                        item.direction === "in"
                          ? "Mark received & advance due date"
                          : "Mark paid & advance due date"
                      }
                      icon="checkmark-circle-outline"
                      variant="ghost"
                      onPress={() => {
                        const nextDue = nextDueAfter(item.cadence, activeMonth);
                        void store.saveCommitment(
                          { ...item, nextDue, active: item.cadence === "once" ? false : item.active },
                          item.id,
                        );
                      }}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
          {store.commitments.length === 0 ? (
            <EmptyState
              title="No occasional bills"
              body="Add a yearly or one-off expense if you set money aside for it. Regular monthly costs belong in the lines above."
            />
          ) : null}
          <AddButton
            label="Add commitment"
            icon="add-circle-outline"
            onPress={() => {
              setCommitmentBusy(false);
              setCommitment("new");
            }}
          />
        </Card>
      </Section>

      <Editor
        visible={line !== null}
        title={line === "new" ? "New line" : effectiveMode === "paid" ? "Record paid" : "Edit plan"}
        fields={
          line === "new" || effectiveMode === "plan"
            ? lineFieldsPlanFor(pickerCategories)
            : lineFieldsPaid
        }
        notice={lineNotice}
        busy={lineBusy}
        initial={
          line && line !== "new"
            ? effectiveMode === "paid"
              ? {
                  name: line.name,
                  amount: String(effective.find((item) => item.id === line.id)?.amount ?? line.amount),
                  scope: "paid",
                }
              : {
                  name: line.name,
                  group: line.group,
                  amount: String(effective.find((item) => item.id === line.id)?.amount ?? line.amount),
                  startMonth: lineStartMonth(line) || activeMonth,
                  scope: store.overrides.some((entry) => entry.lineId === line.id && entry.month === activeMonth)
                    ? "month"
                    : "baseline",
                }
            : { name: "", group: newLineGroup, amount: "0", startMonth: activeMonth, scope: "baseline" }
        }
        onClose={() => {
          if (lineBusy) return;
          setLineNotice("");
          setLine(null);
        }}
        onSubmit={(values) => {
          if (lineBusy) return;
          const amount = parseMoney(values.amount);
          const existing = line && line !== "new" ? line : null;
          const finish = () => {
            setLineBusy(false);
            setLineNotice("");
            setLine(null);
          };
          const fail = (cause: unknown) => {
            setLineBusy(false);
            setLineNotice(cause instanceof Error ? cause.message : "Could not save this line.");
          };

          if (effectiveMode === "paid" && existing) {
            setLineBusy(true);
            if (values.scope === "clear") {
              void store.clearPaid(activeMonth, existing.id).then(finish).catch(fail);
              return;
            }
            void store.setPaid(activeMonth, existing.id, amount).then(finish).catch(fail);
            return;
          }

          const rawStart = (values.startMonth ?? "").trim();
          const resolvedStart = rawStart || (existing ? lineStartMonth(existing) || activeMonth : activeMonth);
          if (resolvedStart && !isMonth(resolvedStart)) {
            setLineNotice("Use a start month like 2026-11.");
            return;
          }
          setLineNotice("");
          setLineBusy(true);

          const group = (values.group || existing?.group || newLineGroup) as LineGroup;
          const name = values.name.trim() || "Line";
          if (values.scope === "month" && existing) {
            void store
              .setOverride(activeMonth, existing.id, amount)
              .then(() => {
                if (name !== existing.name || group !== existing.group || resolvedStart !== lineStartMonth(existing)) {
                  return store.saveLine({ ...existing, name, group, startMonth: resolvedStart }, existing.id);
                }
                return undefined;
              })
              .then(finish)
              .catch(fail);
            return;
          }
          const sort = existing?.sort ?? store.lines.filter((item) => item.group === group).length + 1;
          void store
            .saveLine({ name, group, amount, sort, startMonth: resolvedStart }, existing?.id)
            .then(async () => {
              if (existing && monthIndex(activeMonth) >= monthIndex(currentMonth())) {
                await store.clearOverride(activeMonth, existing.id);
              }
              finish();
            })
            .catch(fail);
        }}
        onDelete={
          line && line !== "new" && effectiveMode === "plan"
            ? () => {
                if (lineBusy) return;
                setLineBusy(true);
                void store
                  .deleteLine(line.id)
                  .then(() => {
                    setLineBusy(false);
                    setLine(null);
                  })
                  .catch((cause: unknown) => {
                    setLineBusy(false);
                    setLineNotice(cause instanceof Error ? cause.message : "Could not remove this line.");
                  });
              }
            : undefined
        }
      />

      <Editor
        visible={commitment !== null}
        title={commitment === "new" ? "New commitment" : "Edit commitment"}
        fields={commitmentFields}
        busy={commitmentBusy}
        initial={
          commitment && commitment !== "new"
            ? {
                name: commitment.name,
                direction: commitment.direction,
                amount: String(commitment.amount),
                cadence: commitment.cadence,
                nextDue: commitment.nextDue,
                setAside: String(commitment.setAside),
                active: commitment.active ? "active" : "closed",
              }
            : { name: "", direction: "out", amount: "0", cadence: "yearly", nextDue: "", setAside: "0", active: "active" }
        }
        onClose={() => {
          if (commitmentBusy) return;
          setNotice("");
          setCommitment(null);
        }}
        onSubmit={(values) => {
          if (commitmentBusy) return;
          const nextDue = values.nextDue.trim();
          if (nextDue && !isMonth(nextDue)) {
            setNotice("Use a month like 2026-11.");
            return;
          }
          setNotice("");
          setCommitmentBusy(true);
          const input = {
            name: values.name.trim() || "Commitment",
            direction: (values.direction || "out") as Direction,
            amount: parseMoney(values.amount),
            cadence: (values.cadence || "yearly") as Cadence,
            nextDue,
            setAside: parseMoney(values.setAside),
            active: values.active !== "closed",
          };
          const id = commitment && commitment !== "new" ? commitment.id : undefined;
          void store
            .saveCommitment(input, id)
            .then(() => {
              setCommitmentBusy(false);
              setCommitment(null);
            })
            .catch((cause: unknown) => {
              setCommitmentBusy(false);
              setNotice(cause instanceof Error ? cause.message : "Could not save this commitment.");
            });
        }}
        notice={notice}
        onDelete={
          commitment && commitment !== "new"
            ? () => {
                if (commitmentBusy) return;
                setCommitmentBusy(true);
                void store
                  .deleteCommitment(commitment.id)
                  .then(() => {
                    setCommitmentBusy(false);
                    setCommitment(null);
                  })
                  .catch((cause: unknown) => {
                    setCommitmentBusy(false);
                    setNotice(cause instanceof Error ? cause.message : "Could not remove this commitment.");
                  });
              }
            : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  switcher: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  arrowBtn: {
    minWidth: 74,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  arrowSpacer: { minWidth: 74 },
  pressed: { opacity: 0.72 },
  arrowText: { color: colors.emeraldDeep, fontSize: 13, lineHeight: 17, fontFamily: fonts.uiSemi },
  monthCenter: { flex: 1, alignItems: "center", gap: 3, minWidth: 0 },
  month: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.4,
    fontFamily: fonts.display,
    textAlign: "center",
  },
  todayChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.sage,
  },
  todayText: { color: colors.emeraldDeep, fontSize: 11, lineHeight: 14, fontFamily: fonts.uiSemi },
  notePad: { paddingHorizontal: 4 },
  surplus: {
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: colors.emerald,
    fontFamily: fonts.display,
  },
  bad: { color: colors.coral },
  lineItem: { width: "100%", minWidth: 0 },
  inlineAction: { alignItems: "flex-start", paddingBottom: 4 },
  lineActions: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  categoryInput: {
    width: "100%",
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
  },
  categoryActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  sectionIntro: { paddingHorizontal: 4, marginTop: -2 },
  categoryBlock: { width: "100%", minWidth: 0, gap: 8 },
  categoryHead: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 4,
  },
  categoryName: { color: colors.ink, fontSize: 16, lineHeight: 22, fontFamily: fonts.uiSemi, flex: 1 },
  categoryTools: { flexDirection: "row", alignItems: "center", gap: 4 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
  },
  categoryRename: { width: "100%", minWidth: 0, gap: 8 },
  notice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  successNotice: { color: colors.green, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
});
