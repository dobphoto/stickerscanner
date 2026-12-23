// Google sign-in and Drive. The app may only see files it made itself (the drive.file permission).
const Drive = (() => {
  const cfg = window.STICKER_CONFIG, SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files', SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const HEAD = ['Number', 'File name', 'Brand', 'Fruit or vegetable', 'Variety', 'PLU number', 'Grown in', 'Organic', 'Date found', 'Where found', 'Tags', 'Notes', 'Width (mm)', 'Height (mm)', 'Scanned', 'Picture', 'Text on sticker'];
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } }, del: k => { try { localStorage.removeItem(k); } catch { } } };
  const home = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const token = () => { const t = ls.get('gtoken'); return t && t.until > Date.now() + 60e3 ? t.value : null; };

  class SignIn extends Error { }

  // Full-page sign-in instead of a pop-up, because Home Screen apps on iPhone handle pop-ups badly.
  function signIn(then, pick) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    ls.set('gstate', { state, then });
    const p = new URLSearchParams({ client_id: cfg.googleClientId, redirect_uri: home(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'true' });
    if (pick) p.set('prompt', 'select_account');
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
  }

  // Run once at start-up: picks up the answer Google put in the address.
  function finishSignIn() {
    if (!/[#&](access_token|error)=/.test(location.hash)) return null;
    const h = new URLSearchParams(location.hash.slice(1)), want = ls.get('gstate');
    history.replaceState(null, '', home()); ls.del('gstate');
    if (!want || h.get('state') !== want.state) return { error: 'That sign-in didn’t match this phone. Please try again.' };
    if (h.get('error')) return { error: h.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Google said: ' + h.get('error') };
    if (!(h.get('scope') || '').split(' ').includes(SCOPE)) return { error: 'Please tick the Google Drive box when signing in, so the app can save pictures.' };
    ls.set('gtoken', { value: h.get('access_token'), until: Date.now() + (+h.get('expires_in') || 3000) * 1000 });
    ls.set('gwas', true);
    return { then: want.then };
  }

  async function call(url, opt = {}, tries = 0) {
    const t = token(); if (!t) throw new SignIn('Please sign in again.');
    let r;
    try { r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + t, ...opt.headers } }); }
    catch { throw new Error('No connection to Google. Check the internet and try again.'); }
    if (r.status === 401) { ls.del('gtoken'); throw new SignIn('Please sign in again.'); }
    if (r.ok && opt.blob) return r.blob();
    const body = await r.json().catch(() => ({}));
    if (r.ok) return body;
    const why = body.error?.errors?.[0]?.reason || body.error?.status || '';
    if ((r.status === 429 || /rateLimit/i.test(why)) && tries < 4) {
      await new Promise(ok => setTimeout(ok, 1000 * 2 ** tries + Math.random() * 500)); return call(url, opt, tries + 1);
    }
    if (why === 'storageQuotaExceeded') throw new Error('This Google Drive is full.');
    // Google's own wording for this is long and technical, and trying other stickers can't help.
    if (why === 'accessNotConfigured' || body.error?.details?.some(d => d.reason === 'SERVICE_DISABLED')) {
      const off = new Error(`${url.startsWith(SHEETS) ? 'Google Sheets' : 'Google Drive'} isn’t turned on for this app yet.`); off.setup = true; throw off;
    }
    const e = new Error(body.error?.message || `Google returned an error (${r.status}).`); e.status = r.status; throw e;
  }
  const post = (url, data, method = 'POST') => call(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const find = (key, value, more = '') => call(`${API}?` + new URLSearchParams({
    q: `appProperties has { key='${key}' and value='${esc(value)}' } and trashed=false`, fields: 'files(id,name,webViewLink,appProperties)', spaces: 'drive', ...more })).then(r => r.files || []);

  let place = null; // { folder, link, sheet }
  async function prepare() {
    if (place) return place;
    let [folder] = await find('stickerRole', 'folder');
    if (!folder) folder = await post(`${API}?fields=id,webViewLink`, { name: cfg.folderName, mimeType: 'application/vnd.google-apps.folder', appProperties: { stickerRole: 'folder' }, description: 'Fruit stickers saved by the sticker scanner.' });
    let [sheet] = await find('stickerRole', 'index');
    if (!sheet) sheet = await post(`${API}?fields=id,webViewLink`, { name: 'Sticker index', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folder.id], appProperties: { stickerRole: 'index' } });
    ls.set('gfolder', folder.webViewLink);
    return place = { folder: folder.id, link: folder.webViewLink, sheet: sheet.id };
  }

  // Re-uses an earlier upload of the same sticker, so retrying never makes duplicates.
  async function savePicture(uid, number, make, props = {}) {
    const p = await prepare();
    const [old] = await find('stickerUid', uid);
    if (old) return { id: old.id, link: old.webViewLink, name: old.name, number: +old.appProperties.stickerNumber, old: true };
    const f = await make(number);
    const meta = { name: f.name, parents: [p.folder], description: f.description, contentHints: { indexableText: f.description }, appProperties: { stickerRole: 'picture', stickerUid: uid, stickerNumber: String(number), ...props } };
    const cut = 'sticker' + uid.replace(/\W/g, '');
    const body = new Blob([`--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${cut}\r\nContent-Type: image/png\r\n\r\n`, f.blob, `\r\n--${cut}--`]);
    const r = await call(`${UP}?uploadType=multipart&fields=id,name,webViewLink`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${cut}` }, body });
    return { id: r.id, link: r.webViewLink, name: r.name, number, description: f.description };
  }

  async function addRow(row) {
    const { sheet } = await prepare(), base = `${SHEETS}/${sheet}/values/`;
    const col = (await call(`${base}A:B`)).values || [];
    if (!col.length) await post(`${base}A1?valueInputOption=RAW`, { values: [HEAD] }, 'PUT');
    if (col.some(r => r[1] === row[1])) return;
    await post(`${base}A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: [row] });
  }

  // Whose Drive this is. Notices when a different person has signed in.
  async function who() {
    const { user = {} } = await call('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,permissionId)'), old = ls.get('gwho'), now = { name: user.displayName || user.emailAddress || '', id: user.permissionId };
    ls.set('gwho', now); const changed = !!old && old.id !== now.id; if (changed) { place = null; ls.del('gstats'); } return { ...now, changed };
  }
  // Every sticker picture this app has saved.
  async function pictures() {
    const out = []; let pageToken;
    do {
      const r = await call(`${API}?` + new URLSearchParams({ q: "appProperties has { key='stickerRole' and value='picture' } and trashed=false", fields: 'nextPageToken,files(id,name,description,createdTime,webViewLink,appProperties)', pageSize: 1000, spaces: 'drive', ...(pageToken && { pageToken }) }));
      out.push(...r.files || []); pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }
  const download = id => call(`${API}/${id}?alt=media`, { blob: true });
  const patch = (id, data) => post(`${API}/${id}?fields=id`, data, 'PATCH');

  // Brings the spreadsheet in line with the collection: the design and copy beside each sticker, and a "Designs" page with the counts.
  const DESIGNS = ['Design', 'Copies', 'Brand', 'Fruit or vegetable', 'Variety', 'PLU number', 'Grown in', 'Organic', 'First found', 'Last found', 'Stickers', 'Picture'];
  const letter = n => (n > 25 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
  async function writeDesigns(groups) {
    const { sheet } = await prepare(), base = `${SHEETS}/${sheet}`; let col = null; const rows = (await call(`${base}/values/A:ZZ`)).values || [];
    if (rows.length) {
      const want = new Map(groups.flatMap(g => g.list.map((r, i) => [r.name, [g.id, i + 1]]))), head = rows[0]; let at = head.indexOf('Design');
      const data = []; if (at < 0) { at = Math.max(...rows.map(r => r.length)); data.push({ range: `${letter(at)}1:${letter(at + 1)}1`, values: [['Design', 'Copy']] }); } // after any columns the person added
      rows.forEach((r, i) => { const w = i && want.get(r[1]); if (w && (r[at] !== w[0] || +r[at + 1] !== w[1])) data.push({ range: `${letter(at)}${i + 1}:${letter(at + 1)}${i + 1}`, values: [w] }); });
      if (data.length) await post(`${base}/values:batchUpdate`, { valueInputOption: 'RAW', data });
      col = { Design: at }; HEAD.forEach((h, i) => { col[h] = head.includes(h) ? head.indexOf(h) : i; });
    }
    const { sheets = [] } = await call(`${base}?fields=sheets.properties`);
    if (!sheets.some(s => s.properties.title === 'Designs')) await post(`${base}:batchUpdate`, { requests: [{ addSheet: { properties: { title: 'Designs', index: sheets.length, gridProperties: { rowCount: 2000, columnCount: 14, frozenRowCount: 1 } } } }] });
    const list = groups.slice().sort((a, b) => a.design - b.design).map(g => {
      const days = g.list.map(r => r.meta.date).filter(Boolean).sort(), m = g.meta;
      return [g.id, g.count, m.brand, m.fruit, m.variety, m.plu, m.country, m.organic ? 'Yes' : '', days[0] || '', days[days.length - 1] || '', g.list.map(r => r.tag).join(', '), g.list[0].link || ''].map(v => v ?? '');
    });
    await post(`${base}/values/Designs!A1?valueInputOption=RAW`, { values: [DESIGNS, ...list] }, 'PUT');
    await post(`${base}/values/Designs!A${list.length + 2}:L:clear`, {});
    // The charts are added once, to old and new spreadsheets alike, and then left alone.
    if (col && rows.length > 1) {
      if (!sheets.some(s => s.properties.title === Stats.TITLE)) await post(`${base}:batchUpdate`, { requests: Stats.requests(sheets[0].properties.title, col) });
      ls.set('gstats', true);
    }
  }

  function signOut() {
    const t = token(); place = null; ['gtoken', 'gfolder', 'gwas', 'gwho', 'gstats'].forEach(ls.del);
    if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST', mode: 'no-cors' }).catch(() => { });
  }

  return { SignIn, signIn, finishSignIn, savePicture, addRow, writeDesigns, who, pictures, download, patch, signOut, prepare, get name() { return ls.get('gwho')?.name || ''; }, get charted() { return !!ls.get('gstats'); }, get ready() { return !!cfg.googleClientId; }, get signedIn() { return !!token(); }, get known() { return !!ls.get('gwas'); }, get folderLink() { return ls.get('gfolder'); } };
})();
