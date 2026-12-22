// Turns a rough cut of the photo plus the crop settings into the finished picture.
const Render = (() => {
  const DPI = 600, PX_MM = DPI / 25.4; // size used when a coin gave us real measurements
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
    let z = sized ? PX_MM / it.pxPerMm : 1;
    z = Math.min(z, 5000 / Math.max(r.w, r.h));
    if (max) z = Math.min(z, max / Math.max(r.w, r.h));
    const w = r.w * z, h = r.h * z, pxmm = sized ? it.pxPerMm * z : 0;
    const pad = Math.round(sized ? 2 * pxmm : Math.max(w, h) * .06);
    const showBar = sized && bar, bh = showBar ? Math.round(6 * pxmm) : 0, len = 10 * pxmm;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(Math.max(w, showBar ? len : 0) + 2 * pad)); c.height = Math.max(1, Math.round(h + 2 * pad + bh));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.save(); g.translate((c.width - w) / 2, pad); drawCrop(g, img, it, z); g.restore();
    if (showBar) {
      const x = (c.width - len) / 2, y = pad + h + 2 * pxmm, t = Math.max(1, .3 * pxmm);
      g.fillStyle = '#000'; g.fillRect(x, y, len, t);
      g.fillRect(x, y - .6 * pxmm, t, 1.2 * pxmm + t); g.fillRect(x + len - t, y - .6 * pxmm, t, 1.2 * pxmm + t);
      g.font = `600 ${2.4 * pxmm}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top';
      g.fillText('10 mm', c.width / 2, y + 1.1 * pxmm);
    }
    c.dpi = sized ? pxmm * 25.4 : 0;
    return c;
  }

  const xml = s => String(s).replace(/[<>&"']/g, ch => `&#${ch.charCodeAt(0)};`);
  const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The phone could not make the picture.'))), type, q));

  // Saves as JPEG with its true print size and its details written inside the file.
  async function jpeg(canvas, { title, description, tags = [] }) {
    const src = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', .94)).arrayBuffer());
    const dpi = Math.round(canvas.dpi || 72);
    const jfif = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0];
    const packet = `http://ns.adobe.com/xap/1.0/\0<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xml(title)}</rdf:li></rdf:Alt></dc:title><dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(description)}</rdf:li></rdf:Alt></dc:description><dc:subject><rdf:Bag>${tags.map(t => `<rdf:li>${xml(t)}</rdf:li>`).join('')}</rdf:Bag></dc:subject></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
    const body = new TextEncoder().encode(packet), len = body.length + 2;
    let at = 2; // skip the start marker, and the browser's own size header if there is one
    if (src[2] === 0xff && src[3] === 0xe0) at = 4 + (src[4] << 8 | src[5]);
    const parts = [Uint8Array.of(0xff, 0xd8), Uint8Array.from(jfif)];
    if (len < 65535) parts.push(Uint8Array.of(0xff, 0xe1, len >> 8, len & 255), body);
    parts.push(src.subarray(at));
    return new Blob(parts, { type: 'image/jpeg' });
  }

  return { COIN, offset, outline, tracePoly, drawCrop, finished, jpeg, toBlob };
})();
if (typeof window !== 'undefined') window.Render = Render;
