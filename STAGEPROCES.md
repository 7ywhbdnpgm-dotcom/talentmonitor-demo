# Parkyscout – definitief stageproces

## Hoofdscherm: vier procesingangen
1. **Stage aanvragen** – opent de kandidatenlijst met spelers die in aanmerking komen.
2. **Lopende stages** – opent de werkvoorraad met geplande, actieve en verlengde stages. Een verstreken einddatum verplaatst een stage niet automatisch naar het archief.
3. **Stageoverzicht** – toont alle trajecten, statussen en resultaten.
4. **Afgeronde stages** – toont alleen definitief afgesloten of gestopte trajecten.

## Trajectsoorten
De opgeslagen databasewaarden blijven compatibel met bestaande records. De zichtbare namen zijn:
- Stage hoger team
- Meer uitdaging eigen team
- BVO-traject
- Ontwikkeling eigen team
- NPP
- Young potentials

## Primaire trajectstatus
De status beschrijft uitsluitend de fase van het traject:
- **Stage gepland** – startdatum ligt in de toekomst.
- **Stage loopt** – startdatum is bereikt.
- **Stage afgerond** – hoofdscout sluit het traject definitief af; een resultaat is verplicht.
- **Stage gestopt** – traject is voortijdig beëindigd.

Voor stagevormen met een startdatum en duur worden Stage gepland en Stage loopt automatisch bijgewerkt. Evaluatiestatussen zijn geen trajectstatussen.

## Verlengen
Verlengen is een beheeractie, geen status. De hoofdscout kiest hoeveel extra weken worden toegevoegd. De status blijft Stage gepland of Stage loopt. De database bewaart de oude en nieuwe periode in `stage_trajectory_period_history`. Een open evaluatieverzoek wordt bij verlenging ingetrokken; een eerder ontvangen evaluatie blijft als historische terugkoppeling bewaard. De evaluatieknop verschijnt opnieuw in de laatste zeven dagen van de nieuwe periode. De totale duur mag maximaal 52 weken zijn.

## Evaluatiebeheer
Evaluatie staat los van de primaire trajectstatus:
- Nog niet aangevraagd
- Evaluatie gevraagd
- Evaluatie ontvangen
- Evaluatie verlopen

De evaluatieknop verschijnt vanaf zeven dagen vóór de einddatum, nadat de stage is gestart. Een hoofdscout kan de evaluatie ook eerder aanvragen via de bestaande beheerfunctie. De trainer vult het beveiligde formulier in; het resultaat wordt bij het traject bewaard. Het aanvragen of ontvangen van een evaluatie verandert de primaire trajectstatus niet.

## Resultaat bij definitieve afronding
Bij **Stage afgerond** kiest de hoofdscout één resultaat:
- Doorgestroomd naar hoger team
- Terug naar eigen team
- Succesvol afgerond
- Vervolgstage nodig
- Vervolgstage BVO
- Definitief over naar BVO

Een voortijdig beëindigd traject gebruikt **Stage gestopt**. De toelichting kan in het notitieveld worden vastgelegd.

## Bewaarregels
- Een verstreken einddatum betekent niet automatisch dat een stage afgerond is.
- Een stage zonder ontvangen evaluatie blijft in Lopende stages totdat de hoofdscout deze afrondt of stopt.
- Een verlenging overschrijft de historie niet.
- Het spelersdossier en de bestaande Dossier/Beheren-bediening blijven beschikbaar.
- De databasekolom `stage_result` bewaart het resultaat; `stage_evaluation_requests` blijft de bron voor de evaluatiestatus.
