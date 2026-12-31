# 0007: Den samlede siden spør Konto direkte, med eget rom for sine innstillinger

- **Dato:** 31.12.2026
- **Status:** Vedtatt (eieren sendte en ny uavhengig vurdering 31.12., funnet om at innloggingen på app.hofstad.net gikk
  gjennom delene)

## Bakgrunn
app.hofstad.net hadde ingen binding til Konto. Hvem man er (`/api/konto/me`) og fellespakken ble hentet gjennom delene
etter tur, Været først, og første ja gjaldt. Var første del treg eller nede, ble hele forsiden treg, og «Logg inn» gikk
via den første delen i lista. Oppsettet av forsiden ble lagret i Konto hos den første delen personen hadde, så det
forsvant når tilgangen endret seg.

## Beslutning
- Skallet får egen binding `ACCOUNT` og kaller `handle()` med `site: 'app'`, uten e-post. E-posten kommer bare fra
  JWT-en (Access står foran `/api/konto` på app.hofstad.net, og aud-en er i `ACCESS_AUD`).
- Med `site: 'app'` svarer Konto bare på `/api/konto/me` og `/api/konto/prefs` (GET, PUT og DELETE av én nøkkel).
  Tokener, eksport og admin gir 404, også for eieren: de brukes på delenes egne adresser (beslutning 0002 i app).
- Den som har minst én side, er innlogget på den samlede siden. Hvilke deler som vises, kommer fortsatt fra `sites`.
- `app` er et eget rom i tabellen `prefs`, ikke en side man får kryss for (`SITES`). Det følger med i eksporten og
  slettes med personen, som de andre.

## Konsekvenser
- Konto må publiseres før skallet tar bindingen i bruk, ellers svarer Konto 401 på den samlede siden.
- Rettighetene i delene avgjøres fortsatt av delene selv gjennom `access()`. Skallet får ingen logikk fra tjenestene.

## Alternativer som ble vurdert
- **Spørre delene samtidig i stedet for etter tur:** raskere, men forsiden ville fortsatt avhenge av delene, og
  innstillingene ville fortsatt ligge hos en tilfeldig del. Forkastet.
- **Lagre forsideoppsettet hos alle delene og bruke det nyeste:** fire skrivinger for én verdi, og kopiene kan bli ulike.
  Forkastet.
