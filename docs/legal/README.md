# Legal drafts

> **Drafts for lawyer review, not for use.** Nothing here may be published, shown to users or relied on until an
> Israeli lawyer has reviewed and approved it. The files are a starting point for that review, not legal advice.

Task L-1 in [docs/58](../58_Roadmap_and_Build_Plan.md). The texts are in Hebrew on purpose: they are user-facing
product content for an Israeli audience, not repository documentation, so the English-only rule in `docs/AGENTS.md`
does not apply to them. This README and any notes about the files stay in English.

| File | What it is | Based on |
|---|---|---|
| [terms-of-use.he.md](terms-of-use.he.md) | Terms of use (תקנון שימוש): the platform as a directory that is not a party to the deal, account rules, professional page and monthly subscription (cancel any month), inquiries, reviews (verified customers, one review per business per 90 days, right to reply, reporting and removal), prohibited content, suspension, liability limits, Israeli law and courts | [docs/51](../51_Product_Specification.md) rules R-1 to R-8, [docs/53](../53_Pro_Subscription_LLD.md), [docs/55](../55_Reviews_and_Trust_LLD.md) |
| [privacy-policy.he.md](privacy-policy.he.md) | Privacy policy (מדיניות פרטיות) written against the Privacy Protection Law as amended by amendment 13 (in force since August 2025): data per actor, purposes, phone shown to a business only after an inquiry (R-6), WhatsApp and push consent, processors (AWS, Neon, Cloudflare, Meta WhatsApp, payment provider), retention per [data-inventory.md](data-inventory.md) (chat 24 months after the last activity, review links, codes), customer and business export, erasure with what is kept and why, correction, a placeholder privacy contact | [docs/56](../56_Inquiries_Messaging_and_Phone_Sign_In_LLD.md) section 4, [docs/55](../55_Reviews_and_Trust_LLD.md), Tempo's [docs/27](../27_Authorization_and_People_LLD.md) export and erase |
| [data-inventory.md](data-inventory.md) | Records of processing (English, for the lawyer and the team): per kind of data, the table, purpose, who sees it, retention and what erasure does; the retention jobs; the export and erasure routes (task PRIV-1) | The code: migration `0150_privacy_amendment_13.sql`, `Modules/Privacy` |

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
