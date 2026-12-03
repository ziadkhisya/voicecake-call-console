# VoiceCake UI Reality Pack

Last inspected: 2026-07-08

This is the product-specific source of truth for future VoiceCake UI/design work. It is meant to be handed to a design-system agent so that agent can build workflows, skills, prompts, or redesign proposals without inventing fake VoiceCake features.

This is not a redesign proposal.

## What VoiceCake Actually Is

VoiceCake Call Console is a local outbound calling cockpit for fast call blocks. It helps an operator prepare lead queues, call leads through a selected phone platform, record attempts, classify outcomes, schedule follow-ups, review call history, inspect recordings, transcribe useful calls, and export/sync operating data.

The app is not currently a voice-generation product, a billing console, an API-key dashboard, a team workspace, or a subscription SaaS admin area. Do not introduce voice libraries, generated voice projects, plan cards, API settings, team roles, or usage-credit screens unless the product explicitly adds those features later.

## Product Shape

Code location:

- App code: `VoiceCake Call Console/voicecake-call-console/`
- Backend: `VoiceCake Call Console/voicecake-call-console/app.py`
- Frontend pages and scripts: `VoiceCake Call Console/voicecake-call-console/static/`
- Launch URL: `http://127.0.0.1:8765`

Live/local-only data:

- Data root: `VoiceCake Call Console/VoiceCake_Data/`
- Lead workbook: `VoiceCake_Data/Business_Leads.xlsx`
- SQLite database: `VoiceCake_Data/voicecake.sqlite3`
- Recordings: `VoiceCake_Data/recordings/`
- Transcripts: `VoiceCake_Data/transcripts/`
- Exports: `VoiceCake_Data/exports/`
- Runtime/browser profile/settings live under `VoiceCake_Data/`

Never commit, copy into docs, or treat live data as design fixture material. The design system may describe field names and workflows, but should not embed real lead records, recordings, transcripts, API keys, credentials, or exports.

## Primary User

The primary user is an outbound operator/founder running focused cold-call sessions. They need speed, low cognitive load, confidence in the current lead context, quick outcome logging, and reliable follow-up/recording memory.

The UI should feel like a calm operations cockpit:

- Dense enough for repeated daily use.
- Clear enough to decide the next action in seconds.
- Serious and functional, not marketing-like.
- Optimized for scanning, calling, logging, filtering, and reviewing.

## Current Navigation

The shared app shell has a collapsed left rail with:

- Console
- Campaigns
- KPIs
- Leads
- Logs
- Recordings

The shell also includes a VoiceCake brand mark, theme toggle, active nav state, and per-page side note. On desktop it behaves as a compact command rail. On narrow screens it becomes a top block with horizontal icon navigation.

## Actual Pages

### Console

Route: `/`

Purpose: run a live calling session.

Current major regions:

- Command header with workspace label, active campaign chip, live session timer, Sheets menu, and Export menu.
- Session strip with queue, attempts, recorder, and position metrics.
- Left queue panel with campaign selector, sheet selector, search, queue mode, manual number mode, sort controls, decision-maker-only filter, auto-record toggle, lead count, and lead list.
- Main lead/call panel with active lead details, decision maker, phone, reviews, rating, address, website/maps links, call history context, call controls, outcome picker, notes, attachment, latest clip, and follow-up scheduling.
- Right performance panel with session stats, funnel, session goal progress, recording/transcript status, and outcome mix.
- Lead history modal with attempts, latest outcome, callback, last touch, current lead summary, and timeline.

Important workflows:

- Select queue source and lead.
- Call via selected platform: Zoom Phone or Quo/tel handler.
- Arm recorder, record call, stop/end attempt.
- Select structured outcome.
- Add notes and optional file reference.
- Schedule callback or meeting where relevant.
- Save outcome/log and move to next lead.
- Inspect full lead history without leaving the call flow.
- Export logs/performance/transcription/analysis data from the console.
- Configure and run Google Sheets sync for KPIs and transcript/analysis tabs.

Stability note: the current Console page is already the strongest and most product-shaped surface. Future work should improve consistency, density, states, and clarity without destroying the three-zone calling cockpit model.

### Campaigns

Route: `/campaigns`

Purpose: create structured call queues from workbook leads and monitor campaign progress.

Current major regions:

- Header: "Campaigns" with Open Console action.
- Left builder form: name, start/end dates, calls per day, total calls, sheet filters, lead type filters, qualification filters, phone type filters, category filters, exclude closed leads toggle, preview/create actions.
- Workbench: availability preview with available/selected/daily target/limit check metrics and sample list.
- Selected campaign panel with stats such as selected, called, today progress, callbacks, booked, plus campaign lead table.
- Campaign list/status area in the page script.

Important workflows:

- Build campaign filters.
- Preview the pool before creating a queue.
- Create a campaign.
- Inspect selected campaign leads.
- Use the campaign from Console.

### KPIs

Route: `/kpis`

Purpose: analyze cold-call funnel performance.

Current major regions:

- Header with Reset and Apply filters.
- Filter bar: from/to dates, group period, campaign, sheet, category, phone type.
- KPI cards: calls made, response rate, DM reached, DM pitched, resonated, bookings.
- Trend chart for response/pitch/booking over time.
- Funnel/drop-off panel.
- Diagnostic groups for process leakage.
- Breakdown tables for campaigns, sheets, categories, phone types/outcomes.

Important workflows:

- Filter performance by date, campaign, sheet, category, and phone type.
- Compare funnel stages.
- Diagnose where the call process is leaking.
- Use metrics for coaching, list quality, campaign planning, and export/sync.

### Leads

Route: `/leads`

Purpose: CRM-like workbook view for filtering, inspecting, annotating, importing, deleting, exporting, and calling leads.

Current major regions:

- Header with Import List, Delete List, Export CSV, Export XLSX.
- Left filters: campaign/sheet, saved view placeholder, search, status, next action, decision-maker-only, last outcome, country, region, city, min rating, min reviews.
- Lead KPIs: visible leads, callable, fresh, attempted, callbacks, booked.
- Toolbar with filtered table title/meta and sort.
- Bulk action bar for selected rows, including Mark DNC and Clear.
- Lead table: select, business, location, phone, rating, attempts, next action, last outcome, callback, call.
- Right inspector: selected lead, tags, attempts/outcome/callable, call/open console actions, website/maps, CRM fields, phone numbers, attempt history, raw profile fields.
- Import modal for CSV/XLSX/XLSM with list name and backup-before-import behavior.

Important workflows:

- Find the right lead/list segment.
- Call a lead in Console.
- Mark DNC in bulk.
- Annotate lead tags, priority, next action, and notes.
- Inspect phone numbers and raw workbook fields.
- Import a new list and preserve/back up the master workbook.
- Delete a lead list with history cleanup where requested.

### Logs

Route: `/logs`

Purpose: review saved call attempts and lead history.

Current major regions:

- Header with Export CSV and Export XLSX.
- Left filters: search, outcome, sheet, from/to date, recording state, recycle queue, QA state, clear filters.
- KPI strip: visible logs, total calls, responses, call time.
- Logs table: time, business, decision maker, phone, outcome, duration, queue, QA, notes, recording.
- Right lead history panel: selected lead, attempts, last outcome, phone, decision maker, history timeline, Open Lead and Call Lead actions.

Important workflows:

- Audit recent attempts.
- Filter by outcome, list, date, recording, queue, or QA state.
- Review call notes and attached recording state.
- QA call logs.
- Jump back to a lead or call flow.

### Recordings

Route: `/recordings`

Purpose: manage call audio, cleanup, QA, transcription, and transcript exports.

Current major regions:

- Header with Open Folder.
- Left filters: search, outcome, sheet, from/to date, source, review state, transcript state.
- Transcription settings panel: auto-transcribe useful calls, provider, Groq model, masked Groq keys, minimum duration, local model, local fallback, auto-delete dead/short recordings, save settings.
- KPI strip: visible, linked calls, total size, missing, transcribed.
- Cleanup bar: selected count/size, select visible, clear selection, delete selected.
- Recordings list with empty state.
- Right player panel: selected recording metadata, audio element, skip controls, file/folder/lead/call actions, transcript status/actions/downloads, review status/notes, call notes.

Important workflows:

- Find a recording.
- Play and jump through audio.
- Open file/folder.
- Review audio/call quality.
- Transcribe/retry/download transcript.
- Delete selected recordings safely.
- Keep recordings linked to logs where possible.

## Core Data Objects

### Lead

Comes from workbook sheets plus app enrichment. Important fields include:

- `id`, `sheetName`, `rowNumber`
- `businessName`, `category`, `address`, `country`, `region`, `city`
- `phone`, `phoneDial`, phone type/slot fields
- `decisionMakerName`, `decisionMakerRole`, `decisionMakers`
- `website`, `googleMapsUrl`, `googleRating`, reviews
- call status fields from `lead_status`
- CRM annotations from `lead_annotations`
- computed priority/next action fields
- raw workbook profile fields for inspection

### Campaign

Stored in `campaigns` and `campaign_leads`.

Important fields include:

- `id`, `name`, `status`
- `startDate`, `endDate`
- `dailyTarget`, `totalTarget`
- `filters`, `selectedCount`
- `progress`
- selected campaign lead snapshots with position and priority score

### Call Log

Stored in `call_logs`.

Important fields include:

- `id`, `createdAt`
- `leadId`, `sheetName`, `rowNumber`
- business, category, address, phone, decision-maker fields
- `outcome`, `outcomeLabel`
- notes
- `callbackAt`, `callbackTimezone`, `meetingAt`
- `durationSec`
- `recordingFile`, `recordingPath`
- `campaignId`

Call logs update `lead_status`, so future UX must preserve the relationship between an attempt and the lead cycle.

### Lead Status

Stored in `lead_status`.

Tracks:

- attempts
- last outcome/label
- last called date
- callback/meeting
- terminal state
- latest notes and recording reference

### Lead Annotation

Stored in `lead_annotations`.

Tracks:

- tags
- priority
- next action
- next action date/time
- internal notes

### QA Reviews

Two review objects exist:

- `log_reviews`: QA status and notes for a call log.
- `recording_reviews`: review status and notes for an audio file/recording key.

### Recording

Comes from call logs and/or files under `VoiceCake_Data/recordings`.

Important fields include:

- source: linked log, unlinked file, or missing file state
- path/file metadata
- business/phone/outcome context when linked
- review status
- transcription job status
- audio URL where file exists

### Transcription Job

Stored in `transcription_jobs`.

Important fields include:

- recording key, log id, lead id
- recording path/file
- outcome/label
- provider/model
- status: queued, transcribing, done, failed, skipped, none
- skip reason/error
- transcript text
- segment JSON
- txt/json/srt/vtt paths

### Google Sheets Sync

Two sync systems exist:

- KPI sync: managed tabs include daily KPIs, outcome mix, funnel, monthly KPI tabs, and sync status.
- Transcript sync: managed tabs include call index, transcripts, transcript segments, analysis pack, summaries, and sync status.

Sync settings include enabled state, spreadsheet ID, credentials state, auto-sync interval, last sync, row counts, errors, and readiness.

## Outcome Taxonomy

The outcome model is central. Do not flatten it into generic success/fail labels.

Major groups:

- No response / failed connection: not called, no answer, voicemail, busy, hung up/disconnected, connection issue.
- Bad lead: wrong number, number not in service, number not working, no contact path, duplicate/remove, DNC, disqualified.
- Gatekeeper/access: blocked, DM unavailable, message taken, email requested/given, callback time given, transferred but DM not reached, IVR/phone tree, asked to call head office, wrong DM name.
- DM reached: no pitch, busy/callback, wants info, internal review, already has solution, good AI, not interested, AI skeptical, bad fit.
- Pitch/result: not interested before/after pitch, resonated not booked, interested, booked, demo/discovery booked.
- Follow-up: callback and meeting scheduling.
- System action: skipped.

KPI stages depend on these groups:

- response
- DM reached
- pitched
- resonated
- booked
- callbacks
- gatekeepers
- recordings/coverage

## Exports And Sync

Current export surfaces:

- Console export menu: performance, logs, transcriptions, call analysis pack, everything.
- Formats: Excel, CSV where supported, JSON.
- Periods: today, yesterday, this week, last week, all time, custom.
- Leads page exports CSV/XLSX.
- Logs page exports CSV/XLSX.

Design note: exports are operational tools, not decorative report cards. Keep them discoverable but not louder than the primary calling workflow.

## Current Visual Language

Observed current style:

- Product-console layout, not a landing page.
- Collapsed left navigation rail with icon-first destinations.
- Light workspace with soft green-tinted app background.
- Dark/green VoiceCake brand mark and accents.
- Primary action color: green/teal.
- Danger/destructive color: muted red.
- Accent/status green and occasional lime/mono labels.
- Cream/white cards and panels with subtle borders.
- 8px-ish radius.
- Strong, condensed-feeling headings.
- Monospace/uppercase micro labels for section context.
- Dense data surfaces: filters, tables, metric cards, inspectors, side panels.
- Buttons are usually rectangular, stable-height, and text-heavy.
- Many pages use a three-column desktop pattern: filters/builder, main table/workbench, inspector/player/detail.

Current tokens from CSS include:

- `--bg: #11130f`
- `--bg-2: #181b15`
- `--panel: #ebe6d8`
- `--panel-2: #f5f0e4`
- `--dark-panel: #191d17`
- `--ink: #161812`
- `--ink-on-dark: #f7f1e4`
- `--accent: #2f7558`
- `--accent-strong: #1f5a42`
- `--danger: #a85243`
- `--warn: #a46e2a`
- `--radius: 8px`

Do not replace this with a generic purple-gradient SaaS look, glassmorphism, giant hero sections, fluffy bento grids, or decorative marketing art.

## Responsive Reality

Desktop:

- Console works as a three-zone cockpit.
- Campaigns, Leads, Logs, and Recordings use filter/main/detail layouts.
- KPIs use a filter bar, card grid, chart/funnel grid, and breakdown tables.

Mobile/narrow:

- No horizontal overflow was observed in the inspected viewport.
- The navigation/header consumes significant early vertical space.
- Pages become very long, especially Leads with many rows.
- Tables and data-heavy workflows are technically responsive but not yet truly mobile-optimized.

Future mobile work should focus on priority ordering, sticky context/actions, collapsible filters, and reducing early page height.

## Stable Areas

These should be respected in future redesigns:

- The Console three-zone mental model: queue, active call, performance/status.
- The structured outcome taxonomy and branch model.
- Lead history as a core part of call confidence.
- Call controls being central and immediately reachable.
- Campaign builder plus preview-before-create.
- Leads as CRM/table plus inspector, not just a card grid.
- Logs as audit/history table plus selected lead context.
- Recordings as audio/player/transcription/review workspace.
- Data boundary between app code and `VoiceCake_Data`.
- Green/cream/dark operational visual language.

## Weak Areas And Friction

These are design/product issues to investigate before redesigning:

- Some pages feel like separate local implementations rather than one unified design system.
- The left rail is consistent, but page headers/actions vary in density and hierarchy.
- Mobile layout is long and top-heavy; nav/header/filter stacks dominate before the real work.
- Data-heavy pages can become visually repetitive because many panels share the same card treatment.
- Button sizing and sibling action hierarchy should be audited page by page.
- Tables need continued attention to text truncation, numeric alignment, sticky headers, and horizontal scan ergonomics.
- Empty states exist but are inconsistent in depth and next-action guidance.
- Destructive actions need consistent confirmation/placement patterns.
- Filter panels may need collapsible sections or saved views to reduce scanning cost.
- Console Sheets sync and Export menus are powerful but crowded; their hierarchy should be reviewed without hiding critical operations.
- KPI charts must remain readable, labeled, and diagnosis-oriented. Avoid pretty but meaningless charts.
- Recordings page combines filters, settings, cleanup, playback, transcription, and review. It may need clearer hierarchy between daily review and setup/configuration.

## Redesign Priorities

Suggested sequence:

1. Create a unified VoiceCake component/design brief from the existing system.
2. Audit the shared app shell, header/action patterns, filters, tables, panels, and buttons.
3. Preserve the Console architecture; improve only specific friction points.
4. Bring Campaigns, Leads, Logs, Recordings, and KPIs into one consistent product language.
5. Improve mobile information order and filter collapsibility.
6. Improve state coverage: loading, empty, no results, error, disabled, selected, bulk selection, destructive confirmation, sync running, transcription queued/transcribing/failed/skipped.
7. Add visual QA requirements for desktop and mobile before approving UI work.

## Reference Research Targets

Research should be by screen type, not vague style.

Useful references:

- Call-center/CRM cockpit: HubSpot CRM, Close, Aircall, Dialpad, Intercom-style inboxes.
- Queue and campaign operations: Apollo, Outreach, Salesloft, Linear issue lists.
- Data tables and filters: Airtable, Linear, Stripe, Vercel, GitHub issues.
- KPI/funnel analytics: Stripe dashboards, Mixpanel-like funnels, HubSpot reporting, Close reporting.
- Audio review/transcription: Descript, Riverside, Gong, Grain, Fireflies.
- Settings/sync/export: Google integrations in SaaS tools, Zapier-like sync panels, Stripe exports.

VoiceCake should adapt mature operational patterns, not clone visual skins.

## Design Rules For Future Agents

Before any major UI change:

1. Inspect the current VoiceCake page in the browser.
2. Identify the primary user job and primary action for that page.
3. Map the data objects and states involved.
4. Gather references for the specific screen type.
5. Produce a screen contract before implementation if the user is ideating or planning.
6. Reuse existing VoiceCake structure, tokens, and patterns unless there is a clear reason to change them.
7. Verify with screenshots at desktop and narrow viewport.

When designing:

- Keep same-category controls the same height and visual weight.
- Use layout density intentionally; do not make everything a large card.
- Keep primary actions visible and secondary/destructive actions quieter.
- Use green for primary/action/positive state, muted red for destructive/danger, warning only for real risk.
- Keep filter panels scannable and grouped.
- Keep tables readable with clear columns, truncation, and useful empty/no-result states.
- Preserve workflow continuity between leads, campaigns, logs, recordings, and console.
- Avoid adding product surfaces that do not exist.

## Handoff Prompt For A Design-System Agent

Use this exact product truth when creating VoiceCake design workflows, skills, prompts, or redesign proposals.

Do not invent VoiceCake billing, teams, API keys, voice generation, voice libraries, subscription usage, or generic SaaS admin screens. VoiceCake is a local outbound calling cockpit with Console, Campaigns, KPIs, Leads, Logs, Recordings, exports, Google Sheets sync, transcription, lead history, follow-ups, call outcomes, campaigns, and recordings.

Create design guidance that improves this actual product: call-session speed, lead context, queue clarity, outcome logging, follow-up discipline, KPI diagnosis, history review, audio/transcription review, data safety, and consistent operational UI.

If a proposed design rule does not help one of those jobs, it probably does not belong in the VoiceCake-specific system.
