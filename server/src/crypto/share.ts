/**
 * Short, share-friendly wording for a token report — used by the X preview card (/api/og) and the
 * share landing page (/s/<ca>). Mirrors the wording of the Share on X text in public/agent.js.
 */
import type { TokenReport } from "./token.js";

export const VERDICT_LABEL: Record<TokenReport["verdict"], string> = { low: "LOW", medium: "MEDIUM", high: "HIGH", unknown: "UNRATED" };

/** The most useful flag: dangers first, then token-specific warnings, then the ones every fresh launch shares. */
export function topFlag(t: TokenReport): string {
  const rank = (r: { level: string; text: string }) => (r.level === "danger" ? 0 : /launchpad clone|Very new token/i.test(r.text) ? 2 : 1);
  const r = t.risks.filter((x) => x.level !== "info").sort((a, b) => rank(a) - rank(b))[0];
  return r ? shortFlag(r.text, t.symbol ?? "") : "";
}

export function shortFlag(text: string, symbol: string): string {
  const sym = symbol.replace(/^\$/, "");
  let m: RegExpMatchArray | null;
  if (/impersonates a well-known asset/i.test(text)) return `Impersonates a well-known asset — not the real ${sym}`;
  if (/launchpad clone/i.test(text)) return "Launchpad clone, source not verified";
  if (/source code is not verified/i.test(text)) return "Source not verified";
  if (/honeypot detected/i.test(text)) return "Honeypot detected";
  if (/cannot sell their full balance/i.test(text)) return "Holders can't sell their full balance";
  if ((m = text.match(/High (sell|buy) tax: ([\d.]+)%/i))) return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} tax ${m[2]}%`;
  if ((m = text.match(/Low liquidity \((\$[\d,]+)\)/i))) return `Low liquidity (${m[1]})`;
  if (/No liquidity reported/i.test(text)) return "No liquidity reported yet";
  if (/No trading pool found/i.test(text)) return "No trading pool yet";
  if ((m = text.match(/Top 10 holders own ([\d.]+)%/i))) return `Top-10 holders own ${m[1]}%`;
  if ((m = text.match(/Deployer wallet still holds ([\d.]+)%/i))) return `Deployer still holds ${m[1]}%`;
  if (/Mint authority/i.test(text)) return "Mint authority still enabled";
  if (/Freeze authority/i.test(text)) return "Freeze authority enabled";
  if (/Very new token/i.test(text)) return "Less than 2 days old";
  if (/bonding curve/i.test(text)) return "Still on the bonding curve";
  return text.split(" — ")[0].replace(/\.$/, "");
}

export function ownerText(t: TokenReport): string {
  const s = t.security;
  if (s.ownerStatus) {
    if (/no owner/i.test(s.ownerStatus)) return "No owner";
    if (/renounced/i.test(s.ownerStatus)) return "Ownership renounced";
    return "Has an owner";
  }
  if (s.ownerRenounced === true) return "Ownership renounced";
  if (s.ownerRenounced === false) return "Has an owner";
  return "";
}

export function usd(n?: number): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return n === 0 ? "$0" : `$${Number(n.toPrecision(3))}`;
}

/** Compact price for tiny values, crypto style: 0.00000932 → $0.0₅932 */
export function priceText(n?: number): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  if (n >= 0.01) return usd(n);
  if (n === 0) return "$0";
  const zeros = Math.ceil(-Math.log10(n)) - 1;            // zeros right after "0." (0.00000932 → 5)
  const digits = Math.round(n * 10 ** (zeros + 3)).toString().replace(/0+$/, "") || "0";
  const sub = String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]).join("");
  return zeros >= 3 ? `$0.0${sub}${digits}` : `$${Number(n.toPrecision(3))}`;
}

export function holdersText(t: TokenReport): string {
  if (t.holders === undefined) return "—";
  return `${t.holders.toLocaleString("en-US")}${t.elysium?.holderCountCapped ? "+" : ""}`;
}

/** One-line description for og:description / the share page. */
export function shareSummary(t: TokenReport): string {
  const bits = [`${VERDICT_LABEL[t.verdict]} risk`];
  if (t.holders !== undefined) bits.push(`${holdersText(t)} holder${t.holders === 1 ? "" : "s"}`);
  if (t.top10Percent) bits.push(`top-10 wallets ${t.top10Percent.toFixed(1)}%`);
  const owner = ownerText(t);
  if (owner) bits.push(owner.toLowerCase());
  const flag = topFlag(t);
  return `${bits.join(" · ")}.${flag ? ` Flag: ${flag.charAt(0).toLowerCase()}${flag.slice(1)}.` : " No red flags found by the automated checks."}`;
}
