# Legal drafts

> **Drafts for lawyer review, not for use.** Nothing here may be published, shown to users or relied on until an
> Israeli lawyer has reviewed and approved it. The files are a starting point for that review, not legal advice.

Task L-1 in [docs/58](../58_Roadmap_and_Build_Plan.md). The texts are in Hebrew on purpose: they are user-facing
product content for an Israeli audience, not repository documentation, so the English-only rule in `docs/AGENTS.md`
does not apply to them. This README and any notes about the files stay in English.

| File                                         | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Based on                                                                                                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [terms-of-use.he.md](terms-of-use.he.md)     | Terms of use (תקנון שימוש): the platform as a directory that is not a party to the deal, account rules, professional page and monthly subscription (cancel any month), inquiries, reviews (verified customers, one review per business per 90 days, right to reply, reporting and removal), prohibited content, suspension, liability limits, Israeli law and courts                                                                                                                                                                                | [docs/51](../51_Product_Specification.md) rules R-1 to R-8, [docs/53](../53_Pro_Subscription_LLD.md), [docs/55](../55_Reviews_and_Trust_LLD.md)                                               |
| [privacy-policy.he.md](privacy-policy.he.md) | Privacy policy (מדיניות פרטיות) written against the Privacy Protection Law as amended by amendment 13 (in force since August 2025): data per actor, purposes, phone shown to a business only after an inquiry (R-6), WhatsApp and push consent, processors (AWS, Neon, Cloudflare, Meta WhatsApp, payment provider), retention per [data-inventory.md](data-inventory.md) (chat 24 months after the last activity, review links, codes), customer and business export, erasure with what is kept and why, correction, a placeholder privacy contact | [docs/56](../56_Inquiries_Messaging_and_Phone_Sign_In_LLD.md) section 4, [docs/55](../55_Reviews_and_Trust_LLD.md), Tempo's [docs/27](../27_Authorization_and_People_LLD.md) export and erase |
| [data-inventory.md](data-inventory.md)       | Records of processing (English, for the lawyer and the team): per kind of data, the table, purpose, who sees it, retention and what erasure does; the retention jobs; the export and erasure routes (task PRIV-1)                                                                                                                                                                                                                                                                                                                                   | The code: migration `0150_privacy_amendment_13.sql`, `Modules/Privacy`                                                                                                                        |

## Publishing: one source, three modes

The two Hebrew files in this folder are the single source. `pnpm --filter @promarket/legal generate` turns them into
`packages/legal/src/generated/documents.ts` (what `/terms` and `/privacy` render in both apps) and refreshes
`terms-version.json` (version id, effective date, SHA-256 of both files; the API embeds it as the version people
accept). CI runs `generate --check`, so a change to a `.he.md` file without regenerating fails.

**Switching a new version in:** edit the `.he.md` files, set a new `version` and `effectiveDate` in
`terms-version.json`, run `pnpm --filter @promarket/legal generate`. Everyone is asked to accept again before going on
(blocking screen). `pnpm --filter @promarket/legal check:publishable` fails while any `[placeholder]` or
`[לבדיקת עו"ד: ...]` mark is left; run it before the switch to `true`.

**Flag `VITE_LEGAL_PUBLISHED`** (build time, both apps):

| Value                      | What users see                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `true`                     | Published: `/terms` and `/privacy` open for all, indexable, linked from every footer. Only after a lawyer approved.         |
| `draft`                    | Pages open with a "טיוטה, בבדיקה משפטית" banner and `noindex` (worker adds `X-Robots-Tag`). For a dev environment.          |
| unset or `false` (default) | Hidden: no footer links, the routes show a not-found style notice. Exception: the local Vite dev server behaves as `draft`. |

The acceptance screen shows in every mode (it is what the terms feature stores); with the pages hidden its links lead
to the hidden notice, so keep `draft` on any environment real people sign in to before approval. Set the variable in
the Pages build settings (docs/59 bring-up, task E-1, once it is on `main`: add `VITE_LEGAL_PUBLISHED` there).

## Acceptance and rules screens

- Acceptance is stored per account and version in `identity.terms_acceptances` (migration 0200): version, content hash,
  app (`client_web`|`console`), reason (`sign_up`|`new_version`), time. No IP address or device is stored.
  `GET /me/terms`, `POST /me/terms/accept`; included in both exports; audit `terms.accepted`.
- Console "הכללים שלך" (`/o/<slug>/rules`) and client "איך זה עובד" (`/how-it-works`) restate the product rules. When a
  rule in docs/51 to 56 changes, change the clause, these two screens and `RulesPage`/`howItWorks.ts` together.

## Conventions

- Every value that is not decided yet is a placeholder in square brackets, for example `[שם החברה]` or
  `[כתובת מייל]`. No real names, numbers or addresses go in these files.
- Points the lawyer must check are marked `[לבדיקת עו"ד: ...]`.
- When a product rule in docs/51 to 56 changes, update the matching clause here in the same PR.

## Open points for the lawyer

- Whether the privacy database must be registered and whether a privacy protection officer is required after
  amendment 13.
- Data transfer outside Israel (AWS region, Neon, Cloudflare, Meta) and the data processing agreements.
- Consumer protection rules on the monthly subscription and its cancellation.
- Defamation exposure for published reviews and the notice-and-removal flow.
- Unfair terms in a standard contract (liability cap, jurisdiction).
- How a reviewer's name is shown (privacy policy section 4.3).

### Mismatches between the terms draft and the code (found by TERMS-1, 2026-12-25)

Neither side was changed; decide each with the lawyer.

1. Terms 3.1 says sign-in is only by phone code; the code also offers email and passkey.
2. Terms 3.3 sets a minimum age of 18; nothing checks age.
3. Terms 6.5 promises review of a report within 3 business days; docs/55 and the code say 3 days (a human process, not
   enforced by code).
4. Terms 11 says changes take effect 14 days after publication and continued use is consent; the product asks for
   acceptance at once on a blocking screen.
5. docs/53 entitlement `review_requests.max` (20 trial, 100 paid) is not enforced; the code caps 20 review links per 30
   days (`ReviewRules.MaxRequestsPerWindow`) and "הכללים שלך" states that.
6. Existing paused-gap action links to `/o/<slug>/plans`, which has no route (pre-existing).
7. Acceptance is enforced on the client only (a gate after sign-in, before the first inquiry and review); the API does
   not refuse other calls from an account that has not accepted. The gate fails open when the status cannot be read.
8. Retention of acceptance records: on account erasure the rows stay with `user_account_id` cleared (proof of which
   version was shown, no person). Confirm the period and whether that is proportionate; see data-inventory.md.
9. Whether minors may sign up and how consent is shown for them.
10. Server-side notification texts (paused, held review, failed payment) do not link to the rules; the console banners do.
