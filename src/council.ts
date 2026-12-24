import type React from 'react';
import { createClient } from '@supabase/supabase-js';
import { SERVICES, family, title } from '../supabase/functions/council/services.ts';

// Public browser values, protected by the database's own access rules. AI keys never reach this code.
const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string;
// Coming back from OpenRouter: take its one-time code out of the address before anything else reads it.
const back = new URLSearchParams(window.location.search);
export const arrived = back.get('state') && back.get('code') ? { state: back.get('state')!, code: back.get('code')!, iss: back.get('iss') ?? undefined } : null;
export const refused = !arrived && back.has('error');
if (arrived || refused) window.history.replaceState(null, '', window.location.pathname);
export const supabase = createClient(URL, KEY);

/** 'chatgpt', 'gemini' and so on, or 'service:model', for example 'ovh:gpt-oss-120b'. */
export type Member = string;
export type Phase = 'answer' | 'challenge' | 'reply' | 'work' | 'exchange';
export const SEATS = 6; // more than this makes a debate long and repetitive
const NAMES: Record<string, string> = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', groq: 'Groq', qwen: 'Qwen', deepseek: 'DeepSeek', glm: 'GLM', kimi: 'Kimi', minimax: 'MiniMax' };
const MAKERS: Record<string, string> = { chatgpt: 'OpenAI', claude: 'Anthropic', gemini: 'Google', groq: 'Groq', qwen: 'Alibaba, through Groq', deepseek: 'DeepSeek, through NVIDIA', glm: 'Z.ai, through NVIDIA', kimi: 'Moonshot, through NVIDIA', minimax: 'MiniMax, through NVIDIA' };
export const direct = (m: Member) => m in NAMES;
export const serviceOf = (m: Member) => m.split(':')[0];
export const makerOf = (m: Member) => MAKERS[m] ?? `through ${SERVICES[serviceOf(m)]?.name ?? 'another service'}`;
export const nameOf = (m: Member) => NAMES[m] ?? title(m.replace(/^[a-z0-9-]+:/, ''));
const HUES = ['claude', 'groq', 'qwen', 'deepseek', 'kimi', 'minimax'];
const HOUSE: Record<string, string> = { anthropic: 'claude', openai: 'chatgpt', google: 'gemini', qwen: 'qwen', 'z-ai': 'glm', deepseek: 'deepseek', moonshotai: 'kimi', minimax: 'minimax' };
/** Each AI keeps one colour everywhere. */
export const hue = (m: Member) => {
  const maker = family(m.replace(/^[a-z0-9-]+:/, ''));
  const own = direct(m) ? m : HOUSE[maker] ?? HUES[[...maker].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length];
  return { '--hue': `var(--${own})` } as React.CSSProperties;
};

export interface Conversation { id: string; title: string; updated_at: string }
export interface Plan { coordinator: Member; lead: Member; reason: string; brief: string; instead_of?: Member; roles?: undefined }
/** The team for a task: who does what, in the order of work. */
export interface Choice { auto: boolean; task: string; reason: string; chosen: Member[]; tried: Member[]; roles: Record<Member, string>; deep?: boolean }
/** One calculation from an answer, done again by the server. */
export interface Sum { what: string; expr: string; said: string; got: string; ok: boolean }
export interface Verdict {
  final_answer: string;
  strongest_arguments: { by: Member | null; text: string }[];
  agreements: string[];
  disagreements: string[];
  errors: { by: Member | null; text: string }[];
  confidence: 'high' | 'medium' | 'low' | null;
  confidence_reason: string;
  evaluation: string;
  model: string;
  single?: Member;
  agreed?: boolean; // everybody was satisfied with the shared solution
  checked?: { by: Member; ok: boolean; text: string; sums?: Sum[]; fixed?: boolean }; // the last look at a big task
  combined?: boolean; // the coordinator worked in the last corrections
}
export interface Turn {
  member: Member;
  phase: Phase;
  model: string;
  content: {
    text?: string;
    challenges?: { to: Member; text: string }[];
    position?: 'held' | 'revised' | 'withdrawn' | null;
    revised_work?: string;
    role?: string;
    solution?: string;
    ready?: boolean;
    sums?: Sum[];
  };
}
export interface Run {
  id: string;
  conversation_id: string;
  question: string;
  mode: 'auto' | 'team' | 'debate' | 'teamwork'; // 'teamwork' exists only in older conversations
  members: Member[];
  judge: Member | null;
  models: Partial<Record<Member, string>>;
  plan: Plan | Choice | null;
  verdict: Verdict | null;
  ac_turns: Turn[];
  kind?: string;
}
export interface Settings {
  members: Member[];
  deep: boolean; // Automatic works on every question as a big task
  spend: boolean; // Automatic may use services that cost the person credit
  auto: boolean; // the site chooses the AIs for each question
  mode: 'team' | 'debate' | 'teamwork';
  judge: Member | 'auto';
  models: Partial<Record<Member, string>>;
}
export interface ServiceState {
  id: string; state: 'ready' | 'untested' | 'resting' | 'failed' | 'problem' | 'off'; works: number; own: boolean; how: string | null; models: number; today: number;
  problem: string | null; why: string | null; until: string | null; checked_at: string | null; quota: { left: number; limit: number } | null; remaining: number | null;
}
export interface Overview {
  admin: boolean;
  services: ServiceState[];
  suggested: Member[];
  openrouter: { broken: boolean; quota: { left: number; limit: number } | null } | null;
  members: { id: Member; name: string; service: string; model: string; connected: boolean; state: 'works' | 'untested' | 'resting' | 'failed'; why: string | null; until: string | null; ms: number | null; secret?: string }[];
}
export const DEFAULTS: Settings = { members: ['chatgpt', 'claude', 'gemini', 'groq', 'qwen'], deep: false, spend: false, auto: true, mode: 'team', judge: 'auto', models: {} };

export class CouncilError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

// ---------- calls made here, in the visitor's own browser ----------
// These services count requests for each visitor, so the call has to leave from the visitor's own connection.

interface Asked { member: Member; url: string; body: { model: string; messages: { role: string; content: string }[]; max_tokens?: number }; wait?: number; backup?: Asked }
interface Given { member: Member; text?: string; tokens?: number; ms?: number; cut?: boolean; status?: number; detail?: string; wait?: number }
const HERE = Object.keys(SERVICES).filter((s) => SERVICES[s].how === 'browser' && s !== 'puter');
let puterKey = ''; // remembers, for this person on this device, that Puter is connected
export const usePuterFor = (user: string) => { puterKey = `ac-puter:${user}`; };
export const puterOn = () => { try { return !!puterKey && localStorage.getItem(puterKey) === '1'; } catch { return false; } };
const markPuter = (on: boolean) => { try { if (on) localStorage.setItem(puterKey, '1'); else localStorage.removeItem(puterKey); } catch { /* then it is asked again next time */ } };
const loadPuter = async () => (await import('@heyputer/puter.js')).default as unknown as {
  auth: { signIn(): Promise<unknown>; signOut(): void; isSignedIn(): boolean };
  ai: { chat(m: unknown, o: unknown): Promise<{ message?: { content?: unknown }; usage?: Record<string, unknown>; finish_reason?: string }> };
};
/** Puter's own window opens; the account and its allowance belong to the visitor. */
export async function connectPuter() {
  const puter = await loadPuter();
  if (!puter.auth.isSignedIn()) await puter.auth.signIn();
  if (!puter.auth.isSignedIn()) throw new Error('Puter was not connected. Try again, and allow the small window to open.');
  markPuter(true);
}
/** Fetches Puter's code before the first question needs it. */
export const warmPuter = () => void loadPuter().catch(() => {});
export async function leavePuter() { markPuter(false); (await loadPuter()).auth.signOut(); }

const words = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x?.text === 'string' ? x.text : '')).join('') : '');
async function runHere({ member, url, body, wait = 75000 }: Asked): Promise<Given> {
  const from = Date.now(), service = serviceOf(member);
  const late = new Promise<never>((_, no) => setTimeout(() => no(Object.assign(new Error('late'), { late: true })), wait));
  try {
    if (service === 'puter') {
      const r = await Promise.race([loadPuter().then((p) => p.ai.chat(body.messages, { model: body.model })), late]);
      return { member, text: words(r?.message?.content), ms: Date.now() - from, cut: r?.finish_reason === 'length' };
    }
    if (!HERE.includes(service) || !url.startsWith(`${SERVICES[service].base}/`)) throw new Error('unknown address');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', referrerPolicy: 'origin', signal: AbortSignal.timeout(wait) });
    const data = await res.json().catch(() => null);
    const wrong = data?.error ?? data?.choices?.[0]?.error;
    if (!res.ok || wrong) return { member, status: res.ok ? Number(wrong?.code) || 502 : res.status, detail: JSON.stringify(wrong ?? data ?? '').slice(0, 1500), wait: Number(res.headers.get('retry-after')) || undefined };
    const choice = data?.choices?.[0];
    return { member, text: words(choice?.message?.content), tokens: Number(data?.usage?.total_tokens) || undefined, ms: Date.now() - from, cut: choice?.finish_reason === 'length' };
  } catch (e) {
    const x = e as { late?: boolean; name?: string; message?: string; error?: unknown; code?: string };
    const slow = x.late || x.name === 'TimeoutError';
    if (service === 'puter' && /auth|token|sign/i.test(`${x.code} ${x.message}`)) markPuter(false);
    return { member, status: slow ? 504 : /auth|token|sign/i.test(`${x.code} ${x.message}`) ? 401 : 502, detail: `${x.code ?? ''} ${x.message ?? ''} ${JSON.stringify(x.error ?? '')}`.slice(0, 1500) };
  }
}

/** Phones pause a page that is not on the screen. Then a late answer is not the AI's fault, so it is asked once more. */
const onScreen = () => (document.hidden ? new Promise<void>((yes) => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); yes(); } }; document.addEventListener('visibilitychange', f); }) : Promise.resolve());
async function askHere(asked: Asked): Promise<Given> {
  let away = document.hidden;
  const f = () => { away = true; };
  document.addEventListener('visibilitychange', f);
  try {
    const got = await runHere(asked);
    if (got.text || !away) return got;
    await onScreen();
    return await runHere(asked);
  } finally { document.removeEventListener('visibilitychange', f); }
}
/** The first good answer counts. A second AI starts when the first one fails or is still silent after 20 seconds. */
async function fastest(asked: Asked): Promise<Given[]> {
  if (!asked.backup) return [await askHere(asked)];
  const first = askHere(asked);
  const early = await Promise.race([first, new Promise<null>((yes) => setTimeout(() => yes(null), 20000))]);
  if (early?.text) return [early];
  const second = askHere(asked.backup);
  const one = await Promise.race([first.then((x) => (x.text ? x : second)), second.then((x) => (x.text ? x : first))]);
  return one.text ? [...(early ? [early] : []), one] : [await first, await second];
}

export async function call<T>(body: Record<string, unknown>, tries = 0, given: Given[] = []): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new CouncilError('signed_out', 'Your session has expired. Sign in again.');
  let res: Response;
  try {
    res = await fetch(`${URL}/functions/v1/council`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, local: [...HERE, ...(puterOn() ? ['puter'] : [])], ...(given.length ? { given } : {}) }),
    });
  } catch {
    throw new CouncilError('offline', 'The council server could not be reached. Check your connection and try again.');
  }
  // Supabase recycles its servers now and then, even mid-step. Finished steps are saved, so asking again is safe.
  if (res.status === 546 && tries < 2) return call<T>(body, tries + 1, given);
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw new CouncilError(out?.error?.code ?? 'unknown', out?.error?.message ?? `The council server returned an error (${res.status}).`);
  // The server prepared a question for an AI that this browser has to call itself.
  if (out.ask && given.length < 8) return call<T>(body, 0, [...given, ...await fastest(out.ask as Asked)]);
  return out as T;
}

/** Asks each AI one tiny real question, three at a time. A busy or broken one is noted by the server. */
export async function testAIs(members: Member[], after: (done: number) => void, stopped: () => boolean = () => false) {
  const queue = [...members];
  let done = 0;
  await Promise.all([0, 1, 2].map(async () => {
    for (let m = queue.shift(); m && !stopped(); m = queue.shift()) {
      try { await call({ action: 'test', member: m }); } catch (e) {
        if (!(e instanceof CouncilError && e.code === 'too_fast')) { after(++done); continue; }
        queue.push(m); // the one-minute limit of this website; go on when it has passed
        await new Promise((r) => setTimeout(r, 15000));
        continue;
      }
      after(++done);
    }
  }));
}

/** Opens the provider's own sign-in page. The person approves there and comes back to this address. */
export async function connect(service: string) {
  const { url } = await call<{ url: string }>({ action: 'connect', service, back: window.location.origin + window.location.pathname });
  if (!url.startsWith('https://')) throw new CouncilError('unknown', 'The connection could not be started. Try again.');
  window.location.assign(url);
}
export const listInvites = async () => must<{ email: string }[]>(await supabase.from('ac_invites').select('email').order('created_at'));
export const invite = async (email: string) => {
  const { error } = await supabase.from('ac_invites').insert({ email: email.trim().toLowerCase() });
  if (error && error.code !== '23505') throw new Error(error.code === '23514' ? 'This is not a valid email address.' : error.message);
};
export const uninvite = async (email: string) => void must(await supabase.from('ac_invites').delete().eq('email', email).select());

export const listConversations = async () =>
  must<Conversation[]>(await supabase.from('ac_conversations').select('id,title,updated_at').order('updated_at', { ascending: false }).limit(200));
export const createConversation = async (title: string) =>
  must<Conversation>(await supabase.from('ac_conversations').insert({ title }).select().single());
export const touch = async (id: string) =>
  void must(await supabase.from('ac_conversations').update({ updated_at: new Date().toISOString() }).eq('id', id).select());
export const deleteConversation = async (id: string) =>
  void must(await supabase.from('ac_conversations').delete().eq('id', id).select());
export const loadRuns = async (id: string) =>
  must<Run[]>(await supabase.from('ac_runs').select('*,ac_turns(*)').eq('conversation_id', id).order('created_at'));
// ---------- a quick start ----------
export interface Start { over: Overview; settings: Settings; chats: Conversation[] }
const START = 'ac-start';
/** What this person saw last time on this device. It is removed when they sign out. */
export function kept(user: string): Start | null {
  try { const x = JSON.parse(localStorage.getItem(START) ?? 'null'); return x?.user === user && x.over?.members && x.settings?.members ? { over: x.over, settings: { ...DEFAULTS, ...x.settings }, chats: x.chats ?? [] } : null; } catch { return null; }
}
export const keep = (user: string, x: Start) => { try { localStorage.setItem(START, JSON.stringify({ user, ...x })); } catch { /* then it starts a little slower */ } };
export const forget = () => { try { localStorage.removeItem(START); sessionStorage.removeItem('ac-draft'); localStorage.removeItem(WORK); } catch { /* nothing was kept */ } };

// ---------- work that was cut off ----------
// A phone may close the page while the AIs work. The next visit then continues by itself.
const WORK = 'ac-working';
export interface Work { user: string; chat: string; run: string }
/** Marks a run as being worked on by this page. Returns what to call when it has ended. */
export function holdWork(w: Work): () => void {
  try { localStorage.setItem(WORK, JSON.stringify(w)); } catch { /* then it has to be continued by hand */ }
  let free = () => {};
  void navigator.locks?.request(`ac-run-${w.run}`, () => new Promise<void>((done) => { free = done; })).catch(() => {});
  return () => { free(); try { if (localStorage.getItem(WORK)?.includes(w.run)) localStorage.removeItem(WORK); } catch { /* nothing was marked */ } };
}
/** The run that a closed page left behind, unless another window is still working on it. */
export async function lostWork(user: string): Promise<Work | null> {
  try {
    const w = JSON.parse(localStorage.getItem(WORK) ?? 'null') as Work | null;
    if (!w?.run || w.user !== user) return null;
    return !navigator.locks || await navigator.locks.request(`ac-run-${w.run}`, { ifAvailable: true }, (lock) => !!lock) ? w : null;
  } catch { return null; }
}

export const createRun = async (r: Pick<Run, 'conversation_id' | 'question' | 'mode' | 'members' | 'judge' | 'models' | 'kind'>) =>
  ({ ...must<Run>(await supabase.from('ac_runs').insert(r).select().single()), ac_turns: [] as Turn[] });

export async function loadSettings(): Promise<Settings> {
  const row = must<{ data: Partial<Settings> } | null>(await supabase.from('ac_settings').select('data').maybeSingle());
  return { ...DEFAULTS, ...(row?.data ?? {}) };
}
export const saveSettings = async (data: Settings) => {
  const { data: u } = await supabase.auth.getSession();
  must(await supabase.from('ac_settings').upsert({ user_id: u.session!.user.id, data }).select());
};

/** Prefer a judge that is not debating. Groq comes last: its free plan is too small for a long debate. */
export function pickJudge(choice: Settings['judge'], members: Member[], ready: Member[]): Member | null {
  if (choice !== 'auto' && ready.includes(choice)) return choice;
  const first = ['claude', 'chatgpt', 'gemini'].filter((m) => ready.includes(m));
  const order = [...first, ...['kimi', 'deepseek', 'glm', 'minimax'].filter((m) => ready.includes(m)), ...members.filter((m) => !direct(m)), ...ready.filter((m) => !direct(m)), ...ready];
  return first.find((m) => !members.includes(m)) ?? order[0] ?? null;
}

// ---------- running a debate ----------

export type Stage = 'plan' | Phase | 'verdict' | 'check';
export const stagesOf = (r: Run): Stage[] => (r.mode === 'auto' || r.mode === 'team' ? ['work', 'exchange', 'verdict'] : r.mode === 'teamwork' ? ['plan', 'answer', 'challenge', 'reply', 'verdict'] : ['answer', 'challenge', 'reply', 'verdict']);
export const challengesTo = (r: Run, m: Member) =>
  r.ac_turns.flatMap((t) => (t.content.challenges ?? []).filter((c) => c.to === m).map((c) => ({ from: t.member, text: c.text })));
export const turnOf = (r: Run, m: Member, p: Phase) => r.ac_turns.find((t) => t.member === m && t.phase === p);

/** Who still has to speak in a stage. */
function due(r: Run, phase: Phase): Member[] {
  const answered = r.members.filter((m) => turnOf(r, m, 'answer'));
  const who =
    phase === 'answer' ? (r.mode === 'teamwork' ? [(r.plan as Plan).lead] : r.members)
    : phase === 'challenge' ? (r.mode === 'teamwork' ? r.members.filter((m) => m !== (r.plan as Plan).lead) : answered)
    : answered.filter((m) => challengesTo(r, m).length);
  return who.filter((m) => !turnOf(r, m, phase));
}

export interface Live { stage: Stage; busy: Member[]; failed: Partial<Record<Member, string>> }

const fatal = (e: unknown) => e instanceof CouncilError && ['signed_out', 'not_invited', 'too_fast', 'paid_only'].includes(e.code);

/**
 * Teamwork: the members improve one shared solution in turn, then help each other once more, then the coordinator finishes it.
 * In automatic mode the server picks the members, and another AI takes the place of one that cannot answer.
 */
async function runTeam(start: Run, stopped: () => boolean, update: (r: Run, live: Live) => void): Promise<Run> {
  let run = start;
  const failed: Live['failed'] = {};
  const show = (stage: Stage, busy: Member[]) => update(run, { stage, busy: [...busy], failed: { ...failed } });
  const route = async () => {
    const got = await call<{ plan: Choice; judge: Member; members: Member[] }>({ action: 'step', run: run.id, phase: 'route', failed: Object.keys(failed) });
    run = { ...run, ...got };
  };
  const step = async (phase: Phase, member: Member) => {
    const { turn } = await call<{ turn: Turn }>({ action: 'step', run: run.id, phase, member });
    run = { ...run, ac_turns: [...run.ac_turns, turn] };
  };
  const worked = () => run.ac_turns.filter((t) => t.phase === 'work' || t.phase === 'answer');
  show('work', []);
  if (!run.plan) await route();
  for (let changes = 0; ;) {
    if (stopped()) return run;
    const { chosen } = run.plan as Choice;
    // Automatic is quick: the strongest AI writes, then the others correct it at the same time.
    if (run.mode === 'auto' && worked().length) break;
    const phase = chosen.length > 1 || run.mode === 'team' || worked().some((t) => t.phase === 'work') ? 'work' : 'answer';
    const member = chosen.find((m) => !failed[m] && !turnOf(run, m, phase));
    if (!member) break;
    show(phase, [member]);
    try {
      await step(phase, member);
    } catch (e) {
      if (fatal(e)) throw e;
      failed[member] = (e as Error).message;
      // With some work already done, a missing colleague is not worth an error.
      if (changes++ < (run.mode === 'auto' ? 5 : 2)) try { await route(); } catch (x) { if (fatal(x) || !worked().length) throw x; }
    }
  }
  if (!worked().length) throw new Error([...new Set(Object.values(failed))].slice(-2).join(' ') || 'No AI could answer. Press Continue to try again.');
  // The last one to work has just read everything, so the others speak now.
  const hands = run.ac_turns.filter((t) => t.phase === 'work').map((t) => t.member);
  const readers = run.mode !== 'auto' ? hands.slice(0, -1) : hands.length ? (run.plan as Choice).chosen.filter((m) => m !== hands[hands.length - 1]) : [];
  const busy = readers.filter((m) => !turnOf(run, m, 'exchange'));
  if (busy.length) {
    if (stopped()) return run;
    show('exchange', busy);
    await Promise.all([...busy].map(async (member) => {
      try { await step('exchange', member); } catch (e) { if (fatal(e)) throw e; if (run.mode === 'team') failed[member] = (e as Error).message; }
      busy.splice(busy.indexOf(member), 1);
      show('exchange', busy);
    }));
  }
  if (stopped()) return run;
  if (run.mode === 'auto') for (const m of Object.keys(failed)) delete failed[m]; // already replaced
  const done = await decide(run, failed, show);
  // When the others found nothing to change, it has already been checked and calculated.
  if (!(run.plan as Choice).deep || !done.verdict || done.verdict.checked || (done.verdict.agreed && run.ac_turns.some((t) => t.phase === 'exchange'))) return done;
  run = done; // the answer can be read while it is checked
  // A big task gets one more look, and the numbers are calculated again, before the person sees it.
  const lost: Member[] = [];
  for (let tries = 0; tries < 2 && !stopped(); tries++) {
    show('check', []);
    try {
      let { verdict } = await call<{ verdict: Verdict }>({ action: 'step', run: run.id, phase: 'verify', failed: lost });
      if (!verdict.checked!.ok && !stopped()) {
        show('verdict', [done.judge!]);
        try { ({ verdict } = await call<{ verdict: Verdict }>({ action: 'step', run: run.id, phase: 'repair' })); } catch (e) { if (fatal(e)) throw e; }
      }
      return { ...done, verdict };
    } catch (e) {
      if (fatal(e)) return done; // the answer itself is complete
      const next = (run.plan as Choice).chosen.find((m) => m !== done.judge && !lost.includes(m));
      if (next) lost.push(next); else break;
    }
  }
  return done;
}

/**
 * Runs every step that is still missing, in order. Each step is saved by the server as it finishes,
 * so calling this again later continues from where it stopped.
 */
export async function runCouncil(start: Run, stopped: () => boolean, update: (r: Run, live: Live) => void): Promise<Run> {
  if (start.mode === 'auto' || start.mode === 'team') return runTeam(start, stopped, update);
  let run = start;
  const failed: Live['failed'] = {};
  const show = (stage: Stage, busy: Member[]) => update(run, { stage, busy: [...busy], failed: { ...failed } });

  if (run.mode === 'teamwork' && !run.plan) {
    show('plan', [run.members.includes('chatgpt') ? 'chatgpt' : run.members[0]]);
    const { plan } = await call<{ plan: Plan }>({ action: 'step', run: run.id, phase: 'plan' });
    run = { ...run, plan };
  }
  for (const phase of ['answer', 'challenge', 'reply'] as Phase[]) {
    if (stopped()) return run;
    const busy = due(run, phase).filter((m) => !failed[m]);
    if (!busy.length) continue;
    show(phase, busy);
    await Promise.all([...busy].map(async (member) => {
      try {
        const { turn } = await call<{ turn: Turn }>({ action: 'step', run: run.id, phase, member });
        run = { ...run, ac_turns: [...run.ac_turns, turn] };
      } catch (e) {
        if (fatal(e)) throw e;
        failed[member] = (e as Error).message;
      }
      busy.splice(busy.indexOf(member), 1);
      show(phase, busy);
    }));
    // If the AI chosen for the work cannot do it, another one takes the same task.
    const lead = (run.plan as Plan | null)?.lead;
    if (phase === 'answer' && run.mode === 'teamwork' && lead && failed[lead] && run.members.some((m) => !failed[m])) {
      const { plan } = await call<{ plan: Plan }>({ action: 'step', run: run.id, phase: 'plan', without: lead });
      run = { ...run, plan };
      show(phase, [plan.lead]);
      const { turn } = await call<{ turn: Turn }>({ action: 'step', run: run.id, phase, member: plan.lead });
      run = { ...run, ac_turns: [...run.ac_turns, turn] };
    }
    if (phase === 'answer') {
      const n = run.ac_turns.filter((t) => t.phase === 'answer').length;
      if (n < (run.mode === 'teamwork' ? 1 : 2)) {
        const why = [...new Set(Object.values(failed))].join(' ');
        throw new Error(`${run.mode === 'teamwork' ? 'The work could not be completed.' : 'A debate needs at least two answers.'} ${why}`);
      }
    }
  }
  if (stopped()) return run;
  return decide(run, failed, show);
}

/** One AI writes the final answer. If it cannot (no credit, limit reached), a participant who can takes over. */
async function decide(run: Run, failed: Live['failed'], show: (stage: Stage, busy: Member[]) => void): Promise<Run> {
  const spoke = [...new Set(['chatgpt', 'gemini', 'claude', 'kimi', 'deepseek', 'glm', 'minimax', ...run.members])].filter((m) => m !== run.judge && run.ac_turns.some((t) => t.member === m));
  const judges = [run.judge!, ...spoke].filter((m, _, all) => !failed[m] || all.every((x) => failed[x]));
  const team = run.ac_turns.some((t) => t.phase === 'work');
  let verdict: Verdict | null = null;
  for (const judge of judges) {
    if (judge !== run.judge) {
      must(await supabase.from('ac_runs').update({ judge }).eq('id', run.id).select());
      run = { ...run, judge };
    }
    show('verdict', [judge]);
    try {
      ({ verdict } = await call<{ verdict: Verdict }>({ action: 'step', run: run.id, phase: 'verdict' }));
      break;
    } catch (e) {
      const last = judge === judges[judges.length - 1];
      // The shared solution is complete even when nobody can add the last corrections.
      if (last && team && !fatal(e)) { ({ verdict } = await call<{ verdict: Verdict }>({ action: 'step', run: run.id, phase: 'verdict', settle: true })); break; }
      if (last || fatal(e)) throw e;
      failed[judge] = (e as Error).message;
    }
  }
  return { ...run, verdict };
}
