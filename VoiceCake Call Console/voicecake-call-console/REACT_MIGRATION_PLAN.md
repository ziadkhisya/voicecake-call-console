# VoiceCake React Migration Plan

Artifact status: current

Created: 2026-07-11

Source of truth: current Python backend, current static UI, runtime behavior, and this migration contract

## Objective

Replace static HTML/CSS/vanilla-JavaScript frontend with React component architecture while preserving current layout, workflows, routes, data, and behavior. Visual redesign starts only after migration parity and cutover.

## Hard boundaries

### Keep during migration

- Python backend, SQLite/workbook integrations, recording pipeline, authentication, authorization, and API behavior.
- Current pages: Console, Leads, Campaigns, KPIs, Logs, Recordings, Users, and Login.
- Current information, actions, state transitions, light/dark behavior, and desktop workflow.
- Legacy frontend as working fallback until React parity is verified.

### Change during migration

- Frontend runtime: React + TypeScript + Vite.
- Styling foundation: Tailwind CSS v4 with semantic CSS variables.
- Interactive primitives: shadcn/ui generated components on Radix primitives.
- Server-state access: TanStack Query over existing `/api/*` endpoints.
- Tables: TanStack Table when first table screen migrates.
- Icons: Lucide React.

### Defer until used

- ECharts until KPI migration.
- Motion until a real interaction benefits from it.
- React Hook Form and Zod until form migration.
- Global client-state library unless React state/context becomes insufficient.
- Any visual redesign, new feature, backend rewrite, or legacy deletion.

## Target architecture

```text
Browser
  -> React/Vite frontend
       -> route components
       -> product components
       -> local shadcn/ui components
       -> typed API client + TanStack Query
  -> existing Python /api/* backend
       -> existing services, workbook, SQLite, recordings, integrations
```

Repository layout:

```text
voicecake-call-console/
  app.py                         existing backend and production server
  static/                        legacy frontend; retained until cutover
  frontend/
    src/
      app/                       providers, router, route metadata
      components/
        ui/                      local shadcn components
        product/                 shared VoiceCake product patterns
      features/                  page/domain implementations
      lib/                       API client, formatting, shared helpers
      styles/                    migration tokens and global styles
    dist/                        generated production build; never hand-edited
```

Development uses Vite with `/api` proxied to the local Python server. Production cutover makes Python serve `frontend/dist` while `/api/*` remains unchanged.

## Migration rules

1. One batch must end buildable and reviewable.
2. Migrate one complete vertical slice at a time: layout, data, actions, states, responsive behavior, and QA.
3. Current UI is migration reference. Do not improve visual design during parity work.
4. Do not remove legacy page until corresponding React page passes parity checks.
5. Add dependencies only in batch that uses them.
6. Preserve API URLs and payloads unless documented blocker requires narrow backend adapter.
7. Every batch: pull, implement, build/typecheck, browser-check affected flow, inspect staged files, commit, push.
8. Never stage `VoiceCake_Data`, recordings, transcripts, exports, screenshots, caches, or generated local graph files.

## Eight batches

### Batch 1 — Foundation and safety rail

Deliver:

- This architecture and batch contract.
- React + TypeScript + Vite scaffold in `frontend/`.
- Tailwind v4, shadcn/Radix foundation, Lucide, React Router, and TanStack Query.
- Vite `/api` development proxy.
- Minimal provider/router shell with placeholder migration route.
- Build and typecheck verification.

Done when React scaffold builds independently and changes no production route.

### Batch 2 — Shared shell, API, authentication

Deliver:

- Typed API client and normalized error handling.
- Current-user/session query.
- Route protection and role-aware navigation.
- Sidebar/topbar/theme behavior reproduced as React components.
- Login and Users migrated because they validate authentication, forms, permissions, tables, dialogs, and notifications.

Done when Login and Users workflows match legacy behavior through real backend APIs.

### Batch 3 — Leads

Deliver:

- TanStack Table foundation.
- Leads search, filters, sorting, row actions, details, annotations, imports, and required states.
- Shared table, filter-bar, badge, detail-panel, and confirmation patterns.

Done when real Leads workflow has feature parity and desktop/mobile QA.

### Batch 4 — Campaigns

Deliver:

- Campaign list/detail, creation preview, assignment, status changes, and campaign lead views.
- Reuse shared form, table, dialog, and status components.

Done when campaign lifecycle matches legacy behavior.

### Batch 5 — KPIs, Logs, and Recordings

Deliver:

- ECharts introduced for real KPI visualizations only.
- KPI filters, metrics, charts, and breakdown tables.
- Logs filters, annotations, follow-up/recording actions.
- Recordings list, playback, transcript, storage, and transcription states.

Done when all three support loading, empty, error, permission, and success states.

### Batch 6 — Main Console core

Deliver:

- Queue/sheet/campaign selection.
- Lead navigation, contact details, decision-maker selection, provider selection, and call launch.
- Current dense layout reproduced without visual redesign.

Done when operator can select and launch a call through React using real data.

### Batch 7 — Main Console completion

Deliver:

- Recorder arming/capture/upload flow.
- Outcomes, notes, follow-ups, attachments, history, timers, and recovery states.
- Full main-console regression and responsive QA.

Done when complete call attempt can be performed and persisted with parity.

### Batch 8 — Production cutover and cleanup

Cutover implemented 2026-07-11. React is default; legacy deletion remains gated on explicit parity approval. See `REACT_MIGRATION_REPORT.md` for rollback and remaining risks.

Deliver:

- Python serves production React build with SPA fallback while preserving `/api/*` and recording/transcript file routes.
- Launcher/build workflow updated.
- All routes smoke-tested.
- Legacy static frontend removed only after explicit parity approval.
- Migration report records remaining risks and future redesign starting point.

Done when React is default production UI and rollback path is documented.

## Batch handoff contract

Start each future conversation with:

```text
Run VoiceCake React migration Batch N from REACT_MIGRATION_PLAN.md.
Preserve visual and behavioral parity. Do not redesign.
Pull first, complete only this batch, verify, commit, and push.
```

End each batch with:

- Commit hash and pushed branch.
- Build/typecheck/test results.
- Browser flows checked.
- Parity gaps or deferred work.
- Exact next-batch entry point.

## Redesign gate

Redesign begins only after Batch 8 or explicit migration-parity approval. At that point, references are decomposed into tokens, primitives, components, and screen contracts. Each page is then redesigned separately without changing established backend contracts.
