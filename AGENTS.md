# VoiceCake Codex Instructions

These instructions apply to this repository.

## Source Control Rule

This project uses GitHub as the source of truth for app code and project workflow docs.

When a user asks Codex to change the VoiceCake app backend, frontend, UI, scripts, or safe documentation, treat the GitHub update as part of completing the task unless the user explicitly says not to push.

Default completion flow:

1. Inspect the current state with `git status -sb`.
2. Make the requested code/UI/doc changes.
3. Run the most relevant lightweight verification available.
4. Confirm no live/private data is staged.
5. Commit the safe project changes with a clear message.
6. Push to the configured GitHub remote.
7. Report the commit hash and verification result.

If GitHub authentication is blocked, finish the local commit when possible and clearly tell the user what external sign-in or permission is needed.

## Data Boundary

Never commit live data or bulky generated files.

Protected local-only paths include:

- `VoiceCake Call Console/VoiceCake_Data/`
- `VoiceCake Call Console/_archive/`
- `VoiceCake Call Console/design-concepts/`
- `VoiceCake Call Console/Business_Leads.xlsx`
- `00_VoiceCake_Reference/`
- `90_Archive/`
- recordings
- transcripts
- exports
- Chrome profiles/cache
- handoff zip files
- generated screenshots/temp files

If a task requires changing how data is stored or migrated, create a backup first and explain the migration path.

## App Layout

- App code: `VoiceCake Call Console/voicecake-call-console/`
- Main backend: `VoiceCake Call Console/voicecake-call-console/app.py`
- UI files: `VoiceCake Call Console/voicecake-call-console/static/`
- Live local data: `VoiceCake Call Console/VoiceCake_Data/`
- Launch script: `VoiceCake Call Console/Launch VoiceCake Call Console.bat`

## Safety Checks

Before committing, use `git status --short` and ensure none of the protected paths are staged.

For Python-only backend edits, at minimum run:

```powershell
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -m py_compile "VoiceCake Call Console\voicecake-call-console\app.py"
```

If that bundled Python path does not exist on another PC, use that PC's available Python runtime.

For UI edits, launch the app locally when feasible and verify the affected page.

## Collaboration Rule

Before starting a new edit session, pull the latest code from GitHub.

After finishing a successful edit session, push the new commit so the other PC can pull the update.

Do not use zip handoffs for code updates anymore.
