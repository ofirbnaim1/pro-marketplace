# Backup and restore runbook

Task SEC-3, 2026-12-25. For the owner. Plans and targets come from ADR-0022 and docs/01 section 28; this file is the
"how", and records what was actually tested.

## 1. What can be lost, and the targets

| Data | Where | Protection today | Target |
|---|---|---|---|
| The database (everything about businesses, customers, inquiries, reviews, billing, audit) | Neon, one project per environment, Frankfurt | Neon's change history: **point-in-time restore within the plan's window: 6 hours on Free, 7 days on Launch** (docs/01 section 10.2). No scheduled logical backup yet. | RPO 24 h for non-critical; production: within the plan window until the pilot (owner accepted 2026-10-14, ADR-0022). RTO 4 h. |
| Pictures | One private S3 bucket per environment (docs/15, D17) | Encrypted, private. **Not versioned** (`versioned: false` in `api-stack.ts`), so a deleted or overwritten picture is gone. | Pictures are re-uploadable by businesses; a loss is annoying, not a legal incident. |
| Secrets | SSM Parameter Store | Not exported. A person re-writes them (CLAUDE.md hard rule). | Keep the list in section 7 current. |
| Infrastructure | CDK in this repository | Reproducible from git | Redeploy with the owner's approval |
| Code | GitHub | Every clone is a copy | n/a |

**Before the first paying business:** move production to the Launch plan or add a scheduled dump (owner decision,
costs money: Neon Launch is a monthly fee, see the plan page; a scheduled dump to S3 is cents a month plus a Lambda).
This runbook must have had one successful rehearsal on Neon by then (section 3).

## 2. When to restore, and the rule that matters most

Restore for: an accidental delete or update, a bad migration, damage by an attacker, a corrupted table. Not for: an
outage (that is Neon's to fix; check their status page).

**Rule: restore into a new place, check it, then switch or copy back. Never restore on top of the live database in one step.**
A restore branch is cheap. A wrong in-place restore is not undoable.

The Free plan's window is only **6 hours**. The clock runs from the damage: if you find a problem later than that, the
history needed is gone and only a dump (if one exists) helps. This is why the incident runbook says to act fast, and why
the pilot needs the 7-day window.

## 3. Neon restore, step by step (to be rehearsed once by the owner)

Not run by the agent that wrote this: changes in the real Neon account need the owner. Do the **rehearsal on the dev
project** with a throwaway branch, per the checklist in section 3.2. Commands below follow Neon's documented features;
**check them against Neon's current documentation before the first use** (names and flags change):

### 3.1 The restore

1. **Stop the damage** if it is still happening (incident runbook section 3). Note the exact time the data was last good (UTC).
2. In the Neon console, project > Branches > the production branch > **Restore** (or "Time Travel Assist" to look at the data
   at a past time first). Choose the time. Ask for the current state to be preserved as a backup branch (the console calls
   this "preserve under name", e.g. `before-restore-2026-12-25T1200Z`). Equivalent CLI: `neonctl branches restore <branch>
   ^self@<timestamp> --preserve-under-name <name> --project-id <id>` (with a Neon API key held by the owner).
   Alternative that never touches production: `neonctl branches create --parent <branch>@<timestamp> --name restore-check`
   creates a new branch at that time.
3. Look at the restored data **through a branch connection string** (never paste it in a chat or commit it):
   - row counts of the damaged tables against the expectation;
   - `SELECT count(*) FROM platform.schema_versions` equals the number of scripts deployed (the restored database must be at the
     same migration level as the code; if it is behind, run the migrator);
   - tenant check: connect as `promarket_app`, set `app.organization_id` for one business, and confirm that it sees only its rows
     (row-level security survives a restore because policies are part of the data);
   - the roles `promarket_app` and `promarket_platform` exist and can log in (roles live in the Neon project, not in the branch's
     data; if the passwords were rotated since the restore point, the restored branch has the **old** ones until reset).
4. Choose how to go back:
   - **Copy back only what is damaged** (best for a small accident): use `psql`/`pg_dump --data-only -t <table>` from the branch into
     the live database inside one transaction, after a fresh dump of the live table for safety.
   - **Switch the connection**: put the branch's pooled and direct connection strings in SSM
     (`/promarket/<env>/...`, written by a person), then redeploy or restart the functions so they pick it up. Update the migrator's
     connection too. The old branch stays as evidence until the owner approves its deletion.
5. Smoke test: sign in as a test business, open the directory, send a test inquiry, open the operator console and the access log.
6. Write the incident or maintenance log (what was restored to when, what data between the restore point and the damage was lost,
   who must be told: the lost window can mean customers' inquiries from that period are missing; see incident runbook section 6).

### 3.2 Rehearsal checklist (owner, on `promarket-dev`, about 30 minutes)

- [ ] Note the current time and the row count of one table in dev (for example `marketplace` inquiries or `identity.user_accounts`).
- [ ] Insert a marker row (fictional), wait 2 minutes, delete a few rows (fictional).
- [ ] Create a throwaway branch at the time just before the delete (console "Create branch" > "Past data", or `neonctl branches create`).
- [ ] Connect to the throwaway branch and check the rows are back; run the checks in 3.1 step 3 against it.
- [ ] Record: time to find the right moment, time to a verified copy, anything that was unclear. Update this file.
- [ ] Delete **the throwaway branch you created** only (the owner does the deletion; no other branch is touched).
- [ ] Fill in the drill log (section 8).

Cost: a branch on the Free plan costs nothing while idle; compute hours used count against the 100 CU-hours of the plan.

## 4. Local restore drill (done, repeatable, no cloud account)

`bash tools/ops/restore-drill-local.sh` (needs Docker). It starts a throwaway PostgreSQL 18 container with continuous log
archiving, loads fictional rows, takes a base backup, adds more rows, records the target time, deletes everything, then
restores the base backup plus the log into a **new** container up to the target time and checks that the rows from before the
deletion are back. It creates only containers and volumes named `promarket-drill-*` and removes them at the end.

This proves the method (base backup plus change history to a chosen moment) and that our database runs on it. It does not prove
Neon's console flow or window: that is the rehearsal in section 3.2.

Result of the first run, 2026-12-25, Docker Desktop on Windows, `postgres:18-alpine`: base backup of 100 rows; 25 more rows; a
`DELETE` of all 125; restore to the moment before the delete returned **125 rows, PASS**, in about 30 seconds total.

## 5. A scheduled logical dump (option, not built)

If the owner picks a scheduled dump instead of (or besides) the Launch plan (docs/01 section 28.1): a scheduled worker or Lambda runs
`pg_dump --format=custom` with a read-only role, encrypts it (KMS or the S3 managed key), writes it to a **separate** private bucket
with versioning and a 30-day lifecycle, and alarms when no new file arrives in 25 hours. Cost: S3 storage for a few hundred MB is
cents a month; the Lambda minutes are inside the free tier; a second bucket needs the owner's approval (CLAUDE.md cost rule).
Restore: create a new Neon branch or database, `pg_restore --no-owner --role=<migrator>`, run the migrator, re-apply the role
grants (they are in the migration scripts), and test as in 3.1 step 3. A dump older than the incident is the only protection after the 6-hour window.

## 6. Media: restoring pictures

Today the media bucket is **not versioned**. Facts and options:

- The database rows (`media.media_objects`) point at objects under `media/` in the bucket; uploads land under `incoming/` and expire
  after one day.
- A deleted or overwritten picture cannot be recovered from S3 as configured. The business re-uploads it. If the whole bucket is
  gone, every business page loses its pictures but nothing else.
- **Recommended (owner approval, small cost):** turn on bucket versioning with a lifecycle rule that expires non-current versions after
  30 days. Cost: storage of old versions only; at pilot size this is a few cents a month. It is a CDK change in `api-stack.ts`
  (`versioned: true` plus `noncurrentVersionExpiration`) and was **not** made here, because it changes the deployed environment.
- With versioning on, restoring one object: `aws s3api list-object-versions --bucket <bucket> --prefix media/<key>`, then either remove
  the delete marker (`aws s3api delete-object --version-id <marker id>`, which removes only that marker) or copy the old version
  over the key (`aws s3api copy-object --copy-source "<bucket>/<key>?versionId=<id>"`). Restoring a whole prefix: loop over
  `list-object-versions` for the time window. Never run these against production without the owner.
- Cloudflare R2 is **not used** for media at the moment (S3 is, docs/15 D17). If R2 is adopted, note that R2 has no object versioning
  as of this writing (check the current docs); recovery would then rely on a second copy (a scheduled `rclone sync` to a second bucket)
  or on the app re-deriving pictures. Update this section in the same PR as that change.
- After any media restore, check a business page and the console editor load their pictures.

## 7. Secrets and configuration to rebuild after a disaster

SSM Parameter Store holds (names under `/promarket/<env>/`): the database connection strings and role passwords, the verification
data keys (**losing these makes encrypted registration and licence numbers and every operator's authenticator secret unreadable; the
operators re-enrol and the businesses re-enter their numbers**), the push (VAPID) keys, webhook and provider secrets, and the
WhatsApp sender credentials. Keep a **sealed copy** of the data keys in the owner's password manager (not in the repository, not in chat);
that is the one secret without which a database restore is incomplete.

## 8. Drill log

| Date | What | Who | Result | Time | Notes |
|---|---|---|---|---|---|
| 2026-12-25 | Local point-in-time drill (`tools/ops/restore-drill-local.sh`) | SEC-3 agent | PASS, 125 of 125 rows | ~30 s | Method only; not Neon |
| | Neon rehearsal on `promarket-dev` (section 3.2) | owner | | | **Not yet done: owner item** |
| | Media restore rehearsal (after versioning is on) | owner | | | |

Repeat the local drill and the Neon rehearsal at least once a year and before the first paying business.
