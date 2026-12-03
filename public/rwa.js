// RWA & Stables board: renders /api/rwa into [data-rwa].
(() => {
  const root = document.querySelector("[data-rwa]");
  if (!root) return;
  const $ = (sel) => root.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
  const usd = (n) => {
    if (n === undefined || n === null) return "—";
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    if (n >= 1) return `$${n.toFixed(2)}`;
    return `$${Number(n.toPrecision(3))}`;
  };
  const pct = (n) => (n === undefined || n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);
  const ago = (iso) => {
    if (!iso) return "";
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  };
  const STATUS = { "on-peg": "ON PEG", watch: "WATCH", depeg: "DEPEG", unknown: "NO PRICE" };
  const KIND = { stablecoin: "Stablecoin", wrapped: "Wrapped native", "liquid-staking": "Liquid staking", governance: "Governance", rwa: "Tokenized RWA" };
  const scan = (a) => `agent.html?ca=${encodeURIComponent(a)}`;

  function pegCard(r, hypeUsd) {
    const value = r.ratio === undefined || r.ratio === null ? "—" : r.peg === "USD" ? `$${r.ratio.toFixed(4)}` : `${r.ratio.toFixed(4)} HYPE`;
    const target = r.peg === "USD" ? "Target $1.00" : r.pegMode === "at-or-above" ? "Target ≥ 1 HYPE" : "Target 1 HYPE";
    // gauge: ±2% maps to the full bar width
    const dev = r.deviationPct ?? 0;
    const span = r.pegMode === "at-or-above" ? 5 : 2; // LSTs drift above the peg as rewards accrue
    const pos = Math.max(0, Math.min(100, 50 + (dev / span) * 50));
    return `
      <article class="peg-card ${r.status}">
        <div class="peg-top"><b>${esc(r.symbol)}</b><span class="peg-st ${r.status}">${STATUS[r.status] || "—"}</span></div>
        <div class="peg-val">${value}</div>
        <div class="peg-sub">${target} · ${pct(r.deviationPct)}${r.peg === "HYPE" && r.priceUsd ? ` · ${usd(r.priceUsd)}` : ""}</div>
        <div class="peg-gauge${r.pegMode === "at-or-above" ? " lst" : ""}" title="Distance from the peg (edges = ±${span}%)"><span></span>${r.status === "unknown" ? "" : `<i style="left:${pos}%"></i>`}</div>
        <p class="peg-note">${esc(r.note)}${r.liquidityUsd ? ` Liquidity ${usd(r.liquidityUsd)}.` : ""}</p>
        <div class="fd-actions"><a href="${scan(r.address)}">Scan</a>${r.chartUrl ? `<a href="${esc(r.chartUrl)}" target="_blank" rel="noopener noreferrer">Chart</a>` : ""}</div>
      </article>`;
  }

  function regRow(a) {
    return `
      <div class="reg-row">
        <div class="reg-id"><b>${esc(a.symbol)}</b><span>${esc(a.name)} · ${KIND[a.kind] || esc(a.kind)}</span></div>
        <div class="reg-how"><span class="reg-ok">VERIFIED</span> ${esc(a.verifiedBy)}</div>
        <code class="reg-ca" title="${esc(a.address)}">${short(a.address)}</code>
        <div class="fd-actions"><button type="button" data-copy="${esc(a.address)}">Copy CA</button><a href="${scan(a.address)}">Scan</a></div>
      </div>`;
  }

  function copyRow(c) {
    return `
      <div class="reg-row is-copy">
        <div class="reg-id"><b>$${esc(c.symbol)}</b><span>${esc(c.name)}${c.createdAt ? ` · launched ${ago(c.createdAt)}` : ""}</span></div>
        <div class="reg-how"><span class="reg-bad">${c.how === "lookalike-letters" ? "LOOKALIKE" : "COPYCAT"}</span> Pretends to be ${esc(c.copies)}${c.liquidityUsd ? ` · liquidity ${usd(c.liquidityUsd)}` : ""}</div>
        <code class="reg-ca" title="${esc(c.address)}">${short(c.address)}</code>
        <div class="fd-actions"><a href="${scan(c.address)}">Scan</a></div>
      </div>`;
  }

  const STK = { "in-line": "IN LINE", watch: "WATCH", off: "OFF", "no-market": "NO POOL" };
  const STK_CLASS = { "in-line": "on-peg", watch: "watch", off: "depeg", "no-market": "unknown" };

  function stockCard(r) {
    const dev = r.premiumPct ?? 0;
    const pos = Math.max(0, Math.min(100, 50 + (dev / 2) * 50));
    const logo = r.logoUrl ? `<img src="${esc(r.logoUrl)}" alt="" width="28" height="28" loading="lazy" onerror="this.remove()">` : "";
    return `
      <article class="peg-card stk ${STK_CLASS[r.status]}">
        <div class="peg-top"><span class="stk-id">${logo}<b>${esc(r.symbol)}</b></span><span class="peg-st ${STK_CLASS[r.status]}">${STK[r.status] || "—"}</span></div>
        <div class="stk-name">${esc(r.name)}</div>
        <div class="peg-val">${r.priceUsd !== undefined && r.priceUsd !== null ? `$${r.priceUsd.toFixed(2)}` : "—"}</div>
        <div class="peg-sub">${r.referenceUsd ? `Share $${r.referenceUsd.toFixed(2)} · ${pct(r.premiumPct)}` : "No reference quote"}${r.tradingHalt ? " · halted" : ""}</div>
        <div class="peg-gauge" title="On-chain price vs the real share (edges = ±2%)"><span></span>${r.premiumPct === undefined || r.premiumPct === null ? "" : `<i style="left:${pos}%"></i>`}</div>
        <p class="peg-note">Liquidity ${usd(r.liquidityUsd)} · 24h volume ${usd(r.volume24h)}</p>
        <div class="fd-actions"><a href="${scan(r.address)}">Scan</a>${r.chartUrl ? `<a href="${esc(r.chartUrl)}" target="_blank" rel="noopener noreferrer">Chart</a>` : ""}<button type="button" data-copy="${esc(r.address)}">Copy CA</button></div>
      </article>`;
  }

  function stockCopyRow(c) {
    return `
      <div class="reg-row is-copy">
        <div class="reg-id"><b>$${esc(c.symbol)}</b><span>${esc(c.name)}</span></div>
        <div class="reg-how"><span class="reg-bad">COPY</span> Not the ${esc(c.copies)} Stock Token — the real one is ${short(c.realAddress)}${c.liquidityUsd ? ` · liquidity ${usd(c.liquidityUsd)}` : ""}</div>
        <code class="reg-ca" title="${esc(c.address)}">${short(c.address)}</code>
        <div class="fd-actions"><a href="${scan(c.address)}">Scan</a></div>
      </div>`;
  }

  function renderStocks(rh) {
    if (!rh) {
      $(".stk-grid").innerHTML = `<p class="muted">Robinhood Chain prices are unavailable right now — try again in a minute.</p>`;
      $(".stk-copies").innerHTML = "";
      return;
    }
    $(".st-total").textContent = `${rh.total} official`;
    $(".stk-grid").innerHTML = rh.readings.map(stockCard).join("");
    $(".stk-copies").innerHTML = rh.copies.length
      ? rh.copies.map(stockCopyRow).join("")
      : `<p class="muted">No copies among the most-traded tickers right now.</p>`;
  }

  function render(d) {
    $(".rwa-meta").textContent = `updated ${new Date(d.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    renderStocks(d.robinhood);
    $(".peg-grid").innerHTML = d.pegs.length ? d.pegs.map((r) => pegCard(r, d.hypeUsd)).join("") : `<p class="muted">Prices are unavailable right now — try again in a minute.</p>`;
    $(".reg-list").innerHTML = d.registry.map(regRow).join("");
    $(".rwa-live").innerHTML = d.liveRwas.length
      ? d.liveRwas.map(regRow).join("")
      : `<div class="rwa-empty">
          <p><b>None yet.</b> No tokenized treasury, fund or gold token is live on Elysium today. Until one is, <b>any token on Elysium using these names is not the real asset.</b> Lyno will add them here — with their issuer and how they are verified — once they arrive.</p>
          <div class="watch">${d.watchlist.map((w) => `<span title="${esc(w.what)}"><b>${esc(w.symbol)}</b> ${esc(w.issuer)}</span>`).join("")}</div>
        </div>`;
    $(".copy-list").innerHTML = d.copycats.length
      ? d.copycats.slice(0, 24).map(copyRow).join("")
      : `<p class="muted">No copycats in the most recent launches. Lyno sweeps again every few minutes.</p>`;
  }

  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    navigator.clipboard?.writeText(b.dataset.copy).then(() => {
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = "Copy CA"), 1400);
    }).catch(() => {});
  });

  async function load() {
    try {
      const res = await fetch("/api/rwa");
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      render(d);
    } catch (err) {
      $(".rwa-meta").textContent = "Couldn't reach the chain";
      $(".peg-grid").innerHTML = `<p class="muted">${esc(err.message || "Couldn't load right now.")} Try again in a minute.</p>`;
      $(".copy-list").innerHTML = "";
    }
  }
  load();
  setInterval(() => { if (!document.hidden) load(); }, 120_000);
})();
