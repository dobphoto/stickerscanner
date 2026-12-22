// Finds sticker outlines with the on-phone model. Nothing leaves the phone.
const Outline = (() => {
  const G = 256, SIDE = 1024; // the model answers on a 256 grid for a 1024 picture
  let worker, loading, seq = 0; const wait = new Map();

  function call(msg, move = []) {
    return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no }); worker.postMessage({ ...msg, id }, move); });
  }
  async function grab(url, tick) {
    const r = await fetch(url); if (!r.ok) throw new Error(`Could not download ${url}`);
    if (!r.body) return r.arrayBuffer();
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tick(value.length); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out.buffer;
  }
  function load(onProgress = () => { }) {
    return loading ||= (async () => {
      const base = new URL('.', document.baseURI).href, total = 40e6; let got = 0;
      const tick = n => { got += n; onProgress(Math.min(1, got / total)); };
      const [wasm, encoder, decoder] = await Promise.all(['model/ort.wasm', 'model/encoder.onnx', 'model/decoder.onnx'].map(f => grab(base + f, tick)));
      try { worker = new Worker(base + 'js/worker.js', { type: 'module' }); }
      catch { worker = new Worker(URL.createObjectURL(new Blob([await (await fetch(base + 'js/worker.js')).text()], { type: 'text/javascript' })), { type: 'module' }); }
      worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); data.error ? w.no(new Error(data.error)) : w.ok(data); };
      worker.onerror = e => { for (const w of wait.values()) w.no(new Error(e.message || 'The sticker finder stopped.')); wait.clear(); loading = null; };
      await call({ do: 'load', wasm, encoder, decoder, ort: base + 'model/ort.mjs' }, [wasm, encoder, decoder]);
    })().catch(e => { loading = null; throw e; });
  }

  // Shows the model a picture. Returns a "view" that can then be asked about.
  async function look(source, key) {
    await load();
    const W = source.width, H = source.height, k = SIDE / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(source.pic || source, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const v = { key, k, w, h, gw: Math.round(w / 4), gh: Math.round(h / 4), ...study(px, w, h) };
    await call({ do: 'look', key, px, w, h }, [px.buffer]);
    return v;
  }
  const forget = key => worker && call({ do: 'forget', key }).catch(() => { });

  // How much crisp print (letters, barcodes) each grid square holds. Foil creases and bare paper have little.
  function study(px, w, h) {
    const gw = Math.round(w / 4), gh = Math.round(h / 4), out = new Float32Array(gw * gh), warm = new Float32Array(gw * gh), green = new Float32Array(gw * gh);
    const lum = i => .3 * px[i] + .59 * px[i + 1] + .11 * px[i + 2];
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let s = 0;
      for (let j = 1; j < 4; j += 2) for (let i = 1; i < 4; i += 2) {
        const X = Math.min(w - 3, Math.max(2, x * 4 + i)), Y = Math.min(h - 3, Math.max(2, y * 4 + j)), p = (Y * w + X) * 4, c = lum(p);
        const l = Math.max(Math.abs(2 * c - lum(p - 8) - lum(p + 8)), Math.abs(2 * c - lum(p - 8 * w) - lum(p + 8 * w)));
        s = Math.max(s, l / (30 + c));
      }
      const p = (Math.min(h - 1, y * 4 + 2) * w + Math.min(w - 1, x * 4 + 2)) * 4, sum = px[p] + px[p + 1] + px[p + 2] + 30, i = y * gw + x;
      out[i] = s; warm[i] = (px[p] - px[p + 2]) / sum; green[i] = (px[p + 1] - (px[p] + px[p + 2]) / 2) / sum; // tint, whatever the brightness
    }
    return { detail: out, warm, green };
  }

  // Reads one of the model's answers into a shape with the measurements we judge it by.
  function shape(v, logits, score) {
    const { gw, gh } = v, m = new Uint8Array(gw * gh); let hi = 0, lo = 0;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const l = logits[y * G + x]; if (l > 0) m[y * gw + x] = 1; if (l > 1) hi++; if (l > -1) lo++; }
    const bs = Detect.label(m, gw, gh, 20, 1); if (!bs.length) return null;
    const b = bs.sort((p, q) => q.n - p.n)[0], hull = Detect.hull(b.pts), ha = Detect.polyArea(hull);
    let cnt = 0, print = 0, edge = 0; const mask = new Uint8Array(gw * gh);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      const i = y * gw + x; if (b.lab[i] !== b.id) continue;
      mask[i] = 1; cnt++; if (v.detail[i] > .22) print++;
      if (x < 1 || y < 1 || x >= gw - 1 || y >= gh - 1) edge++;
    }
    return { mask, n: cnt, area: b.n, solid: b.n / ha, score, stable: hi / Math.max(1, lo), edge, print: print / cnt, box: [b.x0, b.y0, b.x1, b.y1], logits };
  }

  const overlap = (a, b) => {
    const x0 = Math.max(a.box[0], b.box[0]), y0 = Math.max(a.box[1], b.box[1]), x1 = Math.min(a.box[2], b.box[2]), y1 = Math.min(a.box[3], b.box[3]);
    if (x1 < x0 || y1 < y0) return 0;
    const w = a.w; let n = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) n += a.mask[y * w + x] & b.mask[y * w + x]; return n;
  };

  // How alike the two halves of a shape are, 0 to 1. Whole stickers nearly always mirror; two neighbours stuck together rarely do.
  function mirror(v, q) {
    const { mask } = q, w = v.gw, [x0, y0, x1, y1] = q.box, step = q.n > 3000 ? 2 : 1, P = []; let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, best = 0;
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) if (mask[y * w + x]) { P.push([x, y]); sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; }
    const n = P.length; if (!n) return 0; sx /= n; sy /= n;
    const lean = .5 * Math.atan2(2 * (xy / n - sx * sy), xx / n - sx * sx - yy / n + sy * sy);
    for (let d = -6; d <= 6; d++) for (const turn of [0, Math.PI / 2]) {
      const a = 2 * (lean + turn + d * .03), c = Math.cos(a), s = Math.sin(a); let hit = 0;
      for (const [x, y] of P) { const u = Math.round(sx + (x - sx) * c + (y - sy) * s), t = Math.round(sy + (x - sx) * s - (y - sy) * c); if (u >= 0 && t >= 0 && u < w && t < v.gh && mask[t * w + u]) hit++; }
      best = Math.max(best, hit / n);
    }
    return best;
  }

  async function ask(v, pts, labels) {
    const r = await call({ do: 'ask', key: v.key, points: pts.flatMap(p => [p[0] * v.k, p[1] * v.k]).concat(labels.length === pts.length ? [] : [0, 0]), labels });
    const out = []; for (let j = 0; j < r.scores.length; j++) { const s = shape(v, r.masks.subarray(j * G * G, (j + 1) * G * G), r.scores[j]); if (s) { s.w = v.gw; out.push(s); } }
    return out;
  }
  // Sorts real stickers from bare sheet, creases and parts of stickers.
  function sift(v, all) {
    const cells = v.gw * v.gh, sheet = [], pool = [];
    for (const q of all) {
      if (q.stable < .84 || q.score < .78 || q.area < 60) continue;
      const sides = (q.box[0] < 1) + (q.box[1] < 1) + (q.box[2] >= v.gw - 1) + (q.box[3] >= v.gh - 1);
      if (q.print < (q.solid > .935 ? .2 : .34) || q.area > cells * .8 || sides > 2 || (sides > 1 && q.area > cells * .4)) { if (q.print < .36) sheet.push(q); continue; }
      const [a, b] = [q.box[2] - q.box[0], q.box[3] - q.box[1]];
      if (q.solid < .84 || (q.solid < .9 && q.n < cells * .006 && !q.edge) || Math.max(a, b) > 7 * Math.min(a, b)) continue;
      pool.push(q);
    }
    const rank = q => q.area * q.solid * (q.score > .87 ? 1 : .75) * (q.stable > .9 ? 1 : .9);
    pool.sort((a, b) => rank(b) - rank(a));
    // Tint of the bare sheet: the middle value over plain squares that no candidate covers.
    let tinted; const tint = () => tinted ||= (() => {
      const a = [], b = []; for (let i = 0; i < cells; i += 5) if (v.detail[i] < .1 && !pool.some(q => !q.edge && q.mask[i])) { a.push(v.warm[i]); b.push(v.green[i]); }
      const mid = t => t.sort((p, q) => p - q)[t.length >> 1] || 0; return [mid(a), mid(b)];
    })();
    const keep = [];
    for (const q of pool) {
      if (keep.some(k => overlap(k, q) > .45 * Math.min(q.n, k.n))) continue;
      if (q.area > cells * .2) {
        // A whole page of stickers lying on a table looks like one big sticker with several tidy printed shapes on it.
        const kids = []; for (const c of pool) if (c.solid > .9 && c.n < q.n * .3 && overlap(q, c) > .9 * c.n && !kids.some(k => overlap(k, c))) kids.push(c);
        if (kids.length > 3 && kids.reduce((s, k) => s + k.n, 0) < .65 * q.n) { sheet.push(q); continue; }
      }
      if (q.edge) {
        // A patch of sheet with stickers lying on it can look like one big cut-off sticker.
        const kids = []; for (const c of pool) if (!c.edge && c.solid > .93 && c.n < q.n * .7 && overlap(q, c) > .9 * c.n && !kids.some(k => overlap(k, c))) kids.push(c);
        if (kids.length) {
          let n = 0, bare = 0; const [sw, sg] = tint();
          for (let i = 0; i < q.mask.length; i++) if (q.mask[i] && !kids.some(k => k.mask[i])) { n++; if (v.detail[i] < .3 && Math.hypot(v.warm[i] - sw, v.green[i] - sg) < .06) bare++; }
          if (n > .25 * q.n && bare / n > .5) { sheet.push(q); continue; }
        }
      }
      keep.push(q);
    }
    return { keep, sheet };
  }

  // Smooth outline in source-picture pixels, read between the grid lines.
  function trace(v, q, tidy = 0, up = 4) {
    const x0 = Math.max(0, q.box[0] - 3), y0 = Math.max(0, q.box[1] - 3), x1 = Math.min(v.gw - 1, q.box[2] + 3), y1 = Math.min(v.gh - 1, q.box[3] + 3);
    const w = (x1 - x0 + 1) * up, h = (y1 - y0 + 1) * up, m = new Uint8Array(w * h), L = q.logits;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = Math.min(v.gw - 1, Math.max(0, x0 + (x + .5) / up - .5)), fy = Math.min(v.gh - 1, Math.max(0, y0 + (y + .5) / up - .5));
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, i1 = Math.min(v.gw - 1, i + 1), j1 = Math.min(v.gh - 1, j + 1);
      if ((L[j * G + i] * (1 - a) + L[j * G + i1] * a) * (1 - b) + (L[j1 * G + i] * (1 - a) + L[j1 * G + i1] * a) * b > 0) m[y * w + x] = 1;
    }
    // Tidying shaves off whiskers and fills nicks narrower than about twice `tidy`.
    const T = tidy, clean = T ? Detect.grow(Detect.shrink(Detect.shrink(Detect.grow(m, w, h, T), w, h, T), w, h, T), w, h, T) : m;
    const b = Detect.label(clean, w, h, 20).sort((p, r) => r.n - p.n)[0]; if (!b) return null;
    const z = SIDE / G / up / v.k, line = Detect.smooth(b.line, tidy ? 8 : 4), solid = Detect.polyArea(line) / Detect.polyArea(Detect.hull(line));
    return (solid > (tidy ? .975 : .985) ? Detect.hull(line) : line).map(p => [(p[0] + x0 * up) * z, (p[1] + y0 * up) * z]);
  }

  // The same kind of record that the coin finder and the review screen use.
  function item(v, q, tidy) {
    const poly = trace(v, q, tidy); if (!poly || poly.length < 3) return null;
    const H = Detect.hull(poly), r = Detect.minRect(H), lo = Math.min(r.w, r.h), hi = Math.max(r.w, r.h), area = Detect.polyArea(poly);
    const fill = area / (r.w * r.h), oval = fill > .74 && fill < .83 && q.solid > .95;
    const angle = oval ? (hi / lo < 1.08 ? 0 : Detect.quarter(Detect.pca(H))) : Detect.quarter(r.angle);
    return { poly, rect: Detect.rectAt(poly, angle), cut: q.edge > 0, oval, round: oval && hi / lo < 1.12, roundness: hi / lo, diameter: Math.sqrt(4 * area / Math.PI), q };
  }

  // Some stickers are printed in blocks of colour that look like separate stickers. Where two shapes touch, ask the model about
  // both together, and join them only if it is very sure and the result is as tidy and symmetrical as a real sticker.
  async function join(v, all, keep, stop) {
    const asked = new Set(), z = SIDE / G / v.k, w = v.gw, found = [];
    const touching = (a, b) => {
      const x0 = Math.max(2, a.box[0], b.box[0] - 2), y0 = Math.max(2, a.box[1], b.box[1] - 2), x1 = Math.min(w - 3, a.box[2], b.box[2] + 2), y1 = Math.min(v.gh - 3, a.box[3], b.box[3] + 2); let n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (a.mask[i] && !b.mask[i] && (b.mask[i + 2] || b.mask[i - 2] || b.mask[i + 2 * w] || b.mask[i - 2 * w])) n++; }
      return n;
    };
    const middle = q => { let n = 0, x = 0, y = 0; for (let j = q.box[1]; j <= q.box[3]; j++) for (let i = q.box[0]; i <= q.box[2]; i++) if (q.mask[j * w + i]) { n++; x += i; y += j; } return [x / n * z, y / n * z]; };
    const parts = []; // every distinct piece seen so far, not only the ones kept
    for (const q of all.filter(q => q.stable > .8 && q.score > .8 && q.solid > .84 && q.print > .3 && q.area > 100 && q.area < v.gw * v.gh * .3).sort((a, b) => b.score * b.stable - a.score * a.stable)) if (!parts.some(p => overlap(p, q) > .8 * Math.max(p.n, q.n))) parts.push(q);
    let budget = 16;
    for (let seeds = keep.slice(); seeds.length && budget > 0;) {
      const a = seeds.shift(); if (found.some(f => f !== a && overlap(f, a) > .9 * a.n)) continue;
      const near = parts.filter(b => b !== a && overlap(a, b) < .1 * Math.min(a.n, b.n)).map(b => [touching(a, b), b]).filter(([t, b]) => t > .5 * Math.sqrt(Math.min(a.n, b.n))).sort((p, q) => q[0] - p[0]).slice(0, 4);
      for (const [, b] of near) {
        if (stop()) return found; if (budget <= 0) break;
        const id = [all.indexOf(a), all.indexOf(b)].sort().join(); if (asked.has(id)) continue; asked.add(id); budget--;
        const A = a.box, B = b.box, got = await ask(v, [[Math.min(A[0], B[0]) * z, Math.min(A[1], B[1]) * z], [(Math.max(A[2], B[2]) + 1) * z, (Math.max(A[3], B[3]) + 1) * z], middle(a), middle(b)], [2, 3, 1, 1]);
        const pick = (l, share) => l.filter(q => overlap(q, a) > .95 * a.n && overlap(q, b) > share * b.n && q.n < 1.07 * (a.n + b.n) && q.score > .975 && q.stable > .96 && q.solid > .91 && mirror(v, q) > (q.solid > .935 ? .925 : .945)).sort((p, q) => q.score * q.stable - p.score * p.stable)[0];
        let both = pick(got, .9);
        if (!both && found.includes(a) && touching(a, b) > .8 * Math.sqrt(Math.min(a.n, b.n))) { // b may itself run on into another sticker, so point only at the end nearest to a
          const [mx, my] = middle(a), end = spread(v, b.mask, 9).sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my)), more = [];
          for (const pts of [end.slice(0, 1), end.slice(0, 3)]) if (pts.length) more.push(...await ask(v, [[mx, my], ...pts, end[end.length - 1]], [1, ...pts.map(() => 1), 0]), ...await ask(v, [[mx, my], ...pts], [1, ...pts.map(() => 1)]));
          both = pick(more, .4);
        }
        if (both) { all.push(both); found.push(both); seeds.unshift(both); break; }
      }
    }
    return found;
  }

  // Looks over the whole picture. `dense` 0..2 looks harder for small ones. Stops early if stop() says so.
  async function find(v, { dense = 0, known = [], onStep = () => { }, stop = () => false } = {}) {
    const all = known.slice(), long = Math.max(v.gw, v.gh); let res = sift(v, all), asked = 0;
    const passes = [[7, 0], [11, .25], ...(dense > 0 ? [[17, 0]] : []), ...(dense > 1 ? [[26, .25]] : [])];
    for (const [pn, [n, shift]] of passes.entries()) {
      const step = long / n, nx = Math.max(1, Math.round(v.gw / step)), ny = Math.max(1, Math.round(v.gh / step));
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (stop()) return null;
        const x = Math.min(v.gw - 1, (i + .5 + (j % 2 ? shift : -shift)) / nx * v.gw | 0), y = Math.min(v.gh - 1, (j + .5) / ny * v.gh | 0), at = y * v.gw + x;
        onStep((pn + (j * nx + i) / (nx * ny)) / passes.length, res.keep);
        if (res.keep.some(k => k.mask[at] && !(k.area > v.gw * v.gh * .2) && !(pn && k.edge && k.area > v.gw * v.gh * .03))) continue;
        if (res.sheet.some(k => k.mask[at]) && !busy(v, x, y)) continue;
        asked++; all.push(...await ask(v, [[x * SIDE / G / v.k, y * SIDE / G / v.k]], [1, -1]));
        res = sift(v, all);
      }
    }
    // Printed areas nobody has claimed yet: usually the rest of a sticker printed in sections, or one the grid skipped over.
    const cell = 6, spots = [];
    for (let y = 0; y + cell <= v.gh; y += cell) for (let x = 0; x + cell <= v.gw; x += cell) {
      let n = 0, sx = 0, sy = 0; for (let b = y; b < y + cell; b++) for (let a = x; a < x + cell; a++) if (v.detail[b * v.gw + a] > .3) { n++; sx += a; sy += b; }
      if (n > cell * cell * .3) spots.push([n, Math.round(sx / n), Math.round(sy / n)]);
    }
    spots.sort((p, q) => q[0] - p[0]); let extra = 0;
    for (const [, x, y] of spots) {
      const at = y * v.gw + x; if (extra >= 24) break; if (stop()) return null;
      if (res.keep.some(k => k.mask[at])) continue;
      extra++; asked++; const got = await ask(v, [[x * SIDE / G / v.k, y * SIDE / G / v.k]], [1, -1]); all.push(...got); res = sift(v, all); onStep(.99, res.keep);
    }
    if ((await join(v, all, res.keep, stop)).length) res = sift(v, all);
    if (stop()) return null;
    return { ...res, all, asked };
  }
  function busy(v, x, y) { for (let b = Math.max(0, y - 3); b <= Math.min(v.gh - 1, y + 3); b++) for (let a = Math.max(0, x - 3); a <= Math.min(v.gw - 1, x + 3); a++) if (v.detail[b * v.gw + a] > .3) return true; return false; }

  // One tap: the biggest believable shape under the finger.
  async function atPoint(v, x, y) {
    const c = (await ask(v, [[x, y]], [1, -1])).filter(q => q.area < v.gw * v.gh * .6 && q.stable > .7), good = c.filter(q => q.score > .8 && q.solid > .84);
    return (good.length ? good.sort((a, b) => b.area - a.area) : c.sort((a, b) => b.score - a.score))[0] || null;
  }
  // A drawn box: the shape that fills it best.
  async function inBox(v, x0, y0, x1, y1, inside = [], outside = []) {
    const c = await ask(v, [[x0, y0], [x1, y1], ...inside, ...outside], [2, 3, ...inside.map(() => 1), ...outside.map(() => 0)]);
    const z = v.k * G / SIDE, B = [x0 * z, y0 * z, x1 * z, y1 * z];
    const fit = q => { const w = Math.min(q.box[2] + 1, B[2]) - Math.max(q.box[0], B[0]), h = Math.min(q.box[3] + 1, B[3]) - Math.max(q.box[1], B[1]), a = Math.max(0, w) * Math.max(0, h); return a / ((q.box[2] - q.box[0] + 1) * (q.box[3] - q.box[1] + 1) + (B[2] - B[0]) * (B[3] - B[1]) - a); };
    return c.map(q => [q, fit(q) + .3 * q.score + .2 * q.stable]).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  // Looks again, close up, for the sticker that best matches a rough outline: an earlier guess, or a line drawn by finger.
  // Asks in several ways and blends the answers that agree, which evens out wobbles. Returns null if nothing matches.
  // `loose` is for finger-drawn lines, which can be well outside the sticker: the answer must lie inside and be a tidy shape.
  async function fit(pic, guess, key, { least = .8, loose = false } = {}) {
    const W = pic.naturalWidth || pic.width, H = pic.naturalHeight || pic.height, xs = guess.map(p => p[0]), ys = guess.map(p => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys), pad = Math.max(x1 - x0, y1 - y0) * .22;
    const X = Math.max(0, Math.floor(x0 - pad)), Y = Math.max(0, Math.floor(y0 - pad)), w = Math.min(W, Math.ceil(x1 + pad)) - X, h = Math.min(H, Math.ceil(y1 + pad)) - Y; if (w < 12 || h < 12) return null;
    const k = Math.min(1, SIDE / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(pic, X, Y, w, h, 0, 0, c.width, c.height);
    const v = await look(c, key), to = p => [(p[0] - X) * k, (p[1] - Y) * k], P = guess.map(to), want = cover(v, P);
    try {
      let n = 0; for (const b of want) n += b;
      const like = q => { let both = 0; for (let i = 0; i < want.length; i++) both += want[i] & q.mask[i]; return both / (n + q.n - both || 1); };
      const box = B => [[B[0], B[1]], [B[2], B[3]]], B = [...to([x0, y0]), ...to([x1, y1])], inside = spread(v, want, 5), got = [];
      got.push(...await ask(v, box(B), [2, 3]));
      if (inside.length) {
        got.push(...await ask(v, [...box(B), ...inside], [2, 3, ...inside.map(() => 1)]));
        got.push(...await ask(v, inside, inside.map(() => 1)));
      }
      if (loose && inside.length) {
        const mid = [(B[0] + B[2]) / 2, (B[1] + B[3]) / 2], part = f => box([0, 1, 2, 3].map(i => mid[i % 2] + (B[i] - mid[i % 2]) * f));
        got.push(...await ask(v, [inside[0]], [1, -1]), ...await ask(v, [...part(.8), inside[0]], [2, 3, 1]), ...await ask(v, [...part(.6), inside[0]], [2, 3, 1]));
      }
      const within = q => { let i = 0, m = 0; for (; i < want.length; i++) m += want[i] & q.mask[i]; return m / q.n; };
      const fair = q => (loose ? like(q) >= .2 && within(q) > .88 && q.solid > .84 && q.stable > .75 : like(q) >= least);
      const mark = q => (loose ? .8 * Math.min(.8, like(q)) + .3 * mirror(v, q) : .6 * like(q)) + .4 * (q.score + q.stable + q.solid), top = l => l.filter(fair).sort((a, b) => mark(b) - mark(a))[0];
      let best = top(got); if (!best) return null;
      // A finger is only roughly right, so ask once more with the box of what was found.
      const z = SIDE / G / v.k; got.push(...await ask(v, [...box([best.box[0] * z, best.box[1] * z, (best.box[2] + 1) * z, (best.box[3] + 1) * z]), ...inside.slice(0, 2)], [2, 3, ...inside.slice(0, 2).map(() => 1)])); best = top(got);
      const same = got.filter(q => q.stable > .8 && overlap(q, best) > .93 * Math.max(q.n, best.n)); if (!same.includes(best)) same.push(best);
      const mix = new Float32Array(G * G); let sum = 0;
      for (const q of same) { const wt = q.score * q.stable; sum += wt; for (let i = 0; i < mix.length; i++) mix[i] += wt * Math.max(-8, Math.min(8, q.logits[i])); }
      for (let i = 0; i < mix.length; i++) mix[i] /= sum;
      const q = shape(v, Detect.box(mix, G, G, 1), best.score); if (!q) return null; q.w = v.gw;
      const o = item(v, q, 7); if (!o) return null;
      const back = p => [p[0] / k + X, p[1] / k + Y], [cx, cy] = back([o.rect.cx, o.rect.cy]);
      return { ...o, poly: o.poly.map(back), rect: { ...o.rect, cx, cy, w: o.rect.w / k, h: o.rect.h / k }, diameter: o.diameter / k, like: like(q), cut: false };
    } finally { forget(key); }
  }
  // Which grid squares a drawn outline covers.
  function cover(v, P) {
    const c = document.createElement('canvas'); c.width = v.gw; c.height = v.gh; const g = c.getContext('2d', { willReadFrequently: true }), z = v.k * G / SIDE;
    g.scale(z, z); Render.tracePoly(g, P); g.fill(); const d = g.getImageData(0, 0, v.gw, v.gh).data; return Uint8Array.from({ length: v.gw * v.gh }, (_, i) => (d[i * 4 + 3] > 127 ? 1 : 0));
  }
  // A few points well inside a shape and far from each other, in picture pixels.
  function spread(v, mask, most) {
    const w = v.gw, h = v.gh, spots = []; let n = 0; for (const b of mask) n += b; const r = Math.max(2, Math.sqrt(n) * .14 | 0), z = SIDE / G / v.k;
    for (let y = r; y < h - r; y += 3) for (let x = r; x < w - r; x += 3) if ([[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => mask[(y + b) * w + x + a])) spots.push([x, y]);
    if (!spots.length) return [];
    const mx = spots.reduce((s, p) => s + p[0], 0) / spots.length, my = spots.reduce((s, p) => s + p[1], 0) / spots.length, far = (p, l) => Math.min(...l.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
    const out = [spots.reduce((a, b) => (Math.hypot(b[0] - mx, b[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? b : a))];
    while (out.length < Math.min(most, spots.length)) out.push(spots.reduce((a, b) => (far(b, out) > far(a, out) ? b : a)));
    return out.map(p => [p[0] * z, p[1] * z]);
  }

  // How well two outlines match, 0 to 1.
  function agree(a, b) {
    const all = a.concat(b), xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), k = 200 / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
    const [A, B] = [a, b].map(p => { const c = document.createElement('canvas'); c.width = c.height = 202; const g = c.getContext('2d'); g.scale(k, k); g.translate(-x0, -y0); Render.tracePoly(g, p); g.fill(); return g.getImageData(0, 0, 202, 202).data; });
    let i = 0, u = 0; for (let n = 3; n < A.length; n += 4) { const p = A[n] > 127, q = B[n] > 127; if (p && q) i++; if (p || q) u++; } return i / (u || 1);
  }

  // Lets the text reader share the same background worker.
  const more = {};
  const add = name => more[name] ||= (async () => { await load(); const model = await grab(new URL(`model/${name}.onnx`, document.baseURI).href, () => { }); await call({ do: 'add', name, model }, [model]); })().catch(e => { delete more[name]; throw e; });
  const run = (name, data, dims) => call({ do: 'run', name, data, dims }, [data.buffer]);

  return { add, run, agree, load, look, forget, find, fit, atPoint, inBox, item, ask, get loaded() { return !!worker; } };
})();
if (typeof window !== 'undefined') window.Outline = Outline;
