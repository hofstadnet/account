# 0002: Konto sjekker JWT-en selv, og gamle tilgangsveier er borte

- **Dato:** 28.12.2026
- **Status:** Vedtatt (eieren: «Ta for deg alt som er fornuftig endre i lista»)

## Bakgrunn
To uavhengige gjennomganger 27. og 28.12. fant to ting:

- Konto trodde på e-postadressen fra den som kaller. Alle Workers i samme Cloudflare-konto kan binde seg til Konto, så
  den som får tak i en publiseringsnøkkel, kunne lage en Worker som sier at den er eieren og gjør seg til Admin eller
  lager tokener.
- Tilgangen ble ikke avgjort bare i Konto. Flylogg slapp inn fra `ALLOWED_USERS` og invitasjoner før Konto ble spurt,
  Været hadde en vei gjennom Flylogg, og Flylogg, Været og Status lagde egne tokener med egne regler.

## Beslutning
- Alt under `/api/konto/` (det som endrer eller lager noe for en person) bruker bare e-posten i JWT-en fra Access i
  forespørselen. Konto sjekker signaturen mot nøklene til teamet, utsteder og utløp selv (`src/jwt.js`). Sier siden en
  annen adresse enn JWT-en har, gjelder ingen. Uten JWT er man ikke logget inn. Bare lokalt (`DEV_USER`) holder
  adressen fra siden.
- Konto godtar alle Access-appene i teamet. JWT-en viser at personen har logget inn med adressen, og mottakeren (aud)
  sjekker siden selv. `ACCESS_AUD` kan snevre inn senere. Erstattet 31.12.2026 av beslutning 0006: bare de kjente
  appene, og lista er påkrevd.
- `access()` og `checkToken()` endrer ingenting og tar fortsatt e-post og token.
- Konto er eneste kilde til tilgang. Eieren (`OWNER_EMAIL` hos siden) slipper inn når Konto ikke svarer. Status har ett
  bevisst unntak: Avansert er bare for eieren.
- Nye tokener lages bare i Konto (`hn_`). Flylogg lager ikke flere `fll_` (det ene som finnes, går ut av seg selv), og
  Været og Status har ingen egne tokener lenger.
- En gjenoppretting legger ikke tokenene inn igjen, og personene kommer inn uten tilgang til eieren har gitt den på
  nytt (`scripts/restore.mjs`, `--med-tilganger` for å ta den med). Kopien vet ikke om det som ble tatt bort etter at
  den ble laget. Tilføyd 28.12.2026 etter den andre gjennomgangen.

## Konsekvenser
- Den som har en publiseringsnøkkel, kan fortsatt skrive over Konto selv. Det stoppes bare av at Konto og nøklene
  skilles (egen Cloudflare-konto, eller nøkler som bare kan publisere én Worker). Det er ikke gjort ennå.
- Etter en gjenoppretting må alle lage nye tokener.

## Alternativer som ble vurdert
- **Sidene sender JWT-en som eget argument i alle kall:** endrer kontrakten for alle tre sidene uten å gi mer enn at
  Konto leser hodet i forespørselen den alt får. Forkastet.
- **Pinne mottakerne (aud) for alle Access-appene:** Konto må da oppdateres hver gang en app lages på nytt, og stenger
  ellers alle ute av Konto-siden. Kan slås på med `ACCESS_AUD`.
- **Bevare tilbakekallinger utenfor databasen:** krever et eget lager som også må kopieres. Å legge inn tokenene på
  nytt er enklere og like sikkert.
