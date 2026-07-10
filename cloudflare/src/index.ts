import contractJson from "../../HOSTED_MULTI_SETTER_B8_CONTRACT.json";

type Role = "owner" | "manager" | "setter";
type UserStatus = "active" | "disabled";

interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  RELEASE: string;
  CREDENTIAL_MODE?: "pbkdf2" | "hmac";
  CREDENTIAL_PEPPER?: string;
}

interface ContractRoute {
  method: string;
  path: string;
  roles: Role[];
}

interface ContractPage {
  path: string;
  roles: Array<Role | "public">;
  surface: string;
}

interface VoiceCakeContract {
  protectedRoutes: ContractRoute[];
  pages: ContractPage[];
}

interface UserRow {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: Role;
  status: UserStatus;
  credential_verifier: string;
  created_at: string;
  updated_at: string;
}

interface SessionUser extends ReturnType<typeof userPayload> {
  capabilities: ReturnType<typeof capabilitiesFor>;
}

const contract = contractJson as VoiceCakeContract;
const protectedRouteRoles = new Map(
  contract.protectedRoutes.map((route) => [`${route.method} ${route.path}`, new Set(route.roles)]),
);
const pageRoles = new Map(
  contract.pages
    .filter((page) => !page.roles.includes("public"))
    .map((page) => [page.path, new Set(page.roles as Role[])]),
);
const pageAssets = new Map([
  ["/", "index.html"],
  ["/login", "login.html"],
  ["/campaigns", "campaigns.html"],
  ["/leads", "leads.html"],
  ["/logs", "logs.html"],
  ["/recordings", "recordings.html"],
  ["/kpis", "kpis.html"],
  ["/users", "users.html"],
]);

const encoder = new TextEncoder();
const SESSION_COOKIE = "voicecake_session";
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_LOCKOUT_SECONDS = 15 * 60;
const LOGIN_MAX_FAILURES = 5;
const LOGIN_SOURCE_MAX_FAILURES = 20;
const PBKDF2_ITERATIONS = 600_000;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ALL_ROLES = new Set<Role>(["owner", "manager", "setter"]);
const IMPLEMENTED_PROTECTED_ROUTES = new Set([
  "GET /api/config",
  "GET /api/users",
  "POST /api/users",
]);

function jsonResponse(payload: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-VoiceCake-Worker": "b8",
      ...extraHeaders,
    },
  });
}

function forbidden(): Response {
  return jsonResponse({ error: "Access denied.", code: "forbidden" }, 403);
}

function notImplemented(): Response {
  return jsonResponse(
    {
      error: "This API is not available until B8.3.",
      code: "not_implemented",
      stage: "B8.3",
    },
    501,
  );
}

function normalizePagePath(pathname: string): string | null {
  let path = pathname;
  if (path.startsWith("/static/") && path.endsWith(".html")) path = path.slice("/static".length);
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path.endsWith(".html")) path = path.slice(0, -5);
  if (path === "/index") path = "/";
  return pageAssets.has(path) ? path : null;
}

function userPayload(row: UserRow) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
  };
}

function capabilitiesFor(role: Role) {
  const manager = role === "owner" || role === "manager";
  return {
    manageUsers: role === "owner",
    manageSettings: role === "owner",
    manageCampaigns: manager,
    reviewAllSetters: manager,
    useAssignedConsole: true,
    reviewOwnWork: true,
  };
}

function sessionUser(row: UserRow): SessionUser {
  return { ...userPayload(row), capabilities: capabilitiesFor(row.role) };
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function randomToken(bytes: number): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return base64url(value);
}

async function sha256(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}

function pepperedPassword(password: string, pepper: string): Uint8Array {
  return encoder.encode(`${password}\u0000${pepper}`);
}

async function pbkdf2Digest(password: string, pepper: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", pepperedPassword(password, pepper) as BufferSource, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hmacDigest(password: string, pepper: string, salt: Uint8Array): Promise<Uint8Array> {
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

function credentialPepper(env: Env): string {
  if (!env.CREDENTIAL_PEPPER || env.CREDENTIAL_PEPPER.length < 32) throw new Error("credential dependency unavailable");
  return env.CREDENTIAL_PEPPER;
}

async function createCredentialVerifier(password: string, env: Env): Promise<string> {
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

async function verifyCredential(passwordValue: unknown, verifier: string, env: Env): Promise<boolean> {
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

function dummyVerifier(env: Env): string {
  const salt = base64url(new Uint8Array(16));
  const digest = base64url(new Uint8Array(32));
  return env.CREDENTIAL_MODE === "hmac" ? `hmac-sha256$${salt}$${digest}` : `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${salt}$${digest}`;
}

function normalizeUsername(value: unknown): string | null {
  const username = String(value ?? "").trim().toLowerCase();
  return USERNAME_PATTERN.test(username) ? username : null;
}

function normalizeRole(value: unknown, fallback: Role = "setter"): Role | null {
  const role = String(value ?? fallback).trim().toLowerCase() as Role;
  return ALL_ROLES.has(role) ? role : null;
}

function normalizeStatus(value: unknown, fallback: UserStatus = "active"): UserStatus | null {
  const status = String(value ?? fallback).trim().toLowerCase() as UserStatus;
  return status === "active" || status === "disabled" ? status : null;
}

function normalizeEmail(value: unknown, username: string): string | null {
  const email = String(value || `${username}@voicecake.test`).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.test$/.test(email) ? email : null;
}

async function readJson(request: Request, maximumBytes = 16_384): Promise<Record<string, unknown> | null> {
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > maximumBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function cookieToken(request: Request): string {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=");
  }
  return "";
}

function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`;
}

async function currentUser(request: Request, env: Env): Promise<{ user: SessionUser | null; clearCookie: boolean }> {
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
  if (!row || row.status !== "active") {
    await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run();
    return { user: null, clearCookie: true };
  }
  if (Date.now() - Date.parse(row.last_seen_at) > 5 * 60 * 1000) {
    await env.DB.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE token_hash = ?").bind(now, tokenHash).run();
  }
  return { user: sessionUser(row), clearCookie: false };
}

async function rateKey(kind: "user" | "source", value: string): Promise<string> {
  return sha256(`${kind}:${value}`);
}

async function retryAfter(env: Env, keyHash: string): Promise<number> {
  const row = await env.DB.prepare("SELECT locked_until FROM auth_rate_limits WHERE key_hash = ?")
    .bind(keyHash)
    .first<{ locked_until: number }>();
  return row && row.locked_until > Math.floor(Date.now() / 1000) ? row.locked_until - Math.floor(Date.now() / 1000) : 0;
}

async function recordLoginFailure(env: Env, keyHash: string, maximum: number): Promise<void> {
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

async function pruneRateLimits(env: Env): Promise<void> {
  const cutoff = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
  await env.DB.prepare(
    `DELETE FROM auth_rate_limits
     WHERE key_hash IN (SELECT key_hash FROM auth_rate_limits WHERE updated_at < ? ORDER BY updated_at LIMIT 20)`,
  )
    .bind(cutoff)
    .run();
}

async function handleHealth(env: Env): Promise<Response> {
  let d1 = "ok";
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
  } catch {
    d1 = "unavailable";
  }
  let credentials = env.CREDENTIAL_PEPPER && env.CREDENTIAL_PEPPER.length >= 32 ? "ok" : "unavailable";
  const ok = d1 === "ok" && credentials === "ok";
  return jsonResponse(
    {
      ok,
      release: env.RELEASE || "b8.2-staging",
      dependencies: { assets: "ok", d1, credentials },
    },
    ok ? 200 : 503,
  );
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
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
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
         VALUES (?, ?, 'login_failed', 'credential', '', '{"reason":"invalid_credentials"}', ?)`,
      ).bind(crypto.randomUUID(), row?.id || null, new Date().toISOString()),
    ]);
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
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'login_succeeded', 'session', '', '{}', ?)`,
    ).bind(crypto.randomUUID(), row.id, nowIso),
    env.DB.prepare("DELETE FROM auth_rate_limits WHERE key_hash = ?").bind(userKey),
  ]);
  await pruneRateLimits(env);
  return jsonResponse({ ok: true, user: userPayload(row) }, 200, { "Set-Cookie": sessionCookie(token) });
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  const token = cookieToken(request);
  if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  }
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}

async function requireUser(request: Request, env: Env, allowed: Set<Role>): Promise<{ user: SessionUser | null; response?: Response }> {
  const session = await currentUser(request, env);
  if (!session.user || !allowed.has(session.user.role)) {
    const response = forbidden();
    if (session.clearCookie) response.headers.append("Set-Cookie", clearSessionCookie());
    return { user: null, response };
  }
  return { user: session.user };
}

function configPayload(user: SessionUser) {
  return {
    user: userPayload(user as unknown as UserRow),
    capabilities: user.capabilities,
    leadFile: "Cloud workflow begins in B8.3",
    defaultSheet: "",
    sheets: [],
    recordingsDir: "",
    exportsDir: "",
    transcriptsDir: "",
    ffmpeg: "",
    openpyxl: false,
    stage: "B8.2",
  };
}

async function listUsers(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    "SELECT id, username, email, display_name, role, status, created_at, updated_at FROM users ORDER BY display_name COLLATE NOCASE",
  ).all<UserRow>();
  return jsonResponse({ users: (result.results || []).map(userPayload) });
}

async function activeOwnerGuard(env: Env, existing: UserRow, role: Role, status: UserStatus): Promise<boolean> {
  if (existing.role !== "owner" || existing.status !== "active" || (role === "owner" && status === "active")) return true;
  const owners = await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'owner' AND status = 'active'")
    .first<{ count: number }>();
  return Number(owners?.count || 0) > 1;
}

async function handleUsers(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  if (request.method === "GET") return listUsers(env);
  const payload = await readJson(request);
  if (!payload || "password" in payload) {
    return jsonResponse({ error: "Passwords are generated only for create or reset.", code: "invalid_request" }, 400);
  }
  const action = String(payload.action || "").trim().toLowerCase();
  if (!new Set(["create", "update", "reset"]).has(action)) {
    return jsonResponse({ error: "action must be create, update, or reset.", code: "invalid_request" }, 400);
  }

  if (action === "create") {
    const username = normalizeUsername(payload.username);
    const role = normalizeRole(payload.role);
    const status = normalizeStatus(payload.status);
    if (!username || !role || !status) return jsonResponse({ error: "Invalid user fields.", code: "invalid_request" }, 400);
    const email = normalizeEmail(payload.email, username);
    if (!email) return jsonResponse({ error: "Optional email labels must use the reserved .test domain.", code: "invalid_request" }, 400);
    const duplicate = await env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE")
      .bind(username, email)
      .first<{ id: string }>();
    if (duplicate) return jsonResponse({ error: "That username or email label is already in use.", code: "conflict" }, 400);
    const displayName = String(payload.displayName || payload.display_name || username).trim().slice(0, 80) || username;
    const password = randomToken(24);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (id, email, display_name, role, status, created_at, updated_at, username, credential_verifier)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, email, displayName, role, status, now, now, username, await createCredentialVerifier(password, env)),
      env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
         VALUES (?, ?, 'user_created', 'user', ?, ?, ?)`,
      ).bind(crypto.randomUUID(), actor.id, id, JSON.stringify({ role }), now),
    ]);
    const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
    return jsonResponse({ ok: true, user: userPayload(row as UserRow), oneTimePassword: password });
  }

  const id = String(payload.id || "").trim();
  const existing = id ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>() : null;
  if (!existing) return jsonResponse({ error: "User was not found.", code: "not_found" }, 404);

  if (action === "reset") {
    const password = randomToken(24);
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET credential_verifier = ?, updated_at = ? WHERE id = ?")
        .bind(await createCredentialVerifier(password, env), now, id),
      env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(id),
      env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
         VALUES (?, ?, 'user_password_reset', 'user', ?, '{}', ?)`,
      ).bind(crypto.randomUUID(), actor.id, id, now),
    ]);
    const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
    return jsonResponse({ ok: true, user: userPayload(row as UserRow), oneTimePassword: password });
  }

  const username = payload.username === undefined ? existing.username : normalizeUsername(payload.username);
  const role = normalizeRole(payload.role, existing.role);
  const status = normalizeStatus(payload.status, existing.status);
  const email = payload.email === undefined ? existing.email : normalizeEmail(payload.email, username || existing.username);
  if (!username || !role || !status || !email) return jsonResponse({ error: "Invalid user fields.", code: "invalid_request" }, 400);
  if (!(await activeOwnerGuard(env, existing, role, status))) {
    return jsonResponse({ error: "At least one active owner must remain.", code: "invalid_request" }, 400);
  }
  const duplicate = await env.DB.prepare(
    "SELECT id FROM users WHERE id <> ? AND (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)",
  )
    .bind(id, username, email)
    .first<{ id: string }>();
  if (duplicate) return jsonResponse({ error: "That username or email label is already in use.", code: "conflict" }, 400);
  const displayName = String(payload.displayName || payload.display_name || existing.display_name).trim().slice(0, 80) || username;
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(
      "UPDATE users SET username = ?, email = ?, display_name = ?, role = ?, status = ?, updated_at = ? WHERE id = ?",
    ).bind(username, email, displayName, role, status, now, id),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'user_updated', 'user', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), actor.id, id, JSON.stringify({ role, status }), now),
  ];
  if (existing.role !== role || existing.status !== status) statements.push(env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(id));
  await env.DB.batch(statements);
  const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
  return jsonResponse({ ok: true, user: userPayload(row as UserRow) });
}

async function servePage(request: Request, env: Env, pagePath: string): Promise<Response> {
  if (pagePath === "/login") {
    const session = await currentUser(request, env);
    if (session.user) return new Response(null, { status: 303, headers: { Location: "/", "X-VoiceCake-Worker": "b8" } });
    const response = await env.ASSETS.fetch(new Request(new URL("/login.html", request.url), request));
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-VoiceCake-Worker", "b8");
    if (session.clearCookie) headers.append("Set-Cookie", clearSessionCookie());
    return new Response(response.body, { status: response.status, headers });
  }

  const roles = pageRoles.get(pagePath);
  if (!roles) return jsonResponse({ error: "Not found.", code: "not_found" }, 404);
  const auth = await requireUser(request, env, roles);
  if (!auth.user) {
    if (auth.response?.status === 403 && !cookieToken(request)) {
      return new Response(null, { status: 303, headers: { Location: "/login", "X-VoiceCake-Worker": "b8" } });
    }
    return auth.response as Response;
  }
  const asset = pageAssets.get(pagePath) as string;
  const response = await env.ASSETS.fetch(new Request(new URL(`/${asset}`, request.url), request));
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-VoiceCake-Worker", "b8");
  return new Response(response.body, { status: response.status, headers });
}

async function handleProtectedApi(request: Request, env: Env, path: string): Promise<Response> {
  const routeKey = `${request.method} ${path}`;
  const roles = protectedRouteRoles.get(routeKey);
  if (!roles) return jsonResponse({ error: "Not found.", code: "not_found" }, 404);
  const auth = await requireUser(request, env, roles);
  if (!auth.user) return auth.response as Response;
  if (!IMPLEMENTED_PROTECTED_ROUTES.has(routeKey)) return notImplemented();
  if (routeKey === "GET /api/config") return jsonResponse(configPayload(auth.user));
  if (routeKey === "GET /api/users" || routeKey === "POST /api/users") return handleUsers(request, env, auth.user);
  return notImplemented();
}

async function fetchHandler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "GET" && path === "/api/health") return handleHealth(env);
  if (request.method === "POST" && path === "/api/login") return handleLogin(request, env);
  if (request.method === "POST" && path === "/api/logout") return handleLogout(request, env);
  if (request.method === "GET" && path === "/api/session") {
    const auth = await requireUser(request, env, new Set<Role>(["owner", "manager", "setter"]));
    return auth.user
      ? jsonResponse({ user: userPayload(auth.user as unknown as UserRow), capabilities: auth.user.capabilities })
      : (auth.response as Response);
  }
  if (path.startsWith("/api/")) return handleProtectedApi(request, env, path);
  const pagePath = request.method === "GET" ? normalizePagePath(path) : null;
  if (pagePath) return servePage(request, env, pagePath);
  return jsonResponse({ error: "Not found.", code: "not_found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await fetchHandler(request, env);
    } catch {
      return jsonResponse({ error: "Request failed.", code: "internal_error", requestId: crypto.randomUUID() }, 500);
    }
  },
};
