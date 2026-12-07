/*
 * Easter egg: the red and blue in the JBang logo leak out as two fluid blobs
 * that drip down the page and slide along its elements, following "gravity".
 *
 *  - Devices with motion sensors: tilt/shake the device. Gravity follows the device.
 *  - Everything else: shake the page by scrolling back and forth (up/down/left/right).
 *    Scrolling then sloshes the fluid around.
 *  - Console: jbangLeak() triggers it directly.
 *
 * Fluid: particle-based "double density relaxation" (Clavet et al. 2005), rendered as
 * metaballs on a low-res canvas. Particles live in document coordinates so puddles stay
 * on the elements they landed on while you scroll.
 */
(function () {
  'use strict';
  if (window.__jbLeakLoaded) return;
  window.__jbLeakLoaded = true;
  var me = document.currentScript && document.currentScript.src;
  var SITE = me ? me.replace(/assets\/js\/logo-leak\.js.*$/, '') : '/';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // ---- tuning -------------------------------------------------------------------------
  var PER_COLOR = 60;        // particles per blob
  var H = 18;                // interaction radius (css px)
  var REST = 4.0;            // rest density
  var K = 0.4;               // stiffness
  var K_NEAR = 2.0;          // near stiffness (keeps particles apart)
  var COHESION = 0.15;       // surface tension: same color sticks together
  var SIGMA = 0.25, BETA = 0.05; // viscosity (goo factor)
  var PR = 4;                // collision radius of a particle
  var G = 0.25;              // gravity, px / frame^2
  var FRICTION = 0.97;       // tangential velocity kept when touching a surface
  var MAX_V = 18;            // speed clamp, px / frame
  var KR = 11;               // render kernel radius (css px)
  var SCALE = Math.min(window.devicePixelRatio || 1, 2); // render resolution vs css px
  var RIM = 120;             // rim light width (field units; smaller = thinner shine)
  var TS = 64;               // render tile size (canvas px)
  var TILT_GAIN = 0.0006;    // wheel deltaX -> tilt push (flip sign to invert direction)
  var TILT_SPRING = 0.02;    // pull back to level
  var TILT_DAMP = 0.86;      // < 1: settles; lower = less wobble
  var TILT_MAX = 1.1;        // max tilt, radians (~63deg)
  var SHAKES = 3;            // scroll direction reversals needed to trigger
  var SHAKE_WINDOW = 2500;   // ms
  var COLORS = [[237, 28, 36], [35, 64, 153]]; // jbang red, jbang blue

  var SOLID = 'h1,h2,h3,h4,h5,h6,p,pre,img,li,dt,blockquote,table,figure,button,' +
    'input,textarea,select,hr,video,iframe,.btn,.notice,.feature__item,.archive__item,.card';

  var TEXTY = /^(H[1-6]|P|LI|DT)$/;
  // iPadOS pretends to be a Mac, but has touch points
  var IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // ---- state --------------------------------------------------------------------------
  var parts = [];
  var colliders = [];
  var state = 'idle';        // idle | leaking | done
  var emitted = [0, 0];
  var running = false, sleeping = false, stillFrames = 0;
  var gx = 0, gy = G;        // current gravity
  var motionG = null;        // gravity from device motion (screen coords, in g)
  var hasMotion = false;
  var tiltX = 0, tiltV = 0;  // fake sideways tilt (radians) from horizontal wheel, on a spring
  var impulseX = 0, impulseY = 0;
  var lastSX = window.scrollX, lastSY = window.scrollY, lastVX = 0, lastVY = 0;
  var wheelX = 0, wheelY = 0;
  var reversals = [], lastSign = { x: 0, y: 0, wx: 0, wy: 0 };
  var lastColliderScan = 0;
  var acc = 0, lastT = 0;
  var canvas, ctx, tileOut, cols, rows, tileParts, ks, kern, D, TW, bufR, bufB;
  var logo, logoCanvas, logoCtx, layers;

  // ---- logo ---------------------------------------------------------------------------
  function prepareLogo(cb) {
    logo = document.querySelector('.site-logo img');
    if (!logo) return;
    var go = function () {
      var w = Math.max(1, Math.round(logo.clientWidth * 2));
      var h = Math.max(1, Math.round(logo.clientHeight * 2));
      var src = document.createElement('canvas');
      src.width = w; src.height = h;
      var sctx = src.getContext('2d');
      sctx.drawImage(logo, 0, 0, w, h);
      var data;
      try { data = sctx.getImageData(0, 0, w, h); } catch (e) { return; }
      var mk = function () { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
      var red = mk(), blue = mk(), ghost = mk();
      var rd = red.getContext('2d').createImageData(w, h);
      var bd = blue.getContext('2d').createImageData(w, h);
      var gd = ghost.getContext('2d').createImageData(w, h);
      for (var i = 0, d = data.data; i < d.length; i += 4) {
        var r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
        if (a < 20) continue;
        var target = r > b + 40 ? rd : (b > r + 40 ? bd : null);
        if (target) {
          target.data[i] = r; target.data[i + 1] = g; target.data[i + 2] = b; target.data[i + 3] = a;
          var l = 150;
          gd.data[i] = l; gd.data[i + 1] = l; gd.data[i + 2] = l; gd.data[i + 3] = a * 0.35;
        } else {
          gd.data[i] = r; gd.data[i + 1] = g; gd.data[i + 2] = b; gd.data[i + 3] = a;
        }
      }
      red.getContext('2d').putImageData(rd, 0, 0);
      blue.getContext('2d').putImageData(bd, 0, 0);
      ghost.getContext('2d').putImageData(gd, 0, 0);
      layers = { w: w, h: h, red: red, blue: blue, ghost: ghost };
      cb();
    };
    if (logo.complete && logo.naturalWidth) go(); else logo.addEventListener('load', go, { once: true });
  }

  function drawLogo() {
    if (!layers) return;
    if (!logoCanvas) {
      var a = logo.parentNode;
      if (getComputedStyle(a).position === 'static') a.style.position = 'relative';
      logoCanvas = document.createElement('canvas');
      logoCanvas.width = layers.w; logoCanvas.height = layers.h;
      logoCanvas.setAttribute('aria-hidden', 'true');
      logoCanvas.style.cssText = 'position:absolute;pointer-events:none;left:' + logo.offsetLeft + 'px;top:' +
        logo.offsetTop + 'px;width:' + logo.clientWidth + 'px;height:' + logo.clientHeight + 'px;';
      a.appendChild(logoCanvas);
      logoCtx = logoCanvas.getContext('2d');
      logo.style.opacity = '0';
    }
    var c = logoCtx, w = layers.w, h = layers.h;
    c.clearRect(0, 0, w, h);
    c.drawImage(layers.ghost, 0, 0);
    // the "liquid level" in each color sinks as it drains out of the bottom
    [layers.red, layers.blue].forEach(function (layer, ci) {
      var level = h * (emitted[ci] / PER_COLOR);
      if (level >= h) return;
      c.drawImage(layer, 0, level, w, h - level, 0, level, w, h - level);
    });
  }

  // ---- colliders ----------------------------------------------------------------------
  function scanColliders() {
    var sx = window.scrollX, sy = window.scrollY;
    var els = document.querySelectorAll(SOLID);
    var mark = new Set();
    var cand = [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest('.masthead, .jb-leak-ui') || el === canvas) continue;
      cand.push(el);
    }
    // only keep the innermost solids, containers would swallow the fluid
    var candSet = new Set(cand);
    cand.forEach(function (el) {
      for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (candSet.has(p)) mark.add(p);
      }
    });
    var list = [];
    var range = document.createRange();
    cand.forEach(function (el) {
      if (mark.has(el)) return;
      var r = el.getBoundingClientRect();
      // text blocks: use the box of the text itself, so short headings don't float in air
      if (TEXTY.test(el.tagName)) {
        range.selectNodeContents(el);
        var tr = range.getBoundingClientRect();
        if (tr.width && tr.height) r = tr;
      }
      if (r.width < 12 || r.height < 6) return;
      var st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.position === 'fixed' || +st.opacity === 0) return;
      list.push({ l: r.left + sx, t: r.top + sy, r: r.right + sx, b: r.bottom + sy });
    });
    colliders = list;
    lastColliderScan = performance.now();
  }

  // ---- rendering ----------------------------------------------------------------------
  // Metaball kernel, (1 - t^2)^2 falloff, 0..255 at the center.
  function makeKernel() {
    ks = Math.ceil(KR * 2 * SCALE);
    kern = new Float32Array(ks * ks);
    var c = (ks - 1) / 2, rad = ks / 2;
    for (var y = 0; y < ks; y++) for (var x = 0; x < ks; x++) {
      var t2 = ((x - c) * (x - c) + (y - c) * (y - c)) / (rad * rad);
      kern[y * ks + x] = t2 < 1 ? 255 * (1 - t2) * (1 - t2) : 0;
    }
    D = Math.max(1, Math.round(2 * SCALE)); // lighting sample offset, ~2 css px
    TW = TS + D;
    bufR = new Float32Array(TW * TW); bufB = new Float32Array(TW * TW);
  }

  function setupCanvas() {
    canvas = document.createElement('canvas');
    canvas.className = 'jb-leak-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;' +
      'z-index:101;filter:drop-shadow(0 2px 2px rgba(0,0,0,.25));';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    makeKernel();
    resize();
    window.addEventListener('resize', function () { resize(); scanColliders(); wake(); });
  }

  function resize() {
    var w = Math.ceil(window.innerWidth * SCALE), h = Math.ceil(window.innerHeight * SCALE);
    canvas.width = w;
    canvas.height = h;
    cols = Math.ceil(w / TS); rows = Math.ceil(h / TS);
    tileParts = [];
    for (var i = 0; i < cols * rows; i++) tileParts.push([]);
    tileOut = ctx.createImageData(TS, TS);
  }

  // The fluid field is computed in JS at full device resolution, but only for TS x TS
  // tiles that actually contain fluid (reading pixels back from a canvas is far slower).
  function render() {
    var sx = window.scrollX, sy = window.scrollY, vw = window.innerWidth, vh = window.innerHeight;
    var i, t, j, n = cols * rows;
    for (t = 0; t < n; t++) tileParts[t].length = 0;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i], x = p.x - sx, y = p.y - sy;
      if (x < -KR || y < -KR || x > vw + KR || y > vh + KR) continue;
      var fx = Math.round(x * SCALE - ks / 2), fy = Math.round(y * SCALE - ks / 2);
      p.fx = fx; p.fy = fy;
      // a tile also reads D px up-left of itself (for lighting), hence the + D
      var c0 = Math.max(0, Math.floor(fx / TS)), c1 = Math.min(cols - 1, Math.floor((fx + ks + D) / TS));
      var r0 = Math.max(0, Math.floor(fy / TS)), r1 = Math.min(rows - 1, Math.floor((fy + ks + D) / TS));
      for (var rr = r0; rr <= r1; rr++) for (var cc = c0; cc <= c1; cc++) tileParts[rr * cols + cc].push(p);
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var back = D * (TW + 1), T0 = 90, T1 = 130, R = COLORS[0], B = COLORS[1], dst = tileOut.data;
    for (t = 0; t < n; t++) {
      var list = tileParts[t];
      if (!list.length) continue;
      var tx = (t % cols) * TS, ty = ((t / cols) | 0) * TS, ox = tx - D, oy = ty - D;
      bufR.fill(0); bufB.fill(0);
      for (j = 0; j < list.length; j++) {
        var q = list[j], buf = q.c === 0 ? bufR : bufB;
        var bx = q.fx - ox, by = q.fy - oy;
        var kx0 = bx < 0 ? -bx : 0, ky0 = by < 0 ? -by : 0;
        var kx1 = Math.min(ks, TW - bx), ky1 = Math.min(ks, TW - by);
        for (var ky = ky0; ky < ky1; ky++) {
          var bi = (by + ky) * TW + bx, ki = ky * ks;
          for (var kx = kx0; kx < kx1; kx++) buf[bi + kx] += kern[ki + kx];
        }
      }
      var hit = false;
      for (var yy = 0; yy < TS; yy++) {
        var si = (yy + D) * TW + D, di = yy * TS * 4;
        for (var xx = 0; xx < TS; xx++, si++, di += 4) {
          var r = bufR[si], b = bufB[si], v, col, up;
          if (r < T0 && b < T0) { dst[di + 3] = 0; continue; }
          hit = true;
          if (r >= b) { v = r; col = R; up = bufR[si - back]; }
          else { v = b; col = B; up = bufB[si - back]; }
          if (v > 255) v = 255;
          if (up > 255) up = 255;
          var a = (v - T0) / (T1 - T0); if (a > 1) a = 1;
          // fake lighting: bright rim facing up-left, darker rim facing down-right
          var shade = (v - up) / 60;
          if (shade > 1) shade = 1; else if (shade < -1) shade = -1;
          var k = shade > 0 ? shade * 0.55 : shade * 0.25;
          // keep the rim thin: fade the lighting out quickly going inward from the edge
          var rim = 1 - (v - T1) / RIM;
          if (rim < 1) k *= rim > 0 ? rim : 0;
          if (k > 0) {
            dst[di] = col[0] + (255 - col[0]) * k; dst[di + 1] = col[1] + (255 - col[1]) * k; dst[di + 2] = col[2] + (255 - col[2]) * k;
          } else {
            dst[di] = col[0] * (1 + k); dst[di + 1] = col[1] * (1 + k); dst[di + 2] = col[2] * (1 + k);
          }
          dst[di + 3] = a * 255;
        }
      }
      if (hit) ctx.putImageData(tileOut, tx, ty);
    }
  }

  // ---- simulation ---------------------------------------------------------------------
  function emit() {
    if (!layers) return;
    var r = logo.getBoundingClientRect();
    for (var c = 0; c < 2; c++) {
      if (emitted[c] >= PER_COLOR) continue;
      // red drips from the foot of the J, blue from the dot of the "!"
      var lx = (c === 0 ? 0.33 : 0.74) + (Math.random() - 0.5) * 0.12;
      var ly = 0.9;
      parts.push({
        x: r.left + window.scrollX + lx * r.width,
        y: r.top + window.scrollY + ly * r.height,
        px: 0, py: 0,
        vx: (c === 0 ? -0.3 : 0.6) + (Math.random() - 0.5) * 0.3 + gx * 2,
        vy: 1 + Math.random() * 0.5 + gy * 2,
        c: c, rho: 0
      });
      emitted[c]++;
    }
    drawLogo();
    if (emitted[0] >= PER_COLOR && emitted[1] >= PER_COLOR) state = 'done';
  }

  function step() {
    var n = parts.length, i, j, p, q, dx, dy, r2, r, qq, nx, ny;
    // the viewport is the container: its edges (in document coords) are the walls,
    // so the fluid always stays on screen and gets carried along when you scroll
    var wl = window.scrollX, wt = window.scrollY;
    var wr = wl + document.documentElement.clientWidth, wb = wt + window.innerHeight;
    var H2 = H * H;
    var fx = gx + impulseX, fy = gy + impulseY;
    impulseX = 0; impulseY = 0;

    for (i = 0; i < n; i++) { p = parts[i]; p.vx += fx; p.vy += fy; }

    // viscosity (same color only)
    for (i = 0; i < n; i++) {
      p = parts[i];
      for (j = i + 1; j < n; j++) {
        q = parts[j];
        if (q.c !== p.c) continue;
        dx = q.x - p.x; dy = q.y - p.y; r2 = dx * dx + dy * dy;
        if (r2 >= H2 || r2 < 1e-6) continue;
        r = Math.sqrt(r2); qq = 1 - r / H; nx = dx / r; ny = dy / r;
        var u = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
        if (u > 0) {
          var I = 0.5 * qq * (SIGMA * u + BETA * u * u);
          p.vx -= I * nx; p.vy -= I * ny; q.vx += I * nx; q.vy += I * ny;
        }
      }
    }

    for (i = 0; i < n; i++) {
      p = parts[i];
      var sp = p.vx * p.vx + p.vy * p.vy;
      if (sp > MAX_V * MAX_V) { sp = MAX_V / Math.sqrt(sp); p.vx *= sp; p.vy *= sp; }
      p.px = p.x; p.py = p.y; p.x += p.vx; p.y += p.vy;
    }

    // double density relaxation; other color only pushes (near pressure), never pulls
    for (i = 0; i < n; i++) {
      p = parts[i];
      var rho = 0, rhoN = 0;
      for (j = 0; j < n; j++) {
        if (j === i) continue;
        q = parts[j];
        dx = q.x - p.x; dy = q.y - p.y; r2 = dx * dx + dy * dy;
        if (r2 >= H2) continue;
        qq = 1 - Math.sqrt(r2) / H;
        if (q.c === p.c) rho += qq * qq;
        rhoN += qq * qq * qq;
      }
      var P = K * (rho - REST), PN = K_NEAR * rhoN, ddx = 0, ddy = 0;
      for (j = 0; j < n; j++) {
        if (j === i) continue;
        q = parts[j];
        dx = q.x - p.x; dy = q.y - p.y; r2 = dx * dx + dy * dy;
        if (r2 >= H2) continue;
        if (r2 < 1e-6) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; r2 = dx * dx + dy * dy; }
        r = Math.sqrt(r2); qq = 1 - r / H;
        var D = 0.5 * ((q.c === p.c ? P * qq - COHESION * qq * (1 - qq) * H : 0) + PN * qq * qq);
        if (D > 2) D = 2; else if (D < -2) D = -2;
        nx = dx / r * D; ny = dy / r * D;
        q.x += nx; q.y += ny; ddx -= nx; ddy -= ny;
      }
      p.x += ddx; p.y += ddy;
    }

    // velocities + collisions with page elements and document bounds
    var still = true;
    for (i = 0; i < n; i++) {
      p = parts[i];
      p.vx = p.x - p.px; p.vy = p.y - p.py;
      for (j = 0; j < colliders.length; j++) {
        var b = colliders[j];
        if (p.x <= b.l - PR || p.x >= b.r + PR || p.y <= b.t - PR || p.y >= b.b + PR) continue;
        var dl = p.x - (b.l - PR), dr = (b.r + PR) - p.x, dt = p.y - (b.t - PR), db = (b.b + PR) - p.y;
        var m = Math.min(dl, dr, dt, db);
        if (m === dt) { p.y = b.t - PR; if (p.vy > 0) p.vy = 0; p.vx *= FRICTION; }
        else if (m === db) { p.y = b.b + PR; if (p.vy < 0) p.vy = 0; p.vx *= FRICTION; }
        else if (m === dl) { p.x = b.l - PR; if (p.vx > 0) p.vx = 0; p.vy *= FRICTION; }
        else { p.x = b.r + PR; if (p.vx < 0) p.vx = 0; p.vy *= FRICTION; }
      }
      if (p.x < wl + PR) { p.x = wl + PR; if (p.vx < 0) p.vx = 0; p.vy *= FRICTION; }
      if (p.x > wr - PR) { p.x = wr - PR; if (p.vx > 0) p.vx = 0; p.vy *= FRICTION; }
      if (p.y < wt + PR) { p.y = wt + PR; if (p.vy < 0) p.vy = 0; p.vx *= FRICTION; }
      if (p.y > wb - PR) { p.y = wb - PR; if (p.vy > 0) p.vy = 0; p.vx *= FRICTION; }
      if (p.vx * p.vx + p.vy * p.vy > 0.01) still = false;
    }
    return still;
  }

  // ---- input --------------------------------------------------------------------------
  function shake(axis, v) {
    var s = v > 0 ? 1 : -1;
    if (lastSign[axis] && s !== lastSign[axis]) {
      var now = performance.now();
      // wheel + scroll can report the same reversal; count it once
      if (reversals.length && now - reversals[reversals.length - 1] < 150) { lastSign[axis] = s; return; }
      reversals.push(now);
      reversals = reversals.filter(function (t) { return now - t < SHAKE_WINDOW; });
      if (reversals.length >= SHAKES) leak();
    }
    lastSign[axis] = s;
  }

  function readInput() {
    // scrolling: the page is a container being moved around; the fluid feels the
    // opposite of the page's acceleration (pseudo force) => jerky scrolling sloshes it.
    var sx = window.scrollX, sy = window.scrollY;
    var vx = sx - lastSX, vy = sy - lastSY;
    var ax = vx - lastVX, ay = vy - lastVY;
    lastSX = sx; lastSY = sy; lastVX = vx; lastVY = vy;
    var k = hasMotion ? 0.04 : 0.08;
    impulseX += clamp(ax * k, -3, 3);
    impulseY += clamp(ay * k, -3, 3);
    // horizontal wheel / trackpad swipe tilts the "page" left/right. The tilt hangs on a
    // damped spring, so it eases back to level (with a little wobble) once you let go.
    tiltV += clamp(wheelX, -120, 120) * TILT_GAIN - tiltX * TILT_SPRING;
    tiltV *= TILT_DAMP;
    tiltX = clamp(tiltX + tiltV, -TILT_MAX, TILT_MAX);
    if (Math.abs(tiltX) === TILT_MAX) tiltV = 0;
    if (wheelY && !vy) impulseY += clamp(wheelY * 0.02, -2, 2);
    wheelX = wheelY = 0;
    if (Math.abs(vy) > 4) shake('y', vy);
    if (Math.abs(vx) > 4) shake('x', vx);

    if (hasMotion && motionG) {
      gx = motionG[0] * G; gy = motionG[1] * G;
    } else {
      var a = tiltX;
      gx = Math.sin(a) * G; gy = Math.cos(a) * G;
    }
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function onMotion(e) {
    var g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    hasMotion = true;
    // spec (Android/Chrome): device at rest reports +g "upwards" => screen gravity is (-x, +y)
    // in css axes. iOS Safari reports the opposite sign, so flip it there.
    var sign = IOS ? -1 : 1;
    var dx = -sign * g.x / 9.81, dy = sign * g.y / 9.81;
    var ang = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * Math.PI / 180;
    var c = Math.cos(ang), s = Math.sin(ang);
    var nx = dx * c + dy * s, ny = -dx * s + dy * c;
    var changed = !motionG || Math.abs(nx - motionG[0]) + Math.abs(ny - motionG[1]) > 0.05;
    motionG = [nx, ny];
    if (state === 'idle') {
      var a = e.acceleration, jolt = a && a.x != null ? Math.hypot(a.x, a.y, a.z || 0) : 0;
      if (Math.abs(nx) > 0.6 || ny < -0.3 || jolt > 14) leak();
    } else if (changed) wake();
  }

  function onWheel(e) {
    var f = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    wheelX += e.deltaX * f; wheelY += e.deltaY * f;
    if (Math.abs(e.deltaX) > 4) shake('wx', e.deltaX);
    if (Math.abs(e.deltaY) > 4) shake('wy', e.deltaY);
    if (state !== 'idle') wake();
  }

  function onScroll() {
    if (state !== 'idle') wake();
    else if (!running) {
      // track scroll reversals cheaply while idle
      var vy = window.scrollY - lastSY, vx = window.scrollX - lastSX;
      lastSY = window.scrollY; lastSX = window.scrollX;
      if (Math.abs(vy) > 4) shake('y', vy);
      if (Math.abs(vx) > 4) shake('x', vx);
    }
  }

  // iOS needs a user gesture before it hands out motion data
  function offerMotion() {
    if (hasMotion || typeof DeviceMotionEvent === 'undefined' ||
        !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        typeof DeviceMotionEvent.requestPermission !== 'function') return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'jb-leak-ui';
    btn.textContent = 'Tap to pour by tilting';
    btn.style.cssText = 'position:fixed;left:50%;bottom:1.25rem;transform:translateX(-50%);z-index:102;' +
      'padding:.55rem 1rem;border:0;border-radius:999px;background:#21409a;color:#fff;font:600 .85rem/1 ' +
      'var(--jb-font-sans,sans-serif);box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer;';
    btn.addEventListener('click', function () {
      DeviceMotionEvent.requestPermission().then(function (res) {
        if (res === 'granted') window.addEventListener('devicemotion', onMotion);
      }).catch(function () {});
      btn.remove();
    });
    document.body.appendChild(btn);
    setTimeout(function () { btn.remove(); }, 6000);
  }

  // ---- talking blobs ------------------------------------------------------------------
  // Hover (or tap) a blob and it shares a JBang factoid in a speech bubble.
  // Click it (or tap again) and it pops: the goo bursts and the page reloads to reset.
  // factoids live in data/factoids.yaml, rendered to /factoids.json; fetched when the leak starts
  var facts = null;
  function loadFacts() {
    fetch(SITE + 'factoids.json').then(function (r) { return r.ok ? r.json() : []; })
      .then(function (list) { facts = list.filter(function (f) { return f && f.text; }); })
      .catch(function () { facts = []; });
  }
  var HIT = 10, TOUCH_HIT = 22; // how close (css px) to a particle counts as "on the blob"
  var deck = [], bubble = null, bubbleFor = null, hideTimer = 0, overBubble = false;
  var mouse = null, pointerType = 'mouse', popping = false, cursorSet = false;

  function nextFact() {
    if (!facts || !facts.length) return null;
    if (!deck.length) {
      deck = facts.slice();
      for (var i = deck.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0, t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
    }
    return deck.pop();
  }

  function blobAt(cx, cy, radius) {
    var x = cx + window.scrollX, y = cy + window.scrollY, best = null, bd = radius * radius;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function injectStyles() {
    var st = document.createElement('style');
    st.textContent =
      '.jb-leak-bubble{position:fixed;left:0;top:0;z-index:103;max-width:min(260px,calc(100vw - 16px));box-sizing:border-box;' +
      'padding:.6rem .8rem;background:#fff;color:#111;border:2px solid #111;border-radius:14px;box-shadow:3px 3px 0 #111;' +
      'font:500 .85rem/1.4 var(--jb-font-sans,system-ui,sans-serif);cursor:pointer;text-align:left;' +
      'transform-origin:var(--tail,50%) 100%;animation:jb-bubble-in .2s cubic-bezier(.3,1.6,.6,1)}' +
      '.jb-leak-bubble.below{transform-origin:var(--tail,50%) 0}' +
      '.jb-leak-bubble code{font:600 .78rem/1.3 var(--jb-font-mono,monospace);background:#eef1f7;color:#111;padding:.05em .3em;' +
      'border-radius:4px;cursor:inherit;word-break:break-word}' +
      '.jb-leak-bubble a{display:inline-block;margin-top:.3rem;font-weight:700;color:var(--blob);text-decoration:underline}' +
      '.jb-leak-bubble::before,.jb-leak-bubble::after{content:"";position:absolute;left:var(--tail,50%);border:solid transparent}' +
      '.jb-leak-bubble::before{top:100%;margin-left:-10px;border-width:12px 10px 0;border-top-color:#111}' +
      '.jb-leak-bubble::after{top:100%;margin-left:-7px;margin-top:-1px;border-width:9px 7px 0;border-top-color:#fff}' +
      '.jb-leak-bubble.below::before{top:auto;bottom:100%;border-width:0 10px 12px;border-bottom-color:#111;border-top-color:transparent}' +
      '.jb-leak-bubble.below::after{top:auto;bottom:100%;margin-top:0;margin-bottom:-1px;border-width:0 7px 9px;border-bottom-color:#fff;border-top-color:transparent}' +
      '.jb-leak-bubble.pop{animation:jb-bubble-pop .22s ease-in forwards}' +
      '@keyframes jb-bubble-in{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}' +
      '@keyframes jb-bubble-pop{40%{transform:scale(1.12)}to{transform:scale(1.5);opacity:0}}';
    document.head.appendChild(st);
  }

  function showBubble(p) {
    clearTimeout(hideTimer); hideTimer = 0;
    if (bubble && bubbleFor && bubbleFor.c === p.c) { bubbleFor = p; return; }
    hideBubble();
    var f = nextFact();
    if (!f) return; // facts not loaded (yet); the blob can still be popped
    bubble = document.createElement('div');
    bubble.className = 'jb-leak-ui jb-leak-bubble no-copy';
    bubble.setAttribute('role', 'status');
    bubble.style.setProperty('--blob', 'rgb(' + COLORS[p.c] + ')');
    var url = f.url ? (f.url.charAt(0) === '/' ? SITE + f.url.slice(1) : f.url) : null;
    bubble.innerHTML = f.text + (url ? '<br><a href="' + url.replace(/"/g, '&quot;') + '">Read more →</a>' : '');
    bubble.addEventListener('mouseenter', function () { overBubble = true; clearTimeout(hideTimer); hideTimer = 0; });
    bubble.addEventListener('mouseleave', function () { overBubble = false; scheduleHide(); });
    document.body.appendChild(bubble);
    bubbleFor = p;
    placeBubble();
  }

  function hideBubble() {
    clearTimeout(hideTimer); hideTimer = 0;
    if (!bubble) return;
    bubble.remove();
    bubble = null; bubbleFor = null; overBubble = false;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { hideTimer = 0; if (!overBubble && !popping) hideBubble(); }, 500);
  }

  // anchor the tail to the top of the blob the hovered particle belongs to
  function placeBubble() {
    if (!bubble || !bubbleFor) return;
    var q = bubbleFor, sx = window.scrollX, sy = window.scrollY, R2 = 60 * 60;
    var top = Infinity, bottom = -Infinity, sum = 0, n = 0;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.c !== q.c) continue;
      var dx = p.x - q.x, dy = p.y - q.y;
      if (dx * dx + dy * dy > R2) continue;
      sum += p.x; n++;
      if (p.y < top) top = p.y;
      if (p.y > bottom) bottom = p.y;
    }
    var ax = sum / n - sx, vw = document.documentElement.clientWidth;
    var w = bubble.offsetWidth, h = bubble.offsetHeight, gap = 14 + PR;
    var left = clamp(ax - w / 2, 8, Math.max(8, vw - w - 8));
    var y = top - sy - gap - h, below = y < 8;
    if (below) y = bottom - sy + gap;
    bubble.classList.toggle('below', below);
    bubble.style.setProperty('--tail', clamp(ax - left, 18, w - 18) + 'px');
    bubble.style.transform = '';
    bubble.style.left = left + 'px';
    bubble.style.top = y + 'px';
  }

  function setCursor(on) {
    if (on === cursorSet) return;
    cursorSet = on;
    document.documentElement.style.cursor = on ? 'pointer' : '';
  }

  // called every frame: blobs move under a still mouse too
  function updateHover() {
    if (popping) return;
    if (mouse && pointerType === 'mouse') {
      var p = blobAt(mouse[0], mouse[1], HIT);
      setCursor(!!p);
      if (p) showBubble(p);
      else if (bubble && !overBubble && !hideTimer) scheduleHide();
    }
    placeBubble();
  }

  function pop(cx, cy) {
    if (popping) return;
    popping = true;
    setCursor(false);
    if (bubble) bubble.classList.add('pop');
    // burst: everything flies away from where you poked it, then fades out
    var x = cx + window.scrollX, y = cy + window.scrollY;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], dx = p.x - x, dy = p.y - y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      var sp = 5 + 12 * Math.exp(-d / 120) + Math.random() * 3;
      p.vx = dx / d * sp; p.vy = dy / d * sp - 2;
    }
    impulseY -= 1;
    canvas.style.transition = 'opacity .45s ease-in';
    canvas.style.opacity = '0';
    wake(); start();
    setTimeout(function () {
      var u = new URL(location.href);
      if (u.searchParams.has('leak')) { u.searchParams.delete('leak'); location.replace(u.href); }
      else location.reload();
    }, 500);
  }

  function setupTalk() {
    injectStyles();
    loadFacts();
    var tap = null, swallowUntil = 0;
    window.addEventListener('pointerdown', function (e) {
      pointerType = e.pointerType || 'mouse';
      tap = pointerType !== 'mouse' ? [e.clientX, e.clientY, performance.now()] : null;
    }, true);
    window.addEventListener('pointermove', function (e) {
      pointerType = e.pointerType || 'mouse';
      if (pointerType === 'mouse') { mouse = [e.clientX, e.clientY]; updateHover(); }
    }, { passive: true });
    // touch: detect taps ourselves, iOS often doesn't fire click on plain page areas
    window.addEventListener('pointerup', function (e) {
      if (!tap || (e.pointerType || 'mouse') === 'mouse') return;
      var moved = Math.abs(e.clientX - tap[0]) + Math.abs(e.clientY - tap[1]), dt = performance.now() - tap[2];
      tap = null;
      if (moved < 12 && dt < 600 && handleTap(e, true)) swallowUntil = performance.now() + 600;
    }, true);
    document.documentElement.addEventListener('mouseleave', function () { mouse = null; setCursor(false); scheduleHide(); });
    // capture phase: a blob sits on top of the page, so it gets the click before whatever is underneath
    document.addEventListener('click', function (e) {
      if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); return; }
      if (pointerType === 'mouse' && handleTap(e, false)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  // returns true when the tap/click was meant for a blob or bubble
  function handleTap(e, touch) {
    if (popping) return true;
    if (bubble && bubble.contains(e.target)) {
      if (e.target.closest('a')) return false; // "Read more" just navigates
      pop(e.clientX, e.clientY);
      return true;
    }
    var p = blobAt(e.clientX, e.clientY, touch ? TOUCH_HIT : HIT);
    if (!p) { if (touch) hideBubble(); return false; }
    // touch has no hover: first tap talks, second tap pops
    if (touch && (!bubble || bubbleFor.c !== p.c)) showBubble(p);
    else pop(e.clientX, e.clientY);
    return true;
  }

  // ---- loop ---------------------------------------------------------------------------
  function wake() {
    stillFrames = 0;
    if (sleeping) { sleeping = false; start(); }
  }

  function start() {
    if (running) return;
    running = true;
    lastT = performance.now();
    acc = 0;
    requestAnimationFrame(frame);
  }

  function frame(t) {
    var dtMs = Math.min(t - lastT, 100);
    lastT = t;
    acc += dtMs;
    if (performance.now() - lastColliderScan > 1000) scanColliders();
    var still = true, steps = 0;
    while (acc >= 16.67 && steps < 3) {
      readInput();
      if (state === 'leaking') emit();
      still = step() && still;
      acc -= 16.67; steps++;
    }
    if (steps === 3) acc = 0;
    render();
    updateHover();
    var level = Math.abs(tiltX) < 0.005 && Math.abs(tiltV) < 0.001;
    stillFrames = still && level && state === 'done' ? stillFrames + 1 : 0;
    if (stillFrames > 90) { running = false; sleeping = true; return; }
    requestAnimationFrame(frame);
  }

  function leak() {
    if (state !== 'idle' || !layers) return;
    state = 'leaking';
    // two-finger sideways swipes now tilt the goo; don't let them navigate back/forward
    document.documentElement.style.overscrollBehaviorX = 'none';
    document.body.style.overscrollBehaviorX = 'none';
    reversals = [];
    setupCanvas();
    scanColliders();
    drawLogo();
    setupTalk();
    if (!hasMotion) offerMotion();
    lastSX = window.scrollX; lastSY = window.scrollY; lastVX = lastVY = 0;
    start();
  }

  function init() {
    prepareLogo(function () {
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('wheel', onWheel, { passive: true });
      window.addEventListener('devicemotion', onMotion);
      window.jbangLeak = leak;
      window.jbangLeak.particles = parts;
      if (/[?&]leak\b/.test(location.search)) leak();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
