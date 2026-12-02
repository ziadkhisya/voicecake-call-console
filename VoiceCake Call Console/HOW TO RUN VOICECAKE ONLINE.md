# How to run VoiceCake online

This turns one Windows PC into the VoiceCake server. Anyone you give an account to can open
a link from their own laptop, log in, and use the full call console in their browser.

- **The host PC** runs the app and keeps all the data (leads, calls, recordings).
- **Everyone else** only needs a browser and the link. Nothing to install on their side except Zoom Phone for calling.

---

## Part 1 — Set up a host PC (once per PC)

The host must be a **Windows** PC that can stay on.

1. **Copy the whole `VoiceCake Call Console` folder** onto the PC.
   - Moving to a new PC? Copy `VoiceCake_Data` too — that is where all the real data lives.
   - Updating the app on a PC that already has data? Replace everything **except** `VoiceCake_Data`.
2. **Install Python 3** from python.org, if the PC doesn't have it. Tick "Add Python to PATH" during install.
3. **Double-click `Install VoiceCake Requirements.bat`.**
4. **Install Cloudflare's tunnel tool.** Open PowerShell and run:
   ```powershell
   winget install Cloudflare.cloudflared
   ```
5. **Stop the PC from sleeping:** Settings → System → Power → Screen and sleep → set "When plugged in, put my device to sleep after" to **Never**.
6. **Create the first owner account** (only needed once, when no accounts exist yet).
   Double-click `Create VoiceCake Login.bat`, choose **1**, and type your username.
   - The password is shown **only once**. Save it in a password manager straight away.
   - Everyone else is created later from the **Users** page inside the app (see "Managing accounts").

---

## Part 2 — Go online (every time)

1. Double-click **`Start VoiceCake Online.bat`**.
2. Wait about 20–30 seconds. It shows a link like:
   ```
   https://some-random-words.trycloudflare.com
   ```
   The link is also copied to the clipboard and saved in `VoiceCake Online Link.txt`.
3. Send that link to the person who will use it (WhatsApp, email, etc.).
4. You can close the black window. VoiceCake keeps running in the background.

**The link changes** every time you run Start, and whenever the PC restarts.
When that happens, send the new link. As long as the PC stays on, the link stays the same.

To turn it off: double-click **`Stop VoiceCake Online.bat`**. The link stops working immediately.

---

## Part 3 — For the person using it (any laptop)

1. Open the link in **Chrome or Edge** and bookmark it.
2. Log in with the username and password you were given.
   - You'll need to log in again every time you close the tab (or the browser), and after 30 minutes with no mouse or keyboard activity. A call that is being recorded or uploaded is never cut off.
3. To make calls: install the **Zoom Phone** desktop app on the laptop and sign in to it.
   The call button in VoiceCake opens the number in Zoom Phone.
4. To record calls: at the start of a call block, click **Arm Recorder**, choose **Entire screen**,
   and switch on **Share system audio**. Recordings are uploaded to the host PC automatically.

---

## Managing accounts

Do this from the **Users** page inside the app. Only owners can see it.

1. Open the link and log in with your owner account.
2. Go to **Users** → create a user → enter a username and display name → pick a role:
   - **Owner**: sees and controls everything, including Users.
   - **Manager**: runs leads, campaigns and reviews, but can't manage users.
   - **Setter** (caller): sees only their own assigned campaigns and calls.
3. The app generates a password and shows it **once**. Click **Copy password** and send it to the person
   along with their username and the link.
4. Lost password? Open **Users**, pick the person, and click **Reset**. They get a new password and are
   signed out everywhere.

Each person logs in as themselves, so their calls, notes and recordings are saved under their own name.

**Locked out with no owner who can log in?** Double-click `Create VoiceCake Login.bat` on the host PC.
Use **1** to create a new owner or **2** to reset an existing password. This is the emergency backdoor
and only works on the host PC itself.

---

## If something goes wrong

| Problem | Fix |
|---|---|
| "cloudflared is not installed" | Run `winget install Cloudflare.cloudflared` in PowerShell, then Start again. |
| "No login accounts exist yet" | Run `Create VoiceCake Login.bat` once to create the first owner. |
| "Python was not found" | Install Python 3 (tick "Add to PATH"), then run `Install VoiceCake Requirements.bat`. |
| "Port 8765 is used by another program" | Close the regular `Launch VoiceCake Call Console.bat` window/app, or restart the PC, then Start again. |
| The link opens an error page | The PC is off, asleep, or VoiceCake was stopped. Run Start again and send the new link. |
| "Too many login attempts" | Wait 15 minutes, or have an owner reset the password on the **Users** page. |
| Forgot a password | An owner resets it on the **Users** page. If no owner can log in, use `Create VoiceCake Login.bat` → **2** on the host PC. |
| Anything else | Logs are in `VoiceCake_Data\runtime\` (`server.err.log` for the app, `tunnel.log` for the link). |

---

## Keep in mind

- **Back up** with `Backup VoiceCake Data.bat` before updates. The host PC is the only copy of the recordings.
- **Don't share passwords in group chats.** If one leaks, reset it.
- The regular `Launch VoiceCake Call Console.bat` is for local use on this PC only, without the link.
  Don't run it and the online version at the same time.
