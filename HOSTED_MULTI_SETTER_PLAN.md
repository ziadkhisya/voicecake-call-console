# VoiceCake Hosted Multi-Setter Plan

Date: 2026-07-09
Status: B4 immediate bridge uses native sessions plus ngrok free HTTPS. Cloudflare deployment is cancelled until separately approved.

Execution detail: [HOSTED_MULTI_SETTER_EXECUTION_PLAYBOOK.md](HOSTED_MULTI_SETTER_EXECUTION_PLAYBOOK.md).

## Direct Decision

Best path is two-step, not one giant rewrite.

1. Immediate test bridge: keep current Python app centralized, use native username/password sessions, then publish isolated fake data through ngrok's assigned free HTTPS development domain. Setters get a URL and login, no app folder or `VoiceCake_Data`. Owner can disable or reset accounts.
2. Cloud-native target: move API and storage to Cloudflare Pages/Workers, D1, R2, and Workers AI once the role model and manager/setter workflow are stable.

Reason: current app is a local Python `ThreadingHTTPServer` with local SQLite/filesystem state. Cloudflare Workers will not run this backend unchanged. A full Cloudflare-native move means porting API, persistence, file storage, background jobs, and parts of transcription flow.

Do not give setters local copies.
Do not build per-setter app folders.
Do not put live `VoiceCake_Data` in GitHub.

## Current App Reality

Observed code and docs:

- Backend: `VoiceCake Call Console/voicecake-call-console/app.py`
- Frontend: `VoiceCake Call Console/voicecake-call-console/static/`
- Runtime data: `VoiceCake Call Console/VoiceCake_Data/`
- Server: Python `ThreadingHTTPServer`, default local port `8765`
- Database: SQLite at `VoiceCake_Data/voicecake.sqlite3`
- Leads: workbook at `VoiceCake_Data/Business_Leads.xlsx`
- Recordings: browser `MediaRecorder` uploads to `/api/recordings`, backend writes local file, converts to MP3 with ffmpeg, stores under `VoiceCake_Data/recordings/YYYY-MM-DD/`
- Transcripts: transcription jobs in SQLite, transcript text stored in DB and TXT output files under `VoiceCake_Data/transcripts/YYYY-MM-DD/`
- Sync: Google Sheets sync for KPI tables and transcript tables
- Campaigns: already exist in SQLite, with `campaigns` and `campaign_leads`
- Auth/roles: B1-B3 backend role/ownership gates; B4 native username/password sessions, owner-only account controls, and local loopback fallback

Important existing endpoint risk before external access:

- `/api/config` exposes local paths.
- Import/delete/sync/export/settings endpoints are manager-only powers today.
- UI hiding alone is not enough. Backend must enforce role checks.

## User Model

Roles:

- Owner/admin: full system, settings, imports, exports, users, billing/secrets, all data.
- Manager/partner: campaigns, setters, KPIs, QA, recordings/transcripts, imports/exports if owner allows.
- Setter: assigned campaigns only, call console, own call logs, own recordings/transcripts, own KPIs.

Setter should see:

- Today/this-week assigned campaign.
- Lead queue and lead detail needed for call.
- Call button using local Zoom Phone or phone-link handler.
- Outcome picker, notes, callback/meeting fields.
- Own call history, own recordings, own transcript status.
- Own KPI snapshot.

Setter should not see:

- All leads unless assigned.
- Other setters' recordings/transcripts.
- Google credential paths or API keys.
- Full exports.
- Lead import/delete.
- Transcription provider settings.
- Local filesystem paths.
- Open-folder/open-recording local shell actions.

## Recommended First Architecture

### Route A - Best Immediate Path

Current app on one trusted machine or small server:

```text
Setter browser
  -> ngrok free HTTPS dev domain
  -> VoiceCake native username/password session
  -> centralized VoiceCake Python app
  -> VoiceCake_Data SQLite/filesystem
```

Use when:

- Need setters active quickly.
- Need no source code on setter machines.
- Need to preserve current recorder, transcription, Google Sheets sync, campaigns, and data cleanup behavior.
- Team size is small: 2-4 setters plus partner.

Pros:

- Fastest safe path.
- Almost no infrastructure rewrite.
- Source code stays private.
- Owner disable/reset revokes native sessions.
- Current workflow keeps working.

Cons:

- Host machine must stay on and online.
- Not truly cloud-native.
- Local disk remains central storage.
- Use existing B1-B4 role/session controls before external users touch it.
- Need backups because one machine holds live data.

Quality bar for Route A:

- ngrok assigned HTTPS development domain, never raw port forwarding.
- VoiceCake server-side password hashes, Secure/HttpOnly sessions, logout, and login rate limiting.
- Owner-only internal account create/reset/disable flow; no real email requirement.
- App-level users table and role checks.
- All setter writes tagged with user id/email.
- Backup before exposing real data.

### Route B - Best Long-Term Free-First Cloud Path

Cloudflare-native:

```text
Cloudflare Pages static app
  -> Cloudflare Access
  -> Cloudflare Worker API
  -> D1 for relational data
  -> R2 for recordings
  -> Workers AI or external ASR for transcription
  -> Google Sheets sync worker/manual export
```

Use when:

- Want real hosted app with no always-on local PC.
- Want central data and storage in cloud.
- Want easy revocation and private source.
- Can afford a controlled backend port.

Pros:

- Source code never leaves private GitHub.
- Setters only use browser URL.
- R2 is a natural fit for recordings.
- D1 maps well from current SQLite schema.
- Access supports small-team authentication.

Cons:

- Requires port from Python to Worker-compatible JS/TS API or another supported runtime.
- D1 free database limit is 500 MB per database and 5 GB account storage.
- R2 free tier is 10 GB-month. Enough for disciplined retention, not for keeping everything.
- Workers Free has daily request and CPU limits.
- Background transcription flow must be redesigned around queues/scheduled jobs.

## Free-Tier Reality

Cloudflare researched limits, current as of 2026-07-09:

- Workers Free: 100,000 requests/day, 10 ms CPU per HTTP request, 128 MB memory, 50 subrequests/request.
- Workers request body limit follows Cloudflare account plan: Free and Pro are 100 MB.
- D1 Free: 10 databases, 500 MB max per database, 5 GB max storage per account.
- R2 Free: 10 GB-month storage, 1 million Class A operations/month, 10 million Class B operations/month, free Internet egress.
- Cloudflare Zero Trust/Access Free: 50 users.
- Workers AI Free: 10,000 neurons/day. Whisper is available through Workers AI with per-audio-minute unit pricing.

Supabase researched limits:

- Free database size: 500 MB per project.
- Free storage: 1 GB.
- Free egress: 5 GB.
- Free auth: 50,000 monthly active users.
- Free projects may pause after low activity.

Conclusion:

- Cloudflare is stronger for this app than Supabase because recordings need object storage and egress more than classic app hosting.
- Supabase is easier for auth/Postgres/RLS, but its free storage and pause behavior make it weaker for call recordings.
- Free-only can be high quality for small volume if retention is strict. Free-only is not a guarantee for production reliability or unlimited recordings.

## Recording And Transcription Plan

Browser reality:

- Browser recording is possible with `MediaRecorder`.
- Screen/system audio capture requires user action and fresh permission. It cannot be silently persisted forever.
- Setter still needs Zoom Phone or the chosen calling app installed locally if the web app launches `zoomphonecall://` or `tel:`.

Route A:

- Keep current recorder.
- Keep local MP3 conversion.
- Keep current transcription settings.
- Add user/campaign metadata to recording records.
- Restrict recordings list and audio access by role.

Route B:

- Keep browser `MediaRecorder`.
- Store original WebM/Opus directly in R2 instead of server-side ffmpeg conversion.
- Use signed upload URLs or a Worker streaming endpoint.
- Store metadata in D1: owner user, campaign, lead, outcome, duration, R2 object key, retention state.
- Queue transcription after upload.
- Save transcript text and segments in D1.
- Delete non-qualifying recordings after transcript, based on retention rules.

Retention policy for B6/B7:

- Preserve transcript text and spreadsheet-sync flow for every call.
- Keep audio only when contact type is decision maker, manager, or gatekeeper **and** duration is greater than 120 seconds.
- For every other call, or any audio 120 seconds or shorter, mark audio for deletion only after transcription succeeds.
- Never delete audio when transcription fails.
- Any future audio deletion or keep override must be permission-checked and audited.

Storage math:

- R2 free 10 GB-month can handle disciplined retention.
- At roughly 1.0-1.5 MB/min for MP3-like audio, 10 GB is about 110-170 recording hours.
- WebM/Opus can be smaller, so cloud-native should avoid MP3 conversion unless needed.
- Recording every dial and keeping everything will eventually break free storage. Recording useful conversations and deleting the rest can stay inside free limits much longer.

## Data Model Changes

Add first:

- `users`
  - `id`
  - `username`
  - `email` optional reserved `.test` label only during B4 fake testing
  - `password_hash`
  - `display_name`
  - `role`: `owner`, `manager`, `setter`
  - `status`: `active`, `disabled`
  - `created_at`, `updated_at`

- `campaigns.assigned_user_id`
  - simplest path because current workflow creates campaigns per setter/day/week
  - add join table only if one campaign must be shared by many setters

- `call_logs.setter_user_id`
  - every call belongs to user who made it

- `transcription_jobs.setter_user_id`
  - helps permissions and per-setter transcript views

- `recording_reviews.reviewed_by_user_id`
  - optional, useful for QA

- `audit_events`
  - login/access seen
  - user created/disabled
  - campaign assigned
  - export run
  - recording deleted/kept
  - settings changed

Later for cloud-native:

- `recording_objects`
  - `id`
  - `log_id`
  - `storage_provider`: `local`, `r2`
  - `object_key`
  - `mime_type`
  - `size_bytes`
  - `duration_sec`
  - `retention_status`: `temporary`, `kept`, `deleted`
  - `delete_after`

## Endpoint Permission Contract

Backend must enforce this before public exposure.

Setter allowed:

- GET assigned campaigns.
- GET assigned campaign leads.
- POST own call logs.
- POST own follow-up updates for assigned leads.
- POST own recording upload.
- GET own recordings/transcripts.
- GET own KPI summary.

Manager/admin allowed:

- Import/delete lead lists.
- Create/update campaigns.
- Assign campaigns to setters.
- View all logs, leads, recordings, transcripts, and KPIs.
- Run Google Sheets sync.
- Export data.
- Change transcription settings.
- Review recordings/logs.

Admin only:

- Manage users.
- Manage secrets and credentials.
- Change storage/transcription providers.
- Delete bulk data.

Remove or hard-gate before external access:

- `/api/open-folder`
- `/api/open-recording`
- raw local path exposure in `/api/config`
- broad `/api/logs` for setters
- broad `/api/recordings` for setters
- exports for setters
- import/delete endpoints for setters

## Execution Order

1. Add auth identity layer while still local.
   - Local dev owner fallback for `127.0.0.1`.
   - Native username/password sessions for remote requests; Cloudflare verifier optional only.
   - `current_user()` helper.
   - Disabled users rejected server-side.

2. Add role gates.
   - Server-side permission checks first.
   - Hide UI second.
   - No manager-only endpoint reachable by setter role.

3. Add setter assignment.
   - `campaigns.assigned_user_id`.
   - Manager campaign screen can assign setter.
   - Console only loads assigned active campaign for setter.

4. Tag all activity.
   - `call_logs.setter_user_id`.
   - recording/transcription rows inherit setter id.
   - KPIs can group by setter.

5. Publish isolated fake-data service through ngrok free assigned HTTPS domain.
   - Use only account-assigned development domain; no custom DNS or Cloudflare resources.
   - Bind origin to `127.0.0.1` and test native login/disable/logout behavior.
   - Invite only disposable test accounts.
   - Run test calls with fake data first.

6. Add manager dashboard views.
   - Per-setter daily calls.
   - DM reached, pitched, booked, callback, gatekeeper.
   - Recording coverage.
   - Transcript completion/errors.
   - QA review queue.

7. Add storage abstraction.
   - Current local storage remains default.
   - Introduce storage keys independent from local file paths.
   - Prepare R2 without moving all behavior at once.

8. Move recordings to R2.
   - Direct upload or Worker upload.
   - Retention lifecycle.
   - Signed audio playback URLs.

9. Move transcription jobs.
   - Queue-based jobs.
   - Workers AI Whisper or existing provider.
   - Store transcript text/segments in database.

10. Port backend to Cloudflare-native API.
    - D1 schema derived from current SQLite.
    - Pages/Workers deploy.
    - Remove local app dependency.

## Security Rules

- Source code remains private GitHub only.
- Setters never receive repo, zip, app folder, database, or secrets.
- Native sessions deny by default: missing, invalid, unknown, disabled, and rate-limited login requests receive no app access.
- App backend still checks role on every API route.
- Do not trust hidden UI controls as security.
- No service account JSON in browser.
- No local file paths returned to setter role.
- All downloads and playback use permission-checked routes.
- All destructive actions write audit events.
- Backups before migrations.

## What To Build Next

Completed: B1 local role/endpoint gates, B2 campaign/recording ownership, and B3 role-aware UI.

Current authorized task: B4 fake-data ngrok verification only.

> Publish protected current app through ngrok's assigned free HTTPS domain for a fake-data test setter after ngrok sign-in and exact public-endpoint approval.

Keep origin loopback-only, native sessions enabled, Cloudflare compatibility disabled, and use disposable accounts/data.

B5 and later remain future work:

> Build manager dashboard/QA views after B4 acceptance.

Do not start R2, D1, Workers, storage migration, transcription queue migration, or retention deletion in B4.

## Sources Checked

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare Zero Trust pricing/users: https://www.cloudflare.com/plans/
- Cloudflare Access self-hosted apps: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
- Cloudflare Access JWT validation: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- Cloudflare Access application token: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/
- Cloudflare Quick Tunnels limits: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Workers AI Whisper: https://developers.cloudflare.com/workers-ai/models/whisper/
- ngrok pricing and limits: https://ngrok.com/docs/pricing-limits/
- ngrok development domains: https://ngrok.com/docs/universal-gateway/domains/
- ngrok free browser warning: https://ngrok.com/docs/errors/err_ngrok_6024/
- Supabase billing/free limits: https://supabase.com/docs/guides/platform/billing-on-supabase
- Supabase project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- MDN `getDisplayMedia`: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia
- MDN `MediaRecorder`: https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder
