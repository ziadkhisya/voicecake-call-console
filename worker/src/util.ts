import { Env, WorkflowRow } from "./types";

export const encoder = new TextEncoder();

export function jsonResponse(payload: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-VoiceCake-Worker": "1",
      ...extraHeaders,
    },
  });
}

export function forbidden(): Response {
  return jsonResponse({ error: "Access denied.", code: "forbidden" }, 403);
}

export async function readJson(request: Request, maximumBytes = 16_384): Promise<Record<string, unknown> | null> {
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > maximumBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function text(value: unknown, maximum = 4000): string {
  return String(value ?? "").trim().slice(0, maximum);
}

export function count(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function jsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(text(value, 20_000) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function jsonArray(value: unknown): unknown[] {
  try {
    const parsed = JSON.parse(text(value, 20_000) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function day(value = new Date().toISOString()): string {
  return value.slice(0, 10);
}

export function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function rawJsonResponse(body: string): Response {
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

export function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
  return Array.isArray(value) ? [...new Set(value.map((item) => text(item, maxLength)).filter(Boolean))].slice(0, maxItems) : [];
}

export function safeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("429") || message.includes("rate")) return "provider_rate_limited";
  if (message.includes("quota")) return "provider_quota";
  if (message.includes("401") || message.includes("403")) return "provider_auth";
  if (message.includes("timeout") || message.includes("network")) return "provider_unavailable";
  return "provider_failed";
}

export function auditStatement(env: Env, actorUserId: string | null, eventType: string, targetType: string, targetId: string, detail: object = {}) {
  return env.DB.prepare(
    `INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), actorUserId, eventType, targetType, targetId, JSON.stringify(detail), new Date().toISOString());
}

export async function audit(...args: Parameters<typeof auditStatement>) {
  await auditStatement(...args).run();
}

export async function incrementDailyUsage(env: Env, resource: string, value: number): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO quota_daily_usage (day, resource, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(day, resource) DO UPDATE SET value = value + excluded.value, updated_at = excluded.updated_at`,
  ).bind(day(now), resource, value, now).run();
}

export class ProviderError extends Error {
  constructor(readonly code: string, readonly deferSeconds = 900) {
    super(code);
  }
}

export async function workerSetting(env: Env, key: string): Promise<string> {
  const row = await env.DB.prepare("SELECT value FROM worker_settings WHERE key = ?").bind(key).first<WorkflowRow>();
  return text(row?.value, 240);
}
