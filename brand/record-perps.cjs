// Records the Perps walkthrough frame by frame (same technique as record-rwa.cjs). Live Hyperliquid data,
// no wallet connected: nothing on screen is a fake balance or position. Usage: node record-perps.cjs <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs");
const [, , BASE, OUT] = process.argv;
const FPS = 30;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));

  await page.addInitScript(() => {
    window.addEventListener("DOMContentLoaded", () => {
      const css = document.createElement("style");
      css.textContent = `
        #rec-cap { position: fixed; right: 36px; top: 84px; z-index: 99999; display: flex; align-items: center; gap: 14px;
          padding: 12px 22px; border-radius: 14px; background: rgba(2,6,10,.94); border: 1.5px solid rgba(34,229,255,.55);
          box-shadow: 0 0 40px rgba(34,229,255,.25); font: 600 22px "Space Grotesk", sans-serif; color: #d8f6ff; white-space: nowrap; }
        #rec-cap b { padding: 4px 10px; border-radius: 8px; background: linear-gradient(90deg,#19e6a0,#22e5ff); color: #02060a; font: 700 15px "JetBrains Mono", monospace; letter-spacing: .12em; }
        #rec-cur { position: fixed; z-index: 100000; width: 26px; height: 26px; margin: -4px 0 0 -4px; pointer-events: none;
          background: no-repeat center/contain url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 2l7.5 19 2.6-7.9L21 10.5z' fill='white' stroke='black' stroke-width='1.2'/%3E%3C/svg%3E");
          filter: drop-shadow(0 0 6px rgba(34,229,255,.8)); }
        #rec-rip { position: fixed; z-index: 99999; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; border: 3px solid #22e5ff; pointer-events: none; opacity: 0; }
        /* the DexScreener chart can't load in the recording sandbox: show the live card on its own */
        .tk-grid { grid-template-columns: minmax(0, 640px) !important; justify-content: center; }
        .tk-chart { display: none !important; }`;
      document.head.appendChild(css);
      const cap = document.createElement("div"); cap.id = "rec-cap"; cap.style.opacity = "0"; document.body.appendChild(cap);
      const cur = document.createElement("div"); cur.id = "rec-cur"; document.body.appendChild(cur);
      const rip = document.createElement("div"); rip.id = "rec-rip"; document.body.appendChild(rip);
      const p = window.__recPos || { x: 1100, y: 600 };
      cur.style.left = p.x + "px"; cur.style.top = p.y + "px";
      window.__cur = (x, y) => { cur.style.left = x + "px"; cur.style.top = y + "px"; };
      window.__rip = (x, y, k) => { rip.style.left = x + "px"; rip.style.top = y + "px"; rip.style.opacity = String(1 - k); rip.style.transform = `scale(${1 + k * 3})`; };
      window.__cap = (n, text, o = 1) => { cap.innerHTML = (n ? `<b>${n}</b>` : "") + `<span>${text}</span>`; cap.style.opacity = text ? String(o) : "0"; };
    });
  });

  const frames = [];
  let idx = 0;
  const shot = async (dur = 1 / FPS) => {
    const file = `${OUT}/${String(idx++).padStart(5, "0")}.jpg`;
    await page.screenshot({ path: file, type: "jpeg", quality: 90, timeout: 10000 });
    frames.push({ file, dur });
  };
  const hold = (sec) => shot(sec);
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  let mouse = { x: 1100, y: 600 };
  const syncCur = () => page.evaluate(([x, y]) => window.__cur && window.__cur(x, y), [mouse.x, mouse.y]);
  const moveTo = async (x, y, n = 22) => {
    const from = { ...mouse };
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n);
      mouse = { x: from.x + (x - from.x) * k, y: from.y + (y - from.y) * k };
      await page.mouse.move(mouse.x, mouse.y);
      await syncCur();
      await shot();
    }
  };
  const ripple = async (n = 8) => {
    for (let i = 0; i <= n; i++) { await page.evaluate(([x, y, k]) => window.__rip && window.__rip(x, y, k), [mouse.x, mouse.y, i / n]); await shot(); }
  };
  const caption = async (n, text) => {
    for (let i = 1; i <= 6; i++) { await page.evaluate(([n, t, o]) => window.__cap && window.__cap(n, t, o), [n, text, i / 6]); await shot(); }
  };
  const center = async (sel) => { const bx = await page.locator(sel).first().boundingBox(); return [bx.x + bx.width / 2, bx.y + bx.height / 2]; };
  const scrollTo = async (target, n = 40) => {
    const from = await page.evaluate(() => window.scrollY);
    for (let i = 1; i <= n; i++) { await page.evaluate((y) => window.scrollTo(0, y), Math.round(from + (target - from) * ease(i / n))); await shot(); }
  };
  const go = async (path, ready) => {
    await page.addInitScript(([x, y]) => { window.__recPos = { x, y }; }, [mouse.x, mouse.y]);
    await page.goto(BASE + path);
    await page.evaluate(() => document.fonts.ready);
    if (ready) await ready();
    await page.waitForTimeout(250);
    await syncCur();
  };
  const topOf = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + window.scrollY - 90, sel);
  // Deep-link a scan, keep ~1 s of "Scanning…", then bring the key line of the report to the middle of the screen.
  const scanAndShow = async (ca, n, text, needle) => {
    await go(`/agent?ca=${ca}`);
    await caption(n, text);
    let waited = 0;
    while (!(await page.$(".share-bar"))) { await shot(); if (++waited > 600) throw new Error("scan timed out"); }
    if (waited > 30) { const tail = frames.splice(frames.length - waited, waited); frames.push(...tail.filter((_, i) => i % Math.ceil(waited / 30) === 0)); }
    await page.evaluate(() => window.scrollTo(0, 0)); // undo the jump to the input box, then glide down
    await shot();
    const target = await page.evaluate((t) => {
      const li = [...document.querySelectorAll("#chatLog li")].reverse().find((x) => x.textContent.includes(t));
      const log = document.getElementById("chatLog");
      log.scrollTop = Math.max(0, li.offsetTop - log.clientHeight / 2);
      const r = li.getBoundingClientRect();
      return Math.max(0, Math.round(r.top + window.scrollY - window.innerHeight / 2));
    }, needle);
    await scrollTo(target, 36);
    const [x, y] = await page.evaluate((t) => {
      const li = [...document.querySelectorAll("#chatLog li")].reverse().find((x) => x.textContent.includes(t));
      li.style.background = "rgba(34,229,255,.10)"; li.style.borderRadius = "6px"; li.style.outline = "1px solid rgba(34,229,255,.45)";
      const r = li.getBoundingClientRect();
      return [r.left + Math.min(r.width / 2, 320), r.top + r.height / 2];
    }, needle);
    await moveTo(x, y, 24);
  };

  // A wallet extension is present but not connected (so the button reads "Connect wallet"); it never signs anything.
  await page.addInitScript(() => {
    window.ethereum = { request: async ({ method }) => (method === "eth_accounts" ? [] : Promise.reject(new Error("recording"))), on() {} };
    localStorage.setItem("lyno.perps.net", "mainnet");
    window.setInterval = () => 0; // keep the board still while frames are captured
  });
  const setLev = async (from, to, n = 30) => {
    for (let i = 1; i <= n; i++) {
      const v = Math.round(from + (to - from) * ease(i / n));
      await page.evaluate((v) => { const s = document.getElementById("ppLev"); s.value = v; s.dispatchEvent(new Event("input")); }, v);
      await shot();
    }
  };

  // ---------- 1 · the board ----------
  await go("/perps", () => page.waitForSelector(".pp-mkt", { timeout: 60000 }));
  await hold(0.4);
  await caption("NEW", "Perps on Lyno: long or short with leverage");
  await moveTo(700, 330, 20);
  await hold(1.0);
  await scrollTo(250, 36);

  // ---------- 2 · pick a market ----------
  await caption("1", "Live Hyperliquid markets, straight from the API");
  const [qx, qy] = await center("#ppSearch");
  await moveTo(qx, qy, 22);
  await ripple(6);
  await page.click("#ppSearch");
  for (const ch of "BTC") { await page.keyboard.type(ch); await shot(); await shot(); }
  await hold(0.4);
  const [bx, by] = await center('.pp-mkt[data-coin="BTC"]');
  await moveTo(bx, by, 18);
  await ripple(6);
  await page.click('.pp-mkt[data-coin="BTC"]');
  await shot();
  const [hx, hy] = await center(".pp-head .pp-stat:nth-of-type(4)");
  await moveTo(hx, hy, 24);
  await hold(1.4);

  // ---------- 3 · size and leverage ----------
  await caption("2", "Pick a size and your leverage");
  const [sx, sy] = await center("#ppSize");
  await moveTo(sx, sy, 22);
  await ripple(6);
  await page.click("#ppSize");
  for (const ch of "250") { await page.keyboard.type(ch); await shot(); await shot(); }
  const [lx, ly] = await center("#ppLev");
  await moveTo(lx - 60, ly, 20);
  await setLev(3, 10, 34);
  await hold(0.8);

  // ---------- 4 · long or short ----------
  await caption("3", "Long or short, cross or isolated");
  const [shx, shy] = await center('[data-side="short"]');
  await moveTo(shx, shy, 20);
  await ripple(6);
  await page.click('[data-side="short"]');
  await shot();
  await hold(0.9);
  const [lgx, lgy] = await center('[data-side="long"]');
  await moveTo(lgx, lgy, 20);
  await ripple(6);
  await page.click('[data-side="long"]');
  await shot();
  const [mx, my] = await center('[data-mode="isolated"]');
  await moveTo(mx, my, 18);
  await ripple(6);
  await page.click('[data-mode="isolated"]');
  await shot();
  await hold(0.6);

  // ---------- 5 · see the numbers first ----------
  await caption("4", "Margin and liquidation estimate before you trade");
  const [ux, uy] = await center(".pp-sum");
  await moveTo(ux + 60, uy, 22);
  await hold(1.6);
  const [gx, gy] = await center("#ppGo");
  await moveTo(gx, gy, 20);
  await hold(0.8);

  // ---------- 6 · non-custodial ----------
  await caption("5", "Signed in your wallet, sent straight to Hyperliquid");
  await page.evaluate(() => (document.querySelector(".pp-modal").hidden = false));
  await shot();
  const [kx, ky] = await center(".pp-dialog li:nth-child(2)");
  await moveTo(kx, ky, 24);
  await hold(2.4);
  await page.evaluate(() => (document.querySelector(".pp-modal").hidden = true));
  await shot();

  // ---------- 7 · how it works ----------
  await scrollTo(await page.evaluate(() => document.getElementById("how-perps").getBoundingClientRect().top + window.scrollY - 140), 44);
  await caption("6", "Connect · enable trading once · long or short");
  const [wx, wy] = await center(".sg-explain div:nth-child(2)");
  await moveTo(wx, wy, 24);
  await hold(2.2);

  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  console.log("frames", frames.length, "video seconds", frames.reduce((s, f) => s + f.dur, 0).toFixed(1), "errors", errs);
  await b.close();
})();
