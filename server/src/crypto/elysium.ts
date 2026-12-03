/**
 * On-chain checks for EVM chains Lyno knows in depth: Robinhood Chain (primary) and Elysium.
 * Both run Blockscout explorers with the Etherscan-compatible API, plus a public JSON-RPC.
 * When a chain's explorer API isn't available, the checks fall back to what the RPC alone can tell.
 */

export interface ChainCfg {
  chainId: number;
  slug: string; // DexScreener chainId
  name: string;
  nativeSymbol: string;
  rpc: string;
  /** Etherscan-compatible API base; undefined = explorer data not available */
  explorerApi?: string;
  /** extra query params every explorer call needs (chain id, API key) */
  explorerParams?: Record<string, string>;
  explorerUrl: string;
}

/** Robinhood Chain: Arbitrum Orbit L2 by Robinhood, chain id 4663, gas token ETH. */
const BLOCKSCOUT_KEY = process.env.BLOCKSCOUT_API_KEY || "";
export const ROBINHOOD: ChainCfg = {
  chainId: 4663,
  slug: "robinhood",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  rpc: process.env.ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com",
  // Blockscout's hosted API needs a (free) key: https://dev.blockscout.com
  explorerApi: process.env.ROBINHOOD_EXPLORER_API || (BLOCKSCOUT_KEY ? "https://api.blockscout.com/v2/api" : undefined),
  explorerParams: BLOCKSCOUT_KEY ? { chain_id: "4663", apikey: BLOCKSCOUT_KEY } : {},
  explorerUrl: "https://robinhoodchain.blockscout.com",
};

/** Elysium: Kinetiq's Hyperliquid L2, chain id 99901, gas token HYPE. */
export const ELYSIUM: ChainCfg = {
  chainId: 99901,
  slug: "elysium",
  name: "Elysium",
  nativeSymbol: "HYPE",
  rpc: process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz",
  explorerApi: process.env.ELYSIUM_EXPLORER_API || "https://elysium.kinetiq.xyz/explorer/api",
  explorerUrl: "https://elysium.kinetiq.xyz/explorer",
};

export const CHAINS: Record<string, ChainCfg> = { robinhood: ROBINHOOD, elysium: ELYSIUM };

const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };
const BURN = /^0x0{40}$|^0x0{36}dead$|^0xdead0{36}$/i;

async function explorer<T>(params: Record<string, string>, timeoutMs = 8000, chain: ChainCfg = ELYSIUM): Promise<T | null> {
  if (!chain.explorerApi) return null;
  try {
    const url = `${chain.explorerApi}?${new URLSearchParams({ ...(chain.explorerParams ?? {}), ...params })}`;
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const data = (await res.json()) as { status?: string; result?: T };
    return data.status === "1" && data.result !== undefined ? data.result : null;
  } catch {
    return null;
  }
}

async function rpcBatch(calls: { method: string; params: unknown[] }[], timeoutMs = 8000, chain: ChainCfg = ELYSIUM): Promise<(string | null)[]> {
  if (!calls.length) return [];
  try {
    const res = await fetch(chain.rpc, {
      method: "POST",
      headers: { ...UA, "content-type": "application/json" },
      body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, ...c }))),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const out = (await res.json()) as { id: number; result?: string; error?: unknown }[];
    const byId = new Map(out.map((r) => [r.id, r.error ? null : r.result ?? null]));
    return calls.map((_, i) => byId.get(i) ?? null);
  } catch {
    return calls.map(() => null);
  }
}

interface TokenInfo {
  tokenName?: string; symbol?: string; divisor?: string; totalSupply?: string; tokenPriceUSD?: string;
  website?: string; twitter?: string; telegram?: string; discord?: string; image?: string; tokenType?: string;
}
interface SourceInfo { SourceCode?: string; ContractName?: string; Proxy?: string; Implementation?: string }
interface Creation { contractCreator?: string; contractFactory?: string; creationBytecode?: string; timestamp?: string }
interface Holder { TokenHolderAddress: string; TokenHolderQuantity: string }

export interface ElysiumHolder {
  address: string;
  percent: number;
  kind: "wallet" | "contract" | "liquidity" | "burn";
  label?: string;
}

export interface ElysiumReport {
  found: boolean;
  name?: string;
  symbol?: string;
  decimals?: number;
  totalSupply?: number;
  priceUsd?: number;
  imageUrl?: string;
  socials: { label: string; url: string }[];
  verified?: boolean;
  contractName?: string;
  isClone?: boolean;
  implementation?: string;
  implementationVerified?: boolean;
  proxy?: boolean;
  owner?: string | null; // null = no owner() function
  ownerRenounced?: boolean;
  creator?: string;
  factory?: string;
  createdAt?: string;
  holderCount?: number;
  holderCountCapped?: boolean;
  topHolders: ElysiumHolder[];
  top10WalletPercent?: number;
  liquidityPercent?: number;
  burnedPercent?: number;
  creatorPercent?: number;
  sourceFlags: string[];
  explorerUrl: string;
  /** false when only RPC data was available (no explorer API for this chain right now) */
  explorerData: boolean;
}

/** Extract the implementation address from an EIP-1167 minimal-proxy creation bytecode. */
function cloneImplementation(bytecode?: string): string | undefined {
  const m = bytecode?.toLowerCase().match(/363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91/);
  return m ? `0x${m[1]}` : undefined;
}

/** Look for owner-controlled powers in verified source. */
function scanSource(src: string): string[] {
  const flags: string[] = [];
  const has = (re: RegExp) => re.test(src);
  if (has(/function\s+mint\w*\s*\(/i)) flags.push("Has a mint function");
  if (has(/function\s+\w*(blacklist|blocklist|setBot|addBot)\w*\s*\(/i)) flags.push("Can blacklist wallets");
  if (has(/function\s+\w*(setFee|setTax|updateFee|setBuyFee|setSellFee|setSwapFee)\w*\s*\(/i)) flags.push("Owner can change taxes/fees");
  if (has(/function\s+\w*pause\w*\s*\(/i)) flags.push("Transfers can be paused");
  if (has(/function\s+\w*(setMaxTx|setMaxWallet|setMaxTransaction)\w*\s*\(/i)) flags.push("Owner can change max tx / wallet limits");
  if (has(/selfdestruct\s*\(/)) flags.push("Contains selfdestruct");
  return flags;
}

/** Decode an ABI string (or bytes32) return value. */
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

const EIP1967_IMPL = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

export const lookupElysium = (address: string) => lookupChain(ELYSIUM, address);

export async function lookupChain(chain: ChainCfg, address: string): Promise<ElysiumReport> {
  const report: ElysiumReport = {
    found: false, socials: [], topHolders: [], sourceFlags: [],
    explorerUrl: `${chain.explorerUrl}/token/${address}`,
    explorerData: !!chain.explorerApi,
  };
  const ex = <T,>(params: Record<string, string>, ms = 8000) => explorer<T>(params, ms, chain);

  const [infoArr, srcArr, creationArr, holders, rpc] = await Promise.all([
    ex<TokenInfo[]>({ module: "token", action: "tokeninfo", contractaddress: address }),
    ex<SourceInfo[]>({ module: "contract", action: "getsourcecode", address }),
    ex<Creation[]>({ module: "contract", action: "getcontractcreation", contractaddresses: address }),
    ex<Holder[]>({ module: "token", action: "tokenholderlist", contractaddress: address, page: "1", offset: "1000" }, 10_000),
    rpcBatch([
      { method: "eth_call", params: [{ to: address, data: "0x8da5da5b" }, "latest"] }, // owner()
      { method: "eth_call", params: [{ to: address, data: "0x06fdde03" }, "latest"] }, // name()
      { method: "eth_call", params: [{ to: address, data: "0x95d89b41" }, "latest"] }, // symbol()
      { method: "eth_call", params: [{ to: address, data: "0x313ce567" }, "latest"] }, // decimals()
      { method: "eth_call", params: [{ to: address, data: "0x18160ddd" }, "latest"] }, // totalSupply()
      { method: "eth_getCode", params: [address, "latest"] },
      { method: "eth_getStorageAt", params: [address, EIP1967_IMPL, "latest"] },
    ], 8000, chain),
  ]);
  const ownerRes = [rpc[0]];
  report.explorerData = !!(infoArr || srcArr || creationArr || holders);

  // Without explorer data, build the basics from the contract itself.
  let info = infoArr?.[0];
  if (!info?.symbol && !info?.tokenName) {
    const sym = abiString(rpc[2]);
    if (!sym) return report;
    const dec = rpc[3] && rpc[3] !== "0x" ? Number(BigInt(rpc[3])) : 18;
    info = { tokenName: abiString(rpc[1]), symbol: sym, divisor: String(dec), totalSupply: rpc[4] && rpc[4] !== "0x" ? BigInt(rpc[4]).toString() : undefined };
    const code = rpc[5] ?? "";
    const impl = cloneImplementation(code.replace(/^0x/, "0x3d602d80600a3d3981f3"));
    if (impl) { report.isClone = true; report.implementation = impl; }
    const slot = rpc[6];
    if (slot && /[1-9a-f]/i.test(slot.slice(2))) report.proxy = true;
  }
  report.found = true;
  report.name = info.tokenName;
  report.symbol = info.symbol;
  report.decimals = Number(info.divisor ?? 18);
  const scale = 10 ** (report.decimals || 18);
  const supplyRaw = Number(info.totalSupply ?? 0);
  report.totalSupply = supplyRaw / scale;
  const price = parseFloat(info.tokenPriceUSD ?? "");
  if (Number.isFinite(price) && price > 0) report.priceUsd = price;
  if (info.image) report.imageUrl = info.image;
  for (const [k, label] of [["website", "Website"], ["twitter", "Twitter"], ["telegram", "Telegram"], ["discord", "Discord"]] as const) {
    const v = info[k];
    if (v) report.socials.push({ label, url: v });
  }

  // Contract source / proxy
  const src = srcArr?.[0];
  if (src) {
    report.verified = !!src.SourceCode;
    report.contractName = src.ContractName || undefined;
    report.proxy = src.Proxy === "1";
    if (src.SourceCode) report.sourceFlags.push(...scanSource(src.SourceCode));
  }

  // Creation: creator, factory, clone implementation
  const creation = creationArr?.[0];
  if (creation) {
    report.creator = creation.contractCreator;
    report.factory = creation.contractFactory || undefined;
    if (creation.timestamp) report.createdAt = new Date(Number(creation.timestamp) * 1000).toISOString();
    const impl = cloneImplementation(creation.creationBytecode);
    if (impl) {
      report.isClone = true;
      report.implementation = impl;
      const implSrc = (await ex<SourceInfo[]>({ module: "contract", action: "getsourcecode", address: impl }))?.[0];
      report.implementationVerified = !!implSrc?.SourceCode;
      if (implSrc?.SourceCode) report.sourceFlags.push(...scanSource(implSrc.SourceCode));
    }
  }

  // owner()
  const ownerHex = ownerRes[0];
  if (ownerHex && ownerHex.length >= 66) {
    const owner = `0x${ownerHex.slice(-40)}`;
    report.owner = owner;
    report.ownerRenounced = BURN.test(owner);
  } else {
    report.owner = null; // no Ownable owner() — nobody holds admin rights through it
  }

  // Holders: classify the top ones as wallet / contract / liquidity / burn
  if (holders?.length && supplyRaw > 0) {
    report.holderCount = holders.length;
    report.holderCountCapped = holders.length >= 1000;
    const top = holders.slice(0, 20);
    const codes = await rpcBatch(top.map((h) => ({ method: "eth_getCode", params: [h.TokenHolderAddress, "latest"] })), 8000, chain);
    const contracts = top.filter((_, i) => {
      const c = codes[i];
      return c && c !== "0x" && !c.toLowerCase().startsWith("0xef0100"); // 0xef0100… = EIP-7702 delegated wallet
    });
    const names = await Promise.all(
      contracts.slice(0, 6).map(async (h) => {
        const s = (await ex<SourceInfo[]>({ module: "contract", action: "getsourcecode", address: h.TokenHolderAddress }))?.[0];
        return [h.TokenHolderAddress.toLowerCase(), s?.ContractName || ""] as const;
      }),
    );
    const nameOf = new Map(names);
    const contractSet = new Set(contracts.map((h) => h.TokenHolderAddress.toLowerCase()));

    report.topHolders = top.map((h) => {
      const addr = h.TokenHolderAddress.toLowerCase();
      const percent = (Number(h.TokenHolderQuantity) / supplyRaw) * 100;
      const label = nameOf.get(addr) || undefined;
      let kind: ElysiumHolder["kind"] = "wallet";
      if (BURN.test(addr)) kind = "burn";
      else if (label && /poolmanager|pair|pool|vault|locker|bondingcurve|launch/i.test(label)) kind = "liquidity";
      else if (contractSet.has(addr)) kind = "contract";
      return { address: h.TokenHolderAddress, percent, kind, label };
    });
    const wallets = report.topHolders.filter((h) => h.kind === "wallet");
    report.top10WalletPercent = wallets.slice(0, 10).reduce((s, h) => s + h.percent, 0);
    report.liquidityPercent = report.topHolders.filter((h) => h.kind === "liquidity").reduce((s, h) => s + h.percent, 0);
    report.burnedPercent = report.topHolders.filter((h) => h.kind === "burn").reduce((s, h) => s + h.percent, 0);
    if (report.creator) {
      const c = holders.find((h) => h.TokenHolderAddress.toLowerCase() === report.creator!.toLowerCase());
      report.creatorPercent = c ? (Number(c.TokenHolderQuantity) / supplyRaw) * 100 : 0;
    }
  }

  // Dedupe flags (proxy + implementation may both match)
  report.sourceFlags = [...new Set(report.sourceFlags)];
  return report;
}
