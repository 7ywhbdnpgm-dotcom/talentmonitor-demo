# Parkyscout – centrale database instellen

Deze map bevat de eerste databasebasis voor SV Parkhout Talentmonitor.

## Wat deze basis bevat
- Gebruikersprofielen en rollen: admin, head_scout, scout en coach.
- De 70 teams die nu in het dashboard staan.
- Teambeoordelingen: elk ingediend bezoek is één bezoekregistratie.
- Spelersbeoordelingen met flexibele score- en ontwikkelgegevens.
- Ontwikkeldoelen.
- Stage-registraties.
- Row Level Security (RLS): tabellen zijn niet openbaar toegankelijk.

## Installatie
1. Maak een project aan via https://supabase.com/.
2. Open in het project **SQL Editor**.
3. Open `schema.sql` uit deze map, kopieer de volledige inhoud en voer die uit.
4. Ga naar **Authentication → Providers → Email** en controleer dat e-mail/wachtwoord aanstaat.
5. Registreer je eigen beheeraccount via Authentication → Users of via de toekomstige inlogpagina.
6. Kopieer het UUID van je account uit Authentication → Users.
7. Voer in SQL Editor uit: `update public.profiles set role = 'admin' where id = 'JOUW-UUID';`
8. Ga naar Project Settings → API en kopieer de **Project URL** en de **publishable/anon key**.

## Aanvullende migraties
- De definitieve Stagemonitor-procesinrichting staat in `STAGEPROCES.md`.
- De uitbreiding voor stage-resultaten en verlengingshistorie staat in `migrations/20261229_stage_process.sql`.
- De aanvullende migraties beveiligen de verlengingsfunctie en trekken open evaluatieverzoeken bij een verlenging in: `migrations/20261229_secure_stage_extension_rpc.sql`, `migrations/20261229_revoke_pending_evaluation_when_stage_extended.sql` en `migrations/20261229_allow_head_scout_revoke_pending_stage_evaluations.sql`.
- De evaluatie-Edge Function-bron staat in `functions/stage-evaluation/index.ts` (live versie 13).
- Alle bovenstaande migraties zijn toegepast op het gekoppelde productieproject `parkyscout-talentmonitor`.

## Belangrijk
- Deel nooit de `service_role` key. Die hoort niet in de website.
- De URL en publishable/anon key mogen in de browserconfiguratie worden gebruikt; RLS beschermt de data.
- Gebruik voor jeugdspelers alleen de gegevens die noodzakelijk zijn, beperk accounts en rechten, en maak afspraken over bewaartermijnen en ouder-/clubcommunicatie.
- De huidige GitHub Pages-site is nog niet gekoppeld aan deze database. De bestaande lokale browseropslag blijft werken totdat de Supabase-gegevens zijn toegevoegd en de frontendkoppeling is getest.

## Volgende stap
Stuur na het aanmaken van het project alleen de **Project URL** en de **publishable/anon key**. Plaats hier nooit je wachtwoord of service_role key. Daarna kan de inlogpagina en de centrale opslag in de bestaande website worden aangesloten.
