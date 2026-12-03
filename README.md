# VoiceCake Call Console

Internal dialer for cold-calling campaigns: import lead lists, build campaigns, call from the Console,
log outcomes, record calls (transcribed automatically), review KPIs and recordings.

Hosted on Cloudflare (Worker + D1 + R2 + Workers AI) at https://voicecake-console.lakhsadi10.workers.dev.

```powershell
pnpm install
pnpm dev:worker   # terminal 1: local backend + test logins in .dev/logins.json
pnpm dev          # terminal 2: React app at http://localhost:5173
```

Layout, commands and rules for changes: see [AGENTS.md](AGENTS.md).
The last version with the Python desktop app is git tag `desktop-final`.
