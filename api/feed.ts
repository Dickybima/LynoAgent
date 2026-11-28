import type { IncomingMessage, ServerResponse } from "node:http";
import { elysiumFeed, LAUNCHPAD_FACTORY } from "../server/src/crypto/feed.js";

// GET /api/feed → the newest Elysium launchpad tokens, each with a full Lyno scan.
// Scanning a dozen tokens takes a few seconds, so the result is cached at Vercel's edge
// for 2 minutes and served stale (while refreshing) for up to 10.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 12, 1), 20);
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const tokens = await elysiumFeed(limit);
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=120, stale-while-revalidate=600" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), chain: "elysium", factory: LAUNCHPAD_FACTORY, tokens }));
  } catch (err) {
    console.error("[lyno] feed failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Couldn't read new Elysium tokens right now." }));
  }
}
