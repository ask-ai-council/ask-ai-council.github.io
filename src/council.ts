import { createClient } from '@supabase/supabase-js';

// Public browser values, protected by the database's own access rules. AI keys never reach this code.
const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string;
export const supabase = createClient(URL, KEY);

export type Member = 'chatgpt' | 'claude' | 'gemini' | 'groq' | 'qwen' | 'deepseek' | 'glm' | 'kimi' | 'minimax';
export type Phase = 'answer' | 'challenge' | 'reply';
export const MEMBERS: Member[] = ['chatgpt', 'claude', 'gemini', 'groq', 'qwen', 'deepseek', 'glm', 'kimi', 'minimax'];
export const SEATS = 6; // more than this makes a debate long and repetitive
export const NAME: Record<Member, string> = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', groq: 'Groq', qwen: 'Qwen', deepseek: 'DeepSeek', glm: 'GLM', kimi: 'Kimi', minimax: 'MiniMax' };
export const MAKER: Record<Member, string> = { chatgpt: 'OpenAI', claude: 'Anthropic', gemini: 'Google', groq: 'Groq', qwen: 'Alibaba, through Groq', deepseek: 'DeepSeek, through NVIDIA', glm: 'Z.ai, through NVIDIA', kimi: 'Moonshot, through NVIDIA', minimax: 'MiniMax, through NVIDIA' };

export interface Conversation { id: string; title: string; updated_at: string }
export interface Plan { coordinator: Member; lead: Member; reason: string; brief: string; instead_of?: Member }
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
  };
}
export interface Run {
  id: string;
  conversation_id: string;
  question: string;
  mode: 'debate' | 'teamwork';
  members: Member[];
  judge: Member;
  models: Partial<Record<Member, string>>;
  plan: Plan | null;
  verdict: Verdict | null;
  ac_turns: Turn[];
  kind?: string;
}
export interface Settings {
  members: Member[];
  mode: 'debate' | 'teamwork';
  judge: Member | 'auto';
  models: Partial<Record<Member, string>>;
}
export type Status = Record<Member, { connected: boolean; model: string; secret: string }>;
export const DEFAULTS: Settings = { members: ['chatgpt', 'claude', 'gemini', 'groq', 'qwen'], mode: 'debate', judge: 'auto', models: {} };

export class CouncilError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

export async function call<T>(body: Record<string, unknown>, tries = 0): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new CouncilError('signed_out', 'Your session has expired. Sign in again.');
  let res: Response;
  try {
    res = await fetch(`${URL}/functions/v1/council`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new CouncilError('offline', 'The council server could not be reached. Check your connection, then press Continue.');
  }
  // Supabase recycles its servers now and then, even mid-step. Finished steps are saved, so asking again is safe.
  if (res.status === 546 && tries < 2) return call<T>(body, tries + 1);
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw new CouncilError(out?.error?.code ?? 'unknown', out?.error?.message ?? `The council server returned an error (${res.status}).`);
  return out as T;
}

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
export function pickJudge(choice: Settings['judge'], members: Member[], status: Status): Member {
  if (choice !== 'auto' && status[choice].connected) return choice;
  const order: Member[] = ['claude', 'chatgpt', 'gemini', 'kimi', 'deepseek', 'glm', 'minimax', 'qwen', 'groq'];
  const ready = order.filter((m) => status[m].connected);
  return ready.find((m) => !members.includes(m) && ['claude', 'chatgpt', 'gemini'].includes(m)) ?? ready[0] ?? 'gemini';
}

// ---------- running a debate ----------

export type Stage = 'plan' | Phase | 'verdict';
export const stagesOf = (r: Run): Stage[] => (r.mode === 'teamwork' ? ['plan', 'answer', 'challenge', 'reply', 'verdict'] : ['answer', 'challenge', 'reply', 'verdict']);
export const challengesTo = (r: Run, m: Member) =>
  r.ac_turns.flatMap((t) => (t.content.challenges ?? []).filter((c) => c.to === m).map((c) => ({ from: t.member, text: c.text })));
export const turnOf = (r: Run, m: Member, p: Phase) => r.ac_turns.find((t) => t.member === m && t.phase === p);

/** Who still has to speak in a stage. */
function due(r: Run, phase: Phase): Member[] {
  const answered = r.members.filter((m) => turnOf(r, m, 'answer'));
  const who =
    phase === 'answer' ? (r.mode === 'teamwork' ? [r.plan!.lead] : r.members)
    : phase === 'challenge' ? (r.mode === 'teamwork' ? r.members.filter((m) => m !== r.plan!.lead) : answered)
    : answered.filter((m) => challengesTo(r, m).length);
  return who.filter((m) => !turnOf(r, m, phase));
}

export interface Live { stage: Stage; busy: Member[]; failed: Partial<Record<Member, string>> }

/**
 * Runs every step that is still missing, in order. Each step is saved by the server as it finishes,
 * so calling this again later continues from where it stopped.
 */
export async function runCouncil(start: Run, stopped: () => boolean, update: (r: Run, live: Live) => void): Promise<Run> {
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
        if (e instanceof CouncilError && (e.code === 'signed_out' || e.code === 'not_owner')) throw e;
        failed[member] = (e as Error).message;
      }
      busy.splice(busy.indexOf(member), 1);
      show(phase, busy);
    }));
    // If the AI chosen for the work cannot do it, another one takes the same task.
    const lead = run.plan?.lead;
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
  // If the chosen judge cannot answer (no credit, limit reached), a participant who can takes over.
  const spoke = (['chatgpt', 'gemini', 'claude', 'kimi', 'deepseek', 'glm', 'minimax', 'qwen', 'groq'] as Member[]).filter((m) => m !== run.judge && run.ac_turns.some((t) => t.member === m));
  const judges = [run.judge, ...spoke].filter((m, _, all) => !failed[m] || all.every((x) => failed[x]));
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
      if (judge === judges[judges.length - 1] || (e instanceof CouncilError && (e.code === 'signed_out' || e.code === 'not_owner'))) throw e;
      failed[judge] = (e as Error).message;
    }
  }
  run = { ...run, verdict };
  show('verdict', []);
  return run;
}
