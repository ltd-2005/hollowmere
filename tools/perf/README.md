# Speed checks

The before/after numbers in the pull requests come from these. They need Node and Playwright (`npm i -D playwright`).
Serve the site with `node tools/perf/serve.js . 8080` (gzip like GitHub Pages; `python3 -m http.server` works too, without gzip).

- `slow.js <url> desktop|phone [fake]`: a 2 Mbps link with 150 ms latency, cache off. When the hero photo painted, when the moss effect was ready, when the curtain lifted, and what was downloaded by then. `fake` makes the browser report a fast link, as many slow links do.
- `blank.js <url> <mbps> [desktop|phone]`: a fast top-to-bottom scroll; counts photos that were on screen but not painted yet.
- `frames.js <url> desktop|phone [runs]`: the whole page scrolled at 4x CPU slowdown; frames over 33 ms, overall and below the hero.

They run in headless Chromium, whose WebGL runs on the CPU, so the hero costs far more there than on a real graphics chip. Compare runs of the same script against each other, not against a real phone.
