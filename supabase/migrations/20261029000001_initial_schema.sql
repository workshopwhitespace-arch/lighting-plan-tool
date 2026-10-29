-- ==============================================================================
-- Lumen Plan — Initial Schema Migration
-- Migration: 20261029000001_initial_schema.sql
-- Description: Creates profiles, projects, floors, drawings, fixtures,
--              fixture_instances, lighting_runs, export_records, RLS policies,
--              and private storage buckets.
-- ==============================================================================

-- 1. Enable extensions
create extension if not exists "uuid-ossp";

-- 2. Helper function to update updated_at timestamps
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- 3. Profiles table (linked 1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view their own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create trigger update_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Trigger to create profile record on signup
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
    coalesce(new.raw_user_meta_data->>'avatar_url', '')
  );
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Projects table
create table if not exists public.projects (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  client text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_user_id on public.projects(user_id);
create index if not exists idx_projects_created_at on public.projects(created_at desc);

alter table public.projects enable row level security;

create policy "Users can view their own projects"
  on public.projects for select
  using (auth.uid() = user_id);

create policy "Users can insert their own projects"
  on public.projects for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own projects"
  on public.projects for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own projects"
  on public.projects for delete
  using (auth.uid() = user_id);

create trigger update_projects_updated_at
  before update on public.projects
  for each row execute function public.handle_updated_at();

-- 5. Floors table
create table if not exists public.floors (
  id text primary key,
  project_id text not null references public.projects(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_floors_project_id on public.floors(project_id);
create index if not exists idx_floors_sort_order on public.floors(project_id, sort_order asc);

alter table public.floors enable row level security;

create policy "Users can view floors of their projects"
  on public.floors for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = floors.project_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can insert floors into their projects"
  on public.floors for insert
  with check (
    exists (
      select 1 from public.projects p
      where p.id = floors.project_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can update floors of their projects"
  on public.floors for update
  using (
    exists (
      select 1 from public.projects p
      where p.id = floors.project_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = floors.project_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can delete floors of their projects"
  on public.floors for delete
  using (
    exists (
      select 1 from public.projects p
      where p.id = floors.project_id
        and p.user_id = auth.uid()
    )
  );

create trigger update_floors_updated_at
  before update on public.floors
  for each row execute function public.handle_updated_at();

-- 6. Drawings table (metadata and cloud storage path for floor background plans)
create table if not exists public.drawings (
  id text primary key,
  floor_id text not null unique references public.floors(id) on delete cascade,
  kind text not null check (kind in ('image', 'pdf')),
  name text not null,
  mime text not null,
  size_bytes bigint not null,
  width numeric not null,
  height numeric not null,
  page_count integer,
  page integer,
  storage_path text not null,
  imported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_drawings_floor_id on public.drawings(floor_id);

alter table public.drawings enable row level security;

create policy "Users can view drawings of their projects"
  on public.drawings for select
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can insert drawings into their projects"
  on public.drawings for insert
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can update drawings of their projects"
  on public.drawings for update
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can delete drawings of their projects"
  on public.drawings for delete
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.user_id = auth.uid()
    )
  );

create trigger update_drawings_updated_at
  before update on public.drawings
  for each row execute function public.handle_updated_at();

-- 7. Fixture Library (global defaults have user_id IS NULL; user custom entries have user_id)
create table if not exists public.fixtures (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  family text not null,
  model text not null,
  description text not null default '',
  wattage numeric not null default 0,
  finish text not null default '',
  cct text not null default '',
  color text not null default '#F59E0B',
  symbol text not null default 'downlight' check (symbol in ('downlight', 'spot', 'batten', 'emergency', 'flood')),
  image_url text,
  automation_eligible boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fixtures_user_id on public.fixtures(user_id);
create index if not exists idx_fixtures_family on public.fixtures(family);

alter table public.fixtures enable row level security;

create policy "Users can view system and their custom fixtures"
  on public.fixtures for select
  using (user_id is null or auth.uid() = user_id);

create policy "Users can insert their custom fixtures"
  on public.fixtures for insert
  with check (auth.uid() = user_id);

create policy "Users can update their custom fixtures"
  on public.fixtures for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their custom fixtures"
  on public.fixtures for delete
  using (auth.uid() = user_id);

create trigger update_fixtures_updated_at
  before update on public.fixtures
  for each row execute function public.handle_updated_at();

-- 8. Fixture Instances (placed instances on a specific floor layout)
create table if not exists public.fixture_instances (
  id text primary key,
  floor_id text not null references public.floors(id) on delete cascade,
  type_id text not null,
  model text not null,
  wattage numeric not null default 0,
  finish text not null default '',
  cct text not null default '',
  color text not null default '#F59E0B',
  symbol text not null default 'downlight' check (symbol in ('downlight', 'spot', 'batten', 'emergency', 'flood')),
  x numeric not null default 0,
  y numeric not null default 0,
  is_automated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fixture_instances_floor_id on public.fixture_instances(floor_id);

alter table public.fixture_instances enable row level security;

create policy "Users can view fixture instances of their projects"
  on public.fixture_instances for select
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = fixture_instances.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can insert fixture instances into their projects"
  on public.fixture_instances for insert
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = fixture_instances.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can update fixture instances of their projects"
  on public.fixture_instances for update
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = fixture_instances.floor_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = fixture_instances.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can delete fixture instances of their projects"
  on public.fixture_instances for delete
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = fixture_instances.floor_id
        and p.user_id = auth.uid()
    )
  );

create trigger update_fixture_instances_updated_at
  before update on public.fixture_instances
  for each row execute function public.handle_updated_at();

-- 9. Lighting Runs (continuous lines / tracks)
create table if not exists public.lighting_runs (
  id text primary key,
  floor_id text not null references public.floors(id) on delete cascade,
  type_id text not null,
  path_points jsonb not null default '[]'::jsonb,
  wattage numeric not null default 0,
  color text not null default '#F59E0B',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_lighting_runs_floor_id on public.lighting_runs(floor_id);

alter table public.lighting_runs enable row level security;

create policy "Users can view lighting runs of their projects"
  on public.lighting_runs for select
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = lighting_runs.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can insert lighting runs into their projects"
  on public.lighting_runs for insert
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = lighting_runs.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can update lighting runs of their projects"
  on public.lighting_runs for update
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = lighting_runs.floor_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = lighting_runs.floor_id
        and p.user_id = auth.uid()
    )
  );

create policy "Users can delete lighting runs of their projects"
  on public.lighting_runs for delete
  using (
    exists (
      select 1 from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = lighting_runs.floor_id
        and p.user_id = auth.uid()
    )
  );

-- 10. Export Records (history of generated PPTX / PDF files stored in Supabase Storage)
create table if not exists public.export_records (
  id text primary key,
  project_id text not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  format text not null check (format in ('pptx', 'pdf')),
  filename text not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_export_records_user_id on public.export_records(user_id);
create index if not exists idx_export_records_project_id on public.export_records(project_id);

alter table public.export_records enable row level security;

create policy "Users can view their own export records"
  on public.export_records for select
  using (auth.uid() = user_id);

create policy "Users can insert their own export records"
  on public.export_records for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own export records"
  on public.export_records for delete
  using (auth.uid() = user_id);

-- 11. Supabase Storage Buckets Setup & Policies
-- Create 'drawings' and 'exports' private storage buckets if the storage schema exists
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('drawings', 'drawings', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'application/pdf']),
  ('exports', 'exports', false, 104857600, array['application/pdf', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update set
  public = false;

-- Storage RLS: Drawings Bucket
create policy "Authenticated users can upload drawings to their folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'drawings'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can read drawings from their folder"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'drawings'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can update drawings in their folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'drawings'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'drawings'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can delete drawings in their folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'drawings'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Storage RLS: Exports Bucket
create policy "Authenticated users can upload exports to their folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can read exports from their folder"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can update exports in their folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Authenticated users can delete exports from their folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
