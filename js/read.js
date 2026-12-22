// Reads the print on one sticker, on the phone: PLU number, produce, brand, country.
const Reader = (() => {
  const SET = '0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~!"#$%&\'()*+,-./ ';
  const LANDS = { Argentina: 'ARGENTINE', Australia: 'AUSTRALIE', Belize: '', Brazil: 'BRASIL BRESIL', Canada: '', Chile: 'CHILI', China: 'CHINE', Colombia: 'COLOMBIE', 'Costa Rica': '', 'Dominican Republic': '', Ecuador: 'EQUATEUR', Egypt: 'EGYPTE', France: '', Greece: '', Guatemala: '', Honduras: '', India: '', Israel: '', Italy: 'ITALIE', Jamaica: '', Japan: '', Mexico: 'MEXIQUE', Morocco: 'MAROC', Netherlands: 'HOLLAND', 'New Zealand': '', Nicaragua: '', Panama: '', Peru: 'PEROU', Philippines: '', Portugal: '', 'South Africa': '', 'South Korea': '', Spain: 'ESPANA ESPAGNE', Thailand: '', Turkey: '', USA: 'U.S.A. CALIFORNIA WASHINGTON FLORIDA TEXAS', Uruguay: '', Vietnam: '' };
  const BRANDS = ['Chiquita', 'Dole', 'Del Monte', 'Fyffes', 'Bonita', 'Zespri', 'Sunkist', 'Mission', 'Calavo', 'Driscoll’s', 'Melissa’s', 'Cuties', 'Halos', 'Sumo Citrus', 'Jazz', 'Envy', 'Pink Lady', 'Stemilt', 'Rainier', 'Nature Fresh Farms', 'Whole Foods Market', 'Prime Time', 'Mucha Fruits', 'HarvesTime', 'San Antonio', 'Avocados from Mexico', 'West Pak', 'Limonik', 'Spring Hill Produce', 'Perpetual Vegetable Co.', 'Los Pinos', 'Turbana', 'Organics Unlimited', 'Equifruit', 'Cosmic Crisp', 'SweeTango', 'Frieda’s', 'Index Fresh', 'Westfalia', 'Capespan', 'Outspan', 'Jaffa', 'Sun World', 'Oppy', 'Ocean Spray', 'Earthbound Farm', 'Sunset', 'Mastronardi', 'Windset Farms', 'Andy Boy', 'Foxy', 'Green Giant', 'Bee Sweet', 'Sun Pacific', 'Wonderful'];

  // The picture the reader sees: the sticker on white, enlarged if it is small.
  function sheet(img, it, turn, side, lift) {
    const r = it.rect, z = Math.min(3, (side - 40) / Math.hypot(...(turn % 90 ? [r.w, r.h] : [Math.max(r.w, r.h), 0]))), a = turn * Math.PI / 180;
    const c = document.createElement('canvas'); const w = r.w * z, h = r.h * z, W = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)) + 40, H = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)) + 40;
    c.width = Math.ceil(W / 32) * 32; c.height = Math.ceil(H / 32) * 32;
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(a); g.translate(-w / 2, -h / 2); Render.drawCrop(g, img, it, z);
    if (lift) brighten(g, c.width, c.height); return c;
  }
  // Lifts dim or yellowish photos so faint print stands out.
  function brighten(g, w, h) {
    const im = g.getImageData(0, 0, w, h), d = im.data, hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] < 750) { n++; for (let k = 0; k < 3; k++) hist[k][d[i + k]]++; }
    const at = (H, q) => { let s = 0; for (let v = 0; v < 256; v++) if ((s += H[v]) >= n * q) return v; return 255; };
    const lo = Math.min(...hist.map(H => at(H, .02))), hi = hist.map(H => Math.max(lo + 40, at(H, .97))), top = Math.max(...hi); if (!n || top > 225) return;
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = (d[i + k] - lo) * 245 / (Math.max(hi[k], top * .7) - lo);
    g.putImageData(im, 0, 0);
  }
  function tensor(c, mean, std) {
    const n = c.width * c.height, px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, f = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (px[i * 4 + 2 - k] / 255 - mean[k]) / std[k];
    return f;
  }

  async function lines(c) {
    const w = c.width, h = c.height, r = await Outline.run('text', tensor(c, [.485, .456, .406], [.229, .224, .225]), [1, 3, h, w]), P = r.data;
    const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = P[i] > .3 ? 1 : 0;
    const out = [];
    for (const b of Detect.label(m, w, h, 12)) {
      let s = 0, n = 0; for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (b.lab[y * w + x] === b.id) { s += P[y * w + x]; n++; }
      if (s / n < .45) continue;
      const q = Detect.minRect(Detect.hull(b.pts)); if (!q) continue; let { w: a, h: t, angle } = q; if (t > a) { [a, t] = [t, a]; angle += Math.PI / 2; }
      const d = a * t * 1.7 / (2 * (a + t)); a += 2 * d; t += 2 * d; if (t < 9) continue;
      out.push({ cx: q.cx, cy: q.cy, w: a, h: t, angle });
    }
    return out.sort((p, q) => q.h * q.w - p.h * p.w).slice(0, 24);
  }

  async function words(c, b) {
    let best = null; const turns = b.w < b.h * 1.35 ? [0, 1, 2, 3] : [0, 2];
    for (const t of turns) {
      const ang = b.angle + t * Math.PI / 2, [bw, bh] = t % 2 ? [b.h, b.w] : [b.w, b.h], z = 48 / bh, W = Math.max(48, Math.min(640, Math.ceil(bw * z / 8) * 8));
      const k = document.createElement('canvas'); k.width = W; k.height = 48; const g = k.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, 48); g.imageSmoothingQuality = 'high'; g.translate(W / 2, 24); g.scale(Math.min(z, W / bw), z); g.rotate(-ang); g.translate(-b.cx, -b.cy); g.drawImage(c, 0, 0);
      const { data: D, dims } = await Outline.run('read', tensor(k, [.5, .5, .5], [.5, .5, .5]), [1, 3, 48, W]), T = dims[1], C = dims[2];
      let text = '', sum = 0, n = 0, last = 0;
      for (let i = 0; i < T; i++) { let j = 0; for (let q = 1; q < C; q++) if (D[i * C + q] > D[i * C + j]) j = q; if (j && j !== last) { text += SET[j - 1] || ''; sum += D[i * C + j]; n++; } last = j; }
      text = text.trim(); const conf = n ? sum / n : 0;
      if (text && (!best || conf * Math.min(1.2, .7 + n * .1) > best.rank)) best = { text, conf, angle: ang, h: bh, w: bw, rank: conf * Math.min(1.2, .7 + n * .1) };
    }
    return best;
  }

  const plain = s => s.toUpperCase().normalize('NFD').replace(/[^A-Z0-9]+/g, '');
  // How many letters apart two words are, giving up past `max`.
  function apart(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; }
    return row[b.length];
  }
  // Is `want` somewhere in these pieces of text, allowing a misread letter in longer words?
  function has(texts, all, want) {
    const w = plain(want), slack = w.length >= 9 ? 2 : w.length >= 6 ? 1 : 0;
    if (w.length > 4 ? all.includes(w) : texts.some(t => t.split(/[^A-Za-z0-9.]+/).some(p => plain(p) === w))) return true;
    return slack > 0 && texts.some(t => [plain(t), ...t.split(/[^A-Za-z]+/).map(plain)].some(p => apart(p, w, slack) <= slack));
  }

  const hasBrand = (texts, all, b) => has(texts, all, b) || (/ /.test(b) && b.split(' ').filter(p => plain(p).length > 2).every(p => has(texts, all, p)));

  function understand(got, { brands = [], codes = {} } = {}) {
    const texts = got.map(g => g.text.replace(/italian/i, ' ')), all = texts.map(plain).join(' '), out = { text: texts.join(' / ') };
    // Numbers: printed after a #, on the public list, large and clearly read ones first.
    let top = 0;
    for (const g of got) for (const m of g.text.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0').matchAll(/(#?)(?<![\d.])(9?[34]\d{3})(?!\d)/g)) {
      const p = PLU.look(m[2]), s = g.conf * (1 + (m[1] ? .6 : 0) + (p.fruit || codes[p.base] ? .8 : 0) + (m[2].length === 5 ? .2 : 0)) + Math.min(.3, g.h / 400);
      if (g.conf > .6 && s > top) { top = s; out.plu = m[2]; }
    }
    const p = out.plu && PLU.look(out.plu);
    if (p) { const own = codes[p.base]; out.fruit = own?.fruit || p.fruit; out.variety = own ? own.variety : p.variety; }
    if (!out.fruit) {
      const names = [...PLU.produce, 'Clementine', 'Peppers'].sort((a, b) => b.length - a.length);
      out.fruit = names.find(n => has(texts, all, n) || has(texts, all, n + 's')) || '';
    }
    out.organic = !!p?.organic || /ORGANIC|BIOLOGIQUE/.test(all);
    for (const [name, other] of Object.entries(LANDS)) if (has(texts, all, name) || other.split(' ').some(o => o && has(texts, all, o))) { if (!out.country || name !== 'USA') out.country = name; if (name !== 'USA') break; }
    out.brand = [...brands, ...BRANDS].find(b => plain(b).length > 3 && hasBrand(texts, all, b)) || '';
    return out;
  }

  // Which way up most of the print reads, in radians, or null if it's unclear.
  function upright(got) {
    let X = 0, Y = 0, all = 0;
    for (const g of got) { const n = g.text.replace(/\W/g, '').length; if (g.conf < .85 || n < 3) continue; const w = g.h * g.h * n; X += w * Math.cos(g.angle); Y += w * Math.sin(g.angle); all += w; }
    return all && Math.hypot(X, Y) / all > .8 ? Math.atan2(Y, X) : null;
  }

  async function read(img, it, known) {
    await Promise.all([Outline.add('text'), Outline.add('read')]);
    let got = [], res = null;
    for (const [turn, lift] of [[0, true], [90, true], [0, false], [45, false]]) {
      const c = sheet(img, it, turn, 960, lift);
      for (const b of await lines(c)) { const w = await words(c, b); if (w && w.conf > .55) got.push({ ...w, angle: w.angle - turn * Math.PI / 180, turn }); }
      res = understand(got, known);
      if (res.plu && (PLU.look(res.plu).fruit || known?.codes?.[PLU.look(res.plu).base])) break;
    }
    const seen = new Set(); res.words = got.filter(g => g.conf > .7 && !seen.has(plain(g.text)) && seen.add(plain(g.text)) && plain(g.text).length > 1).map(g => g.text);
    res.text = res.words.join(' / ');
    return { ...res, angle: upright(got.filter(g => g.turn === 0)) ?? upright(got), got };
  }
  return { read, understand };
})();
if (typeof window !== 'undefined') window.Reader = Reader;
