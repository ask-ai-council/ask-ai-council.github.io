import { useState } from 'react';
import { supabase } from './council';
import { Table } from './Table';

const here = () => window.location.origin + window.location.pathname;

/** The sign-in service's own messages, in plain words. */
const plain = (text: string) =>
  /invalid login/i.test(text) ? 'The email or the password is not correct.'
  : /not confirmed/i.test(text) ? 'Confirm your email first: open the link we sent you.'
  : /rate limit|too many|security purposes/i.test(text) ? 'Too many attempts. Wait a minute, then try again.'
  : /fetch|network|load failed/i.test(text) ? 'The server could not be reached. Check your connection and try again.'
  : /weak|pwned|leaked/i.test(text) ? 'This password is too easy to guess. Choose a longer one.'
  : /should be different/i.test(text) ? 'Choose a password that you have not used here before.'
  : /expired|session missing/i.test(text) ? 'This link has expired. Ask for a new one.'
  : text;

function Password({ label, value, fresh, onChange }: { label: string; value: string; fresh: boolean; onChange: (s: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field"><label htmlFor="ac-password">{label}</label>
      <div className="secret"><input id="ac-password" type={shown ? 'text' : 'password'} required minLength={fresh ? 8 : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} value={value} onChange={(e) => onChange(e.target.value)} /><button type="button" className="text" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button></div>
      {fresh && <small>At least 8 characters.</small>}
    </div>
  );
}

export function Auth() {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const go = (m: typeof mode) => { setMode(m); setNote(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setNote(null);
    const { data, error } =
      mode === 'in' ? await supabase.auth.signInWithPassword({ email, password })
      : mode === 'up' ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: here() } })
      : await supabase.auth.resetPasswordForEmail(email, { redirectTo: here() });
    setBusy(false);
    if (error) setNote({ bad: true, text: plain(error.message) });
    else if (mode === 'reset') setNote({ bad: false, text: 'Check your email for a link to choose a new password.' });
    else if (mode === 'up' && !(data as { session: unknown }).session) setNote({ bad: false, text: 'Check your email and open the link to confirm your account, then sign in here.' });
  };
  const action = { in: 'Sign in', up: 'Create account', reset: 'Send the link' }[mode];
  return (
    <div className="door" role="main">
      <form onSubmit={submit}>
        <Table seats={['claude', 'chatgpt', 'gemini', 'qwen', 'deepseek', 'kimi']} size={76} />
        <h1>AI COUNCIL <span>2.0</span></h1>
        <p>Different AIs, one team. They work on your task together and give you one answer.</p>
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {mode !== 'reset' && <Password label="Password" value={password} fresh={mode === 'up'} onChange={setPassword} />}
        {note && <p role="status" className={note.bad ? 'warn' : 'good'}>{note.text}</p>}
        <button className="send" disabled={busy}>{busy ? 'One moment' : action}</button>
        <div className="alt">
          {mode === 'in' ? <><button type="button" onClick={() => go('up')}>Create an account</button><button type="button" onClick={() => go('reset')}>Forgot your password?</button></>
            : <button type="button" onClick={() => go('in')}>Back to sign in</button>}
        </div>
      </form>
    </div>
  );
}

export function NewPassword({ done }: { done: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="door" role="main">
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); const { error } = await supabase.auth.updateUser({ password }); setBusy(false); if (error) setError(plain(error.message)); else done(); }}>
        <h1>Choose a new password</h1>
        <Password label="New password" value={password} fresh onChange={setPassword} />
        {error && <p role="alert" className="warn">{error}</p>}
        <button className="send" disabled={busy}>Save password</button>
      </form>
    </div>
  );
}
