import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  availableHorizonMonths,
  buildComparisonSeries,
  categoryFilterOptions,
  defaultComparisonHorizon,
  type CategoryFilter,
  type ComparisonHorizon,
  type ComparisonPoint,
  type ComparisonScope,
} from "../lib/comparison";
import { getCurrency } from "../lib/currency";
import { formatInr } from "../lib/money";
import { currentMonth, formatMonth, formatMonthNarrow, formatMonthShort } from "../lib/months";
import { useStore } from "../lib/store";
import { colors, fonts } from "./theme";
import { Card, EmptyState, Section, SegmentedControl } from "./ui";

const SCOPES: { label: string; value: ComparisonScope }[] = [
  { label: "Overall", value: "overall" },
  { label: "Category", value: "category" },
  { label: "Item", value: "item" },
];

const BAR_MAX_HEIGHT = 128;
/** Bright mustard — planned series */
const PLANNED_COLOR = colors.gold;
/** Hot pink — logged series */
const LOGGED_COLOR = colors.emerald;
/** Soft apricot — paid series */
const PAID_COLOR = colors.amber;

function paidValue(point: ComparisonPoint): number | null {
  if (point.paid !== null && point.paid !== undefined) return point.paid;
  if (point.actual !== null && point.actual !== undefined) return point.actual;
  return null;
}

function paidCountOf(point: ComparisonPoint): number {
  return point.paidCount ?? point.actualCount ?? 0;
}

function formatCompactAxis(value: number): string {
  const { code, symbol } = getCurrency();
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs === 0) return `${symbol}0`;
  if (code === "INR" && abs >= 10000000) return `${sign}${symbol}${(abs / 10000000).toFixed(1).replace(/\.0$/, "")}Cr`;
  if (code === "INR" && abs >= 100000) return `${sign}${symbol}${(abs / 100000).toFixed(1).replace(/\.0$/, "")}L`;
  if (code !== "INR" && abs >= 1000000) return `${sign}${symbol}${(abs / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1000) return `${sign}${symbol}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

function varianceSummary(
  point: ComparisonPoint,
  higherIsBetter: boolean,
): {
  label: string;
  tone: "good" | "bad" | "neutral";
  icon: "trending-down-outline" | "trending-up-outline" | "checkmark-circle-outline" | "information-circle-outline";
} {
  const compareVal = paidValue(point) ?? point.logged;

  if (compareVal === null) {
    return {
      label: "No logged or paid amount for this month yet",
      tone: "neutral",
      icon: "information-circle-outline",
    };
  }

  const source = paidValue(point) !== null ? "Paid" : "Logged";
  const diff = compareVal - point.planned;
  if (Math.abs(diff) < 0.5) {
    return {
      label: `${source} matches plan exactly`,
      tone: "good",
      icon: "checkmark-circle-outline",
    };
  }

  const pct = point.planned !== 0 ? Math.round((Math.abs(diff) / Math.abs(point.planned)) * 100) : null;
  const pctStr = pct !== null ? ` (${pct}%)` : "";

  if (higherIsBetter) {
    if (diff > 0) {
      return {
        label: `${source} ahead of plan by ${formatInr(diff)}${pctStr}`,
        tone: "good",
        icon: "trending-up-outline",
      };
    }
    return {
      label: `${source} behind plan by ${formatInr(Math.abs(diff))}${pctStr}`,
      tone: "bad",
      icon: "trending-down-outline",
    };
  }

  if (diff > 0) {
    return {
      label: `${source} over plan by ${formatInr(diff)}${pctStr}`,
      tone: "bad",
      icon: "trending-up-outline",
    };
  }
  return {
    label: `${source} under plan by ${formatInr(Math.abs(diff))}${pctStr}`,
    tone: "good",
    icon: "trending-down-outline",
  };
}

function horizonOptions(available: number): { label: string; value: ComparisonHorizon }[] {
  const opts: { label: string; value: ComparisonHorizon }[] = [{ label: "1M", value: 1 }];
  if (available >= 3) opts.push({ label: "3M", value: 3 });
  if (available >= 6) opts.push({ label: "6M", value: 6 });
  if (available >= 12) opts.push({ label: "12M", value: 12 });
  return opts;
}

export function ComparisonChart({
  title = "Plan vs activity",
  defaultExpanded = true,
  endMonth,
}: {
  title?: string;
  defaultExpanded?: boolean;
  endMonth?: string;
}) {
  const store = useStore();
  const resolvedEnd = endMonth ?? currentMonth();
  const available = availableHorizonMonths(store, resolvedEnd);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [horizon, setHorizon] = useState<ComparisonHorizon>(() => defaultComparisonHorizon(store, resolvedEnd));
  const [scope, setScope] = useState<ComparisonScope>("overall");
  const categoryOpts = useMemo(() => categoryFilterOptions(store.categories), [store.categories]);
  const [category, setCategory] = useState<CategoryFilter>("income");
  const [itemId, setItemId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  useEffect(() => {
    setHorizon((prev) => {
      if (prev <= available) return prev;
      if (available <= 1) return 1;
      if (available <= 3) return 3;
      if (available <= 6) return 6;
      return 12;
    });
  }, [available]);

  useEffect(() => {
    if (!categoryOpts.some((opt) => opt.id === category)) {
      setCategory(categoryOpts.find((opt) => opt.id !== "untagged")?.id ?? "income");
    }
  }, [category, categoryOpts]);

  const sortedLines = useMemo(
    () =>
      [...store.lines].sort(
        (a, b) => a.group.localeCompare(b.group) || a.sort - b.sort || a.name.localeCompare(b.name),
      ),
    [store.lines],
  );
  const hasUntagged = useMemo(() => store.spends.some((s) => s.lineId === null), [store.spends]);

  useEffect(() => {
    if (scope !== "item") return;
    const valid =
      itemId === "__untagged__"
        ? hasUntagged
        : itemId !== null && sortedLines.some((line) => line.id === itemId);
    if (!valid) {
      setItemId(sortedLines[0]?.id ?? (hasUntagged ? "__untagged__" : null));
    }
  }, [scope, itemId, sortedLines, hasUntagged]);

  const horizons = horizonOptions(available);

  const series = useMemo(
    () =>
      buildComparisonSeries({
        book: store,
        horizon,
        scope,
        category,
        itemId,
        endMonth: resolvedEnd,
      }),
    [store, horizon, scope, category, itemId, resolvedEnd],
  );

  const showPaid = series.showPaid ?? series.showActual;
  const showLogged = series.showLogged;

  const activePoint = useMemo(() => {
    if (selectedMonth) {
      const found = series.points.find((p) => p.month === selectedMonth);
      if (found) return found;
    }
    return series.points[series.points.length - 1] ?? null;
  }, [series.points, selectedMonth]);

  const maxMagnitude = useMemo(() => {
    let peak = 0;
    for (const point of series.points) {
      peak = Math.max(peak, Math.abs(point.planned));
      if (showLogged && point.logged !== null) peak = Math.max(peak, Math.abs(point.logged));
      const paid = paidValue(point);
      if (showPaid && paid !== null) peak = Math.max(peak, Math.abs(paid));
    }
    return peak;
  }, [series.points, showPaid, showLogged]);

  const spansYears = useMemo(() => {
    if (series.months.length <= 1) return false;
    return series.months[0].slice(0, 4) !== series.months[series.months.length - 1].slice(0, 4);
  }, [series.months]);

  const variance = activePoint ? varianceSummary(activePoint, series.higherIsBetter) : null;

  const hasAnyData = store.lines.length > 0 || store.spends.length > 0 || store.commitments.length > 0;

  return (
    <Section
      title={title}
      icon="stats-chart-outline"
      expanded={expanded}
      onPress={() => setExpanded((prev) => !prev)}
      trailing={<Text style={styles.sinceTag}>Since {formatMonthShort(series.startMonth)}</Text>}
    >
      {expanded ? (
        <Card>
          {!hasAnyData ? (
            <EmptyState
              title="No history to compare yet"
              body="Add plan lines or log spends. Bars appear for the months you actually use."
            />
          ) : (
            <View style={styles.container}>
              <View style={styles.topControls}>
                <Text style={styles.subtitle}>{series.subtitle}</Text>
                {horizons.length > 1 ? (
                  <View style={styles.horizonRow}>
                    {horizons.map((opt) => {
                      const on = horizon === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => setHorizon(opt.value)}
                          style={[styles.horizonPill, on && styles.horizonPillOn]}
                        >
                          <Text style={[styles.horizonText, on && styles.horizonTextOn]}>{opt.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.singleMonthTag}>This month</Text>
                )}
              </View>

              <SegmentedControl
                options={SCOPES}
                value={scope}
                onChange={(next) => setScope(next as ComparisonScope)}
              />

              {scope === "category" ? (
                <View style={styles.filterWrap}>
                  {categoryOpts.map((opt) => {
                    const on = category === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setCategory(opt.id)}
                        style={[styles.filterPill, on && styles.filterPillOn]}
                      >
                        <Text style={[styles.filterText, on && styles.filterTextOn]}>{opt.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {scope === "item" ? (
                sortedLines.length === 0 && !hasUntagged ? (
                  <EmptyState title="No items yet" body="Add lines on Month or Spend to inspect them here." />
                ) : (
                  <View style={styles.filterWrap}>
                    {sortedLines.map((line) => {
                      const on = itemId === line.id;
                      return (
                        <Pressable
                          key={line.id}
                          onPress={() => setItemId(line.id)}
                          style={[styles.filterPill, on && styles.filterPillOn]}
                        >
                          <Text style={[styles.filterText, on && styles.filterTextOn]} numberOfLines={1}>
                            {line.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {hasUntagged ? (
                      <Pressable
                        onPress={() => setItemId("__untagged__")}
                        style={[styles.filterPill, itemId === "__untagged__" && styles.filterPillOn]}
                      >
                        <Text style={[styles.filterText, itemId === "__untagged__" && styles.filterTextOn]}>
                          Untagged
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                )
              ) : null}

              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: PLANNED_COLOR }]} />
                  <Text style={styles.legendText}>Planned</Text>
                </View>
                {showLogged ? (
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: LOGGED_COLOR }]} />
                    <Text style={styles.legendText}>Logged</Text>
                  </View>
                ) : null}
                {showPaid ? (
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: PAID_COLOR }]} />
                    <Text style={styles.legendText}>Paid</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.chartBox}>
                <View style={styles.yAxis}>
                  <Text style={styles.axisTick}>{formatCompactAxis(maxMagnitude)}</Text>
                  <Text style={styles.axisTick}>{formatCompactAxis(maxMagnitude / 2)}</Text>
                  <Text style={styles.axisTick}>{formatCompactAxis(0)}</Text>
                </View>

                <View style={styles.plotWrap}>
                  <View style={styles.gridOverlay} pointerEvents="none">
                    <View style={styles.gridLine} />
                    <View style={styles.gridLine} />
                    <View style={[styles.gridLine, styles.gridLineBase]} />
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[
                      styles.barsScroll,
                      series.points.length <= 6 && styles.barsScrollSpread,
                    ]}
                  >
                    {series.points.map((point) => {
                      const isSelected = activePoint?.month === point.month;
                      const heightFor = (val: number | null) => {
                        if (val === null || maxMagnitude <= 0) return 0;
                        const abs = Math.abs(val);
                        if (abs <= 0) return 0;
                        return Math.max(4, Math.round((abs / maxMagnitude) * BAR_MAX_HEIGHT));
                      };
                      const paid = paidValue(point);
                      const planH = heightFor(point.planned);
                      const loggedH = showLogged ? heightFor(point.logged) : 0;
                      const paidH = showPaid ? heightFor(paid) : 0;
                      const planNeg = point.planned < 0;
                      const loggedNeg = (point.logged ?? 0) < 0;
                      const paidNeg = (paid ?? 0) < 0;

                      return (
                        <Pressable
                          key={point.month}
                          onPress={() => setSelectedMonth(point.month)}
                          onHoverIn={() => setSelectedMonth(point.month)}
                          style={[styles.monthCol, isSelected && styles.monthColSelected]}
                        >
                          <View style={styles.barGroup}>
                            <View style={styles.barSlot}>
                              {planH > 0 ? (
                                <View
                                  style={[
                                    styles.bar,
                                    {
                                      height: planH,
                                      backgroundColor: planNeg ? colors.coral : PLANNED_COLOR,
                                    },
                                  ]}
                                />
                              ) : (
                                <View style={styles.barEmpty} />
                              )}
                            </View>
                            {showLogged ? (
                              <View style={styles.barSlot}>
                                {loggedH > 0 ? (
                                  <View
                                    style={[
                                      styles.bar,
                                      {
                                        height: loggedH,
                                        backgroundColor: loggedNeg ? colors.coral : LOGGED_COLOR,
                                      },
                                    ]}
                                  />
                                ) : (
                                  <View style={styles.barEmpty} />
                                )}
                              </View>
                            ) : null}
                            {showPaid ? (
                              <View style={styles.barSlot}>
                                {paidH > 0 ? (
                                  <View
                                    style={[
                                      styles.bar,
                                      {
                                        height: paidH,
                                        backgroundColor: paidNeg ? colors.coral : PAID_COLOR,
                                      },
                                    ]}
                                  />
                                ) : (
                                  <View style={styles.barEmpty} />
                                )}
                              </View>
                            ) : null}
                          </View>
                          <Text style={[styles.monthLabel, isSelected && styles.monthLabelSelected]} numberOfLines={1}>
                            {formatMonthNarrow(point.month, spansYears)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              </View>

              {activePoint ? (
                <View style={styles.detailCard}>
                  <View style={styles.detailHeader}>
                    <Text style={styles.detailMonth}>{formatMonth(activePoint.month)}</Text>
                    {series.months.length === 1 ? (
                      <Text style={styles.detailHint}>Your first active month</Text>
                    ) : (
                      <Text style={styles.detailHint}>Tap any month bar to inspect</Text>
                    )}
                  </View>

                  <View style={styles.metricsRow}>
                    <View style={styles.metricTile}>
                      <View style={styles.metricLabelRow}>
                        <View style={[styles.legendDot, { backgroundColor: PLANNED_COLOR }]} />
                        <Text style={styles.metricLabel}>Planned</Text>
                      </View>
                      <Text style={styles.metricValue} numberOfLines={1}>
                        {formatInr(activePoint.planned)}
                      </Text>
                    </View>

                    {showLogged ? (
                      <View style={styles.metricTile}>
                        <View style={styles.metricLabelRow}>
                          <View style={[styles.legendDot, { backgroundColor: LOGGED_COLOR }]} />
                          <Text style={styles.metricLabel}>Logged</Text>
                        </View>
                        <Text style={styles.metricValue} numberOfLines={1}>
                          {activePoint.logged !== null ? formatInr(activePoint.logged) : "—"}
                        </Text>
                      </View>
                    ) : null}

                    {showPaid ? (
                      <View style={styles.metricTile}>
                        <View style={styles.metricLabelRow}>
                          <View style={[styles.legendDot, { backgroundColor: PAID_COLOR }]} />
                          <Text style={styles.metricLabel}>Paid</Text>
                        </View>
                        <Text style={styles.metricValue} numberOfLines={1}>
                          {paidValue(activePoint) !== null ? formatInr(paidValue(activePoint)!) : "Not set"}
                        </Text>
                        {paidValue(activePoint) !== null &&
                        activePoint.lineCount > 1 &&
                        paidCountOf(activePoint) < activePoint.lineCount ? (
                          <Text style={styles.partialNote}>
                            {paidCountOf(activePoint)}/{activePoint.lineCount} lines
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>

                  {variance ? (
                    <View
                      style={[
                        styles.variancePill,
                        variance.tone === "good" && styles.varianceGood,
                        variance.tone === "bad" && styles.varianceBad,
                      ]}
                    >
                      <Ionicons
                        name={variance.icon}
                        size={15}
                        color={
                          variance.tone === "good"
                            ? colors.green
                            : variance.tone === "bad"
                              ? colors.coral
                              : colors.muted
                        }
                      />
                      <Text
                        style={[
                          styles.varianceText,
                          variance.tone === "good" && styles.varianceTextGood,
                          variance.tone === "bad" && styles.varianceTextBad,
                        ]}
                      >
                        {variance.label}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </Card>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  container: { width: "100%", minWidth: 0, gap: 12 },
  sinceTag: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 15,
    fontFamily: fonts.uiMedium,
  },
  topControls: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  subtitle: {
    flex: 1,
    minWidth: 160,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.ui,
  },
  singleMonthTag: {
    color: colors.ink,
    fontSize: 12,
    fontFamily: fonts.uiMedium,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  horizonRow: {
    flexDirection: "row",
    backgroundColor: colors.mist,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 2,
    gap: 2,
  },
  horizonPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  horizonPillOn: {
    backgroundColor: colors.emeraldDeep,
  },
  horizonText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: fonts.uiMedium,
  },
  horizonTextOn: {
    color: colors.ivory,
  },
  filterWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  filterPill: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.mist,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 160,
  },
  filterPillOn: {
    backgroundColor: colors.emeraldDeep,
    borderColor: colors.emeraldDeep,
  },
  filterText: {
    color: colors.ink,
    fontSize: 12,
    fontFamily: fonts.uiMedium,
  },
  filterTextOn: {
    color: colors.ivory,
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  legendText: {
    color: colors.muted,
    fontSize: 12,
    fontFamily: fonts.ui,
  },
  chartBox: {
    flexDirection: "row",
    gap: 8,
    minHeight: BAR_MAX_HEIGHT + 28,
  },
  yAxis: {
    width: 44,
    justifyContent: "space-between",
    paddingBottom: 18,
  },
  axisTick: {
    color: colors.muted,
    fontSize: 10,
    fontFamily: fonts.ui,
    textAlign: "right",
  },
  plotWrap: {
    flex: 1,
    minWidth: 0,
    position: "relative",
  },
  gridOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "space-between",
    paddingBottom: 18,
  },
  gridLine: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  gridLineBase: {
    borderTopColor: colors.ink,
    opacity: 0.15,
  },
  barsScroll: {
    alignItems: "flex-end",
    gap: 10,
    paddingRight: 4,
    minHeight: BAR_MAX_HEIGHT + 28,
  },
  barsScrollSpread: {
    flexGrow: 1,
    justifyContent: "space-evenly",
  },
  monthCol: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 4,
    paddingTop: 4,
    borderRadius: 10,
  },
  monthColSelected: {
    backgroundColor: "rgba(214, 61, 122, 0.10)",
  },
  barGroup: {
    height: BAR_MAX_HEIGHT,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
  },
  barSlot: {
    width: 10,
    height: BAR_MAX_HEIGHT,
    justifyContent: "flex-end",
  },
  bar: {
    width: 10,
    borderRadius: 4,
  },
  barEmpty: {
    width: 10,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.line,
  },
  monthLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: fonts.ui,
  },
  monthLabelSelected: {
    color: colors.ink,
    fontFamily: fonts.uiMedium,
  },
  detailCard: {
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 12,
  },
  detailHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 8,
  },
  detailMonth: {
    color: colors.ink,
    fontSize: 15,
    fontFamily: fonts.uiMedium,
  },
  detailHint: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: fonts.ui,
  },
  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metricTile: {
    flexGrow: 1,
    flexBasis: 100,
    gap: 4,
    backgroundColor: colors.mist,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 10,
  },
  metricLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  metricLabel: {
    color: colors.muted,
    fontSize: 11,
    fontFamily: fonts.ui,
  },
  metricValue: {
    color: colors.ink,
    fontSize: 16,
    fontFamily: fonts.uiMedium,
  },
  partialNote: {
    color: colors.muted,
    fontSize: 10,
    fontFamily: fonts.ui,
  },
  variancePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  varianceGood: {
    backgroundColor: "rgba(61, 155, 122, 0.08)",
    borderColor: "rgba(61, 155, 122, 0.25)",
  },
  varianceBad: {
    backgroundColor: "rgba(168, 20, 58, 0.08)",
    borderColor: "rgba(168, 20, 58, 0.25)",
  },
  varianceText: {
    flex: 1,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.ui,
  },
  varianceTextGood: {
    color: colors.green,
  },
  varianceTextBad: {
    color: colors.coral,
  },
});
