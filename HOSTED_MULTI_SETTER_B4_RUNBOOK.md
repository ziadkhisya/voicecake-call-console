# VoiceCake B4 ngrok Remote Test Runbook

Status: native-session/ngrok runbook. Keep account-specific endpoint state out of Git; report it only in deployment handoff.

Scope: current centralized Python app behind ngrok's assigned free HTTPS development domain. Use only isolated fake data and generated disposable accounts. Do not start R2, D1, Workers, storage migration, transcription migration, or retention deletion.

Execution order: configure ngrok, run Captured Remote Verification with no persistent service or endpoint already using `127.0.0.1:8766` or assigned domain, then start persistent fake-data service only after harness exits. Harness owns and shuts down its temporary service/endpoint.

## Boundary

```text
Browser
  -> ngrok free HTTPS dev domain
  -> loopback-only VoiceCake test service (127.0.0.1:8766)
  -> isolated VoiceCake_Remote_Test SQLite/filesystem data
```

- Native username/password login is primary remote identity boundary. Passwords use server-side scrypt hashes; sessions use hashed server-side tokens and Secure, HttpOnly, `SameSite=Strict` cookies.
- Cloudflare JWT verification remains optional compatibility code only. No Cloudflare configuration is needed or allowed for this B4 path.
- Desktop app remains local-only at `127.0.0.1:8765` with explicit local owner fallback; set `VOICECAKE_LOCAL_DEV_ROLE=manager` only for a local manager-development session. Never forward that port.
- Test service sets `VOICECAKE_LOCAL_DEV=0`, `VOICECAKE_DISABLE_LEGACY_BOOTSTRAP=1`, and binds only `127.0.0.1:8766`.

## Disposable Test Fixture

Use a fresh empty directory named `VoiceCake_Remote_Test` outside repository. Helper refuses every workspace path and any non-empty target. It creates one fake `555` lead, one fake assigned campaign, and editable internal accounts `owner`, `manager`, `setter1`, `setter2`, and `setter3`.

```powershell
$testRoot = Join-Path $env:LOCALAPPDATA 'VoiceCake\VoiceCake_Remote_Test'
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "VoiceCake Call Console\voicecake-call-console\prepare_disposable_ngrok_test.py" `
  --data-dir $testRoot --confirm-disposable --show-one-time-passwords
```

The command makes the sole initial password display in its own console. Do not redirect, save, paste into chat, or commit that output. Generated passwords are never placed in SQLite plaintext, audit events, app logs, config, or Git.

For an agent-run endpoint that remains online after automated verification, replace `--show-one-time-passwords` with `--discard-one-time-passwords`. That mode deliberately leaves disposable accounts unusable by humans and prints no credentials.

After Captured Remote Verification succeeds, start only isolated persistent test service:

```powershell
$env:VOICECAKE_DATA_DIR = $testRoot
$env:VOICECAKE_DISABLE_LEGACY_BOOTSTRAP = '1'
$env:VOICECAKE_LOCAL_DEV = '0'
$env:VOICECAKE_ENABLE_CLOUDFLARE_ACCESS = '0'
$env:VOICECAKE_HOST = '127.0.0.1'
$env:VOICECAKE_PORT = '8766'
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "VoiceCake Call Console\voicecake-call-console\app.py"
```

## ngrok Setup And Gate

1. Sign into one free ngrok account in Chrome. Inspect assigned development domain read-only and use its exact hostname only after endpoint approval.
2. Install ngrok from official ngrok instructions, then run `ngrok update` before endpoint startup. Store account authtoken only with ngrok's `config add-authtoken` flow in its user config outside repository. Never write it into `voicecake-ngrok.env`, app scripts, source, or chat; do not retain it in copied command history.
3. Before starting any public endpoint, ask exactly one approval question with assigned HTTPS URL, loopback origin `127.0.0.1:8766`, isolated fake-data root, and expected public reachability.
4. Only after approval, start one endpoint against exact assigned URL:

```powershell
ngrok http 127.0.0.1:8766 --url https://<assigned-development-domain> --inspect=false
```

`--inspect=false` prevents ngrok from retaining HTTP login bodies, cookies, or replayable requests. Never use `0.0.0.0`, router port forwarding, a Quick Tunnel substitute, custom DNS, Cloudflare, desktop port `8765`, ngrok request inspection, or request replay for this test.

Free ngrok endpoints can return an `ngrok-agent-ips` header that exposes origin public IP. Loopback binding still keeps VoiceCake port unexposed, but this remains fake-data test deployment only; do not treat free ngrok as production network isolation. See [ngrok browser-warning and origin-IP behavior](https://ngrok.com/abuse).

## Captured Remote Verification

Do not invoke password-display helper through captured agent output. Run this before any persistent service or endpoint exists on `127.0.0.1:8766` or assigned domain. The opt-in runner creates its own fake accounts in memory, never prints credentials, starts exactly one inspection-disabled endpoint, then proves host-offline and ngrok-shutdown behavior before it exits.

Run only after G2 approval:

```powershell
$env:VOICECAKE_TEST_NGROK_URL = 'https://<assigned-development-domain>'
$env:VOICECAKE_TEST_NGROK_PORT = '8766'
$env:VOICECAKE_TEST_NGROK_BIN = 'C:\Path\To\ngrok.exe'
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  -m unittest tests.test_b4_native_sessions -v
```

It sends `ngrok-skip-browser-warning` only from its programmatic test client. Browser testers must still see and acknowledge free warning once; app code never adds bypass header.

## Free-Plan Behavior

- Browser visitors first see ngrok's free browser-warning/interstitial once. Let browser testers acknowledge it manually. Do not change app code to bypass it.
- Programmatic test clients may send the documented `ngrok-skip-browser-warning` header; this is for test transport only, not app authentication.
- Current documented Free limits include one assigned dev domain, up to three online endpoints, 1 GB outbound transfer/month, 20,000 HTTP requests/month, and 4,000 HTTP requests/minute. Verify dashboard usage before a longer test.

Official references: [ngrok pricing and limits](https://ngrok.com/docs/pricing-limits/), [ngrok dev domains](https://ngrok.com/docs/universal-gateway/domains/), [free browser warning](https://ngrok.com/docs/errors/err_ngrok_6024/), [ngrok CLI](https://ngrok.com/docs/agent/cli/).

## Verification Matrix

| Scenario | Expected result |
| --- | --- |
| Fake setter login | `setter1` reaches only assigned fake campaign/lead and can save allowed work. |
| Unknown user | Login stays generic `401`; no account enumeration. |
| Wrong password | Five failed attempts lock username for 15 minutes; next attempt returns `429`. |
| Disabled app user | Existing session is revoked and new login is rejected before data access. |
| Setter cross-user/direct manager endpoint | Backend returns `403`; no B1-B3 bypass. |
| Manager export | Allowed; remote payload/export still excludes local absolute paths. |
| Owner controls | Owner creates, resets, and disables only internal username accounts; new password appears once. |
| Logout | Server session deleted and Secure cookie cleared; protected request then returns `403`. |
| ngrok shutdown | Stop ngrok; public URL fails while desktop service and fake test data remain loopback-only. |

## Recovery And Rollback

1. To halt public access, stop only ngrok endpoint. Do not alter desktop service, router, or Cloudflare.
2. If app is unavailable, verify test service still binds `127.0.0.1:8766`, has `VOICECAKE_LOCAL_DEV=0`, and uses isolated `VoiceCake_Remote_Test` data; restart service, then approved ngrok endpoint.
3. If login fails, confirm account is active in owner-only Users page. Reset password to revoke existing sessions; do not weaken cookie, hash, or rate-limit checks.
4. If an authtoken might be exposed, revoke and replace it in ngrok dashboard first, then stop endpoint and remove local user-level config. Never commit or archive token material.
5. Remove disposable test root manually only after sign-off. Never overwrite or restore live `VoiceCake_Data` from it.
6. If ngrok returns `ERR_NGROK_121`, run `ngrok update`, verify `ngrok version`, then restart only the approved endpoint. Do not upgrade plan or change billing to bypass an agent-version requirement.

## Resource Ledger

Keep exact account-specific values out of Git. Record them only in final deployment report or local operator handoff after public-endpoint approval:

| Resource | Value | State |
| --- | --- | --- |
| ngrok account | `<outside Git>` | Inspect through Chrome only. |
| Assigned development domain | `<outside Git>` | Read-only dashboard value. |
| Public endpoint | `<outside Git>` | Requires exact approval. |
| Loopback origin | `127.0.0.1:8766` | Fake-data service only. |
