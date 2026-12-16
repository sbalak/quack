import { Ionicons } from "@expo/vector-icons";
import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { daysUntilCardDue } from "../lib/cards";
import { formatInr } from "../lib/money";
import { useStore } from "../lib/store";
import { colors, fonts } from "./theme";
import { Card, Section } from "./ui";

const WINDOW_DAYS = 14;

function daysUntilIso(iso: string, today = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const due = new Date(y, m - 1, d);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.ceil((due.getTime() - start.getTime()) / 86400000);
}

type ReminderItem = {
  id: string;
  kind: "subscription" | "card";
  title: string;
  detail: string;
  amount: number;
  days: number;
};

export function UpcomingReminders() {
  const store = useStore();

  const items = useMemo(() => {
    const rows: ReminderItem[] = [];

    for (const sub of store.subscriptions ?? []) {
      if (!sub.active || !sub.nextDue) continue;
      const days = daysUntilIso(sub.nextDue);
      if (days === null || days < 0 || days > WINDOW_DAYS) continue;
      rows.push({
        id: `sub-${sub.id}`,
        kind: "subscription",
        title: sub.name,
        detail: days === 0 ? "Due today" : `Due in ${days}d · ${sub.nextDue}`,
        amount: sub.amount,
        days,
      });
    }

    for (const card of store.creditCards ?? []) {
      if (!card.active || card.used <= 0) continue;
      const days = daysUntilCardDue(card);
      if (days < 0 || days > WINDOW_DAYS) continue;
      rows.push({
        id: `card-${card.id}`,
        kind: "card",
        title: card.name,
        detail: days === 0 ? "Card due today" : `Card due in ${days}d`,
        amount: card.used,
        days,
      });
    }

    return rows.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
  }, [store.subscriptions, store.creditCards]);

  if (items.length === 0) return null;

  return (
    <Section title="Coming up" icon="notifications-outline">
      <Card>
        <View style={styles.strip}>
          {items.map((item, index) => (
            <View key={item.id} style={[styles.row, index > 0 && styles.rowDivider]}>
              <View style={styles.iconWrap}>
                <Ionicons
                  name={item.kind === "subscription" ? "repeat-outline" : "card-outline"}
                  size={15}
                  color={colors.emeraldDeep}
                />
              </View>
              <View style={styles.copy}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.detail} numberOfLines={1}>
                  {item.detail}
                </Text>
              </View>
              <Text style={styles.amount}>{formatInr(item.amount)}</Text>
            </View>
          ))}
        </View>
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  strip: { width: "100%", gap: 0 },
  row: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    marginTop: 2,
    paddingTop: 8,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.sage,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: colors.ink, fontSize: 14, lineHeight: 19, fontFamily: fonts.uiSemi },
  detail: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.ui },
  amount: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiBold,
    flexShrink: 0,
  },
});
