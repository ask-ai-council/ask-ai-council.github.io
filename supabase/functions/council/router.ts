// Decides which AIs are worth asking. It reads the task itself, so routing costs no AI call.

import { SERVICES } from "./services.ts";
import { benchmarks, info, reachable, slug, type Health, type Member, type Who } from "./providers.ts";

type Task = "code" | "website" | "math" | "engineering" | "reasoning" | "research" | "analysis" | "translation" | "writing" | "health" | "legal" | "general";
export type Choice = { auto: boolean; task: Task; reason: string; deep: boolean; chosen: Member[]; tried: Member[]; count: number; roles: Record<Member, string> };

// In order: the first match wins. English and French.
const RULES: [Task, RegExp][] = [
  ["translation", /\b(translat\w+|tradui\w+|traduction)\b|\b(in|into|to|en) (english|french|arabic|spanish|german|italian|anglais|fran[cç]ais|arabe|espagnol|allemand|italien)\s*[:?.]?\s*$/i],
  ["website", /\b(website|web ?page|landing page|html|css|react|next\.?js|frontend|site web|page web)\b/i],
  ["code", /```|\b(code|coding|program(me|ming)?|script|function|bug|debug|python|javascript|typescript|java|c\+\+|c#|rust|sql|vba|macro|regex|api|algorithm|algorithme|compile|git|docker|matlab)\b/i],
  ["engineering", /\b(asme|api ?\d{3}|astm|en ?13445|weld\w*|soudure|soudage|flange|bride|nozzle|pressure vessel|separator|s[ée]parateur|hydrotest|[ée]preuve|corrosion|pipe|piping|tuyauterie|valve|vanne|pump|pompe|gasket|joint|bolt|goujon|shell|mpa|n\/mm|kn\b|beam|poutre|steel|acier|stress|contrainte|torque|couple|tolerance|pwht|heat exchanger|[ée]changeur|compressor|compresseur|circuit|voltage|tension)\b/i],
  ["math", /\b(calculat\w+|calcul\w*|solve|r[ée]sou\w+|equation|[ée]quation|integral|int[ée]grale|derivative|d[ée]riv[ée]e|probabilit\w+|matrix|matrice|prove|d[ée]montr\w+|percent|pourcent\w*)\b|\d\s*[-+*/^×÷]\s*\d+/i],
  ["health", /\b(symptom\w*|sympt[oô]m\w*|disease|maladie|medicine|m[ée]dicament|dose|dosage|pain|douleur|doctor|m[ée]decin|treatment|traitement|blood|sang)\b/i],
  ["legal", /\b(law|legal|contract|contrat|juridique|droit|clause|liability|responsabilit[ée]|court|tribunal|visa|tax|imp[oô]t)\b/i],
  ["analysis", /\b(analy[sz]\w+|dataset|spreadsheet|statisti\w+|trend|tendance|forecast|pr[ée]vision|budget|kpi|excel|csv|compare|comparer|comparaison)\b/i],
  ["writing", /\b(write|rewrite|draft|[ée]cri\w+|r[ée]dig\w+|email|e-mail|letter|lettre|essay|story|histoire|poem|po[eè]me|speech|discours|blog|article|slogan|summar\w+|r[ée]sum\w+|cv|resume)\b/i],
  ["research", /\b(research|recherche|sources?|stud(y|ies)|[ée]tudes?|evidence|latest|recent|r[ée]cent\w*|news|actualit[ée]s?|state of the art|history of)\b/i],
  ["reasoning", /\b(why|pourquoi|should i|dois-je|decide|d[ée]cider|strategy|strat[ée]gie|plan|pros and cons|avantages|risk|risque|best way|meilleure? (fa[cç]on|mani[eè]re|choix)|trade-?offs?|cause)\b/i],
];
const LABEL: Record<Task, string> = {
  code: "a programming task", website: "a website task", math: "a calculation", engineering: "an engineering question", reasoning: "a question that needs careful reasoning",
  research: "a research question", analysis: "an analysis", translation: "a translation", writing: "a writing task", health: "a health question", legal: "a legal question", general: "a general question",
};
// Which published benchmark speaks for which task, best first.
const SKILL: Record<Task, string[]> = {
  code: ["coding_agent_index", "coding_index"], website: ["coding_agent_index", "coding_index"], math: ["engineering_index", "intelligence_index"], engineering: ["engineering_index", "intelligence_index"],
  reasoning: ["strategy_and_ops_index", "intelligence_index"], research: ["intelligence_index", "economics_index"], analysis: ["finance_and_accounting_index", "intelligence_index"],
  translation: ["intelligence_index"], writing: ["intelligence_index"], health: ["healthcare_and_medical_index", "intelligence_index"], legal: ["legal_index", "intelligence_index"], general: ["intelligence_index"],
};
// Used only where no benchmark is published. These are estimates on the same scale, not measurements.
const ESTIMATE: [RegExp, number][] = [
  [/claude-(opus|fable|mythos)|gpt-6(\.\d)?-(sol|astra|terra)|gemini-4-(carbon|neon|argon)/, 44], [/claude-sonnet|kimi-k3|gemini-(4|3\.[78])|grok-4/, 38], [/claude-haiku|gpt-6|gpt-5\.4(?!-nano)/, 34], [/glm-5|deepseek-v4/, 32], [/qwen3\.5-397b|mistral-(large|medium)/, 28],
  [/gemini-3|qwen3\.8|qwen3-max|minimax-m3|kimi/, 27], [/intellect-4|particle-1/, 26], [/deepseek|sonar/, 24], [/nemotron-3-ultra|command-a/, 21], [/gemma-4-31b|qwen3\.6|solar|kilo-auto/, 19], [/glm-4/, 18],
  [/gpt-oss-120b|flint|llama-4/, 17], [/gemma-4|minimax/, 16], [/nemotron-3\.5-super|llama-3[._]3-70b|mistral-small|devstral/, 14], [/gpt-oss-20b/, 11], [/lightning|nano/, 9], [/\b\d(\.\d)?b\b/, 4],
];
const LANGUAGES = /gemini|gemma|qwen|gpt|claude|glm|mistral|deepseek/; // strong in many languages: matters for writing and translation
const CODERS = /particle|flint|intellect|glm|kimi/;

// Work that deserves a plan, a full-length result and a final check.
const BIG = /\b(business plan|plan d'affaires|report|rapport|proc[ée]dure|method statement|specification|sp[ée]cification|cahier des charges|feasibility|faisabilit[ée]|strategy|strat[ée]gie|roadmap|feuille de route|curriculum|training (plan|program(me)?)|from (zero|scratch)|de z[ée]ro|detailed|d[ée]taill[ée]e?s?|in[- ]depth|approfondie?|complete (plan|guide|study|analysis|document)|full (plan|guide|study|analysis|document))\b/i;
export function understand(q: string): { task: Task; count: number; deep: boolean } {
  const task = RULES.find(([, r]) => r.test(q))?.[0] ?? "general";
  const long = q.length > 500, short = q.length < 45;
  const checks = ["math", "engineering", "health", "legal"].includes(task); // a second look catches real mistakes here
  const builds = ["code", "website"].includes(task);
  const simple = ["translation", "general", "writing"].includes(task);
  const count = long ? 3 : short && !builds ? 1 : task === "website" || (task === "engineering" && q.length > 160) ? 3 : checks || builds ? 2 : simple ? (q.length > 160 ? 2 : 1) : q.length > 70 ? 2 : 1;
  const deep = !builds && task !== "translation" && (q.length > 350 || BIG.test(q));
  return { task, count: deep ? 3 : count, deep };
}

// ---------- who does what in a team ----------

type Slot = [role: string, suits: RegExp];
const BUILD: Slot[] = [
  ["Designs the structure and writes the first complete version", /claude|glm|kimi|intellect/], ["Improves the implementation", /gpt|particle|flint|qwen/],
  ["Reviews the experience of the person who will use it", /gemini|gemma/], ["Checks the logic and fixes bugs", /deepseek|nemotron|minimax/],
];
const TEAM: Partial<Record<Task, Slot[]>> = {
  website: BUILD, code: [BUILD[0], BUILD[1], BUILD[3], BUILD[2]],
  engineering: [["Sets up the method and makes the first calculation", /claude|gpt-6|glm|kimi/], ["Recalculates every number independently", /gemini|deepseek|nemotron|gpt-oss/], ["Checks the code rules, units and assumptions", /qwen|particle|gemma/], ["Makes the result practical and clear", /minimax|flint/]],
  writing: [["Writes the first draft", /claude|kimi|gemma/], ["Sharpens the message and the structure", /gpt|glm/], ["Reads it as the person who will receive it", /gemini|qwen/], ["Checks facts, tone and language", /deepseek|nemotron|minimax/]],
};
TEAM.math = TEAM.engineering;
TEAM.translation = TEAM.writing;
const OTHER: Slot[] = [["Analyses the task and proposes the first solution", /claude|gpt-6|glm|kimi/], ["Adds what is missing and strengthens the reasoning", /gemini|particle|gemma/], ["Tests the solution against difficult cases", /deepseek|nemotron|gpt-oss/], ["Makes the result practical and clear", /qwen|minimax/]];
const EXTRA = ["Looks for gaps that the others missed", "Checks the whole solution once more"];

type Power = (m: Member) => number;
/** How strong an AI is for a task, from published benchmarks where they exist. */
async function powers(task: Task): Promise<Power> {
  const scores = await benchmarks();
  return (m) => {
    const model = info(m).model.toLowerCase();
    const known = scores[slug(model)] ?? scores[slug(model).replace(/-(\d{8}|\d{6}|\d{4})$/, "")] ?? {};
    let v = SKILL[task].map((k) => known[k]).find((x) => typeof x === "number") as number | undefined;
    v ??= ESTIMATE.find(([r]) => r.test(model))?.[1] ?? 12;
    if (["writing", "translation", "general"].includes(task) && LANGUAGES.test(model)) v += 6;
    if (["code", "website"].includes(task) && CODERS.test(model)) v += 5;
    // Groq's free plan allows only short texts, so its models help but do not lead.
    return m === "qwen" ? v - 14 : info(m).service === "groq" ? v - 4 : v;
  };
}

/** The strongest one leads: it writes the first version and the final text. The others get the role that suits them. The order of the result is the order of work. */
export function roles(task: Task, members: Member[], power: Power): Record<Member, string> {
  if (!members.length) return {};
  const slots = TEAM[task] ?? OTHER;
  const roomy = members.filter((m) => info(m).service !== "groq");
  const lead = [...(roomy.length ? roomy : members)].sort((a, b) => power(b) - power(a))[0];
  const taken = new Map<number, Member>([[0, lead]]);
  const rest = members.filter((m) => m !== lead).filter((m) => { // first, everyone who clearly suits a role
    const at = slots.findIndex(([, suits], i) => !taken.has(i) && suits.test(info(m).model.toLowerCase()));
    if (at > 0) taken.set(at, m);
    return at <= 0;
  });
  for (let i = 1; rest.length; i++) if (!taken.has(i)) taken.set(i, rest.shift()!);
  return Object.fromEntries([...taken].sort((x, y) => x[0] - y[0]).map(([i, m]) => [m, slots[i]?.[0] ?? EXTRA[i - slots.length] ?? EXTRA[1]]));
}
export async function assemble(q: string, members: Member[]): Promise<Choice> {
  const { task, deep } = understand(q);
  const given = roles(task, members, await powers(task));
  return { auto: false, task, deep, reason: `This is ${LABEL[task]}.`, chosen: Object.keys(given), tried: [], count: Math.max(1, members.length), roles: given };
}

export async function rank(who: Who, task: Task, deep = false): Promise<Member[]> {
  const power = await powers(task);
  const now = Date.now();
  const score = (m: Member) => {
    let v = power(m);
    const h: Health | undefined = who.health.find((x) => x.member === m);
    if (h?.ms && !deep) v -= Math.min(12, Math.max(0, (h.ms - 8000) / 4000)); // slow answers cost points
    if (h?.fails) v -= 8 * h.fails;
    if (h?.ok_at && !h.code) v += 4; // answered this person's last question
    const tries = (h?.good ?? 0) + (h?.bad ?? 0);
    if (tries > 1) v -= 16 * (h!.bad ?? 0) / tries; // often busy or silent, for anyone, in the last two days
    return v;
  };
  // A provider whose quota is used up is left out as a whole until it is renewed.
  const free = (m: Member) => !who.health.some((h) => (h.member === m || h.member === `${info(m).service}:*`) && h.retry_at && Date.parse(h.retry_at) > now)
    && (who.spend || SERVICES[info(m).service].cost === "free");
  return (await reachable(who)).filter(free).map((m) => [m, score(m)] as const).sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

const family = (m: Member) => info(m).maker;
/** The best 1 to 3 AIs for a question, from different makers when several are asked. */
export async function choose(who: Who, q: string, before: Choice | null, failed: Member[], ask = false): Promise<{ plan: Choice; judge: Member | null }> {
  const { task, count: wanted, deep } = before ? before : ask ? { ...understand(q), count: 3, deep: true } : understand(q);
  const power = await powers(task);
  const tried = [...new Set([...(before?.tried ?? []), ...failed])];
  const chosen = (before?.chosen ?? []).filter((m) => !failed.includes(m));
  const able = (await rank(who, task, deep)).filter((m) => !tried.includes(m));
  // Very small models only answer when nobody better can.
  const ranked = able.some((m) => power(m) >= 12) ? able.filter((m) => power(m) >= 12) : able;
  // OpenRouter counts requests per day. A team needs up to two for each member: the work, then the exchange or the final version.
  const left = ranked[0] && info(ranked[0]).service === "openrouter" ? who.left ?? null : null;
  const count = left === null ? wanted : Math.max(1, Math.min(wanted, Math.floor(left / 2)));
  for (const strict of [true, false]) {
    for (const m of ranked) {
      if (chosen.length >= Math.max(1, count)) break;
      if (!chosen.includes(m) && !(strict && chosen.some((c) => family(c) === family(m)))) chosen.push(m);
    }
  }
  // Whoever has already worked keeps its role; a replacement takes the role that became free.
  let given = roles(task, chosen, power);
  if (before && !failed.includes(before.chosen[0])) { // when the leader is gone nobody has worked yet, so the roles are given again
    const fresh = chosen.filter((m) => !before.roles[m]);
    const line = before.chosen.map((m) => [chosen.includes(m) ? m : fresh.shift(), before.roles[m]] as const).filter(([m]) => m);
    given = Object.fromEntries([...line, ...fresh.map((m) => [m, EXTRA[0]] as const)]);
  }
  const order = Object.keys(given);
  const reason = `This is ${LABEL[task]}. ${order.length > 1 ? `${order.map((m) => info(m).name).join(", ").replace(/, ([^,]*)$/, " and $1")} suit it best among your AIs, so they work on it together.` : order[0] ? `${info(order[0]).name} suits it best among your AIs, and one AI is enough.` : ""}`;
  return { plan: { auto: before?.auto ?? true, task, deep, reason, chosen: order, tried, count, roles: given }, judge: order[0] ?? null };
}
