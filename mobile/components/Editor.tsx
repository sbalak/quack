import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { DateField } from "./DateField";
import { MonthField } from "./MonthField";
import { colors, fonts } from "./theme";

export type Field = {
  key: string;
  label: string;
  kind: "text" | "money" | "month" | "day" | "select";
  options?: { label: string; value: string }[];
  hint?: string;
  /** For month/day fields: allow clearing the value. */
  allowEmpty?: boolean;
};

export function Editor({
  visible,
  title,
  fields,
  initial,
  onClose,
  onSubmit,
  onDelete,
  notice,
  busy = false,
  footer,
  deleteHint,
  onValuesChange,
}: {
  visible: boolean;
  title: string;
  fields: Field[];
  initial: Record<string, string>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
  onDelete?: () => void;
  notice?: string;
  /** When true, Save shows in-progress copy and actions are disabled. */
  busy?: boolean;
  footer?: ReactNode;
  deleteHint?: string;
  onValuesChange?: (values: Record<string, string>) => void;
}) {
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const [values, setValues] = useState(initial);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const onValuesChangeRef = useRef(onValuesChange);
  onValuesChangeRef.current = onValuesChange;

  useEffect(() => {
    if (visible) {
      setValues(initialRef.current);
      setConfirmDelete(false);
    }
  }, [visible]);

  useEffect(() => {
    if (visible) onValuesChangeRef.current?.(values);
  }, [values, visible]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <View style={styles.headerRow}>
              <Text style={styles.title}>{title}</Text>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8} disabled={busy}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            {fields.map((field) => (
              <View key={field.key} style={styles.field}>
                <Text style={styles.label}>{field.label}</Text>
                {field.kind === "select" ? (
                  <View style={styles.choices}>
                    {field.options?.map((option) => {
                      const selected = values[field.key] === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          disabled={busy}
                          onPress={() => setValues((current) => ({ ...current, [field.key]: option.value }))}
                          style={[styles.choice, selected && styles.choiceOn, busy && styles.disabled]}
                        >
                          <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{option.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : field.kind === "month" ? (
                  <MonthField
                    value={values[field.key] ?? ""}
                    onChange={(text) => setValues((current) => ({ ...current, [field.key]: text }))}
                    editable={!busy}
                    allowEmpty={field.allowEmpty}
                  />
                ) : field.kind === "day" ? (
                  <DateField
                    value={values[field.key] ?? ""}
                    onChange={(text) => setValues((current) => ({ ...current, [field.key]: text }))}
                    editable={!busy}
                  />
                ) : (
                  <TextInput
                    value={values[field.key] ?? ""}
                    onChangeText={(text) => setValues((current) => ({ ...current, [field.key]: text }))}
                    editable={!busy}
                    keyboardType={field.kind === "text" ? "default" : "decimal-pad"}
                    placeholderTextColor={colors.muted}
                    style={[styles.input, busy && styles.disabled]}
                  />
                )}
                {field.hint ? <Text style={styles.hint}>{field.hint}</Text> : null}
              </View>
            ))}
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            <View style={styles.actions}>
              <Pressable onPress={onClose} style={[styles.secondary, busy && styles.disabled]} disabled={busy}>
                <Ionicons name="close-outline" size={16} color={colors.muted} />
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => onSubmit(values)}
                style={[styles.primary, busy && styles.disabled]}
                disabled={busy}
              >
                <Ionicons name="checkmark-outline" size={16} color={colors.ivory} />
                <Text style={styles.primaryText}>{busy ? "Saving…" : "Save"}</Text>
              </Pressable>
            </View>
            {footer}
            {deleteHint && onDelete ? <Text style={styles.hint}>{deleteHint}</Text> : null}
            {onDelete ? (
              <Pressable
                disabled={busy}
                onPress={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  onDelete();
                }}
                style={[styles.delete, busy && styles.disabled]}
              >
                <Ionicons name="trash-outline" size={15} color={colors.coral} />
                <Text style={styles.deleteText}>
                  {busy ? "Working…" : confirmDelete ? "Tap again to remove" : "Remove"}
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
  sheetContent: { padding: 20, gap: 12, paddingBottom: 32 },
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
  field: { gap: 6 },
  label: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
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
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.mist,
  },
  choiceOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  choiceText: { color: colors.ink, fontSize: 14, fontFamily: fonts.uiMedium },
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
  notice: { color: colors.coral, fontSize: 14, fontFamily: fonts.ui },
  disabled: { opacity: 0.55 },
});
