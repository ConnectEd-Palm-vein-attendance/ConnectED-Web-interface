-- ConnectEd web interface: accounts, sessions, account activity.
-- Idempotent: safe to run more than once (npm run db:migrate).
-- Attendance data is NOT stored here: it stays on the CSG side / synthetic dataset.

CREATE TABLE IF NOT EXISTS schools (
  school_id  text PRIMARY KEY,
  name       text NOT NULL,
  county     text NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text        NOT NULL CHECK (length(btrim(name)) >= 2),
  email                text        NOT NULL CHECK (email = lower(email) AND email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  role                 text        NOT NULL CHECK (role IN ('SYSTEM_ADMIN','SCHOOL_ADMIN','HEAD_TEACHER','CLASS_TEACHER','COUNSELLOR')),
  school_id            text        REFERENCES schools(school_id),
  class_id             text,
  active               boolean     NOT NULL DEFAULT true,
  must_change_password boolean     NOT NULL DEFAULT true,
  password_hash        text        NOT NULL,
  failed_attempts      integer     NOT NULL DEFAULT 0,
  locked_until         timestamptz,
  last_login_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           text        NOT NULL,
  -- platform admins belong to no school; everyone else belongs to exactly one
  CONSTRAINT users_school_scope CHECK ((role = 'SYSTEM_ADMIN') = (school_id IS NULL)),
  -- a class teacher has an assigned class; nobody else does
  CONSTRAINT users_class_scope CHECK ((role = 'CLASS_TEACHER') = (class_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);
CREATE INDEX IF NOT EXISTS users_school_idx ON users (school_id);

-- Browser sessions: the cookie holds a random token; only its SHA-256 is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text        NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS account_events (
  id     bigserial PRIMARY KEY,
  at     timestamptz NOT NULL DEFAULT now(),
  actor  text        NOT NULL,
  action text        NOT NULL CHECK (action IN ('CREATED','DISABLED','ENABLED','PASSWORD_RESET','PASSWORD_CHANGED','SIGN_IN_FAILED','LOCKED')),
  target text        NOT NULL
);
CREATE INDEX IF NOT EXISTS account_events_at_idx ON account_events (at DESC);

INSERT INTO schools (school_id, name, county)
VALUES ('SCH-0001', 'Mwangaza Primary School', 'Sample county')
ON CONFLICT (school_id) DO NOTHING;
