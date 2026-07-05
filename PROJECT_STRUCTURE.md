# VoiceCake Project Structure

This workspace is now organized around one rule: code can be shared through GitHub, live business data should stay local/backed up unless we intentionally migrate it.

## Main Folders

- `VoiceCake Call Console/` - the working app folder.
- `VoiceCake Call Console/voicecake-call-console/` - app code and UI files that belong in GitHub.
- `VoiceCake Call Console/VoiceCake_Data/` - live data: leads, call logs, recordings, transcripts, exports, settings. Do not commit this folder.
- `VoiceCake Call Console/design-concepts/` - UI concept images/reference material.
- `00_VoiceCake_Reference/` - sales, offer, script, playbook, and product reference docs.
- `90_Archive/` - old handoff packages, generated QA screenshots, temp files, and legacy runtime snapshots.
- `tools/` - local helper scripts for reports or packaging.

## GitHub Rule

Commit code and small project docs. Do not commit:

- `VoiceCake_Data/`
- recordings/transcripts/exports
- Chrome profiles
- handoff zips/packages
- generated screenshots/temp files
- private business reference docs unless you intentionally decide otherwise

## Daily Editing Rule

Both editors should work from the same GitHub repository.

1. Pull the latest code before starting.
2. Make changes through Codex.
3. Test the app locally.
4. Commit and push the code changes.
5. The other person pulls the latest code.

Live data should be backed up separately using the existing backup script before major updates.
