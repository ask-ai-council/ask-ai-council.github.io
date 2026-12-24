import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CLOSED, SERVICES, type Service } from '../supabase/functions/council/services.ts';
import { call, connect, connectPuter, leavePuter, puterOn, testAIs, type Overview, type Member, type ServiceState, type Settings } from './council';

const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const WHY: Record<string, string> = { quota: 'Free limit used up', limit: 'Limit reached', busy: 'Busy', slow: 'Too slow', down: 'Not responding', empty: 'Sent no answer', no_credit: 'No credit', bad_key: 'Key refused', bad_model: 'Not offered', not_active: 'Not opened yet' };
const when = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? clock(iso) : `tomorrow ${clock(iso)}`; };
type AI = Overview['members'][number];
const word = (m: AI) => m.state === 'works' ? `Works${m.ms ? `, ${(m.ms / 1000).toFixed(1)} s` : ''}` : m.state === 'resting' ? `${WHY[m.why ?? ''] ?? 'Resting'}, until ${when(m.until!)}` : m.state === 'failed' ? WHY[m.why ?? ''] ?? 'Failed' : 'Not tested';

function Row({ id, s, st, ais, testing, onTest, onChange }: { id: string; s: Service; st: ServiceState; ais: AI[]; testing: boolean; onTest: (m: Member[]) => Promise<void>; onChange: () => Promise<void> }) {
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
  const always = (s.how === 'browser' || s.how === 'open') && id !== 'puter';
  const lent = !on && !always && st.state !== 'off'; // the administrator's own key, set in Supabase
  const status = st.state === 'problem' ? (st.problem === 'expired' ? 'Connect again' : 'Problem') : st.state === 'resting' ? `${WHY[st.why ?? ''] ?? 'Resting'}, until ${when(st.until!)}` : st.state === 'ready' ? 'Working' : st.state === 'untested' ? (testing ? 'Testing' : s.rare ? 'In reserve' : 'Not tested') : st.state === 'failed' ? WHY[st.why ?? ''] ?? 'Not working' : always ? 'Not available now' : 'Not connected';
  const facts = [st.models && `${st.works} of ${st.models} AI${st.models > 1 ? 's' : ''} working`, st.quota ? `${st.quota.left} of ${st.quota.limit} left today` : st.remaining != null && `${st.remaining} left`, st.today > 0 && `used ${st.today} time${st.today > 1 ? 's' : ''} today`].filter(Boolean).join(', ');
  return (
    <li className={`service ${st.state}`}>
      <div className="what"><b>{s.name}</b><p>{s.about}</p>{facts && <p className="facts-line">{facts}</p>}</div>
      <span className="state">{status}</span>
      <div className="do">
        {st.state !== 'off' && !s.rare && ais.length > 0 && <button className="text" disabled={testing || !!busy} onClick={() => onTest(ais.map((m) => m.id))}>{testing ? 'Testing' : 'Test'}</button>}
        {always || lent ? null : on ? <>
          {id !== 'puter' && <button className="text" disabled={!!busy} onClick={() => run('check', async () => { const r = await call<{ problem: string | null }>({ action: 'check', service: id }); if (r.problem) { await onChange(); throw new Error(r.problem); } })}>{busy === 'check' ? 'Checking' : 'Update list'}</button>}
          {st.problem && s.how === 'signin' && <button className="soft" disabled={!!busy} onClick={() => run('go', () => connect(id))}>Connect again</button>}
          <button className="soft" disabled={!!busy} onClick={() => run('off', () => (id === 'puter' ? leavePuter() : call({ action: 'disconnect', service: id })))}>{busy === 'off' ? 'Disconnecting' : 'Disconnect'}</button>
        </> : s.how === 'key'
          ? <button className="soft" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Add my key'}</button>
          : <button className="send" disabled={!!busy} onClick={() => run('go', () => (id === 'puter' ? connectPuter() : connect(id)))}>{busy ? 'Opening' : 'Connect'}</button>}
      </div>
      {ais.length > 0 && <details className="models"><summary>Show the AIs</summary><ul>{ais.map((m) => <li key={m.id} className={m.state}>{m.name}<span>{word(m)}</span></li>)}</ul></details>}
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
  ['No account needed', 'These answer everybody for free. Leave out confidential details.', (s, id) => (s.how === 'browser' || s.how === 'open') && id !== 'puter'],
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
  const mine = over.members.filter((m) => m.connected), works = mine.filter((m) => m.state === 'works').length;
  const [testing, setTesting] = useState<{ ids: Set<Member>; done: number } | null>(null);
  const gone = useRef(false);
  const test = async (ids: Member[]) => {
    if (testing || !ids.length) return;
    setTesting({ ids: new Set(ids), done: 0 });
    await testAIs(ids, (done) => { setTesting((t) => t && { ...t, done }); if (done % 6 === 0) void onCheck(); }, () => gone.current);
    await onCheck();
    setTesting(null);
  };
  const free = (m: AI) => SERVICES[m.service].cost === 'free' && !SERVICES[m.service].rare;
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  // A provider is never called working because of a guess: its AIs are asked, two at a time, until one answers.
  const next = over.services.filter((x) => x.state === 'untested' && SERVICES[x.id].cost === 'free' && !SERVICES[x.id].rare).flatMap((x) => mine.filter((m) => m.service === x.id && m.state === 'untested').slice(0, 2).map((m) => m.id));
  const tried = useRef(new Set<Member>());
  useEffect(() => {
    const now = next.filter((m) => !tried.current.has(m)); // each once, so a server problem cannot start a circle
    if (testing || !now.length) return;
    now.forEach((m) => tried.current.add(m));
    void test(now);
  }, [next.join(), testing]);
  const wanted = (id: string, s: Service) => !find || `${id} ${s.name} ${s.about}`.toLowerCase().includes(find.toLowerCase().trim());
  const order = { ready: 0, untested: 1, resting: 2, failed: 2, problem: 2, off: 3 };
  const list = (fits: (s: Service, id: string) => boolean) => Object.entries(SERVICES).filter(([id, s]) => fits(s, id) && wanted(id, s)).sort((a, b) => order[state(a[0]).state] - order[state(b[0]).state]);
  const rows = (all: [string, Service][]) => <ul className="services">{all.map(([id, s]) => { const ais = mine.filter((m) => m.service === id); return <Row key={id} id={id} s={s} st={state(id)} ais={ais} testing={!!testing && ais.some((m) => testing.ids.has(m.id))} onTest={test} onChange={onCheck} />; })}</ul>;
  return (
    <dialog ref={box} className="panel wide" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="acc-title">
      <div className="inner">
        <header><h2 id="acc-title">AI accounts</h2><button className="icon" onClick={() => box.current?.close()} aria-label="Close AI accounts"><X size={20} /></button></header>
        <p className="tally"><b>{works} AIs</b> from <b>{working.length} providers</b> answered a real test in the last two days. When one reaches its limit, the next one takes over.</p>
        <div className="tests"><button className="soft" disabled={!!testing} onClick={() => test(mine.filter((m) => free(m) && (m.state === 'untested' || (m.state === 'failed' && m.why !== 'bad_model'))).map((m) => m.id))}>{testing ? `Testing, ${testing.done} of ${testing.ids.size}` : 'Test all free AIs'}</button><span className="quiet">{mine.filter((m) => m.state === 'untested').length} not tested, {mine.filter((m) => m.state === 'resting' || m.state === 'failed').length} busy or not working now</span></div>
        <label className="spend"><input type="checkbox" checked={settings.spend} onChange={(e) => onSettings({ spend: e.target.checked })} /><span><b>Use my paid credit</b> Lets Automatic also use providers that charge your own account. Off means free AIs only.</span></label>
        <input className="find" type="search" placeholder="Find a provider" aria-label="Find a provider" value={find} onChange={(e) => setFind(e.target.value)} />
        {GROUPS.map(([name, help, fits]) => {
          // A provider that needs a key stays out of the way until it is connected or looked for.
          const show = list(fits).filter(([id, s]) => find || s.how !== 'key' || state(id).state !== 'off');
          return show.length > 0 && <section key={name}><h3>{name}</h3><p className="help">{help}</p>{rows(show)}</section>;
        })}
        {!find && <details className="more"><summary>More providers, only with your own key</summary>{GROUPS.slice(2).map(([name, help, fits]) => { const rest = list(fits).filter(([id]) => state(id).state === 'off'); return rest.length > 0 && <section key={name}><h3>{name}</h3><p className="help">{help}</p>{rows(rest)}</section>; })}</details>}
        {!find && <section><h3>Not possible</h3><ul className="closed">{CLOSED.map(([n, why]) => <li key={n}><b>{n}.</b> {why}</li>)}</ul></section>}
      </div>
    </dialog>
  );
}
