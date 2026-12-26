# Security procedures (data security regulations)

Task SEC-3, 2026-12-25. Owner: the project owner (see `CLAUDE.md`). Review: every 12 months, and after any severe
incident, a change of vendor, or a new kind of personal data.

> **Draft for lawyer review.** This file turns the Privacy Protection Regulations (Data Security), 5777-2017
> (תקנות הגנת הפרטיות (אבטחת מידע), התשע"ז-2017) into what ProMarket actually does. Section numbers of the regulations
> are quoted from memory and must be checked by an Israeli lawyer before this is relied on (same status as
> `docs/legal/README.md`). Nothing here is legal advice. Where the code, an environment or a person must be checked, the
> text says so instead of claiming it is done.

## 1. The database and its security level

| Item | Value |
|---|---|
| Database | One PostgreSQL 18 database per environment on Neon (Frankfurt), schemas `identity`, `organizations`, `marketplace`, `billing`, `audit`, `platform_admin` and others (docs/07, ADR-0022). Pictures: one private S3 bucket (docs/15). |
| Personal data held | Customers: name, phone (hash and last 4 digits for review requests; full number for sign-in and inquiries), inquiry text, reviews. Professionals: name, email, phone, business page, registration and licence numbers (encrypted, ADR-0026), subscription and payment records. ProMarket team: work email and access log. Staff notes. The full list per actor is in the privacy policy sections 2 to 4 (`docs/legal/privacy-policy.he.md`). |
| Sensitive data in the regulations' sense | None is collected on purpose (no health, no ID numbers of customers, no card numbers; the payment provider holds cards). Free text in inquiries and reviews can contain anything, so it is treated as sensitive in access rules (section 4). |
| Number of data subjects | Early pilot: well under 10,000. |
| **Proposed level** | **Medium**, from day one, although the numbers alone would allow basic. Reason: free text, phone numbers and a public marketplace make a leak costly, and the medium controls (access log, strong authentication for privileged users, periodic review, incident notification) are already built, so choosing basic would save nothing. **Decision needed from the owner and the lawyer**; if the lawyer says basic suffices, the controls stay as they are. |
| Registration of the database | Open point for the lawyer (`docs/legal/README.md`): whether registration and a privacy protection officer are required after amendment 13. |

Recording the decision: write the level, the date and who decided in `docs/claude-memory/decisions.md`.

## 2. People with authority over the database

An **authorised person** is anyone who can read personal data outside the ordinary product screens. The list is kept in
this section and reviewed with the review in section 9. Today:

| Role | Who | Access | How it is granted |
|---|---|---|---|
| Owner and developer | The project owner | AWS account (SSO), Neon console, Cloudflare, GitHub, domain registrar, operator console | Own accounts, MFA required (see `account-hardening-checklist.md`) |
| Operator (ProMarket team) | Named people only, one row each in `platform_admin.operators` | Operator console: businesses, verification queue, review reports, subscriptions | A row is added by the owner by hand with the person's operator-pool `sub`; a person leaves by setting `status = 'disabled'` (the same day) |
| Claude Code sessions and agents | Work on code and local data only | A developer's laptop, GitHub; never production credentials | They get no production secret (CLAUDE.md hard rules) |
| Application roles | `promarket_app` (tenant-scoped, row-level security), `promarket_platform` (operator routes and background jobs), `neondb_owner`/migrator (schema changes) | Database | Credentials in SSM Parameter Store, written by a person; the migrator's never reaches a runtime function (SR-14, `review-2026-11.md`) |

Rules:

1. Least privilege: the tenant role cannot see another business (row-level security, ADR-0006); the platform role can
   only read what the operator console needs and can only append to the operator access log.
2. No shared accounts. Every operator has their own sign-in and their own authenticator app.
3. A person who leaves, or a laptop that is lost: disable the operator row, remove the person from AWS, Neon, Cloudflare
   and GitHub, and rotate any secret they could read, the same day (section 7 of the incident runbook if a secret may
   have leaked).
4. Customer data is never copied to a laptop. Local work uses fictional data only (`tools/database/seed-*.sql`).

## 3. Identification and authentication

- **Customers and professionals:** phone code or email through Cognito (docs/09, docs/56). Owners and admins of a
  business can be required to use two-step sign-in (`PROMARKET_REQUIRE_OWNER_MFA`, docs/27 section 3.6).
- **Operators (SEC-3):** the operator pool has its own sign-in, and on top of it the API requires a second factor that it
  checks itself, so the rule holds even if the identity provider is configured loosely:
  - an authenticator app (TOTP, RFC 6238), free of charge and without a vendor; the secret is stored encrypted
    (AES-256-GCM, key derived from the verification data key, bound to the operator) and is never readable as text;
  - ten single-use recovery codes, stored as hashes, shown once; five wrong codes lock the factor for 15 minutes;
  - until the app is set up and this sign-in has passed it, every operator route answers 403
    (`operator.mfa_enrollment_required` or `operator.mfa_required`), except the set-up routes;
  - **step-up:** any change (approve a business, change a subscription, suspend, remove, record a payment) and any
    export needs a code entered in the last 10 minutes (`operator.mfa_step_up_required`); so does reading the access log;
  - the factor can be switched off only in a local run (`PROMARKET_ENVIRONMENT=local` with `PROMARKET_OPERATOR_MFA=off`);
    anywhere else the setting is ignored, so a stray variable cannot open the console;
  - Cognito's own MFA for the operator pool stays **required** in staging and production (`operatorMfa`; production config
    validation in `infrastructure/config/environment-config.ts` refuses anything else). The two factors are independent: the owner may later relax
    Cognito's, never the API's.
- First enrolment is done by the owner, in person, right after the operator row is created: until then the console
  accepts a stolen operator token only to start the set-up. This is the accepted gap of any first enrolment.
- **Lost phone and lost recovery codes:** another person cannot reset it from the console. The owner removes the row in
  `platform_admin.operator_mfa` using the migrator role (documented in `docs/runbooks/incident-response.md` section 8),
  after checking the person's identity by another channel, and the person enrols again. Each reset is written in the
  owner's log of operator changes (section 8 here).
- Passwords: handled by Cognito (policy in `infrastructure/lib/identity/identity-stack.ts`); no ProMarket code sees them.

## 4. Access control and authorisation in the product

- Every business route checks membership and permission (`TenantRouteFilter`, docs/27); the database repeats the check
  with row-level security.
- **The operator access log** (SEC-3, table `platform_admin.operator_access_log`, screen `/operator/access-log`): one row
  per call to an operator route, written before the work runs, also for refused calls:
  who (operator), when, the route's name and template, the record's type and id, and the outcome (`allowed`,
  `mfa_required`, `mfa_enrollment_required`, `step_up_required`). It never holds a request body, a query string, message
  text or a phone number: the route template carries `{organizationId}`, not its value, and the id sits in its own column.
  The platform role can read and insert but not change or delete (an integration test checks the grants).
  Business-level changes by operators are also in the business's own audit log with actor type `operator` (docs/26 section 10.1).
- **Retention of the access log: at least 24 months** (the regulations ask for medium and high levels to keep the access
  record for at least two years; lawyer to confirm). There is no deletion job; do not add one that deletes younger rows.
- Who reads the log: operators, after a step-up. The owner reviews it at least monthly (section 9).

## 5. Logging and monitoring

- Application logs are structured JSON in CloudWatch with explicit retention per log group; they must not contain
  message text, phone numbers, tokens or secrets (docs/20 section 7, `SECURITY.md`). Tests such as the platform-role
  and public-page tests guard the tables; reviewers check logs in each PR.
- Alarms (docs/01): errors, throttles, Neon usage, cost. Detection of an incident is described in
  `docs/runbooks/incident-response.md` section 2.

## 6. Vendors that process personal data

Each vendor is a processor. The privacy policy section 6 lists them for users. For each we record the data, the region,
the contract and what to do if it fails.

| Vendor | What it does with our data | Region | Contract and checks | If it has an incident |
|---|---|---|---|---|
| Amazon Web Services | Runs the API and worker (Lambda), sign-in (Cognito), pictures (S3), secrets (SSM), logs (CloudWatch), email/SMS where used | eu-central-1 (Frankfurt) | AWS data processing addendum is part of the AWS customer agreement; owner confirms it is accepted in the account (checklist). | AWS Health dashboard; follow `incident-response.md` |
| Neon | The database | aws-eu-central-1 (Frankfurt) | Data processing agreement: **not yet checked**; owner to confirm Neon's DPA is accepted for the account. Free plan: 6-hour restore window (ADR-0022). | Neon status page; restore runbook |
| Cloudflare | Hosts the apps (Pages), DNS, proxy and attack protection | Global network | Cloudflare DPA; owner confirms. Cloudflare sees request traffic including phone numbers in transit. | Cloudflare status; rotate API tokens if an account is touched |
| WhatsApp (Meta WhatsApp Business Platform) | Sends sign-in codes and notifications to phone numbers | Per Meta | Meta's business terms and data processing terms: **owner to confirm** when the sender is switched on. | Pause the sender (`PHONE_CODE_SENDER`), notify as needed |
| SMS or email sender, if used | Same purpose | Per vendor | Decide before first use; add a row here in the same PR that adds it. | |
| Payment provider (chosen by the owner) | Card payments and invoices; ProMarket stores no card data | Per vendor | PCI scope stays with the provider; add a row when chosen. | |

Rules for a new vendor: (1) the owner approves cost and contract (CLAUDE.md), (2) a row is added here first, (3) the
privacy policy section 6 is updated, (4) the lawyer's open point on transfers outside Israel is closed for it
(`docs/legal/README.md`). Review the table every 12 months and when a vendor changes its terms.

## 7. Physical and endpoint security

There is no ProMarket office or server room: all data is at the vendors above. The owner's and operators' computers
must have full-disk encryption, a screen lock, current updates and no customer data stored locally; phones with an
authenticator app need a screen lock. Operators do not use shared or public computers for the console.

## 8. Change management and the owner's own log

- Code and migrations go through pull requests and the checks in CONTRIBUTING.md; production deploys are by hand with
  the owner's approval.
- The owner keeps a short dated list of **operator changes** (person added, disabled, MFA reset, vendor added) in a private
  note outside the repository. These are personal data of the team; the repository holds only the procedure.

## 9. Periodic review

At least every 12 months (and after any severe incident), the owner:

1. Reads the operator access log for odd patterns (an operator touching many businesses, refused calls, off-hours use).
2. Re-reads sections 1, 2 and 6; removes people and vendors that no longer need access.
3. Checks the account hardening checklist is still true (`account-hardening-checklist.md`).
4. Runs a backup restore drill (`docs/runbooks/backup-restore.md`), and records the date and result.
5. Looks at the findings of the last security review (`review-2026-11.md`) and at dependency alerts.
6. Decides whether the security level in section 1 has changed, and whether a risk survey or penetration test is
   needed. For a **medium** level the regulations ask for a periodic risk survey; for a **high** level also a penetration
   test every 18 months (lawyer to confirm both). The first external test waits for revenue (ADR-0021); the OWASP ZAP
   scan of a production-like stage is the interim check.

Record the date, who reviewed and what changed at the bottom of this file:

| Date | Reviewer | What was checked | Changes |
|---|---|---|---|
| 2026-12-25 | SEC-3 (first draft) | Written, not yet reviewed by a person | n/a |

## 10. Incidents, backups and training

- Incidents: `docs/runbooks/incident-response.md`.
- Backups and restore: `docs/runbooks/backup-restore.md`.
- Everyone with access (section 2) reads this file and the incident runbook before getting access, and again at each
  annual review.

## 11. What is not done yet (honest list)

- The security level and the privacy officer question wait for the lawyer.
- Data processing agreements with Neon, Cloudflare and the WhatsApp sender are not confirmed.
- GitHub branch protection cannot be enabled on a private repository without a paid GitHub plan (see the checklist).
- Media in S3 is not versioned, so a deleted or overwritten picture cannot be restored (backup runbook section 6).
- No external penetration test yet.
