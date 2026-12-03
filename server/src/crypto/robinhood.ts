/**
 * Robinhood Chain: the official asset list.
 *
 * Robinhood publishes every Stock Token (tokenized shares and ETFs issued by Robinhood Assets (Jersey) Limited)
 * with its contract address at https://api.robinhood.com/rhj/assets. Its docs say it plainly: a token with a
 * matching name or ticker but a different contract address is not a Robinhood Stock Token.
 * Core tokens (WETH, USDG) come from Robinhood's Token Contracts page.
 */
import { ROBINHOOD } from "./elysium.js";

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };
const RH_API = process.env.ROBINHOOD_ASSETS_API || "https://api.robinhood.com/rhj";

export interface RhAsset {
  address: string; // lowercase
  symbol: string;
  name: string;
  kind: "stock-token" | "wrapped" | "stablecoin";
  logoUrl?: string;
  active: boolean;
  verifiedBy: string;
}

/** From docs.robinhood.com/chain/contracts */
const CORE: RhAsset[] = [
  { address: "0x0bd7d308f8e1639fab988df18a8011f41eacad73", symbol: "WETH", name: "Wrapped Ether", kind: "wrapped", active: true, verifiedBy: "Robinhood Chain's canonical WETH (Token Contracts page)" },
  { address: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", symbol: "USDG", name: "Global Dollar", kind: "stablecoin", active: true, verifiedBy: "Listed on Robinhood Chain's Token Contracts page" },
];

interface ApiAsset {
  tokenSymbol: string; tokenName: string; status?: string; logoUrl?: string;
  deployments?: { contractAddress: string; chainId: number }[];
}

let cache: { at: number; list: RhAsset[]; byAddress: Map<string, RhAsset>; bySymbol: Map<string, RhAsset> } | null = null;

/** Official Robinhood Chain assets (cached for an hour; falls back to the core list if the API is down). */
export async function rhAssets() {
  if (cache && Date.now() - cache.at < 3_600_000) return cache;
  let stocks: RhAsset[] = [];
  try {
    const res = await fetch(`${RH_API}/assets`, { headers: UA, signal: AbortSignal.timeout(10_000) });
    const d = res.ok ? ((await res.json()) as { assets?: ApiAsset[] }) : {};
    stocks = (d.assets ?? []).flatMap((a) => {
      const dep = a.deployments?.find((x) => x.chainId === ROBINHOOD.chainId);
      return dep ? [{
        address: dep.contractAddress.toLowerCase(), symbol: a.tokenSymbol, name: a.tokenName, kind: "stock-token" as const,
        logoUrl: a.logoUrl, active: a.status !== "ASSET_STATUS_INACTIVE",
        verifiedBy: "Official Robinhood Stock Token (Robinhood's asset registry)",
      }] : [];
    });
  } catch { /* keep whatever we had */ }
  if (!stocks.length && cache) return cache; // API hiccup: keep the last good list
  const list = [...CORE, ...stocks];
  cache = {
    at: Date.now(), list,
    byAddress: new Map(list.map((a) => [a.address, a])),
    bySymbol: new Map(list.map((a) => [a.symbol.toUpperCase(), a])),
  };
  return cache;
}

/**
 * Does this token borrow the name of an official Robinhood asset (or call itself a "Robinhood Token")
 * without being it? Returns the asset it imitates.
 */
export async function rhImpersonates(address: string, symbol?: string, name?: string): Promise<RhAsset | undefined> {
  const { byAddress, bySymbol } = await rhAssets();
  if (byAddress.has(address.toLowerCase())) return undefined;
  const sym = (symbol ?? "").replace(/^\$/, "").trim().toUpperCase();
  const hit = bySymbol.get(sym);
  if (hit && hit.symbol.length >= 2) return hit; // single-letter tickers (e.g. "P") are too generic to call a copy
  if (/robinhood\s+(stock\s+)?token|tokenized stock \(robinhood/i.test(name ?? "")) return hit ?? { address: "", symbol: sym, name: name ?? "", kind: "stock-token", active: true, verifiedBy: "" };
  return undefined;
}

export interface RhQuote { bid?: number; ask?: number; mid?: number; tradingHalt?: boolean; generatedAt?: string }

/** Robinhood's reference price for the underlying share (raw, not multiplier-adjusted). */
export async function rhQuote(symbol: string): Promise<RhQuote | undefined> {
  try {
    const res = await fetch(`${RH_API}/prices/${encodeURIComponent(symbol)}`, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return undefined;
    const d = (await res.json()) as { quotes?: { bid?: string; ask?: string; isTradingHalt?: boolean; generatedAt?: string }[] };
    const q = d.quotes?.[0];
    if (!q) return undefined;
    const bid = Number(q.bid), ask = Number(q.ask);
    return { bid, ask, mid: bid && ask ? (bid + ask) / 2 : bid || ask || undefined, tradingHalt: q.isTradingHalt, generatedAt: q.generatedAt };
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- Stock Tokens board

/** The Stock Tokens people trade most — shown first on the board and swept for copies. */
export const FEATURED = ["TSLA", "NVDA", "AAPL", "HOOD", "SPY", "QQQ", "MSTR", "COIN", "CRCL", "AMZN", "META", "GOOGL", "MSFT", "AMD", "PLTR"];

interface DsPair {
  chainId: string; url: string; priceUsd?: string;
  baseToken: { address: string; symbol: string; name: string };
  liquidity?: { usd?: number }; volume?: { h24?: number };
}

export interface StockReading {
  symbol: string; name: string; address: string; logoUrl?: string;
  priceUsd?: number; referenceUsd?: number; premiumPct?: number;
  status: "in-line" | "watch" | "off" | "no-market";
  liquidityUsd?: number; volume24h?: number; chartUrl?: string; tradingHalt?: boolean;
}
export interface StockCopy { symbol: string; name: string; address: string; copies: string; realAddress: string; liquidityUsd?: number; chartUrl?: string }

async function ds<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`https://api.dexscreener.com${path}`, { headers: UA, signal: AbortSignal.timeout(10_000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Official Stock Tokens: on-chain price vs Robinhood's reference quote, plus copies spotted on DexScreener. */
export async function stockBoard(): Promise<{ total: number; readings: StockReading[]; copies: StockCopy[] }> {
  const { list, bySymbol, byAddress } = await rhAssets();
  const stocks = list.filter((a) => a.kind === "stock-token");
  const featured = FEATURED.map((s) => bySymbol.get(s)).filter((a): a is RhAsset => !!a);

  const pairs = (await ds<DsPair[]>(`/tokens/v1/robinhood/${featured.map((a) => a.address).join(",")}`)) ?? [];
  const best = new Map<string, DsPair>();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    const a = p.baseToken.address.toLowerCase();
    if ((p.liquidity?.usd ?? 0) > (best.get(a)?.liquidity?.usd ?? -1)) best.set(a, p);
  }
  const vol = new Map<string, { liq: number; vol: number }>();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    const a = p.baseToken.address.toLowerCase(), v = vol.get(a) ?? { liq: 0, vol: 0 };
    vol.set(a, { liq: v.liq + (p.liquidity?.usd ?? 0), vol: v.vol + (p.volume?.h24 ?? 0) });
  }
  const quotes = await Promise.all(featured.map((a) => rhQuote(a.symbol)));

  const readings: StockReading[] = featured.map((a, i) => {
    const p = best.get(a.address), q = quotes[i];
    const priceUsd = p?.priceUsd ? Number(p.priceUsd) : undefined;
    const premiumPct = priceUsd && q?.mid ? ((priceUsd - q.mid) / q.mid) * 100 : undefined;
    const off = premiumPct === undefined ? undefined : Math.abs(premiumPct);
    return {
      symbol: a.symbol, name: a.name.replace(/\s*•\s*Robinhood Token$/i, ""), address: a.address, logoUrl: a.logoUrl,
      priceUsd, referenceUsd: q?.mid, premiumPct, tradingHalt: q?.tradingHalt,
      status: priceUsd === undefined ? "no-market" : off === undefined ? "in-line" : off < 1 ? "in-line" : off < 5 ? "watch" : "off",
      liquidityUsd: vol.get(a.address)?.liq, volume24h: vol.get(a.address)?.vol, chartUrl: p?.url,
    };
  });

  // Copies: same ticker, or "Robinhood" in the name, on Robinhood Chain — but not the registry contract.
  const copies = new Map<string, StockCopy>();
  const searches = await Promise.all(featured.slice(0, 10).map((a) => ds<{ pairs?: DsPair[] }>(`/latest/dex/search?q=${encodeURIComponent(a.symbol)}`)));
  searches.forEach((r, i) => {
    const real = featured[i];
    for (const p of r?.pairs ?? []) {
      if (p.chainId !== "robinhood") continue;
      const addr = p.baseToken.address.toLowerCase();
      if (byAddress.has(addr) || copies.has(addr)) continue;
      const sameTicker = p.baseToken.symbol.replace(/^\$/, "").toUpperCase() === real.symbol;
      const claimsRh = /robinhood/i.test(p.baseToken.name) && new RegExp(`\\b${real.symbol}\\b`, "i").test(`${p.baseToken.symbol} ${p.baseToken.name}`);
      if (!sameTicker && !claimsRh) continue;
      copies.set(addr, {
        symbol: p.baseToken.symbol, name: p.baseToken.name, address: p.baseToken.address,
        copies: real.symbol, realAddress: real.address, liquidityUsd: p.liquidity?.usd, chartUrl: p.url,
      });
    }
  });
  return { total: stocks.length, readings, copies: [...copies.values()].sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0)) };
}
