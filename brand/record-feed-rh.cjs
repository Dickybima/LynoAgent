// Records the New on Robinhood Chain walkthrough frame by frame (same technique as record-feed.cjs).
// Usage: node record-feed-rh.cjs <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs");
const [, , BASE, OUT] = process.argv;
const FAKE_USDC = "0x72a0431c0a7f1e23d1c71df4a0b3210d1c8ada61"; // launchpad token calling itself "USD Coin"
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
  const FAKE_NVDA = "0x72EAd0C700F07B645a8f91badd82be5C545b9D37";
  await page.addInitScript(() => { window.setInterval = () => 0; }); // keep the feed still while frames are captured

  // ---------- 1 · the radar on the home page ----------
  await go("/", () => page.waitForSelector("#new-on-robinhood .fd-card", { timeout: 120000 }));
  await hold(0.4);
  await caption("NEW", "A live radar for every Robinhood Chain launch");
  const snipTop = await page.evaluate(() => document.getElementById("new-on-robinhood").getBoundingClientRect().top + window.scrollY - 70);
  await scrollTo(snipTop, 48);
  await hold(1.4);
  const [ax, ay] = await center(".fd-all");
  await moveTo(ax, ay, 28);
  await ripple();

  // ---------- 2 · the full feed ----------
  await go("/new", () => page.waitForSelector(".fd-card", { timeout: 120000 }));
  await caption("NEW", "Pons and every other launchpad, scanned as each pool opens");
  await moveTo(1000, 430, 18);
  await hold(1.2);
  await scrollTo(380, 50);
  await hold(1.0);
  await scrollTo(0, 36);
  await hold(0.4);
  await caption("NEW", "Filter by risk in one click");
  for (const f of ["medium", "all"]) {
    const [fx, fy] = await center(`.fd-filters button[data-f="${f}"]`);
    await moveTo(fx, fy, 20);
    await ripple(7);
    await page.mouse.click(fx, fy);
    await shot();
    await hold(0.9);
  }

  // ---------- 3 · a copy of a Stock Token gets caught ----------
  await go(`/agent?ca=${FAKE_NVDA}`, () => page.waitForSelector(".share-bar", { timeout: 120000 }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await caption("NEW", "Copies get caught: this NVDA is not the real Stock Token");
  const target = await page.evaluate(() => {
    const log = document.getElementById("chatLog");
    const li = [...log.querySelectorAll("li")].reverse().find((x) => /Copies an official Robinhood asset/.test(x.textContent));
    const pos = li.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop - log.clientHeight / 2;
    return Math.max(0, Math.min(pos, log.scrollHeight - log.clientHeight));
  });
  const start = await page.evaluate(() => document.getElementById("chatLog").scrollTop);
  for (let i = 1; i <= 40; i++) {
    await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), start + (target - start) * ease(i / 40));
    await shot();
  }
  const [lx, ly] = await page.evaluate(() => {
    const li = [...document.querySelectorAll("#chatLog li")].reverse().find((x) => /Copies an official Robinhood asset/.test(x.textContent));
    li.style.background = "rgba(255,77,109,.12)"; li.style.borderRadius = "6px"; li.style.outline = "1px solid rgba(255,77,109,.5)";
    const r = li.getBoundingClientRect();
    return [r.left + Math.min(r.width / 2, 320), r.top + r.height / 2];
  });
  await moveTo(lx, ly, 24);
  await hold(2.8);

  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  console.log("frames", frames.length, "video seconds", frames.reduce((s, f) => s + f.dur, 0).toFixed(1), "errors", errs);
  await b.close();
})();
