// A short "fingerprint" of how a sticker looks, so the app can tell when it has seen the same design before.
// It notes which way the edges run in each part of the sticker, plus rough colours. Light, angle and creases change these little.
const Print = (() => {
  const N = 96, CELLS = 8, WAYS = 8, TINT = 4, SIZE = CELLS * CELLS * WAYS / 2 + TINT * TINT; // bytes

  // The upright sticker on white, squeezed into a small square. `pose` nudges it, to allow for a slightly different cut-out.
  function square(img, it) {
    const r = it.rect, S = N * 2, z = S / Math.max(r.w, r.h), a = document.createElement('canvas'); a.width = Math.max(2, Math.round(r.w * z)); a.height = Math.max(2, Math.round(r.h * z));
    const g = a.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, a.width, a.height); Render.drawCrop(g, img, it, z);
    return a;
  }
  const small = document.createElement('canvas'); small.width = small.height = N;
  function pixels(a, { turn = 0, tilt = 0, x = 0, y = 0, grow = 1 } = {}) {
    const g = small.getContext('2d', { willReadFrequently: true }); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.imageSmoothingQuality = 'high';
    const [w, h] = turn % 2 ? [a.height, a.width] : [a.width, a.height];
    g.translate(N / 2 + x * N, N / 2 + y * N); g.scale(N / w * grow, N / h * grow); g.rotate(turn * Math.PI / 2 + tilt); g.drawImage(a, -a.width / 2, -a.height / 2);
    return g.getImageData(0, 0, N, N).data;
  }

  function measure(px) {
    const L = new Float32Array(N * N), top = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
    for (let i = 0; i < N * N; i++) { const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]; L[i] = Math.log(24 + .3 * r + .59 * g + .11 * b); if (r + g + b < 755) { n++; top[0][r]++; top[1][g]++; top[2][b]++; } }
    const cells = new Float32Array(CELLS * CELLS * WAYS), W = N / CELLS;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x, gx = L[i + 1] - L[i - 1], gy = L[i + N] - L[i - N], m = Math.min(.6, Math.hypot(gx, gy)); if (m < .03) continue;
      let o = Math.atan2(gy, gx) / Math.PI * WAYS; if (o < 0) o += WAYS; const o0 = Math.floor(o) % WAYS, fo = o - Math.floor(o);
      const cx = (x + .5) / W - .5, cy = (y + .5) / W - .5, x0 = Math.floor(cx), y0 = Math.floor(cy);
      for (const [X, wx] of [[x0, 1 - cx + x0], [x0 + 1, cx - x0]]) for (const [Y, wy] of [[y0, 1 - cy + y0], [y0 + 1, cy - y0]]) {
        if (X < 0 || Y < 0 || X >= CELLS || Y >= CELLS) continue; const c = (Y * CELLS + X) * WAYS, w = m * wx * wy; cells[c + o0] += w * (1 - fo); cells[c + (o0 + 1) % WAYS] += w * fo;
      }
    }
    // Even out each part against its surroundings, so a shadow or glare in one corner counts for little.
    const sum = new Float32Array(CELLS * CELLS); let all = 0; for (let c = 0; c < sum.length; c++) { let s = 0; for (let k = 0; k < WAYS; k++) s += cells[c * WAYS + k] ** 2; sum[c] = s; all += s / sum.length; }
    const out = new Float32Array(cells.length);
    for (let c = 0; c < sum.length; c++) { let s = 0, m = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const x = c % CELLS + i, y = (c / CELLS | 0) + j; if (x >= 0 && y >= 0 && x < CELLS && y < CELLS) { s += sum[y * CELLS + x]; m++; } } const d = Math.sqrt(s / m + all * .1) || 1; for (let k = 0; k < WAYS; k++) out[c * WAYS + k] = Math.min(1, cells[c * WAYS + k] / d); }
    // Colours, judged against the brightest part of the sticker so a yellow lamp matters less.
    const white = top.map(H => { let s = 0; for (let v = 255; v > 0; v--) if ((s += H[v]) > n * .04) return Math.max(60, v); return 255; }), tint = [], T = N / TINT;
    for (let y = 0; y < TINT; y++) for (let x = 0; x < TINT; x++) {
      let r = 0, g = 0, b = 0; for (let j = 0; j < T; j += 2) for (let i = 0; i < T; i += 2) { const p = ((y * T + j) * N + x * T + i) * 4; r += Math.min(1, px[p] / white[0]); g += Math.min(1, px[p + 1] / white[1]); b += Math.min(1, px[p + 2] / white[2]); }
      const s = r + g + b + 6; tint.push((r - g) / s, (g / 2 + r / 2 - b) / s);
    }
    return { edges: out, tint };
  }

  // Stored as text: two edge strengths a byte, then a byte for each patch of colour.
  function pack({ edges, tint }) {
    const b = new Uint8Array(SIZE), q = v => Math.max(0, Math.min(15, Math.round(v)));
    for (let i = 0; i < edges.length; i += 2) b[i / 2] = q(edges[i] * 15) << 4 | q(edges[i + 1] * 15);
    for (let i = 0; i < tint.length; i += 2) b[edges.length / 2 + i / 2] = q(tint[i] * 16 + 7.5) << 4 | q(tint[i + 1] * 16 + 7.5);
    return btoa(String.fromCharCode(...b));
  }
  function unpack(text) {
    const b = Uint8Array.from(atob(text), c => c.charCodeAt(0)), n = CELLS * CELLS * WAYS; if (b.length !== SIZE) return null;
    return { edges: Float32Array.from({ length: n }, (_, i) => (i % 2 ? b[i >> 1] & 15 : b[i >> 1] >> 4) / 15), tint: Array.from({ length: TINT * TINT * 2 }, (_, i) => ((i % 2 ? b[(n + i) >> 1] & 15 : b[(n + i) >> 1] >> 4) - 7.5) / 16) };
  }

  const centred = e => { let m = 0; for (const v of e) m += v; m /= e.length; let s = 0; const o = new Float32Array(e.length); for (let i = 0; i < e.length; i++) { o[i] = e[i] - m; s += o[i] ** 2; } s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; };

  // Everything needed to compare one sticker with many: its fingerprint, and what it would be if cut or turned slightly differently.
  function take(img, it) {
    const a = square(img, it), r = it.rect, poses = [];
    for (let turn = 0; turn < 4; turn++) for (const tilt of [-.08, 0, .08]) for (const grow of [.94, 1, 1.06]) for (const [x, y] of grow === 1 ? [[0, 0], [.04, 0], [-.04, 0], [0, .04], [0, -.04]] : [[0, 0]]) {
      const m = measure(pixels(a, { turn, tilt, x, y, grow })); poses.push({ turn, edges: centred(m.edges), tint: m.tint });
    }
    return { text: pack(measure(pixels(a))), shape: r.w / r.h, poses };
  }
  // How alike two stickers look, about 0 for unrelated and 1 for identical.
  function alike(q, text, shape) {
    const t = unpack(text); if (!t) return 0; const e = centred(t.edges); let best = -1;
    for (const p of q.poses) {
      const s = Math.abs(Math.log((p.turn % 2 ? 1 / q.shape : q.shape) / shape)); if (s > .5) continue;
      let d = 0; for (let i = 0; i < e.length; i++) d += e[i] * p.edges[i]; if (d < best) continue;
      let c = 0; for (let i = 0; i < t.tint.length; i++) c += (p.tint[i] - t.tint[i]) ** 2; c = Math.sqrt(c / t.tint.length * 2);
      best = Math.max(best, d - Math.max(0, c - .08) * 1.2 - Math.max(0, s - .08) * .5);
    }
    return best;
  }
  return { take, alike };
})();
