CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'guard')),
  active boolean NOT NULL DEFAULT true,
  -- Bumped to sign the user out everywhere (password change, deactivation).
  token_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));

-- The people visitors come to see.
CREATE TABLE hosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  department text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Reception tablets. A tablet is paired once and then keeps a long-lived device cookie.
CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  pairing_code_hash text,
  pairing_expires_at timestamptz,
  paired_at timestamptz,
  token_version integer NOT NULL DEFAULT 0,
  revoked boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_no bigserial NOT NULL UNIQUE,
  -- Only a SHA-256 hash of the badge code is stored.
  badge_hash text NOT NULL UNIQUE,
  visitor_name text NOT NULL,
  company text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  purpose text NOT NULL DEFAULT '',
  host_id uuid REFERENCES hosts(id) ON DELETE SET NULL,
  host_name text NOT NULL,
  photo bytea,
  status text NOT NULL CHECK (status IN ('expected', 'registered', 'on_site', 'left', 'cancelled')),
  source text NOT NULL CHECK (source IN ('kiosk', 'staff')),
  device_id uuid REFERENCES devices(id) ON DELETE SET NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  badge_expires_at timestamptz NOT NULL,
  checked_in_at timestamptz,
  checked_in_by text,
  checked_out_at timestamptz,
  checked_out_by text,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX visits_status_idx ON visits (status);
CREATE INDEX visits_registered_idx ON visits (registered_at DESC);

-- Every arrival, departure and admin change, for the audit log.
CREATE TABLE events (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  visit_id uuid REFERENCES visits(id) ON DELETE SET NULL,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX events_at_idx ON events (at DESC);
CREATE INDEX events_visit_idx ON events (visit_id);

CREATE TABLE settings (
  id integer PRIMARY KEY CHECK (id = 1),
  data jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO settings (id) VALUES (1);
