import { Platform } from "react-native";
import { normalizeBook } from "./api";
import type { Books } from "./types";

const PREFIX = "quack.books.v2:";
const LEGACY_PREFIX = "quack.books.v1:";

export type BookCacheScope = {
  email: string;
  ownerId: string;
};

function cleanEmail(email: string) {
  return email.trim().toLowerCase();
}

function cacheKey(scope: BookCacheScope) {
  return `${PREFIX}${cleanEmail(scope.email)}:${scope.ownerId.trim()}`;
}

function isValidBooks(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const requiredArrayKeys = [
    "positions",
    "retirement",
    "liabilities",
    "commitments",
    "lines",
    "overrides",
    "creditCards",
    "scenarios",
    "scenarioPlacements",
    "spends",
  ];
  const hasPaid = Array.isArray(obj.paid) || Array.isArray(obj.actuals);
  return hasPaid && requiredArrayKeys.every((key) => Array.isArray(obj[key]));
}

export function readCachedBooks(scope: BookCacheScope | null | undefined): Books | null {
  if (Platform.OS !== "web" || !scope?.email || !scope?.ownerId) return null;
  const email = cleanEmail(scope.email);
  const ownerId = scope.ownerId.trim();
  if (!email || !ownerId) return null;
  try {
    const raw = globalThis.localStorage?.getItem(cacheKey({ email, ownerId }));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidBooks(parsed) ? normalizeBook(parsed) : null;
  } catch {
    return null;
  }
}

export function writeCachedBooks(scope: BookCacheScope | null | undefined, books: Books) {
  if (Platform.OS !== "web" || !scope?.email || !scope?.ownerId) return;
  const email = cleanEmail(scope.email);
  const ownerId = scope.ownerId.trim();
  if (!email || !ownerId) return;
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    storage.removeItem(`${LEGACY_PREFIX}${email}`);
    storage.setItem(cacheKey({ email, ownerId }), JSON.stringify(books));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

export function clearCachedBooks(scope: BookCacheScope | null | undefined) {
  if (Platform.OS !== "web" || !scope?.email || !scope?.ownerId) return;
  const email = cleanEmail(scope.email);
  const ownerId = scope.ownerId.trim();
  if (!email || !ownerId) return;
  try {
    globalThis.localStorage?.removeItem(cacheKey({ email, ownerId }));
  } catch {
    // Ignore storage errors.
  }
}

export function clearCachedBooksForEmail(email: string | null | undefined) {
  if (Platform.OS !== "web" || !email) return;
  const clean = cleanEmail(email);
  if (!clean) return;
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    storage.removeItem(`${LEGACY_PREFIX}${clean}`);
    const scopePrefix = `${PREFIX}${clean}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(scopePrefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
}
