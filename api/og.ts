import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { ImageResponse } from "@vercel/og";
import { detectAddresses, lookupToken, type TokenReport } from "../server/src/crypto/token.js";
import { VERDICT_LABEL, holdersText, ownerText, priceText, topFlag, usd } from "../server/src/crypto/share.js";

// GET /api/og?ca=<address> → a 1200×630 PNG preview card for that token (used as og:image on /s/<ca>).
const asset = (f: string) => readFileSync(new URL(`./_og/${f}`, import.meta.url));
const FONTS = [
  { name: "Space Grotesk", data: asset("SpaceGrotesk-Bold.ttf"), weight: 700 as const, style: "normal" as const },
  { name: "JetBrains Mono", data: asset("JetBrainsMono-Medium.ttf"), weight: 500 as const, style: "normal" as const },
  { name: "JetBrains Mono", data: asset("JetBrainsMono-Bold.ttf"), weight: 700 as const, style: "normal" as const },
];
const LOGO = `data:image/png;base64,${asset("logo.png").toString("base64")}`;

const C = { bg: "#02060a", text: "#d8f6ff", muted: "#7fa6b4", cyan: "#22e5ff", green: "#19e6a0", line: "rgba(34,229,255,0.22)" };
const VERDICT_COLOR: Record<TokenReport["verdict"], { bg: string; fg: string }> = {
  low: { bg: "#19e6a0", fg: "#00170f" },
  medium: { bg: "#ffc94d", fg: "#1d1500" },
  high: { bg: "#ff4d6d", fg: "#ffffff" },
  unknown: { bg: "#1b2a33", fg: "#7fa6b4" },
};

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false)[]): Node => ({
  type,
  props: { style: { display: "flex", ...style }, children: children.filter(Boolean) },
});
const img = (src: string, style: Record<string, unknown>): Node => ({ type: "img", props: { src, style } });

function stat(label: string, value: string): Node {
  return h("div", { flexDirection: "column", padding: "16px 20px", border: `1.5px solid ${C.line}`, borderRadius: 14, background: "rgba(6,18,26,0.9)", flex: 1, minWidth: 0 },
    h("div", { fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 16, letterSpacing: 3, color: C.muted }, label),
    h("div", { fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 32, color: C.text, marginTop: 6 }, value),
  );
}

function card(t: TokenReport | null): Node {
  const found = !!t?.found;
  const sym = found ? `$${(t!.symbol ?? "?").replace(/^\$/, "")}` : "Token not found";
  const v = found ? t!.verdict : "unknown";
  const vc = VERDICT_COLOR[v];
  const flag = found ? topFlag(t!) : "";
  const owner = found ? ownerText(t!) : "";
  const symSize = sym.length > 10 ? 76 : sym.length > 7 ? 96 : 120;

  return h("div", {
    width: "100%", height: "100%", flexDirection: "column", justifyContent: "space-between", padding: "52px 60px",
    backgroundColor: C.bg,
    backgroundImage: "radial-gradient(circle at 86% 46%, rgba(34,229,255,0.16), rgba(2,6,10,0) 34%)",
    color: C.text, fontFamily: "Space Grotesk",
  },
    // header
    h("div", { alignItems: "center", justifyContent: "space-between" },
      h("div", { alignItems: "center" },
        img(LOGO, { width: 56, height: 56, borderRadius: 12 }),
        h("div", { marginLeft: 18, fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 24, letterSpacing: 8, color: C.text }, "LYNO", h("span", { color: C.cyan, marginLeft: 14 }, "SCAN")),
      ),
      h("div", { fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 20, letterSpacing: 4, color: C.green, padding: "8px 16px", border: `1.5px solid ${C.line}`, borderRadius: 999 },
        (found ? t!.chainName ?? t!.chain ?? "" : "").toUpperCase() || "—"),
    ),
    // body
    h("div", { alignItems: "center", justifyContent: "space-between" },
      h("div", { flexDirection: "column", width: 780 },
        h("div", { alignItems: "center" },
          h("div", { fontSize: symSize, lineHeight: 1, letterSpacing: -2, color: C.text }, sym),
          found && h("div", { marginLeft: 26, padding: "10px 20px", borderRadius: 12, background: vc.bg, color: vc.fg, fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 26, letterSpacing: 3 }, `${VERDICT_LABEL[v]} RISK`),
        ),
        found && h("div", { marginTop: 12, fontFamily: "JetBrains Mono", fontWeight: 500, fontSize: 24, color: C.muted }, `${(t!.name ?? "").slice(0, 40)}${owner ? `  ·  ${owner}` : ""}`),
        found && h("div", { marginTop: 30, gap: 14 },
          stat("PRICE", priceText(t!.priceUsd)),
          stat("MCAP", usd(t!.marketCap)),
          stat("LIQUIDITY", usd(t!.liquidityUsd)),
          stat("HOLDERS", holdersText(t!)),
        ),
        h("div", { marginTop: 26, alignItems: "flex-start", fontSize: 28, lineHeight: 1.25, color: v === "high" ? "#ff8da1" : v === "low" ? C.green : "#ffd27a" },
          h("div", { flexShrink: 0, width: 74, marginTop: 8, fontFamily: "JetBrains Mono", fontWeight: 700, fontSize: 18, letterSpacing: 3, color: C.muted }, found ? "FLAG" : "TIP"),
          h("div", { flex: 1 }, found ? (flag || "No red flags found by the automated checks") : "Check the contract address and try again"),
        ),
      ),
      img(LOGO, { width: 300, height: 300, borderRadius: 150, boxShadow: "0 0 80px rgba(34,229,255,0.35)" }),
    ),
    // footer
    h("div", { justifyContent: "space-between", fontFamily: "JetBrains Mono", fontWeight: 500, fontSize: 22, color: C.muted, borderTop: `1.5px solid ${C.line}`, paddingTop: 18 },
      h("div", { color: C.text }, "www.lynoagent.com"),
      h("div", {}, "Scanned by @Lyno_Agent · not financial advice"),
    ),
  );
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const ca = (url.searchParams.get("ca") ?? "").trim();
  let report: TokenReport | null = null;
  const found = detectAddresses(ca);
  if (found.length && found[0].address === ca) {
    try { report = await lookupToken(ca); } catch { report = null; }
  }
  try {
    const image = new ImageResponse(card(report) as never, { width: 1200, height: 630, fonts: FONTS });
    const png = Buffer.from(await image.arrayBuffer());
    res.writeHead(200, {
      "content-type": "image/png",
      "content-length": String(png.length),
      "cache-control": report?.found ? "public, s-maxage=300, stale-while-revalidate=3600" : "public, s-maxage=60",
    });
    res.end(png);
  } catch (err) {
    console.error("[lyno] og image failed:", err);
    res.writeHead(302, { location: "/assets/og-image.jpg", "cache-control": "no-store" });
    res.end();
  }
}
