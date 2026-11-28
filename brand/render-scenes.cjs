const { chromium } = require('playwright');
const [,, html, outDir, scene, dur, only] = process.argv;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + html); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(600);
  const D = Number(dur);
  const times = only ? only.split(',').map(Number) : Array.from({ length: Math.round(D * 30) }, (_, i) => i / 30);
  let i = 0;
  for (const t of times) {
    await p.evaluate(([t, s, d]) => window.render(t, s, d), [t, scene, D]);
    await p.screenshot({ path: `${outDir}/${only ? scene + '-' + t : String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
    i++;
  }
  console.log(scene, 'frames', i, 'errors', errs);
  await b.close();
})();
