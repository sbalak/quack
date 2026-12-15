import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ApiError, login, register } from "../lib/api";
import { readUserCurrency, saveCurrency } from "../lib/currency";
import type { BookAccess } from "../lib/types";
import { CurrencyPicker } from "./CurrencyPicker";
import { useCurrency } from "./CurrencyProvider";
import { colors, fonts } from "./theme";
import type { IoniconName } from "./ui";

type AuthMode = "login" | "register";

const SOCIAL_PROVIDERS: { id: string; label: string; icon: IoniconName; iconColor: string }[] = [
  { id: "apple", label: "Apple", icon: "logo-apple", iconColor: colors.ink },
  { id: "google", label: "Google", icon: "logo-google", iconColor: "#4285F4" },
  { id: "facebook", label: "Facebook", icon: "logo-facebook", iconColor: "#1877F2" },
];

export function normalizeEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@") || at === email.length - 1 || /\s/.test(email)) return "";
  const domain = email.slice(at + 1);
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return "";
  return email;
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).length;
  }
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function SignInScreen({
  initialEmail = "",
  initialNotice = "",
  onAuthenticated,
}: {
  initialEmail?: string;
  initialNotice?: string;
  onAuthenticated: (session: { id: string; email: string; token: string; book?: BookAccess }) => void;
}) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [passwordSetupMessage, setPasswordSetupMessage] = useState("");
  const [infoNotice, setInfoNotice] = useState(initialNotice);
  const [socialNotice, setSocialNotice] = useState("");
  const { code: currencyCode, setCurrency } = useCurrency();
  const currencyTouched = useRef(false);

  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  useEffect(() => {
    const clean = normalizeEmail(initialEmail);
    if (!clean) return;
    void readUserCurrency(clean).then((saved) => {
      if (saved && !currencyTouched.current) setCurrency(saved);
    });
  }, [initialEmail, setCurrency]);

  const isRegister = mode === "register";

  function switchMode(next: AuthMode, nextNotice = "") {
    setMode(next);
    setError("");
    setPasswordSetupMessage("");
    setSocialNotice("");
    setInfoNotice(nextNotice);
    setConfirmPassword("");
    if (next === "register" && nextNotice) {
      setPassword("");
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    setError("");
    setPasswordSetupMessage("");
    setSocialNotice("");

    const clean = normalizeEmail(email);
    if (!clean) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (utf8ByteLength(password) > 72) {
      setError("Password must be 72 bytes or fewer.");
      return;
    }
    if (isRegister && confirmPassword !== password) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const result = isRegister ? await register(clean, password) : await login(clean, password);
      const accountEmail = result.user.email || clean;
      const saved = currencyTouched.current ? null : await readUserCurrency(accountEmail);
      const chosen = saved ?? currencyCode;
      await saveCurrency(chosen, accountEmail);
      setCurrency(chosen);
      onAuthenticated({
        id: result.user.id,
        email: result.user.email || clean,
        token: result.token,
        book: result.user.book,
      });
    } catch (cause: unknown) {
      if (!isRegister && cause instanceof ApiError && cause.code === "password_setup_required") {
        setPasswordSetupMessage(
          cause.message || "This account needs a password. Switch to Create account to set one.",
        );
      } else {
        setError(cause instanceof Error ? cause.message : "Could not sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LinearGradient colors={[colors.bg, colors.bgEnd]} style={styles.gradient}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.masthead}>
              <Text style={styles.brand}>Quack</Text>
              <View style={styles.rule} />
              <Text style={styles.title}>{isRegister ? "Open your ledger" : "Your books"}</Text>
              <Text style={styles.subtitle}>
                {isRegister
                  ? "Create a private account with your email and password."
                  : "Sign in with your email and password to continue."}
              </Text>
            </View>

            <View style={styles.body}>
              <View style={styles.segment} accessibilityRole="tablist">
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: !isRegister }}
                  disabled={submitting}
                  onPress={() => switchMode("login")}
                  style={({ pressed }) => [
                    styles.segmentItem,
                    !isRegister && styles.segmentOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.segmentText, !isRegister && styles.segmentTextOn]} numberOfLines={1}>
                    Sign in
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isRegister }}
                  disabled={submitting}
                  onPress={() => switchMode("register")}
                  style={({ pressed }) => [
                    styles.segmentItem,
                    isRegister && styles.segmentOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.segmentText, isRegister && styles.segmentTextOn]} numberOfLines={1}>
                    Create account
                  </Text>
                </Pressable>
              </View>

              {infoNotice ? (
                <View style={styles.infoBanner}>
                  <Ionicons name="information-circle-outline" size={16} color={colors.emeraldDeep} />
                  <Text style={styles.infoText}>{infoNotice}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  value={email}
                  onChangeText={(next) => {
                    setEmail(next);
                    if (error) setError("");
                    if (passwordSetupMessage) setPasswordSetupMessage("");
                  }}
                  editable={!submitting}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  returnKeyType="next"
                  onBlur={() => {
                    if (currencyTouched.current) return;
                    const clean = normalizeEmail(email);
                    if (!clean) return;
                    void readUserCurrency(clean).then((saved) => {
                      if (saved && !currencyTouched.current) setCurrency(saved);
                    });
                  }}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    ref={passwordRef}
                    value={password}
                    onChangeText={(next) => {
                      setPassword(next);
                      if (error) setError("");
                      if (passwordSetupMessage) setPasswordSetupMessage("");
                    }}
                    editable={!submitting}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete={isRegister ? "new-password" : "current-password"}
                    textContentType={isRegister ? "newPassword" : "password"}
                    returnKeyType={isRegister ? "next" : "done"}
                    onSubmitEditing={() => {
                      if (isRegister) confirmRef.current?.focus();
                      else void handleSubmit();
                    }}
                    placeholder={isRegister ? "At least 8 characters" : "Enter your password"}
                    placeholderTextColor={colors.muted}
                    style={styles.passwordInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    hitSlop={8}
                    onPress={() => setShowPassword((prev) => !prev)}
                    style={({ pressed }) => [styles.eyeButton, pressed && styles.pressed]}
                  >
                    <Ionicons
                      name={showPassword ? "eye-off-outline" : "eye-outline"}
                      size={18}
                      color={colors.muted}
                    />
                  </Pressable>
                </View>
                {isRegister ? (
                  <Text style={styles.fieldHint}>Use 8 or more characters (up to 72 bytes).</Text>
                ) : null}
              </View>

              {isRegister ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Confirm password</Text>
                  <View style={styles.passwordWrap}>
                    <TextInput
                      ref={confirmRef}
                      value={confirmPassword}
                      onChangeText={(next) => {
                        setConfirmPassword(next);
                        if (error) setError("");
                      }}
                      editable={!submitting}
                      secureTextEntry={!showConfirmPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="done"
                      onSubmitEditing={() => void handleSubmit()}
                      placeholder="Re-enter your password"
                      placeholderTextColor={colors.muted}
                      style={styles.passwordInput}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                      hitSlop={8}
                      onPress={() => setShowConfirmPassword((prev) => !prev)}
                      style={({ pressed }) => [styles.eyeButton, pressed && styles.pressed]}
                    >
                      <Ionicons
                        name={showConfirmPassword ? "eye-off-outline" : "eye-outline"}
                        size={18}
                        color={colors.muted}
                      />
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {passwordSetupMessage ? (
                <View style={styles.setupBanner}>
                  <View style={styles.bannerRow}>
                    <Ionicons name="key-outline" size={16} color={colors.amber} />
                    <Text style={styles.setupText}>{passwordSetupMessage}</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      const preserved = normalizeEmail(email) || email.trim();
                      switchMode(
                        "register",
                        preserved
                          ? `Set a password for ${preserved}. Your existing books stay intact.`
                          : "Set a password to claim your existing books.",
                      );
                    }}
                    style={({ pressed }) => [styles.setupAction, pressed && styles.pressed]}
                  >
                    <Text style={styles.setupActionText}>Set password in Create account</Text>
                    <Ionicons name="arrow-forward" size={14} color={colors.emeraldDeep} />
                  </Pressable>
                </View>
              ) : null}

              {error ? (
                <View style={styles.errorBanner} accessibilityRole="alert">
                  <Ionicons name="alert-circle-outline" size={16} color={colors.coral} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              <CurrencyPicker
                value={currencyCode}
                disabled={submitting}
                onChange={(next) => {
                  currencyTouched.current = true;
                  setCurrency(next);
                }}
              />

              <Pressable
                disabled={submitting}
                onPress={() => void handleSubmit()}
                style={({ pressed }) => [
                  styles.submitButton,
                  submitting && styles.submitDisabled,
                  pressed && !submitting && styles.pressed,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={colors.ivory} />
                ) : null}
                <Text style={styles.submitText}>
                  {submitting
                    ? isRegister
                      ? "Creating account…"
                      : "Signing in…"
                    : isRegister
                      ? "Create account"
                      : "Sign in"}
                </Text>
                {!submitting ? <Ionicons name="arrow-forward" size={16} color={colors.gold} /> : null}
              </Pressable>

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or continue with</Text>
                <View style={styles.dividerLine} />
              </View>

              <View style={styles.socialStack}>
                {SOCIAL_PROVIDERS.map((provider) => (
                  <Pressable
                    key={provider.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Continue with ${provider.label}`}
                    accessibilityHint={`${provider.label} sign-in coming soon`}
                    onPress={() =>
                      setSocialNotice(`${provider.label} sign-in is coming soon. Use email and password for now.`)
                    }
                    style={({ pressed }) => [styles.socialButton, pressed && styles.socialPressed]}
                  >
                    <View style={styles.socialIcon}>
                      <Ionicons name={provider.icon} size={20} color={provider.iconColor} />
                    </View>
                    <Text style={styles.socialLabel} numberOfLines={1}>
                      Continue with {provider.label}
                    </Text>
                    <View style={styles.socialIcon} />
                  </Pressable>
                ))}
              </View>

              {socialNotice ? <Text style={styles.socialNoticeText}>{socialNotice}</Text> : null}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
    paddingVertical: 28,
  },
  card: {
    width: "100%",
    maxWidth: 440,
    minWidth: 0,
    backgroundColor: colors.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderNeutral,
    overflow: "hidden",
    shadowColor: colors.ink,
    shadowOpacity: 0.1,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  masthead: {
    width: "100%",
    minWidth: 0,
    backgroundColor: colors.emeraldDeep,
    borderBottomWidth: 1,
    borderBottomColor: colors.gold,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 22,
    gap: 8,
    overflow: "hidden",
  },
  brand: {
    color: colors.ivory,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.6,
    fontFamily: fonts.wordmark,
  },
  rule: {
    width: 42,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.gold,
  },
  title: {
    color: colors.ivory,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.6,
    fontFamily: fonts.display,
  },
  subtitle: {
    color: colors.onDeepMuted,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.ui,
    flexShrink: 1,
  },
  body: {
    width: "100%",
    minWidth: 0,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 24,
    gap: 14,
    backgroundColor: colors.card,
    overflow: "hidden",
  },
  segment: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    backgroundColor: colors.chip,
    borderRadius: 12,
    padding: 3,
    gap: 3,
    overflow: "hidden",
  },
  segmentItem: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  segmentOn: {
    backgroundColor: colors.card,
    shadowColor: colors.ink,
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  segmentText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  segmentTextOn: {
    color: colors.emeraldDeep,
    fontFamily: fonts.uiBold,
  },
  infoBanner: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: colors.sage,
    borderWidth: 1,
    borderColor: colors.borderGood,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: "hidden",
  },
  infoText: {
    flex: 1,
    minWidth: 0,
    color: colors.emeraldDeep,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  fieldGroup: {
    width: "100%",
    minWidth: 0,
    gap: 6,
  },
  label: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  input: {
    width: "100%",
    minWidth: 0,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
  },
  passwordWrap: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    backgroundColor: colors.field,
    overflow: "hidden",
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
    fontFamily: fonts.ui,
  },
  eyeButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  fieldHint: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.ui,
  },
  setupBanner: {
    width: "100%",
    minWidth: 0,
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderColor: colors.borderWarn,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
    overflow: "hidden",
  },
  bannerRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  setupText: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  setupAction: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: "100%",
  },
  setupActionText: {
    color: colors.emeraldDeep,
    fontSize: 13,
    lineHeight: 17,
    fontFamily: fonts.uiSemi,
    flexShrink: 1,
  },
  errorBanner: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.borderBad,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: "hidden",
  },
  errorText: {
    flex: 1,
    minWidth: 0,
    color: colors.coral,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.uiMedium,
    flexShrink: 1,
  },
  submitButton: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.emeraldDeep,
    borderRadius: 999,
    paddingVertical: 13,
    paddingHorizontal: 18,
    marginTop: 2,
    overflow: "hidden",
  },
  submitDisabled: { opacity: 0.6 },
  submitText: {
    color: colors.ivory,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: fonts.uiSemi,
  },
  dividerRow: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
  dividerText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiMedium,
    flexShrink: 0,
  },
  socialStack: {
    width: "100%",
    minWidth: 0,
    gap: 10,
  },
  socialButton: {
    width: "100%",
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderNeutral,
    borderRadius: 999,
    paddingVertical: 13,
    paddingHorizontal: 18,
    overflow: "hidden",
  },
  socialPressed: {
    opacity: 0.82,
  },
  socialIcon: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  socialLabel: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: fonts.uiSemi,
    textAlign: "center",
  },
  socialNoticeText: {
    width: "100%",
    minWidth: 0,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.uiMedium,
  },

  pressed: { opacity: 0.82 },
});
