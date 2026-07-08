# VoiceCake Product Design Brief

Use this brief as the VoiceCake-specific context for design-system work, UI audits, redesign planning, Codex skills, and reference-led product design workflows.

For deeper product detail, see `VOICECAKE_UI_REALITY_PACK.md`.

## Product Truth

VoiceCake is a local outbound calling cockpit. It helps an operator prepare lead queues, run cold-call sessions, record attempts, classify outcomes, schedule follow-ups, inspect lead history, review recordings, transcribe useful calls, export data, and sync operating reports to Google Sheets.

VoiceCake is not currently:

- an AI voice-generation SaaS
- a voice library
- a billing or subscription console
- an API-key/developer settings product
- a team/workspace admin tool
- a generic CRM landing page

Do not invent those surfaces unless the user explicitly asks to add them as new product features.

## Primary User And Job

The primary user is an outbound operator/founder running focused call blocks. They care about:

- fast lead selection
- confidence in the current lead context
- quick call launch
- reliable recording state
- low-friction outcome logging
- follow-up discipline
- reviewing history, audio, transcripts, and KPIs later

The interface should feel like a calm operations cockpit: dense, legible, fast, and serious.

## Current Product Surfaces

### Console

The main live calling workspace. It has a queue panel, active lead/call panel, outcome logging, notes, follow-up scheduling, recording controls, performance sidebar, lead history modal, export menu, and Google Sheets sync controls.

The Console is currently the strongest surface. Preserve its three-zone model: queue, active call, performance/status.

### Campaigns

Campaign builder and campaign progress workspace. It supports filtered queue creation from workbook leads, preview-before-create, daily/total targets, selected lead inspection, and campaign status/progress.

### KPIs

Cold-call funnel analytics. It supports date/campaign/sheet/category/phone-type filters, KPI cards, trend chart, funnel/drop-off view, diagnostic groups, and breakdown tables.

### Leads

CRM-like workbook manager. It supports filtering, searching, importing lists, deleting lists, exporting, bulk DNC, lead table scanning, selected lead inspection, CRM annotations, phone numbers, attempt history, and raw profile fields.

### Logs

Call-history audit room. It supports filtering attempts, reviewing call notes/outcomes/recording state, QA status, lead history inspection, and jumping back to a lead or call.

### Recordings

Audio review and transcription workspace. It supports filters, playback, file/folder actions, cleanup selection, review notes, transcription settings, transcript state, transcript retry/download, and linking back to leads/calls.

## Core Objects

Design work must preserve these objects and relationships:

- Leads come from workbook sheets and are enriched with call status and annotations.
- Campaigns select and order leads from sheets.
- Call logs update lead status.
- Lead status drives attempts, callbacks, meetings, terminal states, and next actions.
- Outcomes power logs, lead state, KPIs, auto-transcription rules, and analysis exports.
- Recordings link to call logs where possible.
- Transcription jobs belong to recordings/logs and produce TXT/JSON/SRT/VTT outputs.
- Google Sheets sync publishes KPI and transcript/analysis tables.

## Outcome Model

The structured outcome taxonomy is central to the product. Do not flatten it into simple success/failure labels.

Key groups:

- no response / failed connection
- bad lead / DNC
- gatekeeper / access
- DM reached
- pitched
- resonated
- booked
- callback / meeting follow-up
- skipped/system action

KPI stages depend on these outcome groups: response, DM reached, pitched, resonated, booked, callbacks, gatekeepers, recordings/coverage.

## Design Direction

VoiceCake should look and behave like a professional call-ops command center:

- compact, not sparse
- operational, not decorative
- fast to scan
- calm under repeated use
- table/list/detail heavy
- clear hierarchy between primary, secondary, and destructive actions
- strong state visibility for calls, recordings, sync, transcription, selected rows, and follow-ups

Do not use:

- generic purple/blue AI gradients
- glassmorphism
- oversized bento cards
- landing-page hero sections
- decorative illustrations
- random glows/orbs
- card-in-card clutter
- fake SaaS metrics that do not answer a user question

## Current Visual Language To Respect

Existing UI language:

- collapsed left rail navigation
- soft green-tinted app background
- white/cream work panels
- dark green/teal brand accents
- green primary actions
- muted red destructive actions
- uppercase monospace micro labels
- strong compact headings
- 8px-ish radii
- dense filters, tables, side panels, inspectors, and metric strips

The design system should refine this language, not replace it with a generic dashboard skin.

## Known Weaknesses To Improve

Future design work should investigate:

- page-to-page component consistency
- header/action hierarchy
- same-category button sizing
- table readability and truncation
- empty/no-result/error states
- destructive confirmation patterns
- filter density and saved/collapsible views
- mobile top-heaviness and long-page friction
- Recordings page hierarchy between setup, review, cleanup, and transcription
- Console export/Sheets sync menu complexity
- KPI chart readability and diagnostic usefulness

## Reference Research Targets

Research by screen type, not by vague style.

Useful pattern sources:

- call cockpit / CRM: Close, Aircall, Dialpad, HubSpot, Outreach, Salesloft
- tables and issue/list workflows: Linear, Airtable, GitHub Issues, Stripe, Vercel
- funnel analytics: HubSpot reporting, Close reporting, Mixpanel-style funnels, Stripe dashboards
- audio/transcription review: Descript, Gong, Grain, Riverside, Fireflies
- sync/export/settings: Zapier, Stripe exports, Google integration settings

Borrow structural patterns and interaction logic. Do not clone visual skins.

## Required Design Workflow

Before major UI work:

1. Inspect the actual VoiceCake page in-browser.
2. Identify the page's primary job and primary action.
3. Map the involved data objects, states, and edge cases.
4. Gather references for that exact screen type.
5. Write a screen contract before implementation when planning or redesigning.
6. Reuse existing VoiceCake tokens, components, layout patterns, and data relationships where possible.
7. Verify desktop and mobile screenshots before calling the work done.

For small UI fixes, use the same judgment but keep the process lightweight.

## Anti-Hallucination Rule

If a design proposal includes billing, team roles, API keys, voice generation, voice libraries, subscriptions, generic onboarding, or unrelated SaaS admin pages, reject it unless the user explicitly requested a new product feature in that area.

The correct VoiceCake focus is call-session speed, queue clarity, lead context, outcome logging, follow-ups, campaign planning, KPI diagnosis, call history, recordings, transcription, exports, sync, and data safety.
