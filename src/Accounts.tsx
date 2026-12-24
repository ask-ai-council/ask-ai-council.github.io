import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CLOSED, SERVICES, type Service } from '../supabase/functions/council/services.ts';
import { call, connect, connectPuter, leavePuter, puterOn, type Overview, type ServiceState, type Settings } from './council';

const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const WHY: Record<string, string> = { quota: 'Free limit used up', no_credit: 'No credit in this account', bad_key: 'Refused the connection' };

function Row({ id, s, st, onChange }: { id: string; s: Service; st: ServiceState; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  const [account, setAccount] = useState('');
  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what); setError('');
    try { await f(); await onChange(); setOpen(false); setKey(''); } catch (e) { setError(say(e)); }
    setBusy('');
  };
  const on = id === 'puter' ? puterOn() : st.own;
  const always = s.how === 'browser' && id !== 'puter';
  const lent = !on && !always && st.state !== 'off'; // the administrator's own key, set in Supabase
  const status = st.state === 'problem' ? (st.problem === 'expired' ? 'Connect again' : 'Problem') : st.state === 'resting' ? `${WHY[st.why ?? ''] ?? 'Resting'}, until ${clock(st.until!)}` : st.state === 'ready' ? 'Ready' : 'Not connected';
  const facts = [st.models && `${st.models} AI${st.models > 1 ? 's' : ''}`, st.quota ? `${st.quota.left} of ${st.quota.limit} left today` : st.remaining != null && `${st.remaining} left`, st.today > 0 && `used ${st.today} time${st.today > 1 ? 's' : ''} today`].filter(Boolean).join(', ');
  return (
    <li className={`service ${st.state}`}>
      <div className="what"><b>{s.name}</b><p>{s.about}</p>{facts && <p className="facts-line">{facts}</p>}</div>
      <span className="state">{status}</span>
      <div className="do">
        {always || lent ? null : on ? <>
          {id !== 'puter' && <button className="text" disabled={!!busy} onClick={() => run('check', async () => { const r = await call<{ problem: string | null }>({ action: 'check', service: id }); if (r.problem) { await onChange(); throw new Error(r.problem); } })}>{busy === 'check' ? 'Checking' : 'Check'}</button>}
          {st.problem && s.how === 'signin' && <button className="soft" disabled={!!busy} onClick={() => run('go', () => connect(id))}>Connect again</button>}
          <button className="soft" disabled={!!busy} onClick={() => run('off', () => (id === 'puter' ? leavePuter() : call({ action: 'disconnect', service: id })))}>{busy === 'off' ? 'Disconnecting' : 'Disconnect'}</button>
        </> : s.how === 'key'
          ? <button className="soft" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Add my key'}</button>
          : <button className="send" disabled={!!busy} onClick={() => run('go', () => (id === 'puter' ? connectPuter() : connect(id)))}>{busy ? 'Opening' : 'Connect'}</button>}
      </div>
      {open && (
        <form className="keyform" onSubmit={(e) => { e.preventDefault(); run('key', () => call({ action: 'key', service: id, key, account })); }}>
          <p>{s.name} has no sign-in for other websites. <a href={s.page} target="_blank" rel="noreferrer">Open its page</a>, sign in, create a key, copy it and paste it here. We test it, then store it encrypted. Nobody can read it again, not even you.</p>
          {s.base.includes('ACCOUNT') && <label>Account ID<input required value={account} onChange={(e) => setAccount(e.target.value)} autoComplete="off" spellCheck={false} /></label>}
          <label>Key<input type="password" required value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /></label>
          <button className="send" disabled={!!busy}>{busy ? 'Testing the key' : 'Test and save'}</button>
        </form>
      )}
      {error && <p className="warn wide">{error}</p>}
    </li>
  );
}

const GROUPS: [string, string, (s: Service, id: string) => boolean][] = [
  ['Ready without an account', 'Your browser calls these directly, so the limit is your own. Leave out confidential details.', (s, id) => s.how === 'browser' && id !== 'puter'],
  ['Connect with one click', 'You sign in and approve on the provider’s own page. We never see your password.', (s, id) => s.how === 'signin' || id === 'puter'],
  ['Free with your own key', 'These providers offer no sign-in for other websites, so a key is the only official way.', (s) => s.how === 'key' && s.cost === 'free'],
  ['Your paid accounts', 'They use your own credit at the provider.', (s) => s.how === 'key' && s.cost === 'paid'],
];

/** The dashboard: every provider, whether it is connected, what is left, and how to connect it. */
export function Accounts({ over, settings, onSettings, onCheck, onClose }: { over: Overview; settings: Settings; onSettings: (p: Partial<Settings>) => void; onCheck: () => Promise<void>; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [find, setFind] = useState('');
  useEffect(() => { box.current?.showModal(); }, []);
  const state = (id: string) => over.services.find((x) => x.id === id)!;
  const working = over.services.filter((x) => x.state === 'ready');
  const wanted = (id: string, s: Service) => !find || `${id} ${s.name} ${s.about}`.toLowerCase().includes(find.toLowerCase().trim());
  const order = { ready: 0, resting: 1, problem: 1, off: 2 };
  return (
    <dialog ref={box} className="panel wide" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="acc-title">
      <div className="inner">
        <header><h2 id="acc-title">AI accounts</h2><button className="icon" onClick={() => box.current?.close()} aria-label="Close AI accounts"><X size={20} /></button></header>
        <p className="tally"><b>{over.members.filter((m) => m.connected).length} AIs</b> from <b>{working.length} providers</b> are ready for you. When one reaches its limit, the next one takes over.</p>
        <label className="spend"><input type="checkbox" checked={settings.spend} onChange={(e) => onSettings({ spend: e.target.checked })} /><span><b>Use my paid credit</b> Lets Automatic also use providers that charge your own account. Off means free AIs only.</span></label>
        <input className="find" type="search" placeholder="Find a provider" aria-label="Find a provider" value={find} onChange={(e) => setFind(e.target.value)} />
        {GROUPS.map(([name, help, fits]) => {
          const list = Object.entries(SERVICES).filter(([id, s]) => fits(s, id) && wanted(id, s)).sort((a, b) => order[state(a[0]).state] - order[state(b[0]).state]);
          return list.length > 0 && <section key={name}><h3>{name}</h3><p className="help">{help}</p><ul className="services">{list.map(([id, s]) => <Row key={id} id={id} s={s} st={state(id)} onChange={onCheck} />)}</ul></section>;
        })}
        {!find && <section><h3>Not possible</h3><ul className="closed">{CLOSED.map(([n, why]) => <li key={n}><b>{n}.</b> {why}</li>)}</ul></section>}
      </div>
    </dialog>
  );
}
