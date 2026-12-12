// node frames.js <url> <desktop|phone> [runs]: scroll the whole page with wheel notches (desktop) or touch-like scrollBy (phone)
// at 4x CPU throttle; report frames > 33 ms, worst frame, and long-task blocked time
const { chromium } = require("playwright");
(async () => {
  const [url, dev = "desktop", runs = "2"] = process.argv.slice(2);
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-rasterization"] });
  const out = [];
  for (let r = 0; r < +runs; r++) {
    const ctx = await b.newContext(dev === "phone"
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block" }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block" });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await p.goto(url, { waitUntil: "load" });
    await p.waitForTimeout(3500);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await p.evaluate(() => {
      window.__f = []; window.__lt = 0; let last = performance.now();
      const tick = t => { window.__f.push(t - last); (window.__y = window.__y || []).push(scrollY); last = t; if (!window.__stop) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt += Math.max(0, e.duration - 50))).observe({ type: "longtask" });
    });
    const H = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    if (dev === "phone") {
      for (let y = 0; y < H; y += 60) { await p.evaluate(y => scrollTo(0, y), y); await p.waitForTimeout(16); }
    } else {
      await p.mouse.move(700, 450);
      for (let i = 0; i < 400; i++) {
        await p.mouse.wheel(0, 100); await p.waitForTimeout(40);
        if (i % 20 === 19 && await p.evaluate(H => scrollY >= H - 2, H)) break;
      }
    }
    await p.waitForTimeout(800);
    const res = await p.evaluate(() => { window.__stop = 1; const f = window.__f.slice(2), y = window.__y.slice(2), vh = innerHeight; const below = f.filter((x, i) => y[i] > vh * 1.2); return { n: f.length, slow: f.filter(x => x > 33).length, belowN: below.length, belowSlow: below.filter(x => x > 33).length, belowWorst: Math.round(Math.max(...below)), worst: Math.round(Math.max(...f)), blocked: Math.round(window.__lt), endY: Math.round(scrollY) }; });
    out.push(res); await ctx.close();
  }
  console.log(dev, url, JSON.stringify(out));
  await b.close();
})();
