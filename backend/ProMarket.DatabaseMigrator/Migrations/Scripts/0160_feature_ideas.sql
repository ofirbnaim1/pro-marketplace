-- Feature ideas (2026-12-25, owner's decision): anyone with an account, a professional in the console or a customer in
-- the customer app, writes an idea for ProMarket. The author sees their own ideas with the status and the team's
-- answer; the operator reads every idea and moves it through new → reviewing → planned → done, or declined.
--
-- An idea belongs to the account, not to a business: row-level security on app.user_account_id lets the application
-- role read and add only the account's own rows, and it never changes them. The operator's screen runs as the
-- platform role, which reads every idea and may change only its status, its answer and who answered. Deleting the
-- account deletes its ideas (privacy policy section 7).

CREATE TABLE marketplace.feature_ideas (
    id uuid NOT NULL,
    user_account_id uuid NOT NULL,
    app text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    details text,
    status text NOT NULL,
    response text,
    responded_by uuid,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT feature_ideas_pkey PRIMARY KEY (id),
    CONSTRAINT feature_ideas_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE,
    CONSTRAINT feature_ideas_app_check CHECK (app IN ('client', 'console')),
    CONSTRAINT feature_ideas_kind_check CHECK (kind IN ('new', 'improvement')),
    CONSTRAINT feature_ideas_title_check CHECK (length(title) >= 3 AND length(title) <= 120),
    CONSTRAINT feature_ideas_details_check CHECK (details IS NULL OR (length(details) >= 1 AND length(details) <= 2000)),
    CONSTRAINT feature_ideas_status_check CHECK (status IN ('new', 'reviewing', 'planned', 'done', 'declined')),
    CONSTRAINT feature_ideas_response_check CHECK (response IS NULL OR (length(response) >= 1 AND length(response) <= 500))
);

CREATE INDEX ix_feature_ideas_account ON marketplace.feature_ideas (user_account_id, created_at DESC);
CREATE INDEX ix_feature_ideas_status ON marketplace.feature_ideas (status, created_at DESC);

ALTER TABLE marketplace.feature_ideas ENABLE ROW LEVEL SECURITY;
CREATE POLICY feature_ideas_app ON marketplace.feature_ideas TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
CREATE POLICY feature_ideas_platform ON marketplace.feature_ideas TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT ON TABLE marketplace.feature_ideas TO $app_role$;
GRANT SELECT ON TABLE marketplace.feature_ideas TO $platform_role$;
GRANT UPDATE (status, response, responded_by, updated_at) ON TABLE marketplace.feature_ideas TO $platform_role$;
