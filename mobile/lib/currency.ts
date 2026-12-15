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

function emailKey(email: string) {
  return `${DEVICE_KEY}:${email.trim().toLowerCase()}`;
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
  const raw = (email ? readWeb(emailKey(email)) : null) ?? readWeb(DEVICE_KEY) ?? "";
  return isCurrencyCode(raw) ? raw : "INR";
}

/** Currency this user last chose, or null if they have not chosen one yet. */
export async function readUserCurrency(email: string): Promise<CurrencyCode | null> {
  const key = email.trim();
  if (!key) return null;
  if (Platform.OS === "web") {
    const raw = readWeb(emailKey(key)) ?? "";
    return isCurrencyCode(raw) ? raw : null;
  }
  try {
    const raw = (await SecureStore.getItemAsync(emailKey(key))) ?? "";
    return isCurrencyCode(raw) ? raw : null;
  } catch {
    return null;
  }
}

export async function readCurrency(email = ""): Promise<CurrencyCode> {
  if (Platform.OS === "web") return readCurrencySync(email);
  try {
    const raw =
      (email ? await SecureStore.getItemAsync(emailKey(email)) : null) ??
      (await SecureStore.getItemAsync(DEVICE_KEY)) ??
      "";
    return isCurrencyCode(raw) ? raw : "INR";
  } catch {
    return "INR";
  }
}

export async function saveCurrency(code: CurrencyCode, email = "") {
  setActiveCurrency(code);
  if (Platform.OS === "web") {
    writeWeb(DEVICE_KEY, code);
    if (email.trim()) writeWeb(emailKey(email), code);
    return;
  }
  await SecureStore.setItemAsync(DEVICE_KEY, code).catch(() => undefined);
  if (email.trim()) await SecureStore.setItemAsync(emailKey(email), code).catch(() => undefined);
}
