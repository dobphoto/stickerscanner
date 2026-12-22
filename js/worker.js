// Runs the outline-finding model (MobileSAM) on the phone, off the main thread so the screen stays responsive.
let ort, enc, dec; const seen = new Map(), extra = new Map();
const ready = {};
self.onmessage = async ({ data: m }) => {
  try {
    if (m.do === 'load') {
      ort = await import(m.ort);
      ort.env.wasm.wasmBinary = m.wasm; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false };
      enc = await ort.InferenceSession.create(new Uint8Array(m.encoder), opt);
      dec = await ort.InferenceSession.create(new Uint8Array(m.decoder), opt);
      postMessage({ id: m.id });
    } else if (m.do === 'look') {
      const { px, w, h } = m, f = new Float32Array(w * h * 3);
      for (let i = 0, j = 0; i < px.length; i += 4) { f[j++] = px[i]; f[j++] = px[i + 1]; f[j++] = px[i + 2]; }
      const r = await enc.run({ input_image: new ort.Tensor('float32', f, [h, w, 3]) });
      seen.set(m.key, r.image_embeddings.data.slice()); r.image_embeddings.dispose?.();
      postMessage({ id: m.id });
    } else if (m.do === 'forget') { seen.delete(m.key); postMessage({ id: m.id }); }
    else if (m.do === 'add') {
      extra.set(m.name, await ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: ['wasm'], enableCpuMemArena: false })); postMessage({ id: m.id });
    } else if (m.do === 'run') {
      const s = extra.get(m.name), r = Object.values(await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', m.data, m.dims) }))[0], out = r.data.slice();
      postMessage({ id: m.id, data: out, dims: r.dims }, [out.buffer]);
    } else if (m.do === 'ask') {
      const T = (d, s) => new ort.Tensor('float32', Float32Array.from(d), s), n = m.labels.length;
      const r = await dec.run({
        image_embeddings: new ort.Tensor('float32', seen.get(m.key), [1, 256, 64, 64]), point_coords: T(m.points, [1, n, 2]), point_labels: T(m.labels, [1, n]),
        mask_input: new ort.Tensor('float32', new Float32Array(65536), [1, 1, 256, 256]), has_mask_input: T([0], [1]), orig_im_size: T([16, 16], [2]),
      }, ['iou_predictions', 'low_res_masks']);
      const masks = r.low_res_masks.data.slice(), scores = r.iou_predictions.data.slice();
      postMessage({ id: m.id, masks, scores }, [masks.buffer]);
    }
  } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
