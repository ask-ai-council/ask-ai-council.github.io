import { CouncilError, call, supabase, type Member, type Run } from './council';

export type Kind = 'answer' | 'image' | 'video' | 'part';
export type Shape = 'square' | 'wide' | 'tall';
export interface Output {
  path?: string; by?: Member; model?: string; job?: string | null; seconds?: number;
  name?: string; brief?: string; briefBy?: Member; assumptions?: string[]; code?: string; author?: Member; tries?: number; built?: boolean;
  skipped?: { member: Member; why: string }[];
}
export interface Built { size: number[]; volume: number; vertices: number[]; normals: number[]; triangles: number[]; lines: number[]; step: Blob; stl: Blob }
export type MakeRun = Run & { kind: Kind; output: Output | null };

export const PRICE = 0.07; // US dollars per second of 720p video, Google's list price in December 2026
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

/** Runs a picture, video or part to the end. Paid steps are never repeated automatically. */
export async function runMake(start: MakeRun, opt: { shape: Shape; seconds: number }, stopped: () => boolean, update: (r: MakeRun, doing: string) => void): Promise<MakeRun> {
  let run = start;
  const step = async (body: Record<string, unknown>, doing: string, once = false) => {
    update(run, doing);
    const { output } = await call<{ output: Output }>({ action: 'step', run: run.id, phase: 'make', ...body }, once ? 9 : 0);
    run = { ...run, output };
  };
  if (run.kind === 'image') await step({ shape: opt.shape }, 'Drawing the picture', true);
  if (run.kind === 'video') {
    if (!run.output?.job) await step({ shape: opt.shape, seconds: opt.seconds }, 'Starting the video', true);
    while (!run.output?.path) {
      for (let i = 0; i < 8 && !stopped(); i++) await new Promise((r) => setTimeout(r, 1000));
      if (stopped()) return run;
      await step({}, 'Filming. This can take a few minutes');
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
  const paths = ((data ?? []) as { output: Output | null }[]).flatMap((r) => (r.output?.path ? [r.output.path] : []));
  if (paths.length) await supabase.storage.from('council').remove(paths);
}
export const fileName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'council';
