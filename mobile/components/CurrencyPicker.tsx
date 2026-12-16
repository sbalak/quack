import { Pressable, StyleSheet, Text, View } from "react-native";
import { CURRENCIES, type CurrencyCode } from "../lib/currency";
import { colors, fonts } from "./theme";

export function CurrencyPicker({
  value,
  onChange,
  disabled = false,
  heading = true,
}: {
  value: CurrencyCode;
  onChange: (code: CurrencyCode) => void;
  disabled?: boolean;
  /** Hide the "Currency" label when a surrounding section already names it. */
  heading?: boolean;
}) {
  return (
    <View style={styles.wrap}>
      {heading ? <Text style={styles.label}>Currency</Text> : null}
      <Text style={styles.hint}>Amounts across Quack use this currency. Rupee is the usual starting point.</Text>
      <View style={styles.list}>
        {CURRENCIES.map((item) => {
          const on = item.code === value;
          return (
            <Pressable
              key={item.code}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled }}
              accessibilityLabel={`${item.name}${on ? ", selected" : ""}`}
              disabled={disabled}
              onPress={() => onChange(item.code)}
              style={[styles.row, on && styles.rowOn, disabled && styles.disabled]}
            >
              <View style={[styles.mark, on && styles.markOn]}>
                <Text style={[styles.symbol, on && styles.symbolOn]}>{item.symbol}</Text>
              </View>
              <View style={styles.copy}>
                <Text style={[styles.name, on && styles.nameOn]}>{item.label}</Text>
                <Text style={[styles.full, on && styles.fullOn]}>{item.name}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", minWidth: 0, gap: 8 },
  label: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui },
  list: { width: "100%", gap: 8 },
  row: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.field,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  disabled: { opacity: 0.6 },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sage,
  },
  markOn: { backgroundColor: "rgba(255,252,248,0.18)" },
  symbol: { color: colors.emeraldDeep, fontSize: 18, lineHeight: 22, fontFamily: fonts.uiBold },
  symbolOn: { color: colors.ivory },
  copy: { flex: 1, minWidth: 0 },
  name: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiSemi },
  nameOn: { color: colors.ivory },
  full: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  fullOn: { color: colors.onDeepMuted },
});
