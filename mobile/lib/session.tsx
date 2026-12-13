import * as SecureStore from "expo-secure-store";
import { createContext, useContext, type ReactNode } from "react";
import { Platform } from "react-native";
import type { BookAccess } from "./types";

const SESSION_KEY = "quack.session";
const LEGACY_EMAIL_KEY = "quack.email";

export type StoredSession = {
  email: string;
  token: string;
  book?: BookAccess;
};

export type LoadedSession = {
  session: StoredSession | null;
  legacyEmail: string | null;
};

export type SessionControls = {
  email: string;
  token: string;
  book: BookAccess | null;
  updateBook: (book: BookAccess | null) => void;
  signOut: (options?: { skipServerLogout?: boolean }) => Promise<void>;
};

const SessionContext = createContext<SessionControls | null>(null);

export function SessionProvider({ value, children }: { value: SessionControls; children: ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}

function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@") || at === email.length - 1 || /\s/.test(email)) {
    return null;
  }
  return email;
}

function parseBookAccess(raw: unknown): BookAccess | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const ownerId = typeof obj.ownerId === "string" ? obj.ownerId.trim() : "";
  const ownerEmail = cleanEmail(obj.ownerEmail);
  const role = obj.role === "owner" || obj.role === "member" ? obj.role : null;
  if (!ownerId || !ownerEmail || !role) return undefined;
  return { ownerId, ownerEmail, role };
}

function parseSessionRaw(raw: string | null): {
  session: StoredSession | null;
  legacyEmail: string | null;
  needsCleanup: boolean;
} {
  if (!raw) return { session: null, legacyEmail: null, needsCleanup: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      const email = cleanEmail(obj.email);
      const token = typeof obj.token === "string" ? obj.token.trim() : "";
      if (email && token) {
        const book = parseBookAccess(obj.book);
        return {
          session: book ? { email, token, book } : { email, token },
          legacyEmail: null,
          needsCleanup: false,
        };
      }
      if (email) {
        return { session: null, legacyEmail: email, needsCleanup: true };
      }
    }
    return { session: null, legacyEmail: null, needsCleanup: true };
  } catch {
    return { session: null, legacyEmail: cleanEmail(raw), needsCleanup: true };
  }
}

export function loadSavedSessionSync(): LoadedSession {
  if (Platform.OS !== "web") return { session: null, legacyEmail: null };
  const rawSession = readWeb(SESSION_KEY);
  const rawLegacy = readWeb(LEGACY_EMAIL_KEY);
  const parsed = parseSessionRaw(rawSession);

  if (parsed.session) {
    if (rawLegacy !== null) removeWeb(LEGACY_EMAIL_KEY);
    return { session: parsed.session, legacyEmail: null };
  }

  if (parsed.needsCleanup) {
    removeWeb(SESSION_KEY);
  }

  let legacyEmail = parsed.legacyEmail;
  if (rawLegacy !== null) {
    removeWeb(LEGACY_EMAIL_KEY);
    legacyEmail = legacyEmail ?? cleanEmail(rawLegacy);
  }

  return { session: null, legacyEmail };
}

export async function loadSavedSession(): Promise<LoadedSession> {
  if (Platform.OS === "web") {
    return loadSavedSessionSync();
  }
  try {
    const [rawSession, rawLegacy] = await Promise.all([
      SecureStore.getItemAsync(SESSION_KEY),
      SecureStore.getItemAsync(LEGACY_EMAIL_KEY),
    ]);
    const parsed = parseSessionRaw(rawSession);

    if (parsed.session) {
      if (rawLegacy !== null) {
        await SecureStore.deleteItemAsync(LEGACY_EMAIL_KEY).catch(() => undefined);
      }
      return { session: parsed.session, legacyEmail: null };
    }

    if (parsed.needsCleanup) {
      await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
    }

    let legacyEmail = parsed.legacyEmail;
    if (rawLegacy !== null) {
      await SecureStore.deleteItemAsync(LEGACY_EMAIL_KEY).catch(() => undefined);
      legacyEmail = legacyEmail ?? cleanEmail(rawLegacy);
    }

    return { session: null, legacyEmail };
  } catch {
    return { session: null, legacyEmail: null };
  }
}

export async function saveSession(session: StoredSession | null) {
  if (Platform.OS === "web") {
    removeWeb(LEGACY_EMAIL_KEY);
    if (session) writeWeb(SESSION_KEY, JSON.stringify(session));
    else removeWeb(SESSION_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(LEGACY_EMAIL_KEY).catch(() => undefined);
  if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  else await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
}

function readWeb(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeWeb(key: string, value: string) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

function removeWeb(key: string) {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}
