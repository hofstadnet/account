# 0008: Varslene fra alle delene styres ett sted i Konto

- **Dato:** 31.12.2026
- **Status:** Vedtatt (eieren ba om å jobbe videre med forslaget om et felles varslingssenter)

## Bakgrunn
Varslene lå i hver del: varselet kvelden før om favorittene slås på i Været › Flyvær, driftsvarslene til eieren står i
oppsettet til Status, og Flylogg får påminnelser om utstyret. Den som vil se eller slå av alt, må lete i hver del.
Forslaget var å samle administrasjonen i Konto, med tydelig samtykke, kanalvalg og avmelding per kategori.

## Beslutning
- Konto › Innstillinger får «Varsler»: kategoriene fra delene personen har, med hva de gjør, kanalene og en bryter.
  Lista over kategoriene står i `src/alerts.js`. Hver kategori hører til én del og én nøkkel i delens innstillinger
  (prefs), og bryteren skriver bare feltet `on` i verdien. Resten (som grensene for vind og kast) blir stående.
- Konto lagrer ingenting nytt: valget ligger der delen allerede leser det (`prefsWith`, beslutning 0005), og tiden for
  samtykket er `at` på innstillingen.
- Kategorier som sender noe (e-post, nettleseren), er av til personen slår dem på. Kategorier som bare vises, er på.
- Det som er aktuelt nå (som påminnelser om utstyret) og hvor mange enheter som får varsler i nettleseren, gir hver
  del selv i `api/produkt/v1/varsler` (kontrakten i hofstadnet/app). Konto-siden henter bare fra samme opprinnelse.
- Varsler i nettleseren slås fortsatt på per enhet i delen, fordi abonnementet hører til delens service worker.
- Driftsvarslene til eieren vises, men settes i oppsettet (`ALERT_TO`).

## Konsekvenser
- En ny kategori er én oppføring i `src/alerts.js` og eventuelt endepunktet hos delen, i samme omgang som delen kan
  sende eller vise den.
- Konto vet hva `on` betyr for nøklene i lista, men tolker fortsatt ikke resten av verdiene.
- Uten nett eller når en del ikke svarer, vises kategoriene uten det som er aktuelt nå.
