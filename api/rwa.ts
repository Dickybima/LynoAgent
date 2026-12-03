import type { IncomingMessage, ServerResponse } from "node:http";
import { rwaOverview } from "../server/src/crypto/rwa.js";
import { stockBoard } from "../server/src/crypto/robinhood.js";

// GET /api/rwa → real-world assets: Robinhood Chain Stock Tokens (official vs copies, on-chain price vs
// Robinhood's reference) and Elysium stablecoins (peg monitor, verified assets, copycats). Cached for 2 min.
export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const [d, robinhood] = await Promise.all([rwaOverview(), stockBoard().catch(() => null)]);
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=120, stale-while-revalidate=600" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), robinhood, chain: "elysium", ...d }));
  } catch (err) {
    console.error("[lyno] rwa failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Couldn't read Elysium stablecoins and RWAs right now." }));
  }
}
