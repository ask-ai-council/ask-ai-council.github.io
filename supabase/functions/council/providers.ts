// The AI providers: names, key names, models, and how each official API is called.

export type Member = "chatgpt" | "claude" | "gemini" | "groq" | "qwen" | "deepseek" | "glm" | "kimi" | "minimax";
export type Json = Record<string, any>;

export const AI: Record<Member, { name: string; key: string; model: string; budget: number }> = {
  // budget = characters of other people's text sent in one request (Groq's free plan is small).
  chatgpt: { name: "ChatGPT", key: "OPENAI_API_KEY", model: "gpt-6-luna", budget: 90000 },
  claude: { name: "Claude", key: "ANTHROPIC_API_KEY", model: "claude-haiku-5-5", budget: 90000 },
  gemini: { name: "Gemini", key: "GEMINI_API_KEY", model: "gemini-3.5-flash-lite", budget: 90000 },
  groq: { name: "Groq", key: "GROQ_API_KEY", model: "openai/gpt-oss-120b", budget: 12000 },
  qwen: { name: "Qwen", key: "GROQ_API_KEY", model: "qwen/qwen3.8-27b", budget: 12000 }, // Alibaba's model, served free by Groq
  // Four Chinese models that NVIDIA serves free with one key.
  deepseek: { name: "DeepSeek", key: "NVIDIA_API_KEY", model: "deepseek-ai/deepseek-v4.1-flash", budget: 60000 },
  glm: { name: "GLM", key: "NVIDIA_API_KEY", model: "z-ai/glm-5.3-flash", budget: 60000 },
  kimi: { name: "Kimi", key: "NVIDIA_API_KEY", model: "moonshotai/kimi-k3.1-pro", budget: 60000 },
  minimax: { name: "MiniMax", key: "NVIDIA_API_KEY", model: "minimaxai/minimax-m3.1-flash", budget: 60000 },
};
const SPARE = "gemini-3.1-flash-lite";
export const ALL = Object.keys(AI) as Member[];
export const isMember = (v: unknown): v is Member => typeof v === "string" && ALL.includes(v as Member);
export const keyOf = (m: Member) => (Deno.env.get(AI[m].key) ?? "").trim();

export class Fail extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const HOST: Record<string, string> = {
  OPENAI_API_KEY: "https://api.openai.com/v1", GROQ_API_KEY: "https://api.groq.com/openai/v1", NVIDIA_API_KEY: "https://integrate.api.nvidia.com/v1",
};
// ---------- calling them ----------

export function explain(m: Member, status: number, detail: string): Fail {
  const { name, key } = AI[m];
  if (status === 403 && key === "NVIDIA_API_KEY") return new Fail(502, "not_active", `NVIDIA has not opened ${name} for your key yet. Open the model's page on build.nvidia.com and press Try API once.`);
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail)))
    return new Fail(502, "bad_key", `${name} rejected the API key. Check ${key} in Supabase.`);
  if (status === 402 || /credit balance|insufficient_quota/i.test(detail))
    return new Fail(502, "no_credit", `${name} sat this one out: its API is not free and the account has no credit.`);
  if (status === 404) return new Fail(502, "bad_model", `${name} no longer offers this model. Choose another one in Settings.`);
  if (status === 413) return new Fail(502, "too_long", `This debate is too long for ${name}'s current plan.`);
  const again = detail.match(/try again in ((?:\d+h)?(?:\d+m)?)[\d.]*s?/i)?.[1];
  if (status === 429 && again) return new Fail(429, "limit", `${name} has used up its limit for now. It can take part again in about ${again.replace("h", " h ").replace("m", " min").trim()}.`);
  if (status === 429) return new Fail(429, "limit", `${name} has reached its usage limit. Wait a minute, then press Continue.`);
  if (status >= 500) return new Fail(502, "down", `${name} is temporarily unavailable. Press Continue to try again.`);
  return new Fail(502, "refused", `${name} refused the request (error ${status}).`);
}

export function modelOf(m: Member, chosen: Json): string {
  const v = chosen?.[m];
  return typeof v === "string" && /^[\w./:-]{2,100}$/.test(v) && !v.includes("..") ? v : AI[m].model;
}

export async function ask(m: Member, model: string, system: string, user: string, json = false): Promise<string> {
  const key = keyOf(m);
  if (!key) throw new Fail(503, "not_connected", `${AI[m].name} is not connected. Add ${AI[m].key} in Supabase.`);
  // Groq's free plan lets Qwen write only about 1,000 tokens a minute, so it has to be brief to speak in every round.
  if (m === "qwen") system += "\n\nKeep your whole reply under 150 words in total, however many people you address.";
  const deadline = Date.now() + 100000; // the platform recycles a server after 150 s

  let url: string, headers: Record<string, string>, body: Json;
  if (m === "gemini") {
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
  } else if (m === "claude") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
    body = { model, max_tokens: 6000, system, messages: [{ role: "user", content: user }] };
  } else {
    const free = AI[m].key;
    url = `${HOST[free]}/chat/completions`;
    headers = { Authorization: `Bearer ${key}` };
    body = {
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json && free !== "NVIDIA_API_KEY" ? { response_format: { type: "json_object" } } : {}),
      ...(free === "GROQ_API_KEY" ? { max_completion_tokens: m === "qwen" ? 700 : 3000 } : free === "NVIDIA_API_KEY" ? { max_tokens: 6000 } : {}),
      ...(free === "GROQ_API_KEY" && model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
      ...(free === "GROQ_API_KEY" && model.includes("gpt-oss") ? { reasoning_effort: "medium" } : {}),
    };
  }

  // Google's free servers are sometimes busy or hang: then use its older model instead of waiting.
  const lite = m === "gemini" && model.includes("flash-lite") && model !== SPARE;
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
        signal: AbortSignal.timeout(Math.max(5000, Math.min(lite && attempt === 1 ? 15000 : 60000, deadline - Date.now()))),
      });
    } catch {
      if (lite && attempt === 1) {
        spare();
        continue;
      }
      throw new Fail(504, "slow", `${AI[m].name} (${model}) took too long to respond. Press Continue, or choose a faster model in Settings.`);
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = JSON.stringify(data?.error ?? data ?? "").slice(0, 2000);
      if (lite && attempt === 1 && res.status === 503) {
        spare();
        continue;
      }
      const noCredit = /insufficient_quota|credit balance/i.test(detail);
      if (attempt === 1 && !noCredit && [429, 500, 502, 503, 529].includes(res.status)) {
        const told = Number(res.headers.get("retry-after")) || Number(detail.match(/retryDelay[^\d]*(\d+)/)?.[1]) || 4;
        const wait = Math.min(told + 1, 50) * 1000;
        if (told <= (m === "qwen" ? 15 : 49) && Date.now() + wait < deadline - 30000) {
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
      }
      throw explain(m, res.status, detail);
    }
    const join = (v: any) => (Array.isArray(v) ? v.filter((x) => !x?.thought && typeof x?.text === "string").map((x) => x.text).join("") : "");
    const out = m === "gemini" ? join(data?.candidates?.[0]?.content?.parts)
      : m === "claude" ? join(data?.content)
      : data?.choices?.[0]?.message?.content?.replace(/^[\s\S]*<\/think>/, "");
    if (attempt === 1 && body.reasoning_effort === "medium" && !String(out ?? "").trim()) { // all the room went into thinking
      body.reasoning_effort = "low";
      continue;
    }
    if (typeof out !== "string" || !out.trim()) throw new Fail(502, "empty", `${AI[m].name} returned an empty answer. Press Continue to try again.`);
    return out.trim();
  }
}

// ---------- model lists for Settings ----------

export async function listModels(m: Member): Promise<string[]> {
  const key = keyOf(m);
  if (!key) return [];
  const [url, headers]: [string, Record<string, string>] = m === "gemini"
    ? ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": key }]
    : m === "claude" ? ["https://api.anthropic.com/v1/models?limit=100", { "x-api-key": key, "anthropic-version": "2023-06-01" }]
    : [`${HOST[AI[m].key]}/models`, { Authorization: `Bearer ${key}` }];
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null);
  const data: any = await res?.json().catch(() => null);
  if (!res) throw new Fail(504, "slow", `${AI[m].name} did not respond.`);
  if (!res.ok) throw explain(m, res.status, JSON.stringify(data ?? ""));
  const ids: string[] = m === "gemini"
    ? (data?.models ?? []).filter((x: any) => x.supportedGenerationMethods?.includes("generateContent")).map((x: any) => String(x.name).replace("models/", ""))
    : (data?.data ?? []).map((x: any) => String(x.id));
  const notChat = /embed|whisper|tts|audio|image|vision-|dall|moderation|guard|realtime|live|transcri|sora|video|search|codex|instruct|robotics|computer|safeguard|orpheus|lyria|banana|omni|antigravity/i;
  const maker = /^(qwen|deepseek|glm|kimi|minimax)$/.test(m) ? AI[m].model.split("/")[0] + "/" : ""; // these share a key, so each shows only its own models
  return ids.filter((x) => !notChat.test(x) && x.startsWith(maker) && (m !== "chatgpt" || /^(gpt|o\d|chatgpt)/.test(x))).sort().reverse();
}
