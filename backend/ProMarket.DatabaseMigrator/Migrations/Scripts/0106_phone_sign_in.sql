-- Phone sign-in with a one-time code sent by WhatsApp (docs/58 task M-6, decision D-2, docs/56 section 3).
--
-- 1. An account may have a verified Israeli mobile number as a sign-in, and an account made by phone sign-in has no
--    email until the person adds one: `email` becomes nullable, `phone_e164` is unique among accounts.
-- 2. identity.phone_sign_in_challenges holds one row per code sent: the code only as an HMAC-SHA256 under the API's
--    phone sign-in key (never the code), its expiry, the wrong tries and when it was used. Rows live one day.
-- 3. The SECURITY DEFINER lookups the API needs before it knows the account id (row-level security would hide the
--    row): find the account of a phone, and the account of a sign-in now also says whether its phone is verified.

ALTER TABLE identity.user_accounts ALTER COLUMN email DROP NOT NULL;

ALTER TABLE identity.user_accounts
    ADD COLUMN phone_e164 text,
    ADD COLUMN phone_verified_at timestamp with time zone,
    ADD CONSTRAINT user_accounts_phone_e164_check CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    ADD CONSTRAINT user_accounts_phone_verified_check CHECK (phone_verified_at IS NULL OR phone_e164 IS NOT NULL),
    ADD CONSTRAINT user_accounts_contact_check CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL);

CREATE UNIQUE INDEX ux_user_accounts_phone ON identity.user_accounts USING btree (phone_e164) WHERE phone_e164 IS NOT NULL;

GRANT UPDATE (phone_e164) ON TABLE identity.user_accounts TO $app_role$;
GRANT UPDATE (phone_verified_at) ON TABLE identity.user_accounts TO $app_role$;

CREATE TABLE identity.phone_sign_in_challenges (
    id uuid NOT NULL,
    phone_e164 text NOT NULL,
    -- `sign_in` from the sign-in screen; `link` when a signed-in account adds its phone (then account_id is set).
    purpose text NOT NULL,
    account_id uuid,
    code_hash bytea NOT NULL,
    channel text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer NOT NULL,
    consumed_at timestamp with time zone,
    -- A newer code for the same phone and purpose replaces this one.
    superseded_at timestamp with time zone,
    CONSTRAINT phone_sign_in_challenges_pkey PRIMARY KEY (id),
    CONSTRAINT phone_sign_in_challenges_phone_check CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT phone_sign_in_challenges_purpose_check CHECK (purpose = ANY (ARRAY['sign_in'::text, 'link'::text])),
    CONSTRAINT phone_sign_in_challenges_link_check CHECK ((purpose = 'link') = (account_id IS NOT NULL)),
    CONSTRAINT phone_sign_in_challenges_hash_check CHECK (length(code_hash) = 32),
    CONSTRAINT phone_sign_in_challenges_channel_check CHECK (channel ~ '^[a-z_]{1,20}$'),
    CONSTRAINT phone_sign_in_challenges_attempts_check CHECK (attempts >= 0 AND attempts <= max_attempts),
    CONSTRAINT phone_sign_in_challenges_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX ix_phone_sign_in_challenges_phone ON identity.phone_sign_in_challenges USING btree (phone_e164, purpose, created_at DESC);
CREATE INDEX ix_phone_sign_in_challenges_created ON identity.phone_sign_in_challenges USING btree (created_at);

-- Not tenant data and read before any account is known; only the API's role touches it, through these grants.
GRANT SELECT, INSERT, DELETE ON TABLE identity.phone_sign_in_challenges TO $app_role$;
GRANT UPDATE (attempts, consumed_at, superseded_at) ON TABLE identity.phone_sign_in_challenges TO $app_role$;

CREATE FUNCTION identity.find_account_by_phone(phone text) RETURNS TABLE(id uuid, status text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT a.id, a.status FROM identity.user_accounts a WHERE a.phone_e164 = find_account_by_phone.phone
$$;

REVOKE ALL ON FUNCTION identity.find_account_by_phone(text) FROM PUBLIC;
GRANT ALL ON FUNCTION identity.find_account_by_phone(text) TO $app_role$;

-- The sign-in lookup gains the phone and its verification; same arguments, so the callers keep working.
DROP FUNCTION identity.find_account_by_external_identity(text, text);

CREATE FUNCTION identity.find_account_by_external_identity(issuer text, subject text) RETURNS TABLE(id uuid, email text, email_verified boolean, display_name text, locale text, status text, mfa_enabled boolean, identity_synced_at timestamp with time zone, phone_e164 text, phone_verified boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT a.id, a.email, a.email_verified, a.display_name, a.locale, a.status, a.mfa_enabled, a.identity_synced_at,
           a.phone_e164, a.phone_verified_at IS NOT NULL
    FROM identity.external_identities e
    JOIN identity.user_accounts a ON a.id = e.user_account_id
    WHERE e.issuer = find_account_by_external_identity.issuer
      AND e.subject = find_account_by_external_identity.subject
$$;

REVOKE ALL ON FUNCTION identity.find_account_by_external_identity(text, text) FROM PUBLIC;
GRANT ALL ON FUNCTION identity.find_account_by_external_identity(text, text) TO $app_role$;
