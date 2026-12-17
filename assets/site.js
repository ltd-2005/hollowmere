/* Hollowmere: page behaviour below the hero.
   Intro, theme, menu, text and photo reveals, the month cards, the grounds map, section-break stems,
   the flower marquee, live opening hours, the ticket counter, the member card, the footer curtain,
   and the Daybook scroll engine (smooth wheel, section jumps, scroll spy). No libraries. */
(() => {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  let active = "top", jumping = null, jraf = 0, stopJump = null, jumpEnded = 0;

  /* ---------------- photos ----------------
     Every picture slot names the photo it shows (data-photo). Each photo is in assets/photos/ at a few widths
     (slot-480.avif, slot-720.avif ...), as an AVIF that most browsers load and a WebP for the rest
     (tools/make-photos.py builds them all). The page measures how wide each frame really is and passes that on as
     `sizes`, so the browser fetches the smallest file that is still sharp there: a phone showing a card 280px wide
     takes the 720 file, not the 1080 one. A slot whose photo is not on this list shows a stand-in cut from the
     hero photography instead. */
  const PORTRAIT = [480, 720, 1080];
  const PHOTOS = {
    "month-01": PORTRAIT, "month-02": PORTRAIT, "month-03": PORTRAIT, "month-04": PORTRAIT,
    "month-05": PORTRAIT, "month-06": PORTRAIT, "month-07": PORTRAIT, "month-08": PORTRAIT,
    "month-09": PORTRAIT, "month-10": PORTRAIT, "month-11": PORTRAIT, "month-12": PORTRAIT,
    "grounds-map": [720, 1080, 1600], "north-wall": [800, 1280, 1800, 2400], "visit-gate": PORTRAIT,
    "member-meadow": PORTRAIT, "member-card": [480, 640], "journal-hands-moss": [720, 1200, 1800],
    "journal-snowdrops": [240, 480], "journal-ice-lilies": [240, 480],
  };
  const photoUrl = name => (name && PHOTOS[name] ? "assets/photos/" + name : null);
  const widthsOf = base => PHOTOS[base.slice(base.lastIndexOf("/") + 1)];
  const srcsetOf = (base, ext) => widthsOf(base).map(w => `${base}-${w}.${ext} ${w}w`).join(", ");

  // the network: on Save-Data or 2G only what is near the screen loads ("lean"); on any slow link (3G, or a
  // reported speed under 3 Mbps, or ?slow to test) every photo first loads at 1x and is sharpened once all are in
  const conn = navigator.connection || {};
  const lean = !!conn.saveData || /(^|-)2g/.test(conn.effectiveType || "");
  const slowNet = lean || /3g/.test(conn.effectiveType || "") || (conn.downlink > 0 && conn.downlink < 3) || /[?&]slow\b/.test(location.search);
  const DPR = window.devicePixelRatio || 1;
  let dprCap = slowNet && !lean && DPR > 1 ? 1 : 2; // nobody can see past 2x at arm's length, and the file is half the size
  // the width to ask for: the frame's width, 14% more for the zoom the photos sit at inside their frames,
  // at most 2x, and 10% under that (an upscale nobody can see that often saves a whole size step)
  const OVER = 1.14;
  const sizesFor = (cssW, over = OVER) => Math.max(1, Math.round(cssW * over * 0.9 * Math.min(DPR, dprCap) / DPR)) + "px";
  const FRAME = ".frame, .mc-face, .frame-in";
  const managed = new Set();   // photos whose `sizes` the page keeps up to date
  function setSizes(img) {
    const pic = img.parentElement?.tagName === "PICTURE" ? img.parentElement : null;
    if (!pic) return;          // the little flower pills have one file each
    managed.add(img);
    const box = img.closest(FRAME) || pic.parentElement;
    const s = sizesFor(box.offsetWidth || innerWidth, img.style.transform === "none" ? 1 : OVER); // the map is not zoomed
    // the <source> first: if the img changed first, the source would still say otherwise for a moment and the
    // browser would start the bigger file
    pic.querySelectorAll("source").forEach(x => { x.sizes = s; });
    img.sizes = s;
  }
  // a <picture> for a photo, for slots built by script; `sizes` is the frame's CSS width
  const picture = (base, attrs = "", cssW = 400, over = OVER) => {
    const s = sizesFor(cssW, over), ws = widthsOf(base);
    return `<picture><source type="image/avif" srcset="${srcsetOf(base, "avif")}" sizes="${s}">` +
      `<img src="${base}-${ws[ws.length >> 1]}.webp" srcset="${srcsetOf(base, "webp")}" sizes="${s}" decoding="async" ${attrs}></picture>`;
  };
  // fetch a photo that is not on the page yet into the cache, picked exactly as its slot will pick it later
  // (same srcset, same sizes, AVIF where the browser can read it), so the slot paints from the cache
  const warmed = new Map();
  const warm = (base, cssW) => {
    const key = base + "@" + sizesFor(cssW);
    if (!warmed.has(key)) {
      const d = document.createElement("div");
      d.innerHTML = picture(base, "", cssW);
      warmed.set(key, settle($("img", d)));
    }
    return warmed.get(key);
  };

  /* ---------------- loading order ----------------
     Photos should already be in place when the page reaches them, even on a fast scroll or a jump from the nav,
     but never at the cost of the first screen. So:
     - while the hero is arriving, photos below the fold are held (the script in <head> holds them as the page is
       parsed); one that is on screen, or within a quarter screen of it, goes at once;
     - once the hero is in, anything within two screens loads straight away, and keeps doing so as the page scrolls;
     - once the page has finished loading, every other photo follows, nearest first, three at a time, including
       the month cards that are not in the line yet;
     - on a slow link they all load at 1x first, then are sharpened one by one, nearest first.
     Each photo is decoded as it arrives, so it paints at once instead of popping in. Save-Data/2G: only the
     near-screen part runs. */
  let heroGo;
  const heroReady = new Promise(res => { heroGo = res; });
  const aheadJobs = []; // { el, run, later }: el places the job on the page (later pushes it back by that many
                        // screens), run() loads it and resolves when it is done
  function settle(img) {
    return new Promise(res => {
      const done = () => { if (img.naturalWidth && img.decode) img.decode().then(res, res); else res(); };
      if (img.complete && (img.currentSrc || img.src)) done();
      else { img.addEventListener("load", done, { once: true }); img.addEventListener("error", () => res(), { once: true }); }
    });
  }
  const HOLD = "data-hold-srcset", HOLDSRC = "data-hold-src";
  const unmove = (el, from, to) => { if (el.hasAttribute(from)) { el.setAttribute(to, el.getAttribute(from)); el.removeAttribute(from); } };
  function release(img) {
    setSizes(img);
    img._held = 0; // (copies made with cloneNode keep the attributes but not this flag, so the attributes decide)
    const pic = img.parentElement?.tagName === "PICTURE" ? img.parentElement : null;
    pic?.querySelectorAll("source").forEach(s => unmove(s, HOLD, "srcset"));
    unmove(img, HOLD, "srcset"); unmove(img, HOLDSRC, "src");
  }
  const fetchNow = (img, high) => {
    if (!img._ahead) {
      img.fetchPriority = high ? "high" : "auto";
      img.loading = "eager";
      release(img);
      img._ahead = settle(img);
    } else if (high) img.fetchPriority = "high";
    return img._ahead;
  };
  const hasBox = img => !!(img.closest(FRAME) || img).offsetWidth; // hidden slots (the member card on a phone) wait
  const onScreen = img => {
    const r = (img.closest(FRAME) || img).getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  };

  window.hmHold?.stop();
  $$("img[data-photo]").forEach(img => {
    if (!photoUrl(img.dataset.photo)) return;
    img.classList.remove("stand");
    img.closest("figure")?.classList.add("has-photo");
  });
  const mapEl = $("#map"), mapPhoto = $("#mapPhoto");
  if (photoUrl(mapEl.dataset.photo)) {
    mapPhoto.innerHTML = picture(photoUrl(mapEl.dataset.photo), `alt="" loading="lazy" style="transform:none"`, mapPhoto.offsetWidth || 700, 1);
    window.hmHold?.hold($("img", mapPhoto));
    mapEl.classList.add("has-photo");
    // the walking routes follow the paths drawn in the illustration instead of the sketch
    mapEl.querySelectorAll(".route").forEach(r => r.setAttribute("d", r.dataset.pd));
  }

  // while the hero arrives: only what is on screen or about to be
  const early = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { early.unobserve(e.target); fetchNow(e.target, onScreen(e.target)); }
  }), { rootMargin: "25% 0px" });
  $$("img[loading='lazy']").forEach(img => early.observe(img));

  function startAhead() {
    early.disconnect();
    const lazy = $$("img[loading='lazy']");
    const nearIO = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { nearIO.unobserve(e.target); fetchNow(e.target, onScreen(e.target)); }
    }), { rootMargin: "200% 100%" });
    lazy.forEach(img => nearIO.observe(img));
    if (lean) return;
    lazy.forEach(img => aheadJobs.push({ el: img, run: () => (hasBox(img) ? fetchNow(img) : Promise.resolve()) }));
    // the hero keeps the main thread busy every frame, so idle time is only waited for once, to start;
    // after that the network sets the pace and each finished photo starts the next one
    const idle = window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 400 }) : f => setTimeout(f, 50);
    const go = () => {
      const mid = innerHeight / 2;
      const queue = aheadJobs
        .map(j => { const r = j.el.getBoundingClientRect(); return { run: j.run, d: Math.abs(r.top + r.height / 2 - mid) + (j.later || 0) * innerHeight }; })
        .sort((a, b) => a.d - b.d);
      let left = queue.length, n = 0;
      const next = () => { const j = queue.shift(); if (j) j.run().then(next, next).finally(() => { if (--left === 0) sharpen(); }); };
      for (; n < 3; n++) next();
      if (!queue.length && !left) sharpen();
    };
    if (document.readyState === "complete") idle(go); else addEventListener("load", () => idle(go), { once: true });
  }
  heroReady.then(startAhead);
  // returning visitors: pictures come from the browser's own store without asking the server first (sw.js);
  // only on the real site (https or localhost), never inside a preview frame
  addEventListener("load", () => {
    try {
      if ("serviceWorker" in navigator && window.top === window && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)))
        navigator.serviceWorker.register("sw.js").catch(() => {});
    } catch (e) {}
  }, { once: true });

  // slow link, every photo in at 1x: now sharpen them, nearest first, one at a time, waiting only for those
  // whose sharper size really is a different file
  const sharpeners = []; // extra jobs (the month cards that are not on the page yet)
  async function sharpen() {
    if (dprCap >= 2 || lean || DPR <= 1) return;
    dprCap = 2;
    const pick = (img, s) => { const ws = widthsOf(img.currentSrc.replace(/-\d+\.\w+$/, "")) || []; const need = parseFloat(s) * DPR; return ws.find(w => w >= need) || ws[ws.length - 1]; };
    const mid = innerHeight / 2;
    const list = [...managed].filter(img => img.currentSrc && hasBox(img))
      .map(img => { const r = img.getBoundingClientRect(); return { img, d: Math.abs(r.top + r.height / 2 - mid) }; })
      .sort((a, b) => a.d - b.d);
    for (const { img } of list) {
      const was = +((img.currentSrc.match(/-(\d+)\.\w+$/) || [])[1]);
      setSizes(img);
      if (pick(img, img.sizes) !== was) await Promise.race([new Promise(r => img.addEventListener("load", r, { once: true })), new Promise(r => setTimeout(r, 15000))]);
    }
    for (const job of sharpeners) await job();
  }
  // ?chips shows every slot's label at once, for whoever is generating the photos
  if (/[?&]chips\b/.test(location.search)) root.classList.add("show-chips");

  /* ---------------- film grain ---------------- */
  try {
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const x = c.getContext("2d"), d = x.createImageData(160, 160);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    root.style.setProperty("--grain", `url(${c.toDataURL()})`);
  } catch (e) {}

  /* ---------------- theme ---------------- */
  const themeBtn = $("#themeBtn");
  const darkMQ = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => { const t = root.getAttribute("data-theme"); return t ? t === "dark" : darkMQ.matches; };
  function syncThemeBtn() {
    const d = isDark();
    themeBtn.classList.toggle("is-dark", d);
    themeBtn.setAttribute("aria-label", d ? "Switch to light mode" : "Switch to dark mode");
  }
  themeBtn.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("hm-theme", next); } catch (e) {}
    syncThemeBtn();
  });
  darkMQ.addEventListener?.("change", syncThemeBtn);
  new MutationObserver(syncThemeBtn).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  syncThemeBtn();

  /* ---------------- scroll lock ----------------
     The page behind an open menu must not scroll, but hiding overflow on <html> or <body> takes the scrollbar
     away and the whole page jumps sideways by its width. So the scrollbar stays, and the lock stops the
     scrolling itself: wheel, touch and keys are held, and anything that still moves the page (dragging the
     scrollbar) is put back where it was. The menu itself may scroll if it is taller than the screen. */
  const SCROLL_KEYS = new Set([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]);
  let lockY = -1;
  const lockBox = () => document.querySelector(".menu.open");
  const scrollsInside = (e, dy) => {
    const box = lockBox();
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return false;
    if (box.scrollHeight <= box.clientHeight + 1) return false;
    return dy > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : dy < 0 ? box.scrollTop > 0 : true;
  };
  let touchY = 0;
  const holdWheel = e => { if (!scrollsInside(e, e.deltaY)) e.preventDefault(); };
  const holdTouchStart = e => { touchY = e.touches[0]?.clientY || 0; };
  const holdTouch = e => {
    const y = e.touches[0]?.clientY || 0, dy = touchY - y; touchY = y;
    if (e.cancelable && !scrollsInside(e, dy)) e.preventDefault();
  };
  const holdKeys = e => {
    if (!SCROLL_KEYS.has(e.key)) return;
    const t = e.target;
    if (t instanceof Element && t.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === " " && t instanceof Element && t.closest("button")) return; // Space still presses buttons
    e.preventDefault();
  };
  const holdPlace = () => { if (lockY >= 0 && Math.abs(scrollY - lockY) > 0.5) scrollTo({ top: lockY, behavior: "instant" }); };
  function lockScroll(on) {
    if (on === lockY >= 0) return;
    const m = on ? addEventListener : removeEventListener;
    lockY = on ? scrollY : -1;
    root.classList.toggle("scroll-locked", on);
    m("wheel", holdWheel, { passive: false, capture: true });
    m("touchstart", holdTouchStart, { passive: true, capture: true });
    m("touchmove", holdTouch, { passive: false, capture: true });
    m("keydown", holdKeys, true);
    m("scroll", holdPlace, { passive: true });
  }

  /* ---------------- menu ---------------- */
  const menu = $("#menu");
  const menuBtn = $("#menuBtn");
  const menuClose = $("#menuClose");
  function openMenu() {
    const r = menuBtn.getBoundingClientRect();
    menu.style.setProperty("--mx", r.left + r.width / 2 + "px");
    menu.style.setProperty("--my", r.top + r.height / 2 + "px");
    menu.classList.add("open");
    menuBtn.setAttribute("aria-expanded", "true");
    lockScroll(true);
    setTimeout(() => menu.querySelector("nav a")?.focus({ preventScroll: true }), 80);
  }
  function closeMenu(returnFocus = true) {
    if (!menu.classList.contains("open")) return;
    menu.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
    lockScroll(false);
    if (returnFocus) menuBtn.focus({ preventScroll: true });
  }
  menuBtn.addEventListener("click", openMenu);
  menuClose.addEventListener("click", () => closeMenu());
  menu.addEventListener("keydown", e => {
    if (e.key === "Escape") closeMenu();
    if (e.key === "Tab") { // keep focus inside the open menu
      const f = $$("a, button", menu);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });

  /* ---------------- nav pill: slides under the hovered or current link ---------------- */
  const linksEl = $("#links"), pill = $("#pill");
  let hoveringLinks = false;
  function pillTo(a) {
    if (!a || !a.offsetWidth) { pill.style.opacity = 0; return; }
    const lr = linksEl.getBoundingClientRect(), r = a.getBoundingClientRect();
    pill.style.width = r.width + "px";
    pill.style.transform = `translateX(${r.left - lr.left}px)`;
    pill.style.opacity = 1;
  }
  const currentLink = () => $(`.links a[href="#${active}"]`);
  const syncPill = () => { if (!hoveringLinks) pillTo(currentLink()); };
  linksEl.addEventListener("pointerover", e => { const a = e.target.closest("a"); if (a) { hoveringLinks = true; pillTo(a); } });
  linksEl.addEventListener("pointerleave", () => { hoveringLinks = false; syncPill(); });

  /* ---------------- text splitting ---------------- */
  // Headings: wrap each rendered line so it can rise out of its own mask.
  function splitLines(el) {
    if (!el.dataset.src) el.dataset.src = el.innerHTML;
    el.innerHTML = el.dataset.src;
    const words = [];
    const walk = node => {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(p => {
            if (!p) return;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(" ")); return; }
            const w = document.createElement("span"); w.className = "w"; w.textContent = p;
            words.push(w); frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && !n.classList.contains("data")) walk(n);
      });
    };
    walk(el);
    const lines = [];
    let top = null;
    words.forEach(w => {
      const t = Math.round(w.getBoundingClientRect().top);
      if (top === null || Math.abs(t - top) > 4) { lines.push([]); top = t; }
      lines[lines.length - 1].push(w);
    });
    // rebuild: each line keeps its inline wrappers (such as <em>) around its words
    el.innerHTML = lines.map((ws, i) => {
      const html = ws.map(w => {
        let out = w.outerHTML, p = w.parentElement;
        while (p && p !== el) {
          const tag = p.tagName.toLowerCase(), cls = p.className ? ` class="${p.className}"` : "";
          out = `<${tag}${cls}>${out}</${tag}>`; p = p.parentElement;
        }
        return out;
      }).join(" ");
      return `<span class="ln"><span class="ln-i" style="--i:${i}">${html}</span></span>`;
    }).join("");
    if (el.hasAttribute("data-chars")) {
      let c = 0;
      $$(".w", el).forEach(w => {
        const t = w.textContent; w.textContent = "";
        [...t].forEach(ch => { const s = document.createElement("span"); s.className = "ch"; s.textContent = ch; s.style.setProperty("--c", c++); w.appendChild(s); });
      });
    }
  }
  // Paragraphs and statements: wrap each word once (they reflow on their own).
  function splitWords(el, cls) {
    const out = [];
    const walk = node => {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(p => {
            if (!p) return;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
            const w = document.createElement("span"); w.className = cls; w.textContent = p;
            w.style.setProperty("--k", out.length); out.push(w); frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.classList.contains("inlay")) out.push(n);
        else if (n.nodeType === 1) walk(n);
      });
    };
    walk(el);
    return out;
  }
  const lineEls = $$("[data-lines], [data-chars]");
  $$("[data-words]").forEach(el => splitWords(el, "wd"));
  const fills = $$("[data-fill]").map(el => ({ el, items: splitWords(el, "fw"), scrub: el.dataset.fill === "scrub" }));
  const splitAll = () => { lineEls.forEach(splitLines); document.dispatchEvent(new Event("hm:split")); };
  $("#top h1").style.setProperty("--d", "250ms");

  /* ---------------- intro: the curtain lifts once the hero pictures are ready ---------------- */
  const intro = $("#intro");
  const hero = $("#top");
  const playHero = () => $$("[data-chars], [data-words], [data-reveal]", hero).forEach(el => el.classList.add("in"));
  let seen = false;
  try { seen = sessionStorage.getItem("hm-intro") === "1"; } catch (e) {}
  const t0 = performance.now(), minShow = seen ? 450 : 1350;
  let fontsOk = false, picsOk = false, lifted = false;
  const bar = $(".intro-bar b");
  const setLoad = v => bar && bar.style.setProperty("--load", v);
  setLoad(0.25);
  function lift() {
    if (lifted) return; lifted = true;
    const go = () => {
      setLoad(1);
      intro.classList.add("done");
      playHero();
      setTimeout(() => intro.classList.add("gone"), 1300);
      try { sessionStorage.setItem("hm-intro", "1"); } catch (e) {}
    };
    setTimeout(go, Math.max(0, minShow - (performance.now() - t0)));
  }
  const tryLift = () => { setLoad(0.25 + (fontsOk ? 0.35 : 0) + (picsOk ? 0.4 : 0)); if (fontsOk && picsOk) lift(); };
  const garden = $("#garden");
  // the curtain waits for the bare branch to be painted (the moss fades in over it when its pictures follow);
  // the other photos wait for the whole hero, or 8 seconds at most
  const bareImg = $("#bareImg");
  const barePainted = () => { if (!picsOk) { picsOk = true; tryLift(); } };
  if (bareImg.complete && bareImg.naturalWidth) picsOk = true;
  else { bareImg.addEventListener("load", barePainted); bareImg.addEventListener("error", barePainted); }
  if (garden.classList.contains("ready")) heroGo();
  else new MutationObserver(() => { if (garden.classList.contains("ready")) heroGo(); }).observe(garden, { attributes: true, attributeFilter: ["class"] });
  setTimeout(heroGo, 8000);
  setTimeout(barePainted, 2600); // never hold the page for slow pictures
  (document.fonts?.ready || Promise.resolve()).then(() => {
    splitAll(); root.classList.add("ready");
    fontsOk = true;
    if (reduce) { intro.classList.add("gone"); playHero(); } else tryLift();
    layoutAll();
  });
  let lastW = innerWidth, rsT = 0;
  addEventListener("resize", () => {
    clearTimeout(rsT);
    rsT = setTimeout(() => { if (innerWidth !== lastW) { lastW = innerWidth; splitAll(); managed.forEach(setSizes); } layoutAll(); }, 160);
  });

  /* ---------------- scrambled data labels ---------------- */
  const GLYPHS = "ABCDEFGHKLMNOPRSTUVWXYZ0123456789";
  function scramble(el) {
    if (reduce || el.dataset.done) return;
    el.dataset.done = "1";
    const final = el.textContent, n = final.length, frames = 26;
    el.setAttribute("aria-label", final);
    let f = 0;
    const tick = () => {
      f++;
      const solved = Math.floor((f / frames) * n);
      el.textContent = [...final].map((c, i) => (i < solved || /[\s·:,.]/.test(c) ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
      if (f < frames) requestAnimationFrame(tick); else { el.textContent = final; el.removeAttribute("aria-label"); }
    };
    requestAnimationFrame(tick);
  }

  /* ---------------- count up the visit figures ---------------- */
  function countUp(el) {
    if (reduce || el.dataset.done) return;
    el.dataset.done = "1";
    const final = el.textContent;
    const parts = final.split(/(\d+)/);
    const start = performance.now(), dur = 1500;
    const tick = t => {
      const k = easeOut(clamp((t - start) / dur));
      el.textContent = parts.map(p => (/^\d+$/.test(p) ? String(Math.round(+p * k)).padStart(p.length > 1 && p[0] === "0" ? p.length : 1, "0") : p)).join("");
      if (k < 1) requestAnimationFrame(tick); else el.textContent = final;
    };
    requestAnimationFrame(tick);
  }

  /* ---------------- reveal on entry ---------------- */
  const onIn = new Map();
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target;
      el.classList.add("in");
      $$(".rise", el).forEach(r => r.classList.add("in"));
      (onIn.get(el) || []).forEach(fn => fn());
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0 });
  const when = (el, fn) => { if (!onIn.has(el)) onIn.set(el, []); onIn.get(el).push(fn); };
  $$("[data-stagger]").forEach(list => [...list.children].forEach((c, i) => { c.style.transitionDelay = Math.min(i * 70, 640) + "ms"; }));
  $$("[data-lines], [data-words], [data-reveal], [data-stagger], [data-watch], [data-scramble], .map, #visitStage").forEach(el => {
    if (hero.contains(el)) return; // the hero plays in when the curtain lifts
    io.observe(el);
  });
  $$("[data-scramble]").forEach(el => when(el, () => scramble(el)));
  const visitStage = $("#visitStage");
  when(visitStage, () => $$("[data-count]", visitStage).forEach(countUp));

  {
  /* ---------------- months: a line of arched cards ----------------
     Twelve cards on a loop. The month in the middle stands forward at full size and the rest step back
     either side, drifting in from one edge and out at the other. Arrows, the month strip, the arrow keys,
     a drag or a sideways trackpad swipe all move the line. Under a mouse, the card being pointed at turns
     toward the pointer and a gloss runs over it; the whole line leans a little with the pointer too. */
  // [month, what, where, the photo it shows, stand-in, stand-in tint, full name, what you would walk past]
  const MONTHS = [
    ["JAN", "Witch hazel and hellebores", "East gate", "witch hazel in frost by the east gate", "p-bare.jpg", "saturate(.45) brightness(1.06) hue-rotate(-6deg)", "January", "The witch hazel's ribbon flowers smell of oranges in the cold, and hellebores nod under the yew hedge beside them."],
    ["FEB", "Snowdrops and winter aconite", "Moss Hollow", "snowdrops under the oaks in Moss Hollow", "p-twig.jpg", "saturate(.5) brightness(1.08)", "February", "Snowdrops cover the ground under the old oaks, with aconite in yellow drifts between the roots."],
    ["MAR", "Daffodils and wood anemone", "Long Meadow", "daffodils along the top of Long Meadow", "p-flowers.jpg", "saturate(.95) brightness(1.02)", "March", "Daffodils run the length of the meadow's top edge, and wood anemones open wherever the sun gets in."],
    ["APR", "Bluebells and cherry blossom", "Beech wood", "bluebells under the beeches", "p-end.jpg", "hue-rotate(8deg) saturate(.95)", "April", "For three weeks the floor of the beech wood is blue, and the cherry by the bridge drops its petals on the path."],
    ["MAY", "Wisteria and alliums", "Walled Garden", "wisteria on the Walled Garden's south wall", "p-fork.jpg", "none", "May", "Wisteria hangs the length of the south wall, and alliums stand up through the borders like drumsticks."],
    ["JUN", "Old roses and foxgloves", "Walled Garden", "foxgloves at the edge of the wood", "s-macro.jpg", "saturate(1.05)", "June", "Old roses climb the brick, foxgloves seed themselves along the wood's edge, and it stays light until ten."],
    ["JUL", "Lavender and meadow grasses", "Long Meadow", "lavender walk at midday", "s-left.jpg", "saturate(1.1) brightness(1.04) sepia(.1)", "July", "The lavender walk hums with bees at midday, and the meadow grasses stand waist high and turn gold."],
    ["AUG", "Hydrangeas and water lilies", "Lily Ponds", "water lilies open on the middle pond", "p-end.jpg", "hue-rotate(-10deg) saturate(1.05) brightness(.98)", "August", "Water lilies open on the middle pond every morning, and hydrangeas keep the shady banks blue."],
    ["SEP", "Asters and sedum", "Walled Garden", "asters with bees, Walled Garden borders", "p-flowers.jpg", "sepia(.25) saturate(1.1)", "September", "Asters and sedum take over the borders, and the bees work them on every warm afternoon."],
    ["OCT", "Maple colour and cyclamen", "Fern Gully", "red maples over Fern Gully", "p-fork.jpg", "sepia(.5) hue-rotate(-22deg) saturate(1.35)", "October", "The maples over the gully turn scarlet, and pink cyclamen come up under them through the fallen leaves."],
    ["NOV", "Mosses and holly berries", "North wall", "moss on the north wall after rain", "p-night.jpg", "brightness(1.12) saturate(.9)", "November", "After rain the north wall turns bright green with moss, and the holly in the hedge is heavy with berries."],
    ["DEC", "Frosted seedheads and winter box", "Long Meadow", "frosted seedheads at sunrise", "p-bare.jpg", "saturate(.25) brightness(1.12) hue-rotate(12deg)", "December", "Frost picks out every seedhead left standing in the meadow, and winter box scents the path to the gate."],
  ].map((m, i) => [...m, `month-${String(i + 1).padStart(2, "0")}`]);
  const N = MONTHS.length;
  const mcEl = $("#mc"), stage = $("#mcStage"), track = $("#mcTrack"), detail = $("#mcDetail"), indexEl = $("#mcIndex");
  const now = new Date().getMonth();
  const wrapN = k => ((k % N) + N) % N;
  const pad2 = k => String(k + 1).padStart(2, "0");

  const cards = MONTHS.map(([m, what, where, need, stand, tone, full], i) => {
    const li = document.createElement("li");
    li.className = "mc-card";
    li.setAttribute("role", "group");
    li.setAttribute("aria-roledescription", "slide");
    li.setAttribute("aria-label", `${full}, ${i + 1} of ${N}`);
    li.innerHTML = `<span class="mc-ring" aria-hidden="true"></span><div class="mc-tilt"><div class="mc-face"><span class="mc-glare" aria-hidden="true"></span></div><p class="mc-tag" aria-hidden="true"><b>${full}</b><span>${pad2(i)}</span></p></div>`;
    track.appendChild(li);
    // hover state, eased every frame: tilt (rx, ry), lift, gloss strength and where the pointer sits on the card
    return { li, tilt: $(".mc-tilt", li), face: $(".mc-face", li), loaded: false,
      rx: 0, ry: 0, lift: 0, g: 0, gx: 50, gy: 30, to: { rx: 0, ry: 0, lift: 0, g: 0, gx: 50, gy: 30 } };
  });
  MONTHS.forEach(([m], i) => {
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" aria-label="${MONTHS[i][6]}"><span class="f">${m}</span><span class="s" aria-hidden="true">${m[0]}</span></button>`;
    indexEl.appendChild(li);
  });
  const indexBtns = $$("button", indexEl);

  // photos go in only for the cards about to be seen, once the line is near the screen
  let near = false;
  function load(c, i) {
    if (c.loaded) return;
    c.loaded = true;
    const [, , , need, stand, tone, , , file] = MONTHS[i];
    const real = photoUrl(file);
    const alt = (real ? "" : "Photo to come: ") + need.charAt(0).toUpperCase() + need.slice(1);
    c.face.insertAdjacentHTML("afterbegin", real ? picture(real, 'draggable="false"', cw) : `<img class="stand" src="assets/stand/${stand}" style="--tone:${tone}" draggable="false">`);
    const img = $("img", c.face);
    img.alt = alt;
    if (real) managed.add(img);
    const ok = () => img.classList.add("ok");
    if (img.complete && img.naturalWidth) ok(); else { img.addEventListener("load", ok, { once: true }); img.addEventListener("error", ok, { once: true }); }
  }

  // layout: measured from the card's CSS width so the line keeps its proportions at every screen size
  let cw = 300, step1 = 300, stepN = 240, halfW = 800;
  const SIDE = 0.74; // a neighbour's size next to the middle card
  function measure() {
    cw = cards[0].li.offsetWidth || cw;
    halfW = (stage.clientWidth || innerWidth) / 2;
    const gap = cw * 0.09;
    step1 = cw * (0.5 + SIDE / 2) + gap;  // middle card to its neighbour
    stepN = cw * SIDE * 0.92 + gap;       // between cards further out
  }
  const xAt = a => (a <= 1 ? a * step1 : step1 + (a - 1) * stepN);

  let pos = now, target = now, shown = -1;
  let lean = { x: 0, y: 0, tx: 0, ty: 0 };
  let raf = 0, last = 0;

  function render() {
    track.style.transform = lean.x || lean.y ? `rotateY(${lean.x * 5}deg) rotateX(${-lean.y * 3}deg)` : "";
    cards.forEach((c, i) => {
      const d = wrapN(i - pos + N / 2) - N / 2; // -6 … 6, the shortest way round the loop
      const a = Math.abs(d), sg = Math.sign(d), near1 = Math.min(a, 1);
      const s = a <= 1 ? 1 - (1 - SIDE) * a : Math.max(0.5, SIDE - 0.06 * (a - 1));
      // cards wholly past the edge of the screen are not drawn at all (on a phone that is all but three)
      const far = a > 4.2 || (xAt(a) - cw * s * 0.5) * 1500 / (1540 + a * 70) > halfW + 40; // 1500: the stage perspective
      if (near && (a < 3.5 || !lean && a < 4.2)) load(c, i);
      c.li.classList.toggle("far", far);
      if (far) return;
      const x = sg * xAt(a), z = -a * 70 - near1 * 40, ry = -sg * near1 * 14 - sg * Math.max(0, a - 1) * 4;
      c.li.style.transform = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) scale(${s.toFixed(4)})`;
      c.li.style.zIndex = String(100 - Math.round(a * 10));
      c.li.style.setProperty("--dim", (near1 * 0.32 + Math.max(0, a - 1) * 0.12).toFixed(3));
      c.li.style.setProperty("--ring", (1 - near1).toFixed(3));
      // the hovered card turns toward the pointer; its photo slides the other way, which reads as depth
      if (c.g > 0.001 || c.lift > 0.01 || Math.abs(c.rx) > 0.01 || Math.abs(c.ry) > 0.01) {
        c.tilt.style.transform = `translateZ(${c.lift.toFixed(1)}px) rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
        c.li.style.setProperty("--g", c.g.toFixed(3));
        c.li.style.setProperty("--gx", c.gx.toFixed(1) + "%");
        c.li.style.setProperty("--gy", c.gy.toFixed(1) + "%");
        c.li.style.setProperty("--sx", (100 - c.gx).toFixed(1) + "%");
        c.li.style.setProperty("--sy", (100 - c.gy).toFixed(1) + "%");
        c.face.style.setProperty("--px", (-c.ry * 0.9).toFixed(2) + "px");
        c.face.style.setProperty("--py", (c.rx * 0.9).toFixed(2) + "px");
      } else if (c.tilt.style.transform) {
        c.tilt.style.transform = ""; c.li.style.setProperty("--g", "0");
        c.face.style.setProperty("--px", "0px"); c.face.style.setProperty("--py", "0px");
      }
    });
    const cur = wrapN(Math.round(pos));
    if (cur !== shown) showDetail(cur);
  }

  // one loop that runs only while something is still settling
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t;
    let busy = false;
    const k = 1 - Math.exp(-dt * 7.5);
    if (!dragging && !wheeling) {
      pos += (target - pos) * k;
      if (Math.abs(target - pos) < 0.0015) pos = target; else busy = true;
    }
    const kh = 1 - Math.exp(-dt * 10);
    lean.x += (lean.tx - lean.x) * kh; lean.y += (lean.ty - lean.y) * kh;
    if (Math.abs(lean.tx - lean.x) > 0.001 || Math.abs(lean.ty - lean.y) > 0.001) busy = true;
    else { lean.x = lean.tx; lean.y = lean.ty; }
    cards.forEach(c => {
      for (const key of ["rx", "ry", "lift", "g", "gx", "gy"]) {
        const diff = c.to[key] - c[key];
        if (Math.abs(diff) > 0.005) { c[key] += diff * kh; busy = true; } else c[key] = c.to[key];
      }
    });
    render();
    if (busy || dragging) kick();
  }
  const kick = () => { if (!raf) { last = last && performance.now() - last < 100 ? last : performance.now() - 16; raf = requestAnimationFrame(frame); } };

  function go(k) { // k: absolute step target on the loop
    target = Math.round(k);
    if (reduce) pos = target;
    kick();
  }
  function goMonth(i) { // shortest way round to month i
    const cur = Math.round(target);
    let d = wrapN(i - cur);
    if (d > N / 2) d -= N;
    go(cur + d);
  }

  // the details under the line: slide and fade in, then a highlight runs through the name letter by letter
  const mcNum = $("#mcNum"), mcMonth = $("#mcMonth"), mcNow = $("#mcNow"), mcWhat = $("#mcWhat"), mcWhere = $("#mcWhere"), mcLine = $("#mcLine");
  function fillDetail(d, i) {
    const [m, what, where, , , , full, line] = MONTHS[i];
    d.num.textContent = `${pad2(i)} / ${N}`;
    d.month.textContent = full.toUpperCase();
    d.now.hidden = i !== now;
    d.what.innerHTML = [...what].map((ch, c) => ch === " " ? " " : `<span class="lt" aria-hidden="true" style="--c:${c}">${ch}</span>`).join("");
    d.where.textContent = where;
    d.line.textContent = line;
  }
  const liveDetail = { kicker: $(".mc-kicker", detail), num: mcNum, month: mcMonth, now: mcNow, what: mcWhat, note: $("#mcNote"), where: mcWhere, line: mcLine };
  // the name and note under the line keep the height of the longest month, so changing month never moves
  // anything below them (re-measured whenever the layout changes)
  function reserveDetail() {
    const parts = ["kicker", "what", "note"];
    parts.forEach(k => { liveDetail[k].style.minHeight = ""; });
    const host = getComputedStyle(detail).display === "contents" ? detail.parentElement : detail;
    const hs = getComputedStyle(host);
    const avail = host.clientWidth - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight);
    const phone = host !== detail; // on phones the kicker sits between the arrows, in the middle column
    const kickerW = phone ? parseFloat(hs.gridTemplateColumns.split(" ")[1]) || avail : avail;
    const probe = {};
    parts.forEach(k => {
      const c = liveDetail[k].cloneNode(true);
      c.querySelectorAll("[id]").forEach(n => n.removeAttribute("id")); c.removeAttribute("id");
      c.setAttribute("aria-hidden", "true");
      c.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;animation:none;min-height:0;width:${k === "kicker" ? kickerW : avail}px`;
      host.appendChild(c); probe[k] = c;
    });
    Object.assign(probe, { num: probe.kicker.children[0], month: probe.kicker.children[2], now: probe.kicker.children[3], where: probe.note.children[0], line: probe.note.children[1] });
    const tall = { kicker: 0, what: 0, note: 0 };
    MONTHS.forEach((_, i) => {
      fillDetail(probe, i);
      parts.forEach(k => { tall[k] = Math.max(tall[k], probe[k].getBoundingClientRect().height); });
    });
    parts.forEach(k => { probe[k].remove(); liveDetail[k].style.minHeight = Math.ceil(tall[k]) + "px"; });
  }
  function showDetail(i) {
    shown = i;
    fillDetail(liveDetail, i);
    mcWhat.setAttribute("aria-label", MONTHS[i][1]);
    detail.classList.remove("play");
    void detail.offsetWidth;
    detail.classList.add("play");
    cards.forEach((c, j) => { c.li.classList.toggle("on", j === i); c.li.setAttribute("aria-hidden", String(j !== i)); });
    indexBtns.forEach((b, j) => b.setAttribute("aria-current", String(j === i)));
  }

  $("#mcPrev").addEventListener("click", () => go(Math.round(target) - 1));
  $("#mcNext").addEventListener("click", () => go(Math.round(target) + 1));
  indexEl.addEventListener("click", e => { const b = e.target.closest("button"); if (b) goMonth(indexBtns.indexOf(b)); });
  stage.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft") { e.preventDefault(); go(Math.round(target) - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(Math.round(target) + 1); }
    else if (e.key === "Home") { e.preventDefault(); goMonth(0); }
    else if (e.key === "End") { e.preventDefault(); goMonth(N - 1); }
  });

  // drag or swipe the line; a quick flick carries on a card or two
  let dragging = false, downX = 0, downY = 0, downPos = 0, pid = null, moved = false, vx = 0, lastX = 0, lastT = 0;
  stage.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    pid = e.pointerId; downX = lastX = e.clientX; downY = e.clientY; downPos = pos; lastT = performance.now(); vx = 0; moved = false;
  });
  stage.addEventListener("pointermove", e => {
    if (e.pointerId === pid) {
      const dx = e.clientX - downX;
      if (!dragging && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(e.clientY - downY)) {
        dragging = moved = true; stage.setPointerCapture(pid); stage.classList.add("grabbing");
        cards.forEach(c => Object.assign(c.to, { rx: 0, ry: 0, lift: 0, g: 0 }));
      }
      if (dragging) {
        const t = performance.now();
        vx = vx * 0.6 + ((e.clientX - lastX) / Math.max(1, t - lastT)) * 0.4;
        lastX = e.clientX; lastT = t;
        pos = downPos - dx / step1;
        target = pos;
        if (reduce) render(); else kick();
      }
    }
    hover(e);
  });
  const release = e => {
    if (e.pointerId !== pid) return;
    pid = null;
    if (!dragging) return;
    dragging = false; stage.classList.remove("grabbing");
    // a flick that was still moving when the finger lifted carries on, up to two cards
    const fling = performance.now() - lastT < 90 ? clamp(-vx * 240 / step1, -2, 2) : 0;
    go(Math.round(pos + fling));
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  // a click on a card further out brings it to the middle; a click that ended a drag does nothing
  stage.addEventListener("click", e => {
    if (moved) { moved = false; e.preventDefault(); e.stopPropagation(); return; }
    const li = e.target.closest(".mc-card");
    if (li) goMonth(cards.findIndex(c => c.li === li));
  }, true);
  // sideways trackpad swipes move the line too, and settle on the nearest month once the swipe stops
  let wheeling = false, wheelT = 0;
  stage.addEventListener("wheel", e => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.ctrlKey) return;
    e.preventDefault();
    wheeling = true;
    pos += e.deltaX / step1 * 0.9; target = pos;
    clearTimeout(wheelT);
    wheelT = setTimeout(() => { wheeling = false; go(Math.round(pos)); }, 140);
    if (reduce) render(); else kick();
  }, { passive: false });

  // pointer over the line: the line leans with it, and the card under it turns to face it with a gloss
  let hovered = null;
  function hover(e) {
    if (!fine || reduce || e.pointerType !== "mouse") return;
    const r = stage.getBoundingClientRect();
    lean.tx = dragging ? 0 : ((e.clientX - r.left) / r.width - 0.5) * 2;
    lean.ty = dragging ? 0 : ((e.clientY - r.top) / r.height - 0.5) * 2;
    const li = dragging ? null : e.target.closest?.(".mc-card");
    const c = li ? cards.find(k => k.li === li) : null;
    if (hovered && hovered !== c) Object.assign(hovered.to, { rx: 0, ry: 0, lift: 0, g: 0 });
    hovered = c;
    if (c) {
      const fr = c.face.getBoundingClientRect();
      const u = clamp((e.clientX - fr.left) / fr.width), v = clamp((e.clientY - fr.top) / fr.height);
      Object.assign(c.to, { ry: (u - 0.5) * 34, rx: (0.5 - v) * 28, lift: 34, g: 1, gx: u * 100, gy: v * 100 });
    }
    kick();
  }
  stage.addEventListener("pointerleave", e => {
    if (dragging) return;
    lean.tx = lean.ty = 0;
    if (hovered) Object.assign(hovered.to, { rx: 0, ry: 0, lift: 0, g: 0 });
    hovered = null;
    kick();
  });

  measure();
  new ResizeObserver(() => { measure(); render(); }).observe(stage);
  render();
  // once the hero is in, the cards in view get their photos as soon as the line is within two screens,
  // and the cards glide in from the right as it arrives
  const nearIO = new IntersectionObserver(([e], obs) => {
    if (!e.isIntersecting) return;
    obs.disconnect();
    near = true; render();
  }, { rootMargin: "200% 0px" });
  // a line already on screen (the page opened at #seasons) does not wait for the hero
  const earlyIO = new IntersectionObserver(([e], obs) => {
    if (!e.isIntersecting) return;
    obs.disconnect(); nearIO.disconnect();
    near = true; render();
  }, { rootMargin: "25% 0px" });
  earlyIO.observe(stage);
  heroReady.then(() => { earlyIO.disconnect(); if (!near) nearIO.observe(stage); });
  // the rest of the year is fetched in the background with the other photos, nearest month first; they are only
  // seen after a few turns of the line, so they wait behind the photos in the next couple of sections
  // (on a slow link they come at 1x first, and again sharp once everything else has been sharpened)
  const fromNow = i => Math.min(wrapN(i - now), wrapN(now - i));
  const byNear = MONTHS.map((m, i) => i).sort((a, b) => fromNow(a) - fromNow(b)).filter(i => photoUrl(MONTHS[i][8]));
  const warmCard = i => (cards[i].loaded ? Promise.resolve() : warm(photoUrl(MONTHS[i][8]), cw));
  byNear.forEach(i => aheadJobs.push({ el: stage, run: () => warmCard(i), later: 2 }));
  sharpeners.push(async () => { for (const i of byNear) await warmCard(i); });
  if (!reduce) when(mcEl, () => { pos = target - 2.6; render(); kick(); });
  }

  /* ---------------- grounds map ---------------- */
  const routes = $$(".route", mapEl), areaGs = $$(".area", mapEl), areaBtns = $$(".area-btn");
  const walker = $("#walker");
  const pins = [...document.querySelectorAll("#mapPins .pin[data-area]")];
  $$(".draw", mapEl).forEach(p => p.style.setProperty("--len", Math.ceil(p.getTotalLength()) + 1));
  let area = -1, wraf = 0;
  function walk(i) {
    cancelAnimationFrame(wraf);
    const r = routes[i]; if (!r) return;
    const len = r.getTotalLength(), start = performance.now(), dur = reduce ? 1 : 1200;
    walker.classList.add("on");
    const fr = t => {
      const k = easeInOut(clamp((t - start) / dur));
      const p = r.getPointAtLength(len * k);
      walker.setAttribute("cx", p.x.toFixed(1)); walker.setAttribute("cy", p.y.toFixed(1));
      if (k < 1) wraf = requestAnimationFrame(fr);
    };
    wraf = requestAnimationFrame(fr);
  }
  // phones fold each note away and open the picked one: every open note gets the height of the longest, and
  // the list keeps that space while none is open yet, so picking an area never moves the page below
  const areasEl = $("#areas"), areaNotes = areaBtns.map(b => $("p", b));
  function sizeAreas() {
    const h = Math.max(...areaNotes.map(p => p.scrollHeight));
    if (h > 0) areasEl.style.setProperty("--note-h", h + "px");
  }
  function setArea(i) {
    if (i === area) return;
    area = i;
    areaBtns.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    areaGs.forEach(g => g.classList.toggle("on", +g.dataset.area === i));
    routes.forEach(r => r.classList.toggle("on", +r.dataset.route === i));
    pins.forEach(p => p.classList.toggle("on", +p.dataset.area === i));
    walk(i);
  }
  areaBtns.forEach((b, i) => {
    b.addEventListener("click", () => setArea(i));
    b.addEventListener("focus", () => setArea(i));
    if (fine) b.addEventListener("pointerenter", () => setArea(i));
  });
  areaGs.forEach(g => g.addEventListener("click", () => setArea(+g.dataset.area)));
  pins.forEach(p => p.addEventListener("click", () => setArea(+p.dataset.area)));
  when(mapEl, () => setTimeout(() => { if (area < 0) setArea(0); }, reduce ? 0 : 1500));

  /* ---------------- section-break stems ---------------- */
  const stems = $$("[data-stem] svg").map(svg => ({ svg, path: null, len: 0, leaves: [], buds: [], W: 0 }));
  const NS = "http://www.w3.org/2000/svg";
  function buildStem(s) {
    const W = Math.max(320, Math.round(s.svg.getBoundingClientRect().width)), H = 110, mid = 55;
    if (W === s.W) return;
    s.W = W;
    s.svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    s.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    s.svg.innerHTML = ""; s._off = null;
    const amp = Math.min(16, W / 60);
    const yAt = x => mid + Math.sin((x / 210) * Math.PI) * amp + Math.sin(x / 47) * 2.5;
    let d = `M0 ${yAt(0).toFixed(1)}`;
    for (let x = 8; x <= W; x += 8) d += ` L${x} ${yAt(x).toFixed(1)}`;
    const path = document.createElementNS(NS, "path");
    path.setAttribute("class", "vine"); path.setAttribute("d", d);
    s.svg.appendChild(path);
    s.path = path; s.len = path.getTotalLength();
    path.style.strokeDasharray = `${s.len} ${s.len}`;
    s.leaves = []; s.buds = [];
    const step = W < 600 ? 64 : 92;
    let side = 1;
    for (let x = 48; x < W - 30; x += step) {
      if (Math.abs(x - W / 2) < step * 0.6) continue; // the bud sits in the middle
      const y = yAt(x), slope = Math.atan2(yAt(x + 2) - yAt(x - 2), 4) * 180 / Math.PI;
      const g = document.createElementNS(NS, "g");
      g.setAttribute("transform", `translate(${x} ${y.toFixed(1)}) rotate(${(slope - side * 42).toFixed(1)})`);
      const leaf = document.createElementNS(NS, "path");
      const L = 15 + ((x * 7) % 9);
      leaf.setAttribute("d", `M0 0 C${L * 0.25} ${-L * 0.32} ${L * 0.72} ${-L * 0.3} ${L} 0 C${L * 0.72} ${L * 0.3} ${L * 0.25} ${L * 0.32} 0 0Z`);
      leaf.setAttribute("class", "leaf");
      leaf.style.transformOrigin = "0 50%";
      g.appendChild(leaf); s.svg.appendChild(g);
      s.leaves.push({ el: leaf, f: x / W });
      side = -side;
    }
    const bx = W / 2, by = yAt(bx);
    const g = document.createElementNS(NS, "g");
    g.setAttribute("transform", `translate(${bx} ${by.toFixed(1)})`);
    const bud = document.createElementNS(NS, "g"); bud.setAttribute("class", "bud");
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2, c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", (Math.cos(a) * 5.5).toFixed(2)); c.setAttribute("cy", (Math.sin(a) * 5.5).toFixed(2)); c.setAttribute("r", "4.2");
      bud.appendChild(c);
    }
    const core = document.createElementNS(NS, "circle"); core.setAttribute("r", "2.4"); core.setAttribute("style", "fill:var(--moss)");
    bud.appendChild(core);
    g.appendChild(bud); s.svg.appendChild(g);
    s.buds.push({ el: bud, f: 0.5 });
  }

  /* ---------------- visit: hairlines from each figure to the gate ---------------- */
  const linksSvg = $("#linksSvg");
  function buildLinks() {
    if (getComputedStyle(linksSvg).display === "none") return;
    const sr = visitStage.getBoundingClientRect();
    const gate = $(".gate-wrap .frame", visitStage).getBoundingClientRect();
    linksSvg.setAttribute("viewBox", `0 0 ${sr.width} ${sr.height}`);
    linksSvg.innerHTML = $$(".vfact", visitStage).map((f, i) => {
      const fr = f.getBoundingClientRect(), num = $("b", f).getBoundingClientRect();
      const left = i % 2 === 0;
      const y = num.top + num.height * 0.55 - sr.top;
      const x0 = (left ? fr.right + 18 : fr.left - 18) - sr.left;
      const x1 = (left ? gate.left - 22 : gate.right + 22) - sr.left;
      const d = `M${x0.toFixed(1)} ${y.toFixed(1)} H${x1.toFixed(1)}`;
      const len = Math.abs(x1 - x0) + 1, dd = 250 + i * 140;
      return `<path d="${d}" style="--len:${len};--dd:${dd}ms"/><circle cx="${x1.toFixed(1)}" cy="${y.toFixed(1)}" r="3" style="--dd:${dd + 900}ms"/>`;
    }).join("");
  }

  /* ---------------- opening hours, in UK time ---------------- */
  const pad = n => String(n).padStart(2, "0");
  const fmt = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  function ukNow() {
    try {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", month: "numeric", hourCycle: "h23" }).formatToParts(new Date());
      const get = t => +parts.find(p => p.type === t).value;
      return { min: get("hour") * 60 + get("minute"), month: get("month") };
    } catch (e) { const d = new Date(); return { min: d.getHours() * 60 + d.getMinutes(), month: d.getMonth() + 1 }; }
  }
  function hours() {
    const { min, month: mo } = ukNow();
    const summer = mo >= 3 && mo <= 10;
    const open = 9 * 60, close = summer ? 18 * 60 : 16 * 60 + 30, last = close - 60;
    const isOpen = min >= open && min < close;
    let headline, sub;
    if (min < open) { headline = "Closed"; sub = "opens at 09:00"; }
    else if (min < last) { headline = "Open now"; sub = `last entry ${fmt(last)}`; }
    else if (min < close) { headline = "Open now"; sub = `closes at ${fmt(close)}, last entry has passed`; }
    else { headline = "Closed"; sub = "opens tomorrow at 09:00"; }
    $("#statusText").innerHTML = `<b>${headline}</b> · ${sub}`;
    $$("[data-live-dot]").forEach(d => d.classList.toggle("closed", !isOpen));
    $$("[data-open-word]").forEach(e => { e.textContent = isOpen ? "Open now" : "Open today"; });
    $$("[data-open-hours]").forEach(e => { e.textContent = `09:00–${fmt(close)}`; });
    $$("[data-last-entry]").forEach(e => { e.textContent = `Last entry ${fmt(last)}`; });
    $$("#hoursList [data-season]").forEach(e => e.classList.toggle("cur", (e.dataset.season === "summer") === summer));
    const span = [6 * 60, 21 * 60], at = m => ((m - span[0]) / (span[1] - span[0])) * 100;
    const track = $("#dayTrack"), nowEl = $("#dayNow");
    track.style.setProperty("--o0", at(open) + "%"); track.style.setProperty("--o1", at(close) + "%");
    const p = at(min);
    nowEl.hidden = p < 0 || p > 100;
    nowEl.style.setProperty("--now", clamp(p, 0, 100) + "%");
    nowEl.dataset.t = "Now " + fmt(min);
    nowEl.classList.toggle("flip", p > 72);
  }
  hours(); setInterval(hours, 60000);

  /* ---------------- tickets ---------------- */
  const tix = $$("#tix li").map(li => ({ li, price: +li.dataset.price, out: $("output", li), n: +$("output", li).textContent }));
  const totalEl = $("#tixTotal"), countEl = $("#tixCount"), bookBtn = $("#bookBtn"), bookMsg = $("#bookMsg");
  let shown = 0, traf = 0;
  const money = v => "£" + v.toFixed(2);
  function renderTix(animate) {
    const total = tix.reduce((s, t) => s + t.n * t.price, 0), people = tix.reduce((s, t) => s + t.n, 0);
    tix.forEach(t => { t.out.textContent = t.n; $('[data-d="-1"]', t.li).disabled = t.n === 0; $('[data-d="1"]', t.li).disabled = t.n >= 12; });
    countEl.textContent = people;
    countEl.parentElement.firstChild.textContent = "TOTAL FOR ";
    countEl.nextSibling.textContent = people === 1 ? " PERSON" : " PEOPLE";
    bookBtn.disabled = people === 0;
    bookMsg.textContent = "";
    cancelAnimationFrame(traf);
    if (!animate || reduce) { shown = total; totalEl.textContent = money(total); return; }
    const from = shown, start = performance.now();
    const fr = t => {
      const k = easeOut(clamp((t - start) / 500));
      shown = from + (total - from) * k;
      totalEl.textContent = money(Math.round(shown));
      if (k < 1) traf = requestAnimationFrame(fr); else { shown = total; totalEl.textContent = money(total); }
    };
    traf = requestAnimationFrame(fr);
  }
  $("#tix").addEventListener("click", e => {
    const b = e.target.closest("button[data-d]"); if (!b) return;
    const t = tix.find(x => x.li.contains(b));
    t.n = clamp(t.n + +b.dataset.d, 0, 12);
    renderTix(true);
  });
  bookBtn.addEventListener("click", () => {
    const NAMES = { 14: ["adult", "adults"], 6: ["child", "children"], 0: ["under-five", "under-fives"] };
    const list = tix.filter(t => t.n).map(t => `${t.n} ${NAMES[t.price][t.n === 1 ? 0 : 1]}`).join(", ");
    bookMsg.textContent = `Booking isn't open in this preview yet. You picked ${list}, ${totalEl.textContent} in all.`;
  });
  renderTix(false);

  /* ---------------- phones: opening hours and tickets share one spot, with a switch above ---------------- */
  const vpTabs = $("#vpTabs"), vpPanels = $("#visitPanels"), tabBtns = $$("[role=tab]", vpTabs);
  function setTab(which, focus) {
    vpTabs.dataset.show = vpPanels.dataset.show = which;
    tabBtns.forEach(b => {
      const on = b.dataset.tab === which;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
  }
  vpTabs.addEventListener("click", e => { const b = e.target.closest("[role=tab]"); if (b) setTab(b.dataset.tab); });
  vpTabs.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setTab(vpPanels.dataset.show === "hours" ? "tickets" : "hours", true);
  });
  // "Book tickets" opens on the tickets side, "Plan your visit" on the hours
  document.addEventListener("click", e => { const a = e.target.closest?.("a[data-tab]"); if (a) setTab(a.dataset.tab); }, true);

  /* ---------------- member card: tilts toward the pointer, light slides across it ---------------- */
  const card = $("#mcard");
  if (fine && !reduce) {
    card.addEventListener("pointermove", e => {
      const r = card.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      card.classList.add("live");
      card.style.setProperty("--ry", ((px - 0.5) * 16).toFixed(2) + "deg");
      card.style.setProperty("--rx", ((0.5 - py) * 12).toFixed(2) + "deg");
      card.style.setProperty("--px", (px * 100).toFixed(1) + "%");
      card.style.setProperty("--py", (py * 100).toFixed(1) + "%");
      card.style.setProperty("--so", "1");
    });
    card.addEventListener("pointerleave", () => {
      card.classList.remove("live");
      ["--rx", "--ry", "--px", "--py", "--so"].forEach(p => card.style.removeProperty(p));
    });
  }

  /* ---------------- journal: a Read tag follows the pointer over the lead story ---------------- */
  const tag = $("#cursorTag"), leadFig = $("#leadPost .frame");
  if (fine && !reduce) {
    leadFig.addEventListener("pointerenter", e => { tag.style.transition = "none"; tag.style.setProperty("--cx", e.clientX + "px"); tag.style.setProperty("--cy", e.clientY + "px"); void tag.offsetWidth; tag.style.transition = ""; tag.style.setProperty("--cs", 1); });
    leadFig.addEventListener("pointermove", e => { tag.style.setProperty("--cx", e.clientX + "px"); tag.style.setProperty("--cy", e.clientY + "px"); });
    leadFig.addEventListener("pointerleave", () => tag.style.setProperty("--cs", 0));
    addEventListener("scroll", () => tag.style.setProperty("--cs", 0), { passive: true });
  }

  /* ---------------- newsletter ---------------- */
  const form = $("#signup");
  form.addEventListener("submit", e => {
    e.preventDefault();
    const input = $("input", form), out = $("#signupMsg");
    if (!input.value.trim() || !input.checkValidity()) {
      out.textContent = "Enter an email address like name@example.com.";
      input.focus(); return;
    }
    out.textContent = "Subscribed. The first letter arrives at the start of next month.";
    input.value = "";
  });

  /* ---------------- marquees: drift on their own, speed up and lean with the scroll; the item under the pointer
     thickens around its own centre and everything either side steps away by half of what it gained ---------------- */
  {
    const wk = $("#mqWeek");
    if (wk) {
      const d = new Date(), j = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
      const day = j.getUTCDay() || 7; j.setUTCDate(j.getUTCDate() + 4 - day);
      const n = Math.ceil(((j - Date.UTC(j.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
      const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
      const M = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      wk.textContent = `WEEK ${n} · ${mon.getDate()} ${M[mon.getMonth()]} – ${sun.getDate()} ${M[sun.getMonth()]}`;
    }
  }
  // the loops never measure anything per frame: track widths come from a ResizeObserver and the scroll position
  // from the scroll frame loop (onFrame), so a marquee cannot force a layout pass mid-frame. The only reads are a
  // hit test while a mouse is over a line, done before the frame writes, and one width probe per item, once.
  let mqSY = scrollY;
  $$(".mq").forEach(mq => {
    const track = $(".mq-track", mq), ul = $("ul", track);
    // each name sits on an invisible copy of itself at the resting weight, so thickening never reflows the line
    $$("li > span", ul).forEach(sp => {
      const t = sp.textContent;
      sp.className = "w"; sp.dataset.t = t;
      sp.textContent = ""; sp.appendChild(document.createElement("span")).textContent = t;
    });
    const copy = ul.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    track.appendChild(copy);
    const items = [...ul.children, ...copy.children], n = ul.children.length;
    const way = mq.dataset.dir === "right" ? -1 : 1;
    const grow = parseFloat(getComputedStyle(mq).getPropertyValue("--mq-s")) || 1.3;

    // how far the neighbours step aside for item i: half of what it gains, measured once on a hidden copy
    const pushes = new Map();
    const pushFor = li => {
      const i = items.indexOf(li) % n;
      if (!pushes.has(i)) {
        const w = $(".w", li), th = $(".thumb", li);
        let p = 0;
        if (w) {
          const probe = w.firstElementChild.cloneNode(true);
          probe.className = "probe";
          w.appendChild(probe);
          p = (probe.offsetWidth - w.offsetWidth) / 2;
          probe.remove();
        } else if (th) p = th.offsetWidth * (grow - 1) / 2;
        pushes.set(i, Math.max(0, p));
      }
      return pushes.get(i);
    };
    (document.fonts?.ready || Promise.resolve()).then(() => pushes.clear());

    let cur = null;
    const set = li => {
      if (li === cur) return;
      cur?.classList.remove("on");
      cur = li;
      li?.classList.add("on");
      track.style.setProperty("--push", (li ? pushFor(li) : 0).toFixed(1) + "px");
    };
    // the item under a resting mouse changes as the line drifts, so the hit test runs every frame while it is there;
    // in the gap between an item and its pushed neighbour the current item holds, so nothing flickers
    let px = 0, py = 0, inside = false, tapT = 0;
    const hit = () => {
      const el = document.elementFromPoint(px, py);
      if (!el || !track.contains(el)) { if (!mq.contains(el)) inside = false; set(null); return; }
      const li = el.closest("li");
      if (li) set(li);
    };
    mq.addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      px = e.clientX; py = e.clientY; inside = true;
      hit();
    });
    mq.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") { inside = false; set(null); } });
    // touch has no hover: a tap lights the item for a moment
    mq.addEventListener("pointerdown", e => {
      if (e.pointerType !== "touch") return;
      const li = e.target.closest(".mq-track li");
      if (!li) return;
      set(li);
      clearTimeout(tapT);
      tapT = setTimeout(() => set(null), 1400);
    });

    let on = false, x = 0, v = 0, dir = 1, prev = 0, y = scrollY, w = 1, skew = "", raf = 0, slow = 1;
    new ResizeObserver(([e]) => { w = e.target.offsetWidth || 1; pushes.clear(); }).observe(ul);
    new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      if (on && !reduce && !raf) { prev = performance.now(); y = mqSY; raf = requestAnimationFrame(frame); }
      if (!on) set(null);
    }).observe(mq);
    function frame(t) {
      raf = 0;
      if (!on) return;
      const dt = Math.min(0.05, (t - prev) / 1000); prev = t;
      if (inside) hit();
      const dy = mqSY - y; y = mqSY;
      if (Math.abs(dy) > 0.5) dir = dy > 0 ? 1 : -1;
      v += (dy / Math.max(dt, 0.001) - v) * 0.12;
      // under the pointer the line slows to a crawl, so there is time to play with it
      slow += ((cur ? 0.12 : 1) - slow) * Math.min(1, dt * 5);
      const ox = x;
      x -= (42 + Math.min(900, Math.abs(v) * 0.5)) * slow * dt * dir * way;
      x = ((x % w) - w) % w;
      // the line just wrapped: the same item in the other copy is now under the pointer, so the lit state moves
      // across to it without a transition (both look identical, so nothing visibly changes)
      if (cur && Math.abs(x - ox) > w / 2) {
        track.classList.add("snap");
        set(items[(items.indexOf(cur) + n) % items.length]);
        requestAnimationFrame(() => track.classList.remove("snap"));
      }
      track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
      const k = clamp(-v * 0.004 * way, -7, 7).toFixed(2);
      if (k !== skew) { skew = k; track.style.setProperty("--skew", k + "deg"); }
      raf = requestAnimationFrame(frame);
    }
  });

  /* ---------------- footer curtain ---------------- */
  const footer = $("#footer"), mainEl = $("#main");
  const giantLetters = $$("#giant span");
  function footerMode() {
    document.body.classList.toggle("curtain", !reduce && innerWidth > 700 && footer.offsetHeight < innerHeight - 24);
  }

  // the footer wordmark is sized to run exactly edge to edge of the text column
  const giant = $("#giant");
  function fitGiant() {
    giant.style.fontSize = "";
    const cs = getComputedStyle(giant);
    const avail = giant.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const used = giantLetters.reduce((s, l) => s + l.getBoundingClientRect().width, 0) || 1;
    giant.style.fontSize = (parseFloat(cs.fontSize) * avail / used * 0.995).toFixed(1) + "px";
  }

  function layoutAll() {
    fitGiant();
    reserveDetail();
    sizeAreas();
    stems.forEach(buildStem);
    buildLinks();
    footerMode();
    syncPill();
    request();
  }

  /* ---------------- scroll-linked motion ---------------- */
  const nav = $("#siteNav");
  const heroTop = $("#heroTop"), heroBottom = $("#heroBottom"), heroVeil = $("#heroVeil");
  const parImgs = $$("img[data-par]").map(img => ({ img, box: img.closest(".frame"), par: +img.dataset.par }));
  const parFigs = $$("[data-parallax]").map(el => ({ el, par: +el.dataset.parallax }));
  const interlude = $(".interlude"), interPh = $("#interludePh"), interImg = $("img", interPh);
  const dome = $("#dome"), membership = $("#membership");
  let lastY = scrollY, navAway = false;

  // only words whose value changed are touched, so a scroll frame restyles a handful of words, not all of them
  function setFill(f, p) {
    const n = f.items.length;
    f.items.forEach((w, i) => {
      const x = clamp((p * (n + 5) - i) / 5);
      const v = (w._inlay ??= w.classList.contains("inlay")) ? (0.2 + 0.8 * x).toFixed(3) : (0.16 + 0.84 * x).toFixed(3);
      if (w._v === v) return;
      w._v = v;
      w.style.setProperty(w._inlay ? "--inlay" : "--o", v);
    });
  }

  function onFrame() {
    ticking = false;
    const y = scrollY, vh = innerHeight;
    mqSY = y;
    // every box this frame needs is measured first, before anything is written, so the browser lays the page
    // out once per frame instead of once per effect (that back and forth is what made phones stutter)
    const rect = el => el.getBoundingClientRect();
    const parR = parImgs.map(p => rect(p.box)), figR = parFigs.map(p => rect(p.el));
    const fillR = fills.map(f => (f.scrub ? null : rect(f.el)));
    const ir = rect(interlude), stemR = stems.map(s => (s.path ? rect(s.svg) : null));
    const mr = rect(membership), cr = fine ? null : rect(card), mb = rect(mainEl).bottom;
    const footH = mb < vh + 50 ? footer.offsetHeight : 0;

    // nav: transparent over the hero, a floating capsule after; hides while reading down, returns on the way up
    nav.classList.toggle("solid", y > vh * 0.6);
    const goingDown = y > lastY + 2, goingUp = y < lastY - 2;
    if (!jumping && performance.now() - jumpEnded > 400 && !menu.classList.contains("open")) {
      if (goingDown && y > vh * 1.1 && !navAway) { nav.classList.add("away"); navAway = true; }
      else if ((goingUp || y < vh * 1.1) && navAway) { nav.classList.remove("away"); navAway = false; }
    }
    lastY = y;
    if (reduce) { fills.forEach(f => setFill(f, 1)); dome.style.setProperty("--dome", 0); return; }

    // hero sinks and darkens while the reading sheet slides over it
    if (y < vh * 1.4) {
      const k = clamp(y / (vh * 0.9));
      hero.style.transform = `translate3d(0, ${(y * 0.42).toFixed(1)}px, 0)`;
      heroVeil.style.opacity = (k * 0.65).toFixed(3);
      heroTop.style.transform = `translate3d(0, ${(-y * 0.12).toFixed(1)}px, 0)`;
      heroTop.style.opacity = 1 - clamp(k * 1.1);
      heroBottom.style.opacity = 1 - clamp(k * 1.5);
    }

    // pictures drift inside their frames
    parImgs.forEach(({ img, par }, i) => {
      const r = parR[i];
      if (r.bottom < -50 || r.top > vh + 50) return;
      const p = clamp((vh - r.top) / (vh + r.height));
      img.style.transform = `translate3d(0, ${((p - 0.5) * par).toFixed(1)}px, 0) scale(1.14)`;
    });
    parFigs.forEach(({ el, par }, i) => {
      const r = figR[i];
      if (r.bottom < -50 || r.top > vh + 50) return;
      const p = clamp((vh - r.top) / (vh + r.height));
      el.style.transform = `translate3d(0, ${((p - 0.5) * par).toFixed(1)}px, 0)`;
    });

    // statements light up word by word
    fills.forEach((f, i) => {
      if (f.scrub) return;
      const r = fillR[i];
      if (r.bottom < -100 || r.top > vh + 100) return;
      setFill(f, clamp((vh * 0.88 - r.top) / (r.height + vh * 0.32)));
    });

    // interlude: the photo opens from a small window to the full screen, then the quote lights up
    if (ir.bottom > 0 && ir.top < vh) {
      const q = clamp(-ir.top / Math.max(1, ir.height - vh));
      const k = easeOut(clamp(q / 0.55));
      // on a phone the window starts wider, so it reads as an arched doorway rather than a slot
      const narrow = innerWidth <= 600;
      const iy = (1 - k) * (narrow ? 17 : 24), ix = (1 - k) * (narrow ? 11 : 30);
      const rad = (1 - k) * (narrow ? Math.min(220, innerWidth * 0.39) : 220);
      interPh.style.clipPath = `inset(${iy}% ${ix}% ${iy}% ${ix}% round ${rad}px ${rad}px 8px 8px)`;
      interImg.style.transform = `scale(${(1.3 - 0.3 * k).toFixed(4)})`;
      fills.forEach(f => { if (f.scrub) setFill(f, clamp((q - 0.12) / 0.5)); });
    }

    // section-break stems draw themselves as they cross the screen
    stems.forEach((s, i) => {
      if (!s.path) return;
      const r = stemR[i];
      if (r.bottom < -40 || r.top > vh + 40) return;
      const p = clamp((vh * 0.96 - r.top) / (vh * 0.62));
      const off = (s.len * (1 - p)).toFixed(1);
      if (off === s._off) return; // a stem that has finished drawing (or not started) is left alone
      s._off = off;
      s.path.style.strokeDashoffset = off;
      s.leaves.forEach(l => { const v = easeOut(clamp((p - l.f) / 0.07)).toFixed(3); if (v !== l._v) { l._v = v; l.el.style.setProperty("--s", v); } });
      s.buds.forEach(b => { const v = easeOut(clamp((p - b.f) / 0.12)).toFixed(3); if (v !== b._v) { b._v = v; b.el.style.setProperty("--b", v); } });
    });

    // membership: the dark band rises with a dome that flattens as it arrives
    if (mr.top < vh * 1.2 && mr.bottom > 0) dome.style.setProperty("--dome", clamp(1 - (vh - mr.top) / (vh * 0.75)).toFixed(3));

    // member card leans a little with the scroll on touch screens
    if (!fine) {
      if (cr.bottom > 0 && cr.top < vh) card.style.setProperty("--rx", ((cr.top / vh - 0.5) * 10).toFixed(2) + "deg");
    }

    // footer: the giant wordmark stands up letter by letter as the page lifts away
    if (mb < vh + 50) {
      const p = clamp((vh - mb) / Math.max(1, footH));
      giantLetters.forEach((l, i) => l.style.setProperty("--gy", ((1 - easeOut(clamp(p * 1.7 - 0.45 - i * 0.045))) * 105).toFixed(1) + "%"));
    }
  }
  let ticking = false;
  const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(onFrame); } };
  addEventListener("scroll", request, { passive: true });
  addEventListener("resize", request);
  stems.forEach(buildStem);
  onFrame();

  /* ================= Daybook scroll engine (vanilla port) ================= */
  const SPEED = 1.5;
  const ms = m => Math.round(m / SPEED);
  const NAV = ["top", "seasons", "grounds", "visit", "membership", "journal"];

  // 1. smooth wheel: mouse-wheel notches glide; trackpads and touch stay native
  const LERP = 0.15;
  function isWheelNotch(e) {
    if (e.deltaMode !== 0) return true;
    return Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY) && e.deltaX === 0;
  }
  function canScroll(el, dir) {
    const isRoot = el === document.scrollingElement;
    if (!isRoot) {
      const oy = getComputedStyle(el).overflowY;
      if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") return false;
    } else if (root.classList.contains("scroll-locked") || getComputedStyle(root).overflowY === "hidden" || getComputedStyle(document.body).overflowY === "hidden") return false;
    if (el.scrollHeight <= el.clientHeight + 1) return false;
    return dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0;
  }
  const CONTAINED = "contained";
  function scrollerFor(target, dir) {
    let el = target instanceof Element ? target : null;
    while (el && el !== document.body && el !== root) {
      if (canScroll(el, dir)) return el;
      if (el.hasAttribute("data-scroll-contain")) return CONTAINED;
      el = el.parentElement;
    }
    const s = document.scrollingElement;
    return s && canScroll(s, dir) ? s : null;
  }
  if (!reduce) {
    let el = null, pos = 0, to = 0, last = 0, lastPos = 0, raf = 0, lastWheel = 0, moved = false;
    const stop = () => { cancelAnimationFrame(raf); raf = 0; el = null; };
    const frame = t => {
      raf = 0;
      if (!el || !el.isConnected) return stop();
      if (Math.abs(el.scrollTop - lastPos) > 2) return stop();
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000)); last = t;
      pos += (to - pos) * (1 - Math.exp(-60 * LERP * dt));
      const done = Math.abs(to - pos) < 0.5;
      if (done) pos = to;
      el.scrollTo({ top: pos, behavior: "instant" });
      lastPos = el.scrollTop;
      if (done) stop(); else raf = requestAnimationFrame(frame);
    };
    addEventListener("wheel", e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!isWheelNotch(e)) {
        if (e.deltaY && scrollerFor(e.target, Math.sign(e.deltaY)) === CONTAINED) e.preventDefault();
        return;
      }
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      const dir = Math.sign(delta), t = performance.now();
      const found = scrollerFor(e.target, dir);
      if (found === CONTAINED) { e.preventDefault(); return; }
      let target = found;
      if (!moved && el && raf && t - lastWheel < 300 && Math.sign(to - pos) === dir && canScroll(el, dir)) target = el;
      lastWheel = t; moved = false;
      if (!target) return;
      e.preventDefault();
      const max = target.scrollHeight - target.clientHeight;
      if (el !== target || !raf) {
        cancelAnimationFrame(raf); raf = 0;
        el = target; pos = to = target.scrollTop;
        last = performance.now() - 1000 / 60;
      }
      to = Math.max(0, Math.min(max, to + delta));
      lastPos = target.scrollTop;
      if (!raf) raf = requestAnimationFrame(frame);
    }, { passive: false });
    const cancel = () => el && stop();
    let mx = -1, my = -1;
    addEventListener("pointerdown", cancel, true);
    addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      if (Math.abs(e.clientX - mx) + Math.abs(e.clientY - my) > 3) moved = true;
      mx = e.clientX; my = e.clientY;
    }, { passive: true, capture: true });
    addEventListener("touchstart", cancel, { passive: true, capture: true });
    addEventListener("keydown", cancel, true);
  }

  // 2. section jump on the app's one curve, cubic-bezier(0.65, 0, 0.35, 1)
  const navLinks = [...document.querySelectorAll(".links a")];
  function setActive(id) {
    if (id === active) return;
    active = id;
    syncPill();
    navLinks.forEach(a => { if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  }
  function topbarHeight() { return nav.getBoundingClientRect().height; }
  function sectionTop(id) {
    const el = document.getElementById(id);
    const max = root.scrollHeight - innerHeight;
    if (!el || id === NAV[0]) return 0;
    return Math.max(0, Math.min(max, scrollY + el.getBoundingClientRect().top - topbarHeight() + 1));
  }
  function ease(x) {
    const [x1, y1, x2, y2] = [0.65, 0, 0.35, 1];
    const bx = t => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const by = t => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (bx(t) < x) lo = t; else hi = t; }
    return by(t);
  }
  function scrollToSection(id, opts = {}) {
    stopJump?.();
    setActive(id);
    const from = scrollY;
    if (opts.instant || reduce || Math.abs(sectionTop(id) - from) < 2) { scrollTo({ top: sectionTop(id), behavior: "instant" }); return; }
    const dist = Math.abs(sectionTop(id) - from);
    const dur = ms(Math.min(800, 450 + dist * 0.05));
    const start = performance.now();
    jumping = id;
    nav.classList.remove("away"); navAway = false;
    const end = () => {
      cancelAnimationFrame(jraf); jumping = null; stopJump = null; jumpEnded = performance.now();
      removeEventListener("wheel", end); removeEventListener("touchstart", end); removeEventListener("keydown", end);
      dispatchEvent(new Event("hm:jumped"));
    };
    stopJump = end;
    addEventListener("wheel", end, { passive: true });
    addEventListener("touchstart", end, { passive: true });
    addEventListener("keydown", end);
    const fr = t => {
      const p = Math.min(1, (t - start) / dur);
      scrollTo({ top: from + (sectionTop(id) - from) * ease(p), behavior: "instant" });
      if (p < 1) jraf = requestAnimationFrame(fr); else end();
    };
    jraf = requestAnimationFrame(fr);
  }
  const sectionOf = href => {
    if (!href || !href.startsWith("#")) return null;
    const id = href.slice(1) || "top";
    return NAV.includes(id) ? id : null;
  };

  // 3. scroll spy: the menu highlight and the address follow the section on screen
  let hash = location.hash.replace(/^#/, "");
  let sraf = 0;
  const spy = () => {
    sraf = 0;
    if (jumping) return;
    const top = topbarHeight();
    const line = top + (innerHeight - top) * 0.35;
    const atEnd = scrollY + innerHeight >= root.scrollHeight - 2;
    let id = NAV[0];
    for (const n of NAV) { const el = document.getElementById(n); if (el && el.getBoundingClientRect().top <= line) id = n; }
    if (scrollY < 4) id = NAV[0];
    else if (atEnd) id = NAV[NAV.length - 1];
    setActive(id);
    const want = id === NAV[0] ? "" : id;
    if (want !== hash) {
      hash = want;
      try { history.replaceState(history.state, "", want ? "#" + want : location.pathname + location.search); } catch (e) {}
    }
  };
  // checked a few times a second between frames, where the page is already laid out, rather than inside a frame
  // after the scroll effects have written their styles (which made each check lay the page out again)
  const onSpy = () => { if (!sraf) sraf = setTimeout(spy, 90); };
  new ResizeObserver(onSpy).observe(document.body);
  addEventListener("scroll", onSpy, { passive: true });
  addEventListener("resize", onSpy);
  addEventListener("hm:jumped", onSpy);

  // any link to a section glides there; links inside the menu close it first
  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || a.getAttribute("target")) return;
    const id = sectionOf(a.getAttribute("href"));
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    const fromMenu = menu.contains(a);
    if (fromMenu) closeMenu(false);
    a.blur();
    scrollToSection(id);
    // move keyboard focus to the section, without a second scroll
    const target = document.getElementById(id === "top" ? "top" : id);
    if (target) { target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true }); }
  }, true);

  // opening at #section lands there instantly; a typed #section glides there
  const landId = sectionOf(location.hash);
  if (landId && landId !== "top") { scrollToSection(landId, { instant: true }); requestAnimationFrame(() => scrollToSection(landId, { instant: true })); }
  addEventListener("hashchange", () => { const id = sectionOf(location.hash); if (id && id !== active) scrollToSection(id); });
  spy();
})();
