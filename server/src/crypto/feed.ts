/**
 * "New on Elysium": the newest tokens created by the Elysium launchpad factory, each run through
 * a full Lyno scan. Source of truth for "new" is the explorer's internal create2 calls from the factory.
 */
import { ELYSIUM } from "./elysium.js";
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

export async function elysiumFeed(limit = 12): Promise<FeedItem[]> {
  const fresh = await newFactoryTokens(limit);
  const reports = await pool(fresh, 4, async (t) => {
    try { return await lookupToken(t.address); } catch { return null; }
  });
  const items: FeedItem[] = [];
  fresh.forEach((t, k) => {
    const r = reports[k];
    if (!r || !r.found || !r.symbol) return; // skip contracts that aren't readable tokens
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
