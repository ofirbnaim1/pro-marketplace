-- Acceptance of the terms of use and the privacy policy (task LEGAL-1; docs/legal/README.md, privacy policy 5.5).
--
-- One row per account and per version of the legal documents it accepted: which version (id and the SHA-256 of the
-- two Hebrew texts, from docs/legal/terms-version.json), when, from which app and why (first sign-up, or a newer
-- version). No IP address and no device data: the privacy policy (section 2.4) names the IP for security only, and
-- proof that this account ticked this version needs neither (data minimization, flagged for the lawyer).
--
-- Erasure of the account (DELETE /me): the row stays, unlinked (`user_account_id` becomes NULL). Privacy policy 8.4
-- says consent records are kept without name or address; the lawyer decides the period and whether to delete them
-- instead (docs/legal/data-inventory.md, "Terms acceptance").

CREATE TABLE identity.terms_acceptances (
    id uuid NOT NULL,
    user_account_id uuid,
    version text NOT NULL,
    content_hash text NOT NULL,
    app text NOT NULL,
    reason text NOT NULL,
    accepted_at timestamp with time zone NOT NULL,
    CONSTRAINT terms_acceptances_pkey PRIMARY KEY (id),
    CONSTRAINT terms_acceptances_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE SET NULL,
    CONSTRAINT terms_acceptances_version_check CHECK (version ~ '^[a-z0-9._-]{1,40}$'),
    CONSTRAINT terms_acceptances_hash_check CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT terms_acceptances_app_check CHECK (app = ANY (ARRAY['client_web'::text, 'console'::text])),
    CONSTRAINT terms_acceptances_reason_check CHECK (reason = ANY (ARRAY['sign_up'::text, 'new_version'::text]))
);

-- One acceptance per account and version: a second tick of the same version is a no-op in the service.
CREATE UNIQUE INDEX ux_terms_acceptances_account_version ON identity.terms_acceptances USING btree (user_account_id, version) WHERE user_account_id IS NOT NULL;
CREATE INDEX ix_terms_acceptances_account ON identity.terms_acceptances USING btree (user_account_id, accepted_at DESC);

-- The caller's own rows only. No platform-role policy or grant: nothing in the worker or the operator console reads
-- acceptances yet (least privilege); add them with the retention job the lawyer's period needs.
ALTER TABLE identity.terms_acceptances ENABLE ROW LEVEL SECURITY;
CREATE POLICY terms_acceptances_app ON identity.terms_acceptances TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);

-- Append-only for the API: an acceptance is never edited or removed by the app.
GRANT SELECT, INSERT ON TABLE identity.terms_acceptances TO $app_role$;
