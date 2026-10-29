-- ==============================================================================
-- Lumen Plan — Security Hardening Migration (Phase 6)
-- Migration: 20261029000002_security_hardening.sql
-- Description: Non-destructive policy update for existing live Supabase instances.
--              Adds `WITH CHECK` clauses to UPDATE policies across all tables
--              and storage buckets to prevent cross-tenant parameter tampering.
-- Safe to apply to live databases: NO tables dropped, NO data modified.
-- ==============================================================================

-- 1. Profiles: Allow users to insert profile if missing, and enforce ownership on update
drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2. Projects: Ensure updated rows still belong to the authenticated owner
drop policy if exists "Users can update their own projects" on public.projects;
create policy "Users can update their own projects"
  on public.projects for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Floors: Prevent moving a floor to another user's project during update
drop policy if exists "Users can update floors of their projects" on public.floors;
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

-- 4. Drawings: Prevent reassigning drawing metadata to another user's floor
drop policy if exists "Users can update drawings of their projects" on public.drawings;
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

-- 5. Fixtures: Prevent demoting/promoting fixture ownership (user_id cannot be altered to null or another user)
drop policy if exists "Users can update their custom fixtures" on public.fixtures;
create policy "Users can update their custom fixtures"
  on public.fixtures for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6. Fixture Instances: Prevent reassigning fixtures to another user's floor during update
drop policy if exists "Users can update fixture instances of their projects" on public.fixture_instances;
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

-- 7. Lighting Runs: Prevent reassigning runs to another user's floor during update
drop policy if exists "Users can update lighting runs of their projects" on public.lighting_runs;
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

-- 8. Storage - Drawings: Enforce folder isolation on update so files cannot be moved to another user's folder
drop policy if exists "Authenticated users can update drawings in their folder" on storage.objects;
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

-- 9. Storage - Exports: Add update policy to support idempotent upsert: true exports while preserving folder isolation
drop policy if exists "Authenticated users can update exports in their folder" on storage.objects;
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
