// The AI providers: names, key names, models, and how each official API is called.

import { family, readModels, SERVICES, title, type Found } from "./services.ts";

/** One of the ids below, or "service:model", for example "ovh:gpt-oss-120b". From OpenRouter only free models are accepted. */
export type Member = string;
export type Json = Record<string, any>;
export type Health = { member: string; retry_at: string | null; code?: string | null; ok_at?: string | null; remaining?: number | null; ms: number | null; fails: number; good?: number; bad?: number; today?: number };
export type Info = { name: string; maker: string; service: string; model: string; budget: number };
export type Link = { service: string; how: string; models: Found[]; checked_at: string | null; expires_at: string | null; problem: string | null };
/** A reply that the visitor's own browser fetched, for services that count requests per visitor. */
export type Given = { member: Member; text?: string; tokens?: number; ms?: number; cut?: boolean; status?: number; detail?: string; wait?: number };
/** The person who is asking. Keys belong to this one person and are passed along, never kept between requests. */
export type Who = {
  id: string; admin: boolean; keys: Record<string, string>; health: Health[]; links: Link[];
  spend: boolean; // Automatic may use services that cost this person credits
  local: string[]; // services this person's browser can call
  given: Given[];
  left?: number | null; // free OpenRouter requests left today
  quick?: boolean; // another AI can take over, so do not wait for a busy one
  long?: boolean; // this step may produce a long text
  deep?: boolean; // a big task: thinking time matters more than speed
  cut?: boolean; // set when the last reply was cut off at the provider's length limit
  log: (line: Json) => Promise<void>;
};
/** Not an error: asks the visitor's browser to make this one call and send the reply back. */
export class Ask extends Error {
  member: Member;
  url: string;
  body: Json;
  wait: number;
  backup?: Ask; // may be asked as well when this one is slow
  constructor(member: Member, url: string, body: Json, wait: number) {
    super("ask");
    this.member = member;
    this.url = url;
    this.body = body;
    this.wait = wait;
  }
}

export const AI: Record<string, Info> = {
  // budget = characters of other people's text sent in one request (Groq's free plan is small).
  chatgpt: { name: "ChatGPT", maker: "openai", service: "openai", model: "gpt-6-luna", budget: 90000 },
  claude: { name: "Claude", maker: "anthropic", service: "anthropic", model: "claude-haiku-5-5", budget: 90000 },
  gemini: { name: "Gemini", maker: "google", service: "gemini", model: "gemini-3.5-flash-lite", budget: 90000 },
  groq: { name: "Groq", maker: "openai", service: "groq", model: "openai/gpt-oss-120b", budget: 12000 },
  qwen: { name: "Qwen", maker: "qwen", service: "groq", model: "qwen/qwen3.8-27b", budget: 12000 }, // Alibaba's model, served free by Groq
  // Four Chinese models that NVIDIA serves free with one key.
  deepseek: { name: "DeepSeek", maker: "deepseek", service: "nvidia", model: "deepseek-ai/deepseek-v4.1-flash", budget: 60000 },
  glm: { name: "GLM", maker: "z-ai", service: "nvidia", model: "z-ai/glm-5.3-flash", budget: 60000 },
  kimi: { name: "Kimi", maker: "moonshotai", service: "nvidia", model: "moonshotai/kimi-k3.1-pro", budget: 60000 },
  minimax: { name: "MiniMax", maker: "minimax", service: "nvidia", model: "minimaxai/minimax-m3.1-flash", budget: 60000 },
};
const SPARE = "gemini-3.1-flash-lite";
export const ALL = Object.keys(AI);
/** The administrator's own keys. They are used for the administrator only. */
export const ENV: Record<string, string> = {
  gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY", nvidia: "NVIDIA_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY",
};
const ANY = /^([a-z][a-z0-9-]*):([A-Za-z0-9@][\w./@+:-]{1,95})$/;
const split = (v: string) => { const m = ANY.exec(v); return m && Object.hasOwn(SERVICES, m[1]) && !m[2].includes("..") && (m[1] !== "openrouter" || /^[^/]+\/[^/]+:free$/.test(m[2])) ? m : null; };
export const isMember = (v: unknown): v is Member => typeof v === "string" && (Object.hasOwn(AI, v) || !!split(v));
export function info(m: Member): Info {
  if (Object.hasOwn(AI, m)) return AI[m];
  const [, service, model] = split(m) ?? [];
  if (!model) throw new Fail(400, "bad_request", "Unknown AI.");
  return { name: title(model), maker: family(model), service, model, budget: SERVICES[service].budget ?? 60000 };
}
/** A short id that an AI can repeat without mistakes. */
export const tag = (m: Member) => (Object.hasOwn(AI, m) ? m : m.replace(/^.*[/:](?!free$)/, "").replace(/:free$/, ""));

/** Most services store the key alone; some need more, such as an account number or a renewal token. */
export function secretOf(who: Who, service: string): { key: string; account?: string; refresh?: string } {
  const raw = who.keys[service] ?? "";
  if (!raw.startsWith("{")) return { key: raw };
  try { return JSON.parse(raw); } catch { return { key: "" }; }
}
export const baseOf = (who: Who, service: string) => SERVICES[service].base.replace("ACCOUNT", secretOf(who, service).account ?? "");

export function keyOf(who: Who, m: Member): string {
  const { service } = info(m);
  if (SERVICES[service].how === "browser") return who.local.includes(service) ? "browser" : "";
  if (SERVICES[service].how === "open") return "open";
  const own = secretOf(who, service).key;
  if (own) return own;
  // Never a fallback for visitors: these are the administrator's keys.
  return who.admin && ENV[service] ? (Deno.env.get(ENV[service]) ?? "").trim() : "";
}

export class Fail extends Error {
  status: number;
  code: string;
  rest: number; // seconds to leave this AI alone
  constructor(status: number, code: string, message: string, rest = 0) {
    super(message);
    this.status = status;
    this.code = code;
    this.rest = rest;
  }
}
// ---------- the free models OpenRouter offers today ----------

type Free = { id: Member; effort: string | null; json: boolean };
let catalog: { at: number; free: Free[]; scores: Record<string, Json> } = { at: 0, free: [], scores: {} }; // public data, the same for everyone
export const slug = (model: string) => model.replace(/^.*\//, "").replace(/:free$/, "").replace(/\./g, "-");
async function load() {
  if (Date.now() - catalog.at < 3600000) return catalog;
  const res = await fetch(`${SERVICES.openrouter.base}/models`, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  const all: any[] = res?.ok ? (await res.json().catch(() => null))?.data ?? [] : [];
  if (!all.length) return catalog; // keep yesterday's list rather than none
  const scores: Record<string, Json> = {};
  for (const x of all) if (x.benchmarks?.artificial_analysis) scores[slug(String(x.id))] = x.benchmarks.artificial_analysis;
  const free = all.filter((x) =>
    isMember(`openrouter:${x.id}`) && Number(x.pricing?.prompt) === 0 && Number(x.pricing?.completion) === 0
    && x.architecture?.output_modalities?.join() === "text" && x.context_length >= 60000 && x.supported_parameters?.includes("temperature")
    && !/toolcall|guard|safety|embed|rerank/.test(x.id) && !(x.expiration_date && Date.parse(x.expiration_date) < Date.now()))
    .map((x) => {
      const can: string[] = x.reasoning?.supported_efforts ?? [];
      return { id: `openrouter:${x.id}`, effort: ["medium", "low"].find((e) => can.includes(e)) ?? null, json: !!x.supported_parameters?.includes("response_format") };
    });
  return (catalog = { at: Date.now(), free, scores });
}
export const benchmarks = async () => (await load()).scores;

const lists: Record<string, { at: number; found: Found[] }> = {}; // public lists of the services that need no account
async function open(service: string): Promise<Found[]> {
  const s = SERVICES[service];
  if (s?.how !== "browser" && s?.how !== "open") return [];
  if (s.list) return s.list.map((id) => ({ id }));
  if (Date.now() - (lists[service]?.at ?? 0) < 3600000) return lists[service].found;
  const res = await fetch(`${s.base}/models`, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  const found = res?.ok ? readModels(service, await res.json().catch(() => null)) : [];
  if (!found.length) return lists[service]?.found ?? [];
  lists[service] = { at: Date.now(), found };
  return found;
}

const OPEN = Object.keys(SERVICES).filter((s) => SERVICES[s].how === "open");
/** Every AI this person can use with their own connections. */
export async function reachable(who: Who): Promise<Member[]> {
  const direct = ALL.filter((m) => keyOf(who, m));
  const same = new Set(direct.map((m) => `${info(m).service}:${info(m).model}`));
  const linked = who.links.filter((l) => who.keys[l.service] && l.service !== "openrouter").flatMap((l) => l.models.map((x) => `${l.service}:${x.id}`));
  const local = (await Promise.all([...who.local, ...OPEN].map(async (s) => (await open(s)).map((x) => `${s}:${x.id}`)))).flat();
  const free = who.keys.openrouter && who.left !== 0 ? (await load()).free.map((x) => x.id) : [];
  return [...direct, ...[...free, ...local, ...linked].filter((m) => isMember(m) && !same.has(m))];
}

export async function quota(who: Who): Promise<{ left: number; limit: number } | "broken" | null> {
  if (!who.keys.openrouter) return null;
  const res = await fetch(`${SERVICES.openrouter.base}/key`, { headers: { Authorization: `Bearer ${who.keys.openrouter}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (res?.status === 401) return "broken";
  const q = res?.ok ? (await res.json().catch(() => null))?.data?.free_model_daily_requests : null;
  return typeof q?.remaining === "number" && typeof q?.limit === "number" ? { left: Math.max(0, q.remaining), limit: q.limit } : null;
}

// ---------- calling them ----------

const HOUR = 3600;
const untilMidnight = () => Math.ceil((86400000 - (Date.now() % 86400000)) / 1000);
export function explain(who: Who, m: Member, status: number, detail: string, pause = 0): Fail {
  const { name, service } = info(m);
  const own = !!who.keys[service], at = SERVICES[service].name;
  if (["browser", "open"].includes(SERVICES[service].how)) {
    if (/insufficient|usage.?limit|quota|funding|credit/i.test(detail) && service === "puter") return new Fail(429, "quota", "You have used the free allowance of your Puter account for now.", 6 * HOUR);
    if (status === 401 && service === "puter") return new Fail(502, "bad_key", "Puter asks you to sign in again. Open AI accounts and connect it.", HOUR);
    // The provider says how long to wait. An internet address can change, so never rest longer than a day.
    if (status === 429 && pause > 300) return new Fail(429, "limit", `${name} has no free requests left at ${at} for your internet connection right now.`, Math.min(24 * HOUR, Math.ceil(pause)));
    if (status === 429) return new Fail(429, "busy", `${name} is busy. Wait a minute, then press Continue.`, Math.max(60, Math.ceil(pause)));
    if ([401, 402, 403, 404].includes(status)) return new Fail(502, "bad_model", `${at} does not offer ${name} for free any more.`, 24 * HOUR);
    if (status === 504) return new Fail(504, "slow", `${name} took too long to respond.`, 600);
    return new Fail(502, "down", `${name} is not available at ${at} right now.`, 900);
  }
  if (service === "openrouter") {
    if (status === 401) return new Fail(502, "bad_key", "OpenRouter no longer accepts your connection. Open Settings, disconnect it and connect again.", HOUR);
    if (status === 402) return new Fail(502, "no_credit", "Your OpenRouter balance is below zero, which also blocks the free models.", HOUR);
    if (/data policy|privacy/i.test(detail)) return new Fail(502, "privacy", `Your OpenRouter privacy settings block ${name}. To allow free models, open openrouter.ai/settings/privacy.`, HOUR);
    if (status === 429 && /per-day/i.test(detail)) return new Fail(429, "quota", "You have used all your free OpenRouter requests for today. They come back tomorrow.", untilMidnight());
    if (status === 429) return new Fail(429, "busy", `${name} is busy right now. Wait a minute, then press Continue.`, 90);
  }
  if (status === 403 && service === "nvidia") return new Fail(502, "not_active", `NVIDIA has not opened ${name} for your key yet. Open the model's page on build.nvidia.com and press Try API once.`, HOUR);
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail)))
    return new Fail(502, "bad_key", `${own ? at : name} rejected the API key. ${own ? "Connect it again under AI accounts." : `Check ${ENV[service]} in Supabase.`}`, HOUR);
  if (status === 402 || /credit balance|insufficient_quota|insufficient balance|insufficient credit|exceeded your current quota, please check your plan/i.test(detail) && service !== "gemini")
    return new Fail(502, "no_credit", `${name} sat this one out: ${own ? `your ${at} account` : "its API is not free and the account"} has no credit.`, HOUR);
  if (status === 429 && /per.?day|daily|per.?month|monthly|neurons|RPD|TPD/i.test(detail) && !/try again in/i.test(detail)) return new Fail(429, "quota", `Your free limit at ${at} is used up for today.`, untilMidnight());
  if (status === 404) return new Fail(502, "bad_model", `${name} no longer offers this model. Choose another one in Settings.`, HOUR);
  if (status === 413) return new Fail(502, "too_long", `This debate is too long for ${name}'s current plan.`);
  const again = detail.match(/try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]*)s?/i);
  const wait = again ? Number(again[1] ?? 0) * HOUR + Number(again[2] ?? 0) * 60 + Number(again[3] || 0) : 0;
  if (status === 429 && again && (again[1] || again[2]))
    return new Fail(429, "limit", `${name} has used up its limit for now. It can take part again in about ${[again[1] && `${again[1]} h`, again[2] && `${again[2]} min`].filter(Boolean).join(" ")}.`, wait);
  if (status === 429) return new Fail(429, "limit", `${name} has reached its usage limit. Wait a minute, then press Continue.`, Math.max(60, wait));
  if (status >= 500) return new Fail(502, "down", `${name} is temporarily unavailable. Press Continue to try again.`, 120);
  return new Fail(502, "refused", `${name} refused the request (error ${status}).`);
}

export function modelOf(m: Member, chosen: Json): string {
  const v = Object.hasOwn(AI, m) ? chosen?.[m] : null;
  return typeof v === "string" && /^[\w./:-]{2,100}$/.test(v) && !v.includes("..") ? v : info(m).model;
}

/** Asks one AI and notes how it went: who, which model, how long. Never the question or the answer. */
export async function ask(who: Who, m: Member, model: string, system: string, user: string, json = false): Promise<string> {
  const from = Date.now();
  const line = { member: m, model, own: !!who.keys[info(m).service] || SERVICES[info(m).service].how === "browser" };
  try {
    const { text, tokens, ms, remaining } = await send(who, m, model, system, user, json);
    await who.log({ ...line, ok: true, ms: ms ?? Date.now() - from, tokens, ...(remaining == null ? {} : { remaining }) });
    return text;
  } catch (e) {
    if (e instanceof Fail && e.code !== "not_connected") {
      const note = { ...line, ok: false, code: e.code, ms: Date.now() - from, ...(e.rest ? { retry_at: new Date(Date.now() + e.rest * 1000).toISOString() } : {}) };
      await who.log(note);
      // A used-up quota, an empty balance or a refused key concerns every model of that provider.
      if (["quota", "no_credit", "bad_key"].includes(e.code)) await who.log({ ...note, member: `${info(m).service}:*`, ms: 0 });
    }
    throw e;
  }
}

async function send(who: Who, m: Member, model: string, system: string, user: string, json: boolean): Promise<{ text: string; tokens: number | null; ms?: number; remaining?: number }> {
  const { name, service } = info(m);
  const key = keyOf(who, m);
  if (!key) throw new Fail(503, "not_connected", `${name} is not connected. ${who.admin && ENV[service] ? `Add ${ENV[service]} in Supabase.` : "Connect it under AI accounts."}`);
  const local = SERVICES[service].how === "browser";
  if (local) {
    const got = who.given.find((x) => x.member === m);
    if (got && typeof got.text !== "string") throw explain(who, m, Number(got.status) || 502, String(got.detail ?? "").slice(0, 2000), Number(got.wait) || 0);
    if (got) {
      const text = got.text!.slice(0, 200000).replace(/^[\s\S]*<\/think>/, "").trim();
      if (!text) throw new Fail(502, "empty", `${name} returned an empty answer. Press Continue to try again.`, 1800);
      who.cut = got.cut === true;
      return { text, tokens: Number.isInteger(got.tokens) ? got.tokens! : null, ms: Math.min(600000, Math.max(0, Math.round(Number(got.ms) || 0))) };
    }
  }
  // Groq's free plan lets Qwen write only about 1,000 tokens a minute, so it has to be brief to speak in every round.
  if (m === "qwen") system += "\n\nKeep your whole reply under 150 words in total, however many people you address.";
  const deadline = Date.now() + 100000; // the platform recycles a server after 150 s

  let url: string, headers: Record<string, string>, body: Json;
  if (service === "gemini") {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    headers = { "x-goog-api-key": key };
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        ...(json ? { responseMimeType: "application/json" } : {}),
        ...(/^gemini-3\.[5-9]-flash-lite/.test(model) ? { thinkingConfig: { thinkingLevel: "MEDIUM" } } : {}), // thinks for about 5 s; the larger models take 25 s or more
      },
    };
  } else if (service === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
    body = { model, max_tokens: who.long ? 12000 : 6000, system, messages: [{ role: "user", content: user }] };
  } else {
    const about = service === "openrouter" ? (await load()).free.find((x) => x.id === m) : null;
    url = `${baseOf(who, service)}/chat/completions`;
    headers = { ...(key === "open" ? {} : { Authorization: `Bearer ${key}` }), ...(service === "openrouter" ? { "X-Title": "AI COUNCIL" } : {}) };
    body = {
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json && (service === "openrouter" ? about?.json : ["openai", "groq", "deepseek", "mistral"].includes(service)) ? { response_format: { type: "json_object" } } : {}),
      ...(service === "groq" ? { max_completion_tokens: m === "qwen" ? 700 : 3000 } : SERVICES[service].max ? { max_tokens: SERVICES[service].max } : {}),
      ...(service === "groq" && model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
      ...(service === "groq" && model.includes("gpt-oss") ? { reasoning_effort: "medium" } : {}),
      ...(about?.effort ? { reasoning: { effort: about.effort } } : {}),
    };
  }

  if (local) throw new Ask(m, url, body, who.deep ? 110000 : 75000);

  // Google's free servers are sometimes busy or hang: then use its older model instead of waiting.
  const lite = service === "gemini" && model.includes("flash-lite") && model !== SPARE;
  const spare = () => {
    url = url.replace(encodeURIComponent(model), SPARE);
    delete body.generationConfig.thinkingConfig;
  };
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(5000, Math.min(lite && attempt === 1 ? (who.long ? 30000 : 15000) : who.quick ? (who.deep ? 95000 : who.long ? 60000 : 40000) : who.long ? 95000 : 60000, deadline - Date.now()))),
      });
    } catch {
      if (lite && attempt === 1) {
        spare();
        continue;
      }
      throw new Fail(504, "slow", `${name} (${model}) took too long to respond. Press Continue, or choose a faster model in Settings.`, 300);
    }
    const data: any = await res.json().catch(() => null);
    const inside = data?.error ?? data?.choices?.[0]?.error; // OpenRouter can report a failure inside a normal reply
    const status = res.ok && inside ? Number(inside.code) || 502 : res.status;
    if (status >= 400) {
      const detail = JSON.stringify(inside ?? data ?? "").slice(0, 2000);
      if (lite && attempt === 1 && status === 503) {
        spare();
        continue;
      }
      const noCredit = /insufficient_quota|credit balance/i.test(detail);
      if (attempt === 1 && !noCredit && !who.quick && !/per-day/i.test(detail) && [429, 500, 502, 503, 529].includes(status)) {
        const told = Number(res.headers.get("retry-after")) || Number(detail.match(/retryDelay[^\d]*(\d+)/)?.[1]) || 4;
        const wait = Math.min(told + 1, 50) * 1000;
        if (told <= (m === "qwen" ? 15 : 49) && Date.now() + wait < deadline - 30000) {
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
      }
      throw explain(who, m, status, detail);
    }
    // BlockRun lets another model answer when this one is full. Nobody may speak under a wrong name.
    if (service === "blockrun" && data?.model && data.model !== model) throw new Fail(429, "busy", `${name} is busy. Wait a minute, then press Continue.`, 300);
    const join = (v: any) => (Array.isArray(v) ? v.filter((x) => !x?.thought && typeof x?.text === "string").map((x) => x.text).join("") : "");
    const out = service === "gemini" ? join(data?.candidates?.[0]?.content?.parts)
      : service === "anthropic" ? join(data?.content)
      : data?.choices?.[0]?.message?.content?.replace(/^[\s\S]*<\/think>/, "");
    if (attempt === 1 && body.reasoning_effort === "medium" && !String(out ?? "").trim()) { // all the room went into thinking
      body.reasoning_effort = "low";
      continue;
    }
    if (typeof out !== "string" || !out.trim()) throw new Fail(502, "empty", `${name} returned an empty answer. Press Continue to try again.`, 1800);
    who.cut = [data?.choices?.[0]?.finish_reason, data?.stop_reason, data?.candidates?.[0]?.finishReason].some((x) => /^(length|max_tokens)$/i.test(String(x)));
    const used = Number(data?.usage?.total_tokens ?? data?.usageMetadata?.totalTokenCount);
    const remaining = parseInt(res.headers.get("x-ratelimit-remaining-requests-day") ?? res.headers.get("x-ratelimit-remaining-requests") ?? "", 10);
    return { text: out.trim(), tokens: Number.isInteger(used) ? used : null, ...(Number.isInteger(remaining) ? { remaining } : {}) };
  }
}

// ---------- model lists ----------

const scoreOf = async (id: string) => { const s = (await benchmarks())[slug(id.toLowerCase()).replace(/-(\d{8}|\d{6}|\d{4})$/, "")]; return typeof s?.intelligence_index === "number" ? s.intelligence_index : 0; };
/** Tests a key at its provider and returns the models it opens. */
export async function discover(who: Who, service: string): Promise<Found[]> {
  const s = SERVICES[service], { key } = secretOf(who, service);
  const call = (path: string, init: RequestInit = {}) => fetch(`${baseOf(who, service)}${path}`, {
    ...init, signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", ...(service === "gemini" ? { "x-goog-api-key": key } : service === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { Authorization: `Bearer ${key}` }) },
  }).catch(() => { throw new Fail(504, "slow", `${s.name} did not respond. Try again.`); });
  const refuse = (status: number, text: string) => {
    if ([401, 403].includes(status) || (status === 400 && /api.?key|token|auth/i.test(text))) throw new Fail(400, "bad_key", `${s.name} does not accept this key. Copy it again from its page.`);
  };
  let found: Found[] = (s.list ?? []).map((id) => ({ id }));
  if (!s.list || !s.check) {
    const res = await call(service === "gemini" ? "/models?pageSize=200" : service === "anthropic" ? "/models?limit=100" : "/models");
    const text = await res.text();
    refuse(res.status, text);
    if (!s.list) {
      if (!res.ok) throw new Fail(502, "down", `${s.name} could not list its models (error ${res.status}). Try again later.`);
      let data: unknown = null;
      try { data = JSON.parse(text); } catch { /* handled below */ }
      found = readModels(service, data);
      if (!found.length) throw new Fail(502, "empty", `${s.name} offers no chat model for this account.`);
    }
  }
  if (s.check) { // the list is public, so it says nothing about the key
    const res = await call("/chat/completions", { method: "POST", body: JSON.stringify({ model: s.check === "real" ? found[0].id : "council-key-check", messages: [{ role: "user", content: "Hi" }], max_tokens: 5 }) });
    refuse(res.status, await res.text());
  }
  const ranked = await Promise.all(found.map(async (x) => [x, await scoreOf(x.id)] as const));
  return ranked.sort((a, b) => b[1] - a[1]).map(([x]) => x).slice(0, 60);
}

export async function listModels(who: Who, m: Member): Promise<string[]> {
  if (!keyOf(who, m) || !Object.hasOwn(AI, m)) return [];
  const { service } = info(m);
  const found = await discover({ ...who, keys: { ...who.keys, [service]: keyOf(who, m) } }, service);
  const maker = /^(qwen|deepseek|glm|kimi|minimax)$/.test(m) ? AI[m].model.split("/")[0] + "/" : ""; // these share a key, so each shows only its own models
  return found.map((x) => x.id).filter((x) => x.startsWith(maker) && (m !== "chatgpt" || /^(gpt|o\d|chatgpt)/.test(x))).sort().reverse();
}
