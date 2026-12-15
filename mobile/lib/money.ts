import { getCurrency } from "./currency";

function groupIndian(digits: string) {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const pairs: string[] = [];
  let rest = head;
  while (rest.length > 2) {
    pairs.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) pairs.unshift(rest);
  return `${pairs.join(",")},${tail}`;
}

function groupWestern(digits: string) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatInr(value: number) {
  const currency = getCurrency();
  if (!Number.isFinite(value)) return `${currency.symbol}0`;
  const negative = value < 0;
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const [whole, fraction = ""] = rounded.toFixed(2).split(".");
  const trimmed = fraction.replace(/0+$/, "");
  const body = currency.code === "INR" ? groupIndian(whole) : groupWestern(whole);
  return `${negative ? "−" : ""}${currency.symbol}${trimmed ? `${body}.${trimmed}` : body}`;
}

export function formatSignedInr(value: number) {
  if (value > 0) return `+${formatInr(value)}`;
  return formatInr(value);
}

export function parseMoney(input: string) {
  const cleaned = input.replace(/[₹$£€,\s]/g, "").replace(/−/g, "-");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return 0;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : 0;
}

export function formatPercent(value: number) {
  if (!Number.isFinite(value)) return "0%";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded}%`;
}
