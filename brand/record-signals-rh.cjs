// Records the Robinhood Chain Signals walkthrough frame by frame (same technique as record-signals.cjs).
// Usage: node record-signals-rh.cjs <baseUrl> <outDir>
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

  // ---------- 1 · the board ----------
  // Frame-by-frame recording runs much slower than real time, so freeze the page's 60 s auto-refresh
  // (it would re-render the cards mid-shot and close the open rug-pattern panel).
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await go("/signals", () => page.waitForSelector(".sg-card", { timeout: 120000 }));
  await page.evaluate(() => document.querySelectorAll(".sg-rug").forEach((d) => (d.open = false)));
  await hold(0.4);
  await caption("NEW", "Signals, now on Robinhood Chain: what's moving, read from the chain");
  await moveTo(700, 300, 20);
  await hold(1.2);
  await scrollTo(250, 40);
  await hold(0.4);

  // ---------- 2 · market signals on one card ----------
  await caption("NEW", "Momentum, volume spikes, buy vs sell pressure");
  const [px, py] = await center(".sg-card .sg-price");
  await moveTo(px, py, 24);
  await hold(0.8);
  const [bx, by] = await center(".sg-card .sg-bs");
  await moveTo(bx, by, 18);
  await hold(0.8);
  const [lx, ly] = await center(".sg-card .sg-signals");
  await moveTo(lx, ly, 18);
  await hold(1.2);

  // ---------- 3 · rug-risk patterns ----------
  await caption("NEW", "Six rug-risk patterns, checked for every token");
  // pick the card with the most rug patterns and bring it into view
  const rugIdx = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".sg-card")];
    let best = 0, max = -1;
    cards.forEach((c, i) => { const n = Number(c.querySelector(".sg-rug summary b").textContent.split("/")[0]); if (n > max) { max = n; best = i; } });
    return best;
  });
  const cardTop = await page.evaluate((i) => document.querySelectorAll(".sg-card")[i].getBoundingClientRect().top + window.scrollY - 90, rugIdx);
  await scrollTo(cardTop, 36);
  const sumSel = `.sg-card:nth-of-type(${rugIdx + 1}) .sg-rug summary`;
  const [sx, sy] = await center(sumSel);
  await moveTo(sx, sy, 22);
  await ripple(7);
  await page.evaluate((i) => (document.querySelectorAll(".sg-card")[i].querySelector(".sg-rug").open = true), rugIdx);
  await shot();
  await hold(0.5);
  // bring the whole pattern list on screen
  const rugTop = await page.evaluate((i) => {
    const d = document.querySelectorAll(".sg-card")[i].querySelector(".sg-rug");
    const r = d.getBoundingClientRect();
    return r.top + window.scrollY - (window.innerHeight - r.height) / 2;
  }, rugIdx);
  await scrollTo(Math.max(0, Math.round(rugTop)), 34);
  const [rx, ry] = await center(`.sg-card:nth-of-type(${rugIdx + 1}) .sg-rug ul`);
  await moveTo(rx + 120, ry, 18);
  await hold(2.8);

  // ---------- 4 · filters ----------
  await scrollTo(0, 36);
  await caption("NEW", "Filter for warning signs — or for momentum");
  for (const f of ["rug", "momentum", "all"]) {
    const [fx, fy] = await center(`.fd-filters button[data-f="${f}"]`);
    await moveTo(fx, fy, 18);
    await ripple(6);
    await page.mouse.click(fx, fy);
    await shot();
    await hold(f === "all" ? 0.6 : 1.3);
  }
  await moveTo(900, 520, 18);
  await hold(1.0);

  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  console.log("frames", frames.length, "video seconds", frames.reduce((s, f) => s + f.dur, 0).toFixed(1), "errors", errs);
  await b.close();
})();
