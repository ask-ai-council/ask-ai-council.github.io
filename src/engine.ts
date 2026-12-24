import wasmUrl from 'replicad-opencascadejs/wasm?url';

/** The CAD engine is 7 MB. It is kept on this device, so it is downloaded once and not for every part. */
export async function engine(): Promise<ArrayBuffer> {
  const shelf = await caches.open('cad-engine').catch(() => null); // not offered in private windows of some browsers
  const kept = await shelf?.match(wasmUrl);
  if (kept) return kept.arrayBuffer();
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error('network');
  if (shelf) {
    for (const old of await shelf.keys()) await shelf.delete(old);
    await shelf.put(wasmUrl, res.clone()).catch(() => {}); // no space left: then it is downloaded again next time
  }
  return res.arrayBuffer();
}
