-- ==============================================================================
-- Lumen Plan — Harden Drawings Ownership & RLS Policies
-- Migration: 20261128000001_harden_drawings_project_ownership_rls.sql
-- Description:
--   1. Adds project_id to public.drawings (nullable for safe non-destructive
--      rollout) with a foreign key to public.projects(id) ON DELETE CASCADE and
--      an index idx_drawings_project_id.
--   2. Backfills project_id from parent public.floors for all existing rows.
--   3. Adds a SECURITY INVOKER trigger to auto-fill project_id from
--      public.floors only when omitted (NULL), preserving strict RLS checking.
--   4. Replaces public.drawings SELECT/INSERT/UPDATE/DELETE policies so every
--      operation requires an authenticated project owner whose project_id matches
--      both drawings.project_id and the parent floor's project_id.
-- Safe to apply to live databases: NO tables/columns dropped, NO data deleted.
-- ==============================================================================

-- 1. Non-destructively add project_id column to public.drawings
alter table public.drawings
  add column if not exists project_id text references public.projects(id) on delete cascade;

create index if not exists idx_drawings_project_id on public.drawings(project_id);

-- 2. Backfill project_id from parent public.floors
update public.drawings d
set project_id = f.project_id
from public.floors f
where f.id = d.floor_id
  and d.project_id is distinct from f.project_id;

-- 3. Populate project_id automatically ONLY when omitted (NULL)
-- Uses SECURITY INVOKER so public.floors RLS still isolates other users' floors.
create or replace function public.sync_drawing_project_id()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_floor_project_id text;
begin
  if new.project_id is null and new.floor_id is not null then
    select f.project_id
      into v_floor_project_id
      from public.floors f
     where f.id = new.floor_id;

    new.project_id := v_floor_project_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_drawing_project_id on public.drawings;
create trigger trg_sync_drawing_project_id
  before insert or update on public.drawings
  for each row execute function public.sync_drawing_project_id();

-- 4. Ensure RLS remains enabled on public.drawings
alter table public.drawings enable row level security;

-- 5. Replace public.drawings policies with strict authenticated ownership checks
-- verifying:
--   (a) auth.uid() is authenticated
--   (b) drawings.floor_id belongs to floor f
--   (c) f.project_id matches drawings.project_id and project p
--   (d) p.user_id = auth.uid()
drop policy if exists "Users can view drawings of their projects" on public.drawings;
create policy "Users can view drawings of their projects"
  on public.drawings for select
  to authenticated
  using (
    auth.uid() is not null
    and exists (
      select 1
      from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.id = drawings.project_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "Users can insert drawings into their projects" on public.drawings;
create policy "Users can insert drawings into their projects"
  on public.drawings for insert
  to authenticated
  with check (
    auth.uid() is not null
    and exists (
      select 1
      from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.id = drawings.project_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update drawings of their projects" on public.drawings;
create policy "Users can update drawings of their projects"
  on public.drawings for update
  to authenticated
  using (
    auth.uid() is not null
    and exists (
      select 1
      from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.id = drawings.project_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() is not null
    and exists (
      select 1
      from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.id = drawings.project_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete drawings of their projects" on public.drawings;
create policy "Users can delete drawings of their projects"
  on public.drawings for delete
  to authenticated
  using (
    auth.uid() is not null
    and exists (
      select 1
      from public.floors f
      join public.projects p on p.id = f.project_id
      where f.id = drawings.floor_id
        and p.id = drawings.project_id
        and p.user_id = auth.uid()
    )
  );
