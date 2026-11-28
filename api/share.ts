import type { IncomingMessage, ServerResponse } from "node:http";
import { detectAddresses, lookupToken } from "../server/src/crypto/token.js";
import { VERDICT_LABEL, shareSummary } from "../server/src/crypto/share.js";

// GET /s/<ca> (rewritten to /api/share?ca=<ca>)
// A tiny landing page that gives X / Telegram / Discord a token-specific preview card
// (title, description, /api/og image), then sends people straight to the full scan.
const SITE = "https://www.lynoagent.com";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const ca = (url.searchParams.get("ca") ?? "").trim();
  const valid = detectAddresses(ca);
  if (!valid.length || valid[0].address !== ca) {
    res.writeHead(302, { location: "/agent", "cache-control": "no-store" });
    res.end();
    return;
  }

  let title = "Token scan — Lyno";
  let desc = "Scan any Elysium token with Lyno: deployer, real holders, contract powers and a risk verdict.";
  try {
    const t = await lookupToken(ca);
    if (t.found) {
      const sym = `$${(t.symbol ?? "?").replace(/^\$/, "")}`;
      title = `${sym} on ${t.chainName ?? t.chain} — ${VERDICT_LABEL[t.verdict]} risk | Lyno`;
      desc = shareSummary(t);
    }
  } catch { /* fall back to the generic card */ }

  const target = `/agent?ca=${encodeURIComponent(ca)}`;
  const image = `${SITE}/api/og?ca=${encodeURIComponent(ca)}`;
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}" />
<link rel="canonical" href="${SITE}${target}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Lyno" />
<meta property="og:url" content="${SITE}/s/${esc(ca)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:site" content="@Lyno_Agent" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(image)}" />
<meta http-equiv="refresh" content="0; url=${esc(target)}" />
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#02060a;color:#d8f6ff;font:16px system-ui,sans-serif}a{color:#22e5ff}</style>
</head><body>
<p>Opening the full scan… <a href="${esc(target)}">continue</a></p>
<script>location.replace(${JSON.stringify(target)});</script>
</body></html>`;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "public, s-maxage=300, stale-while-revalidate=3600" });
  res.end(html);
}
