import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { todayIso } from "../lib/loans";
import { parseMoney } from "../lib/money";
import type { PaidVia, Subscription, SubscriptionCadence, SubscriptionInput } from "../lib/types";
import { PAID_VIA_LABEL, SPEND_APP_OPTIONS, SUBSCRIPTION_CADENCE_LABEL } from "../lib/types";
import { DateField } from "./DateField";
import { colors, fonts } from "./theme";

const CADENCES: SubscriptionCadence[] = ["monthly", "quarterly", "half_yearly", "yearly", "custom"];
const PAID_VIA_OPTIONS = Object.keys(PAID_VIA_LABEL) as Exclude<PaidVia, "">[];

function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function SubscriptionFormModal({
  visible,
  subscription,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  subscription: Subscription | null;
  onClose: () => void;
  onSave: (input: SubscriptionInput, id?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const isNew = subscription === null;
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState<SubscriptionCadence>("monthly");
  const [customDays, setCustomDays] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [active, setActive] = useState(true);
  const [autoPay, setAutoPay] = useState(false);
  const [appTag, setAppTag] = useState("");
  const [paidVia, setPaidVia] = useState<PaidVia>("");
  const [showMore, setShowMore] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setNotice("");
    setSaving(false);
    setConfirmDelete(false);
    setShowMore(false);
    if (subscription) {
      setName(subscription.name);
      setAmount(String(subscription.amount));
      setCadence(subscription.cadence);
      setCustomDays(subscription.customDays !== null ? String(subscription.customDays) : "");
      setNextDue(subscription.nextDue);
      setActive(subscription.active);
      setAutoPay(subscription.autoPay);
      setAppTag(subscription.appTag);
      setPaidVia(subscription.paidVia);
      setShowMore(Boolean(subscription.appTag || subscription.paidVia));
    } else {
      setName("");
      setAmount("");
      setCadence("monthly");
      setCustomDays("");
      setNextDue(todayIso());
      setActive(true);
      setAutoPay(false);
      setAppTag("");
      setPaidVia("");
    }
  }, [visible, subscription]);

  async function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNotice("Name is required.");
      return;
    }
    const value = parseMoney(amount);
    if (value <= 0) {
      setNotice("Amount must be above zero.");
      return;
    }
    const due = nextDue.trim() || todayIso();
    if (!isDay(due)) {
      setNotice("Next due must look like 2026-12-15.");
      return;
    }
    let days: number | null = null;
    if (cadence === "custom") {
      const parsed = Math.round(Number(customDays.replace(/[^\d]/g, "")));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setNotice("Custom cadence needs a day count above zero.");
        return;
      }
      days = parsed;
    }

    const input: SubscriptionInput = {
      name: trimmedName,
      amount: value,
      cadence,
      customDays: days,
      nextDue: due,
      active,
      autoPay,
      appTag: appTag.trim(),
      paidVia,
    };

    setNotice("");
    setSaving(true);
    try {
      await onSave(input, subscription?.id);
      onClose();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save subscription.");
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
              <Text style={styles.title}>{isNew ? "New subscription" : "Edit subscription"}</Text>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            <View style={styles.field}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Netflix"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Amount (₹)</Text>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="649"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Next due</Text>
                <DateField value={nextDue} onChange={setNextDue} />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Cadence</Text>
              <View style={styles.choices}>
                {CADENCES.map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => setCadence(item)}
                    style={[styles.choice, cadence === item && styles.choiceOn]}
                  >
                    <Text style={[styles.choiceText, cadence === item && styles.choiceTextOn]}>
                      {SUBSCRIPTION_CADENCE_LABEL[item]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {cadence === "custom" ? (
              <View style={styles.field}>
                <Text style={styles.label}>Custom days</Text>
                <TextInput
                  value={customDays}
                  onChangeText={setCustomDays}
                  keyboardType="number-pad"
                  placeholder="e.g. 45"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            ) : null}

            <View style={styles.fieldRow}>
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
              <View style={styles.fieldHalf}>
                <Text style={styles.label}>Status</Text>
                <View style={styles.choices}>
                  <Pressable onPress={() => setActive(true)} style={[styles.choice, active && styles.choiceOn]}>
                    <Text style={[styles.choiceText, active && styles.choiceTextOn]}>Active</Text>
                  </Pressable>
                  <Pressable onPress={() => setActive(false)} style={[styles.choice, !active && styles.choiceOn]}>
                    <Text style={[styles.choiceText, !active && styles.choiceTextOn]}>Paused</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            <Pressable
              onPress={() => setShowMore((prev) => !prev)}
              style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
            >
              <Text style={styles.toggleText}>More details</Text>
              <Ionicons name={showMore ? "chevron-up" : "chevron-down"} size={16} color={colors.emerald} />
            </Pressable>

            {showMore ? (
              <View style={styles.moreBox}>
                <View style={styles.field}>
                  <Text style={styles.label}>App</Text>
                  <View style={styles.choices}>
                    <Pressable
                      onPress={() => setAppTag("")}
                      style={[styles.choice, appTag === "" && styles.choiceOn]}
                    >
                      <Text style={[styles.choiceText, appTag === "" && styles.choiceTextOn]}>None</Text>
                    </Pressable>
                    {SPEND_APP_OPTIONS.map((app) => (
                      <Pressable
                        key={app}
                        onPress={() => setAppTag(app)}
                        style={[styles.choice, appTag === app && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, appTag === app && styles.choiceTextOn]}>{app}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    value={appTag}
                    onChangeText={setAppTag}
                    placeholder="Or type a custom app"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>Paid via</Text>
                  <View style={styles.choices}>
                    <Pressable
                      onPress={() => setPaidVia("")}
                      style={[styles.choice, paidVia === "" && styles.choiceOn]}
                    >
                      <Text style={[styles.choiceText, paidVia === "" && styles.choiceTextOn]}>None</Text>
                    </Pressable>
                    {PAID_VIA_OPTIONS.map((rail) => (
                      <Pressable
                        key={rail}
                        onPress={() => setPaidVia(rail)}
                        style={[styles.choice, paidVia === rail && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, paidVia === rail && styles.choiceTextOn]}>
                          {PAID_VIA_LABEL[rail]}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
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

            {subscription && onDelete ? (
              <Pressable
                disabled={saving}
                onPress={() => {
                  if (saving) return;
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  const id = subscription.id;
                  setNotice("");
                  setSaving(true);
                  void onDelete(id)
                    .then(onClose)
                    .catch((cause: unknown) => {
                      setSaving(false);
                      setNotice(cause instanceof Error ? cause.message : "Could not remove this subscription.");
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
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.mist,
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
