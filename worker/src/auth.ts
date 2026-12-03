import { Env, Role, SessionUser, UserRow } from "./types";
import { audit, auditStatement, encoder, forbidden, jsonResponse, readJson } from "./util";
import { normalizeUsername, sessionUser, userPayload } from "./users";

export const SESSION_COOKIE = "voicecake_session";

export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

// Server-side backstop for the app's 30-minute inactivity sign-out.
export const SESSION_IDLE_MS = 30 * 60 * 1000;

export const SESSION_TOUCH_MS = 60 * 1000;

export const LOGIN_WINDOW_SECONDS = 15 * 60;

export const LOGIN_LOCKOUT_SECONDS = 15 * 60;

export const LOGIN_MAX_FAILURES = 5;

export const LOGIN_SOURCE_MAX_FAILURES = 20;

export const PBKDF2_ITERATIONS = 600_000;

export function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeBase64url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

export function randomToken(bytes: number): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return base64url(value);
}

export async function sha256(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}

export function pepperedPassword(password: string, pepper: string): Uint8Array {
  return encoder.encode(`${password}\u0000${pepper}`);
}

export async function pbkdf2Digest(password: string, pepper: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", pepperedPassword(password, pepper) as BufferSource, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hmacDigest(password: string, pepper: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = new Uint8Array(salt.length + encoder.encode(password).length);
  message.set(salt);
  message.set(encoder.encode(password), salt.length);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
}

export function credentialPepper(env: Env): string {
  if (!env.CREDENTIAL_PEPPER || env.CREDENTIAL_PEPPER.length < 32) throw new Error("credential dependency unavailable");
  return env.CREDENTIAL_PEPPER;
}

export async function createCredentialVerifier(password: string, env: Env): Promise<string> {
  if (password.length < 24 || password.length > 128) throw new Error("generated credential length is invalid");
  const pepper = credentialPepper(env);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  if (env.CREDENTIAL_MODE === "hmac") {
    return `hmac-sha256$${base64url(salt)}$${base64url(await hmacDigest(password, pepper, salt))}`;
  }
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${base64url(salt)}$${base64url(
    await pbkdf2Digest(password, pepper, salt, PBKDF2_ITERATIONS),
  )}`;
}

export async function verifyCredential(passwordValue: unknown, verifier: string, env: Env): Promise<boolean> {
  const password = typeof passwordValue === "string" && passwordValue.length <= 256 ? passwordValue : "";
  const pepper = credentialPepper(env);
  const parts = verifier.split("$");
  try {
    if (parts[0] === "pbkdf2-sha256" && parts.length === 4) {
      const iterations = Number(parts[1]);
      const salt = decodeBase64url(parts[2]);
      const expected = decodeBase64url(parts[3]);
      if (iterations !== PBKDF2_ITERATIONS || !salt || !expected || salt.length !== 16 || expected.length !== 32) return false;
      return constantTimeEqual(await pbkdf2Digest(password, pepper, salt, iterations), expected);
    }
    if (parts[0] === "hmac-sha256" && parts.length === 3) {
      const salt = decodeBase64url(parts[1]);
      const expected = decodeBase64url(parts[2]);
      if (!salt || !expected || salt.length !== 16 || expected.length !== 32) return false;
      return constantTimeEqual(await hmacDigest(password, pepper, salt), expected);
    }
  } catch {
    return false;
  }
  return false;
}

export function dummyVerifier(env: Env): string {
  const salt = base64url(new Uint8Array(16));
  const digest = base64url(new Uint8Array(32));
  return env.CREDENTIAL_MODE === "hmac" ? `hmac-sha256$${salt}$${digest}` : `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${salt}$${digest}`;
}

export function cookieToken(request: Request): string {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=");
  }
  return "";
}

// No Max-Age: the browser drops the login when it closes. The React app also
// ends the login when its tab closes or after SESSION_IDLE_MS without input.
export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`;
}

export async function currentUser(request: Request, env: Env): Promise<{ user: SessionUser | null; clearCookie: boolean }> {
  const token = cookieToken(request);
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return { user: null, clearCookie: Boolean(token) };
  const tokenHash = await sha256(token);
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    `SELECT users.*, user_sessions.last_seen_at
     FROM user_sessions
     JOIN users ON users.id = user_sessions.user_id
     WHERE user_sessions.token_hash = ? AND user_sessions.expires_at > ?`,
  )
    .bind(tokenHash, now)
    .first<UserRow & { last_seen_at: string }>();
  const idleMs = row ? Date.now() - Date.parse(row.last_seen_at) : 0;
  if (!row || row.status !== "active" || idleMs > SESSION_IDLE_MS) {
    await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run();
    return { user: null, clearCookie: true };
  }
  if (idleMs > SESSION_TOUCH_MS) {
    await env.DB.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE token_hash = ?").bind(now, tokenHash).run();
  }
  return { user: sessionUser(row), clearCookie: false };
}

export async function rateKey(kind: "user" | "source", value: string): Promise<string> {
  return sha256(`${kind}:${value}`);
}

export async function retryAfter(env: Env, keyHash: string): Promise<number> {
  const row = await env.DB.prepare("SELECT locked_until FROM auth_rate_limits WHERE key_hash = ?")
    .bind(keyHash)
    .first<{ locked_until: number }>();
  return row && row.locked_until > Math.floor(Date.now() / 1000) ? row.locked_until - Math.floor(Date.now() / 1000) : 0;
}

export async function recordLoginFailure(env: Env, keyHash: string, maximum: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - LOGIN_WINDOW_SECONDS;
  await env.DB.prepare(
    `INSERT INTO auth_rate_limits (key_hash, failure_count, window_started_at, locked_until, updated_at)
     VALUES (?, 1, ?, 0, ?)
     ON CONFLICT(key_hash) DO UPDATE SET
       failure_count = CASE WHEN auth_rate_limits.window_started_at <= ? THEN 1 ELSE auth_rate_limits.failure_count + 1 END,
       window_started_at = CASE WHEN auth_rate_limits.window_started_at <= ? THEN excluded.window_started_at ELSE auth_rate_limits.window_started_at END,
       locked_until = CASE
         WHEN (CASE WHEN auth_rate_limits.window_started_at <= ? THEN 1 ELSE auth_rate_limits.failure_count + 1 END) >= ?
         THEN ? ELSE auth_rate_limits.locked_until END,
       updated_at = excluded.updated_at`,
  )
    .bind(keyHash, now, now, cutoff, cutoff, cutoff, maximum, now + LOGIN_LOCKOUT_SECONDS)
    .run();
}

export async function pruneRateLimits(env: Env): Promise<void> {
  const cutoff = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
  await env.DB.prepare(
    `DELETE FROM auth_rate_limits
     WHERE key_hash IN (SELECT key_hash FROM auth_rate_limits WHERE updated_at < ? ORDER BY updated_at LIMIT 20)`,
  )
    .bind(cutoff)
    .run();
}

export async function handleLogin(request: Request, env: Env): Promise<Response> {
  const payload = (await readJson(request, 4096)) || {};
  const username = normalizeUsername(payload.username);
  const rateUsername = username || "invalid";
  const source = request.headers.get("CF-Connecting-IP") || "unknown";
  const userKey = await rateKey("user", rateUsername);
  const sourceKey = await rateKey("source", source);
  const wait = Math.max(await retryAfter(env, userKey), await retryAfter(env, sourceKey));
  if (wait > 0) {
    return jsonResponse(
      { error: "Too many login attempts. Try again later.", code: "rate_limited" },
      429,
      { "Retry-After": String(wait) },
    );
  }

  const row = username
    ? await env.DB.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").bind(username).first<UserRow>()
    : null;
  const valid = await verifyCredential(payload.password, row?.credential_verifier || dummyVerifier(env), env);
  if (!row || !valid || row.status !== "active" || !row.username) {
    await audit(env, row?.id || null, "login_failed", "credential", "", { reason: "invalid_credentials" });
    await Promise.all([
      recordLoginFailure(env, userKey, LOGIN_MAX_FAILURES),
      recordLoginFailure(env, sourceKey, LOGIN_SOURCE_MAX_FAILURES),
    ]);
    return jsonResponse({ error: "Invalid username or password.", code: "invalid_credentials" }, 401);
  }

  const token = randomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO user_sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), await sha256(token), row.id, nowIso, expiresAt, nowIso),
    auditStatement(env, row.id, "login_succeeded", "session", ""),
    env.DB.prepare("DELETE FROM auth_rate_limits WHERE key_hash = ?").bind(userKey),
  ]);
  await pruneRateLimits(env);
  return jsonResponse({ ok: true, user: userPayload(row) }, 200, { "Set-Cookie": sessionCookie(token) });
}

export async function handleLogout(request: Request, env: Env): Promise<Response> {
  const token = cookieToken(request);
  if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  }
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}

export async function requireUser(request: Request, env: Env, allowed: readonly Role[]): Promise<{ user: SessionUser | null; response?: Response }> {
  const session = await currentUser(request, env);
  if (!session.user || !allowed.includes(session.user.role)) {
    const response = forbidden();
    if (session.clearCookie) response.headers.append("Set-Cookie", clearSessionCookie());
    return { user: null, response };
  }
  return { user: session.user };
}
