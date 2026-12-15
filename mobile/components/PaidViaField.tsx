import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { paidViaLabel, STANDARD_PAID_VIA, suggestedPaidVia, userPaidViaModes } from "../lib/paidVia";
import { colors, fonts } from "./theme";

export function PaidViaField({
  value,
  onChange,
  used,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Modes this user has already saved. Suggestions they have not used stay suggestions. */
  used: Iterable<string>;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const current = paidViaLabel(value);
  const yours = userPaidViaModes(used);
  const suggestions = suggestedPaidVia(used);
  const inputValue = draft ?? (isKnownChip(current, yours) ? "" : current);

  function select(next: string) {
    setDraft(null);
    onChange(next && paidViaLabel(next).toLowerCase() === current.toLowerCase() ? "" : next);
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.hint}>
        Cash, Credit Card, and Debit Card are the usual ways to pay. Suggestions are optional. A mode you add is only
        on your book.
      </Text>
      <View style={styles.chips}>
        <Chip label="None" on={!current} disabled={disabled} onPress={() => select("")} />
        {STANDARD_PAID_VIA.map((mode) => (
          <Chip key={mode} label={mode} on={current.toLowerCase() === mode.toLowerCase()} disabled={disabled} onPress={() => select(mode)} />
        ))}
      </View>
      {suggestions.length > 0 ? (
        <>
          <Text style={styles.group}>Suggestions</Text>
          <View style={styles.chips}>
            {suggestions.map((mode) => (
              <Chip key={mode} label={mode} on={current.toLowerCase() === mode.toLowerCase()} disabled={disabled} onPress={() => select(mode)} />
            ))}
          </View>
        </>
      ) : null}
      {yours.length > 0 ? (
        <>
          <Text style={styles.group}>Your modes</Text>
          <View style={styles.chips}>
            {yours.map((mode) => (
              <Chip key={mode} label={mode} on={current.toLowerCase() === mode.toLowerCase()} disabled={disabled} onPress={() => select(mode)} />
            ))}
          </View>
        </>
      ) : null}
      <TextInput
        value={inputValue}
        onChangeText={(text) => {
          setDraft(text);
          onChange(text);
        }}
        editable={!disabled}
        placeholder="Or your own, like PhonePe"
        placeholderTextColor={colors.muted}
        style={styles.input}
      />
    </View>
  );
}

function isKnownChip(current: string, yours: string[]) {
  const key = current.toLowerCase();
  return (
    STANDARD_PAID_VIA.some((item) => item.toLowerCase() === key) ||
    yours.some((item) => item.toLowerCase() === key) ||
    ["UPI", "Google Pay", "Apple Pay"].some((item) => item.toLowerCase() === key)
  );
}

function Chip({
  label,
  on,
  disabled,
  onPress,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[styles.chip, on && styles.chipOn, disabled && styles.disabled]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", minWidth: 0, gap: 8 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui },
  group: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, width: "100%" },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.field,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  chipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  chipText: { color: colors.ink, fontSize: 13, lineHeight: 17, fontFamily: fonts.uiMedium },
  chipTextOn: { color: colors.ivory },
  disabled: { opacity: 0.55 },
  input: {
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
});
