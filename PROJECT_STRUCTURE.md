# VoiceCake Project Structure

GitHub is for app code and safe project docs. Live business data stays local and backed up.

## Main Paths

- `VoiceCake Call Console/` - working app folder and launcher scripts.
- `VoiceCake Call Console/voicecake-call-console/` - backend, static UI, requirements, and app scripts.
- `VoiceCake Call Console/VoiceCake_Data/` - live local data. Never commit or replace this folder.
- `VoiceCake Call Console/design-concepts/` - local UI concept/reference material. Ignored.
- `00_VoiceCake_Reference/` - private sales/product reference docs. Ignored.
- `90_Archive/` - old handoffs, generated QA artifacts, and legacy snapshots. Ignored.

## Safe To Commit

- `voicecake-call-console/app.py`
- `voicecake-call-console/static/`
- `voicecake-call-console/requirements.txt`
- launcher/install/backup scripts
- small current project docs

## Never Commit

- `VoiceCake_Data/`
- `Business_Leads.xlsx`
- recordings, transcripts, exports
- SQLite databases and backups
- Chrome profiles/cache
- handoff zips/packages
- generated screenshots/temp files
- private business reference docs

## Daily Workflow

1. Pull latest from GitHub.
2. Change app code, scripts, UI, or safe docs.
3. Run the lightest relevant check.
4. Confirm no live/private data is staged.
5. Commit and push.
6. Other PCs pull latest, then launch normally.

Use `VoiceCake Call Console/Backup VoiceCake Data.bat` before major updates or any data migration.
