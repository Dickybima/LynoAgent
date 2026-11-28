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
  // `v` is a cache-buster set by the Share button: X caches cards per URL for days, so each new
  // share (per hour) gets a fresh URL — and a fresh image with current numbers.
  const v = (url.searchParams.get("v") ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 12);
  const image = `${SITE}/api/og?ca=${encodeURIComponent(ca)}${v ? `&v=${v}` : ""}`;
  const shareUrl = `${SITE}/s/${encodeURIComponent(ca)}${v ? `?v=${v}` : ""}`;
  // Link-preview crawlers must stay on this page to read the card — no redirect for them.
  const isBot = /twitterbot|facebookexternalhit|facebot|telegrambot|discordbot|slackbot|linkedinbot|whatsapp|skypeuripreview|embedly|redditbot|applebot|googlebot|bingbot/i
    .test(String(req.headers["user-agent"] ?? ""));
  const redirect = isBot ? "" : `<meta http-equiv="refresh" content="0; url=${esc(target)}" />`;
  const redirectScript = isBot ? "" : `<script>location.replace(${JSON.stringify(target)});</script>`;
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}" />
<link rel="canonical" href="${SITE}${target}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Lyno" />
<meta property="og:url" content="${esc(shareUrl)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:alt" content="${esc(title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:site" content="@Lyno_Agent" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(image)}" />
${redirect}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#02060a;color:#d8f6ff;font:16px system-ui,sans-serif}a{color:#22e5ff}</style>
</head><body>
<p>Opening the full scan… <a href="${esc(target)}">continue</a></p>
${redirectScript}
</body></html>`;
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, s-maxage=300, stale-while-revalidate=3600",
    vary: "user-agent", // bots get the page without the redirect
  });
  res.end(html);
}
