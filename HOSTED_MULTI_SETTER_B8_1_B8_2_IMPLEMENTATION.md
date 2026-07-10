# VoiceCake B8.1 + B8.2 Implementation Note

Scope: disposable Free-plan staging only. B8.3 is deliberately not started.

## Staging Resources

- Worker: `voicecake-b8-staging`
- D1: `voicecake-b8-staging-db` in WEUR
- Staging URL: `https://voicecake-b8-staging.lakhsadi10.workers.dev`

Exactly one new Worker and one new D1 database were created. Static assets are
served from existing `VoiceCake Call Console/voicecake-call-console/static/`
directory; no local database, recording, transcript, export, user, or secret
was uploaded. There is no custom domain, Pages project, R2 bucket, Queue,
Workers AI binding, Cloudflare Access app, paid service, or production data.

## Runtime Boundary

`cloudflare/src/index.ts` is single Worker boundary. It reads committed B8
contract, gates all eight HTML surfaces and 50 protected API routes before any
B8.3 handling, and sends authorized but unported endpoints to explicit
`501 not_implemented` B8.3 response. Public routes stay limited to health,
login, and logout.

`cloudflare/migrations/0001_b8_contract.sql` creates all 14 contract D1
tables plus bounded auth-rate-limit state. Wrangler migration ledger provides
idempotent application. No fixtures are committed; staging fixture generator
refuses repository output.

`static/_redirects` preserves existing `/static/*` asset URLs without routing
CSS or JavaScript through Worker logic.

## Native Authentication And RBAC

- Owner creates temporary 192-bit generated credentials; password is returned
  once only. User-chosen or low-entropy credentials are not accepted.
- Deployed Free Worker uses plan-approved keyed HMAC-SHA-256 fallback because
  deployed PBKDF2 benchmark did not fit request budget. Each verifier has a
  fresh 128-bit salt; `CREDENTIAL_PEPPER` stays a Cloudflare secret. PBKDF2
  support remains code-only for a future paid/adequate CPU benchmark.
- Session token is 256-bit random. Only SHA-256 token hash enters D1; cookie is
  `Secure`, `HttpOnly`, `SameSite=Lax`, and expires after 12 hours.
- Logout, password reset, disable, and role/status change revoke sessions.
  Last active owner cannot be disabled or demoted.
- Login errors are generic. Username and source failure counters lock after
  bounded failed attempts; audit records exclude passwords, bodies, cookies,
  and verifier material.
- Owner/manager/setter route and page permissions come from committed contract.
  Direct URL attempts receive 403 before unported API handling.

## Operations

```powershell
Set-Location cloudflare
pnpm exec wrangler d1 migrations apply voicecake-b8-staging-db --remote
pnpm exec wrangler deploy
pnpm exec wrangler rollback <previous-version-id>
```

Rotate the Cloudflare `CREDENTIAL_PEPPER` secret and reset cloud credentials
together. For staging rebuild, run migration command twice (second run must
report no migrations), generate a new disposable fixture package outside Git,
replace secret with `wrangler secret bulk`, then seed only that temporary SQL.
Do not migrate or seed local VoiceCake data.

## Verification

- TypeScript typecheck passed.
- Local disposable Worker acceptance passed: contract schema parity,
  authentication lifecycle, cookie flags, rate limit, reset/disable revocation,
  page RBAC, and all protected-route boundaries.
- Remote staged acceptance passed: 222 checks across 50 protected routes.
- Existing B8 baseline, B4 native-session, and B1 permission suites passed:
  33 tests, one expected remote-endpoint skip.
- Manual Chrome check passed: owner login reached Console and Internal accounts;
  owner page had no console errors and no horizontal overflow at 390px.

## B8.3 Boundary

No leads, campaigns, call attempts, recording objects, transcript jobs,
exports, Sheets, transcription, R2, Queue, AI, or production migration logic
is implemented in this Worker. Those authorized contract routes intentionally
remain 501 until B8.3 is explicitly approved.
