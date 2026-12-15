import { Ionicons } from "@expo/vector-icons";
import { createElement, useMemo, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { currentMonth, formatMonth, isMonth, toMonth } from "../lib/months";
import { colors, fonts } from "./theme";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parseMonthValue(value: string): { year: number; month: number } | null {
  if (!isMonth(value)) return null;
  const [year, month] = value.split("-").map(Number);
  return { year, month };
}

function WheelColumn({
  labels,
  values,
  selected,
  onSelect,
  width = 120,
}: {
  labels: string[];
  values: number[];
  selected: number;
  onSelect: (value: number) => void;
  width?: number;
}) {
  return (
    <ScrollView style={[styles.wheel, { width }]} showsVerticalScrollIndicator={false}>
      {values.map((value, index) => {
        const on = value === selected;
        return (
          <Pressable key={value} onPress={() => onSelect(value)} style={[styles.wheelItem, on && styles.wheelItemOn]}>
            <Text style={[styles.wheelText, on && styles.wheelTextOn]}>{labels[index]}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function MonthField({
  value,
  onChange,
  editable = true,
  allowEmpty = false,
  placeholder = "Pick a month",
}: {
  value: string;
  onChange: (value: string) => void;
  editable?: boolean;
  /** When true, empty value is allowed (e.g. optional next due). */
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const fallback = parseMonthValue(currentMonth()) ?? { year: new Date().getFullYear(), month: 1 };
  const initial = parseMonthValue(value) ?? fallback;
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);

  const years = useMemo(() => {
    const now = new Date().getFullYear();
    return Array.from({ length: 31 }, (_, i) => now - 10 + i);
  }, []);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => i + 1), []);

  function openPicker() {
    if (!editable) return;
    const parsed = parseMonthValue(value) ?? fallback;
    setYear(parsed.year);
    setMonth(parsed.month);
    setOpen(true);
  }

  function confirm() {
    onChange(toMonth(year, month));
    setOpen(false);
  }

  if (Platform.OS === "web") {
    return createElement("input", {
      type: "month",
      value: isMonth(value) ? value : "",
      disabled: !editable,
      onChange: (event: { target: { value: string } }) => {
        const next = event.target.value;
        if (next) onChange(next);
        else if (allowEmpty) onChange("");
      },
      style: webInputStyle,
    });
  }

  return (
    <>
      <Pressable disabled={!editable} onPress={openPicker} style={[styles.trigger, !editable && styles.disabled]}>
        <Text style={[styles.triggerText, !value && styles.placeholder]}>
          {isMonth(value) ? formatMonth(value) : placeholder}
        </Text>
        <Ionicons name="calendar-outline" size={16} color={colors.emerald} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Pick a month</Text>
            <View style={styles.wheels}>
              <WheelColumn values={years} labels={years.map(String)} selected={year} onSelect={setYear} width={88} />
              <WheelColumn values={months} labels={MONTH_NAMES} selected={month} onSelect={setMonth} width={140} />
            </View>
            <View style={styles.actions}>
              {allowEmpty ? (
                <Pressable
                  onPress={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  style={styles.secondary}
                >
                  <Text style={styles.secondaryText}>Clear</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setOpen(false)} style={styles.secondary}>
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirm} style={styles.primary}>
                <Text style={styles.primaryText}>Use month</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const webInputStyle: Record<string, string | number> = {
  width: "100%",
  border: `1px solid ${colors.fieldBorder}`,
  borderRadius: 14,
  padding: "11px 12px",
  fontSize: 16,
  color: colors.ink,
  backgroundColor: colors.field,
  fontFamily: fonts.ui,
  boxSizing: "border-box",
};

const styles = StyleSheet.create({
  trigger: {
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: colors.field,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  triggerText: { color: colors.ink, fontSize: 16, fontFamily: fonts.ui, flex: 1 },
  placeholder: { color: colors.muted },
  disabled: { opacity: 0.55 },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(11,18,32,0.45)" },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 14,
    paddingBottom: 28,
  },
  title: { fontSize: 18, lineHeight: 24, color: colors.ink, fontFamily: fonts.uiSemi },
  wheels: { flexDirection: "row", justifyContent: "center", gap: 10, height: 220 },
  wheel: { maxHeight: 220 },
  wheelItem: {
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
    marginVertical: 2,
  },
  wheelItemOn: { backgroundColor: colors.emeraldDeep },
  wheelText: { color: colors.ink, fontSize: 16, fontFamily: fonts.ui },
  wheelTextOn: { color: colors.ivory },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" },
  secondary: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.mist,
  },
  secondaryText: { color: colors.muted, fontSize: 15, fontFamily: fonts.uiMedium },
  primary: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: colors.emeraldDeep,
  },
  primaryText: { color: colors.ivory, fontSize: 15, fontFamily: fonts.uiSemi },
});
