import type { IncomingMessage, ServerResponse } from "node:http";
import { elysiumFeed, robinhoodFeed, LAUNCHPAD_FACTORY } from "../server/src/crypto/feed.js";

// GET /api/feed?chain=robinhood|elysium → the newest tokens, each with a full Lyno scan.
// Robinhood Chain (default): every token that just got its first Uniswap pool, whatever launchpad it
// came from. Elysium: the launchpad factory's newest tokens. Edge-cached 2 min, served stale up to 10.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 12, 1), 20);
  const chain = url.searchParams.get("chain") === "elysium" ? "elysium" : "robinhood";
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const tokens = chain === "elysium" ? await elysiumFeed(limit) : await robinhoodFeed(limit);
    if (chain === "robinhood") lastRobinhood = { at: new Date().toISOString(), tokens };
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=120, stale-while-revalidate=600" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), chain, ...(chain === "elysium" ? { factory: LAUNCHPAD_FACTORY } : {}), tokens }));
  } catch (err) {
    console.error("[lyno] feed failed:", err);
    // The public Robinhood RPC rate-limits now and then: fall back to the last good list (up to 30 min old).
    if (chain === "robinhood" && lastRobinhood && Date.now() - Date.parse(lastRobinhood.at) < 30 * 60_000) {
      res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=15" });
      res.end(JSON.stringify({ updatedAt: lastRobinhood.at, chain, stale: true, tokens: lastRobinhood.tokens.slice(0, limit) }));
      return;
    }
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: `Couldn't read new ${chain === "elysium" ? "Elysium" : "Robinhood Chain"} tokens right now.`, detail: (err as Error).message?.slice(0, 160) }));
  }
}
let lastRobinhood: { at: string; tokens: unknown[] } | null = null;
