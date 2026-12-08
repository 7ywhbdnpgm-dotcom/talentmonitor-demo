-- Parkyscout / SV Parkhout - centrale database
-- Uitvoeren in Supabase SQL Editor. Veilig opnieuw uit te voeren.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'scout' check (role in ('admin','head_scout','scout','coach')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), 'scout')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.teams(name) values
('O19-1'),
('O19-2'),
('O19-3'),
('O19-4'),
('O17-1'),
('O17-2'),
('O17-3'),
('O17-4'),
('O16-1'),
('O16-2'),
('O16-3'),
('O16-4'),
('O15-1'),
('O15-2'),
('O15-3'),
('O15-4'),
('O15-5'),
('O15-6'),
('O14-1'),
('O14-2'),
('O14-3'),
('O14-4'),
('O14-5'),
('O14-6'),
('O13-1'),
('O13-2'),
('O13-3'),
('O13-4'),
('O12-1'),
('O12-2'),
('O12-3'),
('O12-4'),
('O12-5'),
('O12-6'),
('O12-7'),
('O11-1'),
('O11-2'),
('O11-3'),
('O11-4'),
('O11-5'),
('O11-6'),
('O11-7'),
('O10-1'),
('O10-2'),
('O10-3'),
('O10-4'),
('O10-5'),
('O10-6'),
('O10-7'),
('O10-8'),
('O10-9'),
('O9-1'),
('O9-2'),
('O9-3'),
('O9-4'),
('O9-5'),
('O9-6'),
('O9-7'),
('O9-8'),
('M20-1'),
('M20-2'),
('M17-1'),
('M17-2'),
('M15-1'),
('M15-2'),
('M13-1'),
('M13-2'),
('M12-1'),
('M12-2'),
('M11-1')
on conflict (name) do nothing;

create table if not exists public.team_assessments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  visit_date date not null default current_date,
  assessment_type text not null default 'Teambeoordeling',
  scout_id uuid not null references auth.users(id),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.player_assessments (
  id uuid primary key default gen_random_uuid(),
  player_name text not null,
  team_id uuid references public.teams(id),
  position text not null default '',
  scout_id uuid not null references auth.users(id),
  scores jsonb not null default '{}'::jsonb,
  weapons text[] not null default '{}',
  head_scout_advice text[] not null default '{}',
  development_points jsonb not null default '{}'::jsonb,
  biological_development text not null default '',
  notes text not null default '',
  assessed_at date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.development_goals (
  id uuid primary key default gen_random_uuid(),
  player_assessment_id uuid not null references public.player_assessments(id) on delete cascade,
  title text not null,
  target_date date,
  status text not null default 'open' check (status in ('open','in_progress','completed')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.stages (
  id uuid primary key default gen_random_uuid(),
  player_assessment_id uuid not null references public.player_assessments(id) on delete cascade,
  stage_type text not null,
  organization text not null default '',
  start_date date,
  end_date date,
  status text not null default 'aangevraagd',
  notes text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists team_assessments_team_date_idx on public.team_assessments(team_id, visit_date desc);
create index if not exists player_assessments_team_date_idx on public.player_assessments(team_id, assessed_at desc);
create index if not exists player_assessments_name_idx on public.player_assessments(lower(player_name));
create index if not exists stages_player_idx on public.stages(player_assessment_id);

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_assessments enable row level security;
alter table public.player_assessments enable row level security;
alter table public.development_goals enable row level security;
alter table public.stages enable row level security;

-- Rollen worden nooit door gebruikers zelf gekozen; standaardrol is scout.
create or replace function public.current_user_role()
returns text language sql stable security definer set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

drop policy if exists "profile read self or admin" on public.profiles;
create policy "profile read self or admin" on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.current_user_role() = 'admin');
drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update to authenticated
using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

drop policy if exists "authenticated read teams" on public.teams;
create policy "authenticated read teams" on public.teams for select to authenticated using (true);
drop policy if exists "admin manage teams" on public.teams;
create policy "admin manage teams" on public.teams for all to authenticated
using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

drop policy if exists "authenticated read team assessments" on public.team_assessments;
create policy "authenticated read team assessments" on public.team_assessments for select to authenticated using (true);
drop policy if exists "scouts insert own team assessments" on public.team_assessments;
create policy "scouts insert own team assessments" on public.team_assessments for insert to authenticated
with check (scout_id = (select auth.uid()));
drop policy if exists "owner or admin update team assessments" on public.team_assessments;
create policy "owner or admin update team assessments" on public.team_assessments for update to authenticated
using (scout_id = (select auth.uid()) or public.current_user_role() = 'admin')
with check (scout_id = (select auth.uid()) or public.current_user_role() = 'admin');
drop policy if exists "admin delete team assessments" on public.team_assessments;
create policy "admin delete team assessments" on public.team_assessments for delete to authenticated
using (public.current_user_role() = 'admin');

drop policy if exists "authenticated read player assessments" on public.player_assessments;
create policy "authenticated read player assessments" on public.player_assessments for select to authenticated using (true);
drop policy if exists "scouts insert own player assessments" on public.player_assessments;
create policy "scouts insert own player assessments" on public.player_assessments for insert to authenticated
with check (scout_id = (select auth.uid()));
drop policy if exists "owner or admin update player assessments" on public.player_assessments;
create policy "owner or admin update player assessments" on public.player_assessments for update to authenticated
using (scout_id = (select auth.uid()) or public.current_user_role() = 'admin')
with check (scout_id = (select auth.uid()) or public.current_user_role() = 'admin');
drop policy if exists "admin delete player assessments" on public.player_assessments;
create policy "admin delete player assessments" on public.player_assessments for delete to authenticated
using (public.current_user_role() = 'admin');

drop policy if exists "authenticated read goals" on public.development_goals;
create policy "authenticated read goals" on public.development_goals for select to authenticated using (true);
drop policy if exists "authenticated add goals" on public.development_goals;
create policy "authenticated add goals" on public.development_goals for insert to authenticated
with check (exists (select 1 from public.player_assessments p where p.id = player_assessment_id and p.scout_id = (select auth.uid())) or public.current_user_role() = 'admin');
drop policy if exists "owner or admin update goals" on public.development_goals;
create policy "owner or admin update goals" on public.development_goals for update to authenticated
using (exists (select 1 from public.player_assessments p where p.id = player_assessment_id and p.scout_id = (select auth.uid())) or public.current_user_role() = 'admin')
with check (exists (select 1 from public.player_assessments p where p.id = player_assessment_id and p.scout_id = (select auth.uid())) or public.current_user_role() = 'admin');

drop policy if exists "authenticated read stages" on public.stages;
create policy "authenticated read stages" on public.stages for select to authenticated using (true);
drop policy if exists "scouts insert own stages" on public.stages;
create policy "scouts insert own stages" on public.stages for insert to authenticated
with check (created_by = (select auth.uid()));
drop policy if exists "owner or admin update stages" on public.stages;
create policy "owner or admin update stages" on public.stages for update to authenticated
using (created_by = (select auth.uid()) or public.current_user_role() = 'admin')
with check (created_by = (select auth.uid()) or public.current_user_role() = 'admin');

-- Na de eerste registratie: maak de eerste beheerder handmatig admin.
-- update public.profiles set role = 'admin' where id = 'AUTH-USER-UUID';
