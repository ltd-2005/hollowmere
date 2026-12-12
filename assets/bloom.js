/* Hollowmere: the hero headline's "in bloom".
   Once the headline has stood up, the two words come alive: each letter rises, swells and leans toward the
   cursor, warming from sunlit moss to petal pink as it nears, and flowers open on the letters where the cursor
   passes, then close again behind it, like the moss on the branch. The i's dot and the full stop are buds.
   A quick pass over open flowers shakes loose a few petals. With no mouse (or an idle one), an invisible
   hand sweeps along the words now and then. Reduced motion: the flowers sit open and nothing moves. */
(() => {
  const h1 = document.querySelector("#top h1");
  const hero = document.getElementById("top");
  if (!h1 || !hero || !h1.querySelector(".bloom")) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

  // where the flowers sit on "in bloom." (index into its letters): x across the letter (0..1),
  // y up from the baseline (em), size (em scale), petal + centre colours, closed size
  const PINK = "#f1c7d0", ROSE = "#e9a3b4", SNOW = "#f6f3ea", LILAC = "#d7c6ee", BUTTER = "#f4d97a";
  const SPOTS = {
    0: { x: .68, y: .52, s: 1.15, pc: PINK, dot: true },              // the dot of the i
    2: { x: .17, y: .6, s: 1.7, pc: SNOW },                           // top of the b
    3: { x: .64, y: .62, s: 1.4, pc: ROSE },                          // top of the l
    5: { x: .86, y: .37, s: 1.05, pc: LILAC },                        // shoulder of the second o
    6: { x: .79, y: .45, s: 1.45, pc: PINK },                         // the m
    7: { x: .67, y: .034, s: 1.2, pc: PINK, dot: true, stop: true },  // the full stop
  };
  const REST = reduce ? { 0: 1, 2: .85, 3: 0, 5: 0, 6: .7, 7: 1 } : {};

  let chars = [], buds = [], fs = 100, live = false, looseN = 0, sweepAt = 1e12, sweep = null;

  function build() {
    const letters = [...h1.querySelectorAll(".bloom .ch")];
    fs = parseFloat(getComputedStyle(h1).fontSize) || 100;
    const old = new Map(chars.map(c => [c.i, c]));
    chars = letters.map((el, i) => {
      const prev = old.get(i);
      return { el, i, x: 0, y: 0, p: prev ? prev.p : 0, lean: prev ? prev.lean : 0 };
    });
    buds = []; looseN = 0;
    // where the baseline sits inside a letter's box, so flowers can be placed from it
    if (chars[0]) {
      const probe = document.createElement("span");
      probe.style.cssText = "display:inline-block;width:0;height:0";
      chars[0].el.appendChild(probe);
      h1.style.setProperty("--base", (chars[0].el.offsetHeight - probe.offsetTop) + "px");
      probe.remove();
    }
    chars.forEach(c => {
      const spot = SPOTS[c.i];
      if (!spot) return;
      if (spot.stop) c.el.classList.add("stop");
      const b = document.createElement("span");
      b.className = "bud" + (spot.dot ? " dot" : "");
      b.setAttribute("aria-hidden", "true");
      b.style.cssText = `--bx:${spot.x * 100}%;--by:${spot.y}em;--bs:${spot.s}em;--pc:${spot.pc};--cc:${BUTTER}`;
      const fl = document.createElement("span"); fl.className = "fl"; b.appendChild(fl);
      for (let k = 0; k < 5; k++) { const pt = document.createElement("span"); pt.className = "pt"; pt.style.setProperty("--k", k); fl.appendChild(pt); }
      const cn = document.createElement("span"); cn.className = "cn"; fl.appendChild(cn);
      c.el.appendChild(b);
      buds.push({ el: b, ch: c, spot, o: REST[c.i] || 0, spin: Math.random() * 72, dir: c.i % 2 ? -1 : 1, x: 0, y: 0 });
    });
    measure();
    buds.forEach(paintBud);
  }

  // letter and flower centres relative to the headline (offsets ignore the transforms we add)
  function measure() {
    chars.forEach(c => {
      let x = 0, y = 0, n = c.el;
      while (n && n !== h1) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      c.x = x + c.el.offsetWidth / 2; c.y = y + c.el.offsetHeight * 0.55; c.w = c.el.offsetWidth;
      c.top = y; c.h = c.el.offsetHeight;
    });
    buds.forEach(b => {
      b.x = b.ch.x - b.ch.w / 2 + b.spot.x * b.ch.w;
      b.y = b.ch.top + b.el.offsetTop; // the bud is a zero-size box at its own centre
    });
  }

  function paintBud(b) {
    const o = b.o, st = b.el.style, closed = b.spot.dot ? 0.42 : 0;
    const sv = (closed + (1 - closed) * o).toFixed(3), tw = (b.spin - (1 - o) * 55).toFixed(1);
    if (sv !== b._s) { b._s = sv; st.setProperty("--s", sv); st.setProperty("--cs", (b.spot.dot ? 1 : smooth(0.15, 0.7, o)).toFixed(3)); }
    if (tw !== b._tw) { b._tw = tw; st.setProperty("--tw", tw + "deg"); }
  }

  /* ---------- wake up after the entrance ---------- */
  function goLive() {
    if (live) return;
    live = true; h1.classList.add("live");
    measure();
    if (!reduce) { sweepAt = performance.now() + 200; kick(); }
  }
  document.addEventListener("hm:split", () => { build(); if (live) kick(); });
  if (h1.querySelector(".ch")) build();
  // the letters stand up first (site.js adds .in), then the flowers wake
  const whenIn = () => {
    if (!h1.classList.contains("in")) return false;
    const n = h1.querySelectorAll(".ch").length;
    setTimeout(goLive, reduce ? 0 : 250 + n * 26 + 1100);
    return true;
  };
  if (!whenIn()) {
    const mo = new MutationObserver(() => { if (whenIn()) mo.disconnect(); });
    mo.observe(h1, { attributes: true, attributeFilter: ["class"] });
  }
  addEventListener("resize", () => { if (chars.length) { fs = parseFloat(getComputedStyle(h1).fontSize) || fs; measure(); } });
  if (reduce) return;

  /* ---------- the cursor, or an invisible hand when there isn't one ---------- */
  let ptr = null, lastMove = -1e9, lastX = 0, lastY = 0, lastT = 0, speed = 0;
  addEventListener("pointermove", e => {
    const now = performance.now();
    if (e.pointerType === "mouse" && e.movementX === 0 && e.movementY === 0 && !ptr) return;
    const dt = Math.max(8, now - lastT);
    speed = Math.hypot(e.clientX - lastX, e.clientY - lastY) / dt * 1000;
    lastX = e.clientX; lastY = e.clientY; lastT = now;
    ptr = { x: e.clientX, y: e.clientY }; lastMove = now; sweep = null; sweepAt = now + (fine ? 7000 : 3000);
    kick();
  }, { passive: true });
  document.addEventListener("mouseout", e => { if (!e.relatedTarget) { ptr = null; kick(); } });
  hero.addEventListener("pointerup", e => { if (e.pointerType !== "mouse") { ptr = null; lastMove = performance.now(); } });

  function sweepPoint(now, hr) {
    if (!sweep) {
      if (now < sweepAt || !chars.length) return null;
      const a = chars[0], z = chars[chars.length - 1];
      sweep = { t0: now, x0: a.x - fs * 0.9, x1: z.x + fs * 0.9, y: a.y - fs * 0.12, dur: 2600 + chars.length * 120 };
    }
    const t = (now - sweep.t0) / sweep.dur;
    if (t >= 1) { sweep = null; sweepAt = now + (fine ? 9000 : 4200); return null; }
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    return { x: hr.left + sweep.x0 + (sweep.x1 - sweep.x0) * e, y: hr.top + sweep.y + Math.sin(t * Math.PI * 2) * fs * 0.18 };
  }

  /* ---------- loose petals ---------- */
  let lastLoose = 0;
  function shed(b, now) {
    if (looseN > 14 || now - lastLoose < 70) return;
    lastLoose = now; looseN++;
    const el = document.createElement("span");
    el.className = "loose"; el.setAttribute("aria-hidden", "true");
    el.style.background = b.spot.pc;
    h1.appendChild(el);
    const drift = (Math.random() - 0.5) * fs * 0.9, fall = fs * (0.7 + Math.random() * 0.8), spin = (Math.random() - 0.5) * 540;
    const x0 = b.x, y0 = b.y;
    const a = el.animate([
      { transform: `translate(${x0}px, ${y0}px) rotate(0deg) scale(.4)`, opacity: 0 },
      { transform: `translate(${x0 + drift * 0.3}px, ${y0 + fall * 0.15}px) rotate(${spin * 0.25}deg) scale(1)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${x0 + drift * 0.75}px, ${y0 + fall * 0.6}px) rotate(${spin * 0.7}deg) scale(.95)`, opacity: 0.9, offset: 0.6 },
      { transform: `translate(${x0 + drift}px, ${y0 + fall}px) rotate(${spin}deg) scale(.8)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 900, easing: "cubic-bezier(.3,.1,.5,1)" });
    a.onfinish = () => { el.remove(); looseN--; };
  }

  /* ---------- frame loop: runs while something is moving and the hero is on screen ---------- */
  let raf = 0, prevT = 0, onScreen = true;
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) kick(); }).observe(hero);
  function kick() { if (!raf && live && onScreen) { prevT = performance.now(); raf = requestAnimationFrame(frame); } }

  function frame(now) {
    raf = 0;
    if (!onScreen) return; // scrolled away: the observer starts it again on the way back
    const dt = Math.min(0.05, (now - prevT) / 1000); prevT = now;
    const hr = h1.getBoundingClientRect();
    if (ptr && now - lastMove > (fine ? 6000 : 2500)) ptr = null;
    const c = ptr || sweepPoint(now, hr);
    const R = fs * 1.7;
    let busy = !!c || !!sweep;

    chars.forEach(ch => {
      let target = 0, lean = 0;
      if (c) {
        const dx = c.x - (hr.left + ch.x), dy = c.y - (hr.top + ch.y);
        const d = Math.hypot(dx, dy);
        target = 1 - smooth(R * 0.12, R, d);
        lean = clamp(dx / R, -1, 1) * 9 * target;
      }
      const k = 1 - Math.exp(-dt / (target > ch.p ? 0.12 : 0.5));
      ch.p += (target - ch.p) * k;
      ch.lean += (lean - ch.lean) * (1 - Math.exp(-dt / 0.16));
      if (Math.abs(target - ch.p) > 0.002 || Math.abs(lean - ch.lean) > 0.02) busy = true;
      // a letter at rest is not restyled: only values that changed are written
      const p = ch.p.toFixed(3), ln = ch.lean.toFixed(2);
      if (p !== ch._p) {
        ch._p = p;
        const st = ch.el.style;
        st.setProperty("--p", p);
        st.setProperty("--lift", (-0.07 * ch.p).toFixed(4) + "em");
        st.setProperty("--swell", (1 + 0.09 * ch.p).toFixed(4));
      }
      if (ln !== ch._ln) { ch._ln = ln; ch.el.style.setProperty("--lean", ln + "deg"); }
    });

    buds.forEach(b => {
      let target = 0;
      if (c) {
        const d = Math.hypot(c.x - (hr.left + b.x), c.y - (hr.top + b.y));
        target = 1 - smooth(R * 0.2, R * 1.05, d);
        if (ptr && speed > 700 && b.o > 0.55 && d < R * 0.75 && Math.random() < 0.5) shed(b, now);
      }
      const k = 1 - Math.exp(-dt / (target > b.o ? 0.22 : 0.9));
      b.o += (target - b.o) * k;
      b.spin += dt * (4 + 26 * b.o) * b.dir; // open flowers turn slowly
      if (Math.abs(target - b.o) > 0.002 || b.o > 0.02) busy = true;
      paintBud(b);
    });
    speed *= 0.85;

    if (busy || sweepAt - now < 400) raf = requestAnimationFrame(frame);
    else setTimeout(kick, clamp(sweepAt - now - 300, 0, 30000));
  }
})();
