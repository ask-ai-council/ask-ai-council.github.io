// The AI providers: names, key names, models, and how each official API is called.

export type Service = "openrouter" | "gemini" | "groq" | "nvidia" | "openai" | "anthropic";
/** One of the ids below, or "openrouter:maker/model:free". Only free OpenRouter models are accepted, so nobody can be charged. */
export type Member = string;
export type Json = Record<string, any>;
export type Health = { member: string; retry_at: string | null; ms: number | null; fails: number };
export type Info = { name: string; maker: string; service: Service; model: string; budget: number };
/** The person who is asking. Keys belong to this one person and are passed along, never kept between requests. */
export type Who = {
  id: string; admin: boolean; keys: Partial<Record<Service, string>>; health: Health[];
  left?: number | null; // free OpenRouter requests left today
  quick?: boolean; // another AI can take over, so do not wait for a busy one
  long?: boolean; // this step may produce a long text
  cut?: boolean; // set when the last reply was cut off at the provider's length limit
  log: (line: Json) => Promise<void>;
};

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
export const ENV: Record<Service, string> = {
  openrouter: "", gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY", nvidia: "NVIDIA_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY",
};
const ROUTED = /^openrouter:([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9._-]*):free$/;
export const isMember = (v: unknown): v is Member => typeof v === "string" && (Object.hasOwn(AI, v) || (v.length < 110 && ROUTED.test(v)));
export function info(m: Member): Info {
  if (Object.hasOwn(AI, m)) return AI[m];
  const [, maker, id] = ROUTED.exec(m) ?? [];
  if (!id) throw new Fail(400, "bad_request", "Unknown AI.");
  return { name: title(id), maker, service: "openrouter", model: `${maker}/${id}:free`, budget: 60000 };
}
// The website has the same function, so both show the same name.
const title = (id: string) => id.split("-").filter((w) => !/^(it|a\d+b|reasoning)$/.test(w))
  .map((w) => (/^(glm|gpt|lfm|vl)$/.test(w) || /^\d+b$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
/** A short id that an AI can repeat without mistakes. */
export const tag = (m: Member) => ROUTED.exec(m)?.[2] ?? m;

export function keyOf(who: Who, m: Member): string {
  const { service } = info(m);
  const own = who.keys[service];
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
const HOST: Partial<Record<Service, string>> = {
  openai: "https://api.openai.com/v1", groq: "https://api.groq.com/openai/v1", nvidia: "https://integrate.api.nvidia.com/v1", openrouter: "https://openrouter.ai/api/v1",
};

// ---------- the free models OpenRouter offers today ----------

type Free = { id: Member; effort: string | null; json: boolean };
let catalog: { at: number; free: Free[]; scores: Record<string, Json> } = { at: 0, free: [], scores: {} }; // public data, the same for everyone
export const slug = (model: string) => model.replace(/^.*\//, "").replace(/:free$/, "").replace(/\./g, "-");
async function load() {
  if (Date.now() - catalog.at < 3600000) return catalog;
  const res = await fetch(`${HOST.openrouter}/models`, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  const all: any[] = res?.ok ? (await res.json().catch(() => null))?.data ?? [] : [];
  if (!all.length) return catalog; // keep yesterday's list rather than none
  const scores: Record<string, Json> = {};
  for (const x of all) if (x.benchmarks?.artificial_analysis) scores[slug(String(x.id))] = x.benchmarks.artificial_analysis;
  const free = all.filter((x) =>
    ROUTED.test(`openrouter:${x.id}`) && Number(x.pricing?.prompt) === 0 && Number(x.pricing?.completion) === 0
    && x.architecture?.output_modalities?.join() === "text" && x.context_length >= 60000 && x.supported_parameters?.includes("temperature")
    && !/toolcall|guard|safety|embed|rerank/.test(x.id) && !(x.expiration_date && Date.parse(x.expiration_date) < Date.now()))
    .map((x) => {
      const can: string[] = x.reasoning?.supported_efforts ?? [];
      return { id: `openrouter:${x.id}`, effort: ["medium", "low"].find((e) => can.includes(e)) ?? null, json: !!x.supported_parameters?.includes("response_format") };
    });
  return (catalog = { at: Date.now(), free, scores });
}
export const benchmarks = async () => (await load()).scores;

/** Every AI this person can use with their own connections. */
export async function reachable(who: Who): Promise<Member[]> {
  const direct = ALL.filter((m) => keyOf(who, m));
  return who.keys.openrouter && who.left !== 0 ? [...direct, ...(await load()).free.map((x) => x.id)] : direct;
}

export async function quota(who: Who): Promise<{ left: number; limit: number } | "broken" | null> {
  if (!who.keys.openrouter) return null;
  const res = await fetch(`${HOST.openrouter}/key`, { headers: { Authorization: `Bearer ${who.keys.openrouter}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (res?.status === 401) return "broken";
  const q = res?.ok ? (await res.json().catch(() => null))?.data?.free_model_daily_requests : null;
  return typeof q?.remaining === "number" && typeof q?.limit === "number" ? { left: Math.max(0, q.remaining), limit: q.limit } : null;
}

// ---------- calling them ----------

const HOUR = 3600;
export function explain(who: Who, m: Member, status: number, detail: string): Fail {
  const { name, service } = info(m);
  const own = !!who.keys[service];
  if (service === "openrouter") {
    if (status === 401) return new Fail(502, "bad_key", "OpenRouter no longer accepts your connection. Open Settings, disconnect it and connect again.", HOUR);
    if (status === 402) return new Fail(502, "no_credit", "Your OpenRouter balance is below zero, which also blocks the free models.", HOUR);
    if (/data policy|privacy/i.test(detail)) return new Fail(502, "privacy", `Your OpenRouter privacy settings block ${name}. To allow free models, open openrouter.ai/settings/privacy.`, HOUR);
    if (status === 429 && /per-day/i.test(detail)) return new Fail(429, "quota", "You have used all your free OpenRouter requests for today. They come back tomorrow.");
    if (status === 429) return new Fail(429, "busy", `${name} is busy right now. Wait a minute, then press Continue.`, 90);
  }
  if (status === 403 && service === "nvidia") return new Fail(502, "not_active", `NVIDIA has not opened ${name} for your key yet. Open the model's page on build.nvidia.com and press Try API once.`, HOUR);
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail)))
    return new Fail(502, "bad_key", `${name} rejected the API key. ${own ? "Connect it again in Settings." : `Check ${ENV[service]} in Supabase.`}`, HOUR);
  if (status === 402 || /credit balance|insufficient_quota/i.test(detail))
    return new Fail(502, "no_credit", `${name} sat this one out: its API is not free and the account has no credit.`, HOUR);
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
  const line = { member: m, model, own: !!who.keys[info(m).service] };
  try {
    const { text, tokens } = await send(who, m, model, system, user, json);
    await who.log({ ...line, ok: true, ms: Date.now() - from, tokens });
    return text;
  } catch (e) {
    if (e instanceof Fail && e.code !== "not_connected")
      await who.log({ ...line, ok: false, code: e.code, ms: Date.now() - from, ...(e.rest ? { retry_at: new Date(Date.now() + e.rest * 1000).toISOString() } : {}) });
    throw e;
  }
}

async function send(who: Who, m: Member, model: string, system: string, user: string, json: boolean): Promise<{ text: string; tokens: number | null }> {
  const { name, service } = info(m);
  const key = keyOf(who, m);
  if (!key) throw new Fail(503, "not_connected", `${name} is not connected. ${who.admin && ENV[service] ? `Add ${ENV[service]} in Supabase.` : "Connect your AI account in Settings."}`);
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
    url = `${HOST[service]}/chat/completions`;
    headers = { Authorization: `Bearer ${key}`, ...(service === "openrouter" ? { "X-Title": "AI COUNCIL" } : {}) };
    body = {
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json && (service === "openrouter" ? about?.json : service !== "nvidia") ? { response_format: { type: "json_object" } } : {}),
      ...(service === "groq" ? { max_completion_tokens: m === "qwen" ? 700 : 3000 } : service === "nvidia" ? { max_tokens: 6000 } : service === "openrouter" ? { max_tokens: 16000 } : {}),
      ...(service === "groq" && model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
      ...(service === "groq" && model.includes("gpt-oss") ? { reasoning_effort: "medium" } : {}),
      ...(about?.effort ? { reasoning: { effort: about.effort } } : {}),
    };
  }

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
        signal: AbortSignal.timeout(Math.max(5000, Math.min(lite && attempt === 1 ? (who.long ? 30000 : 15000) : who.long ? 95000 : 60000, deadline - Date.now()))),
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
    const join = (v: any) => (Array.isArray(v) ? v.filter((x) => !x?.thought && typeof x?.text === "string").map((x) => x.text).join("") : "");
    const out = service === "gemini" ? join(data?.candidates?.[0]?.content?.parts)
      : service === "anthropic" ? join(data?.content)
      : data?.choices?.[0]?.message?.content?.replace(/^[\s\S]*<\/think>/, "");
    if (attempt === 1 && body.reasoning_effort === "medium" && !String(out ?? "").trim()) { // all the room went into thinking
      body.reasoning_effort = "low";
      continue;
    }
    if (typeof out !== "string" || !out.trim()) throw new Fail(502, "empty", `${name} returned an empty answer. Press Continue to try again.`, 300);
    who.cut = [data?.choices?.[0]?.finish_reason, data?.stop_reason, data?.candidates?.[0]?.finishReason].some((x) => /^(length|max_tokens)$/i.test(String(x)));
    const used = Number(data?.usage?.total_tokens ?? data?.usageMetadata?.totalTokenCount);
    return { text: out.trim(), tokens: Number.isInteger(used) ? used : null };
  }
}

// ---------- model lists for Settings ----------

export async function listModels(who: Who, m: Member): Promise<string[]> {
  const key = keyOf(who, m);
  const { service, name } = info(m);
  if (!key || service === "openrouter") return [];
  const [url, headers]: [string, Record<string, string>] = service === "gemini"
    ? ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": key }]
    : service === "anthropic" ? ["https://api.anthropic.com/v1/models?limit=100", { "x-api-key": key, "anthropic-version": "2023-06-01" }]
    : [`${HOST[service]}/models`, { Authorization: `Bearer ${key}` }];
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null);
  const data: any = await res?.json().catch(() => null);
  if (!res) throw new Fail(504, "slow", `${name} did not respond.`);
  if (!res.ok) throw explain(who, m, res.status, JSON.stringify(data ?? ""));
  const ids: string[] = service === "gemini"
    ? (data?.models ?? []).filter((x: any) => x.supportedGenerationMethods?.includes("generateContent")).map((x: any) => String(x.name).replace("models/", ""))
    : (data?.data ?? []).map((x: any) => String(x.id));
  const notChat = /embed|whisper|tts|audio|image|vision-|dall|moderation|guard|realtime|live|transcri|sora|video|search|codex|instruct|robotics|computer|safeguard|orpheus|lyria|banana|omni|antigravity/i;
  const maker = /^(qwen|deepseek|glm|kimi|minimax)$/.test(m) ? AI[m].model.split("/")[0] + "/" : ""; // these share a key, so each shows only its own models
  return ids.filter((x) => !notChat.test(x) && x.startsWith(maker) && (m !== "chatgpt" || /^(gpt|o\d|chatgpt)/.test(x))).sort().reverse();
}
