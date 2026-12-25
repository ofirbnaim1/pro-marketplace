# Account hardening checklist (for the owner to tick)

Task SEC-3, 2026-12-25. Every account that can reach the code, the data or the domain is a way in. Tick each box yourself in
the vendor's console, write the date, and re-check at every annual review (`security-procedures.md` section 9). Agents cannot
and must not do these steps: they need your phone and your login. Nothing here costs money unless it says so.

How to read it: **Required** items protect the whole business; do them before the first real customer.

## 1. AWS

| Done | Item | Required | Date | How to check |
|---|---|---|---|---|
| [ ] | **Root user: MFA on**, ideally a hardware key or passkey plus an authenticator as backup | Yes | | IAM > Dashboard: "Root user has MFA" |
| [ ] | **Root user: no access keys** | Yes | | IAM > Security credentials (root): "Access keys" is empty. Delete any. |
| [ ] | Root password is long, unique, in a password manager; root email is a mailbox only you control, with MFA | Yes | | |
| [ ] | Daily work through IAM Identity Center (SSO) or IAM users, never the root | Yes | | `aws sts get-caller-identity` shows an assumed role |
| [ ] | **Every IAM user: MFA on**; no IAM user has long-lived access keys that are unused for 90 days | Yes | | IAM > Credential report (download): columns `mfa_active`, `access_key_1_last_used_date` |
| [ ] | Delete IAM users and keys nobody uses; GitHub deploys use OIDC (ADR-0011), not stored keys | Yes | | Credential report |
| [ ] | Billing alerts and AWS Budgets email reach a mailbox you read (also the incident alarm email) | Yes | | Budgets, SNS subscriptions confirmed |
| [ ] | Account contact details (security contact too) are current | | | Account > Contact information |
| [ ] | S3 "Block Public Access" is on for the whole account | | | S3 > Block Public Access settings |

## 2. GitHub

| Done | Item | Required | Date | How to check |
|---|---|---|---|---|
| [ ] | **Your account: MFA on** (passkey or authenticator), recovery codes saved in the password manager | Yes | | github.com/settings/security |
| [ ] | Every collaborator and every GitHub App / token has the minimum access; remove what is not used | Yes | | Repository settings > Collaborators; Settings > Applications; Personal access tokens |
| [ ] | Prefer fine-grained tokens that expire; no classic token with `repo` scope left lying around | | | Settings > Developer settings |
| [ ] | Secret scanning and push protection on (free for public repositories; for a private one it needs GitHub Secret Protection, a paid add-on: **owner decides**) | | | Repository > Settings > Code security |
| [ ] | Dependabot alerts and security updates on (free) | Yes | | Settings > Code security |
| [ ] | **Branch protection on `main`** (and `integration/local-stack`): see the status below | Yes | | Settings > Branches |

**Branch protection status, checked 2026-12-25 with the GitHub API:** the repository is **private on a free plan, and GitHub answers
HTTP 403 "Upgrade to GitHub Pro or make this repository public to enable this feature"** for both branch protection and
rulesets. So protection is **not enabled and cannot be enabled today**. What holds instead: the team rule in `CLAUDE.md` (never push to
`main`, one task per branch, squash-merge when CI is green) and CI itself. These are conventions, not enforcement: an owner token or a
mistake can still push to `main`. **Options, owner decides:** (a) GitHub Pro, about US$4 per user per month at the time of writing
(check the price page), which allows protected branches and required checks on a private repository; (b) keep the convention until the
first paying business, then pay. Until then, do not give anyone a write token except the owner and the agents' PR workflow.

Note: GitHub Actions currently does not run (billing limit), so no required check can pass anyway; fix that together with the plan.

## 3. Cloudflare

| Done | Item | Required | Date | How to check |
|---|---|---|---|---|
| [ ] | **Account owner: MFA on** (authenticator or security key) | Yes | | Profile > Authentication |
| [ ] | No shared logins; each person has their own member with the least role | Yes | | Manage Account > Members |
| [ ] | API tokens are scoped (zone or account, only what the deploy needs), have an expiry, and none is a Global API Key | Yes | | Profile > API Tokens |
| [ ] | Domain: DNSSEC on, "Always use HTTPS", minimum TLS 1.2 | | | DNS > Settings; SSL/TLS |
| [ ] | Cloudflare's emergency contact and billing email are current | | | |

## 4. Neon

| Done | Item | Required | Date | How to check |
|---|---|---|---|---|
| [ ] | **Neon account: MFA on** | Yes | | Account settings. If Neon has no MFA of its own for your sign-in method, sign in with GitHub or Google and rely on that account's MFA (sections 2 and 5); write which one you use |
| [ ] | Only you (and nobody by default) are members of the organisation and projects | Yes | | Organization > Members |
| [ ] | API keys: only those in use, named, and rotated if an agent or laptop that had one is lost | Yes | | Account > API keys |
| [ ] | Database role passwords are the ones in SSM, and the owner role (`neondb_owner`) password is not used by any function | Yes | | docs/01 and ADR-0022 |
| [ ] | IP allow-listing: not available on Free; note the date you decided to leave it | | | |
| [ ] | Restore window known (6 hours Free) and a rehearsal done (`docs/runbooks/backup-restore.md` section 3.2) | Yes | | |

## 5. Domain registrar and email

| Done | Item | Required | Date | How to check |
|---|---|---|---|---|
| [ ] | **Registrar account: MFA on**, registrar lock on, auto-renew on, payment card current | Yes | | Registrar settings |
| [ ] | Nameservers point to Cloudflare; no one else can change them | Yes | | |
| [ ] | **The email address that owns every account above has MFA on** (a hijacked mailbox resets every password) | Yes | | Mail provider security settings |
| [ ] | That mailbox has recovery options you control (a second phone, a printed code), not a number you may lose | Yes | | |
| [ ] | SPF, DKIM and DMARC set for the sending domain once ProMarket sends email | | | Cloudflare DNS |

## 6. People and devices

| Done | Item | Required | Date |
|---|---|---|---|
| [ ] | Your computer and phone: disk encryption, screen lock, updates on | Yes | |
| [ ] | Password manager with a strong master password and its own MFA; this is where recovery codes and the sealed data keys live | Yes | |
| [ ] | Operators (ProMarket team) each enrolled an authenticator app and saved their recovery codes (`/operator/security`) | Yes | |
| [ ] | Anyone who leaves: operator row disabled, removed from every service above, secrets they could read rotated (the same day) | Yes | |

## 7. The product itself (already built, to verify once per environment)

| Done | Item | Date |
|---|---|---|
| [ ] | `operatorMfa` is `required` in staging and production config (the code refuses anything else for production) | |
| [ ] | `PROMARKET_OPERATOR_MFA` is **not** set in any deployed environment (it is ignored there, but leave no trace) | |
| [ ] | `PROMARKET_ENVIRONMENT` in the deployed API is the real environment name, never `local` | |
| [ ] | The first operator enrolled their authenticator app and the access log (`/operator/access-log`) shows their calls | |
| [ ] | The verification data key exists in SSM for the current version (operators' authenticator secrets depend on it) | |

## 8. Review record

| Date | Reviewer | Notes |
|---|---|---|
| | | |
