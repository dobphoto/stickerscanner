// Bundles files into one plain zip (no squeezing, since pictures are already small).
const Zip = (() => {
  const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = d => { let c = ~0; for (const b of d) c = table[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  // Each field is [bytes, value], written low byte first as zip files expect.
  const pack = fields => { const o = []; for (const [n, v] of fields) for (let i = 0; i < n; i++) o.push((v >>> (8 * i)) & 255); return Uint8Array.from(o); };

  async function make(files) {
    const t = new Date(), time = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, date = (t.getFullYear() - 1980) << 9 | (t.getMonth() + 1) << 5 | t.getDate();
    const body = [], list = []; let at = 0, listSize = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.arrayBuffer()), name = new TextEncoder().encode(f.name);
      const shared = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
      const head = pack([[4, 0x04034b50], ...shared]), entry = pack([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]);
      body.push(head, name, data); list.push(entry, name);
      at += head.length + name.length + data.length; listSize += entry.length + name.length;
    }
    return new Blob([...body, ...list, pack([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, listSize], [4, at], [2, 0]])], { type: 'application/zip' });
  }
  return { make, crc };
})();
