// Records a smooth walkthrough of the Agent page, frame by frame.
// Every small action (a mouse step, one typed character, one scroll step) is followed by a
// screenshot that is assigned exactly 1/30 s, so the final video plays at a true 30 fps no
// matter how long each screenshot takes. Holds are a single frame with a longer duration.
// Usage: node record-agent.cjs <baseUrl> <outDir>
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

  // Overlay: step caption + visible cursor + click ripple. Transitions are off so every frame is exact.
  await page.addInitScript(() => {
    window.addEventListener("DOMContentLoaded", () => {
      const css = document.createElement("style");
      css.textContent = `
        #rec-cap { position: fixed; right: 36px; top: 84px; z-index: 99999; display: flex; align-items: center; gap: 18px;
          padding: 12px 22px; border-radius: 14px; background: rgba(2,6,10,.92); border: 1.5px solid rgba(34,229,255,.55);
          box-shadow: 0 0 40px rgba(34,229,255,.25); font: 600 22px "Space Grotesk", sans-serif; color: #d8f6ff; white-space: nowrap; }
        #rec-cap b { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(90deg,#19e6a0,#22e5ff); color: #02060a; font: 700 18px "JetBrains Mono", monospace; }
        #rec-cur { position: fixed; z-index: 100000; width: 26px; height: 26px; margin: -4px 0 0 -4px; pointer-events: none;
          background: no-repeat center/contain url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 2l7.5 19 2.6-7.9L21 10.5z' fill='white' stroke='black' stroke-width='1.2'/%3E%3C/svg%3E");
          filter: drop-shadow(0 0 6px rgba(34,229,255,.8)); }
        #rec-rip { position: fixed; z-index: 99999; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; border: 3px solid #22e5ff; pointer-events: none; opacity: 0; }`;
      document.head.appendChild(css);
      const cap = document.createElement("div"); cap.id = "rec-cap"; cap.style.opacity = "0"; document.body.appendChild(cap);
      const cur = document.createElement("div"); cur.id = "rec-cur"; document.body.appendChild(cur);
      const rip = document.createElement("div"); rip.id = "rec-rip"; document.body.appendChild(rip);
      const p = window.__recPos || { x: 900, y: 500 };
      cur.style.left = p.x + "px"; cur.style.top = p.y + "px";
      window.__cur = (x, y) => { cur.style.left = x + "px"; cur.style.top = y + "px"; };
      window.__rip = (x, y, k) => { rip.style.left = x + "px"; rip.style.top = y + "px"; rip.style.opacity = String(1 - k); rip.style.transform = `scale(${1 + k * 3})`; };
      window.__cap = (n, text, o = 1) => { cap.innerHTML = n ? `<b>${n}</b><span>${text}</span>` : `<span>${text}</span>`; cap.style.opacity = text ? String(o) : "0"; };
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
  let mouse = { x: 900, y: 500 };

  const moveTo = async (x, y, frames = 22) => {
    const from = { ...mouse };
    for (let i = 1; i <= frames; i++) {
      const k = ease(i / frames);
      const px = from.x + (x - from.x) * k, py = from.y + (y - from.y) * k;
      await page.mouse.move(px, py);
      await page.evaluate(([x, y]) => window.__cur && window.__cur(x, y), [px, py]);
      await shot();
    }
    mouse = { x, y };
  };
  const center = async (sel) => {
    const bx = await page.locator(sel).first().boundingBox();
    return [bx.x + bx.width / 2, bx.y + bx.height / 2];
  };
  const ripple = async (n = 9) => {
    for (let i = 0; i <= n; i++) {
      await page.evaluate(([x, y, k]) => window.__rip && window.__rip(x, y, k), [mouse.x, mouse.y, i / n]);
      await shot();
    }
  };
  const caption = async (n, text) => {
    for (let i = 1; i <= 6; i++) { await page.evaluate(([n, t, o]) => window.__cap && window.__cap(n, t, o), [n, text, i / 6]); await shot(); }
  };

  // ---------- Step 1: home → Agent ----------
  await page.goto(BASE + "/");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.evaluate(([x, y]) => window.__cur(x, y), [mouse.x, mouse.y]);
  await hold(0.6);
  await caption("1", "Open www.lynoagent.com — click “Try it without setup”");
  await hold(0.8);
  const [bx, by] = await center('a.btn.ghost[href="agent.html"]');
  await moveTo(bx, by, 28);
  await hold(0.25);
  await ripple();
  await page.evaluate(([x, y]) => (window.__recPos = { x, y }), [mouse.x, mouse.y]);
  await page.addInitScript(([x, y]) => { window.__recPos = { x, y }; }, [mouse.x, mouse.y]);
  await Promise.all([page.waitForURL(/agent/), page.mouse.click(bx, by)]);
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.evaluate(([x, y]) => window.__cur(x, y), [mouse.x, mouse.y]);
  await caption("1", "The Lyno Agent scanner");
  await hold(0.6);
  // bring the whole chat box into view
  for (let i = 1; i <= 24; i++) { await page.evaluate((y) => window.scrollTo(0, y), Math.round(190 * ease(i / 24))); await shot(); }
  await hold(0.4);

  // ---------- Step 2: paste the CA ----------
  await caption("2", "Paste any Elysium contract address (CA)");
  const [ix, iy] = await center("#chatText");
  await moveTo(ix - 200, iy, 26);
  await ripple(7);
  await page.mouse.click(ix - 200, iy);
  await hold(0.3);
  for (const ch of CA) { await page.keyboard.type(ch); await shot(); await shot(); }
  await hold(0.6);

  // ---------- Step 3: scan ----------
  await caption("3", "Hit Scan — Lyno reads the chain");
  const [sx, sy] = await center("#sendBtn");
  await moveTo(sx, sy, 24);
  await hold(0.2);
  await ripple(7);
  await page.mouse.click(sx, sy);
  // the real network wait: keep filming the "Scanning…" state, capped so the video doesn't drag
  let waited = 0;
  while (!(await page.$(".token-head"))) {
    await shot(); waited++;
    if (waited > 400) throw new Error("scan timed out");
  }
  // drop surplus waiting frames beyond ~1.6 s
  const surplus = waited - 48;
  if (surplus > 0) {
    const tail = frames.splice(frames.length - waited, waited);
    const keep = tail.filter((_, i) => i % Math.ceil(waited / 48) === 0);
    frames.push(...keep);
  }
  await page.waitForTimeout(200);
  await hold(0.8);

  // ---------- Step 4: read the report ----------
  await caption("4", "Get the full report: market, holders, contract checks, verdict");
  await moveTo(1180, 520, 20);
  const { from, max } = await page.evaluate(() => {
    const l = document.getElementById("chatLog");
    const h = l.querySelectorAll(".token-head");
    return { from: Math.min(h[h.length - 1].offsetTop - 40, l.scrollHeight - l.clientHeight), max: l.scrollHeight - l.clientHeight };
  });
  await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), from);
  await hold(1.4);
  const N = 75;
  for (let i = 1; i <= N; i++) {
    await page.evaluate((y) => (document.getElementById("chatLog").scrollTop = y), from + (max - from) * ease(i / N));
    await shot();
  }
  await hold(1.8);
  await caption("", "Works for Ethereum, Base, BNB Chain and Solana too");
  await hold(2.2);

  fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
  const total = frames.reduce((s, f) => s + f.dur, 0);
  console.log("frames", frames.length, "video seconds", total.toFixed(1), "errors", errs);
  await b.close();
})();
