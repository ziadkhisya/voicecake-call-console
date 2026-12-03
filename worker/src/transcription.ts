import { Env, QueueBatch, SessionUser, WorkflowRow } from "./types";
import { ProviderError, audit, count, day, incrementDailyUsage, jsonObject, jsonResponse, readJson, safeErrorCode, text } from "./util";
import { applyRetentionAfterTranscript, recordingRow } from "./recordings";

export const WORKERS_AI_DAILY_NEURON_GATE = 9_500;

export const WHISPER_NEURONS_PER_MINUTE = 46.63;

export const MAX_TRANSCRIPTION_ATTEMPTS = 3;

export function toBase64(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let offset = 0; offset < data.length; offset += 0x8000) {
    binary += String.fromCharCode(...data.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export function retryAfterSeconds(value: string | null, fallback = 900): number {
  const seconds = Number.parseFloat(value || "");
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(86_400, Math.ceil(seconds)) : fallback;
}

export async function dailyUsage(env: Env, resource: string): Promise<number> {
  const row = await env.DB.prepare("SELECT value FROM quota_daily_usage WHERE day = ? AND resource = ?")
    .bind(day(), resource).first<WorkflowRow>();
  return Number(row?.value) || 0;
}

export async function deferJob(env: Env, jobId: string, code: string, deferSeconds = 900): Promise<void> {
  const now = new Date();
  const deferredUntil = new Date(now.getTime() + deferSeconds * 1000).toISOString();
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'deferred', deferred_until = ?, next_attempt_at = ?,
     last_safe_error_code = ?, processing_lease = '', updated_at = ? WHERE id = ?`,
  ).bind(deferredUntil, deferredUntil, code, now.toISOString(), jobId).run();
}

export async function transcribeWithGroq(env: Env, audio: ArrayBuffer, mimeType: string, durationSec: number): Promise<string> {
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

export async function completeTranscript(env: Env, job: WorkflowRow, transcript: string, provider: string, durationSec: number): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE transcription_jobs SET status = 'done', provider = ?, model = 'whisper-large-v3-turbo', transcript_text = ?,
     segments_json = '[]', provider_minutes = ?, completed_at = ?, updated_at = ?, deferred_until = '',
     next_attempt_at = '', last_safe_error_code = '', processing_lease = '', sheets_synced_at = '' WHERE id = ?`,
  ).bind(provider, transcript, durationSec / 60, now, now, text(job.id)).run();
  await applyRetentionAfterTranscript(env, job);
  await audit(env, null, "transcription_completed", "transcription_job", text(job.id), { provider, durationSec });
}

export async function processTranscriptionJob(env: Env, jobId: string): Promise<{ retry: boolean }> {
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

export async function queueTranscriptionJob(env: Env, jobId: string): Promise<boolean> {
  try {
    await env.TRANSCRIPTION_QUEUE.send({ jobId });
    await incrementDailyUsage(env, "queue_messages", 1);
    return true;
  } catch {
    await deferJob(env, jobId, "queue_unavailable", 300);
    return false;
  }
}

export async function handleTranscriptionJob(request: Request, env: Env, user: SessionUser): Promise<Response> {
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

export async function handleTranscriptionSettings(request: Request | null, env: Env): Promise<Response> {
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

export async function requeueDeferredJobs(env: Env): Promise<void> {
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

export async function handleQueue(batch: QueueBatch<unknown>, env: Env): Promise<void> {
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
