-- Supabase SQL for Missed Encounters starter

-- users
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anon_name text,
  email text,
  prefs jsonb DEFAULT '{}'::jsonb,
  hide_from_push boolean DEFAULT FALSE,
  created_at timestamptz DEFAULT now()
);

-- places
CREATE TABLE IF NOT EXISTS places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  lat double precision,
  lng double precision,
  type text,
  metadata jsonb DEFAULT '{}'::jsonb
);

-- checkins
CREATE TABLE IF NOT EXISTS checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  place_id uuid REFERENCES places(id) ON DELETE CASCADE,
  checkin_at timestamptz NOT NULL,
  duration_minutes integer DEFAULT 90,
  checkout_at timestamptz,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_checkins_place_checkin_at ON checkins(place_id, checkin_at);

-- footprints (images metadata)
CREATE TABLE IF NOT EXISTS footprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  checkin_id uuid REFERENCES checkins(id) ON DELETE CASCADE,
  storage_path text,
  has_face_flag boolean DEFAULT FALSE,
  created_at timestamptz DEFAULT now(),
  expires_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_footprints_checkin ON footprints(checkin_id);

-- hearts (likes)
CREATE TABLE IF NOT EXISTS hearts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user uuid REFERENCES users(id) ON DELETE CASCADE,
  to_user uuid REFERENCES users(id) ON DELETE CASCADE,
  checkin_id uuid REFERENCES checkins(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now()
);

-- matches (when two hearts match)
CREATE TABLE IF NOT EXISTS matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a uuid REFERENCES users(id) ON DELETE CASCADE,
  user_b uuid REFERENCES users(id) ON DELETE CASCADE,
  checkin_ids uuid[] DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  expires_at timestamptz
);

-- messages
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid REFERENCES matches(id) ON DELETE CASCADE,
  from_user uuid REFERENCES users(id) ON DELETE CASCADE,
  text text,
  created_at timestamptz DEFAULT now()
);

-- TTL cleanup example (footprints)
-- You may configure a scheduled job to delete expired footprints; Supabase Edge Functions or DB cron can be used.
