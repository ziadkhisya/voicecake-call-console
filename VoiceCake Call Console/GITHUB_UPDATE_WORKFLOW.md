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

GitHub is now the required code update path. Do not send app-code zip files back and forth.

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

## Codex Rule

When Codex makes backend, UI, script, or safe documentation changes in this repository, Codex should normally finish by committing and pushing those safe changes to GitHub.

Codex must not commit:

- `VoiceCake_Data/`
- recordings
- transcripts
- exports
- local databases
- Chrome profiles/cache
- handoff packages
- generated screenshots/temp files
- private business reference docs

Before pushing, Codex should check `git status --short` and verify that only safe code/docs/scripts are staged.
