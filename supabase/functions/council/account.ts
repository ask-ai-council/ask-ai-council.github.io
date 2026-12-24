// Connecting a person's own AI account. Keys are stored encrypted and never travel to the browser.

import { Fail, type Json } from "./providers.ts";

/** Database access as the server itself. Only this function can read the encrypted keys. */
export async function server(path: string, method: string, body?: unknown): Promise<any> {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, {
    method, headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null); // an empty reply is normal here
  if (!res.ok) throw new Fail(500, "database", "The database refused this step. Try again.");
  return data;
}

const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)));
const SITES = [/^https:\/\/ahmedchaaibia405-sudo\.github\.io\/ai-council-2\/$/, /^http:\/\/localhost:\d+\/$/];

/** Official OpenRouter sign-in (OAuth with PKCE). Returns the address the person must open. */
export async function start(user: string, back: unknown): Promise<string> {
  if (typeof back !== "string" || !SITES.some((x) => x.test(back))) throw new Fail(400, "bad_request", "This website address is not allowed.");
  const state = random(), verifier = random();
  await server(`ac_oauth?user_id=eq.${user}`, "DELETE");
  await server("ac_oauth", "POST", { state, user_id: user, verifier });
  const challenge = url64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: back, code_challenge: challenge, code_challenge_method: "S256", state, key_label: "AI COUNCIL" })}`;
}

export async function finish(user: string, state: unknown, code: unknown): Promise<Json> {
  if (typeof state !== "string" || typeof code !== "string" || !/^[\w-]{43}$/.test(state) || !code || code.length > 500) throw new Fail(400, "bad_request", "The reply from OpenRouter is not valid. Connect again.");
  // Works once, within ten minutes, and only for the person who started it.
  const verifier = await server("rpc/ac_oauth_take", "POST", { p_user: user, p_state: state });
  if (!verifier) throw new Fail(400, "expired", "This connection attempt has expired. Press Connect again.");
  const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }), signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  const key = res?.ok ? (await res.json().catch(() => null))?.key : null;
  if (typeof key !== "string" || key.length < 10) throw new Fail(502, "refused", "OpenRouter did not complete the connection. Press Connect again.");
  await server("rpc/ac_connect", "POST", { p_user: user, p_service: "openrouter", p_how: "oauth", p_secret: key });
  return { ok: true };
}
