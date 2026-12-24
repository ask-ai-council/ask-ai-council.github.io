import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowUp, Menu, Plus, Settings as Gear, Square, Trash2, X } from 'lucide-react';
import {
  DEFAULTS, SEATS, CouncilError, arrived, call, connect, createConversation, createRun, deleteConversation, direct, hue, listConversations, loadRuns,
  loadSettings, nameOf, pickJudge, refused, runCouncil, saveSettings, supabase, touch,
  type Conversation, type Live, type Member, type Overview, type Run, type Settings,
} from './council';
import { Auth, NewPassword } from './Auth';
import { RunView } from './RunView';
import { MakeView } from './MakeView';
import { deleteFiles, makeDone, meant, runMake, type Kind, type MakeRun, type Shape } from './make';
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

const DOING = { plan: 'Assigning the work', answer: 'Writing', work: 'Working', exchange: 'Checking', challenge: 'Challenging', reply: 'Replying', verdict: 'Deciding' };
const KINDS: [Kind, string][] = [['answer', 'Answer'], ['image', 'Picture'], ['video', 'Video'], ['part', '3D part']];
const ASK = { answer: 'Ask', image: 'Make picture', video: 'Make video', part: 'Make part' };
const HINT = { answer: 'Give the team a task or a question', image: 'Describe the picture', video: 'Describe the video: the subject and what happens', part: 'Describe the part with its dimensions in millimetres' };
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** A code from OpenRouter works once, so it is sent once even if this screen is drawn again. */
let finishing: Promise<unknown> | null = null;
const finish = () => (finishing ??= call({ action: 'finish', ...arrived }));

function Council({ email }: { email: string }) {
  const [over, setOver] = useState<Overview | null>(null);
  const [waiting, setWaiting] = useState(false); // signed in, but not invited yet
  const [linking, setLinking] = useState(false);
  const [good, setGood] = useState('');
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [live, setLive] = useState<{ run: string; chat: string; state: Live | null } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<Kind>('answer');
  const [shape, setShape] = useState<Shape>('wide');
  const [shots, setShots] = useState(1);
  const [doing, setDoing] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const stop = useRef(false);
  const openRef = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const check = useCallback(async () => {
    try { setOver(await call<Overview>({ action: 'overview' })); setWaiting(false); } catch (e) {
      if (e instanceof CouncilError && e.code === 'not_invited') setWaiting(true); else setError(say(e));
    }
  }, []);
  const link = async () => {
    setLinking(true); setError('');
    try { await connect(); } catch (e) { setError(say(e)); setLinking(false); }
  };
  useEffect(() => {
    (async () => {
      if (refused) setError('OpenRouter was not connected. You can try again whenever you like.');
      if (arrived) try { await finish(); setGood('Your OpenRouter account is connected. Ask your first question.'); } catch (e) { setError(say(e)); }
      await check();
    })();
    loadSettings().then(setSettings).catch((e) => setError(say(e)));
    listConversations().then(setChats).catch((e) => setError(say(e)));
  }, [check]);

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

  const ready = over ? over.members.filter((m) => m.connected).map((m) => m.id) : [];
  const seated = settings.members.filter((m) => ready.includes(m));
  const busy = live !== null;
  const auto = settings.auto;
  const mode = auto ? 'auto' : settings.mode === 'debate' ? 'debate' : 'team';
  const judge = auto ? null : pickJudge(settings.judge, seated, ready);
  const blocked = !over ? '' : !ready.length ? 'Connect your AI account to start.' : kind === 'answer' && !auto && seated.length < 2 ? 'Choose at least two AIs.' : '';
  const about = kind === 'image' ? 'Free. Do not include confidential details: a public service draws it.'
    : kind === 'video' ? `Free and silent: ${shots === 1 ? 'one AI picture filmed from three angles. Takes about 15 seconds.' : `${shots} AI pictures. The free service draws one every 45 seconds, so allow ${shots === 2 ? 'a minute' : 'two minutes'}.`}`
    : kind === 'part' ? 'You get a 3D view and a STEP file that opens in SolidWorks.'
    : auto ? 'The best AI for the task, or a team of two or three for harder work.'
    : mode === 'team' ? 'They improve one shared solution together, each in its own role.'
    : `Everyone answers, then they challenge each other.${judge ? ` ${nameOf(judge)} writes the decision.` : ''}`;
  const work = (next: 'auto' | 'team' | 'debate') => {
    if (next === 'auto') return change({ auto: true });
    // Start with a sensible table when none has been chosen yet: up to three AIs from different makers.
    const makers = new Set<string>();
    const start = seated.length >= 2 ? settings.members : ready.filter((m) => { const k = m.split('/')[0]; return makers.size < 3 && !makers.has(k) && makers.add(k); });
    change({ auto: false, mode: next, members: start });
  };

  const go = async (run: Run) => {
    stop.current = false;
    setLive({ run: run.id, chat: run.conversation_id, state: null });
    setNotes((n) => ({ ...n, [run.id]: '' }));
    let missing: Live['failed'] = {};
    try {
      if (run.kind && run.kind !== 'answer') {
        const end = await runMake(run as MakeRun, { shape, shots }, () => stop.current, (r, text) => {
          setRuns((all) => all.map((x) => (x.id === r.id ? r : x)));
          setDoing(text);
        });
        setRuns((all) => all.map((x) => (x.id === end.id ? end : x)));
        if (!makeDone(end)) setNotes((n) => ({ ...n, [run.id]: end.kind === 'video' ? 'Stopped. The pictures already drawn are saved.' : 'Stopped. What was done so far is saved.' }));
        return;
      }
      const last = await runCouncil(run, () => stop.current, (r, state) => {
        missing = state.failed;
        setRuns((all) => all.map((x) => (x.id === r.id ? r : x)));
        setLive({ run: r.id, chat: r.conversation_id, state });
      });
      setRuns((all) => all.map((x) => (x.id === last.id ? last : x)));
      const text = !last.verdict ? 'Stopped. Everything said so far is saved.' : Object.values(missing).join(' ');
      setNotes((n) => ({ ...n, [run.id]: text }));
      if (last.verdict) setTimeout(() => document.getElementById(`verdict-${run.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    } catch (e) {
      setNotes((n) => ({ ...n, [run.id]: say(e) }));
    } finally {
      setDoing('');
      setLive(null);
      if (over?.openrouter) check(); // shows how many free requests are left
    }
  };

  const send = async () => {
    const made = kind === 'answer' ? meant(question) : kind; // "make me a video of..." typed under Answer
    const q = question.trim();
    if (!q || busy || blocked || !over) return;
    setError(''); setGood('');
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
      const run = await createRun({ conversation_id: id, question: q, mode, members: auto ? [] : seated.length ? seated.slice(0, SEATS) : ready.slice(0, SEATS), judge, models: settings.models, kind: made });
      setRuns((all) => [...all, run]);
      setQuestion('');
      setKind(made);
      setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 30);
      go(run);
    } catch (e) { setError(say(e)); }
  };

  const remove = async (id: string) => {
    try {
      await deleteFiles(id);
      await deleteConversation(id);
      setChats((c) => c.filter((x) => x.id !== id));
      if (openRef.current === id) show(null);
      setConfirm(null);
    } catch (e) { setError(say(e)); }
  };

  const now = live?.state;
  const toggle = (m: Member) => {
    if (!seated.includes(m) && seated.length >= SEATS) return setError(`The table has ${SEATS} seats. Take one AI out first.`);
    setError('');
    change({ members: seated.includes(m) ? settings.members.filter((x) => x !== m) : [...seated, m] });
  };

  if (waiting) return (
    <div className="door"><div className="card">
      <h1>You need an invitation</h1>
      <p>AI COUNCIL is open to invited people for now. Ask the person who runs it to invite this address, then check again.</p>
      <p><b>{email}</b></p>
      <button className="send" onClick={check}>Check again</button>
      <div className="alt"><button onClick={() => supabase.auth.signOut()}>Sign out</button></div>
    </div></div>
  );
  const quota = over?.openrouter?.quota;
  const welcome = over && !ready.length;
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
          {quota && <span className={quota.left < 6 ? 'left low' : 'left'} title="Free OpenRouter requests left today, in your own account">{quota.left} of {quota.limit} free today</span>}
          <button className="soft" onClick={() => setPanel(true)}><Gear size={16} /> <span>Settings</span></button>
        </header>
        {error && <div className="alert" role="alert"><span>{error}</span><button className="icon" onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button></div>}

        {good && <div className="alert ok" role="status"><span>{good}</span><button className="icon" onClick={() => setGood('')} aria-label="Dismiss"><X size={16} /></button></div>}
        {over?.openrouter?.broken && <div className="alert" role="alert"><span>OpenRouter no longer accepts your connection.</span><button className="soft" onClick={link}>Connect again</button></div>}

        <div className="scroll">
          <div className="page">
            {!open && (welcome ? (
              <div className="empty">
                <h2>Connect your own AI account</h2>
                <p>You use your own free account and your own daily limit. Nobody else can use it.</p>
                <ol className="how">
                  <li>Press the button. OpenRouter opens: one free account with many AIs.</li>
                  <li>Sign in or create your account there. No bank card is needed.</li>
                  <li>Approve AI COUNCIL. You come back here and can start.</li>
                </ol>
                <button className="send big" disabled={linking} onClick={link}>{linking ? 'Opening OpenRouter' : 'Connect my AI'}</button>
                <p className="fine">Free accounts get about 50 requests a day. Some free models may keep what you write, so leave out confidential details. You can disconnect at any time in Settings.</p>
              </div>
            ) : (
              <div className="empty">
                <h2>Give the team a task</h2>
                <p>Different AIs work on one shared solution and you get one answer. They can also make a picture, a video, or a 3D part for SolidWorks: choose below the box.</p>
              </div>
            ))}
            {runs.map((r) => r.kind && r.kind !== 'answer' ? (
              <MakeView key={r.id} run={r as MakeRun} doing={live?.run === r.id ? doing || 'Starting' : ''} note={notes[r.id]} canContinue={!busy} onContinue={() => go(r)} />
            ) : (
              <RunView key={r.id} run={r} live={live?.run === r.id ? live.state : null} running={live?.run === r.id}
                note={notes[r.id]} canContinue={!busy} onContinue={() => go(r)} />
            ))}
            <div ref={end} />
          </div>
        </div>

        <footer className="desk">
          <div className="page">
            {!auto && ready.length > 0 && <div className="seats" role="group" aria-label="Who takes part">
              {ready.map((m) => {
                const on = seated.includes(m);
                const working = !!now?.busy.includes(m);
                return (
                  <button key={m} style={hue(m)} className={`seat${direct(m) ? ` ${m}` : ''}${on ? ' on' : ''}${working ? ' working' : ''}`} aria-pressed={on} disabled={busy} onClick={() => toggle(m)}>
                    <b>{nameOf(m)}</b>
                    <small>{working ? DOING[now!.stage] : on ? 'Taking part' : 'Sitting out'}</small>
                  </button>
                );
              })}
            </div>}
            <div className="ask">
              <textarea aria-label="Your question" value={question} maxLength={12000} rows={2} placeholder={HINT[kind]}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              {busy
                ? <button className="send stop" onClick={() => { stop.current = true; }}><Square size={14} fill="currentColor" /> Stop</button>
                : <button className="send" onClick={send} disabled={!question.trim() || !!blocked || !over}><ArrowUp size={17} /> {ASK[kind]}</button>}
            </div>
            <div className="under">
              <div className="modes" role="group" aria-label="What to make">
                {KINDS.map(([k, label]) => <button key={k} aria-pressed={kind === k} disabled={busy} onClick={() => setKind(k)}>{label}</button>)}
              </div>
              {kind === 'answer' && (
                <div className="modes" role="group" aria-label="How they work">
                  {([['auto', 'Automatic'], ['team', 'My team'], ['debate', 'Debate']] as const).map(([k, label]) => <button key={k} aria-pressed={mode === k} disabled={busy} onClick={() => work(k)}>{label}</button>)}
                </div>
              )}
              {(kind === 'image' || kind === 'video') && (
                <div className="modes" role="group" aria-label="Shape">
                  {(kind === 'image' ? ['wide', 'square', 'tall'] as Shape[] : ['wide', 'tall'] as Shape[]).map((x) => <button key={x} aria-pressed={shape === x || (kind === 'video' && x === 'wide' && shape === 'square')} disabled={busy} onClick={() => setShape(x)}>{x[0].toUpperCase() + x.slice(1)}</button>)}
                </div>
              )}
              {kind === 'video' && (
                <div className="modes" role="group" aria-label="Length">
                  {[1, 2, 3].map((x) => <button key={x} aria-pressed={shots === x} disabled={busy} onClick={() => setShots(x)}>{x === 1 ? 'Fast' : `${x} pictures`}</button>)}
                </div>
              )}
              <span className={blocked ? 'warn' : kind === 'image' || kind === 'video' ? 'price' : ''}>{blocked || about}</span>
            </div>
          </div>
        </footer>
      </main>
      {panel && over && <SettingsPanel settings={settings} over={over} onChange={change} onCheck={check} onClose={() => setPanel(false)} />}
    </div>
  );
}
