import { D1PreparedStatement, Env, SessionUser, WorkflowRow } from "./types";
import { ProviderError, audit, count, encoder, jsonResponse, readJson, safeErrorCode, text, workerSetting } from "./util";
import { base64url } from "./auth";
import { retryAfterSeconds } from "./transcription";

export function pemBytes(value: string): ArrayBuffer {
  const compact = value.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s+/g, "");
  const binary = atob(compact);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

export async function googleAccessToken(env: Env): Promise<string> {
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

export async function sheetsStatus(env: Env) {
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

export async function googleRequest(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`https://sheets.googleapis.com/v4/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
}

export async function ensureGoogleSheet(token: string, spreadsheetId: string): Promise<void> {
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

export async function allocateSheetRow(env: Env, sourceId: string): Promise<number> {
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

export async function runSheetsSync(env: Env): Promise<{ written: number; pending: number }> {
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

export async function recordSheetsError(env: Env, code: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE sheet_sync_state SET last_safe_error_code = ?, updated_at = ? WHERE stream = 'events'",
  ).bind(code, now).run();
}

export async function handleSheetsSettings(request: Request | null, env: Env): Promise<Response> {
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

export async function handleSheetsRun(env: Env, user: SessionUser): Promise<Response> {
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
