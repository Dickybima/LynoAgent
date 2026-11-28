// Records the "What's new" walkthrough frame by frame (same technique as record-agent.cjs).
// Usage: node record-update.cjs <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs");
const [, , BASE, OUT] = process.argv;
const CA = "0x668bd3bb912cf69e8b6f747676901f3daa43b7ef";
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

  // ---------- 1/4 · $LYNO live on the homepage ----------
  await go("/", () => page.waitForFunction(() => document.getElementById("tkUpdated")?.textContent.startsWith("Updated"), null, { timeout: 45000 }));
  await hold(0.5);
  await caption("NEW 1/4", "$LYNO, read live on the homepage");
  const tokenTop = await page.evaluate(() => document.getElementById("token").getBoundingClientRect().top + window.scrollY - 70);
  await scrollTo(tokenTop, 48);
  await hold(1.2);
  const [cx, cy] = await center("#tkCopy");
  await moveTo(cx, cy, 26);
  await ripple();
  await page.evaluate(() => { const b = document.getElementById("tkCopy"); b.textContent = "COPIED"; });
  await hold(0.9);
  const [fx, fy] = await center("#tkScan");
  await moveTo(fx, fy, 22);
  await hold(1.0);

  // ---------- 2/4 · Share any scan on X ----------
  await go(`/agent?ca=${CA}`, () => page.waitForSelector(".share-bar", { timeout: 60000 }));
  await page.evaluate(() => { const l = document.getElementById("chatLog"); l.scrollTop = 0; });
  await page.evaluate(() => window.scrollTo(0, 190));
  await caption("NEW 2/4", "Share any scan on X in one click");
  const { from, max } = await page.evaluate(() => {
    const l = document.getElementById("chatLog");
    const h = l.querySelectorAll(".token-head");
    return { from: Math.min(h[h.length - 1].offsetTop - 40, l.scrollHeight - l.clientHeight), max: l.scrollHeight - l.clientHeight };
  });
  for (let i = 0; i <= 50; i++) {
    await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), from + (max - from) * ease(i / 50));
    await shot();
  }
  await hold(0.5);
  const [sx, sy] = await center(".share-bar a");
  await moveTo(sx, sy, 26);
  await page.evaluate(() => { const a = document.querySelector(".share-bar a"); a.style.borderColor = "#22e5ff"; a.style.color = "#22e5ff"; });
  await ripple();
  await hold(1.4);

  // ---------- 3/4 · Live network status ----------
  await go("/status", () => page.waitForSelector(".st-row", { timeout: 45000 }));
  await caption("NEW 3/4", "Live status for every data source Lyno reads");
  await moveTo(1200, 480, 20);
  await hold(1.0);
  await scrollTo(260, 50);
  await hold(1.6);

  // ---------- 4/4 · Security & known limits ----------
  await go("/security");
  await caption("NEW 4/4", "Security & known limits, in plain words");
  await hold(1.2);
  const limitsTop = await page.evaluate(() => document.getElementById("limits").getBoundingClientRect().top + window.scrollY - 90);
  await scrollTo(Math.round(limitsTop * 0.45), 40);
  await hold(1.0);
  await scrollTo(limitsTop, 40);
  await hold(2.0);

  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  console.log("frames", frames.length, "video seconds", frames.reduce((s, f) => s + f.dur, 0).toFixed(1), "errors", errs);
  await b.close();
})();
