// Records a real walkthrough of the Agent page as timestamped screenshots.
// Usage: node record-agent.cjs <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs");
const [, , BASE, OUT] = process.argv;
const CA = "0x668bd3bb912cf69e8b6f747676901f3daa43b7ef";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));

  // Overlay: step caption + visible cursor + click ripple (injected on every navigation)
  await page.addInitScript(() => {
    window.addEventListener("DOMContentLoaded", () => {
      const css = document.createElement("style");
      css.textContent = `
        #rec-cap { position: fixed; right: 36px; top: 84px; z-index: 99999; display: flex; align-items: center; gap: 18px;
          padding: 12px 22px; border-radius: 14px; background: rgba(2,6,10,.92); border: 1.5px solid rgba(34,229,255,.55);
          box-shadow: 0 0 40px rgba(34,229,255,.25); font: 600 22px "Space Grotesk", sans-serif; color: #d8f6ff; transition: opacity .3s; white-space: nowrap; }
        #rec-cap b { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(90deg,#19e6a0,#22e5ff); color: #02060a; font: 700 18px "JetBrains Mono", monospace; }
        #rec-cur { position: fixed; z-index: 100000; width: 26px; height: 26px; margin: -4px 0 0 -4px; pointer-events: none;
          background: no-repeat center/contain url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 2l7.5 19 2.6-7.9L21 10.5z' fill='white' stroke='black' stroke-width='1.2'/%3E%3C/svg%3E");
          filter: drop-shadow(0 0 6px rgba(34,229,255,.8)); }
        .rec-ripple { position: fixed; z-index: 99999; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; border: 3px solid #22e5ff; pointer-events: none; animation: recr .6s ease-out forwards; }
        @keyframes recr { to { transform: scale(4); opacity: 0; } }`;
      document.head.appendChild(css);
      const cap = document.createElement("div"); cap.id = "rec-cap"; cap.style.opacity = "0"; document.body.appendChild(cap);
      const cur = document.createElement("div"); cur.id = "rec-cur"; cur.style.left = "900px"; cur.style.top = "500px"; document.body.appendChild(cur);
      addEventListener("mousemove", (e) => { cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px"; });
      addEventListener("mousedown", (e) => { const r = document.createElement("div"); r.className = "rec-ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"; document.body.appendChild(r); setTimeout(() => r.remove(), 700); });
      window.__cap = (n, text) => { cap.innerHTML = n ? `<b>${n}</b><span>${text}</span>` : `<span>${text}</span>`; cap.style.opacity = text ? "1" : "0"; };
    });
  });

  // Frame grabber: screenshots as fast as possible, with timestamps
  const frames = [];
  let recording = true;
  let paused = false;
  const t0 = Date.now();
  const grab = (async () => {
    let i = 0;
    while (recording) {
      if (paused) { await new Promise((r) => setTimeout(r, 20)); continue; }
      const t = (Date.now() - t0) / 1000;
      const file = `${OUT}/${String(i).padStart(5, "0")}.jpg`;
      try {
        await page.screenshot({ path: file, type: "jpeg", quality: 90, timeout: 3000 });
        frames.push({ file, t });
        i++;
      } catch (e) { if (!globalThis.__le || globalThis.__le !== e.message.slice(0, 80)) { globalThis.__le = e.message.slice(0, 80); console.error("grab:", globalThis.__le); } await new Promise((r) => setTimeout(r, 30)); }
    }
  })();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const cap = (n, text) => page.evaluate(([n, text]) => window.__cap && window.__cap(n, text), [n, text]);
  const glide = async (sel, steps = 25) => {
    const box = await page.locator(sel).first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
    return box;
  };

  // --- Step 1: home → Agent page
  await page.goto(BASE + "/");
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(900, 560);
  await wait(500);
  await cap("1", "Open www.lynoagent.com — click “Try it without setup”");
  await wait(1200);
  await glide('a.btn.ghost[href="agent.html"]');
  await wait(300);
  paused = true;
  await new Promise((r) => setTimeout(r, 150));
  await page.mouse.down(); await page.mouse.up();
  await page.waitForURL(/agent/);
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  paused = false;
  await wait(300);
  await cap("1", "The Lyno Agent scanner");
  await page.mouse.move(1000, 480);
  await wait(900);
  // bring the whole chat box (incl. the input) into view
  for (let i = 1; i <= 20; i++) { await page.evaluate((y) => window.scrollTo(0, y), Math.round(190 * i / 20)); await wait(25); }
  await wait(600);

  // --- Step 2: paste the CA
  await cap("2", "Paste any Elysium contract address (CA)");
  await glide("#chatText");
  await page.mouse.down(); await page.mouse.up();
  await wait(300);
  await page.type("#chatText", CA, { delay: 28 });
  await wait(700);

  // --- Step 3: scan
  await cap("3", "Hit Scan — Lyno reads the chain");
  await glide("#sendBtn");
  await wait(250);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForSelector(".token-head", { timeout: 45000 });
  await wait(900);

  // --- Step 4: read the report (scroll the chat log)
  await cap("4", "Get the full report: market, holders, contract checks, verdict");
  await page.mouse.move(1180, 520, { steps: 15 });
  const max = await page.evaluate(() => { const l = document.getElementById("chatLog"); return l.scrollHeight - l.clientHeight; });
  const start = await page.evaluate(() => document.getElementById("chatLog").scrollTop);
  // start from the token header, then glide down to the verdict
  const headTop = await page.evaluate(() => { const l = document.getElementById("chatLog"); const h = l.querySelectorAll(".token-head"); return h[h.length - 1].offsetTop - 40; });
  await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), Math.min(headTop, max));
  await wait(1500);
  const from = Math.min(headTop, max);
  const N = 60;
  for (let i = 1; i <= N; i++) {
    await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), from + ((max - from) * i) / N);
    await wait(55);
  }
  await wait(2000);
  await cap("", "Works for Ethereum, Base, BNB Chain and Solana too");
  await wait(2200);

  recording = false;
  await grab;
  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  console.log("frames", frames.length, "duration", frames.at(-1).t.toFixed(1), "s", "errors", errs, "start", start);
  await b.close();
})();
