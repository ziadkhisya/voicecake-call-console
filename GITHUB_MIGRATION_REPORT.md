# VoiceCake GitHub Migration Report

Date: 2026-07-05

## Goal

Prepare VoiceCake for shared GitHub-based editing while keeping live call data, recordings, transcripts, exports, and private operating files out of source control.

## Completed

- Organized root project folders.
- Moved business/reference materials into `00_VoiceCake_Reference/`.
- Moved handoff packages, generated QA artifacts, and temp files into `90_Archive/`.
- Moved legacy runtime files out of `voicecake-call-console/` into `VoiceCake Call Console/_archive/legacy-runtime-snapshot/`.
- Preserved live data in `VoiceCake Call Console/VoiceCake_Data/`.
- Added root `.gitignore` to protect private and bulky files.
- Updated app-level `.gitignore`.
- Added `PROJECT_STRUCTURE.md`.
- Added `GITHUB_FIRST_SETUP.md`.
- Added `VoiceCake Call Console/GITHUB_UPDATE_WORKFLOW.md`.
- Verified the app code syntax with the bundled Python runtime.
- Boot-tested the app against the live data folder on a temporary local port.

## GitHub Boundary

GitHub should contain:

- App backend code.
- App UI files.
- Launch/install/backup scripts.
- Small project documentation.
- Helper scripts that are safe to share.

GitHub should not contain:

- `VoiceCake Call Console/VoiceCake_Data/`
- `VoiceCake Call Console/_archive/`
- `90_Archive/`
- `00_VoiceCake_Reference/`
- recordings
- transcripts
- exports
- Chrome profiles/cache
- handoff zip files
- generated screenshots/temp files

## Current Repository State

The local folder is initialized as a Git repository but had no commits before this migration. The intended first commit should include only code, scripts, and safe documentation.

## GitHub Repository

The private GitHub repository was created at:

```text
https://github.com/ziadkhisya/voicecake-call-console
```

The local repository was connected to:

```text
git@github.com:ziadkhisya/voicecake-call-console.git
```

The first clean project commit was pushed to `main`.

## Local Push Access

This PC uses a repository-scoped SSH deploy key stored in the ignored live data folder:

```text
VoiceCake Call Console/VoiceCake_Data/runtime/voicecake_call_console_deploy_key
```

The deploy key has write access to this repository only. It is intentionally not committed to GitHub.
