# React Migration Batch 8 Report

Date: 2026-07-11
Status: React production cutover implemented; legacy deletion awaiting explicit parity approval.

## Cutover

- Python serves `frontend/dist` by default with SPA fallback for application routes.
- `/api/*`, recording audio, transcript downloads, and exports remain handled by existing Python routes.
- Launcher builds React when `dist/index.html` is missing or older than frontend sources/config.
- Missing production build fails fast with a rollback instruction instead of serving a partial UI.

## Rollback

1. Stop VoiceCake.
2. In PowerShell, set `$env:VOICECAKE_FRONTEND = "legacy"`.
3. Run `.\Launch VoiceCake Call Console.bat` from the `VoiceCake Call Console` folder.
4. Confirm `/`, `/leads`, and one API-backed workflow before resuming calls.
5. Clear the variable with `Remove-Item Env:VOICECAKE_FRONTEND` to return to React.

Rollback changes only frontend routing. APIs, SQLite, workbook, recordings, transcripts, and exports are unchanged.

## Verification

- Production build and TypeScript compile passed; Vite reports one existing bundle-size warning.
- Python compile and 13 auth, recording-storage, API/file-route, SPA, and rollback tests passed; one optional remote test skipped.
- Browser smoke passed `/`, `/campaigns`, `/kpis`, `/leads`, `/logs`, `/recordings`, and `/users` with no console errors.
- Desktop and 375 px mobile checks found no horizontal overflow. Client-side Leads navigation and theme toggle passed.

## Legacy cleanup gate

`static/` is retained. No explicit parity approval was supplied for Batch 8, so deletion would violate migration plan. After approval, create a final rollback tag/commit, remove legacy files and the `legacy` branch in `translate_path`, then repeat route and browser QA.

## Remaining risks and redesign start

- Browser QA covers owner local-development route loading and representative interactions; hosted roles and real provider calls remain environment-specific checks.
- Production machines need `pnpm` when frontend source changes require a rebuild. Existing current build launches without Node work.
- Redesign may start only after parity approval. Begin with shared shell/tokens and one screen contract at a time; preserve API payloads and production workflows.
