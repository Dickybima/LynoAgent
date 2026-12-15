import type { IncomingMessage, ServerResponse } from "node:http";
import { elysiumSignals, robinhoodSignals } from "../server/src/crypto/signals.js";

// GET /api/signals?chain=robinhood|elysium → what's moving right now: most-swapped pools, market signals
// and rug-risk patterns for each token. Robinhood Chain by default. Edge-cached 60 s (stale up to 5 min).
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 12, 1), 20);
  const chain = url.searchParams.get("chain") === "elysium" ? "elysium" : "robinhood";
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const d = chain === "elysium" ? await elysiumSignals(limit) : await robinhoodSignals(limit);
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), ...d }));
  } catch (err) {
    console.error("[lyno] signals failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: `Couldn't read ${chain === "elysium" ? "Elysium" : "Robinhood Chain"} market activity right now.`, detail: (err as Error).message?.slice(0, 160) }));
  }
}
