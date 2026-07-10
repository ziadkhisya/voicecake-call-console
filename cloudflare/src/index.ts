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
  "GET /api/campaign-detail",
  "GET /api/campaign-leads",
  "GET /api/campaign-options",
  "GET /api/campaign-setters",
  "GET /api/campaigns",
  "GET /api/export/console",
  "GET /api/export/leads.csv",
  "GET /api/export/logs.csv",
  "GET /api/export/updated.xlsx",
  "GET /api/kpi-options",
  "GET /api/kpis",
  "GET /api/lead-detail",
  "GET /api/lead-history",
  "GET /api/leads",
  "GET /api/leads-dashboard",
  "GET /api/logs",
  "GET /api/state",
  "POST /api/campaign-assignment",
  "POST /api/campaign-preview",
  "POST /api/campaign-status",
  "POST /api/campaigns",
  "POST /api/lead-annotation",
  "POST /api/lead-followup",
  "POST /api/lead-reset",
  "POST /api/log-review",
  "POST /api/logs",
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
      error: "This API is not available until B8.4.",
      code: "not_implemented",
      stage: "B8.4",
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
    leadFile: "Cloud D1 workflow",
    defaultSheet: "",
    sheets: [],
    recordingsDir: "",
    exportsDir: "",
    transcriptsDir: "",
    ffmpeg: "",
    openpyxl: false,
    stage: "B8.3",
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

type WorkflowRow = Record<string, unknown>;

function text(value: unknown, maximum = 4000): string {
  return String(value ?? "").trim().slice(0, maximum);
}

function count(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function jsonObject(value: unknown): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text(value, 20_000) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function jsonArray(value: unknown): unknown[] {
  try {
    const parsed = JSON.parse(text(value, 20_000) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function day(value = new Date().toISOString()): string {
  return value.slice(0, 10);
}

function statusPayload(row: WorkflowRow | null) {
  if (!row) return {};
  return {
    attempts: count(row.attempts),
    lastOutcome: text(row.last_outcome),
    lastOutcomeLabel: text(row.last_outcome_label),
    lastCalledAt: text(row.last_called_at),
    callbackAt: text(row.callback_at),
    callbackTimezone: text(row.callback_timezone),
    meetingAt: text(row.meeting_at),
    notes: text(row.notes),
    terminal: Boolean(count(row.terminal)),
  };
}

function leadPayload(row: WorkflowRow) {
  const status = statusPayload(row);
  const annotation = {
    tags: jsonArray(row.tags_json),
    priority: text(row.priority),
    nextAction: text(row.next_action),
    nextActionAt: text(row.next_action_at),
    notes: text(row.annotation_notes),
  };
  return {
    id: text(row.lead_id),
    sheetName: text(row.sheet_name),
    rowNumber: count(row.row_number),
    businessName: text(row.business_name),
    phone: text(row.phone),
    phoneDial: text(row.phone),
    decisionMakerName: text(row.decision_maker_name),
    decisionMakerRole: text(row.decision_maker_role),
    decisionMakers: jsonArray(row.decision_makers_json),
    phoneType: text(row.phone_type),
    priorityScore: count(row.priority_score),
    ...status,
    ...annotation,
  };
}

function logPayload(row: WorkflowRow) {
  return {
    id: text(row.id),
    createdAt: text(row.created_at),
    leadId: text(row.lead_id),
    sheetName: text(row.sheet_name),
    rowNumber: count(row.row_number),
    businessName: text(row.business_name),
    category: text(row.category),
    address: text(row.address),
    phone: text(row.phone),
    decisionMakerName: text(row.decision_maker_name),
    decisionMakerRole: text(row.decision_maker_role),
    decisionMakers: jsonArray(row.decision_makers_json),
    website: text(row.website),
    googleRating: text(row.google_rating),
    googleMapsUrl: text(row.google_maps_url),
    outcome: text(row.outcome),
    outcomeLabel: text(row.outcome_label) || text(row.outcome),
    notes: text(row.notes),
    callbackAt: text(row.callback_at),
    callbackTimezone: text(row.callback_timezone),
    meetingAt: text(row.meeting_at),
    durationSec: count(row.duration_sec),
    campaignId: text(row.campaign_id),
    setterUserId: text(row.setter_user_id),
    qaStatus: text(row.qa_status),
    qaNotes: text(row.qa_notes),
  };
}

function campaignPayload(row: WorkflowRow, progress: Record<string, number>) {
  return {
    id: text(row.id),
    name: text(row.name),
    status: text(row.status),
    startDate: text(row.start_date),
    endDate: text(row.end_date),
    dailyTarget: count(row.daily_target),
    totalTarget: count(row.total_target),
    filters: jsonObject(row.filters_json),
    selectedCount: count(row.selected_count),
    assignedUserId: text(row.assigned_user_id),
    progress,
  };
}

async function campaignProgress(env: Env, row: WorkflowRow): Promise<Record<string, number>> {
  const campaignId = text(row.id);
  const aggregate = await env.DB.prepare(
    `SELECT COALESCE(SUM(call_count), 0) AS total_calls,
            COALESCE(SUM(response_count), 0) AS responses,
            COALESCE(SUM(booked_count), 0) AS booked,
            COALESCE(SUM(callback_count), 0) AS callbacks,
            COALESCE(SUM(CASE WHEN day = ? THEN call_count ELSE 0 END), 0) AS today_calls
     FROM daily_kpi_aggregates WHERE campaign_id = ?`,
  ).bind(day(), campaignId).first<WorkflowRow>();
  const unique = await env.DB.prepare("SELECT COUNT(DISTINCT lead_id) AS count FROM call_logs WHERE campaign_id = ?")
    .bind(campaignId).first<WorkflowRow>();
  const total = count(aggregate?.total_calls);
  const dailyTarget = count(row.daily_target);
  const selected = count(row.selected_count);
  return {
    totalCalls: total,
    uniqueCalled: count(unique?.count),
    todayCalls: count(aggregate?.today_calls),
    dailyTarget,
    todayRemaining: Math.max(0, dailyTarget - count(aggregate?.today_calls)),
    remainingLeads: Math.max(0, selected - count(unique?.count)),
    responses: count(aggregate?.responses),
    booked: count(aggregate?.booked),
    callbacks: count(aggregate?.callbacks),
    callbacksCompleted: 0,
  };
}

async function accessibleCampaign(env: Env, user: SessionUser, campaignId: string): Promise<WorkflowRow | null> {
  if (!campaignId) return null;
  if (user.role === "setter") {
    return env.DB.prepare("SELECT * FROM campaigns WHERE id = ? AND assigned_user_id = ?")
      .bind(campaignId, user.id).first<WorkflowRow>();
  }
  return env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
}

async function accessibleLead(
  env: Env, user: SessionUser, leadId: string, campaignId = "",
): Promise<(WorkflowRow & { campaign_id: string }) | null> {
  if (!leadId) return null;
  const base = `SELECT cl.* FROM campaign_leads cl JOIN campaigns c ON c.id = cl.campaign_id
                WHERE cl.lead_id = ?`;
  if (user.role === "setter") {
    return env.DB.prepare(`${base} AND c.assigned_user_id = ?${campaignId ? " AND cl.campaign_id = ?" : ""} LIMIT 1`)
      .bind(leadId, user.id, ...(campaignId ? [campaignId] : [])).first<WorkflowRow & { campaign_id: string }>();
  }
  return env.DB.prepare(`${base}${campaignId ? " AND cl.campaign_id = ?" : ""} LIMIT 1`)
    .bind(leadId, ...(campaignId ? [campaignId] : [])).first<WorkflowRow & { campaign_id: string }>();
}

async function listCampaigns(env: Env, user: SessionUser): Promise<WorkflowRow[]> {
  const result = user.role === "setter"
    ? await env.DB.prepare("SELECT * FROM campaigns WHERE assigned_user_id = ? ORDER BY start_date DESC, name COLLATE NOCASE")
      .bind(user.id).all<WorkflowRow>()
    : await env.DB.prepare("SELECT * FROM campaigns ORDER BY start_date DESC, name COLLATE NOCASE").all<WorkflowRow>();
  return result.results || [];
}

async function campaignListPayload(env: Env, user: SessionUser) {
  const rows = await listCampaigns(env, user);
  const campaigns = await Promise.all(rows.map(async (row) => campaignPayload(row, await campaignProgress(env, row))));
  return { campaigns, activeCampaignId: campaigns.find((item) => item.status === "active")?.id || "" };
}

async function campaignLeadRows(env: Env, campaignId: string): Promise<WorkflowRow[]> {
  const result = await env.DB.prepare(
    `SELECT cl.*, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at,
            ls.callback_timezone, ls.meeting_at, ls.notes, ls.terminal, la.tags_json, la.priority,
            la.next_action, la.next_action_at, la.notes AS annotation_notes
     FROM campaign_leads cl
     LEFT JOIN lead_status ls ON ls.lead_id = cl.lead_id
     LEFT JOIN lead_annotations la ON la.lead_id = cl.lead_id
     WHERE cl.campaign_id = ? ORDER BY cl.position, cl.lead_id`,
  ).bind(campaignId).all<WorkflowRow>();
  return result.results || [];
}

async function campaignDetail(env: Env, user: SessionUser, campaignId: string): Promise<Response> {
  const campaign = await accessibleCampaign(env, user, campaignId);
  if (!campaign) return user.role === "setter" ? forbidden() : jsonResponse({ error: "Campaign was not found.", code: "not_found" }, 404);
  const detail = campaignPayload(campaign, await campaignProgress(env, campaign));
  const leads = (await campaignLeadRows(env, campaignId)).map(leadPayload);
  return jsonResponse({ campaign: detail, leads, leadState: Object.fromEntries(leads.map((lead) => [lead.id, lead])) });
}

async function listLogs(env: Env, user: SessionUser, limit = 500): Promise<WorkflowRow[]> {
  const sql = `SELECT l.*, r.qa_status, r.qa_notes FROM call_logs l LEFT JOIN log_reviews r ON r.log_id = l.id`;
  const result = user.role === "setter"
    ? await env.DB.prepare(`${sql} WHERE l.setter_user_id = ? ORDER BY l.created_at DESC LIMIT ?`).bind(user.id, limit).all<WorkflowRow>()
    : await env.DB.prepare(`${sql} ORDER BY l.created_at DESC LIMIT ?`).bind(limit).all<WorkflowRow>();
  return result.results || [];
}

async function leadStatePayload(env: Env, user: SessionUser): Promise<Record<string, unknown>> {
  const result = user.role === "setter"
    ? await env.DB.prepare(
      `SELECT ls.* FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
       JOIN lead_status ls ON ls.lead_id = cl.lead_id WHERE c.assigned_user_id = ? ORDER BY ls.updated_at DESC LIMIT 1000`,
    ).bind(user.id).all<WorkflowRow>()
    : await env.DB.prepare("SELECT * FROM lead_status ORDER BY updated_at DESC LIMIT 1000").all<WorkflowRow>();
  return Object.fromEntries((result.results || []).map((row) => [text(row.lead_id), statusPayload(row)]));
}

async function logsPayload(env: Env, user: SessionUser) {
  const logs = (await listLogs(env, user)).map(logPayload);
  return { logs, leadState: await leadStatePayload(env, user), leadAnnotations: {}, outcomes: {} };
}

function outcomeStats(outcome: string) {
  const key = outcome.toLowerCase();
  const response = !new Set(["", "skipped", "no_answer", "voicemail", "busy", "wrong_number"]).has(key) ? 1 : 0;
  return {
    response,
    dm: new Set(["decision_maker", "pitched", "resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    pitched: new Set(["pitched", "resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    resonated: new Set(["resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    booked: new Set(["booked", "meeting_booked"]).has(key) ? 1 : 0,
    callback: key === "callback" ? 1 : 0,
  };
}

function isTerminal(outcome: string): number {
  return new Set(["booked", "meeting_booked", "dnc", "not_interested", "wrong_number", "closed"]).has(outcome.toLowerCase()) ? 1 : 0;
}

async function handleLogCreate(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.campaignId, 100);
  const leadId = text(payload?.leadId, 100);
  const outcome = text(payload?.outcome, 80).toLowerCase();
  if (!payload || !campaignId || !leadId || !outcome) return jsonResponse({ error: "campaignId, leadId, and outcome are required.", code: "invalid_request" }, 400);
  const lead = await accessibleLead(env, user, leadId, campaignId);
  if (!lead) return forbidden();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const duration = Math.max(0, Math.min(86_400, count(payload.durationSec)));
  const stats = outcomeStats(outcome);
  const previous = await env.DB.prepare("SELECT attempts FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  const attempts = count(previous?.attempts) + (outcome === "skipped" ? 0 : 1);
  const statement: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO call_logs (id, created_at, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name,
       decision_maker_role, decision_makers_json, outcome, outcome_label, notes, callback_at, callback_timezone, meeting_at,
       duration_sec, campaign_id, metadata_json, setter_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`,
    ).bind(id, now, leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone),
      text(lead.decision_maker_name), text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", outcome,
      outcome, text(payload.notes), text(payload.callbackAt), text(payload.callbackTimezone), text(payload.meetingAt), duration, campaignId, user.id),
    env.DB.prepare(
      `INSERT INTO lead_status (lead_id, sheet_name, row_number, business_name, phone, decision_maker_name, decision_maker_role,
       decision_makers_json, attempts, last_outcome, last_outcome_label, last_called_at, callback_at, callback_timezone,
       meeting_at, notes, terminal, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(lead_id) DO UPDATE SET attempts=excluded.attempts, last_outcome=excluded.last_outcome,
       last_outcome_label=excluded.last_outcome_label, last_called_at=excluded.last_called_at, callback_at=excluded.callback_at,
       callback_timezone=excluded.callback_timezone, meeting_at=excluded.meeting_at, notes=excluded.notes,
       terminal=excluded.terminal, updated_at=excluded.updated_at`,
    ).bind(leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone), text(lead.decision_maker_name),
      text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", attempts, outcome, outcome, now,
      text(payload.callbackAt), text(payload.callbackTimezone), text(payload.meetingAt), text(payload.notes), isTerminal(outcome), now),
    env.DB.prepare(
      `INSERT INTO daily_kpi_aggregates (day, campaign_id, setter_user_id, outcome, call_count, duration_sec, response_count,
       dm_reached_count, pitched_count, resonated_count, booked_count, callback_count)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day, campaign_id, setter_user_id, outcome) DO UPDATE SET call_count=call_count + 1,
       duration_sec=duration_sec + excluded.duration_sec, response_count=response_count + excluded.response_count,
       dm_reached_count=dm_reached_count + excluded.dm_reached_count, pitched_count=pitched_count + excluded.pitched_count,
       resonated_count=resonated_count + excluded.resonated_count, booked_count=booked_count + excluded.booked_count,
       callback_count=callback_count + excluded.callback_count`,
    ).bind(day(now), campaignId, user.id, outcome, duration, stats.response, stats.dm, stats.pitched, stats.resonated, stats.booked, stats.callback),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'call_logged', 'lead', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), user.id, leadId, JSON.stringify({ campaignId, outcome }), now),
  ];
  await env.DB.batch(statement);
  const status = await env.DB.prepare("SELECT * FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  const log = await env.DB.prepare("SELECT * FROM call_logs WHERE id = ?").bind(id).first<WorkflowRow>();
  const campaign = await accessibleCampaign(env, user, campaignId);
  const progress = campaign ? await campaignProgress(env, campaign) : {};
  const scoped = await logsPayload(env, user);
  return jsonResponse({ ok: true, log: logPayload(log as WorkflowRow), lead: { ...leadPayload(lead), ...statusPayload(status) }, state: scoped,
    campaignProgress: progress, kpiDelta: { calls: 1, ...stats }, nextWork: null });
}

async function handleFollowup(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  const lead = await accessibleLead(env, user, leadId, text(payload?.campaignId, 100));
  if (!payload || !lead) return forbidden();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO lead_status (lead_id, sheet_name, row_number, business_name, phone, decision_maker_name, decision_maker_role,
     decision_makers_json, callback_at, callback_timezone, meeting_at, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_id) DO UPDATE SET callback_at=excluded.callback_at, callback_timezone=excluded.callback_timezone,
     meeting_at=excluded.meeting_at, notes=CASE WHEN ? THEN excluded.notes ELSE lead_status.notes END, updated_at=excluded.updated_at`,
  ).bind(leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone), text(lead.decision_maker_name),
    text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", text(payload.callbackAt), text(payload.callbackTimezone),
    text(payload.meetingAt), text(payload.notes), now, payload.updateNotes ? 1 : 0).run();
  const status = await env.DB.prepare("SELECT * FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  return jsonResponse({ ok: true, lead: { ...leadPayload(lead), ...statusPayload(status) }, state: await logsPayload(env, user) });
}

async function campaignOptions(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT sheet_name, COUNT(*) AS count FROM campaign_leads WHERE sheet_name <> '' GROUP BY sheet_name ORDER BY sheet_name LIMIT 200`,
  ).all<WorkflowRow>();
  const phoneTypes = await env.DB.prepare(
    `SELECT phone_type AS name, COUNT(*) AS count FROM campaign_leads WHERE phone_type <> '' GROUP BY phone_type ORDER BY phone_type LIMIT 100`,
  ).all<WorkflowRow>();
  return jsonResponse({
    sheets: (rows.results || []).map((row) => ({ name: text(row.sheet_name), count: count(row.count) })),
    categories: [],
    phoneTypes: (phoneTypes.results || []).map((row) => ({ name: text(row.name), count: count(row.count) })),
    leadTypes: [],
  });
}

async function campaignSetters(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT id, display_name, email FROM users WHERE role = 'setter' AND status = 'active' ORDER BY display_name COLLATE NOCASE",
  ).all<WorkflowRow>();
  return jsonResponse({ setters: (rows.results || []).map((row) => ({ id: text(row.id), displayName: text(row.display_name), email: text(row.email) })) });
}

async function handleCampaignAssignment(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.campaignId, 100);
  const setterId = text(payload?.setterUserId, 100);
  const campaign = campaignId && await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  const setter = setterId && await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'setter' AND status = 'active'").bind(setterId).first<WorkflowRow>();
  if (!payload || !campaign || !setter) return jsonResponse({ error: "Active setter and campaign are required.", code: "invalid_request" }, 400);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE campaigns SET assigned_user_id = ?, updated_at = ? WHERE id = ?").bind(setterId, now, campaignId),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'campaign_assigned', 'campaign', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), actor.id, campaignId, JSON.stringify({ setterUserId: setterId }), now),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(updated as WorkflowRow, await campaignProgress(env, updated as WorkflowRow)) });
}

async function handleCampaignStatus(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.id || payload?.campaignId, 100);
  const status = text(payload?.status, 32).toLowerCase();
  if (!payload || !campaignId || !new Set(["active", "paused", "completed", "archived"]).has(status)) {
    return jsonResponse({ error: "Valid campaign status is required.", code: "invalid_request" }, 400);
  }
  const existing = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  if (!existing) return jsonResponse({ error: "Campaign was not found.", code: "not_found" }, 404);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?").bind(status, now, campaignId),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'campaign_status_changed', 'campaign', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), actor.id, campaignId, JSON.stringify({ status }), now),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(updated as WorkflowRow, await campaignProgress(env, updated as WorkflowRow)) });
}

async function handleCampaignPreview(request: Request, env: Env): Promise<Response> {
  const payload = await readJson(request);
  if (!payload) return jsonResponse({ error: "Campaign payload is required.", code: "invalid_request" }, 400);
  const filters = jsonObject(payload.filters);
  const sheets = Array.isArray(filters.sheets) ? filters.sheets.map((item) => text(item, 160)).filter(Boolean).slice(0, 20) : [];
  const statement = sheets.length
    ? env.DB.prepare(`SELECT * FROM campaign_leads WHERE sheet_name IN (${sheets.map(() => "?").join(",")}) ORDER BY priority_score DESC, position LIMIT 50`).bind(...sheets)
    : env.DB.prepare("SELECT * FROM campaign_leads ORDER BY priority_score DESC, position LIMIT 50");
  const rows = (await statement.all<WorkflowRow>()).results || [];
  const dailyTarget = Math.max(0, count(payload.dailyTarget));
  const totalTarget = Math.max(0, count(payload.totalTarget));
  return jsonResponse({
    campaign: { name: text(payload.name, 120), dailyTarget, totalTarget, days: 1, filters },
    availableCount: rows.length,
    selectedCount: totalTarget ? Math.min(totalTarget, rows.length) : rows.length,
    inLimit: !totalTarget || rows.length >= totalTarget,
    shortfall: Math.max(0, totalTarget - rows.length),
    sample: rows.slice(0, 10).map(leadPayload),
  });
}

async function handleCampaignCreate(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const name = text(payload?.name, 120);
  if (!payload || !name) return jsonResponse({ error: "Campaign name is required.", code: "invalid_request" }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const leadIds = Array.isArray(payload.leadIds) ? payload.leadIds.map((item) => text(item, 100)).filter(Boolean).slice(0, 1000) : [];
  await env.DB.prepare(
    `INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, filters_json, selected_count, created_at, updated_at)
     VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, name, text(payload.startDate, 20) || day(now), text(payload.endDate, 20) || day(now), Math.max(0, count(payload.dailyTarget)),
    Math.max(0, count(payload.totalTarget)), JSON.stringify(jsonObject(payload.filters)), leadIds.length, now, now).run();
  if (leadIds.length) {
    const source = await env.DB.prepare(`SELECT * FROM campaign_leads WHERE lead_id IN (${leadIds.map(() => "?").join(",")}) LIMIT 1000`).bind(...leadIds).all<WorkflowRow>();
    const statements = (source.results || []).map((lead, position) => env.DB.prepare(
      `INSERT OR IGNORE INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name,
       decision_maker_role, decision_makers_json, phone_type, priority_score, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, text(lead.lead_id), text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone),
      text(lead.decision_maker_name), text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", text(lead.phone_type),
      count(lead.priority_score), position, now));
    if (statements.length) await env.DB.batch(statements);
  }
  await env.DB.prepare(
    `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
     VALUES (?, ?, 'campaign_created', 'campaign', ?, '{}', ?)`,
  ).bind(crypto.randomUUID(), actor.id, id, now).run();
  const campaign = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(campaign as WorkflowRow, await campaignProgress(env, campaign as WorkflowRow)) });
}

async function handleAnnotation(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  if (!payload || !leadId || !(await accessibleLead(env, actor, leadId, text(payload.campaignId, 100)))) return forbidden();
  const now = new Date().toISOString();
  const tags = Array.isArray(payload.tags) ? payload.tags.map((item) => text(item, 80)).filter(Boolean).slice(0, 30) : [];
  await env.DB.prepare(
    `INSERT INTO lead_annotations (lead_id, tags_json, priority, next_action, next_action_at, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_id) DO UPDATE SET tags_json=excluded.tags_json, priority=excluded.priority, next_action=excluded.next_action,
     next_action_at=excluded.next_action_at, notes=excluded.notes, updated_at=excluded.updated_at`,
  ).bind(leadId, JSON.stringify(tags), text(payload.priority, 80), text(payload.nextAction, 120), text(payload.nextActionAt, 40), text(payload.notes), now).run();
  return jsonResponse({ ok: true, annotation: { leadId, tags, priority: text(payload.priority, 80), nextAction: text(payload.nextAction, 120), notes: text(payload.notes) } });
}

async function handleLeadReset(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  if (!payload || !leadId || !(await accessibleLead(env, actor, leadId, text(payload.campaignId, 100)))) return jsonResponse({ error: "Lead was not found.", code: "not_found" }, 404);
  await env.DB.prepare(
    `UPDATE lead_status SET attempts = 0, last_outcome = '', last_outcome_label = '', last_called_at = '', callback_at = '',
     callback_timezone = '', meeting_at = '', terminal = 0, updated_at = ? WHERE lead_id = ?`,
  ).bind(new Date().toISOString(), leadId).run();
  return jsonResponse({ ok: true, state: await leadStatePayload(env, actor) });
}

async function handleLogReview(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const logId = text(payload?.logId, 100);
  const log = logId && await env.DB.prepare("SELECT id FROM call_logs WHERE id = ?").bind(logId).first<WorkflowRow>();
  if (!payload || !log) return jsonResponse({ error: "Log was not found.", code: "not_found" }, 404);
  const review = { qaStatus: text(payload.qaStatus, 80), qaNotes: text(payload.qaNotes) };
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO log_reviews (log_id, qa_status, qa_notes, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(log_id) DO UPDATE SET qa_status=excluded.qa_status, qa_notes=excluded.qa_notes, updated_at=excluded.updated_at`,
    ).bind(logId, review.qaStatus, review.qaNotes, now),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'log_reviewed', 'call_log', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), actor.id, logId, JSON.stringify({ qaStatus: review.qaStatus }), now),
  ]);
  return jsonResponse({ ok: true, review });
}

async function kpiOptions(env: Env, user: SessionUser): Promise<Response> {
  const campaigns = await campaignListPayload(env, user);
  const setters = user.role === "setter" ? [] : (await env.DB.prepare(
    "SELECT id, display_name FROM users WHERE role = 'setter' AND status = 'active' ORDER BY display_name COLLATE NOCASE",
  ).all<WorkflowRow>()).results || [];
  const sheets = user.role === "setter"
    ? (await env.DB.prepare(
      `SELECT DISTINCT cl.sheet_name AS name FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
       WHERE c.assigned_user_id = ? AND cl.sheet_name <> '' ORDER BY cl.sheet_name LIMIT 200`,
    ).bind(user.id).all<WorkflowRow>()).results || []
    : (await env.DB.prepare("SELECT DISTINCT sheet_name AS name FROM campaign_leads WHERE sheet_name <> '' ORDER BY sheet_name LIMIT 200").all<WorkflowRow>()).results || [];
  return jsonResponse({
    campaigns: campaigns.campaigns.map((item) => ({ id: item.id, name: item.name, selectedCount: item.selectedCount })),
    setters: setters.map((row) => ({ id: text(row.id), name: text(row.display_name) })),
    sheets: sheets.map((row) => text(row.name)), categories: [], phoneTypes: [],
  });
}

function kpiRange(url: URL) {
  const today = day();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") || "") ? url.searchParams.get("from") as string : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("to") || "") ? url.searchParams.get("to") as string : today;
  return from <= to ? { from, to } : { from: to, to: from };
}

interface KpiSummary {
  totalCalls: number;
  responses: number;
  dmReached: number;
  pitched: number;
  resonated: number;
  booked: number;
  callbacks: number;
  durationSec: number;
}

function aggregateSummary(rows: WorkflowRow[]): KpiSummary {
  return rows.reduce<KpiSummary>((summary, row) => {
    summary.totalCalls += count(row.calls); summary.responses += count(row.responses); summary.dmReached += count(row.dm);
    summary.pitched += count(row.pitched); summary.resonated += count(row.resonated); summary.booked += count(row.booked);
    summary.callbacks += count(row.callbacks); summary.durationSec += count(row.duration);
    return summary;
  }, { totalCalls: 0, responses: 0, dmReached: 0, pitched: 0, resonated: 0, booked: 0, callbacks: 0, durationSec: 0 });
}

function percentage(numerator: number, denominator: number): number {
  return denominator ? Math.round((numerator / denominator) * 1000) / 10 : 0;
}

async function kpis(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const range = kpiRange(url);
  const values: unknown[] = [range.from, range.to];
  const clauses = ["day >= ?", "day <= ?"];
  const campaignId = text(url.searchParams.get("campaignId"), 100);
  const requestedSetter = text(url.searchParams.get("setterUserId"), 100);
  if (campaignId) { clauses.push("campaign_id = ?"); values.push(campaignId); }
  if (user.role === "setter") { clauses.push("setter_user_id = ?"); values.push(user.id); }
  else if (requestedSetter) { clauses.push("setter_user_id = ?"); values.push(requestedSetter); }
  const where = clauses.join(" AND ");
  const base = `SELECT day, campaign_id, setter_user_id, outcome, SUM(call_count) AS calls, SUM(duration_sec) AS duration,
    SUM(response_count) AS responses, SUM(dm_reached_count) AS dm, SUM(pitched_count) AS pitched,
    SUM(resonated_count) AS resonated, SUM(booked_count) AS booked, SUM(callback_count) AS callbacks
    FROM daily_kpi_aggregates WHERE ${where}`;
  const rows = (await env.DB.prepare(`${base} GROUP BY day, campaign_id, setter_user_id, outcome ORDER BY day`).bind(...values).all<WorkflowRow>()).results || [];
  const summary = aggregateSummary(rows);
  const byDay = new Map<string, WorkflowRow[]>();
  for (const row of rows) byDay.set(text(row.day), [...(byDay.get(text(row.day)) || []), row]);
  const trend = [...byDay].map(([label, items]) => {
    const totals = aggregateSummary(items);
    return { label, calls: totals.totalCalls, responseRate: percentage(totals.responses, totals.totalCalls),
      pitchRate: percentage(totals.pitched, totals.totalCalls), bookingRateFromPitched: percentage(totals.booked, totals.pitched) };
  });
  const grouped = (key: "campaign_id" | "setter_user_id") => {
    const map = new Map<string, WorkflowRow[]>();
    for (const row of rows) map.set(text(row[key]), [...(map.get(text(row[key])) || []), row]);
    return [...map].map(([id, items]) => {
      const totals = aggregateSummary(items);
      return { id, name: id, calls: totals.totalCalls, dmReached: totals.dmReached, pitched: totals.pitched, booked: totals.booked,
        responseRate: percentage(totals.responses, totals.totalCalls), resonated: totals.resonated };
    });
  };
  const outcomes = new Map<string, number>();
  for (const row of rows) outcomes.set(text(row.outcome), (outcomes.get(text(row.outcome)) || 0) + count(row.calls));
  const outcomeRows = [...outcomes].map(([name, calls]) => ({ name, label: name, count: calls, rate: percentage(calls, summary.totalCalls) }));
  const quality = user.role === "setter" ? { qaQueue: [] } : {
    qaQueue: (await env.DB.prepare(
      `SELECT l.business_name, l.campaign_id, l.outcome, l.outcome_label, l.setter_user_id, r.qa_status
       FROM call_logs l LEFT JOIN log_reviews r ON r.log_id = l.id
       WHERE COALESCE(r.qa_status, '') = '' ORDER BY l.created_at DESC LIMIT 50`,
    ).all<WorkflowRow>()).results?.map((row) => ({ businessName: text(row.business_name), campaignName: text(row.campaign_id),
      setterName: text(row.setter_user_id), transcriptStatus: "not_started", outcomeLabel: text(row.outcome_label) || text(row.outcome) })) || [],
  };
  return jsonResponse({
    filters: range,
    summary,
    cards: [
      { key: "calls", label: "Calls", value: summary.totalCalls, helper: "Logged calls" },
      { key: "responseRate", label: "Response rate", value: percentage(summary.responses, summary.totalCalls), suffix: "%", helper: "Reached response" },
      { key: "booked", label: "Booked", value: summary.booked, helper: "Meetings booked" },
    ],
    trend,
    funnel: [["totalCalls", "Calls"], ["responses", "Responses"], ["dmReached", "DM reached"], ["pitched", "Pitched"], ["resonated", "Resonated"], ["booked", "Booked"]]
      .map(([key, label], index, all) => ({ key, label, value: summary[key as keyof typeof summary], fromCalls: percentage(summary[key as keyof typeof summary], summary.totalCalls),
        fromPrevious: percentage(summary[key as keyof typeof summary], index ? summary[all[index - 1][0] as keyof typeof summary] : summary.totalCalls) })),
    groups: [],
    breakdowns: { setters: grouped("setter_user_id"), campaigns: grouped("campaign_id"), days: trend.map((row) => ({ ...row, name: row.label, dmReached: 0, pitched: 0, booked: 0 })), sheets: [], categories: [], outcomes: outcomeRows },
    quality,
  });
}

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvResponse(filename: string, columns: string[], rows: unknown[][]): Response {
  const body = [columns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, { headers: {
    "Cache-Control": "no-store", "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`,
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-VoiceCake-Worker": "b8",
  } });
}

async function exports(env: Env, user: SessionUser, path: string): Promise<Response> {
  if (path === "/api/export/leads.csv") {
    const campaigns = await listCampaigns(env, user);
    const rows = await Promise.all(campaigns.map((campaign) => campaignLeadRows(env, text(campaign.id))));
    return csvResponse("voicecake-leads.csv", ["campaign_id", "lead_id", "business_name", "phone", "attempts", "last_outcome"],
      rows.flat().map((row) => [row.campaign_id, row.lead_id, row.business_name, row.phone, row.attempts, row.last_outcome]));
  }
  const logs = (await listLogs(env, user, 10_000)).map(logPayload);
  return csvResponse(path === "/api/export/updated.xlsx" ? "voicecake-updated.csv" : "voicecake-logs.csv",
    ["id", "created_at", "campaign_id", "lead_id", "setter_user_id", "outcome", "duration_sec", "qa_status", "notes"],
    logs.map((log) => [log.id, log.createdAt, log.campaignId, log.leadId, log.setterUserId, log.outcome, log.durationSec, log.qaStatus, log.notes]));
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

async function handleProtectedApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const routeKey = `${request.method} ${path}`;
  const roles = protectedRouteRoles.get(routeKey);
  if (!roles) return jsonResponse({ error: "Not found.", code: "not_found" }, 404);
  const auth = await requireUser(request, env, roles);
  if (!auth.user) return auth.response as Response;
  if (!IMPLEMENTED_PROTECTED_ROUTES.has(routeKey)) return notImplemented();
  if (routeKey === "GET /api/config") return jsonResponse(configPayload(auth.user));
  if (routeKey === "GET /api/users" || routeKey === "POST /api/users") return handleUsers(request, env, auth.user);
  if (routeKey === "GET /api/campaigns") return jsonResponse(await campaignListPayload(env, auth.user));
  if (routeKey === "GET /api/campaign-options") return campaignOptions(env);
  if (routeKey === "GET /api/campaign-setters") return campaignSetters(env);
  if (routeKey === "GET /api/campaign-detail" || routeKey === "GET /api/campaign-leads") {
    return campaignDetail(env, auth.user, text(url.searchParams.get("campaignId"), 100));
  }
  if (routeKey === "POST /api/campaign-assignment") return handleCampaignAssignment(request, env, auth.user);
  if (routeKey === "POST /api/campaign-status") return handleCampaignStatus(request, env, auth.user);
  if (routeKey === "POST /api/campaign-preview") return handleCampaignPreview(request, env);
  if (routeKey === "POST /api/campaigns") return handleCampaignCreate(request, env, auth.user);
  if (routeKey === "GET /api/logs" || routeKey === "GET /api/state") return jsonResponse(await logsPayload(env, auth.user));
  if (routeKey === "POST /api/logs") return handleLogCreate(request, env, auth.user);
  if (routeKey === "POST /api/lead-followup") return handleFollowup(request, env, auth.user);
  if (routeKey === "POST /api/lead-annotation") return handleAnnotation(request, env, auth.user);
  if (routeKey === "POST /api/lead-reset") return handleLeadReset(request, env, auth.user);
  if (routeKey === "POST /api/log-review") return handleLogReview(request, env, auth.user);
  if (routeKey === "GET /api/kpi-options") return kpiOptions(env, auth.user);
  if (routeKey === "GET /api/kpis") return kpis(env, auth.user, url);
  if (routeKey === "GET /api/export/console" || routeKey === "GET /api/export/leads.csv" || routeKey === "GET /api/export/logs.csv" || routeKey === "GET /api/export/updated.xlsx") {
    return exports(env, auth.user, path);
  }
  if (routeKey === "GET /api/leads" || routeKey === "GET /api/leads-dashboard") {
    const campaigns = await listCampaigns(env, auth.user);
    const rows = (await Promise.all(campaigns.map((campaign) => campaignLeadRows(env, text(campaign.id))))).flat();
    const leads = rows.map(leadPayload);
    if (routeKey === "GET /api/leads-dashboard") return jsonResponse({ sheets: [{ name: "Cloud", leads }] });
    return jsonResponse({ leads, state: { leadState: Object.fromEntries(leads.map((lead) => [lead.id, lead])) } });
  }
  if (routeKey === "GET /api/lead-detail" || routeKey === "GET /api/lead-history") {
    const leadId = text(url.searchParams.get("leadId"), 100);
    const lead = await accessibleLead(env, auth.user, leadId, text(url.searchParams.get("campaignId"), 100));
    if (!lead) return auth.user.role === "setter" ? forbidden() : jsonResponse({ error: "Lead was not found.", code: "not_found" }, 404);
    if (routeKey === "GET /api/lead-history") {
      const result = await env.DB.prepare("SELECT * FROM call_logs WHERE lead_id = ? ORDER BY created_at DESC LIMIT 500").bind(leadId).all<WorkflowRow>();
      return jsonResponse({ lead: leadPayload(lead), logs: (result.results || []).map(logPayload) });
    }
    return jsonResponse({ lead: leadPayload(lead), outcomes: {} });
  }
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
  if (path.startsWith("/api/")) return handleProtectedApi(request, env, url);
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
