// node slow.js <url> <desktop|phone> [fake]: 2 Mbps / 150 ms, cache off, workers blocked.
// Reports when the first screen's photo painted, when the hero effect was ready, when the curtain lifted,
// and what had been downloaded by then. "fake" pretends the browser reports a fast 4g link.
const { chromium } = require("playwright");
(async () => {
  const [url, dev = "desktop", fake] = process.argv.slice(2);
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext(dev === "phone"
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: "block" }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  const p = await ctx.newPage();
  if (fake) await p.addInitScript(() => Object.defineProperty(navigator, "connection", { get: () => ({ downlink: 10, effectiveType: "4g", saveData: false, addEventListener() {} }) }));
  await p.addInitScript(() => {
    window.__ev = {};
    const mark = k => { if (!(k in window.__ev)) window.__ev[k] = Math.round(performance.now()); };
    document.addEventListener("load", e => { const t = e.target; if (t.tagName === "IMG") { const r = t.getBoundingClientRect(); if (t.id === "bareImg") mark("bare"); else if (r.width && r.bottom > 0 && r.top < innerHeight) mark("onscreen:" + (t.currentSrc || t.src).split("/").pop()); } }, true);
    new MutationObserver(() => { const g = document.getElementById("garden"), i = document.getElementById("intro");
      if (g && g.classList.contains("ready")) mark("heroReady"); if (i && i.classList.contains("done")) mark("curtain"); }).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 2e6 / 8, uploadThroughput: 1e6 / 8 });
  const reqs = {}; const t0 = Date.now();
  cdp.on("Network.responseReceived", e => { reqs[e.requestId] = Object.assign(reqs[e.requestId] || {}, { url: e.response.url, type: e.type }); });
  cdp.on("Network.loadingFinished", e => { reqs[e.requestId] = Object.assign(reqs[e.requestId] || {}, { bytes: e.encodedDataLength, end: Date.now() - t0 }); });
  await p.goto(url, { waitUntil: "commit" });
  for (let i = 0; i < 160; i++) { await p.waitForTimeout(250); const ev = await p.evaluate(() => window.__ev); if (ev.heroReady && ev.curtain && ev.bare) break; }
  await p.waitForTimeout(500);
  const ev = await p.evaluate(() => window.__ev);
  const by = (until) => { const o = {}; Object.values(reqs).filter(r => r.end != null && r.end <= until).forEach(r => { const k = /image/i.test(r.type) ? "img" : /script/i.test(r.type) ? "js" : /font/i.test(r.type) ? "font" : "other"; o[k] = (o[k] || 0) + Math.round(r.bytes / 1024); }); return o; };
  const imgs = Object.values(reqs).filter(r => r.end != null && /image/i.test(r.type) && r.end <= (ev.heroReady || 1e9) + 300).map(r => r.url.split("/").pop() + "@" + r.end);
  console.log(JSON.stringify({ dev, fake: !!fake, bare: ev.bare, heroReady: ev.heroReady, curtain: ev.curtain, kbByBare: by(ev.bare || 0), kbByReady: by(ev.heroReady || 1e9), imgsByReady: imgs }));
  await b.close();
})();
