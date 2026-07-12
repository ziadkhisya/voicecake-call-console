---
name: VoiceCake Console Page Design System
id: voicecake-console-locked-v1
version: 1.0.0
status: implementation-ready-baseline
scope: console-page
themes:
  - light
  - dark
implementation:
  framework: React 19
  styling: Tailwind CSS 4
  primitives: Coss UI and Base UI
  icons: Lucide
  charts: ECharts
lock:
  information_architecture: locked
  desktop_geometry: locked
  component_anatomy: locked
  light_visual_language: baseline-locked
  dark_palette: provisional
  responsive_behavior: provisional
machine_contract: console-page-design-system.json
---

# Overview

This file is implementation contract for VoiceCake Console page. It converts approved 1536 × 1024 light and dark references into repeatable layout, token, component, interaction, accessibility, and QA rules.

Contract authority, highest first:

1. This document and paired JSON.
2. Approved light reference for visual language.
3. Approved dark reference for geometry and semantic parity.
4. Existing application behavior and route definitions.
5. Existing frontend DESIGN.md foundation.

Reference screenshots are local, generated artifacts and remain uncommitted. Their filenames, dimensions, hashes, and crop coordinates are recorded here so source can be identified without moving protected assets into Git.

## Lock status

| Layer | Status | Meaning |
|---|---|---|
| Information architecture | Locked | Regions, hierarchy, and required feature inventory cannot be simplified away. |
| Desktop layout | Locked | Four-track shell, panel proportions, edge alignments, and use of released runway space are implementation targets. |
| Component anatomy | Locked | Controls and data named in this contract remain present. |
| Interaction priority | Locked | Calling, outcome selection, notes, save, and advance remain primary workflow. |
| Light visual language | Baseline locked | Approved direction; refine only through disciplined visual QA. |
| Dark geometry | Locked | Must remain pixel-consistent with light geometry. |
| Dark palette | Provisional | Current green cast is too pervasive. Neutralization is permitted without structural change. |
| Responsive behavior | Provisional | Desktop is source evidence. Smaller breakpoints are reasoned implementation rules pending separate approval. |

## Sources

| ID | File | Size | SHA-256 | Authority |
|---|---|---:|---|---|
| Layout origin | image-1.png | 1536 × 1024 | 2F0144B47BBC8A13BB6FECE8B1304D8D764D7D6601DAFB0758B665249E46D46D | Density and composition origin |
| Approved light | exec-6f91abe0-895b-49b3-b958-3eb745174e49.png | 1536 × 1024 | DC9F9BE3E225DC4AA381C60BFADBFB3A54C38BBC6D1A2A814014EA7AC5FD1131 | Light-theme visual source |
| Approved dark | exec-98a49bc7-f072-4176-8a18-7ea676195607.png | 1536 × 1024 | 4E5315DB6AD8B45C1334B1D5262EE2C51A941C7DF2094A3FB9B7D7267EF5DB58 | Dark geometry and parity |

Do not copy these images into repository. Do not commit generated crops. Crop manifest later in this file makes region-by-region comparison reproducible.

## Product truth

Console is focused operating surface for outbound caller. User must understand current lead, place or manage call, record exact stage-specific outcome, save notes or follow-up, and move to next lead without context switching.

Primary action changes with call state:

- Idle: Call lead.
- Call complete with valid outcome: Save and call next.
- Active call: End attempt remains available but does not displace other controls.

Required supporting actions:

- Expand or collapse calling runway.
- Inspect lead identity, contact data, context, and prior attempts.
- Choose call provider and recorder settings.
- Move through call progression.
- Select one outcome from active stage.
- Capture notes and follow-up details.
- Review live performance, funnel, session goal, and outcome mix.

Not part of console:

- Transcript or recording-health diagnostics.
- Decorative operational cards unrelated to active call.
- Repeated session metrics in global header.
- Fake pages shown only because they appeared in generated references.

## Route and navigation contract

Existing application routes override screenshot inventions.

| Navigation label | Route | Visibility |
|---|---|---|
| Console | / | All authenticated users |
| Campaigns | /campaigns | Owner or manager |
| KPIs | /kpis | Authenticated users |
| Leads | /leads | Owner, director, or manager |
| Logs | /logs | Authenticated users |
| Recordings | /recordings | Authenticated users |
| Users | /users | Owner only |

Migration at /migration is utility route, not primary rail item. Login at /login is unauthenticated surface.

Never add Follow-up, Analytics, Playbooks, Uploads, or Settings to console navigation unless real routes and product authorization are implemented separately. Role-gated items disappear without leaving blank slots.

# Layout

## Desktop coordinate system

Reference viewport is 1536 × 1024. Measurements tolerate ±4 px for major edges and ±2 px for control heights or text baselines. Coordinates are screenshot evidence, not permission to use absolute positioning.

Desktop shell uses CSS Grid:

- Outer inset: 5 px.
- Inter-region gap: 8 px.
- Primary navigation: 70 px.
- Collapsed calling runway: 48 px.
- Main workspace: 1022 px at reference width.
- Analytics rail: 363 px.

Critical rule: collapsed runway consumes only its 48 px rail. Workspace begins immediately after standard gap. No ghost column, reserved expanded width, empty spacer, or unused canvas is allowed. Released space increases main workspace.

## Wireframe

| Primary nav 70 | Queue rail 48 | Main workspace 1022 | Analytics 363 |
|---|---|---|---|
| Full height | Queue header | Global header spans workspace and analytics |
| Route rail | Collapsed queue | Lead context | Live performance |
| Route rail | Collapsed queue | Call control shelf | Call funnel |
| Route rail | Collapsed queue | Call journey + Notes/follow-up | Session goal + Outcome mix |

Main lower workspace divides into 580 px journey and 434 px notes/follow-up tracks with 8 px gap.

## Region geometry

| Region | X | Y | Width | Height | Notes |
|---|---:|---:|---:|---:|---|
| Primary navigation | 4 | 5 | 70 | 998 | Persistent left rail |
| Queue header | 82 | 5 | 48 | 54 | Runway expand/collapse affordance |
| Queue rail | 82 | 65 | 48 | 939 | Queue count, markers, previous/next |
| Global header | 137 | 5 | 1394 | 54 | Spans workspace and analytics |
| Lead context | 137 | 65 | 1022 | 315 | Identity, facts, history |
| Call controls | 137 | 387 | 1022 | 85 | Stable operational shelf |
| Call journey | 137 | 479 | 580 | 525 | Stage progression and outcomes |
| Notes/follow-up | 725 | 479 | 434 | 525 | Outcome details and save actions |
| Live performance | 1168 | 65 | 363 | 359 | Session metrics |
| Call funnel | 1168 | 431 | 363 | 302 | Stage conversion |
| Session/outcomes | 1168 | 740 | 363 | 264 | Goal and outcome mix |

## Alignment rules

Primary vertical edges at reference width: 4, 82, 137, 725, 1168, and 1531 px.

Primary horizontal edges: 5, 65, 387, 479, 740, and 1004 px.

- Lead context and call shelf share exact left and right edges.
- Journey and notes share top and bottom edges.
- Analytics panels share exact left and right edges.
- Header aligns with workspace start and analytics end.
- Panel title baselines use same 16 px top inset.
- Lower panels fill remaining viewport height at reference size.
- Page must not vertically scroll at reference viewport during normal idle state.
- If content exceeds capacity, scroll nearest content region instead of whole console when practical.

## Density and spacing

Use 4 px base and allowed spacing values 4, 8, 12, 16, 24, 32.

- 4 px: label-to-control or tightly related metadata.
- 8 px: icon-to-label, sibling controls, grid gutters.
- 12 px: compact component internal grouping.
- 16 px: standard panel inset and section separation.
- 24 px: major groups inside large lead panel.
- 32 px: exceptional breathing room only.

Do not compensate for unclear hierarchy with extra boxes. Prefer whitespace, alignment, type weight, and single dividers.

## Responsive behavior

Desktop reference is locked. These rules are provisional:

| Width | Behavior |
|---|---|
| 1440 px and wider | Locked four-track layout. Workspace expands after fixed nav, queue, gap, and analytics rail. |
| 1200–1439 px | Nav may reduce to 64 px; queue remains 48 px; analytics stays at least 320 px; workspace flexes. |
| 1024–1199 px | Analytics moves into drawer or lower section; queue remains collapsed. |
| 768–1023 px | Compact navigation; analytics drawer; journey and notes stack. |
| Below 768 px | Separate mobile composition required. Never mechanically shrink desktop. |

Minimum usable widths: workspace 760 px, analytics 320 px, outcome tile 150 px. When a minimum cannot be honored, change composition rather than clipping.

# Colors

Use semantic custom properties. Components never hard-code theme colors.

## Light theme

| Role | Value | Use |
|---|---|---|
| Canvas | #EEF2EF | App background |
| Surface | #FFFFFF | Primary panels |
| Soft surface | #F8FAF8 | Inputs, quiet bands, secondary fills |
| Band surface | #FBFCFB | Header or subsection bands |
| Selected surface | #EDF7F3 | Selected outcome or active navigation |
| Primary text | #141916 | Titles, primary data |
| Secondary text | #68736E | Metadata, helper text |
| Tertiary text | #77817C | De-emphasized labels |
| Border | #DFE5E1 | Standard separator |
| Strong border | #C9D2CC | Selected or emphasized outline |
| Accent | #0B8F7D | Brand, active state, progress |
| Strong accent | #087765 | Primary action and pressed state |
| Accent soft | #DDF2EB | Low-emphasis accent fill |
| Danger | #B75D50 | Destructive/error state |
| Warning | #B7791F | Attention state |
| Success | #087765 | Confirmed state |

## Dark theme

Current palette is starting point, not final color approval.

| Role | Value | Use |
|---|---|---|
| Canvas | #11130F | App background |
| Surface | #191D17 | Primary panels |
| Soft surface | #21261D | Inputs and selected groups |
| Band surface | #181B15 | Header and quiet band |
| Selected surface | #22372B | Selected outcome |
| Primary text | #F7F1E4 | Titles and primary data |
| Secondary text | #A9AD9D | Metadata |
| Tertiary text | #858B7D | De-emphasized labels |
| Border | #343B2F | Standard separator |
| Strong border | #485240 | Selected outline |
| Accent | #2F7558 | Brand and active state |
| Strong accent | #1F5A42 | Filled actions |
| Highlight | #B9EF6F | Sparse focus and key status |
| Accent soft | #263A2F | Low-emphasis accent fill |
| Danger | #A85243 | Destructive/error state |
| Warning | #C79A55 | Attention state |
| Success | #6FBF91 | Confirmed state |

Known issue: current dark surfaces carry green chroma too broadly and drift into sci-fi styling. Future dark pass should neutralize canvas and panel surfaces, preserve warm login-page text, reduce highlight frequency, and reserve green for actionable or live states. Geometry, hierarchy, and state semantics remain untouched.

## Color usage rules

- Accent marks action, selection, progress, or live status—not decoration.
- Green never floods every surface.
- Selected states include shape, outline, radio fill, or weight beyond color.
- Danger appears only for error or destructive action.
- Charts use semantic text and shape; color is supplemental.
- Normal text meets 4.5:1 contrast. Large text and UI boundaries meet 3:1.
- No purple gradients, neon glow, glass effects, or ornamental spectrum fills.

# Typography

Primary family: Inter. Monospace family: Geist Mono for identifiers or technical values only.

| Role | Size | Line height | Weight | Use |
|---|---:|---:|---:|---|
| Page title | 18 px | 24 px | 650 | Outbound Console |
| Lead title | 20 px | 26 px | 650 | Company identity |
| Panel title | 16 px | 22 px | 650 | Call journey, Notes |
| Section title | 13 px | 18 px | 650 | Gatekeeper outcomes |
| Body | 12 px | 18 px | 450 | Descriptions and metadata |
| Strong body | 12 px | 18 px | 600 | Values and row labels |
| Caption | 10 px | 14 px | 500 | Field labels, timestamps |
| Metric | 16 px | 20 px | 650 | Performance values |
| Button | 12 px | 16 px | 600 | Action labels |

Use tabular numerals for timers, counts, percentages, dates, and phone-adjacent metrics. Avoid all caps except tiny technical labels already established by product. Never solve density by shrinking body text below 12 px.

# Elevation & Depth

Console is layered by background steps, separators, and alignment.

- Panel shadow: 0 1px 2px rgb(0 0 0 / 3%).
- Floating overlay: 0 8px 24px rgb(0 0 0 / 10%).
- Primary call action: 0 8px 18px rgb(0 0 0 / 14%).
- Inputs and ordinary panels do not use diffuse shadows.
- One 1 px border per panel. Avoid nested border stacks.
- Active outcome uses stronger border plus subtle fill, not elevation.
- Tooltips, menus, drawers, and popovers are only floating layers.

# Shapes

- Control radius: 6 px.
- Outcome tile radius: 8 px.
- Panel radius: 10 px.
- Circular markers and progress tracks: 999 px.
- Standard border: 1 px.
- Selected border: 1 px with stronger semantic color; do not grow layout.
- Focus ring: 2 px outside control with 2 px offset where background requires separation.
- Icons use consistent Lucide stroke. Avoid mixing filled and outline icon families.

# Components

## Primary navigation

Anatomy:

1. VC brand mark.
2. Role-aware route list.
3. Conditional Users item for owner.
4. Version/date footer when space permits.

Width is 70 px. Desktop labels remain visible beneath or beside icons as approved. Active route uses soft accent surface, strong icon, and readable label. Hover changes surface only. Focus adds visible ring. Unauthorized items are absent.

Never render fake Follow-up, Analytics, Playbooks, Uploads, or Settings entries.

## Collapsed calling runway

Purpose is preserve queue awareness without sacrificing workspace.

Collapsed anatomy:

1. Expand runway control.
2. Queue total.
3. Compact lead/status markers.
4. Previous and next controls.

Width is exactly 48 px at reference viewport. Expand control needs aria-label and delayed tooltip. Queue total remains visible. Markers may use initial plus dot, but expanded state must expose full text status.

Expanded runway must restore all required functionality:

- Source selector.
- Campaign selector.
- Sheet/manual switch.
- Exact sheet selector.
- Search.
- Queue mode: Active, Fresh, Callbacks, All.
- Sort.
- Order.
- Only leads with decision-maker name.
- Grouped Now, Next, and Later queue.
- Queue pagination and lead count.

Collapsed state does not delete these functions; it hides them behind explicit expansion. Most important: no empty column remains where expanded runway used to be.

## Global header

Height is 54 px. Contains:

- VoiceCake wordmark.
- Divider.
- Outbound Console page title.
- Date/time.
- Profile menu.

Do not place session goal, calls, responses, booked, or callbacks due here. Those metrics belong to live analytics rail and repetition weakens hierarchy.

## Lead context

Anatomy:

1. Company icon.
2. Company name.
3. Contact name and role.
4. Lead-score control.
5. Phone.
6. Local time and location.
7. Review count and rating.
8. Address.
9. Website, Maps, and History links.
10. Prior-attempt timeline.

Company identity is strongest. Contact is secondary. Immediate call context follows. Prior attempts form last row separated by one divider.

Phone must be copyable or actionable. External links show external-link cue. Rating includes text value; stars are supplemental. Prior attempts stay chronological and show channel, relative time, and result.

## Call control shelf

Height is 85 px. Keep controls in stable order:

1. Provider selector.
2. Arm recorder checkbox.
3. Record five seconds after call checkbox.
4. Recorder status with dot and Armed text.
5. Call lead primary action.
6. End attempt action.
7. Call next action.

Call lead is visually dominant. Recorder status never relies on dot alone. Call-state changes may update labels, timer, and enabled state, but should not shift control positions.

## Call journey

Six fixed progression stages:

1. Connection.
2. Gatekeeper.
3. Decision maker.
4. Pitch.
5. Resonance.
6. Booking.

This is call roadmap, not generic outcome categorization. Selecting current stage reveals its outcomes. Completed, current, and future states use connector progress, circle treatment, and text weight. Labels do not truncate at reference width.

Panel anatomy:

1. Call journey title.
2. Six-stage progress.
3. Active-stage title and prompt.
4. Outcome grid.
5. Back.
6. Next-stage action.

## Outcome tiles

Gatekeeper reference uses 3 × 2 grid:

- Blocked / no transfer.
- DM unavailable.
- Transferred / DM not reached.
- Callback time given.
- Email / send info.
- Message taken.

Each tile contains radio, label, and one-sentence explanation. Entire tile is click target. Only one tile can be selected. Selected state uses filled radio, strong border, and quiet semantic surface. Selection may reveal required follow-up fields.

Minimum tile height is 104 px, padding 14 px. Do not shorten labels merely to equalize card height. Do not use hover motion that moves surrounding tiles.

## Notes and follow-up

Tabs: Notes and Follow-up.

Reference fields:

- Callback date.
- Time.
- Time zone.
- Reason.
- Notes.

Actions:

- Cancel.
- Save attempt.
- Save and call next.

Save and call next becomes dominant only when required outcome details are valid. Preserve entered notes across recoverable errors. Show character count. Show autosave status when autosave exists; never imply autosave if only explicit save is implemented.

## Live performance

Metrics:

- Calls.
- Responses.
- DM reached.
- Pitched.
- Resonated.
- Booked.
- Callbacks.
- Gatekeepers.

Use fixed label/value columns and tabular numbers. Period select and refresh belong in panel header. Refresh announces completion without moving content. These metrics must not be copied into global header.

## Call funnel

Stages: Calls, Responses, DM reached, Pitched, Resonated, Booked.

Each row includes label, count, percentage, and horizontal bar. Bars descend with funnel. A nonzero value retains visible minimum. Count and percentage remain readable even if chart fails. No gradients or 3D effects.

## Session goal and outcome mix

Session goal shows current calls, target calls, percentage, and horizontal progress. Outcome mix shows Booked, Callbacks set, Not interested, and No answer with count and percentage.

Donut is supplemental. Legend is authoritative. Use ECharts already present, or a simpler CSS/SVG solution if it reduces complexity and preserves accessibility.

## Buttons

| Variant | Use | Visual |
|---|---|---|
| Primary | One dominant local action | High-contrast filled |
| Secondary | Adjacent non-primary action | Surface fill plus border |
| Ghost | Low-priority utility | Transparent until hover |
| Danger | Explicit destructive action | Danger semantic |
| Icon | Compact utility | Square, labeled accessibly |

Desktop target minimum is 36 × 36 px. Call action may be 60 px high. Primary save action is 48 px high. Buttons support default, hover, pressed, focus-visible, disabled, and loading states. Disabled state retains readable label. Loading preserves width.

## Fields and selects

Default height 36 px. Internal padding 8 px vertical and 10 px horizontal. Persistent label sits 4 px above. One border, no resting shadow. Focus ring is visible. Invalid state includes message and icon or text—not red border alone.

## Tabs

Height 36 px. Active tab uses stronger text plus 2 px underline. Use Base UI/Coss semantics. Arrow keys move within tab list; Tab enters or leaves tab list.

## Tooltips

Use only where collapsed affordance hides label, especially nav and queue rail. Delay 450 ms. Tooltip cannot contain required instructions or inaccessible state.

# Interaction states

## Global state model

| State | Contract |
|---|---|
| Idle | Lead loaded; Call lead enabled; appropriate journey interactions available. |
| Calling | Stable control shelf; timer/status may replace idle status without layout shift. |
| Connected | End attempt enabled; workflow unlocks relevant journey stages. |
| Outcome selected | Tile selected; dependent fields revealed; validation runs. |
| Saving | Local spinner/status; duplicate actions disabled; no full-page blocker. |
| Saved | Confirmation announced; queue advances only for Save and call next. |
| Error | Inline recovery near failed action; notes and selected outcome retained. |
| Loading | Geometry-preserving skeletons; no cumulative layout shift. |
| Empty queue | Explicit completion state; analytics remains accessible. |
| Permission limited | Unauthorized routes/actions absent, not dead disabled controls. |

## Focus and keyboard

Keyboard order:

1. Primary navigation.
2. Queue rail.
3. Header utilities.
4. Lead actions.
5. Call controls.
6. Journey stages.
7. Outcome choices.
8. Notes/follow-up.
9. Analytics controls.

Focus must remain visible in light and dark. Outcome choices use native or Base UI radio semantics. Icon buttons have accessible names. Escape closes popovers and drawers without discarding entered notes.

## Motion

Motion clarifies state only:

- 120–160 ms color or border transition for hover/focus.
- 160–220 ms panel or drawer transition.
- No bounce, glow pulse, card lift, or dashboard choreography.
- Call/live indicator may pulse gently only when it conveys active state.
- Reduced-motion preference removes nonessential transition and pulse.

# Implementation mapping

Use installed stack:

- Coss UI for buttons, fields, selects, tabs, menus, tooltips, and dialogs.
- Base UI semantics under Coss.
- Lucide for consistent icons.
- ECharts only for existing quantitative visuals needing chart engine.
- CSS Grid for shell and lower workspace.
- Flexbox for component internals.
- Semantic CSS custom properties for theme.

Do not introduce another component library or chart dependency unless existing stack cannot express required behavior. Extend existing product components instead of creating parallel console-only primitives.

Recommended grid intent:

- Shell: fixed nav, fixed queue, minmax workspace, fixed analytics.
- Workspace: lead context, call shelf, lower split.
- Lower split: minmax journey and fixed/minmax notes based on reference ratio.
- Analytics: three stacked rows filling available height.

DOM order should follow keyboard order, even when CSS Grid places analytics visually beside workflow.

# Implementation batches

Each batch is vertical slice with screenshot and interaction acceptance before next.

## Batch 0 — Contract and token layer

Deliver:

- Semantic light/dark variables.
- Typography, spacing, radius, border, and elevation tokens.
- Reference viewport screenshot harness.
- Theme switch parity baseline.

Exit:

- Token audit complete.
- No console component hard-codes theme color.
- JSON parses and Markdown contract remains synchronized.

## Batch 1 — Shell, real navigation, and runway

Deliver:

- Global shell and header.
- Role-aware actual routes.
- 48 px collapsed runway.
- Full expanded runway functions.
- Correct reclaimed-space behavior.

Exit:

- Overlay confirms major edges within 4 px.
- Empty spacer width is exactly 0 px.
- Fake navigation count is 0.

## Batch 2 — Lead context and call shelf

Deliver:

- Company/contact brief.
- Contact facts and external links.
- Prior attempts.
- Provider/recorder/call controls.
- Idle, calling, and connected states.

Exit:

- Controls remain stable between states.
- Required controls all present.
- Keyboard and accessible-name checks pass.

## Batch 3 — Journey and outcomes

Deliver:

- Six-stage roadmap.
- Stage-specific outcome data model.
- Outcome grid and selection.
- Back/next progression.

Exit:

- Radio keyboard behavior passes.
- Selected state survives monochrome.
- Required-field rules derive from selected outcome.

## Batch 4 — Notes and follow-up

Deliver:

- Tabs and fields.
- Validation.
- Save attempt and Save and call next.
- Draft preservation and error recovery.

Exit:

- No data loss in recoverable failures.
- Save states announce results.
- Tab semantics pass.

## Batch 5 — Analytics rail

Deliver:

- Live performance.
- Funnel.
- Session goal.
- Outcome mix.

Exit:

- Charts have complete text equivalents.
- Metrics do not repeat in header.
- Panel heights align with locked reference.

## Batch 6 — Theme parity, responsive behavior, and final QA

Deliver:

- Dark geometry parity.
- Dark palette neutralization proposal.
- Responsive states.
- Loading, empty, error, disabled, and permission states.
- Final visual and accessibility pass.

Exit:

- Required screenshot matrix passes.
- No horizontal overflow.
- Dark color changes do not alter geometry.

# Visual QA

Render at exactly 1536 × 1024 for reference comparison.

Required methods:

1. Same-size screenshot.
2. 50% alpha overlay with approved reference.
3. Pixel-difference image.
4. Manual interaction review across state matrix.

Thresholds:

| Check | Limit |
|---|---:|
| Major edge error | 4 px |
| Control height error | 2 px |
| Text baseline error | 2 px |
| Unexpected empty spacer | 0 px |
| Horizontal overflow | 0 px |
| Unlabeled icon buttons | 0 |
| Duplicate header metrics | 0 |
| Hallucinated nav items | 0 |

Required captures:

- Light idle.
- Dark idle.
- Expanded runway.
- Active call.
- Selected outcome.
- Follow-up tab.
- Loading.
- Error.
- Empty queue.

## Crop manifest

Apply same coordinates to light and dark references:

| Crop | X | Y | Width | Height |
|---|---:|---:|---:|---:|
| Full shell | 0 | 0 | 1536 | 1024 |
| Navigation and queue | 0 | 0 | 137 | 1024 |
| Header | 137 | 0 | 1399 | 65 |
| Lead context | 137 | 65 | 1022 | 315 |
| Call controls | 137 | 387 | 1022 | 85 |
| Journey | 137 | 479 | 580 | 525 |
| Notes/follow-up | 725 | 479 | 434 | 525 |
| Analytics | 1168 | 65 | 363 | 939 |

# Do / Don’t

## Do

- Use all released width when runway collapses.
- Preserve full expanded runway functionality.
- Keep call workflow and notes simultaneously visible.
- Treat journey as progression through real call stages.
- Use quiet surfaces, clear alignment, and restrained borders.
- Keep analytics visible but secondary to active call.
- Keep geometry identical across themes.
- Use actual routes and role visibility.
- Validate every batch against reference.

## Don’t

- Leave blank column where runway used to be.
- Repeat calls/responses/booked/session goal in header.
- Invent navigation.
- Remove controls to make layout appear cleaner.
- Build generic card-grid dashboard.
- Nest cards around every text group.
- Use gradients, glow, glass, or ornamental chart effects.
- Depend on color alone.
- Hard-code absolute screenshot coordinates.
- Commit generated screenshots, crops, live data, recordings, transcripts, or exports.

# Acceptance criteria

Implementation is conformant when:

1. Reference desktop uses all available width after runway collapse.
2. Every required calling control remains reachable.
3. Journey shows six call stages and stage-specific outcomes.
4. Notes/follow-up and analytics remain visible without page scrolling at reference viewport.
5. Header contains brand, page identity, clock, and profile—not repeated metrics.
6. Sidebar matches real role-aware routes exactly.
7. Light and dark preserve identical geometry and state meaning.
8. Dark palette can change without structural refactor.
9. Every chart has text equivalent.
10. Each implementation batch passes screenshot, keyboard, state, and data-preservation checks before next.

# Open design issue

Dark green cast remains only unresolved visual direction. Current dark reference is geometry authority, not final palette authority. Next color pass should compare neutral charcoal surfaces with login-derived green accents at reduced frequency. No other region should be redesigned while testing this palette adjustment.
