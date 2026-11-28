import type { IncomingMessage, ServerResponse } from "node:http";
import { detectAddresses, lookupToken } from "../server/src/crypto/token.js";

// GET /api/token?ca=<address> → the same report the agent builds, as JSON.
// Cached at Vercel's edge for 60 s (served stale for up to 5 min while it refreshes).
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const ca = (url.searchParams.get("ca") ?? "").trim();
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };

  const found = detectAddresses(ca);
  if (!found.length || found[0].address !== ca) {
    res.writeHead(400, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Pass a single EVM (0x…) or Solana address as ?ca=" }));
    return;
  }
  try {
    const report = await lookupToken(ca);
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
    res.end(JSON.stringify(report));
  } catch (err) {
    console.error("[lyno] token lookup failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Lookup failed, try again shortly." }));
  }
}
