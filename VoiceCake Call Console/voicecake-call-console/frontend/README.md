# VoiceCake React frontend

Production frontend for VoiceCake Call Console. Python serves `dist/` with SPA fallback; existing `/api/*`, recording, transcript, and export routes stay server-owned.

## Development

Start Python backend on port `8765`, then run:

```powershell
pnpm install
pnpm dev
```

Vite proxies `/api/*` to `http://127.0.0.1:8765`.

## Verification

```powershell
pnpm build
pnpm lint
```

## Production build and rollback

`../launch_voicecake.ps1` runs `build_frontend.ps1` when the production build is missing or stale. Force a rebuild with:

```powershell
.\build_frontend.ps1 -Force
```

React is default. Temporary rollback keeps APIs and data unchanged:

```powershell
$env:VOICECAKE_FRONTEND = "legacy"
..\launch_voicecake.ps1
```

Legacy `../static/` remains only because explicit parity approval has not yet been recorded. Remove it after owner approval and a final rollback checkpoint.

Follow `../REACT_MIGRATION_PLAN.md`. Migration batches preserve current behavior and visual structure; redesign begins after parity cutover.
