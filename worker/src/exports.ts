/**
 * Excel exports, modelled on the old desktop app (export_console_bundle and export_updated_xlsx):
 * - Console export panel, Excel format: the chosen data (logs, performance, transcriptions,
 *   call analysis pack, everything) for the chosen period, one worksheet per table.
 * - "Export XLSX" (Leads and Logs pages): every imported lead list as its own worksheet with
 *   the original columns plus the latest call status.
 */
import { CALLBACK_OUTCOMES, MEETING_OUTCOMES as BOOKED_OUTCOMES, OUTCOME_LABELS } from "../../shared/outcomes";
import { kpiPayload, listLogs, logPayload } from "./calls";
import { Env, SessionUser, WorkflowRow } from "./types";
import { count, day, jsonArray, jsonResponse, text } from "./util";
import { XlsxCell, XlsxSheet, xlsxResponse } from "./xlsx";

type Row = Record<string, unknown>;

const EXPORT_LOG_FIELDS = [
  "createdAt", "leadId", "sheetName", "rowNumber", "businessName", "decisionMakerName", "decisionMakerRole", "category",
  "address", "phone", "website", "googleRating", "googleMapsUrl", "outcome", "outcomeLabel", "notes", "callbackAt",
  "callbackTimezone", "meetingAt", "durationSec", "recordingFile", "campaignId",
];

const ANALYSIS_PACK_FIELDS = [
  "selectedReason", "createdAt", "leadId", "logId", "sheetName", "rowNumber", "campaignId", "businessName", "decisionMakerName",
  "decisionMakerRole", "category", "address", "phone", "website", "googleRating", "googleMapsUrl", "outcome", "outcomeLabel",
  "notes", "callbackAt", "callbackTimezone", "meetingAt", "durationSec", "recordingFile", "transcriptStatus", "transcriptText",
  "transcriptPath", "transcriptJsonPath",
];

// Call analysis pack selection, from the desktop app's KPI outcome groups.
const RESONATED_OUTCOMES = new Set(["resonated_not_booked", "interested", "callback", "booked", "demo_discovery_booked"]);
const PITCHED_OUTCOMES = new Set([
  "dm_reached_wants_email_info", "dm_reached_internal_review", "dm_reached_already_has_solution", "dm_reached_already_has_good_ai",
  "dm_reached_not_interested", "dm_reached_ai_skeptical", "dm_reached_bad_fit", "not_interested_after_pitch", ...RESONATED_OUTCOMES, "not_interested",
]);
const DM_REACHED_OUTCOMES = new Set(["dm_reached_no_pitch", "dm_reached_busy_callback", "not_interested_before_pitch", ...PITCHED_OUTCOMES]);
const GATEKEEPER_CONVERSATION_OUTCOMES = new Set([
  "gatekeeper_took_message", "gatekeeper_requested_email", "gatekeeper_callback_time_given", "gatekeeper_email_given", "gatekeeper_message_taken",
]);
const MIN_GATEKEEPER_SECONDS = 60;
const EXPORT_TYPES = new Set(["logs", "performance", "transcriptions", "analysis_pack", "everything"]);
const MAX_EXPORT_LOGS = 10_000;

/** Preferred columns first (when present), then any other keys in first-seen order. */
function sheet(name: string, rows: Row[], preferred: string[] = []): XlsxSheet {
  const headers = preferred.filter((key) => rows.some((row) => key in row));
  for (const row of rows) for (const key of Object.keys(row)) if (!headers.includes(key)) headers.push(key);
  const cell = (value: unknown): XlsxCell =>
    value !== null && typeof value === "object" ? JSON.stringify(value) : value as XlsxCell;
  return { name, headers, rows: rows.map((row) => headers.map((key) => cell(row[key]))) };
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
}

function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Same periods as the desktop app; weeks start on Monday. */
function exportPeriod(url: URL): { from: string; to: string; label: string } {
  const today = day();
  const range = (url.searchParams.get("range") || "today").trim().toLowerCase();
  const isDay = (value: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(value || "");
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  if (range === "all" || range === "all_time") return { from: "0000-01-01", to: "9999-12-31", label: "all-time" };
  if (range === "yesterday") { const value = addDays(today, -1); return { from: value, to: value, label: range }; }
  if (range === "this_week") return { from: monday, to: today, label: "this-week" };
  if (range === "last_week") return { from: addDays(monday, -7), to: addDays(monday, -1), label: "last-week" };
  if (range === "custom") {
    const from = isDay(url.searchParams.get("from")) ? url.searchParams.get("from") as string : today;
    const to = isDay(url.searchParams.get("to")) ? url.searchParams.get("to") as string : from;
    return from <= to ? { from, to, label: "custom" } : { from: to, to: from, label: "custom" };
  }
  return { from: today, to: today, label: "today" };
}

async function transcriptionRows(env: Env, logs: Row[]): Promise<Row[]> {
  const byId = new Map(logs.map((log) => [text(log.id), log]));
  const ids = [...byId.keys()].filter(Boolean);
  const jobs: WorkflowRow[] = [];
  for (let index = 0; index < ids.length; index += 90) {
    const chunk = ids.slice(index, index + 90);
    const result = await env.DB.prepare(`SELECT * FROM transcription_jobs WHERE log_id IN (${chunk.map(() => "?").join(",")})`)
      .bind(...chunk).all<WorkflowRow>();
    jobs.push(...(result.results || []));
  }
  jobs.sort((a, b) => text(a.created_at).localeCompare(text(b.created_at)));
  return jobs.map((job) => {
    const log = byId.get(text(job.log_id)) || {};
    return {
      createdAt: text(job.created_at) || text(log.createdAt), completedAt: text(job.completed_at), status: text(job.status),
      businessName: text(log.businessName), leadId: text(job.lead_id) || text(log.leadId), logId: text(job.log_id),
      sheetName: text(log.sheetName), outcome: text(job.outcome) || text(log.outcome), outcomeLabel: text(job.outcome_label) || text(log.outcomeLabel),
      recordingFile: text(log.recordingFile), provider: text(job.provider), model: text(job.model),
      durationSec: job.duration_sec === null || job.duration_sec === undefined ? "" : count(job.duration_sec),
      skipReason: text(job.skip_reason), error: text(job.error), transcriptText: text(job.transcript_text),
      transcriptPath: text(job.transcript_path), jsonPath: text(job.json_path), srtPath: text(job.srt_path), vttPath: text(job.vtt_path),
    };
  });
}

function analysisReason(log: Row): string {
  const outcome = text(log.outcome);
  const seconds = count(log.durationSec);
  if (BOOKED_OUTCOMES.has(outcome)) return "Booked meeting";
  if (RESONATED_OUTCOMES.has(outcome)) return "Resonated with pitch";
  if (PITCHED_OUTCOMES.has(outcome)) return "Decision maker pitched";
  if (DM_REACHED_OUTCOMES.has(outcome)) return "Decision maker reached";
  if (CALLBACK_OUTCOMES.has(outcome)) return "Follow-up or callback";
  if (GATEKEEPER_CONVERSATION_OUTCOMES.has(outcome) && seconds >= MIN_GATEKEEPER_SECONDS) return `Gatekeeper conversation ${seconds}s+`;
  return "";
}

function analysisPackRows(logs: Row[], transcriptions: Row[]): Row[] {
  const transcriptByLog = new Map(transcriptions.map((row) => [text(row.logId), row]));
  return logs.flatMap((log) => {
    const selectedReason = analysisReason(log);
    if (!selectedReason) return [];
    const transcript = transcriptByLog.get(text(log.id));
    const row: Row = { selectedReason, logId: log.id };
    for (const key of ANALYSIS_PACK_FIELDS) if (!(key in row) && key in log) row[key] = log[key];
    return [{ ...row, transcriptStatus: transcript ? transcript.status : "missing", transcriptText: transcript?.transcriptText || "",
      transcriptPath: transcript?.transcriptPath || "", transcriptJsonPath: transcript?.jsonPath || "" }];
  });
}

/** GET /api/export/console?format=xlsx&type=…&range=…[&from=…&to=…] */
export async function consoleWorkbook(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const type = (url.searchParams.get("type") || "logs").trim().toLowerCase();
  if (!EXPORT_TYPES.has(type)) return jsonResponse({ error: "Unsupported export type.", code: "invalid_request" }, 400);
  const period = exportPeriod(url);
  const logs: Row[] = (await listLogs(env, user, MAX_EXPORT_LOGS)).map(logPayload)
    .filter((log) => { const date = text(log.createdAt).slice(0, 10); return date >= period.from && date <= period.to; })
    .reverse(); // Oldest first, like the desktop export.
  const sheets: XlsxSheet[] = [];
  if (type === "logs" || type === "everything") sheets.push(sheet("Logs", logs, EXPORT_LOG_FIELDS));
  if (type === "performance" || type === "everything") {
    const performance = await kpiPayload(env, user, new URL(`https://export.local/?from=${period.from}&to=${period.to}`));
    sheets.push(
      sheet("Performance Summary", Object.entries(performance.summary).map(([metric, value]) => ({ metric, value }))),
      sheet("Performance Trend", performance.trend),
      sheet("Campaigns", performance.breakdowns.campaigns),
      sheet("Sheets", performance.breakdowns.sheets),
      sheet("Categories", performance.breakdowns.categories),
      sheet("Outcomes", performance.breakdowns.outcomes),
    );
  }
  const transcriptions = ["transcriptions", "analysis_pack", "everything"].includes(type) ? await transcriptionRows(env, logs) : [];
  if (type === "transcriptions" || type === "everything") sheets.push(sheet("Transcriptions", transcriptions));
  if (type === "analysis_pack" || type === "everything") sheets.push(sheet("Call Analysis Pack", analysisPackRows(logs, transcriptions), ANALYSIS_PACK_FIELDS));
  return xlsxResponse(`voicecake_${type}_${period.label}_${stamp()}.xlsx`, sheets);
}

const STATUS_HEADERS = ["VC Last Outcome", "VC Attempts", "VC Last Called At", "VC Callback At", "VC Callback Timezone", "VC Meeting At", "VC Notes"];

/** GET /api/export/updated.xlsx: each imported lead list with its original columns plus the latest call status. */
export async function leadListsWorkbook(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    `SELECT l.sheet_name, l.raw_json, ls.attempts, ls.last_outcome, ls.last_called_at, ls.callback_at, ls.callback_timezone,
            ls.meeting_at, ls.notes AS status_notes
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id ORDER BY l.sheet_name, l.row_number`,
  ).all<WorkflowRow>();
  const lists = new Map<string, WorkflowRow[]>();
  for (const row of result.results || []) lists.set(text(row.sheet_name), [...(lists.get(text(row.sheet_name)) || []), row]);
  const sheets = [...lists].map(([name, rows]): XlsxSheet => {
    const fields = rows.map((row) => new Map((jsonArray(row.raw_json) as { label?: unknown; value?: unknown }[])
      .map((field) => [text(field?.label), field?.value as XlsxCell])));
    const columns: string[] = [];
    for (const map of fields) for (const label of map.keys()) if (label && !columns.includes(label)) columns.push(label);
    return {
      name,
      headers: [...columns, ...STATUS_HEADERS],
      rows: rows.map((row, index) => {
        const outcome = text(row.last_outcome);
        return [
          ...columns.map((label) => fields[index].get(label) ?? ""),
          OUTCOME_LABELS[outcome] || outcome, row.attempts === null || row.attempts === undefined ? "" : count(row.attempts),
          text(row.last_called_at), text(row.callback_at), text(row.callback_timezone), text(row.meeting_at), text(row.status_notes),
        ];
      }),
    };
  });
  return xlsxResponse(`voicecake_leads_updated_${stamp()}.xlsx`, sheets.length ? sheets : [{ name: "Leads", headers: ["No leads found"], rows: [] }]);
}
