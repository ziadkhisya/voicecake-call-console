---
name: VoiceCake Call Console
status: foundation
baseline: Coss UI
implementation:
  framework: React 19
  styling: Tailwind CSS 4
  primitives: Base UI
  registry: shadcn
tokens:
  color:
    canvas: var(--background)
    surface: var(--card)
    text: var(--foreground)
    text_muted: var(--muted-foreground)
    action_primary: var(--primary)
    action_primary_text: var(--primary-foreground)
    border: var(--border)
    focus: var(--ring)
    danger: var(--destructive)
    info: var(--info)
    success: var(--success)
    warning: var(--warning)
  type:
    sans: Inter
    mono: Geist Mono
  radius:
    control: var(--radius-lg)
    compact: var(--radius-md)
  control_height:
    compact: 1.75rem
    default: 2rem
    comfortable: 2.25rem
---

# Overview

VoiceCake uses Coss UI as its single visual baseline. The current production workflows and information architecture remain authoritative until each page receives an approved redesign.

This file is a foundation contract, not a finished page design. Coss is early-access source code, so copied components are owned and versioned inside this repository. Registry updates require review, build verification, and visual QA before acceptance.

Library roles:

- Coss UI: tokens, primitive anatomy, density, states, borders, shadows, and interaction language.
- shadcn: registry transport and source ownership; not a second visual system.
- Kibo UI or ReUI: installed sources for complex behavior when Coss lacks a component. Import only the needed component, then restyle it to this contract.
- ECharts: existing chart engine. Tremor may inform dashboard composition but does not add a second chart runtime by default.
- Tremor Raw: installed chart/component source toolkit; ECharts remains production chart engine until a page contract explicitly changes it.
- Basecn: installed fallback Base UI registry; use when Coss lacks a suitable primitive.
- BE UI: installed fallback motion registry; use only when Coss and existing components lack the required interaction, then adapt it to Coss tokens and the page effect budget.

# Colors

Use semantic variables from `src/index.css`; never hard-code a library's palette inside product features.

- Canvas and surfaces stay neutral so call status, outcomes, alerts, and primary actions retain meaning.
- Primary action uses `primary`; semantic feedback uses `success`, `warning`, `info`, or `destructive`.
- Brand accent remains an open design decision. Do not convert every interactive element to green during foundation work.
- Dark mode must map the same semantic roles, not invert arbitrary hex values.
- New colors need contrast checks in default, hover, pressed, focus, disabled, and selected states.

# Typography

- Inter: interface, labels, body copy, buttons, tables, and forms.
- Geist Mono: phone numbers, timestamps, IDs, durations, compact metrics, and other operational data.
- Page titles establish hierarchy through size and weight; avoid oversized dashboard headings.
- Use tabular numerals for comparable metrics and timestamps.
- Sentence case by default. Uppercase reserved for short operational labels where scanning benefits.

# Layout

- Product UI is dense but not cramped. Default spacing rhythm: 4, 8, 12, 16, 24, 32px.
- Controls default to 32px on desktop; use 36px when touch comfort or primary emphasis requires it.
- Page shell, navigation, content width, and responsive behavior are redesigned only with page contracts and references.
- Prefer sections and separators over a card around every group.
- Tables preserve column meaning and actions before decorative density changes.

# Elevation & Depth

- Use Coss-style crisp depth: opaque or mixed borders plus restrained bottom shadows.
- Floating layers—menus, dialogs, popovers, sheets, tooltips—receive stronger separation than static surfaces.
- Avoid large diffuse shadows, glass effects, decorative gradients, or glow without a functional reason.
- Hover and pressed depth must reinforce clickability without moving surrounding layout.

# Shapes

- Controls use the Coss radius scale already exposed by Tailwind tokens.
- Keep neighboring controls geometrically consistent.
- Pills are reserved for statuses, filters, and compact categorical values—not ordinary buttons or cards.
- Circular shapes are reserved for avatars, icon-only actions, and true indicators.

# Components

- Use components from `src/components/ui` before creating feature-local primitives.
- Preserve Coss Base UI APIs. Radix `asChild` becomes Base UI `render`; selection and menu event APIs must follow component source.
- Every interactive component must cover default, hover, focus-visible, active/pressed, disabled, loading, invalid, and destructive states where relevant.
- Icon-only actions require accessible names and tooltips when meaning is not obvious.
- Kibo/ReUI additions must consume these tokens, match Coss control heights/radii, and expose equivalent states before feature use.
- Charts continue through ECharts and must use semantic chart tokens, readable axes, meaningful tooltips, loading, empty, and error states.

Rollout sequence:

1. Foundation: Coss registry, tokens, components, skills, build stability.
2. App shell and navigation contract.
3. Main Console, the primary operational workflow.
4. Leads and Campaigns.
5. KPI dashboard, Logs, and Recordings.
6. Users, authentication, settings, and remaining utility surfaces.
7. Cross-page responsive, accessibility, motion, and deletion pass.

Each page batch starts with references and a screen contract, preserves behavior, implements all states, then passes desktop/mobile visual QA before merge.

# Do's and Don'ts

Do:

- Treat Coss as the visual grammar across every source component.
- Copy only needed Kibo/ReUI components and adapt them before use.
- Preserve current backend contracts and production workflows during redesign.
- Validate real content density, long values, empty states, errors, and permissions.
- Review registry diffs because Coss and Base UI are still evolving.

Don't:

- Mix Coss, Kibo, ReUI, Tremor, Basecn, BE UI, and shadcn default styling on one screen.
- Replace stable primitives wholesale during a page redesign.
- add dependencies for components that can be built from installed primitives.
- redesign from component demos alone; use product references and VoiceCake workflows.
- ship generic card grids, excessive borders, random gradients, or decorative motion.
