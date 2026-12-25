-- Referrals (a professional invites a professional) and lifecycle nudges (GROW-2, 2026-12-25).
--
-- The owner wants no marketing or operations staff, so growth and follow-up run by themselves:
--
-- - billing.referral_codes: one stable code per business, made on first use (`?ref=CODE` on the console's address).
-- - billing.referrals: one row per referred business (unique), written when it is opened with a code. The status goes
--   joined -> credited when its first paid month turns the referrer's account into a free month (billing.credits,
--   reason `referral`), or joined -> paid when the referrer was already at the cap (12 a year); a referral credit
--   never hides a business from the referrer's list. The referred business gets a free month too (reason
--   `referral_welcome`), which the existing renewal logic applies at its next renewal.
-- - billing.credits: two more reasons, and `referral_id` ties a credit to its referral (one credit per business per
--   referral, however often the payment is replayed).
-- - notifications.nudge_log: the nudges the daily run sent (trial ends, page not listed, inquiry waiting, payment
--   failed), one row per business, kind and period, so a nudge goes out once.
--
-- Everything is written and read as the platform role: the API checks the caller's permission first (billing.view),
-- the daily run has no tenant. The application role has no access.

ALTER TABLE billing.credits DROP CONSTRAINT credits_reason_check;
ALTER TABLE billing.credits ADD CONSTRAINT credits_reason_check
    CHECK (reason IN ('lead_guarantee', 'operator', 'referral', 'referral_welcome'));
ALTER TABLE billing.credits ADD COLUMN referral_id uuid;
ALTER TABLE billing.credits ADD CONSTRAINT credits_referral_check
    CHECK ((reason IN ('referral', 'referral_welcome')) = (referral_id IS NOT NULL));
CREATE UNIQUE INDEX ux_credits_referral ON billing.credits (organization_id, referral_id) WHERE referral_id IS NOT NULL;

CREATE TABLE billing.referral_codes (
    organization_id uuid NOT NULL REFERENCES organizations.organizations (id),
    code            text NOT NULL,
    created_at      timestamptz NOT NULL,
    PRIMARY KEY (organization_id),
    UNIQUE (code),
    CHECK (code ~ '^[A-Z0-9]{6,12}$')
);

CREATE TABLE billing.referrals (
    id                       uuid NOT NULL,
    referrer_organization_id uuid NOT NULL REFERENCES organizations.organizations (id) ON DELETE CASCADE,
    referred_organization_id uuid NOT NULL REFERENCES organizations.organizations (id) ON DELETE CASCADE,
    code                     text NOT NULL,
    status                   text NOT NULL DEFAULT 'joined' CHECK (status IN ('joined', 'paid', 'credited')),
    created_at               timestamptz NOT NULL,
    paid_at                  timestamptz,
    credited_at              timestamptz,
    PRIMARY KEY (id),
    -- A business is referred once, by one business, and never by itself.
    UNIQUE (referred_organization_id),
    CHECK (referrer_organization_id <> referred_organization_id)
);
CREATE INDEX ix_referrals_referrer ON billing.referrals (referrer_organization_id, created_at DESC);

CREATE TABLE notifications.nudge_log (
    organization_id uuid NOT NULL REFERENCES organizations.organizations (id),
    kind            text NOT NULL CHECK (kind ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
    -- What the nudge is about: the trial's end date, `signup`, an inquiry id, the grace end of a failed payment.
    period_key      text NOT NULL CHECK (length(period_key) BETWEEN 1 AND 100),
    sent_at         timestamptz NOT NULL,
    PRIMARY KEY (organization_id, kind, period_key)
);

ALTER TABLE billing.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications.nudge_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY referral_codes_platform ON billing.referral_codes TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY referrals_platform ON billing.referrals TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY nudge_log_platform ON notifications.nudge_log TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT ON billing.referral_codes TO $platform_role$;
GRANT SELECT, INSERT ON billing.referrals TO $platform_role$;
GRANT UPDATE (status, paid_at, credited_at) ON billing.referrals TO $platform_role$;
GRANT SELECT, INSERT ON notifications.nudge_log TO $platform_role$;
