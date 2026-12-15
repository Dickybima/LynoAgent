/**
 * "New on Elysium": the newest tokens created by the Elysium launchpad factory, each run through
 * a full Lyno scan. Source of truth for "new" is the explorer's internal create2 calls from the factory.
 */
import { ELYSIUM, ROBINHOOD } from "./elysium.js";
import { rhAssets } from "./robinhood.js";
import { lookupToken, type TokenReport } from "./token.js";

/** Launchpad factory that deploys most Elysium tokens (seen as the factory of $LYNO, eRings, EDOGE…). */
export const LAUNCHPAD_FACTORY = process.env.ELYSIUM_LAUNCHPAD_FACTORY || "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15";

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };

export interface FeedItem {
  address: string;
  createdAt: string;
  name?: string;
  symbol?: string;
  imageUrl?: string;
  priceUsd?: number;
  priceChange24h?: number;
  marketCap?: number;
  liquidityUsd?: number;
  volume24h?: number;
  txns24h?: { buys: number; sells: number };
  holders?: number;
  holdersCapped?: boolean;
  top10Percent?: number;
  ownerStatus?: string;
  verdict: TokenReport["verdict"];
  flags: string[];          // the warn/danger lines behind the verdict
  chartUrl?: string;
}

interface InternalTx { type?: string; contractAddress?: string; timeStamp?: string; isError?: string }

/** Newest token addresses created by the factory (newest first). */
export async function newFactoryTokens(limit: number): Promise<{ address: string; createdAt: string }[]> {
  const params = new URLSearchParams({
    module: "account", action: "txlistinternal", address: LAUNCHPAD_FACTORY, sort: "desc", page: "1", offset: String(limit * 3),
  });
  const res = await fetch(`${ELYSIUM.explorerApi}?${params}`, { headers: UA, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`explorer HTTP ${res.status}`);
  const data = (await res.json()) as { status?: string; result?: InternalTx[] };
  if (data.status !== "1" || !Array.isArray(data.result)) throw new Error("explorer returned no data");
  const seen = new Set<string>();
  const out: { address: string; createdAt: string }[] = [];
  for (const tx of data.result) {
    if (!tx.type?.startsWith("create") || !tx.contractAddress || tx.isError === "1") continue;
    const a = tx.contractAddress.toLowerCase();
    if (seen.has(a)) continue;
    seen.add(a);
    out.push({ address: a, createdAt: new Date(Number(tx.timeStamp) * 1000).toISOString() });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Order flags so each card leads with what's specific to that token: dangers first, then concrete
 * warnings (liquidity, holder concentration, no pool…), and last the ones nearly every fresh
 * launchpad token shares (unverified clone, very new).
 */
function flagRank(r: { level: string; text: string }): number {
  if (r.level === "danger") return 0;
  if (/launchpad clone|Very new token/i.test(r.text)) return 2;
  return 1;
}

/** Run `fn` over `items` with at most `n` in flight. */
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// ---------------------------------------------------------------- Robinhood Chain

const POOL_EVENTS = {
  v4: "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438", // PoolManager Initialize(id, currency0, currency1, …)
  v3: "0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118", // Factory PoolCreated(token0, token1, fee, …)
  v2: "0x0d3648bd0f6ba80134a33ba9275ac585d9d315f0ad8355cddefde31afa28d0e9", // Factory PairCreated(token0, token1, …)
};
const NATIVE = "0x0000000000000000000000000000000000000000";
const BLOCK_SECONDS = 0.11; // Robinhood Chain block time, close enough to date a pool without extra calls

async function rhRpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(ROBINHOOD.rpc, {
    method: "POST", headers: { ...UA, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.text();
  let d: { result?: T; error?: { message?: string } };
  try { d = JSON.parse(body); } catch { throw new Error(`Robinhood Chain RPC: HTTP ${res.status} ${body.slice(0, 80)}`); }
  if (d.error) throw new Error(`Robinhood Chain RPC: ${d.error.message ?? "error"}`);
  return d.result as T;
}

/**
 * Newest tokens on Robinhood Chain, whichever launchpad (Pons and others) or direct deploy they came
 * from: every token that just got its first Uniswap v2/v3/v4 pool. The public RPC allows 30,000 blocks
 * per log query (~55 minutes), so two windows cover roughly the last two hours.
 */
export async function newRobinhoodTokens(limit: number): Promise<{ address: string; createdAt: string }[]> {
  const latest = parseInt(await rhRpc<string>("eth_blockNumber", []), 16);
  const { byAddress } = await rhAssets();
  const quote = new Set([NATIVE, ...byAddress.keys()]); // ETH, WETH, USDG and Stock Tokens are what new tokens pair against
  const found = new Map<string, number>(); // token -> block of its first pool
  const topic = (t?: string) => (t ? `0x${t.slice(26)}`.toLowerCase() : "");
  for (let w = 0; w < 2 && found.size < limit * 2; w++) {
    const to = latest - w * 29_000, from = to - 29_000;
    const logs = await rhRpc<{ topics: string[]; blockNumber: string }[]>("eth_getLogs", [{
      fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [[POOL_EVENTS.v4, POOL_EVENTS.v3, POOL_EVENTS.v2]],
    }]);
    for (const l of [...logs].reverse()) { // newest first
      const isV4 = l.topics[0] === POOL_EVENTS.v4;
      const a = topic(isV4 ? l.topics[2] : l.topics[1]), b = topic(isV4 ? l.topics[3] : l.topics[2]);
      const token = quote.has(a) && !quote.has(b) ? b : quote.has(b) && !quote.has(a) ? a : "";
      if (!token) continue; // two unknown tokens, or two base assets: not a launch
      const block = parseInt(l.blockNumber, 16);
      if (!found.has(token) || found.get(token)! > block) found.set(token, block);
    }
  }
  const now = Date.now();
  return [...found.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, limit)
    .map(([address, block]) => ({ address, createdAt: new Date(now - (latest - block) * BLOCK_SECONDS * 1000).toISOString() }));
}

export async function robinhoodFeed(limit = 12): Promise<FeedItem[]> {
  // A token that only added another pool isn't new: keep tokens whose first DexScreener pool is under 6h old.
  const items = await scanFeed(await newRobinhoodTokens(Math.min(limit * 2, 30)), 6);
  return items.slice(0, limit);
}

export async function elysiumFeed(limit = 12): Promise<FeedItem[]> {
  return scanFeed(await newFactoryTokens(limit));
}

async function scanFeed(fresh: { address: string; createdAt: string }[], maxPoolAgeH?: number): Promise<FeedItem[]> {
  const reports = await pool(fresh, 4, async (t) => {
    try { return await lookupToken(t.address); } catch { return null; }
  });
  const items: FeedItem[] = [];
  fresh.forEach((t, k) => {
    const r = reports[k];
    if (!r || !r.found || !r.symbol) return; // skip contracts that aren't readable tokens
    const firstPool = r.mainPair?.createdAt ? Date.parse(r.mainPair.createdAt) : undefined;
    if (maxPoolAgeH && firstPool && Date.now() - firstPool > maxPoolAgeH * 3_600_000) return;
    items.push({
      address: t.address,
      createdAt: t.createdAt,
      name: r.name,
      symbol: r.symbol,
      imageUrl: r.imageUrl,
      priceUsd: r.priceUsd,
      priceChange24h: r.priceChange?.h24,
      marketCap: r.marketCap,
      liquidityUsd: r.liquidityUsd,
      volume24h: r.volume24h,
      txns24h: r.txns24h,
      holders: r.holders,
      holdersCapped: r.elysium?.holderCountCapped,
      top10Percent: r.top10Percent,
      ownerStatus: r.security.ownerStatus,
      verdict: r.verdict,
      flags: r.risks
        .filter((x) => x.level !== "info")
        .sort((a, b) => flagRank(a) - flagRank(b))
        .map((x) => x.text),
      chartUrl: r.mainPair?.url,
    });
  });
  return items;
}
