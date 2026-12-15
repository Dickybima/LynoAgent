/**
 * Signals: what is moving on-chain right now, read from the chain — not a price prediction.
 * Robinhood Chain (Uniswap v2/v3/v4 Swap events from the public RPC) and Elysium (v4 PoolManager
 * Swap events via the Elysium explorer).
 *
 * 1. Activity: the most-swapped pools over the last few minutes.
 * 2. Market data for those pools from DexScreener (price change, volume, buys/sells, liquidity).
 * 3. Market signals derived from that data (momentum, volume spike, buy/sell pressure, thin liquidity…).
 * 4. Rug-risk patterns: six patterns that often show up before a rug, checked with a full Lyno scan.
 */
import { ELYSIUM, ROBINHOOD } from "./elysium.js";
import { rhAssets } from "./robinhood.js";
import { hasLookalikeChars, lookupToken, type TokenReport } from "./token.js";

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };
export const POOL_MANAGER = process.env.ELYSIUM_POOL_MANAGER || "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f"; // Uniswap v4 Swap
const SWAP_V2 = "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const SWAP_V3 = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";

export type Tone = "up" | "down" | "warn" | "info";
export interface Signal { id: string; tone: Tone; text: string }
export interface RugPattern { id: string; label: string; hit: boolean; detail?: string }

export interface SignalItem {
  address: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  quote: string;
  pairUrl: string;
  pairCreatedAt?: string;
  priceUsd?: number;
  change: { m5?: number; h1?: number; h6?: number; h24?: number };
  volume: { m5?: number; h1?: number; h6?: number; h24?: number };
  txnsH1: { buys: number; sells: number };
  liquidityUsd?: number;
  marketCap?: number;
  swapsRecent: number;       // swaps seen in the activity window
  buyShare?: number;         // 0..1, share of buys in the last hour
  signals: Signal[];
  rug: { hits: number; total: number; patterns: RugPattern[] };
  verdict: TokenReport["verdict"];
  topFlag?: string;
}

interface DsPair {
  chainId: string; url: string; pairAddress: string; pairCreatedAt?: number;
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { address: string; name: string; symbol: string };
  priceUsd?: string;
  txns?: Record<string, { buys: number; sells: number }>;
  volume?: Record<string, number>;
  priceChange?: Record<string, number>;
  liquidity?: { usd?: number };
  marketCap?: number; fdv?: number;
  info?: { imageUrl?: string };
}

async function getJson<T>(url: string, ms = 10_000): Promise<T> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return (await res.json()) as T;
}

/** Pool ids ranked by number of swaps in roughly the last few minutes. */
export async function activePools(blocks = 3000): Promise<{ id: string; swaps: number }[]> {
  const rpc = await fetch(ELYSIUM.rpc, {
    method: "POST", headers: { ...UA, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
    signal: AbortSignal.timeout(8000),
  }).then((r) => r.json() as Promise<{ result?: string }>);
  if (!rpc.result) throw new Error("Elysium RPC returned no block number");
  const latest = parseInt(rpc.result, 16);
  const q = new URLSearchParams({
    module: "logs", action: "getLogs", address: POOL_MANAGER,
    fromBlock: String(latest - blocks), toBlock: String(latest), topic0: SWAP_TOPIC,
  });
  const d = await getJson<{ status?: string; result?: { topics: string[] }[] }>(`${ELYSIUM.explorerApi}?${q}`, 15_000);
  const counts = new Map<string, number>();
  for (const log of d.result ?? []) {
    const id = log.topics?.[1]?.toLowerCase();
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.entries()].map(([id, swaps]) => ({ id, swaps })).sort((a, b) => b.swaps - a.swaps);
}

/**
 * Robinhood Chain: Swap events of Uniswap v2/v3 pools (the pool is the log's address) and v4
 * (the pool id is topic 1), straight from the public RPC. ~3000 blocks is about five minutes there.
 */
export async function activePoolsRobinhood(blocks = 3000): Promise<{ id: string; swaps: number }[]> {
  const call = async (method: string, params: unknown[]) => {
    const r = await fetch(ROBINHOOD.rpc, {
      method: "POST", headers: { ...UA, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(20_000),
    }).then(async (x) => {
      const body = await x.text();
      try { return JSON.parse(body) as { result?: unknown; error?: { message?: string } }; }
      catch { throw new Error(`Robinhood Chain RPC: HTTP ${x.status} ${body.slice(0, 80)}`); }
    });
    if (r.error) throw new Error(`Robinhood Chain RPC: ${r.error.message ?? "error"}`);
    return r.result;
  };
  const latest = parseInt(String(await call("eth_blockNumber", [])), 16);
  // Public endpoints cap log queries; fall back to smaller windows before giving up.
  let logs: { address: string; topics: string[] }[] = [];
  let lastErr: unknown;
  for (const span of [blocks, Math.round(blocks / 2), Math.round(blocks / 6)]) {
    try {
      logs = (await call("eth_getLogs", [{
        fromBlock: `0x${(latest - span).toString(16)}`, toBlock: `0x${latest.toString(16)}`, topics: [[SWAP_V2, SWAP_V3, SWAP_TOPIC]],
      }])) as { address: string; topics: string[] }[];
      lastErr = undefined;
      break;
    } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  const counts = new Map<string, number>();
  for (const log of logs ?? []) {
    const id = (log.topics[0] === SWAP_TOPIC ? log.topics[1] : log.address)?.toLowerCase();
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.entries()].map(([id, swaps]) => ({ id, swaps })).sort((a, b) => b.swaps - a.swaps);
}

async function pairsFor(ids: string[], slug = ELYSIUM.slug): Promise<DsPair[]> {
  const out: DsPair[] = [];
  for (let i = 0; i < ids.length; i += 30) {
    const chunk = ids.slice(i, i + 30);
    const d = await getJson<{ pairs?: DsPair[] | null }>(`https://api.dexscreener.com/latest/dex/pairs/${slug}/${chunk.join(",")}`);
    out.push(...(d.pairs ?? []));
  }
  return out;
}

const pct = (n?: number) => (n === undefined ? "" : `${n > 0 ? "+" : ""}${n.toFixed(n !== 0 && Math.abs(n) < 10 ? 1 : 0)}%`);
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);

function marketSignals(p: DsPair, swaps: number, buyShare: number | undefined, ageMin: number | undefined): Signal[] {
  const s: Signal[] = [];
  const ch = p.priceChange ?? {}, vol = p.volume ?? {};
  const liq = p.liquidity?.usd ?? 0;
  if (swaps >= 15) s.push({ id: "hot", tone: "info", text: `Hot right now — ${swaps} swaps in the last few minutes` });
  if ((ch.m5 ?? 0) >= 10) s.push({ id: "pump5", tone: "up", text: `Up ${Math.abs(ch.m5 ?? 0).toFixed(0)}% in 5 min` });
  if ((ch.m5 ?? 0) <= -10) s.push({ id: "dump5", tone: "down", text: `Down ${Math.abs(ch.m5 ?? 0).toFixed(0)}% in 5 min` });
  if ((ch.h1 ?? 0) >= 50) s.push({ id: "mom1h", tone: "up", text: `Strong momentum: ${pct(ch.h1)} in 1h` });
  if ((ch.h1 ?? 0) <= -30) s.push({ id: "drop1h", tone: "down", text: `Sharp drop: ${pct(ch.h1)} in 1h` });
  const avgH = (vol.h6 ?? 0) / 6;
  if ((vol.h1 ?? 0) > 1000 && avgH > 0 && (vol.h1 ?? 0) / avgH >= 2.5) {
    s.push({ id: "volspike", tone: "info", text: `Volume spike: ${((vol.h1 ?? 0) / avgH).toFixed(1)}× its 6h average` });
  }
  const t = p.txns?.h1;
  if (buyShare !== undefined && t && t.buys + t.sells >= 20) {
    if (buyShare >= 0.65) s.push({ id: "buyp", tone: "up", text: `Buy pressure: ${Math.round(buyShare * 100)}% of trades in 1h are buys` });
    if (buyShare <= 0.35) s.push({ id: "sellp", tone: "down", text: `Sell pressure: ${Math.round((1 - buyShare) * 100)}% of trades in 1h are sells` });
  }
  if (liq > 0 && (vol.h1 ?? 0) > liq * 2) s.push({ id: "thin", tone: "warn", text: `1h volume is ${((vol.h1 ?? 0) / liq).toFixed(1)}× the pool's liquidity — price moves easily` });
  else if (liq > 0 && liq < 5000) s.push({ id: "lowliq", tone: "warn", text: `Thin liquidity (${money(liq)})` });
  if (ageMin !== undefined && ageMin < 60) s.push({ id: "fresh", tone: "info", text: `Fresh pool — opened ${Math.max(1, Math.round(ageMin))} min ago` });
  return s;
}

function rugPatterns(p: DsPair, r: TokenReport | null, buyShare: number | undefined, ageMin: number | undefined): RugPattern[] {
  const liq = p.liquidity?.usd ?? 0, vol1h = p.volume?.h1 ?? 0, h1 = p.priceChange?.h1 ?? 0;
  const sym = `${p.baseToken.symbol} ${p.baseToken.name}`;
  const impersonating = r?.risks.some((x) => /impersonates a well-known asset/i.test(x.text));
  const verified = r?.security.openSource;
  const top10 = r?.top10Percent, deployer = r?.elysium?.creatorPercent;
  return [
    {
      id: "contract", label: "Unverified or owner-controlled contract",
      hit: verified === false || (!!r?.security.ownerStatus && /^Owned/i.test(r.security.ownerStatus)),
      detail: verified === false ? "source not verified" : r?.security.ownerStatus,
    },
    {
      id: "concentration", label: "Supply concentrated in a few wallets",
      hit: (top10 ?? 0) > 50 || (deployer ?? 0) > 10,
      detail: top10 !== undefined ? `top-10 wallets ${top10.toFixed(1)}%${deployer ? `, deployer ${deployer.toFixed(1)}%` : ""}` : "holder data not available on this chain yet",
    },
    {
      id: "liquidity", label: "Thin liquidity for the volume it trades",
      hit: liq < 10_000 || (liq > 0 && vol1h > liq * 2),
      detail: `liquidity ${money(liq)}, 1h volume ${money(vol1h)}`,
    },
    {
      id: "selling", label: "Selling pressure or a sharp drop",
      hit: h1 <= -30 || (buyShare !== undefined && buyShare <= 0.35),
      detail: `${pct(h1) || "0%"} in 1h${buyShare !== undefined ? `, ${Math.round((1 - buyShare) * 100)}% sells` : ""}`,
    },
    {
      id: "age", label: "Brand-new pool (under 24h)",
      hit: ageMin !== undefined && ageMin < 24 * 60,
      detail: ageMin !== undefined ? (ageMin < 60 ? `${Math.round(ageMin)} min old` : `${(ageMin / 60).toFixed(1)}h old`) : undefined,
    },
    {
      id: "name", label: "Copycat or lookalike name",
      hit: !!impersonating || hasLookalikeChars(sym),
      detail: hasLookalikeChars(sym) ? "uses lookalike (Cyrillic/Greek) letters" : impersonating ? "copies a well-known asset" : undefined,
    },
  ];
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

export type SignalsResult = { chain: string; windowSwaps: number; pools: number; items: SignalItem[] };

export function elysiumSignals(limit = 12): Promise<SignalsResult> {
  return activePools().then((ranked) => buildSignals(ranked, ELYSIUM.slug, limit));
}

/**
 * Robinhood Chain. Official Robinhood assets (Stock Tokens, WETH, USDG) are left out: they are not the
 * tokens rug patterns are about, and the RWA page already prices them against the real share.
 */
export async function robinhoodSignals(limit = 12): Promise<SignalsResult & { stale?: boolean; readAt?: string }> {
  try {
    const [ranked, reg] = await Promise.all([activePoolsRobinhood(), rhAssets()]);
    const d = await buildSignals(ranked, ROBINHOOD.slug, limit, new Set(reg.byAddress.keys()));
    lastRobinhood = { at: new Date().toISOString(), d };
    return d;
  } catch (err) {
    // The public RPC rate-limits now and then: serve the last good read (up to 30 min) instead of an error.
    if (lastRobinhood && Date.now() - Date.parse(lastRobinhood.at) < 30 * 60_000) {
      return { ...lastRobinhood.d, items: lastRobinhood.d.items.slice(0, limit), stale: true, readAt: lastRobinhood.at };
    }
    throw err;
  }
}
let lastRobinhood: { at: string; d: SignalsResult } | null = null;

async function buildSignals(ranked: { id: string; swaps: number }[], slug: string, limit: number, skip = new Set<string>()): Promise<SignalsResult> {
  const windowSwaps = ranked.reduce((s, p) => s + p.swaps, 0);
  const swapsById = new Map(ranked.map((p) => [p.id, p.swaps]));
  const pairs = await pairsFor(ranked.slice(0, 60).map((p) => p.id), slug);

  // Base assets (KNTQ, HYPE, USDC, WETH…) show up as the quote side of other pairs — they aren't signals.
  const quoteAssets = new Set(pairs.map((p) => p.quoteToken.address.toLowerCase()));
  const seen = new Set<string>();
  const candidates = pairs
    .filter((p) => !quoteAssets.has(p.baseToken.address.toLowerCase()) && !skip.has(p.baseToken.address.toLowerCase()))
    .sort((a, b) => (swapsById.get(b.pairAddress.toLowerCase()) ?? 0) - (swapsById.get(a.pairAddress.toLowerCase()) ?? 0))
    .filter((p) => { const a = p.baseToken.address.toLowerCase(); if (seen.has(a)) return false; seen.add(a); return true; })
    .slice(0, limit);

  const reports = await pool(candidates, 5, async (p) => { try { return await lookupToken(p.baseToken.address); } catch { return null; } });

  const items = candidates.map((p, k): SignalItem => {
    const r = reports[k];
    const t = p.txns?.h1 ?? { buys: 0, sells: 0 };
    const buyShare = t.buys + t.sells > 0 ? t.buys / (t.buys + t.sells) : undefined;
    const ageMin = p.pairCreatedAt ? (Date.now() - p.pairCreatedAt) / 60_000 : undefined;
    const swaps = swapsById.get(p.pairAddress.toLowerCase()) ?? 0;
    const patterns = rugPatterns(p, r, buyShare, ageMin);
    const rank = (x: { level: string; text: string }) => (x.level === "danger" ? 0 : /launchpad clone|Very new token/i.test(x.text) ? 2 : 1);
    const flag = r?.risks.filter((x) => x.level !== "info").sort((a, b) => rank(a) - rank(b))[0]?.text;
    return {
      address: p.baseToken.address,
      symbol: p.baseToken.symbol,
      name: p.baseToken.name,
      imageUrl: p.info?.imageUrl,
      quote: p.quoteToken.symbol,
      pairUrl: p.url,
      pairCreatedAt: p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString() : undefined,
      priceUsd: p.priceUsd ? Number(p.priceUsd) : undefined,
      change: { m5: p.priceChange?.m5, h1: p.priceChange?.h1, h6: p.priceChange?.h6, h24: p.priceChange?.h24 },
      volume: { m5: p.volume?.m5, h1: p.volume?.h1, h6: p.volume?.h6, h24: p.volume?.h24 },
      txnsH1: t,
      liquidityUsd: p.liquidity?.usd,
      marketCap: p.marketCap ?? p.fdv,
      swapsRecent: swaps,
      buyShare,
      signals: marketSignals(p, swaps, buyShare, ageMin),
      rug: { hits: patterns.filter((x) => x.hit).length, total: patterns.length, patterns },
      verdict: r?.verdict ?? "unknown",
      topFlag: flag,
    };
  });
  return { chain: slug, windowSwaps, pools: ranked.length, items };
}
