import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { DateField } from "./DateField";
import { MonthField } from "./MonthField";
import { ActionButton } from "./ui";
import { colors, fonts } from "./theme";
import {
  computeLoanTotals,
  defaultDateForMonth,
  dueUnloggedMonths,
  formatIndianFy,
  formatOrdinal,
  formatRate,
  formatShortDate,
  formatTenure,
  indianFyStartYear,
  loanEventsFor,
  monthlyInterest,
  nextAutoPayDate,
  nextUnpaidMonth,
  previewEmiChange,
  previewPrepayment,
  previewRateChange,
  scheduledAutoPayThisMonth,
  simulateLiability,
  splitEmi,
  todayIso,
  type LoanChangePreview,
  type TotalsPeriod,
} from "../lib/loans";
import { getCurrency } from "../lib/currency";
import { formatInr, formatSignedInr, parseMoney } from "../lib/money";
import { currentMonth, formatMonth, formatMonthShort, isMonth } from "../lib/months";
import type {
  Liability,
  LiabilityEvent,
  LiabilityEventInput,
  LiabilityEventType,
  LoanRecalcMode,
} from "../lib/types";
import { LOAN_TYPE_LABEL, RATE_TYPE_LABEL } from "../lib/types";

type ActiveSheet = null | "prepay" | "rate" | "change_emi";
type TotalsMode = "fy" | "lifetime";

const EVENT_LABELS: Record<LiabilityEventType, string> = {
  emi_payment: "EMI paid",
  prepayment: "Prepayment",
  rate_change: "Interest rate updated",
  emi_change: "EMI changed",
  closure: "Loan paid off",
};

function parseRate(raw: string): number | null {
  const cleaned = raw.replace(/[%\s,]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function isIsoDate(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim());
}

export function LoanDetailModal({
  visible,
  loan,
  events,
  onClose,
  onEdit,
  onCreateEvent,
  onDeleteEvent,
}: {
  visible: boolean;
  loan: Liability | null;
  events: LiabilityEvent[];
  onClose: () => void;
  onEdit: (loan: Liability) => void;
  onCreateEvent: (liabilityId: string, input: LiabilityEventInput) => Promise<void>;
  onDeleteEvent: (liabilityId: string, eventId: string) => Promise<void>;
}) {
  const now = currentMonth();
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // One-tap Log EMI + optional customize drawer
  const [emiMonth, setEmiMonth] = useState(now);
  const [showEarlyLog, setShowEarlyLog] = useState(false);
  const [customizeEmi, setCustomizeEmi] = useState(false);
  const [emiDate, setEmiDate] = useState(todayIso());
  const [emiAmount, setEmiAmount] = useState("");
  const [emiPrincipal, setEmiPrincipal] = useState("");
  const [emiInterest, setEmiInterest] = useState("");
  const [emiNote, setEmiNote] = useState("");

  // Update interest rate (lean)
  const [newRateText, setNewRateText] = useState("");
  const [rateMode, setRateMode] = useState<Exclude<LoanRecalcMode, "">>("keep_emi");
  const [rateNote, setRateNote] = useState("");
  const [rateDate, setRateDate] = useState(todayIso());
  const [showRateDate, setShowRateDate] = useState(false);

  // Prepay (lean)
  const [prepayAmountText, setPrepayAmountText] = useState("");
  const [prepayMode, setPrepayMode] = useState<Exclude<LoanRecalcMode, "">>("keep_emi");
  const [prepayDate, setPrepayDate] = useState(todayIso());
  const [prepayNote, setPrepayNote] = useState("");
  const [showPrepayMore, setShowPrepayMore] = useState(false);

  // Change EMI (lean)
  const [newEmiText, setNewEmiText] = useState("");
  const [changeEmiDate, setChangeEmiDate] = useState(todayIso());
  const [changeEmiNote, setChangeEmiNote] = useState("");
  const [showEmiMore, setShowEmiMore] = useState(false);

  // Simple Totals & Activity
  const [totalsMode, setTotalsMode] = useState<TotalsMode>("fy");
  const [selectedFy, setSelectedFy] = useState(() => indianFyStartYear(now));
  const [confirmUndoId, setConfirmUndoId] = useState<string | null>(null);

  const loanEvents = useMemo(
    () => (loan ? loanEventsFor(loan.id, events) : []),
    [loan, events],
  );

  const sortedEvents = useMemo(
    () =>
      loanEvents
        .slice()
        .sort((a, b) => {
          const cmp = b.effectiveDate.localeCompare(a.effectiveDate);
          if (cmp !== 0) return cmp;
          return b.createdAt.localeCompare(a.createdAt);
        }),
    [loanEvents],
  );

  const dueMonths = useMemo(
    () => (loan ? dueUnloggedMonths(loan, loanEvents, now) : []),
    [loan, loanEvents, now],
  );

  const sim = useMemo(
    () => (loan ? simulateLiability(loan, loanEvents, now) : null),
    [loan, loanEvents, now],
  );

  const firstUnpaid = useMemo(
    () => (loan ? nextUnpaidMonth(loan, loanEvents, now) : now),
    [loan, loanEvents, now],
  );

  function seedEmi(targetLoan: Liability, billingMonth: string) {
    setEmiMonth(billingMonth);
    setEmiDate(defaultDateForMonth(billingMonth, targetLoan.emiDay));
    if (targetLoan.interestRate !== null && targetLoan.balance > 0 && targetLoan.emi > 0) {
      const est = splitEmi(targetLoan.balance, targetLoan.emi, targetLoan.interestRate);
      setEmiAmount(String(est.emi));
      setEmiPrincipal(String(est.principal));
      setEmiInterest(String(est.interest));
    } else {
      const amt = Math.min(targetLoan.emi, targetLoan.balance || targetLoan.emi);
      setEmiAmount(String(amt));
      setEmiPrincipal(String(amt));
      setEmiInterest("0");
    }
    setEmiNote("");
  }

  useEffect(() => {
    if (!visible || !loan) return;
    setActiveSheet(null);
    setShowEarlyLog(false);
    setCustomizeEmi(false);
    setNotice("");
    setBusy(false);
    setConfirmUndoId(null);
    seedEmi(loan, dueMonths[0] ?? nextUnpaidMonth(loan, loanEvents, now));
    setNewRateText(loan.interestRate !== null ? String(loan.interestRate) : "");
    setRateMode("keep_emi");
    setRateNote("");
    setRateDate(todayIso());
    setShowRateDate(false);
    setPrepayAmountText("");
    setPrepayMode("keep_emi");
    setPrepayDate(todayIso());
    setPrepayNote("");
    setShowPrepayMore(false);
    setNewEmiText(String(loan.emi));
    setChangeEmiDate(todayIso());
    setChangeEmiNote("");
    setShowEmiMore(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, loan?.id]);

  useEffect(() => {
    if (!visible || !loan) return;
    seedEmi(loan, dueMonths[0] ?? nextUnpaidMonth(loan, loanEvents, now));
    setNewRateText(loan.interestRate !== null ? String(loan.interestRate) : "");
    setNewEmiText(String(loan.emi));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loan?.balance, loan?.emi, loan?.interestRate, loanEvents.length]);

  const totalsPeriod: TotalsPeriod = useMemo(
    () => (totalsMode === "fy" ? { kind: "fy", fyStartYear: selectedFy } : { kind: "lifetime" }),
    [totalsMode, selectedFy],
  );

  const totals = useMemo(
    () => (loan ? computeLoanTotals(loan, loanEvents, totalsPeriod) : null),
    [loan, loanEvents, totalsPeriod],
  );

  const ratePreview = useMemo(() => {
    if (!loan || loan.closed || loan.balance <= 0 || loan.emi <= 0) return null;
    const nextRate = parseRate(newRateText);
    if (nextRate === null || nextRate < 0 || nextRate > 100) return null;
    return previewRateChange({
      balance: loan.balance,
      currentEmi: loan.emi,
      currentRate: loan.interestRate ?? nextRate,
      newRate: nextRate,
      mode: rateMode,
      firstMonth: firstUnpaid,
    });
  }, [loan, newRateText, rateMode, firstUnpaid]);

  const prepayPreview = useMemo(() => {
    if (!loan || loan.closed || loan.balance <= 0 || loan.emi <= 0) return null;
    const amt = parseMoney(prepayAmountText);
    if (amt <= 0) return null;
    return previewPrepayment({
      balance: loan.balance,
      currentEmi: loan.emi,
      rate: loan.interestRate ?? 0,
      prepayAmount: amt,
      mode: prepayMode,
      firstMonth: firstUnpaid,
    });
  }, [loan, prepayAmountText, prepayMode, firstUnpaid]);

  const emiChangePreview = useMemo(() => {
    if (!loan || loan.closed || loan.balance <= 0 || loan.interestRate === null) return null;
    const nextEmi = parseMoney(newEmiText);
    if (nextEmi <= 0) return null;
    return previewEmiChange({
      balance: loan.balance,
      currentEmi: loan.emi,
      newEmi: nextEmi,
      rate: loan.interestRate,
      firstMonth: firstUnpaid,
    });
  }, [loan, newEmiText, firstUnpaid]);

  if (!loan) return null;
  const activeLoan = loan;
  const today = todayIso();
  const scheduledDate = nextAutoPayDate(activeLoan, loanEvents, today);
  const scheduledThisMonth = scheduledAutoPayThisMonth(activeLoan, loanEvents, today);

  const currentEmiAmt = parseMoney(emiAmount);
  const currentEmiPrin = parseMoney(emiPrincipal);
  const currentEmiInt = parseMoney(emiInterest);

  const progressRatio =
    activeLoan.originalPrincipal && activeLoan.originalPrincipal > 0
      ? Math.min(1, Math.max(0, (activeLoan.originalPrincipal - activeLoan.balance) / activeLoan.originalPrincipal))
      : null;

  function handleEmiAmountEdit(raw: string) {
    setEmiAmount(raw);
    const total = parseMoney(raw);
    if (activeLoan.interestRate !== null && activeLoan.balance > 0) {
      const estInt = monthlyInterest(activeLoan.balance, activeLoan.interestRate);
      const interest = Math.min(total, estInt);
      const principal = Math.max(0, Math.round((total - interest) * 100) / 100);
      setEmiInterest(String(interest));
      setEmiPrincipal(String(principal));
    } else {
      setEmiPrincipal(String(total));
      setEmiInterest("0");
    }
  }

  function handleEmiPrincipalEdit(raw: string) {
    setEmiPrincipal(raw);
    const total = parseMoney(emiAmount);
    const prin = Math.max(0, parseMoney(raw));
    if (total >= prin) {
      setEmiInterest(String(Math.round((total - prin) * 100) / 100));
    }
  }

  async function submitEvent(input: LiabilityEventInput, onSuccess?: () => void) {
    setNotice("");
    setBusy(true);
    try {
      await onCreateEvent(activeLoan.id, input);
      onSuccess?.();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save this update.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogEmi() {
    const bm = emiMonth.trim();
    if (!isMonth(bm)) {
      setNotice("Billing month must look like 2026-11.");
      return;
    }
    if (!isIsoDate(emiDate)) {
      setNotice("Date must look like 2026-11-05.");
      return;
    }
    if (currentEmiAmt <= 0) {
      setNotice("EMI amount must be above zero.");
      return;
    }
    await submitEvent(
      {
        eventType: "emi_payment",
        effectiveDate: emiDate.trim(),
        billingMonth: bm,
        amount: currentEmiAmt,
        principalAmount: currentEmiPrin,
        interestAmount: currentEmiInt,
        note: emiNote.trim(),
      },
      () => {
        setShowEarlyLog(false);
        setCustomizeEmi(false);
        setEmiNote("");
      },
    );
  }

  async function handleRateUpdate() {
    const rate = parseRate(newRateText);
    if (rate === null || rate < 0 || rate > 100) {
      setNotice("Enter an interest rate between 0 and 100.");
      return;
    }
    if (!isIsoDate(rateDate)) {
      setNotice("Date must look like 2026-11-05.");
      return;
    }
    await submitEvent(
      {
        eventType: "rate_change",
        effectiveDate: rateDate.trim(),
        rateAfter: rate,
        emiAfter: ratePreview ? ratePreview.newEmi : activeLoan.emi,
        recalcMode: rateMode,
        note: rateNote.trim(),
      },
      () => {
        setActiveSheet(null);
        setRateNote("");
      },
    );
  }

  async function handlePrepay() {
    const amt = parseMoney(prepayAmountText);
    if (amt <= 0) {
      setNotice("Enter a prepayment amount above zero.");
      return;
    }
    if (!isIsoDate(prepayDate)) {
      setNotice("Date must look like 2026-11-05.");
      return;
    }
    const isFullPayoff = amt >= activeLoan.balance;
    const applied = Math.min(amt, activeLoan.balance);
    await submitEvent(
      {
        eventType: isFullPayoff ? "closure" : "prepayment",
        effectiveDate: prepayDate.trim(),
        amount: applied,
        principalAmount: applied,
        interestAmount: 0,
        emiAfter: isFullPayoff ? 0 : prepayPreview ? prepayPreview.newEmi : activeLoan.emi,
        recalcMode: isFullPayoff ? "" : prepayMode,
        note: prepayNote.trim(),
      },
      () => {
        setActiveSheet(null);
        setPrepayAmountText("");
        setPrepayNote("");
      },
    );
  }

  async function handleChangeEmi() {
    const nextEmi = parseMoney(newEmiText);
    if (nextEmi <= 0) {
      setNotice("Enter a monthly EMI above zero.");
      return;
    }
    if (!isIsoDate(changeEmiDate)) {
      setNotice("Date must look like 2026-11-05.");
      return;
    }
    await submitEvent(
      {
        eventType: "emi_change",
        effectiveDate: changeEmiDate.trim(),
        emiAfter: nextEmi,
        note: changeEmiNote.trim(),
      },
      () => {
        setActiveSheet(null);
        setChangeEmiNote("");
      },
    );
  }

  const toggleSheet = (target: Exclude<ActiveSheet, null>) => {
    setNotice("");
    setActiveSheet((current) => (current === target ? null : target));
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            {/* Header */}
            <View style={styles.headerRow}>
              <View style={styles.headerCopy}>
                <Text style={styles.title} numberOfLines={2}>
                  {activeLoan.name}
                </Text>
                <Text style={styles.subtitle}>
                  {[
                    LOAN_TYPE_LABEL[activeLoan.loanType],
                    activeLoan.lender,
                    activeLoan.autoPay && activeLoan.emiDay ? `Auto-pay · ${formatOrdinal(activeLoan.emiDay)}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable onPress={() => onEdit(activeLoan)} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="create-outline" size={18} color={colors.emeraldDeep} />
                </Pressable>
                <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
                  <Ionicons name="close" size={20} color={colors.muted} />
                </Pressable>
              </View>
            </View>

            {/* Clean Summary Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <View style={styles.heroPrimary}>
                  <Text style={styles.heroLabel}>REMAINING BALANCE</Text>
                  <Text style={styles.heroAmount}>{formatInr(activeLoan.balance)}</Text>
                </View>
                {activeLoan.closed ? (
                  <View style={styles.closedBadge}>
                    <Text style={styles.closedBadgeText}>Closed</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.keyStrip}>
                <View style={styles.keyStat}>
                  <Text style={styles.keyLabel}>EMI</Text>
                  <Text style={styles.keyValue}>{formatInr(activeLoan.emi)}</Text>
                </View>
                <View style={styles.keyStat}>
                  <Text style={styles.keyLabel}>RATE</Text>
                  <Text style={styles.keyValue}>
                    {activeLoan.interestRate !== null
                      ? `${formatRate(activeLoan.interestRate)} ${RATE_TYPE_LABEL[activeLoan.rateType].slice(0, 5)}`
                      : "Not set"}
                  </Text>
                </View>
                {sim && !sim.negativeAmortization ? (
                  <View style={styles.keyStat}>
                    <Text style={styles.keyLabel}>PAYOFF</Text>
                    <Text style={styles.keyValue}>
                      {sim.capped
                        ? "50+ yrs"
                        : sim.payoffMonth
                          ? `${formatMonthShort(sim.payoffMonth)} (${formatTenure(sim.remainingMonths)})`
                          : `${sim.remainingMonths}m`}
                    </Text>
                  </View>
                ) : null}
              </View>

              {sim && !sim.negativeAmortization ? (
                <Text style={styles.heroFootnote}>
                  {sim.capped ? "" : `${sim.remainingMonths} EMIs left · `}
                  {formatInr(sim.totalInterest)} remaining interest · {formatInr(sim.totalPayable)} total left
                </Text>
              ) : null}

              {progressRatio !== null ? (
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { flex: Math.max(0.01, progressRatio) }]} />
                  <View style={{ flex: Math.max(0.001, 1 - progressRatio) }} />
                </View>
              ) : null}
            </View>

            {/* Warnings only when needed */}
            {sim?.negativeAmortization ? (
              <View style={styles.warnBanner}>
                <Ionicons name="alert-circle" size={16} color={colors.coral} />
                <Text style={styles.warnText}>
                  Monthly interest ({formatInr(monthlyInterest(activeLoan.balance, activeLoan.interestRate ?? 0))}) is
                  higher than the EMI. Increase the EMI or prepay to reduce balance.
                </Text>
              </View>
            ) : null}

            {!activeLoan.closed && activeLoan.interestRate === null ? (
              <Pressable onPress={() => onEdit(activeLoan)} style={styles.amberBanner}>
                <Ionicons name="information-circle-outline" size={16} color={colors.amber} />
                <Text style={styles.amberText}>Tap here to add your interest rate and see payoff date & savings.</Text>
              </Pressable>
            ) : null}

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            {/* Primary Actions (open loans only) */}
            {!activeLoan.closed ? (
              <View style={styles.actionsBlock}>
                {/* 1-tap Log EMI (or calm Auto-pay scheduled note) */}
                {activeLoan.autoPay && scheduledDate && !showEarlyLog ? (
                  <View style={styles.emiPrimaryCard}>
                    <View style={styles.autoPayScheduledRow}>
                      <View style={styles.autoPayScheduledCopy}>
                        <View style={styles.autoPayTitleRow}>
                          <Ionicons name="sync-outline" size={15} color={colors.emerald} />
                          <Text style={styles.autoPayScheduledTitle}>
                            Auto-pay on {formatShortDate(scheduledDate)}
                          </Text>
                        </View>
                        <Text style={styles.emiSplitHint}>
                          {activeLoan.interestRate !== null
                            ? `${formatInr(currentEmiAmt)} · ${formatInr(currentEmiPrin)} principal + ${formatInr(currentEmiInt)} interest`
                            : `${formatInr(currentEmiAmt)} scheduled`}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          setShowEarlyLog(true);
                          setCustomizeEmi(false);
                        }}
                        style={styles.customizeBtn}
                      >
                        <Text style={styles.customizeText}>
                          {scheduledThisMonth ? "Log early" : "Log / adjust"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={styles.emiPrimaryCard}>
                    {dueMonths.length > 1 ? (
                      <View style={styles.monthStrip}>
                        <Text style={styles.smallLabel}>Select month:</Text>
                        {dueMonths.slice(0, 5).map((m) => (
                          <Pressable
                            key={m}
                            onPress={() => seedEmi(activeLoan, m)}
                            style={[styles.monthChip, emiMonth === m && styles.monthChipOn]}
                          >
                            <Text style={[styles.monthChipText, emiMonth === m && styles.monthChipTextOn]}>
                              {formatMonthShort(m)}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}

                    <View style={styles.emiRow}>
                      <Pressable
                        onPress={() => void handleLogEmi()}
                        disabled={busy}
                        style={({ pressed }) => [styles.primaryEmiBtn, busy && styles.disabled, pressed && styles.pressed]}
                      >
                        <Ionicons name="checkmark-circle-outline" size={18} color={colors.ivory} />
                        <Text style={styles.primaryEmiText}>
                          {busy
                            ? "Recording..."
                            : `Log ${formatMonthShort(emiMonth)} EMI · ${formatInr(currentEmiAmt)}`}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setCustomizeEmi((prev) => !prev)}
                        style={styles.customizeBtn}
                      >
                        <Text style={styles.customizeText}>{customizeEmi ? "Hide" : "Adjust"}</Text>
                      </Pressable>
                    </View>

                    <View style={styles.emiHintRow}>
                      <Text style={styles.emiSplitHint}>
                        {activeLoan.interestRate !== null
                          ? `${formatInr(currentEmiPrin)} principal + ${formatInr(currentEmiInt)} interest`
                          : `Reduces balance to ${formatInr(Math.max(0, activeLoan.balance - currentEmiPrin))}`}
                      </Text>
                      {activeLoan.autoPay && scheduledDate ? (
                        <Pressable
                          onPress={() => {
                            setShowEarlyLog(false);
                            setCustomizeEmi(false);
                          }}
                        >
                          <Text style={styles.mutedLink}>Done</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {customizeEmi ? (
                      <View style={styles.inlineAdjust}>
                        <View style={styles.fieldRow}>
                          <View style={styles.fieldHalf}>
                            <Text style={styles.label}>Month</Text>
                            <MonthField
                              value={emiMonth}
                              onChange={(val) => {
                                setEmiMonth(val);
                                if (isMonth(val.trim())) {
                                  setEmiDate(defaultDateForMonth(val.trim(), activeLoan.emiDay));
                                }
                              }}
                            />
                          </View>
                          <View style={styles.fieldHalf}>
                            <Text style={styles.label}>Date</Text>
                            <DateField value={emiDate} onChange={setEmiDate} />
                          </View>
                        </View>
                        <View style={styles.fieldRow}>
                          <View style={styles.fieldHalf}>
                            <Text style={styles.label}>EMI amount ({getCurrency().symbol})</Text>
                            <TextInput
                              value={emiAmount}
                              onChangeText={handleEmiAmountEdit}
                              keyboardType="decimal-pad"
                              style={styles.input}
                            />
                          </View>
                          <View style={styles.fieldHalf}>
                            <Text style={styles.label}>Principal ({getCurrency().symbol})</Text>
                            <TextInput
                              value={emiPrincipal}
                              onChangeText={handleEmiPrincipalEdit}
                              keyboardType="decimal-pad"
                              style={styles.input}
                            />
                          </View>
                        </View>
                        <TextInput
                          value={emiNote}
                          onChangeText={setEmiNote}
                          placeholder="Optional note"
                          placeholderTextColor={colors.muted}
                          style={styles.input}
                        />
                      </View>
                    ) : null}
                  </View>
                )}

                {/* 3 quiet secondary actions */}
                <View style={styles.secondaryRow}>
                  <Pressable
                    onPress={() => toggleSheet("prepay")}
                    style={[styles.secondaryPill, activeSheet === "prepay" && styles.secondaryPillOn]}
                  >
                    <Ionicons
                      name="rocket-outline"
                      size={14}
                      color={activeSheet === "prepay" ? colors.ivory : colors.emeraldDeep}
                    />
                    <Text style={[styles.secondaryPillText, activeSheet === "prepay" && styles.secondaryPillTextOn]}>
                      Prepay
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => toggleSheet("rate")}
                    style={[styles.secondaryPill, activeSheet === "rate" && styles.secondaryPillOn]}
                  >
                    <Ionicons
                      name="trending-up-outline"
                      size={14}
                      color={activeSheet === "rate" ? colors.ivory : colors.emeraldDeep}
                    />
                    <Text style={[styles.secondaryPillText, activeSheet === "rate" && styles.secondaryPillTextOn]}>
                      Update interest rate
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => toggleSheet("change_emi")}
                    style={[styles.secondaryPill, activeSheet === "change_emi" && styles.secondaryPillOn]}
                  >
                    <Ionicons
                      name="swap-vertical-outline"
                      size={14}
                      color={activeSheet === "change_emi" ? colors.ivory : colors.emeraldDeep}
                    />
                    <Text style={[styles.secondaryPillText, activeSheet === "change_emi" && styles.secondaryPillTextOn]}>
                      Change EMI
                    </Text>
                  </Pressable>
                </View>

                {/* Focused Prepay Form */}
                {activeSheet === "prepay" ? (
                  <View style={styles.inlineCard}>
                    <View style={styles.inlineHeader}>
                      <Text style={styles.inlineTitle}>Prepay loan</Text>
                      <Pressable onPress={() => setPrepayAmountText(String(activeLoan.balance))}>
                        <Text style={styles.linkText}>Full payoff</Text>
                      </Pressable>
                    </View>

                    <TextInput
                      value={prepayAmountText}
                      onChangeText={setPrepayAmountText}
                      keyboardType="decimal-pad"
                      placeholder={`Amount in ${getCurrency().symbol} (e.g. 200000)`}
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />

                    {parseMoney(prepayAmountText) < activeLoan.balance ? (
                      <View style={styles.choices}>
                        <Pressable
                          onPress={() => setPrepayMode("keep_emi")}
                          style={[styles.choice, prepayMode === "keep_emi" && styles.choiceOn]}
                        >
                          <Text style={[styles.choiceText, prepayMode === "keep_emi" && styles.choiceTextOn]}>
                            Reduce tenure
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setPrepayMode("keep_tenure")}
                          style={[styles.choice, prepayMode === "keep_tenure" && styles.choiceOn]}
                        >
                          <Text style={[styles.choiceText, prepayMode === "keep_tenure" && styles.choiceTextOn]}>
                            Reduce EMI
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    {prepayPreview ? <OneLineImpact preview={prepayPreview} /> : null}

                    <Pressable onPress={() => setShowPrepayMore((prev) => !prev)}>
                      <Text style={styles.mutedLink}>{showPrepayMore ? "Hide date & note" : "+ Date & note"}</Text>
                    </Pressable>

                    {showPrepayMore ? (
                      <View style={styles.fieldRow}>
                        <View style={styles.fieldHalf}>
                          <DateField value={prepayDate} onChange={setPrepayDate} />
                        </View>
                        <View style={styles.fieldHalf}>
                          <TextInput
                            value={prepayNote}
                            onChangeText={setPrepayNote}
                            placeholder="Optional note"
                            placeholderTextColor={colors.muted}
                            style={styles.input}
                          />
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.inlineFooter}>
                      <ActionButton
                        label={
                          busy
                            ? "Saving..."
                            : parseMoney(prepayAmountText) >= activeLoan.balance && activeLoan.balance > 0
                              ? "Pay off & close"
                              : "Record prepayment"
                        }
                        icon="checkmark-outline"
                        variant="primary"
                        disabled={busy}
                        onPress={() => void handlePrepay()}
                      />
                    </View>
                  </View>
                ) : null}

                {/* Focused Update Interest Rate Form */}
                {activeSheet === "rate" ? (
                  <View style={styles.inlineCard}>
                    <Text style={styles.inlineTitle}>Update interest rate</Text>
                    <TextInput
                      value={newRateText}
                      onChangeText={setNewRateText}
                      keyboardType="decimal-pad"
                      placeholder="New rate % p.a. (e.g. 8.25)"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                    <View style={styles.choices}>
                      <Pressable
                        onPress={() => setRateMode("keep_emi")}
                        style={[styles.choice, rateMode === "keep_emi" && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, rateMode === "keep_emi" && styles.choiceTextOn]}>
                          Keep EMI same
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setRateMode("keep_tenure")}
                        style={[styles.choice, rateMode === "keep_tenure" && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, rateMode === "keep_tenure" && styles.choiceTextOn]}>
                          Keep tenure same
                        </Text>
                      </Pressable>
                    </View>
                    <TextInput
                      value={rateNote}
                      onChangeText={setRateNote}
                      placeholder="e.g. Repo rate reset, credit score revision, bank conversion"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />

                    {ratePreview ? <OneLineImpact preview={ratePreview} /> : null}

                    <Pressable onPress={() => setShowRateDate((prev) => !prev)}>
                      <Text style={styles.mutedLink}>
                        {showRateDate ? "Hide effective date" : `Effective ${rateDate} (change)`}
                      </Text>
                    </Pressable>
                    {showRateDate ? <DateField value={rateDate} onChange={setRateDate} /> : null}

                    <View style={styles.inlineFooter}>
                      <ActionButton
                        label={busy ? "Saving..." : "Save interest rate"}
                        icon="checkmark-outline"
                        variant="primary"
                        disabled={busy}
                        onPress={() => void handleRateUpdate()}
                      />
                    </View>
                  </View>
                ) : null}

                {/* Focused Change EMI Form */}
                {activeSheet === "change_emi" ? (
                  <View style={styles.inlineCard}>
                    <Text style={styles.inlineTitle}>Change monthly EMI</Text>
                    <TextInput
                      value={newEmiText}
                      onChangeText={setNewEmiText}
                      keyboardType="decimal-pad"
                      placeholder={`New monthly EMI (${getCurrency().symbol})`}
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />

                    {emiChangePreview ? <OneLineImpact preview={emiChangePreview} /> : null}

                    <Pressable onPress={() => setShowEmiMore((prev) => !prev)}>
                      <Text style={styles.mutedLink}>{showEmiMore ? "Hide date & note" : "+ Date & note"}</Text>
                    </Pressable>
                    {showEmiMore ? (
                      <View style={styles.fieldRow}>
                        <View style={styles.fieldHalf}>
                          <DateField value={changeEmiDate} onChange={setChangeEmiDate} />
                        </View>
                        <View style={styles.fieldHalf}>
                          <TextInput
                            value={changeEmiNote}
                            onChangeText={setChangeEmiNote}
                            placeholder="Optional note"
                            placeholderTextColor={colors.muted}
                            style={styles.input}
                          />
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.inlineFooter}>
                      <ActionButton
                        label={busy ? "Saving..." : "Save monthly EMI"}
                        icon="checkmark-outline"
                        variant="primary"
                        disabled={busy}
                        onPress={() => void handleChangeEmi()}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Simple Totals & Activity (no nested tabs) */}
            <View style={styles.historySection}>
              <View style={styles.historyHeader}>
                <Text style={styles.sectionKicker}>PAID SUMMARY</Text>
                <View style={styles.periodPills}>
                  {totalsMode === "fy" ? (
                    <Pressable onPress={() => setSelectedFy((y) => y - 1)} hitSlop={6} style={styles.tinyArrow}>
                      <Ionicons name="chevron-back" size={13} color={colors.emeraldDeep} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => setTotalsMode("fy")}
                    style={[styles.periodChip, totalsMode === "fy" && styles.periodChipOn]}
                  >
                    <Text style={[styles.periodChipText, totalsMode === "fy" && styles.periodChipTextOn]}>
                      {formatIndianFy(selectedFy)}
                    </Text>
                  </Pressable>
                  {totalsMode === "fy" ? (
                    <Pressable onPress={() => setSelectedFy((y) => y + 1)} hitSlop={6} style={styles.tinyArrow}>
                      <Ionicons name="chevron-forward" size={13} color={colors.emeraldDeep} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => setTotalsMode("lifetime")}
                    style={[styles.periodChip, totalsMode === "lifetime" && styles.periodChipOn]}
                  >
                    <Text style={[styles.periodChipText, totalsMode === "lifetime" && styles.periodChipTextOn]}>
                      All time
                    </Text>
                  </Pressable>
                </View>
              </View>

              {totals ? (
                <View style={styles.totalsStrip}>
                  <View style={styles.totalCol}>
                    <Text style={styles.totalLabel}>Paid</Text>
                    <Text style={styles.totalValue}>{formatInr(totals.totalPaid)}</Text>
                  </View>
                  <View style={styles.totalCol}>
                    <Text style={styles.totalLabel}>Principal</Text>
                    <Text style={styles.totalValue}>{formatInr(totals.principalPaid)}</Text>
                  </View>
                  <View style={styles.totalCol}>
                    <Text style={styles.totalLabel}>Interest</Text>
                    <Text style={styles.totalValue}>{formatInr(totals.interestPaid)}</Text>
                  </View>
                </View>
              ) : null}

              {sortedEvents.length > 0 ? (
                <View style={styles.eventsList}>
                  <Text style={styles.sectionKicker}>RECENT ACTIVITY</Text>
                  {sortedEvents.map((ev, index) => {
                    const confirming = confirmUndoId === ev.id;
                    const headline =
                      ev.eventType === "emi_payment"
                        ? `EMI · ${formatMonth(ev.billingMonth)}`
                        : EVENT_LABELS[ev.eventType];
                    let sub = ev.effectiveDate;
                    if (ev.eventType === "emi_payment") {
                      sub = `${formatInr(ev.principalAmount)} principal · ${formatInr(ev.interestAmount)} interest`;
                    } else if (ev.eventType === "rate_change" && ev.rateAfter !== null) {
                      sub = `Now ${formatRate(ev.rateAfter)}${ev.emiAfter !== null ? ` · EMI ${formatInr(ev.emiAfter)}` : ""}`;
                    } else if (ev.eventType === "emi_change" && ev.emiAfter !== null) {
                      sub = `EMI set to ${formatInr(ev.emiAfter)}`;
                    } else if (ev.eventType === "prepayment" && ev.balanceAfter !== null) {
                      sub = `Balance now ${formatInr(ev.balanceAfter)}`;
                    }
                    const isAutoPay = ev.eventType === "emi_payment" && ev.note === "Auto-pay";
                    return (
                      <View key={ev.id} style={[styles.eventRow, index > 0 && styles.eventDivider]}>
                        <View style={styles.eventCopy}>
                          <View style={styles.eventTitleRow}>
                            <Text style={styles.eventTitle}>{headline}</Text>
                            {isAutoPay ? (
                              <View style={styles.autoPayTag}>
                                <Text style={styles.autoPayTagText}>Auto-pay</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.eventMeta}>{sub}</Text>
                          {ev.note && !isAutoPay ? <Text style={styles.eventNote}>{ev.note}</Text> : null}
                        </View>
                        <View style={styles.eventRight}>
                          {ev.amount > 0 ? <Text style={styles.eventAmount}>{formatInr(ev.amount)}</Text> : null}
                          <Pressable
                            onPress={() => {
                              if (!confirming) {
                                setConfirmUndoId(ev.id);
                                return;
                              }
                              setConfirmUndoId(null);
                              setBusy(true);
                              void onDeleteEvent(activeLoan.id, ev.id)
                                .catch((cause: unknown) => {
                                  setNotice(cause instanceof Error ? cause.message : "Could not undo.");
                                })
                                .finally(() => setBusy(false));
                            }}
                            disabled={busy}
                          >
                            <Text style={styles.undoText}>{confirming ? "Tap to undo" : "Undo"}</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function OneLineImpact({ preview }: { preview: LoanChangePreview }) {
  if (preview.newBalance <= 0) {
    return (
      <View style={styles.impactGood}>
        <Text style={styles.impactText}>
          Pays off the loan completely and saves{" "}
          <Text style={styles.impactBold}>{formatInr(Math.abs(preview.interestDelta))}</Text> in interest.
        </Text>
      </View>
    );
  }
  if (preview.after.negativeAmortization) {
    return (
      <View style={styles.impactBad}>
        <Text style={styles.impactBadText}>
          EMI ({formatInr(preview.newEmi)}) won’t cover monthly interest at {formatRate(preview.newRate)}.
        </Text>
      </View>
    );
  }
  const parts: string[] = [];
  if (preview.emiDelta !== 0) {
    parts.push(`EMI ${formatInr(preview.newEmi)} (${formatSignedInr(preview.emiDelta)})`);
  }
  if (preview.monthsDelta < 0) {
    parts.push(`${Math.abs(preview.monthsDelta)} fewer EMIs`);
  } else if (preview.monthsDelta > 0) {
    parts.push(`+${preview.monthsDelta} EMIs`);
  }
  if (preview.interestDelta < 0) {
    parts.push(`saves ${formatInr(Math.abs(preview.interestDelta))} interest`);
  } else if (preview.interestDelta > 0) {
    parts.push(`+${formatInr(preview.interestDelta)} interest`);
  }
  if (parts.length === 0) return null;

  return (
    <View style={preview.interestDelta <= 0 ? styles.impactGood : styles.impactWarn}>
      <Text style={styles.impactText}>{parts.join(" · ")}</Text>
    </View>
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
  heroTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  heroPrimary: { flex: 1, minWidth: 0, gap: 2 },
  heroLabel: { color: colors.gold, fontSize: 10, lineHeight: 14, letterSpacing: 2, fontFamily: fonts.uiSemi },
  heroAmount: {
    color: colors.ivory,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.6,
    fontFamily: fonts.display,
  },
  closedBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(250,248,242,0.12)",
  },
  closedBadgeText: { color: colors.gold, fontSize: 11, fontFamily: fonts.uiSemi },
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
  progressTrack: {
    width: "100%",
    height: 5,
    borderRadius: 999,
    backgroundColor: "rgba(250,248,242,0.18)",
    flexDirection: "row",
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: 999, backgroundColor: colors.gold },
  warnBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: colors.coralSoft,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderBad,
    padding: 11,
  },
  warnText: { flex: 1, minWidth: 0, color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  amberBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.amberSoft,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderWarn,
    padding: 11,
  },
  amberText: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  notice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  actionsBlock: { gap: 10 },
  emiPrimaryCard: {
    backgroundColor: colors.mist,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    gap: 8,
  },
  monthStrip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  smallLabel: { color: colors.muted, fontSize: 12, fontFamily: fonts.uiMedium },
  monthChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  monthChipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  monthChipText: { color: colors.ink, fontSize: 12, fontFamily: fonts.uiSemi },
  monthChipTextOn: { color: colors.ivory },
  emiRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  primaryEmiBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  primaryEmiText: { color: colors.ivory, fontSize: 14, lineHeight: 18, fontFamily: fonts.uiSemi },
  customizeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
  },
  customizeText: { color: colors.emerald, fontSize: 13, fontFamily: fonts.uiSemi },
  emiHintRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  emiSplitHint: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  autoPayScheduledRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  autoPayScheduledCopy: { flex: 1, minWidth: 0, gap: 3 },
  autoPayTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  autoPayScheduledTitle: { color: colors.emeraldDeep, fontSize: 14, lineHeight: 19, fontFamily: fonts.uiSemi },
  inlineAdjust: { gap: 8, paddingTop: 4 },
  secondaryRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  secondaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
  },
  secondaryPillOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  secondaryPillText: { color: colors.emeraldDeep, fontSize: 13, lineHeight: 17, fontFamily: fonts.uiSemi },
  secondaryPillTextOn: { color: colors.ivory },
  inlineCard: {
    backgroundColor: colors.bg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    gap: 10,
  },
  inlineHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  inlineTitle: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiBold },
  inlineFooter: { alignItems: "flex-start" },
  linkText: { color: colors.emerald, fontSize: 12, fontFamily: fonts.uiSemi },
  mutedLink: { color: colors.muted, fontSize: 12, fontFamily: fonts.uiMedium },
  fieldRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, width: "100%", minWidth: 0 },
  fieldHalf: { flex: 1, minWidth: 135, gap: 4 },
  label: { color: colors.muted, fontSize: 12, fontFamily: fonts.uiMedium },
  input: {
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
    minWidth: 0,
  },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: colors.card,
  },
  choiceOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  choiceText: { color: colors.ink, fontSize: 13, fontFamily: fonts.uiMedium },
  choiceTextOn: { color: colors.ivory },
  impactGood: {
    backgroundColor: colors.sage,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderGood,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  impactWarn: {
    backgroundColor: colors.amberSoft,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderWarn,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  impactBad: {
    backgroundColor: colors.coralSoft,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderBad,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  impactText: { color: colors.ink, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  impactBold: { fontFamily: fonts.uiBold, color: colors.emeraldDeep },
  impactBadText: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  historySection: { gap: 10, paddingTop: 4 },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  sectionKicker: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.8,
    fontFamily: fonts.uiSemi,
  },
  periodPills: { flexDirection: "row", alignItems: "center", gap: 4 },
  tinyArrow: { padding: 4 },
  periodChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
  },
  periodChipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  periodChipText: { color: colors.muted, fontSize: 12, fontFamily: fonts.uiSemi },
  periodChipTextOn: { color: colors.ivory },
  totalsStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    backgroundColor: colors.mist,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
  },
  totalCol: { flex: 1, minWidth: 90, gap: 2 },
  totalLabel: { color: colors.muted, fontSize: 11, fontFamily: fonts.uiMedium },
  totalValue: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiBold,
  },
  eventsList: { gap: 4, paddingTop: 4 },
  eventRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 8,
  },
  eventDivider: { borderTopWidth: 1, borderTopColor: colors.divider, marginTop: 4, paddingTop: 10 },
  eventCopy: { flex: 1, minWidth: 0, gap: 2 },
  eventTitleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  eventTitle: { color: colors.ink, fontSize: 14, lineHeight: 19, fontFamily: fonts.uiSemi },
  autoPayTag: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
  },
  autoPayTagText: { color: colors.emeraldDeep, fontSize: 11, lineHeight: 15, fontFamily: fonts.uiSemi },
  eventMeta: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  eventNote: { color: colors.emeraldDeep, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium },
  eventRight: { alignItems: "flex-end", gap: 3, flexShrink: 0 },
  eventAmount: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiBold,
  },
  undoText: { color: colors.coral, fontSize: 12, fontFamily: fonts.uiMedium },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
});
