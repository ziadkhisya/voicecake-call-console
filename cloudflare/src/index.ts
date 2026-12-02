import contractJson from "../../HOSTED_MULTI_SETTER_B8_CONTRACT.json";

type Role = "owner" | "director" | "manager" | "setter";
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
  raw<T = unknown[]>(): Promise<T[]>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface R2Object {
  key: string;
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
  writeHttpMetadata(headers: Headers): void;
}

interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | R2Object | null>;
  put(key: string, value: ReadableStream<Uint8Array>, options?: { httpMetadata?: { contentType?: string } }): Promise<R2Object | null>;
  delete(key: string | string[]): Promise<void>;
  list(options?: { cursor?: string; limit?: number; prefix?: string }): Promise<{ objects: R2Object[]; truncated: boolean; cursor?: string }>;
}

interface Queue<T> {
  send(message: T, options?: { delaySeconds?: number }): Promise<void>;
}

interface QueueMessage<T> {
  body: T;
  attempts: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

interface QueueBatch<T> {
  messages: QueueMessage<T>[];
}

interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

interface ScheduledController {
  cron: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  RECORDINGS: R2Bucket;
  TRANSCRIPTION_QUEUE: Queue<{ jobId: string }>;
  AI: AiBinding;
  RELEASE: string;
  FRONTEND_ASSET?: "react/index.html";
  R2_PREFIX?: string;
  CREDENTIAL_MODE?: "pbkdf2" | "hmac";
  CREDENTIAL_PEPPER?: string;
  GROQ_API_KEY?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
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
  supervisor_user_id?: string;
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
// Server-side backstop for the app's 30-minute inactivity sign-out.
const SESSION_IDLE_MS = 30 * 60 * 1000;
const SESSION_TOUCH_MS = 60 * 1000;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_LOCKOUT_SECONDS = 15 * 60;
const LOGIN_MAX_FAILURES = 5;
const LOGIN_SOURCE_MAX_FAILURES = 20;
const PBKDF2_ITERATIONS = 600_000;
const MAX_RECORDING_BYTES = 25 * 1024 * 1024;
const R2_WARNING_BYTES = 7 * 1024 * 1024 * 1024;
const R2_GATE_BYTES = 8 * 1024 * 1024 * 1024;
const WORKERS_AI_DAILY_NEURON_GATE = 9_500;
const WHISPER_NEURONS_PER_MINUTE = 46.63;
const MAX_TRANSCRIPTION_ATTEMPTS = 3;
const SUPPORTED_AUDIO_TYPES = new Set(["audio/webm", "audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg"]);
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ALL_ROLES = new Set<Role>(["owner", "director", "manager", "setter"]);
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
  "POST /api/import-leads",
  "POST /api/delete-lead-list",
  "POST /api/campaign-assignment",
  "POST /api/campaign-preview",
  "POST /api/campaign-status",
  "POST /api/campaigns",
  "POST /api/lead-annotation",
  "POST /api/lead-followup",
  "POST /api/lead-reset",
  "POST /api/log-review",
  "POST /api/logs",
  "GET /api/google-sheets-sync",
  "GET /api/google-transcript-sheets-sync",
  "GET /api/recording-audio",
  "GET /api/recordings",
  "GET /api/transcription-settings",
  "POST /api/google-sheets-sync",
  "POST /api/google-sheets-sync/run",
  "POST /api/google-transcript-sheets-sync",
  "POST /api/google-transcript-sheets-sync/run",
  "POST /api/open-recording",
  "POST /api/recording-delete",
  "POST /api/recording-retention-cleanup",
  "POST /api/recording-retention-keep",
  "POST /api/recording-review",
  "POST /api/recordings",
  "POST /api/transcription-job",
  "POST /api/transcription-settings",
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
    supervisorUserId: row.supervisor_user_id || "",
  };
}

function capabilitiesFor(role: Role) {
  const management = role !== "setter";
  return {
    manageUsers: management,
    manageSettings: role === "owner",
    manageCampaigns: management,
    reviewAllSetters: management,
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

function recordingPrefix(env: Env): string {
  return env.R2_PREFIX || "";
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

function roleCanAccess(role: Role, allowed: Set<Role>): boolean {
  return allowed.has(role) || (role === "director" && allowed.has("manager"));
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

// No Max-Age: the browser drops the login when it closes. The React app also
// ends the login when its tab closes or after SESSION_IDLE_MS without input.
function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax`;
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
  if (!session.user || !roleCanAccess(session.user.role, allowed)) {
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
    leadImportMode: "rows",
    stage: "B8.3",
  };
}

async function handleUsers(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  if (request.method === "GET") return listUsers(env, actor);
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
    if (!username || !role || !status || role === "owner" || !rolesActorCanCreate(actor).has(role)) return forbidden();
    const email = normalizeEmail(payload.email, username);
    if (!email) return jsonResponse({ error: "Optional email labels must use the reserved .test domain.", code: "invalid_request" }, 400);
    const duplicate = await env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE")
      .bind(username, email)
      .first<{ id: string }>();
    if (duplicate) return jsonResponse({ error: "That username or email label is already in use.", code: "conflict" }, 400);
    const supervisorUserId = await resolveSupervisorUserId(env, actor, role, payload.supervisorUserId);
    if (supervisorUserId === null) return jsonResponse({ error: "Choose a valid supervisor for this role.", code: "invalid_request" }, 400);
    const displayName = String(payload.displayName || payload.display_name || username).trim().slice(0, 80) || username;
    const password = randomToken(24);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (id, email, display_name, role, status, created_at, updated_at, username, credential_verifier, supervisor_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, email, displayName, role, status, now, now, username, await createCredentialVerifier(password, env), supervisorUserId),
      env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
         VALUES (?, ?, 'user_created', 'user', ?, ?, ?)`,
      ).bind(crypto.randomUUID(), actor.id, id, JSON.stringify({ role, supervisorUserId }), now),
    ]);
    const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
    return jsonResponse({ ok: true, user: userPayload(row as UserRow), oneTimePassword: password });
  }

  const id = String(payload.id || "").trim();
  const existing = id ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>() : null;
  if (!existing) return jsonResponse({ error: "User was not found.", code: "not_found" }, 404);
  if (!(await canManageUser(env, actor, existing))) return forbidden();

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
  const role = actor.role === "owner" ? normalizeRole(payload.role, existing.role) : existing.role;
  const status = normalizeStatus(payload.status, existing.status);
  const email = payload.email === undefined ? existing.email : normalizeEmail(payload.email, username || existing.username);
  if (!username || !role || !status || !email) return jsonResponse({ error: "Invalid user fields.", code: "invalid_request" }, 400);
  if ((actor.role !== "owner" && payload.role !== undefined && role !== normalizeRole(payload.role, existing.role))
    || (role === "owner" && existing.id !== actor.id) || (existing.role === "owner" && (role !== "owner" || status !== "active"))) return forbidden();
  const duplicate = await env.DB.prepare(
    "SELECT id FROM users WHERE id <> ? AND (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)",
  )
    .bind(id, username, email)
    .first<{ id: string }>();
  if (duplicate) return jsonResponse({ error: "That username or email label is already in use.", code: "conflict" }, 400);
  const requestedSupervisor = payload.supervisorUserId === undefined ? existing.supervisor_user_id : payload.supervisorUserId;
  const supervisorUserId = await resolveSupervisorUserId(env, actor, role, requestedSupervisor);
  if (supervisorUserId === null) return jsonResponse({ error: "Choose a valid supervisor for this role.", code: "invalid_request" }, 400);
  const displayName = String(payload.displayName || payload.display_name || existing.display_name).trim().slice(0, 80) || username;
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(
      "UPDATE users SET username = ?, email = ?, display_name = ?, role = ?, status = ?, supervisor_user_id = ?, updated_at = ? WHERE id = ?",
    ).bind(username, email, displayName, role, status, supervisorUserId, now, id),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, 'user_updated', 'user', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), actor.id, id, JSON.stringify({ role, status, supervisorUserId }), now),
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

function rolesActorCanCreate(actor: SessionUser): Set<Role> {
  if (actor.role === "owner") return new Set<Role>(["director", "manager", "setter"]);
  if (actor.role === "director") return new Set<Role>(["manager", "setter"]);
  if (actor.role === "manager") return new Set<Role>(["setter"]);
  return new Set<Role>();
}

async function managerIdsForActor(env: Env, actor: SessionUser): Promise<string[]> {
  const query = actor.role === "owner"
    ? env.DB.prepare("SELECT id FROM users WHERE role = 'manager' AND status = 'active' ORDER BY display_name COLLATE NOCASE")
    : actor.role === "director"
      ? env.DB.prepare("SELECT id FROM users WHERE role = 'manager' AND status = 'active' AND supervisor_user_id = ? ORDER BY display_name COLLATE NOCASE").bind(actor.id)
      : actor.role === "manager" ? env.DB.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").bind(actor.id) : null;
  const result = query ? await query.all<WorkflowRow>() : { results: [] };
  return (result.results || []).map((row) => text(row.id, 100)).filter(Boolean);
}

async function visibleSetterRows(env: Env, actor: SessionUser, activeOnly = false): Promise<WorkflowRow[]> {
  const active = activeOnly ? " AND u.status = 'active'" : "";
  const query = actor.role === "owner"
    ? env.DB.prepare(`SELECT u.* FROM users u WHERE u.role = 'setter'${active} ORDER BY u.display_name COLLATE NOCASE`)
    : actor.role === "director"
      ? env.DB.prepare(
        `SELECT u.* FROM users u JOIN users m ON m.id = u.supervisor_user_id
         WHERE u.role = 'setter' AND m.role = 'manager' AND m.supervisor_user_id = ?${active} ORDER BY u.display_name COLLATE NOCASE`,
      ).bind(actor.id)
      : actor.role === "manager"
        ? env.DB.prepare(`SELECT u.* FROM users u WHERE u.role = 'setter' AND u.supervisor_user_id = ?${active} ORDER BY u.display_name COLLATE NOCASE`).bind(actor.id)
        : null;
  const result = query ? await query.all<WorkflowRow>() : { results: [] };
  return result.results || [];
}

async function canManageUser(env: Env, actor: SessionUser, target: UserRow): Promise<boolean> {
  if (actor.role === "owner") return target.role !== "owner" || target.id === actor.id;
  if (actor.role === "manager") return target.role === "setter" && target.supervisor_user_id === actor.id;
  if (actor.role !== "director") return false;
  if (target.role === "manager") return target.supervisor_user_id === actor.id;
  if (target.role !== "setter") return false;
  const manager = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'manager' AND supervisor_user_id = ?")
    .bind(target.supervisor_user_id || "", actor.id).first<WorkflowRow>();
  return Boolean(manager);
}

async function resolveSupervisorUserId(env: Env, actor: SessionUser, role: Role, value: unknown): Promise<string | null> {
  const requested = text(value, 100);
  if (role === "director") return actor.role === "owner" ? "" : null;
  if (actor.role === "manager") return role === "setter" ? actor.id : null;
  if (actor.role === "director") {
    if (role === "manager") return actor.id;
    if (role !== "setter" || !requested || !(await managerIdsForActor(env, actor)).includes(requested)) return null;
    return requested;
  }
  if (actor.role !== "owner") return null;
  if (role === "manager") {
    if (!requested) return "";
    const director = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'director' AND status = 'active'")
      .bind(requested).first<WorkflowRow>();
    return director ? requested : null;
  }
  if (role !== "setter" || !requested) return null;
  const manager = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'manager' AND status = 'active'")
    .bind(requested).first<WorkflowRow>();
  return manager ? requested : null;
}

async function listUsers(env: Env, actor: SessionUser): Promise<Response> {
  const query = actor.role === "owner"
    ? env.DB.prepare("SELECT * FROM users ORDER BY display_name COLLATE NOCASE")
    : actor.role === "director"
      ? env.DB.prepare(
        `SELECT u.* FROM users u LEFT JOIN users m ON m.id = u.supervisor_user_id
         WHERE (u.role = 'manager' AND u.supervisor_user_id = ?)
            OR (u.role = 'setter' AND m.role = 'manager' AND m.supervisor_user_id = ?)
         ORDER BY u.display_name COLLATE NOCASE`,
      ).bind(actor.id, actor.id)
      : actor.role === "manager"
        ? env.DB.prepare("SELECT * FROM users WHERE role = 'setter' AND supervisor_user_id = ? ORDER BY display_name COLLATE NOCASE").bind(actor.id)
        : null;
  const result = query ? await query.all<UserRow>() : { results: [] };
  const managerIds = await managerIdsForActor(env, actor);
  const managers = managerIds.length
    ? await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${managerIds.map(() => "?").join(",")}) ORDER BY display_name COLLATE NOCASE`)
      .bind(...managerIds).all<WorkflowRow>()
    : { results: [] };
  return jsonResponse({
    users: (result.results || []).map(userPayload),
    managers: (managers.results || []).map((row) => ({ id: text(row.id, 100), displayName: text(row.display_name, 80) })),
    manageableRoles: [...rolesActorCanCreate(actor)],
  });
}

function jsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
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

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Extra columns that only exist on the imported lead pool (`leads` table). */
function poolFieldsPayload(row: WorkflowRow) {
  if (!("category" in row) && !("phones_json" in row)) return {};
  return {
    category: text(row.category),
    address: text(row.address),
    city: text(row.city),
    region: text(row.region),
    country: text(row.country),
    website: text(row.website),
    googleRating: text(row.google_rating),
    ratingNumber: nullableNumber(row.rating_number),
    reviewCount: nullableNumber(row.review_count),
    googleMapsUrl: text(row.google_maps_url),
    note: text(row.note),
    hasImportedNote: Boolean(text(row.note)),
    phoneNumbers: jsonArray(row.phones_json),
    rawFields: jsonArray(row.raw_json),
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
    phoneDial: text(row.phone_dial) || text(row.phone),
    decisionMakerName: text(row.decision_maker_name),
    decisionMakerRole: text(row.decision_maker_role),
    decisionMakers: jsonArray(row.decision_makers_json),
    phoneType: text(row.phone_type),
    priorityScore: count(row.priority_score),
    ...poolFieldsPayload(row),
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
    recordingId: text(row.recording_id),
    recordingFile: text(row.recording_id) ? "Recording" : "",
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
    managerUserId: text(row.manager_user_id),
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
  if (user.role === "owner") return env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  if (user.role === "setter") {
    return env.DB.prepare("SELECT * FROM campaigns WHERE id = ? AND assigned_user_id = ?")
      .bind(campaignId, user.id).first<WorkflowRow>();
  }
  const managerIds = await managerIdsForActor(env, user);
  if (!managerIds.length) return null;
  return env.DB.prepare(`SELECT * FROM campaigns WHERE id = ? AND manager_user_id IN (${managerIds.map(() => "?").join(",")})`)
    .bind(campaignId, ...managerIds).first<WorkflowRow>();
}

async function visibleCampaignIds(env: Env, user: SessionUser): Promise<string[]> {
  const rows = await listCampaigns(env, user);
  return rows.map((row) => text(row.id, 100)).filter(Boolean);
}

async function accessibleLead(
  env: Env, user: SessionUser, leadId: string, campaignId = "",
): Promise<(WorkflowRow & { campaign_id: string }) | null> {
  if (!leadId) return null;
  if (campaignId) {
    if (!(await accessibleCampaign(env, user, campaignId))) return null;
    return env.DB.prepare("SELECT * FROM campaign_leads WHERE lead_id = ? AND campaign_id = ? LIMIT 1")
      .bind(leadId, campaignId).first<WorkflowRow & { campaign_id: string }>();
  }
  const campaignIds = await visibleCampaignIds(env, user);
  const inCampaign = campaignIds.length
    ? await env.DB.prepare(`SELECT * FROM campaign_leads WHERE lead_id = ? AND campaign_id IN (${campaignIds.map(() => "?").join(",")}) LIMIT 1`)
      .bind(leadId, ...campaignIds).first<WorkflowRow & { campaign_id: string }>()
    : null;
  if (inCampaign || user.role === "setter") return inCampaign;
  // Owners, directors and managers manage the whole imported lead pool.
  const pooled = await env.DB.prepare("SELECT * FROM leads WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  return pooled ? { ...pooled, campaign_id: "" } : null;
}

async function listCampaigns(env: Env, user: SessionUser): Promise<WorkflowRow[]> {
  const result = user.role === "owner"
    ? await env.DB.prepare("SELECT * FROM campaigns ORDER BY start_date DESC, name COLLATE NOCASE").all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare("SELECT * FROM campaigns WHERE assigned_user_id = ? ORDER BY start_date DESC, name COLLATE NOCASE")
        .bind(user.id).all<WorkflowRow>()
      : await (async () => {
        const managerIds = await managerIdsForActor(env, user);
        return managerIds.length
          ? env.DB.prepare(`SELECT * FROM campaigns WHERE manager_user_id IN (${managerIds.map(() => "?").join(",")}) ORDER BY start_date DESC, name COLLATE NOCASE`)
            .bind(...managerIds).all<WorkflowRow>()
          : { results: [] };
      })();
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
            la.next_action, la.next_action_at, la.notes AS annotation_notes, ${POOL_EXTRA_COLUMNS}
     FROM campaign_leads cl
     LEFT JOIN leads l ON l.lead_id = cl.lead_id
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
  const sql = `SELECT l.*, r.qa_status, r.qa_notes, ro.id AS recording_id
               FROM call_logs l LEFT JOIN log_reviews r ON r.log_id = l.id
               LEFT JOIN recording_objects ro ON ro.log_id = l.id AND ro.upload_status = 'uploaded'`;
  const result = user.role === "owner"
    ? await env.DB.prepare(`${sql} ORDER BY l.created_at DESC LIMIT ?`).bind(limit).all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare(`${sql} WHERE l.setter_user_id = ? ORDER BY l.created_at DESC LIMIT ?`).bind(user.id, limit).all<WorkflowRow>()
      : await (async () => {
        const campaignIds = await visibleCampaignIds(env, user);
        return campaignIds.length
          ? env.DB.prepare(`${sql} WHERE l.campaign_id IN (${campaignIds.map(() => "?").join(",")}) ORDER BY l.created_at DESC LIMIT ?`)
            .bind(...campaignIds, limit).all<WorkflowRow>()
          : { results: [] };
      })();
  return result.results || [];
}

async function leadStatePayload(env: Env, user: SessionUser): Promise<Record<string, unknown>> {
  const result = user.role === "owner"
    ? await env.DB.prepare("SELECT * FROM lead_status ORDER BY updated_at DESC LIMIT 1000").all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare(
        `SELECT ls.* FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
         JOIN lead_status ls ON ls.lead_id = cl.lead_id WHERE c.assigned_user_id = ? ORDER BY ls.updated_at DESC LIMIT 1000`,
      ).bind(user.id).all<WorkflowRow>()
      : await (async () => {
        const campaignIds = await visibleCampaignIds(env, user);
        return campaignIds.length
          ? env.DB.prepare(
            `SELECT ls.* FROM campaign_leads cl JOIN lead_status ls ON ls.lead_id = cl.lead_id
             WHERE cl.campaign_id IN (${campaignIds.map(() => "?").join(",")}) ORDER BY ls.updated_at DESC LIMIT 1000`,
          ).bind(...campaignIds).all<WorkflowRow>()
          : { results: [] };
      })();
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
  const recordingId = text(payload.recordingId, 100);
  const recording = recordingId ? await recordingRow(env, user, recordingId) : null;
  if (recordingId && (!recording || text(recording.campaign_id) !== campaignId || text(recording.upload_lead_id) !== leadId || text(recording.log_id))) {
    return forbidden();
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const transcriptionJobId = recording ? crypto.randomUUID() : "";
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
  if (recording) {
    statement.push(
      env.DB.prepare(
        `UPDATE recording_objects SET log_id = ?,
         retention_reason = CASE WHEN retention_reason = 'manual_keep' THEN retention_reason ELSE 'awaiting_transcript' END,
         updated_at = ? WHERE id = ?`,
      ).bind(id, now, recordingId),
      env.DB.prepare("UPDATE recording_uploads SET log_id = ?, updated_at = ? WHERE id = ?")
        .bind(id, now, recordingId),
      env.DB.prepare(
        `INSERT INTO transcription_jobs (id, recording_key, log_id, lead_id, object_key, outcome, outcome_label, duration_sec,
         status, created_at, updated_at, setter_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
      ).bind(transcriptionJobId, recordingId, id, leadId, text(recording.object_key), outcome, outcome, duration, now, now, user.id),
      env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
         VALUES (?, ?, 'recording_attached', 'recording', ?, ?, ?)`,
      ).bind(crypto.randomUUID(), user.id, recordingId, JSON.stringify({ logId: id }), now),
    );
  }
  await env.DB.batch(statement);
  const status = await env.DB.prepare("SELECT * FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  const log = await env.DB.prepare("SELECT * FROM call_logs WHERE id = ?").bind(id).first<WorkflowRow>();
  const campaign = await accessibleCampaign(env, user, campaignId);
  const progress = campaign ? await campaignProgress(env, campaign) : {};
  const scoped = await logsPayload(env, user);
  const queued = transcriptionJobId ? await queueTranscriptionJob(env, transcriptionJobId) : true;
  const linkedLog = recording ? { ...(log as WorkflowRow), recording_id: recordingId } : log as WorkflowRow;
  return jsonResponse({ ok: queued, log: logPayload(linkedLog), lead: { ...leadPayload(lead), ...statusPayload(status) }, state: scoped,
    campaignProgress: progress, kpiDelta: { calls: 1, ...stats }, nextWork: null,
    transcription: transcriptionJobId ? { id: transcriptionJobId, status: queued ? "queued" : "deferred" } : null });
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

// ---------------------------------------------------------------- lead pool
// Spreadsheets are parsed in the browser (frontend/src/lib/lead-import.ts) and
// arrive here as JSON batches. SQLite does the heavy lifting (json_each,
// json_object) so the Worker stays inside its per-request CPU budget.

const MAX_IMPORT_ROWS_PER_REQUEST = 250;
const MAX_CAMPAIGN_CANDIDATES = 20_000;
const MAX_CAMPAIGN_LEADS = 5_000;
const CALLBACK_OUTCOMES = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"]);
const POOL_EXTRA_COLUMNS = `l.phone_dial, l.phones_json, l.category, l.address, l.city, l.region, l.country, l.website,
  l.google_rating, l.rating_number, l.review_count, l.google_maps_url, l.note`;

function cleanSheetTitle(value: unknown, fallback = "Imported Leads"): string {
  const title = String(value ?? "").replace(/[[\]:*?/\\]+/g, " ").replace(/\s+/g, " ").trim();
  return (title || fallback).slice(0, 31).trim();
}

function uniqueSheetTitle(value: string, used: Set<string>): string {
  const lowered = new Set([...used].map((name) => name.toLowerCase()));
  if (!lowered.has(value.toLowerCase())) return value;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` ${index}`;
    const candidate = `${value.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!lowered.has(candidate.toLowerCase())) return candidate;
  }
  return `${value.slice(0, 22)} ${crypto.randomUUID().slice(0, 8)}`;
}

function cleanList(value: unknown, maxItems: number, fields: Record<string, number>): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).filter((item) => item && typeof item === "object").map((item) => {
    const source = item as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, max] of Object.entries(fields)) {
      if (max === 0) result[key] = Boolean(source[key]);
      else result[key] = text(source[key], max);
    }
    return result;
  });
}

function cleanRawFields(value: unknown): Record<string, unknown>[] {
  const fields = cleanList(value, 80, { label: 120, value: 1000 });
  let budget = 12_000;
  return fields.filter((field) => {
    budget -= String(field.label).length + String(field.value).length + 30;
    return budget > 0;
  });
}

function importLeadRecord(sheetName: string, source: unknown): Record<string, unknown> | null {
  if (!source || typeof source !== "object") return null;
  const lead = source as Record<string, unknown>;
  const rowNumber = Math.trunc(count(lead.rowNumber));
  if (rowNumber < 1 || rowNumber > 2_000_000) return null;
  const rating = nullableNumber(lead.ratingNumber);
  const reviews = nullableNumber(lead.reviewCount);
  return {
    leadId: `${sheetName}::${rowNumber}`,
    rowNumber,
    businessName: text(lead.businessName, 300),
    phone: text(lead.phone, 80),
    phoneDial: text(lead.phoneDial, 40).replace(/[^\d+]/g, ""),
    phoneType: text(lead.phoneType, 40),
    phones: JSON.stringify(cleanList(lead.phones, 20, { label: 120, type: 40, value: 80, dial: 40, primary: 0 })),
    decisionMakerName: text(lead.decisionMakerName, 200),
    decisionMakerRole: text(lead.decisionMakerRole, 200),
    decisionMakers: JSON.stringify(cleanList(lead.decisionMakers, 10, { name: 200, role: 200 })),
    category: text(lead.category, 200),
    address: text(lead.address, 400),
    city: text(lead.city, 120),
    region: text(lead.region, 120),
    country: text(lead.country, 120),
    website: text(lead.website, 500),
    googleRating: text(lead.googleRating, 40),
    ratingNumber: rating,
    reviewCount: reviews === null ? null : Math.trunc(reviews),
    googleMapsUrl: text(lead.googleMapsUrl, 1000),
    note: text(lead.note, 4000),
    raw: JSON.stringify(cleanRawFields(lead.rawFields)),
  };
}

async function poolSheetNames(env: Env): Promise<Set<string>> {
  const result = await env.DB.prepare("SELECT DISTINCT sheet_name FROM leads").all<WorkflowRow>();
  return new Set((result.results || []).map((row) => text(row.sheet_name)));
}

async function handleImportLeads(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const action = text(payload?.action, 20);
  if (!payload || !action) {
    return jsonResponse({ error: "This version imports spreadsheets in the browser. Reload the page and try again.", code: "invalid_request" }, 400);
  }
  if (action === "begin") {
    const sources = Array.isArray(payload.sheets) ? payload.sheets.slice(0, 50) : [];
    if (!sources.length) return jsonResponse({ error: "The spreadsheet has no lead lists to import.", code: "invalid_request" }, 400);
    const used = await poolSheetNames(env);
    const sheets = sources.map((source) => {
      const sourceName = text(jsonObject(source).sourceName, 200);
      const sheetName = uniqueSheetTitle(cleanSheetTitle(sourceName), used);
      used.add(sheetName);
      return { sourceName, sheetName };
    });
    return jsonResponse({ ok: true, sheets });
  }
  if (action === "rows") {
    const sheetName = cleanSheetTitle(payload.sheetName, "");
    const leads = Array.isArray(payload.leads) ? payload.leads : [];
    if (!sheetName || sheetName !== text(payload.sheetName, 31)) return jsonResponse({ error: "A valid lead list name is required.", code: "invalid_request" }, 400);
    if (leads.length > MAX_IMPORT_ROWS_PER_REQUEST) return jsonResponse({ error: "Too many rows in one upload batch.", code: "invalid_request" }, 400);
    const records = leads.map((lead) => importLeadRecord(sheetName, lead)).filter(Boolean);
    if (records.length) {
      await env.DB.prepare(
        `INSERT OR REPLACE INTO leads (lead_id, sheet_name, row_number, business_name, phone, phone_dial, phone_type, phones_json,
           decision_maker_name, decision_maker_role, decision_makers_json, category, address, city, region, country, website,
           google_rating, rating_number, review_count, google_maps_url, note, raw_json, created_at)
         SELECT j.value ->> '$.leadId', ?1, j.value ->> '$.rowNumber', j.value ->> '$.businessName', j.value ->> '$.phone',
           j.value ->> '$.phoneDial', j.value ->> '$.phoneType', j.value ->> '$.phones', j.value ->> '$.decisionMakerName',
           j.value ->> '$.decisionMakerRole', j.value ->> '$.decisionMakers', j.value ->> '$.category', j.value ->> '$.address',
           j.value ->> '$.city', j.value ->> '$.region', j.value ->> '$.country', j.value ->> '$.website', j.value ->> '$.googleRating',
           j.value ->> '$.ratingNumber', j.value ->> '$.reviewCount', j.value ->> '$.googleMapsUrl', j.value ->> '$.note',
           j.value ->> '$.raw', ?2
         FROM json_each(?3) j`,
      ).bind(sheetName, new Date().toISOString(), JSON.stringify(records)).run();
    }
    return jsonResponse({ ok: true, sheetName, received: leads.length, stored: records.length });
  }
  if (action === "finish") {
    const names = (Array.isArray(payload.importedSheets) ? payload.importedSheets : [])
      .map((item) => cleanSheetTitle(jsonObject(item).sheetName, "")).filter(Boolean).slice(0, 50);
    const counts = names.length
      ? (await env.DB.prepare(`SELECT sheet_name, COUNT(*) AS count FROM leads WHERE sheet_name IN (${names.map(() => "?").join(",")}) GROUP BY sheet_name`)
        .bind(...names).all<WorkflowRow>()).results || []
      : [];
    const importedSheets = names.map((sheetName) => ({
      sheetName, leadRows: count(counts.find((row) => text(row.sheet_name) === sheetName)?.count),
    }));
    await audit(env, actor.id, "leads_imported", "lead_list", names.join(", ").slice(0, 200), { fileName: text(payload.fileName, 200), importedSheets });
    return jsonResponse({ ok: true, importedSheets });
  }
  return jsonResponse({ error: "Unknown import step.", code: "invalid_request" }, 400);
}

async function handleDeleteLeadList(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const sheetName = text(payload?.sheetName, 31);
  const existing = sheetName ? await env.DB.prepare("SELECT COUNT(*) AS count FROM leads WHERE sheet_name = ?").bind(sheetName).first<WorkflowRow>() : null;
  if (!existing || !count(existing.count)) return jsonResponse({ error: "Lead list was not found.", code: "not_found" }, 404);
  const ids = "SELECT lead_id FROM leads WHERE sheet_name = ?";
  // Call logs, recordings and their transcripts are kept: they are history, not the list.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM lead_status WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare(`DELETE FROM lead_annotations WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare(`DELETE FROM campaign_leads WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare("DELETE FROM leads WHERE sheet_name = ?").bind(sheetName),
  ]);
  await audit(env, actor.id, "lead_list_deleted", "lead_list", sheetName, { leads: count(existing.count) });
  return jsonResponse({ ok: true, deletedSheet: sheetName, deletedLeads: count(existing.count) });
}

async function poolLeadRow(env: Env, leadId: string): Promise<WorkflowRow | null> {
  return env.DB.prepare(
    `SELECT l.*, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at, ls.callback_timezone,
            ls.meeting_at, ls.notes, ls.terminal, la.tags_json, la.priority, la.next_action, la.next_action_at, la.notes AS annotation_notes
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id LEFT JOIN lead_annotations la ON la.lead_id = l.lead_id
     WHERE l.lead_id = ?`,
  ).bind(leadId).first<WorkflowRow>();
}

/**
 * Lead list payload for the Leads page and the console's sheet browser. SQLite
 * renders each lead as JSON so the Worker only joins strings.
 */
async function poolLeadsJson(env: Env, sheetName = ""): Promise<{ name: string; json: string[] }[]> {
  const result = await env.DB.prepare(
    `SELECT l.sheet_name, json_object(
       'id', l.lead_id, 'sheetName', l.sheet_name, 'rowNumber', l.row_number, 'businessName', l.business_name,
       'phone', l.phone, 'phoneDial', l.phone_dial, 'phoneType', l.phone_type, 'phoneNumbers', json(l.phones_json),
       'decisionMakerName', l.decision_maker_name, 'decisionMakerRole', l.decision_maker_role,
       'decisionMakers', json(l.decision_makers_json), 'category', l.category, 'address', l.address, 'city', l.city,
       'region', l.region, 'country', l.country, 'website', l.website, 'googleRating', l.google_rating,
       'ratingNumber', l.rating_number, 'reviewCount', l.review_count, 'googleMapsUrl', l.google_maps_url,
       'hasImportedNote', json(CASE WHEN l.note <> '' THEN 'true' ELSE 'false' END),
       'attempts', COALESCE(ls.attempts, 0), 'lastOutcome', COALESCE(ls.last_outcome, ''),
       'lastOutcomeLabel', COALESCE(ls.last_outcome_label, ''), 'lastCalledAt', COALESCE(ls.last_called_at, ''),
       'callbackAt', COALESCE(ls.callback_at, ''), 'callbackTimezone', COALESCE(ls.callback_timezone, ''),
       'meetingAt', COALESCE(ls.meeting_at, ''), 'terminal', json(CASE WHEN ls.terminal = 1 THEN 'true' ELSE 'false' END),
       'tags', json(COALESCE(NULLIF(la.tags_json, ''), '[]')),
       'callable', json(CASE WHEN l.phone_dial <> '' THEN 'true' ELSE 'false' END),
       'nextAction', json(${NEXT_ACTION_SQL})
     ) AS lead_json
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id LEFT JOIN lead_annotations la ON la.lead_id = l.lead_id
     ${sheetName ? "WHERE l.sheet_name = ?" : ""}
     ORDER BY l.sheet_name, l.row_number`,
  ).bind(...(sheetName ? [sheetName] : [])).raw<[string, string]>();
  const sheets: { name: string; json: string[] }[] = [];
  for (const [name, json] of result) {
    if (sheets[sheets.length - 1]?.name !== name) sheets.push({ name, json: [] });
    sheets[sheets.length - 1].json.push(json);
  }
  return sheets;
}

// Port of the desktop computed_next_action (app.py) for pool leads.
const NEXT_ACTION_SQL = `CASE
  WHEN COALESCE(la.next_action, '') <> '' THEN json_object('key', la.next_action, 'label', la.next_action, 'tone', 'manual')
  WHEN COALESCE(ls.meeting_at, '') <> '' OR ls.last_outcome IN ('booked', 'demo_discovery_booked') THEN '{"key":"booked","label":"Booked","tone":"positive"}'
  WHEN ls.terminal = 1 THEN '{"key":"closed","label":"Closed","tone":"negative"}'
  WHEN COALESCE(ls.callback_at, '') <> '' OR ls.last_outcome IN ('callback', 'dm_reached_busy_callback', 'gatekeeper_callback_time_given', 'gatekeeper_email_given')
    THEN '{"key":"callback","label":"Callback","tone":"warm"}'
  WHEN l.phone_dial = '' THEN '{"key":"missing_phone","label":"Needs phone","tone":"negative"}'
  WHEN ls.last_outcome IN ('resonated_not_booked', 'interested', 'dm_reached_wants_email_info', 'dm_reached_internal_review')
    THEN '{"key":"send_proof","label":"Send proof","tone":"positive"}'
  WHEN ls.last_outcome = 'dm_reached_no_pitch' THEN '{"key":"dm_followup","label":"Reconnect with DM","tone":"warm"}'
  WHEN ls.last_outcome LIKE 'gatekeeper\\_%' ESCAPE '\\' THEN '{"key":"gatekeeper_retry","label":"Try around GK","tone":"warm"}'
  WHEN ls.last_outcome IN ('not_called', 'no_answer', 'voicemail', 'busy', 'hung_up_disconnected', 'connection_issue_call_failed')
    THEN '{"key":"retry","label":"Retry","tone":"neutral"}'
  WHEN COALESCE(ls.attempts, 0) <= 0 THEN '{"key":"call_now","label":"Call now","tone":"positive"}'
  ELSE '{"key":"review","label":"Review lead","tone":"neutral"}'
END`;

function rawJsonResponse(body: string): Response {
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function handleLeadsList(env: Env, url: URL, dashboard: boolean): Promise<Response> {
  if (dashboard) {
    const sheets = await poolLeadsJson(env);
    const body = sheets.map((sheet) => `{"name":${JSON.stringify(sheet.name)},"leadCount":${sheet.json.length},"leads":[${sheet.json.join(",")}]}`);
    return rawJsonResponse(`{"sheets":[${body.join(",")}],"outcomes":{}}`);
  }
  const sheetName = text(url.searchParams.get("sheet"), 31);
  const sheets = sheetName ? await poolLeadsJson(env, sheetName) : [];
  return rawJsonResponse(`{"sheetName":${JSON.stringify(sheetName)},"leads":[${sheets.flatMap((sheet) => sheet.json).join(",")}],"state":{"leadState":{}}}`);
}

type CampaignFilters = {
  sheets: string[]; categories: string[]; phoneTypes: string[]; leadTypes: string[];
  excludeClosed: boolean; minRating: number | null; minReviews: number | null; maxReviews: number | null;
};

function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
  return Array.isArray(value) ? [...new Set(value.map((item) => text(item, maxLength)).filter(Boolean))].slice(0, maxItems) : [];
}

function campaignFilters(value: unknown): CampaignFilters {
  const filters = jsonObject(value);
  return {
    sheets: stringList(filters.sheets, 40, 31),
    categories: stringList(filters.categories, 40, 200),
    phoneTypes: stringList(filters.phoneTypes, 10, 40),
    leadTypes: Array.isArray(filters.leadTypes) ? stringList(filters.leadTypes, 10, 20) : ["fresh", "callbacks", "retry"],
    excludeClosed: filters.excludeClosed !== false,
    minRating: nullableNumber(filters.minRating),
    minReviews: nullableNumber(filters.minReviews),
    maxReviews: nullableNumber(filters.maxReviews),
  };
}

function campaignDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.min(366, Math.round((end - start) / 86_400_000) + 1);
}

function campaignPlan(payload: Record<string, unknown>) {
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(text(payload.startDate, 20)) ? text(payload.startDate, 20) : day();
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(text(payload.endDate, 20)) ? text(payload.endDate, 20) : startDate;
  const days = campaignDays(startDate, endDate);
  const dailyTarget = Math.max(0, Math.trunc(count(payload.dailyTarget)));
  let totalTarget = Math.max(0, Math.trunc(count(payload.totalTarget)));
  if (!totalTarget) totalTarget = dailyTarget * days;
  return { name: text(payload.name, 120), startDate, endDate, days, dailyTarget, totalTarget, filters: campaignFilters(payload.filters) };
}

type Candidate = { id: string; sheetName: string; rowNumber: number; phone: string; phoneType: string; score: number; attempts: number };

/** Port of the desktop lead_matches_campaign_filters + campaign_sort_key. */
async function campaignCandidates(env: Env, filters: CampaignFilters): Promise<Candidate[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filters.sheets.length) { where.push(`l.sheet_name IN (${filters.sheets.map(() => "?").join(",")})`); binds.push(...filters.sheets); }
  if (filters.categories.length) { where.push(`l.category IN (${filters.categories.map(() => "?").join(",")})`); binds.push(...filters.categories); }
  if (filters.minRating !== null) { where.push("COALESCE(l.rating_number, 0) >= ?"); binds.push(filters.minRating); }
  if (filters.minReviews !== null) { where.push("COALESCE(l.review_count, 0) >= ?"); binds.push(filters.minReviews); }
  if (filters.maxReviews !== null) { where.push("COALESCE(l.review_count, 0) <= ?"); binds.push(filters.maxReviews); }
  if (filters.excludeClosed) where.push("COALESCE(ls.terminal, 0) = 0");
  const rows = await env.DB.prepare(
    `SELECT l.lead_id, l.sheet_name, l.row_number, l.phone, l.phone_dial, l.phones_json,
            COALESCE(ls.attempts, 0) AS attempts, COALESCE(ls.last_outcome, '') AS last_outcome, COALESCE(ls.terminal, 0) AS terminal
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY l.sheet_name, l.row_number LIMIT ${MAX_CAMPAIGN_CANDIDATES}`,
  ).bind(...binds).raw<[string, string, number, string, string, string, number, string, number]>();
  const phoneTypes = new Set(filters.phoneTypes);
  const leadTypes = new Set(filters.leadTypes);
  const candidates: Candidate[] = [];
  for (const [id, sheetName, rowNumber, phone, phoneDial, phonesJson, attempts, lastOutcome, terminal] of rows) {
    const isCallback = CALLBACK_OUTCOMES.has(lastOutcome) && !terminal;
    const isRetry = attempts > 0 && !terminal && !isCallback;
    if (leadTypes.size) {
      const matches = (leadTypes.has("fresh") && attempts === 0) || (leadTypes.has("callbacks") && isCallback)
        || (leadTypes.has("retry") && isRetry) || (leadTypes.has("attempted") && attempts > 0);
      if (!matches) continue;
    }
    let chosenPhone = phoneDial || phone;
    let chosenType = "";
    if (phonesJson && phonesJson !== "[]") {
      const phones = jsonArray(phonesJson) as { dial?: string; value?: string; type?: string }[];
      const match = phoneTypes.size ? phones.find((item) => phoneTypes.has(text(item.type))) : phones[0];
      if (phoneTypes.size && !match) continue;
      if (match) { chosenPhone = text(match.dial) || text(match.value); chosenType = text(match.type); }
    } else if (phoneTypes.size) continue;
    const score = isCallback ? 500 : isRetry ? 300 : attempts === 0 ? 220 : 0;
    candidates.push({ id, sheetName, rowNumber, phone: chosenPhone, phoneType: chosenType, score, attempts });
  }
  candidates.sort((a, b) => b.score - a.score || a.attempts - b.attempts || a.sheetName.localeCompare(b.sheetName) || a.rowNumber - b.rowNumber);
  return candidates;
}

async function poolRowsByIds(env: Env, ids: string[]): Promise<WorkflowRow[]> {
  if (!ids.length) return [];
  const rows = (await env.DB.prepare(
    `SELECT l.*, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at, ls.terminal
     FROM json_each(?) j JOIN leads l ON l.lead_id = j.value LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id ORDER BY j.key`,
  ).bind(JSON.stringify(ids)).all<WorkflowRow>()).results || [];
  return rows.map((row) => ({ ...row, raw_json: "[]" }));
}

async function campaignOptions(env: Env, user: SessionUser): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT sheet_name, COUNT(*) AS count FROM leads GROUP BY sheet_name ORDER BY sheet_name LIMIT 200`,
  ).all<WorkflowRow>();
  const categories = await env.DB.prepare(
    `SELECT category AS name, COUNT(*) AS count FROM leads WHERE category <> '' GROUP BY category ORDER BY count DESC, category LIMIT 200`,
  ).all<WorkflowRow>();
  const phoneTypes = await env.DB.prepare(
    `SELECT json_extract(p.value, '$.type') AS name, COUNT(DISTINCT l.lead_id) AS count
     FROM leads l, json_each(l.phones_json) p
     WHERE COALESCE(json_extract(p.value, '$.type'), '') <> '' GROUP BY name ORDER BY name LIMIT 100`,
  ).all<WorkflowRow>();
  const managerIds = await managerIdsForActor(env, user);
  const managers = managerIds.length
    ? await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${managerIds.map(() => "?").join(",")}) ORDER BY display_name COLLATE NOCASE`)
      .bind(...managerIds).all<WorkflowRow>()
    : { results: [] };
  return jsonResponse({
    sheets: (rows.results || []).map((row) => ({ name: text(row.sheet_name), count: count(row.count) })),
    categories: (categories.results || []).map((row) => ({ name: text(row.name), count: count(row.count) })),
    phoneTypes: (phoneTypes.results || []).map((row) => ({ name: text(row.name), count: count(row.count) })),
    leadTypes: [],
    managers: (managers.results || []).map((row) => ({ id: text(row.id, 100), displayName: text(row.display_name, 80) })),
  });
}

async function campaignSetters(env: Env, user: SessionUser): Promise<Response> {
  const rows = await visibleSetterRows(env, user, true);
  return jsonResponse({ setters: rows.map((row) => ({ id: text(row.id), displayName: text(row.display_name), email: text(row.email) })) });
}

async function campaignManagerUserId(env: Env, actor: SessionUser, value: unknown): Promise<string | null> {
  if (actor.role === "manager") return actor.id;
  const managerId = text(value, 100);
  return managerId && (await managerIdsForActor(env, actor)).includes(managerId) ? managerId : null;
}

async function handleCampaignAssignment(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.campaignId, 100);
  const setterId = text(payload?.setterUserId, 100);
  const campaign = await accessibleCampaign(env, actor, campaignId);
  const setter = (await visibleSetterRows(env, actor, true)).find((row) => text(row.id) === setterId);
  if (!payload || !campaign || !setter || (actor.role !== "owner" && text(setter.supervisor_user_id) !== text(campaign.manager_user_id))) {
    return jsonResponse({ error: "Active setter and campaign are required.", code: "invalid_request" }, 400);
  }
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
  const existing = await accessibleCampaign(env, actor, campaignId);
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
  const plan = campaignPlan(payload);
  const candidates = await campaignCandidates(env, plan.filters);
  const selected = plan.totalTarget ? candidates.slice(0, plan.totalTarget) : candidates;
  const sample = await poolRowsByIds(env, selected.slice(0, 10).map((item) => item.id));
  return jsonResponse({
    campaign: plan,
    availableCount: candidates.length,
    selectedCount: Math.min(selected.length, MAX_CAMPAIGN_LEADS),
    inLimit: !plan.totalTarget || candidates.length >= plan.totalTarget,
    shortfall: Math.max(0, plan.totalTarget - candidates.length),
    sample: sample.map(leadPayload),
  });
}

async function handleCampaignCreate(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const name = text(payload?.name, 120);
  if (!payload || !name) return jsonResponse({ error: "Campaign name is required.", code: "invalid_request" }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const managerUserId = await campaignManagerUserId(env, actor, payload.managerUserId);
  if (!managerUserId) return jsonResponse({ error: "Choose a manager who is within your scope.", code: "invalid_request" }, 400);
  const plan = campaignPlan(payload);
  const candidates = await campaignCandidates(env, plan.filters);
  const selected = (plan.totalTarget ? candidates.slice(0, plan.totalTarget) : candidates).slice(0, MAX_CAMPAIGN_LEADS);
  const queue = selected.map((item, index) => ({ id: item.id, phone: item.phone, phoneType: item.phoneType, score: item.score, position: index + 1 }));
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, filters_json, selected_count, created_at, updated_at, manager_user_id)
       VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, name, plan.startDate, plan.endDate, plan.dailyTarget, plan.totalTarget, JSON.stringify(plan.filters), selected.length, now, now, managerUserId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name,
         decision_maker_role, decision_makers_json, phone_type, priority_score, position, created_at)
       SELECT ?1, l.lead_id, l.sheet_name, l.row_number, l.business_name, j.value ->> '$.phone', l.decision_maker_name,
         l.decision_maker_role, l.decision_makers_json, j.value ->> '$.phoneType', j.value ->> '$.score', j.value ->> '$.position', ?2
       FROM json_each(?3) j JOIN leads l ON l.lead_id = j.value ->> '$.id'`,
    ).bind(id, now, JSON.stringify(queue)),
  ]);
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
  const log = logId && await env.DB.prepare("SELECT id, campaign_id FROM call_logs WHERE id = ?").bind(logId).first<WorkflowRow>();
  if (!payload || !log || !(await accessibleCampaign(env, actor, text(log.campaign_id)))) return jsonResponse({ error: "Log was not found.", code: "not_found" }, 404);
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
  const setters = user.role === "setter" ? [] : await visibleSetterRows(env, user, true);
  const campaignIds = user.role === "owner" || user.role === "setter" ? [] : await visibleCampaignIds(env, user);
  const sheets = user.role === "setter"
    ? (await env.DB.prepare(
      `SELECT DISTINCT cl.sheet_name AS name FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
       WHERE c.assigned_user_id = ? AND cl.sheet_name <> '' ORDER BY cl.sheet_name LIMIT 200`,
    ).bind(user.id).all<WorkflowRow>()).results || []
    : user.role === "owner"
      ? (await env.DB.prepare("SELECT DISTINCT sheet_name AS name FROM campaign_leads WHERE sheet_name <> '' ORDER BY sheet_name LIMIT 200").all<WorkflowRow>()).results || []
      : campaignIds.length
        ? (await env.DB.prepare(`SELECT DISTINCT sheet_name AS name FROM campaign_leads WHERE campaign_id IN (${campaignIds.map(() => "?").join(",")}) AND sheet_name <> '' ORDER BY sheet_name LIMIT 200`)
          .bind(...campaignIds).all<WorkflowRow>()).results || []
        : [];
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
  else if (user.role !== "owner") {
    const campaignIds = await visibleCampaignIds(env, user);
    if (!campaignIds.length || (campaignId && !campaignIds.includes(campaignId))) clauses.push("1 = 0");
    else {
      clauses.push(`campaign_id IN (${campaignIds.map(() => "?").join(",")})`);
      values.push(...campaignIds);
    }
  }
  if (user.role !== "setter" && requestedSetter) { clauses.push("setter_user_id = ?"); values.push(requestedSetter); }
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
  const qualityRows = user.role === "setter" ? [] : await listLogs(env, user, 50);
  const quality = { qaQueue: qualityRows.filter((row) => !text(row.qa_status)).map((row) => ({ businessName: text(row.business_name), campaignName: text(row.campaign_id),
    setterName: text(row.setter_user_id), transcriptStatus: "not_started", outcomeLabel: text(row.outcome_label) || text(row.outcome) })) };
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
  const frontendAsset = env.FRONTEND_ASSET === "react/index.html" ? env.FRONTEND_ASSET : null;
  if (pagePath === "/login") {
    const session = await currentUser(request, env);
    if (session.user) return new Response(null, { status: 303, headers: { Location: "/", "X-VoiceCake-Worker": "b8" } });
    const loginAsset = frontendAsset ?? "login.html";
    const response = await env.ASSETS.fetch(new Request(new URL(`/${loginAsset}`, request.url), request));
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
  const asset = frontendAsset ?? (pageAssets.get(pagePath) as string);
  const response = await env.ASSETS.fetch(new Request(new URL(`/${asset}`, request.url), request));
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-VoiceCake-Worker", "b8");
  return new Response(response.body, { status: response.status, headers });
}

function safeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("429") || message.includes("rate")) return "provider_rate_limited";
  if (message.includes("quota")) return "provider_quota";
  if (message.includes("401") || message.includes("403")) return "provider_auth";
  if (message.includes("timeout") || message.includes("network")) return "provider_unavailable";
  return "provider_failed";
}

async function audit(env: Env, actorUserId: string | null, eventType: string, targetType: string, targetId: string, detail: Record<string, unknown> = {}) {
  await env.DB.prepare(
    `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), actorUserId, eventType, targetType, targetId, JSON.stringify(detail), new Date().toISOString()).run();
}

async function reserveR2Bytes(env: Env, size: number): Promise<number | null> {
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    `UPDATE quota_ledger SET value = value + ?, updated_at = ?
     WHERE resource = 'r2_bytes' AND value + ? <= ? RETURNING value`,
  ).bind(size, now, size, R2_GATE_BYTES).first<WorkflowRow>();
  return row ? count(row.value) : null;
}

async function releaseR2Bytes(env: Env, size: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE quota_ledger SET value = MAX(0, value - ?), updated_at = ? WHERE resource = 'r2_bytes'",
  ).bind(size, new Date().toISOString()).run();
}

async function incrementDailyUsage(env: Env, resource: string, value: number): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO quota_daily_usage (day, resource, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(day, resource) DO UPDATE SET value = value + excluded.value, updated_at = excluded.updated_at`,
  ).bind(day(now), resource, value, now).run();
}

async function recordingScope(env: Env, user: SessionUser): Promise<{ clause: string; values: unknown[] }> {
  if (user.role === "owner") return { clause: "", values: [] };
  if (user.role === "setter") return { clause: " AND ru.setter_user_id = ?", values: [user.id] };
  const campaignIds = await visibleCampaignIds(env, user);
  return campaignIds.length
    ? { clause: ` AND ru.campaign_id IN (${campaignIds.map(() => "?").join(",")})`, values: campaignIds }
    : { clause: " AND 1 = 0", values: [] };
}

async function recordingRow(env: Env, user: SessionUser, recordingId: string): Promise<WorkflowRow | null> {
  if (!recordingId) return null;
  const scope = await recordingScope(env, user);
  const query = `SELECT ro.*, ru.campaign_id, ru.lead_id AS upload_lead_id, ru.setter_user_id AS upload_setter_user_id,
                        l.created_at AS log_created_at, l.business_name, l.phone, l.sheet_name, l.outcome, l.outcome_label,
                        l.notes, l.duration_sec AS log_duration_sec, tj.id AS transcription_id, tj.status AS transcription_status,
                        tj.transcript_text, tj.updated_at AS transcription_updated_at, rr.review_status, rr.review_notes
                 FROM recording_objects ro JOIN recording_uploads ru ON ru.object_key = ro.object_key
                 LEFT JOIN call_logs l ON l.id = ro.log_id
                 LEFT JOIN transcription_jobs tj ON tj.recording_key = ro.id
                 LEFT JOIN recording_reviews rr ON rr.recording_key = ro.id
                 WHERE ro.id = ?${scope.clause} LIMIT 1`;
  return env.DB.prepare(query).bind(recordingId, ...scope.values).first<WorkflowRow>();
}

function recordingPayload(row: WorkflowRow) {
  const transcriptionStatus = text(row.transcription_status) || (text(row.log_id) ? "queued" : "pending_log");
  return {
    id: text(row.id),
    recordingId: text(row.id),
    source: text(row.log_id) ? "log" : "upload",
    leadId: text(row.upload_lead_id),
    createdAt: text(row.log_created_at) || text(row.created_at),
    businessName: text(row.business_name) || "Lead",
    phone: text(row.phone),
    sheetName: text(row.sheet_name),
    outcome: text(row.outcome),
    outcomeLabel: text(row.outcome_label) || text(row.outcome),
    notes: text(row.notes),
    durationSec: count(row.log_duration_sec) || count(row.duration_sec),
    recordingFile: "Recording",
    exists: text(row.upload_status) === "uploaded" && !text(row.deleted_at),
    sizeBytes: count(row.size_bytes),
    audioUrl: `/api/recording-audio?recordingId=${encodeURIComponent(text(row.id))}`,
    retention: {
      status: text(row.retention_status),
      reason: text(row.retention_reason),
      deleteAfter: text(row.delete_after),
    },
    reviewStatus: text(row.review_status),
    reviewNotes: text(row.review_notes),
    transcription: {
      id: text(row.transcription_id),
      status: transcriptionStatus,
      text: text(row.transcript_text, 80_000),
      updatedAt: text(row.transcription_updated_at),
    },
  };
}

async function operationalStatus(env: Env) {
  const [ledger, jobs, usage, sheets] = await Promise.all([
    env.DB.prepare("SELECT value FROM quota_ledger WHERE resource = 'r2_bytes'").first<WorkflowRow>(),
    env.DB.prepare(
      "SELECT status, COUNT(*) AS count FROM transcription_jobs GROUP BY status",
    ).all<WorkflowRow>(),
    env.DB.prepare(
      "SELECT resource, value FROM quota_daily_usage WHERE day = ?",
    ).bind(day()).all<WorkflowRow>(),
    env.DB.prepare("SELECT stream, next_row, last_synced_at, last_safe_error_code FROM sheet_sync_state ORDER BY stream").all<WorkflowRow>(),
  ]);
  const queued = Object.fromEntries((jobs.results || []).map((row) => [text(row.status), count(row.count)]));
  const daily = Object.fromEntries((usage.results || []).map((row) => [text(row.resource), Number(row.value) || 0]));
  const r2Bytes = count(ledger?.value);
  return {
    queue: { queued: queued.queued || 0, processing: queued.processing || 0, deferred: queued.deferred || 0, failed: queued.failed || 0 },
    providerMinutes: { workersAi: Number(daily.workers_ai_minutes || 0), groq: Number(daily.groq_minutes || 0) },
    r2: { trackedBytes: r2Bytes, warning: r2Bytes >= R2_WARNING_BYTES, growthBlocked: r2Bytes >= R2_GATE_BYTES },
    sheets: (sheets.results || []).map((row) => ({ stream: text(row.stream), nextRow: count(row.next_row), lastSyncedAt: text(row.last_synced_at), lastSafeErrorCode: text(row.last_safe_error_code) })),
  };
}

async function handleRecordingUpload(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const campaignId = text(request.headers.get("X-VC-Campaign-ID"), 100);
  const leadId = text(request.headers.get("X-VC-Lead-ID"), 100);
  const lead = await accessibleLead(env, user, leadId, campaignId);
  if (!campaignId || !lead) return forbidden();
  const contentType = text(request.headers.get("Content-Type"), 160).split(";", 1)[0].toLowerCase();
  const size = Number(request.headers.get("Content-Length"));
  if (!SUPPORTED_AUDIO_TYPES.has(contentType) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_RECORDING_BYTES || !request.body) {
    return jsonResponse({ error: "A supported audio upload up to 25 MB is required.", code: "invalid_recording_upload" }, 400);
  }
  const trackedBytes = await reserveR2Bytes(env, size);
  if (trackedBytes === null) {
    return jsonResponse({ error: "Recording storage growth is paused at its staging safety limit.", code: "r2_growth_blocked" }, 507);
  }
  const recordingId = crypto.randomUUID();
  const objectKey = `${recordingPrefix(env)}media/${crypto.randomUUID()}`;
  try {
    const object = await env.RECORDINGS.put(objectKey, request.body, { httpMetadata: { contentType } });
    if (!object) throw new Error("r2_put_failed");
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO recording_objects (id, log_id, storage_provider, object_key, mime_type, size_bytes, retention_status,
           retention_reason, audit_metadata_json, created_at, updated_at, upload_status)
         VALUES (?, '', 'r2', ?, ?, ?, 'pending_transcript', 'awaiting_log', '{}', ?, ?, 'uploaded')`,
      ).bind(recordingId, objectKey, contentType, object.size, now, now),
      env.DB.prepare(
        `INSERT INTO recording_uploads (id, campaign_id, lead_id, setter_user_id, object_key, created_at, upload_status, completed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'uploaded', ?, ?)`,
      ).bind(recordingId, campaignId, leadId, user.id, objectKey, now, now, now),
    ]);
    await audit(env, user.id, "recording_uploaded", "recording", recordingId, { campaignId, leadId, sizeBytes: object.size });
    return jsonResponse({ ok: true, recordingId, fileName: "Recording", sizeBytes: object.size, storageWarning: trackedBytes >= R2_WARNING_BYTES }, 201);
  } catch {
    await env.RECORDINGS.delete(objectKey).catch(() => undefined);
    await releaseR2Bytes(env, size);
    return jsonResponse({ error: "Recording upload could not be completed.", code: "recording_upload_failed" }, 503);
  }
}

async function handleRecordingAudio(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const row = await recordingRow(env, user, text(url.searchParams.get("recordingId") || url.searchParams.get("id"), 100));
  if (!row || text(row.upload_status) !== "uploaded" || text(row.deleted_at)) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  const object = await env.RECORDINGS.get(text(row.object_key));
  if (!object || !("body" in object) || !object.body) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": text(row.mime_type) || "application/octet-stream",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-VoiceCake-Worker": "b8",
  });
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", text(row.mime_type) || headers.get("Content-Type") || "application/octet-stream");
  return new Response(object.body, { headers });
}

async function handleRecordings(env: Env, user: SessionUser, reconcile = false): Promise<Response> {
  if (reconcile && user.role === "owner") await reconcileR2Usage(env);
  const scope = await recordingScope(env, user);
  const query = `SELECT ro.*, ru.campaign_id, ru.lead_id AS upload_lead_id, ru.setter_user_id AS upload_setter_user_id,
                        l.created_at AS log_created_at, l.business_name, l.phone, l.sheet_name, l.outcome, l.outcome_label,
                        l.notes, l.duration_sec AS log_duration_sec, tj.id AS transcription_id, tj.status AS transcription_status,
                        tj.transcript_text, tj.updated_at AS transcription_updated_at, rr.review_status, rr.review_notes
                 FROM recording_objects ro JOIN recording_uploads ru ON ru.object_key = ro.object_key
                 LEFT JOIN call_logs l ON l.id = ro.log_id
                 LEFT JOIN transcription_jobs tj ON tj.recording_key = ro.id
                 LEFT JOIN recording_reviews rr ON rr.recording_key = ro.id
                 WHERE ro.upload_status = 'uploaded'${scope.clause}
                 ORDER BY ro.created_at DESC LIMIT 500`;
  const rows = await env.DB.prepare(query).bind(...scope.values).all<WorkflowRow>();
  const payload: Record<string, unknown> = { recordings: (rows.results || []).map(recordingPayload) };
  if (user.role === "owner") payload.operations = await operationalStatus(env);
  return jsonResponse(payload);
}

function retentionDecision(row: WorkflowRow): { status: string; reason: string } {
  const outcome = text(row.outcome).toLowerCase();
  const role = text(row.decision_maker_role).toLowerCase();
  const duration = count(row.duration_sec);
  const qualified = duration > 120 && (new Set(["decision_maker", "pitched", "resonated", "booked", "meeting_booked"]).has(outcome)
    || outcome.startsWith("gatekeeper_") || role.includes("manager") || role.includes("owner"));
  return qualified
    ? { status: "kept", reason: `qualified_${outcome}_${duration}s` }
    : { status: "delete_pending", reason: `transcript_complete_${outcome || "other"}_${duration}s` };
}

async function applyRetentionAfterTranscript(env: Env, job: WorkflowRow): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT ro.id, ro.retention_reason, l.outcome, l.decision_maker_role, l.duration_sec FROM recording_objects ro
     LEFT JOIN call_logs l ON l.id = ro.log_id WHERE ro.id = ?`,
  ).bind(text(job.recording_key)).first<WorkflowRow>();
  if (!row) return;
  if (text(row.retention_reason) === "manual_keep") {
    await env.DB.prepare("UPDATE recording_objects SET transcript_persisted = 1, updated_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), text(row.id)).run();
    return;
  }
  const decision = retentionDecision(row);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE recording_objects SET transcript_persisted = 1, retention_status = ?, delete_after = ?, retention_reason = ?,
       retention_updated_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(decision.status, decision.status === "delete_pending" ? now : "", decision.reason, now, now, text(row.id)),
    env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
       VALUES (?, NULL, 'recording_retention_evaluated', 'recording', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), text(row.id), JSON.stringify(decision), now),
  ]);
}

async function retentionCleanup(env: Env, dryRun: boolean, confirm: boolean, actorUserId: string | null): Promise<Record<string, unknown>> {
  if (!dryRun && !confirm) return { error: "Confirm cleanup after reviewing its dry run.", code: "confirmation_required" };
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    `SELECT ro.id, ro.object_key, ro.size_bytes, ro.log_id, ro.retention_reason FROM recording_objects ro
     JOIN transcription_jobs tj ON tj.recording_key = ro.id
     WHERE ro.upload_status = 'uploaded' AND ro.retention_status = 'delete_pending' AND ro.delete_after <> ''
       AND ro.delete_after <= ? AND ro.transcript_persisted = 1 AND tj.status = 'done' AND tj.transcript_text <> ''
     ORDER BY ro.delete_after LIMIT 100`,
  ).bind(now).all<WorkflowRow>();
  const candidates = result.results || [];
  const report: Record<string, unknown> = {
    dryRun,
    count: candidates.length,
    bytes: candidates.reduce((total, row) => total + count(row.size_bytes), 0),
    candidates: candidates.map((row) => ({ id: text(row.id), logId: text(row.log_id), sizeBytes: count(row.size_bytes), reason: text(row.retention_reason) })),
    deleted: [],
    skipped: [],
  };
  if (dryRun) return report;
  const deleted = report.deleted as Array<Record<string, unknown>>;
  const skipped = report.skipped as Array<Record<string, unknown>>;
  for (const row of candidates) {
    try {
      await env.RECORDINGS.delete(text(row.object_key));
      await env.DB.prepare(
        `UPDATE recording_objects SET upload_status = 'deleted', retention_status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?`,
      ).bind(now, now, text(row.id)).run();
      await releaseR2Bytes(env, count(row.size_bytes));
      deleted.push({ id: text(row.id), sizeBytes: count(row.size_bytes) });
      await audit(env, actorUserId, "recording_retention_deleted", "recording", text(row.id));
    } catch {
      skipped.push({ id: text(row.id), code: "recording_cleanup_failed" });
    }
  }
  return report;
}

async function handleRetentionKeep(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const row = await recordingRow(env, user, text(payload?.recordingId, 100));
  if (!row) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  if (text(row.upload_status) === "deleted") return jsonResponse({ error: "Deleted audio cannot be kept.", code: "invalid_request" }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE recording_objects SET retention_status = 'kept', delete_after = '', retention_reason = 'manual_keep',
     retention_updated_at = ?, retention_updated_by_user_id = ?, updated_at = ? WHERE id = ?`,
  ).bind(now, user.id, now, text(row.id)).run();
  await audit(env, user.id, "recording_retention_kept", "recording", text(row.id));
  return jsonResponse({ ok: true, recording: recordingPayload({ ...row, retention_status: "kept", retention_reason: "manual_keep", delete_after: "" }) });
}

async function handleRecordingReview(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const recordingId = text(payload?.recordingKey || payload?.recordingId, 100);
  const row = await recordingRow(env, user, recordingId);
  if (!row) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  const now = new Date().toISOString();
  const status = text(payload?.reviewStatus, 64);
  const notes = text(payload?.reviewNotes, 8_000);
  await env.DB.prepare(
    `INSERT INTO recording_reviews (recording_key, review_status, review_notes, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(recording_key) DO UPDATE SET review_status = excluded.review_status, review_notes = excluded.review_notes, updated_at = excluded.updated_at`,
  ).bind(recordingId, status, notes, now).run();
  await audit(env, user.id, "recording_reviewed", "recording", recordingId, { status });
  return jsonResponse({ ok: true, review: { recordingKey: recordingId, reviewStatus: status, reviewNotes: notes, updatedAt: now } });
}

class ProviderError extends Error {
  constructor(readonly code: string, readonly deferSeconds = 900) {
    super(code);
  }
}

function toBase64(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let offset = 0; offset < data.length; offset += 0x8000) {
    binary += String.fromCharCode(...data.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function retryAfterSeconds(value: string | null, fallback = 900): number {
  const seconds = Number.parseFloat(value || "");
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(86_400, Math.ceil(seconds)) : fallback;
}

async function dailyUsage(env: Env, resource: string): Promise<number> {
  const row = await env.DB.prepare("SELECT value FROM quota_daily_usage WHERE day = ? AND resource = ?")
    .bind(day(), resource).first<WorkflowRow>();
  return Number(row?.value) || 0;
}

async function deferJob(env: Env, jobId: string, code: string, deferSeconds = 900): Promise<void> {
  const now = new Date();
  const deferredUntil = new Date(now.getTime() + deferSeconds * 1000).toISOString();
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'deferred', deferred_until = ?, next_attempt_at = ?,
     last_safe_error_code = ?, processing_lease = '', updated_at = ? WHERE id = ?`,
  ).bind(deferredUntil, deferredUntil, code, now.toISOString(), jobId).run();
}

async function transcribeWithGroq(env: Env, audio: ArrayBuffer, mimeType: string, durationSec: number): Promise<string> {
  if (!env.GROQ_API_KEY) throw new ProviderError("groq_unconfigured");
  const notBefore = await env.DB.prepare("SELECT value FROM quota_ledger WHERE resource = 'groq_not_before_epoch'")
    .first<WorkflowRow>();
  if (count(notBefore?.value) > Math.floor(Date.now() / 1000)) throw new ProviderError("groq_rate_limited");
  if (await dailyUsage(env, "groq_audio_seconds") + durationSec > 28_800) throw new ProviderError("groq_daily_gate", 3_600);
  const form = new FormData();
  form.set("model", "whisper-large-v3-turbo");
  form.set("response_format", "verbose_json");
  const extension = ({ "audio/webm": "webm", "audio/mpeg": "mp3", "audio/mp4": "mp4", "audio/wav": "wav", "audio/ogg": "ogg" } as Record<string, string>)[mimeType] || "webm";
  form.set("file", new File([audio], `recording.${extension}`, { type: mimeType }));
  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: form,
  });
  const retrySeconds = retryAfterSeconds(response.headers.get("retry-after"));
  const remaining = Number(response.headers.get("x-ratelimit-remaining-requests"));
  if (response.status === 429) {
    await env.DB.prepare("UPDATE quota_ledger SET value = ?, updated_at = ? WHERE resource = 'groq_not_before_epoch'")
      .bind(Math.floor(Date.now() / 1000) + retrySeconds, new Date().toISOString()).run();
    throw new ProviderError("groq_rate_limited", retrySeconds);
  }
  if (!response.ok) throw new Error(`groq_${response.status}`);
  if (Number.isFinite(remaining) && remaining <= 0) {
    await env.DB.prepare("UPDATE quota_ledger SET value = ?, updated_at = ? WHERE resource = 'groq_not_before_epoch'")
      .bind(Math.floor(Date.now() / 1000) + retrySeconds, new Date().toISOString()).run();
  }
  const payload = await response.json() as Record<string, unknown>;
  const transcript = text(payload.text, 80_000);
  if (!transcript) throw new Error("groq_empty_transcript");
  await Promise.all([
    incrementDailyUsage(env, "groq_audio_seconds", durationSec),
    incrementDailyUsage(env, "groq_minutes", durationSec / 60),
  ]);
  return transcript;
}

async function completeTranscript(env: Env, job: WorkflowRow, transcript: string, provider: string, durationSec: number): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'done', provider = ?, model = 'whisper-large-v3-turbo', transcript_text = ?,
     segments_json = '[]', provider_minutes = ?, completed_at = ?, updated_at = ?, deferred_until = '',
     next_attempt_at = '', last_safe_error_code = '', processing_lease = '', sheets_synced_at = '' WHERE id = ?`,
  ).bind(provider, transcript, durationSec / 60, now, now, text(job.id)).run();
  await applyRetentionAfterTranscript(env, job);
  await audit(env, null, "transcription_completed", "transcription_job", text(job.id), { provider, durationSec });
}

async function processTranscriptionJob(env: Env, jobId: string): Promise<{ retry: boolean }> {
  const now = new Date().toISOString();
  const lease = crypto.randomUUID();
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'processing', attempts = attempts + 1, processing_lease = ?, updated_at = ?, last_safe_error_code = ''
     WHERE id = ? AND status IN ('queued', 'deferred', 'failed')`,
  ).bind(lease, now, jobId).run();
  const job = await env.DB.prepare(
    "SELECT * FROM transcription_jobs WHERE id = ? AND status = 'processing' AND processing_lease = ?",
  ).bind(jobId, lease).first<WorkflowRow>();
  if (!job) return { retry: false };
  try {
    const recording = await env.RECORDINGS.get(text(job.object_key));
    if (!recording || !("body" in recording) || !recording.body) throw new Error("recording_missing");
    const audio = await new Response(recording.body).arrayBuffer();
    const durationSec = Math.max(1, count(job.duration_sec));
    const estimatedNeurons = (durationSec / 60) * WHISPER_NEURONS_PER_MINUTE;
    const workersAiUsed = await dailyUsage(env, "workers_ai_neurons");
    let transcript = "";
    let provider = "";
    if (workersAiUsed + estimatedNeurons <= WORKERS_AI_DAILY_NEURON_GATE) {
      try {
        const result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: toBase64(audio), language: "en" });
        transcript = text(result.text || jsonObject(result.transcription_info).text, 80_000);
        if (!transcript) throw new Error("workers_ai_empty_transcript");
        provider = "workers_ai";
        await Promise.all([
          incrementDailyUsage(env, "workers_ai_neurons", estimatedNeurons),
          incrementDailyUsage(env, "workers_ai_minutes", durationSec / 60),
        ]);
      } catch (error) {
        const code = safeErrorCode(error);
        if (code !== "provider_rate_limited" && code !== "provider_quota") throw error;
      }
    }
    if (!transcript) {
      transcript = await transcribeWithGroq(env, audio, text(recording.httpMetadata?.contentType) || "audio/webm", durationSec);
      provider = "groq";
    }
    await completeTranscript(env, job, transcript, provider, durationSec);
    return { retry: false };
  } catch (error) {
    if (error instanceof ProviderError) {
      await deferJob(env, text(job.id), error.code, error.deferSeconds);
      await audit(env, null, "transcription_deferred", "transcription_job", text(job.id), { code: error.code });
      return { retry: false };
    }
    const code = safeErrorCode(error);
    const attempts = count(job.attempts);
    if (code === "provider_rate_limited" || code === "provider_quota") {
      await deferJob(env, text(job.id), code, 900);
      return { retry: false };
    }
    await env.DB.prepare(
      `UPDATE transcription_jobs SET status = 'failed', last_safe_error_code = ?, processing_lease = '', updated_at = ? WHERE id = ?`,
    ).bind(code, new Date().toISOString(), text(job.id)).run();
    await audit(env, null, "transcription_failed", "transcription_job", text(job.id), { code, attempts });
    return { retry: attempts < MAX_TRANSCRIPTION_ATTEMPTS };
  }
}

async function queueTranscriptionJob(env: Env, jobId: string): Promise<boolean> {
  try {
    await env.TRANSCRIPTION_QUEUE.send({ jobId });
    await incrementDailyUsage(env, "queue_messages", 1);
    return true;
  } catch {
    await deferJob(env, jobId, "queue_unavailable", 300);
    return false;
  }
}

async function handleTranscriptionJob(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const row = await recordingRow(env, user, text(payload?.recordingId || payload?.id, 100));
  if (!row) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  if (!text(row.log_id)) return jsonResponse({ error: "Save call result before transcription.", code: "recording_not_logged" }, 409);
  const job = await env.DB.prepare("SELECT * FROM transcription_jobs WHERE recording_key = ?")
    .bind(text(row.id)).first<WorkflowRow>();
  if (!job) return jsonResponse({ error: "Transcription job was not found.", code: "not_found" }, 404);
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'queued', deferred_until = '', next_attempt_at = '', last_safe_error_code = '', processing_lease = '', updated_at = ? WHERE id = ?`,
  ).bind(new Date().toISOString(), text(job.id)).run();
  const queued = await queueTranscriptionJob(env, text(job.id));
  return jsonResponse({ ok: queued, job: { id: text(job.id), status: queued ? "queued" : "deferred" } }, queued ? 200 : 503);
}

async function handleTranscriptionSettings(request: Request | null, env: Env): Promise<Response> {
  if (!request) {
    return jsonResponse({ provider: "managed", workersAiDailyGate: WORKERS_AI_DAILY_NEURON_GATE, groqConfigured: Boolean(env.GROQ_API_KEY) });
  }
  const payload = await readJson(request);
  const autoTranscribe = payload?.autoTranscribe ? "1" : "0";
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO worker_settings (key, value, updated_at) VALUES ('auto_transcribe', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(autoTranscribe, now).run();
  return jsonResponse({ ok: true, settings: { autoTranscribe: autoTranscribe === "1", provider: "managed" } });
}

function pemBytes(value: string): ArrayBuffer {
  const compact = value.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s+/g, "");
  const binary = atob(compact);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

async function googleAccessToken(env: Env): Promise<string> {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new ProviderError("sheets_credentials_missing", 900);
  let credentials: Record<string, unknown>;
  try {
    credentials = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as Record<string, unknown>;
  } catch {
    throw new ProviderError("sheets_credentials_invalid", 3_600);
  }
  const email = text(credentials.client_email, 320);
  const privateKey = text(credentials.private_key, 8_000);
  if (!email || !privateKey) throw new ProviderError("sheets_credentials_invalid", 3_600);
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64url(encoder.encode(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3_500,
  })));
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("pkcs8", pemBytes(privateKey), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch {
    throw new ProviderError("sheets_credentials_invalid", 3_600);
  }
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(`${header}.${claims}`));
  const assertion = `${header}.${claims}.${base64url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new ProviderError("sheets_auth_failed", retryAfterSeconds(response.headers.get("retry-after")));
  const payload = await response.json() as Record<string, unknown>;
  const token = text(payload.access_token, 4_000);
  if (!token) throw new ProviderError("sheets_auth_failed", 900);
  return token;
}

async function workerSetting(env: Env, key: string): Promise<string> {
  const row = await env.DB.prepare("SELECT value FROM worker_settings WHERE key = ?").bind(key).first<WorkflowRow>();
  return text(row?.value, 240);
}

async function sheetsStatus(env: Env) {
  const [spreadsheetId, enabled, state, pending] = await Promise.all([
    workerSetting(env, "google_sheets_id"),
    workerSetting(env, "google_sheets_enabled"),
    env.DB.prepare("SELECT stream, next_row, last_synced_at, last_safe_error_code FROM sheet_sync_state ORDER BY stream").all<WorkflowRow>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS count FROM call_logs l LEFT JOIN sheet_sync_rows sr ON sr.stream = 'events' AND sr.source_id = 'log:' || l.id
       LEFT JOIN transcription_jobs tj ON tj.log_id = l.id
       WHERE sr.synced_at IS NULL OR sr.synced_at = '' OR (tj.status = 'done' AND tj.sheets_synced_at = '')`,
    ).first<WorkflowRow>(),
  ]);
  const cursor = (state.results || []).map((row) => ({
    stream: text(row.stream),
    nextRow: count(row.next_row),
    lastSyncedAt: text(row.last_synced_at),
    lastSafeErrorCode: text(row.last_safe_error_code),
  }));
  const credentialConfigured = Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const syncEnabled = enabled !== "0";
  return {
    configured: Boolean(spreadsheetId),
    enabled: syncEnabled,
    credentialConfigured,
    dependenciesAvailable: true,
    credentialsPresent: credentialConfigured,
    ready: Boolean(spreadsheetId) && credentialConfigured && syncEnabled,
    autoSyncMinutes: syncEnabled ? 15 : 0,
    lastSyncAt: cursor.reduce((latest, row) => row.lastSyncedAt > latest ? row.lastSyncedAt : latest, ""),
    lastError: cursor.find((row) => row.lastSafeErrorCode)?.lastSafeErrorCode || "",
    credentialsPath: "Cloudflare Worker secret GOOGLE_SERVICE_ACCOUNT_JSON",
    pendingRows: count(pending?.count),
    cursor,
  };
}

async function googleRequest(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`https://sheets.googleapis.com/v4/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
}

async function ensureGoogleSheet(token: string, spreadsheetId: string): Promise<void> {
  const metadata = await googleRequest(token, `spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`);
  if (!metadata.ok) throw new ProviderError("sheets_unavailable", retryAfterSeconds(metadata.headers.get("retry-after")));
  const payload = await metadata.json() as { sheets?: Array<{ properties?: { title?: string } }> };
  if ((payload.sheets || []).some((sheet) => sheet.properties?.title === "VoiceCake")) return;
  const created = await googleRequest(token, `spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: "VoiceCake" } } }] }),
  });
  if (!created.ok) throw new ProviderError("sheets_unavailable", retryAfterSeconds(created.headers.get("retry-after")));
}

async function allocateSheetRow(env: Env, sourceId: string): Promise<number> {
  const existing = await env.DB.prepare("SELECT row_number FROM sheet_sync_rows WHERE stream = 'events' AND source_id = ?")
    .bind(sourceId).first<WorkflowRow>();
  if (existing) return count(existing.row_number);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO sheet_sync_state (stream, next_row, last_synced_at, last_safe_error_code, updated_at)
     VALUES ('events', 2, '', '', ?)`,
  ).bind(now).run();
  const allocation = await env.DB.prepare(
    "UPDATE sheet_sync_state SET next_row = next_row + 1, updated_at = ? WHERE stream = 'events' RETURNING next_row - 1 AS row_number",
  ).bind(now).first<WorkflowRow>();
  const rowNumber = count(allocation?.row_number);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO sheet_sync_rows (stream, source_id, row_number, synced_at, updated_at)
     VALUES ('events', ?, ?, '', ?)`,
  ).bind(sourceId, rowNumber, now).run();
  const row = await env.DB.prepare("SELECT row_number FROM sheet_sync_rows WHERE stream = 'events' AND source_id = ?")
    .bind(sourceId).first<WorkflowRow>();
  return count(row?.row_number);
}

async function runSheetsSync(env: Env): Promise<{ written: number; pending: number }> {
  const spreadsheetId = await workerSetting(env, "google_sheets_id");
  if (!spreadsheetId) throw new ProviderError("sheets_not_configured", 900);
  if ((await workerSetting(env, "google_sheets_enabled")) === "0") return { written: 0, pending: 0 };
  const rows = await env.DB.prepare(
    `SELECT l.id, l.created_at, l.campaign_id, l.lead_id, l.outcome, l.duration_sec, tj.status AS transcription_status,
            tj.transcript_text, tj.sheets_synced_at, sr.row_number, sr.synced_at
     FROM call_logs l LEFT JOIN transcription_jobs tj ON tj.log_id = l.id
     LEFT JOIN sheet_sync_rows sr ON sr.stream = 'events' AND sr.source_id = 'log:' || l.id
     WHERE sr.synced_at IS NULL OR sr.synced_at = '' OR (tj.status = 'done' AND tj.sheets_synced_at = '')
     ORDER BY l.created_at ASC LIMIT 20`,
  ).all<WorkflowRow>();
  const selected = rows.results || [];
  if (!selected.length) return { written: 0, pending: 0 };
  const token = await googleAccessToken(env);
  await ensureGoogleSheet(token, spreadsheetId);
  const updates: Array<{ range: string; values: unknown[][] }> = [{
    range: "VoiceCake!A1:H1",
    values: [["type", "source_id", "updated_at", "campaign_id", "lead_id", "outcome", "duration_sec", "transcript"]],
  }];
  for (const row of selected) {
    const sourceId = `log:${text(row.id)}`;
    const rowNumber = count(row.row_number) || await allocateSheetRow(env, sourceId);
    updates.push({
      range: `VoiceCake!A${rowNumber}:H${rowNumber}`,
      values: [["call", sourceId, text(row.created_at), text(row.campaign_id), text(row.lead_id), text(row.outcome), count(row.duration_sec),
        text(row.transcription_status) === "done" ? text(row.transcript_text, 80_000) : ""]],
    });
  }
  const response = await googleRequest(token, `spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ valueInputOption: "RAW", data: updates }),
  });
  if (!response.ok) throw new ProviderError("sheets_write_failed", retryAfterSeconds(response.headers.get("retry-after")));
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare("UPDATE sheet_sync_state SET last_synced_at = ?, last_safe_error_code = '', updated_at = ? WHERE stream = 'events'").bind(now, now),
  ];
  for (const row of selected) {
    statements.push(
      env.DB.prepare("UPDATE sheet_sync_rows SET synced_at = ?, updated_at = ? WHERE stream = 'events' AND source_id = ?")
        .bind(now, now, `log:${text(row.id)}`),
    );
    if (text(row.transcription_status) === "done") {
      statements.push(env.DB.prepare("UPDATE transcription_jobs SET sheets_synced_at = ?, updated_at = ? WHERE log_id = ?")
        .bind(now, now, text(row.id)));
    }
  }
  await env.DB.batch(statements);
  return { written: selected.length, pending: Math.max(0, selected.length - 20) };
}

async function recordSheetsError(env: Env, code: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE sheet_sync_state SET last_safe_error_code = ?, updated_at = ? WHERE stream = 'events'",
  ).bind(code, now).run();
}

async function handleSheetsSettings(request: Request | null, env: Env): Promise<Response> {
  if (!request) return jsonResponse(await sheetsStatus(env));
  const payload = await readJson(request);
  const spreadsheetId = text(payload?.spreadsheetId || payload?.sheetId, 200);
  if (spreadsheetId && !/^[A-Za-z0-9_-]{20,200}$/.test(spreadsheetId)) {
    return jsonResponse({ error: "A valid spreadsheet ID is required.", code: "invalid_request" }, 400);
  }
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  if (spreadsheetId) statements.push(env.DB.prepare(
    `INSERT INTO worker_settings (key, value, updated_at) VALUES ('google_sheets_id', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(spreadsheetId, now));
  if (typeof payload?.enabled === "boolean") statements.push(env.DB.prepare(
    `INSERT INTO worker_settings (key, value, updated_at) VALUES ('google_sheets_enabled', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(payload.enabled ? "1" : "0", now));
  if (!statements.length) return jsonResponse({ error: "No Sheets settings were supplied.", code: "invalid_request" }, 400);
  await env.DB.batch(statements);
  return jsonResponse({ ok: true, status: await sheetsStatus(env) });
}

async function handleSheetsRun(env: Env, user: SessionUser): Promise<Response> {
  try {
    const result = await runSheetsSync(env);
    await audit(env, user.id, "sheets_sync_completed", "google_sheets", "events", result);
    return jsonResponse({ ok: true, ...result, status: await sheetsStatus(env) });
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : safeErrorCode(error);
    await recordSheetsError(env, code);
    return jsonResponse({ error: "Sheets sync is not currently available.", code, status: await sheetsStatus(env) }, 503);
  }
}

async function handleRecordingDelete(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  if (!payload?.confirm) return jsonResponse({ error: "Confirm audio deletion explicitly.", code: "confirmation_required" }, 400);
  const ids = Array.isArray(payload.recordingIds)
    ? payload.recordingIds.map((value) => text(value, 100))
    : Array.isArray(payload.items) ? payload.items.map((item) => text(jsonObject(item).id, 100)) : [];
  const deleted: string[] = [];
  const skipped: string[] = [];
  let bytesFreed = 0;
  for (const recordingId of [...new Set(ids.filter(Boolean))].slice(0, 100)) {
    const row = await recordingRow(env, user, recordingId);
    if (!row || text(row.upload_status) !== "uploaded") {
      skipped.push(recordingId);
      continue;
    }
    try {
      await env.RECORDINGS.delete(text(row.object_key));
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE recording_objects SET upload_status = 'deleted', retention_status = 'deleted', retention_reason = 'owner_deleted',
           deleted_at = ?, updated_at = ? WHERE id = ?`,
        ).bind(now, now, recordingId),
        env.DB.prepare(
          `UPDATE transcription_jobs SET status = 'skipped', skip_reason = 'recording_deleted', last_safe_error_code = 'recording_deleted',
           completed_at = ?, processing_lease = '', updated_at = ?
           WHERE recording_key = ? AND status IN ('queued', 'transcribing', 'deferred')`,
        ).bind(now, now, recordingId),
      ]);
      await releaseR2Bytes(env, count(row.size_bytes));
      bytesFreed += count(row.size_bytes);
      deleted.push(recordingId);
      await audit(env, user.id, "recording_deleted", "recording", recordingId);
    } catch {
      skipped.push(recordingId);
    }
  }
  return jsonResponse({ ok: !skipped.length, deletedCount: deleted.length, skippedCount: skipped.length, bytesFreed, deleted, skipped });
}

async function requeueDeferredJobs(env: Env): Promise<void> {
  const now = new Date().toISOString();
  const jobs = await env.DB.prepare(
    `SELECT id FROM transcription_jobs WHERE status = 'deferred' AND deferred_until <> '' AND deferred_until <= ?
     ORDER BY deferred_until LIMIT 100`,
  ).bind(now).all<WorkflowRow>();
  for (const row of jobs.results || []) {
    const jobId = text(row.id);
    try {
      await env.TRANSCRIPTION_QUEUE.send({ jobId });
      await env.DB.prepare(
        "UPDATE transcription_jobs SET status = 'queued', processing_lease = '', updated_at = ? WHERE id = ? AND status = 'deferred'",
      ).bind(new Date().toISOString(), jobId).run();
      await incrementDailyUsage(env, "queue_messages", 1);
    } catch {
      // Durable deferred state remains source of truth for next scheduled attempt.
    }
  }
}

async function reconcileR2Usage(env: Env): Promise<void> {
  let cursor: string | undefined;
  let total = 0;
  do {
    const page = await env.RECORDINGS.list({ cursor, limit: 1_000, prefix: recordingPrefix(env) });
    total += page.objects.reduce((sum, object) => sum + object.size, 0);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await env.DB.prepare("UPDATE quota_ledger SET value = ?, updated_at = ? WHERE resource = 'r2_bytes'")
    .bind(total, new Date().toISOString()).run();
}

async function runScheduledWork(env: Env): Promise<void> {
  await requeueDeferredJobs(env);
  await retentionCleanup(env, false, true, null);
  await reconcileR2Usage(env);
  try {
    await runSheetsSync(env);
  } catch (error) {
    await recordSheetsError(env, error instanceof ProviderError ? error.code : safeErrorCode(error));
  }
}

async function handleQueue(batch: QueueBatch<unknown>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    let payload = jsonObject(message.body);
    if (!Object.keys(payload).length && typeof message.body === "string") {
      try {
        payload = jsonObject(JSON.parse(message.body));
      } catch {
        payload = {};
      }
    }
    const jobId = text(payload.jobId, 100);
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
      message.ack();
      continue;
    }
    const result = await processTranscriptionJob(env, jobId);
    if (result.retry) message.retry({ delaySeconds: 60 });
    else message.ack();
  }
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
  if (routeKey === "GET /api/campaign-options") return campaignOptions(env, auth.user);
  if (routeKey === "GET /api/campaign-setters") return campaignSetters(env, auth.user);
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
  if (routeKey === "GET /api/recordings") return handleRecordings(env, auth.user, url.searchParams.get("reconcile") === "true");
  if (routeKey === "POST /api/recordings") return handleRecordingUpload(request, env, auth.user);
  if (routeKey === "GET /api/recording-audio") return handleRecordingAudio(env, auth.user, url);
  if (routeKey === "POST /api/recording-review") return handleRecordingReview(request, env, auth.user);
  if (routeKey === "POST /api/recording-retention-keep") return handleRetentionKeep(request, env, auth.user);
  if (routeKey === "POST /api/recording-retention-cleanup") {
    const payload = await readJson(request);
    const report = await retentionCleanup(env, payload?.dryRun !== false, Boolean(payload?.confirm), auth.user.id);
    return "error" in report ? jsonResponse(report, 400) : jsonResponse(report);
  }
  if (routeKey === "POST /api/recording-delete") return handleRecordingDelete(request, env, auth.user);
  if (routeKey === "GET /api/transcription-settings") return handleTranscriptionSettings(null, env);
  if (routeKey === "POST /api/transcription-settings") return handleTranscriptionSettings(request, env);
  if (routeKey === "POST /api/transcription-job") return handleTranscriptionJob(request, env, auth.user);
  if (routeKey === "GET /api/google-sheets-sync" || routeKey === "GET /api/google-transcript-sheets-sync") return handleSheetsSettings(null, env);
  if (routeKey === "POST /api/google-sheets-sync" || routeKey === "POST /api/google-transcript-sheets-sync") return handleSheetsSettings(request, env);
  if (routeKey === "POST /api/google-sheets-sync/run" || routeKey === "POST /api/google-transcript-sheets-sync/run") return handleSheetsRun(env, auth.user);
  if (routeKey === "POST /api/open-recording") return jsonResponse({ error: "Use authenticated browser playback.", code: "unsupported" }, 410);
  if (routeKey === "GET /api/kpi-options") return kpiOptions(env, auth.user);
  if (routeKey === "GET /api/kpis") return kpis(env, auth.user, url);
  if (routeKey === "GET /api/export/console" || routeKey === "GET /api/export/leads.csv" || routeKey === "GET /api/export/logs.csv" || routeKey === "GET /api/export/updated.xlsx") {
    return exports(env, auth.user, path);
  }
  if (routeKey === "POST /api/import-leads") return handleImportLeads(request, env, auth.user);
  if (routeKey === "POST /api/delete-lead-list") return handleDeleteLeadList(request, env, auth.user);
  if (routeKey === "GET /api/leads" || routeKey === "GET /api/leads-dashboard") {
    return handleLeadsList(env, url, routeKey === "GET /api/leads-dashboard");
  }
  if (routeKey === "GET /api/lead-detail" || routeKey === "GET /api/lead-history") {
    const leadId = text(url.searchParams.get("leadId"), 100);
    const lead = await accessibleLead(env, auth.user, leadId, text(url.searchParams.get("campaignId"), 100));
    if (!lead) return auth.user.role === "setter" ? forbidden() : jsonResponse({ error: "Lead was not found.", code: "not_found" }, 404);
    const full = { ...lead, ...((await poolLeadRow(env, leadId)) || {}) };
    if (routeKey === "GET /api/lead-history") {
      const result = await env.DB.prepare("SELECT * FROM call_logs WHERE lead_id = ? ORDER BY created_at DESC LIMIT 500").bind(leadId).all<WorkflowRow>();
      return jsonResponse({ lead: leadPayload(full), logs: (result.results || []).map(logPayload) });
    }
    return jsonResponse({ lead: leadPayload(full), outcomes: {} });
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
  async queue(batch: QueueBatch<unknown>, env: Env): Promise<void> {
    await handleQueue(batch, env);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduledWork(env));
  },
};
