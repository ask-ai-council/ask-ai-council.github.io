// Every AI provider the council can use. One list for the server and the website; it holds no secrets.
// Checked against each provider's own documentation and address in December 2026.

export type Service = {
  name: string;
  /** open: needs no account, called by our server. browser: called from the visitor's browser. signin: official sign-in. key: the person's own key. */
  how: "open" | "browser" | "signin" | "key";
  /** free: cannot cost anything. paid: uses the person's own credits, so Automatic asks first. */
  cost: "free" | "paid";
  base: string;
  about: string; // what the person gets
  page?: string; // where the key is made, or the account is managed
  prefix?: RegExp; // what a key looks like, to catch a wrong paste early
  rare?: true; // so few questions that a test would use them up
  max?: number; // some providers stop after a few hundred words unless told otherwise
  budget?: number; // characters of other people's text sent in one request
  only?: RegExp; // the models that are free, when the rest are not
  check?: "models" | "bogus" | "real"; // how a key is tested: the model list, an invented model, or one tiny question
  list?: string[]; // when the provider publishes no usable model list
};

export const SERVICES: Record<string, Service> = {
  // ---------- nothing to set up: the visitor's own connection has its own limit ----------
  ovh: { name: "OVHcloud", how: "browser", cost: "free", base: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", max: 8000, about: "Open models hosted in Europe. Only about one question a week for each AI, so they are kept in reserve.", rare: true, page: "https://endpoints.ai.cloud.ovh.net/" },
  kilo: { name: "Kilo Gateway", how: "browser", cost: "free", base: "https://api.kilo.ai/api/gateway", max: 8000, about: "Free models, about 200 requests an hour. They may learn from what you write.", page: "https://kilo.ai/docs/gateway" },
  blockrun: { name: "BlockRun", how: "open", cost: "free", base: "https://blockrun.ai/api/v1", max: 8000, about: "Free models, 100 requests an hour shared by all visitors. They may learn from what you write.", page: "https://blockrun.ai/free" },
  // ---------- official sign-in ----------
  puter: { name: "Puter", how: "browser", cost: "free", base: "https://api.puter.com", about: "Claude, ChatGPT, Gemini, Grok and more, on the free monthly allowance of your Puter account.", page: "https://puter.com",
    list: ["claude-haiku-5-5", "gpt-6-luna", "gemini-3.5-flash-lite", "grok-4.3", "deepseek-v4.1-flash", "mistral-medium-2604", "glm-5.3-flash"] },
  openrouter: { name: "OpenRouter", how: "signin", cost: "free", base: "https://openrouter.ai/api/v1", max: 16000, about: "Free models from many makers. 50 requests a day.", page: "https://openrouter.ai/settings/keys" },
  pollinations: { name: "Pollinations", how: "signin", cost: "paid", base: "https://gen.pollinations.ai/v1", about: "Many models, paid with your own Pollen. You set the limit when you approve.", page: "https://enter.pollinations.ai" },
  nanogpt: { name: "NanoGPT", how: "signin", cost: "paid", base: "https://api.nano-gpt.com/api/v1", about: "Hundreds of models, pay as you go. You can set a daily limit when you approve.", page: "https://nano-gpt.com" },
  otari: { name: "Otari by Mozilla.ai", how: "signin", cost: "paid", base: "https://api.otari.ai/api/v1", about: "Many models on your own credit. You set the limit when you approve. For US accounts.", page: "https://otari.ai/dashboard#/keys" },
  "otari-eu": { name: "Otari by Mozilla.ai, Europe", how: "signin", cost: "paid", base: "https://eu.api.otari.ai/api/v1", about: "The same service for European accounts.", page: "https://otari.ai/dashboard#/keys" },
  huggingface: { name: "Hugging Face", how: "signin", cost: "paid", base: "https://router.huggingface.co/v1", about: "Open models from many hosts. Normal accounts need to buy credit first.", page: "https://huggingface.co/settings/billing" },
  // ---------- free with the person's own key ----------
  gemini: { name: "Google Gemini", how: "key", cost: "free", base: "https://generativelanguage.googleapis.com/v1beta", about: "Google's Flash models. Good free limits, no bank card.", page: "https://aistudio.google.com/apikey", budget: 90000 },
  groq: { name: "Groq", how: "key", cost: "free", base: "https://api.groq.com/openai/v1", max: 3000, about: "Very fast open models. About 100 requests a day, no bank card.", page: "https://console.groq.com/keys", prefix: /^gsk_/, budget: 12000 },
  zai: { name: "Z.ai", how: "key", cost: "free", base: "https://api.z.ai/api/paas/v4", about: "GLM Flash models, free without a daily limit.", page: "https://z.ai/manage-apikey/apikey-list", only: /^glm-4\.[57]-flash$/, list: ["glm-4.7-flash", "glm-4.5-flash"] },
  cloudflare: { name: "Cloudflare Workers AI", how: "key", cost: "free", base: "https://api.cloudflare.com/client/v4/accounts/ACCOUNT/ai/v1", max: 4000, about: "Open models. A free daily amount, no bank card.", page: "https://dash.cloudflare.com/?to=/:account/ai/workers-ai", check: "real",
    list: ["@cf/openai/gpt-oss-120b", "@cf/google/gemma-4-26b-a4b-it", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/zai-org/glm-4.7-flash", "@cf/mistralai/mistral-small-3.1-24b-instruct"] },
  cohere: { name: "Cohere", how: "key", cost: "free", base: "https://api.cohere.ai/compatibility/v1", about: "1,000 requests a month with a trial key, not for commercial use.", page: "https://dashboard.cohere.com/api-keys" },
  nvidia: { name: "NVIDIA", how: "key", cost: "free", base: "https://integrate.api.nvidia.com/v1", max: 6000, about: "Many open models, for testing only. NVIDIA checks a phone number.", page: "https://build.nvidia.com/settings/api-keys", prefix: /^nvapi-/, check: "real" },
  modelscope: { name: "ModelScope", how: "key", cost: "free", base: "https://api-inference.modelscope.cn/v1", about: "Chinese open models. Needs an Alibaba account with an identity check.", page: "https://modelscope.cn/my/myaccesstoken", check: "real" },
  // ---------- the person's own paid account ----------
  vercel: { name: "Vercel AI Gateway", how: "key", cost: "paid", base: "https://ai-gateway.vercel.sh/v1", about: "Hundreds of models. $5 of free credit a month; it may ask for a card.", page: "https://vercel.com/dashboard/ai-gateway/api-keys" },
  sambanova: { name: "SambaNova", how: "key", cost: "paid", base: "https://api.sambanova.ai/v1", about: "Fast open models. Needs a card and bought credit first.", page: "https://cloud.sambanova.ai/apis", check: "real" },
  cerebras: { name: "Cerebras", how: "key", cost: "paid", base: "https://api.cerebras.ai/v1", about: "The fastest answers. A trial credit after adding a card.", page: "https://cloud.cerebras.ai", prefix: /^csk-/, budget: 30000 },
  openai: { name: "OpenAI", how: "key", cost: "paid", base: "https://api.openai.com/v1", about: "ChatGPT's models. The API is paid separately from ChatGPT Plus.", page: "https://platform.openai.com/api-keys", prefix: /^sk-/, budget: 90000 },
  anthropic: { name: "Anthropic", how: "key", cost: "paid", base: "https://api.anthropic.com/v1", about: "Claude's models. The API is paid separately from Claude Pro.", page: "https://platform.claude.com/settings/keys", prefix: /^sk-ant-/, budget: 90000 },
  mistral: { name: "Mistral", how: "key", cost: "paid", base: "https://api.mistral.ai/v1", about: "European models. The free plan does not include the API.", page: "https://console.mistral.ai/api-keys" },
  deepseek: { name: "DeepSeek", how: "key", cost: "paid", base: "https://api.deepseek.com/v1", about: "Strong and cheap. Needs a small top-up.", page: "https://platform.deepseek.com/api_keys", prefix: /^sk-/ },
  xai: { name: "xAI", how: "key", cost: "paid", base: "https://api.x.ai/v1", about: "Grok models.", page: "https://console.x.ai", prefix: /^xai-/ },
  moonshot: { name: "Moonshot", how: "key", cost: "paid", base: "https://api.moonshot.ai/v1", about: "Kimi models.", page: "https://platform.moonshot.ai/console/api-keys", prefix: /^sk-/ },
  minimax: { name: "MiniMax", how: "key", cost: "paid", base: "https://api.minimax.io/v1", about: "MiniMax models.", page: "https://platform.minimax.io/user-center/basic-information/interface-key" },
  alibaba: { name: "Alibaba Cloud", how: "key", cost: "paid", base: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", about: "Qwen models.", page: "https://modelstudio.console.alibabacloud.com/?tab=dashboard#/api-key", prefix: /^sk-/ },
  perplexity: { name: "Perplexity", how: "key", cost: "paid", base: "https://api.perplexity.ai", about: "Answers with a live web search.", page: "https://www.perplexity.ai/account/api/keys", prefix: /^pplx-/, check: "bogus", list: ["sonar", "sonar-pro", "sonar-reasoning-pro"] },
  together: { name: "Together AI", how: "key", cost: "paid", base: "https://api.together.xyz/v1", about: "Many open models.", page: "https://api.together.ai/settings/api-keys" },
  fireworks: { name: "Fireworks AI", how: "key", cost: "paid", base: "https://api.fireworks.ai/inference/v1", max: 8000, about: "Fast open models. A small credit at the start.", page: "https://app.fireworks.ai/settings/users/api-keys", prefix: /^fw_/ },
  deepinfra: { name: "DeepInfra", how: "key", cost: "paid", base: "https://api.deepinfra.com/v1/openai", max: 8000, about: "Many open models, low prices.", page: "https://deepinfra.com/dash/api_keys" },
  siliconflow: { name: "SiliconFlow", how: "key", cost: "paid", base: "https://api.siliconflow.com/v1", max: 8000, about: "Chinese and open models.", page: "https://cloud.siliconflow.com/account/ak", prefix: /^sk-/ },
  novita: { name: "Novita AI", how: "key", cost: "paid", base: "https://api.novita.ai/openai/v1", max: 8000, about: "Many open models.", page: "https://novita.ai/settings/key-management", check: "bogus" },
  nebius: { name: "Nebius", how: "key", cost: "paid", base: "https://api.tokenfactory.nebius.com/v1", max: 8000, about: "Open models hosted in Europe.", page: "https://tokenfactory.nebius.com" },
  scaleway: { name: "Scaleway", how: "key", cost: "paid", base: "https://api.scaleway.ai/v1", about: "Open models hosted in France.", page: "https://console.scaleway.com/iam/api-keys" },
  upstage: { name: "Upstage", how: "key", cost: "paid", base: "https://api.upstage.ai/v1", about: "Solar models.", page: "https://console.upstage.ai/api-keys" },
  ollama: { name: "Ollama Cloud", how: "key", cost: "paid", base: "https://ollama.com/v1", about: "Large open models.", page: "https://ollama.com/settings/keys", check: "bogus" },
  arcee: { name: "Arcee AI", how: "key", cost: "paid", base: "https://api.arcee.ai/api/v1", about: "Trinity models.", page: "https://chat.arcee.ai" },
  digitalocean: { name: "DigitalOcean", how: "key", cost: "paid", base: "https://inference.do-ai.run/v1", max: 8000, about: "Many models on your DigitalOcean account.", page: "https://cloud.digitalocean.com/gen-ai" },
  requesty: { name: "Requesty", how: "key", cost: "paid", base: "https://router.requesty.ai/v1", about: "A router to many models.", page: "https://app.requesty.ai/api-keys" },
  poe: { name: "Poe", how: "key", cost: "paid", base: "https://api.poe.com/v1", about: "Many models on your Poe points.", page: "https://poe.com/api/keys" },
  chutes: { name: "Chutes", how: "key", cost: "paid", base: "https://llm.chutes.ai/v1", max: 8000, about: "Open models.", page: "https://chutes.ai/app/api", prefix: /^cpk_/ },
};

/** Sign-in or services that cannot be offered, and why. Shown so that nobody searches for them. */
export const CLOSED: [string, string][] = [
  ["Your ChatGPT Plus account", "OpenAI opens this to websites only after it approves them."],
  ["Your Claude Pro account", "Anthropic does not let other apps use it."],
  ["GitHub Models", "GitHub closed it in July 2026."],
];

export type Found = { id: string; ctx?: number; sees?: true; free?: true };
const NOT_CHAT = /embed|bge-|rerank|whisper|tts|audio|speech|voice|transcri|orpheus|image|imagen|flux|diffusion|dall|sora|veo|video|lyria|music|banana|moderation|guard|safety|realtime|live|ocr|codex|computer-use|robotics|toolcall|translate|summari[sz]e|search-api|deep-research|clef|solaria|nvr-|omni-mod|base-v|-base$|starcoder|parakeet|canary|riva|cosmos|nemoretriever|reward|antigravity/i;

/** Reads a provider's model list, whatever its shape, and keeps the models that can hold a conversation. */
export function readModels(service: string, data: any): Found[] {
  const s = SERVICES[service];
  const all: any[] = Array.isArray(data) ? data : data?.data ?? data?.models ?? [];
  const out = new Map<string, Found>();
  for (const x of all) {
    const id = String(x?.id ?? x?.name ?? "").replace(/^models\//, "");
    if (!/^[A-Za-z0-9@][\w./@+:-]{1,95}$/.test(id) || id.includes("..") || NOT_CHAT.test(id)) continue;
    if (Array.isArray(x.supportedGenerationMethods) && !x.supportedGenerationMethods.includes("generateContent")) continue;
    if (typeof x.type === "string" && !/^(chat|language|text|llm|model|object)?$/i.test(x.type)) continue;
    const makes: unknown = x.architecture?.output_modalities ?? x.output_modalities;
    if (Array.isArray(makes) && makes.length && !makes.includes("text")) continue;
    const price = x.pricing ? Number(x.pricing.prompt ?? x.pricing.input) + Number(x.pricing.completion ?? x.pricing.output) : NaN;
    if (service === "kilo" && (price !== 0 || !/free$/.test(id) || /openrouter\/free|contributor/.test(id))) continue; // the others ask for an account
    if (service === "blockrun" && (x.billing_mode !== "free" || x.available === false)) continue;
    if (s?.only && !s.only.test(id)) continue;
    const ctx = Number(x.context_length ?? x.context_window ?? x.inputTokenLimit ?? x.max_context_length ?? 0);
    if (ctx && ctx < 16000) continue;
    const sees = [...(x.architecture?.input_modalities ?? []), ...(x.input_modalities ?? [])].includes("image");
    out.set(id, { id, ...(ctx ? { ctx } : {}), ...(sees ? { sees: true as const } : {}), ...(price === 0 ? { free: true as const } : {}) });
  }
  return [...out.values()];
}

// ---------- names ----------

const plain = (id: string) => id.replace(/^.*\//, "").replace(/:free$/, "").toLowerCase();
/** Who made a model, whoever hosts it. A team should not ask the same model twice. */
export function family(id: string): string {
  const x = plain(id);
  const found = [["anthropic", /claude/], ["openai", /^(gpt|o\d|chatgpt)/], ["google", /gemini|gemma/], ["qwen", /qwen|qwq/], ["z-ai", /glm/], ["deepseek", /deepseek/], ["moonshotai", /kimi/], ["minimax", /minimax/],
    ["meta", /llama/], ["mistral", /mi[sx]tral|codestral|devstral|magistral/], ["cohere", /command|aya/], ["nvidia", /nemotron/], ["xai", /grok/], ["perplexity", /sonar/]] as [string, RegExp][];
  return found.find(([, r]) => r.test(x))?.[0] ?? (id.includes("/") ? id.replace(/^@cf\//, "").split("/")[0] : x.split("-")[0]);
}
/** "openai/gpt-oss-120b" becomes "GPT OSS 120B". */
export const title = (id: string) => id === "kilo-auto/free" ? "Kilo Auto" : plain(id).replace(/_/g, ".").replace(/-(\d{4}-\d\d-\d\d|\d{8}|\d{6}|(0\d|1[0-2])\d\d|2[5-7]\d\d)$/, "").split("-")
  .filter((w) => w && !/^(it|a\d+b|reasoning|instruct|chat|fp8|fast|preview|latest|meta|versatile|instant)$/.test(w))
  .map((w) => (/^(glm|gpt|lfm|vl|oss)$/.test(w) || /^e?\d+(\.\d+)?b$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ").replace(/Deepseek/g, "DeepSeek").replace(/Minimax/g, "MiniMax") || id;
