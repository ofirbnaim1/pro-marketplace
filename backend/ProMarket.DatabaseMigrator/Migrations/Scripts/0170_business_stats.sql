-- Business page statistics (GROW-1, 2026-12-25): the monthly report's first two numbers. One row per business per
-- day holds two counters, how many times the public page was opened and how many times a visitor started to contact
-- the business. Counters only: no address, no user agent, no cookie, no account, so the table holds no personal data.
--
-- The beacon is anonymous and has no tenant, so it writes as the platform role (like the directory and the public
-- page reads), and only for a published business. The business's own console reads its rows through row-level
-- security on app.organization_id. The day is the Israel calendar day, computed by the writer.

CREATE TABLE marketplace.business_stats_daily (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    day date NOT NULL,
    page_views integer NOT NULL DEFAULT 0 CHECK (page_views >= 0),
    contact_starts integer NOT NULL DEFAULT 0 CHECK (contact_starts >= 0),
    PRIMARY KEY (organization_id, day)
);

ALTER TABLE marketplace.business_stats_daily ENABLE ROW LEVEL SECURITY;

CREATE POLICY business_stats_daily_app ON marketplace.business_stats_daily FOR SELECT TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY business_stats_daily_platform ON marketplace.business_stats_daily TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT ON marketplace.business_stats_daily TO $app_role$;
GRANT SELECT, INSERT, UPDATE ON marketplace.business_stats_daily TO $platform_role$;
