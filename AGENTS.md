# AGENTS.md

Instruksjoner for kodeagenter og andre som jobber i repoet. Beskrivelsen av prosjektet står i [README.md](README.md).

## Prosjektet

Konto for hofstad.net (Worker `hofstadnet-account`, D1): personer, nivåer, tilgang per side og tokener for Flylogg,
Været og Status. Ingen egen adresse: sidene bruker den over service binding (RPC `AccountApi`) og viser `/konto/`.

<!-- Én eller to setninger: hva repoet er, hvilken plattform det kjører på, og hvor infrastrukturen er beskrevet. -->

## Kommandoer

| Kommando | Når |
|---|---|
| `npm ci` | Etter kloning og etter endringer i `package-lock.json` |
| `npm run test:unit` | Etter endringer i `src/` eller `public/`, og før hver pull request |
| `powershell -ExecutionPolicy Bypass -File scripts\setup.ps1` | Én gang, av eieren: miljøet, tokenet og eieren i GitHub |
| `npm run dev` | Lokalt på http://localhost:4345/konto/ (testbruker i `.dev.vars`: `DEV_USER`, `OWNER_EMAIL`) |

## Regler

- Følg de felles retningslinjene i https://github.com/hofstadnet/guidelines, og reglene for dette repoet i
  [docs/guidelines/](docs/guidelines/README.md) hvis de finnes.
- Alle endringer går via pull request med grønne sjekker. Ikke push til `main`.
- Oppdater dokumentasjonen i samme pull request som endringen.
- Ingen hemmeligheter, tokens eller private opplysninger i repoet.
- Innstillingene i GitHub (regelsett, påkrevde sjekker, miljøer, variabler) endres i `github.json` i
  [hofstadnet/operations](https://github.com/hofstadnet/operations), ikke i nettleseren.
<!-- Legg til regler som alltid gjelder i dette repoet, f.eks. om sikkerhetshoder eller infrastruktur. -->
- Ingen e-postadresser lagres: bare SHA-256 av adressen og en forkortet adresse. Tokener lagres bare som SHA-256.
- Tilgang avgjøres bare her. Feil eller ingen svar betyr aldri ja: sidene slipper da bare inn eieren.
- Det du ikke har tilgang til, vises ikke. Rettighetene håndheves på serveren i sidene, ikke bare i visningen.
- Logger har aldri adresser, tokener, IP, nettleserinfo eller innhold fra forespørselen.
- Konto-siden har streng CSP og Trusted Types: ingen innebygd kode, ingen style-attributter, ingen HTML fra tekst.
- Endringer i RPC-svarene oppdateres i README.md og i Flylogg, Været og Status i samme omgang.
- Personvernet står på den felles personvernsiden (`src/i18n/nb.ts` og `src/i18n/en.ts` i hofstadnet-web). Endres det
  som lagres, lages en pull request der samtidig.
- Valg som binder tjenesten for lengre tid, får et beslutningsnotat i [docs/decisions/](docs/decisions/).
