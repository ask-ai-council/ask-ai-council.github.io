import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowUp, Menu, Plug, Plus, Settings as Gear, Square, Trash2, X } from 'lucide-react';
import {
  DEFAULTS, SEATS, CouncilError, arrived, call, createConversation, createRun, deleteConversation, direct, hue, listConversations, loadRuns,
  loadSettings, nameOf, pickJudge, refused, runCouncil, saveSettings, supabase, touch, usePuterFor,
  type Conversation, type Live, type Member, type Overview, type Run, type Settings,
} from './council';
import { SERVICES } from '../supabase/functions/council/services.ts';
import { Accounts } from './Accounts';
import { Picker } from './Picker';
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
  usePuterFor(session.user.id);
  if (recovering) return <NewPassword done={() => setRecovering(false)} />;
  return <Council key={session.user.id} email={session.user.email ?? ''} />;
}

const DOING = { plan: 'Assigning the work', answer: 'Writing', work: 'Working', exchange: 'Checking', challenge: 'Challenging', reply: 'Replying', verdict: 'Deciding', check: 'Checking' };
const KINDS: [Kind, string][] = [['answer', 'Answer'], ['image', 'Picture'], ['video', 'Video'], ['part', '3D part']];
const ASK = { answer: 'Ask', image: 'Make picture', video: 'Make video', part: 'Make part' };
const HINT = { answer: 'Ask anything', image: 'Describe the picture', video: 'Describe the video: the subject and what happens', part: 'Describe the part with its dimensions in millimetres' };
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** A code from OpenRouter works once, so it is sent once even if this screen is drawn again. */
let finishing: Promise<unknown> | null = null;
const finish = () => (finishing ??= call({ action: 'finish', ...arrived, back: window.location.origin + window.location.pathname })) as Promise<{ service: string }>;

function Council({ email }: { email: string }) {
  const [over, setOver] = useState<Overview | null>(null);
  const [waiting, setWaiting] = useState(false); // signed in, but not invited yet
  const [accounts, setAccounts] = useState(false);
  const [picking, setPicking] = useState(false);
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
  const box = useRef<HTMLTextAreaElement>(null);
  // Ready to type on a computer. On a phone this would open the keyboard over the page.
  useEffect(() => { if (!open && matchMedia('(hover: hover)').matches) box.current?.focus(); }, [open]);

  const check = useCallback(async () => {
    try { setOver(await call<Overview>({ action: 'overview' })); setWaiting(false); } catch (e) {
      if (e instanceof CouncilError && e.code === 'not_invited') setWaiting(true); else setError(say(e));
    }
  }, []);
  useEffect(() => {
    (async () => {
      if (refused) { setError('Nothing was connected. You can try again whenever you like.'); setAccounts(true); }
      if (arrived) try { const { service } = await finish(); setGood(`${SERVICES[service]?.name ?? 'Your account'} is connected.`); setAccounts(true); } catch (e) { setError(say(e)); }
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
    saveSettings(next).then(() => { if ('spend' in patch) check(); }).catch((e) => setError(say(e)));
  };

  const working = over?.members.filter((m) => m.connected && m.state === 'works').length ?? 0;
  const ready = over ? over.members.filter((m) => m.connected).map((m) => m.id) : [];
  const seated = settings.members.filter((m) => ready.includes(m));
  const busy = live !== null;
  const auto = settings.auto;
  const mode = auto ? 'auto' : settings.mode === 'debate' ? 'debate' : 'team';
  const judge = auto ? null : pickJudge(settings.judge, seated, ready);
  const blocked = !over ? '' : !ready.length ? 'Connect an AI under AI accounts to start.' : kind === 'answer' && !auto && seated.length < 2 ? 'Choose at least two AIs.' : '';
  const about = kind === 'image' ? 'Free. Do not include confidential details: a public service draws it.'
    : kind === 'video' ? `Free and silent: ${shots === 1 ? 'one AI picture filmed from three angles. Takes about 15 seconds.' : `${shots} AI pictures. The free service draws one every 45 seconds, so allow ${shots === 2 ? 'a minute' : 'two minutes'}.`}`
    : kind === 'part' ? 'You get a 3D view and a STEP file that opens in SolidWorks.'
    : auto && settings.deep ? 'One AI writes, two others correct it, and the numbers are calculated again. Takes one to three minutes.'
    : auto ? 'The best AI for the task, or a team for harder work.'
    : mode === 'team' ? 'They improve one shared solution together, each in its own role.'
    : `Everyone answers, then they challenge each other.${judge ? ` ${nameOf(judge)} writes the decision.` : ''}`;
  const work = (next: 'auto' | 'deep' | 'team' | 'debate') => {
    if (next === 'auto' || next === 'deep') return change({ auto: true, deep: next === 'deep' });
    const start = seated.length >= 2 ? settings.members : over?.suggested ?? [];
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
      const text = !last.verdict ? 'Stopped. Everything said so far is saved.' : last.mode === 'auto' ? '' : Object.values(missing).join(' '); // Automatic has already replaced them
      setNotes((n) => ({ ...n, [run.id]: text }));
      if (last.verdict) setTimeout(() => document.getElementById(`verdict-${run.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    } catch (e) {
      setNotes((n) => ({ ...n, [run.id]: say(e) }));
    } finally {
      setDoing('');
      setLive(null);
      check(); // shows what is left at each provider
    }
  };

  // Keeps the phone's screen on while the AIs work, because a dark screen pauses them.
  const atWork = live !== null;
  useEffect(() => {
    if (!atWork || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, ended = false;
    const hold = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((x) => { if (ended) x.release(); else lock = x; }).catch(() => {}); };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { ended = true; document.removeEventListener('visibilitychange', hold); lock?.release().catch(() => {}); };
  }, [atWork]);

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
      const run = await createRun({ conversation_id: id, question: q, mode, members: auto ? [] : seated.length ? seated.slice(0, SEATS) : ready.slice(0, SEATS), judge, models: auto && settings.deep ? { ...settings.models, deep: '1' } : settings.models, kind: made });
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
  const trouble = over?.services.filter((s) => s.state === 'problem') ?? [];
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

      <main className={open ? '' : 'home'}>
        <header className="top">
          <button className="icon only-small" onClick={() => setMenu(true)} aria-label="Open conversations"><Menu size={20} /></button>
          <h1>{chats.find((c) => c.id === open)?.title ?? 'New conversation'}</h1>
          <button className="soft accounts" aria-label={working ? `AI accounts, ${working} working` : 'AI accounts'} onClick={() => setAccounts(true)} disabled={!over}><Plug size={16} /> <span>{working ? `AI accounts, ${working} working` : 'AI accounts'}</span></button>
          <button className="soft" aria-label="Settings" onClick={() => setPanel(true)}><Gear size={16} /> <span>Settings</span></button>
        </header>
        {error && <div className="alert" role="alert"><span>{error}</span><button className="icon" onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button></div>}

        {good && <div className="alert ok" role="status"><span>{good}</span><button className="icon" onClick={() => setGood('')} aria-label="Dismiss"><X size={16} /></button></div>}
        {trouble.length > 0 && !accounts && <div className="alert" role="alert"><span>{trouble.map((s) => SERVICES[s.id].name).join(' and ')} needs your attention.</span><button className="soft" onClick={() => setAccounts(true)}>Open AI accounts</button></div>}

        <div className="scroll">
          <div className="page">
            {!open && (
              <div className="empty">
                <h2>What would you like to ask the AI Council?</h2>
                <p>Ask multiple AI models. Compare their answers. Discover the best response.</p>
              </div>
            )}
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
              {seated.map((m) => {
                const on = true;
                const working = !!now?.busy.includes(m);
                return (
                  <button key={m} style={hue(m)} className={`seat${direct(m) ? ` ${m}` : ''}${on ? ' on' : ''}${working ? ' working' : ''}`} aria-pressed={on} disabled={busy} title={`Take ${nameOf(m)} out`} onClick={() => toggle(m)}>
                    <b>{nameOf(m)}</b>
                    <small>{working ? DOING[now!.stage] : direct(m) ? 'Your key' : SERVICES[m.split(':')[0]]?.name}</small>
                  </button>
                );
              })}
              <button className="seat add" disabled={busy} onClick={() => setPicking(true)}><b>{seated.length ? 'Change team' : 'Choose AIs'}</b><small>{ready.length} ready</small></button>
            </div>}
            <div className="ask">
              <textarea aria-label="Your question" value={question} maxLength={12000} ref={box} rows={1} placeholder={HINT[kind]}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              {busy
                ? <button className="go stop" aria-label="Stop" title="Stop" onClick={() => { stop.current = true; }}><Square size={14} fill="currentColor" /></button>
                : <button className="go" aria-label={ASK[kind]} title={ASK[kind]} onClick={send} disabled={!question.trim() || !!blocked || !over}><ArrowUp size={20} strokeWidth={2.4} /></button>}
            </div>
            <div className="under">
              <div className="modes" role="group" aria-label="What to make">
                {KINDS.map(([k, label]) => <button key={k} aria-pressed={kind === k} disabled={busy} onClick={() => setKind(k)}>{label}</button>)}
              </div>
              {kind === 'answer' && (
                <div className="modes" role="group" aria-label="How they work">
                  {([['auto', 'Automatic'], ['deep', 'Deep'], ['team', 'My team'], ['debate', 'Debate']] as const).map(([k, label]) => <button key={k} aria-pressed={(auto ? settings.deep ? 'deep' : 'auto' : mode) === k} disabled={busy} onClick={() => work(k)}>{label}</button>)}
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
              <span className={blocked ? 'warn' : kind === 'image' || kind === 'video' ? 'price' : ''}>{busy ? 'Keep this page on the screen while they work. If you leave it, a phone pauses them.' : blocked || about}</span>
            </div>
          </div>
        </footer>
      </main>
      {panel && over && <SettingsPanel settings={settings} over={over} onChange={change} onCheck={check} onClose={() => setPanel(false)} />}
      {accounts && over && <Accounts over={over} settings={settings} onSettings={change} onCheck={check} onClose={() => setAccounts(false)} />}
      {picking && <Picker ready={ready} seated={seated} onToggle={toggle} onClose={() => setPicking(false)} />}
    </div>
  );
}
