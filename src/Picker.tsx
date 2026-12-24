import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { SERVICES } from '../supabase/functions/council/services.ts';
import { SEATS, hue, makerOf, nameOf, serviceOf, type Member } from './council';

/** Choose the members of a team from every AI that is ready. */
export function Picker({ ready, seated, onToggle, onClose }: { ready: Member[]; seated: Member[]; onToggle: (m: Member) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [find, setFind] = useState('');
  useEffect(() => { box.current?.showModal(); }, []);
  const groups = new Map<string, Member[]>();
  for (const m of ready) {
    if (find && !`${m} ${nameOf(m)} ${makerOf(m)}`.toLowerCase().includes(find.toLowerCase().trim())) continue;
    const name = SERVICES[serviceOf(m)]?.name ?? 'Your own keys';
    groups.set(name, [...(groups.get(name) ?? []), m]);
  }
  return (
    <dialog ref={box} className="panel" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="pick-title">
      <div className="inner">
        <header><h2 id="pick-title">Choose your team</h2><button className="icon" onClick={() => box.current?.close()} aria-label="Close"><X size={20} /></button></header>
        <p className="help">{seated.length} of {SEATS} seats taken.</p>
        <input className="find" type="search" placeholder="Find an AI" aria-label="Find an AI" value={find} onChange={(e) => setFind(e.target.value)} />
        {[...groups].map(([name, list]) => (
          <section key={name}><h3>{name}</h3>
            <div className="picks">{list.map((m) => <button key={m} style={hue(m)} className="pick" aria-pressed={seated.includes(m)} disabled={!seated.includes(m) && seated.length >= SEATS} onClick={() => onToggle(m)}>{nameOf(m)}</button>)}</div>
          </section>
        ))}
        {!groups.size && <p className="help">No AI has this name.</p>}
      </div>
    </dialog>
  );
}
