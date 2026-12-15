import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { getCurrency } from "../lib/currency";
import { formatOrdinal } from "../lib/loans";
import { parseMoney } from "../lib/money";
import type { CardPayMode, CreditCard, CreditCardInput } from "../lib/types";
import { HDFC_REGALIA_PRESET, PAY_MODE_LABEL } from "../lib/types";
import { colors, fonts } from "./theme";

const PAY_MODES: CardPayMode[] = ["full", "minimum", "statement"];

function parseOptionalRate(raw: string): number | null {
  const cleaned = raw.replace(/[%\s,]/g, "");
  if (cleaned === "") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampDay(raw: string, fallback = 1): number {
  const n = Math.round(parseMoney(raw) || fallback);
  return Math.min(28, Math.max(1, n));
}

export function CardFormModal({
  visible,
  card,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  card: CreditCard | null;
  onClose: () => void;
  onSave: (input: CreditCardInput, id?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const isNew = card === null;
  const [name, setName] = useState("");
  const [used, setUsed] = useState("");
  const [limit, setLimit] = useState("");
  const [dueDay, setDueDay] = useState("5");
  const [statementDay, setStatementDay] = useState("20");
  const [minPay, setMinPay] = useState("0");
  const [payMode, setPayMode] = useState<CardPayMode>("full");
  const [interestRate, setInterestRate] = useState("");
  const [lender, setLender] = useState("");
  const [autoPay, setAutoPay] = useState(false);
  const [active, setActive] = useState(true);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setNotice("");
    setSaving(false);
    setConfirmDelete(false);
    if (card) {
      setName(card.name);
      setUsed(String(card.used));
      setLimit(String(card.limit));
      setDueDay(String(card.dueDay));
      setStatementDay(String(card.statementDay));
      setMinPay(String(card.minPay));
      setPayMode(card.payMode);
      setInterestRate(card.interestRate !== null ? String(card.interestRate) : "");
      setLender(card.lender);
      setAutoPay(card.autoPay);
      setActive(card.active);
    } else {
      setName("");
      setUsed("0");
      setLimit("100000");
      setDueDay("5");
      setStatementDay("20");
      setMinPay("0");
      setPayMode("full");
      setInterestRate("");
      setLender("");
      setAutoPay(false);
      setActive(true);
    }
  }, [visible, card]);

  function applyRegaliaPreset() {
    setName(HDFC_REGALIA_PRESET.name);
    setLimit(String(HDFC_REGALIA_PRESET.limit));
    setDueDay(String(HDFC_REGALIA_PRESET.dueDay));
    setStatementDay(String(HDFC_REGALIA_PRESET.statementDay));
    setMinPay(String(HDFC_REGALIA_PRESET.minPay));
    setPayMode(HDFC_REGALIA_PRESET.payMode);
    setInterestRate(HDFC_REGALIA_PRESET.interestRate !== null ? String(HDFC_REGALIA_PRESET.interestRate) : "");
    setLender(HDFC_REGALIA_PRESET.lender);
    setAutoPay(HDFC_REGALIA_PRESET.autoPay);
  }

  async function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNotice("Card name is required.");
      return;
    }
    const due = clampDay(dueDay, 5);
    const statement = clampDay(statementDay, 20);
    const rate = parseOptionalRate(interestRate);
    if (interestRate.trim() !== "" && (rate === null || rate < 0 || rate > 100)) {
      setNotice("Interest rate must be between 0 and 100.");
      return;
    }
    if (autoPay && (due < 1 || due > 28)) {
      setNotice("Enter a due day (1–28) to turn on Auto-pay.");
      return;
    }

    const input: CreditCardInput = {
      name: trimmedName,
      used: Math.max(0, parseMoney(used)),
      limit: Math.max(0, parseMoney(limit)),
      dueDay: due,
      statementDay: statement,
      minPay: Math.max(0, parseMoney(minPay)),
      payMode,
      interestRate: rate,
      lender: lender.trim(),
      autoPay,
      active,
    };

    setNotice("");
    setSaving(true);
    try {
      await onSave(input, card?.id);
      onClose();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save card.");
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
              <Text style={styles.title}>{isNew ? "New credit card" : "Edit credit card"}</Text>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            {isNew ? (
              <Pressable onPress={applyRegaliaPreset} style={styles.presetBtn}>
                <Ionicons name="sparkles-outline" size={14} color={colors.emeraldDeep} />
                <Text style={styles.presetText}>HDFC Regalia</Text>
              </Pressable>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Card name</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. HDFC Regalia"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Outstanding / used ({getCurrency().symbol})</Text>
                <TextInput
                  value={used}
                  onChangeText={setUsed}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Credit limit ({getCurrency().symbol})</Text>
                <TextInput
                  value={limit}
                  onChangeText={setLimit}
                  keyboardType="decimal-pad"
                  placeholder="500000"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Due day (1–28)</Text>
                <TextInput
                  value={dueDay}
                  onChangeText={setDueDay}
                  keyboardType="number-pad"
                  placeholder="7"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Statement day (1–28)</Text>
                <TextInput
                  value={statementDay}
                  onChangeText={setStatementDay}
                  keyboardType="number-pad"
                  placeholder="18"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Minimum due ({getCurrency().symbol})</Text>
                <TextInput
                  value={minPay}
                  onChangeText={setMinPay}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Interest rate (% p.a.)</Text>
                <TextInput
                  value={interestRate}
                  onChangeText={setInterestRate}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 42"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Pay in Month plan</Text>
              <View style={styles.choices}>
                {PAY_MODES.map((mode) => (
                  <Pressable
                    key={mode}
                    onPress={() => setPayMode(mode)}
                    style={[styles.choice, payMode === mode && styles.choiceOn]}
                  >
                    <Text style={[styles.choiceText, payMode === mode && styles.choiceTextOn]}>
                      {PAY_MODE_LABEL[mode]}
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
                  placeholder="e.g. HDFC"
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
              <Text style={styles.autoPayHint}>
                Auto-pay cue on the {formatOrdinal(clampDay(dueDay, 5))} each month
              </Text>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Status</Text>
              <View style={styles.choices}>
                <Pressable onPress={() => setActive(true)} style={[styles.choice, active && styles.choiceOn]}>
                  <Text style={[styles.choiceText, active && styles.choiceTextOn]}>Active</Text>
                </Pressable>
                <Pressable onPress={() => setActive(false)} style={[styles.choice, !active && styles.choiceOn]}>
                  <Text style={[styles.choiceText, !active && styles.choiceTextOn]}>Closed</Text>
                </Pressable>
              </View>
            </View>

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

            {card && onDelete ? (
              <Pressable
                disabled={saving}
                onPress={() => {
                  if (saving) return;
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  const id = card.id;
                  setNotice("");
                  setSaving(true);
                  void onDelete(id)
                    .then(onClose)
                    .catch((cause: unknown) => {
                      setSaving(false);
                      setNotice(cause instanceof Error ? cause.message : "Could not remove this card.");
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
  presetBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
  },
  presetText: { color: colors.emeraldDeep, fontSize: 13, fontFamily: fonts.uiSemi },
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
  autoPayBoxOn: { backgroundColor: colors.sage, borderColor: colors.borderGood },
  autoPayLabel: { color: colors.muted, fontSize: 15, fontFamily: fonts.uiMedium },
  autoPayLabelOn: { color: colors.emeraldDeep, fontFamily: fonts.uiSemi },
  autoPayHint: { color: colors.emeraldDeep, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium, marginTop: -4 },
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
  disabled: { opacity: 0.45 },
});
