# ProMarket: instructions for Claude Code

Claude Code loads this file at the start of every session, on every developer's machine. It is the team's shared
memory. Personal auto-memory (`~/.claude/projects/...`) stays on one machine and is not shared, so anything the
other developer needs goes here or in `docs/claude-memory/`.

## Team

| Person | GitHub | Role |
|---|---|---|
| Ofir Ben | `ofirbnaim1` | Project owner and developer. Approves cost, product and architecture decisions. Prefers Hebrew. |

## What ProMarket is

A marketplace for home and personal service professionals in Israel: professionals pay a small monthly
subscription, publish a business page and are rated by verified customers; customers search by trade and city and
contact the professional they choose. No commission. The code was copied once from the Tempo platform on 2026-12-24
(a .NET 10 backend on AWS Lambda, Neon Postgres, React PWAs on Cloudflare Pages, AWS CDK in TypeScript); the two
projects are independent. Start with `docs/50_ProMarket_Overview.md`; docs 51 to 58 are the ProMarket specification,
docs 01 to 39 and the ADRs describe the inherited platform core. Mandatory rules for every developer and agent are in
`docs/AGENTS.md`. Read the sections that matter to the task before changing code.

## Shared project memory

`docs/claude-memory/` holds the facts that git history and the code do not show. Read the files that touch the task:

| File | What it covers |
|---|---|
| [project-status.md](docs/claude-memory/project-status.md) | Where the project stands and what comes next |
| [decisions.md](docs/claude-memory/decisions.md) | Product and architecture decisions already made; don't re-ask them |

**Keep it current.** When you learn a durable project fact (a decision, a new constraint, a trap), update the
matching file in the same PR as the change. One fact in one place; edit the existing line instead of adding a
duplicate. Dates are absolute (2026-10-14, not "yesterday"). Don't put secrets, tokens, connection strings or
personal data here.

## How we work (see CONTRIBUTING.md)

- `main` is the only long-lived branch. Never commit or push to it directly.
- One task = one short branch from an up-to-date `main` (`feat/...`, `fix/...`, `docs/...`, `chore/...`) = one PR.
  Keep PRs small; merge within hours, not days.
- A PR merges only when all five CI jobs are green. The owner gave standing approval on 2026-12-24 for Claude to
  squash-merge its own PRs once all five jobs are green, for the studio removal (docs/57) and the tracks the owner
  approved; anything with cost, environments or product decisions still waits for the owner.
- Merge with squash. The branch is deleted automatically.
- `deploy-development.yml` runs by hand only until ProMarket has its own environment (docs/58 task E-1).
- Database migrations: only one developer writes a new migration at a time; say so in the PR draft first.
- Several Claude sessions on one machine: one session per folder. Parallel work uses `git worktree add`.

## Hard rules

- No secrets in the repo: no `.env` with values, no keys, no connection strings. Secrets live in SSM Parameter
  Store (`/promarket/<env>/...`). Writing a secret is done by a human, not by Claude.
- $0 recurring cost until revenue (ADR-0021). Before adding any AWS or SaaS resource that can bill, state its
  monthly cost and get the project owner's approval. `infrastructure/test/unit/fixed-cost-guard.test.ts` fails CI on
  fixed-cost resources.
- Destructive or account-wide actions (deleting stacks, IAM changes, Neon branch deletes, force-push) need the
  owner's explicit approval each time.
- Code, comments, commit messages and docs are in English.
- Every console works on a phone and on a computer with the same functions (D15 in
  `docs/claude-memory/decisions.md`): professional, customer and operator. A UI change is checked at 360 px and at 1280 px wide.
