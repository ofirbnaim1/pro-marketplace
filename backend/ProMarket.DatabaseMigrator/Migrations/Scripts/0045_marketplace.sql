-- The marketplace module, first slice (docs/52 section 3, docs/58 task M-1): trades and cities as global reference
-- data, and per business (one per organization) its page fields, trades, service cities, price lines and pictures.
--
-- - Reference tables (trades, cities) are not tenant data: no organization_id and no row-level security, like
--   identity.rate_counters. Both runtime roles read them; only migrations write them.
-- - Tenant tables carry organization_id, so platform_admin.delete_organization (0023) removes them with the
--   organization, and have RLS for the app role as in 0025. The platform role gets SELECT for the public business
--   page and the directory read model (docs/54) that read across tenants; none of these tables holds a person's data.
-- - `listed` is rule R-1 (docs/51), computed and written by MarketplaceService, never by the client.

CREATE SCHEMA marketplace;

CREATE TABLE marketplace.trades (
    id       uuid PRIMARY KEY,
    slug     text NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'),
    name_he  text NOT NULL CHECK (length(name_he) BETWEEN 1 AND 40),
    licensed boolean NOT NULL DEFAULT false,
    active   boolean NOT NULL DEFAULT true,
    position smallint NOT NULL
);

CREATE TABLE marketplace.cities (
    id        uuid PRIMARY KEY,
    slug      text NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'),
    name_he   text NOT NULL CHECK (length(name_he) BETWEEN 1 AND 40),
    area_slug text NOT NULL CHECK (area_slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'),
    active    boolean NOT NULL DEFAULT true,
    position  smallint NOT NULL
);

-- The organization keeps the name and the slug (/p/<slug>); this row holds what only a business has.
CREATE TABLE marketplace.businesses (
    organization_id     uuid PRIMARY KEY REFERENCES organizations.organizations (id),
    about               text CHECK (length(about) BETWEEN 1 AND 1500),
    years_in_business   smallint CHECK (years_in_business BETWEEN 0 AND 80),
    verification_status text NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
    listed              boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL,
    updated_at          timestamptz NOT NULL,
    version             bigint NOT NULL DEFAULT 0
);

CREATE TABLE marketplace.business_trades (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    trade_id        uuid NOT NULL REFERENCES marketplace.trades (id),
    PRIMARY KEY (organization_id, trade_id)
);
CREATE INDEX ix_business_trades_trade ON marketplace.business_trades (trade_id);

CREATE TABLE marketplace.business_cities (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    city_id         uuid NOT NULL REFERENCES marketplace.cities (id),
    PRIMARY KEY (organization_id, city_id)
);
CREATE INDEX ix_business_cities_city ON marketplace.business_cities (city_id);

-- Prices in whole ILS including VAT (R-8); no price at all means "ask for a quote".
CREATE TABLE marketplace.price_lines (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id              uuid NOT NULL,
    label           text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
    price_from_ils  int CHECK (price_from_ils BETWEEN 0 AND 1000000),
    price_to_ils    int CHECK (price_to_ils BETWEEN 0 AND 1000000),
    position        smallint NOT NULL,
    PRIMARY KEY (organization_id, id),
    CHECK (price_from_ils IS NULL OR price_to_ils IS NULL OR price_from_ils <= price_to_ils)
);

-- Pictures of work: the bytes and their status are the Media module's (media.media_objects).
CREATE TABLE marketplace.business_pictures (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    media_id        uuid NOT NULL,
    position        smallint NOT NULL,
    caption         text CHECK (length(caption) BETWEEN 1 AND 120),
    PRIMARY KEY (organization_id, media_id),
    FOREIGN KEY (organization_id, media_id) REFERENCES media.media_objects (organization_id, id)
);

ALTER TABLE marketplace.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.business_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.business_cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.price_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.business_pictures ENABLE ROW LEVEL SECURITY;

CREATE POLICY businesses_app ON marketplace.businesses TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY business_trades_app ON marketplace.business_trades TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY business_cities_app ON marketplace.business_cities TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY price_lines_app ON marketplace.price_lines TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY business_pictures_app ON marketplace.business_pictures TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

CREATE POLICY businesses_platform ON marketplace.businesses TO $platform_role$ USING (true);
CREATE POLICY business_trades_platform ON marketplace.business_trades TO $platform_role$ USING (true);
CREATE POLICY business_cities_platform ON marketplace.business_cities TO $platform_role$ USING (true);
CREATE POLICY price_lines_platform ON marketplace.price_lines TO $platform_role$ USING (true);
CREATE POLICY business_pictures_platform ON marketplace.business_pictures TO $platform_role$ USING (true);

GRANT USAGE ON SCHEMA marketplace TO $app_role$;
GRANT SELECT ON marketplace.trades, marketplace.cities TO $app_role$;
-- A business row is never deleted by the app; the organization's removal deletes it (0023).
GRANT SELECT, INSERT, UPDATE ON marketplace.businesses TO $app_role$;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    marketplace.business_trades, marketplace.business_cities, marketplace.price_lines, marketplace.business_pictures
TO $app_role$;

GRANT USAGE ON SCHEMA marketplace TO $platform_role$;
GRANT SELECT ON
    marketplace.trades, marketplace.cities, marketplace.businesses, marketplace.business_trades,
    marketplace.business_cities, marketplace.price_lines, marketplace.business_pictures
TO $platform_role$;

-- The launch trades and the Sharon area (docs/51 section 1). Fixed ids, so later migrations and tests can name them.
INSERT INTO marketplace.trades (id, slug, name_he, licensed, position) VALUES
    ('00000000-0000-7000-8000-00000000c001'::uuid, 'mizug-avir', 'מיזוג אוויר', false, 1),
    ('00000000-0000-7000-8000-00000000c002'::uuid, 'instalator', 'אינסטלציה', false, 2),
    ('00000000-0000-7000-8000-00000000c003'::uuid, 'chashmal', 'חשמל', true, 3);

INSERT INTO marketplace.cities (id, slug, name_he, area_slug, position) VALUES
    ('00000000-0000-7000-8000-00000000d001'::uuid, 'raanana', 'רעננה', 'sharon', 1),
    ('00000000-0000-7000-8000-00000000d002'::uuid, 'kfar-saba', 'כפר סבא', 'sharon', 2),
    ('00000000-0000-7000-8000-00000000d003'::uuid, 'hod-hasharon', 'הוד השרון', 'sharon', 3),
    ('00000000-0000-7000-8000-00000000d004'::uuid, 'herzliya', 'הרצליה', 'sharon', 4);

-- marketplace.page.edit (docs/52 section 4): the owner role only.
INSERT INTO authz.role_permissions (role_id, permission_key) VALUES
    ('00000000-0000-7000-8000-000000000001'::uuid, 'marketplace.page.edit');
