# VoiceCake Call Console: project tracker

Read this first in every new conversation. Newest entries at the top of each section.

## Where we are (2026-12-04)

- **Live:** https://voicecake-console.lakhsadi10.workers.dev. Cloudflare Worker version `065deaec`, rollback `c4bfc17c`.
- **Code:** GitHub `ziadkhisya/voicecake-call-console`, `main` at `a5ecfb6`. Local clone `D:\Glo3D_Sales_Training_Partner_Handoff_2026-12-02\voicecake-call-console`.
- **Users:** one remote partner (an owner) calls from the Console every day.
- **Stack optimization plan (steps 1–5):** finished.
- **Next:** the real layout/UX redesign, as its own project in a new conversation. Start with UX research and put the Console first, since the partner uses it all day.

## Up next

| Priority | Work | Notes |
|---|---|---|
| 1 | Layout and UX redesign | Research first, then designs as Claude artifacts, built only after approval. Console first. |
| 2 | New features | None chosen yet. |
| 3 | Glo3D integration | Fold VoiceCake into Glo3D. |
| Later | Remove the legacy page CSS from `web/src/index.css` | Now mostly unused. Remove carefully; the Console still uses some `console-*` classes. |
| Later | Logs page "Export CSV" | Still the old 9-column format. |

## Rules (always)

- **Features:** never remove or change features or UI without the user's explicit OK. A cleanup keeps behaviour and look identical.
- **Design:** designs are made first as Claude artifacts and built in the app only after the user finalizes them. No screenshot reviews.
- **Push and deploy:** each needs the user's OK every time. Deploy outside the partner's call blocks.
- **Never commit:** secrets, business data, `.dev/`, exports, `dist`, `.wrangler`.
- **Test logins:** use only the disposable ones in `.dev/logins.json`.
- **Commits:** end the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## How to work

- **Commands** (repo root, use `pnpm.cmd` in PowerShell):
  - `pnpm check`: typecheck and lint.
  - `pnpm test`: build plus the Worker tests.
  - `pnpm e2e`: Playwright in Edge on port 8787, 17 tests. Stop any preview server first.
  - `pnpm run deploy`: build and deploy.
- **Layout:**
  - `web/`: React 19, Vite, Tailwind 4, Coss/shadcn on Base UI.
  - `worker/`: Cloudflare Worker with D1, R2, a Queue, Workers AI and a 15-minute cron.
  - `shared/api.ts`: types the web app and Worker share.
- **Design system:**
  - The shared page parts are in `web/src/components/product/page.tsx`.
  - The page colours are scoped with `.vc-page` / `.vc-tokens` in `index.css`, using the Console teal in light and dark.
  - Use `NativeSelect` for drop-downs; the tests rely on native selects.
- **Design canvas:** "VoiceCake Redesign" https://claude.ai/artifact/X4NuGQxEnV4BYfULE5ZVEf. Artboards for Logs (Main), Leads, Campaigns, KPIs, Recordings, Users, Sync, Export and Loading.
- **If C: is full:** point `TEMP`/`TMP`/`WRANGLER_LOG_PATH` at `D:\Glo3D_Sales_Training_Partner_Handoff_2026-12-02\_tmp`.

## History

### 2026-12-04: Stack plan, step 5: design system restyle (done)
- Leads, Campaigns, KPIs, Recordings, Logs, Users, the Sync/Export panels and the loading/error screens moved from legacy CSS onto Coss components.
- **Scope:** a restyle only. Every page kept its structure, features and labels. The one approved change: filters moved into a top bar.
- **Small fixes made along the way:**
  - The Users "Open Console" link pointed at `127.0.0.1:8765`.
  - Review status now reads "Good call" instead of `good_call`.
  - The Users page scrolled sideways on phones.
  - Campaigns History is placed under the builder.
- **Kept on purpose:** the browser's own audio player on Recordings (keeps volume and speed) and the change labels on the KPI cards.
- **Checks:** check, test and e2e (17/17) passed, plus light/dark and desktop/phone screenshots.
- **Shipped:** commit `a5ecfb6`, deployed as `065deaec`. Build caches cleaned (343 MB).
- The Console, login and sidebar were already on the new components before this step.

### 2026-12-04: Step 4: real Excel exports (done)
- The Console panel's Excel export and Leads "Export XLSX" produce real workbooks, modelled on the desktop app. `3660c67`, deployed `e29c7174`.
- **Follow-up:** the panel's CSV/JSON follow the chosen type and period, and Leads "Export CSV" exports the selected list. `5ab5cad`, deployed `c4bfc17c`.

### 2026-12-04: Step 3: Playwright tests per role (done)
- `pnpm e2e` covers each role's pages, saving a call, DNC, exports and per-tab sign-in. `366bae0` (tests only, no deploy).

### 2026-12-03: Step 2: Console data diet (done)
- **No visible change:** the Console no longer receives data it never reads (`6d1decf`).
- **Approved fixes (`a3ed4ab`, deployed `2caa0eda`):**
  - After a save, only the changed lead is updated.
  - Duplicate checks look at the full history.
  - The 1,000-status cap is fixed.
  - Leads bulk DNC is fixed.

### 2026-12-03: Step 1: load each page on demand (done)
- `9fc7e88`, deployed `d264f54c`.

### 2026-12-03: Size pass rolled back
- A "lighter app" pass (`4e856d9` … `59532e1`) removed features without approval. It was reverted by `f3ef8bf`, which restored `eeb1340`.
- **Lesson:** the never-remove-features rule above.

### 2026-12-02 – 12-03: Move to Cloudflare
- **Move:** the app moved from the Python desktop app with a tunnel to the Cloudflare Worker. The desktop app was retired, with its last state tagged `desktop-final` (`8ab0b5c`).
- **Other changes in this period:**
  - Login is per tab, with sign-out after 30 minutes idle (`af5eda5`).
  - Cloud lead import and lead pool (`8ab0b5c`).
  - The repo was cleaned and the Worker split (`3b2efa5`, `eeb1340`).
- An orphaned staging Worker `voicecake-b8-staging` still exists in Cloudflare.

### 2026-07: Console and sidebar redesign
- Console, analytics rail, sidebar and login redesigned on the design system (`docs/design/`).
