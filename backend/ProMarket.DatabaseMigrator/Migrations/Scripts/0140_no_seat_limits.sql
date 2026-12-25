-- No seat limits and no Team plan (owner decision 2026-12-25, docs/claude-memory/decisions.md D-24).
--
-- - Every plan lets a business add as many owners, admins and staff as it wants: the `staff.max` entitlement goes
--   from every plan version and from every operator override, and the API no longer counts seats.
-- - The `team` plan (ILS 129) is no longer sold. The plans are `trial` (ILS 0, 30 days), `founders` (ILS 49, price
--   locked, at most 50 per area) and `pro` (ILS 69).
-- - A business on `team`, or with a downgrade or upgrade pending to it, moves to `pro`. A paid month already charged at
--   the Team price is not refunded here (there are no paying businesses yet); the next renewal is charged at Pro.
-- - Checkout sessions and invoices keep their history: when one refers to the Team version, the version stays as a
--   hidden (not public) row so the history still reads "צוות"; otherwise the plan and its version are deleted.

-- Seats -----------------------------------------------------------------------------------------------------------

DELETE FROM billing.plan_entitlements WHERE key = 'staff.max';
DELETE FROM billing.entitlement_overrides WHERE key = 'staff.max';

-- Team subscriptions move to Pro ------------------------------------------------------------------------------------

INSERT INTO billing.subscription_events (organization_id, id, subscription_id, from_state, to_state, cause, actor_type, occurred_at, data)
SELECT organization_id, gen_random_uuid(), id, state, state, 'plan_retired', 'system', now(), '{"from":"team","to":"pro"}'::jsonb
FROM billing.subscriptions
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba';

UPDATE billing.subscriptions
SET plan_version_id = '00000000-0000-7000-8000-0000000000b8',
    -- A downgrade from Team to Pro is already where it was going.
    pending_plan_version_id = CASE WHEN pending_plan_version_id = '00000000-0000-7000-8000-0000000000b8' THEN NULL ELSE pending_plan_version_id END,
    updated_at = now(), version = version + 1
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba';

-- A change scheduled to Team lands on Pro instead (and on nothing when the business is on Pro already).
UPDATE billing.subscriptions
SET pending_plan_version_id = CASE WHEN plan_version_id = '00000000-0000-7000-8000-0000000000b8' THEN NULL ELSE '00000000-0000-7000-8000-0000000000b8'::uuid END,
    updated_at = now(), version = version + 1
WHERE pending_plan_version_id = '00000000-0000-7000-8000-0000000000ba';

-- Open checkouts for Team can no longer be paid.
UPDATE billing.checkout_sessions SET status = 'canceled', completed_at = now()
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba' AND status = 'pending';

-- The Team plan goes -----------------------------------------------------------------------------------------------

DELETE FROM billing.plan_entitlements WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM billing.checkout_sessions WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba')
       OR EXISTS (SELECT 1 FROM billing.invoices WHERE plan_version_id = '00000000-0000-7000-8000-0000000000ba') THEN
        UPDATE billing.plan_versions SET is_public = false WHERE id = '00000000-0000-7000-8000-0000000000ba';
    ELSE
        DELETE FROM billing.plan_versions WHERE id = '00000000-0000-7000-8000-0000000000ba';
        DELETE FROM billing.plans WHERE id = '00000000-0000-7000-8000-0000000000b9';
    END IF;
END
$$;
