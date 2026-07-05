# First GitHub Setup

This PC does not currently have `git` available in the command line path. Use one of these options before the first push.

## Easiest Option: GitHub Desktop

1. Install GitHub Desktop.
2. Sign in to GitHub.
3. Add this local folder as a repository:
   `C:\Users\lakhs\Downloads\VoiceCake`
4. Create a private GitHub repository.
5. Publish the repository.

Before publishing, confirm these folders are not included in the changed-files list:

- `VoiceCake Call Console/VoiceCake_Data/`
- `VoiceCake Call Console/_archive/`
- `90_Archive/`
- `00_VoiceCake_Reference/`
- `VoiceCake Call Console/design-concepts/`

## Command Line Option

After installing Git for Windows, open PowerShell in:

```text
C:\Users\lakhs\Downloads\VoiceCake
```

Then run:

```powershell
git status
git add .
git commit -m "Prepare VoiceCake console for shared GitHub updates"
git branch -M main
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
git push -u origin main
```

Use a private repository because this app is connected to lead data and internal VoiceCake workflows.
