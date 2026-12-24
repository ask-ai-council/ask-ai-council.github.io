import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { MEMBERS, NAME, call, type Member, type Settings, type Status } from './council';

export function SettingsPanel({ settings, status, onChange, onCheck, onClose, makers }: {
  settings: Settings; status: Status | null; onChange: (p: Partial<Settings>) => void; onCheck: () => Promise<void>; onClose: () => void; makers: Record<Member, string>;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [models, setModels] = useState<Partial<Record<Member, string[] | string>>>({});
  const [checking, setChecking] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (status) MEMBERS.filter((m) => status[m].connected).forEach((m) =>
      call<{ models: string[] }>({ action: 'models', member: m })
        .then((r) => setModels((x) => ({ ...x, [m]: r.models })), (e: Error) => setModels((x) => ({ ...x, [m]: e.message }))));
  }, [status]);

  return (
    <dialog ref={box} className="panel" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="set-title">
      <div className="inner">
        <header><h2 id="set-title">Settings</h2><button className="icon" onClick={() => box.current?.close()} aria-label="Close settings"><X size={20} /></button></header>
        <h3>AI connections</h3>
        <p className="help">API keys are stored in Supabase, under Edge Functions, Secrets. This website never sees them.</p>
        <ul className="links">
          {MEMBERS.map((m) => {
            const st = status?.[m];
            const got = models[m];
            const value = settings.models[m] ?? '';
            const options = Array.isArray(got) ? got : [];
            const broken = typeof got === 'string';
            return (
              <li key={m} className={m}>
                <div><b className={`who ${m}`}>{NAME[m]}</b> <small>{makers[m]}</small></div>
                <span className={!st?.connected || broken ? 'off' : 'ok'}>{!st ? 'Checking' : !st.connected ? 'Not connected' : broken ? 'Problem' : got ? 'Connected' : 'Checking'}</span>
                {st?.connected ? (
                  <label>Model
                    <select value={value} onChange={(e) => { const next = { ...settings.models }; if (e.target.value) next[m] = e.target.value; else delete next[m]; onChange({ models: next }); }}>
                      <option value="">Standard ({st.model})</option>
                      {value && !options.includes(value) && <option value={value}>{value}</option>}
                      {options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                ) : <p>Add a secret named <code>{st?.secret}</code>{st?.secret === 'NVIDIA_API_KEY' && ' (free, see below)'}.</p>}
                {broken && <p className="warn">{got as string}</p>}
              </li>
            );
          })}
        </ul>
        <button className="soft" disabled={checking} onClick={async () => { setChecking(true); await onCheck(); setChecking(false); }}>{checking ? 'Checking' : 'Check connections'}</button>

        {status && !status.deepseek.connected && <>
          <h3>One free key for DeepSeek, GLM, Kimi and MiniMax</h3>
          <p className="help">1. Open <a href="https://build.nvidia.com/settings/api-keys" target="_blank" rel="noreferrer">build.nvidia.com</a>, create a free account (NVIDIA checks your phone number, no bank card) and press Generate API Key.<br />2. In <a href="https://supabase.com/dashboard/project/_/functions/secrets" target="_blank" rel="noreferrer">Supabase, Edge Functions, Secrets</a>, add it with the name <code>NVIDIA_API_KEY</code>.<br />3. Press Check connections here. All four join at once.</p>
        </>}

        <h3>Better free pictures</h3>
        <p className="help">Pictures and videos already work for free. For sharper ones without a watermark, open a free Cloudflare account (no card), then add two secrets in Supabase: <code>CLOUDFLARE_ACCOUNT_ID</code> and <code>CLOUDFLARE_API_TOKEN</code>, made with the Workers AI template.</p>

        <h3>Who writes the decision</h3>
        <select aria-label="Who writes the decision" value={settings.judge} onChange={(e) => onChange({ judge: e.target.value as Settings['judge'] })}>
          <option value="auto">Automatic: an AI outside the debate when possible</option>
          {MEMBERS.map((m) => <option key={m} value={m} disabled={!status?.[m].connected}>{NAME[m]}</option>)}
        </select>
        <p className="help">With all four AIs seated, the one that decides has also debated. Leave one out if you want a neutral judge.</p>
      </div>
    </dialog>
  );
}
