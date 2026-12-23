{
  const $ = id => document.getElementById(id), TAU = Math.PI * 2, deg = Math.PI / 180;
  const FRUIT = ['Apple', 'Apricot', 'Avocado', 'Banana', 'Cantaloupe', 'Cherry', 'Clementine', 'Dragon fruit', 'Fig', 'Grapefruit', 'Guava', 'Honeydew', 'Kiwi', 'Lemon', 'Lime', 'Mandarin', 'Mango', 'Nectarine', 'Orange', 'Papaya', 'Passion fruit', 'Peach', 'Pear', 'Persimmon', 'Pineapple', 'Plantain', 'Plum', 'Pomegranate', 'Pomelo', 'Tangerine', 'Watermelon'];
  const LANDS = ['Argentina', 'Australia', 'Belize', 'Brazil', 'Canada', 'Chile', 'China', 'Colombia', 'Costa Rica', 'Dominican Republic', 'Ecuador', 'France', 'Guatemala', 'Honduras', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Mexico', 'Morocco', 'New Zealand', 'Nicaragua', 'Panama', 'Peru', 'Philippines', 'South Africa', 'South Korea', 'Spain', 'Thailand', 'Turkey', 'USA', 'Vietnam'];
  const mem = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  let queue = [];           // everything on the phone that isn't in Drive yet
  let shot = null;          // the photo being checked: { cv, items, coin, sens }
  let cur = null, img = null, view = null; // the sticker being reviewed
  let filed = [], working = false;

  let toastT;
  function toast(t, ms = 5000) { $('toast').textContent = t; clearTimeout(toastT); toastT = setTimeout(() => $('toast').textContent = '', ms); }

  function go(name) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name;
    document.body.dataset.at = name; scrollTo(0, 0);
    if (name === 'home') { shot = null; filed = []; drawHome(); }
    if (name === 'save') drawSave();
    if (name === 'collection') drawCollection();
  }
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', async () => {
    if (working) return toast('Still saving. One moment.');
    if (cur) await keepDraft();
    go(b.dataset.go);
  }));

  const todo = () => queue.filter(q => q.status === 'todo'), ready = () => queue.filter(q => q.status !== 'todo');

  function drawHome() {
    const a = todo().length, b = ready().length;
    $('waiting').hidden = !(a + b);
    $('waitText').textContent = [a && many(a, 'sticker') + ' to review', b && many(b, 'sticker') + ' ready to save'].filter(Boolean).join(', ') + '.';
    $('goReview').hidden = !a; $('goSave').hidden = !b;
    const n = Collection.groups(), total = n.reduce((s, g) => s + g.count, 0); $('goCollection').hidden = !total && !Drive.ready; $('goCollection').textContent = 'My collection';
    if (total) { // the count, shown like an old visitor counter
      const odo = document.createElement('span'), say = document.createElement('small'); odo.className = 'odo'; odo.setAttribute('aria-hidden', 'true');
      for (const c of String(total).padStart(6, '0')) { const b = document.createElement('b'); b.textContent = c; odo.append(b); }
      say.textContent = tally(n); $('goCollection').append(odo, say);
    }
    const d = $('driveLine'); d.textContent = '';
    if (Drive.folderLink) { const l = document.createElement('a'); l.href = Drive.folderLink; l.target = '_blank'; l.rel = 'noopener'; l.textContent = 'Open the collection in Google Drive'; d.append(l); }
  }
  $('goReview').onclick = () => review(todo()[0]);
  $('goSave').onclick = () => go('save'); $('goCollection').onclick = () => go('collection');
  const tally = gs => `${many(gs.length, 'design')}, ${many(gs.reduce((s, g) => s + g.count, 0), 'sticker')}`;

  // ---------- 1. The photo ----------
  const coinKind = () => document.querySelector('[name=coin]:checked').value;
  document.querySelectorAll('[name=coin]').forEach(r => { r.checked = r.value === mem.get('coin', ''); r.onchange = () => mem.set('coin', r.value); });
  for (const id of ['cam', 'lib']) $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openPhoto(f); };

  const loadImg = src => new Promise((ok, no) => {
    const i = new Image(), u = typeof src === 'string' ? src : URL.createObjectURL(src);
    i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(u), 60e3); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('That file could not be opened as a photo.')); }; i.src = u;
  });
  const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  async function openPhoto(blob) {
    try {
      const i = await loadImg(blob);
      // iPhones refuse canvases much above 16 million pixels.
      const k = Math.min(1, Math.sqrt(16e6 / (i.naturalWidth * i.naturalHeight)));
      const cv = document.createElement('canvas'); cv.width = i.naturalWidth * k; cv.height = i.naturalHeight * k;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(i, 0, 0, cv.width, cv.height);
      shot = { cv, items: [], coin: null, dense: 0, all: [], mode: '', kind: coinKind() };
      setMode(''); go('check'); await scan();
    } catch (e) { toast(e.message); }
  }

  const busy = (text, part) => { $('busy').hidden = !text; $('busyText').textContent = text || ''; $('busyBar').hidden = part == null; if (part != null) $('busyBar').value = part; };
  const prepare = () => Outline.load(p => { if (shot && !shot.view) busy('Getting the sticker finder ready. This only happens once.', p); });

  // One job at a time for the model; later taps wait their turn.
  let line = Promise.resolve();
  const inTurn = fn => (line = line.then(fn, fn));

  async function scan() {
    const s = shot; s.scanning = true; $('more').disabled = true; busy('Looking for stickers…', 0); drawPhoto(); await paint();
    try {
      await inTurn(async () => {
        await prepare(); if (shot !== s) return;
        busy('Looking for stickers…', 0);
        s.view ||= await Outline.look(s.cv, 'photo'); if (shot !== s) return;
        let last = 0;
        const f = await Outline.find(s.view, { dense: s.dense, known: s.all, stop: () => shot !== s, onStep: (p, keep) => {
          busy(`Looking for stickers… ${keep.filter(k => !k.edge).length} so far`, p);
          if (keep.length !== last) { last = keep.length; take(s, keep); drawPhoto(); }
        } });
        if (f) { s.all = f.all; take(s, f.keep); }
      });
    } catch (e) {
      console.error(e); if (shot !== s) return;
      toast('The sticker finder didn’t load, so I used a simpler one. Check the outlines, or try again with a better connection.', 8000);
      s.items = Detect.run(s.cv).map(o => ({ ...o, on: !o.cut })).concat(s.items.filter(o => o.hand));
    }
    if (shot !== s) return;
    s.scanning = false; busy(''); $('more').disabled = s.dense >= 2 || !s.view; drawPhoto();
    if (s.coin || s.noCoin) return;
    busy('Looking for a coin…'); await paint(); if (shot !== s) return; let coins = []; try { coins = seekCoins(s); } catch (e) { console.error(e); } busy(''); s.coins = coins;
    if (coins.length) useCoin(s, coins[0]); else if (s.kind) { setMode('coin'); drawPhoto(); }
  }

  // Turns the model's shapes into stickers, keeping whatever the person has already changed.
  function take(s, keep) {
    const hand = s.items.filter(o => o.hand), off = s.items.filter(o => !o.on && !o.cut && !o.hand);
    s.items = keep.map(q => q.item ||= Outline.item(s.view, q)).filter(Boolean).filter(o => !hand.some(h => near(h, o)))
      .map(o => ({ ...o, on: !o.cut && !off.some(p => near(p, o)) })).concat(hand);
    if (s.coin?.ok) s.items = s.items.filter(o => !inCoin(s, o));
    inOrder(s);
  }
  // Reading order: top to bottom in rows, then left to right.
  function inOrder(s) {
    const hs = s.items.map(o => o.rect.h).sort((a, b) => a - b), row = (hs[hs.length >> 1] || 1) * .8;
    s.items.sort((a, b) => a.rect.cy - b.rect.cy); let y = -1e9, r = 0;
    for (const o of s.items) { if (o.rect.cy - y > row) { r++; y = o.rect.cy; } o.row = r; }
    s.items.sort((a, b) => a.row - b.row || a.rect.cx - b.rect.cx);
  }
  const near = (a, b) => Math.hypot(a.rect.cx - b.rect.cx, a.rect.cy - b.rect.cy) < .35 * Math.min(a.rect.w, a.rect.h, b.rect.w, b.rect.h);

  // ---------- The coin ----------
  const inCoin = (s, o) => Math.hypot(o.rect.cx - s.coin.cx, o.rect.cy - s.coin.cy) < Coin.mean(s.coin) * .4;
  // Lists what could be a coin, best guess first. Round marks printed on a sticker are ruled out using the outlines already found.
  function seekCoins(s) {
    const round = [...s.items.filter(o => !o.hand), ...(s.all || []).filter(q => !q.edge && q.solid > .95 && q.stable > .9 && q.area > 80).map(q => q.item ||= Outline.item(s.view, q)).filter(Boolean)].filter(o => o.oval && o.roundness < 1.25);
    const shapes = s.items.map(o => ({ p: o.poly || corners(o.rect), o })), wide = shapes.map(q => Math.min(q.o.rect.w, q.o.rect.h)).sort((a, b) => a - b), usual = wide[wide.length >> 1];
    const judge = e => {
      const area = Math.PI * e.a * e.b, d = Coin.mean(e), inside = shapes.some(q => Detect.polyArea(q.p) > area * 1.35 && within(q.p, e.cx, e.cy)); // both kinds of coin are about as big as a sticker
      return (inside ? .2 : 1) * (usual ? Math.min(1, Math.max(.1, d / usual / .55 - .4)) * Math.min(1, 4 * usual / d) : 1);
    };
    return Coin.find(s.cv, { kind: s.kind, judge, more: round.map(o => ({ x: o.rect.cx, y: o.rect.cy, r: o.diameter / 2 })) }).filter(c => c.score > (s.kind ? .12 : .2));
  }
  function useCoin(s, c, more) {
    s.coin = { ...c, ok: false, a0: c.a, b0: c.b, ...more }; s.coin.kind = s.kind || c.kind || ''; setMode(''); drawPhoto(); showCoin();
  }
  // The person tapped the coin or drew a circle round it.
  async function pointCoin(s, at) {
    busy('Measuring the coin…'); await paint(); let c = null; try { c = Coin.near(s.cv, at, s.kind); } catch (e) { console.error(e); } if (shot !== s) return; if (!s.scanning) busy('');
    if (!c && !at.r) { toast('I couldn’t find a coin there. Draw a circle around it instead.'); return drawPhoto(); }
    s.coins = []; useCoin(s, c?.sure ? c : { cx: at.x, cy: at.y, a: at.r || c.a, b: at.r || c.b, angle: 0, sure: 0, kind: c?.kind });
  }
  function showCoin() {
    const { coin } = shot; if (!coin) return;
    $('coinNote').textContent = coin.sure > .5 ? 'The bright line should sit right on the coin’s edge, all the way round.' : 'I’m not sure about this edge. Drag the dots until the bright line sits on it.';
    $('coinSize').value = 0; coin.a0 = coin.a; coin.b0 = coin.b; coin.view = null;
    document.querySelectorAll('[name=coinIs]').forEach(r => r.checked = r.value === coin.kind);
    $('coinNext').textContent = shot.coins?.length > 1 ? 'That’s not the coin, show another' : 'That’s not the coin';
    if (!$('coin').open) $('coin').showModal(); $('coin').scrollTop = 0; drawCoin(); syncCoin();
  }
  function syncCoin() {
    const { coin } = shot, t = Coin.tilt(coin); $('coinYes').disabled = !coin.kind; $('coinYes').textContent = coin.kind ? `Yes, use this ${coin.kind}` : 'Choose penny or quarter first';
    $('coinScale').textContent = (coin.kind ? `A ${coin.kind} is ${Render.COIN[coin.kind]} mm across, so the bar on it is 10 mm. Your stickers get the same scale.` : '') + (t > 1.06 ? ' The coin looks oval, so the phone was tilted. For exact sizes, take the photo again from straight above.' : '');
  }
  const HOLD = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // the four dots, at the ends of the oval's two axes
  const rim = (c, u, v) => { const co = Math.cos(c.angle), s = Math.sin(c.angle), x = u * c.a, y = v * c.b; return [c.cx + x * co - y * s, c.cy + x * s + y * co]; };
  // The close-up stays put while the line is moved over it. Everything outside the line is dimmed, so its path is easy to see.
  function drawCoin() {
    const { coin, cv } = shot, c = $('coinView'), dpr = Math.min(3, devicePixelRatio || 1), S = c.width = c.height = Math.round((c.clientWidth || 300) * dpr);
    coin.view ||= { x: coin.cx, y: coin.cy, side: Math.max(coin.a, coin.b) * 2.5 }; const { x, y, side } = coin.view, z = S / side, g = c.getContext('2d'), to = p => [S / 2 + (p[0] - x) * z, S / 2 + (p[1] - y) * z];
    const ring = (g, at, z) => { g.beginPath(); g.ellipse(...at([coin.cx, coin.cy]), coin.a * z, coin.b * z, coin.angle, 0, TAU); };
    const line = (g, w) => { g.lineWidth = w * 2.4; g.strokeStyle = '#000000a0'; g.stroke(); g.lineWidth = w; g.strokeStyle = '#19e3ff'; g.stroke(); };
    g.fillStyle = '#efe9da'; g.fillRect(0, 0, S, S); g.imageSmoothingQuality = 'high'; g.setTransform(z, 0, 0, z, S / 2 - x * z, S / 2 - y * z); g.drawImage(cv, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    ring(g, to, z); g.rect(0, 0, S, S); g.fillStyle = '#0000008c'; g.fill('evenodd'); ring(g, to, z); line(g, 1.5 * dpr);
    if (coin.kind) { // what 10 mm comes to with this edge
      const len = 10 * Coin.mean(coin) / Render.COIN[coin.kind] * z, [mx, my] = to([coin.cx, coin.cy]), t = 2 * dpr; g.font = `700 ${13 * dpr}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.lineJoin = 'round';
      for (const [grow, ink] of [[1.5 * dpr, '#000'], [0, '#fff']]) { g.fillStyle = ink; for (const [a, b, w, h] of [[mx - len / 2, my - t / 2, len, t], [mx - len / 2, my - 4 * t / 2, t, 4 * t], [mx + len / 2 - t, my - 4 * t / 2, t, 4 * t]]) g.fillRect(a - grow, b - grow, w + 2 * grow, h + 2 * grow); if (grow) { g.strokeStyle = '#000'; g.lineWidth = 4 * dpr; g.strokeText('10 mm', mx, my - 6 * dpr); } else g.fillText('10 mm', mx, my - 6 * dpr); }
    }
    for (const h of HOLD) { const [a, b] = to(rim(coin, ...h)); g.beginPath(); g.arc(a, b, 8 * dpr, 0, TAU); g.fillStyle = '#d8301f'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr; g.stroke(); }
    // Four spots on the edge, much closer still: top, right, bottom, left.
    const q = $('coinEdges'), W = q.width = Math.round((q.clientWidth || 300) * dpr), gap = 6 * dpr, T = (W - 3 * gap) / 4; q.height = Math.round(T); const e = q.getContext('2d'); e.imageSmoothingQuality = 'high'; const near = T / (Math.max(coin.a, coin.b) * .34);
    [-90, 0, 90, 180].forEach((d, i) => {
      const t = Math.atan2(coin.a * Math.sin(d * deg - coin.angle), coin.b * Math.cos(d * deg - coin.angle)), [px, py] = rim(coin, Math.cos(t), Math.sin(t)), left = i * (T + gap), at = p => [left + T / 2 + (p[0] - px) * near, T / 2 + (p[1] - py) * near];
      e.save(); e.beginPath(); e.roundRect(left, 0, T, T, 8 * dpr); e.clip(); e.fillStyle = '#efe9da'; e.fillRect(left, 0, T, T); e.setTransform(near, 0, 0, near, left + T / 2 - px * near, T / 2 - py * near); e.drawImage(cv, 0, 0); e.setTransform(1, 0, 0, 1, 0, 0); ring(e, at, near); line(e, 1.2 * dpr); e.restore();
    });
  }
  {
    const c = $('coinView'); let d = null;
    const at = e => { const b = c.getBoundingClientRect(), v = shot.coin.view, k = v.side / b.width; return [v.x + (e.clientX - b.left - b.width / 2) * k, v.y + (e.clientY - b.top - b.height / 2) * k, k]; };
    c.onpointerdown = e => {
      const [x, y, k] = at(e), coin = shot.coin; let hold = null, near = 28 * k; for (const h of HOLD) { const p = rim(coin, ...h), l = Math.hypot(p[0] - x, p[1] - y); if (l < near) { near = l; hold = h; } }
      d = { x, y, hold, was: { ...coin } }; c.setPointerCapture(e.pointerId);
    };
    c.onpointermove = e => {
      if (!d) return; const [x, y] = at(e), dx = x - d.x, dy = y - d.y, coin = shot.coin, w = d.was, co = Math.cos(w.angle), s = Math.sin(w.angle);
      if (!d.hold) { coin.cx = w.cx + dx; coin.cy = w.cy + dy; }
      else { // that side follows the finger and the opposite side stays put
        const [i, j] = d.hold, u = i * (dx * co + dy * s) + j * (-dx * s + dy * co), least = coin.view.side * .06; if (i) coin.a = Math.max(least, w.a + u / 2); else coin.b = Math.max(least, w.b + u / 2);
        const m = i ? i * (coin.a - w.a) : j * (coin.b - w.b); coin.cx = w.cx + (i ? m * co : -m * s); coin.cy = w.cy + (i ? m * s : m * co);
      }
      coin.a0 = coin.a; coin.b0 = coin.b; $('coinSize').value = 0; drawCoin(); syncCoin();
    };
    c.onpointerup = c.onpointercancel = () => { d = null; };
    $('coinSize').oninput = e => { const { coin } = shot, k = 1 + e.target.value / 100; coin.a = coin.a0 * k; coin.b = coin.b0 * k; drawCoin(); };
    document.querySelectorAll('[name=coinIs]').forEach(r => r.onchange = () => { shot.coin.kind = r.value; drawCoin(); syncCoin(); });
    $('coinYes').onclick = () => { const s = shot; s.coin.ok = true; s.kind = s.coin.kind; s.items = s.items.filter(o => !inCoin(s, o)); $('coin').close(); };
    $('coinNext').onclick = () => { const s = shot; s.coins?.shift(); if (s.coins?.length) return useCoin(s, s.coins[0]); s.coin = null; $('coin').close(); setMode('coin'); drawPhoto(); };
    $('coinNo').onclick = () => { shot.coin = null; shot.kind = ''; shot.noCoin = true; $('coin').close(); };
    $('coin').onclose = () => { if (shot?.cv && !$('check').hidden) { setMode(shot.mode); drawPhoto(); } };
  }

  function drawPhoto(drag) {
    const { cv, items, coin } = shot, c = $('photo'), W = c.parentElement.clientWidth, dpr = Math.min(3, devicePixelRatio || 1), z = W * dpr / cv.width;
    c.width = W * dpr; c.height = Math.round(cv.height * z);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, c.width, c.height);
    const line = 3 * dpr; let n = 0;
    for (const o of items) {
      const p = (o.poly || corners(o.rect)).map(q => [q[0] * z, q[1] * z]);
      g.lineWidth = line; g.setLineDash(o.on ? [] : [line * 2, line * 2]); g.strokeStyle = o.cut ? '#d8301f' : o.on ? '#14693a' : '#555';
      Render.tracePoly(g, p); if (!o.on) { g.fillStyle = '#ffffff99'; g.fill(); } g.stroke(); g.setLineDash([]);
      const x = Math.min(c.width - 14 * dpr, Math.max(14 * dpr, o.rect.cx * z)), y = Math.max(14 * dpr, Math.min(...p.map(q => q[1])) - 12 * dpr);
      const t = o.cut ? 'cut off' : o.on ? String(++n) : 'skip';
      g.font = `700 ${14 * dpr}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = Math.max(24 * dpr, g.measureText(t).width + 14 * dpr), tx = Math.min(c.width - tw / 2, Math.max(tw / 2, x));
      g.fillStyle = g.strokeStyle; g.beginPath(); g.roundRect(tx - tw / 2, y - 12 * dpr, tw, 24 * dpr, 12 * dpr); g.fill(); g.fillStyle = '#fff'; g.fillText(t, tx, y);
    }
    if (coin?.ok) { g.lineWidth = line; g.strokeStyle = '#1550c4'; g.beginPath(); g.ellipse(coin.cx * z, coin.cy * z, coin.a * z, coin.b * z, coin.angle, 0, TAU); g.stroke(); }
    if (drag) {
      g.lineWidth = line; g.strokeStyle = '#1550c4'; g.setLineDash(drag.path ? [] : [line * 2, line]); g.beginPath();
      const w = drag.x1 - drag.x0, h = drag.y1 - drag.y0;
      if (drag.path) drag.path.forEach(q => g.lineTo(q[0] * z, q[1] * z)); else g.rect(drag.x0 * z, drag.y0 * z, w * z, h * z);
      g.stroke(); g.setLineDash([]);
    }
    const cut = items.filter(o => o.cut).length;
    $('checkTitle').textContent = n ? many(n, 'sticker') : shot.scanning ? 'Looking' : 'No stickers yet';
    $('accept').textContent = shot.scanning ? 'Still looking…' : n ? `Review ${many(n, 'sticker')}` : 'Nothing to review'; $('accept').disabled = !n || shot.scanning;
    $('checkHint').textContent = shot.mode === 'box' ? 'Drag a box around one whole sticker. I’ll find its edges.'
      : shot.mode === 'pen' ? 'Draw a rough loop around the sticker. I’ll find its true edge.'
      : shot.mode === 'coin' ? (shot.kind ? 'I couldn’t see a coin. Tap it, or draw a circle around it. No coin? Tap Cancel coin.' : 'Tap the coin, or draw a circle around it.')
        : shot.scanning ? 'This takes a few seconds.' : !items.length ? 'Tap a sticker in the photo, or draw a box around it.'
          : [cut && `${cut === 1 ? 'One is' : cut + ' are'} cut off by the edge of the photo and will be left out.`,
            !coin?.ok ? '' : Coin.tilt(coin) > 1.06 ? 'The coin looks oval, so the phone was tilted. Sizes will be rough.' : 'Sizes come from the coin with the blue ring.',
            'Tap one to skip it. Tap a missed one to add it. If an outline is wrong, box or draw around that sticker.'].filter(Boolean).join(' ');
  }
  const corners = r => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const u = i * r.w / 2, v = j * r.h / 2, c = Math.cos(r.angle), s = Math.sin(r.angle); return [r.cx + u * c - v * s, r.cy + u * s + v * c]; });

  function setMode(m) {
    shot.mode = m; $('photo').classList.toggle('grab', !!m);
    for (const [id, v] of TOOLS) $(id).setAttribute('aria-pressed', m === v);
    $('tCoin').textContent = m === 'coin' ? 'Cancel coin' : shot.coin ? 'Check the coin' : 'Add a coin';
  }
  const TOOLS = [['tBox', 'box'], ['tPen', 'pen'], ['tCoin', 'coin']];
  for (const [id, v] of TOOLS) $(id).onclick = () => {
    if (v === 'coin' && shot.coin) return showCoin();
    if (v === 'coin' && shot.mode === v) { shot.kind = ''; shot.noCoin = true; }
    setMode(shot.mode === v ? '' : v); drawPhoto();
  };
  $('more').onclick = () => { shot.dense++; scan(); };

  {
    const c = $('photo'); let d = null;
    const at = e => { const b = c.getBoundingClientRect(), k = shot.cv.width / b.width; return [(e.clientX - b.left) * k, (e.clientY - b.top) * k]; };
    c.addEventListener('pointerdown', e => { if (!shot?.mode) return; const [x, y] = at(e); d = { x0: x, y0: y, x1: x, y1: y, path: shot.mode !== 'box' ? [[x, y]] : null }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => { if (d) { [d.x1, d.y1] = at(e); d.path?.push([d.x1, d.y1]); drawPhoto(d); } });
    c.addEventListener('pointercancel', () => { d = null; if (shot) drawPhoto(); });
    c.addEventListener('pointerup', () => {
      if (!d) return; const q = d; d = null;
      const w = Math.abs(q.x1 - q.x0), h = Math.abs(q.y1 - q.y0);
      if (q.path) {
        const m = shot.mode, o = drawn(q.path, shot.cv.width * .015); shot.dragged = Date.now(); const far = Math.max(...q.path.map(p => Math.hypot(p[0] - q.x0, p[1] - q.y0))); if (m === 'coin' && far < shot.cv.width * .02) return void pointCoin(shot, { x: q.x0, y: q.y0 }); if (!o) return drawPhoto();
        setMode(''); drawPhoto(); if (m === 'coin') { const b = Detect.rectAt(o.poly, 0); pointCoin(shot, { x: b.cx, y: b.cy, r: (b.w + b.h) / 4 }); } else drawnAround(o); return;
      }
      if (Math.max(w, h) > shot.cv.width * .015) {
        if (Math.min(w, h) > 10) addByHand(Math.min(q.x0, q.x1), Math.min(q.y0, q.y1), w, h);
      }
      shot.dragged = Date.now(); setMode(''); drawPhoto();
    });
    c.addEventListener('click', e => {
      if (!shot || shot.mode) return;
      if (Date.now() - (shot.dragged || 0) < 400) return;
      const [x, y] = at(e), pad = shot.cv.width * .015;
      const hit = shot.items.find(o => within(o.poly || corners(o.rect), x, y)) || shot.items.find(o => Math.hypot(x - o.rect.cx, y - o.rect.cy) < pad * 1.5);
      if (!hit) return tapAdd(x, y);
      if (hit.cut) return toast('This one is cut off. Move it fully into the photo and take another.');
      hit.on = !hit.on; drawPhoto();
    });
  }

  const within = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

  // Adds a sticker the person pointed out, replacing any outlines it covers.
  function put(s, o) {
    const P = o.poly || corners(o.rect), A = Detect.polyArea(P);
    s.items = s.items.filter(p => !within(P, p.rect.cx, p.rect.cy) && !(within(p.poly || corners(p.rect), o.rect.cx, o.rect.cy) && Detect.polyArea(p.poly || corners(p.rect)) < 4 * A));
    s.items.push({ ...o, on: true, cut: false, hand: true });
    inOrder(s);
  }
  async function withModel(text, fn) {
    const s = shot; if (!s.view) return null; busy(text);
    try { return await inTurn(() => (shot === s ? fn(s) : null)); } catch (e) { console.error(e); return null; } finally { if (shot === s && !s.scanning) busy(''); }
  }
  async function tapAdd(x, y) {
    const s = shot, q = await withModel('Finding its edges…', s => Outline.atPoint(s.view, x, y)); if (shot !== s) return;
    const o = q && Outline.item(s.view, q); if (!o) return toast('I couldn’t find an edge there. Try drawing a box around the sticker.');
    if (o.cut) return toast('That one runs off the edge of the photo. Move it fully in and take another.');
    put(s, o); drawPhoto();
  }
  async function addByHand(x, y, w, h) {
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, shot.cv.width - x); h = Math.min(h, shot.cv.height - y);
    const s = shot, q = await withModel('Finding its edges…', s => Outline.inBox(s.view, x, y, x + w, y + h)); if (shot !== s) return;
    const o = q && Outline.item(s.view, q), ok = o && o.rect.w * o.rect.h > w * h * .3;
    if (!ok) toast('I couldn’t find its edges, so I kept your box. You can draw around it instead.');
    put(s, ok ? o : { poly: null, rect: { cx: x + w / 2, cy: y + h / 2, w, h, angle: 0 } }); drawPhoto();
  }
  // A loop drawn around a sticker is a hint: find the real edge near it, and only fall back to the line itself.
  async function drawnAround(o) {
    const s = shot, q = await withModel('Finding its edges…', s => Outline.fit(s.cv, o.poly, 'near', { loose: true })); if (shot !== s) return;
    if (!q) toast('I couldn’t find a clear edge there, so I cut along your line.');
    put(s, q ? { ...q, sharp: true } : o); drawPhoto();
  }
  // A finger-drawn loop, evened out.
  function drawn(path, min) {
    const pts = []; for (const p of path) { const q = pts[pts.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > min * .1) pts.push(p); }
    const n = pts.length; if (n < 8) return null;
    const even = []; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (min * .15))); for (let j = 0; j < k; j++) even.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    const poly = Detect.smooth(even, 4), H = Detect.hull(poly); if (H.length < 3 || Detect.polyArea(poly) < min * min) return null;
    return { poly, rect: Detect.rectAt(poly, Detect.quarter(Detect.minRect(H).angle)) };
  }

  $('accept').onclick = async () => {
    const s = shot; if (s.coin && !s.coin.ok) return showCoin();
    const pick = s.items.filter(o => o.on && !o.cut); $('accept').disabled = true;
    const px = s.coin && s.kind ? Coin.mean(s.coin) / Render.COIN[s.kind] : 0, base = Date.now();
    try {
      for (const [n, o] of pick.entries()) {
        // Keep a wide margin around each sticker, so there's room to redraw it if only part of it was found.
        const R = Math.hypot(o.rect.w, o.rect.h) * .5 + Math.max(o.rect.w, o.rect.h) * .75;
        const x = Math.max(0, Math.floor(o.rect.cx - R)), y = Math.max(0, Math.floor(o.rect.cy - R));
        const w = Math.min(s.cv.width - x, Math.ceil(2 * R)), h = Math.min(s.cv.height - y, Math.ceil(2 * R));
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(s.cv, -x, -y);
        const it = {
          id: uid(), order: base + n / 1000, status: 'todo', photo: await Render.toBlob(c, 'image/jpeg', .97), pxPerMm: px,
          poly: o.poly && o.poly.map(p => [p[0] - x, p[1] - y]), rect: { ...o.rect, cx: o.rect.cx - x, cy: o.rect.cy - y },
          shape: o.poly ? 'found' : 'box', edge: 0, manual: !o.poly, scanned: today(), meta: {}, sharp: !o.poly || !!o.sharp || !!o.hand && !o.q, oval: !!o.oval,
        };
        it.turn = it.rect.angle; it.start = { rect: { ...it.rect }, shape: it.shape, manual: it.manual };
        await Store.put(it); queue.push(it);
      }
      if (s.view) Outline.forget('photo');
      if (Store.temporary) toast('This browser won’t let the app store its queue, so finish before closing the page.');
      review(todo()[0]);
    } catch (e) { toast(e.message || 'Could not keep these stickers.'); $('accept').disabled = false; }
  };

  // ---------- 2. One sticker at a time ----------
  const F = $('meta').elements, FIELDS = ['brand', 'fruit', 'variety', 'plu', 'country', 'date', 'place', 'tags', 'notes'];
  const listOf = (id, vals) => $(id).replaceChildren(...[...new Set(vals)].map(v => { const o = document.createElement('option'); o.value = v; return o; }));

  async function review(it) {
    if (!it) return go(ready().length ? 'save' : 'home');
    try { img = await loadImg(it.photo); } catch (e) { return toast(e.message); }
    cur = it; go('review');
    const past = mem.get('past', {});
    listOf('dBrand', past.brand || []); listOf('dFruit', [...(past.fruit || []), ...FRUIT, ...PLU.produce]); listOf('dCountry', [...(past.country || []), ...LANDS]); listOf('dPlace', past.place || []);
    const m = it.meta.date ? it.meta : { ...it.meta, date: mem.get('lastDate', {}).on === today() ? mem.get('lastDate', {}).v : today(), place: mem.get('lastPlace', '') };
    for (const f of FIELDS) F[f].value = m[f] || ''; F.organic.checked = !!m.organic;
    const left = todo().length;
    $('revTitle').textContent = it.status === 'todo' ? (left > 1 ? `${left} to review` : 'Last one') : 'Edit sticker';
    $('shFound').hidden = !it.poly; $('myLine').hidden = $('cropBusy').hidden = true; setPen(false); syncTools(); fitView(); touched.clear(); auto = { fruit: F.fruit.value, variety: F.variety.value }; lastBox = 'brand'; showWords(it); name(); lent = {}; showMatch(it); if (!it.checked && !it.failed) reading('Reading the sticker…'); toil();
  }

  // Works through the queue in the background, current sticker first: a finer outline, then the print on it.
  let toiling = false;
  async function toil() {
    if (toiling) return; toiling = true;
    try {
      await prepare();
      for (let it; (it = [cur, ...todo(), ...(working ? [] : ready().filter(q => q.status === 'ready'))].find(q => q && !q.checked && !q.failed));) {
        if (cur === it) reading('Reading the sticker…');
        try {
          const pic = cur === it ? img : await loadImg(it.photo);
          await inTurn(() => sharpen(it, pic));
          const r = await inTurn(() => Reader.read(pic, it, { codes: mem.get('codes', {}), brands: mem.get('past', {}).brand || [] }));
          it.checked = true; it.words = r.words; fill(it, r); standUp(it, r.angle);
          if (it.status === 'ready' && !it.key && cur !== it) Collection.assign(it, Collection.best(lookOf(it, pic), it)); // kept before it had been read
          if (cur === it) { showWords(it); showMatch(it); }
          if (!cur && document.body.dataset.at === 'save' && !working) drawSave();
          if (queue.includes(it)) await Store.put(cur === it ? { ...it, meta: { ...it.meta, ...readMeta() } } : it);
        } catch (e) { console.error(e); it.failed = true; if (cur === it) reading('I couldn’t read this one. Please type the details.'); }
      }
    } catch (e) { console.error(e); if (cur) reading('The reader didn’t load, so please type the details.'); }
    toiling = false;
  }
  const reading = t => { $('reading').hidden = !t; $('reading').textContent = t || ''; };

  // Looks again at one sticker close up, for a finer outline than the whole-sheet photo gave.
  async function sharpen(it, pic) {
    if (it.sharp || !it.poly) return;
    const o = await Outline.fit(pic, it.poly, it.id, { least: .82 }); it.sharp = true;
    if (!o || it.redrawn) return;
    it.poly = o.poly; it.start.rect = Detect.rectAt(o.poly, it.start.rect.angle);
    if (!it.manual) { it.rect = Detect.rectAt(Render.offset(it.poly, it.edge), it.rect.angle); if (cur === it && !pen) { syncTools(); fitView(); } } else if (cur === it && !pen) drawCrop();
  }

  // Puts what was read into boxes the person hasn't filled in.
  function fill(it, r) {
    const m = { brand: r.brand, fruit: r.fruit, variety: r.variety, plu: r.plu, country: r.country };
    for (const [k, v] of Object.entries(m)) { if (!v) continue; if (cur === it) { if (!F[k].value && !touched.has(k)) F[k].value = v; } else it.meta[k] ||= v; }
    if (r.organic) { if (cur === it) { if (!touched.has('organic')) F.organic.checked = true; } else if (it.meta.plu === r.plu || !it.meta.plu) it.meta.organic = true; }
    if (cur === it) name();
  }
  // Turns the sticker so its print reads the right way up, unless it has already been adjusted.
  function standUp(it, angle) {
    if (angle == null || it.adjusted || it.manual) return;
    if (Math.abs(angle) < .3 * deg) return;
    const a = it.rect.angle + angle; it.rect = Detect.rectAt(it.poly || corners(it.rect), a); it.turn = a; it.start.rect = { ...it.rect };
    if (cur === it && !pen) { syncTools(); fitView(); }
  }
  let lastBox = 'brand'; const touched = new Set();
  function showWords(it) {
    const ws = (it.words || []).slice(0, 12); $('chips').hidden = !ws.length;
    reading(ws.length ? 'I read this on the sticker. Please check it. Tap a word to put it in a box.' : it.checked ? 'I couldn’t read any print on this one.' : '');
    $('chips').replaceChildren(...ws.map(w => { const b = document.createElement('button'); b.type = 'button'; b.textContent = w; b.onclick = () => { F[lastBox].value = w; touched.add(lastBox); if (lastBox === 'plu') number(); name(); toast(`Put in ${F[lastBox].closest('label').firstChild.textContent}. Tap another box first to put words there.`, 3000); }; return b; }));
  }
  // Looks up a typed number, and sets Organic from a leading 9.
  let auto = {};
  function number() {
    const v = F.plu.value.trim(), p = PLU.look(v); if (!p) return; const own = mem.get('codes', {})[p.base], fruit = own?.fruit || p.fruit;
    F.organic.checked = p.organic;
    if (fruit && (!F.fruit.value || F.fruit.value === auto.fruit)) { F.fruit.value = fruit; if (!F.variety.value || F.variety.value === auto.variety) F.variety.value = (own || p).variety || ''; }
    auto = { fruit: F.fruit.value, variety: F.variety.value };
  }

  let pen = false;
  // For redrawing, start zoomed out with room on every side.
  function setPen(on) {
    pen = on; $('redraw').setAttribute('aria-pressed', on); $('redraw').textContent = on ? 'Cancel' : 'Redraw outline'; $('zoom').hidden = !on; $('left').hidden = $('right').hidden = $('keep').parentElement.hidden = on;
    if (!on) return;
    $('myLine').hidden = true;
    const c = $('crop'), W = c.parentElement.clientWidth, H = Math.min(W * 1.1, innerHeight * .55), r = cur.rect;
    view = { W, H, z: Math.min(W / r.w, H / r.h) * .5, cx: r.cx, cy: r.cy, angle: r.angle };
    $('size').textContent = 'Draw a rough loop around the whole sticker. I’ll find its true edge.'; drawCrop();
  }
  const zoom = by => { const most = Math.min(view.W / cur.rect.w, view.H / cur.rect.h), least = Math.min(view.W, view.H) / Math.hypot(img.naturalWidth, img.naturalHeight); view.z = Math.max(Math.min(least, most * .5), Math.min(most * 1.5, view.z * by)); drawCrop(); };
  $('zOut').onclick = () => zoom(1 / 1.35); $('zIn').onclick = () => zoom(1.35);
  $('redraw').onclick = () => { if (pen) { setPen(false); changed(); } else setPen(true); };

  // The drawn loop is only a hint: the model looks again for the sticker that fits it.
  async function redraw(loop) {
    const it = cur, pic = img; setPen(false); $('cropBusy').hidden = false; changed();
    let o = null; try { await prepare(); o = await inTurn(() => Outline.fit(pic, loop, 'redraw', { loose: true })); } catch (e) { console.error(e); }
    $('cropBusy').hidden = true; if (!queue.includes(it)) return;
    recut(it, o ? o.poly : loop, o?.oval); if (cur !== it) return;
    if (o) { $('myLine').hidden = false; $('myLine').onclick = () => { $('myLine').hidden = true; if (cur === it) recut(it, loop); }; }
    else toast('I couldn’t find a clear edge there, so I cut along your line.');
  }
  function recut(it, poly, oval) {
    const angle = it.rect.angle, rect = Detect.rectAt(poly, angle);
    Object.assign(it, { poly, rect, shape: 'found', edge: 0, manual: false, adjusted: false, redrawn: true, sharp: true, oval: !!oval, turn: angle, checked: false, failed: false }); it.start = { rect: { ...rect }, shape: 'found', manual: false };
    if (cur === it) { match = null; keepLabel(); $('match').hidden = $('matchPick').hidden = true; $('shFound').hidden = false; changed(); toil(); } else Store.put(it).catch(() => { });
  }

  const readMeta = () => { const m = {}; for (const f of FIELDS) m[f] = F[f].value.trim(); m.organic = F.organic.checked; return m; };
  async function keepDraft() { if (!cur) return; cur.meta = readMeta(); const c = cur; cur = null; await Store.put(c).catch(e => toast(e.message)); }

  const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const fileName = (m, n) => clean(`${n ? Collection.tag(n) : 'FS-####'} ` + ([m.brand, m.fruit, m.variety, m.organic && 'Organic', m.plu, m.country].filter(Boolean).join(' ') || 'Unlabelled')).slice(0, 140) + '.png';
  const name = () => { $('fname').textContent = fileName(readMeta()).replace('####', 'number'); };
  $('meta').addEventListener('input', e => { touched.add(e.target.name); if (e.target.name === 'plu') number(); name(); });
  $('meta').addEventListener('focusin', e => { if (FIELDS.includes(e.target.name) && e.target.name !== 'date') lastBox = e.target.name; }); $('meta').addEventListener('submit', e => { e.preventDefault(); $('keep').click(); });

  function syncTools() {
    const t = Math.round((cur.turn - cur.rect.angle) / deg * 2) / 2;
    $('tilt').value = t; $('tiltOut').textContent = `${t > 0 ? '+' : ''}${t}°`;
    document.querySelectorAll('[name=shape]').forEach(r => r.checked = r.value === cur.shape);
    $('edgeRow').hidden = cur.shape !== 'found';
    $('edge').value = cur.edge / Math.min(cur.start.rect.w, cur.start.rect.h) * 100;
    $('size').textContent = cur.pxPerMm ? `${(cur.rect.w / cur.pxPerMm).toFixed(1)} × ${(cur.rect.h / cur.pxPerMm).toFixed(1)} mm` : '';
  }
  // Until the box is moved by hand, it hugs the outline at whatever angle is set.
  function hug() { if (!cur.manual && cur.poly) cur.rect = Detect.rectAt(Render.offset(cur.poly, cur.edge), cur.rect.angle); }
  const changed = () => { hug(); syncTools(); fitView(); };

  const turn = dir => { cur.turn -= dir * 90 * deg; const r = cur.rect; cur.rect = { ...r, w: r.h, h: r.w, angle: r.angle - dir * 90 * deg }; changed(); };
  for (const id of ['left', 'right', 'reset', 'tilt', 'edge']) $(id).addEventListener(id === 'tilt' || id === 'edge' ? 'input' : 'click', () => { if (pen) setPen(false); cur.adjusted = true; }, true);
  $('left').onclick = () => turn(-1); $('right').onclick = () => turn(1);
  $('tilt').oninput = e => { cur.rect.angle = cur.turn - e.target.value * deg; changed(); };
  $('edge').oninput = e => { cur.edge = e.target.value / 100 * Math.min(cur.start.rect.w, cur.start.rect.h); changed(); };
  document.querySelectorAll('[name=shape]').forEach(r => r.onchange = () => { cur.shape = r.value; syncTools(); drawCrop(); });
  $('reset').onclick = () => { Object.assign(cur, { rect: { ...cur.start.rect }, turn: cur.start.rect.angle, shape: cur.start.shape, manual: cur.start.manual, edge: 0 }); changed(); };

  function fitView() {
    const c = $('crop'), W = c.parentElement.clientWidth, H = Math.min(W * .8, innerHeight * .42), r = cur.rect;
    view = { W, H, z: Math.min((W - 72) / r.w, (H - 56) / r.h), cx: r.cx, cy: r.cy, angle: r.angle }; drawCrop();
  }
  const fromView = (x, y) => { const c = Math.cos(view.angle), s = Math.sin(view.angle), a = (x - view.W / 2) / view.z, b = (y - view.H / 2) / view.z; return [view.cx + a * c - b * s, view.cy + a * s + b * c]; };
  const toView = (x, y) => { const c = Math.cos(view.angle), s = Math.sin(view.angle), a = x - view.cx, b = y - view.cy; return [view.W / 2 + (a * c + b * s) * view.z, view.H / 2 + (-a * s + b * c) * view.z]; };

  let path = null;
  function drawCrop() {
    const c = $('crop'), dpr = Math.min(3, devicePixelRatio || 1), { W, H, z } = view, r = cur.rect;
    c.width = W * dpr; c.height = H * dpr; c.style.height = H + 'px';
    const g = c.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#efe9da'; g.fillRect(0, 0, W, H);
    g.save(); g.translate(W / 2, H / 2); g.scale(z, z); g.rotate(-view.angle); g.translate(-view.cx, -view.cy); g.drawImage(img, 0, 0); g.restore();
    if (pen) { 
      if (cur.poly && !path) { Render.tracePoly(g, cur.poly.map(p => toView(...p))); g.setLineDash([6, 5]); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); g.strokeStyle = '#1550c4'; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); }
      if (path) { g.beginPath(); path.forEach(p => g.lineTo(...toView(...p))); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(); g.strokeStyle = '#d8301f'; g.lineWidth = 3; g.stroke(); } return; }
    g.fillStyle = '#ffffffb0'; g.fillRect(0, 0, W, H);
    const [mx, my] = toView(r.cx, r.cy), x = mx - r.w * z / 2, y = my - r.h * z / 2, w = r.w * z, h = r.h * z;
    g.save(); g.translate(x, y); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); Render.drawCrop(g, img, cur, z); g.restore();
    g.strokeStyle = '#23170c'; g.lineWidth = 1.5; g.strokeRect(x, y, w, h);
    g.fillStyle = '#d8301f'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    for (const [i, j] of HANDLES) { g.beginPath(); g.arc(x + w * (i + 1) / 2, y + h * (j + 1) / 2, i && j ? 9 : 7, 0, TAU); g.fill(); g.stroke(); }
  }
  const HANDLES = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
  {
    const c = $('crop'); let d = null; c.classList.add('grab');
    const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.addEventListener('pointerdown', e => {
      if (!cur || d) return;
      if (pen) { path = [fromView(...at(e))]; d = { pen: true }; c.setPointerCapture(e.pointerId); return; }
      const [x, y] = at(e), r = cur.rect, [mx, my] = toView(r.cx, r.cy), w = r.w * view.z / 2, h = r.h * view.z / 2;
      let hit = null, near = 30;
      for (const q of HANDLES) { const l = Math.hypot(mx + q[0] * w - x, my + q[1] * h - y); if (l < near) { near = l; hit = q; } }
      if (!hit && (Math.abs(x - mx) > w || Math.abs(y - my) > h)) return;
      d = { x, y, r: { ...r }, hit }; c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      if (!d || !cur) return;
      if (d.pen) { path.push(fromView(...at(e))); drawCrop(); return; }
      const [x, y] = at(e), dx = (x - d.x) / view.z, dy = (y - d.y) / view.z, r = d.r; let u, v, w = r.w, h = r.h;
      if (Math.hypot(x - d.x, y - d.y) < 3 && !d.moved) return; d.moved = true;
      if (d.hit) {
        const min = 16 / view.z, [i, j] = d.hit;
        if (i) w = Math.max(min, r.w + i * dx); if (j) h = Math.max(min, r.h + j * dy);
        u = i * (w - r.w) / 2; v = j * (h - r.h) / 2; // the opposite side stays put
      } else { u = dx; v = dy; }
      const co = Math.cos(r.angle), s = Math.sin(r.angle);
      cur.rect = { ...r, w, h, cx: r.cx + u * co - v * s, cy: r.cy + u * s + v * co }; cur.manual = cur.adjusted = true; syncTools(); drawCrop();
    });
    const end = () => {
      if (d?.pen) {
        const o = drawn(path, 14 / view.z); d = path = null; if (!cur) return;
        if (o) redraw(o.poly); else drawCrop(); return;
      }
      if (d) { const m = d.moved; d = null; if (cur && m) fitView(); } };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  }

  $('keep').onclick = async () => {
    if (!cur) return;
    const it = cur, fresh = it.status === 'todo'; it.meta = readMeta(); if (it.checked || it.failed) decide(it, img); if (fresh) it.status = 'ready';
    try { await Store.put(it); } catch (e) { if (fresh) it.status = 'todo'; return toast(e.message); }
    const past = mem.get('past', {});
    for (const f of ['brand', 'fruit', 'country', 'place']) if (it.meta[f]) past[f] = [it.meta[f], ...(past[f] || []).filter(v => v !== it.meta[f])].slice(0, 40);
    mem.set('past', past);
    // Remember codes the built-in list doesn't have, or has differently.
    const p = PLU.look(it.meta.plu); if (p && it.meta.fruit && it.meta.fruit !== p.fruit) { const codes = mem.get('codes', {}); codes[p.base] = { fruit: it.meta.fruit, variety: it.meta.variety }; mem.set('codes', codes); }
    if (fresh) { mem.set('lastDate', { on: today(), v: it.meta.date }); mem.set('lastPlace', it.meta.place); }
    cur = null; review(fresh ? todo()[0] : null);
  };
  let armed = 0;
  $('bin').onclick = async () => {
    if (Date.now() - armed > 4000) { armed = Date.now(); return toast('Tap Discard again to remove this sticker.', 4000); }
    armed = 0; const it = cur; cur = null; await Store.remove(it.id).catch(() => { }); queue = queue.filter(q => q !== it); review(todo()[0]);
  };

  // ---------- Have I got this one already? ----------
  const looks = new WeakMap(); // full fingerprints, which are too big to be worth storing
  function lookOf(it, pic) {
    const as = JSON.stringify([it.rect, it.shape, it.edge, it.poly?.length]), old = looks.get(it); if (old?.as === as) return old.look;
    const look = Print.take(pic, it); looks.set(it, { as, look }); it.print = look.text; it.shape2 = look.shape; return look;
  }
  function keepLabel() {
    const copy = match && document.querySelector('[name=same]:checked')?.value === 'copy';
    $('keep').textContent = copy ? `Keep as copy ${match.count + 1} of ${match.id}` : cur.status === 'todo' && todo().length > 1 ? 'Keep and go on' : 'Keep';
  }
  let match = null, lent = {}; // the design being suggested, and details borrowed from it
  function showMatch(it, choice) { suggest(it, choice); keepLabel(); }
  function suggest(it, choice) {
    match = null; $('match').hidden = $('matchPick').hidden = true; if (!it.checked && !it.failed && !choice) return;
    const list = Collection.rank(lookOf(it, img), { ...it, meta: readMeta() }); $('matchPick').hidden = !list.length; if (!list.length) return;
    const own = it.want && list.find(g => g.key === it.want), top = choice ? { ...choice, score: 1 } : own || list[0]; if (!own && !choice && top.score < Collection.MAYBE) return;
    match = top; const yes = choice || own || !it.want && top.score >= Collection.SURE;
    $('matchText').textContent = choice || own ? `Marked as another copy of ${top.id}.` : yes ? `You already have this one. If you scanned the same sticker twice, tap Discard.` : 'Is this one you already have?';
    $('matchId').textContent = `${top.id}, ${top.count === 1 ? '1 copy' : top.count + ' copies'} so far: ${top.label}`;
    $('matchNew').src = Render.finished(img, it, { bar: false, max: 360 }).toDataURL('image/jpeg', .85); $('matchOld').removeAttribute('src'); Collection.thumb(top.list[0]).then(u => { if (match === top && u) $('matchOld').src = u; }).catch(() => { });
    document.querySelectorAll('[name=same]').forEach(r => r.checked = (r.value === 'copy') === !!yes); $('match').hidden = false; borrow(yes);
  }
  // A copy can take any details the reader missed from the design it matches.
  function borrow(on) {
    for (const [k, v] of Object.entries(lent)) if (k === 'organic' ? F.organic.checked : F[k].value === v) { if (k === 'organic') F.organic.checked = false; else F[k].value = ''; } lent = {};
    if (on && match) { for (const k of ['brand', 'fruit', 'variety', 'plu', 'country']) if (!F[k].value && match.meta[k] && !touched.has(k)) lent[k] = F[k].value = match.meta[k]; if (match.meta.organic && !F.organic.checked && !touched.has('organic')) lent.organic = F.organic.checked = true; } name();
  }
  document.querySelectorAll('[name=same]').forEach(r => r.onchange = () => { cur.want = r.value === 'copy' ? match.key : 'new'; borrow(r.value === 'copy'); keepLabel(); });
  $('matchPick').onclick = () => { const it = cur; pick('Which design is it?', Collection.rank(lookOf(it, img), { ...it, meta: readMeta() }), g => { if (cur !== it) return; it.want = g.key; showMatch(it, g); }); };
  // Files a sticker under its design. Without a clear match or an answer from the person, it starts a new one.
  function decide(it, pic) {
    lookOf(it, pic); const same = match && document.querySelector('[name=same]:checked')?.value === 'copy';
    if (it.status !== 'sent') Collection.assign(it, same ? match : null);
  }
  // Stickers finished before designs existed, or matched before this phone knew the whole collection.
  async function sortReady({ synced, every } = {}) {
    for (const it of ready()) {
      if (it === cur || it.status === 'sent' || it.key && (!synced || it.want || it.settled) || !it.checked && !it.failed && !every) continue;
      const pic = await loadImg(it.photo), look = lookOf(it, pic), g = Collection.best(look, it, synced) || !it.key && Collection.best(look, it); if (g || !it.key) Collection.assign(it, g); it.settled = !!synced; await Store.put(it).catch(() => { });
    }
  }

  // ---------- The collection ----------
  const finds = (g, t) => { const all = Reader.plain([g.id, g.label, ...g.list.map(r => [r.name, r.number && Collection.tag(r.number), r.number && `FS-${String(r.number).padStart(4, '0')}`, r.meta?.place, r.meta?.tags, r.meta?.notes, ...(r.words || [])].join(' '))].join(' ')); return t.split(/\s+/).every(w => all.includes(Reader.plain(w))); };
  function fillList(ul, gs, tap, none) {
    ul.replaceChildren(...gs.map(g => {
      const li = document.createElement('li'), b = document.createElement('button'), im = new Image(), s = document.createElement('span'), i = document.createElement('small'), n = document.createElement('b');
      im.alt = ''; s.textContent = g.label; i.textContent = g.id || 'Not sorted yet'; s.append(i); n.textContent = `×${g.count}`; n.setAttribute('aria-label', many(g.count, 'sticker')); b.append(im, s, n); b.onclick = () => tap(g); li.append(b); im.job = g.list[0]; seen.observe(im); return li;
    })); if (!gs.length) { const li = document.createElement('li'); li.textContent = none; ul.append(li); }
  }
  // Pictures load only once they scroll into view.
  const seen = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; seen.unobserve(e.target); Collection.thumb(e.target.job).then(u => { if (u) e.target.src = u; }).catch(() => { }); }), { rootMargin: '300px' });

  function drawCollection() {
    const gs = Collection.groups(), t = $('colSearch').value.trim(), most = document.querySelector('[name=sort]:checked').value === 'most', ac = $('colAccount'); ac.replaceChildren();
    $('colCount').textContent = gs.length ? `${tally(gs)}.` : 'Nothing here yet. Scan a sticker to start.'; $('colFind').hidden = $('colSort').hidden = gs.length < 2;
    if (Drive.ready) {
      ac.append(Drive.signedIn ? `Signed in to Google${Drive.name ? ` as ${Drive.name}` : ''}. ` : Drive.known ? 'This is the list this phone remembers. ' : 'Sign in to keep your collection in your own Google Drive. ');
      const b = document.createElement('button'); b.className = 'link'; b.textContent = Drive.signedIn ? 'Update from Drive' : Drive.known ? 'Sign in to update it' : 'Sign in with Google'; b.onclick = () => Drive.signedIn ? refresh() : Drive.signIn('collection'); ac.append(b);
    }
    const stamp = g => Math.max(...g.list.map(r => r.at || r.order || 0));
    fillList($('colList'), gs.filter(g => !t || finds(g, t)).sort((a, b) => (most ? b.count - a.count : 0) || stamp(b) - stamp(a) || b.design - a.design), showDesign, gs.length ? 'No match. Try another word.' : '');
  }
  $('colSearch').oninput = drawCollection; document.querySelectorAll('[name=sort]').forEach(r => r.onchange = drawCollection);
  const redrawAt = () => { const at = document.body.dataset.at; if (at === 'home') drawHome(); else if (at === 'collection') drawCollection(); else if (at === 'save' && !working) drawSave(); };

  async function refresh(quiet) {
    try {
      const sorted = await Collection.sync(t => { if (!cur) toast(t); }); await sortReady({ synced: true }); if (cur && !$('review').hidden) { if (!cur.want && $('match').hidden) showMatch(cur); } redrawAt();
      if (sorted || !quiet || !Drive.charted) await Drive.writeDesigns(sheetGroups()); if (!quiet) toast('Your collection is up to date.');
    } catch (e) { redrawAt(); if (!quiet) toast(e.message); else console.error(e); }
  }
  const filedOnly = g => g.key && g.list.some(r => r.number && r.uid);
  const sheetGroups = () => Collection.groups().filter(filedOnly).map(g => { const list = g.list.filter(r => r.uid).map(r => ({ ...r, tag: Collection.tag(r.number, r.name) })); return { ...g, list, count: list.length }; });

  let shown = null;
  async function showDesign(g) {
    shown = g; $('dId').textContent = `${g.id || 'Not sorted yet'}, ${g.count === 1 ? '1 copy' : g.count + ' copies'}`; $('dText').textContent = g.label; $('dPic').removeAttribute('src'); $('dJoin').hidden = !g.key || Collection.groups().filter(q => q.key).length < 2;
    $('dCopies').replaceChildren(...g.list.map((r, i) => {
      const li = document.createElement('li'), t = document.createElement(r.link ? 'a' : 'span'), b = document.createElement('button'); if (r.link) { t.href = r.link; t.target = '_blank'; t.rel = 'noopener'; }
      t.textContent = [r.number ? Collection.tag(r.number, r.name) : `Copy ${i + 1}, not in Drive yet`, r.meta?.date, r.meta?.place].filter(Boolean).join(', '); b.className = 'link'; b.textContent = 'Not the same'; b.hidden = g.count < 2 || !g.key; b.onclick = () => fix([r], null, 'Moved to its own design'); li.append(t, b); return li;
    }));
    if (!$('design').open) $('design').showModal(); $('design').scrollTop = 0;
    const u = await Collection.thumb(g.list[0]).catch(() => ''); if (shown === g && u) $('dPic').src = u;
  }
  $('dClose').onclick = () => $('design').close();
  $('dJoin').onclick = () => { const g = shown; pick(`Which design is the same as ${g.id}?`, Collection.groups().filter(q => q.key && q.key !== g.key), to => fix(g.list, to, 'Joined')); };
  async function fix(list, to, said) {
    if (working) return toast('Still saving. One moment.'); if (list.some(r => !r.photo) && !Drive.signedIn) return Drive.signIn('collection');
    working = true; toast('Updating…', 60000);
    try { const d = await Collection.move(list, to); $('design').close(); toast(`${said}: ${Collection.id(d.design)}.`); if (Drive.signedIn && list.some(r => r.uid)) await Drive.writeDesigns(sheetGroups()); } catch (e) { toast(e.message); }
    working = false; drawCollection();
  }
  function pick(title, gs, then) {
    const draw = () => { const t = $('pickSearch').value.trim(); fillList($('pickList'), gs.filter(g => !t || finds(g, t)), g => { $('picker').close(); then(g); }, 'No match. Try another word.'); };
    $('pickTitle').textContent = title; $('pickSearch').value = ''; $('pickSearch').oninput = draw; $('picker').showModal(); draw(); $('picker').scrollTop = 0;
  }
  $('pickClose').onclick = () => $('picker').close();

  // ---------- 3. Saving ----------
  const describe = it => {
    const m = it.meta, mm = sizeOf(it);
    return [['Brand', m.brand], ['Fruit', m.fruit], ['Variety', m.variety], ['PLU number', m.plu], ['Grown in', m.country], ['Organic', m.organic && 'yes'], ['Date found', m.date], ['Where found', m.place], ['Tags', m.tags], ['Notes', m.notes], ['Size', mm && `${mm[0]} x ${mm[1]} mm`], ['Scanned', it.scanned], ['Design', Collection.id(it.design)], ['Text on sticker', (it.words || []).join(' / ')]]
      .filter(q => q[1]).map(q => q.join(': ')).join('\n');
  };
  const sizeOf = it => it.pxPerMm ? [it.rect.w, it.rect.h].map(v => +(v / it.pxPerMm).toFixed(1)) : null;
  async function finish(it, number) {
    const c = Render.finished(await loadImg(it.photo), it, { bar: $('bar').checked }), m = it.meta, file = fileName(m, number), description = describe(it);
    const blob = await Render.png(c, { title: file.replace(/\.png$/, ''), description, tags: ['fruit sticker', m.brand, m.fruit, m.variety, m.country, m.plu, ...(m.tags || '').split(',').map(t => t.trim())].filter(Boolean) });
    c.width = c.height = 0; // hands the memory back straight away on iPhones
    return { name: file, blob, description };
  }

  $('bar').checked = mem.get('bar', true); $('bar').onchange = () => { mem.set('bar', $('bar').checked); drawSave(); };
  let drawRun = 0;
  async function drawSave() {
    const run = ++drawRun, items = ready(), rows = [];
    $('hooray').hidden = items.length > 0 || !filed.length;
    $('saveTitle').textContent = items.length ? `${items.length} ready to save` : filed.length ? 'All saved' : 'Nothing to save';
    $('barRow').hidden = !items.some(i => i.pxPerMm);
    $('saveHint').textContent = !items.length ? '' : Drive.ready ? (Drive.signedIn ? '' : 'Google will ask you to sign in first. Your stickers stay safe on this phone.') : 'Google Drive isn’t set up yet. Tap a picture to see the finished version.';
    $('toDrive').hidden = !Drive.ready || !items.length; $('toPhone').hidden = !items.length; $('toDrive').disabled = $('toPhone').disabled = working;
    const ac = $('account'); ac.replaceChildren();
    if (Drive.folderLink) { const l = document.createElement('a'); l.href = Drive.folderLink; l.target = '_blank'; l.rel = 'noopener'; l.textContent = 'Open the collection in Google Drive'; ac.append(l, document.createElement('br')); }
    if (Drive.ready && Drive.known) { const b = document.createElement('button'); b.className = 'link'; b.textContent = 'Use a different Google account'; b.onclick = async () => { if (working) return; await Collection.clear(); Drive.signOut(); Drive.signIn('save', true); }; ac.append(b); }
    for (const it of items) {
      const li = document.createElement('li'), p = document.createElement('button'), im = new Image(), d = document.createElement('div'), s = document.createElement('small'), e = document.createElement('button');
      p.className = 'pic'; p.setAttribute('aria-label', 'See the finished picture'); im.alt = ''; p.append(im); p.onclick = () => look(it);
      d.textContent = fileName(it.meta).replace('FS-#### ', '').replace(/\.png$/, ''); s.textContent = it.note || [it.key && `${Collection.id(it.design)}, copy ${Collection.copyOf(it)}`, sizeOf(it) && sizeOf(it).join(' × ') + ' mm'].filter(Boolean).join(' · '); s.className = it.note ? (it.bad ? 'bad' : 'good') : ''; d.append(s);
      e.className = 'edit'; e.textContent = 'Edit'; e.hidden = it.status === 'sent'; e.onclick = () => { if (!working) review(it); };
      li.append(p, d, e); rows.push([it, im]); $('list').append(li); li.dataset.run = run;
    }
    for (const f of filed) {
      const li = document.createElement('li'), d = document.createElement('div'), s = document.createElement('small'); li.dataset.run = run; s.className = 'good'; s.textContent = 'Saved';
      if (f.link) { const a = document.createElement('a'); a.href = f.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = f.name; d.append(a); } else d.textContent = f.name;
      d.append(s); li.append(d); $('list').append(li);
    }
    for (const li of [...$('list').children]) if (+li.dataset.run !== run) li.remove();
    for (const [it, im] of rows) { if (run !== drawRun) return; try { im.src = Render.finished(await loadImg(it.photo), it, { bar: $('bar').checked, max: 220 }).toDataURL('image/jpeg', .8); } catch { } }
  }

  let lookUrl;
  async function look(it) {
    try {
      const f = await finish(it, 0); URL.revokeObjectURL(lookUrl); lookUrl = URL.createObjectURL(f.blob);
      $('lookImg').src = lookUrl; $('lookText').textContent = f.name.replace('####', 'number'); $('look').showModal();
    } catch (e) { toast(e.message); }
  }
  $('lookClose').onclick = () => $('look').close();

  async function saveAll() {
    if (working) return; if (toiling && ready().some(q => !q.checked && !q.failed)) return toast('Still reading the last few stickers. Try again in a moment.');
    if (!Drive.signedIn) return Drive.signIn('save');
    working = true; let failed = 0; drawSave();
    // Catch up with Drive first, so new stickers are matched against everything already saved.
    try { await Collection.sync(t => toast(t, 60000)); await sortReady({ synced: true, every: true }); }
    catch (e) { working = false; drawSave(); return toast(e instanceof Drive.SignIn ? 'Google needs you to sign in again. Tap Save to continue.' : e.message, 8000); }
    for (const it of ready()) {
      it.note = 'Saving…'; it.bad = false; drawSave();
      try {
        if (it.status !== 'sent') {
          for (const q of Collection.settle(it)) await Store.put(q).catch(() => { });
          const own = { key: it.key, design: it.design, print: it.print || '', shape: it.shape2 || 0 };
          it.done = await Drive.savePicture(it.id, Collection.nextSticker(), n => finish(it, n), Collection.props(own)); it.status = 'sent'; await Store.put(it).catch(() => { });
          if (!it.done.old) await Collection.add({ ...own, id: it.done.id, uid: it.id, link: it.done.link, name: it.done.name, number: it.done.number, meta: { ...it.meta, scanned: it.scanned }, words: it.words || [], description: it.done.description, at: Date.now(), thumb: await Collection.thumb(it).catch(() => '') });
        }
        const m = it.meta, mm = sizeOf(it) || ['', ''];
        await Drive.addRow([Collection.tag(it.done.number, it.done.name), it.done.name, m.brand, m.fruit, m.variety, m.plu, m.country, m.organic ? 'Yes' : '', m.date, m.place, m.tags, m.notes, ...mm, it.scanned, it.done.link || '', (it.words || []).join(' / ')].map(v => v ?? ''));
        filed.push(it.done); queue = queue.filter(q => q !== it); await Store.remove(it.id).catch(() => { });
      } catch (e) {
        if (e instanceof Drive.SignIn) { it.note = ''; working = false; drawSave(); return toast('Google needs you to sign in again. Tap Save to continue.'); }
        failed++; it.bad = true; it.note = (it.status === 'sent' ? 'Picture saved, but not in the index yet. ' : 'Not saved. ') + e.message;
        if (e.setup || failed > 1) break;
      }
    }
    if (filed.length) try { await Drive.writeDesigns(sheetGroups()); } catch (e) { console.error(e); }
    working = false; drawSave(); toast(failed ? 'Some stickers weren’t saved. Tap Save to try again.' : 'Saved to Google Drive.');
  }
  $('toDrive').onclick = saveAll;

  // Pictures are made first and saved on a second tap, because iPhones only open the share sheet straight after a tap.
  let pack = [];
  $('toPhone').onclick = async () => {
    if (working) return;
    if (toiling && ready().some(q => !q.checked && !q.failed)) return toast('Still reading the last few stickers. Try again in a moment.');
    const b = $('toPhone'), items = ready(); b.disabled = true; b.textContent = 'Preparing…'; dropPack();
    try {
      for (const it of items) {
        if (!it.localNumber) { it.localNumber = mem.get('localNumber', 0) + 1; mem.set('localNumber', it.localNumber); await Store.put(it).catch(() => { }); }
        const f = await finish(it, it.localNumber), file = new File([f.blob], f.name, { type: 'image/png' });
        const li = document.createElement('li'), im = new Image(), t = document.createElement('span'), s = document.createElement('button');
        const url = URL.createObjectURL(file); im.src = url; im.alt = t.textContent = f.name; s.className = 'edit'; s.textContent = 'Save'; s.setAttribute('aria-label', `Save ${f.name}`); s.onclick = () => keepFiles([file], s);
        li.append(im, t, s); $('phoneList').append(li); pack.push({ file, url });
      }
      $('phoneAll').hidden = pack.length < 2; $('phoneAll').textContent = `Save all ${pack.length} pictures`;
      $('phoneNote').textContent = ''; $('phone').showModal(); $('phone').scrollTop = 0;
    } catch (e) { dropPack(); toast(e.message); }
    b.disabled = working; b.textContent = 'Save to this phone';
  };
  const dropPack = () => { pack.forEach(p => URL.revokeObjectURL(p.url)); pack = []; $('phoneList').replaceChildren(); };
  $('phoneAll').onclick = () => keepFiles(pack.map(p => p.file), $('phoneAll'));
  $('phoneClose').onclick = () => $('phone').close(); $('phone').onclose = dropPack;

  // Share sheet first (Photos or Files). Without one, a plain download, with several pictures bundled into a single zip.
  async function keepFiles(files, button) {
    const note = $('phoneNote'); note.textContent = ''; button.disabled = true;
    try {
      if (navigator.canShare?.({ files })) { await navigator.share({ files }); note.textContent = 'Done. The stickers also stay in the app.'; return; }
      const one = files.length === 1 ? files[0] : new File([await Zip.make(files)], `Fruit stickers ${today()}.zip`, { type: 'application/zip' });
      if (window.saveFile) await window.saveFile(one);
      else { const a = document.createElement('a'), u = URL.createObjectURL(one); a.href = u; a.download = one.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
      note.textContent = files.length > 1 ? 'Sent to your phone as one zip file. Open it in the Files app, usually under Downloads, and tap it to see the pictures.' : 'Sent to your phone. If you didn’t choose a place, look in the Files app under Downloads.';
    } catch (e) {
      if (e.name !== 'AbortError' && e.code !== 'declined') note.textContent = 'That didn’t save. Press and hold a picture above, then choose Save to Photos.';
    } finally { button.disabled = false; }
  }

  addEventListener('resize', () => { if (cur) fitView(); else if (shot && !$('check').hidden) drawPhoto(); });

  // ---------- Start ----------
  (async () => {
    const back = Drive.ready && Drive.finishSignIn();
    queue = await Store.all().catch(() => []);
    for (const q of queue) { q.note = ''; q.bad = false; q.failed = false; }
    await Collection.open(ready);
    navigator.storage?.persist?.().catch(() => { });
    if (back?.error) { go(ready().length ? 'save' : 'home'); toast(back.error, 8000); }
    else if (back?.then === 'save') { go('save'); if (ready().length) saveAll(); }
    else if (back?.then === 'collection') { go('collection'); refresh(); }
    else { go('home'); if (Drive.ready && Drive.signedIn) refresh(true); else sortReady().then(redrawAt).catch(console.error); }
    if (window.STICKER_SAMPLE) { $('sample').hidden = false; $('sample').onclick = async () => { document.querySelector('[name=coin][value=penny]').checked = true; openPhoto(window.STICKER_SAMPLE); }; }
    else if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  })();
}
