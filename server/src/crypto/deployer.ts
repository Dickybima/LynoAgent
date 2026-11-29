/**
 * Deployer reputation on Elysium: every token a wallet has launched, and what became of each one.
 *
 * Launchpad tokens are created by the launchpad factory inside the deployer's own transaction, so we read the
 * wallet's transactions, keep the ones that call the factory's create function (or deploy a contract directly),
 * resolve the token each one created, then ask DexScreener how each token is doing today.
 */
import { ELYSIUM } from "./elysium.js";

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };
const LAUNCHPAD_FACTORY = (process.env.ELYSIUM_LAUNCHPAD_FACTORY || "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15").toLowerCase();
const CREATE_SELECTOR = "0x579ba2d5"; // launchpad factory: create token + seed the pool
const DAY = 86_400_000;

async function explorer<T>(params: Record<string, string>, ms = 10_000): Promise<T | null> {
  try {
    const res = await fetch(`${ELYSIUM.explorerApi}?${new URLSearchParams(params)}`, { headers: UA, signal: AbortSignal.timeout(ms) });
    if (!res.ok) return null;
    const d = (await res.json()) as { status?: string; result?: T };
    return d.status === "1" && d.result !== undefined ? d.result : null;
  } catch {
    return null;
  }
}

/** One JSON-RPC batch request to the Elysium node (no explorer rate limits). */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The public node rate-limits per call, batch items included: send small chunks with a pause between them,
 * then retry whatever came back empty once.
 */
async function rpcBatch<T>(calls: { method: string; params: unknown[] }[]): Promise<(T | null)[]> {
  const out: (T | null)[] = new Array(calls.length).fill(null);
  const run = async (idx: number[]) => {
    for (let i = 0; i < idx.length; i += 10) {
      if (i) await sleep(250);
      const part = idx.slice(i, i + 10);
      const res = await rpcChunk<T>(part.map((k) => calls[k]));
      part.forEach((k, j) => { if (res[j] !== null) out[k] = res[j]; });
    }
  };
  await run(calls.map((_, i) => i));
  const missing = out.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  if (missing.length) { await sleep(900); await run(missing); }
  return out;
}

async function rpcChunk<T>(calls: { method: string; params: unknown[] }[], ms = 10_000): Promise<(T | null)[]> {
  if (!calls.length) return [];
  try {
    const res = await fetch(ELYSIUM.rpc, {
      method: "POST",
      headers: { ...UA, "content-type": "application/json" },
      body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, ...c }))),
      signal: AbortSignal.timeout(ms),
    });
    const out = (await res.json()) as { id: number; result?: T; error?: unknown }[];
    const byId = new Map((Array.isArray(out) ? out : []).map((r) => [r.id, r.error ? null : r.result ?? null]));
    return calls.map((_, i) => byId.get(i) ?? null);
  } catch {
    return calls.map(() => null);
  }
}

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ZERO_TOPIC = /^0x0{64}$/;

/** Decode an ABI-encoded string return value (or a bytes32 one). */
function abiString(hex?: string | null): string | undefined {
  if (!hex || hex === "0x") return undefined;
  const h = hex.slice(2);
  try {
    if (h.length >= 128) {
      const len = parseInt(h.slice(64, 128), 16);
      if (len > 0 && len < 200) return Buffer.from(h.slice(128, 128 + len * 2), "hex").toString("utf8");
    }
    return Buffer.from(h.slice(0, 64), "hex").toString("utf8").replace(/\0+$/, "") || undefined;
  } catch {
    return undefined;
  }
}

interface Tx { hash: string; to?: string; from?: string; input?: string; contractAddress?: string; timeStamp?: string; isError?: string }
interface DsPair {
  baseToken: { address: string; symbol: string; name: string };
  priceUsd?: string; liquidity?: { usd?: number }; volume?: { h24?: number }; marketCap?: number; fdv?: number;
  pairCreatedAt?: number; url: string; info?: { imageUrl?: string };
}

export type LaunchStatus = "active" | "quiet" | "dead" | "no-market";
export interface Launch {
  address: string;
  symbol?: string;
  name?: string;
  createdAt?: string;
  via: "launchpad" | "direct";
  status: LaunchStatus;
  liquidityUsd?: number;
  volume24h?: number;
  marketCap?: number;
  chartUrl?: string;
  imageUrl?: string;
}
export interface DeployerReport {
  address: string;
  /** tokens found (most recent first, capped at `limit`) */
  launches: Launch[];
  /** total launches seen in the wallet's history (may exceed launches.length) */
  totalLaunches: number;
  counts: Record<LaunchStatus, number>;
  last24h: number;
  last7d: number;
  firstSeen?: string;
  /** dead + no-market, among launches older than a day */
  deadRate?: number;
  rating: "clean" | "new" | "mixed" | "serial" | "serial-dead";
  summary: string;
  explorerUrl: string;
}

const cache = new Map<string, { at: number; data: DeployerReport }>();

/** How a launch is doing today. A brand-new token gets a day before it can count as dead. */
function statusOf(p: DsPair | undefined, createdAt?: string): LaunchStatus {
  if (!p) {
    const young = createdAt && Date.now() - Date.parse(createdAt) < DAY;
    return young ? "quiet" : "no-market";
  }
  const liq = p.liquidity?.usd ?? 0, vol = p.volume?.h24 ?? 0;
  const young = createdAt && Date.now() - Date.parse(createdAt) < DAY;
  if (liq >= 1000 && vol >= 100) return "active";
  if (young || liq >= 1000) return "quiet";
  return "dead";
}

async function mapLimit<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/**
 * Accepts a deployer wallet or a token address. For a token, its creator is looked up first.
 * Returns the history plus the token it started from (if any).
 */
export async function deployerFor(address: string, opts: { limit?: number } = {}): Promise<DeployerReport & { fromToken?: string }> {
  const a = address.toLowerCase();
  const created = await explorer<{ contractCreator?: string; contractFactory?: string }[]>(
    { module: "contract", action: "getcontractcreation", contractaddresses: a });
  const creator = created?.[0]?.contractCreator?.toLowerCase();
  if (creator) return { ...(await deployerHistory(creator, opts)), fromToken: a };
  return deployerHistory(a, opts);
}

/**
 * The wallet's transactions, newest first. A failed read must never look like "no launches", so this
 * retries with a smaller page and throws if the explorer still won't answer.
 */
async function walletTxs(addr: string): Promise<Tx[]> {
  let why = "no response";
  for (const offset of ["1000", "300", "100"]) {
    try {
      const res = await fetch(`${ELYSIUM.explorerApi}?${new URLSearchParams({ module: "account", action: "txlist", address: addr, sort: "desc", page: "1", offset })}`,
        { headers: UA, signal: AbortSignal.timeout(12_000) });
      if (!res.ok) { why = `HTTP ${res.status}`; continue; }
      const d = (await res.json()) as { status?: string; message?: string; result?: Tx[] | string };
      if (Array.isArray(d.result)) return d.result; // status "0" with [] = a wallet with no transactions
      why = String(d.result ?? d.message ?? "bad response");
    } catch (e) {
      why = (e as Error).message;
    }
    await sleep(600);
  }
  throw new Error(`Elysium explorer did not return this wallet's transactions (${why}).`);
}

export async function deployerHistory(address: string, opts: { limit?: number } = {}): Promise<DeployerReport> {
  const addr = address.toLowerCase();
  const limit = opts.limit ?? 40;
  const key = `${addr}:${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.data;

  const txs = await walletTxs(addr);
  const creations = txs.filter((t) => t.isError !== "1" && t.from?.toLowerCase() === addr && (
    (t.to?.toLowerCase() === LAUNCHPAD_FACTORY && t.input?.startsWith(CREATE_SELECTOR)) || (!t.to && t.contractAddress)
  ));
  // Serial launchers can have hundreds of tokens: look at the newest half, plus an even sample of launches
  // older than a day (those are the ones that tell us how this wallet's tokens usually end).
  const ageOf = (t: Tx) => Date.now() - Number(t.timeStamp) * 1000;
  const newest = creations.slice(0, Math.ceil(limit / 2));
  const older = creations.filter((t) => !newest.includes(t) && ageOf(t) >= DAY);
  const room = limit - newest.length;
  const step = older.length / Math.max(room, 1);
  const sampled = older.length <= room ? older : Array.from({ length: room }, (_, i) => older[Math.floor(i * step)]);
  const recent = [...newest, ...sampled];

  // Resolve the token each creation produced (direct deploys carry it already).
  // Launchpad creations: the new token is the contract that mints its supply (Transfer from 0x0) in that
  // transaction's receipt — one RPC batch for all of them.
  const receipts = await rpcBatch<{ logs?: { address: string; topics: string[] }[] }>(
    recent.map((t) => ({ method: "eth_getTransactionReceipt", params: [t.hash] })));
  const resolved: ({ address: string; createdAt?: string; via: "launchpad" | "direct" } | null)[] = recent.map((t, i) => {
    const createdAt = t.timeStamp ? new Date(Number(t.timeStamp) * 1000).toISOString() : undefined;
    if (!t.to && t.contractAddress) return { address: t.contractAddress.toLowerCase(), createdAt, via: "direct" as const };
    const mint = receipts[i]?.logs?.find((l) => l.topics[0] === TRANSFER && ZERO_TOPIC.test(l.topics[1] ?? "") && l.address.toLowerCase() !== LAUNCHPAD_FACTORY);
    return mint ? { address: mint.address.toLowerCase(), createdAt, via: "launchpad" as const } : null;
  });
  // Fallback for receipts the node didn't return: the explorer's internal-tx view, a few at a time.
  await mapLimit(recent.map((t, i) => [t, i] as const).filter(([, i]) => !resolved[i] && !receipts[i]).slice(0, 12), 2, async ([t, i]) => {
    const internal = await explorer<{ type?: string; contractAddress?: string }[]>({ module: "account", action: "txlistinternal", txhash: t.hash });
    const c = internal?.find((x) => x.type?.startsWith("create") && x.contractAddress);
    if (c) resolved[i] = { address: c.contractAddress!.toLowerCase(), createdAt: t.timeStamp ? new Date(Number(t.timeStamp) * 1000).toISOString() : undefined, via: "launchpad" };
  });
  const found = resolved.filter((x): x is NonNullable<typeof x> => !!x);

  // Market state for each token, 30 at a time.
  const best = new Map<string, DsPair>();
  for (let i = 0; i < found.length; i += 30) {
    try {
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/${ELYSIUM.slug}/${found.slice(i, i + 30).map((f) => f.address).join(",")}`,
        { headers: UA, signal: AbortSignal.timeout(10_000) });
      const pairs = res.ok ? ((await res.json()) as DsPair[]) : [];
      for (const p of Array.isArray(pairs) ? pairs : []) {
        const a = p.baseToken.address.toLowerCase();
        const cur = best.get(a);
        if (!cur || (p.liquidity?.usd ?? 0) > (cur.liquidity?.usd ?? 0)) best.set(a, p);
      }
    } catch { /* market data is best-effort */ }
  }

  const launches: Launch[] = found.map((f) => {
    const p = best.get(f.address);
    return {
      address: f.address, createdAt: f.createdAt, via: f.via,
      symbol: p?.baseToken.symbol, name: p?.baseToken.name,
      status: statusOf(p, f.createdAt),
      liquidityUsd: p?.liquidity?.usd, volume24h: p?.volume?.h24, marketCap: p?.marketCap ?? p?.fdv,
      chartUrl: p?.url, imageUrl: p?.info?.imageUrl,
    };
  });

  // Tokens with no market at all still deserve a name: symbol() straight from the contracts.
  const unnamed = launches.filter((l) => !l.symbol);
  const syms = await rpcBatch<string>(unnamed.map((l) => ({ method: "eth_call", params: [{ to: l.address, data: "0x95d89b41" }, "latest"] }))); // symbol()
  unnamed.forEach((l, i) => { l.symbol = abiString(syms[i]); });

  const counts: Record<LaunchStatus, number> = { active: 0, quiet: 0, dead: 0, "no-market": 0 };
  for (const l of launches) counts[l.status]++;
  const ts = creations.map((t) => Number(t.timeStamp) * 1000).filter(Boolean);
  const last24h = ts.filter((t) => Date.now() - t < DAY).length;
  const last7d = ts.filter((t) => Date.now() - t < 7 * DAY).length;
  const mature = launches.filter((l) => l.createdAt && Date.now() - Date.parse(l.createdAt) >= DAY);
  const deadMature = mature.filter((l) => l.status === "dead" || l.status === "no-market").length;
  const deadRate = mature.length ? deadMature / mature.length : undefined;
  const total = creations.length;

  let rating: DeployerReport["rating"];
  if (total <= 1) rating = "new";
  else if (total >= 5 && (deadRate ?? 0) >= 0.7 && mature.length >= 3) rating = "serial-dead";
  else if (total >= 5 || last24h >= 3) rating = "serial";
  else if ((deadRate ?? 0) >= 0.5 && mature.length >= 2) rating = "mixed";
  else rating = "clean";

  const deadText = mature.length ? `${deadMature} of ${mature.length} older than a day are dead or never traded` : "none older than a day yet";
  const summary = total === 0
    ? "No token launches found from this wallet."
    : total === 1
      ? "This is the only token this wallet has launched."
      : `Launched ${total} tokens${last7d ? ` (${last7d} in the last 7 days${last24h ? `, ${last24h} in 24h` : ""})` : ""}; ${deadText}.`;

  const data: DeployerReport = {
    address: addr, launches, totalLaunches: total, counts, last24h, last7d,
    firstSeen: ts.length ? new Date(Math.min(...ts)).toISOString() : undefined,
    deadRate, rating, summary,
    explorerUrl: `${ELYSIUM.explorerUrl}/address/${addr}`,
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}
