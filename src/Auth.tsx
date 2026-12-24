import { useState } from 'react';
import { supabase } from './council';

const here = () => window.location.origin + window.location.pathname;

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
    if (error) setNote({ bad: true, text: error.message });
    else if (mode === 'reset') setNote({ bad: false, text: 'Check your email for a link to choose a new password.' });
    else if (mode === 'up' && !(data as { session: unknown }).session) setNote({ bad: false, text: 'Check your email and open the link to confirm your account, then sign in here.' });
  };
  const action = { in: 'Sign in', up: 'Create account', reset: 'Send the link' }[mode];
  return (
    <div className="door">
      <form onSubmit={submit}>
        <h1>AI COUNCIL <span>2.0</span></h1>
        <p>ChatGPT, Claude, Gemini and Groq at one table. They answer, challenge each other, and give you one decision.</p>
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {mode !== 'reset' && <label>Password<input type="password" required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
        {note && <p role="status" className={note.bad ? 'warn' : 'good'}>{note.text}</p>}
        <button className="send" disabled={busy}>{action}</button>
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
  return (
    <div className="door">
      <form onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.auth.updateUser({ password }); if (error) setError(error.message); else done(); }}>
        <h1>Choose a new password</h1>
        <label>New password<input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p role="alert" className="warn">{error}</p>}
        <button className="send">Save password</button>
      </form>
    </div>
  );
}
