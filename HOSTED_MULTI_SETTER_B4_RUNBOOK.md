# VoiceCake B4 Protected Remote Test Runbook

Status: local-safe preflight complete. No Cloudflare Access application, policy, Tunnel, hostname, DNS record, billing change, or public route has been created by this runbook.

Scope: current centralized Python app, Cloudflare Access, and one named remotely managed Tunnel. Test only with isolated disposable data. Do not start R2, D1, Workers, storage migration, transcription migration, or retention deletion.

## Preflight Facts

- Cloudflare account currently has no managed zone. Do not add, purchase, transfer, or change a domain until exact hostname approval.
- `cloudflared` is not installed on trusted host.
- Desktop app continues to bind local `127.0.0.1:8765`. Remote test must use separate local port `8766` and a separate disposable data root.
- Local-owner fallback now requires `VOICECAKE_LOCAL_DEV=1`. Hosted runtime must set it to `0`.
- Backend validates `CF-Access-Jwt-Assertion` against Cloudflare Access JWKS, issuer, audience, signature, expiry, and optional not-before claim. It maps verified email to an active local user; missing, invalid, unknown, and disabled identities deny.

## Isolated Test Service

Never point a Tunnel at `VoiceCake Call Console/VoiceCake_Data/` or at desktop service on port `8765`.

Use a fresh local directory named `VoiceCake_Remote_Test`, outside repository, for example:

```powershell
$env:VOICECAKE_TEST_OWNER_EMAIL = '<approved-test-owner-email>'
$env:VOICECAKE_TEST_MANAGER_EMAIL = '<approved-test-manager-email>'
$env:VOICECAKE_TEST_SETTER_EMAIL = '<approved-test-setter-email>'
$testRoot = Join-Path $env:LOCALAPPDATA 'VoiceCake\VoiceCake_Remote_Test'
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "VoiceCake Call Console\voicecake-call-console\prepare_disposable_access_test.py" `
  --data-dir $testRoot --confirm-disposable
```

The helper refuses a non-empty directory, any directory not named `VoiceCake_Remote_Test`, and every directory inside VoiceCake workspace. It creates only one fake campaign, one fake `555`-number lead, and supplied test user records. It never imports legacy workbook, database, recordings, or transcripts.

Start the test service only after its Access team domain and audience tag exist:

```powershell
$env:VOICECAKE_DATA_DIR = $testRoot
$env:VOICECAKE_DISABLE_LEGACY_BOOTSTRAP = '1'
$env:VOICECAKE_LOCAL_DEV = '0'
$env:VOICECAKE_HOST = '127.0.0.1'
$env:VOICECAKE_PORT = '8766'
$env:VOICECAKE_ACCESS_TEAM_DOMAIN = 'https://<team-name>.cloudflareaccess.com'
$env:VOICECAKE_ACCESS_AUD = '<application-audience-tag>'
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "VoiceCake Call Console\voicecake-call-console\app.py"
```

`voicecake-access.example.env` lists equivalent placeholders. Keep actual values in ignored local configuration or operating-system service configuration; do not commit them.

## Required Cloudflare Gates

Ask one exact approval question immediately before each mutation:

1. Create or choose Zero Trust organization, exact self-hosted Access application, deny-by-default policy, allowed test identities, and session duration.
2. Create named remotely managed Tunnel on trusted host.
3. Create exact published-hostname route/DNS record to `http://127.0.0.1:8766`.
4. Remove test setter from Access policy for revocation test.
5. Restore test setter to Access policy after revocation test.
6. Any plan, payment, or spend change.

Do not use TryCloudflare/Quick Tunnel. Do not expose port `8766` directly. Do not use a multi-level subdomain unless its certificate requirement is explicitly reviewed.

Suggested hostname after a zone exists: `voicecake-test.<approved-zone>`. It is intentionally separate from any future production hostname and avoids a multi-level wildcard/certificate complication.

Cloudflare setup after approval:

1. Create a self-hosted Access application for exact approved hostname. Set an explicit allow policy only for approved test identities; no broad email-domain or bypass rule.
2. Copy Access team domain and Application Audience (AUD) tag into local hosted-service environment only.
3. Install connector using Cloudflare dashboard's named remotely managed Tunnel command on trusted host. Keep token outside repository and do not place connector credentials under workspace.
4. Add one Published application route from exact hostname to `http://127.0.0.1:8766`.
5. Confirm Tunnel shows `Healthy`, direct port has no public listener, and unapproved identity is denied before testing app data.

Official references: [Validate Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [create a remotely managed Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/).

## Fake-Data Verification Matrix

| Scenario | Expected result |
| --- | --- |
| Approved setter | Access allows login; app exposes only assigned disposable campaign/lead; fake log save succeeds. |
| Unknown identity | Access denies before origin. Backend also denies valid-but-unknown Access identity. |
| Disabled app user | Access can authenticate; backend returns 403 before data access. |
| Manager | Access allows approved manager; manager operations work but no absolute local paths appear. |
| Setter direct manager endpoint | Backend returns 403. |
| Invalid/missing JWT at origin | Backend returns 403; local-owner fallback remains off. |
| Access revocation | After separate approval, remove setter from allow policy; hostname denies. Restore only after separate approval. |
| Host offline | Stop only disposable port-`8766` service or connector; hostname fails cleanly and never falls back to local desktop data. |

Record only pass/fail, date, hostname, Access application name, policy name, Tunnel name, and non-secret connector status in safe documentation. Never record JWTs, Tunnel token, certificate, local path, screenshots, or test identity email addresses in Git.

## Recovery And Rollback

1. For service failure, confirm disposable service uses `VOICECAKE_LOCAL_DEV=0`, binds `127.0.0.1:8766`, and has `VOICECAKE_DISABLE_LEGACY_BOOTSTRAP=1`; restart app, then connector.
2. For identity failure, confirm team domain and AUD match Access application's current values. Do not weaken verifier or accept email headers.
3. To halt remote test access, use approved Access-policy removal or disable approved Access route. Keep local desktop app available on port `8765`.
4. Do not delete Tunnel until hostname, Access policy, restart instructions, and audit information are recorded.
5. Keep disposable test root for evidence or remove it manually only after test sign-off. Never restore or overwrite live data from test root.

## Resource Ledger

Fill only after approved creation:

| Resource | Value | State |
| --- | --- | --- |
| Zone | `<none yet>` | No managed zone found during preflight. |
| Hostname | `<none yet>` | Awaiting exact approval. |
| Access application | `<none yet>` | Awaiting approval. |
| Access allow policy | `<none yet>` | Awaiting approval. |
| Tunnel | `<none yet>` | Awaiting approval. |
| Published route | `<none yet>` | Awaiting approval. |
