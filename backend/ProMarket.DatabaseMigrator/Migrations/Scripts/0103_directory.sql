-- The directory read model (docs/54 section 2, docs/58 task M-3): the one cross-tenant read path. A row exists only for
-- a business that is public now (rule R-1 as stored in marketplace.businesses.listed, the organization active, the
-- business approved, its subscription live) and holds public fields only: no person, no phone number, no
-- verification number, no subscription.
--
-- - Written by DirectoryIndex: in the owner's own transaction after every change of the page (the app role, its own
--   organization only, by row-level security), and by the daily full rebuild that repairs drift (the platform role).
-- - Read by the anonymous directory routes as the platform role (DatabaseRole.Platform); there is no public role.
-- - organization_id on both tables, so platform_admin.delete_organization (0023) removes them with the organization.
-- - rating_avg, rating_count and response_minutes_p50 are hooks: reviews (M-8) and inquiries (M-5) write them, and a
--   refresh keeps them and re-ranks. Until then they are empty and the ranking treats them as neutral.

CREATE TABLE marketplace.directory_entries (
    organization_id      uuid PRIMARY KEY REFERENCES marketplace.businesses (organization_id),
    slug                 text NOT NULL UNIQUE,
    display_name         text NOT NULL,
    -- The first 160 characters of the about text, for the result card and the free-text search.
    summary              text,
    cover_media_id       uuid,
    rating_avg           numeric(3, 2) CHECK (rating_avg BETWEEN 1 AND 5),
    rating_count         int NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
    years_in_business    int,
    verified             boolean NOT NULL,
    price_from_ils       int,
    response_minutes_p50 int CHECK (response_minutes_p50 >= 0),
    rank_score           numeric(7, 6) NOT NULL,
    listed_since         timestamptz NOT NULL,
    updated_at           timestamptz NOT NULL
);
CREATE INDEX ix_directory_entries_rank ON marketplace.directory_entries (rank_score DESC, slug);

-- Which trade and city pairs a listed business serves: its trades times its service cities.
CREATE TABLE marketplace.directory_trade_city (
    organization_id uuid NOT NULL REFERENCES marketplace.directory_entries (organization_id) ON DELETE CASCADE,
    trade_id        uuid NOT NULL REFERENCES marketplace.trades (id),
    city_id         uuid NOT NULL REFERENCES marketplace.cities (id),
    PRIMARY KEY (trade_id, city_id, organization_id)
);
CREATE INDEX ix_directory_trade_city_city ON marketplace.directory_trade_city (city_id, organization_id);
CREATE INDEX ix_directory_trade_city_organization ON marketplace.directory_trade_city (organization_id);

ALTER TABLE marketplace.directory_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.directory_trade_city ENABLE ROW LEVEL SECURITY;

CREATE POLICY directory_entries_app ON marketplace.directory_entries TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY directory_trade_city_app ON marketplace.directory_trade_city TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

-- The platform role reads every row (the directory) and writes them in the daily rebuild.
CREATE POLICY directory_entries_platform ON marketplace.directory_entries TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY directory_trade_city_platform ON marketplace.directory_trade_city TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace.directory_entries, marketplace.directory_trade_city TO $app_role$;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace.directory_entries, marketplace.directory_trade_city TO $platform_role$;
