-- ConnectEd web interface: accounts, sessions, account activity.
-- Idempotent: safe to run more than once (npm run db:migrate).
-- Attendance and the learner directory are MIRRORED here from the sync hub (the CSG stand-in,
-- later AppSync) by server/mirror.mjs; the hub, not this database, is where phones write.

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

-- ---------------------------------------------------------------------------------
-- Mirror of the sync hub. Ids are the hub's (SCH01, SCH01-F1, SCH01-0010); schools.hub_school_id
-- is the one place the dashboard's SCH-000N ids are mapped to them.
-- ---------------------------------------------------------------------------------
ALTER TABLE schools ADD COLUMN IF NOT EXISTS hub_school_id text UNIQUE;
UPDATE schools SET hub_school_id = 'SCH0' || right(school_id, 1) WHERE hub_school_id IS NULL AND school_id ~ '^SCH-000[1-5]$';

CREATE TABLE IF NOT EXISTS hub_classes (
  class_id  text PRIMARY KEY,
  school_id text NOT NULL REFERENCES schools(school_id),
  name      text NOT NULL,
  form      integer,
  stream    text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS learners (
  student_id     text PRIMARY KEY,
  school_id      text NOT NULL REFERENCES schools(school_id),
  class_id       text NOT NULL,
  admission_no   text NOT NULL,
  gender         text,
  name           text NOT NULL,
  name_simulated boolean NOT NULL DEFAULT false,
  status         text NOT NULL CHECK (status IN ('ACTIVE','WITHDRAWN')),
  consent        text NOT NULL CHECK (consent IN ('UNKNOWN','GRANTED','WITHDRAWN')),
  version        integer NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS learners_school_class_idx ON learners (school_id, class_id);

CREATE TABLE IF NOT EXISTS attendance_records (
  school_id          text NOT NULL REFERENCES schools(school_id),
  date               date NOT NULL,
  student_id         text NOT NULL,
  class_id           text NOT NULL,
  status             text NOT NULL CHECK (status IN ('PRESENT','LATE','ABSENT')),
  reason_code        text,
  capture_method     text,
  captured_at        timestamptz NOT NULL,
  synced_at          timestamptz NOT NULL,
  client_mutation_id text NOT NULL,
  capture_device_id  text NOT NULL,
  sync_attempt_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, date, student_id)
);
CREATE INDEX IF NOT EXISTS attendance_class_date_idx ON attendance_records (school_id, class_id, date);

-- One row per batch a phone delivered (accepted / duplicate / superseded / rejected / retried).
CREATE TABLE IF NOT EXISTS sync_batches (
  school_id   text NOT NULL REFERENCES schools(school_id),
  hub_id      bigint NOT NULL,
  device_id   text NOT NULL,
  received_at timestamptz NOT NULL,
  accepted    integer NOT NULL,
  duplicates  integer NOT NULL,
  stale       integer NOT NULL,
  rejected    integer NOT NULL,
  retried     integer NOT NULL,
  PRIMARY KEY (school_id, hub_id)
);

-- Where each pull stopped. Written in the same transaction as the rows it covers.
CREATE TABLE IF NOT EXISTS hub_checkpoints (
  school_id  text NOT NULL REFERENCES schools(school_id),
  feed       text NOT NULL CHECK (feed IN ('directory','attendance','batches')),
  cursor     text,
  last_ok_at timestamptz,
  last_error text,
  PRIMARY KEY (school_id, feed)
);

-- ---------------------------------------------------------------------------------
-- Analytics (server/analytics/). Everything below is DERIVED from the mirror above and can
-- be rebuilt from it at any time; nothing here is a source of truth except school_calendar.
-- ---------------------------------------------------------------------------------
ALTER TABLE schools ADD COLUMN IF NOT EXISTS constituency text;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS ward text;

-- Which days registers are expected. school_id NULL = applies to every school (the national
-- calendar); a school's own rows add to it (e.g. a CLOSURE for a flood). With no TERM rows the
-- analytics fall back to "days on which any register arrived" and say so.
CREATE TABLE IF NOT EXISTS school_calendar (
  id        bigserial PRIMARY KEY,
  school_id text REFERENCES schools(school_id) ON DELETE CASCADE,
  kind      text NOT NULL CHECK (kind IN ('TERM','HOLIDAY','CLOSURE')),
  name      text NOT NULL CHECK (length(btrim(name)) >= 1),
  starts_on date NOT NULL,
  ends_on   date NOT NULL,
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS school_calendar_school_idx ON school_calendar (school_id, starts_on);

-- Days whose attendance changed since the summaries were last rebuilt. Written by
-- mirror.applyAttendance in the same transaction as the marks themselves.
CREATE TABLE IF NOT EXISTS att_dirty (
  school_id text NOT NULL,
  date      date NOT NULL,
  PRIMARY KEY (school_id, date)
);

-- One row per class, day and gender: the base every dashboard total is summed from.
CREATE TABLE IF NOT EXISTS att_daily (
  school_id text    NOT NULL,
  class_id  text    NOT NULL,
  date      date    NOT NULL,
  gender    text    NOT NULL DEFAULT '',
  marked    integer NOT NULL,
  present   integer NOT NULL,
  late      integer NOT NULL,
  absent    integer NOT NULL,
  PRIMARY KEY (school_id, date, class_id, gender)
);
CREATE INDEX IF NOT EXISTS att_daily_class_idx ON att_daily (school_id, class_id, date);

-- First deployment: summarise everything already mirrored.
INSERT INTO att_dirty (school_id, date)
SELECT DISTINCT school_id, date FROM attendance_records
WHERE NOT EXISTS (SELECT 1 FROM att_daily)
ON CONFLICT DO NOTHING;

-- Each learner's current position, recomputed on every analytics run.
CREATE TABLE IF NOT EXISTS learner_state (
  student_id      text PRIMARY KEY,
  school_id       text    NOT NULL,
  class_id        text    NOT NULL,
  as_of           date    NOT NULL,
  days_marked     integer NOT NULL,
  rate_term       double precision,
  rate_recent     double precision,
  rate_prior      double precision,
  window_absences integer NOT NULL,
  absent_streak   integer NOT NULL,
  last_present    date,
  weekday_absence jsonb   NOT NULL,
  severity        text CHECK (severity IN ('HIGH','WATCH')),
  reasons         jsonb   NOT NULL DEFAULT '[]',
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS learner_state_school_idx ON learner_state (school_id, class_id);

-- Ranked, worded findings. `key` identifies the same finding across runs (type + scope), so
-- first_seen_at survives re-runs and the UI can say what is new.
CREATE TABLE IF NOT EXISTS insights (
  key           text PRIMARY KEY,
  school_id     text REFERENCES schools(school_id) ON DELETE CASCADE, -- NULL = across all schools
  class_id      text,                         -- the class this finding is about, if it is about one
  class_ids     text[] NOT NULL DEFAULT '{}', -- every class it involves: what a class teacher may see
  student_id    text,
  type          text NOT NULL,
  severity      text NOT NULL CHECK (severity IN ('HIGH','MEDIUM','LOW')),
  score         double precision NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  evidence      jsonb NOT NULL,
  link          text,
  period_start  date,
  period_end    date,
  as_of         date NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS insights_school_idx ON insights (school_id, score DESC);

CREATE TABLE IF NOT EXISTS analytics_runs (
  scope       text PRIMARY KEY, -- a school_id, or 'NETWORK'
  last_run_at timestamptz NOT NULL,
  as_of       date,
  insights    integer NOT NULL DEFAULT 0,
  last_error  text
);

-- Absence rules per school (FR-07). A school without a row uses DEFAULT_RULES from
-- src/data/rules.ts. The analytics read these, so the early-warning list, the learner pages
-- and the insight cards all flag on the same thresholds. Each change keeps who made it.
CREATE TABLE IF NOT EXISTS school_rules (
  school_id       text PRIMARY KEY REFERENCES schools(school_id),
  window_days     integer NOT NULL,
  window_absences integer NOT NULL,
  consecutive     integer NOT NULL,
  term_rate_below integer NOT NULL,
  updated_by      text NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rule_changes (
  id         bigserial PRIMARY KEY,
  school_id  text NOT NULL REFERENCES schools(school_id),
  at         timestamptz NOT NULL DEFAULT now(),
  actor      text NOT NULL,
  before     jsonb,
  after      jsonb NOT NULL
);

-- What each insight means for the reader (server/analytics/explain.mjs). The chart data
-- rides in evidence.visual.
ALTER TABLE insights ADD COLUMN IF NOT EXISTS theme  text;
ALTER TABLE insights ADD COLUMN IF NOT EXISTS short  text;
ALTER TABLE insights ADD COLUMN IF NOT EXISTS action text;
ALTER TABLE insights ADD COLUMN IF NOT EXISTS why    text;

-- Shared follow-up on an insight: everyone at the school sees who picked it up or set it
-- aside. A dismissal holds only while the finding is no worse than when it was dismissed, and
-- ends when the finding goes away (if it comes back, it is a new episode).
CREATE TABLE IF NOT EXISTS insight_status (
  key         text PRIMARY KEY,
  school_id   text,
  status      text NOT NULL CHECK (status IN ('ACKNOWLEDGED','DISMISSED')),
  severity_at text NOT NULL,
  note        text,
  actor       text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS insight_events (
  id        bigserial PRIMARY KEY,
  key       text NOT NULL,
  school_id text,
  status    text NOT NULL CHECK (status IN ('OPEN','ACKNOWLEDGED','DISMISSED')),
  note      text,
  actor     text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS insight_events_key_idx ON insight_events (key, at DESC);
