// Builds a 3D part from code written by an AI. Runs apart from the page, without network or storage access.
import * as cad from 'replicad';
import opencascade from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';

const NAMES = ['draw', 'drawCircle', 'drawRectangle', 'drawRoundedRectangle', 'drawPolysides', 'drawEllipse', 'makeCylinder', 'makeBox', 'makeSphere'] as const;
const text = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'number' ? 'The CAD engine rejected an operation (impossible geometry).' : String(e));

self.onmessage = async (msg: MessageEvent<string>) => {
  let ready = false;
  try {
    const wasmBinary = await fetch(wasmUrl).then((r) => { if (!r.ok) throw new Error('network'); return r.arrayBuffer(); });
    cad.setOC(await opencascade({ wasmBinary } as never));
    ready = true;
    for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker'])
      Object.defineProperty(self, k, { value: undefined, configurable: false });
    if (/\bimport\b/.test(msg.data)) throw new Error('import is not allowed');
    const lib = cad as unknown as Record<string, unknown>;
    const shape = new Function(...NAMES, `"use strict";\n${msg.data}`)(...NAMES.map((n) => lib[n]));
    if (!shape || typeof shape.mesh !== 'function' || typeof shape.blobSTEP !== 'function') throw new Error('The code did not return a solid.');
    const volume = cad.measureVolume(shape);
    if (!(volume > 0.001)) throw new Error('The result has no volume.');
    const solids = [...cad.iterTopo(shape.wrapped, 'solid')].length;
    if (solids !== 1) throw new Error(`The result has ${solids} separate solids. It must be one connected solid.`);
    const [min, max] = shape.boundingBox.bounds as [number[], number[]];
    const size = max.map((v, i) => v - min[i]);
    const span = Math.hypot(...size);
    const { vertices, normals, triangles } = shape.mesh({ tolerance: span / 1500, angularTolerance: 0.2 });
    const { lines } = shape.meshEdges({ tolerance: span / 1500, angularTolerance: 0.2 });
    self.postMessage({ ok: true, size, volume, vertices, normals, triangles, lines, step: await shape.blobSTEP(), stl: await shape.blobSTL({ tolerance: span / 3000, angularTolerance: 0.1, binary: true }) });
  } catch (e) {
    self.postMessage({ ok: false, engine: !ready, error: ready ? text(e) : 'The 3D engine could not be loaded. Check your connection and try again.' });
  }
};
