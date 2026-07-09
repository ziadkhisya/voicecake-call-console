# VoiceCake Call Console

Local MVP dialer/logging console for fast outbound call blocks.

## Run

Use the wrapper launcher from the parent folder:

```powershell
.\Launch VoiceCake Call Console.bat
```

The launcher auto-detects the Codex bundled Python runtime for the current Windows user and falls back to `python` or `py -3` when available.

Open:

```text
http://127.0.0.1:8765
```

## Calling

Use the `Platform` selector in Call controls to choose the calling app before pressing the call button.

Zoom Phone launches through:

```text
zoomphonecall://PHONE_NUMBER
```

Quo launches through the Windows phone-link handler:

```text
tel:PHONE_NUMBER
```

For Quo calling, install the Quo Windows desktop app and set it as the default app for phone links/`tel:` links in Windows. Quo's public API supports call lookup, recordings, transcripts, summaries, and call webhooks, but it does not currently expose a documented endpoint for starting outbound calls directly.

## Recording With Desktop Calling Apps

Click `Arm Recorder` once at the start of the call block from Chrome or Edge. Select the entire screen and enable system audio. The console mixes shared system audio with the microphone, converts each clip to MP3, and removes the raw browser upload after conversion.

## Outputs

Mutable data is stored outside the code folder in:

```text
VoiceCake_Data/
```

That folder is intentionally separate from `voicecake-call-console/` so app updates can replace code without touching real calls.

- Lead workbook: `VoiceCake_Data/Business_Leads.xlsx`
- Database/logs/campaigns/reviews: `VoiceCake_Data/voicecake.sqlite3`
- Recordings: `VoiceCake_Data/recordings/YYYY-MM-DD/`
- Transcripts: `VoiceCake_Data/transcripts/YYYY-MM-DD/` TXT files; JSON downloads are generated from the database when needed.
- Exports: `VoiceCake_Data/exports/`
- Groq/transcription settings: `VoiceCake_Data/transcription_settings.json`
- Browser profile/permissions: `VoiceCake_Data/chrome-profile/`
- Runtime logs: `VoiceCake_Data/runtime/`

Use `Open VoiceCake Data Folder.bat` to inspect the data folder.
Use `Backup VoiceCake Data.bat` before major updates.

## Updating

For future updates, keep `VoiceCake_Data/` and replace only the app code/package. Do not overwrite `VoiceCake_Data/`.
