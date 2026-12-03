import type { Recording, TranscriptionStatus } from "../../shared/api";
import { Env, SessionUser, WorkflowRow } from "./types";
import { audit, auditStatement, count, day, forbidden, jsonArray, jsonObject, jsonResponse, readJson, text } from "./util";
import { accessibleLead } from "./leads";
import { visibleCampaignIds } from "./campaigns";

const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

const R2_WARNING_BYTES = 7 * 1024 * 1024 * 1024;

const R2_GATE_BYTES = 8 * 1024 * 1024 * 1024;

const SUPPORTED_AUDIO_TYPES = new Set(["audio/webm", "audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg"]);

function recordingPrefix(env: Env): string {
  return env.R2_PREFIX || "";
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

async function recordingScope(env: Env, user: SessionUser): Promise<{ clause: string; values: unknown[] }> {
  if (user.role === "owner") return { clause: "", values: [] };
  if (user.role === "setter") return { clause: " AND ru.setter_user_id = ?", values: [user.id] };
  const campaignIds = await visibleCampaignIds(env, user);
  return campaignIds.length
    ? { clause: ` AND ru.campaign_id IN (${campaignIds.map(() => "?").join(",")})`, values: campaignIds }
    : { clause: " AND 1 = 0", values: [] };
}

// Recording with its upload, call log, transcription job and review.
const RECORDING_SELECT = `SELECT ro.*, ru.campaign_id, ru.lead_id AS upload_lead_id, ru.setter_user_id AS upload_setter_user_id,
    l.created_at AS log_created_at, l.business_name, l.phone, l.sheet_name, l.outcome, l.outcome_label,
    l.notes, l.duration_sec AS log_duration_sec, l.decision_maker_name, l.decision_maker_role, l.decision_makers_json, tj.id AS transcription_id, tj.status AS transcription_status,
    tj.transcript_text, tj.provider AS transcription_provider, tj.model AS transcription_model,
    tj.last_safe_error_code AS transcription_error, tj.updated_at AS transcription_updated_at,
    rr.review_status, rr.review_notes
  FROM recording_objects ro JOIN recording_uploads ru ON ru.object_key = ro.object_key
  LEFT JOIN call_logs l ON l.id = ro.log_id
  LEFT JOIN transcription_jobs tj ON tj.recording_key = ro.id
  LEFT JOIN recording_reviews rr ON rr.recording_key = ro.id`;

export async function recordingRow(env: Env, user: SessionUser, recordingId: string): Promise<WorkflowRow | null> {
  if (!recordingId) return null;
  const scope = await recordingScope(env, user);
  const query = `${RECORDING_SELECT}
                 WHERE ro.id = ?${scope.clause} LIMIT 1`;
  return env.DB.prepare(query).bind(recordingId, ...scope.values).first<WorkflowRow>();
}

function decisionMakersFrom(row: WorkflowRow) {
  const listed = jsonArray(row.decision_makers_json).map((item) => jsonObject(item)).map((item) => ({ name: text(item.name, 200), role: text(item.role, 200) }));
  const people = listed.filter((item) => item.name || item.role);
  if (people.length) return people;
  const single = { name: text(row.decision_maker_name, 200), role: text(row.decision_maker_role, 200) };
  return single.name || single.role ? [single] : [];
}

function recordingPayload(row: WorkflowRow): Recording {
  const transcriptionStatus = (text(row.transcription_status) || (text(row.log_id) ? "queued" : "pending_log")) as TranscriptionStatus;
  return {
    id: text(row.id),
    recordingId: text(row.id),
    source: text(row.log_id) ? "log" : "upload",
    leadId: text(row.upload_lead_id),
    createdAt: text(row.log_created_at) || text(row.created_at),
    businessName: text(row.business_name) || "Lead",
    decisionMakers: decisionMakersFrom(row),
    phone: text(row.phone),
    sheetName: text(row.sheet_name),
    outcome: text(row.outcome),
    outcomeLabel: text(row.outcome_label) || text(row.outcome),
    notes: text(row.notes),
    durationSec: count(row.log_duration_sec) || count(row.duration_sec),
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
      provider: text(row.transcription_provider),
      model: text(row.transcription_model),
      error: text(row.transcription_error),
      updatedAt: text(row.transcription_updated_at),
      transcriptText: text(row.transcript_text, 80_000),
      hasTranscript: Boolean(text(row.transcript_text)),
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

export async function handleRecordingUpload(request: Request, env: Env, user: SessionUser): Promise<Response> {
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

export async function handleRecordingAudio(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const row = await recordingRow(env, user, text(url.searchParams.get("recordingId") || url.searchParams.get("id"), 100));
  if (!row || text(row.upload_status) !== "uploaded" || text(row.deleted_at)) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  const object = await env.RECORDINGS.get(text(row.object_key));
  if (!object || !("body" in object) || !object.body) return jsonResponse({ error: "Recording was not found.", code: "not_found" }, 404);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": text(row.mime_type) || "application/octet-stream",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-VoiceCake-Worker": "1",
  });
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", text(row.mime_type) || headers.get("Content-Type") || "application/octet-stream");
  return new Response(object.body, { headers });
}

export async function handleRecordings(env: Env, user: SessionUser, reconcile = false): Promise<Response> {
  if (reconcile && user.role === "owner") await reconcileR2Usage(env);
  const scope = await recordingScope(env, user);
  const query = `${RECORDING_SELECT}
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

export async function applyRetentionAfterTranscript(env: Env, job: WorkflowRow): Promise<void> {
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
    auditStatement(env, null, "recording_retention_evaluated", "recording", text(row.id), decision),
  ]);
}

export async function retentionCleanup(env: Env, dryRun: boolean, confirm: boolean, actorUserId: string | null): Promise<Record<string, unknown>> {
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

export async function handleRetentionKeep(request: Request, env: Env, user: SessionUser): Promise<Response> {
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

export async function handleRecordingReview(request: Request, env: Env, user: SessionUser): Promise<Response> {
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

export async function handleRecordingDelete(request: Request, env: Env, user: SessionUser): Promise<Response> {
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

export async function reconcileR2Usage(env: Env): Promise<void> {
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

export async function handleTranscriptDownload(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const id = text(url.searchParams.get("id"), 100);
  const job = await env.DB.prepare("SELECT * FROM transcription_jobs WHERE id = ? AND status = 'done'").bind(id).first<WorkflowRow>();
  if (!job || !(await recordingRow(env, user, text(job.recording_key)))) {
    return jsonResponse({ error: "Transcript was not found.", code: "not_found" }, 404);
  }
  const json = url.searchParams.get("format") === "json";
  const body = json
    ? JSON.stringify({ id, leadId: job.lead_id, outcome: job.outcome, durationSec: job.duration_sec, provider: job.provider,
        model: job.model, completedAt: job.completed_at, text: job.transcript_text, segments: jsonArray(job.segments_json) }, null, 2)
    : text(job.transcript_text, 1_000_000);
  return new Response(body, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": json ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="transcript-${id.slice(0, 8)}.${json ? "json" : "txt"}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
