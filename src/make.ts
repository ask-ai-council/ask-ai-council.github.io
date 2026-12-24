import type { Move } from './film';
import { CouncilError, call, supabase, type Member, type Run } from './council';

export type Kind = 'answer' | 'image' | 'video' | 'part';
export type Shape = 'square' | 'wide' | 'tall';
export interface Output {
  path?: string; by?: string; model?: string; shape?: Shape; shots?: { prompt: string; move: Move; path?: string }[];
  name?: string; brief?: string; briefBy?: Member; assumptions?: string[]; code?: string; author?: Member; tries?: number; built?: boolean;
  skipped?: { member: Member; why: string }[];
}
export interface Built { size: number[]; volume: number; vertices: number[]; normals: number[]; triangles: number[]; lines: number[]; step: Blob; stl: Blob }
export type MakeRun = Run & { kind: Kind; output: Output | null };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function store(path: string, file: Blob) {
  const { error } = await supabase.storage.from('council').upload(path, file, { contentType: file.type, upsert: true });
  if (error) throw new Error('The file was made but could not be saved. Press Continue to try again.');
}
/** Free picture service without a key. It accepts about one picture every 15 seconds. */
async function freePicture(prompt: string, shape: Shape, stopped: () => boolean, wait: () => void): Promise<Blob> {
  const [w, h] = shape === 'wide' ? [1280, 720] : shape === 'tall' ? [720, 1280] : [1024, 1024];
  for (let tries = 0; tries < 5 && !stopped(); tries++) {
    if (tries) { wait(); for (let i = 0; i < 16 && !stopped(); i++) await pause(1000); }
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&private=true&seed=${Math.floor(Math.random() * 1e6)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(90000), referrerPolicy: 'origin' }).catch(() => null);
    const file = res?.ok ? await res.blob() : null;
    if (file && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  }
  throw new Error(stopped() ? 'Stopped.' : 'The free picture service is busy. Wait a minute, then press Continue.');
}

export const makeDone = (r: MakeRun) => (r.kind === 'part' ? !!r.output?.built : !!r.output?.path);

const cache = new Map<string, Promise<Built>>();
export function build(code: string): Promise<Built> {
  const known = cache.get(code);
  if (known) return known;
  const made = new Promise<Built>((resolve, reject) => {
    const worker = new Worker(new URL('./cad.worker.ts', import.meta.url), { type: 'module' });
    const end = (f: () => void) => { clearTimeout(timer); worker.terminate(); f(); };
    const timer = setTimeout(() => end(() => reject(new Error('The model took too long to build. Simplify it.'))), 120000);
    worker.onmessage = ({ data }) => end(() => (data.ok ? resolve(data) : reject(data.engine ? new CouncilError('engine', data.error) : new Error(data.error))));
    worker.onerror = () => end(() => reject(new CouncilError('engine', 'The 3D engine could not start in this browser.')));
    worker.postMessage(code);
  });
  cache.set(code, made);
  made.catch(() => cache.delete(code));
  return made;
}

/** Runs a picture, video or part to the end. Every step is saved, so it can continue later. */
export async function runMake(start: MakeRun, opt: { shape: Shape; shots: number }, stopped: () => boolean, update: (r: MakeRun, doing: string) => void): Promise<MakeRun> {
  let run = start;
  const step = async (body: Record<string, unknown>, doing: string) => {
    update(run, doing);
    const { output } = await call<{ output: Output }>({ action: 'step', run: run.id, phase: 'make', ...body });
    run = { ...run, output };
  };
  if (run.kind === 'image' || run.kind === 'video') {
    if (!run.output?.shots) await step({ shape: run.kind === 'video' && opt.shape === 'square' ? 'wide' : opt.shape, shots: opt.shots }, run.kind === 'video' ? 'Writing the storyboard' : 'Writing the prompt');
    const n = run.output!.shots!.length;
    const user = (await supabase.auth.getSession()).data.session!.user.id;
    const keep = async (output: Output) => {
      const { error } = await supabase.from('ac_runs').update({ output }).eq('id', run.id).select();
      if (error) throw new Error(error.message);
      run = { ...run, output };
    };
    for (let i = 0; i < n; i++) {
      if (stopped()) return run;
      if (run.output!.shots![i].path) continue;
      const doing = n > 1 ? `Drawing shot ${i + 1} of ${n}` : 'Drawing the picture';
      await step({ shot: i }, doing);
      if (run.output!.shots![i].path) continue;
      const o = run.output!;
      const file = await freePicture(o.shots![i].prompt, o.shape!, stopped, () => update(run, `${doing}. The free service asks for a short wait`));
      const path = `${user}/${run.id}-${i}.${file.type.split('/')[1].replace('jpeg', 'jpg')}`;
      await store(path, file);
      await keep({ ...o, by: 'pollinations.ai', shots: o.shots!.map((x, k) => (k === i ? { ...x, path } : x)) });
    }
    if (stopped()) return run;
    const o = run.output!;
    if (run.kind === 'image') await keep({ ...o, path: o.shots![0].path });
    else {
      update(run, 'Filming');
      const pictures = await Promise.all(o.shots!.map(async (x) => ({ move: x.move, image: await createImageBitmap(await (await fetch(await fileUrl(x.path!))).blob()) })));
      const { film } = await import('./film');
      const movie = await film(pictures, o.shape === 'tall', (p) => update(run, `Filming, ${Math.round(p * 100)}%`));
      const path = `${user}/${run.id}.mp4`;
      await store(path, movie);
      await keep({ ...o, path });
    }
  }
  if (run.kind === 'part') {
    if (!run.output?.brief) await step({}, 'Writing the specification');
    if (stopped()) return run;
    if (!run.output?.code) await step({}, 'Modelling the part');
    for (;;) {
      if (stopped()) return run;
      update(run, 'Building the solid');
      try { await build(run.output!.code!); break; } catch (e) {
        if (e instanceof CouncilError) throw e;
        await step({ error: (e as Error).message }, 'Correcting the model');
      }
    }
    const output = { ...run.output!, built: true };
    const { error } = await supabase.from('ac_runs').update({ output }).eq('id', run.id).select();
    if (error) throw new Error(error.message);
    run = { ...run, output };
  }
  return run;
}

export async function fileUrl(path: string, download?: string): Promise<string> {
  const { data, error } = await supabase.storage.from('council').createSignedUrl(path, 3600, download ? { download } : undefined);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
export async function deleteFiles(conversation: string) {
  const { data } = await supabase.from('ac_runs').select('output').eq('conversation_id', conversation);
  const paths = ((data ?? []) as { output: Output | null }[]).flatMap((r) => [r.output?.path, ...(r.output?.shots ?? []).map((x) => x.path)].filter((x): x is string => !!x));
  if (paths.length) await supabase.storage.from('council').remove(paths);
}
export const fileName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'council';
