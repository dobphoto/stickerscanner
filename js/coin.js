// Finds a penny or quarter and measures its edge. Looks for complete rings first, then asks whether what's inside looks like metal.
// An edge is kept as an ellipse, because a coin seen slightly from the side isn't quite a circle.
const Coin = (() => {
  const TAU = Math.PI * 2, SMALL = 720;
  const mean = e => 2 * Math.sqrt(e.a * e.b), tilt = e => e.a / e.b; // diameter that gives the sheet's average scale; how oval it looks

  function shrink(src, x, y, w, h, k) {
    const c = document.createElement('canvas'); c.width = Math.max(8, Math.round(w * k)); c.height = Math.max(8, Math.round(h * k));
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    return { w: c.width, h: c.height, px: g.getImageData(0, 0, c.width, c.height).data };
  }
  // Three views of the picture in which edges are looked for: brightness (as a ratio, so shadows matter less) and two of tint.
  function layers({ w, h, px }, soft) {
    const out = [0, 1, 2].map(() => new Float32Array(w * h));
    for (let i = 0, p = 0; i < w * h; i++, p += 4) { const r = px[p], g = px[p + 1], b = px[p + 2], s = r + g + b + 40; out[0][i] = Math.log(.3 * r + .59 * g + .11 * b + 14); out[1][i] = 2.2 * (r - g) / s; out[2][i] = 1.6 * (g / 2 + r / 2 - b) / s; }
    return soft ? out.map(l => Detect.box(Detect.box(l, w, h, soft), w, h, soft)) : out;
  }

  // ---------- Rings anywhere in the photo ----------
  function rings(im) {
    const { w, h } = im, L = layers(im, 1), n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), m = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; for (const l of L) { const a = l[i + 1] - l[i - 1], b = l[i + w] - l[i - w], q = a * a + b * b; if (q > m[i]) { m[i] = q; gx[i] = a; gy[i] = b; } } }
    for (let i = 0; i < n; i++) m[i] = Math.sqrt(m[i]);
    const around = Detect.box(m, w, h, 12), edge = []; // an edge counts by how much it stands out from its surroundings
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, v = m[i]; if (v < .035) continue; const ux = gx[i] / v, uy = gy[i] / v, j = Math.round(uy) * w + Math.round(ux);
      if (v < m[i + j] || v < m[i - j]) continue; edge.push([x, y, ux, uy, Math.min(1, v / (around[i] * 1.6 + .03))]);
    }
    const found = [], votes = new Float32Array(n), short = Math.min(w, h);
    for (let r = short * .022; r < short * .34; r *= 1.11) {
      votes.fill(0); const radii = [r * .965, r, r * 1.035];
      for (const [x, y, ux, uy, v] of edge) for (const s of radii) for (const d of [s, -s]) { const X = Math.round(x + ux * d), Y = Math.round(y + uy * d); if (X >= 0 && Y >= 0 && X < w && Y < h) votes[Y * w + X] += v; }
      const b = Math.max(1, Math.round(r * .055)), sum = Detect.box(Detect.box(votes, w, h, b), w, h, b), step = Math.max(2, b), peaks = [];
      const per = (2 * b + 1) ** 2 / (TAU * r);
      for (let y = step; y < h - step; y += step) for (let x = step; x < w - step; x += step) {
        let v = 0, X = x, Y = y; for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) { const q = sum[(y + j) * w + x + i]; if (q > v) { v = q; X = x + i; Y = y + j; } }
        peaks.push([v * per, X, Y]);
      }
      peaks.sort((p, q) => q[0] - p[0]); const kept = [];
      for (const p of peaks) { if (kept.length >= 7 || p[0] < .12) break; if (kept.some(k => Math.hypot(k[1] - p[1], k[2] - p[2]) < r * .4)) continue; kept.push(p); found.push({ x: p[1], y: p[2], r, votes: p[0] }); }
    }
    return found.sort((a, b) => b.votes - a.votes);
  }

  // ---------- One ring, measured ----------
  // The ellipse is held as a matrix that turns the unit circle into it, which makes small corrections exact.
  const start = (cx, cy, r) => ({ cx, cy, m: [r, 0, 0, r] });
  function shapeOf({ cx, cy, m: [p, q, r, s] }) {
    const e = (p + s) / 2, f = (p - s) / 2, g = (r + q) / 2, h = (r - q) / 2, Q = Math.hypot(e, h), R = Math.hypot(f, g), a = Q + R, b = Math.abs(Q - R);
    return { cx, cy, a, b, angle: (Math.atan2(h, e) + Math.atan2(g, f)) / 2 };
  }
  function read(l, w, h, x, y) { if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return NaN; const i = x | 0, j = y | 0, a = x - i, b = y - j, o = j * w + i; return (l[o] * (1 - a) + l[o + 1] * a) * (1 - b) + (l[o + w] * (1 - a) + l[o + w + 1] * a) * b; }
  // How strong the edge is at each angle and distance, from the middle out.
  function polar(L, w, h, e, lo, hi, step, N) {
    const K = Math.round((hi - lo) / step) + 1, out = new Float32Array(N * K), d = step;
    for (let i = 0; i < N; i++) {
      const c = Math.cos(i / N * TAU), s = Math.sin(i / N * TAU), dx = e.m[0] * c + e.m[1] * s, dy = e.m[2] * c + e.m[3] * s;
      const v = L.map(l => { const t = new Float32Array(K + 2); for (let k = -1; k <= K; k++) { const q = lo + k * d; t[k + 1] = read(l, w, h, e.cx + dx * q, e.cy + dy * q); } return t; });
      for (let k = 0; k < K; k++) { let t = 0; for (const l of v) { const g = Math.abs(l[k + 2] - l[k]); if (g > t) t = g; } out[i * K + k] = t; }
    }
    return { out, K };
  }
  function solve(A, n) { for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-9) return null; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; } } return A.map((r, i) => r[n] / r[i]); }
  // Moves the ring onto the nearest strong edges. `reach` is how far it may look, as a share of the radius.
  function settle(L, w, h, e, reach, step, N, outer, last) {
    const { out, K } = polar(L, w, h, e, 1 - reach, 1 + reach, step, N), pts = []; let ring = 0;
    if (outer) { // a coin has a raised rim, so there are two or three rings close together: take the outermost good one
      const E = new Float32Array(K); for (let k = 0; k < K; k++) { let s = 0; for (let i = 0; i < N; i++) { const v = Math.max(out[i * K + k], k ? out[i * K + k - 1] : 0, k < K - 1 ? out[i * K + k + 1] : 0); s += Math.min(1, v / outer) || 0; } E[k] = s / N; }
      const most = Math.max(...E); ring = E.indexOf(most); for (let k = K - 2; k > ring; k--) if (E[k] >= E[k - 1] && E[k] >= E[k + 1] && E[k] > .72 * most) { ring = k; break; } ring = ring * step - reach;
    }
    for (let i = 0; i < N; i++) {
      let b = 0, at = -1;
      if (last) { // the furthest-out edge that isn't faint
        let top = 0; for (let k = 1; k < K - 1; k++) top = Math.max(top, out[i * K + k] || 0);
        for (let k = K - 2; k > 0; k--) { const v = out[i * K + k]; if (v > Math.max(.02, top * last) && v >= out[i * K + k - 1] && v >= out[i * K + k + 1]) { b = v; at = k; break; } }
      } else for (let k = 1; k < K - 1; k++) { const off = (k * step - reach - ring) / (outer ? .03 : reach * .7), v = out[i * K + k] * Math.exp(-off * off); if (v > b) { b = v; at = k; } } if (at < 0 || !(b > .012)) continue;
      const [p, q, r] = [out[i * K + at - 1], out[i * K + at], out[i * K + at + 1]], den = p - 2 * q + r; pts.push([i / N * TAU, (at + (den < 0 ? Math.max(-.5, Math.min(.5, (p - r) / 2 / den)) : 0)) * step - reach, Math.min(b, .3)]);
    }
    if (pts.length < N * .4) return null;
    let c = [ring, 0, 0, 0, 0]; const f = t => [1, Math.cos(t), Math.sin(t), Math.cos(2 * t), Math.sin(2 * t)];
    for (let pass = 0, tol = reach * .6; pass < 6; pass++, tol = Math.max(.012, tol * .6)) {
      const A = Array.from({ length: 5 }, () => new Float64Array(6));
      for (const [t, d, v] of pts) { const b = f(t); let z = -d; for (let i = 0; i < 5; i++) z += c[i] * b[i]; const u = v / (1 + (z / tol) ** 2) ** 2; for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) A[i][j] += u * b[i] * b[j]; A[i][5] += u * d * b[i]; } }
      for (let i = 3; i < 5; i++) A[i][i] += .02 * A[0][0]; const s = solve(A, 5); if (!s) return null; c = s;
    }
    const [p, q, r, s] = e.m, [a, b, g, k] = [1 + c[0] + c[3], c[4], c[4], 1 + c[0] - c[3]];
    return { cx: e.cx + p * c[1] + q * c[2], cy: e.cy + r * c[1] + s * c[2], m: [p * a + q * g, p * b + q * k, r * a + s * g, r * b + s * k], moved: Math.abs(c[0]) + Math.hypot(c[1], c[2]) + Math.hypot(c[3], c[4]) };
  }
  // How complete and clean the ring is, 0 to 1: at each angle the line should be the strongest edge around, clearly stronger
  // than anything just inside it, and going from dark to light the same way all round.
  function coverage(L, w, h, e, N = 120) {
    const { out, K } = polar(L, w, h, e, .7, 1.16, .02, N), at = 15; let hit = 0, sum = 0, way = 0;
    for (let i = 0; i < N; i++) {
      let on = 0, inside = 0, most = 0; for (let k = 0; k < K; k++) { const v = out[i * K + k] || 0; if (Math.abs(k - at) < 2) on = Math.max(on, v); else { if (k < at - 2) inside += v / (at - 2); most = Math.max(most, v); } }
      hit += Math.min(1, on / (inside * 2.6 + .035)) * (on >= most ? 1 : .55 * Math.min(1, on / most + .2));
      const c = Math.cos(i / N * TAU), s = Math.sin(i / N * TAU), p = q => read(L[0], w, h, e.cx + (e.m[0] * c + e.m[1] * s) * q, e.cy + (e.m[2] * c + e.m[3] * s) * q), d = (p(1.07) + p(1.12)) - (p(.93) + p(.87)); if (d === d) { sum += Math.abs(d); way += d; }
    }
    return hit / N * (.7 + .3 * Math.min(1, Math.abs(way) / (sum || 1) * 1.3));
  }

  // ---------- Metal or sticker? ----------
  // Metal is one plain colour all over, however shiny; stickers mix colours or carry crisp dark print on white.
  function metal(im, white, e, kind) {
    const lab = [], { w, h, px } = im, s = shapeOf(e), R = Math.ceil(s.a), M = e.m, det = M[0] * M[3] - M[1] * M[2], step = Math.max(1, Math.round(R / 26));
    for (let y = -R; y <= R; y += step) for (let x = -R; x <= R; x += step) {
      const u = (M[3] * x - M[1] * y) / det, v = (-M[2] * x + M[0] * y) / det; if (u * u + v * v > .8) continue; const X = Math.round(e.cx + x), Y = Math.round(e.cy + y); if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const p = (Y * w + X) * 4, r = Math.min(1.2, px[p] / white[0]), g = Math.min(1.2, px[p + 1] / white[1]), b = Math.min(1.2, px[p + 2] / white[2]), sum = r + g + b + .12; lab.push([(r + g + b) / 3, (r - g) / sum, ((r + g) / 2 - b) / sum]);
    }
    if (lab.length < 20) return null; const mid = k => lab.map(q => q[k]).sort((a, b) => a - b)[lab.length >> 1], l = mid(0), a = mid(1), b = mid(2);
    const far = lab.map(q => Math.hypot(q[1] - a, q[2] - b)).sort((p, q) => p - q), spread = far[far.length * .85 | 0], pale = lab.filter(q => q[0] > .82).length / lab.length, dark = lab.filter(q => q[0] < l * .45).length / lab.length;
    const plain = 1 / (1 + (spread / .055) ** 3), printed = pale > .45 ? 1 - .8 * Math.min(1, dark * 5 + (pale - .45)) : 1, tone = { quarter: 1 / (1 + (Math.hypot(a, b) / .1) ** 4), penny: a > .012 && b > .03 ? Math.min(1, a / .04) * Math.min(1, b / .08) / (1 + (Math.max(0, a - .24) / .1) ** 2) : 0 };
    const best = tone.penny > tone.quarter ? 'penny' : 'quarter'; return { kind: kind || best, score: plain * printed * (kind ? Math.max(.25, tone[kind]) : tone[best]), plain, printed, tone, spread, l };
  }
  function whiteOf({ px }) { const hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0; for (let i = 0; i < px.length; i += 16) { n++; for (let k = 0; k < 3; k++) hist[k][px[i + k]]++; } return hist.map(H => { let s = 0; for (let v = 255; v > 0; v--) if ((s += H[v]) > n * .12) return Math.max(40, v); return 255; }); }

  // ---------- Used by the app ----------
  // Every likely coin in the photo, best first. `more` can add rough circles found some other way.
  // `judge` lets the app mark down rings it knows are part of a sticker.
  function find(src, { kind = '', more = [], judge = () => 1 } = {}) {
    const k = Math.min(1, SMALL / Math.max(src.width, src.height)), im = shrink(src, 0, 0, src.width, src.height, k), L = layers(im, 1), white = whiteOf(im), out = [];
    for (const c of [...more.map(m => ({ x: m.x * k, y: m.y * k, r: m.r * k, seen: true })), ...rings(im).slice(0, 70)]) {
      let e = start(c.x, c.y, c.r); for (const [reach, st] of [[.16, .02], [.1, .015], [.06, .01]]) e = e && settle(L, im.w, im.h, e, reach, st, 72);
      if (!e) continue; const s = shapeOf(e); if (tilt(s) > 1.3 || s.b < 7 || s.cx - s.a < -2 || s.cy - s.a < -2 || s.cx + s.a > im.w + 2 || s.cy + s.a > im.h + 2) continue;
      if (out.some(o => Math.hypot(o.s.cx - s.cx, o.s.cy - s.cy) < .06 * s.a && Math.abs(o.s.a / s.a - 1) < .05)) continue;
      // A faint edge still counts if the outline finder saw the same circle.
      const ring = Math.max(coverage(L, im.w, im.h, e), c.seen && Math.abs(Math.sqrt(s.a * s.b) / c.r - 1) < .07 ? .65 : 0), m = metal(im, white, e, kind); if (!m) continue;
      out.push({ e, s, ring, m, score: Math.max(0, ring - .35) / .65 * m.score * (1 - Math.min(.6, (tilt(s) - 1) * 1.5)) * judge({ cx: s.cx / k, cy: s.cy / k, a: s.a / k, b: s.b / k }) });
    }
    // Rings inside a bigger good ring are the coin's own rim or portrait.
    out.sort((a, b) => b.score - a.score); const keep = [];
    for (const o of out) { const near = keep.find(q => Math.hypot(q.s.cx - o.s.cx, q.s.cy - o.s.cy) < .6 * Math.max(q.s.a, o.s.a)); if (!near) keep.push(o); else if (o.s.a > near.s.a * 1.04 && o.s.a < near.s.a * 2.2 && o.score > near.score * .62) { keep[keep.indexOf(near)] = { ...o, score: Math.max(o.score, near.score) }; } }
    return keep.filter(o => o.score > .05).slice(0, 4).map(o => ({ ...measure(src, { cx: o.s.cx / k, cy: o.s.cy / k, a: o.s.a / k, b: o.s.b / k, angle: o.s.angle }), kind: o.m.kind, score: o.score, ring: o.ring, metal: o.m }));
  }
  // Fits the edge of one coin in the full-size photo, starting from a rough idea of it.
  function measure(src, c, reach = .09) {
    const R = Math.max(c.a, c.b), X = Math.max(0, Math.floor(c.cx - R * 1.35)), Y = Math.max(0, Math.floor(c.cy - R * 1.35)), w = Math.min(src.width, Math.ceil(c.cx + R * 1.35)) - X, h = Math.min(src.height, Math.ceil(c.cy + R * 1.35)) - Y; if (w < 12 || h < 12) return { ...c, sure: 0 };
    const k = Math.min(1.5, 300 / R), im = shrink(src, X, Y, w, h, k), L = layers(im, 1), co = Math.cos(c.angle || 0), si = Math.sin(c.angle || 0), a = c.a * k, b = c.b * k;
    let e = { cx: (c.cx - X) * k, cy: (c.cy - Y) * k, m: [a * co * co + b * si * si, (a - b) * co * si, (a - b) * co * si, a * si * si + b * co * co] }; const from = e;
    // Try a few ways of reading the edge and keep the cleanest ring. A coin's rim gives rings just inside the true edge, so a
    // slightly bigger ring wins if it is nearly as clean.
    const go = (e, steps) => { for (const [r, st, outer, last] of steps) { const n = settle(L, im.w, im.h, e, r, st, 180, outer, last); if (n) e = n; } return e; }, fine = [[.035, .004], [.02, .003]], size = e => Math.sqrt(Math.abs(e.m[0] * e.m[3] - e.m[1] * e.m[2]));
    const tries = [go(e, [[reach, .008, .12], [reach * .7, .006, .12], ...fine]), go(e, [[reach, .008], [reach * .6, .006], ...fine]), go(e, [[reach * .5, .006], ...fine])];
    for (const t of tries.slice()) for (const share of [.3, .5]) tries.push(go(t, [[.07, .005, 0, share], [.04, .004, 0, share], [.018, .003]]));
    const rated = tries.map(e => ({ e, q: coverage(L, im.w, im.h, e, 180), z: size(e) })).sort((p, q) => q.q - p.q), best = rated[0];
    e = rated.filter(t => t.q > best.q * .84 && t.z < best.z * 1.09).sort((p, q) => q.z - p.z)[0].e;
    const s = shapeOf(e); if (Math.abs(Math.sqrt(s.a * s.b) / Math.sqrt(a * b) - 1) > reach * 2.2 || tilt(s) > 1.35) return { ...c, sure: 0 };
    return { cx: s.cx / k + X, cy: s.cy / k + Y, a: s.a / k, b: s.b / k, angle: s.angle, sure: coverage(L, im.w, im.h, e, 180), from };
  }
  // The coin the person pointed at: a tapped spot, or the middle and rough radius of a circle they drew.
  function near(src, { x, y, r }, kind) {
    const short = Math.min(src.width, src.height), sizes = r ? [.72, .82, .92, 1.02] : [.03, .045, .065, .09, .13, .18, .24].map(q => q * short), k = Math.min(1, SMALL / 2 / (r ? r * 2 : short * .32)), S = r ? r * 1.7 : short * .32, X = Math.max(0, Math.floor(x - S)), Y = Math.max(0, Math.floor(y - S)), w = Math.min(src.width, Math.ceil(x + S)) - X, h = Math.min(src.height, Math.ceil(y + S)) - Y; if (w < 12 || h < 12) return null;
    const im = shrink(src, X, Y, w, h, k), L = layers(im, 1), white = whiteOf(im), all = [];
    const seeds = [...sizes.map(q => ({ x: (x - X) * k, y: (y - Y) * k, r: (r ? q * r : q) * k })), ...rings(im).filter(c => Math.hypot(c.x - (x - X) * k, c.y - (y - Y) * k) < c.r * (r ? .5 : .85)).slice(0, 40)];
    for (const c of seeds) {
      let e = start(c.x, c.y, c.r); for (const [reach, st] of [[.2, .02], [.1, .015], [.06, .01]]) e = e && settle(L, im.w, im.h, e, reach, st, 72); if (!e) continue;
      const s = shapeOf(e), size = Math.sqrt(s.a * s.b) / k; if (tilt(s) > 1.3 || Math.hypot(s.cx / k + X - x, s.cy / k + Y - y) > size * (r ? .5 : .95) || r && (size > r * 1.12 || size < r * .55)) continue;
      const m = metal(im, white, e, kind); if (m) all.push({ s, kind: m.kind, score: coverage(L, im.w, im.h, e) * (.5 + .5 * m.score) * (r ? .7 + .3 * Math.min(1, size / r) : 1) });
    }
    all.sort((a, b) => b.score - a.score); const o = all.find((o, i) => i && o.score > all[0].score * .8 && o.s.a > all[0].s.a * 1.03 && o.s.a < all[0].s.a * 1.2) || all[0]; if (!o || o.score < .3) return null;
    return { ...measure(src, { cx: o.s.cx / k + X, cy: o.s.cy / k + Y, a: o.s.a / k, b: o.s.b / k, angle: o.s.angle }), kind: o.kind, score: o.score };
  }
  return { find, near, measure, mean, tilt };
})();
