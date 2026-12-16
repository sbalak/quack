import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

export type CurrencyCode = "INR" | "USD" | "GBP" | "EUR";

export type CurrencyOption = {
  code: CurrencyCode;
  /** Short name shown on the picker. */
  label: string;
  /** Full name shown beside the label. */
  name: string;
  symbol: string;
};

export const CURRENCIES: CurrencyOption[] = [
  { code: "INR", label: "Rupee", name: "Indian Rupee", symbol: "₹" },
  { code: "USD", label: "Dollar", name: "US Dollar", symbol: "$" },
  { code: "GBP", label: "Pound", name: "British Pound", symbol: "£" },
  { code: "EUR", label: "Euro", name: "Euro", symbol: "€" },
];

const DEVICE_KEY = "quack.currency";

let active: CurrencyCode = "INR";

export function getCurrency(): CurrencyOption {
  return CURRENCIES.find((item) => item.code === active) ?? CURRENCIES[0];
}

export function setActiveCurrency(code: CurrencyCode) {
  active = code;
}

export function isCurrencyCode(value: string): value is CurrencyCode {
  return CURRENCIES.some((item) => item.code === value);
}

/** SecureStore keys allow only letters, numbers, ".", "-", and "_", so an email cannot be the key. */
function storageEmailKey(email: string) {
  const normalized = email.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${DEVICE_KEY}.${(hash >>> 0).toString(16)}`;
}

/** Previous web key. Kept so a choice saved before the key fix still loads. */
function legacyEmailKey(email: string) {
  return `${DEVICE_KEY}:${email.trim().toLowerCase()}`;
}

function asCurrency(raw: string | null | undefined): CurrencyCode | null {
  return raw && isCurrencyCode(raw) ? raw : null;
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

export function readCurrencySync(email = ""): CurrencyCode {
  if (Platform.OS !== "web") return active;
  const raw =
    (email ? readWeb(storageEmailKey(email)) ?? readWeb(legacyEmailKey(email)) : null) ?? readWeb(DEVICE_KEY) ?? "";
  return asCurrency(raw) ?? "INR";
}

/** Currency this user last chose, or null if they have not chosen one yet. */
export async function readUserCurrency(email: string): Promise<CurrencyCode | null> {
  const key = email.trim();
  if (!key) return null;
  if (Platform.OS === "web") {
    return asCurrency(readWeb(storageEmailKey(key)) ?? readWeb(legacyEmailKey(key)));
  }
  try {
    return asCurrency(await SecureStore.getItemAsync(storageEmailKey(key)));
  } catch {
    return null;
  }
}

export async function readCurrency(email = ""): Promise<CurrencyCode> {
  if (Platform.OS === "web") return readCurrencySync(email);
  const trimmed = email.trim();
  if (trimmed) {
    try {
      const userCode = asCurrency(await SecureStore.getItemAsync(storageEmailKey(trimmed)));
      if (userCode) return userCode;
    } catch {
      // An unreadable per-user key must not hide the device-wide choice.
    }
  }
  try {
    return asCurrency(await SecureStore.getItemAsync(DEVICE_KEY)) ?? "INR";
  } catch {
    return active;
  }
}

export async function saveCurrency(code: CurrencyCode, email = "") {
  setActiveCurrency(code);
  const trimmed = email.trim();
  if (Platform.OS === "web") {
    writeWeb(DEVICE_KEY, code);
    if (trimmed) writeWeb(storageEmailKey(trimmed), code);
    return;
  }
  await SecureStore.setItemAsync(DEVICE_KEY, code).catch(() => undefined);
  if (trimmed) await SecureStore.setItemAsync(storageEmailKey(trimmed), code).catch(() => undefined);
}
