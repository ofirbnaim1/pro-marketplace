-- Operator second factor and operator access log (SEC-3, 2026-12-25; docs/security/security-procedures.md).
--
-- 1. platform_admin.operator_mfa: one TOTP secret per operator, encrypted by the API (AES-256-GCM, a key derived from
--    the verification data key), never readable as text here. `confirmed_at` is null while the operator is only
--    enrolling; `pending_*` holds a replacement secret (a new phone) until its first code is confirmed. `last_used_step` stops a code being used twice; `failed_attempts` and `locked_until` slow guessing.
-- 2. platform_admin.operator_recovery_codes: ten single-use codes per operator, stored as SHA-256 hashes.
-- 3. platform_admin.operator_mfa_sessions: which operator sign-in (the access token's `auth_time`) passed the second
--    factor, and when it last did (the step-up window for sensitive actions).
-- 4. platform_admin.operator_access_log: one row per call to an operator route: who, which route, which record by
--    id, and the outcome. It holds no request body, no query string, no message text and no phone number. Append-only:
--    the platform role may read and insert, never change or delete.
--
-- Only the platform role touches these tables; the tenant (app) role has no grant on them.

CREATE TABLE platform_admin.operator_mfa (
    operator_id uuid NOT NULL,
    secret_cipher bytea NOT NULL,
    key_version integer NOT NULL,
    pending_secret_cipher bytea,
    pending_key_version integer,
    confirmed_at timestamp with time zone,
    last_used_step bigint NOT NULL DEFAULT -1,
    failed_attempts integer NOT NULL DEFAULT 0,
    locked_until timestamp with time zone,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT operator_mfa_pkey PRIMARY KEY (operator_id),
    CONSTRAINT operator_mfa_operator_fkey FOREIGN KEY (operator_id) REFERENCES platform_admin.operators(id) ON DELETE CASCADE,
    CONSTRAINT operator_mfa_failed_attempts_check CHECK (failed_attempts >= 0)
);

CREATE TABLE platform_admin.operator_recovery_codes (
    id uuid NOT NULL,
    operator_id uuid NOT NULL,
    code_hash bytea NOT NULL,
    created_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    CONSTRAINT operator_recovery_codes_pkey PRIMARY KEY (id),
    CONSTRAINT operator_recovery_codes_operator_fkey FOREIGN KEY (operator_id) REFERENCES platform_admin.operators(id) ON DELETE CASCADE,
    CONSTRAINT operator_recovery_codes_hash_key UNIQUE (operator_id, code_hash)
);

CREATE TABLE platform_admin.operator_mfa_sessions (
    operator_id uuid NOT NULL,
    auth_time bigint NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT operator_mfa_sessions_pkey PRIMARY KEY (operator_id, auth_time),
    CONSTRAINT operator_mfa_sessions_operator_fkey FOREIGN KEY (operator_id) REFERENCES platform_admin.operators(id) ON DELETE CASCADE
);

CREATE TABLE platform_admin.operator_access_log (
    id uuid NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    operator_id uuid NOT NULL,
    action text NOT NULL,
    method text NOT NULL,
    route text NOT NULL,
    target_type text,
    target_id uuid,
    outcome text NOT NULL,
    correlation_id text NOT NULL,
    CONSTRAINT operator_access_log_pkey PRIMARY KEY (id),
    CONSTRAINT operator_access_log_outcome_check CHECK (outcome IN ('allowed', 'mfa_required', 'mfa_enrollment_required', 'step_up_required'))
);

CREATE INDEX ix_operator_access_log_time ON platform_admin.operator_access_log (occurred_at DESC);
CREATE INDEX ix_operator_access_log_target ON platform_admin.operator_access_log (target_id, occurred_at DESC) WHERE target_id IS NOT NULL;
CREATE INDEX ix_operator_access_log_operator ON platform_admin.operator_access_log (operator_id, occurred_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE platform_admin.operator_mfa TO $platform_role$;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE platform_admin.operator_recovery_codes TO $platform_role$;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE platform_admin.operator_mfa_sessions TO $platform_role$;
GRANT SELECT, INSERT ON TABLE platform_admin.operator_access_log TO $platform_role$;
