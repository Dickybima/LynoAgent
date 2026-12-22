// ─── Site settings ──────────────────────────────────────────────
// Fill these in once; the header and footer pick them up on every page.
// Empty values are hidden, so nothing placeholder-y shows on the site.
const SITE = {
  domain: "https://www.lynoagent.com", // canonical site URL — shown in endpoint boxes even when opened via *.vercel.app
  x: "Lyno_Agent", // X / Twitter handle without "@"
  email: "",    // contact email, e.g. "hello@lynoagent.com"
  token: "LYN0", // official ticker as written on-chain (with a zero) — shown on the token card and in the footer
  // Official $LYNO contracts, one per chain (multichain).
  // soon: true + empty ca = shown as "Coming soon" on the home card and in the footer.
  // When the Robinhood Chain token is live, paste its address in ca (and drop soon) — everything else follows.
  tokens: [
    { chain: "base", ca: "0x302B33fD729A16f035628FfD5B993500B3d2cCcc" },
    { chain: "robinhood", ca: "" },
    { chain: "elysium", ca: "" },
  ],
};

// Where each chain's tokens can be viewed
const CHAINS = {
  base: { name: "Base", explorer: "https://basescan.org/token/", dex: "https://dexscreener.com/base/" },
  solana: { name: "Solana", explorer: "https://solscan.io/token/", dex: "https://dexscreener.com/solana/" },
  robinhood: { name: "Robinhood Chain", explorer: "https://robinhoodchain.blockscout.com/token/", dex: "https://dexscreener.com/robinhood/" },
  elysium: { name: "Elysium", explorer: "https://elysium.kinetiq.xyz/explorer/token/", dex: "https://dexscreener.com/elysium/" },
};
const LYNO_TOKENS = (SITE.tokens || [])
  .filter((t) => CHAINS[t.chain] && (/^0x[a-fA-F0-9]{40}$/.test((t.ca || "").trim()) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test((t.ca || "").trim())))
  .map((t) => ({ ...t, ca: t.ca.trim(), ...CHAINS[t.chain] }));
// Chains $LYNO is coming to (no address yet)
const LYNO_SOON = (SITE.tokens || [])
  .filter((t) => t.soon && CHAINS[t.chain] && !LYNO_TOKENS.some((x) => x.chain === t.chain))
  .map((t) => ({ ...t, ca: "", ...CHAINS[t.chain] }));

// Mobile menu
const toggle = document.querySelector(".menu-toggle");
const menu = document.getElementById("menu");
if (toggle && menu) {
  toggle.addEventListener("click", () => {
    const open = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  });
}

// Dropdown groups in the top menu (hover on desktop, click/tap everywhere)
(() => {
  const groups = [...document.querySelectorAll(".nav .dd")];
  const closeAll = (except) =>
    groups.forEach((g) => {
      if (g === except) return;
      g.classList.remove("open");
      g.querySelector(".dd-btn").setAttribute("aria-expanded", "false");
    });
  groups.forEach((g) => {
    const btn = g.querySelector(".dd-btn");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = !g.classList.contains("open");
      closeAll(g);
      g.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
    });
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".nav .dd")) closeAll(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });

  // X icon links (footer): follow SITE.x, hide when it's empty
  const x = SITE.x.replace(/^@/, "").trim();
  document.querySelectorAll("[data-x-link]").forEach((a) => {
    if (!x) { a.hidden = true; return; }
    a.href = `https://x.com/${encodeURIComponent(x)}`;
    a.title = `@${x} on X`;
  });
})();

// Copy buttons
document.querySelectorAll(".copy").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const code = btn.parentElement.querySelector("code").innerText;
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = "Copied ✓";
    } catch {
      btn.textContent = "Failed";
    }
    setTimeout(() => (btn.textContent = "Copy"), 1500);
  });
});

// Tabs
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const name = tab.dataset.tab;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.dataset.panel === name));
  });
});

// Falling dot-matrix background (cyan / green / blue, like the logo)
(() => {
  const canvas = document.getElementById("matrix");
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = ["#22e5ff", "#19e6a0", "#3d6bff", "#7a5cff"];
  const gap = 18;
  let cols = [], w = 0, h = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Array.from({ length: Math.ceil(w / gap) }, () => ({
      y: Math.random() * h,
      speed: 0.4 + Math.random() * 1.4,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
  }

  function frame() {
    ctx.fillStyle = "rgba(2, 6, 10, 0.12)";
    ctx.fillRect(0, 0, w, h);
    cols.forEach((c, i) => {
      if (Math.random() > 0.5) return;
      ctx.fillStyle = c.color;
      ctx.globalAlpha = 0.35 + Math.random() * 0.5;
      ctx.fillRect(i * gap + gap / 2, c.y, 2, 2);
      c.y += gap * c.speed * 0.5;
      if (c.y > h && Math.random() > 0.97) c.y = 0;
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  resize();
  window.addEventListener("resize", resize);
  if (!reduce) frame();
})();

// Live status badge on the home page
(() => {
  const badge = document.getElementById("liveBadge");
  if (!badge || location.protocol === "file:") return;
  fetch("/health", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then(() => { badge.textContent = "LIVE"; })
    .catch(() => { badge.textContent = "OFFLINE"; });
})();

// Rich footer: endpoint URL, configurable contact + token rows, copy buttons
(() => {
  const f = document.getElementById("siteFooter");
  if (!f) return;
  const $ = (id) => document.getElementById(id);
  const live = location.protocol !== "file:";
  $("sfEndpoint").textContent = `${SITE.domain}/mcp`;
  $("sfYear").textContent = String(new Date().getFullYear());

  const x = SITE.x.replace(/^@/, "").trim();
  const email = SITE.email.trim();
  if (email) Object.assign($("sfEmail"), { hidden: false, href: `mailto:${email}`, textContent: email });

  const sym = `$${(SITE.token || "LYNO").replace(/^\$/, "")}`;
  if (LYNO_TOKENS.length || LYNO_SOON.length) {
    // One CA box (and its links) per chain; chains still to come get a "Coming soon" box.
    const block = $("sfTokenBlock");
    block.hidden = false;
    block.innerHTML = LYNO_TOKENS.map((t) => `
      <div class="sf-label">${sym} · CA · ${t.name.toUpperCase()}</div>
      <div class="sf-box">
        <code id="sfCa-${t.chain}">${t.ca}</code>
        <button type="button" class="sf-copy" data-copy-from="sfCa-${t.chain}">COPY</button>
      </div>
      <a class="sf-contact" href="${t.explorer}${t.ca}" target="_blank" rel="noopener noreferrer">View ${sym} on ${t.name} explorer</a>
      <a class="sf-contact" href="${t.dex}${t.ca}" target="_blank" rel="noopener noreferrer">Chart ${sym} on DexScreener</a>
      <a class="sf-contact" href="agent.html?ca=${t.ca}">Scan ${sym} with Lyno</a>`).join("") + LYNO_SOON.map((t) => `
      <div class="sf-label">${sym} · CA · ${t.name.toUpperCase()}</div>
      <div class="sf-box sf-soon"><code>Coming soon</code><span class="soon-dot"></span></div>`).join("");
  }

  f.querySelectorAll(".sf-copy").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($(btn.dataset.copyFrom).textContent.trim());
        btn.textContent = "COPIED";
      } catch {
        btn.textContent = "FAILED";
      }
      setTimeout(() => (btn.textContent = "COPY"), 1500);
    });
  });
})();

// Hero logo: spins a full 360° continuously; drag (mouse or touch) to spin it yourself, with momentum
(() => {
  const art = document.querySelector(".hero-art");
  const img = art?.querySelector("img");
  if (!art || !img || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  art.classList.add("js-spin");

  const AUTO = 30;          // degrees per second when idle (one turn every 12 s)
  const DRAG = 0.6;         // degrees per pixel dragged
  let angle = 0;
  let velocity = AUTO;      // current spin speed (deg/s)
  let dragging = false;
  let lastX = 0, lastT = 0, last = performance.now();

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!dragging) {
      // After a flick, ease back toward the steady auto-spin (keeping the flick's direction).
      const target = Math.sign(velocity || 1) * AUTO;
      velocity += (target - velocity) * Math.min(dt * 1.6, 1);
      angle += velocity * dt;
    }
    angle %= 360;
    const bob = Math.sin(now / 1000 * (Math.PI / 3)) * 10; // gentle float, 6 s period
    img.style.transform = `translateY(${bob.toFixed(2)}px) rotateY(${angle.toFixed(2)}deg)`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  art.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX; lastT = performance.now();
    velocity = 0;
    art.classList.add("dragging");
    art.setPointerCapture(e.pointerId);
  });
  art.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dx = e.clientX - lastX;
    angle += dx * DRAG;
    const dt = Math.max((now - lastT) / 1000, 0.001);
    velocity = Math.max(-900, Math.min(900, (dx * DRAG) / dt)); // remembered for the flick
    lastX = e.clientX; lastT = now;
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - lastT > 120) velocity = AUTO; // held still before letting go
    art.classList.remove("dragging");
  };
  art.addEventListener("pointerup", release);
  art.addEventListener("pointercancel", release);
})();

// Hero MCP endpoint box: canonical URL + copy button
(() => {
  const ep = document.getElementById("heroEndpoint");
  if (!ep) return;
  ep.textContent = `${SITE.domain}/mcp`;
  const btn = document.querySelector('[data-copy-from="heroEndpoint"]');
  btn?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(ep.textContent.trim()); btn.textContent = "COPIED"; }
    catch { btn.textContent = "FAILED"; }
    setTimeout(() => (btn.textContent = "COPY"), 1500);
  });
})();

// $LYNO live card (home): reads /api/token for the official CA
(() => {
  const card = document.getElementById("token");
  if (!card) return;
  if (!LYNO_TOKENS.length && !LYNO_SOON.length) { card.hidden = true; return; }
  const $ = (id) => document.getElementById(id);
  const ALL = [...LYNO_TOKENS, ...LYNO_SOON];
  let tok = LYNO_TOKENS[0] || LYNO_SOON[0], ca = tok.ca;
  const usd = (n) => {
    if (n === undefined || n === null) return "—";
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
    if (n >= 1) return `$${n.toFixed(4)}`;
    return `$${Number(n.toPrecision(4))}`;
  };
  // Tiny prices: $0.0₅2644 instead of $0.000002644 (keeps the stat box on one line)
  const price = (n) => {
    if (n === undefined || n === null || n >= 0.001) return usd(n);
    const zeros = Math.ceil(-Math.log10(n)) - 1;
    const digits = Math.round(n * 10 ** (zeros + 4)).toString().replace(/0+$/, "") || "0";
    return `$0.0${String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[d]).join("")}${digits}`;
  };
  // Multichain: one tab per chain $LYNO lives on.
  const tabs = $("tkChains");
  function select(t) {
    tok = t; ca = t.ca;
    card.classList.toggle("is-soon", !!t.soon);
    if (t.soon) {
      $("tkName").textContent = "Lyno Agent";
      $("tkImg").src = "assets/favicon-64.png";
      ["tkPrice", "tkMcap", "tkLiq", "tkVol", "tkHolders", "tkTop"].forEach((id) => ($(id).textContent = "—"));
      $("tkChange").textContent = "";
      const v = $("tkVerdict"); v.className = "verdict soon"; v.textContent = "COMING SOON";
      $("tkUpdated").textContent = `$LYNO on ${t.name} is coming soon. The official address will be posted here and on @${SITE.x}.`;
      $("tkChartPh").textContent = `${t.name} chart: coming soon`;
    } else {
      $("tkChartPh").textContent = "Chart loads from DexScreener…";
    }
    $("tkCa").textContent = t.soon ? "Coming soon" : ca;
    $("tkChart").href = `${t.dex}${ca}`;
    $("tkExplorer").href = `${t.explorer}${ca}`;
    $("tkScan").href = `agent.html?ca=${ca}`;
    $("tkSub").textContent = `$${(SITE.token || "LYNO").replace(/^\$/, "")} · ${t.name}`;
    $("tkCaLabel").textContent = `CA · ${t.name.toUpperCase()}`;
    tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.chain === t.chain));
    framed = false;
    $("tkChartPh").hidden = false;
    $("tkFrame").removeAttribute("src");
  }
  if (ALL.length > 1) {
    tabs.hidden = false;
    tabs.innerHTML = ALL.map((t) => `<button type="button" data-chain="${t.chain}"${t.soon ? ' class="soon"' : ""}>${t.name}${t.soon ? " <i>SOON</i>" : ""}</button>`).join("");
    tabs.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-chain]");
      if (b && b.dataset.chain !== tok.chain) { select(ALL.find((t) => t.chain === b.dataset.chain)); load(); }
    });
  }
  $("tkCopy").addEventListener("click", async () => {
    const b = $("tkCopy");
    try { await navigator.clipboard.writeText(ca); b.textContent = "COPIED"; } catch { b.textContent = "FAILED"; }
    setTimeout(() => (b.textContent = "COPY"), 1500);
  });

  let framed = false;
  select(tok);
  async function load() {
    if (tok.soon) return;
    const want = ca;
    if (location.protocol === "file:") { $("tkUpdated").textContent = "Live data loads on the deployed site."; return; }
    try {
      const r = await fetch(`/api/token?ca=${ca}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const t = await r.json();
      if (want !== ca) return; // the visitor switched chains while this was loading
      if (!t.found) throw new Error("token not found");
      $("tkName").textContent = t.name || "Lyno Agent";
      if (t.imageUrl) { const im = $("tkImg"); im.onerror = () => { im.onerror = null; im.src = "assets/favicon-64.png"; }; im.src = t.imageUrl; }
      $("tkPrice").textContent = price(t.priceUsd);
      const ch = t.priceChange?.h24;
      $("tkChange").textContent = ch === undefined ? "" : `${ch > 0 ? "+" : ""}${ch.toFixed(2)}% 24h`;
      $("tkChange").className = ch > 0 ? "up" : ch < 0 ? "down" : "";
      $("tkMcap").textContent = usd(t.marketCap);
      $("tkLiq").textContent = t.bondingCurve ? "Bonding curve" : usd(t.liquidityUsd);
      $("tkVol").textContent = usd(t.volume24h);
      $("tkHolders").textContent = t.holders === undefined ? "—" : `${t.holders.toLocaleString("en-US")}${t.elysium?.holderCountCapped ? "+" : ""}`;
      $("tkTop").textContent = t.top10Percent === undefined ? "—" : `${t.top10Percent.toFixed(1)}%`;
      const v = $("tkVerdict");
      v.className = `verdict ${t.verdict}`;
      v.textContent = { low: "LOW RISK", medium: "MEDIUM RISK", high: "HIGH RISK", unknown: "UNRATED" }[t.verdict] || "UNRATED";
      const noPool = t.priceUsd === undefined && !t.bondingCurve;
      $("tkUpdated").textContent = `Updated ${new Date().toLocaleTimeString()}${noPool ? " · no live DEX pool on DexScreener right now" : ""} · sources: ${t.sources.join(", ")}`;
      if (noPool && !framed) $("tkChartPh").textContent = "No live pool on DexScreener right now.";
      if (!framed && t.mainPair?.url) {
        framed = true;
        $("tkFrame").addEventListener("load", () => ($("tkChartPh").hidden = true));
        $("tkFrame").src = `${t.mainPair.url}?embed=1&theme=dark&trades=0&info=0`;
      }
    } catch (err) {
      $("tkUpdated").textContent = `Live data unavailable right now (${err.message}). Use the links above.`;
    }
  }
  load();
  setInterval(load, 60_000);
})();
