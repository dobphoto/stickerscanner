// Finds stickers on a plain sheet (white paper or foil). Pure JavaScript, runs on the phone.
// Idea: learn what the sheet looks like, then keep everything that doesn't look like it.
const Detect = (() => {
  const WORK = 1200; // longest side of the copy we analyse
  const LIN = Float32Array.from({ length: 256 }, (_, i) => {
    const c = i / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

  function toLab(d, n) {
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = LIN[d[p]], g = LIN[d[p + 1]], b = LIN[d[p + 2]];
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
      const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
      L[i] = 116 * y - 16; A[i] = 500 * (x - y); B[i] = 200 * (y - z);
    }
    return [L, A, B];
  }

  // Box filter, used both for smoothing and (on 0/1 masks) for growing and shrinking.
  function box(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      let s = 0; const o = y * w;
      for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / k;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }
  const grow = (m, w, h, r) => Uint8Array.from(box(m, w, h, r), v => (v > 1e-4 ? 1 : 0));
  const shrink = (m, w, h, r) => Uint8Array.from(box(m, w, h, r), v => (v > 1 - 1e-4 ? 1 : 0));

  const median = a => { const s = Float32Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

  // Least squares fit of a gently curved surface, so uneven lighting is part of the "sheet".
  const basis = (x, y) => [1, x, y, x * x, x * y, y * y];
  function fit(pts, ch) {
    const M = Array.from({ length: 6 }, () => new Float64Array(7));
    for (const p of pts) {
      const b = basis(p.x, p.y);
      for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) M[i][j] += b[i] * b[j]; M[i][6] += b[i] * p[ch]; }
    }
    for (let i = 0; i < 6; i++) M[i][i] += pts.length * 1e-4;
    for (let i = 0; i < 6; i++) {
      let m = i; for (let r = i + 1; r < 6; r++) if (Math.abs(M[r][i]) > Math.abs(M[m][i])) m = r;
      [M[i], M[m]] = [M[m], M[i]];
      for (let r = 0; r < 6; r++) if (r !== i) { const q = M[r][i] / M[i][i]; for (let c = i; c < 7; c++) M[r][c] -= q * M[i][c]; }
    }
    return M.map((r, i) => r[6] / r[i]);
  }
  const at = (c, x, y) => c[0] + c[1] * x + c[2] * y + c[3] * x * x + c[4] * x * y + c[5] * y * y;

  function learnSheet(L, A, B, w, h) {
    const pts = [];
    for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) {
      const i = y * w + x; pts.push({ x: x / w - .5, y: y / h - .5, L: L[i], a: A[i], b: B[i] });
    }
    // Most common colour, favouring the middle of the photo and light, greyish tones.
    const bins = new Map();
    for (const p of pts) {
      const k = Math.round(p.a / 6) + ',' + Math.round(p.b / 6);
      const wt = (1.3 - Math.hypot(p.x, p.y)) * (p.L > 45 ? 1 : .35) / (1 + Math.hypot(p.a, p.b) / 25);
      bins.set(k, (bins.get(k) || 0) + wt);
    }
    const [ka, kb] = [...bins].sort((p, q) => q[1] - p[1])[0][0].split(',').map(v => v * 6);
    let inl = pts.filter(p => Math.hypot(p.a - ka, p.b - kb) < 9);
    const hist = new Float32Array(26);
    for (const p of inl) hist[Math.min(25, Math.max(0, p.L / 4 | 0))] += 1.3 - Math.hypot(p.x, p.y);
    let best = 0, top = -1;
    for (let i = 1; i < 25; i++) { const v = hist[i - 1] + 2 * hist[i] + hist[i + 1]; if (v > top) { top = v; best = i; } }
    const L0 = best * 4 + 2;
    inl = inl.filter(p => Math.abs(p.L - L0) < 28);
    let cL, cA, cB, sL = 9, sC = 3;
    for (let it = 0; it < 6; it++) {
      if (inl.length < 30) break;
      cL = fit(inl, 'L'); cA = fit(inl, 'a'); cB = fit(inl, 'b');
      const near = pts.map(p => [p, Math.abs(p.L - at(cL, p.x, p.y)), Math.hypot(p.a - at(cA, p.x, p.y), p.b - at(cB, p.x, p.y))]);
      const ok = near.filter(q => q[1] < Math.max(12, 3 * sL) && q[2] < Math.max(6, 3 * sC));
      if (ok.length < 30) break;
      sL = Math.min(16, 1.48 * median(ok.map(q => q[1])));
      sC = Math.min(5, 1.2 * median(ok.map(q => q[2])));
      inl = ok.map(q => q[0]);
    }
    return cL ? { cL, cA, cB, sL, sC } : null;
  }

  function hull(pts) {
    pts = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = ps => { const s = []; for (const p of ps) { while (s.length > 1 && cross(s[s.length - 2], s[s.length - 1], p) <= 0) s.pop(); s.push(p); } s.pop(); return s; };
    return [...half(pts), ...half(pts.reverse())];
  }
  const polyArea = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

  // Smallest rectangle around a shape at a given angle, or at the best angle.
  function rectAt(pts, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of pts) { const u = x * c + y * s, v = -x * s + y * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    return { cx: u * c - v * s, cy: u * s + v * c, w: u1 - u0, h: v1 - v0, angle: ang };
  }
  function minRect(pts) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      const r = rectAt(pts, Math.atan2(b[1] - a[1], b[0] - a[0]));
      if (!best || r.w * r.h < best.w * best.h) best = r;
    }
    return best;
  }
  const quarter = a => { while (a > Math.PI / 4) a -= Math.PI / 2; while (a <= -Math.PI / 4) a += Math.PI / 2; return a; };

  // Walks around the outside edge of one labelled blob.
  function trace(lab, id, w, h, sx, sy) {
    const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && lab[y * w + x] === id;
    const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const out = []; let x = sx, y = sy, d = 0;
    for (let n = 0; n < 20000; n++) {
      out.push([x + .5, y + .5]);
      let k = 0; for (; k < 8; k++) { const t = (d + 5 + k) % 8; if (on(x + D[t][0], y + D[t][1])) { d = t; break; } }
      if (k === 8) break;
      x += D[d][0]; y += D[d][1];
      if (x === sx && y === sy && out.length > 2) break;
    }
    return out;
  }
  function smooth(p, r) {
    const n = p.length; if (n < 4 * r) return p;
    const out = [];
    for (let i = 0; i < n; i += 2) { let x = 0, y = 0; for (let k = -r; k <= r; k++) { const q = p[(i + k + n) % n]; x += q[0]; y += q[1]; } out.push([x / (2 * r + 1), y / (2 * r + 1)]); }
    return out;
  }

  // sensitivity: -2 (fewer) .. 2 (more)
  function run(canvas, { sensitivity = 0 } = {}) {
    const k = Math.min(1, WORK / Math.max(canvas.width, canvas.height));
    const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k), n = w * h;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, w, h);
    let [L, A, B] = toLab(g.getImageData(0, 0, w, h).data, n);
    L = box(L, w, h, 1); A = box(A, w, h, 1); B = box(B, w, h, 1);
    const sheet = learnSheet(L, A, B, w, h);
    if (!sheet) return [];
    const { cL, cA, cB, sL, sC } = sheet, q = 1.3 ** -sensitivity;
    // Shadows are darker but not more colourful, so "darker" needs more evidence than "brighter".
    const tDark = Math.max(13, 3.2 * sL) * q, tLight = Math.max(6, 3.2 * sL) * q, tCol = Math.max(6, 3.6 * sC) * q;
    let m = new Uint8Array(n);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const X = x / w - .5, Y = y / h - .5;
      const dl = L[i] - at(cL, X, Y), dc = Math.hypot(A[i] - at(cA, X, Y), B[i] - at(cB, X, Y));
      m[i] = (dl / (dl < 0 ? tDark : tLight)) ** 2 + (dc / tCol) ** 2 > 1 ? 1 : 0;
    }
    m = grow(shrink(m, w, h, 1), w, h, 1);
    m = shrink(grow(m, w, h, 4), w, h, 4);

    let blobs = label(m, w, h, 60);
    // Pieces of one sticker (white gaps in its print) overlap each other's boxes: join them.
    for (let again = true; again;) {
      again = false;
      outer: for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
        const a = blobs[i], b = blobs[j];
        if (a.edge || b.edge) continue;
        const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        const small = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
        if (ix > 0 && iy > 0 && ix * iy > .4 * small) {
          blobs[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), n: a.n + b.n, edge: false, pts: a.pts.concat(b.pts), joined: true };
          blobs.splice(j, 1); again = true; break outer;
        }
      }
    }
    const out = [];
    for (let b of blobs) {
      let H = hull(b.pts); if (H.length < 3) continue;
      if (!b.edge && !b.joined && b.n / polyArea(H) < .97) { b = trim(b); H = hull(b.pts); if (H.length < 3) continue; }
      let area = polyArea(H), r0 = minRect(H), lo = Math.min(r0.w, r0.h), hi = Math.max(r0.w, r0.h);
      if (b.edge) {
        // A big region along the frame is the table around the sheet, not a cut-off sticker.
        if (lo < 24 || area > n * .12 || b.x1 - b.x0 > w * .6 || b.y1 - b.y0 > h * .6 || b.n / area < .6) continue;
      } else if (lo < 28 || hi / lo > 6 || (!b.joined && b.n / area < .55) || area > n * .85) continue;
      const solid = b.n / area, fill = area / (r0.w * r0.h);
      // The smoothing above fattens shapes by just under a pixel; take that back off.
      const poly = Render.offset(b.joined || solid > .95 ? H : smooth(b.line, 3), -.8);
      area = polyArea(poly);
      const oval = fill > .73 && fill < .84;
      let angle = quarter(r0.angle);
      if (oval) angle = hi / lo < 1.1 ? 0 : quarter(pca(H));
      const rect = rectAt(poly, angle);
      let mL = 0, mA = 0, mB = 0, cnt = 0;
      for (let y = b.y0; y <= b.y1; y += 2) for (let x = b.x0; x <= b.x1; x += 2) {
        if (((x - rect.cx) / (rect.w || 1)) ** 2 + ((y - rect.cy) / (rect.h || 1)) ** 2 > .2) continue;
        const i = y * w + x; mL += L[i]; mA += A[i]; mB += B[i]; cnt++;
      }
      cnt = cnt || 1; mL /= cnt; mA /= cnt; mB /= cnt;
      const s = 1 / k;
      out.push({
        poly: poly.map(p => [p[0] * s, p[1] * s]),
        rect: { cx: rect.cx * s, cy: rect.cy * s, w: rect.w * s, h: rect.h * s, angle },
        cut: b.edge, round: oval && hi / lo < 1.12, roundness: hi / lo, diameter: Math.sqrt(4 * area / Math.PI) * s, lab: [mL, mA, mB],
      });
    }
    // Reading order: rows top to bottom, then left to right.
    const row = median(out.map(o => o.rect.h)) || 1;
    out.sort((a, b) => Math.abs(a.rect.cy - b.rect.cy) > row * .6 ? a.rect.cy - b.rect.cy : a.rect.cx - b.rect.cx);
    return out;
  }

  function pca(p) {
    // Second moments of the filled polygon, not of its corners.
    let A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0;
    const [ox, oy] = p[0];
    for (let i = 0; i < p.length; i++) {
      const x0 = p[i][0] - ox, y0 = p[i][1] - oy, q = p[(i + 1) % p.length], x1 = q[0] - ox, y1 = q[1] - oy, c = x0 * y1 - x1 * y0;
      A += c / 2; cx += (x0 + x1) * c / 6; cy += (y0 + y1) * c / 6;
      xx += (x0 * x0 + x0 * x1 + x1 * x1) * c / 12; yy += (y0 * y0 + y0 * y1 + y1 * y1) * c / 12;
      xy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c / 24;
    }
    cx /= A; cy /= A;
    return .5 * Math.atan2(2 * (xy / A - cx * cy), xx / A - cx * cx - (yy / A - cy * cy));
  }

  function label(m, w, h, min, border = 3) {
    const lab = new Int32Array(w * h), st = new Int32Array(w * h), out = []; let id = 0;
    for (let s = 0; s < w * h; s++) {
      if (!m[s] || lab[s]) continue;
      id++; let sp = 0, cnt = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; st[sp++] = s; lab[s] = id;
      while (sp) {
        const i = st[--sp], x = i % w, y = (i / w) | 0; cnt++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && m[i - 1] && !lab[i - 1]) { lab[i - 1] = id; st[sp++] = i - 1; }
        if (x < w - 1 && m[i + 1] && !lab[i + 1]) { lab[i + 1] = id; st[sp++] = i + 1; }
        if (y > 0 && m[i - w] && !lab[i - w]) { lab[i - w] = id; st[sp++] = i - w; }
        if (y < h - 1 && m[i + w] && !lab[i + w]) { lab[i + w] = id; st[sp++] = i + w; }
      }
      if (cnt < min) continue;
      const edge = x0 < border || y0 < border || x1 >= w - border || y1 >= h - border;
      const line = trace(lab, id, w, h, s % w, (s / w) | 0), pts = [];
      for (const [x, y] of line) pts.push([x - .5, y - .5], [x + .5, y - .5], [x - .5, y + .5], [x + .5, y + .5]);
      // Count the inside of the outline, so holes in the print don't matter.
      out.push({ x0, x1, y0, y1, n: edge ? cnt : Math.max(cnt, polyArea(line)), edge, pts, line, lab, id });
    }
    return out;
  }

  // Distance (squared) from every pixel to the nearest marked one.
  function edt(on, w, h) {
    const INF = 1e9, d = new Float64Array(w * h), N = Math.max(w, h), fv = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
    for (let i = 0; i < w * h; i++) d[i] = on[i] ? 0 : INF;
    const line = (o, st, n) => {
      for (let i = 0; i < n; i++) fv[i] = d[o + i * st];
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) {
        let s;
        do { const p = v[k]; s = (fv[q] + q * q - fv[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k > -1);
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[o + q * st] = (q - v[k]) ** 2 + fv[v[k]]; }
    };
    for (let x = 0; x < w; x++) line(x, w, h);
    for (let y = 0; y < h; y++) line(y * w, 1, w);
    return d;
  }

  // Shaves off thin whiskers, such as creases in foil that touch a sticker.
  function trim(b) {
    const w = b.x1 - b.x0 + 5, h = b.y1 - b.y0 + 5, r = Math.min(w, h) * .13;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.translate(2 - b.x0, 2 - b.y0); g.beginPath(); b.line.forEach(p => g.lineTo(p[0], p[1])); g.closePath(); g.fill(); g.lineWidth = 1; g.stroke();
    const px = g.getImageData(0, 0, w, h).data, off = new Uint8Array(w * h);
    for (let i = 0; i < off.length; i++) off[i] = px[i * 4 + 3] < 128 ? 1 : 0;
    const core = Uint8Array.from(edt(off, w, h), v => (v > r * r ? 1 : 0));
    const kept = Uint8Array.from(edt(core, w, h), v => (v <= r * r ? 1 : 0));
    const best = label(kept, w, h, 60).sort((p, q) => q.n - p.n)[0];
    if (!best) return b;
    const mv = p => [p[0] + b.x0 - 2, p[1] + b.y0 - 2];
    return { ...best, x0: best.x0 + b.x0 - 2, x1: best.x1 + b.x0 - 2, y0: best.y0 + b.y0 - 2, y1: best.y1 + b.y0 - 2, edge: false, line: best.line.map(mv), pts: best.pts.map(mv) };
  }

  // Measures a coin precisely: looks for its rim along many spokes and takes the middle answer.
  function measureCoin(canvas, cx, cy, d) {
    const S = 360, k = S / (d * 1.5), c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.translate(S / 2, S / 2); g.scale(k, k); g.translate(-cx, -cy); g.drawImage(canvas, 0, 0);
    const px = g.getImageData(0, 0, S, S).data, R0 = d / 2 * k, N = 96;
    const rays = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * 2 * Math.PI, at = r => { const p = 4 * (Math.round(S / 2 + Math.sin(a) * r) * S + Math.round(S / 2 + Math.cos(a) * r)); return [px[p], px[p + 1], px[p + 2]]; };
      let best = 0, top = 0;
      for (let r = R0 * .88; r <= R0 * 1.14; r += .5) {
        const i0 = at(r - 3), i1 = at(r - 1.5), o0 = at(r + 1.5), o1 = at(r + 3);
        const s = [0, 1, 2].reduce((t, j) => t + Math.abs(i0[j] + i1[j] - o0[j] - o1[j]), 0);
        if (s > top) { top = s; best = r; }
      }
      rays.push(best || R0);
    }
    // Opposite spokes added together cancel out a slightly wrong centre.
    const dia = []; for (let i = 0; i < N / 2; i++) dia.push(rays[i] + rays[i + N / 2]);
    return median(dia) / k;
  }

  // The likeliest coin: very round, and silver or copper coloured.
  function findCoin(items, kind) {
    let best = -1, top = 0;
    items.forEach((o, i) => {
      if (o.cut || !(o.round || o.roundness < 1.2 && o.oval)) return;
      const [L, a, b] = o.lab, C = Math.hypot(a, b), hue = Math.atan2(b, a) * 180 / Math.PI;
      const tone = kind === 'quarter' ? Math.max(0, 1 - C / 20) * (L < 88 ? 1 : .3)
        : (hue > 15 && hue < 75 && C > 8 && C < 48 && L < 72 ? 1 - Math.abs(C - 26) / 40 : 0);
      const s = tone * (1 - (o.roundness - 1) * 2.5) * (o.q ? 1 - o.q.print : 1);
      if (s > top) { top = s; best = i; }
    });
    return top > .25 ? { at: best, score: top } : null;
  }

  function meanLab(d) { const [L, A, B] = toLab(d, d.length / 4), m = a => a.reduce((p, q) => p + q, 0) / a.length; return [m(L), m(A), m(B)]; }

  return { run, box, grow, shrink, meanLab, findCoin, measureCoin, rectAt, label, hull, polyArea, minRect, smooth, quarter, pca };
})();
if (typeof window !== 'undefined') window.Detect = Detect;
