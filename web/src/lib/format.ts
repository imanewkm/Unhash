import { getAddress } from "viem";
import type { Lang } from "./i18n";

export function checksum(address: string): string {
  try {
    return getAddress(address);
  } catch {
    return address;
  }
}

export function shortHex(value: string, head = 6, tail = 4): string {
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function scaled(value: string, decimals: number, lang: Lang): string {
  const amount = BigInt(value);
  const abs = amount < 0n ? -amount : amount;
  const unit = 10n ** BigInt(decimals);
  const whole = (abs / unit).toLocaleString(lang);
  const rest = (abs % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${amount < 0n ? "-" : ""}${whole}${rest === "" ? "" : `${lang === "fr" ? "," : "."}${rest}`}`;
}

/** The exact amount. */
export function formatEth(wei: string, lang: Lang): string {
  return `${scaled(wei, 18, lang)} ETH`;
}

/** At most four useful digits, for sentences: the exact amount belongs beside it. */
export function roundEth(wei: string, lang: Lang): string {
  const eth = Number(BigInt(wei)) / 1e18;
  if (eth !== 0 && Math.abs(eth) < 1e-9) return lang === "fr" ? "moins de 0,000000001 ETH" : "less than 0.000000001 ETH";
  const text = eth.toLocaleString(lang, eth >= 1000 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 4 });
  return `${text} ETH`;
}

export function formatGwei(wei: string, lang: Lang): string {
  return `${scaled(wei, 9, lang)} gwei`;
}

export function formatNumber(value: string | number, lang: Lang): string {
  return BigInt(value).toLocaleString(lang);
}

export function formatDate(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "long", timeStyle: "medium" });
}

/** "5 minutes ago" for the last day, then the date. */
export function formatAgo(iso: string, lang: Lang, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const past = Math.abs(seconds);
  const relative = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (past < 60) return relative.format(seconds, "second");
  if (past < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (past < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
  return new Date(iso).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export function gasPercent(used: string, limit: string, lang: Lang): string {
  const max = BigInt(limit);
  const ratio = max === 0n ? 0 : Number((BigInt(used) * 10_000n) / max) / 10_000;
  return ratio.toLocaleString(lang, { style: "percent", maximumFractionDigits: 1 });
}

/** "ItemCreated" reads better as "Item created". */
export function humanName(name: string): string {
  const words = name.replace(/_+/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
