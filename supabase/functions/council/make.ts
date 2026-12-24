// Pictures, videos and 3D parts.

import { AI, ask, explain, Fail, keyOf, modelOf, type Json, type Member } from "./providers.ts";

export type Tools = {
  db: (path: string, method?: string, body?: unknown) => Promise<any>;
  upload: (path: string, type: string, body: BodyInit) => Promise<void>;
};
type Run = { id: string; conversation_id: string; question: string; kind: string; members: Member[]; models: Json; output: Json | null; created_at: string };

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";
const save = async (t: Tools, run: Run, output: Json) => {
  await t.db(`/rest/v1/ac_runs?id=eq.${run.id}`, "PATCH", { output });
  return output;
};
async function folder(t: Tools, run: Run): Promise<string> {
  const [c] = await t.db(`/rest/v1/ac_conversations?id=eq.${run.conversation_id}`);
  return `${c.user_id}/${run.id}`;
}
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function post(m: Member, url: string, headers: Record<string, string>, body: unknown, what: string): Promise<any> {
  const res = await fetch(url, {
    method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000),
  }).catch(() => null);
  if (!res) throw new Fail(504, "slow", `${AI[m].name} took too long to make the ${what}. Try again.`);
  const data: any = await res.json().catch(() => null);
  if (res.ok) return data;
  const detail = JSON.stringify(data?.error ?? data ?? "").slice(0, 2000);
  if (m === "chatgpt" && /verif/i.test(detail)) throw new Fail(502, "verify", "OpenAI wants you to verify your organization before it makes pictures: platform.openai.com, Settings, Organization.");
  if (/safety|moderation|policy|blocked/i.test(detail) && res.status === 400) throw new Fail(422, "refused", `${AI[m].name} declined this ${what}. Describe it differently.`);
  if (m === "gemini" && (res.status === 429 || res.status === 403) && !/api key/i.test(detail))
    throw new Fail(502, "billing", `Google makes a ${what} only for accounts with billing turned on. Turn it on in Google AI Studio, or wait if you have reached today's limit.`);
  throw explain(m, res.status, detail);
}

// ---------- pictures ----------

export async function makeImage(t: Tools, run: Run, shape: unknown): Promise<Json> {
  if (run.output?.path) return run.output;
  const wide = shape === "wide", tall = shape === "tall";
  let data: string, type: string, by: Member, model: string;
  if (keyOf("chatgpt")) {
    by = "chatgpt"; model = "gpt-image-2.5-flare"; type = "image/jpeg";
    const r = await post(by, "https://api.openai.com/v1/images/generations", { Authorization: `Bearer ${keyOf(by)}` },
      { model, prompt: run.question, quality: "medium", size: wide ? "1536x1024" : tall ? "1024x1536" : "1024x1024", output_format: "jpeg", output_compression: 90 }, "picture");
    data = r?.data?.[0]?.b64_json;
  } else {
    by = "gemini"; model = "gemini-nano-banana-3";
    if (!keyOf(by)) throw new Fail(503, "not_connected", "Pictures need ChatGPT or Gemini to be connected.");
    const r = await post(by, `${GOOGLE}/models/${model}:generateContent`, { "x-goog-api-key": keyOf(by) },
      { contents: [{ role: "user", parts: [{ text: run.question }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: wide ? "3:2" : tall ? "2:3" : "1:1" } } }, "picture");
    const part = r?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data);
    data = part?.inlineData?.data; type = part?.inlineData?.mimeType ?? "image/png";
  }
  if (!data) throw new Fail(422, "refused", `${AI[by].name} returned no picture. Describe it differently.`);
  const path = `${await folder(t, run)}.${type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png"}`;
  await t.upload(path, type, bytes(data));
  return save(t, run, { path, by, model });
}

// ---------- videos: started once, then checked until ready ----------

export async function makeVideo(t: Tools, run: Run, opt: Json): Promise<Json> {
  if (run.output?.path) return run.output;
  const key = keyOf("gemini"), headers = { "x-goog-api-key": key }, model = "gemini-omni-1.2-flash";
  if (!key) throw new Fail(503, "not_connected", "Videos need Gemini to be connected.");
  if (!run.output?.job) {
    const seconds = [4, 8, 15].includes(opt.seconds) ? opt.seconds : 4;
    const r = await post("gemini", `${GOOGLE}/interactions`, headers, {
      model, input: run.question, store: true, background: true,
      response_format: { type: "video", aspect_ratio: opt.shape === "tall" ? "9:16" : "16:9", resolution: "720p", duration: `${seconds}s`, delivery: "uri" },
    }, "video");
    if (!r?.id) throw new Fail(502, "empty", "Google did not start the video. Try again.");
    return save(t, run, { job: r.id, by: "gemini", model, seconds });
  }
  if (!/^[\w./-]{4,200}$/.test(run.output.job)) throw new Fail(400, "bad_request", "Unknown video.");
  const r = await post("gemini", `${GOOGLE}/interactions/${run.output.job}`, headers, null, "video");
  if (r?.status === "in_progress" || r?.status === "queued") return run.output;
  const clip = (r?.steps ?? []).flatMap((s: any) => s?.content ?? []).find((c: any) => c?.type === "video");
  if (!clip) {
    await save(t, run, { ...run.output, job: null });
    throw new Fail(422, "refused", "Google could not make this video, often because of its safety rules. Describe it differently.");
  }
  const path = `${await folder(t, run)}.mp4`;
  if (clip.data) await t.upload(path, "video/mp4", bytes(clip.data));
  else {
    const id = String(clip.uri ?? "").match(/files\/([\w-]+)/)?.[1];
    if (!id) throw new Fail(502, "empty", "Google returned the video without a file. Try again.");
    const info = await post("gemini", `${GOOGLE}/files/${id}`, headers, null, "video");
    if (info?.state && info.state !== "ACTIVE") return run.output;
    const file = await fetch(`${GOOGLE}/files/${id}:download?alt=media`, { headers, signal: AbortSignal.timeout(90000) }).catch(() => null);
    if (!file?.ok) throw new Fail(502, "down", "The video is ready but could not be fetched from Google. Try again.");
    await t.upload(path, "video/mp4", await file.arrayBuffer());
  }
  return save(t, run, { ...run.output, path });
}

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
  makeCylinder(radius, height, [baseX, baseY, baseZ], [dirX, dirY, dirZ])   makeBox([x1, y1, z1], [x2, y2, z2])   makeSphere(radius)
  a.cut(b), a.fuse(b), a.intersect(b), a.translate(x, y, z), a.rotate(degrees, [px, py, pz], [ax, ay, az]), a.mirror("XZ")
  a.fillet(radius, (e) => e.inPlane("XY", height))   a.chamfer(size, (e) => e.inDirection("Z"))
Rules:
- Put every dimension in a named constant at the top, with a short comment.
- translate, rotate and mirror use up the original. To keep it, copy it first: part.fuse(part.clone().mirror("XZ")).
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
async function firstAble(run: Run, order: Member[], system: string, user: string, ok: (s: string) => boolean): Promise<{ by: Member; text: string; skipped: Json[] }> {
  const able = order.filter((m) => run.members.includes(m) && keyOf(m));
  const skipped: Json[] = [];
  for (const m of able) {
    try {
      const text = await ask(m, modelOf(m, run.models), system, user);
      if (ok(text)) return { by: m, text, skipped };
      skipped.push({ member: m, why: `${AI[m].name} did not return a usable result.` });
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      skipped.push({ member: m, why: e.message });
    }
  }
  throw new Fail(502, "none", skipped.map((x) => x.why).join(" ") || "No connected AI can do this.");
}
const code = (s: string) => (s.match(/```(?:js|javascript|ts|typescript)?\s*\n([\s\S]*?)```/)?.[1] ?? s).trim();
const isCode = (s: string) => /\breturn\b/.test(code(s)) && !/\bimport\b/.test(code(s));

export async function makePart(t: Tools, run: Run, opt: Json): Promise<Json> {
  const out = run.output ?? {};
  if (!out.brief) {
    const past: Run[] = await t.db(`/rest/v1/ac_runs?conversation_id=eq.${run.conversation_id}&kind=eq.part&created_at=lt.${encodeURIComponent(run.created_at)}&order=created_at.desc&limit=1`);
    const before = past[0]?.output?.code ? { brief: past[0].output.brief, code: past[0].output.code } : null;
    const r = await firstAble(run, ["chatgpt", "gemini", "claude", "groq"],
      `You are a mechanical design engineer. Turn the request into a precise specification that a colleague will model in CAD as one solid part. Give the overall shape, then every dimension in millimetres with its position, hole sizes and patterns, and which way the part stands. Fill gaps with sensible engineering values. If you use a standard size, name the standard and give the numbers, and say when you are not certain of them. Keep it short and exact. Write in the language of the request.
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
  const order: Member[] = out.author ? [out.author, "claude", "chatgpt", "gemini", "groq"] : ["claude", "chatgpt", "gemini", "groq"];
  const r = await firstAble(run, [...new Set(order)], CAD,
    `${out.earlier ? `Code of the earlier part, to adapt if the request changes it:\n${out.earlier}\n\n` : ""}Request:\n${run.question}\n\nSpecification:\n${out.brief}\n\n${opt.error
      ? `Your previous code failed.\nCode:\n${out.code}\n\nError:\n${String(opt.error).slice(0, 600)}\n\nFind the cause and return the full corrected code. If a fillet or chamfer failed, reduce it or leave it out.`
      : "Write the code."}\nReturn one JavaScript code block and nothing else.`, isCode);
  return save(t, run, { ...out, code: code(r.text), author: r.by, model: modelOf(r.by, run.models), tries: (out.tries ?? 0) + 1, skipped: [...(out.skipped ?? []), ...r.skipped] });
}
