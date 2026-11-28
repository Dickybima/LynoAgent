import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { detectAddresses, formatReport, lookupToken } from "../crypto/token.js";
import { elysiumSignals } from "../crypto/signals.js";
import { fail, safe, text } from "../util.js";

export function registerCryptoTools(server: McpServer) {
  server.registerTool(
    "token_info",
    {
      title: "Token info by CA",
      description:
        "Look up a crypto token by contract address (CA). Built for Elysium (Kinetiq's Hyperliquid L2, chain 99901): " +
        "addresses are checked on Elysium first (explorer + RPC: holders split into wallets vs liquidity pools, deployer, " +
        "launchpad factory, owner status, verified source), then on other EVM chains and Solana (incl. pump.fun). " +
        "Returns price, market cap, liquidity, volume, holders, security checks and a risk verdict. " +
        "Accepts a bare address or any text containing one (up to 3 addresses).",
      inputSchema: {
        address: z.string().min(32).describe("Contract address, or text that contains one or more addresses"),
        format: z.enum(["text", "json"]).default("text").describe("Readable report or raw JSON"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ address, format }) => {
      const found = detectAddresses(address).slice(0, 3);
      if (!found.length) return fail("No EVM (0x…) or Solana contract address found in the input.");
      const reports = await Promise.all(found.map((a) => lookupToken(a.address)));
      if (format === "json") return text(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2));
      return text(reports.map(formatReport).join("\n\n---\n\n"));
    }),
  );

  server.registerTool(
    "elysium_signals",
    {
      title: "Elysium market signals",
      description:
        "What is moving on Elysium right now, read from the chain (not a price prediction): the most-swapped " +
        "Uniswap v4 pools of the last few minutes, each with price change (5m/1h), volume spikes, buy/sell pressure, " +
        "liquidity, a Lyno risk verdict and a check against six rug-risk patterns. Use it to answer questions like " +
        "'what's hot on Elysium?' or 'which new tokens show warning signs?'.",
      inputSchema: {
        limit: z.number().int().min(1).max(20).default(10).describe("How many tokens to return"),
        format: z.enum(["text", "json"]).default("text"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ limit, format }) => {
      const d = await elysiumSignals(limit);
      if (format === "json") return text(JSON.stringify(d, null, 2));
      const pct = (n?: number) => (n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`);
      const lines = [
        `Elysium signals — ${d.windowSwaps} swaps across ${d.pools} pools in the last few minutes.`,
        "Market signals describe what the data shows right now; they are not predictions or advice.",
        "",
      ];
      d.items.forEach((t, i) => {
        lines.push(`${i + 1}. $${t.symbol} (${t.name}) — ${t.verdict.toUpperCase()} risk · rug patterns ${t.rug.hits}/${t.rug.total}`);
        lines.push(`   5m ${pct(t.change.m5)} · 1h ${pct(t.change.h1)} · 1h vol $${Math.round(t.volume.h1 ?? 0).toLocaleString("en-US")} · liquidity $${Math.round(t.liquidityUsd ?? 0).toLocaleString("en-US")} · ${t.swapsRecent} recent swaps`);
        if (t.signals.length) lines.push(`   Signals: ${t.signals.map((s) => s.text).join("; ")}`);
        const hits = t.rug.patterns.filter((p) => p.hit).map((p) => p.label);
        if (hits.length) lines.push(`   Rug patterns: ${hits.join("; ")}`);
        lines.push(`   CA: ${t.address}`);
      });
      lines.push("", "Full scans: https://www.lynoagent.com/agent?ca=<address> · Live board: https://www.lynoagent.com/signals");
      return text(lines.join("\n"));
    }),
  );
}
