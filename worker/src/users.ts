import { Env, Role, SessionUser, UserRow, UserStatus, WorkflowRow } from "./types";
import { auditStatement, forbidden, jsonResponse, readJson, text } from "./util";
import { createCredentialVerifier, randomToken } from "./auth";

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export const ALL_ROLES = new Set<Role>(["owner", "director", "manager", "setter"]);

export function userPayload(row: UserRow) {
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

export function capabilitiesFor(role: Role) {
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

export function sessionUser(row: UserRow): SessionUser {
  return { ...userPayload(row), capabilities: capabilitiesFor(row.role) };
}

export function normalizeUsername(value: unknown): string | null {
  const username = String(value ?? "").trim().toLowerCase();
  return USERNAME_PATTERN.test(username) ? username : null;
}

export function normalizeRole(value: unknown, fallback: Role = "setter"): Role | null {
  const role = String(value ?? fallback).trim().toLowerCase() as Role;
  return ALL_ROLES.has(role) ? role : null;
}

export function normalizeStatus(value: unknown, fallback: UserStatus = "active"): UserStatus | null {
  const status = String(value ?? fallback).trim().toLowerCase() as UserStatus;
  return status === "active" || status === "disabled" ? status : null;
}

export function normalizeEmail(value: unknown, username: string): string | null {
  const email = String(value || `${username}@voicecake.test`).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.test$/.test(email) ? email : null;
}

export function configPayload(user: SessionUser) {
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

export async function handleUsers(request: Request, env: Env, actor: SessionUser): Promise<Response> {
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
      auditStatement(env, actor.id, "user_created", "user", id, { role, supervisorUserId }),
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
      auditStatement(env, actor.id, "user_password_reset", "user", id),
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
    auditStatement(env, actor.id, "user_updated", "user", id, { role, status, supervisorUserId }),
  ];
  if (existing.role !== role || existing.status !== status) statements.push(env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(id));
  await env.DB.batch(statements);
  const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
  return jsonResponse({ ok: true, user: userPayload(row as UserRow) });
}

export function rolesActorCanCreate(actor: SessionUser): Set<Role> {
  if (actor.role === "owner") return new Set<Role>(["director", "manager", "setter"]);
  if (actor.role === "director") return new Set<Role>(["manager", "setter"]);
  if (actor.role === "manager") return new Set<Role>(["setter"]);
  return new Set<Role>();
}

export async function managerIdsForActor(env: Env, actor: SessionUser): Promise<string[]> {
  const query = actor.role === "owner"
    ? env.DB.prepare("SELECT id FROM users WHERE role = 'manager' AND status = 'active' ORDER BY display_name COLLATE NOCASE")
    : actor.role === "director"
      ? env.DB.prepare("SELECT id FROM users WHERE role = 'manager' AND status = 'active' AND supervisor_user_id = ? ORDER BY display_name COLLATE NOCASE").bind(actor.id)
      : actor.role === "manager" ? env.DB.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").bind(actor.id) : null;
  const result = query ? await query.all<WorkflowRow>() : { results: [] };
  return (result.results || []).map((row) => text(row.id, 100)).filter(Boolean);
}

export async function visibleSetterRows(env: Env, actor: SessionUser, activeOnly = false): Promise<WorkflowRow[]> {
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

export async function canManageUser(env: Env, actor: SessionUser, target: UserRow): Promise<boolean> {
  if (actor.role === "owner") return target.role !== "owner" || target.id === actor.id;
  if (actor.role === "manager") return target.role === "setter" && target.supervisor_user_id === actor.id;
  if (actor.role !== "director") return false;
  if (target.role === "manager") return target.supervisor_user_id === actor.id;
  if (target.role !== "setter") return false;
  const manager = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'manager' AND supervisor_user_id = ?")
    .bind(target.supervisor_user_id || "", actor.id).first<WorkflowRow>();
  return Boolean(manager);
}

export async function resolveSupervisorUserId(env: Env, actor: SessionUser, role: Role, value: unknown): Promise<string | null> {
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

export async function listUsers(env: Env, actor: SessionUser): Promise<Response> {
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
