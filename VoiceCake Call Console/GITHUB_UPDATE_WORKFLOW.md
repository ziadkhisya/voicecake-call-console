# VoiceCake GitHub Update Workflow

Use this once the project is connected to GitHub.

## What Goes To GitHub

- `voicecake-call-console/app.py`
- `voicecake-call-console/static/`
- `voicecake-call-console/requirements.txt`
- launch/install/backup scripts
- README and workflow docs

## What Does Not Go To GitHub

- `VoiceCake_Data/`
- recordings
- transcripts
- lead workbook backups
- exports
- Chrome profile/cache
- generated screenshots
- handoff zip files

## Daily Workflow

### Before Editing

Pull the latest version from GitHub.

```powershell
git pull
```

### After Codex Makes Changes

Check what changed.

```powershell
git status
```

Review the app locally, then commit.

```powershell
git add .
git commit -m "Describe the VoiceCake update"
git push
```

### On The Other Computer

Pull the update.

```powershell
git pull
```

Then launch VoiceCake normally.

## Important

Do not use GitHub to sync live data. GitHub is for code updates. The live `VoiceCake_Data` folder should be backed up separately and eventually migrated to a real hosted database/storage system.
