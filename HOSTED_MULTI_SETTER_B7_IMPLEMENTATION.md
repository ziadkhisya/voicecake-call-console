# VoiceCake B7 Implementation Note

Scope: optional private Cloudflare R2 recording storage. Local storage remains default and fallback. No Cloudflare resource, credential, billing setting, zone, DNS record, Access app, Tunnel, Worker, Page, or D1 database was created.

## Configuration Boundary

`VOICECAKE_RECORDING_STORAGE=local` is default. Set it to `r2` only after approved server-side R2 configuration exists outside Git:

- `VOICECAKE_R2_ACCOUNT_ID`
- `VOICECAKE_R2_BUCKET`
- `VOICECAKE_R2_ACCESS_KEY_ID`
- `VOICECAKE_R2_SECRET_ACCESS_KEY`
- optional `VOICECAKE_R2_ENDPOINT` for isolated test doubles only

`voicecake-r2.env` is ignored. App has no API or browser payload for these values. Browser continues to use existing `/api/recordings` route; backend signs R2 requests and streams authorized playback through existing permission-checked `/api/recording-audio?id=...` route.

## Recording Flow

1. Existing upload writes local recording first.
2. Authenticated call-log save links B6 metadata, then uploads same file to R2 only when R2 mode is enabled.
3. R2 object key is opaque: `recordings/YYYY-MM-DD/<hash>.<extension>`; no local path, lead, phone, or credential enters key.
4. Existing transcription-job queue stays unchanged and reads retained local file. Transcript persistence and B6 retention decisions stay unchanged.
5. Failed R2 upload keeps local metadata/file and writes a safe audit event. No request fails open and no credential/error detail reaches browser.

## Playback And Retention

- R2 bucket remains private; browser never receives bucket credentials or a public object URL.
- Authorized audio uses backend R2 streaming, including byte ranges. Setter ownership is checked before storage access.
- R2 read failure falls back to retained local file. Retention-deleted audio remains unavailable even if local rollback copy still exists.
- Owner-confirmed B6 cleanup deletes due R2 object only; it does not automatically delete local fallback copy. Transcript survives. Manual owner deletion removes remote object before existing local deletion.
- No live recording was moved, bulk-backfilled, or deleted.

## Verification

Disposable B7 test covers signed fake-R2 upload, authorized playback, cross-setter denial, transcript completion, R2 retention cleanup, local default fallback, failed-R2 fallback, audit events, and credential/local-path redaction. Existing B1, B2, B4, and B6 suites also pass.

## Remaining Human Gate

No signed-in Cloudflare tab was available, so account capability has not been inspected. After user signs in, inspect R2 read-only to confirm account can create a private bucket without adding a domain. Before any bucket, API credential/token, billing-affecting setting, or production configuration is created, ask one exact action-time approval naming target account, bucket name/access boundary, affected data, and expected result.
