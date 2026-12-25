-- Notification preferences and push devices of a marketplace customer, kept on the account rather than in one
-- business (QA polish, 2026-12-25; docs/56 section 1.6). A customer has no membership in the businesses they contact:
-- the inquiry made them a person of each business (source `inquiry`), and the notification pipeline addresses that
-- person. The account decides, for every business at once:
--
-- 1. notifications.account_preferences: push on or off for replies to their inquiries (`inquiry.reply`) and for
--    review requests (`review.request`). The in-app inbox is always on. No row means both on.
-- 2. notifications.account_push_subscriptions: the account's devices; the delivery job sends a customer's push to these
--    as well as to any device the person registered inside a business.
--
-- Both are the account's own rows (row-level security on app.user_account_id); the worker's delivery job reads them as
-- the platform role.

CREATE TABLE notifications.account_preferences (
    user_account_id uuid NOT NULL,
    inquiry_replies_push boolean NOT NULL,
    review_requests_push boolean NOT NULL,
    version integer NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT account_preferences_pkey PRIMARY KEY (user_account_id),
    CONSTRAINT account_preferences_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE,
    CONSTRAINT account_preferences_version_check CHECK (version >= 1)
);

CREATE TABLE notifications.account_push_subscriptions (
    user_account_id uuid NOT NULL,
    id uuid NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    device_label text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    last_success_at timestamp with time zone,
    CONSTRAINT account_push_subscriptions_pkey PRIMARY KEY (id),
    CONSTRAINT account_push_subscriptions_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE,
    CONSTRAINT account_push_subscriptions_auth_check CHECK (length(auth) >= 1 AND length(auth) <= 64),
    CONSTRAINT account_push_subscriptions_device_label_check CHECK (length(device_label) >= 1 AND length(device_label) <= 60),
    CONSTRAINT account_push_subscriptions_endpoint_check CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 2048),
    CONSTRAINT account_push_subscriptions_p256dh_check CHECK (length(p256dh) >= 1 AND length(p256dh) <= 128)
);

CREATE UNIQUE INDEX ux_account_push_subscriptions_endpoint ON notifications.account_push_subscriptions (user_account_id, endpoint);

ALTER TABLE notifications.account_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY account_preferences_app ON notifications.account_preferences TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
CREATE POLICY account_preferences_platform ON notifications.account_preferences TO $platform_role$ USING (true);

ALTER TABLE notifications.account_push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY account_push_subscriptions_app ON notifications.account_push_subscriptions TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
CREATE POLICY account_push_subscriptions_platform ON notifications.account_push_subscriptions TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON TABLE notifications.account_preferences TO $app_role$;
GRANT SELECT ON TABLE notifications.account_preferences TO $platform_role$;

GRANT SELECT, INSERT, DELETE ON TABLE notifications.account_push_subscriptions TO $app_role$;
GRANT SELECT, DELETE ON TABLE notifications.account_push_subscriptions TO $platform_role$;
GRANT UPDATE (last_success_at) ON TABLE notifications.account_push_subscriptions TO $platform_role$;

-- The delivery job finds the account behind a business's person to apply the account's switches and devices.
GRANT SELECT (user_account_id) ON TABLE people.people TO $platform_role$;
