import { Ionicons } from "@expo/vector-icons";
import { forwardRef, useImperativeHandle, useRef, type ComponentProps, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SharedBookBanner } from "./SharedBookBanner";
import { colors, fonts } from "./theme";

export type IoniconName = ComponentProps<typeof Ionicons>["name"];

export type ScreenHandle = {
  scrollToTop: () => void;
};

export const Screen = forwardRef<ScreenHandle, { children: ReactNode }>(function Screen({ children }, ref) {
  const scrollRef = useRef<ScrollView>(null);

  useImperativeHandle(ref, () => ({
    scrollToTop: () => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    },
  }));

  return (
    <LinearGradient colors={[colors.bg, colors.bgEnd]} style={styles.gradient}>
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>
          <SharedBookBanner />
          {children}
        </View>
      </ScrollView>
    </LinearGradient>
  );
});

export function Section({
  title,
  children,
  icon,
  onPress,
  expanded,
  trailing,
}: {
  title: string;
  children: ReactNode;
  /** Only provide icon when the section header is interactive (onPress is set). */
  icon?: IoniconName;
  onPress?: () => void;
  expanded?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <View style={styles.sectionBlock}>
      <SectionTitle icon={icon} onPress={onPress} expanded={expanded} trailing={trailing}>
        {title}
      </SectionTitle>
      {children}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({
  children,
  icon,
  onPress,
  expanded,
  trailing,
}: {
  children: string;
  /** Subtle icon shown only on interactive section headers. */
  icon?: IoniconName;
  onPress?: () => void;
  expanded?: boolean;
  trailing?: ReactNode;
}) {
  if (onPress) {
    const chevron: IoniconName =
      expanded === undefined ? "chevron-forward" : expanded ? "chevron-up" : "chevron-down";
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.sectionHeaderInteractive, pressed && styles.sectionPressed]}
      >
        <View style={styles.sectionTitleLeft}>
          {icon ? <Ionicons name={icon} size={14} color={colors.emerald} /> : null}
          <Text style={styles.sectionText}>{children}</Text>
        </View>
        <View style={styles.sectionTitleRight}>
          {trailing}
          <Ionicons name={chevron} size={15} color={colors.emerald} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionText}>{children}</Text>
      {trailing ? <View style={styles.sectionTitleRight}>{trailing}</View> : null}
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function HeroMoney({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad" | "neutral";
}) {
  const { width } = useWindowDimensions();
  const compact = width < 420;
  return (
    <View style={styles.hero}>
      <Text style={styles.heroLabel}>{label}</Text>
      <View style={styles.heroRule} />
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.heroValue,
          compact && styles.heroValueCompact,
          tone === "bad" && styles.heroValueBad,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function PulseStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
}) {
  const { width } = useWindowDimensions();
  const compact = width < 420;
  return (
    <View style={[styles.pulse, tone === "good" && styles.pulseGood, tone === "bad" && styles.pulseBad]}>
      <Text style={styles.pulseLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.pulseValue,
          compact && styles.pulseValueCompact,
          tone === "bad" && styles.bad,
          tone === "good" && styles.good,
        ]}
      >
        {value}
      </Text>
      {hint ? (
        <Text style={styles.pulseHint} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function SegmentedControl({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: string; icon?: IoniconName }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.segment}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segmentItem, on && styles.segmentOn]}
          >
            {option.icon ? (
              <Ionicons name={option.icon} size={14} color={on ? colors.emeraldDeep : colors.muted} />
            ) : null}
            <Text style={[styles.segmentText, on && styles.segmentTextOn]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function UtilizationBar({ used, limit }: { used: number; limit: number }) {
  if (limit <= 0) return null;
  const ratio = Math.min(1, Math.max(0, used / limit));
  const hot = ratio >= 0.7;
  return (
    <View style={styles.utilTrack}>
      <View style={[styles.utilFill, { flex: ratio }, hot && styles.utilHot]} />
      <View style={{ flex: Math.max(0.0001, 1 - ratio) }} />
    </View>
  );
}

export function ScenarioChip({
  label,
  sub,
  on,
  locked,
  onPress,
}: {
  label: string;
  sub?: string;
  on?: boolean;
  locked?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={locked ? undefined : onPress}
      style={({ pressed }) => [
        styles.chip,
        on && styles.chipOn,
        locked && styles.chipLocked,
        pressed && !locked && styles.chipPressed,
      ]}
    >
      <Text style={[styles.chipLabel, on && styles.chipTextOn]} numberOfLines={1}>
        {label}
      </Text>
      {sub ? (
        <Text style={[styles.chipSub, on && styles.chipTextOn]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function CommitRow({
  title,
  detail,
  meta,
  tone,
  divider = false,
}: {
  title: string;
  detail: string;
  meta: string;
  tone?: "good" | "bad" | "warn";
  divider?: boolean;
}) {
  const statusIcon: IoniconName =
    tone === "good"
      ? "checkmark-circle"
      : tone === "warn"
        ? "alert-circle"
        : tone === "bad"
          ? "close-circle"
          : "calendar-outline";
  const statusColor =
    tone === "good"
      ? colors.green
      : tone === "warn"
        ? colors.warning
        : tone === "bad"
          ? colors.coral
          : colors.muted;

  return (
    <View
      style={[
        styles.commitRow,
        divider && styles.commitGap,
        tone === "warn" && styles.commitWarn,
        tone === "good" && styles.commitGood,
        tone === "bad" && styles.commitBad,
      ]}
    >
      <View style={styles.commitCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.commitDetail}>{detail}</Text>
      </View>
      <View
        style={[
          styles.commitBadge,
          tone === "good" && styles.commitBadgeGood,
          tone === "warn" && styles.commitBadgeWarn,
          tone === "bad" && styles.commitBadgeBad,
        ]}
      >
        <Ionicons name={statusIcon} size={13} color={statusColor} />
        <Text
          style={[
            styles.commitBadgeText,
            tone === "bad" && styles.bad,
            tone === "good" && styles.good,
            tone === "warn" && styles.warn,
          ]}
          numberOfLines={1}
        >
          {meta}
        </Text>
      </View>
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

export function AddButton({
  label,
  onPress,
  icon = "add-circle-outline",
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  icon?: IoniconName;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.add, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={16} color={colors.ivory} />
      <Text style={styles.addText}>{label}</Text>
    </Pressable>
  );
}

export function ActionButton({
  label,
  icon,
  onPress,
  variant = "secondary",
  disabled = false,
}: {
  label: string;
  icon?: IoniconName;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
}) {
  const tint =
    variant === "primary"
      ? colors.ivory
      : variant === "danger"
        ? colors.coral
        : variant === "ghost"
          ? colors.teal
          : colors.emeraldDeep;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionBtn,
        variant === "primary" && styles.actionPrimary,
        variant === "secondary" && styles.actionSecondary,
        variant === "ghost" && styles.actionGhost,
        variant === "danger" && styles.actionDanger,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={tint} /> : null}
      <Text
        style={[
          styles.actionBtnText,
          variant === "primary" && styles.actionPrimaryText,
          variant === "secondary" && styles.actionSecondaryText,
          variant === "ghost" && styles.actionGhostText,
          variant === "danger" && styles.actionDangerText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function RowButton({
  title,
  detail,
  meta,
  tone,
  onPress,
  divider = false,
  interactive = true,
}: {
  title: string;
  detail?: string;
  meta?: string;
  tone?: "good" | "bad";
  onPress?: () => void;
  /** Only set true for rows after the first in a list. */
  divider?: boolean;
  /** Set false for display-only rows to hide interactive chevron. */
  interactive?: boolean;
}) {
  const clickable = interactive && typeof onPress === "function";
  const content = (
    <>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      <View style={styles.rowRight}>
        {meta ? (
          <Text style={[styles.meta, tone === "bad" && styles.bad, tone === "good" && styles.good]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        {clickable ? <Ionicons name="chevron-forward" size={14} color={colors.muted} /> : null}
      </View>
    </>
  );

  if (!clickable) {
    return <View style={[styles.row, divider ? styles.rowDivider : null]}>{content}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider ? styles.rowDivider : null, pressed && styles.rowPressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  screen: { flex: 1, backgroundColor: "transparent" },
  content: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 48, alignItems: "center" },
  column: { width: "100%", maxWidth: 640, minWidth: 0, gap: 16, alignSelf: "center" },
  sectionBlock: { width: "100%", minWidth: 0, gap: 8 },
  card: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    alignSelf: "stretch",
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 8,
    overflow: "hidden",
    shadowColor: colors.ink,
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  sectionHeader: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    gap: 8,
  },
  sectionHeaderInteractive: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 8,
  },
  sectionPressed: { opacity: 0.72 },
  sectionTitleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  sectionTitleRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  sectionText: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 2.2,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
    flexShrink: 1,
  },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.ui, flexShrink: 1 },
  empty: { gap: 6, paddingVertical: 4, width: "100%", minWidth: 0 },
  emptyTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontFamily: fonts.uiBold },
  emptyBody: { color: colors.muted, fontSize: 14, lineHeight: 21, fontFamily: fonts.ui },
  hero: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    overflow: "hidden",
    gap: 8,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.gold,
    paddingVertical: 22,
    paddingHorizontal: 20,
    shadowColor: colors.ink,
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  heroLabel: {
    color: colors.gold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  heroRule: { width: 42, height: 2, borderRadius: 2, backgroundColor: colors.gold },
  heroValue: {
    fontSize: 44,
    lineHeight: 50,
    fontFamily: fonts.display,
    letterSpacing: -0.8,
    color: colors.ivory,
    flexShrink: 1,
  },
  heroValueCompact: {
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -0.5,
  },
  heroValueBad: { color: colors.onDeepBad },
  pulse: {
    flex: 1,
    minWidth: 136,
    maxWidth: "100%",
    overflow: "hidden",
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 4,
  },
  pulseGood: { backgroundColor: colors.amberSoft, borderColor: colors.borderGood },
  pulseBad: { backgroundColor: colors.coralSoft, borderColor: colors.borderBad },
  pulseLabel: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  pulseValue: {
    color: colors.ink,
    fontSize: 26,
    lineHeight: 32,
    fontFamily: fonts.display,
    letterSpacing: -0.4,
    flexShrink: 1,
  },
  pulseValueCompact: {
    fontSize: 22,
    lineHeight: 28,
  },
  pulseHint: { color: colors.muted, fontSize: 11, lineHeight: 15, fontFamily: fonts.ui },
  segment: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    backgroundColor: colors.chip,
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  segmentItem: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  segmentOn: { backgroundColor: colors.card, shadowColor: colors.ink, shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  segmentText: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium, flexShrink: 1 },
  segmentTextOn: { color: colors.ink, fontFamily: fonts.uiBold },
  utilTrack: {
    width: "100%",
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.chip,
    overflow: "hidden",
    flexDirection: "row",
  },
  utilFill: { height: "100%", borderRadius: 999, backgroundColor: colors.emerald },
  utilHot: { backgroundColor: colors.coral },
  chip: {
    minWidth: 60,
    maxWidth: "100%",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderNeutral,
    backgroundColor: colors.ivory,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  chipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  chipLocked: { opacity: 0.85 },
  chipPressed: { transform: [{ scale: 0.96 }] },
  chipLabel: { color: colors.ink, fontSize: 12, lineHeight: 16, letterSpacing: 0.2, fontFamily: fonts.uiSemi },
  chipSub: { color: colors.muted, fontSize: 10, lineHeight: 14, fontFamily: fonts.ui },
  chipTextOn: { color: colors.ivory },
  commitRow: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.mist,
    overflow: "hidden",
  },
  commitGap: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    marginTop: 8,
    paddingTop: 8,
  },
  commitWarn: { backgroundColor: colors.amberSoft, borderColor: colors.borderWarn },
  commitGood: { backgroundColor: colors.amberSoft, borderColor: colors.borderGood },
  commitBad: { backgroundColor: colors.coralSoft, borderColor: colors.borderBad },
  commitCopy: { flex: 1, minWidth: 150, flexShrink: 1, gap: 2 },
  commitDetail: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui, flexShrink: 1 },
  commitBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    maxWidth: "100%",
    flexShrink: 1,
  },
  commitBadgeGood: { borderColor: colors.borderGood },
  commitBadgeWarn: { borderColor: colors.borderWarn },
  commitBadgeBad: { borderColor: colors.borderBad },
  commitBadgeText: {
    color: colors.ink,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiSemi,
    flexShrink: 1,
  },
  add: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 2,
    maxWidth: "100%",
  },
  addText: { color: colors.ivory, fontSize: 13, lineHeight: 17, letterSpacing: 0.2, fontFamily: fonts.uiSemi },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
    maxWidth: "100%",
  },
  actionPrimary: { backgroundColor: colors.emeraldDeep },
  actionSecondary: { backgroundColor: colors.sage, borderWidth: 1, borderColor: colors.borderGood },
  actionGhost: { backgroundColor: "transparent", paddingHorizontal: 4, paddingVertical: 4 },
  actionDanger: { backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: colors.borderBad },
  actionBtnText: { fontSize: 13, lineHeight: 17, fontFamily: fonts.uiSemi },
  actionPrimaryText: { color: colors.ivory },
  actionSecondaryText: { color: colors.emeraldDeep },
  actionGhostText: { color: colors.teal },
  actionDangerText: { color: colors.coral },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  row: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  rowPressed: { opacity: 0.72 },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    marginTop: 4,
    paddingTop: 10,
  },
  rowCopy: { flex: 1, minWidth: 0, flexShrink: 1, gap: 2 },
  rowTitle: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiMedium, flexShrink: 1 },
  rowDetail: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui, flexShrink: 1 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0, maxWidth: "46%" },
  meta: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiSemi,
    flexShrink: 1,
    textAlign: "right",
  },
  good: { color: colors.green },
  bad: { color: colors.coral },
  warn: { color: colors.warning },
});
