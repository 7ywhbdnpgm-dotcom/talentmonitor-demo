-- Allow the head-scout dashboard to read trainer invitation progress.
-- Row-level security remains enabled; anon receives no table privileges.
grant select on table public.team_player_review_invitations to authenticated;
grant select on table public.team_player_review_drafts to authenticated;

drop policy if exists team_player_review_drafts_head_scout_select
  on public.team_player_review_drafts;

create policy team_player_review_drafts_head_scout_select
  on public.team_player_review_drafts
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.active = true
        and p.role = 'head_scout'
    )
  );
