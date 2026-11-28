// Lyno Agent chat: posts messages to /api/agent and renders the markdown reply.
(() => {
  const log = document.getElementById("chatLog");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatText");
  const sendBtn = document.getElementById("sendBtn");
  const history = [];

  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Small, safe markdown renderer: escape first, then add a limited set of formatting.
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code class="ca">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])_([^_]+)_(?=$|[^\w])/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  }
  function markdown(md) {
    const out = [];
    let list = false;
    for (const raw of md.split("\n")) {
      const line = raw.trimEnd();
      const li = line.match(/^\s*[-•]\s+(.*)$/);
      if (li) {
        if (!list) { out.push("<ul>"); list = true; }
        out.push(`<li>${inline(li[1])}</li>`);
        continue;
      }
      if (list) { out.push("</ul>"); list = false; }
      if (/^---+$/.test(line)) out.push("<hr />");
      else if (line.startsWith("### ")) out.push(`<h4>${inline(line.slice(4))}</h4>`);
      else if (line.startsWith("## ")) out.push(`<h3>${inline(line.slice(3))}</h3>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push("</ul>");
    return out.join("");
  }

  function addMessage(role, html, extra = "") {
    const wrap = document.createElement("div");
    wrap.className = `msg ${role} ${extra}`.trim();
    if (role === "bot") {
      wrap.innerHTML = `<img class="avatar" src="assets/favicon-64.png" alt="" width="32" height="32" /><div class="bubble">${html}</div>`;
    } else {
      wrap.innerHTML = `<div class="bubble">${html}</div>`;
    }
    log.appendChild(wrap);
    log.scrollTop = log.scrollHeight;
    return wrap;
  }

  function tokenHeader(tokens) {
    return tokens
      .filter((t) => t.found)
      .map((t) => {
        const verdict = { low: "LOW RISK", medium: "MEDIUM RISK", high: "HIGH RISK", unknown: "UNRATED" }[t.verdict];
        const img = t.imageUrl ? `<img src="${esc(t.imageUrl)}" alt="" width="40" height="40" loading="lazy" onerror="this.remove()" />` : "";
        return `<div class="token-head">${img}<div><b>${esc(t.name || "Unknown")}</b> <span class="muted">$${esc(t.symbol || "?")} · ${esc(t.chainName || t.chain || "")}</span></div><span class="verdict ${t.verdict}">${verdict}</span></div>`;
      })
      .join("");
  }

  // "Share on X" + "Copy link" under each scanned token
  const SITE_URL = typeof SITE !== "undefined" ? SITE.domain : "https://www.lynoagent.com";
  const X_HANDLE = typeof SITE !== "undefined" && SITE.x ? `@${SITE.x}` : "";
  const X_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  // Same ordering as the New on Elysium cards: dangers first, then token-specific warnings,
  // and last the ones almost every fresh launchpad token shares.
  function topFlag(t) {
    const rank = (r) => (r.level === "danger" ? 0 : /launchpad clone|Very new token/i.test(r.text) ? 2 : 1);
    const r = (t.risks || []).filter((x) => x.level !== "info").sort((a, b) => rank(a) - rank(b))[0];
    return r ? shortFlag(r.text, t) : "";
  }
  // Tweet-sized wording for the scanner's flags
  function shortFlag(text, t) {
    const sym = (t.symbol || "").replace(/^\$/, "");
    let m;
    if (/impersonates a well-known asset/i.test(text)) return `impersonates a well-known asset — not the real ${sym}`;
    if (/launchpad clone/i.test(text)) return "launchpad clone, source not verified";
    if (/source code is not verified/i.test(text)) return "source not verified";
    if (/honeypot detected/i.test(text)) return "honeypot detected";
    if (/cannot sell their full balance/i.test(text)) return "holders can't sell their full balance";
    if ((m = text.match(/High (sell|buy) tax: ([\d.]+)%/i))) return `${m[1].toLowerCase()} tax ${m[2]}%`;
    if ((m = text.match(/Low liquidity \((\$[\d,]+)\)/i))) return `low liquidity (${m[1]})`;
    if (/No liquidity reported/i.test(text)) return "no liquidity reported yet";
    if (/No trading pool found/i.test(text)) return "no trading pool yet";
    if ((m = text.match(/Top 10 holders own ([\d.]+)%/i))) return `top-10 holders own ${m[1]}%`;
    if ((m = text.match(/Deployer wallet still holds ([\d.]+)%/i))) return `deployer still holds ${m[1]}%`;
    if (/Mint authority/i.test(text)) return "mint authority still enabled";
    if (/Freeze authority/i.test(text)) return "freeze authority enabled";
    if (/Very new token/i.test(text)) return "less than 2 days old";
    if (/bonding curve/i.test(text)) return "still on the bonding curve";
    const s = text.split(" — ")[0].replace(/\.$/, "");
    return s.charAt(0).toLowerCase() + s.slice(1);
  }
  function ownerBit(t) {
    const s = t.security || {};
    if (s.ownerStatus) {
      if (/no owner/i.test(s.ownerStatus)) return "no owner";
      if (/renounced/i.test(s.ownerStatus)) return "ownership renounced";
      return "has an owner";
    }
    if (s.ownerRenounced === true) return "ownership renounced";
    if (s.ownerRenounced === false) return "has an owner";
    return "";
  }
  function shareText(t) {
    const verdict = { low: "LOW", medium: "MEDIUM", high: "HIGH", unknown: "UNRATED" }[t.verdict] || "UNRATED";
    const sym = (t.symbol || "?").replace(/^\$/, "");
    const bits = [];
    if (t.holders !== undefined) {
      const n = `${t.holders.toLocaleString("en-US")}${t.elysium?.holderCountCapped ? "+" : ""}`;
      bits.push(`${n} holder${t.holders === 1 ? "" : "s"}`);
    }
    if (t.top10Percent) bits.push(`top-10 wallets ${t.top10Percent.toFixed(1)}%`); // skip 0% (only pools hold it)
    const owner = ownerBit(t);
    if (owner) bits.push(owner);
    const flag = topFlag(t);
    const lines = [`$${sym} on ${t.chainName || "chain"} — ${verdict} risk`];
    if (bits.length) lines.push(bits.join(" · "));
    lines.push(flag ? `Flag: ${flag}` : "No red flags found by the automated checks");
    lines.push("", `Scanned by ${X_HANDLE || "Lyno"}`);
    return lines.join("\n");
  }
  function shareBar(tokens) {
    return tokens.filter((t) => t.found).map((t) => {
      // Share page with a per-token preview card. `v` changes every hour so X (which caches cards per URL
      // for days) always fetches a fresh card with current numbers.
      const link = `${SITE_URL}/s/${encodeURIComponent(t.address)}?v=${Math.floor(Date.now() / 3_600_000).toString(36)}`;
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(shareText(t))}&url=${encodeURIComponent(link)}`;
      return `<div class="share-bar"><a href="${esc(intent)}" target="_blank" rel="noopener noreferrer">${X_ICON} Share on X</a>` +
        `<button type="button" class="copy-link" data-link="${esc(link)}">Copy link</button></div>`;
    }).join("");
  }
  log.addEventListener("click", async (e) => {
    const b = e.target.closest(".copy-link");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.link); b.textContent = "Copied ✓"; } catch { b.textContent = "Failed"; }
    setTimeout(() => (b.textContent = "Copy link"), 1500);
  });

  async function send(text) {
    const message = text.trim();
    if (!message) return;
    addMessage("user", esc(message).replace(/\n/g, "<br />"));
    input.value = "";
    autosize();
    sendBtn.disabled = true;
    const typing = addMessage("bot", '<span class="typing"><i></i><i></i><i></i></span> <span class="muted">Scanning…</span>', "pending");

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history: history.slice(-8) }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      if (!res.ok) {
        addMessage("bot", `<p class="err">${esc(data.error || `Request failed (HTTP ${res.status}).`)}</p>`);
        return;
      }
      const tokens = data.tokens || [];
      // The token card already shows the name, so drop the report's "## Name" title lines.
      const body = tokens.some((t) => t.found) ? (data.reply || "").replace(/^## .*$/gm, "") : data.reply || "";
      const html =
        tokenHeader(tokens) +
        markdown(body) +
        (data.aiError ? `<p class="muted small">${esc(data.aiError)}</p>` : "") +
        shareBar(tokens);
      addMessage("bot", html);
      history.push({ role: "user", content: message }, { role: "assistant", content: data.reply || "" });
    } catch (err) {
      typing.remove();
      addMessage("bot", `<p class="err">Could not reach Lyno Agent: ${esc(err.message)}</p>`);
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  }

  function autosize() {
    if (!input.value) { input.style.height = ""; return; }
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); }
  });
  log.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (chip) send(chip.dataset.ca);
  });
  // Allow deep links like /agent?ca=<address>
  const ca = new URLSearchParams(location.search).get("ca");
  if (ca) send(ca);
})();
