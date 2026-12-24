import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { call, connect, direct, hue, invite, listInvites, makerOf, nameOf, uninvite, type Member, type Overview, type Settings } from './council';

const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function Account({ over, onCheck }: { over: Overview; onCheck: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const o = over.openrouter;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); } catch (e) { setError(say(e)); } setBusy(false); };
  return (
    <>
      <h3>My AI account</h3>
      <div className="account">
        <div><b>OpenRouter</b> <span className={o && !o.broken ? 'ok' : 'off'}>{!o ? 'Not connected' : o.broken ? 'Problem' : 'Connected'}</span></div>
        {o && !o.broken && <p>{o.quota ? `${o.quota.left} of ${o.quota.limit} free requests left today. ` : ''}{over.members.filter((m) => m.service === 'openrouter').length} free AIs available.</p>}
        {!o && <p>One free account, many AIs, your own daily limit. No bank card.</p>}
        <p>{o && !o.broken
          ? <button className="soft" disabled={busy} onClick={() => run(async () => { await call({ action: 'disconnect', service: 'openrouter' }); await onCheck(); })}>Disconnect</button>
          : <button className="send" disabled={busy} onClick={() => run(connect)}>{o ? 'Connect again' : 'Connect my AI'}</button>}</p>
        {error && <p className="warn">{error}</p>}
      </div>
      <p className="help">Your key is stored encrypted. This website never shows it, and only free models are used, so nothing is charged. Disconnecting erases it here. To cancel it at OpenRouter too, delete the key named AI COUNCIL on <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">your keys page</a>.</p>
    </>
  );
}

function Invitations() {
  const [list, setList] = useState<string[] | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const load = () => listInvites().then((x) => setList(x.map((i) => i.email)), (e) => setError(say(e)));
  useEffect(() => { load(); }, []);
  const change = async (f: () => Promise<void>) => { setError(''); try { await f(); await load(); } catch (e) { setError(say(e)); } };
  return (
    <>
      <h3>Invited people</h3>
      <p className="help">Each person uses their own AI account, never yours. Add the email address, then send them the address of this website. They create an account with that same email.</p>
      <form className="invite" onSubmit={(e) => { e.preventDefault(); change(async () => { await invite(email); setEmail(''); }); }}>
        <input type="email" required aria-label="Email to invite" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="soft">Invite</button>
      </form>
      {error && <p className="warn">{error}</p>}
      {list && !list.length && <p className="help">Nobody is invited yet.</p>}
      <ul className="guests">{list?.map((x) => <li key={x}><span>{x}</span><button className="text" onClick={() => change(() => uninvite(x))} aria-label={`Remove ${x}`}>Remove</button></li>)}</ul>
    </>
  );
}

export function SettingsPanel({ settings, over, onChange, onCheck, onClose }: {
  settings: Settings; over: Overview; onChange: (p: Partial<Settings>) => void; onCheck: () => Promise<void>; onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [models, setModels] = useState<Partial<Record<Member, string[] | string>>>({});
  const [checking, setChecking] = useState(false);
  const mine = over.members.filter((m) => direct(m.id)); // the administrator's own keys
  const nvidia = over.admin && !mine.find((m) => m.id === 'deepseek')?.connected;
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    mine.filter((m) => m.connected).forEach(({ id }) =>
      call<{ models: string[] }>({ action: 'models', member: id })
        .then((r) => setModels((x) => ({ ...x, [id]: r.models })), (e: Error) => setModels((x) => ({ ...x, [id]: e.message }))));
  }, [over]);

  return (
    <dialog ref={box} className="panel" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="set-title">
      <div className="inner">
        <header><h2 id="set-title">Settings</h2><button className="icon" onClick={() => box.current?.close()} aria-label="Close settings"><X size={20} /></button></header>
        <Account over={over} onCheck={onCheck} />

        <h3>Who finishes the answer</h3>
        <select aria-label="Who finishes the answer" value={settings.judge} onChange={(e) => onChange({ judge: e.target.value })}>
          <option value="auto">Automatic</option>
          {over.members.filter((m) => m.connected).map((m) => <option key={m.id} value={m.id}>{nameOf(m.id)}</option>)}
        </select>
        <p className="help">The coordinator of your team, or the one who decides a debate. In Automatic, the site chooses.</p>

        {over.admin && <Invitations />}

        {over.admin && <>
          <h3>Your own keys</h3>
          <p className="help">Only you can use these. They are stored in Supabase, under Edge Functions, Secrets. This website never sees them.</p>
          <ul className="links">
            {mine.map(({ id: m, model, connected, secret }) => {
              const got = models[m];
              const value = settings.models[m] ?? '';
              const options = Array.isArray(got) ? got : [];
              const broken = typeof got === 'string';
              return (
                <li key={m} className={m}>
                  <div><b className="who" style={hue(m)}>{nameOf(m)}</b> <small>{makerOf(m)}</small></div>
                  <span className={!connected || broken ? 'off' : 'ok'}>{!connected ? 'Not connected' : broken ? 'Problem' : got ? 'Connected' : 'Checking'}</span>
                  {connected ? (
                    <label>Model
                      <select value={value} onChange={(e) => { const next = { ...settings.models }; if (e.target.value) next[m] = e.target.value; else delete next[m]; onChange({ models: next }); }}>
                        <option value="">Standard ({model})</option>
                        {value && !options.includes(value) && <option value={value}>{value}</option>}
                        {options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                  ) : <p>Add a secret named <code>{secret}</code>{secret === 'NVIDIA_API_KEY' && ' (free, see below)'}.</p>}
                  {broken && <p className="warn">{got as string}</p>}
                </li>
              );
            })}
          </ul>
          <button className="soft" disabled={checking} onClick={async () => { setChecking(true); await onCheck(); setChecking(false); }}>{checking ? 'Checking' : 'Check connections'}</button>

          {nvidia && <>
            <h3>One free key for DeepSeek, GLM, Kimi and MiniMax</h3>
            <p className="help">1. Open <a href="https://build.nvidia.com/settings/api-keys" target="_blank" rel="noreferrer">build.nvidia.com</a>, create a free account (NVIDIA checks your phone number, no bank card) and press Generate API Key.<br />2. In <a href="https://supabase.com/dashboard/project/_/functions/secrets" target="_blank" rel="noreferrer">Supabase, Edge Functions, Secrets</a>, add it with the name <code>NVIDIA_API_KEY</code>.<br />3. Press Check connections here. All four join at once.</p>
          </>}

          <h3>Better free pictures</h3>
          <p className="help">Pictures and videos already work for free. For sharper ones without a watermark, open a free Cloudflare account (no card), then add two secrets in Supabase: <code>CLOUDFLARE_ACCOUNT_ID</code> and <code>CLOUDFLARE_API_TOKEN</code>, made with the Workers AI template.</p>
        </>}
      </div>
    </dialog>
  );
}
