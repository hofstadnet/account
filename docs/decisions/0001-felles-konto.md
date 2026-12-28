# 0001: Felles konto, nivåer og tokener

- **Status:** Vedtatt

## Bakgrunn
Tilgangen lå i Flylogg (eieren, `ALLOWED_USERS`, invitasjoner), Været spurte Flylogg, og Status slapp bare inn eieren.
Tokenene til API og MCP ble laget på hver side for seg. Eieren ville ha roller og nivåer, velge hvilke sider hver
person får, skjule enkeltting som stasjoner, og administrere tilgang og tokener ett sted.

## Beslutning
- Innloggingen gjøres fortsatt av Cloudflare Access med Google. Vi bygger ikke innlogging selv.
- En egen tjeneste, Konto, avgjør tilgangen. Den har ingen egen adresse og nås bare over service binding fra Flylogg,
  Været og Status, som viser den som `/konto/` og `/api/konto/`. Konto sjekker JWT-en i `/api/konto/` selv ([0002](0002-konto-sjekker-jwt.md)).
- Hver person har ett nivå (Basic, Premium, VIP eller Admin), et kryss per side og unntak per person. Nivåenes navn og
  innhold endres av admin. Eieren (`OWNER_EMAIL`) er alltid Admin.
- Sidene husker et ja høyst 60 sekunder. Feil eller ingen svar betyr ikke nei og ikke ja: bare eieren slipper inn.
- Tokenene samles i Konto. Ett token kan gjelde flere sider, men da høyst 90 dager. Et token virker bare så lenge
  personen har siden og API på nivået.
- Bare SHA-256 av e-postadressen og tokenet lagres.

## Konsekvenser
- Én feil i Konto kan stenge alle andre enn eieren ute på alle tre sidene samtidig. Status-siden overvåker Konto.
- Sidene må håndheve rettighetene på serveren i alle veier ut (sider, API, MCP, RPC og tall regnet av skjulte data).
- Flyttingen gjøres i steg: kopiere inn brukere og tokener, prøvedrift med telling av avvik, bytte én side om gangen.
  Ferdig 28.12.2026: de gamle listene og de egne tokenene er tatt bort ([0002](0002-konto-sjekker-jwt.md)).

## Alternativer som ble vurdert
- **Bygge innloggingen selv (Google OAuth i Workeren):** mer kode som kan slippe inn alle ved én feil. Forkastet.
- **Egen adresse for Konto eller en startside:** én offentlig adresse og Access-app til, og kjennes ikke som en del av
  sidene. Forkastet.
- **Beholde lista i Flylogg:** gir ikke nivåer, sider per person eller tokener på ett sted.
