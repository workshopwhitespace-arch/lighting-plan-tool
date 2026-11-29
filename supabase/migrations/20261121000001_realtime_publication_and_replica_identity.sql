-- ==============================================================================
-- Lumen Plan — Realtime Publication & Replica Identity Setup
-- Migration: 20261121000001_realtime_publication_and_replica_identity.sql
-- Description: Configures Supabase Realtime publication and replica identities
--              for multi-PC real-time collaboration.
-- Safe to apply to live databases: NO tables dropped, NO data modified.
-- ==============================================================================

-- 1. Configure REPLICA IDENTITY FULL on core tables
-- This ensures that PostgreSQL WAL includes the entire previous row state during
-- DELETE and UPDATE events (e.g., old.floor_id, old.project_id) so subscribed
-- clients can accurately identify which floor/project a removed item belonged to.

alter table public.projects replica identity full;
alter table public.floors replica identity full;
alter table public.fixture_instances replica identity full;
alter table public.drawings replica identity full;

-- 2. Add tables to supabase_realtime publication
-- Guarded with conditional checks so applying against existing live publications
-- will never fail with duplicate membership errors.

do $$
begin
  -- Ensure the supabase_realtime publication exists
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    create publication supabase_realtime;
  end if;

  -- Add public.projects
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'projects'
  ) then
    alter publication supabase_realtime add table public.projects;
  end if;

  -- Add public.floors
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'floors'
  ) then
    alter publication supabase_realtime add table public.floors;
  end if;

  -- Add public.fixture_instances
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'fixture_instances'
  ) then
    alter publication supabase_realtime add table public.fixture_instances;
  end if;

  -- Add public.drawings
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'drawings'
  ) then
    alter publication supabase_realtime add table public.drawings;
  end if;
end $$;
