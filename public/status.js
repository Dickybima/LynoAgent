// Network status page: renders /api/status and refreshes every 30 s.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const LABEL = { operational: "All systems operational", partial: "Operational — a secondary source is down", degraded: "Degraded — some scans may be incomplete" };

  async function load() {
    try {
      const r = await fetch("/api/status", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      $("stDot").className = `status-dot ${d.overall === "operational" ? "ok" : d.overall === "partial" ? "warn" : "bad"}`;
      $("stText").textContent = LABEL[d.overall] || d.overall;
      const groups = {};
      d.checks.forEach((c) => (groups[c.group] ||= []).push(c));
      $("stList").innerHTML = Object.entries(groups).map(([g, cs]) => `
        <div class="st-group">
          <div class="st-gname">${esc(g.toUpperCase())}</div>
          ${cs.map((c) => `
            <div class="st-row">
              <span class="status-dot ${c.ok ? "ok" : "bad"}"></span>
              <span class="st-name">${esc(c.name)}</span>
              <span class="st-detail">${esc(c.ok ? c.detail || "ok" : c.detail || "down")}</span>
              <span class="st-ms">${c.ok ? `${c.ms} ms` : "DOWN"}</span>
            </div>`).join("")}
        </div>`).join("");
      $("stMeta").innerHTML = `Checked ${new Date(d.checkedAt).toLocaleTimeString()} · Lyno v${esc(d.version)} · Endpoints: <code>https://www.lynoagent.com/mcp</code> · <code>https://www.lynoagent.com/health</code>`;
    } catch (err) {
      $("stDot").className = "status-dot bad";
      $("stText").textContent = location.protocol === "file:" ? "Open the deployed site to see live status" : `Status check failed: ${err.message}`;
    }
  }
  load();
  setInterval(load, 30_000);
})();
