-- Central active season is stored in the existing public.app_settings table.
-- Existing RLS policies allow authenticated reads and head-scout-only inserts/updates.
insert into public.app_settings(setting_key,setting_value)
values ('active_season', jsonb_build_object('value','2026-2027'))
on conflict (setting_key) do nothing;
