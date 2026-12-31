alter table recipes drop constraint recipes_source_kind_check;
alter table recipes add constraint recipes_source_kind_check check (source_kind in ('mealie', 'reel', 'manual', 'imported'));
alter table recipes add column awaiting_review boolean not null default false;

create table link_imports (
  id uuid primary key default gen_random_uuid(),
  url text not null,
  source_host text not null,
  page_title text,
  status text not null default 'pending' check (status in ('pending', 'done', 'dismissed')),
  reason text not null check (reason in ('no_recipe', 'unreachable', 'too_big')),
  recipe_id text references recipes (id) on delete set null,
  submitted_by text not null,
  created_at timestamptz not null default now(),
  finished_by text,
  finished_at timestamptz
);
create index link_imports_status on link_imports (status, created_at desc);

create table pantry_photos (
  id uuid primary key,
  file_name text not null unique,
  content_type text not null,
  bytes int not null check (bytes > 0),
  status text not null default 'waiting' check (status in ('waiting', 'itemized')),
  import_id uuid references pantry_photo_imports (id) on delete set null,
  uploaded_by text not null,
  created_at timestamptz not null default now()
);
create index pantry_photos_status on pantry_photos (status, created_at);
