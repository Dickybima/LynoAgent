/**
 * Real-world assets, stablecoins and core assets on Elysium.
 *
 * - A small registry of verified Elysium assets (with how each one is verified).
 * - The canonical bridge factory: tokens it deploys are the official bridged versions from HyperEVM.
 * - Protected tickers: names that copycats love (stablecoins, tokenized treasuries, gold, majors).
 * - A peg monitor (USDC vs $1, WHYPE and kHYPE vs HYPE) and a copycat sweep over recent launches.
 */
import { ELYSIUM } from "./elysium.js";

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };

/** Factory of the official Elysium bridge (Arbitrum Orbit token bridge from HyperEVM). USDC, kHYPE, KNTQ come from it. */
export const BRIDGE_FACTORY = (process.env.ELYSIUM_BRIDGE_FACTORY || "0xc1fefd7e93115b280a036484a4988feb3a254160").toLowerCase();
const LAUNCHPAD_FACTORY = (process.env.ELYSIUM_LAUNCHPAD_FACTORY || "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15").toLowerCase();
const HYPE_NATIVE = "0x0000000000000000000000000000000000000000";
const HYPEREVM_WHYPE = "0x5555555555555555555555555555555555555555";

export type AssetKind = "stablecoin" | "wrapped" | "liquid-staking" | "governance" | "rwa";
export interface RegistryAsset {
  address: string;
  symbol: string;
  name: string;
  kind: AssetKind;
  peg?: "USD" | "HYPE";
  /** for liquid staking tokens: the asset trades at or above HYPE as rewards accrue */
  pegMode?: "exact" | "at-or-above";
  verifiedBy: string;
  note: string;
}

export const REGISTRY: RegistryAsset[] = [
  {
    address: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", symbol: "USDC", name: "USDC", kind: "stablecoin", peg: "USD", pegMode: "exact",
    verifiedBy: "Deployed by the official Elysium bridge factory", note: "USDC bridged from HyperEVM. Should trade at $1.00.",
  },
  {
    address: "0xba876237b0f021a6c6d852d6c26e107997cc5e81", symbol: "WHYPE", name: "Wrapped HYPE", kind: "wrapped", peg: "HYPE", pegMode: "exact",
    verifiedBy: "Elysium's wrapped native gas token", note: "Wrapped HYPE, redeemable 1:1 for HYPE.",
  },
  {
    address: "0x248888d396a546a69a188f3deb476964e581e9d0", symbol: "kHYPE", name: "Kinetiq Staked HYPE", kind: "liquid-staking", peg: "HYPE", pegMode: "at-or-above",
    verifiedBy: "Deployed by the official Elysium bridge factory", note: "Liquid-staked HYPE from Kinetiq. Trades slightly above HYPE as staking rewards accrue.",
  },
  {
    address: "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", symbol: "KNTQ", name: "Kinetiq Governance Token", kind: "governance",
    verifiedBy: "Deployed by the official Elysium bridge factory", note: "Kinetiq's governance token.",
  },
];
export const registryByAddress = new Map(REGISTRY.map((a) => [a.address, a]));

/** Tokenized real-world assets Lyno watches for (none trade on Elysium yet). */
export const RWA_WATCHLIST: { symbol: string; issuer: string; what: string }[] = [
  { symbol: "BUIDL", issuer: "BlackRock / Securitize", what: "Tokenized US Treasury fund" },
  { symbol: "USDY", issuer: "Ondo", what: "Yield-bearing note backed by US Treasuries" },
  { symbol: "OUSG", issuer: "Ondo", what: "Tokenized short-term US Treasuries" },
  { symbol: "BENJI", issuer: "Franklin Templeton", what: "Tokenized US government money fund" },
  { symbol: "USTB", issuer: "Superstate", what: "Tokenized short-duration US Treasuries" },
  { symbol: "USYC", issuer: "Hashnote / Circle", what: "Tokenized US Treasury yield" },
  { symbol: "PAXG", issuer: "Paxos", what: "Tokenized gold (1 PAXG = 1 troy oz)" },
  { symbol: "XAUT", issuer: "Tether", what: "Tokenized gold (1 XAUT = 1 troy oz)" },
];

/** Tickers a launchpad token has no business using — copycat bait. */
export const PROTECTED_SYMBOLS = new Set([
  // stablecoins
  "USDC", "USDT", "USDT0", "USD1", "USDE", "SUSDE", "USDS", "USDH", "USDHL", "FEUSD", "DAI", "FDUSD", "PYUSD", "USDTB", "USR", "RLUSD", "EURC",
  // tokenized real-world assets
  ...RWA_WATCHLIST.map((r) => r.symbol), "XAUT0", "TBILL", "STBT",
  // majors and Elysium core assets
  "ETH", "WETH", "STETH", "BTC", "WBTC", "CBBTC", "UBTC", "SOL", "BNB", "HYPE", "WHYPE", "KHYPE", "KNTQ",
  "WLFI", "TRUMP", "MELANIA", "DOGE", "SHIB", "PEPE", "BONK", "WIF", "LINK", "UNI", "AAVE",
  "ARB", "OP", "XRP", "ADA", "TON", "TRX", "SUI", "AVAX", "MATIC", "POL", "ENA", "ONDO",
]);
const PROTECTED_NAMES = /^(usd coin|tether( usd)?|felix usd|ethena usd|paxos gold|tether gold|wrapped (ether|bitcoin|hype)|ethereum|bitcoin|hyperliquid|kinetiq( staked hype| governance token)?|blackrock.*|ondo.*)$/i;

export function usesProtectedName(symbol?: string, name?: string): boolean {
  const s = (symbol ?? "").replace(/^\$/, "").trim().toUpperCase();
  return PROTECTED_SYMBOLS.has(s) || PROTECTED_NAMES.test((name ?? "").trim());
}

// ---------------------------------------------------------------- peg monitor

interface DsPair {
  pairAddress: string; url: string; priceUsd?: string; priceNative?: string;
  baseToken: { address: string; symbol: string }; quoteToken: { address: string; symbol: string };
  liquidity?: { usd?: number };
}

async function getJson<T>(url: string, ms = 10_000): Promise<T> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return (await res.json()) as T;
}

export interface PegReading {
  address: string;
  symbol: string;
  name: string;
  kind: AssetKind;
  peg: "USD" | "HYPE";
  pegMode: "exact" | "at-or-above";
  priceUsd?: number;
  /** price expressed in the peg unit (USD → dollars, HYPE → HYPE) */
  ratio?: number;
  deviationPct?: number;
  status: "on-peg" | "watch" | "depeg" | "unknown";
  liquidityUsd?: number;
  chartUrl?: string;
  note: string;
}

export function pegStatus(ratio: number | undefined, mode: "exact" | "at-or-above"): { deviationPct?: number; status: PegReading["status"] } {
  if (ratio === undefined || !Number.isFinite(ratio)) return { status: "unknown" };
  const dev = (ratio - 1) * 100;
  const off = mode === "at-or-above" ? Math.max(0, -dev) : Math.abs(dev); // LSTs only fail when they trade below the peg
  if (mode === "at-or-above" && dev > 15) return { deviationPct: dev, status: "watch" }; // suspicious premium
  return { deviationPct: dev, status: off < 0.5 ? "on-peg" : off < 2 ? "watch" : "depeg" };
}

/** Prices for the pegged registry assets, plus HYPE in USD as the reference. */
export async function pegMonitor(): Promise<{ hypeUsd?: number; readings: PegReading[] }> {
  const pegged = REGISTRY.filter((a) => a.peg);
  // Ask for every registry asset: their pools also tell us what HYPE and WHYPE are worth as quote assets.
  const d = await getJson<DsPair[]>(`https://api.dexscreener.com/tokens/v1/${ELYSIUM.slug}/${REGISTRY.map((a) => a.address).join(",")}`);
  const pairs = Array.isArray(d) ? d : [];
  const byLiq = (a: DsPair, b: DsPair) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0);

  // USD value of a quote asset = priceUsd / priceNative of the deepest pool quoted in it.
  const quoteUsdIn = (list: DsPair[], quote: string): number | undefined => {
    const p = list.filter((x) => x.quoteToken.address.toLowerCase() === quote && Number(x.priceNative) > 0 && Number(x.priceUsd) > 0).sort(byLiq)[0];
    return p ? Number(p.priceUsd) / Number(p.priceNative) : undefined;
  };
  const quoteUsd = (quote: string) => quoteUsdIn(pairs, quote);

  // Reference price for HYPE: WHYPE on HyperEVM (HYPE's home chain, far deeper liquidity than Elysium).
  // Falls back to Elysium pools quoted in native HYPE.
  let hypeUsd: number | undefined;
  try {
    const home = await getJson<DsPair[]>(`https://api.dexscreener.com/tokens/v1/hyperevm/${HYPEREVM_WHYPE}`);
    hypeUsd = quoteUsdIn(Array.isArray(home) ? home : [], HYPEREVM_WHYPE);
  } catch { /* fall back below */ }
  hypeUsd ??= quoteUsd(HYPE_NATIVE);

  const readings = pegged.map((a): PegReading => {
    const own = pairs.filter((p) => p.baseToken.address.toLowerCase() === a.address && Number(p.priceUsd) > 0).sort(byLiq);
    const asQuote = pairs.filter((p) => p.quoteToken.address.toLowerCase() === a.address);
    const best = own[0] ?? asQuote.sort(byLiq)[0];
    const priceUsd = own[0] ? Number(own[0].priceUsd) : quoteUsd(a.address);
    const ratio = priceUsd === undefined ? undefined : a.peg === "USD" ? priceUsd : hypeUsd ? priceUsd / hypeUsd : undefined;
    const { deviationPct, status } = pegStatus(ratio, a.pegMode ?? "exact");
    return {
      address: a.address, symbol: a.symbol, name: a.name, kind: a.kind, peg: a.peg!, pegMode: a.pegMode ?? "exact",
      priceUsd, ratio, deviationPct, status,
      liquidityUsd: [...own, ...asQuote].reduce((s, p) => s + (p.liquidity?.usd ?? 0), 0) || undefined,
      chartUrl: best?.url, note: a.note,
    };
  });
  return { hypeUsd, readings };
}

// ---------------------------------------------------------------- copycat sweep

export interface Copycat {
  address: string;
  symbol: string;
  name: string;
  copies: string;            // what it pretends to be
  how: "protected-name" | "lookalike-letters";
  createdAt?: string;
  liquidityUsd?: number;
  priceUsd?: number;
}

const LOOKALIKE = (s: string) => /[A-Za-z]/.test(s) && /[Ͱ-ϿЀ-ӿ]/.test(s);

/** Recent launchpad tokens that borrow a protected name or use lookalike letters. */
export async function copycatSweep(recent = 240): Promise<Copycat[]> {
  const q = new URLSearchParams({ module: "account", action: "txlistinternal", address: LAUNCHPAD_FACTORY, sort: "desc", page: "1", offset: String(recent) });
  const tx = await getJson<{ result?: { type?: string; contractAddress?: string; timeStamp?: string }[] }>(`${ELYSIUM.explorerApi}?${q}`, 15_000);
  const created = new Map<string, string>();
  for (const t of tx.result ?? []) {
    if (t.type?.startsWith("create") && t.contractAddress) created.set(t.contractAddress.toLowerCase(), new Date(Number(t.timeStamp) * 1000).toISOString());
  }
  const addrs = [...created.keys()];
  const found = new Map<string, Copycat>();
  for (let i = 0; i < addrs.length; i += 30) {
    let pairs: DsPair[] = [];
    try { pairs = await getJson<DsPair[]>(`https://api.dexscreener.com/tokens/v1/${ELYSIUM.slug}/${addrs.slice(i, i + 30).join(",")}`); } catch { continue; }
    for (const p of Array.isArray(pairs) ? pairs : []) {
      const a = p.baseToken.address.toLowerCase();
      if (!created.has(a) || found.has(a) || registryByAddress.has(a)) continue;
      const sym = p.baseToken.symbol, name = (p as unknown as { baseToken: { name?: string } }).baseToken.name ?? "";
      const lookalike = LOOKALIKE(`${sym} ${name}`);
      if (!usesProtectedName(sym, name) && !lookalike) continue;
      found.set(a, {
        address: p.baseToken.address, symbol: sym, name,
        copies: lookalike ? `${sym.normalize("NFKD")} (with lookalike letters)` : sym.toUpperCase(),
        how: lookalike ? "lookalike-letters" : "protected-name",
        createdAt: created.get(a),
        liquidityUsd: p.liquidity?.usd, priceUsd: p.priceUsd ? Number(p.priceUsd) : undefined,
      });
    }
  }
  return [...found.values()].sort((x, y) => Date.parse(y.createdAt ?? "0") - Date.parse(x.createdAt ?? "0"));
}

// ---------------------------------------------------------------- overview

export interface RwaOverview {
  hypeUsd?: number;
  pegs: PegReading[];
  registry: RegistryAsset[];
  copycats: Copycat[];
  watchlist: typeof RWA_WATCHLIST;
  /** tokenized RWAs live on Elysium (none yet — the watchlist is what Lyno is waiting for) */
  liveRwas: RegistryAsset[];
}

export async function rwaOverview(): Promise<RwaOverview> {
  const [peg, copy] = await Promise.allSettled([pegMonitor(), copycatSweep()]);
  return {
    hypeUsd: peg.status === "fulfilled" ? peg.value.hypeUsd : undefined,
    pegs: peg.status === "fulfilled" ? peg.value.readings : [],
    registry: REGISTRY,
    copycats: copy.status === "fulfilled" ? copy.value : [],
    watchlist: RWA_WATCHLIST,
    liveRwas: REGISTRY.filter((a) => a.kind === "rwa"),
  };
}
