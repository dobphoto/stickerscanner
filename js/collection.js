// The record of what has been scanned. Every distinct sticker is a "design" with its own ID; each scan of it is one copy.
// The pictures in Google Drive are the master record: each carries its design and fingerprint. This phone keeps a copy of
// that list so matching works offline. Stickers still waiting on the phone count too.
const Collection = (() => {
  let saved = [], waiting = () => []; // waiting() gives the finished stickers that are still on the phone
  const id = n => (n ? `D-${String(n).padStart(4, '0')}` : '');
  // Stickers are numbered with six digits. Pictures saved earlier have four, so go by the name a picture really has.
  const tag = (n, name) => name?.match(/^FS-\d+/)?.[0] || `FS-${String(n).padStart(6, '0')}`;
  const newKey = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const LINES = { brand: 'Brand', fruit: 'Fruit', variety: 'Variety', plu: 'PLU number', country: 'Grown in', organic: 'Organic', date: 'Date found', place: 'Where found', text: 'Text on sticker', scanned: 'Scanned' };

  // ---------- Reading and writing the record ----------
  function fromFile(f) {
    const p = f.appProperties || {}, m = {}, d = f.description || '';
    for (const [k, name] of Object.entries(LINES)) m[k] = d.match(new RegExp(`^${name}: (.*)$`, 'm'))?.[1] || '';
    m.organic = m.organic === 'yes';
    const print = ['print1', 'print2', 'print3', 'print4'].map(k => p[k] || '').join('');
    return { id: f.id, uid: p.stickerUid, link: f.webViewLink, name: f.name, number: +p.stickerNumber || 0, key: p.stickerDesign || '', design: +p.stickerDesignNumber || 0, print, shape: +p.shape || 0, meta: m, words: m.text ? m.text.split(' / ') : [], description: d, at: Date.parse(f.createdTime) || 0 };
  }
  const props = r => ({ stickerDesign: r.key, stickerDesignNumber: String(r.design), ...(r.print ? { ...Object.fromEntries([0, 1, 2, 3].map(i => [`print${i + 1}`, r.print.slice(i * 100, i * 100 + 100)])), shape: r.shape.toFixed(3) } : {}) });
  const keep = r => Store.put(r, 'saved').catch(() => { });

  async function open(get) { waiting = get; saved = await Store.all('saved').catch(() => []); }
  async function add(r) { saved = saved.filter(s => s.uid !== r.uid && s.id !== r.id).concat(r); await keep(r); }
  async function clear() { const old = saved; saved = []; for (const r of old) await Store.remove(r.id, 'saved').catch(() => { }); }

  // Brings the phone's list in line with Drive, then sorts any pictures saved before designs existed.
  let going = null;
  const sync = say => going ||= (async () => {
    const who = await Drive.who(); if (who.changed) await clear();
    const files = (await Drive.pictures()).map(fromFile), old = new Map(saved.map(r => [r.id, r])), here = new Set(files.map(f => f.id));
    // A picture saved moments ago may not be listed yet. Anything else that's missing was deleted in Drive.
    for (const r of saved) if (!here.has(r.id)) { if (Date.now() - r.at < 6e5) files.push(r); else await Store.remove(r.id, 'saved').catch(() => { }); }
    for (const f of files) { f.thumb ||= old.get(f.id)?.thumb; await keep(f); }
    saved = files;
    const loose = saved.filter(r => !r.key).sort((a, b) => a.number - b.number); let done = 0;
    for (const r of loose) {
      say?.(`Sorting your earlier stickers: ${++done} of ${loose.length}`);
      try {
        const img = await picture(await Drive.download(r.id)), box = stickerIn(img); if (!box) continue;
        const look = Print.take(img, box); r.print = look.text; r.shape = look.shape; r.thumb = shrink(img); assign(r, best(look, r));
        await change(r);
      } catch (e) { if (e instanceof Drive.SignIn) throw e; console.error(e); r.key = ''; r.design = 0; }
    }
    return loose.some(r => r.key);
  })().finally(() => { going = null; });

  async function change(r) {
    const line = `Design: ${id(r.design)}`; r.description = /^Design: /m.test(r.description) ? r.description.replace(/^Design: .*$/m, line) : `${r.description}\n${line}`.trim();
    await Drive.patch(r.id, { appProperties: props(r), description: r.description }); await keep(r);
  }
  const picture = blob => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(blob); i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(u), 1e4); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('That picture could not be opened.')); }; i.src = u; });
  function shrink(img) { const c = document.createElement('canvas'), k = 240 / Math.max(img.naturalWidth, img.naturalHeight); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .82); }
  // Where the sticker sits in a finished picture: the biggest thing that isn't pure white, which leaves out the scale bar.
  function stickerIn(img) {
    const S = 400, k = S / Math.max(img.naturalWidth, img.naturalHeight), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 750 ? 1 : 0;
    const b = Detect.label(Detect.grow(m, w, h, 1), w, h, 50).sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0))[0]; if (!b) return null;
    const x0 = (b.x0 + 1) / k, y0 = (b.y0 + 1) / k, x1 = b.x1 / k, y1 = b.y1 / k; return { rect: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, angle: 0 }, shape: 'box' };
  }

  // ---------- Designs ----------
  const all = () => { const in_ = new Set(saved.map(r => r.uid)); return saved.concat(waiting().filter(it => !in_.has(it.id))); };
  function groups(except) {
    const map = new Map();
    for (const r of all()) { if (r === except) continue; const k = r.key || r.id; if (!map.has(k)) map.set(k, { key: r.key, design: r.design, list: [] }); map.get(k).list.push(r); }
    for (const g of map.values()) {
      g.list.sort((a, b) => (a.number || 1e9) - (b.number || 1e9) || (a.order || 0) - (b.order || 0)); g.id = id(g.design); g.count = g.list.length; g.meta = {};
      for (const f of ['brand', 'fruit', 'variety', 'plu', 'country', 'organic']) g.meta[f] = g.list.map(r => r.meta?.[f]).find(Boolean) || '';
      g.label = [g.meta.brand, g.meta.fruit, g.meta.variety, g.meta.organic && 'Organic', g.meta.plu, g.meta.country].filter(Boolean).join(' ') || 'Unlabelled';
    }
    return [...map.values()];
  }
  const nextSticker = () => 1 + saved.reduce((m, r) => Math.max(m, r.number || 0), 0);
  const nextNumber = () => 1 + all().reduce((m, r) => Math.max(m, r.design || 0), 0);
  const copyOf = r => { const g = groups().find(g => g.key && g.key === r.key); return g ? g.list.findIndex(q => q === r || q.uid === r.id) + 1 : 0; };
  // Makes a sticker a copy of a design, or without one, the first of a new design.
  function assign(r, group) {
    if (group?.key) { r.key = group.key; r.design = group.design; return; }
    if (r.key && !all().some(q => q !== r && q.uid !== r.id && q.key === r.key)) return; // already the only one of its design
    r.design = nextNumber(); r.key = newKey();
  }
  // Two phones may each have used the same next number before either saved.
  function settle(it) {
    const clash = saved.some(r => r.design === it.design && r.key !== it.key), known = saved.some(r => r.key === it.key); if (known || !clash) return [];
    const n = nextNumber(), same = waiting().filter(q => q.key === it.key); for (const q of same) q.design = n; return same;
  }

  // ---------- Matching ----------
  const SURE = .92, MAYBE = .74;
  const tokens = words => [...new Set((words || []).flatMap(t => t.split(/[^A-Za-z0-9]+/)).map(Reader.plain).filter(t => t.length > 3))];
  const same = (a, b) => { const slack = /^\d+$/.test(a) || a.length < 5 ? 0 : a.length > 7 ? 2 : 1; return a === b || slack > 0 && Reader.apart(a, b, slack) <= slack; };
  // Looks count most. The number and the print then separate designs that share a layout, such as one brand's many slogans.
  function score(look, me, r) {
    const shape = r.shape2 || r.shape; if (!r.print || !(shape > 0)) return 0; let s = Print.alike(look, r.print, shape); const a = me.meta || {}, b = r.meta || {};
    if (a.plu && b.plu) s += a.plu === b.plu ? .04 : -.2;
    if (a.country && b.country && a.country !== b.country) s -= .05;
    const A = tokens(me.words), B = tokens(r.words), least = Math.min(A.length, B.length);
    if (least > 1) { const m = A.filter(x => B.some(y => same(x, y))).length, odd = Math.min(A.length, B.length) - m; s += .2 * (m / least - .6) * Math.min(1, least / 4) - .03 * Math.min(4, Math.max(0, odd)); }
    return s;
  }
  function rank(look, me) {
    return groups(me).filter(g => g.key).map(g => ({ ...g, score: Math.max(...g.list.filter(r => r.uid !== me.id).map(r => score(look, me, r)), 0) })).sort((a, b) => b.score - a.score);
  }
  // `filed` looks only at designs that are already in Drive.
  const best = (look, me, filed) => { const g = rank(look, me).find(g => !filed || g.list.some(r => r.uid)); return g && g.score >= SURE ? g : null; };

  // ---------- Pictures and corrections ----------
  async function thumb(r) {
    if (r.thumb) return r.thumb;
    if (r.photo) return Render.finished(await picture(r.photo), r, { bar: false, max: 240 }).toDataURL('image/jpeg', .82);
    if (!Drive.signedIn) return '';
    r.thumb = shrink(await picture(await Drive.download(r.id))); keep(r); return r.thumb;
  }
  // Moves stickers to another design, or to a new one. All go together, so a new design is made once.
  async function move(list, group) {
    const to = group || { key: newKey(), design: nextNumber() };
    for (const r of list) { const was = [r.key, r.design]; r.key = to.key; r.design = to.design; try { if (r.photo) { r.want = to.key; await Store.put(r); } else await change(r); } catch (e) { [r.key, r.design] = was; throw e; } }
    return to;
  }

  return { SURE, MAYBE, open, add, clear, sync, groups, assign, settle, rank, best, copyOf, props, thumb, shrink, move, id, tag, nextSticker, get saved() { return saved; } };
})();
