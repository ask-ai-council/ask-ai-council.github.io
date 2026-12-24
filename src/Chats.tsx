import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Conversation } from './council';

const DAY = 86400000;
const midnight = () => new Date().setHours(0, 0, 0, 0);
/** Which part of the list a conversation belongs to. */
const period = (at: string) => { const t = Date.parse(at), m = midnight(); return t >= m ? 'Today' : t >= m - DAY ? 'Yesterday' : t >= m - 7 * DAY ? 'Last 7 days' : t >= m - 30 * DAY ? 'Last 30 days' : 'Older'; };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Chats({ list, open, working, onOpen, onRemove }: { list: Conversation[]; open: string | null; working?: string; onOpen: (id: string) => void; onRemove: (id: string) => void }) {
  const [find, setFind] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!list.length) return <p className="quiet">Your conversations will be saved here.</p>;
  const wanted = list.filter((c) => !find.trim() || plain(c.title).includes(plain(find.trim())));
  const groups = new Map<string, Conversation[]>();
  for (const c of wanted) groups.set(period(c.updated_at), [...(groups.get(period(c.updated_at)) ?? []), c]);
  return (
    <>
      {list.length > 8 && <input className="seek" type="search" placeholder="Search" aria-label="Search your conversations" value={find} onChange={(e) => setFind(e.target.value)} />}
      {!wanted.length && <p className="quiet">No conversation has these words in its title.</p>}
      {[...groups].map(([name, chats]) => (
        <section key={name} aria-label={name}>
          <h2>{name}</h2>
          {chats.map((c) => (
            <div key={c.id} className={c.id === open ? 'chat on' : 'chat'}>
              {confirm === c.id ? (
                <div className="sure"><span>Delete it for good?</span><button autoFocus onClick={() => { setConfirm(null); onRemove(c.id); }}>Delete</button><button onClick={() => setConfirm(null)}>Keep</button></div>
              ) : (<>
                <button className="title" onClick={() => onOpen(c.id)} title={c.title} aria-current={c.id === open ? 'page' : undefined}>{c.title}</button>
                <button className="icon del" disabled={working === c.id} onClick={() => setConfirm(c.id)} aria-label={`Delete ${c.title}`}><Trash2 size={15} /></button>
              </>)}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
