// Connecting a person's own AI account. Keys are stored encrypted and never travel to the browser.

import { discover, Fail, secretOf, type Json, type Link, type Who } from "./providers.ts";
import { SERVICES, type Found } from "./services.ts";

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
const SITES = [/^https:\/\/ask-ai-council\.github\.io\/$/, /^https:\/\/ahmedchaaibia405-sudo\.github\.io\/ai-council-2\/$/, /^http:\/\/localhost:\d+\/$/];

const FORM = { "Content-Type": "application/x-www-form-urlencoded" }, JSONS = { "Content-Type": "application/json" };

/** Public description of this website, for providers that read it instead of asking the owner to register. */
export const cardUrl = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/council/.well-known/oauth-cimd`;
const SITE = "https://ask-ai-council.github.io/", OLD_SITE = "https://ahmedchaaibia405-sudo.github.io/ai-council-2/"; // the first address keeps working
export const card = () => ({ client_id: cardUrl(), client_name: "AI COUNCIL", client_uri: SITE, redirect_uris: [SITE, OLD_SITE], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });

/** Each provider's official sign-in (OAuth with PKCE). None of them shows us a password. */
type SignIn = { open: (x: { back: string; challenge: string; state: string }) => string; swap: (x: { back: string; code: string; verifier: string }) => [url: string, headers: Record<string, string>, body: BodyInit]; iss?: string };
const link = (url: string, q: Record<string, string>) => `${url}?${new URLSearchParams(q)}`;
const standard = (open: string, swap: string, extra: (back: string) => Record<string, string>, client: (back: string) => Record<string, string>, iss?: string): SignIn => ({
  open: ({ back, challenge, state }) => link(open, { response_type: "code", redirect_uri: back, ...client(back), ...extra(back), state, code_challenge: challenge, code_challenge_method: "S256" }),
  swap: ({ back, code, verifier }) => [swap, FORM, new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back, code_verifier: verifier, ...client(back) })],
  iss,
});
const otari = (host: string) => standard(`${host}/api/v1/oauth/apps/authorize`, `${host}/api/v1/oauth/apps/token`, () => ({ limit: "5", expiration: "90-days" }), (back) => ({ client_id: new URL(back).origin }), host);
const SIGN_IN: Record<string, SignIn> = {
  openrouter: {
    open: ({ back, challenge, state }) => link("https://openrouter.ai/auth", { callback_url: back, code_challenge: challenge, code_challenge_method: "S256", state, key_label: "AI COUNCIL" }),
    swap: ({ code, verifier }) => ["https://openrouter.ai/api/v1/auth/keys", JSONS, JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" })],
  },
  nanogpt: {
    open: ({ back, challenge, state }) => link("https://nano-gpt.com/auth", { callback_url: back, code_challenge: challenge, code_challenge_method: "S256", scope: "api.use models.read", state, client_name: "AI COUNCIL" }),
    swap: ({ code, verifier }) => ["https://nano-gpt.com/api/v1/auth/keys", JSONS, JSON.stringify({ grant_type: "authorization_code", code, code_verifier: verifier })],
  },
  pollinations: standard("https://enter.pollinations.ai/authorize", "https://enter.pollinations.ai/api/oauth/token", () => ({ models: "text", budget: "5", expiry: "90" }), () => ({})),
  huggingface: standard("https://huggingface.co/oauth/authorize", "https://huggingface.co/oauth/token", () => ({ scope: "openid inference-api" }), () => ({ client_id: cardUrl() })),
  otari: otari("https://api.otari.ai"),
  "otari-eu": otari("https://eu.api.otari.ai"),
};

const me = (user: string, service: string, secret: string): Who => ({ id: user, admin: false, keys: { [service]: secret }, health: [], links: [], spend: false, local: [], given: [], log: async () => {} });
async function save(user: string, service: string, how: "oauth" | "key", secret: string, expires: string | null): Promise<Json> {
  const models: Found[] = service === "openrouter" ? [] : await discover(me(user, service, secret), service);
  await server("rpc/ac_connect_service", "POST", { p_user: user, p_service: service, p_how: how, p_secret: secret, p_models: models, p_expires: expires });
  return { ok: true, service, models: models.length };
}
const until = (seconds: unknown) => (Number(seconds) > 0 ? new Date(Date.now() + Number(seconds) * 1000).toISOString() : null);

/** Returns the address of the provider's own page, where the person approves. */
export async function start(user: string, service: unknown, back: unknown): Promise<string> {
  if (typeof back !== "string" || !SITES.some((x) => x.test(back))) throw new Fail(400, "bad_request", "This website address is not allowed.");
  if (typeof service !== "string" || !Object.hasOwn(SIGN_IN, service)) throw new Fail(400, "bad_request", "This provider has no sign-in.");
  const state = random(), verifier = random();
  await server(`ac_oauth?user_id=eq.${user}`, "DELETE");
  await server("ac_oauth", "POST", { state, user_id: user, verifier, service });
  const challenge = url64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return SIGN_IN[service].open({ back, challenge, state });
}

export async function finish(user: string, body: Json): Promise<Json> {
  const { state, code, iss } = body, back = SITES.some((x) => x.test(String(body.back))) ? String(body.back) : SITE;
  if (typeof state !== "string" || typeof code !== "string" || !/^[\w-]{43}$/.test(state) || !code || code.length > 2000) throw new Fail(400, "bad_request", "The reply is not valid. Connect again.");
  // Works once, within ten minutes, and only for the person who started it.
  const claim = await server("rpc/ac_oauth_claim", "POST", { p_user: user, p_state: state });
  if (!claim || !Object.hasOwn(SIGN_IN, claim.service)) throw new Fail(400, "expired", "This connection attempt has expired. Press Connect again.");
  const way = SIGN_IN[claim.service], { name } = SERVICES[claim.service];
  if (way.iss && iss !== way.iss) throw new Fail(400, "refused", `The reply did not come from ${name}. Press Connect again.`);
  const [url, headers, form] = way.swap({ back, code, verifier: claim.verifier });
  const res = await fetch(url, { method: "POST", headers, body: form, signal: AbortSignal.timeout(20000) }).catch(() => null);
  const got: any = res?.ok ? await res.json().catch(() => null) : null;
  const key = got?.key ?? got?.access_token ?? got?.api_key;
  if (typeof key !== "string" || key.length < 10) throw new Fail(502, "refused", `${name} did not complete the connection. Press Connect again.`);
  return save(user, claim.service, "oauth", typeof got.refresh_token === "string" ? JSON.stringify({ key, refresh: got.refresh_token }) : key, until(got.expires_in));
}

/** For providers that have no sign-in: the person's own key, tested first, then stored encrypted. */
export async function addKey(user: string, body: Json): Promise<Json> {
  const { service } = body, key = typeof body.key === "string" ? body.key.trim() : "";
  const s = typeof service === "string" && Object.hasOwn(SERVICES, service) ? SERVICES[service] : null;
  if (!s || s.how !== "key") throw new Fail(400, "bad_request", "This provider does not use a key.");
  if (!/^[\x21-\x7e]{10,400}$/.test(key) || key.startsWith("{")) throw new Fail(400, "bad_key", "This does not look like a key. Copy it again, without spaces.");
  if (s.prefix && !s.prefix.test(key)) throw new Fail(400, "bad_key", `This does not look like a key from ${s.name}. Check that you copied it from the right page.`);
  if (!s.base.includes("ACCOUNT")) return save(user, service, "key", key, null);
  const account = String(body.account ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(account)) throw new Fail(400, "bad_request", "The account ID has 32 letters and digits. You find it on the same page as the key.");
  return save(user, service, "key", JSON.stringify({ key, account }), null);
}

/** Renews sign-ins that are about to run out, and marks those that cannot be renewed. */
export async function renew(who: Who): Promise<void> {
  await Promise.all(who.links.filter((l) => l.expires_at && Date.parse(l.expires_at) < Date.now() + 120000).map(async (l: Link) => {
    const { refresh } = secretOf(who, l.service);
    if (refresh && l.service === "huggingface") {
      const res = await fetch("https://huggingface.co/oauth/token", { method: "POST", headers: FORM, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: cardUrl() }), signal: AbortSignal.timeout(15000) }).catch(() => null);
      const got: any = res?.ok ? await res.json().catch(() => null) : null;
      if (got?.access_token) {
        const secret = JSON.stringify({ key: got.access_token, refresh: got.refresh_token ?? refresh });
        await server("rpc/ac_connect_service", "POST", { p_user: who.id, p_service: l.service, p_how: l.how, p_secret: secret, p_models: l.models, p_expires: until(got.expires_in) });
        who.keys[l.service] = secret;
        return;
      }
      if (!res || res.status >= 500) return; // try again next time
    }
    if (Date.parse(l.expires_at!) > Date.now()) return;
    delete who.keys[l.service];
    l.problem = "expired";
  }));
}
