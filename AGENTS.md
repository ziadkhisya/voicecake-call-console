# VoiceCake Codex Instructions

These instructions apply to this repository.

## Source Control Rule

This project uses GitHub as the source of truth for app code and project workflow docs.

When a user asks Codex to change the VoiceCake app backend, frontend, UI, scripts, or safe documentation, treat the GitHub update as part of completing the task unless the user explicitly says not to push.

Default completion flow:

1. Inspect the current state with `git status -sb`.
2. Make the requested code/UI/doc changes.
3. Run the most relevant lightweight verification available.
4. Confirm no live/private data is staged.
5. Commit the safe project changes with a clear message.
6. Push to the configured GitHub remote.
7. Report the commit hash and verification result.

If GitHub authentication is blocked, finish the local commit when possible and clearly tell the user what external sign-in or permission is needed.

## Data Boundary

Never commit live data or bulky generated files.

Protected local-only paths include:

- `VoiceCake Call Console/VoiceCake_Data/`
- `VoiceCake Call Console/_archive/`
- `VoiceCake Call Console/design-concepts/`
- `VoiceCake Call Console/Business_Leads.xlsx`
- `00_VoiceCake_Reference/`
- `90_Archive/`
- recordings
- transcripts
- exports
- Chrome profiles/cache
- handoff zip files
- generated screenshots/temp files

If a task requires changing how data is stored or migrated, create a backup first and explain the migration path.

## App Layout

- App code: `VoiceCake Call Console/voicecake-call-console/`
- Main backend: `VoiceCake Call Console/voicecake-call-console/app.py`
- UI files: `VoiceCake Call Console/voicecake-call-console/static/`
- Live local data: `VoiceCake Call Console/VoiceCake_Data/`
- Launch script: `VoiceCake Call Console/Launch VoiceCake Call Console.bat`

## Safety Checks

Before committing, use `git status --short` and ensure none of the protected paths are staged.

For Python-only backend edits, at minimum run:

```powershell
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -m py_compile "VoiceCake Call Console\voicecake-call-console\app.py"
```

If that bundled Python path does not exist on another PC, use that PC's available Python runtime.

For UI edits, launch the app locally when feasible and verify the affected page.

## Collaboration Rule

Before starting a new edit session, pull the latest code from GitHub.

After finishing a successful edit session, push the new commit so the other PC can pull the update.

Do not use zip handoffs for code updates anymore.

## Context Engine (CCE)

This project uses Code Context Engine for intelligent code retrieval and
cross-session memory.

### Default CCE loop

For any non-trivial VoiceCake task, start with:

1. `session_recall("short topic phrase")` for past decisions.
2. `context_search("what you need to understand")` before broad file reading.
3. `expand_chunk` or open exact files only after CCE narrows the target area.
4. `record_decision` or `record_code_area` after meaningful choices or edits.

Skip this only for trivial one-command checks or when CCE tools are unavailable.
If CCE is unavailable, say so and use `rg` before opening files broadly.

### Searching the codebase

**Use `context_search` before broadly reading multiple files** when exploring
the codebase, answering questions about code, or understanding how things
work. `context_search` returns the most relevant code chunks with
confidence scores instead of whole files.

Open full source files after CCE points to the relevant area, or whenever
exact implementation details, edits, tests, or debugging require complete
code context. Do not rely on compressed chunks alone for code changes.

When to use `context_search`:
- Answering questions about the codebase ("how does X work?", "where is Y?")
- Exploring structure or architecture
- Finding related code, functions, or patterns

Other tools:
- `expand_chunk` for full source of a compressed result
- `related_context` for what calls/imports a function
- `session_recall` to recall past decisions

### Cross-session memory

Call `session_recall("topic phrase")` before answering non-trivial questions.
Call `record_decision(decision="...", reason="...")` after making choices.
Call `record_code_area(file_path="...", description="...")` after meaningful work.

## Ponytail Minimal-Safe-Diff Discipline

Ponytail is active automatically. Default mode is full unless explicitly
changed. Make the smallest safe diff, not the smallest possible diff. Do not
remove validation, error handling, accessibility, logging, security, or data
protection just to reduce code. Prefer reuse and native/platform behavior
before adding new abstractions.

### Output style

Respond in compressed style. Drop articles (a, an, the) in prose. Use
sentence fragments over full sentences. Use short synonyms (fix not resolve,
check not investigate). Pattern: [thing] [action] [reason]. [next step].
No filler, hedging, pleasantries, trailing summaries, or restating what
the user said. One sentence if one sentence is enough.

When suggesting code changes, show only the changed lines with 3 lines of
context. Never rewrite entire files. Multiple changes in one file: show each
change separately. Never echo back unchanged code the user already has.

Code blocks, file paths, commands, error messages: always written in full.
Security warnings and destructive action confirmations: use full clarity.

## Graphify

This project has a Graphify knowledge graph at `graphify-out/` for architecture
mapping, dependency tracing, frontend/backend connection checks, and file
relationship questions.

CCE remains the primary targeted context-search tool. Use the CCE loop above
for non-trivial codebase work before broad file reading; use Graphify when the
task is about structure, flow, dependencies, or how project pieces connect.

Graphify rules:
- Use `graphify query "<question>"` when `graphify-out/graph.json` exists and
  the question is architectural or relationship-focused.
- Use `graphify path "<A>" "<B>"` for relationship tracing and
  `graphify explain "<concept>"` for focused concept lookup.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or
  when query/path/explain do not surface enough context.
- Always open the real source files before editing. Do not rely only on
  Graphify summaries, graph output, CCE chunks, or generated reports for
  implementation details.
- Respect `.graphifyignore`, `.gitignore`, and the protected paths in this
  file. Never add live data, recordings, transcripts, exports, SQLite DBs,
  backups, secrets, Chrome profiles, archives, or generated files to the graph.
- Dirty `graphify-out/` files are expected after graph updates. They are not
  app code changes and are not a reason to skip Graphify.
- After modifying code in a future task, run `graphify update .` only when it is
  appropriate to refresh the graph and protected paths remain excluded.
