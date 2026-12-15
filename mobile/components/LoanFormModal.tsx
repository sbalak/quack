import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { MonthField } from "./MonthField";
import { colors, fonts } from "./theme";
import { estimatePriorHistory, formatOrdinal, formatTenure, monthlyInterest, simulateLoan } from "../lib/loans";
import { getCurrency } from "../lib/currency";
import { formatInr, parseMoney } from "../lib/money";
import { currentMonth, formatMonth, isMonth, shiftMonth } from "../lib/months";
import type { Liability, LiabilityInput, LoanType, RateType } from "../lib/types";
import { LOAN_TYPE_LABEL, RATE_TYPE_LABEL } from "../lib/types";

const LOAN_TYPES: LoanType[] = ["home", "car", "personal", "education", "gold", "other"];
const RATE_TYPES: RateType[] = ["floating", "fixed"];

function parseOptionalRate(raw: string): number | null {
  const cleaned = raw.replace(/[%\s,]/g, "");
  if (cleaned === "") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseOptionalPositiveInt(raw: string): number | null {
  const cleaned = raw.replace(/[^\d]/g, "");
  if (cleaned === "") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function parseOptionalMoney(raw: string): number | null {
  const cleaned = raw.replace(/[₹$£€,\s]/g, "");
  if (cleaned === "") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function LoanFormModal({
  visible,
  loan,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  loan: Liability | null;
  onClose: () => void;
  onSave: (input: LiabilityInput, id?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const isNew = loan === null;
  const [name, setName] = useState("");
  const [balance, setBalance] = useState("");
  const [emi, setEmi] = useState("");
  const [interestRate, setInterestRate] = useState("");

  const [showMore, setShowMore] = useState(false);
  const [showPrior, setShowPrior] = useState(false);

  const [loanType, setLoanType] = useState<LoanType>("home");
  const [rateType, setRateType] = useState<RateType>("floating");
  const [lender, setLender] = useState("");
  const [originalPrincipal, setOriginalPrincipal] = useState("");
  const [startMonth, setStartMonth] = useState("");
  const [emiDay, setEmiDay] = useState("");
  const [autoPay, setAutoPay] = useState(false);
  const [originalTenureMonths, setOriginalTenureMonths] = useState("");
  const [balanceAsOfMonth, setBalanceAsOfMonth] = useState("");
  const [priorEmisPaid, setPriorEmisPaid] = useState("");
  const [priorPrincipalPaid, setPriorPrincipalPaid] = useState("");
  const [priorInterestPaid, setPriorInterestPaid] = useState("");
  const [closed, setClosed] = useState(false);
  const [closedMonth, setClosedMonth] = useState("");

  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setNotice("");
    setSaving(false);
    setConfirmDelete(false);
    setShowMore(false);
    setShowPrior(false);
    if (loan) {
      setName(loan.name);
      setBalance(String(loan.balance));
      setEmi(String(loan.emi));
      setInterestRate(loan.interestRate !== null ? String(loan.interestRate) : "");
      setLoanType(loan.loanType);
      setRateType(loan.rateType);
      setLender(loan.lender);
      setOriginalPrincipal(loan.originalPrincipal !== null ? String(loan.originalPrincipal) : "");
      setStartMonth(loan.startMonth);
      setEmiDay(loan.emiDay !== null ? String(loan.emiDay) : "");
      setAutoPay(loan.autoPay);
      setOriginalTenureMonths(loan.originalTenureMonths !== null ? String(loan.originalTenureMonths) : "");
      setBalanceAsOfMonth(loan.balanceAsOfMonth);
      setPriorEmisPaid(loan.priorEmisPaid > 0 ? String(loan.priorEmisPaid) : "");
      setPriorPrincipalPaid(loan.priorPrincipalPaid > 0 ? String(loan.priorPrincipalPaid) : "");
      setPriorInterestPaid(loan.priorInterestPaid > 0 ? String(loan.priorInterestPaid) : "");
      setClosed(loan.closed);
      setClosedMonth(loan.closedMonth);
    } else {
      setName("");
      setBalance("");
      setEmi("");
      setInterestRate("");
      setLoanType("home");
      setRateType("floating");
      setLender("");
      setOriginalPrincipal("");
      setStartMonth("");
      setEmiDay("");
      setAutoPay(false);
      setOriginalTenureMonths("");
      setBalanceAsOfMonth("");
      setPriorEmisPaid("");
      setPriorPrincipalPaid("");
      setPriorInterestPaid("");
      setClosed(false);
      setClosedMonth("");
    }
  }, [visible, loan]);

  const parsedBalance = parseMoney(balance);
  const parsedEmi = parseMoney(emi);
  const parsedRate = parseOptionalRate(interestRate);
  const parsedEmiDay = emiDay.trim() === "" ? null : parseOptionalPositiveInt(emiDay);

  const livePreview = useMemo(() => {
    if (closed || parsedBalance <= 0 || parsedEmi <= 0 || parsedRate === null || parsedRate < 0 || parsedRate > 100) {
      return null;
    }
    const firstMonth = isMonth(balanceAsOfMonth.trim()) ? shiftMonth(balanceAsOfMonth.trim(), 1) : currentMonth();
    const sim = simulateLoan(parsedBalance, parsedEmi, parsedRate, firstMonth);
    const monthInt = monthlyInterest(parsedBalance, parsedRate);
    return { sim, monthInt };
  }, [closed, parsedBalance, parsedEmi, parsedRate, balanceAsOfMonth]);

  const canAutoEstimate = useMemo(() => {
    const orig = parseOptionalMoney(originalPrincipal);
    return orig !== null && orig > 0 && parsedBalance >= 0 && parsedBalance <= orig && parsedEmi > 0 && parsedRate !== null;
  }, [originalPrincipal, parsedBalance, parsedEmi, parsedRate]);

  function handleAutoEstimate() {
    const orig = parseOptionalMoney(originalPrincipal);
    if (orig === null || parsedRate === null) return;
    const est = estimatePriorHistory({
      originalPrincipal: orig,
      currentBalance: parsedBalance,
      emi: parsedEmi,
      interestRate: parsedRate,
      startMonth: startMonth.trim(),
      asOfMonth: balanceAsOfMonth.trim() || currentMonth(),
    });
    if (!est) return;
    setPriorEmisPaid(String(est.emisPaid));
    setPriorPrincipalPaid(String(est.principalPaid));
    setPriorInterestPaid(String(est.interestPaid));
  }

  async function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNotice("Loan name is required.");
      return;
    }
    if (parsedBalance < 0 || parsedEmi < 0) {
      setNotice("Balance and EMI cannot be negative.");
      return;
    }
    if (interestRate.trim() !== "" && (parsedRate === null || parsedRate < 0 || parsedRate > 100)) {
      setNotice("Interest rate must be between 0 and 100.");
      return;
    }
    const startVal = startMonth.trim();
    if (startVal && !isMonth(startVal)) {
      setNotice("Start month must look like 2024-06.");
      return;
    }
    const asOfVal = balanceAsOfMonth.trim();
    if (asOfVal && !isMonth(asOfVal)) {
      setNotice("As-of month must look like 2026-11.");
      return;
    }
    const closedVal = closedMonth.trim();
    if (closedVal && !isMonth(closedVal)) {
      setNotice("Closed month must look like 2026-11.");
      return;
    }
    const dayNum = emiDay.trim() === "" ? null : parseOptionalPositiveInt(emiDay);
    if (emiDay.trim() !== "" && (dayNum === null || dayNum < 1 || dayNum > 31)) {
      setNotice("EMI day must be between 1 and 31.");
      return;
    }
    if (autoPay && (dayNum === null || dayNum < 1 || dayNum > 31)) {
      setNotice("Enter an EMI day (1–31) to turn on Auto-pay.");
      return;
    }
    const tenureNum =
      originalTenureMonths.trim() === "" ? null : parseOptionalPositiveInt(originalTenureMonths);

    const origPrincipal = parseOptionalMoney(originalPrincipal);
    const priorEmis = Math.max(0, Math.round(parseMoney(priorEmisPaid)));
    const priorPrincipal = Math.max(0, parseMoney(priorPrincipalPaid));
    const priorInterest = Math.max(0, parseMoney(priorInterestPaid));
    const derivedPaid =
      loan && loan.paid > 0 && priorPrincipal === 0 && priorInterest === 0
        ? loan.paid
        : Math.round((priorPrincipal + priorInterest) * 100) / 100;

    const input: LiabilityInput = {
      name: trimmedName,
      balance: parsedBalance,
      emi: parsedEmi,
      paid: derivedPaid,
      closed,
      loanType,
      rateType,
      lender: lender.trim(),
      originalPrincipal: origPrincipal,
      interestRate: parsedRate,
      startMonth: startVal,
      emiDay: dayNum,
      autoPay,
      originalTenureMonths: tenureNum,
      balanceAsOfMonth: asOfVal,
      closedMonth: closed ? closedVal : "",
      priorEmisPaid: priorEmis,
      priorPrincipalPaid: priorPrincipal,
      priorInterestPaid: priorInterest,
    };

    setNotice("");
    setSaving(true);
    try {
      await onSave(input, loan?.id);
      onClose();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save loan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <View style={styles.headerRow}>
              <Text style={styles.title}>{isNew ? "New loan" : "Edit loan"}</Text>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            <View style={styles.field}>
              <Text style={styles.label}>Loan name</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. HDFC Home Loan"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Remaining balance ({getCurrency().symbol})</Text>
                <TextInput
                  value={balance}
                  onChangeText={setBalance}
                  keyboardType="decimal-pad"
                  placeholder="3500000"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Monthly EMI ({getCurrency().symbol})</Text>
                <TextInput
                  value={emi}
                  onChangeText={setEmi}
                  keyboardType="decimal-pad"
                  placeholder="38500"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Interest rate (% p.a.)</Text>
              <TextInput
                value={interestRate}
                onChangeText={setInterestRate}
                keyboardType="decimal-pad"
                placeholder="e.g. 8.5"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>EMI day (1–31)</Text>
                <TextInput
                  value={emiDay}
                  onChangeText={setEmiDay}
                  keyboardType="number-pad"
                  placeholder="e.g. 5"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Auto-pay</Text>
                <Pressable
                  onPress={() => setAutoPay((prev) => !prev)}
                  style={[styles.autoPayBox, autoPay && styles.autoPayBoxOn]}
                >
                  <Text style={[styles.autoPayLabel, autoPay && styles.autoPayLabelOn]}>
                    {autoPay ? "On" : "Off"}
                  </Text>
                  <Switch
                    value={autoPay}
                    onValueChange={setAutoPay}
                    trackColor={{ false: colors.line, true: colors.emerald }}
                    thumbColor={colors.ivory}
                  />
                </Pressable>
              </View>
            </View>

            {autoPay ? (
              <Text
                style={
                  parsedEmiDay !== null && parsedEmiDay >= 1 && parsedEmiDay <= 31
                    ? styles.autoPayHint
                    : styles.autoPayWarnHint
                }
              >
                {parsedEmiDay !== null && parsedEmiDay >= 1 && parsedEmiDay <= 31
                  ? `Auto-logs on the ${formatOrdinal(parsedEmiDay)} each month (IST)`
                  : "Enter an EMI day (1–31) to turn on Auto-pay."}
              </Text>
            ) : null}

            {livePreview ? (
              livePreview.sim.negativeAmortization ? (
                <View style={styles.warnBox}>
                  <Ionicons name="alert-circle" size={15} color={colors.coral} />
                  <Text style={styles.warnText}>
                    Monthly interest ({formatInr(livePreview.monthInt)}) is above this EMI.
                  </Text>
                </View>
              ) : (
                <View style={styles.previewPill}>
                  <Text style={styles.previewText}>
                    {livePreview.sim.capped
                      ? "50+ years remaining"
                      : `${livePreview.sim.remainingMonths} EMIs left (${formatTenure(livePreview.sim.remainingMonths)}) · ends ${formatMonth(livePreview.sim.payoffMonth)}`}
                  </Text>
                </View>
              )
            ) : null}

            <Pressable
              onPress={() => setShowMore((prev) => !prev)}
              style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
            >
              <Text style={styles.toggleText}>Optional details</Text>
              <Ionicons name={showMore ? "chevron-up" : "chevron-down"} size={16} color={colors.emerald} />
            </Pressable>

            {showMore ? (
              <View style={styles.moreBox}>
                <View style={styles.field}>
                  <Text style={styles.label}>Loan type</Text>
                  <View style={styles.choices}>
                    {LOAN_TYPES.map((item) => (
                      <Pressable
                        key={item}
                        onPress={() => setLoanType(item)}
                        style={[styles.choice, loanType === item && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, loanType === item && styles.choiceTextOn]}>
                          {LOAN_TYPE_LABEL[item].replace(" loan", "")}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.fieldRow}>
                  <View style={styles.fieldHalf}>
                    <Text style={styles.label}>Lender</Text>
                    <TextInput
                      value={lender}
                      onChangeText={setLender}
                      placeholder="e.g. HDFC Bank"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.fieldHalf}>
                    <Text style={styles.label}>Rate type</Text>
                    <View style={styles.choices}>
                      {RATE_TYPES.map((item) => (
                        <Pressable
                          key={item}
                          onPress={() => setRateType(item)}
                          style={[styles.choice, rateType === item && styles.choiceOn]}
                        >
                          <Text style={[styles.choiceText, rateType === item && styles.choiceTextOn]}>
                            {RATE_TYPE_LABEL[item]}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                </View>

                <View style={styles.fieldRow}>
                  <View style={styles.fieldHalf}>
                    <Text style={styles.label}>Original loan amount ({getCurrency().symbol})</Text>
                    <TextInput
                      value={originalPrincipal}
                      onChangeText={setOriginalPrincipal}
                      keyboardType="decimal-pad"
                      placeholder="5000000"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.fieldHalf}>
                    <Text style={styles.label}>Start month</Text>
                    <MonthField value={startMonth} onChange={setStartMonth} />
                  </View>
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>Status</Text>
                  <View style={styles.choices}>
                    <Pressable onPress={() => setClosed(false)} style={[styles.choice, !closed && styles.choiceOn]}>
                      <Text style={[styles.choiceText, !closed && styles.choiceTextOn]}>Open</Text>
                    </Pressable>
                    <Pressable onPress={() => setClosed(true)} style={[styles.choice, closed && styles.choiceOn]}>
                      <Text style={[styles.choiceText, closed && styles.choiceTextOn]}>Closed</Text>
                    </Pressable>
                  </View>
                </View>

                {closed ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>Closed month</Text>
                    <MonthField value={closedMonth} onChange={setClosedMonth} placeholder={formatMonth(currentMonth())} />
                  </View>
                ) : null}

                <Pressable onPress={() => setShowPrior((prev) => !prev)} style={styles.subToggle}>
                  <Text style={styles.subToggleText}>
                    {showPrior ? "Hide prior payments" : "+ Already paid before Quack"}
                  </Text>
                </Pressable>

                {showPrior ? (
                  <View style={styles.priorBox}>
                    {canAutoEstimate ? (
                      <Pressable onPress={handleAutoEstimate} style={styles.estimateBtn}>
                        <Ionicons name="sparkles-outline" size={13} color={colors.emeraldDeep} />
                        <Text style={styles.estimateText}>Auto-estimate from original amount</Text>
                      </Pressable>
                    ) : null}
                    <View style={styles.fieldRow}>
                      <View style={styles.fieldHalf}>
                        <Text style={styles.label}>Prior EMIs</Text>
                        <TextInput
                          value={priorEmisPaid}
                          onChangeText={setPriorEmisPaid}
                          keyboardType="number-pad"
                          placeholder="0"
                          placeholderTextColor={colors.muted}
                          style={styles.input}
                        />
                      </View>
                      <View style={styles.fieldHalf}>
                        <Text style={styles.label}>Prior principal ({getCurrency().symbol})</Text>
                        <TextInput
                          value={priorPrincipalPaid}
                          onChangeText={setPriorPrincipalPaid}
                          keyboardType="decimal-pad"
                          placeholder="0"
                          placeholderTextColor={colors.muted}
                          style={styles.input}
                        />
                      </View>
                    </View>
                    <View style={styles.fieldRow}>
                      <View style={styles.fieldHalf}>
                        <Text style={styles.label}>Prior interest ({getCurrency().symbol})</Text>
                        <TextInput
                          value={priorInterestPaid}
                          onChangeText={setPriorInterestPaid}
                          keyboardType="decimal-pad"
                          placeholder="0"
                          placeholderTextColor={colors.muted}
                          style={styles.input}
                        />
                      </View>
                      <View style={styles.fieldHalf}>
                        <Text style={styles.label}>Balance as of</Text>
                        <MonthField value={balanceAsOfMonth} onChange={setBalanceAsOfMonth} allowEmpty />
                      </View>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            <View style={styles.actions}>
              <Pressable onPress={onClose} style={styles.secondary} disabled={saving}>
                <Ionicons name="close-outline" size={16} color={colors.muted} />
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSave()}
                style={[styles.primary, saving && styles.disabled]}
                disabled={saving}
              >
                <Ionicons name="checkmark-outline" size={16} color={colors.ivory} />
                <Text style={styles.primaryText}>{saving ? "Saving..." : "Save"}</Text>
              </Pressable>
            </View>

            {loan && onDelete ? (
              <Pressable
                disabled={saving}
                onPress={() => {
                  if (saving) return;
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  const id = loan.id;
                  setNotice("");
                  setSaving(true);
                  void onDelete(id)
                    .then(onClose)
                    .catch((cause: unknown) => {
                      setSaving(false);
                      setNotice(cause instanceof Error ? cause.message : "Could not remove this loan.");
                    });
                }}
                style={[styles.delete, saving && styles.disabled]}
              >
                <Ionicons name="trash-outline" size={15} color={colors.coral} />
                <Text style={styles.deleteText}>
                  {saving ? "Working..." : confirmDelete ? "Tap again to remove" : "Remove"}
                </Text>
              </Pressable>
            ) : null}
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
  sheetContent: { padding: 20, gap: 12, paddingBottom: 34 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  title: { flex: 1, fontSize: 28, lineHeight: 34, letterSpacing: -0.4, color: colors.ink, fontFamily: fonts.display },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.mist,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { gap: 5, minWidth: 0 },
  fieldRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, width: "100%", minWidth: 0 },
  fieldHalf: { flex: 1, minWidth: 145, gap: 5 },
  label: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  input: {
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
    minWidth: 0,
  },
  autoPayBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 46,
    backgroundColor: colors.mist,
  },
  autoPayBoxOn: {
    backgroundColor: colors.sage,
    borderColor: colors.borderGood,
  },
  autoPayLabel: { color: colors.muted, fontSize: 15, fontFamily: fonts.uiMedium },
  autoPayLabelOn: { color: colors.emeraldDeep, fontFamily: fonts.uiSemi },
  autoPayHint: { color: colors.emeraldDeep, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium, marginTop: -4 },
  autoPayWarnHint: { color: colors.amber, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium, marginTop: -4 },
  previewPill: {
    backgroundColor: colors.sage,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderGood,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  previewText: { color: colors.emeraldDeep, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiSemi },
  warnBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.coralSoft,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderBad,
    padding: 10,
  },
  warnText: { flex: 1, minWidth: 0, color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  toggleText: { color: colors.emerald, fontSize: 13, fontFamily: fonts.uiSemi },
  moreBox: {
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  subToggle: { paddingTop: 2 },
  subToggleText: { color: colors.muted, fontSize: 12, fontFamily: fonts.uiMedium },
  priorBox: { gap: 8, paddingTop: 2 },
  estimateBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
  },
  estimateText: { color: colors.emeraldDeep, fontSize: 12, fontFamily: fonts.uiSemi },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: colors.card,
  },
  choiceOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  choiceText: { color: colors.ink, fontSize: 13, fontFamily: fonts.uiMedium },
  choiceTextOn: { color: colors.ivory },
  actions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10, marginTop: 6 },
  secondary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.mist,
  },
  secondaryText: { color: colors.muted, fontSize: 15, fontFamily: fonts.uiMedium },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  primaryText: { color: colors.ivory, fontSize: 15, fontFamily: fonts.uiSemi },
  delete: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
  },
  deleteText: { color: colors.coral, fontSize: 14, fontFamily: fonts.uiMedium },
  notice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.45 },
});
