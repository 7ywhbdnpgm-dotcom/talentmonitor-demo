# Parkyscout — project handover

Last updated: 2027-01-01 (central team-code admin UI milestone)
Repository: https://github.com/7ywhbdnpgm-dotcom/talentmonitor-demo
Branch: main
Live app: https://7ywhbdnpgm-dotcom.github.io/talentmonitor-demo/
Supabase project ref: ssvkcsuvgipiwuttfavl

## Working agreement
- Always inspect the current `main` branch before editing. Do not rely on an old local copy or earlier chat summary.
- Make small, focused changes. Review the diff and verify the resulting code.
- Protect existing login, Supabase access, player records, assessments, and historical data. Never delete or overwrite existing player assessments as part of unrelated changes.
- Report exact files changed, commit SHA, Edge Function version, migrations, tests run, and what still needs manual iPhone testing.
- If a change is not deployed or verified, say so plainly.
- Treat this file as the cross-chat handover. Update it after meaningful project changes.

## Team- en Spelersbeoordeling — agreed trainer access flow
Goal: one central invitation URL for all trainers, not separate personal invitation links per team.

1. Head scout sees one central URL in Beheer, with a copy button.
2. Trainer opens the page and first sees the approved introductory text below.
3. Trainer selects their own team.
4. Confirmation popup: “Heb je het juiste team geselecteerd?” Yes continues; No returns to team selection.
5. Trainer enters the first names of two different players from the selected team. Both must match the selected team's active player records.
6. Only after successful player verification, show the small button/tile “Vraag inlogcode aan”.
7. Clicking it reveals that team's existing fixed access code directly to the trainer.
8. Trainer enters the code, completes the access check, and enters their own name in the review form.
9. Trainer can only see and assess players belonging to the selected team.
10. Head scout alone can view/re-send/recover or reset fixed team codes in Beheer. Store codes encrypted and rate-limit checks.
11. Do not require head scout to enter trainer names in advance. No personal per-team invitation URLs.
12. Keep old invitation records and all existing assessment/player data intact.

### Approved introduction copy
**Team- en Spelersbeoordeling sv Parkhout**

Beste trainer,

Voor de verdere ontwikkeling van onze spelers vragen we je om een beoordeling in te vullen van de spelers binnen jouw team.

Via deze pagina krijg je toegang tot de beoordeling van jouw eigen team. Om te controleren of je het juiste team hebt geselecteerd, vragen we je eerst twee voornamen te noemen van spelers uit jouw team.

Na deze controle kun je de vaste toegangscode van jouw team opvragen. Vervolgens kun je de spelers beoordelen aan de hand van de verschillende voetbalonderdelen.

**Waarom deze beoordeling?**

Met jouw kennis en ervaring als trainer help je ons een compleet beeld te krijgen van de ontwikkeling, kwaliteiten en aandachtspunten van iedere speler. De beoordelingen ondersteunen ons bij het bepalen van passende ontwikkelkansen en begeleiding.

Alvast bedankt voor je tijd en waardevolle bijdrage!

**Samen werken we aan de ontwikkeling én het voetbalplezier van onze spelers.**

— *Scouting sv Parkhout*

## Current technical state (verified 2027-01-01)
- `team-review.html` still implements the old personal-link route and requires URL parameters `i` and `t`.
- Supabase Edge Function `team-review-invitations` is active at version 18. Central backend actions were added: `central_teams`, `central_start`, `central_verify_players`, `central_release_code`, `central_verify_code`, `provision_team_codes`, and `recover_team_codes`.
- `index.html` Beheer card id: `adminTeamReviewInvitesCard`; mount: `adminTeamReviewInvitesMount`; status: `adminTeamReviewInvitesStatus`. Commit `9e186cd4fab6d76c584d941a5d530de3ff63d5f2` adds the central link and head-scout controls to provision missing fixed team codes and view/recover the per-team codes. The admin UI is intended for head_scout only.
- Admin UI script id: `team-player-review-admin-v1`; it currently creates personal links per round/team and asks for trainer name. This must be replaced for the new central flow while preserving review analytics and existing review form.
- Current central review round previously observed: season 2026-2027, period P2, id `a2a46c34-c3bc-49cf-8309-d0f3daab4467`, status planned, team_id null. Re-query before relying on it.
- Active teams count previously verified: 64 (active and age_category not null). Re-query before provisioning.
- A migration named `team_review_fixed_team_codes` was applied. It created `public.team_player_review_team_codes` with team_id PK, season, code_hash, encrypted ciphertext/nonce, key_version, failed_attempts, locked_until, timestamps, updated_by. RLS enabled; anon/authenticated access revoked. Latest SQL check: 0 fixed codes, 64 active teams, 1 open central round. The new Beheer button must be clicked by the head scout to provision the missing codes.
- Do not assume existing invitation-specific codes are the agreed fixed team codes. No evidence of an existing fixed-code table was found in the initial inspection.

## Latest implementation status / caveats (2027-01-01)\n- GitHub `main` commits `9e186cd4fab6d76c584d941a5d530de3ff63d5f2` and `b6da297bbe2fce2bcf74f182e5f13e582d1920c5`: changed Beheer card text, added head-scout UI for the central URL, provisioning missing team codes, and viewing/recovering codes by team; removed the old personal invite creation controls from this Beheer panel. No codes were generated by this commit; database count remains 0 until the head scout uses the button.\n- Edge Function v19 is active. Central code attempts now use the per-team code table's `failed_attempts` and `locked_until` fields (5 failures -> 15-minute lockout; successful check resets the counter). Legacy personal-invitation recovery skips central rows with placeholder code ciphertext so it does not attempt to decrypt invalid placeholders.\n- `team-review.html` central mode added in commits `a859ad9a4f16a389f8ad2e9ac0e418ddcd0398f3` and `26dc3c873c62e935e7e3efe8e4d47d6616b3d632`: intro first, team selection, confirmation pop-up, two first-name verification, separate “Vraag inlogcode aan” action, fixed code display and code confirmation, then the existing review form. Legacy personal invite URLs are retained.\n- The central frontend/backend have not yet been end-to-end tested in a browser. Do not send the central link to trainers until codes are provisioned and testing is complete.\n- Verify the newly added admin script loads correctly on iPhone and that only `head_scout` can see/use it.\n\n## Next implementation steps
1. Inspect latest `team-review.html`, `index.html`, and deployed Edge Function source again.
2. Implement public central team listing and selected-team workflow in `team-review.html`, retaining a backward-compatible path for existing personal invitation links if possible.
3. Extend the Edge Function with secure central start, first-name verification, fixed-code release, and code verification actions. Generate one fixed code per active team only once; never rotate existing codes during normal provisioning.
4. Update head scout Beheer UI to show one central URL and a team-code management/recovery overview. Remove personal-link creation from the default flow, but do not delete historical invitation records.
5. Ensure server-side checks bind invitation/session/team and that form_data, drafts, and submit remain restricted to the selected team.
6. Test central flow, wrong team/player names, rate limits, wrong code, team scoping, and existing legacy links. Verify database rows and run Supabase advisors where appropriate.
7. Update this handover with actual commit SHA, Edge Function version, and test results.

## Important implementation caution
The current Edge Function v17 has an existing player-check flow tied to an invitation session. Do not simply expose the team code in a public team-list action. The code must only be returned after the selected team's two-player check succeeds, and code recovery in Beheer must remain head-scout-only.


## 2027-01-01 — Beheerknop teamcodebeheer
- In Beheer & Instellingen is de lege laadplek voor Traineruitnodigingen beheren vervangen door de werkende knop **Open teamcodebeheer**.
- De knop controleert dat de gebruiker is ingelogd als `head_scout` en opent daarna via de bestaande home-tegel de pagina Team- en Spelersbeoordeling.
- Centrale trainerlink en teamcodebeheer blijven op die bestaande pagina; geen databasegegevens of toegangscodes zijn aangepast.
- Commit: `d81d6ca2479df1145a6b94f712c6cd9d570cd2ad`.
- Nog te testen op de liveversie, met name iPhone-navigatie en of de bestaande beheerknoppen laden.


## 2027-01-02 — Herstel voortgang dashboard teambeoordelingen
- Oorzaak foutmelding `permission denied for table team_player_review_invitations`: Data API SELECT-grant ontbrak voor `authenticated`, ondanks bestaande RLS-policy. Ook `team_player_review_drafts` miste SELECT-grant en had geen SELECT-policy; zonder herstel zou de dashboardquery direct daarna opnieuw falen.
- Direct in Supabase hersteld: SELECT-grant op beide tabellen uitsluitend voor `authenticated`; op conceptregels is een extra SELECT-policy aangemaakt die uitsluitend actieve `head_scout`-profielen toestaat. RLS bleef op beide tabellen ingeschakeld; `anon` heeft geen SELECT-rechten.
- Getest door een actieve head-scoutsessie via PostgreSQL-rol/RLS te simuleren: 10 uitnodigingsregels en 17 conceptregels zijn leesbaar. Privilegecontrole bevestigt authenticated SELECT=true en anon SELECT=false voor beide tabellen.
- Seizoen 2026-2027 bevat momenteel 75 actieve teams en 201 actieve spelers. Er zijn 10 uitnodigingen en 17 conceptregels in de huidige beoordelingsronde(s).
- Reproduceerbare migratie toegevoegd: `supabase/migrations/20270102_team_review_progress_dashboard_read_access.sql`.
- Migratiecommit: `f7002bac91722a0e2317c2e340b85797bb6fb13d`.
- Frontendbestand `index.html` is voor deze reparatie niet gewijzigd. Nog live te controleren op iPhone: dashboard verversen en controleren of alle teams met status en spelersaantallen verschijnen.
