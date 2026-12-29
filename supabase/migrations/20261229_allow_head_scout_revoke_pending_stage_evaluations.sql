drop policy if exists "head scout revoke pending stage evaluations" on public.stage_evaluation_requests;
create policy "head scout revoke pending stage evaluations"
on public.stage_evaluation_requests for update to authenticated
using (status='pending' and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='head_scout' and p.active=true))
with check (status='revoked' and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='head_scout' and p.active=true));