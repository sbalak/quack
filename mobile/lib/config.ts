/** API origin. Dev defaults to the local Go server. */
export function apiBaseUrl() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  const base = configured && configured.length > 0 ? configured : "http://localhost:8080";
  return base.replace(/\/+$/, "");
}
