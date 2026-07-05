# VoiceCake Call Console Update Guide

This package is an app update only. Do not delete or replace your existing data folder.

## What To Preserve

Keep this folder exactly as it is:

`VoiceCake Call Console\VoiceCake_Data`

That folder contains the important live work:

- `Business_Leads.xlsx`
- `voicecake.sqlite3`
- `recordings`
- `transcripts`
- `exports`
- lead history, call logs, campaign data, recording metadata, and transcription settings

## Safe Update Steps

1. Close VoiceCake Call Console.
2. Run `stop_voicecake.ps1` from the old app folder if the server is still running.
3. Make a quick backup by running `backup_voicecake_data.ps1` from the old app folder.
4. Extract the new update package.
5. Replace only the old `voicecake-call-console` app folder with the new `voicecake-call-console` folder.
6. Do not replace or delete `VoiceCake_Data`.
7. Start the app again with `launch_voicecake.ps1`.

## Important Rule

If Windows asks whether to merge or replace `VoiceCake_Data`, choose no. The update package should not contain that folder.

## Quick Check After Updating

Open the app and confirm:

- The uploaded lead list is still visible.
- Previous call logs are still visible.
- Recordings from the old version still appear in Recordings.
- The Console page has the new redesigned layout.

If any data looks missing, stop and do not make new calls until the backed-up `VoiceCake_Data` folder is restored.
