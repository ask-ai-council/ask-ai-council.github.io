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
    // The AIs often write a box as six numbers instead of two corners: both work here.
    const makeBox = (...a: unknown[]) => { const n = a.flat() as number[]; return cad.makeBox([n[0], n[1], n[2]], [n[3], n[4], n[5]]); };
    const lib: Record<string, unknown> = { ...(cad as unknown as Record<string, unknown>), makeBox };
    const shape = new Function(...NAMES, `"use strict";\n${msg.data}`)(...NAMES.map((n) => lib[n]));
    if (!shape || typeof shape.mesh !== 'function' || typeof shape.blobSTEP !== 'function') throw new Error('The code did not return a solid.');
    const volume = cad.measureVolume(shape);
    if (!(volume > 0.001)) throw new Error('The result has no volume.');
    const solids = [...cad.iterTopo(shape.wrapped, 'solid')].map((x) => cad.cast(x as never));
    if (!solids.length) throw new Error('The result is not a solid.');
    // Tells the AI which pieces are loose, so it can move exactly those.
    const loose = solids.length === 1 ? '' : solids.map((x) => { const b = x.boundingBox.bounds; return ['x', 'y', 'z'].map((k, i) => `${k} ${b[0][i].toFixed(1)} to ${b[1][i].toFixed(1)}`).join(', '); }).slice(0, 8).join('; ');
    const [min, max] = shape.boundingBox.bounds as [number[], number[]];
    const size = max.map((v, i) => v - min[i]);
    const span = Math.hypot(...size);
    const { vertices, normals, triangles } = shape.mesh({ tolerance: span / 1500, angularTolerance: 0.2 });
    const { lines } = shape.meshEdges({ tolerance: span / 1500, angularTolerance: 0.2 });
    self.postMessage({ ok: true, bodies: solids.length, loose, size, volume, vertices, normals, triangles, lines, step: await shape.blobSTEP(), stl: await shape.blobSTL({ tolerance: span / 3000, angularTolerance: 0.1, binary: true }) });
  } catch (e) {
    self.postMessage({ ok: false, engine: !ready, error: ready ? text(e) : 'The 3D engine could not be loaded. Check your connection and try again.' });
  }
};
