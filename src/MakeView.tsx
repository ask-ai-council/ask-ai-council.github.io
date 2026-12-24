import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { nameOf } from './council';
import { Asked, Since } from './RunView';
import { build, fileName, fileUrl, makeDone, type Built, type MakeRun } from './make';

const Viewer = lazy(() => import('./Viewer'));
const mm = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en', { useGrouping: false });
const save = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); };

function Media({ run }: { run: MakeRun }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const path = run.output!.path!;
  const name = `${fileName(run.question)}.${path.split('.').pop()}`;
  useEffect(() => { fileUrl(path).then(setUrl, (e: Error) => setError(e.message)); }, [path]);
  if (error) return <p className="note">{error}</p>;
  return (
    <section className="made">
      <div className="frame">{url && (run.kind === 'image' ? <img src={url} alt={run.question} /> : <video src={url} controls playsInline />)}</div>
      <footer><span>{run.kind === 'video' ? 'Filmed in your browser from pictures' : 'Drawn'} by {run.output!.by}, free</span><button className="soft" onClick={() => fileUrl(path, name).then((u) => save(u, name), (e: Error) => setError(e.message))}>Download</button></footer>
    </section>
  );
}

function Part({ run }: { run: MakeRun }) {
  const [part, setPart] = useState<Built | null>(null);
  const [error, setError] = useState('');
  const o = run.output!;
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  // An old conversation can hold many parts. Each is built when it comes into view, not all at once.
  useEffect(() => { const w = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); w.disconnect(); } }, { rootMargin: '300px' }); w.observe(box.current!); return () => w.disconnect(); }, []);
  useEffect(() => { if (!seen) return; let on = true; build(o.code!).then((p) => on && setPart(p), (e: Error) => on && setError(e.message)); return () => { on = false; }; }, [o.code, seen]);
  const get = (b: Blob, ext: string) => { const u = URL.createObjectURL(b); save(u, `${fileName(o.name ?? 'part')}.${ext}`); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  return (
    <section className="made" ref={box}>
      <div className="frame">{part ? <Suspense fallback={<p className="quiet">Opening the 3D view</p>}><Viewer part={part} /></Suspense> : <p className="quiet">{error || 'Opening the 3D view'}</p>}</div>
      <div className="facts">
        <h3>{o.name}</h3>
        {part && <p>{part.size.map(mm).join(' × ')} mm overall, {mm(part.volume / 1000)} cm³</p>}
        {part && part.bodies > 1 && <p>In {part.bodies} separate bodies: SolidWorks opens it as a multibody part.</p>}
        {!!o.assumptions?.length && <><h4>Chosen for you: check these before you make the part</h4><ul>{o.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></>}
      </div>
      <footer>
        <span>Drag to turn, scroll to zoom</span>
        <button className="soft" disabled={!part} onClick={() => get(part!.stl, 'stl')}>STL for 3D printing</button>
        <button className="send" disabled={!part} onClick={() => get(part!.step, 'step')}>STEP for SolidWorks</button>
      </footer>
    </section>
  );
}

export function MakeView({ run, doing, note, canContinue, onContinue }: { run: MakeRun; doing: string; note?: string; canContinue: boolean; onContinue: () => void }) {
  const o = run.output;
  const done = makeDone(run);
  return (
    <article className="run">
      <Asked text={run.question} />
      {doing && <p className="deciding pulse" role="status">{doing}<Since key={doing.replace(/\d+/g, '')} /></p>}
      {done && (run.kind === 'part' ? <Part run={run} /> : <Media run={run} />)}
      {note && <p className="note" role="status">{note}</p>}
      {!done && !doing && <p className="resume">This is not finished. <button className="soft" disabled={!canContinue} onClick={onContinue}>Continue</button></p>}
      {o?.shots && (
        <details className="record">
          <summary>See how it was made</summary>
          <p className="by">{nameOf(o.briefBy!)} wrote {o.shots.length > 1 ? 'these prompts, one for each shot' : 'this prompt'}.</p>
          <ol className="prose">{o.shots.map((x, i) => <li key={i}>{x.prompt}</li>)}</ol>
        </details>
      )}
      {run.kind === 'part' && o?.brief && (
        <details className="record">
          <summary>See how it was made</summary>
          <p className="by">{nameOf(o.briefBy!)} wrote this specification{o.author && `, and ${nameOf(o.author)} modelled it${o.tries! > 1 ? ` in ${o.tries} attempts` : ''}`}.</p>
          {[...new Set(o.skipped?.map((x) => x.why))].map((w) => <p key={w} className="quiet">{w}</p>)}
          <pre className="spec">{o.brief}</pre>
          {o.code && <pre>{o.code}</pre>}
        </details>
      )}
    </article>
  );
}
