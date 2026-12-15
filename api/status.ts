import type { IncomingMessage, ServerResponse } from "node:http";
import { AGENT_VERSION } from "../server/src/config.js";
import { ELYSIUM, ROBINHOOD } from "../server/src/crypto/elysium.js";
import { createLynoServer } from "../server/src/server.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

// GET /api/status → live health of every dependency Lyno relies on.
const UA = { "user-agent": "LynoAgent/1.0 (+https://www.lynoagent.com)", accept: "application/json" };
const PROBE_TOKEN = "0xfF273B5eE754c4c017065DE3889Fa3eE06D69929"; // an Elysium token with a live pool
const RH_PROBE = "0x322F0929c4625eD5bAd873c95208D54E1c003b2d"; // TSLA Stock Token on Robinhood Chain

interface Check { id: string; name: string; group: string; ok: boolean; ms: number; detail?: string }

async function timed(id: string, name: string, group: string, fn: () => Promise<string | undefined>): Promise<Check> {
  const t = Date.now();
  try {
    const detail = await fn();
    return { id, name, group, ok: true, ms: Date.now() - t, detail };
  } catch (err) {
    return { id, name, group, ok: false, ms: Date.now() - t, detail: err instanceof Error ? err.message.slice(0, 140) : String(err) };
  }
}

async function getJson(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { ...UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<any>;
}

export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  const checks = await Promise.all([
    timed("mcp", "MCP server", "Lyno", async () => {
      // A real MCP round-trip: client → hosted Lyno server over an in-memory transport → tools/list.
      const server = createLynoServer({ mode: "hosted" });
      const client = new Client({ name: "lyno-status", version: AGENT_VERSION });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(a), client.connect(b)]);
      const { tools } = await client.listTools();
      await client.close();
      await server.close();
      if (!tools.length) throw new Error("no tools registered");
      return `${tools.length} tools`;
    }),
    timed("rh-rpc", "Robinhood Chain RPC", "Robinhood Chain", async () => {
      const r = await getJson(ROBINHOOD.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) });
      if (!r.result) throw new Error("no block number");
      // Which endpoint is in use (never the URL itself: provider URLs carry the API key).
      const via = process.env.ROBINHOOD_RPC_URL ? (/alchemy/i.test(process.env.ROBINHOOD_RPC_URL) ? "Alchemy" : "private RPC") : "public RPC";
      return `block ${parseInt(r.result, 16).toLocaleString("en-US")} · ${via}`;
    }),
    timed("rh-assets", "Robinhood asset registry", "Robinhood Chain", async () => {
      const r = await getJson("https://api.robinhood.com/rhj/assets");
      const n = (r.assets ?? []).filter((a: any) => (a.deployments ?? []).some((d: any) => d.chainId === ROBINHOOD.chainId)).length;
      if (!n) throw new Error("no Stock Tokens listed");
      return `${n} Stock Tokens`;
    }),
    timed("rpc", "Elysium RPC", "Elysium", async () => {
      const r = await getJson(ELYSIUM.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) });
      if (!r.result) throw new Error("no block number");
      return `block ${parseInt(r.result, 16).toLocaleString("en-US")}`;
    }),
    timed("explorer", "Elysium explorer", "Elysium", async () => {
      const r = await getJson(`${ELYSIUM.explorerApi}?module=token&action=tokeninfo&contractaddress=${PROBE_TOKEN}`);
      if (r.status !== "1") throw new Error(r.message || "bad response");
      return r.result?.[0]?.symbol ? `$${r.result[0].symbol} readable` : "ok";
    }),
    timed("dexscreener", "DexScreener", "Market data", async () => {
      const r = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${RH_PROBE}`);
      return `${(r.pairs ?? []).length} TSLA pair(s)`;
    }),
    timed("goplus", "GoPlus", "Security data", async () => {
      const r = await getJson("https://api.gopluslabs.io/api/v1/token_security/1?contract_addresses=0x6982508145454ce325ddbe47a25d4ec3d2311933");
      if (r.code !== 1) throw new Error(r.message || "bad response");
      return "ok";
    }),
    timed("rugcheck", "RugCheck", "Security data", async () => {
      await getJson("https://api.rugcheck.xyz/v1/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/report/summary");
      return "ok";
    }),
  ]);

  const critical = ["mcp", "rh-rpc", "rh-assets", "dexscreener"];
  const down = checks.filter((c) => !c.ok);
  const overall = down.length === 0 ? "operational" : down.some((c) => critical.includes(c.id)) ? "degraded" : "partial";
  res.writeHead(200, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "public, s-maxage=30, stale-while-revalidate=60",
  });
  res.end(JSON.stringify({ overall, version: AGENT_VERSION, checkedAt: new Date().toISOString(), checks }));
}
