// Recalculates the numbers in an answer. Plain arithmetic, read by hand: nothing an AI writes is ever run as code.

export type Sum = { what: string; expr: string; said: string; got: string; ok: boolean };

const clean = (s: string) => s.replace(/(\d)[,\u00a0\u202f ](?=\d{3}(?!\d))/g, "$1").replace(/[$€£]/g, "").replace(/×|·/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/\*\*/g, "^").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/π/g, "pi").replace(/√/g, "sqrt").trim();

/** The value of an expression, true or false for a comparison, or null when it is not plain arithmetic. */
export function calculate(text: string): number | boolean | null {
  const src = clean(text).toLowerCase();
  if (!src || src.length > 300) return null;
  const parts = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|<=|>=|[-+*/^()<>=%]|[a-z]+/g) ?? [];
  if (parts.join("") !== src.replace(/\s+/g, "")) return null;
  let at = 0, depth = 0;
  const fail = (): never => { throw new Error("not arithmetic"); };
  const atom = (): number => {
    if (++depth > 200) fail();
    const t = parts[at++];
    let v: number;
    if (t === undefined) return fail();
    if (/^[\d.]/.test(t)) v = Number(t);
    else if (t === "(") { v = add(); if (parts[at++] !== ")") fail(); }
    else if (t === "pi") v = Math.PI;
    else if (["sqrt", "sin", "cos", "tan", "ln", "log", "abs"].includes(t)) {
      if (parts[at++] !== "(") fail();
      const x = add();
      if (parts[at++] !== ")") fail();
      v = t === "sqrt" ? Math.sqrt(x) : t === "ln" ? Math.log(x) : t === "log" ? Math.log10(x) : t === "abs" ? Math.abs(x) : Math[t as "sin" | "cos" | "tan"](x * Math.PI / 180);
    } else return fail();
    if (parts[at] === "%") { at++; v /= 100; }
    return v;
  };
  const sign = (): number => (parts[at] === "-" ? (at++, -sign()) : parts[at] === "+" ? (at++, sign()) : power());
  const power = (): number => { const v = atom(); return parts[at] === "^" ? (at++, v ** sign()) : v; };
  const mul = (): number => { let v = sign(); while (parts[at] === "*" || parts[at] === "/") v = parts[at++] === "*" ? v * sign() : v / sign(); return v; };
  const add = (): number => { let v = mul(); while (parts[at] === "+" || parts[at] === "-") v = parts[at++] === "+" ? v + mul() : v - mul(); return v; };
  try {
    const left = add(), op = parts[at];
    if (op === undefined) return Number.isFinite(left) ? left : null;
    if (!["<", ">", "<=", ">=", "="].includes(op)) return null;
    at++;
    const right = add();
    if (at !== parts.length || !Number.isFinite(left) || !Number.isFinite(right)) return null;
    const near = Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right));
    return op === "=" ? near : op === "<=" ? left < right || near : op === ">=" ? left > right || near : op === "<" ? left < right && !near : left > right && !near;
  } catch { return null; }
}

const show = (v: number) => String(Math.abs(v) >= 1000 ? Math.round(v * 100) / 100 : Number(v.toPrecision(6)));
/** Reads lines such as "ads for 20 sales | 20*30 | 600" and compares each with the real result. Unreadable lines are left out. */
export function recalculate(text: string): Sum[] {
  const sums: Sum[] = [];
  for (const line of text.split("\n")) {
    const [what, expr, said, ...more] = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/^\||\|\s*$/g, "").split("|").map((x) => x.replace(/`/g, "").trim());
    if (!what || !expr || !said || more.length || sums.length >= 20) continue;
    const got = calculate(expr);
    if (got === null) continue;
    if (typeof got === "boolean") {
      const claim = /^(yes|true|oui|vrai|ok|enough|fits)\b/i.test(said) ? true : /^(no|false|non|faux)\b/i.test(said) ? false : null;
      if (claim !== null) sums.push({ what: what.slice(0, 160), expr: expr.slice(0, 160), said: claim ? "yes" : "no", got: got ? "yes" : "no", ok: got === claim });
      continue;
    }
    const n = clean(said).match(/-?\d+(?:\.(\d+))?/);
    if (!n || /\d\s*(k|m|million|bn)\b/i.test(said) || /[-–]\s*\d/.test(said.replace(/^\s*[-–]/, ""))) continue; // ranges and abbreviations cannot be compared
    const value = Number(n[0]), slack = Math.max(0.51 * 10 ** -(n[1]?.length ?? 0), Math.abs(got) * 0.01);
    const same = (x: number) => Math.abs(x - value) <= slack;
    const ok = same(got) || (/%/.test(said) && Math.abs(got * 100 - value) <= Math.max(0.51 * 10 ** -(n[1]?.length ?? 0), Math.abs(got))); // 0.15 and 15% are the same
    sums.push({ what: what.slice(0, 160), expr: expr.slice(0, 160), said: said.slice(0, 60), got: show(got), ok });
  }
  return sums;
}
export const wrongSums = (sums: Sum[] | undefined) => (sums ?? []).filter((x) => !x.ok).map((x) => `- ${x.what}: ${x.expr} gives ${x.got}, but the text says ${x.said}`).join("\n");
/** Splits a reply at the line CALCULATIONS. */
export function splitSums(raw: string): { text: string; sums: Sum[] } {
  const at = raw.search(/^\W*CALCULATIONS\W*$/m);
  return at < 0 ? { text: raw.trim(), sums: [] } : { text: raw.slice(0, at).trim(), sums: recalculate(raw.slice(at)) };
}
export const SUMS = `Then, only if the text contains numbers that depend on each other, a line with only CALCULATIONS, and under it up to 12 lines, one for each result, in this form:
what it is | the calculation in plain numbers | the value the text gives
A computer recalculates each line, so copy the numbers and the value exactly from the text, even where you think they are wrong. Whenever the text says or implies that something is enough, fits, or stays within a budget, a limit or a time, add a comparison, for example: advertising fits its budget | 20*30 <= 350 | yes. Use only digits, + - * / ^ ( ), sqrt, pi, <= and >=.`;
