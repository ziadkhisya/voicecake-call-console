# Partner Codex Setup Prompt

Give the prompt below to the partner's Codex on his PC.

```text
You are setting up the VoiceCake Call Console so this PC uses the shared private GitHub repository for app code while preserving this PC's local live data.

Repository:
https://github.com/ziadkhisya/voicecake-call-console

Primary goals:
1. Get this PC connected to the private GitHub repo.
2. Preserve the existing local VoiceCake data folder if one exists.
3. Clone or update the app code from GitHub.
4. Make the app launch successfully on this PC.
5. Make future Codex edits commit and push code changes to GitHub, while never committing live data.

Important data rule:
Do not delete, overwrite, upload, commit, or move live data unless you first create a backup. Live data includes VoiceCake_Data, recordings, transcripts, exports, lead files, SQLite databases, Chrome profiles, and backups.

Please do the work end to end:

1. Inspect the current PC for an existing VoiceCake/VoiceCake Call Console folder.
2. If an existing `VoiceCake_Data` folder exists, create a timestamped backup before changing anything.
3. Choose a clean working folder for the GitHub copy. Prefer a stable folder such as Documents or Downloads, but avoid nesting the new repo inside an old messy package if that would confuse future updates.
4. Clone the private repo:
   `https://github.com/ziadkhisya/voicecake-call-console`
5. If GitHub authentication is needed, use the installed GitHub connector, Chrome login, Git Credential Manager, GitHub Desktop, or SSH setup. Ask me only if a sign-in, 2FA, or permission approval is required.
6. After cloning, restore/copy the existing local `VoiceCake_Data` folder into:
   `VoiceCake Call Console/VoiceCake_Data`
   inside the cloned repo.
7. Confirm `.gitignore` is protecting `VoiceCake_Data` and other private/generated folders.
8. Install Python requirements if needed using:
   `VoiceCake Call Console/Install VoiceCake Requirements.bat`
9. Launch the app using:
   `VoiceCake Call Console/Launch VoiceCake Call Console.bat`
10. Verify the app opens locally and `/api/config` responds.
11. Run `git status -sb` and confirm no live data is tracked or staged.
12. Report:
   - where the cloned repo is located
   - where the preserved data folder is located
   - whether the app launched
   - whether Git pull/push auth works
   - any manual sign-in/access step that remains

Future workflow rule for this repo:
Before making app edits, pull latest from GitHub.
After successful Codex edits, test, commit, and push safe code/UI/doc changes.
Never commit VoiceCake_Data, recordings, transcripts, exports, local databases, Chrome profiles, handoff zips, generated screenshots, or business reference docs.
```

## What The Partner Should Expect

The first setup may require GitHub sign-in or collaborator access. After that, normal updates should be simple:

```powershell
git pull
```

Then launch the app normally.

After future Codex edits:

```powershell
git status
git add .
git commit -m "Short description"
git push
```

Codex should handle those commands automatically when asked to make app changes, unless GitHub authentication is blocked.
