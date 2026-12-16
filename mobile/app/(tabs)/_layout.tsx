import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Tabs } from "expo-router";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts } from "../../components/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

const TAB_META: Record<string, { label: string; icon: IconName; activeIcon: IconName }> = {
  index: { label: "Dashboard", icon: "home-outline", activeIcon: "home" },
  month: { label: "Month", icon: "calendar-outline", activeIcon: "calendar" },
  spend: { label: "Spend", icon: "receipt-outline", activeIcon: "receipt" },
  balances: { label: "Bills", icon: "wallet-outline", activeIcon: "wallet" },
  wealth: { label: "Wealth", icon: "trending-up-outline", activeIcon: "trending-up" },
  account: { label: "Account", icon: "person-outline", activeIcon: "person" },
};

type CustomTabBarProps = {
  state: {
    index: number;
    routes: { key: string; name: string; params?: object }[];
  };
  descriptors: Record<string, { options: { title?: string; tabBarAccessibilityLabel?: string } }>;
  navigation: {
    emit: (event: { type: "tabPress" | "tabLongPress"; target: string; canPreventDefault?: boolean }) => {
      defaultPrevented?: boolean;
    };
    navigate: (name: string, params?: object) => void;
  };
};

function QuackTabBar({ state, descriptors, navigation }: CustomTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === "web" ? 12 : 10);

  return (
    <View style={[styles.tabBarWrap, { paddingBottom: bottomPad }]}>
      <View style={styles.tabBarRow} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const meta = TAB_META[route.name] ?? {
            label: descriptors[route.key]?.options?.title ?? route.name,
            icon: "ellipse-outline" as IconName,
            activeIcon: "ellipse" as IconName,
          };
          const color = focused ? colors.emeraldDeep : colors.muted;

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: "tabLongPress",
              target: route.key,
            });
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={descriptors[route.key]?.options?.tabBarAccessibilityLabel ?? meta.label}
              onPress={onPress}
              onLongPress={onLongPress}
              style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
            >
              <View style={[styles.iconPill, focused && styles.iconPillActive]}>
                <Ionicons name={focused ? meta.activeIcon : meta.icon} size={20} color={color} />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[styles.tabLabel, focused && styles.tabLabelActive, { color }]}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <QuackTabBar {...(props as unknown as CustomTabBarProps)} />}
      screenOptions={{
        headerStyle: { backgroundColor: colors.ivory },
        headerBackground: () => <View style={styles.headerBar} />,
        headerShadowVisible: false,
        headerTintColor: colors.ink,
        headerTitleStyle: {
          fontFamily: fonts.display,
          fontSize: 26,
          lineHeight: 34,
          color: colors.ink,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Dashboard" }} />
      <Tabs.Screen name="month" options={{ title: "Month" }} />
      <Tabs.Screen name="spend" options={{ title: "Spend" }} />
      <Tabs.Screen name="balances" options={{ title: "Bills" }} />
      <Tabs.Screen name="wealth" options={{ title: "Wealth" }} />
      <Tabs.Screen name="account" options={{ title: "Account" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  headerBar: {
    flex: 1,
    backgroundColor: colors.ivory,
    borderBottomWidth: 1,
    borderBottomColor: colors.gold,
  },
  tabBarWrap: {
    width: "100%",
    backgroundColor: colors.ivory,
    borderTopWidth: 1,
    borderTopColor: colors.gold,
    paddingTop: 8,
    paddingHorizontal: 6,
    elevation: 8,
  },
  tabBarRow: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tabItem: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
    paddingHorizontal: 2,
    gap: 3,
  },
  tabPressed: { opacity: 0.72 },
  iconPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  iconPillActive: {
    backgroundColor: colors.sage,
  },
  tabLabel: {
    fontFamily: fonts.uiMedium,
    fontSize: 11,
    lineHeight: 17,
    letterSpacing: 0,
    textAlign: "center",
    paddingBottom: 1,
    includeFontPadding: false,
  },
  tabLabelActive: {
    fontFamily: fonts.uiSemi,
  },
});
