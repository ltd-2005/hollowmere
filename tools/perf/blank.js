// node blank.js <url> <mbps> [desktop|phone]: fast top-to-bottom scroll on a throttled link, count photos on screen but not painted
const { chromium } = require("playwright");
(async () => {
  const [url, mbps = "5", dev = "desktop"] = process.argv.slice(2);
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext(dev === "phone" ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: "block" } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (+mbps * 1e6) / 8, uploadThroughput: 1e6 / 8 });
  let bytes = 0; cdp.on("Network.loadingFinished", e => bytes += e.encodedDataLength);
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(4000);
  const blank = new Set(), H = await p.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < H; y += 450) {
    await p.evaluate(y => scrollTo(0, y), y); await p.waitForTimeout(120);
    (await p.evaluate(() => [...document.images].filter(i => { const r = i.getBoundingClientRect();
      return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(i).visibility !== "hidden" && !(i.complete && i.naturalWidth); })
      .map(i => (i.currentSrc || i.src || i.getAttribute("data-hold-srcset") || "?").split("/").pop()))).forEach(s => blank.add(s));
  }
  await p.waitForTimeout(6000);
  console.log(`${dev} ${mbps} Mbps: ${blank.size} blank`, [...blank].join(" "), "| MB after 10s idle:", (bytes / 1048576).toFixed(2)); await b.close();
})();
