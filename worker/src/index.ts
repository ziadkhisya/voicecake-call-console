import { Env, ExecutionContext, QueueBatch, Role, ScheduledController, SessionUser, UserRow, WorkflowRow } from "./types";
import { ProviderError, forbidden, jsonResponse, readJson, safeErrorCode, text } from "./util";
import { clearSessionCookie, currentUser, handleLogin, handleLogout, requireUser } from "./auth";
import { configPayload, handleUsers, listUsers, userPayload } from "./users";
import {
  accessibleLead,
  handleAnnotation,
  handleDeleteLeadList,
  handleFollowup,
  handleImportLeads,
  handleLeadReset,
  handleLeadsList,
  leadPayload,
  poolLeadRow,
} from "./leads";
import {
  campaignDetail,
  campaignListPayload,
  campaignOptions,
  campaignSetters,
  handleCampaignAssignment,
  handleCampaignCreate,
  handleCampaignPreview,
  handleCampaignStatus,
} from "./campaigns";
import { exports, handleLogCreate, handleLogReview, kpiOptions, kpis, logPayload, logsPayload } from "./calls";
import {
  handleRecordingAudio,
  handleRecordingDelete,
  handleRecordingReview,
  handleRecordingUpload,
  handleRecordings,
  handleRetentionKeep,
  reconcileR2Usage,
  retentionCleanup,
} from "./recordings";
import { handleQueue, handleTranscriptionJob, handleTranscriptionSettings, requeueDeferredJobs } from "./transcription";
import { handleSheetsRun, handleSheetsSettings, recordSheetsError, runSheetsSync } from "./sheets";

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
      release: env.RELEASE || "dev",
      dependencies: { assets: "ok", d1, credentials },
    },
    ok ? 200 : 503,
  );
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

type RouteContext = { request: Request; env: Env; url: URL; user: SessionUser };

type Route = [roles: readonly Role[], handler: (context: RouteContext) => Promise<Response> | Response];

const ANY_ROLE = ["owner", "director", "manager", "setter"] as const;

const STAFF = ["owner", "director", "manager"] as const;

const OWNER = ["owner"] as const;

const PAGES = new Set(["/", "/login", "/campaigns", "/leads", "/logs", "/recordings", "/kpis", "/users"]);

const param = ({ url }: RouteContext, name: string) => text(url.searchParams.get(name), 100);

const readExport = ({ env, user, url }: RouteContext) => exports(env, user, url.pathname);

const sheetsSettings = ({ request, env }: RouteContext) => handleSheetsSettings(request.method === "POST" ? request : null, env);

const sheetsRun = ({ env, user }: RouteContext) => handleSheetsRun(env, user);

async function leadDetail({ env, user, url }: RouteContext, withHistory: boolean): Promise<Response> {
  const leadId = text(url.searchParams.get("leadId"), 100);
  const lead = await accessibleLead(env, user, leadId, text(url.searchParams.get("campaignId"), 100));
  if (!lead) return user.role === "setter" ? forbidden() : jsonResponse({ error: "Lead was not found.", code: "not_found" }, 404);
  const full = leadPayload({ ...lead, ...((await poolLeadRow(env, leadId)) || {}) });
  if (!withHistory) return jsonResponse({ lead: full, outcomes: {} });
  const result = await env.DB.prepare("SELECT * FROM call_logs WHERE lead_id = ? ORDER BY created_at DESC LIMIT 500").bind(leadId).all<WorkflowRow>();
  return jsonResponse({ lead: full, logs: (result.results || []).map(logPayload) });
}

// Every signed-in API: "METHOD /path" -> [roles allowed, handler].
const ROUTES: Record<string, Route> = {
  "GET /api/session": [ANY_ROLE, ({ user }) => jsonResponse({ user: userPayload(user as unknown as UserRow), capabilities: user.capabilities })],
  "GET /api/config": [ANY_ROLE, ({ user }) => jsonResponse(configPayload(user))],
  "GET /api/users": [STAFF, ({ env, user }) => listUsers(env, user)],
  "POST /api/users": [STAFF, ({ request, env, user }) => handleUsers(request, env, user)],

  "POST /api/import-leads": [STAFF, ({ request, env, user }) => handleImportLeads(request, env, user)],
  "POST /api/delete-lead-list": [STAFF, ({ request, env, user }) => handleDeleteLeadList(request, env, user)],
  "GET /api/leads": [STAFF, ({ env, url }) => handleLeadsList(env, url, false)],
  "GET /api/leads-dashboard": [STAFF, ({ env, url }) => handleLeadsList(env, url, true)],
  "GET /api/lead-detail": [STAFF, (context) => leadDetail(context, false)],
  "GET /api/lead-history": [STAFF, (context) => leadDetail(context, true)],
  "POST /api/lead-annotation": [STAFF, ({ request, env, user }) => handleAnnotation(request, env, user)],
  "POST /api/lead-reset": [STAFF, ({ request, env, user }) => handleLeadReset(request, env, user)],
  "POST /api/lead-followup": [ANY_ROLE, ({ request, env, user }) => handleFollowup(request, env, user)],

  "GET /api/campaigns": [ANY_ROLE, async ({ env, user }) => jsonResponse(await campaignListPayload(env, user))],
  "GET /api/campaign-leads": [ANY_ROLE, (context) => campaignDetail(context.env, context.user, param(context, "campaignId"))],
  "GET /api/campaign-options": [STAFF, ({ env, user }) => campaignOptions(env, user)],
  "GET /api/campaign-setters": [STAFF, ({ env, user }) => campaignSetters(env, user)],
  "POST /api/campaigns": [STAFF, ({ request, env, user }) => handleCampaignCreate(request, env, user)],
  "POST /api/campaign-preview": [STAFF, ({ request, env }) => handleCampaignPreview(request, env)],
  "POST /api/campaign-assignment": [STAFF, ({ request, env, user }) => handleCampaignAssignment(request, env, user)],
  "POST /api/campaign-status": [STAFF, ({ request, env, user }) => handleCampaignStatus(request, env, user)],

  "GET /api/logs": [ANY_ROLE, async ({ env, user }) => jsonResponse(await logsPayload(env, user))],
  "POST /api/logs": [ANY_ROLE, ({ request, env, user }) => handleLogCreate(request, env, user)],
  "POST /api/log-review": [STAFF, ({ request, env, user }) => handleLogReview(request, env, user)],
  "GET /api/kpi-options": [ANY_ROLE, ({ env, user }) => kpiOptions(env, user)],
  "GET /api/kpis": [ANY_ROLE, ({ env, user, url }) => kpis(env, user, url)],
  "GET /api/export/console": [STAFF, readExport],
  "GET /api/export/leads.csv": [STAFF, readExport],
  "GET /api/export/logs.csv": [STAFF, readExport],
  "GET /api/export/updated.xlsx": [STAFF, readExport],

  "GET /api/recordings": [ANY_ROLE, ({ env, user, url }) => handleRecordings(env, user, url.searchParams.get("reconcile") === "true")],
  "POST /api/recordings": [ANY_ROLE, ({ request, env, user }) => handleRecordingUpload(request, env, user)],
  "GET /api/recording-audio": [ANY_ROLE, ({ env, user, url }) => handleRecordingAudio(env, user, url)],
  "POST /api/recording-review": [STAFF, ({ request, env, user }) => handleRecordingReview(request, env, user)],
  "POST /api/recording-retention-keep": [STAFF, ({ request, env, user }) => handleRetentionKeep(request, env, user)],
  "POST /api/recording-retention-cleanup": [OWNER, async ({ request, env, user }) => {
    const payload = await readJson(request);
    const report = await retentionCleanup(env, payload?.dryRun !== false, Boolean(payload?.confirm), user.id);
    return jsonResponse(report, "error" in report ? 400 : 200);
  }],
  "POST /api/recording-delete": [OWNER, ({ request, env, user }) => handleRecordingDelete(request, env, user)],
  "POST /api/transcription-job": [ANY_ROLE, ({ request, env, user }) => handleTranscriptionJob(request, env, user)],
  "GET /api/transcription-settings": [OWNER, ({ env }) => handleTranscriptionSettings(null, env)],
  "POST /api/transcription-settings": [OWNER, ({ request, env }) => handleTranscriptionSettings(request, env)],

  "GET /api/google-sheets-sync": [STAFF, sheetsSettings],
  "GET /api/google-transcript-sheets-sync": [STAFF, sheetsSettings],
  "POST /api/google-sheets-sync": [OWNER, sheetsSettings],
  "POST /api/google-transcript-sheets-sync": [OWNER, sheetsSettings],
  "POST /api/google-sheets-sync/run": [STAFF, sheetsRun],
  "POST /api/google-transcript-sheets-sync/run": [STAFF, sheetsRun],
};

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, "X-VoiceCake-Worker": "1" } });
}

// Every page is the React app; it checks roles itself, and the API enforces them.
async function servePage(request: Request, env: Env, path: string): Promise<Response> {
  const session = await currentUser(request, env);
  if (path === "/login" && session.user) return redirect("/");
  if (path !== "/login" && !session.user) return redirect("/login");
  const response = await env.ASSETS.fetch(new Request(new URL("/index.html", request.url), request));
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-VoiceCake-Worker", "1");
  if (session.clearCookie) headers.append("Set-Cookie", clearSessionCookie());
  return new Response(response.body, { status: response.status, headers });
}

async function fetchHandler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, "") : url.pathname;
  const key = `${request.method} ${path}`;
  if (key === "GET /api/health") return handleHealth(env);
  if (key === "POST /api/login") return handleLogin(request, env);
  if (key === "POST /api/logout") return handleLogout(request, env);
  const route = ROUTES[key];
  if (route) {
    const auth = await requireUser(request, env, route[0]);
    return auth.user ? route[1]({ request, env, url, user: auth.user }) : (auth.response as Response);
  }
  if (request.method === "GET" && PAGES.has(path)) return servePage(request, env, path);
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
