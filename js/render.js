// Turns a rough cut of the photo plus the crop settings into the finished picture.
const Render = (() => {
  const DPI = 600, PX_MM = DPI / 25.4; // size used when a coin gave us real measurements
  const BORDER = .22; // white space on each side, as a share of the sticker's longest side
  const MOST = 1600; // pixels per side at most, which keeps PNG files a sensible size with small print still readable
  const COIN = { penny: 19.05, quarter: 24.26 }; // US Mint diameters in mm

  // Pushes an outline outwards (or inwards, if negative) by d pixels.
  function offset(poly, d) {
    if (!d || poly.length < 3) return poly;
    let area = 0; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; });
    const s = area > 0 ? 1 : -1, n = poly.length;
    return poly.map((p, i) => {
      const a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n];
      const n1 = unit(p[1] - a[1], a[0] - p[0]), n2 = unit(b[1] - p[1], p[0] - b[0]);
      const m = unit(n1[0] + n2[0], n1[1] + n2[1]), cos = Math.max(.5, m[0] * n1[0] + m[1] * n1[1]);
      return [p[0] + s * m[0] * d / cos, p[1] + s * m[1] * d / cos];
    });
  }
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

  // The line everything outside of which turns white. None means keep the whole box.
  function outline(it) {
    if (it.shape === 'found' && it.poly) return offset(it.poly, it.edge || 0);
    if (it.shape !== 'oval') return null;
    const { cx, cy, w, h, angle } = it.rect, c = Math.cos(angle), s = Math.sin(angle);
    return Array.from({ length: 180 }, (_, i) => { const t = i * Math.PI / 90, u = Math.cos(t) * w / 2, v = Math.sin(t) * h / 2; return [cx + u * c - v * s, cy + u * s + v * c]; });
  }

  function tracePoly(g, poly) {
    g.beginPath(); poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
  }

  // Draws the crop so its top-left lands at 0,0 with the given pixels-per-photo-pixel.
  function drawCrop(g, img, it, z) {
    const r = it.rect;
    g.save();
    g.beginPath(); g.rect(0, 0, r.w * z, r.h * z); g.clip();
    g.translate(r.w * z / 2, r.h * z / 2); g.scale(z, z); g.rotate(-r.angle); g.translate(-r.cx, -r.cy);
    const cut = outline(it); if (cut) { tracePoly(g, cut); g.clip(); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0);
    g.restore();
  }

  function finished(img, it, { bar = true, max = 0 } = {}) {
    const r = it.rect, sized = it.pxPerMm > 0;
    // Always square, with the sticker in the middle and room under it for the scale bar.
    const side = Math.max(r.w, r.h), full = side + 2 * Math.max(side * BORDER, sized ? 5.4 * it.pxPerMm : 0);
    let z = Math.min(sized ? PX_MM / it.pxPerMm : 1, MOST / full);
    if (max) z = Math.min(z, max / full);
    const w = r.w * z, h = r.h * z, S = Math.max(1, Math.round(full * z)), pxmm = sized ? it.pxPerMm * z : 0;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
    g.save(); g.translate((S - w) / 2, (S - h) / 2); drawCrop(g, img, it, z); g.restore();
    if (sized && bar) {
      const len = 10 * pxmm, x = (S - len) / 2, y = S - 3.6 * pxmm, t = Math.max(1, .25 * pxmm);
      g.fillStyle = '#000'; g.fillRect(x, y, len, t);
      g.fillRect(x, y - .5 * pxmm, t, pxmm + t); g.fillRect(x + len - t, y - .5 * pxmm, t, pxmm + t);
      g.font = `600 ${1.9 * pxmm}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top';
      g.fillText('10 mm', S / 2, y + .7 * pxmm);
    }
    c.dpi = sized ? pxmm * 25.4 : 0;
    return c;
  }

  const xml = s => String(s).replace(/[<>&"']/g, ch => `&#${ch.charCodeAt(0)};`);
  const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The phone could not make the picture.'))), type, q));

  // Saves as PNG with its true print size and its details written inside the file.
  async function png(canvas, { title, description, tags = [] }) {
    const src = new Uint8Array(await (await toBlob(canvas, 'image/png')).arrayBuffer()), text = s => new TextEncoder().encode(s), be = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
    const packet = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xml(title)}</rdf:li></rdf:Alt></dc:title><dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(description)}</rdf:li></rdf:Alt></dc:description><dc:subject><rdf:Bag>${tags.map(t => `<rdf:li>${xml(t)}</rdf:li>`).join('')}</rdf:Bag></dc:subject></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
    // A PNG is a list of pieces, each with its length, name, contents and checksum.
    const piece = (name, data) => { const body = new Uint8Array(4 + data.length); body.set(text(name)); body.set(data, 4); return [Uint8Array.from(be(data.length)), body, Uint8Array.from(be(Zip.crc(body)))]; };
    const perMetre = be(Math.round((canvas.dpi || 72) / .0254)), parts = [src.subarray(0, 33), ...piece('pHYs', [...perMetre, ...perMetre, 1]), ...piece('iTXt', text(`XML:com.adobe.xmp\0\0\0\0\0${packet}`))];
    for (let at = 33; at < src.length;) { // the rest as the browser made it, less any size of its own
      const end = at + 12 + (src[at] << 24 | src[at + 1] << 16 | src[at + 2] << 8 | src[at + 3]);
      if (String.fromCharCode(...src.subarray(at + 4, at + 8)) !== 'pHYs') parts.push(src.subarray(at, end));
      at = end;
    }
    return new Blob(parts, { type: 'image/png' });
  }

  return { COIN, offset, outline, tracePoly, drawCrop, finished, png, toBlob };
})();
if (typeof window !== 'undefined') window.Render = Render;
