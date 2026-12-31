CREATE TABLE recipes (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
  mealie_id TEXT UNIQUE,
  title TEXT NOT NULL,
  source_host TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL DEFAULT 'mealie' CHECK (source_kind IN ('mealie', 'reel', 'manual')),
  meal_type TEXT NOT NULL DEFAULT 'dinner' CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  servings NUMERIC NOT NULL DEFAULT 4 CHECK (servings > 0),
  prep_minutes INT NOT NULL DEFAULT 30,
  high_protein BOOLEAN NOT NULL DEFAULT FALSE,
  macros JSONB NOT NULL,
  ingredients JSONB NOT NULL,
  steps JSONB NOT NULL,
  kid_info JSONB,
  photo_filename TEXT,
  created_by TEXT NOT NULL DEFAULT 'import',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pantry_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  quantity NUMERIC NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT 'count',
  grams NUMERIC CHECK (grams >= 0),
  category TEXT NOT NULL DEFAULT 'Pantry',
  is_staple BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by TEXT NOT NULL DEFAULT 'pwa',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pantry_photo_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'dismissed')),
  submitted_by TEXT NOT NULL,
  photo_ref TEXT,
  notes TEXT,
  items JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX pantry_photo_imports_status ON pantry_photo_imports (status, created_at DESC);

CREATE TABLE weekly_plans (
  week_start DATE PRIMARY KEY CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  slots JSONB NOT NULL,
  cooked_slots JSONB NOT NULL DEFAULT '{}',
  batch1_day TEXT NOT NULL DEFAULT 'Sunday',
  batch2_day TEXT NOT NULL DEFAULT 'Wednesday',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready')),
  ready_at TIMESTAMPTZ,
  sent_to_cart JSONB,
  updated_by TEXT NOT NULL DEFAULT 'pwa',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE household_targets (
  person_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  kcal TEXT NOT NULL DEFAULT '',
  protein_min TEXT NOT NULL DEFAULT '',
  protein_max TEXT NOT NULL DEFAULT '',
  carbs TEXT NOT NULL DEFAULT '',
  fat TEXT NOT NULL DEFAULT '',
  rule TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT 'seed',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX audit_log_request ON audit_log ((details ->> 'request_id')) WHERE details ->> 'request_id' IS NOT NULL;
