// "New on Robinhood Chain" feed: renders /api/feed (Robinhood Chain by default) into any element with [data-feed].
// data-feed-limit="6" shows only the first N; data-feed-filters adds risk filter chips.
(() => {
  const roots = [...document.querySelectorAll("[data-feed]")];
  if (!roots.length) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const usd = (n) => {
    if (n === undefined || n === null) return "—";
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    if (n >= 1) return `$${n.toFixed(2)}`;
    return n === 0 ? "$0" : `$${Number(n.toPrecision(3))}`;
  };
  const ago = (iso) => {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };
  const VERDICT = { low: "LOW", medium: "MEDIUM", high: "HIGH", unknown: "UNRATED" };

  function card(t) {
    const initial = esc((t.symbol || "?").replace(/^\$/, "").slice(0, 2).toUpperCase());
    // initials sit underneath; the logo (if any) covers them and removes itself if it fails to load
    const img = `<span class="fd-avw"><span class="fd-av">${initial}</span>${t.imageUrl ? `<img src="${esc(t.imageUrl)}" alt="" width="40" height="40" loading="lazy" onerror="this.remove()">` : ""}</span>`;
    const flag = t.flags?.[0];
    const isDanger = t.verdict === "high";
    return `
      <article class="fd-card ${t.verdict}" data-verdict="${t.verdict}">
        <div class="fd-head">
          ${img}
          <div class="fd-id"><b>${esc(t.name || t.symbol)}</b><span>$${esc((t.symbol || "?").replace(/^\$/, ""))} · <time data-ago="${esc(t.createdAt)}">${ago(t.createdAt)}</time></span></div>
          <span class="verdict ${t.verdict}">${VERDICT[t.verdict] || "UNRATED"}</span>
        </div>
        <div class="fd-stats">
          <div><span>MCAP</span><b>${usd(t.marketCap)}</b></div>
          <div><span>LIQUIDITY</span><b>${usd(t.liquidityUsd)}</b></div>
          <div><span>HOLDERS</span><b>${t.holders === undefined ? "—" : `${t.holders}${t.holdersCapped ? "+" : ""}`}</b></div>
        </div>
        ${flag ? `<p class="fd-flag ${isDanger ? "danger" : ""}">${esc(flag)}</p>` : `<p class="fd-flag ok">No red flags found by the automated checks.</p>`}
        <div class="fd-actions">
          <a href="agent.html?ca=${esc(t.address)}">Full scan →</a>
          ${t.chartUrl ? `<a href="${esc(t.chartUrl)}" target="_blank" rel="noopener noreferrer">Chart</a>` : ""}
          <button type="button" class="fd-copy" data-ca="${esc(t.address)}">Copy CA</button>
        </div>
      </article>`;
  }

  async function render(root) {
    const limit = Number(root.dataset.feedLimit) || 0;
    const list = root.querySelector(".fd-list");
    const meta = root.querySelector(".fd-meta");
    if (location.protocol === "file:") { meta.textContent = "The live feed loads on the deployed site."; return; }
    try {
      const r = await fetch("/api/feed");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      const tokens = limit ? d.tokens.slice(0, limit) : d.tokens;
      list.innerHTML = tokens.length ? tokens.map(card).join("") : `<p class="muted">No new tokens right now.</p>`;
      root.dataset.updated = d.updatedAt;
      meta.textContent = `Scanned ${ago(d.updatedAt)} · refreshes every 2 minutes`;
      const chips = root.querySelector(".fd-filters");
      if (chips) {
        const count = (v) => d.tokens.filter((t) => v === "all" || t.verdict === v).length;
        chips.querySelectorAll("button").forEach((b) => (b.querySelector("i").textContent = count(b.dataset.f)));
        applyFilter(root);
      }
    } catch (err) {
      meta.textContent = `Couldn't load the feed right now (${err.message}).`;
    }
  }

  function applyFilter(root) {
    const f = root.dataset.filter || "all";
    root.querySelectorAll(".fd-card").forEach((c) => (c.hidden = f !== "all" && c.dataset.verdict !== f));
  }

  roots.forEach((root) => {
    root.addEventListener("click", async (e) => {
      const chip = e.target.closest(".fd-filters button");
      if (chip) {
        root.dataset.filter = chip.dataset.f;
        root.querySelectorAll(".fd-filters button").forEach((b) => b.classList.toggle("active", b === chip));
        applyFilter(root);
        return;
      }
      const copy = e.target.closest(".fd-copy");
      if (copy) {
        try { await navigator.clipboard.writeText(copy.dataset.ca); copy.textContent = "Copied ✓"; } catch { copy.textContent = "Failed"; }
        setTimeout(() => (copy.textContent = "Copy CA"), 1500);
      }
    });
    render(root);
    setInterval(() => render(root), 120_000);
  });
  // keep the "x ago" labels fresh between refreshes
  setInterval(() => {
    document.querySelectorAll("time[data-ago]").forEach((el) => (el.textContent = ago(el.dataset.ago)));
    roots.forEach((r) => { const m = r.querySelector(".fd-meta"); if (r.dataset.updated && m) m.textContent = `Scanned ${ago(r.dataset.updated)} · refreshes every 2 minutes`; });
  }, 15_000);
})();
