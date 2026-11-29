import type { IncomingMessage, ServerResponse } from "node:http";
import { deployerFor } from "../server/src/crypto/deployer.js";

// GET /api/deployer?address=<wallet or token> → every token that wallet launched on Elysium and how each one ended.
// A token address is resolved to its deployer first. Cached at the edge for 5 minutes.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
  const address = new URL(req.url ?? "/", "http://x").searchParams.get("address")?.trim() ?? "";
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    res.writeHead(400, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Pass ?address= with an Elysium wallet or token address (0x…)." }));
    return;
  }
  try {
    const d = await deployerFor(address, { limit: 40 });
    res.writeHead(200, { ...headers, "cache-control": "public, s-maxage=300, stale-while-revalidate=900" });
    res.end(JSON.stringify({ updatedAt: new Date().toISOString(), chain: "elysium", ...d }));
  } catch (err) {
    console.error("[lyno] deployer failed:", err);
    res.writeHead(502, { ...headers, "cache-control": "no-store" });
    res.end(JSON.stringify({ error: `Couldn't read this wallet's history on Elysium right now. ${(err as Error).message ?? ""}`.trim() }));
  }
}
