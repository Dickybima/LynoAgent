import type { IncomingMessage, ServerResponse } from "node:http";
import { elysiumSignals } from "../server/src/crypto/signals.js";

// GET /api/signals → what's moving on Elysium right now: most-swapped pools, market signals and
// rug-risk patterns for each token. Cached at the edge for 60 s (served stale up to 5 min).
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 12, 1), 20);
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const d = await elysiumSignals(limit);
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), chain: "elysium", ...d }));
  } catch (err) {
    console.error("[lyno] signals failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Couldn't read Elysium market activity right now." }));
  }
}
