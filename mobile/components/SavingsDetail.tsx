import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DateField } from "./DateField";
import { colors, fonts } from "./theme";
import { currentDay } from "../lib/history";
import { formatInr, parseMoney } from "../lib/money";
import type { SavingsAccount, SavingsKind, WealthEvent, WealthEventInput, WealthEventType } from "../lib/types";
import { SAVINGS_LABEL, SAVINGS_STATUS_LABEL, WEALTH_EVENT_LABEL } from "../lib/types";

const ACTIONS: { type: WealthEventType; label: string; kinds: SavingsKind[]; amount: string; hint: string }[] = [
  {
    type: "installment",
    label: "Record installment",
    kinds: ["rd", "recurring"],
    amount: "Leave 0 to use the monthly amount",
    hint: "Adds this month's deposit to the balance that counts as wealth.",
  },
  {
    type: "interest",
    label: "Credit interest",
    kinds: ["fd", "rd", "recurring"],
    amount: "Interest added to this account",
    hint: "Use this when the bank credits interest into the deposit.",
  },
  {
    type: "topup",
    label: "Top up",
    kinds: ["fd", "rd", "recurring"],
    amount: "Extra amount added",
    hint: "A lump sum on top of the original deposit or installment.",
  },
  {
    type: "partial_withdrawal",
    label: "Withdraw part",
    kinds: ["fd", "rd", "recurring"],
    amount: "Amount taken out",
    hint: "The rest stays in this account. Earlier months still show the old balance.",
  },
  {
    type: "premature_withdrawal",
    label: "Close early",
    kinds: ["fd", "rd", "recurring"],
    amount: "Amount you received. Leave 0 if it was the full value",
    hint: "Closes the account. Wealth in this account becomes 0 from this date. Last year keeps the old value.",
  },
  {
    type: "maturity_keep",
    label: "Keep it rolling",
    kinds: ["fd", "rd", "recurring"],
    amount: "Interest to add. Leave 0 to keep the current value",
    hint: "Same account, new maturity date. The money stays in this year's wealth.",
  },
  {
    type: "maturity_withdraw",
    label: "Withdraw at maturity",
    kinds: ["fd", "rd", "recurring"],
    amount: "Amount you received. Leave 0 if it was the full value",
    hint: "The money leaves. This account shows 0 afterwards, and the earlier year still shows what it was worth.",
  },
  {
    type: "renew",
    label: "Open another deposit",
    kinds: ["fd", "rd", "recurring"],
    amount: "Amount to move. Leave 0 to move the full value",
    hint: "Closes this one and opens a new deposit for the amount you carry forward.",
  },
];

function prettyDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function SavingsDetail({
  account,
  events,
  busy,
  notice,
  onClose,
  onEdit,
  onDelete,
  onEvent,
}: {
  account: SavingsAccount | null;
  events: WealthEvent[];
  busy: boolean;
  notice: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEvent: (input: WealthEventInput) => void;
}) {
  const [action, setAction] = useState<WealthEventType | null>(null);
  const [amount, setAmount] = useState("0");
  const [date, setDate] = useState(currentDay());
  const [note, setNote] = useState("");
  const [rate, setRate] = useState("");
  const [tenure, setTenure] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setAction(null);
    setConfirmDelete(false);
  }, [account?.id]);

  const openAction = (type: WealthEventType) => {
    setAction(type);
    setAmount("0");
    setDate(currentDay());
    setNote("");
    setRate(account?.rate != null ? String(account.rate) : "");
    setTenure(account?.tenureMonths != null ? String(account.tenureMonths) : "");
    setConfirmDelete(false);
  };

  const selected = ACTIONS.find((item) => item.type === action);
  const matured = Boolean(account && account.status === "active" && account.maturityDate && account.maturityDate <= currentDay());

  return (
    <Modal visible={account !== null} animationType="slide" transparent onRequestClose={() => !busy && onClose()}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {account ? (
              <>
                <View style={styles.headerRow}>
                  <Text style={styles.title}>{account.name}</Text>
                  <Pressable onPress={onClose} hitSlop={8} disabled={busy}>
                    <Ionicons name="close" size={20} color={colors.muted} />
                  </Pressable>
                </View>
                <Text style={styles.kicker}>
                  {SAVINGS_LABEL[account.kind]}
                  {account.institution ? ` · ${account.institution}` : ""} · {SAVINGS_STATUS_LABEL[account.status]}
                </Text>
                <Text style={styles.value}>{formatInr(account.current)}</Text>
                <Text style={styles.meta}>
                  {account.rate != null ? `${account.rate}% ${account.compounding.replace("_", " ")}` : "No rate entered"}
                  {account.maturityDate ? ` · matures ${prettyDay(account.maturityDate)}` : ""}
                  {account.installment > 0 ? ` · ${formatInr(account.installment)} / month` : ""}
                </Text>
                {matured ? (
                  <Text style={styles.banner}>
                    This deposit has reached its maturity date. Keep it rolling, withdraw it, or open another deposit. The choice is saved so later years can show what happened to this money.
                  </Text>
                ) : null}
                {notice ? <Text style={styles.notice}>{notice}</Text> : null}

                {account.status === "active" && !selected ? (
                  <View style={styles.actions}>
                    {ACTIONS.filter((item) => item.kinds.includes(account.kind)).map((item) => (
                      <Pressable key={item.type} disabled={busy} onPress={() => openAction(item.type)} style={styles.action}>
                        <Text style={styles.actionText}>{item.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {selected ? (
                  <View style={styles.form}>
                    <Text style={styles.formTitle}>{selected.label}</Text>
                    <Text style={styles.hint}>{selected.hint}</Text>
                    <Text style={styles.label}>Amount</Text>
                    <TextInput
                      value={amount}
                      onChangeText={setAmount}
                      keyboardType="decimal-pad"
                      editable={!busy}
                      style={styles.input}
                    />
                    <Text style={styles.hint}>{selected.amount}</Text>
                    <Text style={styles.label}>Date</Text>
                    <DateField value={date} onChange={setDate} editable={!busy} />
                    {selected.type === "maturity_keep" || selected.type === "renew" ? (
                      <>
                        <Text style={styles.label}>New interest rate</Text>
                        <TextInput value={rate} onChangeText={setRate} keyboardType="decimal-pad" editable={!busy} style={styles.input} />
                        <Text style={styles.label}>New tenure in months</Text>
                        <TextInput value={tenure} onChangeText={setTenure} keyboardType="number-pad" editable={!busy} style={styles.input} />
                      </>
                    ) : null}
                    <Text style={styles.label}>Note</Text>
                    <TextInput value={note} onChangeText={setNote} editable={!busy} style={styles.input} />
                    <View style={styles.formActions}>
                      <Pressable disabled={busy} onPress={() => setAction(null)} style={styles.secondary}>
                        <Text style={styles.secondaryText}>Back</Text>
                      </Pressable>
                      <Pressable
                        disabled={busy}
                        style={styles.primary}
                        onPress={() => {
                          const parsedRate = rate.trim() === "" ? null : Number(rate);
                          const parsedTenure = tenure.trim() === "" ? null : Math.round(Number(tenure));
                          onEvent({
                            eventType: selected.type,
                            amount: parseMoney(amount),
                            effectiveDate: date,
                            note: note.trim(),
                            rateAfter: parsedRate != null && Number.isFinite(parsedRate) ? parsedRate : null,
                            tenureMonths: parsedTenure != null && Number.isFinite(parsedTenure) ? parsedTenure : null,
                          });
                        }}
                      >
                        <Text style={styles.primaryText}>{busy ? "Saving…" : "Save"}</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <Text style={styles.section}>Audit trail</Text>
                {events.length === 0 ? <Text style={styles.hint}>No movements yet.</Text> : null}
                {events.map((event) => (
                  <View key={event.id} style={styles.event}>
                    <View style={styles.eventCopy}>
                      <Text style={styles.eventTitle}>{WEALTH_EVENT_LABEL[event.eventType]}</Text>
                      <Text style={styles.hint}>
                        {prettyDay(event.effectiveDate)}
                        {event.note ? ` · ${event.note}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.eventMeta}>{formatInr(event.balanceAfter)}</Text>
                  </View>
                ))}

                {!selected ? (
                  <View style={styles.formActions}>
                    <Pressable disabled={busy} onPress={onEdit} style={styles.secondary}>
                      <Text style={styles.secondaryText}>Edit details</Text>
                    </Pressable>
                    <Pressable
                      disabled={busy}
                      onPress={() => {
                        if (!confirmDelete) {
                          setConfirmDelete(true);
                          return;
                        }
                        onDelete();
                      }}
                    >
                      <Text style={styles.deleteText}>{confirmDelete ? "Tap again to remove history" : "Remove"}</Text>
                    </Pressable>
                  </View>
                ) : null}
                {!selected ? (
                  <Text style={styles.hint}>
                    Remove deletes this account and its history. Withdraw or renew it if you still want last year's balance on record.
                  </Text>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(11,18,32,0.45)" },
  sheet: { maxHeight: "92%", backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { padding: 20, gap: 10, paddingBottom: 32 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  title: { flex: 1, fontSize: 28, lineHeight: 34, color: colors.ink, fontFamily: fonts.display },
  kicker: { color: colors.muted, fontSize: 13, fontFamily: fonts.uiMedium },
  value: { fontSize: 32, color: colors.ink, fontFamily: fonts.display },
  meta: { color: colors.muted, fontSize: 14, fontFamily: fonts.ui },
  banner: { backgroundColor: colors.amberSoft, color: colors.ink, borderRadius: 14, padding: 12, fontSize: 14, lineHeight: 20, fontFamily: fonts.ui },
  notice: { color: colors.coral, fontSize: 14, fontFamily: fonts.ui },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.mist, paddingHorizontal: 12, paddingVertical: 8 },
  actionText: { color: colors.ink, fontSize: 14, fontFamily: fonts.uiMedium },
  form: { gap: 6 },
  formTitle: { fontSize: 20, color: colors.ink, fontFamily: fonts.display },
  label: { color: colors.muted, fontSize: 13, fontFamily: fonts.uiMedium, marginTop: 4 },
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
  },
  formActions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 16, marginTop: 8 },
  secondary: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.mist },
  secondaryText: { color: colors.muted, fontSize: 15, fontFamily: fonts.uiMedium },
  primary: { backgroundColor: colors.emeraldDeep, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 11 },
  primaryText: { color: colors.ivory, fontSize: 15, fontFamily: fonts.uiSemi },
  section: { marginTop: 8, fontSize: 18, color: colors.ink, fontFamily: fonts.display },
  event: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  eventCopy: { flex: 1, gap: 2 },
  eventTitle: { color: colors.ink, fontSize: 15, fontFamily: fonts.uiMedium },
  eventMeta: { color: colors.ink, fontSize: 14, fontFamily: fonts.uiSemi },
  deleteText: { color: colors.coral, fontSize: 14, fontFamily: fonts.uiMedium },
});
