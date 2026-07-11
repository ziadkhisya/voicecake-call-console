# VoiceCake React frontend

Migration frontend for VoiceCake Call Console. Legacy production UI remains in `../static/` until React parity and cutover are approved.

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

Follow `../REACT_MIGRATION_PLAN.md`. Migration batches preserve current behavior and visual structure; redesign begins after parity cutover.
