alter table public.talent_development_trajectories add column if not exists stage_result text;

create table if not exists public.stage_trajectory_period_history (
 id uuid primary key default gen_random_uuid(),
 trajectory_id uuid not null references public.talent_development_trajectories(id) on delete cascade,
 previous_start_date date,
 previous_duration_weeks integer,
 new_start_date date,
 new_duration_weeks integer not null,
 additional_weeks integer not null check (additional_weeks > 0),
 changed_by uuid references auth.users(id),
 changed_at timestamptz not null default now()
);
alter table public.stage_trajectory_period_history enable row level security;
drop policy if exists "head scout read stage period history" on public.stage_trajectory_period_history;
create policy "head scout read stage period history" on public.stage_trajectory_period_history for select to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'head_scout'));

create or replace function public.extend_stage_trajectory(p_trajectory_id uuid,p_additional_weeks integer)
returns table(id uuid,start_date date,duration_weeks integer,status text,updated_at timestamptz)
language plpgsql security definer set search_path = public
as $$
declare current_row public.talent_development_trajectories%rowtype; next_duration integer; next_status text;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='head_scout') then raise exception 'Alleen de hoofdscout kan een stage verlengen.'; end if;
 if p_additional_weeks is null or p_additional_weeks<1 then raise exception 'Kies minimaal één extra week.'; end if;
 select * into current_row from public.talent_development_trajectories where talent_development_trajectories.id=p_trajectory_id for update;
 if not found then raise exception 'Het stage-traject bestaat niet meer.'; end if;
 if current_row.closed_at is not null or current_row.status in ('Stage afgerond','Stage gestopt') then raise exception 'Een afgesloten stage kan niet worden verlengd.'; end if;
 if current_row.start_date is null or current_row.duration_weeks is null then raise exception 'Vul eerst de startdatum en huidige duur in.'; end if;
 next_duration:=current_row.duration_weeks+p_additional_weeks;
 if next_duration>52 then raise exception 'De totale stageperiode kan maximaal 52 weken zijn.'; end if;
 insert into public.stage_trajectory_period_history(trajectory_id,previous_start_date,previous_duration_weeks,new_start_date,new_duration_weeks,additional_weeks,changed_by)
 values(current_row.id,current_row.start_date,current_row.duration_weeks,current_row.start_date,next_duration,p_additional_weeks,auth.uid());
 next_status:=case when current_row.start_date<=current_date then 'Stage loopt' else 'Stage gepland' end;
 update public.talent_development_trajectories set duration_weeks=next_duration,status=next_status,updated_at=now(),updated_by=auth.uid()
 where talent_development_trajectories.id=current_row.id;
 return query select t.id,t.start_date,t.duration_weeks,t.status,t.updated_at from public.talent_development_trajectories t where t.id=current_row.id;
end; $$;
revoke all on function public.extend_stage_trajectory(uuid,integer) from public;
grant execute on function public.extend_stage_trajectory(uuid,integer) to authenticated;

update public.talent_development_trajectories set
 stage_result=case when status='Doorgestroomd naar hoger team' then 'Doorgestroomd naar hoger team' when status='Terug naar eigen team' then 'Terug naar eigen team' when status='Definitief naar BVO' then 'Definitief over naar BVO' when status='Stage afgerond – terug naar de club' then 'Terug naar eigen team' else stage_result end,
 status=case when status in ('Doorgestroomd naar hoger team','Terug naar eigen team','Definitief naar BVO','Stage afgerond – terug naar de club','Afgerond') then 'Stage afgerond'
 when status in ('Stage verlengd','Evaluatie gevraagd','Evaluatie ontvangen','Looptijd verstreken – terugkoppeling nodig') then case when start_date is not null and start_date>current_date then 'Stage gepland' else 'Stage loopt' end
 when status='NPP gepland' then 'Stage gepland' when status in ('NPP gestart','Traject gestart','Actief','Ontwikkeling gestart') then 'Stage loopt'
 when status in ('NPP afgerond','Traject afgerond','Ontwikkeling afgerond') then 'Stage afgerond' else status end
where status in ('Doorgestroomd naar hoger team','Terug naar eigen team','Definitief naar BVO','Stage afgerond – terug naar de club','Afgerond','Stage verlengd','Evaluatie gevraagd','Evaluatie ontvangen','Looptijd verstreken – terugkoppeling nodig','NPP gepland','NPP gestart','Traject gestart','Actief','Ontwikkeling gestart','NPP afgerond','Traject afgerond','Ontwikkeling afgerond');