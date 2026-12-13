# CLAUDE.md

Guidance for Claude Code in this repo. The rules, commands and repo map for every agent live in [`AGENTS.md`](AGENTS.md), imported here so Claude Code loads them too:

@AGENTS.md

## Claude Code specifics

- **Start of a session:** check [`TODO.md`](TODO.md); read [`ROADMAP.md`](ROADMAP.md) → “Where it stands” before any non-trivial task.
- **Skills** in `.claude/skills/`: `break-ui` (worst-case data), `emil-design-eng` (interaction polish), `fix-layout-shift`, `mobile-native` (the phone web app), `review-animations`. Use them for UI work; the layout-shift and phone rules in `AGENTS.md` §2 are what they check.
- **Worktrees:** `.claude/settings.json` sets `worktree.bgIsolation` to `none`. A worktree has no `.env`; borrow the main checkout's env files by name for a deploy, never print them.
- **Section names other files cite:** “Safety rules for agents” is now `AGENTS.md` §1 (Safety rules); “Filtering model” is now “Search and filtering” under `AGENTS.md` §5 → Architecture.
