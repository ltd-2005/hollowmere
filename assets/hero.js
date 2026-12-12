(() => {
  const hero = document.getElementById("top");
  const canvas = document.getElementById("garden");
  const bareImg = document.getElementById("bareImg");
  const hint = document.getElementById("hint") || document.createElement("p");
  const hintText = document.getElementById("hintText") || document.createElement("span");

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(hover: none), (pointer: coarse)").matches;
  if (coarse) hintText.textContent = "Touch the branch";

  const IW = 2752, IH = 1340;             // source picture size (full resolution of the originals)
  const GW = 440, GH = 214;               // growth field, laid over the picture (about 6px of picture per cell)
  const grow = new Float32Array(GW * GH); // uploaded as full floats and read exactly, so the moss front never bands or steps

  // where the branch runs in the picture (image uv, 0..1), used by the touch-screen wanderer
  const branchV = u => 0.655 - 0.035 * u;

  let W = 0, H = 0, dpr = 1, panX = 0.5, cover = { ox: 0, oy: 0, dw: 1, dh: 1 };
  function layout() {
    const r = hero.getBoundingClientRect();
    // the picture holds about 1.6 of its pixels per CSS pixel across a phone's portrait slice, so drawing at more
    // than 1.5x there only costs the GPU work it cannot show
    // (on a desktop too: a 1440x900 window shows the picture at about 1.5 of its pixels per CSS pixel, a wider
    // one at less, so the canvas never renders finer than the picture it reads)
    const srcDensity = 1 / Math.max(r.width / IW, r.height / IH);
    dpr = Math.min(coarse ? 1.5 : 2, window.devicePixelRatio || 1, Math.max(1, Math.ceil(srcDensity * 4) / 4));
    W = Math.max(1, Math.round(r.width * dpr)); H = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W; canvas.height = H;
    // portrait screens see a narrow slice; lean it toward the long run of branch with the fork in view
    panX = r.width / r.height < 0.9 ? 0.55 : 0.5;
    const panY = 0.45;
    hero.style.setProperty("--pan-x", panX * 100 + "%");
    const s = Math.max(W / IW, H / IH);
    const dw = IW * s, dh = IH * s;
    cover = { ox: (W - dw) * panX, oy: (H - dh) * panY, dw, dh };
    if (gl) gl.viewport(0, 0, W, H);
  }

  // ---------- pointer → a point in picture space ----------
  let pointer = null;           // {u, v} in picture uv, or null when the cursor is away
  let lastInput = -1e9;
  let interacted = false;
  function toPicture(clientX, clientY) {
    const r = hero.getBoundingClientRect();
    return {
      u: ((clientX - r.left) * dpr - cover.ox) / cover.dw,
      v: ((clientY - r.top) * dpr - cover.oy) / cover.dh,
    };
  }
  function seen() {
    lastInput = performance.now();
    if (!interacted) { interacted = true; setTimeout(() => hint.classList.add("gone"), 2400); }
  }
  if (!reduce) {
    hero.addEventListener("pointermove", e => {
      if (e.pointerType === "mouse" && e.movementX === 0 && e.movementY === 0 && !pointer) return; // synthetic
      pointer = toPicture(e.clientX, e.clientY); seen();
    }, { passive: true });
    hero.addEventListener("pointerdown", e => { pointer = toPicture(e.clientX, e.clientY); seen(); });
    hero.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") pointer = null; });
    const lift = e => { if (e.pointerType !== "mouse") { pointer = null; lastInput = performance.now(); } };
    hero.addEventListener("pointerup", lift);
    hero.addEventListener("pointercancel", lift);
  }

  // ---------- growth field ----------
  // Each cell eases toward 1 near the cursor and back to 0 away from it. Moss shows where the field
  // passes a noisy threshold, so the edge creeps along the bark instead of sliding as a hard circle.
  function radiusPx() { return Math.min(377, Math.max(170, 0.234 * W / dpr)) * dpr; }
  let prevC = null;
  function stepField(dt, c) {
    const R = radiusPx(), inner = R * 0.12;
    const rise = 1 - Math.exp(-dt / 0.115), fall = 1 - Math.exp(-dt / 0.32);
    // stamp along the whole path the cursor took since the last frame, so fast sweeps leave no gaps
    const cx = c ? c.u * cover.dw : 0, cy = c ? c.v * cover.dh : 0;
    const px = c && prevC ? prevC.u * cover.dw : cx, py = c && prevC ? prevC.v * cover.dh : cy;
    const sgx = cx - px, sgy = cy - py, sl = sgx * sgx + sgy * sgy || 1;
    prevC = c;
    const sx = cover.dw / GW, sy = cover.dh / GH;
    // only cells near the cursor's path can rise; everywhere else just decays
    let i0 = GW, i1 = -1, j0 = GH, j1 = -1;
    if (c) {
      i0 = Math.max(0, Math.floor((Math.min(px, cx) - R) / sx)); i1 = Math.min(GW - 1, Math.ceil((Math.max(px, cx) + R) / sx));
      j0 = Math.max(0, Math.floor((Math.min(py, cy) - R) / sy)); j1 = Math.min(GH - 1, Math.ceil((Math.max(py, cy) + R) / sy));
    }
    let bi0 = GW, bi1 = -1, bj0 = GH, bj1 = -1;
    for (let j = 0; j < GH; j++) {
      const rowIn = j >= j0 && j <= j1;
      for (let i = 0; i < GW; i++) {
        const k = j * GW + i;
        const g = grow[k];
        let t = 0;
        if (rowIn && i >= i0 && i <= i1) {
          const qx = (i + 0.5) * sx, qy = (j + 0.5) * sy;
          const h = Math.min(1, Math.max(0, ((qx - px) * sgx + (qy - py) * sgy) / sl));
          const dx = qx - (px + sgx * h), ey = qy - (py + sgy * h);
          const d = Math.sqrt(dx * dx + ey * ey);
          if (d < R) { const x = Math.min(1, Math.max(0, (d - inner) / (R - inner))); t = Math.pow(1 - x, 1.6); }
        } else if (g < 1e-4) { if (g) grow[k] = 0; continue; }
        const v = grow[k] = g + (t - g) * (t > g ? rise : fall);
        if (v !== 0) { if (i < bi0) bi0 = i; if (i > bi1) bi1 = i; if (j < bj0) bj0 = j; if (j > bj1) bj1 = j; }
      }
    }
    // rows that changed since the last upload: where there was growth before, and where there is now
    if (box) { dirty[0] = Math.min(dirty[0], box[2]); dirty[1] = Math.max(dirty[1], box[3]); }
    box = bi1 < 0 ? null : [bi0, bi1, bj0, bj1];
    if (box) { dirty[0] = Math.min(dirty[0], bj0); dirty[1] = Math.max(dirty[1], bj1); }
  }
  // the cells that hold any growth ([i0, i1, j0, j1], or null), and the field rows the GPU copy is behind on
  let box = null;
  const dirty = [0, GH - 1];
  function settleField(c) { for (let n = 0; n < 60; n++) stepField(0.1, c); }

  // the touch-screen wanderer: when nobody is touching, an invisible hand drifts along the branch
  function wanderer(now) {
    const u0 = -cover.ox / cover.dw, u1 = (W - cover.ox) / cover.dw;
    const span = u1 - u0, mid = (u0 + u1) / 2;
    const t = now / 1000;
    const u = mid + span * 0.34 * Math.sin(t * 0.32) + span * 0.04 * Math.sin(t * 0.9);
    return { u, v: branchV(u) - 0.05 + 0.04 * Math.sin(t * 0.55) };
  }

  // ---------- WebGL2 renderer ----------
  let gl = null, prog, texGrow, texSet = [], uni = {};
  // swap the picture pair in place (day and night share the same framing)
  function uploadSet(bareI, mossI, maskI) {
    [bareI, mossI, maskI].forEach((img, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texSet[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      if (i < 2) gl.generateMipmap(gl.TEXTURE_2D);
    });
  }
  const VS = `#version 300 es
  in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
  const FS = `#version 300 es
  precision highp float;
  precision highp int;
  // without this, phones may read the textures (and the growth field) at low precision and step the front
  precision highp sampler2D;
  uniform sampler2D uBare, uMoss, uMask, uGrow;
  uniform vec2 uRes, uOff, uSize; uniform float uTime, uClip;
  out vec4 o;
  // Integer hash of a lattice point (pcg2d). It must be exact: the old float hash (fract of p*123.34)
  // jumped to a new value on a one-bit rounding change, and GPU compilers round "i+1" differently from
  // the next cell's own "i", so the noise broke along every lattice line and the moss front showed
  // straight vertical and horizontal cuts. Integers give every cell and its neighbours the same corners.
  float hash(ivec2 i){
    uvec2 v = uvec2(i) * 1664525u + 1013904223u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
    return float((v.x ^ v.y) >> 8u) * (1. / 16777216.);
  }
  float noise(vec2 p){ vec2 fl = floor(p), f = p - fl; ivec2 i = ivec2(fl); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i + ivec2(1, 0)), f.x), mix(hash(i + ivec2(0, 1)), hash(i + ivec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0., a = .5; for (int k = 0; k < 4; k++){ s += a * noise(p); p *= 2.03; a *= .5; } return s / .9375; }
  // smooth (cubic B-spline) read of the growth field, so the coarse field never shows its grid as
  // diamonds or steps along the moss front. The 16 cells are fetched exactly and weighted here:
  // the usual 4-tap shortcut leans on the GPU's bilinear filter, whose weights are only 8-bit on most
  // hardware, and that leaves faint lines along the field's columns and rows.
  float cell(ivec2 c, ivec2 ts){ return texelFetch(uGrow, clamp(c, ivec2(0), ts - 1), 0).r; }
  float row4(ivec2 c, ivec2 ts, vec4 w){
    return w.x * cell(c + ivec2(-1, 0), ts) + w.y * cell(c, ts) + w.z * cell(c + ivec2(1, 0), ts) + w.w * cell(c + ivec2(2, 0), ts);
  }
  float growAt(vec2 uv){
    ivec2 ts = textureSize(uGrow, 0);
    vec2 st = uv * vec2(ts) - .5, fl = floor(st), f = st - fl;
    ivec2 i = ivec2(fl);
    vec2 f2 = f*f, f3 = f2*f;
    vec2 w0 = (1. - 3.*f + 3.*f2 - f3) / 6., w1 = (4. - 6.*f2 + 3.*f3) / 6.;
    vec2 w2 = (1. + 3.*f + 3.*f2 - 3.*f3) / 6., w3 = f3 / 6.;
    vec4 wx = vec4(w0.x, w1.x, w2.x, w3.x);
    return w0.y * row4(i + ivec2(0, -1), ts, wx) + w1.y * row4(i, ts, wx)
         + w2.y * row4(i + ivec2(0, 1), ts, wx) + w3.y * row4(i + ivec2(0, 2), ts, wx);
  }
  void main(){
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    vec2 uv = (p - uOff) / uSize;
    vec3 bare = texture(uBare, uv).rgb;
    vec3 moss = texture(uMoss, uv).rgb;
    vec2 mk = texture(uMask, uv).rg;           // r: where the picture changes (moss), g: flower heads
    float g = growAt(uv);
    // broad noise patches decide the overall shape of the front...
    float n = .62 * fbm(uv * vec2(16., 7.8) + vec2(uTime * .01, 0.)) + .38 * fbm(uv * vec2(90., 44.));
    // ...and the picture's own detail decides the fine edge: bright tufts and petals come through
    // a little ahead of the shadows between them, so the front follows real clumps of moss
    const vec3 L = vec3(.3, .59, .11);
    float detail = dot(textureLod(uMoss, uv, 1.2).rgb, L) - dot(textureLod(uMoss, uv, 3.5).rgb, L);
    detail *= smoothstep(.05, .45, mk.r);      // only on the moss itself, never in the open air or bare bark
    // moss takes hold first where it is thickest, then creeps out to the fronds
    float th = -.05 + .95 * n - .2 * mk.r - .4 * detail;
    // a crisp but antialiased front: about a pixel and a half wide, plus a short soft fringe
    float aa = max(fwidth(g - th) * 1.5, .004);
    float m = smoothstep(-aa, aa + .03, g - th);
    m *= smoothstep(.005, .05, g);            // never a stray tuft where nothing has grown
    // flowers open only once the moss around them is established
    float bt = th + .26;
    float bl = smoothstep(bt, bt + .14, g);
    vec3 bud = textureLod(uMoss, uv, 2.).rgb * vec3(.78, .9, .52);
    vec3 col = mix(moss, mix(bud, moss, bl), mk.g);
    col += mk.g * bl * (1. - bl) * .55;        // a small flash as each flower opens
    vec3 outc = mix(bare, col, m);
    // a soft band of sunlight just along the growing front, flickering slightly like dew
    float edge = smoothstep(th - .16, th, g) * (1. - smoothstep(th + .02, th + .16, g));
    float dew = .75 + .25 * sin(uTime * 3. + n * 40.);
    float lum = dot(outc, vec3(.3, .59, .11));
    outc += edge * dew * smoothstep(.1, .5, mk.r) * vec3(1., .94, .7) * (.2 + .32 * lum);
    // phones: only the growing patch is drawn and the still picture shows through everywhere else
    o = vec4(outc, uClip > .5 ? smoothstep(0., .004, g) : 1.);
  }`;
  function initGL(bareI, mossI, maskI) {
    gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) return false;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = (unit, img, mip, nearest) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (img) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); if (mip) gl.generateMipmap(gl.TEXTURE_2D); }
      return t;
    };
    texSet = [tex(0, bareI, true), tex(1, mossI, true), tex(2, maskI, false)];
    // the growth field: full floats, fetched cell by cell (32-bit float textures can't be filtered, and needn't be)
    texGrow = tex(3, null, false, true);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, GW, GH);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    ["uBare","uMoss","uMask","uGrow","uRes","uOff","uSize","uTime","uClip"].forEach(n => uni[n] = gl.getUniformLocation(prog, n));
    gl.uniform1i(uni.uBare, 0); gl.uniform1i(uni.uMoss, 1); gl.uniform1i(uni.uMask, 2); gl.uniform1i(uni.uGrow, 3);
    gl.uniform1f(uni.uClip, clip ? 1 : 0);
    return true;
  }
  // On touch screens the canvas is transparent wherever nothing grows, and the shader only runs inside a box
  // around the growth (the full-screen pass at phone resolution was the heaviest thing on the page there).
  // Desktop keeps drawing the whole picture every frame, exactly as before.
  const clip = coarse;
  let drewEmpty = false;
  function drawGL(now) {
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texGrow);
    // only the rows that changed go up to the GPU
    if (dirty[1] >= dirty[0]) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, dirty[0], GW, dirty[1] - dirty[0] + 1, gl.RED, gl.FLOAT, grow, dirty[0] * GW);
      dirty[0] = GH; dirty[1] = -1;
    }
    if (clip) {
      if (!box) {
        if (!drewEmpty) { gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); drewEmpty = true; }
        return;
      }
      drewEmpty = false;
      // the box in canvas pixels, padded by the reach of the smooth field read and the soft edge
      const sx = cover.dw / GW, sy = cover.dh / GH;
      const x0 = Math.max(0, Math.floor(cover.ox + (box[0] - 3) * sx)), x1 = Math.min(W, Math.ceil(cover.ox + (box[1] + 4) * sx));
      const y0 = Math.max(0, Math.floor(cover.oy + (box[2] - 3) * sy)), y1 = Math.min(H, Math.ceil(cover.oy + (box[3] + 4) * sy));
      gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (x1 <= x0 || y1 <= y0) return;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
    }
    gl.uniform2f(uni.uRes, W, H); gl.uniform2f(uni.uOff, cover.ox, cover.oy); gl.uniform2f(uni.uSize, cover.dw, cover.dh);
    gl.uniform1f(uni.uTime, now / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------- 2D fallback: a soft round window onto the mossy picture ----------
  let ctx = null, mossImg2d = null, fade = 0, last2d = null;
  function draw2D(dt, c) {
    fade += ((c ? 1 : 0) - fade) * (1 - Math.exp(-dt / 0.4));
    if (c) last2d = c;
    ctx.clearRect(0, 0, W, H);
    if (!last2d || fade < 0.01) return;
    const x = cover.ox + last2d.u * cover.dw, y = cover.oy + last2d.v * cover.dh, R = radiusPx() * fade;
    ctx.save();
    ctx.drawImage(mossImg2d, cover.ox, cover.oy, cover.dw, cover.dh);
    ctx.globalCompositeOperation = "destination-in";
    const gr = ctx.createRadialGradient(x, y, R * 0.2, x, y, R);
    gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // ---------- boot ----------
  const load = src => new Promise((res, rej) => { const i = new Image(); i.decoding = "async"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
  // day pictures in light mode, night pictures in dark mode; the two photos come as AVIF where the browser reads
  // it (a third smaller at the same measured quality), the mask is data and stays lossless WebP
  const SETS = {
    day: ["assets/bare", "assets/mossy", "assets/mask.webp"],
    night: ["assets/night-bare", "assets/night-mossy", "assets/night-mask.webp"],
  };
  const avifOK = new Promise(res => {
    const t = new Image();
    t.onload = () => res(t.width > 0); t.onerror = () => res(false);
    t.src = "data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAAGiAhoNCAyExlHh4Yhh5555oAAAJBAyRxhQr4=";
  });
  let ext = ".webp";
  const urls = name => SETS[name].map((u, i) => (i < 2 ? u + ext : u));
  const darkMQ = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => {
    const t = document.documentElement.getAttribute("data-theme");
    return t ? t === "dark" : darkMQ.matches;
  };
  // the bare branch first: it is the first screen. The moss and the mask only start once it is in, so on a slow
  // link it is not sharing the bandwidth with pictures that only matter once someone touches the branch
  const cache = {};
  const loadSet = name => cache[name] || (cache[name] = load(urls(name)[0]).then(b => Promise.all([b, load(urls(name)[1]), load(urls(name)[2])])));
  let current = isDark() ? "night" : "day";
  // the page picks the picture by the system setting before this runs; from here the theme toggle decides.
  // Setting the same address the <picture> already chose costs nothing; a different one (a theme saved on an
  // earlier visit that differs from the system's) replaces it
  avifOK.then(a => {
    ext = a ? ".avif" : ".webp";
    bareImg.closest("picture")?.querySelectorAll("source").forEach(x => x.remove());
    bareImg.src = urls(current)[0];
    return loadSet(current);
  }).then(([b, m, k]) => {
    let useGL = false;
    try { gl = null; useGL = initGL(b, m, k); } catch (err) { console.warn(err); gl = null; useGL = false; }
    if (!useGL) { ctx = canvas.getContext("2d"); mossImg2d = m; }
    layout();
    new ResizeObserver(() => { layout(); if (reduce) still(); }).observe(hero);

    // reduced motion: no growing and no following; one still patch of moss on the fork of the branch
    function still() {
      const spot = { u: 0.72, v: 0.6 };
      if (useGL) { grow.fill(0); settleField(spot); drawGL(0); } else { fade = 1; last2d = spot; draw2D(1, spot); }
    }
    canvas.classList.add("ready");

    // follow the theme: swap both the still picture and the textures when it changes
    function applyTheme() {
      const want = isDark() ? "night" : "day";
      if (want === current) return;
      current = want;
      loadSet(want).then(([nb, nm, nk]) => {
        if (current !== want) return;
        bareImg.src = urls(want)[0];
        if (useGL) uploadSet(nb, nm, nk); else mossImg2d = nm;
        if (reduce) still();
      }).catch(() => {});
    }
    darkMQ.addEventListener?.("change", applyTheme);
    new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (reduce) { hint.hidden = true; still(); return; }

    // the loop stops while the hero is scrolled out of view or the tab is hidden, and starts again on return
    let onScreen = true, raf = 0, prev = 0, odd = false;
    const run = () => { if (!raf && onScreen && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(frame); } };
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; run(); }).observe(hero);
    document.addEventListener("visibilitychange", run);
    function frame(now) {
      raf = 0;
      if (!onScreen || document.hidden) return;
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      let c = pointer;
      if (!c && coarse && now - lastInput > 2500) c = wanderer(now);
      if (useGL) {
        // nothing grown and nobody near: the field is all zero, so it needs no update, and the only thing that
        // moves is the slow dew shimmer (a two-second cycle), which is drawn every other frame
        const idle = !c && !box && dirty[1] < dirty[0];
        if (idle) prevC = null; else stepField(dt, c);
        odd = !odd;
        if (!idle || odd) drawGL(now);
      } else draw2D(dt, c);
      raf = requestAnimationFrame(frame);
    }
    run();
  }).catch(() => { /* pictures failed to load: the bare branch stays as a still background */ });
})();
