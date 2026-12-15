import {
  CormorantGaramond_600SemiBold,
  CormorantGaramond_600SemiBold_Italic,
  CormorantGaramond_700Bold,
} from "@expo-google-fonts/cormorant-garamond";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import { FontDisplay } from "expo-font";
import { Ionicons } from "@expo/vector-icons";
import { PlayfairDisplay_600SemiBold_Italic } from "@expo-google-fonts/playfair-display";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { CurrencyProvider } from "../components/CurrencyProvider";
import { SignInScreen } from "../components/SignInScreen";
import { colors, fonts } from "../components/theme";
import { logout, setApiToken, setUnauthorizedHandler } from "../lib/api";
import { clearCachedBooksForEmail } from "../lib/cache";
import {
  loadSavedSession,
  loadSavedSessionSync,
  saveSession,
  SessionProvider,
  useSession,
  type LoadedSession,
  type StoredSession,
} from "../lib/session";
import { StoreProvider, useStore } from "../lib/store";
import type { BookAccess } from "../lib/types";

function Gate() {
  const store = useStore();
  const session = useSession();
  if (store.error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{store.error}</Text>
        <View style={styles.gateActions}>
          <Pressable onPress={() => void store.reload()} style={styles.retry}>
            <Ionicons name="refresh-outline" size={16} color={colors.ivory} />
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
          <Pressable onPress={() => void session.signOut()} style={styles.signOutFallback}>
            <Ionicons name="log-out-outline" size={16} color={colors.emeraldDeep} />
            <Text style={styles.signOutFallbackText}>Sign out</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  if (!store.ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.teal} />
        <Text style={styles.waiting}>Opening your books…</Text>
      </View>
    );
  }
  return <Stack screenOptions={{ headerShown: false }} />;
}

function AppTree() {
  return (
    <StoreProvider>
      <StatusBar style="dark" />
      <Gate />
    </StoreProvider>
  );
}

const fontMap = {
  PlayfairDisplay_600SemiBold_Italic: { uri: PlayfairDisplay_600SemiBold_Italic, display: FontDisplay.SWAP },
  CormorantGaramond_600SemiBold: { uri: CormorantGaramond_600SemiBold, display: FontDisplay.SWAP },
  CormorantGaramond_600SemiBold_Italic: { uri: CormorantGaramond_600SemiBold_Italic, display: FontDisplay.SWAP },
  CormorantGaramond_700Bold: { uri: CormorantGaramond_700Bold, display: FontDisplay.SWAP },
  PlusJakartaSans_400Regular: { uri: PlusJakartaSans_400Regular, display: FontDisplay.SWAP },
  PlusJakartaSans_500Medium: { uri: PlusJakartaSans_500Medium, display: FontDisplay.SWAP },
  PlusJakartaSans_600SemiBold: { uri: PlusJakartaSans_600SemiBold, display: FontDisplay.SWAP },
  PlusJakartaSans_700Bold: { uri: PlusJakartaSans_700Bold, display: FontDisplay.SWAP },
};

const LEGACY_NOTICE = "Quack now protects your books with a password. Sign in or set a password under Create account.";

function sameBook(a: BookAccess | null | undefined, b: BookAccess | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.ownerId === b.ownerId && a.ownerEmail === b.ownerEmail && a.role === b.role;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontMap);
  const initialLoadRef = useRef<LoadedSession | null>(null);
  if (initialLoadRef.current === null) {
    initialLoadRef.current = loadSavedSessionSync();
  }
  const [session, setSession] = useState<StoredSession | null>(initialLoadRef.current.session);
  const [prefillEmail, setPrefillEmail] = useState<string>(initialLoadRef.current.legacyEmail ?? "");
  const [authNotice, setAuthNotice] = useState<string>(initialLoadRef.current.legacyEmail ? LEGACY_NOTICE : "");
  const [ready, setReady] = useState(Platform.OS === "web" || initialLoadRef.current.session !== null);
  const sessionRef = useRef<StoredSession | null>(session);
  sessionRef.current = session;

  const clearLocalSession = useCallback(async (options?: { notice?: string; keepEmail?: boolean }) => {
    const current = sessionRef.current;
    sessionRef.current = null;
    setApiToken(null);
    if (current?.email) {
      clearCachedBooksForEmail(current.email);
    }
    setPrefillEmail(options?.keepEmail && current?.email ? current.email : "");
    setAuthNotice(options?.notice ?? "");
    setSession(null);
    await saveSession(null);
  }, []);

  const updateBook = useCallback((nextBook: BookAccess | null) => {
    const current = sessionRef.current;
    if (!current) return;
    const normalized = nextBook && nextBook.ownerId ? nextBook : undefined;
    if (sameBook(current.book, normalized)) return;
    const updated: StoredSession = normalized
      ? { email: current.email, token: current.token, book: normalized }
      : { email: current.email, token: current.token };
    sessionRef.current = updated;
    setSession(updated);
    void saveSession(updated);
  }, []);

  useEffect(() => {
    if (ready) return;
    void loadSavedSession().then((loaded) => {
      if (loaded.session) {
        sessionRef.current = loaded.session;
        setApiToken(loaded.session.token);
        setSession(loaded.session);
      } else if (loaded.legacyEmail) {
        setPrefillEmail(loaded.legacyEmail);
        setAuthNotice(LEGACY_NOTICE);
      }
      setReady(true);
    });
  }, [ready]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clearLocalSession({
        notice: "Your session expired. Sign in again to open your books.",
        keepEmail: true,
      });
    });
    return () => setUnauthorizedHandler(null);
  }, [clearLocalSession]);

  const signOut = useCallback(
    async (options?: { skipServerLogout?: boolean }) => {
      const current = sessionRef.current;
      if (current?.token && !options?.skipServerLogout) {
        await logout(current.token);
      }
      await clearLocalSession({ keepEmail: false, notice: "" });
    },
    [clearLocalSession],
  );

  // On web, never hold back cached data or the /v1/books request behind ~2.3 MB of TTF fonts;
  // FontDisplay.SWAP renders immediately with fallback typography and swaps cleanly once loaded.
  const fontsReady = Platform.OS === "web" || fontsLoaded || Boolean(fontError);
  if (!fontsReady || !ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.teal} />
      </View>
    );
  }

  setApiToken(session?.token ?? null);
  const shell = !session ? (
    <>
      <StatusBar style="dark" />
      <SignInScreen
        initialEmail={prefillEmail}
        initialNotice={authNotice}
        onAuthenticated={(next) => {
          const nextSession: StoredSession = next.book
            ? { email: next.email, token: next.token, book: next.book }
            : { email: next.email, token: next.token };
          sessionRef.current = nextSession;
          setApiToken(nextSession.token);
          setAuthNotice("");
          setPrefillEmail("");
          void saveSession(nextSession).finally(() => setSession(nextSession));
        }}
      />
    </>
  ) : (
    <SessionProvider
      value={{
        email: session.email,
        token: session.token,
        book: session.book ?? null,
        updateBook,
        signOut,
      }}
    >
      <AppTree key={`${session.email}:${session.token}`} />
    </SessionProvider>
  );

  return <CurrencyProvider email={session?.email ?? ""}>{shell}</CurrencyProvider>;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
    gap: 12,
    padding: 24,
  },
  waiting: { color: colors.muted, fontSize: 16, fontFamily: fonts.ui },
  error: { color: colors.coral, fontSize: 16, textAlign: "center", fontFamily: fonts.ui },
  gateActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  retry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  retryText: { color: colors.ivory, fontFamily: fonts.uiBold, fontSize: 14 },
  signOutFallback: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  signOutFallbackText: { color: colors.emeraldDeep, fontFamily: fonts.uiSemi, fontSize: 14 },
});
