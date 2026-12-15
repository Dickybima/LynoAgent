// Signals board: renders /api/signals into [data-signals].
(() => {
  const root = document.querySelector("[data-signals]");
  if (!root) return;
  const list = root.querySelector(".sg-list");
  const meta = root.querySelector(".sg-meta");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const usd = (n) => {
    if (n === undefined || n === null) return "—";
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    if (n >= 1) return `$${n.toFixed(2)}`;
    if (n === 0) return "$0";
    const zeros = Math.ceil(-Math.log10(n)) - 1;
    if (zeros < 3) return `$${Number(n.toPrecision(3))}`;
    const digits = Math.round(n * 10 ** (zeros + 3)).toString().replace(/0+$/, "") || "0";
    return `$0.0${String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[d]).join("")}${digits}`;
  };
  const pct = (n) => (n === undefined || n === null ? "—" : `${n > 0 ? "+" : ""}${Math.abs(n) >= 100 ? Math.round(n) : n.toFixed(1)}%`);
  const tone = (n) => (n === undefined || n === null ? "" : n > 0 ? "up" : n < 0 ? "down" : "");
  const ago = (iso) => {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
  };
  const VERDICT = { low: "LOW", medium: "MEDIUM", high: "HIGH", unknown: "UNRATED" };

  // Which filter chips a token belongs to
  function tagsOf(t) {
    return [
      t.signals.some((s) => s.tone === "up") && "momentum",
      t.signals.some((s) => s.tone === "down") && "selling",
      t.rug.hits >= 3 && "rug",
      t.signals.some((s) => s.id === "hot") && "hot",
    ].filter(Boolean);
  }

  function card(t) {
    const initial = esc((t.symbol || "?").slice(0, 2).toUpperCase());
    const img = `<span class="fd-avw"><span class="fd-av">${initial}</span>${t.imageUrl ? `<img src="${esc(t.imageUrl)}" alt="" width="40" height="40" loading="lazy" onerror="this.remove()">` : ""}</span>`;
    const buys = t.txnsH1?.buys ?? 0, sells = t.txnsH1?.sells ?? 0;
    const buyPct = buys + sells ? Math.round((buys / (buys + sells)) * 100) : 50;
    const rugLevel = t.rug.hits >= 4 ? "high" : t.rug.hits >= 3 ? "medium" : "low";
    const tags = tagsOf(t).join(" ");
    return `
      <article class="sg-card ${t.verdict}" data-tags="${tags}">
        <div class="fd-head">
          ${img}
          <div class="fd-id"><b>${esc(t.name || t.symbol)}</b><span>$${esc(t.symbol)} · vs ${esc(t.quote)} · ${t.swapsRecent} swaps now</span></div>
          <span class="verdict ${t.verdict}">${VERDICT[t.verdict] || "UNRATED"}</span>
        </div>
        <div class="sg-price">
          <b>${usd(t.priceUsd)}</b>
          <span class="chg ${tone(t.change.m5)}">5m ${pct(t.change.m5)}</span>
          <span class="chg ${tone(t.change.h1)}">1h ${pct(t.change.h1)}</span>
        </div>
        <div class="sg-bs" title="Buys vs sells in the last hour">
          <div class="sg-bs-bar"><i style="width:${buyPct}%"></i></div>
          <div class="sg-bs-txt"><span class="up">${buys} buys · ${buyPct}%</span><span class="down">${100 - buyPct}% · ${sells} sells</span></div>
        </div>
        <div class="fd-stats">
          <div><span>VOL 1H</span><b>${usd(t.volume.h1)}</b></div>
          <div><span>LIQUIDITY</span><b>${usd(t.liquidityUsd)}</b></div>
          <div><span>MCAP</span><b>${usd(t.marketCap)}</b></div>
        </div>
        ${t.signals.length ? `<ul class="sg-signals">${t.signals.map((s) => `<li class="${s.tone}">${esc(s.text)}</li>`).join("")}</ul>` : `<p class="muted small">No unusual activity right now.</p>`}
        <details class="sg-rug ${rugLevel}">
          <summary>
            <span>Rug-risk patterns</span>
            <span class="sg-meter">${t.rug.patterns.map((p) => `<i class="${p.hit ? "hit" : ""}"></i>`).join("")}</span>
            <b>${t.rug.hits}/${t.rug.total}</b>
          </summary>
          <ul>${t.rug.patterns.map((p) => `<li class="${p.hit ? "hit" : ""}"><span>${p.hit ? "FOUND" : "CLEAR"}</span>${esc(p.label)}${p.detail ? `<em>${esc(p.detail)}</em>` : ""}</li>`).join("")}</ul>
        </details>
        <div class="fd-actions">
          <a href="agent.html?ca=${esc(t.address)}">Full scan →</a>
          <a href="${esc(t.pairUrl)}" target="_blank" rel="noopener noreferrer">Chart</a>
          <button type="button" class="fd-copy" data-ca="${esc(t.address)}">Copy CA</button>
        </div>
      </article>`;
  }

  function applyFilter() {
    const f = root.dataset.filter || "all";
    root.querySelectorAll(".sg-card").forEach((c) => (c.hidden = f !== "all" && !c.dataset.tags.split(" ").includes(f)));
  }

  async function load() {
    if (location.protocol === "file:") { meta.textContent = "Live signals load on the deployed site."; return; }
    try {
      const r = await fetch("/api/signals?chain=robinhood");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      list.innerHTML = d.items.length ? d.items.map(card).join("") : `<p class="muted">No active pools right now.</p>`;
      root.dataset.updated = d.updatedAt;
      root.dataset.stats = `${d.windowSwaps.toLocaleString("en-US")} swaps across ${d.pools} pools in the last few minutes`;
      meta.textContent = `${root.dataset.stats} · read ${ago(d.updatedAt)}`;
      const count = (f) => d.items.filter((t) => f === "all" || tagsOf(t).includes(f)).length;
      root.querySelectorAll(".fd-filters button").forEach((b) => (b.querySelector("i").textContent = count(b.dataset.f)));
      applyFilter();
    } catch (err) {
      meta.textContent = `Couldn't read Robinhood Chain activity right now (${err.message}).`;
    }
  }

  root.addEventListener("click", async (e) => {
    const chip = e.target.closest(".fd-filters button");
    if (chip) {
      root.dataset.filter = chip.dataset.f;
      root.querySelectorAll(".fd-filters button").forEach((b) => b.classList.toggle("active", b === chip));
      applyFilter();
      return;
    }
    const copy = e.target.closest(".fd-copy");
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.ca); copy.textContent = "Copied ✓"; } catch { copy.textContent = "Failed"; }
      setTimeout(() => (copy.textContent = "Copy CA"), 1500);
    }
  });
  load();
  setInterval(load, 60_000);
  setInterval(() => { if (root.dataset.updated) meta.textContent = `${root.dataset.stats} · read ${ago(root.dataset.updated)}`; }, 10_000);
})();
