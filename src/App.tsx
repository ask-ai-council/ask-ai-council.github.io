import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowUp, Menu, Plus, Settings as Gear, Square, Trash2, X } from 'lucide-react';
import {
  DEFAULTS, MAKER, MEMBERS, NAME, call, createConversation, createRun, deleteConversation, listConversations, loadRuns,
  loadSettings, pickJudge, runCouncil, saveSettings, supabase, touch,
  type Conversation, type Live, type Member, type Run, type Settings, type Status,
} from './council';
import { Auth, NewPassword } from './Auth';
import { RunView } from './RunView';
import { SettingsPanel } from './SettingsPanel';

export function App() {
  const [session, setSession] = useState<Session | null | undefined>();
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return null;
  if (!session) return <Auth />;
  if (recovering) return <NewPassword done={() => setRecovering(false)} />;
  return <Council key={session.user.id} email={session.user.email ?? ''} />;
}

const DOING = { plan: 'Assigning the work', answer: 'Writing', challenge: 'Challenging', reply: 'Replying', verdict: 'Deciding' };
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function Council({ email }: { email: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [live, setLive] = useState<{ run: string; chat: string; state: Live | null } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const stop = useRef(false);
  const openRef = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const checkStatus = useCallback(async () => {
    try { setStatus(await call<Status>({ action: 'status' })); } catch (e) { setError(say(e)); }
  }, []);
  useEffect(() => {
    checkStatus();
    loadSettings().then(setSettings).catch((e) => setError(say(e)));
    listConversations().then(setChats).catch((e) => setError(say(e)));
  }, [checkStatus]);

  const show = async (id: string | null) => {
    openRef.current = id;
    setOpen(id); setRuns([]); setMenu(false); setConfirm(null); setError('');
    if (!id) return;
    try {
      const list = await loadRuns(id);
      if (openRef.current === id) setRuns(list);
    } catch (e) { setError(say(e)); }
  };
  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next).catch((e) => setError(say(e)));
  };

  const seated = settings.members.filter((m) => status?.[m].connected);
  const ready = status ? MEMBERS.filter((m) => status[m].connected) : [];
  const busy = live !== null;
  const judge = status && ready.length ? pickJudge(settings.judge, seated, status) : null;
  const blocked = !status ? '' : ready.length < 2
    ? 'Connect at least two AIs in Settings to start.'
    : seated.length < 2 ? 'Choose at least two AIs.' : '';

  const go = async (run: Run) => {
    stop.current = false;
    setLive({ run: run.id, chat: run.conversation_id, state: null });
    setNotes((n) => ({ ...n, [run.id]: '' }));
    let missing: Live['failed'] = {};
    try {
      const last = await runCouncil(run, () => stop.current, (r, state) => {
        missing = state.failed;
        setRuns((all) => all.map((x) => (x.id === r.id ? r : x)));
        setLive({ run: r.id, chat: r.conversation_id, state });
      });
      const text = !last.verdict ? 'Stopped. Everything said so far is saved.' : Object.values(missing).join(' ');
      setNotes((n) => ({ ...n, [run.id]: text }));
      if (last.verdict) setTimeout(() => document.getElementById(`verdict-${run.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    } catch (e) {
      setNotes((n) => ({ ...n, [run.id]: say(e) }));
    } finally {
      setLive(null);
    }
  };

  const send = async () => {
    const q = question.trim();
    if (!q || busy || blocked || !judge) return;
    setError('');
    try {
      let id = open;
      if (!id) {
        const chat = await createConversation(q.replace(/\s+/g, ' ').slice(0, 80));
        id = chat.id;
        openRef.current = id; setOpen(id); setRuns([]);
        setChats((c) => [chat, ...c]);
      } else {
        await touch(id);
        setChats((c) => [...c.filter((x) => x.id === id), ...c.filter((x) => x.id !== id)]);
      }
      const run = await createRun({ conversation_id: id, question: q, mode: settings.mode, members: seated, judge, models: settings.models });
      setRuns((all) => [...all, run]);
      setQuestion('');
      setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 30);
      go(run);
    } catch (e) { setError(say(e)); }
  };

  const remove = async (id: string) => {
    try {
      await deleteConversation(id);
      setChats((c) => c.filter((x) => x.id !== id));
      if (openRef.current === id) show(null);
      setConfirm(null);
    } catch (e) { setError(say(e)); }
  };

  const now = live?.state;
  const toggle = (m: Member) =>
    change({ members: MEMBERS.filter((x) => (x === m ? !settings.members.includes(m) : settings.members.includes(x))) });

  return (
    <div className="app">
      {menu && <div className="shade" onClick={() => setMenu(false)} />}
      <aside className={menu ? 'side open' : 'side'}>
        <div className="brand"><strong>AI COUNCIL <span>2.0</span></strong>
          <button className="icon only-small" onClick={() => setMenu(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <button className="new" onClick={() => show(null)}><Plus size={16} /> New conversation</button>
        <nav aria-label="Conversations">
          {!chats.length && <p className="quiet">Your conversations will be saved here.</p>}
          {chats.map((c) => (
            <div key={c.id} className={c.id === open ? 'chat on' : 'chat'}>
              {confirm === c.id ? (
                <div className="sure"><span>Delete it for good?</span>
                  <button onClick={() => remove(c.id)}>Delete</button><button onClick={() => setConfirm(null)}>Keep</button></div>
              ) : (<>
                <button className="title" onClick={() => show(c.id)} title={c.title} aria-current={c.id === open ? 'page' : undefined}>{c.title}</button>
                <button className="icon del" disabled={live?.chat === c.id} onClick={() => setConfirm(c.id)} aria-label={`Delete ${c.title}`}><Trash2 size={15} /></button>
              </>)}
            </div>
          ))}
        </nav>
        <div className="foot"><span title={email}>{email}</span><button onClick={() => supabase.auth.signOut()}>Sign out</button></div>
      </aside>

      <main>
        <header className="top">
          <button className="icon only-small" onClick={() => setMenu(true)} aria-label="Open conversations"><Menu size={20} /></button>
          <h1>{chats.find((c) => c.id === open)?.title ?? 'New conversation'}</h1>
          <button className="soft" onClick={() => setPanel(true)}><Gear size={16} /> <span>Settings</span></button>
        </header>
        {error && <div className="alert" role="alert"><span>{error}</span><button className="icon" onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button></div>}

        <div className="scroll">
          <div className="page">
            {!open && (
              <div className="empty">
                <h2>Put a question to the council</h2>
                <p>Each AI you seat answers alone, then they challenge one another and defend themselves. You get one decision that weighs all of it.</p>
              </div>
            )}
            {runs.map((r) => (
              <RunView key={r.id} run={r} live={live?.run === r.id ? live.state : null} running={live?.run === r.id}
                note={notes[r.id]} canContinue={!busy} onContinue={() => go(r)} />
            ))}
            <div ref={end} />
          </div>
        </div>

        <footer className="desk">
          <div className="page">
            <div className="seats" role="group" aria-label="Who takes part">
              {MEMBERS.map((m) => {
                const on = settings.members.includes(m) && !!status?.[m].connected;
                const working = !!now?.busy.includes(m);
                return (
                  <button key={m} className={`seat ${m}${on ? ' on' : ''}${working ? ' working' : ''}`} aria-pressed={on}
                    disabled={!status || busy || !status[m].connected} onClick={() => toggle(m)}>
                    <b>{NAME[m]}</b>
                    <small>{!status ? 'Checking' : !status[m].connected ? 'Not connected' : working ? DOING[now!.stage] : on ? 'Taking part' : 'Sitting out'}</small>
                  </button>
                );
              })}
            </div>
            <div className="ask">
              <textarea aria-label="Your question" value={question} maxLength={12000} rows={2}
                placeholder={settings.mode === 'debate' ? 'Ask the council a question' : 'Describe the work you need done'}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              {busy
                ? <button className="send stop" onClick={() => { stop.current = true; }}><Square size={14} fill="currentColor" /> Stop</button>
                : <button className="send" onClick={send} disabled={!question.trim() || !!blocked || !judge}><ArrowUp size={17} /> Ask</button>}
            </div>
            <div className="under">
              <div className="modes" role="group" aria-label="How they work">
                <button aria-pressed={settings.mode === 'debate'} disabled={busy} onClick={() => change({ mode: 'debate' })}>Debate</button>
                <button aria-pressed={settings.mode === 'teamwork'} disabled={busy} onClick={() => change({ mode: 'teamwork' })}>Teamwork</button>
              </div>
              <span className={blocked ? 'warn' : ''}>
                {blocked || (settings.mode === 'debate' ? 'Everyone answers, then they challenge each other.' : 'One AI is assigned the work and the others review it.')}
                {!blocked && judge && ` ${NAME[judge]} writes the decision.`}
              </span>
            </div>
          </div>
        </footer>
      </main>
      {panel && <SettingsPanel settings={settings} status={status} onChange={change} onCheck={checkStatus} onClose={() => setPanel(false)} makers={MAKER} />}
    </div>
  );
}
