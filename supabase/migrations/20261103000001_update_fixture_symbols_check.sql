-- ==============================================================================
-- Lumen Plan — Update Fixture Symbols Check Constraint
-- Migration: 20261103000001_update_fixture_symbols_check.sql
-- Description: Updates the check constraints on public.fixtures and
--              public.fixture_instances to accept all 7 canonical technical symbols:
--              'downlight', 'cob', 'laser_blade', 'surface', 'wall_washer',
--              'magnetic_track', and 'trimless', plus legacy symbols.
-- ==============================================================================

-- 1. Update public.fixtures symbol constraint
alter table public.fixtures drop constraint if exists fixtures_symbol_check;

alter table public.fixtures add constraint fixtures_symbol_check
  check (symbol in (
    'trimless',
    'cob',
    'downlight',
    'surface',
    'magnetic_track',
    'wall_washer',
    'laser_blade',
    'spot',
    'batten',
    'emergency',
    'flood'
  ));

-- 2. Update public.fixture_instances symbol constraint
alter table public.fixture_instances drop constraint if exists fixture_instances_symbol_check;

alter table public.fixture_instances add constraint fixture_instances_symbol_check
  check (symbol in (
    'trimless',
    'cob',
    'downlight',
    'surface',
    'magnetic_track',
    'wall_washer',
    'laser_blade',
    'spot',
    'batten',
    'emergency',
    'flood'
  ));

