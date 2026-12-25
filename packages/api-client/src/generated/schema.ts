// Generated from contracts/openapi/promarket-api.v1.yaml by `pnpm --filter @promarket/api-client generate`.
// Do not edit by hand: CI fails when this file differs from the contract.

export interface paths {
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Liveness check */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        /**
         * A studio's public page, when the studio turned it on (anyone)
         * @description docs/37 section 4.2 (MK2). 404 `studio.not_found` for an unknown, suspended or removed studio, or one whose public page is off (M-7). No person's data. `Cache-Control: public, max-age=300`.
         */
        get: operations["getPublicStudio"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/brand": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        /**
         * An active studio's name, accent and logo, public page on or off (anyone)
         * @description docs/35 W-4 and W-10 (board #404, [O]'s REQUEST for WL5 part B): what the studio's own app and its branded sign-in wear. The manifest already shows the name and the accent; the logo is the only new field, and the Instagram handle while the public page is on (board #471). 404 `studio.not_found` with the same body for an unknown, suspended or removed slug (S-B). `public, max-age=300`.
         */
        get: operations["getPublicBrand"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/links/{code}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
                code: string;
            };
            cookie?: never;
        };
        /**
         * Where one of a public studio's links leads, and the inviter's first name for a member's invite (anyone)
         * @description SL-1, SL-8, SK4. Under the studio's slug because a code is unique within one studio only. 404 `link.not_found` for an unknown code. `inviterFirstName` only for a member's own link (`member_card`, `referral`) while its `showName` is on, and never a name the studio made from the member's email; nothing else about the member. `reward` (R-1) only on a member's `referral` link while the studio has an active bring-a-friend product (M-17): its name, granted to the member when the friend's first class is attended. `public, max-age=60`.
         */
        get: operations["getPublicLink"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        /**
         * The studio's cover picture for link previews (anyone)
         * @description SL-9, SK4. `302` to a short-lived presigned URL of the studio's cover, or of its 512 px icon when there is none. `public, max-age=300`. Rate-limited like the other public routes.
         */
        get: operations["getPublicStudioCover"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/join": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Join a public studio as a client, without a code (a signed-in customer)
         * @description docs/37 section 4.3 (MK3, M-9). Needs a verified email (403 `account.email_not_verified`), the public page on and open join on (else 403 `join.closed`). Creates the `active` client membership and its person, records the first-touch source from `src` (an unknown code is ignored). Idempotent: joining again returns the same membership. Counts against the join attempts (429 with `Retry-After`), and against the per-address and per-account limits of board #404 S-A (`RateLimits:JoinPerIpPerHour`, `JoinPerUserPerHour`; 429 `rate_limited`).
         */
        post: operations["joinPublicStudio"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/manifest.webmanifest": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        /**
         * An active studio's web app manifest, for its own installable app (anyone)
         * @description docs/35 section 5 (W-6, WL4). `id`, `start_url` and `scope` are absolute on the members app (`<members app>/s/<slug>/`); `icons[].src` are relative to this URL and carry the brand's version. Cached for five minutes. 404 `studio.not_found` for an unknown, suspended or removed studio. No person's data.
         */
        get: operations["getStudioManifest"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/studios/{slug}/icons/{size}": {
        parameters: {
            query?: {
                /** @description The brand's version, so a changed icon gets a new URL. */
                v?: string;
            };
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
                size: "192" | "512" | "512-maskable" | "180";
            };
            cookie?: never;
        };
        /**
         * An active studio's home-screen icon as PNG (anyone)
         * @description The studio's icon on its background, or its initials on its accent when it has none (W-2). `180` is for iOS's `apple-touch-icon`. `Cache-Control: public, max-age=31536000, immutable` when `v` is the brand's current version, else `max-age=60`. 404 for an unknown size or studio.
         */
        get: operations["getStudioIcon"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create or refresh the caller's ProMarket account
         * @description Call once after every sign-in. Creates the account on first use and refreshes email and
         *     verification from Cognito. Idempotent.
         */
        post: operations["startSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/trades": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The active trades, in display order (anyone)
         * @description Global reference data (docs/52 section 2). `Cache-Control: public, max-age=3600`. 429 `rate_limited` above 120 requests a minute from one address.
         */
        get: operations["listTrades"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/cities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The active cities with their area, in display order (anyone)
         * @description Global reference data (docs/52 section 2); the launch area only at first. `Cache-Control: public, max-age=3600`. 429 `rate_limited` above 120 requests a minute from one address.
         */
        get: operations["listCities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/businesses/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A published business page by its slug, public fields only (anyone)
         * @description The page behind `/p/<slug>` (docs/52 section 5, task M-2). Published means rule R-1 (docs/51 section 4) as stored, checked again at read time: the organization is active, the business approved and its subscription live. An unknown slug and a page that is not published answer the same 404 `business.not_found`. No person's data, no phone number, no verification numbers. `Cache-Control: public, max-age=300`; picture URLs are signed and live an hour. 429 `rate_limited` above 120 requests a minute from one address.
         */
        get: operations["getPublicBusiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/phone/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send a sign-in code to an Israeli mobile number (anyone)
         * @description Phone sign-in (docs/56 section 3, decision D-2): a six-digit code by WhatsApp, valid five minutes. Accepts
         *     `050-2345678`, `0502345678`, `+972502345678` and `972502345678`; only Israeli mobile numbers (400
         *     `phone.invalid`). The answer is the same whether or not the phone has an account. A new code replaces the
         *     previous one. Limits: one code a minute per phone (429 `phone_sign_in.resend_too_soon` with `Retry-After`),
         *     5 codes per phone and 20 per address an hour (429 `rate_limited`). 503 `phone_sign_in.unavailable` where phone
         *     sign-in is off; 503 `phone_sign_in.delivery_failed` when WhatsApp refused.
         */
        post: operations["startPhoneSignIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/phone/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check the code and sign in (anyone)
         * @description A right code signs in: the first right code for a new phone makes the account (`accountCreated`). Then call
         *     `POST /api/v1/session` with the access token, as after any sign-in. Wrong: 400 `phone_sign_in.code_mismatch`;
         *     the fifth wrong try ends the code (429 `phone_sign_in.too_many_attempts`). Expired, used or replaced: 400
         *     `phone_sign_in.code_expired`. Not six digits: 400 `phone_sign_in.code_invalid`. 60 tries per address an hour.
         */
        post: operations["verifyPhoneSignIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/phone/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A new access token for a phone sign-in's refresh token (anyone)
         * @description 401 `auth.unauthorized` when the refresh token is not valid any more (sign in again).
         */
        post: operations["refreshPhoneSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/phone": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send a code to add a verified phone to the caller's account
         * @description The same code and limits as `startPhoneSignIn`. Once verified, the phone signs in to this account.
         */
        post: operations["startPhoneLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/phone/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check the code and add the phone to the caller's account
         * @description 409 `phone.in_use` when the phone already signs in to another account. Other errors as `verifyPhoneSignIn`.
         */
        post: operations["verifyPhoneLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/directory": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Listed businesses by trade and city, ranked, a page at a time (anyone)
         * @description The directory (docs/54, task M-3): businesses that are public now (rule R-1, organization active, approved, live subscription), ordered by ranking v1 (docs/54 section 4) with keyset paging. Trade and city are optional (a trade's or a city's landing list); an unknown one is 404 `trade.not_found` or `city.not_found`. `q` matches the name or the start of the about text. Public fields only, never a person or the organization's id. `Cache-Control: public, max-age=60`. 429 `rate_limited` above 120 requests a minute from one address.
         */
        get: operations["searchDirectory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/directory/counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * How many listed businesses serve each trade in each city (anyone)
         * @description Every trade and city pair with at least one listed business, in the reference order: the home page's tiles, the landing pages and the sitemap (M-4). `Cache-Control: public, max-age=60`.
         */
        get: operations["listDirectoryCounts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/directory/slugs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every listed business's slug, for the sitemap (anyone)
         * @description The slugs of the businesses the directory lists (the same live test as the search), in slug order, a page at a time with a keyset cursor: the sitemap of business pages reads two small pages instead of paging the cards fifty at a time (PERF-1, docs/perf/load-test-2026-12.md). `Cache-Control: public, max-age=60`.
         */
        get: operations["listDirectorySlugs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/client-errors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report an uncaught error in an app (anyone)
         * @description The apps' own error reporter (PERF-1, docs/19 section 6): one uncaught error or unhandled promise rejection. The API scrubs the text (emails, long numbers, tokens, the query strings of addresses) and writes one Warning line to its log with `Event` client.error; nothing is stored and nothing is answered. Limited to 120 a minute and 30 an hour per address; the app sends at most five a page load.
         */
        post: operations["reportClientError"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download a copy of my data (recent sign-in)
         * @description Task PRIV-1, privacy policy section 8.1 (Privacy Protection Law amendment 13, right of access). One JSON file
         *     (`Content-Disposition: attachment`, `Cache-Control: no-store`) with `format` `promarket.customer-export` and
         *     `formatVersion` 1: the account, notification switches and devices, memberships, the business records the
         *     account is a person of, every inquiry with its whole chat, the reviews written, the reports filed, the review
         *     links received, the phone sign-in codes sent (times only) and the names of the businesses mentioned. Never a
         *     hash, token or another person's contact details. The fields are listed in docs/legal/data-inventory.md. Audit
         *     `account.exported`.
         */
        get: operations["exportMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The caller's account and studios */
        get: operations["getMe"];
        put?: never;
        post?: never;
        /**
         * Delete my login (recent sign-in, typed confirmation)
         * @description docs/32 section 9 (A-1, A-2) and task PRIV-1 (erasure). In one transaction every membership ends, the account
         *     row is removed and each business's person record is detached from the login; a person record that only an
         *     inquiry made is anonymized. In every business the account wrote to, the customer's messages lose their words
         *     and pictures, the inquiry's free text is replaced and an open inquiry is closed; the business's own messages
         *     stay until the 24-month retention. Reviews stay as "former customer" without the writer's name. The phone
         *     sign-in codes sent to the account's phone are deleted. Then the sign-in user is deleted. The audit records
         *     `account.deleted` (and `customer.erased` with counts) without the email. While the caller is the only active owner of a studio the
         *     answer is 409 `account.sole_owner`, with that studio's id in `organizationIds`: transfer ownership first.
         */
        delete: operations["deleteMe"];
        options?: never;
        head?: never;
        /** Update display name or locale */
        patch: operations["updateMe"];
        trace?: never;
    };
    "/api/v1/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Open a new studio; the caller becomes its owner
         * @description Needs a verified email. At most 3 studios per account (`organization.creation_limit`).
         */
        post: operations["createOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Show what an invitation is for, without accepting it */
        post: operations["previewInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept an invitation
         * @description The caller's verified email must match the invitation. Accepting twice returns the same membership.
         */
        post: operations["acceptInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/join/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Show which studio a join link belongs to */
        post: operations["previewJoin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Join a studio as a client through its join link */
        post: operations["joinOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** A studio the caller belongs to */
        get: operations["getOrganization"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change studio settings (owner, admin) */
        patch: operations["updateOrganization"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/share-link": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The caller's own referral link, if made (`organization.view`)
         * @description Board #530 (K2, U-2): the profile's referral card reads what it shows without minting. Read-only: `link` is the caller's own `referral` link (null until the first `POST`), never another member's or the studio's. `reward` is always null: the bring-a-friend reward was a pass and went with the scheduling module (docs/57 SR-6). Not counted against the link limit (S-A); only a `POST` that makes a link is.
         */
        get: operations["readMyShareLink"];
        put?: never;
        /**
         * The caller's own link for a member card or for bringing a friend (`organization.view`)
         * @description docs/37 section 8.5 (MK8). One link per member and channel, made on first use and then reused; `url` points at the studio's public page. A `sessionId` answers 404 `session.not_found`: classes went with the scheduling module (docs/57 SR-6). Counts against the caller's link limit (S-A, 429 `rate_limited`).
         */
        post: operations["getMyShareLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/public-page": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The studio's public page settings (`organization.view`)
         * @description docs/37 section 4.4 (MK1). Defaults until the first save: off, open join on, no intro product, no weekly suggestion, version `0`. The page's address is `<members app>/s/<slug>/`.
         */
        get: operations["getPublicPage"];
        /**
         * Turn the public page and open join on or off, pick the intro product and the weekly suggestion (`organization.settings.manage`)
         * @description 400 `enabled.required`, `openJoin.required`, `introProductId.invalid` (not an active product of this studio) or `suggestWeeklyAt.invalid` (`sun 09:00` style, studio time); 409 `concurrency.conflict`. Audit `public_page.updated` with field names only.
         */
        put: operations["updatePublicPage"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/marketing/links": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A new link with its own source code, for one share (`marketing.publish`)
         * @description docs/37 section 6 (MK4), SL-1 (SK4). `url` follows the target: `/s/<slug>/` or `/s/<slug>/prices` on the members app, each with `?src=<code>`. Without `target` the link leads to the page. A `session` or `offer` target, a target id or a `sessionId` is 400 `target.invalid`: classes and products went with the scheduling module (docs/57 SR-6). 400 `channel.invalid` for `member_card` and `referral`, which are a member's own links (`me/share-link`). Audit `marketing.link.created` (channel, template). Counts against the caller's link limit (S-A, `RateLimits:LinksPerUserPerHour`; 429 `rate_limited` with `Retry-After`).
         */
        post: operations["createMarketingLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/reports/sources": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * Where sign-ups came from: new members, bookings and attended bookings per channel and per link (`reports.view`)
         * @description docs/37 section 6 (MK4, "מאיפה הגיעו ההרשמות"). A live query, the last 7 or 30 days.
         */
        get: operations["getSourceReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/brand": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The studio's brand: app name, accent, icon background, logo and icon (`organization.view`)
         * @description docs/35 section 2 (WL1). Any member reads it, since the member app wears it. Until the studio saves, the defaults answer with `customized: false` and version `0`: the display name (or its first word, at most 12 characters), `sage` and `paper`. The logo and the icon are set and removed through the picture flow with the purposes `studio_logo` and `studio_icon` and the studio's id as `ownerId`.
         */
        get: operations["getBrand"];
        /**
         * Change the studio's app name, accent and icon background (`organization.settings.manage`)
         * @description Every field is required. 400 `appName.invalid` (1 to 12 characters after trimming, no control characters), `accentId.invalid` (one of the eight) or `iconBackground.invalid`; 409 `concurrency.conflict` when If-Match names an older version. Every change bumps `version`, which the public icon and manifest URLs carry (W-6); a new accent or background draws the icon's PNGs again. Audit `brand.updated` with the changed field names only.
         */
        put: operations["updateBrand"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/members": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The studio's members (owner, admin, staff) */
        get: operations["listMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/members/{membershipId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                membershipId: components["parameters"]["MembershipId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a member, or leave the studio when it is your own membership
         * @description The owner cannot leave (`membership.owner_cannot_leave`).
         */
        delete: operations["removeMember"];
        options?: never;
        head?: never;
        /**
         * Change a member's role or suspend and reactivate them
         * @description Owners can change anyone but themselves; admins only staff and clients. The owner role cannot be
         *     granted here (`membership.forbidden_role_change`).
         */
        patch: operations["updateMember"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** Pending and past invitations (owner, admin) */
        get: operations["listInvitations"];
        put?: never;
        /**
         * Invite someone by email (owner, admin)
         * @description Returns the invitation link once; it is not stored and cannot be shown again. Until ProMarket can send
         *     email, the inviter shares the link (LLD open question O-1). A new invitation to the same email
         *     revokes the previous pending one. Admins cannot invite admins.
         */
        post: operations["createInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/invitations/{invitationId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                invitationId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke a pending invitation (owner, admin) */
        delete: operations["revokeInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/join-link": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Create the studio's join link, or replace it (owner, admin)
         * @description The previous link stops working at once. The link is returned only here.
         */
        put: operations["rotateJoinLink"];
        post?: never;
        /** Turn the join link off (owner, admin) */
        delete: operations["disableJoinLink"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/audit-events": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The studio's audit log, newest first (owner, admin) */
        get: operations["listAuditEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** All studios */
        get: operations["platformListOrganizations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** One studio, with its owner and member counts (audited) */
        get: operations["platformGetOrganization"];
        put?: never;
        post?: never;
        /**
         * Remove a suspended studio and every row it owns (audited, recent sign-in)
         * @description docs/32 section 10 (A-3). Only a studio suspended for at least the configured days (0 on dev, 30 on prod).
         *     Every tenant row goes in one transaction, health declarations and push subscriptions included; the audit
         *     keeps `platform.organization.deleted` with the id and name only.
         */
        delete: operations["platformDeleteOrganization"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Suspend a studio */
        post: operations["platformSuspendOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/reactivate": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reactivate a suspended studio */
        post: operations["platformReactivateOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Counts for the console home page */
        get: operations["platformGetStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/profile": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The caller's own person record in this studio, with contacts and consent
         * @description Any active member. Uses the self rule, so no `people.*` permission is needed.
         */
        get: operations["getMyProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Edit the caller's own name and birth date in this studio */
        patch: operations["updateMyProfile"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/consents": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Grant or withdraw one of the caller's own consents
         * @description Appends a row with `method = self`; the current state is the latest row (docs/27 section 4.3).
         */
        post: operations["recordMyConsent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/roles": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The roles a member can hold in this studio (`members.view`)
         * @description The four system roles, plus the studio's custom roles once they exist (system roles only in Phase 2, A-1).
         */
        get: operations["listRoles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The permission catalog, for the role screen (`roles.manage`) */
        get: operations["listPermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/members/{membershipId}/roles": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                membershipId: components["parameters"]["MembershipId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Replace a member's full set of roles (`members.manage` or `roles.manage`)
         * @description The rank rule applies: without `roles.manage` you can assign only roles whose permissions you hold
         *     yourself (`role.exceeds_actor`). Nobody can assign `owner` (`membership.forbidden_role_change`); use an
         *     owner transfer. Nobody can change their own roles. Granting `admin` needs a recent sign-in
         *     (`auth.step_up_required`).
         */
        put: operations["setMemberRoles"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/ownership-transfer": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The pending owner transfer, if any (owner, or its target) */
        get: operations["getOwnershipTransfer"];
        put?: never;
        /**
         * Offer the studio to an active admin (`ownership.transfer`, recent sign-in)
         * @description The target accepts within 72 hours. One pending transfer per studio (`ownership.transfer_pending`).
         */
        post: operations["startOwnershipTransfer"];
        /** Cancel the pending transfer (the owner) */
        delete: operations["cancelOwnershipTransfer"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/ownership-transfer/accept": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept the studio (the target member)
         * @description In one transaction the caller becomes `owner` and the previous owner becomes `admin`.
         */
        post: operations["acceptOwnershipTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/ownership-transfer/decline": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Decline the studio (the target member) */
        post: operations["declineOwnershipTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The studio's person records (`people.view`) */
        get: operations["listPeople"];
        put?: never;
        /**
         * Record a person without a login, e.g. a walk-in (`people.manage`)
         * @description Needs a display name and at least one phone or email (P-6). Possible duplicates are flagged, never merged.
         */
        post: operations["createPerson"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        /** One person with contacts, current consent and relationships (`people.view`) */
        get: operations["getPerson"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Edit a person's name, birth date or status (`people.manage`) */
        patch: operations["updatePerson"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/contact-points": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add an email or phone (`people.manage`)
         * @description Israeli local phones (`050-2345678`) are stored as E.164; an invalid number is `contact_point.invalid_phone`.
         */
        post: operations["addContactPoint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/contact-points/{contactPointId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                contactPointId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a contact (`people.manage`) */
        delete: operations["deleteContactPoint"];
        options?: never;
        head?: never;
        /**
         * Change a contact's value or make it primary (`people.manage`)
         * @description A verified contact (the login's email) cannot be edited here.
         */
        patch: operations["updateContactPoint"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/consents": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        /** Every consent row for a person, newest first (`people.view`) */
        get: operations["listConsentHistory"];
        put?: never;
        /**
         * Record consent from a paper form (`consent.manage`)
         * @description Appends a row with `method = staff_on_behalf`.
         */
        post: operations["recordConsentOnBehalf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/relationships": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Link this person to another, e.g. guardian of a child (`people.manage`) */
        post: operations["addRelationship"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/relationships/{relationshipId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                relationshipId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a link (`people.manage`) */
        delete: operations["deleteRelationship"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/invite": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Invite a recorded person to the app as a client (`members.invite.staff`)
         * @description Creates an invitation that carries `personId`, so accepting it links the login to this record instead of
         *     creating a new one. The person must have no login (`person.has_login`). The link is shown once.
         */
        post: operations["invitePerson"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/export": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Everything the studio holds about one person, as JSON (`people.export`, recent sign-in) */
        post: operations["exportPerson"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/erase": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Anonymize a person (`people.erase`, recent sign-in)
         * @description Names, contacts and birth date are removed, the login is unlinked and `status` becomes `anonymized`.
         *     Consent states and timestamps stay as proof. Cannot be undone.
         */
        post: operations["erasePerson"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/import": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check or import people from a file the console has read (`people.import`)
         * @description docs/34 sections 3 to 6. The console reads the CSV file in the browser and sends its rows; the file never
         *     reaches the server. At most 1,000 rows (more is 400 `import.too_many_rows`). Every row gets one outcome:
         *     `valid` (dry run) or `created`; `exists` (a person in this studio already has that email or phone, nothing
         *     changes); `duplicate_in_file` (an earlier row has the same email or phone); `invalid` (with `field` and
         *     `code`). `dryRun: true` writes nothing. `dryRun: false` creates every `created` row in one transaction with
         *     `source = import`; an invalid row never blocks the others. No consent is recorded and nothing is sent.
         */
        post: operations["importPeople"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/export": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * Download a copy of the business's data (`business.export`, owner; recent sign-in)
         * @description Task PRIV-1. One JSON file (`Content-Disposition: attachment`, `Cache-Control: no-store`) with `format`
         *     `promarket.business-export` and `formatVersion` 1: the page, trades, cities, price lines and pictures, the
         *     team, the customers who wrote (name and contact, rule R-6), the inquiries with their chat, reviews and
         *     replies, the review links sent (label and last four digits) and the reports filed. Registration and licence
         *     numbers stay encrypted and are only flagged as on file. Allowed while the subscription is restricted. Audit
         *     `business.exported`.
         */
        get: operations["exportBusiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/page": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The business page as its owner edits it, with the listing rule now (`marketplace.page.edit`)
         * @description The business is the organization in the path, and only a member of it gets past 404. Before the first save the page has no about text, no years, no lines and version `0`. `listing` is rule R-1 (docs/51 section 4).
         */
        get: operations["getBusinessPage"];
        /**
         * Replace the about text, the years in business and the price lines (`marketplace.page.edit`)
         * @description 400 `business.about_too_long` (over 1500 characters), `business.years_invalid` (0 to 80), `business.too_many_price_lines` (over 20), `price_line.label_required`, `price_line.label_too_long` (over 80), `price_line.price_invalid` (0 to 1,000,000 ILS) or `price_line.range_invalid` (from above to); 409 `concurrency.conflict`. Saving the same values changes nothing. Audit `business.page.updated` with field names and the number of lines only, and `business.listing.changed` when R-1's result changes.
         */
        put: operations["updateBusinessPage"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/trades": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Set the business's trades, at most 5 (`marketplace.page.edit`)
         * @description The list replaces the current one; an id sent twice counts once. 400 `trade.not_found` (not an active trade) or `business.too_many_trades`. Audit `business.trades.updated` with the trade ids.
         */
        put: operations["setBusinessTrades"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/cities": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Set the cities the business serves, at most 20 (`marketplace.page.edit`)
         * @description The list replaces the current one; an id sent twice counts once. 400 `city.not_found` (not an active city) or `business.too_many_cities`. Audit `business.cities.updated` with the city ids.
         */
        put: operations["setBusinessCities"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/publication": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Put the page in the directory, or take it out (`marketplace.page.edit`)
         * @description The owner's own switch (task M-2, console). A page starts published, so an approved and complete business is listed at once (docs/51 journey 2.2); while it is not published, rule R-1's `missing` ends with `published` and the public page answers 404. 400 `published.required`. Audit `business.page.published` or `business.page.unpublished`, and `business.listing.changed` when R-1's result changes.
         */
        put: operations["setBusinessPublication"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/resume": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Back in the directory after rule R-7's pause (`marketplace.page.edit`)
         * @description Rule R-7 (docs/51 section 4, docs/56 section 1.3, task INQ-2): the Worker's daily run pauses a listed business whose last three inquiries, each past its 24 hours, went unanswered within them (`listing.missing` ends with `paused`, `pausedAt` is set; the owners get `business.paused`). This lifts the pause and restarts the count, so only inquiries after now count; answering any inquiry does the same. Nothing to lift is fine. Audit `business.resumed` (`by: owner`) and `business.listing.changed` when R-1's result changes.
         */
        post: operations["resumeBusinessListing"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/pictures": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The page's pictures of work in display order (`marketplace.page.edit`)
         * @description A picture is added by uploading it with purpose `business_picture` and the business's id as owner (`startMediaUpload`, then `finalizeMediaUpload`); each finished upload is added last, up to `maxPictures` (400 `business.too_many_pictures` on the ticket or the finalize). The first picture is the directory's cover. URLs are signed; null where storage is off.
         */
        get: operations["listBusinessPictures"];
        /**
         * Set the pictures' order and captions (`marketplace.page.edit`)
         * @description The list names every picture of the page exactly once, in display order. 400 `business.pictures_mismatch` (a picture missing, unknown or sent twice), `business.too_many_pictures` or `picture.caption_too_long` (over 120 characters; empty clears it). Sending the same order and captions changes nothing. Audit `business.pictures.arranged` with counts only.
         */
        put: operations["arrangeBusinessPictures"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/pictures/{mediaId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                mediaId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a picture of work and its files (`marketplace.page.edit`)
         * @description 404 `picture.not_found` when the page has no such picture. Rule R-1 is stored again (a page needs a picture to be listed). Audit `business.picture.removed`.
         */
        delete: operations["removeBusinessPicture"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The studio's tags, by name, with how many people have each (`people.view`) */
        get: operations["listTags"];
        put?: never;
        /**
         * Add a tag (`people.tags.manage`)
         * @description A name already used in the studio, ignoring case, is 409 `tag.name_taken`; a 101st tag is 409 `tag.limit_reached`.
         */
        post: operations["createTag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/tags/{tagId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a tag and take it off everyone (`people.tags.manage`) */
        delete: operations["deleteTag"];
        options?: never;
        head?: never;
        /** Rename or recolour a tag (`people.tags.manage`) */
        patch: operations["updateTag"];
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/tags/{tagId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Put a tag on a person (`people.manage`)
         * @description Putting a tag the person already has changes nothing (200). A 21st tag on one person is 409 `person.tag_limit_reached`.
         */
        post: operations["tagPerson"];
        /** Take a tag off a person (`people.manage`) */
        delete: operations["untagPerson"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/notes": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        /** Staff notes on a person, newest first (`people.notes.view`) */
        get: operations["listPersonNotes"];
        put?: never;
        /**
         * Add a staff note (`people.notes.manage`)
         * @description Plain text, 1 to 1,000 characters. Not for health information (docs/34 section 8). The person gets notes in their export.
         */
        post: operations["addPersonNote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/notes/{noteId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                noteId: components["parameters"]["NoteId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a note: your own (`people.notes.manage`) or anyone's (`people.notes.moderate`) */
        delete: operations["deletePersonNote"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/duplicate-candidates": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** Pairs of people that may be the same human (`people.merge`) */
        get: operations["listDuplicateCandidates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/duplicate-candidates/{candidateId}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                candidateId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Merge the pair into one record, or mark it as two people (`people.merge`)
         * @description Two records that both have a login cannot be merged (`person.merge_both_have_login`).
         */
        post: operations["resolveDuplicateCandidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/force-owner-transfer": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Make an active admin the owner when the owner is unreachable (audited) */
        post: operations["platformForceOwnerTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/media/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start uploading a picture (who may depends on the purpose)
         * @description docs/33 section 6.3. The studio cover, logo and icon need `organization.settings.manage`, an avatar is the
         *     person's own or `people.manage`. Returns a presigned POST (`uploadForm`) that lives 10 minutes; its signed policy makes S3
         *     refuse an empty file or one over `maxBytes` (8 MB), another content type or another key (#345). 503
         *     `media.unavailable` where no bucket is configured. 429 `rate_limited` after 20 tickets from one membership
         *     within an hour.
         */
        post: operations["startMediaUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/media/uploads/{mediaId}/finalize": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                mediaId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Finish an upload: re-encode the picture and put it in place (the uploader)
         * @description The API reads the uploaded file, checks it is a JPEG, PNG or WebP of at most 40 megapixels, re-encodes it
         *     to WebP at 1600 and 400 pixels with no metadata (D17), and replaces the owner's previous picture. 400
         *     `media.not_an_image` for anything else; 409 `media.not_uploaded` when nothing was uploaded.
         */
        post: operations["finalizeMediaUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/media": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a picture (the same rule as uploading it) */
        delete: operations["removeMedia"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The caller's in-app notifications in this studio, newest first (self) */
        get: operations["listMyNotifications"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/notifications/read-all": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark all of the caller's notifications in this studio read (self) */
        post: operations["markAllNotificationsRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/notifications/{itemId}/read": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                itemId: components["parameters"]["ItemId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark one notification read (self) */
        post: operations["markNotificationRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The caller's notification channels, reminder switches and quiet hours in this studio (self)
         * @description Defaults apply when the member never saved (docs/30 sections 5 and 7): inbox and push on for every group, every reminder the studio offers on, quiet hours null (the studio's window applies).
         */
        get: operations["getMyNotificationPreferences"];
        /**
         * Save the caller's notification preferences in this studio (self)
         * @description The inbox cannot be switched off, and the `bookings` group (service notices about the member's own bookings) keeps at least the inbox: `inbox: false` answers 400 `preferences.inbox_required`. Quiet hours are two local times in the studio's time zone; equal times answer 400 `quietHours.invalid`.
         */
        put: operations["updateMyNotificationPreferences"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/push-subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The caller's devices that receive push from this studio (self) */
        get: operations["listMyPushSubscriptions"];
        put?: never;
        /**
         * Register this browser's push subscription for this studio (self)
         * @description The body is the browser's `PushSubscription.toJSON()` plus a device label. Registering an endpoint that is already registered for the caller in this studio returns the existing subscription with 200 (idempotent). The endpoint must be a browser push service over `https://` (FCM, Mozilla autopush, WNS, Apple); anything else answers 400 `push.endpoint_invalid`. Keys that do not decode to a P-256 point and a 16-byte secret answer 400 `push.keys_invalid`. A member keeps at most 10 devices per studio; registering an eleventh drops the oldest. A subscription the push service later reports gone (404 or 410) is deleted by the server.
         */
        post: operations["createMyPushSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/me/push-subscriptions/{subscriptionId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                subscriptionId: components["parameters"]["SubscriptionId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Stop push to one of the caller's devices (self) */
        delete: operations["deleteMyPushSubscription"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A marketplace customer's push switches, for every business at once (self)
         * @description Needs no membership. The in-app inbox (the inquiry chat) is always on; push for replies to the customer's inquiries (`inquiry.reply`) and for review requests (`review.request`) follows these switches. Both are on until the account saves; version "0" means never saved.
         */
        get: operations["getMyAccountNotificationPreferences"];
        /** Save a marketplace customer's push switches (self) */
        put: operations["updateMyAccountNotificationPreferences"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/whatsapp-consent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The account's WhatsApp opt-in, for customers and professionals alike (self)
         * @description docs/56 section 2.1 (M-7). `available` says whether this environment sends WhatsApp at all; the apps show the switch only then. `granted` is true only for the account's currently verified phone, shown masked in `phone`.
         */
        get: operations["getMyWhatsAppConsent"];
        /**
         * Opt in to or out of WhatsApp notifications (self)
         * @description Stored with its time, source and wording version as proof of consent. Opting in needs a verified phone (400 `whatsapp.phone_required`); `source` is `customer_settings` (the app) or `console_settings` (the console).
         */
        put: operations["updateMyWhatsAppConsent"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/push-subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The account's own devices, which receive a customer's push from every business (self) */
        get: operations["listMyAccountPushSubscriptions"];
        put?: never;
        /**
         * Register this browser's push subscription on the account (self)
         * @description The same body and rules as the per-studio route: 200 with the existing device for an endpoint already registered, 400 `push.endpoint_invalid` or `push.keys_invalid`, at most 10 devices (the oldest goes).
         */
        post: operations["createMyAccountPushSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/push-subscriptions/{subscriptionId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                subscriptionId: components["parameters"]["SubscriptionId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Stop push to one of the account's devices (self) */
        delete: operations["deleteMyAccountPushSubscription"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/push/vapid-public-key": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The environment's VAPID public key, for PushManager.subscribe (any signed-in account)
         * @description The same key for every studio in the environment (docs/30 section 4.3). It changes only when the key pair is rotated, after which every browser subscribes again. Before the key pair is set up in an environment the route answers 404 `push.unavailable`; the app then hides the push switch.
         */
        get: operations["getVapidPublicKey"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/notification-settings": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The studio's quiet hours and reminder timing (`organization.view`)
         * @description Defaults until the studio saves (docs/30 D-4, D-5).
         */
        get: operations["getNotificationSettings"];
        /**
         * Change the studio's quiet hours and reminder timing (`organization.settings.manage`)
         * @description A reminder switched off here is off for every member; one switched on is on for members who did not switch it off. Out-of-range values answer 400 with the field in `errors`. Equal quiet-hour times answer 400 `quietHours.invalid`.
         */
        put: operations["updateNotificationSettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/notification-templates": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * Every kind a studio can word, by group, and whether it has its own words (`organization.settings.manage`)
         * @description One row per templated kind of docs/30 section 5. `session.message` and `studio.announcement` carry the staff's own text and have no template.
         */
        get: operations["listNotificationTemplates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/notification-templates/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                /** @description A templated kind, e.g. `booking.promoted`; any other answers 404 `template.kind_unknown`. */
                kind: string;
            };
            cookie?: never;
        };
        /** The words in use for one kind, with its variables and a preview on the demo studio's data (`organization.settings.manage`) */
        get: operations["getNotificationTemplate"];
        /**
         * Save the studio's words for one kind, or go back to the default (`organization.settings.manage`)
         * @description Each channel saved becomes the studio's new active version (the previous one is kept as `retired`); `null` retires the studio's version so the platform default applies again. Audited as `template.changed` with the kind, locale, channel and version, never the text. 400 `template.unknown_variable` names the field (`inbox.subject`, `push.body`, ...) and the `variable`; 400 `template.invalid` for an empty or too long text. 409 `concurrency.conflict` when `If-Match` is stale. The next notification of the kind uses the new words.
         */
        put: operations["updateNotificationTemplate"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/announcements": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** Who an announcement would reach now and how many are left today (`members.view`) */
        get: operations["getAnnouncementAllowance"];
        put?: never;
        /**
         * Send a studio announcement to every active member (`members.view`)
         * @description One `studio.announcement` inbox item per active member, through the members' preferences and quiet hours (docs/30 section 7). At most 3 a day per studio (429 `announcement.daily_limit` with `dailyLimit` and `Retry-After` until the studio's next midnight) and at most 500 recipients (409 `announcement.too_many_recipients` with `recipients` and `maxRecipients`; nothing is sent). The text is Markdown-light without variables; the inbox shows it as written, and push carries only the kind and ids. Audited as `announcement.sent` with the recipient count, never the text.
         */
        post: operations["sendAnnouncement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/people/{personId}/deliveries": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        /**
         * A person's last 30 delivery lines, newest first (`people.view`)
         * @description Kind, channel, status, reason and times only; never the text or the address (docs/30 D-6).
         */
        get: operations["listPersonDeliveries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The studio's plan, subscription state and billing details (`billing.view`) */
        get: operations["getBilling"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/account": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Billing email, legal name, business id (`billing.manage`) */
        patch: operations["updateBillingAccount"];
        trace?: never;
    };
    "/api/v1/support-contact": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * How studio staff reach the ProMarket team (any signed-in account)
         * @description Board #584, PL-4: the console's "עזרה ויצירת קשר" shows it. The value is the SSM standard parameter
         *     `/promarket/<env>/support/contact`, set by a person: an email address, or an https link (for example a WhatsApp
         *     link). The API reads it at most every ten minutes. `contact` is null when the parameter is missing or holds
         *     neither, and the console then hides the contact. It is ProMarket's contact, for studio staff; the member app shows
         *     the studio's own contact instead.
         */
        get: operations["getSupportContact"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public plans and their entitlements (any signed-in account) */
        get: operations["listPlans"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/plans": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The plans this business may choose now, and what choosing each does (`billing.view`)
         * @description docs/53 section 2. `change` is `checkout` (pay on the provider's page first), `upgrade` (now, the prorated difference charged to the saved card), `downgrade` (at the end of the paid month), `scheduled` (already chosen for the end of the month) or `current`. `unavailableReason` is `billing.founders_full`, `billing.founders_needs_area` (no service city yet) or `billing.provider_unavailable` (no online payment).
         */
        get: operations["listPlanChoices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/plan": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Choose a plan (`billing.manage`; allowed while restricted)
         * @description `outcome` is `checkout` (send the owner to `checkoutUrl`, the provider's hosted page; the subscription changes only when the provider's webhook confirms the payment, never on the redirect back), `upgraded`, `scheduled` or `unchanged` (choosing the current plan also withdraws a scheduled downgrade or cancellation). 409 `billing.founders_full`, `billing.founders_needs_area`, `billing.payment_failed` (an upgrade's charge was declined); 503 `billing.provider_unavailable` when payments are manual.
         */
        post: operations["changePlan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel at the end of the paid month or trial (`billing.manage`); a restricted subscription ends now */
        post: operations["cancelSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/resume": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Withdraw a scheduled cancellation (`billing.manage`) */
        post: operations["resumeSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/invoices": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The payment history, newest first, at most 100 (`billing.view`)
         * @description Charges, failed attempts and credited months. ProMarket issues no tax documents (docs/53 section 5): `documentNumber` and `documentUrl` are the provider's document, when it has one.
         */
        get: operations["listInvoices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/billing/checkouts/{checkoutId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                checkoutId: string;
            };
            cookie?: never;
        };
        /** One hosted-page payment and its status, for the page the owner returns to (`billing.view`) */
        get: operations["getCheckout"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/billing/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider: "fake" | "grow" | "payplus";
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A payment provider's event (no token: the provider's signature)
         * @description docs/28 section 6.2. Verified by the provider's adapter (the fake provider: `X-Fake-Signature`, HMAC-SHA256 of the body), stored once per provider event id and applied; a repeated event answers `duplicate` and changes nothing. 404 for a provider that is not enabled; 400 `billing.webhook_invalid` for a bad signature or body.
         */
        post: operations["receiveBillingWebhook"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/whatsapp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Meta's webhook registration (no token: the verify token)
         * @description docs/56 section 2.1. Answers `hub.challenge` as text when `hub.mode` is `subscribe` and `hub.verify_token` matches the environment's token; 403 otherwise; 404 where WhatsApp is not connected.
         */
        get: operations["verifyWhatsAppWebhook"];
        put?: never;
        /**
         * Meta's delivery statuses and replies (no token: the app secret's signature)
         * @description docs/56 section 2.1. `X-Hub-Signature-256` must be `sha256=` and the HMAC-SHA256 of the raw body under the app secret (401 `whatsapp.signature_invalid`). Statuses only move forward; a `failed` message hands the notice to push. A whole answer "STOP" or "הסר" withdraws the consent of that number. The body is never stored.
         */
        post: operations["receiveWhatsAppWebhook"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/fake-payments/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        /**
         * The fake provider's hosted page: what is being paid (development and tests only)
         * @description Decision D-4: until Grow or PayPlus is connected, the console's `/pay/fake/{token}` plays the provider's page. 404 when the fake provider is off or the token is unknown. No person's data.
         */
        get: operations["getFakeCheckout"];
        put?: never;
        /** Pay, decline or leave the fake page; the outcome arrives as the provider's signed webhook */
        post: operations["completeFakeCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every business's subscription, those that need attention first */
        get: operations["platformListSubscriptions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/billing/credits": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Grant a free month, used at the next renewal (the lead guarantee by hand, docs/53 section 4; audited) */
        post: operations["platformGrantCredit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/billing/simulate": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Fake provider only: make the renewal due now, or send a signed payment event
         * @description `renewal_due` ends whatever ends next (trial, period, retry or grace) now and runs the daily job for this business; `payment_succeeded` / `payment_failed` send the fake provider's webhook. 404 `billing.simulation_unavailable` with any other provider.
         */
        post: operations["platformSimulateBilling"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/billing/daily-job": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Run the daily billing job now (it is idempotent; the worker runs it every morning) */
        post: operations["platformRunBillingJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/billing/plan": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        /** Move a business to a plan version now, without a charge (audited with the reason) */
        put: operations["platformSetPlan"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/billing/payments": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Record a manual payment: the next month is paid (a trial moves to Pro, a canceled business starts again) */
        post: operations["platformRecordPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organizationId}/billing/overrides/{entitlementKey}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                entitlementKey: components["parameters"]["EntitlementKey"];
            };
            cookie?: never;
        };
        get?: never;
        /** Override one entitlement for one studio (audited) */
        put: operations["platformSetEntitlementOverride"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The caller's inquiries across businesses, latest conversation first ("My inquiries")
         * @description At most 100. `unread` counts the business's messages the customer has not read; `unreadConversations` drives the app's badge.
         */
        get: operations["listMyInquiries"];
        put?: never;
        /**
         * Send an inquiry to one business from its public page (signed-in customer)
         * @description docs/56 section 1, task M-5. The customer chooses one published business (P-2: no routing); the trade and the city must be ones the business offers. The description opens the chat; the business's owner, admins and staff get `inquiry.new` (inbox and push). On the first inquiry the customer becomes a person of the business, so the business sees their name and email (rule R-6). 400 `inquiry.trade_required`, `inquiry.city_required`, `inquiry.description_too_short` (under 10), `inquiry.description_too_long` (over 1500), `inquiry.urgency_invalid`, `inquiry.preferred_time_too_long`, `inquiry.neighbourhood_too_long` (over 80), `inquiry.trade_not_offered`, `inquiry.city_not_served`, `inquiry.own_business`; 404 `business.not_found`; 429 `inquiry.daily_limit` (5 a day), `inquiry.business_limit` (2 a week to one business) or `rate_limited` (20 an hour from one address). Audit `inquiry.created` with the trade, city and urgency only.
         */
        post: operations["createInquiry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        /**
         * One of the caller's inquiries with its messages
         * @description Another customer's inquiry is 404 `inquiry.not_found`, like one that does not exist.
         */
        get: operations["getMyInquiry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Write to the business in the inquiry's chat
         * @description 400 `message.body_required`, `message.body_too_long` (over 2000); 404 `inquiry.not_found`; 409 `inquiry.closed`; 429 `rate_limited` (120 messages an hour per account). The staff get `inquiry.message` for the first message they have not read yet. Photos (task INQ-2, docs/56 section 1.2): `mediaIds` names up to `maxPhotosPerMessage` (default 5) finished uploads of the caller for this inquiry (`startMyInquiryPhotoUpload`, then the file to storage, then `finalizeMyInquiryPhotoUpload`), each sent once; each photo becomes its own message, in order, and the text goes on the last one (text is then optional). The answer is the last message written. 400 `message.too_many_photos`, `message.photo_invalid` (not ready, not the caller's, not this inquiry's, or already sent).
         */
        post: operations["sendMyInquiryMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/photos": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A photo for the inquiry's chat: an upload ticket
         * @description Task INQ-2, docs/56 section 1.2. The media pipeline of docs/33 section 6 with purpose `inquiry_photo`, owned by the inquiry inside the business's tenant: POST the file to `uploadForm` (every field as given, the file last as `file`; storage refuses another type or over 8 MB), then `finalizeMyInquiryPhotoUpload`. The inquiry must take messages (409 `inquiry.closed`). 400 `media.type` (JPEG, PNG or WebP), `media.empty`, `media.too_large`, `inquiry.too_many_photos` (30 per side per inquiry, unsent uploads included); 404 `inquiry.not_found`; 429 `rate_limited` (20 uploads an hour per uploader); 503 `media.unavailable`.
         */
        post: operations["startMyInquiryPhotoUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/photos/{mediaId}/finalize": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
                mediaId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Finish a chat photo: checked by its bytes and re-encoded
         * @description The API reads the upload back, accepts JPEG, PNG or WebP by their magic bytes only, and writes it again as WebP at two sizes, which drops EXIF, location and anything else the file carried. The photo is then ready to send (`mediaIds` of a message) by the same uploader, once; an unsent photo is removed after a day. 400 `media.not_an_image`, `media.empty`; 404 `media.not_found` (not this uploader's, not this inquiry's) or `inquiry.not_found`; 409 `media.not_uploaded`, `media.not_pending`; 503 `media.unavailable`. Audit `media.uploaded`.
         */
        post: operations["finalizeMyInquiryPhotoUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/read": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The customer has read the conversation up to now */
        post: operations["markMyInquiryRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/close": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The customer closes the inquiry (no more messages until the business reopens it)
         * @description Closing a closed inquiry changes nothing. Audit `inquiry.status.changed`.
         */
        post: operations["closeMyInquiry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/review-link": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The review link of the caller's inquiry, when one waits
         * @description docs/55 section 3.1. The Worker's daily run issues one link per inquiry, bound to the customer's account; this returns a fresh token for it (the one before stops working) for the app to open `/r#<token>`. 404 `inquiry.not_found` or `review_request.not_found` (none waits, it was used or it expired). `Cache-Control: no-store`.
         */
        post: operations["openMyInquiryReviewLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * The business's inquiries, latest conversation first (`inquiries.manage`)
         * @description At most 100, optionally of one status. `unreadConversations` and `newCount` count the whole inbox, for the console's badges. 400 `inquiry.status_invalid`.
         */
        get: operations["listBusinessInquiries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        /** One inquiry with its messages and the customer's contact (`inquiries.manage`) */
        get: operations["getBusinessInquiry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Answer the customer (`inquiries.manage`)
         * @description The first answer moves a `new` inquiry to `contacted` and records the reply time. The customer gets `inquiry.reply` for the first answer they have not read yet. 400 `message.body_required`, `message.body_too_long`; 409 `inquiry.closed`; 429 `rate_limited` (120 an hour per account). Any answer also lifts rule R-7's pause (docs/56 section 1.3; audit `business.resumed` with `by: reply`). Photos (task INQ-2, docs/56 section 1.2): `mediaIds` names up to `maxPhotosPerMessage` (default 5) finished uploads of the caller for this inquiry (`startBusinessInquiryPhotoUpload`, then the file to storage, then `finalizeBusinessInquiryPhotoUpload`), each sent once; each photo becomes its own message, in order, and the text goes on the last one (text is then optional). The answer is the last message written. 400 `message.too_many_photos`, `message.photo_invalid` (not ready, not the caller's, not this inquiry's, or already sent).
         */
        post: operations["sendBusinessInquiryMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/photos": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A photo for the inquiry's chat: an upload ticket (`inquiries.manage`)
         * @description Task INQ-2, docs/56 section 1.2. The media pipeline of docs/33 section 6 with purpose `inquiry_photo`, owned by the inquiry inside the business's tenant: POST the file to `uploadForm` (every field as given, the file last as `file`; storage refuses another type or over 8 MB), then `finalizeBusinessInquiryPhotoUpload`. The inquiry must take messages (409 `inquiry.closed`). 400 `media.type` (JPEG, PNG or WebP), `media.empty`, `media.too_large`, `inquiry.too_many_photos` (30 per side per inquiry, unsent uploads included); 404 `inquiry.not_found`; 429 `rate_limited` (20 uploads an hour per uploader); 503 `media.unavailable`.
         */
        post: operations["startBusinessInquiryPhotoUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/photos/{mediaId}/finalize": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
                mediaId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Finish a chat photo: checked by its bytes and re-encoded (`inquiries.manage`)
         * @description The API reads the upload back, accepts JPEG, PNG or WebP by their magic bytes only, and writes it again as WebP at two sizes, which drops EXIF, location and anything else the file carried. The photo is then ready to send (`mediaIds` of a message) by the same uploader, once; an unsent photo is removed after a day. 400 `media.not_an_image`, `media.empty`; 404 `media.not_found` (not this uploader's, not this inquiry's) or `inquiry.not_found`; 409 `media.not_uploaded`, `media.not_pending`; 503 `media.unavailable`. Audit `media.uploaded`.
         */
        post: operations["finalizeBusinessInquiryPhotoUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/read": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The business has read the conversation up to now (`inquiries.manage`) */
        post: operations["markBusinessInquiryRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/status": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Mark the inquiry contacted, quoted, won, lost or closed (`inquiries.manage`)
         * @description `won` records when the job was done (docs/51 journey 2.1 step 7); any status but `closed` reopens a closed inquiry. 400 `inquiry.status_invalid`. Audit `inquiry.status.changed` with the two statuses.
         */
        put: operations["setBusinessInquiryStatus"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/businesses/{slug}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A published business's rating and published reviews, newest first (anyone)
         * @description docs/55 section 4, task M-8. The writer is a first name and an initial only, null for a former customer; `invited` marks a review from a review request ("invited by the business"). Held and hidden reviews are not listed and do not count in `rating`. An unknown or unpublished business is 404 `business.not_found`. `Cache-Control: public, max-age=60`. 429 `rate_limited` above 120 requests a minute from one address.
         */
        get: operations["listPublicBusinessReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/review-links/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * What a review link opens on, before signing in (anyone)
         * @description The token is the fragment of `<client app>/r#<token>` (docs/55 section 3). 404 `review_request.not_found`; 410 `review_request.used` or `review_request.expired` (30 days). `needsPhone` is true for a link the business sent to a phone: the customer types that phone when writing. 429 `rate_limited` above 120 requests a minute from one address.
         */
        post: operations["previewReviewLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Write a review from a review link (signed-in customer)
         * @description Rules R-3 and R-4 (docs/51): only through a review link, which is single use; a phone link only with the phone it was sent to (403 `review_request.phone_mismatch`), an inquiry link only by its customer's account (403 `review_request.wrong_account`). Where phone sign-in is on (the preview's `needsVerifiedPhone`), only the account's phone verified by a code counts and `phone` is ignored; an account without one gets 403 `review_request.phone_unverified` and verifies it with `POST /me/phone` (docs/55 section 8, 2026-12-25). One review per customer per business per 90 days (409 `review.too_soon`). A member of the business's team cannot review it (403 `review.own_business`). The account needs a name (400 `review.name_required`; set it with `PATCH /me`). 400 `review.score_invalid` (each 1 to 5), `review.text_too_long` (over 2000), `phone.invalid`; 404 `review_request.not_found`; 410 `review_request.used` or `review_request.expired`; 429 above 10 reviews and reports an hour; 503 `review_request.unavailable` when the environment has no phone-hash pepper. Audit `review.published` without the text.
         */
        post: operations["writeReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/businesses/{slug}/reviews/{reviewId}/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report a published review (signed-in customer)
         * @description docs/55 section 6. 400 `review.reason_invalid`, `review.note_too_long` (over 500); 404 `review.not_found`; 409 `review.already_reported` while this account's report is open. A report for `personal_data` holds the review (hidden) until an operator decides; any other reason leaves it visible.
         */
        post: operations["reportReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The business's reviews in every state, newest first, with its rating (`marketplace.reviews.reply`) */
        get: operations["listBusinessReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/reviews/{reviewId}/reply": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                reviewId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reply once, publicly (`marketplace.reviews.reply`)
         * @description Rule R-5: one reply, never edited; the review itself cannot be changed or deleted. 400 `review.reply_required`, `review.reply_too_long` (over 1000); 404 `review.not_found`; 409 `review.already_replied`. Audit `review.replied` without the text.
         */
        post: operations["replyToReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/reviews/{reviewId}/reports": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                reviewId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report a review to the operators (`marketplace.reviews.reply`)
         * @description docs/55 section 6: operators decide within 3 days; the review stays visible meanwhile unless the reason is `personal_data`. 400 `review.reason_invalid`, `review.note_too_long`; 404 `review.not_found`; 409 `review.already_reported` (one open report from the business) or `review.already_hidden`.
         */
        post: operations["reportBusinessReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/review-requests": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The review requests sent, newest first, with the 30-day count (`marketplace.reviews.reply`) */
        get: operations["listReviewRequests"];
        put?: never;
        /**
         * Make a review link for a past customer's phone (`marketplace.reviews.reply`)
         * @description docs/55 section 3.2. The link `<client app>/r#<token>` is returned once and lives 30 days; the console shares it by WhatsApp, SMS or copy from the professional's own phone (no message is sent by ProMarket until the WhatsApp channel, M-7). The phone is kept only as a hash keyed by a server secret (SSM `/promarket/<env>/review-phone-pepper`) and the business, and its last four digits. 400 `phone.invalid` (an Israeli number), `review_request.label_too_long` (over 40); 409 `review_request.already_open` or `review_request.recently_reviewed` (90 days); 429 `review_request.limit_reached` (20 in 30 days); 503 `review_request.unavailable` when the environment has no pepper.
         */
        post: operations["createReviewRequest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/verification": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The business's verification state; numbers on file are masked (`marketplace.page.edit`) */
        get: operations["getBusinessVerification"];
        put?: never;
        /**
         * Submit the registration number and, for a licensed trade, the licence number (`marketplace.page.edit`)
         * @description docs/55 section 5. The numbers are encrypted in the application and sent to the operators' queue; the status goes back to `pending`. 400 `verification.registration_required`, `verification.registration_invalid` (8 or 9 digits), `verification.licence_invalid` (4 to 12 digits), `verification.licence_required`; 409 `verification.already_approved` or `verification.already_suspended`; 503 `verification.key_unavailable`.
         */
        post: operations["submitBusinessVerification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/verifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The verification queue, oldest submission first (operator)
         * @description `status` defaults to `pending`, which lists only businesses that submitted their numbers. No numbers here; open one case to read them. 400 `verification.status_invalid`.
         */
        get: operations["platformListVerifications"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/verifications/{organizationId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * One business's numbers in full, to check against the registries (operator, audited)
         * @description Audit `business.verification.viewed_by_operator`. `Cache-Control: no-store`. 503 `verification.key_unavailable`.
         */
        get: operations["platformGetVerification"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/verifications/{organizationId}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Approve, reject or suspend a business (operator, audited)
         * @description `approve` needs the numbers its trades require (409 `verification.incomplete`); `reject` and `suspend` need a reason of 5 to 500 characters (400 `reason.length`), which the owner sees. Rule R-1's listing is recomputed at once: a suspended or rejected business leaves the directory. Audit `business.verification.<status>`.
         */
        post: operations["platformDecideVerification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/review-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reviews with an open report, oldest report first (operator)
         * @description docs/55 section 6; operators decide within 3 days.
         */
        get: operations["platformListReportedReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/reviews/{reviewId}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Keep a review published or hide it; closes its open reports (operator, audited)
         * @description 400 `moderation.decision_invalid`; 404 `review.not_found`. Audit `review.moderated` without the text.
         */
        post: operations["platformModerateReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/inquiries/{inquiryId}/complaints": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report a problem with a job to a business the customer contacted ("דיווח על בעיה")
         * @description Task TRUST-1, docs/55 section 9. A light dispute handling, not a mediation service: the business's owners and admins get `complaint.new`, the owner may answer once, and the operator closes it with an outcome and a note the customer sees. The customer's photos are finished uploads for this inquiry (`startMyInquiryPhotoUpload`), up to 5, not attached to another complaint. Working response times are stored with the complaint (`businessDueAt`, 3 working days; `decisionDueAt`, 7 working days; Sunday to Thursday). A business is not penalised automatically. 400 `complaint.category_invalid`, `complaint.description_too_short` (under 10), `complaint.description_too_long` (over 1500), `complaint.too_many_photos`, `complaint.photo_invalid`; 404 `inquiry.not_found`; 409 `complaint.already_open` (one open complaint per inquiry), `complaint.too_many_open` (5 open at a time); 429 `complaint.rate_limited` (3 a day) or `rate_limited` (10 tries an hour). Audit `complaint.created` with the category and the number of photos only.
         */
        post: operations["createComplaint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/complaints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The caller's reports, newest first, optionally of one inquiry */
        get: operations["listMyComplaints"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/complaints/{complaintId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        /** One of the caller's reports, with the business's answer and the outcome */
        get: operations["getMyComplaint"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/complaints": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The reports about the business, newest first (`inquiries.manage`) */
        get: operations["listBusinessComplaints"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/complaints/{complaintId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        /** One report about the business (`inquiries.manage`) */
        get: operations["getBusinessComplaint"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/complaints/{complaintId}/answer": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The owner's one answer to a report (`marketplace.page.edit`)
         * @description Task TRUST-1. The customer gets `complaint.answered`. 400 `complaint.answer_required`, `complaint.answer_too_long` (over 1500); 404 `complaint.not_found`; 409 `complaint.already_answered` or `complaint.closed`. Audit `complaint.answered` without the words.
         */
        post: operations["answerComplaint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organizationId}/business/licences": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /** The business's licensed trades and the licence on file for each; numbers masked (`marketplace.page.edit`) */
        get: operations["listBusinessLicences"];
        put?: never;
        /**
         * Submit a trade licence for the operator's check (`marketplace.page.edit`)
         * @description Task TRUST-1, docs/55 section 10. One licence per licensed trade of the business; submitting again replaces it and sets it back to `pending` (the badge goes until approved). The number is encrypted in the application. The photo is an upload with purpose `licence_photo` and the business's id as owner (`startMediaUpload`), private to the owner and the operator. 400 `licence.trade_required`, `licence.trade_invalid`, `licence.type_invalid`, `licence.number_required`, `licence.number_invalid`, `licence.holder_invalid`, `licence.expiry_required`, `licence.expired`, `licence.expiry_too_far`, `licence.photo_invalid`; 409 `licence.already_approved` (a renewal is accepted 60 days before the end); 503 `verification.key_unavailable`. Audit `business.licence.submitted` without the number.
         */
        post: operations["submitBusinessLicence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/complaints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The complaints queue, oldest first (operator)
         * @description Task TRUST-1. `status` defaults to `open`. Each item carries the business's open and total complaint counts (recorded for the operator; nothing happens to a business automatically). The operator does not read the chat.
         */
        get: operations["platformListComplaints"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/complaints/{complaintId}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Close a complaint with an outcome and a note the customer sees (operator, audited)
         * @description Outcomes: `resolved`, `unfounded`, `referred` (handed to another body), `warning` (recorded for the business), `suspension` (also suspends the business: it leaves the directory at once). The customer gets `complaint.closed` and the owners `complaint.decided`. 400 `complaint.outcome_invalid`, `complaint.note_length` (5 to 500); 404 `complaint.not_found`; 409 `complaint.closed`. Audit `complaint.closed` with the outcome only.
         */
        post: operations["platformDecideComplaint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/verifications/{organizationId}/licences": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        /**
         * A business's licences in full, with each trade's manual-check hint (operator, audited)
         * @description Task TRUST-1. The number is decrypted; reading is audited (`business.licence.viewed_by_operator`). No paid service is called: `checkUrl` and `checkHint` tell the operator where to check by hand.
         */
        get: operations["platformGetLicences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/marketplace/verifications/{organizationId}/licences/{licenceId}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                licenceId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Approve or reject a licence (operator, audited)
         * @description Approved and not past its expiry date, the licence gives the "מורשה" badge; rule R-1 and the directory row follow in the same transaction. A rejection needs a reason the owner sees. The owners get `business.licence_decided`. 400 `licence.decision_invalid`, `reason.length`; 404 `licence.not_found`; 409 `licence.not_pending`, `licence.expired`.
         */
        post: operations["platformDecideLicence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        PhoneCodeRequest: {
            /** @example 050-2345678 */
            phone: string;
        };
        PhoneChallenge: {
            /** Format: uuid */
            challengeId: string;
            /** @example 050-***-4567 */
            maskedPhone: string;
            /** @description `whatsapp`; `local` in local development (the code is in the API's log). */
            channel: string;
            /** Format: date-time */
            expiresAt: string;
            resendAfterSeconds: number;
            /** @example 6 */
            codeLength: number;
        };
        PhoneVerifyRequest: {
            /** Format: uuid */
            challengeId: string;
            code: string;
        };
        PhoneRefreshRequest: {
            refreshToken: string;
        };
        PhoneSession: {
            accessToken: string;
            refreshToken: string;
            /** @description Seconds the access token lives. */
            expiresIn: number;
            /** @enum {string} */
            tokenType: "Bearer";
            accountCreated: boolean;
        };
        Problem: {
            type: string;
            title: string;
            status: number;
            /**
             * @description Stable machine-readable code, e.g. `membership.not_found`.
             * @example organization.not_found
             */
            code: string;
            detail?: string;
            correlationId: string;
            errors?: {
                field: string;
                code: string;
                message?: string;
            }[];
            /**
             * Format: date
             * @description On `booking.no_valid_pass` only, when the person's membership is frozen on that day (docs/29 section 16.4).
             */
            frozenUntil?: string;
            /** @description On `account.sole_owner` only, the studios where the caller is the only owner (docs/32 section 9). */
            organizationIds?: string[];
            /**
             * Format: date-time
             * @description On `organization.suspended_too_recently` only, when the studio can be removed (docs/32 section 10).
             */
            deletableFrom?: string;
        };
        Health: {
            /** @example healthy */
            status: string;
            environment: string;
            version: string;
            /** Format: date-time */
            timestamp: string;
            correlationId: string;
        };
        /** @enum {string} */
        Role: "owner" | "admin" | "staff" | "client";
        /** @enum {string} */
        MembershipStatus: "invited" | "active" | "suspended" | "removed";
        /** @enum {string} */
        OrganizationStatus: "active" | "suspended";
        /** @enum {string} */
        InvitationStatus: "pending" | "accepted" | "revoked" | "expired";
        /** @enum {string} */
        InvitableRole: "admin" | "staff" | "client";
        Me: {
            /** Format: uuid */
            id: string;
            /**
             * Format: email
             * @description Null for an account made by phone sign-in until the person adds an email.
             */
            email: string | null;
            emailVerified: boolean;
            /** @description The verified sign-in phone in E.164 (`+972502345678`), or null. */
            phone?: string | null;
            phoneVerified?: boolean;
            displayName?: string | null;
            /** @example he-IL */
            locale: string;
            /** @enum {string} */
            status: "active" | "disabled";
            memberships: components["schemas"]["MyMembership"][];
        };
        AccountNotificationPreferences: {
            /** @description Push when a business answers one of the customer's inquiries. */
            inquiryRepliesPush: boolean;
            /** @description Push when a business asks for a review. */
            reviewRequestsPush: boolean;
            /** @description The ETag value to send in If-Match; "0" until the first save. */
            version: string;
        };
        AccountNotificationPreferencesInput: {
            inquiryRepliesPush: boolean;
            reviewRequestsPush: boolean;
        };
        WhatsAppConsent: {
            /** @description This environment sends WhatsApp notifications. */
            available: boolean;
            /** @description Opted in for the account's currently verified phone. */
            granted: boolean;
            phoneVerified: boolean;
            /** @description The verified phone, masked (050-***-4567). */
            phone: string | null;
            /** Format: date-time */
            grantedAt: string | null;
            /** @description The version of the consent wording shown. */
            textVersion: string;
        };
        WhatsAppConsentInput: {
            granted: boolean;
            /** @enum {string} */
            source: "customer_settings" | "console_settings";
        };
        WhatsAppWebhookAck: {
            /** @enum {string} */
            result: "received";
        };
        /** @description One studio the caller belongs to, for the studio switcher. */
        MyMembership: {
            /** Format: uuid */
            membershipId: string;
            /**
             * @deprecated
             * @description Phase 1 field, kept one release. Read `roles` and `permissions` instead.
             */
            role: components["schemas"]["Role"];
            roles: components["schemas"]["RoleSummary"][];
            /** @description The union of the permissions of the caller's live roles in this studio. */
            permissions: components["schemas"]["PermissionKey"][];
            pendingOwnershipTransfer?: components["schemas"]["PendingOwnershipTransfer"] | null;
            status: components["schemas"]["MembershipStatus"];
            /** @description The studio's subscription state (docs/28), for banners and restricted mode. */
            subscriptionState?: components["schemas"]["SubscriptionState"] | null;
            /** @description The studio's entitlements (docs/28), to hide or upsell features. */
            entitlements?: components["schemas"]["Entitlements"] | null;
            organization: {
                /** Format: uuid */
                id: string;
                slug: string;
                displayName: string;
                status: components["schemas"]["OrganizationStatus"];
                /**
                 * @description The studio's IANA time zone, the same as `Organization.timeZone`, so an app can show the studio's clock without reading the studio first. Missing from older APIs: read the studio then.
                 * @example Asia/Jerusalem
                 */
                timeZone?: string;
            };
        };
        UpdateMeRequest: {
            displayName?: string;
            /** @enum {string} */
            locale?: "he-IL" | "en-US";
        };
        /**
         * @description Lowercase Latin letters, digits and hyphens, 3 to 40 characters.
         * @example studio-neshima
         */
        Slug: string;
        Organization: {
            /** Format: uuid */
            id: string;
            slug: components["schemas"]["Slug"];
            /** @example סטודיו נשימה */
            displayName: string;
            status: components["schemas"]["OrganizationStatus"];
            /** @example IL */
            countryCode: string;
            /** @example he-IL */
            defaultLocale: string;
            /** @example Asia/Jerusalem */
            timeZone: string;
            /** @example ILS */
            currencyCode: string;
            joinLinkEnabled: boolean;
            /** Format: date-time */
            createdAt: string;
            /** @description Send back in `If-Match` when updating. */
            version: string;
        };
        CreateOrganizationRequest: {
            displayName: string;
            slug: components["schemas"]["Slug"];
            /** @default Asia/Jerusalem */
            timeZone: string;
            /** @default he-IL */
            defaultLocale: string;
        };
        UpdateOrganizationRequest: {
            displayName?: string;
            timeZone?: string;
            defaultLocale?: string;
        };
        Member: {
            /**
             * Format: uuid
             * @description The membership id.
             */
            id: string;
            /** Format: uuid */
            userAccountId: string;
            /** @description The member's sign-in email. Empty for a removed or suspended member: the studio keeps their name but no longer reads their address (#631, migration 0042). */
            email: string;
            displayName?: string | null;
            /**
             * @deprecated
             * @description Phase 1 field, kept one release. Read `roles` instead.
             */
            role: components["schemas"]["Role"];
            roles: components["schemas"]["RoleSummary"][];
            /** Format: uuid */
            personId?: string | null;
            status: components["schemas"]["MembershipStatus"];
            /** Format: date-time */
            joinedAt: string;
            version: string;
        };
        MemberPage: {
            items: components["schemas"]["Member"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        UpdateMemberRequest: {
            role?: components["schemas"]["InvitableRole"];
            /** @enum {string} */
            status?: "active" | "suspended";
        };
        CreateInvitationRequest: {
            /** Format: email */
            email: string;
            role: components["schemas"]["InvitableRole"];
        };
        Invitation: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            role: components["schemas"]["InvitableRole"];
            status: components["schemas"]["InvitationStatus"];
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            createdAt: string;
            invitedBy?: {
                /** Format: uuid */
                membershipId: string;
                displayName?: string | null;
            };
        };
        CreatedInvitation: components["schemas"]["Invitation"] & {
            /**
             * Format: uri
             * @description Shown once, as `https://<app>/invite#<token>`. The token is in the fragment, which browsers never
             *     send to a server; the app reads it and sends it in the body of preview and accept.
             */
            link: string;
        };
        InvitationPage: {
            items: components["schemas"]["Invitation"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        TokenRequest: {
            token: string;
        };
        InvitationPreview: {
            organization: {
                /** Format: uuid */
                id: string;
                displayName: string;
            };
            role: components["schemas"]["InvitableRole"];
            invitedByDisplayName?: string | null;
            /** Format: date-time */
            expiresAt: string;
        };
        JoinCodeRequest: {
            code: string;
        };
        JoinPreview: {
            organization: {
                /** Format: uuid */
                id: string;
                displayName: string;
            };
        };
        JoinLink: {
            /**
             * Format: uri
             * @description `https://<client app>/join#<code>`. The code is in the fragment; the app sends it in the body of
             *     join preview and join.
             */
            link: string;
            /** Format: date-time */
            createdAt: string;
        };
        AuditEvent: {
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            occurredAt: string;
            /** @enum {string} */
            actorType: "user" | "operator" | "system";
            actorDisplayName?: string | null;
            /** @example membership.role_changed */
            action: string;
            /** @example membership */
            targetType: string;
            /** Format: uuid */
            targetId?: string | null;
            data?: {
                [key: string]: unknown;
            };
        };
        AuditEventPage: {
            items: components["schemas"]["AuditEvent"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        PlatformOrganization: {
            /** Format: uuid */
            id: string;
            slug: string;
            displayName: string;
            status: components["schemas"]["OrganizationStatus"];
            /** Format: date-time */
            createdAt: string;
            owner: {
                /** Format: uuid */
                userAccountId: string;
                /** Format: email */
                email: string;
                displayName?: string | null;
            };
            memberCounts: {
                owner: number;
                admin: number;
                staff: number;
                client: number;
            };
        };
        PlatformOrganizationPage: {
            items: components["schemas"]["PlatformOrganization"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        ReasonRequest: {
            reason: string;
        };
        PlatformStats: {
            activeOrganizations: number;
            suspendedOrganizations: number;
            accounts: number;
            activeMemberships: number;
            /**
             * @description Active studios at which the owner is alerted to move to hourly backups (ADR-0021).
             * @example 10
             */
            hourlyBackupThreshold: number;
        };
        /**
         * @description A stable key from the permission catalog (docs/27 section 3.1). New keys can appear in later phases, so
         *     clients must ignore keys they do not know.
         * @example members.view
         * @example people.manage
         */
        PermissionKey: string;
        RoleSummary: {
            /** Format: uuid */
            id: string;
            /** @example admin */
            key: string;
            /** @example מנהל */
            displayName: string;
            isSystem: boolean;
        };
        RoleDetail: components["schemas"]["RoleSummary"] & {
            permissions: components["schemas"]["PermissionKey"][];
        };
        RoleList: {
            items: components["schemas"]["RoleDetail"][];
        };
        Permission: {
            key: components["schemas"]["PermissionKey"];
            description: string;
        };
        PermissionList: {
            items: components["schemas"]["Permission"][];
        };
        SetMemberRolesRequest: {
            roleIds: string[];
        };
        /** @enum {string} */
        OwnershipTransferStatus: "pending" | "accepted" | "declined" | "cancelled" | "expired";
        OwnershipTransfer: {
            /** Format: uuid */
            id: string;
            status: components["schemas"]["OwnershipTransferStatus"];
            from: components["schemas"]["MemberRef"];
            to: components["schemas"]["MemberRef"];
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            createdAt: string;
        };
        /** @description Shown on the membership of the owner who offered the studio and of the admin who can accept it. */
        PendingOwnershipTransfer: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            direction: "outgoing" | "incoming";
            /** Format: date-time */
            expiresAt: string;
        };
        MemberRef: {
            /** Format: uuid */
            membershipId: string;
            displayName?: string | null;
        };
        StartOwnershipTransferRequest: {
            /** Format: uuid */
            toMembershipId: string;
        };
        ForceOwnerTransferRequest: {
            /** Format: uuid */
            toMembershipId: string;
            reason: string;
            /** @description Support ticket reference. */
            ticket: string;
        };
        /** @enum {string} */
        PersonStatus: "active" | "archived" | "anonymized" | "merged";
        /**
         * @description `organization_created` is the owner who opened the studio.
         * @enum {string}
         */
        PersonSource: "organization_created" | "join_link" | "invitation" | "staff_created" | "import";
        Person: {
            /**
             * Format: uri
             * @description The person's picture, a presigned link (docs/33 section 6).
             */
            avatarUrl?: string | null;
            /** Format: uuid */
            id: string;
            /** @example נועה לוי */
            displayName: string;
            givenName?: string | null;
            familyName?: string | null;
            /** Format: date */
            birthDate?: string | null;
            status: components["schemas"]["PersonStatus"];
            source: components["schemas"]["PersonSource"];
            hasLogin: boolean;
            /** Format: uuid */
            membershipId?: string | null;
            /** Format: email */
            primaryEmail?: string | null;
            /**
             * @description E.164
             * @example +972502345678
             */
            primaryPhone?: string | null;
            /** Format: uuid */
            mergedIntoId?: string | null;
            /** @description The person's tags, by name (docs/34 section 7). */
            tags?: components["schemas"]["PersonTag"][];
            /** Format: date-time */
            createdAt: string;
            /** @description Send back in `If-Match` when updating. */
            version: string;
        };
        PersonDetail: components["schemas"]["Person"] & {
            contactPoints: components["schemas"]["ContactPoint"][];
            /** @description The current state per purpose and channel (the latest row of each). */
            consents: components["schemas"]["Consent"][];
            relationships: components["schemas"]["Relationship"][];
        };
        PersonPage: {
            items: components["schemas"]["Person"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        /** @description At least one of `email` or `phone` is required (P-6). */
        CreatePersonRequest: {
            displayName: string;
            givenName?: string;
            familyName?: string;
            /** Format: date */
            birthDate?: string;
            /** Format: email */
            email?: string;
            /** @example 050-2345678 */
            phone?: string;
        };
        UpdatePersonRequest: {
            displayName?: string;
            givenName?: string | null;
            familyName?: string | null;
            /** Format: date */
            birthDate?: string | null;
            /** @enum {string} */
            status?: "active" | "archived";
        };
        UpdateMyProfileRequest: {
            displayName?: string;
            givenName?: string | null;
            familyName?: string | null;
            /** Format: date */
            birthDate?: string | null;
        };
        /** @enum {string} */
        ContactPointType: "email" | "phone";
        ContactPoint: {
            /** Format: uuid */
            id: string;
            type: components["schemas"]["ContactPointType"];
            /** @description Email in lowercase, phone in E.164. */
            value: string;
            isPrimary: boolean;
            /** @description The login's email; changes only with the account. */
            verified: boolean;
            version: string;
        };
        CreateContactPointRequest: {
            type: components["schemas"]["ContactPointType"];
            value: string;
            /** @default false */
            isPrimary: boolean;
        };
        UpdateContactPointRequest: {
            value?: string;
            /**
             * @description Makes this the primary of its type.
             * @constant
             */
            isPrimary?: true;
        };
        /** @enum {string} */
        ConsentPurpose: "marketing" | "reminders";
        /** @enum {string} */
        ConsentChannel: "email" | "push" | "whatsapp";
        Consent: {
            /** Format: uuid */
            id: string;
            purpose: components["schemas"]["ConsentPurpose"];
            channel: components["schemas"]["ConsentChannel"];
            /** @enum {string} */
            state: "granted" | "withdrawn";
            /** @enum {string} */
            method: "self" | "staff_on_behalf" | "import";
            /** @description The version of the consent text the person agreed to. */
            textVersion: string;
            recordedBy?: components["schemas"]["MemberRef"];
            /** Format: date-time */
            occurredAt: string;
        };
        ConsentList: {
            items: components["schemas"]["Consent"][];
        };
        RecordConsentRequest: {
            purpose: components["schemas"]["ConsentPurpose"];
            channel: components["schemas"]["ConsentChannel"];
            /** @enum {string} */
            state: "granted" | "withdrawn";
            /** @example marketing-he-2026-10 */
            textVersion: string;
        };
        /** @enum {string} */
        RelationshipType: "guardian_of" | "emergency_contact_for";
        Relationship: {
            /** Format: uuid */
            id: string;
            type: components["schemas"]["RelationshipType"];
            /** Format: uuid */
            fromPersonId: string;
            /** Format: uuid */
            toPersonId: string;
            /** @description The name of the person on the other side. */
            otherDisplayName: string;
            /** Format: date-time */
            createdAt: string;
        };
        /** @description `{personId}` in the path is the `from` side: the guardian, or the emergency contact. */
        CreateRelationshipRequest: {
            type: components["schemas"]["RelationshipType"];
            /** Format: uuid */
            toPersonId: string;
        };
        InvitePersonRequest: {
            /**
             * Format: email
             * @description Where the person will sign in; added as a contact if new.
             */
            email: string;
        };
        PersonExport: {
            /** Format: date-time */
            exportedAt: string;
            organization?: {
                /** Format: uuid */
                id: string;
                displayName: string;
            };
            person: components["schemas"]["PersonDetail"];
            consentHistory: components["schemas"]["Consent"][];
            /** @description The names of the person's tags (docs/34 section 9). */
            tags?: string[];
            /** @description Staff notes on the person, oldest first, the author by role only (docs/34 section 9). */
            notes?: components["schemas"]["ExportNote"][];
        };
        /** @description docs/34 section 4. Cells are sent as the file has them, trimmed; the API validates and normalizes. */
        ImportPeopleRequest: {
            /** @description True checks every row and writes nothing. */
            dryRun: boolean;
            /**
             * Format: uuid
             * @description Every person the import creates gets this tag (I-8). It must be one of the studio's tags (404 `tag.not_found`).
             */
            tagId?: string | null;
            rows: components["schemas"]["ImportRow"][];
        };
        ImportRow: {
            /** @description The row's line in the file, echoed in the result. */
            line: number;
            /** @description Empty means given and family names joined. */
            displayName?: string | null;
            givenName?: string | null;
            familyName?: string | null;
            /** @description Israeli local or with a country code, as `createPerson` reads it. */
            phone?: string | null;
            email?: string | null;
            /** @description `dd/mm/yyyy` (or `d/m/yyyy`), `d.m.yyyy` or `yyyy-mm-dd`, as the file has it. */
            birthDate?: string | null;
        };
        ImportPeopleResult: {
            dryRun: boolean;
            /**
             * Format: uuid
             * @description Null on a dry run; the id in the `people.imported` audit entry.
             */
            importId?: string | null;
            totals: components["schemas"]["ImportTotals"];
            /** @description One outcome per row, in the order sent. */
            rows: components["schemas"]["ImportRowResult"][];
        };
        ImportTotals: {
            rows: number;
            /** @description Rows that would be created (dry run) or were created. */
            valid: number;
            /** @description Zero on a dry run. */
            created: number;
            exists: number;
            duplicateInFile: number;
            invalid: number;
        };
        ImportRowResult: {
            line: number;
            /** @enum {string} */
            outcome: "valid" | "created" | "exists" | "duplicate_in_file" | "invalid";
            /**
             * Format: uuid
             * @description The created person (`created`) or the one already in the studio (`exists`).
             */
            personId?: string | null;
            /** @description `duplicate_in_file`: the earlier line. */
            duplicateOfLine?: number | null;
            /** @description `valid` or `created`, but another person has the same name and birth date: flagged for the duplicates page, not merged. */
            possibleDuplicate?: boolean;
            /**
             * @description `invalid`: the field at fault (`contact` when there is neither phone nor email).
             * @enum {string|null}
             */
            field?: "display_name" | "phone" | "email" | "birth_date" | "contact" | null;
            /** @description `invalid`: `required`, `too_long`, `phone.invalid`, `email.invalid`, `birth_date.invalid` or `contact.required`. */
            code?: string | null;
        };
        SupportContact: {
            /** @description An email address or an https link; null when none is set, and then `kind` is null too. */
            contact: string | null;
            /**
             * @description `email` (open as `mailto:`) or `url` (open as a link); null with `contact`.
             * @enum {string|null}
             */
            kind: "email" | "url" | null;
        };
        Tag: {
            /** Format: uuid */
            id: string;
            /** @example ייבוא 17.10 */
            name: string;
            /** @description One of six tones the design system draws. */
            color: number;
            /** @description People who have the tag now. */
            peopleCount: number;
            /** Format: date-time */
            createdAt: string;
            version: string;
        };
        TagList: {
            items: components["schemas"]["Tag"][];
        };
        CreateTagRequest: {
            name: string;
            color: number;
        };
        UpdateTagRequest: {
            name?: string;
            color?: number;
        };
        PersonTag: {
            /** Format: uuid */
            id: string;
            name: string;
            color: number;
        };
        PersonTagList: {
            items: components["schemas"]["PersonTag"][];
        };
        PersonNote: {
            /** Format: uuid */
            id: string;
            body: string;
            /** Format: date-time */
            createdAt: string;
            /**
             * Format: uuid
             * @description Null once the author's membership is gone.
             */
            authorMembershipId?: string | null;
            /** @description The author's display name in this studio; null once their membership is gone. */
            authorName?: string | null;
            /** @description The author's system role when they wrote it: owner, admin or staff (a custom role shows as staff). */
            authorRole: string;
            /** @description The caller wrote it. */
            mine: boolean;
        };
        PersonNotePage: {
            items: components["schemas"]["PersonNote"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        CreatePersonNoteRequest: {
            body: string;
        };
        ExportNote: {
            body: string;
            /** Format: date-time */
            createdAt: string;
            /** @description The author by role, never by name (docs/34 section 9). */
            authorRole: string;
        };
        DuplicateCandidate: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            reason: "email" | "phone" | "name_birth_date";
            /** @enum {string} */
            status: "open" | "merged" | "not_duplicate";
            personA: components["schemas"]["Person"];
            personB: components["schemas"]["Person"];
            /** Format: date-time */
            createdAt: string;
            version: string;
        };
        DuplicateCandidatePage: {
            items: components["schemas"]["DuplicateCandidate"][];
            /** Format: uuid */
            nextBefore?: string | null;
        };
        ResolveDuplicateRequest: {
            /** @enum {string} */
            resolution: "merge" | "not_duplicate";
            /**
             * Format: uuid
             * @description Required when `resolution` is `merge`; one of the pair.
             */
            survivorPersonId?: string;
        };
        /**
         * @description A wall-clock time in the studio's time zone, `HH:MM`.
         * @example 17:30
         */
        LocalTime: string;
        /** @enum {string} */
        SessionStatus: "scheduled" | "cancelled";
        ShareLinkInput: {
            /** @enum {string} */
            channel: "member_card" | "referral";
            /**
             * Format: uuid
             * @description `member_card` only: the class the card is about.
             */
            sessionId?: string | null;
            /** @description SL-8 (SK4): show the caller's first name on the invite. Left out keeps it (default on). */
            showName?: boolean;
        };
        MyShareLink: {
            link: components["schemas"]["MarketingLink"] | null;
            reward: components["schemas"]["PublicLinkReward"] | null;
        };
        PublicPage: {
            /** @description Strangers see the page (M-7). */
            enabled: boolean;
            /** @description Anyone signed in may join from the page, no code (M-9). */
            openJoin: boolean;
            /**
             * Format: uuid
             * @description Granted once to a newcomer, to pay at the studio (M-8).
             */
            introProductId: string | null;
            /** @description Studio time; null means off (M-13). */
            suggestWeeklyAt: string | null;
            version: string;
            /** @description The studio's handle on member cards (M-15); null shows none. */
            instagramHandle: string | null;
            /**
             * Format: uuid
             * @description One pass of it per friend's first attended class (M-17); null means no reward.
             */
            referralRewardProductId: string | null;
            /** @description SL-4, SL-5: the products shown on the prices page, in this order. */
            listedProducts: components["schemas"]["ListedProduct"][];
        };
        ListedProduct: {
            /**
             * Format: uuid
             * @description An active product of this studio.
             */
            productId: string;
            /** @description An offer: granted once per person and studio (SL-4). */
            newcomersOnly: boolean;
            /**
             * Format: date
             * @description Its last listed day, in the studio's time zone.
             */
            publicUntil: string | null;
            blurb: string | null;
        };
        /** @description `enabled` and `openJoin` are required. Any other field left out keeps its value; sent as null, it is cleared. */
        PublicPageInput: {
            enabled: boolean;
            openJoin: boolean;
            /** Format: uuid */
            introProductId?: string | null;
            suggestWeeklyAt?: string | null;
            /** @description A handle, @handle or an instagram.com link; 400 `instagramHandle.invalid`. */
            instagramHandle?: string | null;
            /**
             * Format: uuid
             * @description 400 `referralRewardProductId.invalid` unless an active product of this studio.
             */
            referralRewardProductId?: string | null;
            /** @description SK2: when sent, replaces the listed set; the array order is the public order. 400 `listedProducts.invalid` for another studio's or an archived product, or one listed twice. Audit `public_page.updated` names `listedProducts`. */
            listedProducts?: components["schemas"]["ListedProduct"][];
        };
        PublicStudio: {
            slug: string;
            name: string;
            appName: string;
            accentId: components["schemas"]["AccentId"];
            /**
             * Format: uri
             * @description Presigned, valid one hour.
             */
            logoUrl: string | null;
            /**
             * Format: uri
             * @description Presigned, valid one hour.
             */
            coverUrl: string | null;
            timeZone: string;
            introOffer: {
                name: string;
                priceAgorot: number | null;
            } | null;
            openJoin: boolean;
        };
        PublicLinkTarget: {
            target: components["schemas"]["MarketingTarget"];
            /** @description SL-8: a member's invite with `showName` on; never a surname. */
            inviterFirstName: string | null;
            /** @description R-1: the studio's bring-a-friend reward on a member's referral link, else null. */
            reward: components["schemas"]["PublicLinkReward"] | null;
        };
        PublicLinkReward: {
            /** @description The pass the member gets when the friend's first class is attended (M-17). */
            productName: string;
        };
        PublicBrand: {
            slug: string;
            appName: string;
            accentId: components["schemas"]["AccentId"];
            /**
             * Format: uri
             * @description The logo at 400 px (WebP); presigned, short-lived.
             */
            logoUrl: string | null;
            /** @description The studio's handle without @, for the tag on a member's card (M-15, C-1; [O]'s REQUEST on board #471). Only while the studio's public page is on, since the handle is set there; null otherwise. */
            instagramHandle: string | null;
        };
        PublicJoinRequest: {
            /** @description The first-touch source code the app kept (section 6). */
            src?: string | null;
        };
        PublicJoinResponse: {
            /** Format: uuid */
            organizationId: string;
            /** Format: uuid */
            membershipId: string;
            /** @description False when the caller was already a member. */
            created: boolean;
        };
        /** @enum {string} */
        MarketingChannel: "story" | "whatsapp" | "bio" | "poster" | "member_card" | "referral" | "other";
        /** @description SL-1: where a link leads. `id` is a session for `session`, a listed product for `offer`, null otherwise. */
        MarketingTarget: {
            /** @enum {string} */
            kind: "session" | "schedule" | "offer" | "prices";
            /** Format: uuid */
            id: string | null;
        };
        MarketingLinkInput: {
            channel: components["schemas"]["MarketingChannel"];
            /**
             * @example week
             * @example today
             * @example spot_opened
             * @example change
             * @example offer
             */
            template?: string | null;
            /**
             * Format: uuid
             * @description Kept for one release; use `target`.
             */
            sessionId?: string | null;
            /** @description SK4: 400 `target.invalid` for a session or product of another studio, or an unlisted product. */
            target?: components["schemas"]["MarketingTarget"] | null;
        };
        MarketingLink: {
            /** Format: uuid */
            id: string;
            code: string;
            channel: components["schemas"]["MarketingChannel"];
            template: string | null;
            /** Format: uuid */
            sessionId: string | null;
            target?: components["schemas"]["MarketingTarget"];
            /** @description A member's own link only (SL-8); null on the studio's links. */
            showName?: boolean | null;
            /** Format: uri */
            url: string;
            /** Format: date-time */
            createdAt: string;
        };
        ChannelSource: {
            channel: components["schemas"]["MarketingChannel"];
            /** @description New memberships whose first touch is this source. */
            members: number;
            /** @description Bookings whose last touch is this source. */
            bookings: number;
            /** @description Of those bookings, how many were attended. */
            attended: number;
        };
        LinkSource: {
            /** Format: uuid */
            linkId: string;
            code: string;
            channel: components["schemas"]["MarketingChannel"];
            template: string | null;
            /** Format: uuid */
            sessionId: string | null;
            target?: components["schemas"]["MarketingTarget"];
            /** Format: date-time */
            createdAt: string;
            members: number;
            bookings: number;
            attended: number;
        };
        SourceReport: {
            days: number;
            byChannel: components["schemas"]["ChannelSource"][];
            /** @description Links with sign-ups or bookings in the window, and links made in it; at most 200. */
            byLink: components["schemas"]["LinkSource"][];
            /** @description The same counts per target kind (SL-1). Always sent; optional in the schema so older fixtures stay valid. */
            byTarget?: {
                /** @enum {string} */
                kind: "session" | "schedule" | "offer" | "prices";
                members: number;
                bookings: number;
                attended: number;
            }[];
        };
        /** @description A W3C web app manifest for one studio, so its member names are the standard's own (snake_case): `id`, `name`, `short_name` (the brand's app name), `lang` `he`, `dir` `rtl`, `start_url`, `scope`, `display` `standalone`, `orientation`, `background_color`, `theme_color` (the accent) and `icons` (`src`, `sizes`, `type` `image/png`, `purpose` `any` or `maskable`). */
        StudioManifest: {
            [key: string]: unknown;
        };
        /**
         * @description The eight vetted accents of the design system (docs/35 section 3, W-1); never a free colour.
         * @enum {string}
         */
        AccentId: "sage" | "olive" | "ocean" | "plum" | "rose" | "terracotta" | "sand" | "graphite";
        Brand: {
            /** @description What a phone shows under the icon. */
            appName: string;
            accentId: components["schemas"]["AccentId"];
            /** @enum {string} */
            iconBackground: "paper" | "accent";
            /**
             * Format: uri
             * @description The logo at 1600 px (WebP); short-lived.
             */
            logoUrl: string | null;
            /**
             * Format: uri
             * @description The logo at 400 px (WebP); short-lived.
             */
            logoSmallUrl: string | null;
            /**
             * Format: uri
             * @description The icon's 512 px PNG as it installs, on its background; short-lived. Null without an icon.
             */
            iconUrl: string | null;
            /** @description False while the defaults stand (nothing saved yet). */
            customized: boolean;
            version: string;
        };
        BrandInput: {
            appName: string;
            accentId: components["schemas"]["AccentId"];
            /** @enum {string} */
            iconBackground: "paper" | "accent";
        };
        /**
         * @description `business_picture` is a picture of work on the business page, owned by the business (`marketplace.page.edit`, up to 12; removed and arranged with the business picture routes, not `removeMedia`). `studio_logo` and `studio_icon` are the brand's (docs/35 section 2), owned by the studio itself (`organization.settings.manage`). An icon must be at least 512 x 512 (400 `media.icon_too_small`); its finalize also draws the PNGs a phone installs (192 and 512 `any`, 512 `maskable`, 180 for iOS) on the brand's icon background.
         * @enum {string}
         */
        MediaPurpose: "studio_cover" | "avatar" | "studio_logo" | "studio_icon" | "business_picture" | "licence_photo";
        MediaUploadRequest: {
            purpose: components["schemas"]["MediaPurpose"];
            /**
             * Format: uuid
             * @description The studio (cover, logo, icon) or the person the picture belongs to.
             */
            ownerId: string;
            /** @enum {string} */
            contentType: "image/jpeg" | "image/png" | "image/webp";
            bytes: number;
        };
        MediaUploadTicket: {
            /** Format: uuid */
            mediaId: string;
            uploadForm: components["schemas"]["MediaUploadForm"];
            /** @description S3 refuses a larger file (400 `EntityTooLarge`). */
            maxBytes: number;
            contentType: string;
            /** Format: date-time */
            expiresAt: string;
        };
        /**
         * @description A presigned POST. Send `multipart/form-data` to `url`: every entry of `fields` as is, then the file last,
         *     named `file`, within 10 minutes. S3 answers 204, or 400 with an XML `Code` of `EntityTooLarge` or
         *     `EntityTooSmall`.
         */
        MediaUploadForm: {
            /** Format: uri */
            url: string;
            fields: {
                [key: string]: string;
            };
        };
        Media: {
            /** Format: uuid */
            id: string;
            purpose: components["schemas"]["MediaPurpose"];
            /** Format: uuid */
            ownerId: string;
            /** Format: uri */
            url: string;
            /** Format: uri */
            smallUrl: string;
            width: number;
            height: number;
        };
        InboxItem: {
            /** Format: uuid */
            id: string;
            /**
             * @description Clients must ignore kinds they do not know.
             * @example booking.promoted
             * @example booking.promotion_failed
             * @example booking.moved
             * @example session.message
             * @example session.cancelled
             * @example waitlist.expired
             * @example pass.frozen
             * @example reminder.class_tomorrow
             * @example reminder.class_soon
             * @example reminder.pass_ending
             * @example reminder.entries_low
             */
            kind: string;
            /** @description Ids only, and only the ones the kind carries; a key that does not apply is left out. Class kinds carry `sessionId` (and `bookingId` for a place); `pass.frozen`, `reminder.pass_ending` and `reminder.entries_low` carry `passId`. */
            data: {
                /** Format: uuid */
                sessionId?: string;
                /** Format: uuid */
                bookingId?: string;
                /** Format: uuid */
                passId?: string;
            };
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            readAt?: string | null;
            /** @description For `session.message`, the staff message (docs/29 section 16.2); for `studio.announcement` (docs/30 step 7), the announcement's Markdown-light body. Null for every other kind. */
            text?: string | null;
            /** @description The subject rendered from the studio's template (or the default) when the item was written (docs/30 step 7); the announcement's subject for `studio.announcement`. Absent or null on older items and on `session.message`: show the app's own text for the kind. */
            title?: string | null;
            /** @description The template's Markdown-light body with the variables filled when the item was written. A backslash escapes `\`, `*`, `[`, `]`, `(` and `)` that came from a value, so a name never bolds or links. Links are app paths (`/classes/{id}`, `/profile/notifications`). Absent or null on older items and on `session.message` / `studio.announcement` (see `text`). */
            body?: string | null;
            /** @description The class the notice is about, so a list needs no request per item (S-1, board #511); null when it has none, or when the class is no longer there. It shows only what `GET /sessions/{sessionId}` would show the same caller. */
            session?: {
                /** Format: uuid */
                id: string;
                /** Format: date-time */
                startsAt: string;
                classTypeName: string;
                /**
                 * Format: date
                 * @description The class's day on the studio's clock.
                 */
                localDate: string;
                status: components["schemas"]["SessionStatus"];
                roomName: string | null;
                instructorDisplayName: string | null;
            } | null;
        };
        InboxPage: {
            items: components["schemas"]["InboxItem"][];
            unreadCount: number;
            /** Format: uuid */
            nextBefore?: string | null;
        };
        /** @description A window that may cross midnight (22:00 to 08:00). Reminders and studio messages wait until it ends; a notice about the member's own booking for a class that starts inside the window still goes out (D-4). */
        QuietHours: {
            startsLocal: components["schemas"]["LocalTime"];
            endsLocal: components["schemas"]["LocalTime"];
        };
        /** @description Email joins as an optional field once docs/30 D-1 is decided; clients must ignore unknown channels. */
        NotificationChannels: {
            /** @description Always true; the in-app inbox cannot be switched off. */
            inbox: boolean;
            push: boolean;
        };
        NotificationGroupPreference: {
            /**
             * @description `bookings` are service notices about the member's own bookings (docs/30 section 5). `celebrations` (docs/37 stage B): milestones and bring-a-friend rewards, on by default.
             * @enum {string}
             */
            group: "bookings" | "reminders" | "studio" | "celebrations";
            channels: components["schemas"]["NotificationChannels"];
        };
        /** @description The member's own switch per reminder; a reminder the studio switched off never fires. */
        ReminderSwitches: {
            classTomorrow: boolean;
            classSoon: boolean;
            passEnding: boolean;
            entriesLow: boolean;
        };
        NotificationPreferences: {
            /** @description One row per group, always all three, in the order bookings, reminders, studio. */
            groups: components["schemas"]["NotificationGroupPreference"][];
            reminders: components["schemas"]["ReminderSwitches"];
            /** @description The member's own window; null means the studio's window applies. */
            quietHours: components["schemas"]["QuietHours"] | null;
            studioQuietHours: components["schemas"]["QuietHours"];
            /** @description Which reminders the studio offers at all, so the settings page can hide the others. */
            studioReminders: components["schemas"]["ReminderSwitches"];
            /** @description The studio's IANA time zone, e.g. Asia/Jerusalem. */
            timeZone: string;
            version: string;
        };
        NotificationPreferencesInput: {
            /** @description Groups left out keep their current channels. */
            groups: components["schemas"]["NotificationGroupPreference"][];
            reminders: components["schemas"]["ReminderSwitches"];
            quietHours: components["schemas"]["QuietHours"] | null;
        };
        /** @description The endpoint and keys are never returned. */
        PushSubscription: {
            /** Format: uuid */
            id: string;
            /** @description What the settings page lists, e.g. "Chrome, Android". */
            deviceLabel: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            lastSuccessAt?: string | null;
        };
        PushSubscriptionList: {
            items: components["schemas"]["PushSubscription"][];
        };
        CreatePushSubscriptionRequest: {
            /** Format: uri */
            endpoint: string;
            keys: {
                /** @description Base64url, as the browser gives it. */
                p256dh: string;
                /** @description Base64url, as the browser gives it. */
                auth: string;
            };
            deviceLabel: string;
        };
        VapidPublicKey: {
            /** @description Base64url, uncompressed P-256 point (the `applicationServerKey`). */
            publicKey: string;
        };
        ReminderTiming: {
            /** @description The evening before the class (D-5 default 18:00). */
            classTomorrow: {
                enabled: boolean;
                sendAtLocal: components["schemas"]["LocalTime"];
            };
            /** @description Before the class starts (D-5 default 2 hours). */
            classSoon: {
                enabled: boolean;
                hoursBefore: number;
            };
            /** @description Before a pass's last day (D-5 default 7 days). */
            passEnding: {
                enabled: boolean;
                daysBefore: number;
            };
            /** @description When a punch card reaches this many entries left (D-5 default 1). */
            entriesLow: {
                enabled: boolean;
                entriesLeft: number;
            };
        };
        NotificationSettings: {
            quietHours: components["schemas"]["QuietHours"];
            reminders: components["schemas"]["ReminderTiming"];
            timeZone: string;
            version: string;
        };
        NotificationSettingsInput: {
            quietHours: components["schemas"]["QuietHours"];
            reminders: components["schemas"]["ReminderTiming"];
        };
        /**
         * @description `celebrations` (docs/37 stage B): a member's milestones and bring-a-friend rewards; on by default.
         * @enum {string}
         */
        NotificationGroup: "bookings" | "reminders" | "studio" | "celebrations";
        NotificationTemplateList: {
            items: {
                /** @example booking.promoted */
                kind: string;
                group: components["schemas"]["NotificationGroup"];
                /** @description The channels (in the default locale) where the studio has its own words. */
                customized: ("inbox" | "push")[];
                /** Format: date-time */
                updatedAt: string | null;
            }[];
        };
        TemplateText: {
            /** @description The inbox subject; the push title. */
            subject: string;
            /** @description Markdown-light (paragraphs split by a blank line, `**bold**`, `[text](link)`) with variables written `{{person.firstName}}`; `{{link.session}}` and `{{link.preferences}}` are app paths. Push shows the first paragraph without markup, cut at 120 characters. */
            body: string;
            /** @enum {string} */
            source: "default" | "studio";
            /** @description The studio's active version; null on the default. */
            studioVersion: number | null;
            /** @description Rendered with `sampleValues`: `subject` is plain text; `body` is the Markdown-light text with the variables filled (inbox) or the plain push body of at most 120 characters (push). */
            preview: {
                subject: string;
                body: string;
            };
        };
        NotificationTemplate: {
            kind: string;
            group: components["schemas"]["NotificationGroup"];
            /** @enum {string} */
            locale: "he" | "en";
            /** @description The closed list this kind may use (docs/30 section 6); anything else is refused on save. */
            variables: string[];
            /** @description The demo studio's value per variable, for a live preview while editing. */
            sampleValues: {
                [key: string]: string;
            };
            channels: {
                inbox: components["schemas"]["TemplateText"];
                push: components["schemas"]["TemplateText"];
            };
            /** @description Send back as If-Match. */
            version: string;
        };
        TemplateTextInput: {
            subject: string;
            body: string;
        };
        NotificationTemplateInput: {
            /** @enum {string} */
            locale: "he" | "en";
            /** @description The studio's inbox words, or null for the platform default. */
            inbox: components["schemas"]["TemplateTextInput"] | null;
            /** @description The studio's push words, or null for the platform default. */
            push: components["schemas"]["TemplateTextInput"] | null;
        };
        AnnouncementAllowance: {
            /** @description Active members right now. */
            recipients: number;
            /** @example 500 */
            maxRecipients: number;
            /** @description In the studio's day (its time zone). */
            sentToday: number;
            /** @example 3 */
            dailyLimit: number;
        };
        AnnouncementInput: {
            subject: string;
            /** @description Markdown-light, no variables. */
            body: string;
        };
        Announcement: {
            /** Format: uuid */
            id: string;
            recipients: number;
            /** Format: date-time */
            sentAt: string;
            sentToday: number;
            dailyLimit: number;
        };
        Delivery: {
            /** Format: uuid */
            id: string;
            kind: string;
            /** @enum {string} */
            channel: "inbox" | "email" | "push";
            /** @enum {string} */
            status: "queued" | "sending" | "accepted" | "delivered" | "failed" | "retry_scheduled" | "dead" | "skipped";
            /** @description The skip reason (`preference_off`, `quiet_hours`, `no_subscription`, `undeliverable`, `no_consent`, `channel_unavailable`) or the last error code (`http_403`, ...); null when there is none. */
            reason: string | null;
            attempts: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        DeliveryList: {
            items: components["schemas"]["Delivery"][];
        };
        /** @enum {string} */
        SubscriptionState: "trialing" | "active" | "past_due" | "grace" | "restricted" | "canceled";
        /**
         * @description Entitlement keys and values from the plan and overrides, e.g. `review_requests.max`. No plan limits the number of users (decision P-9). Ignore unknown keys.
         * @example {
         *       "directory.listed": true,
         *       "review_requests.max": 100,
         *       "areas.max": 1,
         *       "price.locked": false
         *     }
         */
        Entitlements: {
            [key: string]: unknown;
        };
        PlanVersion: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            planKey: "trial" | "founders" | "pro";
            displayName: string;
            /** @description Agorot, VAT included (B-7). */
            priceMinor: number;
            /** @example ILS */
            currency: string;
            /** @enum {string} */
            interval: "month" | "year";
            entitlements: components["schemas"]["Entitlements"];
        };
        PlanList: {
            items: components["schemas"]["PlanVersion"][];
        };
        BillingOverview: {
            plan: components["schemas"]["PlanVersion"];
            state: components["schemas"]["SubscriptionState"];
            /** @enum {string} */
            provider: "manual" | "fake" | "grow" | "payplus";
            /** Format: date-time */
            trialEndsAt?: string | null;
            /** Format: date-time */
            currentPeriodEnd?: string | null;
            /** Format: date-time */
            graceEndsAt?: string | null;
            /** Format: email */
            billingEmail?: string | null;
            legalName?: string | null;
            businessId?: string | null;
            cardLast4?: string | null;
            entitlements: components["schemas"]["Entitlements"];
            version: string;
            /** Format: date-time */
            currentPeriodStart?: string | null;
            /** @description The subscription ends at currentPeriodEnd (or trialEndsAt). */
            cancelAtPeriodEnd: boolean;
            /** @description A downgrade that takes effect at the end of the paid month. */
            pendingPlan?: components["schemas"]["PlanVersion"] | null;
            /** Format: date-time */
            nextChargeAt?: string | null;
            /** @description 0 when a free month (credit) pays the next renewal. */
            nextChargeMinor?: number | null;
            /** @description Free months waiting for the next renewals (lead guarantee or operator). */
            creditMonths: number;
            /** @description False when payments are manual (no provider); choosing a plan then answers 503. */
            onlinePayments: boolean;
        };
        UpdateBillingAccountRequest: {
            /** Format: email */
            billingEmail?: string;
            legalName?: string;
            /** @description Israeli company or licensed-dealer number. */
            businessId?: string;
        };
        SetPlanRequest: {
            /** Format: uuid */
            planVersionId: string;
            reason: string;
        };
        RecordPaymentRequest: {
            amountMinor: number;
            /** @enum {string} */
            method: "transfer" | "cash" | "check" | "other";
            reference?: string;
            reason: string;
        };
        PlanChoice: {
            plan: components["schemas"]["PlanVersion"];
            current: boolean;
            available: boolean;
            /** @example billing.founders_full */
            unavailableReason?: string | null;
            /** @enum {string} */
            change: "checkout" | "upgrade" | "downgrade" | "scheduled" | "current";
        };
        PlanChoiceList: {
            items: components["schemas"]["PlanChoice"][];
        };
        ChangePlanRequest: {
            /** @enum {string} */
            planKey: "founders" | "pro";
        };
        PlanChange: {
            /** @enum {string} */
            outcome: "checkout" | "upgraded" | "scheduled" | "unchanged";
            /** Format: uuid */
            checkoutId?: string | null;
            /** @description The provider's hosted page (the fake provider: a console path). */
            checkoutUrl?: string | null;
            billing: components["schemas"]["BillingOverview"];
        };
        Invoice: {
            /** Format: uuid */
            id: string;
            number: number;
            /** @enum {string} */
            kind: "subscription" | "proration" | "credit" | "manual";
            /** @enum {string} */
            status: "paid" | "failed" | "credited";
            amountMinor: number;
            /** @example ILS */
            currency: string;
            planName: string;
            /** Format: date-time */
            periodStart?: string | null;
            /** Format: date-time */
            periodEnd?: string | null;
            documentNumber?: string | null;
            documentUrl?: string | null;
            /** @example card_declined */
            failureCode?: string | null;
            /** Format: date-time */
            createdAt: string;
        };
        InvoiceList: {
            items: components["schemas"]["Invoice"][];
        };
        Checkout: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            status: "pending" | "succeeded" | "failed" | "canceled" | "expired";
            planKey: string;
            planName: string;
            amountMinor: number;
            currency: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            completedAt?: string | null;
        };
        FakeCheckout: {
            businessName: string;
            planName: string;
            amountMinor: number;
            currency: string;
            /** @enum {string} */
            status: "pending" | "succeeded" | "failed" | "canceled" | "expired";
        };
        CompleteFakeCheckoutRequest: {
            /** @enum {string} */
            outcome: "succeeded" | "failed" | "canceled";
            /** @description Save a card whose later renewals are declined. */
            declineRenewals?: boolean;
        };
        CompleteFakeCheckout: {
            /** @description The console path to continue at, e.g. /o/<slug>/billing?checkout=<id>. */
            returnUrl: string;
        };
        WebhookAck: {
            /** @enum {string} */
            result: "received" | "duplicate" | "ignored";
        };
        OperatorSubscription: {
            /** Format: uuid */
            organizationId: string;
            slug: string;
            businessName: string;
            planKey: string;
            planName: string;
            priceMinor: number;
            state: components["schemas"]["SubscriptionState"];
            /** Format: date-time */
            trialEndsAt?: string | null;
            /** Format: date-time */
            currentPeriodEnd?: string | null;
            /** Format: date-time */
            graceEndsAt?: string | null;
            cancelAtPeriodEnd: boolean;
            pendingPlanKey?: string | null;
            provider: string;
            hasPaymentMethod: boolean;
            creditMonths: number;
            listed: boolean;
        };
        OperatorSubscriptionList: {
            items: components["schemas"]["OperatorSubscription"][];
        };
        SimulateBillingRequest: {
            /** @enum {string} */
            event: "renewal_due" | "payment_succeeded" | "payment_failed";
        };
        BillingJobSummary: {
            renewed: number;
            credited: number;
            failed: number;
            restricted: number;
            canceled: number;
            guaranteesGranted: number;
        };
        SetEntitlementOverrideRequest: {
            /** @description A number, boolean or string, as the key defines. */
            value: unknown;
            reason: string;
            /** Format: date-time */
            endsAt?: string | null;
        };
        DeleteMeRequest: {
            /** @description The account's email, typed by the person. Compared without case. */
            confirmEmail: string;
        };
        DeleteOrganizationRequest: {
            /** @description The studio's name, typed by the operator. Compared exactly, after trimming. */
            confirmName: string;
        };
        Trade: {
            /** Format: uuid */
            id: string;
            /**
             * @description Latin, for URLs.
             * @example mizug-avir
             */
            slug: string;
            /**
             * @description The Hebrew name.
             * @example מיזוג אוויר
             */
            name: string;
            /** @description The trade needs a licence number for verification (docs/55). */
            licensed: boolean;
        };
        TradeList: {
            items: components["schemas"]["Trade"][];
        };
        City: {
            /** Format: uuid */
            id: string;
            /** @example raanana */
            slug: string;
            /** @example רעננה */
            name: string;
            /**
             * @description The area's slug.
             * @example sharon
             */
            area: string;
        };
        CityList: {
            items: components["schemas"]["City"][];
        };
        PriceLine: {
            /** Format: uuid */
            id: string;
            label: string;
            /** @description Whole ILS including VAT (R-8). */
            priceFromIls: number | null;
            /** @description Null with a from price means "from". */
            priceToIls: number | null;
        };
        BusinessListing: {
            /** @description Rule R-1 (docs/51 section 4) now. */
            listed: boolean;
            /** @description What keeps the business out of the directory, in this order; empty when listed. `paused`: rule R-7, three inquiries in a row unanswered for 24 hours (`resumeBusinessListing`, or answering, lifts it). `licence`: a licensed trade without an approved licence in force (task TRUST-1, `LICENCE_REQUIRED_FOR_LISTING`). */
            missing: ("verification" | "licence" | "subscription" | "name" | "trade" | "city" | "picture" | "published" | "paused")[];
        };
        BusinessPage: {
            /** @description The organization's slug; the public page is /p/<slug>. */
            slug: string;
            /** @description The organization's display name. */
            displayName: string;
            about: string | null;
            yearsInBusiness: number | null;
            /** @enum {string} */
            verificationStatus: "pending" | "approved" | "rejected" | "suspended";
            listing: components["schemas"]["BusinessListing"];
            trades: components["schemas"]["Trade"][];
            cities: components["schemas"]["City"][];
            priceLines: components["schemas"]["PriceLine"][];
            pictureCount: number;
            /** @description Send as If-Match on the next PUT. */
            version: string;
            /** @description The owner's switch (`setBusinessPublication`); a page starts published. */
            published: boolean;
            /**
             * Format: date-time
             * @description When rule R-7 paused the business for unanswered inquiries; null when not paused.
             */
            pausedAt: string | null;
        };
        SetBusinessPublicationRequest: {
            published: boolean;
        };
        BusinessPicture: {
            /** Format: uuid */
            mediaId: string;
            /**
             * Format: uri
             * @description 1600 px WebP, signed; null where storage is off.
             */
            url: string | null;
            /**
             * Format: uri
             * @description 400 px WebP, signed.
             */
            smallUrl: string | null;
            caption: string | null;
            width: number | null;
            height: number | null;
        };
        BusinessPictureList: {
            items: components["schemas"]["BusinessPicture"][];
            /** @description How many pictures a page may have (12). */
            maxPictures: number;
        };
        BusinessPictureInput: {
            /** Format: uuid */
            mediaId: string;
            /** @description Empty or null clears it. */
            caption?: string | null;
        };
        ArrangeBusinessPicturesRequest: {
            /** @description Every picture of the page once, in display order. */
            pictures: components["schemas"]["BusinessPictureInput"][];
        };
        PriceLineInput: {
            label: string;
            priceFromIls?: number | null;
            priceToIls?: number | null;
        };
        UpdateBusinessPageRequest: {
            /** @description Empty or null clears it. */
            about?: string | null;
            yearsInBusiness?: number | null;
            /** @description The whole list, in display order; null or empty clears it. */
            priceLines?: components["schemas"]["PriceLineInput"][] | null;
        };
        SetBusinessTradesRequest: {
            tradeIds: string[];
        };
        SetBusinessCitiesRequest: {
            cityIds: string[];
        };
        PublicBusinessPicture: {
            /**
             * Format: uri
             * @description Signed; lives an hour.
             */
            url: string;
            caption: string | null;
        };
        /** @description A published business page as anyone sees it (task M-2). Public fields only. */
        PublicBusiness: {
            /** @description The page is /p/<slug>. */
            slug: string;
            displayName: string;
            about: string | null;
            yearsInBusiness: number | null;
            /** @description The operator approved the business (docs/55). */
            verified: boolean;
            trades: components["schemas"]["Trade"][];
            cities: components["schemas"]["City"][];
            priceLines: components["schemas"]["PriceLine"][];
            /** @description Pictures of work, in the owner's order. */
            pictures: components["schemas"]["PublicBusinessPicture"][];
            rating: components["schemas"]["Rating"];
            /** @description Median minutes to the business's first reply, as the directory shows it (docs/54 section 4); null until the business answered an inquiry. */
            responseMinutes: number | null;
            /** @description The licences in force (approved, not past the expiry date), for the "מורשה" badge (task TRUST-1, docs/55 section 10). Empty for a trade that needs none. */
            licences?: components["schemas"]["LicenceBadge"][];
        };
        /** @enum {string} */
        InquiryStatus: "new" | "contacted" | "quoted" | "won" | "lost" | "closed";
        /** @enum {string} */
        InquiryUrgency: "today" | "this_week" | "flexible";
        CreateInquiryRequest: {
            /** @description The slug of the business page the customer contacts. */
            businessSlug: string;
            /** Format: uuid */
            tradeId: string;
            /** Format: uuid */
            cityId: string;
            description: string;
            urgency: components["schemas"]["InquiryUrgency"];
            /** @description When suits the customer, in their words. */
            preferredTime?: string | null;
            neighbourhood?: string | null;
            /** @description The form's "tell me on WhatsApp" box (docs/56 section 2.1): recorded as the account's WhatsApp consent when it has a verified phone, ignored otherwise. */
            whatsAppOptIn?: boolean | null;
        };
        /** @description Text, photos or both (task INQ-2). */
        InquiryMessageRequest: {
            /** @description Required when no photo is sent. */
            body?: string | null;
            /** @description Finished uploads of the caller for this inquiry, each once; at most `maxPhotosPerMessage`. */
            mediaIds?: string[] | null;
        };
        InquiryPhotoUploadRequest: {
            /** @enum {string} */
            contentType: "image/jpeg" | "image/png" | "image/webp";
            bytes: number;
        };
        InquiryPhoto: {
            /**
             * Format: uuid
             * @description Send it in `mediaIds`.
             */
            mediaId: string;
            /**
             * Format: uri
             * @description The 1600 px WebP; signed, lives six hours.
             */
            url: string | null;
            /**
             * Format: uri
             * @description The 400 px WebP; signed, lives six hours.
             */
            thumbnailUrl: string | null;
            width: number;
            height: number;
        };
        InquiryStatusRequest: {
            /** @enum {string} */
            status: "contacted" | "quoted" | "won" | "lost" | "closed";
        };
        InquiryBusiness: {
            slug: string;
            displayName: string;
        };
        /** @description Who wrote, for the business only (rule R-6). The phone comes with phone sign-in (task M-6). */
        InquiryCustomer: {
            displayName: string;
            email: string | null;
            phone: string | null;
        };
        InquiryMessage: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            author: "customer" | "business";
            body: string | null;
            /**
             * Format: uri
             * @description The photo (1600 px WebP), signed, lives six hours; only the inquiry's customer and business receive it.
             */
            photoUrl: string | null;
            /**
             * Format: uri
             * @description The same photo at 400 px, for the thread.
             */
            photoThumbnailUrl: string | null;
            /** Format: date-time */
            createdAt: string;
        };
        InquirySummary: {
            /** Format: uuid */
            id: string;
            status: components["schemas"]["InquiryStatus"];
            urgency: components["schemas"]["InquiryUrgency"];
            trade: components["schemas"]["Trade"];
            city: components["schemas"]["City"];
            /** @description The last message, cut near 120 characters. */
            preview: string;
            /** @enum {string} */
            lastAuthor: "customer" | "business";
            /** Format: date-time */
            lastMessageAt: string;
            /** Format: date-time */
            createdAt: string;
            /** @description The other side's messages the reader has not read. */
            unread: number;
            /** @description The business, in the customer's list; null in the business's. */
            business: components["schemas"]["InquiryBusiness"] | null;
            /** @description The customer's name, in the business's list; null in the customer's. */
            customerName: string | null;
        };
        InquiryList: {
            items: components["schemas"]["InquirySummary"][];
            unreadConversations: number;
            /** @description Inquiries still `new` (the business's list; 0 for the customer). */
            newCount: number;
        };
        Inquiry: {
            /** Format: uuid */
            id: string;
            status: components["schemas"]["InquiryStatus"];
            urgency: components["schemas"]["InquiryUrgency"];
            preferredTime: string | null;
            neighbourhood: string | null;
            trade: components["schemas"]["Trade"];
            city: components["schemas"]["City"];
            description: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            firstReplyAt: string | null;
            /**
             * Format: date-time
             * @description The read receipt; the other side has read every message of the reader's written up to it.
             */
            otherSideReadAt: string | null;
            /** @description Oldest first; the first is the description. At most 500. */
            messages: components["schemas"]["InquiryMessage"][];
            /** @description For the customer; null for the business. */
            business: components["schemas"]["InquiryBusiness"] | null;
            /** @description For the business; null for the customer. */
            customer: components["schemas"]["InquiryCustomer"] | null;
            /** @description For the customer: a review link for this inquiry waits (docs/55 section 3.1, 7 days after the business marked it won or 14 days after an unmarked inquiry). Open it with `POST /me/inquiries/{inquiryId}/review-link`. Always false for the business. */
            reviewAvailable: boolean;
            /** @description How many photos one send takes (`INQUIRY_PHOTOS_PER_MESSAGE`, default 5; task INQ-2). */
            maxPhotosPerMessage: number;
        };
        InquiryReviewLink: {
            /** @description The fragment of `<client app>/r#<token>`; a fresh single-use token each call. */
            token: string;
        };
        /** @description One listed business in the directory (task M-3). Public fields only. */
        DirectoryEntry: {
            /** @description The page is /p/<slug>. */
            slug: string;
            displayName: string;
            /** @description The start of the about text. */
            summary: string | null;
            /**
             * Format: uri
             * @description The first picture of work; signed, lives an hour.
             */
            coverUrl: string | null;
            /** @description Null until the business has reviews (M-8). */
            ratingAverage: number | null;
            ratingCount: number;
            yearsInBusiness: number | null;
            verified: boolean;
            /** @description The lowest price on the price list, ILS including VAT (R-8). */
            priceFromIls: number | null;
            /** @description Median minutes to the first reply; null until inquiries (M-5). */
            responseMinutes: number | null;
            trades: components["schemas"]["Trade"][];
            cities: components["schemas"]["City"][];
            /** @description The licence types in force, for the card's "מורשה" badge (task TRUST-1); null when none. */
            licenceLabel?: string | null;
        };
        DirectoryPage: {
            /** @description The trade searched, or null for every trade. */
            trade: components["schemas"]["Trade"] | null;
            /** @description The city searched, or null for every city. */
            city: components["schemas"]["City"] | null;
            items: components["schemas"]["DirectoryEntry"][];
            /** @description Pass as `cursor` for the next page; null on the last page. */
            nextCursor: string | null;
        };
        DirectoryCount: {
            /** @description The trade's slug. */
            trade: string;
            /** @description The city's slug. */
            city: string;
            businesses: number;
        };
        DirectoryCountList: {
            items: components["schemas"]["DirectoryCount"][];
        };
        ClientErrorReport: {
            /** @enum {string} */
            app: "client-web" | "admin-web";
            /** @enum {string} */
            kind: "error" | "unhandledrejection";
            message?: string | null;
            /** @description The script's address, without its query. */
            source?: string | null;
            line?: number | null;
            column?: number | null;
            /** @description The page's path, without its query. */
            path?: string | null;
            release?: string | null;
        };
        DirectorySlugPage: {
            items: string[];
            /** @description The next page's cursor; null on the last page. */
            nextCursor: string | null;
        };
        ReviewScores: {
            quality: number;
            price: number;
            time: number;
            attitude: number;
            /** @description The mean of the four to two decimals. */
            overall: number;
        };
        /** @description From published reviews only; the scores are null while there are none (docs/55 section 4). */
        Rating: {
            count: number;
            overall: number | null;
            quality: number | null;
            price: number | null;
            time: number | null;
            attitude: number | null;
        };
        ReviewReply: {
            text: string;
            /** Format: date-time */
            repliedAt: string;
        };
        PublicReview: {
            /** Format: uuid */
            id: string;
            /** @description First name and initial; null is a former customer. */
            reviewerName: string | null;
            /** @description Written from a review request the business sent. */
            invited: boolean;
            scores: components["schemas"]["ReviewScores"];
            text: string | null;
            /** Format: date-time */
            createdAt: string;
            reply: components["schemas"]["ReviewReply"] | null;
        };
        PublicReviewPage: {
            rating: components["schemas"]["Rating"];
            items: components["schemas"]["PublicReview"][];
            /** Format: uuid */
            nextBefore: string | null;
        };
        ReviewLinkRequest: {
            token: string;
        };
        ReviewLinkPreview: {
            businessSlug: string;
            businessName: string;
            /** @description The link was sent to a phone. */
            needsPhone: boolean;
            /** @description Only an account whose phone, verified by a code, is the one the link went to may write (rule R-4, where phone sign-in is on). False: an account without a verified phone may type the number. */
            needsVerifiedPhone: boolean;
            /** Format: date-time */
            expiresAt: string;
        };
        WriteReviewRequest: {
            token: string;
            /** @description The phone the link was sent to, typed; only when the preview says `needsPhone` and not `needsVerifiedPhone`. Ignored where a verified phone is required. */
            phone?: string | null;
            scoreQuality: number;
            scorePrice: number;
            scoreTime: number;
            scoreAttitude: number;
            text?: string | null;
        };
        WrittenReview: {
            /** Format: uuid */
            reviewId: string;
            businessSlug: string;
            businessName: string;
        };
        ReportReviewRequest: {
            /** @enum {string} */
            reason: "abuse" | "not_a_customer" | "personal_data" | "other";
            note?: string | null;
        };
        ReplyToReviewRequest: {
            text: string;
        };
        BusinessReview: {
            /** Format: uuid */
            id: string;
            reviewerName: string | null;
            /** @enum {string} */
            source: "review_request" | "inquiry";
            scores: components["schemas"]["ReviewScores"];
            text: string | null;
            /** @enum {string} */
            status: "published" | "held" | "hidden_by_operator";
            /** Format: date-time */
            createdAt: string;
            reply: components["schemas"]["ReviewReply"] | null;
            openReports: number;
            /** @description The business's own report is open. */
            reportedByBusiness: boolean;
        };
        BusinessReviewPage: {
            rating: components["schemas"]["Rating"];
            items: components["schemas"]["BusinessReview"][];
            /** Format: uuid */
            nextBefore: string | null;
        };
        ReviewRequest: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            source: "review_request" | "inquiry";
            /** @description The business's own label for the customer; never public. */
            customerName: string | null;
            phoneLast4: string | null;
            /** Format: date-time */
            sentAt: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            usedAt: string | null;
        };
        ReviewRequestPage: {
            items: components["schemas"]["ReviewRequest"][];
            /** Format: uuid */
            nextBefore: string | null;
            /** @description Requests sent in the last 30 days. */
            sentInWindow: number;
            windowLimit: number;
        };
        CreateReviewRequestRequest: {
            /** @description An Israeli phone number in any common spelling. */
            phone: string;
            customerName?: string | null;
        };
        CreatedReviewRequest: {
            request: components["schemas"]["ReviewRequest"];
            /**
             * Format: uri
             * @description Shown once: <client app>/r#<token>.
             */
            link: string;
        };
        BusinessVerification: {
            /** @enum {string} */
            status: "pending" | "approved" | "rejected" | "suspended";
            /** @description One of the business's trades is licensed. */
            licenceRequired: boolean;
            registrationNumberMasked: string | null;
            licenceNumberMasked: string | null;
            /** Format: date-time */
            submittedAt: string | null;
            /** Format: date-time */
            decidedAt: string | null;
            /** @description The operator's reason when rejected or suspended. */
            note: string | null;
        };
        SubmitVerificationRequest: {
            registrationNumber: string;
            licenceNumber?: string | null;
        };
        VerificationQueueItem: {
            /** Format: uuid */
            organizationId: string;
            slug: string;
            displayName: string;
            /** @enum {string} */
            status: "pending" | "approved" | "rejected" | "suspended";
            trades: components["schemas"]["Trade"][];
            licenceRequired: boolean;
            hasLicence: boolean;
            /** Format: date-time */
            submittedAt: string | null;
            /** Format: date-time */
            decidedAt: string | null;
            /** @description Licences waiting for the operator (task TRUST-1). */
            pendingLicences?: number;
        };
        VerificationQueue: {
            items: components["schemas"]["VerificationQueueItem"][];
        };
        VerificationCase: {
            business: components["schemas"]["VerificationQueueItem"];
            registrationNumber: string | null;
            licenceNumber: string | null;
            note: string | null;
        };
        VerificationDecisionRequest: {
            /** @enum {string} */
            decision: "approve" | "reject" | "suspend";
            reason?: string | null;
        };
        ReviewReport: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            reason: "abuse" | "not_a_customer" | "personal_data" | "other";
            note: string | null;
            /** @enum {string} */
            reportedBy: "business" | "customer";
            /** Format: date-time */
            createdAt: string;
        };
        ModerationItem: {
            /** Format: uuid */
            reviewId: string;
            /** Format: uuid */
            organizationId: string;
            businessSlug: string;
            businessName: string;
            reviewerName: string | null;
            scores: components["schemas"]["ReviewScores"];
            text: string | null;
            /** @enum {string} */
            status: "published" | "held" | "hidden_by_operator";
            /** Format: date-time */
            createdAt: string;
            reply: string | null;
            reports: components["schemas"]["ReviewReport"][];
        };
        ModerationQueue: {
            items: components["schemas"]["ModerationItem"][];
        };
        ModerationDecisionRequest: {
            /** @enum {string} */
            decision: "publish" | "hide";
        };
        CreateComplaintRequest: {
            category: components["schemas"]["ComplaintCategory"];
            description: string;
            mediaIds?: string[];
        };
        /**
         * @description Did not come, price differs from the agreed one, quality of the work, behaviour, other.
         * @enum {string}
         */
        ComplaintCategory: "no_show" | "price_changed" | "work_quality" | "behaviour" | "other";
        ComplaintPhoto: {
            /** Format: uuid */
            mediaId: string;
            /** Format: uri */
            url: string | null;
            /** Format: uri */
            thumbnailUrl: string | null;
        };
        /** @description One report about a job (task TRUST-1). The customer name is for the business only; `organizationId` and the counts are for the operator only. `description` is null after the customer's erasure or the retention period. */
        Complaint: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            inquiryId: string;
            category: components["schemas"]["ComplaintCategory"];
            description: string | null;
            /** @enum {string} */
            status: "open" | "closed";
            photos: components["schemas"]["ComplaintPhoto"][];
            businessAnswer: string | null;
            /** Format: date-time */
            businessAnsweredAt: string | null;
            /**
             * Format: date-time
             * @description The business should answer by then: 3 working days (an owner decision, working value).
             */
            businessDueAt: string;
            /**
             * Format: date-time
             * @description The platform decides by then: 7 working days (an owner decision, working value).
             */
            decisionDueAt: string;
            /** @enum {string|null} */
            outcome: "resolved" | "unfounded" | "referred" | "warning" | "suspension" | null;
            /** @description The note the customer sees. */
            outcomeNote: string | null;
            /** Format: date-time */
            closedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            trade: components["schemas"]["Trade"];
            business: components["schemas"]["InquiryBusiness"] | null;
            customerName: string | null;
            /** Format: uuid */
            organizationId: string | null;
            businessOpenCount: number | null;
            businessTotalCount: number | null;
        };
        ComplaintList: {
            items: components["schemas"]["Complaint"][];
            openCount: number;
        };
        AnswerComplaintRequest: {
            answer: string;
        };
        DecideComplaintRequest: {
            /** @enum {string} */
            outcome: "resolved" | "unfounded" | "referred" | "warning" | "suspension";
            note: string;
        };
        /** @description A licence in force, approved and not past its expiry date (task TRUST-1). */
        LicenceBadge: {
            tradeSlug: string;
            licenceType: string;
            /** @description The wording of the trade's licence, e.g. רישיון חשמלאי. */
            licenceLabel: string | null;
            /** Format: date */
            expiresOn: string;
        };
        Licence: {
            /** Format: uuid */
            id: string;
            licenceType: string;
            numberMasked: string;
            holderName: string;
            /** Format: date */
            expiresOn: string;
            /** @enum {string} */
            status: "pending" | "approved" | "rejected" | "expired";
            /**
             * Format: uri
             * @description Private to the owner and the operator.
             */
            photoUrl: string | null;
            /** @description The operator's reason when rejected. */
            decisionNote: string | null;
            /** Format: date-time */
            submittedAt: string;
            /** Format: date-time */
            decidedAt: string | null;
        };
        LicenceTrade: {
            trade: components["schemas"]["Trade"];
            licenceLabel: string | null;
            licence: components["schemas"]["Licence"] | null;
        };
        LicenceList: {
            items: components["schemas"]["LicenceTrade"][];
            /** @description `LICENCE_REQUIRED_FOR_LISTING` (default on): a business with a licensed trade and no licence in force is not listed (rule R-1, `listing.missing` has `licence`). An owner decision (docs/55 section 10.4). */
            requiredForListing: boolean;
        };
        SubmitLicenceRequest: {
            /** Format: uuid */
            tradeId: string;
            licenceType: string;
            number: string;
            holderName: string;
            /** Format: date */
            expiresOn: string;
            /** Format: uuid */
            photoMediaId?: string | null;
        };
        LicenceCase: {
            /** Format: uuid */
            id: string;
            trade: components["schemas"]["Trade"];
            licenceType: string;
            number: string;
            holderName: string;
            /** Format: date */
            expiresOn: string;
            /** @enum {string} */
            status: "pending" | "approved" | "rejected" | "expired";
            /** Format: uri */
            photoUrl: string | null;
            decisionNote: string | null;
            /** Format: date-time */
            submittedAt: string;
            /** Format: date-time */
            decidedAt: string | null;
            /**
             * Format: uri
             * @description Where to check the licence by hand (no paid service is called).
             */
            checkUrl: string | null;
            checkHint: string | null;
        };
        LicenceCaseList: {
            items: components["schemas"]["LicenceCase"][];
        };
        LicenceDecisionRequest: {
            /** @enum {string} */
            decision: "approve" | "reject";
            reason?: string | null;
        };
    };
    responses: {
        /** @description Unexpected error. */
        Problem: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description Validation failed; `errors` lists the fields. Phase 2 codes include `contact.required`,
         *     `contact_point.invalid_phone`, `contact_point.invalid_email`, `consent.invalid`, `role_ids.required`,
         *     `role_ids.single`, `role.not_found`, `relationship.invalid_type`, `relationship.self`.
         */
        BadRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Missing, invalid or wrong-pool token. */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description Missing, invalid or wrong-pool token, or `auth.step_up_required`: the action needs a sign-in within the
         *     last 10 minutes.
         */
        StepUpOrUnauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description Signed in but not allowed, for example `permission.denied` (the caller lacks the route's permission),
         *     `account.disabled`, `account.email_not_verified`, `membership.suspended`, `organization.suspended`,
         *     `invitation.email_mismatch`, `operator.not_registered`, `auth.mfa_required`, `role.exceeds_actor`,
         *     `membership.forbidden_role_change`, `ownership.target_not_admin`, `status.not_allowed`.
         */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description Not found, or not visible to the caller. A studio the caller does not belong to is also 404
         *     (`organization.not_found`), so ids cannot be probed.
         */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description `organization.slug_taken`, `organization.creation_limit`, `concurrency.conflict`,
         *     `ownership.transfer_pending`, `ownership.transfer_stale` (roles changed since the offer; it is cancelled),
         *     `person.has_login`, `person.merge_both_have_login`, `person.read_only` (anonymized or merged),
         *     `contact_point.verified` (the sign-in email changes only with the account), `relationship.exists`.
         */
        Conflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Too many requests. Invitation and join calls allow 20 per account per hour; other routes are limited at the edge. */
        TooManyRequests: {
            headers: {
                /** @description Seconds until the next attempt is allowed. */
                "Retry-After"?: number;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description A dependency the operation needs is not available and the API fails closed, e.g.
         *     `health.key_unavailable` (the health data key cannot be read; docs/31 section 7).
         */
        ServiceUnavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description The studio's subscription is restricted (`billing.restricted`); reads and cancellations still work. */
        Restricted: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: {
        /** @description The studio's slug, as in its public links. */
        StudioSlug: string;
        OrganizationId: string;
        MembershipId: string;
        /** @description The `id` of the last item on the previous page. */
        Before: string;
        Limit: number;
        PersonId: string;
        TagId: string;
        NoteId: string;
        /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
        IfMatch: string;
        SubscriptionId: string;
        InquiryId: string;
        ComplaintId: string;
        ItemId: string;
        EntitlementKey: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The API is up. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            429: components["responses"]["TooManyRequests"];
            500: components["responses"]["Problem"];
        };
    };
    getPublicStudio: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicStudio"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getPublicBrand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicBrand"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getPublicLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
                code: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicLinkTarget"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getPublicStudioCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The picture's presigned URL in `Location`. */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    joinPublicStudio: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["PublicJoinRequest"];
            };
        };
        responses: {
            /** @description The membership (new or existing). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicJoinResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getStudioManifest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The manifest. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/manifest+json": components["schemas"]["StudioManifest"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getStudioIcon: {
        parameters: {
            query?: {
                /** @description The brand's version, so a changed icon gets a new URL. */
                v?: string;
            };
            header?: never;
            path: {
                /** @description The studio's slug, as in its public links. */
                slug: components["parameters"]["StudioSlug"];
                size: "192" | "512" | "512-maskable" | "180";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The PNG. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    startSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The account and its studios. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listTrades: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeList"];
                };
            };
            429: components["responses"]["TooManyRequests"];
        };
    };
    listCities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CityList"];
                };
            };
            429: components["responses"]["TooManyRequests"];
        };
    };
    getPublicBusiness: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicBusiness"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    startPhoneSignIn: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PhoneCodeRequest"];
            };
        };
        responses: {
            /** @description A code was sent. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhoneChallenge"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    verifyPhoneSignIn: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PhoneVerifyRequest"];
            };
        };
        responses: {
            /** @description Signed in. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhoneSession"];
                };
            };
            400: components["responses"]["BadRequest"];
            403: components["responses"]["Forbidden"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    refreshPhoneSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PhoneRefreshRequest"];
            };
        };
        responses: {
            /** @description Renewed; `refreshToken` is the same one. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhoneSession"];
                };
            };
            401: components["responses"]["Unauthorized"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    startPhoneLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PhoneCodeRequest"];
            };
        };
        responses: {
            /** @description A code was sent. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhoneChallenge"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    verifyPhoneLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PhoneVerifyRequest"];
            };
        };
        responses: {
            /** @description The account, with its verified phone. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    searchDirectory: {
        parameters: {
            query?: {
                trade?: string;
                city?: string;
                q?: string;
                minRating?: number;
                /** @description The previous page's `nextCursor`, as it was. */
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DirectoryPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    listDirectoryCounts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DirectoryCountList"];
                };
            };
            429: components["responses"]["TooManyRequests"];
        };
    };
    listDirectorySlugs: {
        parameters: {
            query?: {
                /** @description The previous page's `nextCursor`. */
                cursor?: string;
                /** @description 1 to 1000; default 1000. */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DirectorySlugPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    reportClientError: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClientErrorReport"];
            };
        };
        responses: {
            /** @description Logged, or dropped. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    exportMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The export document. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The account and its studios. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            401: components["responses"]["Unauthorized"];
            /** @description `account.not_provisioned`: call `POST /api/v1/session` first. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeleteMeRequest"];
            };
        };
        responses: {
            /** @description Deleted. The tokens stop working; the app signs out. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `account.confirmation_mismatch`: `confirmEmail` is not the account's email. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            401: components["responses"]["StepUpOrUnauthorized"];
            404: components["responses"]["NotFound"];
            /** @description `account.sole_owner`: the caller is the only owner of the studios in `organizationIds`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMeRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    /** @description URL of the new studio. */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organization"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    previewInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRequest"];
            };
        };
        responses: {
            /** @description The invitation. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationPreview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    acceptInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRequest"];
            };
        };
        responses: {
            /** @description The membership. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyMembership"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description `invitation.expired` */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            429: components["responses"]["TooManyRequests"];
        };
    };
    previewJoin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["JoinCodeRequest"];
            };
        };
        responses: {
            /** @description The studio. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JoinPreview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    joinOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["JoinCodeRequest"];
            };
        };
        responses: {
            /** @description The membership. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyMembership"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The studio. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organization"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateOrganization: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateOrganizationRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organization"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    readMyShareLink: {
        parameters: {
            query: {
                channel: "referral";
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyShareLink"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getMyShareLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShareLinkInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarketingLink"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getPublicPage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updatePublicPage: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublicPageInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    createMarketingLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MarketingLinkInput"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarketingLink"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getSourceReport: {
        parameters: {
            query?: {
                days?: 7 | 30;
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SourceReport"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getBrand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Brand"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateBrand: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BrandInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Brand"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listMembers: {
        parameters: {
            query?: {
                role?: components["schemas"]["Role"];
                status?: components["schemas"]["MembershipStatus"];
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of members. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    removeMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                membershipId: components["parameters"]["MembershipId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateMember: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                membershipId: components["parameters"]["MembershipId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMemberRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listInvitations: {
        parameters: {
            query?: {
                status?: components["schemas"]["InvitationStatus"];
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of invitations. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvitationRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatedInvitation"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    revokeInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Revoked. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    rotateJoinLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The new link. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JoinLink"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    disableJoinLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Disabled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listAuditEvents: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of events. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditEventPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformListOrganizations: {
        parameters: {
            query?: {
                status?: components["schemas"]["OrganizationStatus"];
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of studios. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrganizationPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformGetOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The studio. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrganization"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformDeleteOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeleteOrganizationRequest"];
            };
        };
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `organization.name_mismatch`: `confirmName` is not the studio's name. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description `organization.not_suspended`, or `organization.suspended_too_recently` (with `deletableFrom`). */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    platformSuspendOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonRequest"];
            };
        };
        responses: {
            /** @description Suspended. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrganization"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformReactivateOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonRequest"];
            };
        };
        responses: {
            /** @description Reactivated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrganization"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformGetStats: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The counts. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformStats"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getMyProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The caller's person record. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateMyProfile: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMyProfileRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    recordMyConsent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordConsentRequest"];
            };
        };
        responses: {
            /** @description Recorded. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Consent"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listRoles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description All roles. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RoleList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listPermissions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Every permission key with its description. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PermissionList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    setMemberRoles: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                membershipId: components["parameters"]["MembershipId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetMemberRolesRequest"];
            };
        };
        responses: {
            /** @description The member with the new roles. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getOwnershipTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The pending transfer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OwnershipTransfer"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            /** @description `ownership.transfer_not_found`: nothing pending. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    startOwnershipTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartOwnershipTransferRequest"];
            };
        };
        responses: {
            /** @description Started. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OwnershipTransfer"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    cancelOwnershipTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cancelled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    acceptOwnershipTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The caller's membership, now owner. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyMembership"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description `ownership.transfer_expired` */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    declineOwnershipTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Declined. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listPeople: {
        parameters: {
            query?: {
                /** @description Matches name, email or phone (any part). */
                query?: string;
                /** @description Only people with this tag (docs/34 section 7). */
                tag?: string;
                status?: components["schemas"]["PersonStatus"];
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of people. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createPerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePersonRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    /** @description URL of the new person. */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getPerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The person. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updatePerson: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePersonRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    addContactPoint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateContactPointRequest"];
            };
        };
        responses: {
            /** @description Added. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContactPoint"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    deleteContactPoint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                contactPointId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateContactPoint: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                contactPointId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateContactPointRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContactPoint"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listConsentHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The full history. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConsentList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    recordConsentOnBehalf: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordConsentRequest"];
            };
        };
        responses: {
            /** @description Recorded. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Consent"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    addRelationship: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateRelationshipRequest"];
            };
        };
        responses: {
            /** @description Linked. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Relationship"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    deleteRelationship: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                relationshipId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    invitePerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitePersonRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatedInvitation"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    exportPerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The export. Audited; not stored. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonExport"];
                };
            };
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    erasePerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonRequest"];
            };
        };
        responses: {
            /** @description Anonymized. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    importPeople: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ImportPeopleRequest"];
            };
        };
        responses: {
            /** @description The outcome of every row and the totals. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ImportPeopleResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    exportBusiness: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The export document. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            401: components["responses"]["StepUpOrUnauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getBusinessPage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateBusinessPage: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateBusinessPageRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    setBusinessTrades: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetBusinessTradesRequest"];
            };
        };
        responses: {
            /** @description The business page now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    setBusinessCities: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetBusinessCitiesRequest"];
            };
        };
        responses: {
            /** @description The business page now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    setBusinessPublication: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetBusinessPublicationRequest"];
            };
        };
        responses: {
            /** @description The business page now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    resumeBusinessListing: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The business page now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listBusinessPictures: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPictureList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    arrangeBusinessPictures: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ArrangeBusinessPicturesRequest"];
            };
        };
        responses: {
            /** @description The pictures now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPictureList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    removeBusinessPicture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                mediaId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Every tag (at most 100). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTagRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Tag"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    deleteTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateTag: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTagRequest"];
            };
        };
        responses: {
            /** @description Updated. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Tag"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    tagPerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The person's tags now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonTagList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    untagPerson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                tagId: components["parameters"]["TagId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The person's tags now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonTagList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listPersonNotes: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of notes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonNotePage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    addPersonNote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePersonNoteRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonNote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    deletePersonNote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
                noteId: components["parameters"]["NoteId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listDuplicateCandidates: {
        parameters: {
            query?: {
                status?: "open" | "merged" | "not_duplicate";
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One page of candidates. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DuplicateCandidatePage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    resolveDuplicateCandidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                candidateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResolveDuplicateRequest"];
            };
        };
        responses: {
            /** @description Resolved. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DuplicateCandidate"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    platformForceOwnerTransfer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ForceOwnerTransferRequest"];
            };
        };
        responses: {
            /** @description Transferred. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrganization"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    startMediaUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MediaUploadRequest"];
            };
        };
        responses: {
            /** @description Upload here, then finalize. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaUploadTicket"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    finalizeMediaUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                mediaId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The picture is in place. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Media"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    removeMedia: {
        parameters: {
            query: {
                purpose: components["schemas"]["MediaPurpose"];
                ownerId: string;
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed, or there was none. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listMyNotifications: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InboxPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    markAllNotificationsRead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    markNotificationRead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                itemId: components["parameters"]["ItemId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getMyNotificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreferences"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateMyNotificationPreferences: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NotificationPreferencesInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreferences"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listMyPushSubscriptions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscriptionList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createMyPushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePushSubscriptionRequest"];
            };
        };
        responses: {
            /** @description Already registered. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscription"];
                };
            };
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    deleteMyPushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                subscriptionId: components["parameters"]["SubscriptionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getMyAccountNotificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountNotificationPreferences"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateMyAccountNotificationPreferences: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AccountNotificationPreferencesInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountNotificationPreferences"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getMyWhatsAppConsent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WhatsAppConsent"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateMyWhatsAppConsent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WhatsAppConsentInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WhatsAppConsent"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listMyAccountPushSubscriptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscriptionList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createMyAccountPushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePushSubscriptionRequest"];
            };
        };
        responses: {
            /** @description Already registered. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscription"];
                };
            };
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    deleteMyAccountPushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                subscriptionId: components["parameters"]["SubscriptionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getVapidPublicKey: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VapidPublicKey"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getNotificationSettings: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationSettings"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateNotificationSettings: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NotificationSettingsInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationSettings"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listNotificationTemplates: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationTemplateList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getNotificationTemplate: {
        parameters: {
            query?: {
                locale?: "he" | "en";
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                /** @description A templated kind, e.g. `booking.promoted`; any other answers 404 `template.kind_unknown`. */
                kind: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationTemplate"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateNotificationTemplate: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                /** @description A templated kind, e.g. `booking.promoted`; any other answers 404 `template.kind_unknown`. */
                kind: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NotificationTemplateInput"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationTemplate"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getAnnouncementAllowance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnouncementAllowance"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    sendAnnouncement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnnouncementInput"];
            };
        };
        responses: {
            /** @description Sent. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Announcement"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    listPersonDeliveries: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                personId: components["parameters"]["PersonId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeliveryList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getBilling: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingOverview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateBillingAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description The `version` you last read. A stale value returns 409 `concurrency.conflict`. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateBillingAccountRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingOverview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getSupportContact: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportContact"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    listPlans: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanList"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    listPlanChoices: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanChoiceList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    changePlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePlanRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanChange"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    cancelSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingOverview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    resumeSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingOverview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    listInvoices: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                checkoutId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Checkout"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    receiveBillingWebhook: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider: "fake" | "grow" | "payplus";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            /** @description Received. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WebhookAck"];
                };
            };
            400: components["responses"]["BadRequest"];
            404: components["responses"]["NotFound"];
        };
    };
    verifyWhatsAppWebhook: {
        parameters: {
            query: {
                "hub.mode": string;
                "hub.verify_token": string;
                "hub.challenge": string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The challenge. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/plain": string;
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    receiveWhatsAppWebhook: {
        parameters: {
            query?: never;
            header: {
                "X-Hub-Signature-256": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            /** @description Received. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WhatsAppWebhookAck"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getFakeCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FakeCheckout"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    completeFakeCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CompleteFakeCheckoutRequest"];
            };
        };
        responses: {
            /** @description Where the console continues. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CompleteFakeCheckout"];
                };
            };
            400: components["responses"]["BadRequest"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    platformListSubscriptions: {
        parameters: {
            query?: {
                state?: components["schemas"]["SubscriptionState"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatorSubscriptionList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformGrantCredit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatorSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformSimulateBilling: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SimulateBillingRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatorSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    platformRunBillingJob: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingJobSummary"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformSetPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetPlanRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatorSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    platformRecordPayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordPaymentRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatorSubscription"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    platformSetEntitlementOverride: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                entitlementKey: components["parameters"]["EntitlementKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetEntitlementOverrideRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingOverview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listMyInquiries: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createInquiry: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInquiryRequest"];
            };
        };
        responses: {
            /** @description Created; the conversation as the customer sees it. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inquiry"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    getMyInquiry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inquiry"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    sendMyInquiryMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryMessageRequest"];
            };
        };
        responses: {
            /** @description Sent. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryMessage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    startMyInquiryPhotoUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryPhotoUploadRequest"];
            };
        };
        responses: {
            /** @description The ticket. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaUploadTicket"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    finalizeMyInquiryPhotoUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
                mediaId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The photo. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryPhoto"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    markMyInquiryRead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Marked. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    closeMyInquiry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The conversation now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inquiry"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    openMyInquiryReviewLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryReviewLink"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    listBusinessInquiries: {
        parameters: {
            query?: {
                status?: components["schemas"]["InquiryStatus"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getBusinessInquiry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inquiry"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    sendBusinessInquiryMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryMessageRequest"];
            };
        };
        responses: {
            /** @description Sent. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryMessage"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    startBusinessInquiryPhotoUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryPhotoUploadRequest"];
            };
        };
        responses: {
            /** @description The ticket. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaUploadTicket"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    finalizeBusinessInquiryPhotoUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
                mediaId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The photo. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InquiryPhoto"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    markBusinessInquiryRead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Marked. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    setBusinessInquiryStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryStatusRequest"];
            };
        };
        responses: {
            /** @description The conversation now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inquiry"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            402: components["responses"]["Restricted"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listPublicBusinessReviews: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: number;
            };
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicReviewPage"];
                };
            };
            404: components["responses"]["NotFound"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    previewReviewLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewLinkRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewLinkPreview"];
                };
            };
            404: components["responses"]["NotFound"];
            /** @description `review_request.used` or `review_request.expired`. */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            429: components["responses"]["TooManyRequests"];
        };
    };
    writeReview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WriteReviewRequest"];
            };
        };
        responses: {
            /** @description Published. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WrittenReview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            /** @description `review_request.used` or `review_request.expired`. */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    reportReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportReviewRequest"];
            };
        };
        responses: {
            /** @description Reported. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    listBusinessReviews: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: number;
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessReviewPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    replyToReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplyToReviewRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessReview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    reportBusinessReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportReviewRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessReview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listReviewRequests: {
        parameters: {
            query?: {
                /** @description The `id` of the last item on the previous page. */
                before?: components["parameters"]["Before"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewRequestPage"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createReviewRequest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateReviewRequestRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatedReviewRequest"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    getBusinessVerification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessVerification"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    submitBusinessVerification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitVerificationRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessVerification"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    platformListVerifications: {
        parameters: {
            query?: {
                status?: "pending" | "approved" | "rejected" | "suspended";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VerificationQueue"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformGetVerification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VerificationCase"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    platformDecideVerification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VerificationDecisionRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VerificationQueueItem"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    platformListReportedReviews: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModerationQueue"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformModerateReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ModerationDecisionRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModerationItem"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createComplaint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inquiryId: components["parameters"]["InquiryId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateComplaintRequest"];
            };
        };
        responses: {
            /** @description Created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Complaint"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            429: components["responses"]["TooManyRequests"];
        };
    };
    listMyComplaints: {
        parameters: {
            query?: {
                inquiryId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ComplaintList"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    getMyComplaint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Complaint"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    listBusinessComplaints: {
        parameters: {
            query?: {
                status?: "open" | "closed";
            };
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ComplaintList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getBusinessComplaint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Complaint"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    answerComplaint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnswerComplaintRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Complaint"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listBusinessLicences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LicenceList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    submitBusinessLicence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitLicenceRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LicenceTrade"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
            503: components["responses"]["ServiceUnavailable"];
        };
    };
    platformListComplaints: {
        parameters: {
            query?: {
                status?: "open" | "closed";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ComplaintList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformDecideComplaint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                complaintId: components["parameters"]["ComplaintId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DecideComplaintRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Complaint"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    platformGetLicences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LicenceCaseList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    platformDecideLicence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organizationId: components["parameters"]["OrganizationId"];
                licenceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LicenceDecisionRequest"];
            };
        };
        responses: {
            /** @description OK. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LicenceCase"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
}
