import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Editor, type Field } from "./Editor";
import { ActionButton, AddButton, Card, CommitRow, EmptyState, Muted, ScenarioChip, Section } from "./ui";
import { colors, fonts } from "./theme";
import { linesForMonth, placementsFromScenario } from "../lib/books";
import { commitRoom, forecastHorizon } from "../lib/forecast";
import { formatInr, parseMoney } from "../lib/money";
import { formatMonth, formatMonthShort, isMonth, shiftMonth } from "../lib/months";
import { useStore } from "../lib/store";
import type { Commitment } from "../lib/types";

const receiptFields: Field[] = [
  { key: "name", label: "Name", kind: "text", hint: "One-off money-in: bonus, RSU, gift, freelance, etc." },
  { key: "amount", label: "Amount", kind: "money" },
  {
    key: "nextDue",
    label: "Expected month (optional)",
    kind: "month",
    allowEmpty: true,
    hint: "Or leave blank and tap months below.",
  },
];

export function ScenarioBoard({ start }: { start: string }) {
  const store = useStore();
  const receipts = store.commitments.filter((item) => item.active && item.direction === "in");
  const [selectedId, setSelectedId] = useState<string | null>(receipts[0]?.id ?? null);
  const [previewId, setPreviewId] = useState<string | null>(store.pinnedScenarioId);
  const [editing, setEditing] = useState<Commitment | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const primaryReceipt = receipts.find((item) => item.id === selectedId) ?? receipts[0] ?? null;
  const activeScenarioId = previewId ?? store.pinnedScenarioId;
  const months = useMemo(() => Array.from({ length: 12 }, (_, offset) => shiftMonth(start, offset)), [start]);

  const activePlacements = useMemo(
    () => placementsFromScenario(activeScenarioId, store.scenarioPlacements),
    [activeScenarioId, store.scenarioPlacements],
  );

  const horizon = useMemo(
    () =>
      forecastHorizon({
        start,
        months: 12,
        linesFor: (month) => linesForMonth(store.lines, store.overrides, month, store.actuals, "plan", store.spends),
        liabilities: store.liabilities,
        liabilityEvents: store.liabilityEvents,
        subscriptions: store.subscriptions,
        subscriptionPayments: store.subscriptionPayments,
        commitments: store.commitments,
        creditCards: store.creditCards,
        placed: activePlacements,
      }),
    [
      start,
      store.lines,
      store.overrides,
      store.actuals,
      store.spends,
      store.liabilities,
      store.liabilityEvents,
      store.commitments,
      store.subscriptions,
      store.subscriptionPayments,
      store.creditCards,
      activePlacements,
    ],
  );

  const room = useMemo(
    () =>
      commitRoom({
        start,
        commitments: store.commitments,
        placed: activePlacements,
      }),
    [start, store.commitments, activePlacements],
  );

  async function ensurePinnedScenario() {
    if (store.pinnedScenarioId) return store.pinnedScenarioId;
    if (store.scenarios[0]) {
      await store.pinScenario(store.scenarios[0].id);
      setPreviewId(store.scenarios[0].id);
      return store.scenarios[0].id;
    }
    const id = await store.saveScenario({ name: "Working plan", pinned: true });
    await store.pinScenario(id);
    setPreviewId(id);
    return id;
  }

  async function toggleMonth(month: string) {
    if (!primaryReceipt) return;
    const scenarioId = await ensurePinnedScenario();
    const on = !(activePlacements[primaryReceipt.id] ?? []).includes(month);
    await store.setScenarioPlacement(scenarioId, primaryReceipt.id, month, on);
    setPreviewId(scenarioId);
  }

  async function removeScenario(id: string) {
    if (busy) return;
    setNotice("");
    setBusy(true);
    try {
      const remaining = store.scenarios.filter((item) => item.id !== id);
      await store.deleteScenario(id);
      if (previewId === id) {
        const next = remaining[0]?.id ?? null;
        setPreviewId(next);
        if (next) await store.pinScenario(next);
      }
    } catch (cause: unknown) {
      setNotice(cause instanceof Error ? cause.message : "Could not remove this scenario.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.block}>
      {notice && editing === null ? <Text style={styles.boardNotice}>{notice}</Text> : null}
      <Section title="Expected receipts">
        <Card>
          <Muted>
            One-off money you might receive. Add an amount, tap the months it could land, then see what expenses that
            unlocks.
          </Muted>

          {receipts.length > 1 ? (
            <View style={styles.chips}>
              {receipts.map((receipt) => (
                <ScenarioChip
                  key={receipt.id}
                  label={receipt.name}
                  sub={formatInr(receipt.amount)}
                  on={primaryReceipt?.id === receipt.id}
                  onPress={() => setSelectedId(receipt.id)}
                />
              ))}
            </View>
          ) : null}

          {primaryReceipt ? (
            <>
              <Pressable onPress={() => setEditing(primaryReceipt)} style={styles.receiptEdit}>
                <View style={styles.receiptTop}>
                  <View style={styles.receiptCopy}>
                    <Text style={styles.receiptName}>{primaryReceipt.name}</Text>
                    <Text style={styles.receiptAmount}>{formatInr(primaryReceipt.amount)}</Text>
                  </View>
                  <View style={styles.editBadge}>
                    <Ionicons name="create-outline" size={14} color={colors.emerald} />
                    <Text style={styles.editHint}>Edit</Text>
                  </View>
                </View>
              </Pressable>
              <Muted>Tap months where this might arrive</Muted>
              <View style={styles.chips}>
                {months.map((month, offset) => {
                  const on = (activePlacements[primaryReceipt.id] ?? []).includes(month);
                  return (
                    <ScenarioChip
                      key={month}
                      label={formatMonthShort(month)}
                      sub={offset === 0 ? "now" : `+${offset}`}
                      on={on}
                      onPress={() => void toggleMonth(month)}
                    />
                  );
                })}
              </View>
            </>
          ) : (
            <EmptyState
              title="No one-off receipt"
              body="Add bonus, RSU, gift, or other money you might receive. Then tap the months it could land."
            />
          )}
          <AddButton label="Add one-off receipt" icon="add-circle-outline" onPress={() => setEditing("new")} />
        </Card>
      </Section>

      {store.scenarios.length > 0 ? (
        <Section title="Plans">
          <Card>
            <Muted>Each plan is a set of placed months. Pin one to use in Month. Remove any you don’t need.</Muted>
            {store.scenarios.map((scenario) => {
              const placed = placementsFromScenario(scenario.id, store.scenarioPlacements);
              const placedMonths = Object.values(placed).flat();
              const pinned = scenario.id === store.pinnedScenarioId;
              return (
                <View key={scenario.id} style={[styles.scenarioRow, pinned && styles.scenarioPinned]}>
                  <Pressable
                    style={styles.scenarioCopy}
                    onPress={() => {
                      setPreviewId(scenario.id);
                      void store.pinScenario(scenario.id);
                    }}
                  >
                    <Text style={styles.scenarioName}>{scenario.name}</Text>
                    <Text style={styles.scenarioMeta}>
                      {placedMonths.length
                        ? placedMonths.map((month) => formatMonthShort(month)).join(", ")
                        : "No months placed"}
                      {pinned ? " · active" : ""}
                    </Text>
                  </Pressable>
                  <View style={styles.scenarioActions}>
                    <ActionButton
                      label={pinned ? "Active" : "Pin"}
                      icon={pinned ? "pin" : "pin-outline"}
                      variant={pinned ? "secondary" : "ghost"}
                      onPress={() => void store.pinScenario(scenario.id)}
                    />
                    <ActionButton
                      label="Remove"
                      icon="trash-outline"
                      variant="ghost"
                      onPress={() => void removeScenario(scenario.id)}
                    />
                  </View>
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {receipts.length > 0 ? (
        <Section title="If this lands">
          <Card>
            {horizon
              .filter(({ forecast }) => forecast.receipts.length > 0)
              .slice(0, 4)
              .map(({ month, forecast }, index) => (
                <View key={month} style={[styles.result, index > 0 && styles.resultDivider]}>
                  <View style={styles.resultCopy}>
                    <Text style={styles.resultMonth}>{formatMonth(month)}</Text>
                    <Text style={styles.resultHint}>{forecast.receipts.map((item) => item.name).join(", ")}</Text>
                  </View>
                  <Text style={[styles.resultValue, forecast.surplus < 0 && styles.bad]}>
                    {formatInr(forecast.surplus)}
                  </Text>
                </View>
              ))}
            {horizon.every(({ forecast }) => forecast.receipts.length === 0) ? (
              <EmptyState
                title="No months placed"
                body="Tap the months on the receipt above. Surplus for those months shows here."
              />
            ) : null}
          </Card>
        </Section>
      ) : null}

      {receipts.length > 0 || room.length > 0 ? (
        <Section title="What you can commit">
          <Card>
            {room.length === 0 ? (
              <EmptyState
                title="Nothing to cover"
                body="Add a yearly or one-off expense on Month if you want to see whether a receipt covers it."
              />
            ) : null}
            {room.map((item, index) => {
              const tone =
                item.status === "covered"
                  ? "good"
                  : item.status === "partial"
                    ? "warn"
                    : item.status === "undated"
                      ? undefined
                      : "bad";
              const meta =
                item.status === "covered"
                  ? "Covered"
                  : item.status === "partial"
                    ? `Short ${formatInr(item.shortfall)}`
                    : item.status === "undated"
                      ? "Set due"
                      : `Need ${formatInr(item.shortfall || item.commitment.amount)}`;
              const detail = [
                formatInr(item.commitment.amount),
                item.dueMonth ? `due ${formatMonth(item.dueMonth)}` : "no due month",
                item.receiptMonth ? `vs receipt ${formatMonthShort(item.receiptMonth)}` : "no matching receipt",
              ].join(" · ");
              const firstReceiptMonth = horizon.find((h) => h.forecast.receipts.length > 0)?.month;
              return (
                <View key={item.commitment.id} style={styles.commitItem}>
                  <CommitRow divider={index > 0} title={item.commitment.name} detail={detail} meta={meta} tone={tone} />
                  {item.status === "undated" && firstReceiptMonth ? (
                    <ActionButton
                      label={`Set due on ${formatMonth(firstReceiptMonth)}`}
                      icon="calendar-outline"
                      variant="ghost"
                      onPress={() => {
                        void store.saveCommitment({ ...item.commitment, nextDue: firstReceiptMonth }, item.commitment.id);
                      }}
                    />
                  ) : null}
                  {(item.status === "covered" || item.status === "partial") && item.receiptMonth ? (
                    <ActionButton
                      label={`Align due to ${formatMonth(item.receiptMonth)}`}
                      icon="calendar-outline"
                      variant="ghost"
                      onPress={() => {
                        void store.saveCommitment(
                          { ...item.commitment, nextDue: item.receiptMonth! },
                          item.commitment.id,
                        );
                      }}
                    />
                  ) : null}
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      <Editor
        visible={editing !== null}
        title={editing === "new" ? "New one-off receipt" : "Edit receipt"}
        fields={receiptFields}
        notice={notice}
        busy={busy}
        initial={
          editing && editing !== "new"
            ? {
                name: editing.name,
                amount: String(editing.amount),
                nextDue: editing.nextDue,
              }
            : { name: "", amount: "0", nextDue: "" }
        }
        onClose={() => {
          if (busy) return;
          setNotice("");
          setBusy(false);
          setEditing(null);
        }}
        onSubmit={(values) => {
          if (busy) return;
          const nextDue = values.nextDue.trim();
          if (nextDue && !isMonth(nextDue)) {
            setNotice("Use a month like 2026-11, or leave blank.");
            return;
          }
          setNotice("");
          setBusy(true);
          const input = {
            name: values.name.trim() || "Receipt",
            direction: "in" as const,
            amount: parseMoney(values.amount),
            cadence: "once" as const,
            nextDue,
            setAside: 0,
            active: true,
          };
          void store
            .saveCommitment(input, editing && editing !== "new" ? editing.id : undefined)
            .then(() => {
              setBusy(false);
              setEditing(null);
            })
            .catch((cause: unknown) => {
              setBusy(false);
              setNotice(cause instanceof Error ? cause.message : "Could not save this receipt.");
            });
        }}
        onDelete={
          editing && editing !== "new"
            ? () => {
                if (busy) return;
                const id = editing.id;
                setNotice("");
                setBusy(true);
                void store
                  .deleteCommitment(id)
                  .then(() => {
                    setBusy(false);
                    setEditing(null);
                  })
                  .catch((cause: unknown) => {
                    setBusy(false);
                    setNotice(cause instanceof Error ? cause.message : "Could not remove this receipt.");
                  });
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { width: "100%", minWidth: 0, gap: 16 },
  boardNotice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  receiptEdit: {
    width: "100%",
    minWidth: 0,
    backgroundColor: colors.mist,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    overflow: "hidden",
  },
  receiptTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  receiptCopy: { flex: 1, minWidth: 0, gap: 2 },
  receiptName: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiBold },
  receiptAmount: {
    color: colors.emerald,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
    fontFamily: fonts.display,
  },
  editBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.sage,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexShrink: 0,
  },
  editHint: { color: colors.emeraldDeep, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiSemi },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, width: "100%" },
  scenarioRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  scenarioPinned: {
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
  },
  scenarioCopy: { flex: 1, minWidth: 140, flexShrink: 1, gap: 2 },
  scenarioName: { color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 14, lineHeight: 19 },
  scenarioMeta: { color: colors.muted, fontFamily: fonts.ui, fontSize: 12, lineHeight: 16 },
  scenarioActions: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  result: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  resultDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 8,
  },
  resultCopy: { flex: 1, minWidth: 0, gap: 2 },
  resultMonth: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiMedium },
  resultHint: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  resultValue: {
    color: colors.emerald,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.3,
    fontFamily: fonts.display,
    flexShrink: 0,
  },
  bad: { color: colors.coral },
  commitItem: { width: "100%", minWidth: 0, gap: 4 },
});
