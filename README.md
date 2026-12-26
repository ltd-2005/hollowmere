# Hollowmere Garden

**Live site: https://ltd-2005.github.io/hollowmere/** (GitHub Pages)  
Also live on Netlify: https://hollow-mere.netlify.app and Vercel: https://hollowmere-eight.vercel.app

Promo site for a woodland garden that is open all year. It is one page with no build step.

## What's on the page

- **Intro:** a dark curtain with the wordmark lifts away, on a curve, once the hero pictures have loaded (shorter on repeat visits in the same session).
- **Hero:** the picture fills the whole screen, and the next section only shows once you scroll. The background is a bare branch. When the cursor moves near it, moss creeps along the bark and wildflowers open around the cursor, then fade back to bare wood behind it. Light mode uses the day pictures and dark mode uses the night ones. The headline stands up letter by letter. Then "in bloom" comes alive: its sunlit-moss letters rise, swell and lean toward the cursor, warming to petal pink as it nears, and small flowers open on the letters where the cursor passes and close again behind it. The dot of the i and the full stop are buds that open too, and a quick pass over open flowers shakes a few petals loose. With no mouse, or an idle one, an invisible hand sweeps along the words now and then. With reduced motion the flowers sit open and nothing moves. As you scroll, a pale reading sheet with rounded corners slides over the hero while it sinks and darkens.
- **Opening statement:** a large paragraph whose words light up as you scroll, with small photo pills set into the line.
- **Seasons:** twelve arched month cards in a looping line. The month in the middle stands forward at full size and the rest step back either side, drifting in from one edge and out at the other. Arrow buttons, a strip of month names, the arrow keys, dragging, swiping or a sideways trackpad swipe move the line, and clicking a card brings it to the middle. Under a mouse the whole line leans with the pointer and the card being pointed at turns toward it with a gloss across the photo. The month's name, place and a short note sit under the line; each new month slides and fades in, then a highlight runs through its name letter by letter. With reduced motion the line jumps straight to the month and nothing tilts.
- **The grounds:** a drawn map of the six areas that sketches itself in. Picking an area in the list lights it up and draws the path to it from the gate.
- **Interlude:** a photo that opens from a small arched window to the full screen, with the quote lighting up word by word.
- **In flower this week:** a big moving line of plant names that speeds up and leans with your scroll.
- **Visit:** four figures linked by hairlines to an arched photo of the gate, then two panels: opening hours with a live open/closed status and a day timeline (UK time), and a ticket with a counter and running total.
- **Membership:** a dark band that rises with a domed top, a membership card that tilts toward the pointer, and a checklist that draws its ticks.
- **Journal:** a lead story with a "Read" tag that follows the pointer, and two smaller stories.
- **Footer:** on screens where it fits, the page lifts away to show it, and a full-width wordmark stands up letter by letter.
- **Section breaks:** hand-drawn stems with leaves that grow across the page as you scroll past.
- **Scrolling:** the Daybook scroll engine. Mouse-wheel scrolling glides smoothly, nav links glide to their section, and the highlighted nav link and the address bar follow the section on screen. The nav gathers into a floating capsule past the hero.
- **On phones:** the page is about a fifth shorter. Section spacing is tighter. Seasons drops the line that repeats the opening statement. The grounds list shows names and walking times, and only the picked area opens to show its note. The four visit figures sit two by two. Opening hours and tickets share one spot with a switch above them ("Book tickets" links open the tickets side). The membership card photo is dropped and the meadow arch is smaller. The footer keeps only the address and today's hours (the link columns repeat the menu). For speed, the hero draws at up to 1.5x pixel density and only around the growing moss, with the still picture showing everywhere else. The month cards that are off screen are not drawn. Every scroll frame measures the page once before it changes anything.
- **Reduced motion:** every reveal becomes a plain fade or shows at once, and nothing moves on scroll.

All names, prices and copy are placeholders.

## Type and copy rules

- Two typefaces only: Bricolage Grotesque for headings and big figures, Source Serif 4 for everything else.
- No em-dashes or en-dashes. Write ranges with "to" (09:00 to 16:30).
- No eyebrow text: no small label line above a heading, a marquee or a story title.
- No dots: no status lights, no dot markers, no middle dots or bullets. Use a comma or a full stop between two facts.

## Photos

The section photos live in `assets/photos/` at two to four widths each, as AVIF with a WebP fallback (slots, widths and how to rebuild them are in `assets/photos/README.md`). The page measures each frame and tells the browser how wide it really is, so a phone showing a card 280px wide downloads the 720 file, not the 1080 one, and no screen is sent more than 2x.

Loading order, first screen first:
- The bare branch comes first, in AVIF (preloaded from the page head). The curtain lifts as soon as it is painted. The moss picture and the mask only start once it is in, so on a slow link nothing shares its bandwidth.
- Every photo below the fold is held while the hero arrives (a small script in the page head holds them as the page is parsed). A photo that is on screen, or within a quarter screen of it, goes at once, so a jump from the nav never waits.
- Once the hero is in (or after 8 seconds), every photo within two screens of the viewport loads straight away, and when the page has finished loading the rest follow in the background, nearest first and three at a time, so they are already there when you scroll to them. In Seasons, the cards in view get their photos as soon as the line is within two screens, and the other months are fetched in the background too.
- On a slow link (3G, a reported speed under 3 Mbps, or `?slow` in the address to test it) every photo first loads at 1x, then each is sharpened, nearest first, once all are in. With Save-Data on or a 2G connection, only the near-screen loading runs.

Return visits: `_headers` lets browsers on Netlify reuse pictures they already have (checked in the background after an hour). GitHub Pages cannot set cache rules, so `sw.js` (a service worker that only handles pictures, never the page or its scripts) serves pictures from the browser's own store and refreshes a copy in the background once a day. So if you replace a photo, give the new file a new name, or it can show the old one for up to a day. The illustrated map has its area names and walking routes laid over it in the browser. The small photo pills in the opening statement and the flower line come from `assets/pills/`. If a photo is ever missing from the `PHOTOS` list in `assets/site.js`, its slot falls back to a stand-in cut from the hero photography (`assets/stand/`).

## Files

- `index.html`: the markup and CSS.
- `assets/hero.js`: the WebGL2 moss reveal, with a 2D canvas fallback.
- `assets/bloom.js`: the "in bloom" letters and flowers in the hero headline.
- `assets/site.js`: the intro, theme toggle, menu, text and photo reveals, month cards, map, stems, marquee, opening hours, ticket counter, member card, footer and the scroll engine. The `PHOTOS` list at the top says which real photos are in place.
- `assets/stand/`: stand-in pictures cut from the hero photography.
- `assets/photos/`: the section photos.
- `assets/pills/`: small crops of those photos for the opening statement and the flower line.
- `assets/bare.*`, `assets/mossy.*`, `assets/mask.webp`: the day picture pair, as AVIF (what most browsers load) and WebP. In the mask, the red channel marks moss and the green channel marks flower heads. The mask is lossless so those channels stay exact.
- `assets/night-*`: the night picture pair.
- `favicon.svg`, `favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `site.webmanifest`: the sprout from the wordmark, in moss on bark, as the site icon.
- `tools/make-photos.py`: builds the section photos from the original PNGs, at each width, with quality picked by measurement (SSIM 0.96 or better).
- `tools/make-hero.py`: builds the hero pictures' AVIF copies, never softer than the WebP by the same measure.
- `sw.js`: the pictures-only service worker for return visits.
- `.github/workflows/pages.yml`: publishes the site to GitHub Pages on every push to `main`. It copies only the files the page serves, so every path in the page must stay relative (no leading `/`), since the site lives under `/hollowmere/` there.
- `_headers`: Netlify's cache rules for the pictures. GitHub Pages ignores it (`sw.js` covers it there).

## Run it locally

Open it through a local web server, not as a file. Browsers block WebGL from reading images loaded from `file://`.

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Hosting

All three hosts deploy `main` on their own, so a merged pull request shows up on each within a few minutes.

- GitHub Pages: https://ltd-2005.github.io/hollowmere/ (the `GitHub Pages` workflow; repo Settings > Pages > Source must be "GitHub Actions").
- Netlify: https://hollow-mere.netlify.app (Netlify project `hollow-mere`, production branch `main`).
- Vercel: https://hollowmere-eight.vercel.app (served from the root, no build step). Vercel ignores `_headers`.
