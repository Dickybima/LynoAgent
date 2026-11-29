// Deployer check: renders /api/deployer for a token or wallet address. Supports ?address= deep links.
(() => {
  const form = document.getElementById("dpForm");
  const input = document.getElementById("dpInput");
  const root = document.querySelector("[data-deployer]");
  if (!form || !root) return;
  const $ = (sel) => root.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
  const usd = (n) => {
    if (!n) return "$0";
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${n.toFixed(0)}`;
  };
  const ago = (iso) => {
    if (!iso) return "";
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  };
  const RATING = {
    "serial-dead": { label: "SERIAL LAUNCHER · MOSTLY DEAD", cls: "high", text: "This wallet launches tokens in bulk, and the older ones are mostly dead or never traded. Expect the same from its new ones." },
    serial: { label: "SERIAL LAUNCHER", cls: "medium", text: "This wallet launches a lot of tokens. Not enough of them are old enough yet to say how they usually end." },
    mixed: { label: "MIXED RECORD", cls: "medium", text: "Several earlier tokens from this wallet are dead or never traded." },
    new: { label: "FIRST LAUNCH", cls: "unknown", text: "This is the first token from this wallet — no track record either way." },
    clean: { label: "NO DEAD PATTERN", cls: "low", text: "Earlier launches from this wallet are not mostly dead. That is not a guarantee — check the token itself too." },
  };
  const STATUS = { active: "ACTIVE", quiet: "QUIET", dead: "DEAD", "no-market": "NEVER TRADED" };

  function render(d) {
    const r = RATING[d.rating] || RATING.clean;
    const c = d.counts;
    $(".dp-sum").innerHTML = `
      <div class="dp-head">
        <div>
          <div class="label">DEPLOYER${d.fromToken ? ` OF ${esc(short(d.fromToken))}` : ""}</div>
          <code class="dp-addr">${esc(d.address)}</code>
        </div>
        <span class="verdict ${r.cls}">${r.label}</span>
      </div>
      <p class="dp-text">${esc(r.text)}</p>
      <div class="fd-stats dp-stats">
        <div><span>LAUNCHED</span><b>${d.totalLaunches}</b></div>
        <div><span>LAST 7 DAYS</span><b>${d.last7d}</b></div>
        <div><span>LAST 24H</span><b>${d.last24h}</b></div>
        <div><span>DEAD RATE</span><b>${d.deadRate === undefined || d.deadRate === null ? "—" : `${Math.round(d.deadRate * 100)}%`}</b></div>
      </div>
      <p class="muted dp-summary">${esc(d.summary)}</p>
      <div class="fd-actions">
        <a href="${esc(d.explorerUrl)}" target="_blank" rel="noopener noreferrer">Wallet on Elysium Explorer</a>
        ${d.fromToken ? `<a href="agent.html?ca=${esc(d.fromToken)}">Full token scan</a>` : ""}
        <button type="button" data-copy="${esc(location.origin + location.pathname + "?address=" + d.address)}">Copy link</button>
      </div>`;
    const n = d.launches.length || 1;
    const seg = (k, cls) => (c[k] ? `<i class="${cls}" style="width:${(c[k] / n) * 100}%" title="${STATUS[k]}: ${c[k]}"></i>` : "");
    $(".dp-bar").innerHTML = seg("active", "a") + seg("quiet", "q") + seg("dead", "d") + seg("no-market", "n");
    $(".dp-sample").textContent = d.totalLaunches > d.launches.length
      ? `Showing ${d.launches.length} of ${d.totalLaunches} launches: the newest ones plus a spread of older ones. ${c.active} active · ${c.quiet} quiet · ${c.dead} dead · ${c["no-market"]} never traded.`
      : `${c.active} active · ${c.quiet} quiet · ${c.dead} dead · ${c["no-market"]} never traded.`;
    $(".dp-list").innerHTML = d.launches.length
      ? d.launches.map((l) => `
        <div class="reg-row dp-row ${l.status}${d.fromToken && l.address === d.fromToken ? " this" : ""}">
          <div class="reg-id"><b>$${esc(l.symbol || "?")}</b><span>${esc(l.name || "Unnamed")}${l.createdAt ? ` · ${ago(l.createdAt)}` : ""}${l.via === "direct" ? " · direct deploy" : ""}</span></div>
          <div class="reg-how"><span class="dp-st ${l.status}">${STATUS[l.status]}</span> ${l.liquidityUsd ? `Liquidity ${usd(l.liquidityUsd)}` : "No liquidity"}${l.volume24h ? ` · 24h volume ${usd(l.volume24h)}` : ""}${d.fromToken && l.address === d.fromToken ? " · <b>the token you checked</b>" : ""}</div>
          <code class="reg-ca" title="${esc(l.address)}">${short(l.address)}</code>
          <div class="fd-actions"><a href="agent.html?ca=${esc(l.address)}">Scan</a></div>
        </div>`).join("")
      : `<p class="muted">No token launches found from this wallet on Elysium.</p>`;
  }

  async function check(addr) {
    addr = addr.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) { input.focus(); input.classList.add("bad"); return; }
    input.classList.remove("bad");
    input.value = addr;
    history.replaceState(null, "", `?address=${addr}`);
    root.hidden = false;
    $(".dp-sum").innerHTML = `<p class="muted">Reading this wallet's history on Elysium — busy launchers take a few seconds…</p>`;
    $(".dp-bar").innerHTML = ""; $(".dp-sample").textContent = ""; $(".dp-list").innerHTML = "";
    try {
      const res = await fetch(`/api/deployer?address=${addr}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      render(d);
    } catch (err) {
      $(".dp-sum").innerHTML = `<p class="muted">${esc(err.message || "Couldn't load right now.")} Try again in a minute.</p>`;
    }
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); check(input.value); });
  document.querySelector(".dp-try")?.addEventListener("click", (e) => { const b = e.target.closest("[data-try]"); if (b) check(b.dataset.try); });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy link"), 1400); }).catch(() => {});
  });
  const q = new URLSearchParams(location.search).get("address");
  if (q) check(q);
})();
