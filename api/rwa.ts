import type { IncomingMessage, ServerResponse } from "node:http";
import { rwaOverview } from "../server/src/crypto/rwa.js";

// GET /api/rwa → stablecoins & real-world assets on Elysium: peg monitor, verified assets,
// copycats spotted among recent launches and the RWA watchlist. Cached at the edge for 2 min.
export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  try {
    const d = await rwaOverview();
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=120, stale-while-revalidate=600" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), chain: "elysium", ...d }));
  } catch (err) {
    console.error("[lyno] rwa failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Couldn't read Elysium stablecoins and RWAs right now." }));
  }
}
