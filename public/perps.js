// Lyno Perps: long/short with leverage on Hyperliquid, non-custodial.
// Market data and orders go straight from this browser to Hyperliquid's API (see perps-core.js).
(() => {
  const root = document.querySelector("[data-perps]");
  if (!root || !window.LynoHL || !window.ethers) return;
  const HL = window.LynoHL;
  const $ = (s) => root.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
  };
  const MIN_ORDER_USD = 10; // Hyperliquid's minimum order value

  // ---------------------------------------------------------------- wallets (EIP-6963 discovery)
  // Every modern wallet extension announces itself; we list them all instead of grabbing window.ethereum.
  const wallets = new Map(); // rdns -> { info: { name, icon, rdns }, provider }
  window.addEventListener("eip6963:announceProvider", (e) => {
    const d = e.detail;
    if (!d?.info?.rdns || !d.provider) return;
    wallets.set(d.info.rdns, d);
    if (!$(".pp-wallets").hidden) renderWallets();
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let provider = null, walletInfo = null;
  const listened = new WeakSet();

  function walletList() {
    const list = [...wallets.values()];
    // Older wallets only inject window.ethereum: offer it as "Browser wallet" when nothing announced itself.
    if (!list.length && window.ethereum) list.push({ info: { rdns: "injected", name: window.ethereum.isMetaMask ? "MetaMask" : "Browser wallet", icon: "" }, provider: window.ethereum });
    return list;
  }
  const safeIcon = (icon) => (/^data:image\/(png|svg\+xml|webp|jpeg|gif);/i.test(icon || "") ? icon : "");

  function renderWallets() {
    const here = encodeURIComponent(location.href);
    const hostPath = location.host + location.pathname + location.search;
    const list = walletList();
    $(".pp-wlist").innerHTML = list.length
      ? list.map((w) => `<button type="button" class="pp-wbtn" data-wallet="${esc(w.info.rdns)}">
          ${safeIcon(w.info.icon) ? `<img src="${esc(w.info.icon)}" alt="" width="32" height="32">` : `<span class="pp-wicon">${esc((w.info.name || "?").slice(0, 1))}</span>`}
          <b>${esc(w.info.name)}</b><span>Detected</span></button>`).join("")
      : `<p class="muted pp-wnone">No wallet found in this browser.</p>`;
    $(".pp-wmore").innerHTML = isMobile
      ? `<h4>Open Lyno in your wallet app</h4>
         <div class="pp-wlinks">
           <a href="https://metamask.app.link/dapp/${esc(hostPath)}">MetaMask</a>
           <a href="https://link.trustwallet.com/open_url?coin_id=60&url=${here}">Trust Wallet</a>
           <a href="okx://wallet/dapp/url?dappUrl=${here}">OKX Wallet</a>
           <a href="https://go.cb-w.com/dapp?cb_url=${here}">Coinbase Wallet</a>
         </div>`
      : `<h4>${list.length ? "Other wallets" : "Get a wallet"}</h4>
         <div class="pp-wlinks">
           <a href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">MetaMask</a>
           <a href="https://rabby.io/" target="_blank" rel="noopener noreferrer">Rabby</a>
           <a href="https://www.okx.com/web3" target="_blank" rel="noopener noreferrer">OKX Wallet</a>
           <a href="https://www.coinbase.com/wallet" target="_blank" rel="noopener noreferrer">Coinbase Wallet</a>
         </div>`;
  }
  function openPicker() {
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    renderWallets();
    $(".pp-wallets").hidden = false;
  }

  function useWallet(w) {
    provider = w.provider;
    walletInfo = w.info;
    if (!listened.has(provider) && provider.on) {
      listened.add(provider);
      provider.on("accountsChanged", (a) => {
        if (provider !== w.provider) return;
        state.user = a[0] ? ethers.getAddress(a[0]) : null;
        loadAccount(); renderTicket();
      });
      provider.on("chainChanged", (c) => { if (provider === w.provider) state.chainId = c; });
    }
  }

  const state = {
    net: store.get("lyno.perps.net") === "testnet" ? "testnet" : "mainnet",
    markets: [], coin: new URLSearchParams(location.search).get("coin")?.toUpperCase() || "HYPE",
    user: null, chainId: null, account: null,
    side: "long", lev: 3, cross: true, slippage: 0.01, busy: false, filter: "",
  };

  // ---------------------------------------------------------------- formatting
  const usd = (n, d = 2) => (n === undefined || n === null || !Number.isFinite(n) ? "—" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
  const big = (n) => (!Number.isFinite(n) ? "—" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);
  const px = (n) => (!Number.isFinite(n) ? "—" : n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : Number(n.toPrecision(5)).toString());
  const pct = (n, d = 2) => (!Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(d)}%`);
  const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
  const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
  const market = () => state.markets.find((m) => m.coin === state.coin);

  function toast(msg, kind = "info") {
    const t = $(".pp-toast");
    t.className = `pp-toast ${kind}`;
    t.innerHTML = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), kind === "err" ? 9000 : 5000);
  }

  // ---------------------------------------------------------------- agent key (stays in this browser)
  const agentKey = () => `lyno.perps.agent.${state.net}.${state.user?.toLowerCase()}`;
  function agentWallet() {
    const pk = store.get(agentKey());
    return pk ? new ethers.Wallet(pk) : null;
  }

  // ---------------------------------------------------------------- markets
  async function loadMarkets() {
    try {
      state.markets = (await HL.markets(state.net)).sort((a, b) => b.volume24h - a.volume24h);
      if (!market()) state.coin = state.markets[0]?.coin;
      renderMarkets();
      renderTicket();
    } catch (e) {
      $(".pp-list").innerHTML = `<p class="muted">Couldn't reach Hyperliquid: ${esc(e.message)}</p>`;
    }
  }

  function renderMarkets() {
    const f = state.filter.trim().toUpperCase();
    const list = state.markets.filter((m) => !f || m.coin.includes(f)).slice(0, f ? 60 : 30);
    $(".pp-list").innerHTML = list.map((m) => `
      <button type="button" class="pp-mkt${m.coin === state.coin ? " on" : ""}" data-coin="${esc(m.coin)}">
        <b>${esc(m.coin)}</b><span class="lev">${m.maxLeverage}x</span>
        <span class="p">${px(m.markPx)}</span><span class="c ${tone(m.change24h)}">${pct(m.change24h)}</span>
      </button>`).join("") || `<p class="muted">No market matches “${esc(f)}”.</p>`;
    const m = market();
    if (!m) return;
    $(".pp-head").innerHTML = `
      <div class="pp-coin"><b>${esc(m.coin)}-PERP</b><span>Hyperliquid ${state.net === "testnet" ? "testnet" : ""} · up to ${m.maxLeverage}x${m.onlyIsolated ? " · isolated only" : ""}</span></div>
      <div class="pp-stat"><span>MARK</span><b>${px(m.markPx)}</b></div>
      <div class="pp-stat"><span>24H</span><b class="${tone(m.change24h)}">${pct(m.change24h)}</b></div>
      <div class="pp-stat"><span>FUNDING / 1H</span><b class="${tone(m.funding)}">${pct(m.funding * 100, 4)}</b></div>
      <div class="pp-stat"><span>OPEN INTEREST</span><b>${big(m.openInterest)}</b></div>
      <div class="pp-stat"><span>24H VOLUME</span><b>${big(m.volume24h)}</b></div>
      <a class="pp-ext" href="${HL.NETWORKS[state.net].app}/trade/${encodeURIComponent(m.coin)}" target="_blank" rel="noopener noreferrer">Chart on Hyperliquid ↗</a>`;
  }

  // ---------------------------------------------------------------- ticket
  function renderTicket() {
    const m = market();
    if (!m) return;
    if (state.lev > m.maxLeverage) state.lev = m.maxLeverage;
    if (m.onlyIsolated) state.cross = false;
    const slider = $("#ppLev");
    slider.max = m.maxLeverage;
    slider.value = state.lev;
    $(".pp-levval").textContent = `${state.lev}x`;
    root.querySelectorAll("[data-side]").forEach((b) => b.classList.toggle("on", b.dataset.side === state.side));
    root.querySelectorAll("[data-mode]").forEach((b) => {
      b.classList.toggle("on", (b.dataset.mode === "cross") === state.cross);
      b.disabled = m.onlyIsolated && b.dataset.mode === "cross";
    });
    const size = Number($("#ppSize").value) || 0;
    const coins = size / m.midPx;
    const margin = size / state.lev;
    // Rough liquidation estimate for an isolated position (ignores fees and funding); Hyperliquid has the exact figure.
    const mmr = 1 / (2 * m.maxLeverage);
    const liq = state.side === "long" ? m.midPx * (1 - 1 / state.lev + mmr) : m.midPx * (1 + 1 / state.lev - mmr);
    $(".pp-sum").innerHTML = `
      <div><span>Size</span><b>${coins ? `${Number(coins.toPrecision(5))} ${esc(m.coin)}` : "—"}</b></div>
      <div><span>Margin used</span><b>${size ? usd(margin) : "—"}</b></div>
      <div><span>Est. liquidation${state.cross ? " (if isolated)" : ""}</span><b>${size ? px(liq) : "—"}</b></div>
      <div><span>Max slippage</span><b>${(state.slippage * 100).toFixed(1)}%</b></div>`;
    const btn = $("#ppGo");
    btn.className = `btn pp-go ${state.side}`;
    btn.disabled = state.busy;
    if (!state.user) btn.textContent = "Connect wallet";
    else if (!agentWallet()) btn.textContent = "Enable trading";
    else btn.textContent = `${state.side === "long" ? "Long" : "Short"} ${m.coin} · ${state.lev}x`;
  }

  // ---------------------------------------------------------------- account
  async function loadAccount() {
    if (!state.user) { renderAccount(); return; }
    try {
      state.account = await HL.account(state.net, state.user);
    } catch (e) {
      state.account = null;
    }
    renderAccount();
  }

  function renderAccount() {
    const box = $(".pp-acct");
    if (!state.user) {
      box.innerHTML = `<p class="muted">Connect the wallet you use on Hyperliquid — MetaMask, Rabby, OKX, Coinbase Wallet and others.</p>
        <button type="button" class="btn ghost pp-wopen" data-act="pick">Connect wallet</button>`;
      $(".pp-pos").innerHTML = "";
      return;
    }
    const a = state.account;
    const ms = a?.marginSummary;
    const value = Number(ms?.accountValue ?? 0);
    box.innerHTML = `
      <div class="pp-who">${walletInfo && safeIcon(walletInfo.icon) ? `<img src="${esc(walletInfo.icon)}" alt="" width="18" height="18">` : `<span class="dot-on"></span>`}${esc(short(state.user))}${walletInfo ? `<span class="pp-wname">${esc(walletInfo.name)}</span>` : ""}<button type="button" class="pp-link" data-act="disconnect">Disconnect</button></div>
      <div class="pp-bal">
        <div><span>Account value</span><b>${usd(value)}</b></div>
        <div><span>Available</span><b>${usd(Number(a?.withdrawable ?? 0))}</b></div>
      </div>
      ${value <= 0 ? `<p class="pp-warn">No funds on Hyperliquid ${state.net === "testnet" ? "testnet " : ""}yet. <a href="${HL.NETWORKS[state.net].app}/portfolio" target="_blank" rel="noopener noreferrer">Deposit USDC on Hyperliquid ↗</a>, then come back.</p>` : ""}
      <p class="pp-agent">${agentWallet() ? `Trading enabled · agent ${esc(short(agentWallet().address))} <button type="button" class="pp-link" data-act="forget">Revoke on this device</button>` : "Trading not enabled on this device yet."}</p>`;
    const pos = (a?.assetPositions ?? []).map((p) => p.position).filter((p) => Number(p.szi) !== 0);
    $(".pp-pos").innerHTML = pos.length ? `
      <h3 class="pp-h">Open positions</h3>
      <div class="pp-table">
        ${pos.map((p) => {
          const sz = Number(p.szi), pnl = Number(p.unrealizedPnl), m = state.markets.find((x) => x.coin === p.coin);
          return `<div class="pp-row">
            <div><b>${esc(p.coin)}</b><span class="tag ${sz > 0 ? "long" : "short"}">${sz > 0 ? "LONG" : "SHORT"} ${p.leverage?.value ?? ""}x</span></div>
            <div><span>Size</span>${Math.abs(sz)} · ${usd(Number(p.positionValue))}</div>
            <div><span>Entry / Mark</span>${px(Number(p.entryPx))} / ${m ? px(m.markPx) : "—"}</div>
            <div><span>Liq. price</span>${p.liquidationPx ? px(Number(p.liquidationPx)) : "—"}</div>
            <div class="${tone(pnl)}"><span>PnL (ROE)</span>${usd(pnl)} (${pct(Number(p.returnOnEquity) * 100)})</div>
            <div><button type="button" class="btn ghost pp-close" data-close="${esc(p.coin)}" data-sz="${Math.abs(sz)}" data-long="${sz > 0}">Close</button></div>
          </div>`;
        }).join("")}
      </div>` : `<p class="muted pp-none">No open positions.</p>`;
  }

  // ---------------------------------------------------------------- wallet flow
  async function connect(w) {
    useWallet(w);
    const [addr] = await provider.request({ method: "eth_requestAccounts" });
    state.user = ethers.getAddress(addr);
    state.chainId = await provider.request({ method: "eth_chainId" });
    store.set("lyno.perps.user", state.user);
    store.set("lyno.perps.wallet", w.info.rdns);
    $(".pp-wallets").hidden = true;
    toast(`Connected with ${esc(w.info.name)}.`, "ok");
    await loadAccount();
    renderTicket();
    return true;
  }

  async function enableTrading() {
    if (!acknowledged()) return false;
    const agent = ethers.Wallet.createRandom();
    state.chainId = await provider.request({ method: "eth_chainId" });
    toast("Confirm in your wallet: this approves a trading key for this browser. It can place orders, but can never withdraw your funds.");
    await HL.approveAgent(provider, state.user, state.net, agent.address, state.chainId, "Lyno");
    store.set(agentKey(), agent.privateKey);
    toast("Trading enabled on this device.", "ok");
    renderAccount();
    renderTicket();
    return true;
  }

  function acknowledged() {
    if (store.get("lyno.perps.ack") === "1") return true;
    $(".pp-risk").hidden = false;
    return false;
  }

  // Hyperliquid answers this when the agent key was revoked or expired.
  const agentGone = (e) => /does not exist|not authorized|agent/i.test(e.message || "");

  async function placeOrder() {
    const m = market();
    const size = Number($("#ppSize").value);
    if (!(size >= MIN_ORDER_USD)) { toast(`Minimum order on Hyperliquid is $${MIN_ORDER_USD}.`, "err"); return; }
    const agent = agentWallet();
    state.busy = true; renderTicket();
    try {
      await HL.updateLeverage(agent, state.net, m.asset, state.lev, state.cross);
      const { status, sz } = await HL.marketOrder(agent, state.net, m, state.side === "long", size / m.midPx, { slippage: state.slippage });
      if (status?.filled) toast(`${state.side === "long" ? "Long" : "Short"} ${status.filled.totalSz} ${esc(m.coin)} filled at ${px(Number(status.filled.avgPx))}.`, "ok");
      else if (status?.resting) toast(`Order for ${sz} ${esc(m.coin)} is resting on the book.`);
      else toast("Order sent.", "ok");
      await loadAccount();
    } catch (e) {
      if (agentGone(e)) { store.del(agentKey()); toast("This device's trading key is no longer approved. Click “Enable trading” again.", "err"); }
      else toast(`Order failed: ${friendly(e)}`, "err");
    } finally {
      state.busy = false; renderTicket(); renderAccount();
    }
  }

  async function closePosition(coin, sz, isLong) {
    const m = state.markets.find((x) => x.coin === coin);
    const agent = agentWallet();
    if (!m) return;
    if (!agent) { toast("Enable trading on this device first.", "err"); return; }
    try {
      const { status } = await HL.marketOrder(agent, state.net, m, !isLong, sz, { slippage: Math.max(state.slippage, 0.02), reduceOnly: true });
      toast(status?.filled ? `Closed ${status.filled.totalSz} ${esc(coin)} at ${px(Number(status.filled.avgPx))}.` : "Close order sent.", "ok");
      await loadAccount();
    } catch (e) {
      if (agentGone(e)) store.del(agentKey());
      toast(`Close failed: ${friendly(e)}`, "err");
    }
  }

  async function go() {
    if (state.busy) return;
    try {
      if (!state.user || !provider) { openPicker(); return; }
      if (!agentWallet()) { await enableTrading(); return; }
      if (!acknowledged()) return;
      await placeOrder();
    } catch (e) {
      toast(friendly(e), "err");
    }
  }

  // Hyperliquid's raw errors, in plain words where we know them.
  function friendly(e) {
    const m = e?.message || String(e);
    if (/must deposit/i.test(m)) return `This wallet has no funds on Hyperliquid ${state.net === "testnet" ? "testnet " : ""}yet. <a href="${HL.NETWORKS[state.net].app}/portfolio" target="_blank" rel="noopener noreferrer">Deposit USDC on Hyperliquid ↗</a> first.`;
    if (/user rejected|user denied|rejected the request/i.test(m)) return "Signature cancelled in your wallet.";
    if (/multi-sig/i.test(m)) return "This wallet is a Hyperliquid multi-sig account — use Hyperliquid's own app for it.";
    return esc(m);
  }

  // ---------------------------------------------------------------- events
  root.addEventListener("click", (e) => {
    const t = e.target.closest("button, [data-coin]");
    if (!t) return;
    if (t.dataset.coin) { state.coin = t.dataset.coin; history.replaceState(null, "", `?coin=${state.coin}`); renderMarkets(); renderTicket(); }
    else if (t.dataset.side) { state.side = t.dataset.side; renderTicket(); }
    else if (t.dataset.mode && !t.disabled) { state.cross = t.dataset.mode === "cross"; renderTicket(); }
    else if (t.dataset.slip) { state.slippage = Number(t.dataset.slip); root.querySelectorAll("[data-slip]").forEach((b) => b.classList.toggle("on", b === t)); renderTicket(); }
    else if (t.dataset.pct) { const a = Number(state.account?.withdrawable ?? 0); $("#ppSize").value = a ? Math.floor(a * state.lev * Number(t.dataset.pct) * 0.98) : ""; renderTicket(); }
    else if (t.dataset.net) {
      state.net = t.dataset.net; store.set("lyno.perps.net", state.net);
      root.querySelectorAll("[data-net]").forEach((b) => b.classList.toggle("on", b.dataset.net === state.net));
      loadMarkets(); loadAccount();
    }
    else if (t.dataset.close) closePosition(t.dataset.close, Number(t.dataset.sz), t.dataset.long === "true");
    else if (t.dataset.act === "disconnect") { state.user = null; state.account = null; provider = null; walletInfo = null; store.del("lyno.perps.user"); store.del("lyno.perps.wallet"); renderAccount(); renderTicket(); }
    else if (t.dataset.act === "pick") openPicker();
    else if (t.dataset.act === "wclose") $(".pp-wallets").hidden = true;
    else if (t.dataset.wallet) {
      const w = walletList().find((x) => x.info.rdns === t.dataset.wallet);
      if (w) connect(w).catch((e) => toast(friendly(e), "err"));
    }
    else if (t.dataset.act === "forget") { store.del(agentKey()); toast("Trading key removed from this browser. To revoke it fully, remove the “Lyno” API wallet on Hyperliquid."); renderAccount(); renderTicket(); }
    else if (t.dataset.act === "ack") {
      if (!$("#ppAck").checked) { toast("Tick the box to confirm you understand the risks.", "err"); return; }
      store.set("lyno.perps.ack", "1"); $(".pp-risk").hidden = true; go();
    }
    else if (t.dataset.act === "cancel") $(".pp-risk").hidden = true;
    else if (t.id === "ppGo") go();
  });
  $("#ppLev").addEventListener("input", (e) => { state.lev = Number(e.target.value); renderTicket(); });
  $("#ppSize").addEventListener("input", renderTicket);
  $("#ppSearch").addEventListener("input", (e) => { state.filter = e.target.value; renderMarkets(); });
  $(".pp-wallets").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.hidden = true; });

  // ---------------------------------------------------------------- start
  root.querySelectorAll("[data-net]").forEach((b) => b.classList.toggle("on", b.dataset.net === state.net));
  const remembered = store.get("lyno.perps.user");
  (async () => {
    await loadMarkets();
    const w = walletList().find((x) => x.info.rdns === store.get("lyno.perps.wallet"));
    if (remembered && w) {
      try {
        const accts = await w.provider.request({ method: "eth_accounts" });
        if (accts.map((x) => x.toLowerCase()).includes(remembered.toLowerCase())) { useWallet(w); state.user = ethers.getAddress(remembered); }
      } catch { /* wallet locked */ }
    }
    await loadAccount();
    renderTicket();
  })();
  setInterval(() => { if (!document.hidden) { loadMarkets(); loadAccount(); } }, 6000);
})();
