import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { detectAddresses, formatReport, lookupToken } from "../crypto/token.js";
import { elysiumSignals, robinhoodSignals, type SignalsResult } from "../crypto/signals.js";
import { rwaOverview } from "../crypto/rwa.js";
import { deployerFor } from "../crypto/deployer.js";
import { stockBoard } from "../crypto/robinhood.js";
import { fail, safe, text } from "../util.js";

export function registerCryptoTools(server: McpServer) {
  server.registerTool(
    "token_info",
    {
      title: "Token info by CA",
      description:
        "Look up a crypto token by contract address (CA). Base and other EVM chains get honeypot and buy/sell tax checks, owner " +
        "powers, LP locks and holder concentration (GoPlus). On Robinhood Chain (chain 4663): official Stock Tokens, WETH and " +
        "USDG checked against Robinhood's own registry, copies flagged, Stock Token prices compared with the real share. Elysium " +
        "(chain 99901) is read in depth too: holders split into wallets vs liquidity pools, deployer and its track record, " +
        "owner status, verified source. Also Solana (incl. pump.fun) and other EVM chains. " +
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

  const signalsText = (d: SignalsResult, chainName: string) => {
    const pct = (n?: number) => (n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`);
    const lines = [
      `${chainName} signals — ${d.windowSwaps} swaps across ${d.pools} pools in the last few minutes.`,
      "Market signals describe what the data shows right now; they are not predictions or advice.",
      "",
    ];
    d.items.forEach((t, i) => {
      lines.push(`${i + 1}. $${t.symbol} (${t.name}) — ${t.verdict.toUpperCase()} risk · rug patterns ${t.rug.hits}/${t.rug.total}`);
      lines.push(`   5m ${pct(t.change.m5)} · 1h ${pct(t.change.h1)} · 1h vol $${Math.round(t.volume.h1 ?? 0).toLocaleString("en-US")} · liquidity $${Math.round(t.liquidityUsd ?? 0).toLocaleString("en-US")} · ${t.swapsRecent} recent swaps`);
      if (t.signals.length) lines.push(`   Signals: ${t.signals.map((x) => x.text).join("; ")}`);
      const hits = t.rug.patterns.filter((p) => p.hit).map((p) => p.label);
      if (hits.length) lines.push(`   Rug patterns: ${hits.join("; ")}`);
      lines.push(`   CA: ${t.address}`);
    });
    lines.push("", "Full scans: https://www.lynoagent.com/agent?ca=<address> · Live board: https://www.lynoagent.com/signals");
    return lines.join("\n");
  };

  server.registerTool(
    "robinhood_signals",
    {
      title: "Robinhood Chain market signals",
      description:
        "What is moving on Robinhood Chain right now, read from the chain (not a price prediction): the most-swapped " +
        "Uniswap v2/v3/v4 pools of the last few minutes (official Robinhood Stock Tokens left out), each with price change, " +
        "volume spikes, buy/sell pressure, liquidity, a Lyno risk verdict and a check against six rug-risk patterns. " +
        "Use it for 'what's hot on Robinhood Chain?' or 'which new tokens show warning signs?'.",
      inputSchema: {
        limit: z.number().int().min(1).max(20).default(10).describe("How many tokens to return"),
        format: z.enum(["text", "json"]).default("text"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ limit, format }) => {
      const d = await robinhoodSignals(limit);
      return text(format === "json" ? JSON.stringify(d, null, 2) : signalsText(d, "Robinhood Chain"));
    }),
  );

  server.registerTool(
    "elysium_signals",
    {
      title: "Elysium market signals",
      description:
        "What is moving on Elysium right now, read from the chain (not a price prediction): the most-swapped " +
        "Uniswap v4 pools of the last few minutes, each with price change (5m/1h), volume spikes, buy/sell pressure, " +
        "liquidity, a Lyno risk verdict and a check against six rug-risk patterns.",
      inputSchema: {
        limit: z.number().int().min(1).max(20).default(10).describe("How many tokens to return"),
        format: z.enum(["text", "json"]).default("text"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ limit, format }) => {
      const d = await elysiumSignals(limit);
      return text(format === "json" ? JSON.stringify(d, null, 2) : signalsText(d, "Elysium"));
    }),
  );

  server.registerTool(
    "elysium_rwa",
    {
      title: "Elysium stablecoins & RWAs",
      description:
        "Stablecoins and real-world assets (RWA) on Elysium: a live peg monitor (USDC vs $1, WHYPE and kHYPE vs HYPE), " +
        "Lyno's list of verified Elysium assets and how each is verified, copycats spotted among recent launchpad tokens " +
        "(tokens borrowing stablecoin/RWA/major names or lookalike letters) and the tokenized RWAs Lyno is watching for. " +
        "Use it for questions like 'is USDC on Elysium holding its peg?' or 'is this USDC real?'.",
      inputSchema: { format: z.enum(["text", "json"]).default("text") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ format }) => {
      const d = await rwaOverview();
      if (format === "json") return text(JSON.stringify(d, null, 2));
      const pct = (n?: number) => (n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);
      const lines = [`Elysium stablecoins & RWAs${d.hypeUsd ? ` — HYPE reference $${d.hypeUsd.toFixed(2)}` : ""}`, "", "Peg monitor:"];
      for (const r of d.pegs) {
        const val = r.ratio === undefined ? "no price" : r.peg === "USD" ? `$${r.ratio.toFixed(4)}` : `${r.ratio.toFixed(4)} HYPE`;
        lines.push(`- ${r.symbol}: ${val} (${pct(r.deviationPct)} vs 1 ${r.peg}) — ${r.status.toUpperCase()} · ${r.address}`);
      }
      lines.push("", "Verified Elysium assets:");
      for (const a of d.registry) lines.push(`- ${a.symbol} (${a.name}, ${a.kind}) — ${a.verifiedBy} · ${a.address}`);
      lines.push(
        "",
        d.liveRwas.length
          ? `Tokenized RWAs live: ${d.liveRwas.map((a) => a.symbol).join(", ")}`
          : `Tokenized RWAs live on Elysium: none yet. Watching for: ${d.watchlist.map((w) => `${w.symbol} (${w.issuer})`).join(", ")}. Any token using these names today is not the real asset.`,
      );
      lines.push("", d.copycats.length ? `Copycats spotted in recent launches (${d.copycats.length}):` : "No copycats spotted in recent launches.");
      for (const c of d.copycats.slice(0, 15)) lines.push(`- $${c.symbol} "${c.name}" — copies ${c.copies} · ${c.address}`);
      lines.push("", "Full board: https://www.lynoagent.com/rwa · Not financial advice.");
      return text(lines.join("\n"));
    }),
  );

  server.registerTool(
    "deployer_history",
    {
      title: "Elysium deployer track record",
      description:
        "Reputation of the wallet behind a token on Elysium: how many tokens it has launched (launchpad or direct deploy), " +
        "how fast, and what became of them (active, quiet, dead, never traded). Accepts the deployer wallet or any token " +
        "address (its deployer is looked up). Serial launchers whose older tokens are mostly dead are a strong rug signal.",
      inputSchema: {
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/).describe("Deployer wallet or token contract address on Elysium"),
        format: z.enum(["text", "json"]).default("text"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ address, format }) => {
      const d = await deployerFor(address, { limit: 40 });
      if (format === "json") return text(JSON.stringify(d, null, 2));
      const RATING = { clean: "CLEAN", new: "FIRST LAUNCH", mixed: "MIXED", serial: "SERIAL LAUNCHER", "serial-dead": "SERIAL LAUNCHER · MOSTLY DEAD" };
      const lines = [
        `Deployer ${d.address}${d.fromToken ? ` (deployer of ${d.fromToken})` : ""}`,
        `Rating: ${RATING[d.rating]} — ${d.summary}`,
        `Sampled ${d.launches.length} of ${d.totalLaunches} launches: ${d.counts.active} active · ${d.counts.quiet} quiet · ${d.counts.dead} dead · ${d.counts["no-market"]} never traded`,
        "",
      ];
      for (const l of d.launches.slice(0, 20)) {
        lines.push(`- $${l.symbol ?? "?"} ${l.name ? `(${l.name}) ` : ""}— ${l.status.toUpperCase()}${l.liquidityUsd ? ` · liquidity $${Math.round(l.liquidityUsd).toLocaleString("en-US")}` : ""}${l.createdAt ? ` · ${l.createdAt.slice(0, 10)}` : ""} · ${l.address}`);
      }
      lines.push("", `Full history: https://www.lynoagent.com/deployer?address=${d.address} · Not financial advice.`);
      return text(lines.join("\n"));
    }),
  );

  server.registerTool(
    "robinhood_stocks",
    {
      title: "Robinhood Chain Stock Tokens",
      description:
        "Robinhood Stock Tokens on Robinhood Chain (chain 4663): the most-traded official tokens (TSLA, NVDA, AAPL, SPY, QQQ…) " +
        "with their official contract from Robinhood's asset registry, on-chain price vs Robinhood's reference quote for the " +
        "underlying share, liquidity, and copies spotted on DexScreener (same ticker or 'Robinhood' name, different contract). " +
        "Use it for 'is this TSLA token real?' or 'is NVDA on Robinhood Chain trading in line with the stock?'.",
      inputSchema: { format: z.enum(["text", "json"]).default("text") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safe(async ({ format }) => {
      const d = await stockBoard();
      if (format === "json") return text(JSON.stringify(d, null, 2));
      const lines = [`Robinhood Stock Tokens — ${d.total} official tokens on Robinhood Chain (Robinhood's asset registry).`, "", "Most traded:"];
      for (const r of d.readings) {
        const p = r.priceUsd !== undefined ? `$${r.priceUsd.toFixed(2)}` : "no pool";
        const ref = r.referenceUsd !== undefined ? ` vs reference $${r.referenceUsd.toFixed(2)}${r.premiumPct !== undefined ? ` (${r.premiumPct > 0 ? "+" : ""}${r.premiumPct.toFixed(2)}%)` : ""}` : "";
        lines.push(`- ${r.symbol} (${r.name}): ${p}${ref} — ${r.status.toUpperCase()} · official ${r.address}`);
      }
      lines.push("", d.copies.length ? `Copies spotted (${d.copies.length}) — not Robinhood Stock Tokens:` : "No copies spotted among the most-traded tickers.");
      for (const c of d.copies.slice(0, 15)) lines.push(`- $${c.symbol} "${c.name}" ${c.address} — copies ${c.copies} (real: ${c.realAddress})`);
      lines.push("", "Full board: https://www.lynoagent.com/rwa · Stock Tokens carry high risk and are restricted in some jurisdictions. Not financial advice.");
      return text(lines.join("\n"));
    }),
  );
}
