import { Ionicons } from "@expo/vector-icons";
import { createElement, useMemo, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { currentDay } from "../lib/history";
import { colors, fonts } from "./theme";

function parseDay(value: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { year, month, day };
}

function formatDay(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function displayDay(value: string) {
  const parsed = parseDay(value);
  if (!parsed) return value || "Pick a date";
  const date = new Date(parsed.year, parsed.month - 1, parsed.day);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function WheelColumn({
  values,
  selected,
  onSelect,
  width = 72,
}: {
  values: number[];
  selected: number;
  onSelect: (value: number) => void;
  width?: number;
}) {
  return (
    <ScrollView style={[styles.wheel, { width }]} showsVerticalScrollIndicator={false}>
      {values.map((value) => {
        const on = value === selected;
        return (
          <Pressable key={value} onPress={() => onSelect(value)} style={[styles.wheelItem, on && styles.wheelItemOn]}>
            <Text style={[styles.wheelText, on && styles.wheelTextOn]}>{String(value).padStart(2, "0")}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function DateField({
  value,
  onChange,
  editable = true,
  placeholder = "Pick a date",
}: {
  value: string;
  onChange: (value: string) => void;
  editable?: boolean;
  placeholder?: string;
}) {
  const initial = parseDay(value) ?? parseDay(currentDay()) ?? { year: new Date().getFullYear(), month: 1, day: 1 };
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [day, setDay] = useState(initial.day);

  const years = useMemo(() => {
    const now = new Date().getFullYear();
    return Array.from({ length: 31 }, (_, i) => now - 20 + i);
  }, []);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => i + 1), []);
  const days = useMemo(() => Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1), [year, month]);

  function openPicker() {
    if (!editable) return;
    const parsed = parseDay(value) ?? parseDay(currentDay()) ?? initial;
    setYear(parsed.year);
    setMonth(parsed.month);
    setDay(Math.min(parsed.day, daysInMonth(parsed.year, parsed.month)));
    setOpen(true);
  }

  function confirm() {
    const maxDay = daysInMonth(year, month);
    onChange(formatDay(year, month, Math.min(day, maxDay)));
    setOpen(false);
  }

  if (Platform.OS === "web") {
    return createElement("input", {
      type: "date",
      value: parseDay(value) ? value : "",
      disabled: !editable,
      onChange: (event: { target: { value: string } }) => {
        if (event.target.value) onChange(event.target.value);
      },
      style: webInputStyle,
    });
  }

  return (
    <>
      <Pressable disabled={!editable} onPress={openPicker} style={[styles.trigger, !editable && styles.disabled]}>
        <Text style={[styles.triggerText, !value && styles.placeholder]}>{value ? displayDay(value) : placeholder}</Text>
        <Ionicons name="calendar-outline" size={16} color={colors.emerald} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Pick a date</Text>
            <View style={styles.wheels}>
              <WheelColumn values={years} selected={year} onSelect={setYear} width={88} />
              <WheelColumn
                values={months}
                selected={month}
                onSelect={(next) => {
                  setMonth(next);
                  setDay((current) => Math.min(current, daysInMonth(year, next)));
                }}
              />
              <WheelColumn values={days} selected={Math.min(day, daysInMonth(year, month))} onSelect={setDay} />
            </View>
            <View style={styles.actions}>
              <Pressable onPress={() => setOpen(false)} style={styles.secondary}>
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirm} style={styles.primary}>
                <Text style={styles.primaryText}>Use date</Text>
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
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10 },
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
