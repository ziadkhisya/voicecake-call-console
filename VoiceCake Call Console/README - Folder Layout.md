# VoiceCake Call Console Folder

This folder contains the calling app and everything needed to run or update it.

## Main Items

- `voicecake-call-console/` - app code and static UI files.
- `VoiceCake_Data/` - live working data. Do not delete this during updates.
- `design-concepts/` - UI concept/reference images.
- `_archive/` - preserved legacy runtime files that should not be committed.
- `Launch VoiceCake Call Console.bat` - opens the app.
- `Stop VoiceCake Call Console.bat` - stops the app.
- `Install VoiceCake Requirements.bat` - installs Python dependencies.
- `Install VoiceCake Desktop Shortcut.bat` - recreates the desktop shortcut.
- `Open VoiceCake Data Folder.bat` - opens the live data folder.
- `Backup VoiceCake Data.bat` - creates a zip backup of live data.

## Update Rule

Keep `VoiceCake_Data/`. Replace app/code files only.

## GitHub Rule

Commit code, scripts, and small docs. Do not commit `VoiceCake_Data/`, recordings, exports, transcripts, Chrome profiles, handoff zips, generated screenshots, or private business reference docs.

The main `VoiceCake/` folder outside this one now has `00_VoiceCake_Reference/` for general VoiceCake documents and `90_Archive/` for handoff/generated files.
