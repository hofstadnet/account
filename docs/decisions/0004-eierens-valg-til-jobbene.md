# 0004: Jobbene i sidene kan lese valgene til eieren

- **Dato:** 29.12.2026
- **Status:** Vedtatt (eieren sa ja til å få beskjed kvelden før når et favorittsted kan passe)

## Bakgrunn
Været skal sende eieren en e-post kvelden før når en av favorittstasjonene kan passe for flying. Favorittene ligger i
Konto (beslutning 0003), og `/api/konto/prefs` krever JWT-en fra Access. En jobb som går av seg selv om kvelden, har
ingen innlogget person og dermed ingen JWT.

## Beslutning
- Ny RPC-metode `ownerPrefs(site)` gir innstillingene til eieren (den første adressen i `OWNER_EMAIL`) på én side.
  Bare Været kan få dem (`OWNER_PREF_SITES`), fordi bare Været sender e-posten. En ny side legges til der.
- Bare eieren. Sidene sender e-post bare til eieren (bekreftet mottakeradresse i e-postrutingen til sonen), så ingen
  annen persons valg trengs uten innlogging. Metoden tar ingen adresse eller id, så den kan ikke brukes til å lese
  andre.
- Konto tolker fortsatt ikke verdiene. Delen bestemmer selv om eieren har slått noe på.

## Konsekvenser
- Skal flere enn eieren få beskjed, trengs en annen kanal (for eksempel varsler i nettleseren) og en ny beslutning, ikke
  en utvidelse av denne metoden til andre personer.
- Personvernsiden sier at Været leser favorittene til eieren om kvelden når e-posten er slått på.
