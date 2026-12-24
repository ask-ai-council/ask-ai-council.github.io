// Pictures, videos and 3D parts.

import { SERVICES } from "./services.ts";
import { ALL, Ask, ask, Fail, info, isMember, keyOf, modelOf, type Json, type Member, type Who } from "./providers.ts";
import { rank } from "./router.ts";

export type Tools = {
  db: (path: string, method?: string, body?: unknown) => Promise<any>;
  upload: (path: string, type: string, body: BodyInit) => Promise<void>;
};
type Run = { id: string; conversation_id: string; question: string; kind: string; members: Member[]; models: Json; output: Json | null; created_at: string };

const save = async (t: Tools, run: Run, output: Json) => {
  await t.db(`/rest/v1/ac_runs?id=eq.${run.id}`, "PATCH", { output });
  return output;
};
async function folder(t: Tools, run: Run): Promise<string> {
  const [c] = await t.db(`/rest/v1/ac_conversations?id=eq.${run.conversation_id}`);
  return `${c.user_id}/${run.id}`;
}
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// ---------- pictures and videos, free services only ----------

/** One AI writes the picture prompts: one for a picture, several matching shots for a video. */
export async function makePictures(who: Who, t: Tools, run: Run, opt: Json): Promise<Json> {
  const out = run.output ?? {};
  if (!out.shots) {
    const n = run.kind === "video" ? ([1, 2, 3, 4].includes(opt.shots) ? opt.shots : 1) : 1;
    const r = await firstAble(who, run, run.members.length ? ["chatgpt", "gemini", "groq", "claude"] : await rank(who, "writing"),
      `You write prompts for an image generator. Turn the request into ${n === 1 ? "one prompt" : `${n} prompts, one for each shot of a short film that tells the request in order`}. Write each prompt in English, 25 to 60 words: the main subject first and exactly as asked, then its key visible features, the setting, light, viewpoint and style. Name what makes the object recognisable, because the generator does not know technical terms well: describe shapes, not only names. Ask for no text, letters or logos in the picture.${n > 1 ? " Every shot must show the same subject, place, light and style, so repeat those words in every prompt; change only the viewpoint or the action." : ""}
Answer with exactly ${n} line${n > 1 ? "s" : ""} and nothing else, each in this form:
SHOT: the prompt`,
      `Request:\n${run.question}`, (s) => shots(s).length >= n);
    const moves = ["in", "right", "out", "left"];
    return save(t, run, { shots: shots(r.text).slice(0, n).map((prompt, i) => ({ prompt, move: moves[i % 4] })), briefBy: r.by, shape: ["wide", "square", "tall"].includes(opt.shape) ? opt.shape : "wide", skipped: r.skipped });
  }
  // The administrator's own Cloudflare plan is for the administrator only.
  if (!who.admin) return out;
  // With Cloudflare's free plan the server draws. Without it, the browser uses the keyless service.
  const account = (Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? "").trim(), token = (Deno.env.get("CLOUDFLARE_API_TOKEN") ?? "").trim();
  const shot = out.shots[opt.shot];
  if (!shot || shot.path || !/^[0-9a-f]{32}$/i.test(account) || !token) return out;
  const form = new FormData();
  form.append("prompt", shot.prompt);
  form.append("width", out.shape === "wide" ? "1280" : out.shape === "tall" ? "720" : "1024");
  form.append("height", out.shape === "wide" ? "720" : out.shape === "tall" ? "1280" : "1024");
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(60000),
  }).catch(() => null);
  const data: any = await res?.json().catch(() => null);
  const image = data?.result?.image;
  if (!res?.ok || typeof image !== "string") return out; // the browser draws this one instead
  const raw = bytes(image), png = raw[0] === 0x89;
  const path = `${await folder(t, run)}-${opt.shot}.${png ? "png" : "jpg"}`;
  await t.upload(path, png ? "image/png" : "image/jpeg", raw);
  return save(t, run, { ...out, by: "Cloudflare", shots: out.shots.map((x: Json, i: number) => (i === opt.shot ? { ...x, path } : x)) });
}
const shots = (s: string) => [...s.matchAll(/^\W*SHOT(?:\s*\d+)?\s*:\s*(.+)$/gim)].map((m) => m[1].trim().slice(0, 900)).filter(Boolean);

// ---------- 3D parts: one AI writes the specification, another writes the model ----------

const CAD = `You write JavaScript for the replicad CAD library (OpenCascade). Units are millimetres, Z is up.
Your code is the body of a function: these names are ready to use, and it must end by returning one solid.
Names: draw, drawCircle, drawRectangle, drawRoundedRectangle, drawPolysides, drawEllipse, makeCylinder, makeBox, makeSphere.
2D drawings (centred on the origin):
  drawCircle(radius)   drawRectangle(width, height)   drawRoundedRectangle(width, height, cornerRadius)   drawPolysides(radius, sides)
  draw([x, y]).lineTo([x, y]).hLine(dx).vLine(dy).threePointsArcTo([endX, endY], [midX, midY]).close()
  a.cut(b), a.fuse(b), a.intersect(b), a.translate(x, y), a.rotate(degrees)
From 2D to 3D:
  drawing.sketchOnPlane("XY", offset).extrude(height)    planes: "XY", "XZ", "YZ"; offset is optional
  drawing.sketchOnPlane("XZ").revolve()    full turn around the Z axis: draw the half profile with x = radius (x >= 0) and y = height
Extruding from "XZ" goes towards -Y, from "YZ" towards +X.
Solids:
  makeCylinder(radius, height, [baseX, baseY, baseZ], [dirX, dirY, dirZ])   makeBox([x1, y1, z1], [x2, y2, z2]) from one corner to the opposite one   makeSphere(radius)
  a.cut(b), a.fuse(b), a.intersect(b), a.translate(x, y, z), a.rotate(degrees, [px, py, pz], [ax, ay, az]), a.mirror("XZ")
  a.fillet(radius, (e) => e.inPlane("XY", height))   a.chamfer(size, (e) => e.inDirection("Z"))
Rules:
- Put every dimension in a named constant at the top, with a short comment.
- translate, rotate and mirror use up the original. To keep it, copy it first: part.fuse(part.clone().mirror("XZ")).
- Every feature must go at least 2 mm into the piece it is attached to. Pieces that only touch at a face, an edge or a corner stay separate, and the part is refused. Check the coordinates of each foot, rib, flange and nozzle for this.
- Fuse all the outside shapes first; then cut the cavities, bores and holes. Leave a closed wall wherever something is attached.
- Make cutting tools longer than the material on both sides so that no thin skin is left.
- Prefer revolve for turned parts and simple booleans for the rest. Apply fillets and chamfers last, and only when they are asked for or clearly needed: they are the most common cause of failure.
- Do not model threads: cut the hole or shaft at the right diameter and say so in a comment.
- Holes in a circle: a for loop with Math.cos and Math.sin.
- No import, no network, no text output. Return one connected solid.
Example, a flange:
const OD = 230, BORE = 107, T = 24, PCD = 190, HOLE = 18, N = 8;
let part = drawCircle(OD / 2).cut(drawCircle(BORE / 2)).sketchOnPlane("XY").extrude(T);
for (let i = 0; i < N; i++) {
  const a = (2 * Math.PI * i) / N;
  part = part.cut(makeCylinder(HOLE / 2, T + 10, [(PCD / 2) * Math.cos(a), (PCD / 2) * Math.sin(a), -5], [0, 0, 1]));
}
return part;`;

/** Tries each AI in turn, so one without credit does not stop the work. */
async function firstAble(who: Who, run: Run, order: Member[], system: string, user: string, ok: (s: string) => boolean): Promise<{ by: Member; text: string; skipped: Json[] }> {
  const able = (run.members.length ? [...new Set([...order, ...ALL, ...run.members])].filter((m) => run.members.includes(m)) : order.slice(0, 5)).filter((m) => isMember(m) && keyOf(who, m));
  // Whoever has already answered in the visitor's browser goes first.
  const has = (m: Member) => Number(who.given.some((x) => x.member === m && typeof x.text === "string"));
  able.sort((a, b) => has(b) - has(a));
  const skipped: Json[] = [];
  for (const m of able) {
    try {
      const text = await ask(who, m, modelOf(m, run.models), system, user);
      if (ok(text)) return { by: m, text, skipped };
      skipped.push({ member: m, why: `${info(m).name} did not return a usable result.` });
    } catch (e) {
      if (e instanceof Ask) { // name a second one, so a slow AI costs seconds instead of a minute
        for (const n of able.slice(able.indexOf(m) + 1)) {
          if (SERVICES[info(n).service].how !== "browser" || who.given.some((x) => x.member === n)) continue;
          const other = await ask({ ...who, log: async () => {} }, n, modelOf(n, run.models), system, user).catch((x) => x);
          if (other instanceof Ask) e.backup = other;
          break;
        }
        throw e;
      }
      if (!(e instanceof Fail)) throw e;
      skipped.push({ member: m, why: e.message });
    }
  }
  throw new Fail(502, "none", skipped.map((x) => x.why).join(" ") || "No connected AI can do this.");
}
const code = (s: string) => (s.match(/```(?:js|javascript|ts|typescript)?\s*\n([\s\S]*?)```/)?.[1] ?? s).trim();
const isCode = (s: string) => /\breturn\b/.test(code(s)) && !/\bimport\b/.test(code(s));

export async function makePart(who: Who, t: Tools, run: Run, opt: Json): Promise<Json> {
  const out = run.output ?? {};
  if (!out.brief) {
    const past: Run[] = await t.db(`/rest/v1/ac_runs?conversation_id=eq.${run.conversation_id}&kind=eq.part&created_at=lt.${encodeURIComponent(run.created_at)}&order=created_at.desc&limit=1`);
    const before = past[0]?.output?.code ? { brief: past[0].output.brief, code: past[0].output.code } : null;
    const r = await firstAble(who, run, run.members.length ? ["chatgpt", "gemini", "claude", "groq"] : await rank(who, "engineering"),
      `You are a mechanical design engineer. Turn the request into a precise specification that a colleague will model in CAD as one solid part. Give the overall shape, then every dimension in millimetres with its position, hole sizes and patterns, and which way the part stands. Fill gaps with sensible engineering values. If you use a standard size, name the standard and give the numbers, and say when you are not certain of them. Keep it short and exact. If the request names a machine or asks for realism, include what makes it recognisable, such as flanges with bolt holes, hubs, ribs, feet and stepped covers: up to about 12 features, each one a simple cylinder, box or turned profile that clearly overlaps the main body. Write in the language of the request.
Answer in this form, with nothing before or after it:
NAME: a short name for the part
SPECIFICATION: the specification
ASSUMPTIONS: each value you chose yourself, one per line starting with "- ", or "none"`,
      `${before ? `The request may change this earlier part.\nEarlier specification:\n${before.brief}\n\n` : ""}Request:\n${run.question}`,
      (s) => /SPECIFICATION:/i.test(s));
    const pick = (a: string, b: string) => r.text.match(new RegExp(`${a}:\\s*([\\s\\S]*?)\\s*(?:${b}|$)`, "i"))?.[1]?.trim() ?? "";
    const assumptions = pick("ASSUMPTIONS", "$^").split("\n").map((x) => x.replace(/^\s*[-*•]\s*/, "").trim()).filter((x) => x && !/^(none|aucune?)\.?$/i.test(x)).slice(0, 15);
    return save(t, run, { name: pick("NAME", "SPECIFICATION:").slice(0, 80) || "Part", brief: pick("SPECIFICATION", "ASSUMPTIONS:"), briefBy: r.by, assumptions, earlier: before?.code ?? null, skipped: r.skipped, tries: 0 });
  }
  if (out.code && !opt.error) return out;
  if (out.tries >= 4) throw new Fail(422, "failed", "The part could not be built after several attempts. Describe it more simply, or with exact dimensions.");
  // After two failures another AI takes over, because the same one tends to repeat its mistake.
  const usual: Member[] = run.members.length ? ["claude", "chatgpt", "gemini", "deepseek", "kimi", "glm", "groq"] : await rank(who, "code");
  const order: Member[] = !out.author ? usual : out.tries >= 2 ? [...usual.filter((m) => m !== out.author), out.author] : [out.author, ...usual];
  const r = await firstAble(who, run, [...new Set(order)], CAD,
    `${out.earlier ? `Code of the earlier part, to adapt if the request changes it:\n${out.earlier}\n\n` : ""}Request:\n${run.question}\n\nSpecification:\n${out.brief}\n\n${opt.error
      ? `Your previous code failed.\nCode:\n${out.code}\n\nError:\n${String(opt.error).slice(0, 1200)}\n\nFind the cause and return the full corrected code. If a fillet or chamfer failed, reduce it or leave it out.`
      : "Write the code."}\nReturn one JavaScript code block and nothing else.`, isCode);
  return save(t, run, { ...out, code: code(r.text), author: r.by, model: modelOf(r.by, run.models), tries: (out.tries ?? 0) + 1, skipped: [...(out.skipped ?? []), ...r.skipped] });
}
