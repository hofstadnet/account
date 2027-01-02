# account

Konto for hofstad.net: hvem som har tilgang til Flylogg, Været, Status og Kunnskap, på hvilket nivå, og tokenene til API og MCP.
Én Worker (`hofstadnet-account`) med egen D1, uten egen adresse. Sidene bruker den over service binding og viser den
som `/konto/` hos seg selv.

Konto samler innstillingene og administrasjonen for alle delene på to sider, så ingen må lete i hver del:

- **Innstillinger** (`/konto/`): kontoen og nivået (hva det har, og hva det ikke har), sidene du har, lys eller mørk visning, varslene fra alle delene, tokenene til API og MCP, og
  lenker til innstillingene som hører til én del (Flylogg: profil, synlighet, koblinger og eksport).
  `/konto/tokener` er en gammel adresse og viser Innstillinger ved tokenene.
- **Admin** (`/konto/admin`, bare Admin): meldingene fra «Meld fra», snarveier til administrasjonen i delene (bare for eieren, på delenes egne
  adresser, Flylogg med `?egen` så forsiden ikke sender videre til den samlede siden), gi tilgang, brukerne med nivå, sider og unntak, og nivåene. Driften har én snarvei, Status › Avansert, som
  lenker videre til det bare Flylogg og Været har.

Den felles menyen har ingen egne punkter for Innstillinger og Admin: nederst står Admin som egen knapp (bare for Admin),
og knappen med navnet og nivået åpner Innstillinger og Logg ut, i sidemenyen på PC og nederst i Mer på mobil. Menyen er
den samme på app.hofstad.net og på de gamle adressene (status.hofstad.net, flights.hofstad.net, wx.hofstad.net):
merket og «I dag» går til forsiden på app.hofstad.net. Under Felles står delene som kategorier (navn og logo, som går
til delen på app.hofstad.net), med sidene sine innrykket under. Bare delene personen har tilgang til vises, og Status står
sist og er foldet sammen fra start. Hver kategori kan foldes, og valget huskes i nettleseren (`hn.meny.lukket`). Under
app.hofstad.net henter menyen de andre delenes punkter fra `<del>/api/produkt/v1/meny` og husker dem i fanen
(`hn.menyer`); på en gammel adresse har de andre delene bare navnet. På mobil står det samme i Mer, men der er bare én
kategori åpen om gangen (den man står i, ellers den første åpne), og arket åpnes fra toppen og er aldri høyere enn den
synlige flaten (`dvh`), så ingen del havner under adresselinja i Safari. Det finnes ingen egen lenke «Alt samlet». Delens egne punkter kommer når delen gir dem (`api/produkt/v1/meny`), men på Konto-siden under
app.hofstad.net hører Konto til alle delene, så ingen del er valgt og menyen har bare de felles punktene
(`shellPart` i `public/konto.js`). Siden har ingen egen fanerad.
Uten innlogging viser den en knapp for å logge inn, og uten tilgang en vei til å bytte konto. Admin har unntak per
person (en rettighet gitt eller tatt bort, f.eks. `station:10042`), og å fjerne en person krever to trykk.
Under app.hofstad.net slipper ikke den samlede siden gjennom `/api/konto/admin` og `/api/konto/tokens`, så Admin sender
videre til delens egen adresse (den man står i hvis man har den, ellers Status, Flylogg eller Været), og Innstillinger
viser en lenke dit i stedet for tokenene.

## Slik henger det sammen

```mermaid
flowchart LR
  p[Person] -->|Logg inn| s["Flylogg · Været · Status"]
  s -->|Google| a[Cloudflare Access]
  a -->|JWT| s
  s -->|"access(e-post, side)<br/>checkToken(token, side)<br/>handle(/konto/, /api/konto/)"| k["Konto<br/>(hofstadnet-account + D1)"]
```

- Innloggingen gjøres av Cloudflare Access med Google, som før. Hver side sjekker JWT-en selv, og spør så Konto.
- Konto tror ikke på e-postadressen siden sender i `handle()`. Alt under `/api/konto/` bruker bare e-posten i JWT-en fra
  Access i forespørselen, som Konto sjekker selv mot nøklene til teamet (`ACCESS_TEAM_DOMAIN`, `src/jwt.js`) og bare
  fra Access-appene i `ACCESS_AUD` i `wrangler.jsonc` ([beslutning 0006](docs/decisions/0006-konto-godtar-bare-kjente-apper.md)).
  Lages en av appene på nytt, må den nye aud-en inn der. Alle
  Workers i kontoen kan binde seg hit, så det er dette som hindrer at en annen Worker later som den er eieren
  ([beslutning 0002](docs/decisions/0002-konto-sjekker-jwt.md)). `access()` og `checkToken()` gir bare svar.
- Konto er eneste kilde til tilgang for Flylogg, Været, Status og Kunnskap. Ingen av dem har egne lister eller lager egne tokener
  lenger. Unntaket er eieren, som alltid slipper inn, og Avansert på Status, som bare er for eieren.
- Konto avgjør tilgangen: nivå (Basic, Premium, VIP, Admin), kryss per side, og unntak per person. Eieren
  (`OWNER_EMAIL`) er alltid Admin. Bare eieren gir Admin, endrer eller fjerner en annen Admin, og endrer innholdet i
  nivåene. De andre Admin kan administrere Basic, Premium og VIP.
- Sidene husker et ja høyst 60 sekunder. Svarer ikke Konto, slipper sidene bare inn eieren. Tilgang åpnes aldri for
  flere ([beslutning 0001](docs/decisions/0001-felles-konto.md)).
- Personvernet står på personvernsiden til appen (https://app.hofstad.net/personvern/).

## RPC (entrypoint `AccountApi`)

| Kall | Svar |
|---|---|
| `access(email, site)` | `{ ok, allowed, id, name, owner, level: { id, name }, admin, sites, rights, deny }` |
| `checkToken(token, site, kind)` | `{ ok, allowed, id, email_hash, token, level, rights, deny, write }` (`email_hash`: SHA-256 av adressen, så siden finner sin egen bruker). `kind` er `api` eller `mcp` |
| `handle(request, { email, site })` | Svaret på `/konto/…` og `/api/konto/…`. For `/api/konto/` må `request` ha JWT-en fra Access (`Cf-Access-Jwt-Assertion`), og e-posten der gjelder |
| `ownerPrefs(site)` | `{ ok, prefs }`: innstillingene til eieren på siden, for jobber uten innlogget person. Bare eieren, og bare for Været ([beslutning 0004](docs/decisions/0004-eierens-valg-til-jobbene.md)) |
| `prefsWith(site, key, { after, limit })` | `{ ok, people: [{ id, prefs }], next }`: innstillingene til dem som selv har lagret nøkkelen og har tilgang til siden, uten adresser eller navn, høyst 500 per side sortert etter id. `next` er markøren til neste side (gis som `after`), `null` når det ikke er flere. Bare nøklene i `PREFS_WITH` (`src/prefs.js`, i dag `vaeret`/`fitAlert` med `fitAlert` og `favorites` i svaret), alt annet gir `ok: false`. Fire spørringer per side ([beslutning 0005](docs/decisions/0005-valg-til-varslene.md)) |

`site` er `flylogg`, `vaeret`, `status` (Avansert) eller `kunnskap` (kursene, bare på app.hofstad.net). Den samlede
siden (hofstadnet/app) bruker `handle()` med `site: 'app'` uten e-post: bare `/api/konto/me` og `/api/konto/prefs`
(innstillingene til forsiden, eget rom ved siden av delenes), og bare for den som har minst én side. Tokener, eksport
og admin gir 404 der ([beslutning 0007](docs/decisions/0007-den-samlede-siden-spor-direkte.md)). `app` er ikke en side man
får kryss for. Med bare krysset
for Kunnskap ser en elev kursene og ikke resten. `ok: false` betyr at Konto ikke kunne svare: siden skal da
behandle det som ukjent, ikke som nei, og bare slippe inn eieren.

Rettighetene: `history:all`, `forecast:all`, `thermal`, `api`, `mcp`, `private`, `webcam`, `clubflights` (klubbturene i Flylogg,
bare lesing), `ask` (Spør om turene i Flylogg, med KI) og `station:<nummer>` for unntak. `deny` er det admin har tatt bort for personen, for eksempel en stasjon som skal skjules.

## Last ned alt ditt

Innstillinger har «Last ned alt ditt»: alt sidene har om personen i én ZIP, laget i nettleseren (`public/eksport.js`,
`public/zip.js`, uten pakker).

- `konto/konto.json` fra `GET /api/konto/eksport`: navn, forkortet adresse, nivå, sider, rettigheter og unntak, valgene
  mellom enhetene (alle sider), tokenene (navn, sider og datoer, aldri sjekksummen) og loggen over endringer på kontoen
  (bare tid, handling og om det var «deg» eller «admin»). Ingenting om andre.
- `<del>/…` fra hver del (`api/produkt/v1/eksport`, kontrakten i hofstadnet/app `docs/produkt.md`): små filer står i
  svaret, store (sporene) hentes én og én, høyst fire samtidig. Bare stier uten `..` og bare samme opprinnelse.
- `LESMEG.txt`: hva som er med og formatene, og hva som ikke kunne hentes.

På app.hofstad.net kommer alle delene med. På en dels egen adresse bare den delen, fordi siden bare henter fra egen
opprinnelse (CSP), og LESMEG.txt sier hvor resten hentes. Været leverer varslene i nettleseren (`vaeret/varsler.json`: enhetene
uten adressen hos push-tjenesten, og varslene for i dag og i morgen). Status og Kunnskap har ingen egne data om personen.

## Varsler

Innstillinger har «Varsler»: alle varslene fra delene personen har, på ett sted ([beslutning 0008](docs/decisions/0008-varsler-samlet-i-konto.md)).
Lista over kategoriene står i `src/alerts.js`.

| Kategori | Del | Nøkkel | Kanaler | Fra start |
|---|---|---|---|---|
| `favoritt`: når en favoritt kan passe i morgen | Været | `fitAlert` | Nettleseren (slås på per enhet i Flyvær), e-post (bare eieren) | Av |
| `utstyr`: sjekk av vingen og ompakking av reserven | Flylogg | `equipAlert` | Vises i Varsler (påminnelsene fra Flylogg) | På |
| `drift`: feil i driften, utløp og fornying (bare eieren) | Status | ingen | E-post til `ALERT_TO` | Alltid på |

| Kall | Svar |
|---|---|
| `GET /api/konto/varsler` | `{ ok, categories: [{ id, site, title, about, channels: [{ id, label, note }], on, at, fixed, sends, href, settings }] }` |
| `PUT /api/konto/varsler/<id>` med `{ "on": true }` | `{ ok, on, at }`. Skriver bare `on` i delens innstilling (`prefs`), resten blir stående |

- Bryteren skriver i innstillingene til delen (som `PUT /api/konto/prefs/fitAlert` fra Været), så jobbene i delen ser
  valget med `prefsWith` uten endringer. Konto lagrer ingenting nytt. `at` er når valget sist ble endret.
- Det som sender noe, er av til personen slår det på. Det som bare vises, er på til det slås av.
- Det som er aktuelt nå, og antall enheter med varsler i nettleseren, henter siden fra delene (`api/produkt/v1/varsler`,
  kontrakten i hofstadnet/app `docs/produkt.md`), forfalt først (`public/varsler.js`). Bare fra samme opprinnelse: alle
  delene på app.hofstad.net, ellers delen man står i. Status gir alarmene i driften (kategorien `drift`, bare eieren):
  stoppede jobber, stille tjenester og kvotene ved 70, 85 og 95 %.
- En ny kategori legges inn i `src/alerts.js` i samme omgang som delen kan sende eller vise den.

## Meld fra

Nederst i menyen (over Admin, og i Mer på mobil) står «Meld fra» for alle innloggede, på alle delene og på
app.hofstad.net. Den åpner et vindu over siden: hva gjelder det (Feil, Forslag, Annet), hva skjedde, og et skjermbilde
av det som vises, som personen ser før sending og kan ta bort ([beslutning 0009](docs/decisions/0009-meld-fra.md)).

- Med følger adressen til siden uten spørrestreng, delen, skjermstørrelsen, lys eller mørk visning og en kort
  nettleserbeskrivelse («Safari på iOS»), aldri hele nettleserstrengen. Vinduet viser alt dette under «Dette sendes med».
- Skjermbildet tegnes i nettleseren fra siden (`report.js`), så det kan se enklere ut enn skjermen. Det kan vise navn og
  turer til andre, og vinduet sier det. Private stasjoner (`data-snap-skip`) er ikke med.
- Lagres i tabellene `reports` og `report_images` (JPEG eller PNG, sjekket på de første bytene, høyst ca. 1 MB, og
  vasket for metadata med `src/metaclean.js`, se [beslutning 0010](docs/decisions/0010-bilder-uten-metadata.md)).
  Høyst 20 meldinger per person per døgn. Skjermbildene slettes etter 90 dager og meldingene etter ett år i ryddingen
  kl. 03 UTC, og alt når personen fjernes. Ikke med i sikkerhetskopien. Egne meldinger (uten bildet) er med i «Last ned alt ditt».
- Bare Admin leser dem: Konto › Admin › Meldinger, nyeste først, med Nye/Sett/Løst og Slett. Admin-knappen i menyen
  viser antallet nye (`reports` i svaret på `/api/konto/me`, bare for Admin).

| Kall | Svar |
|---|---|
| `POST /api/konto/meld` med `{ kind, text, url, part, view, browser, theme, image }` | `{ ok, id }`. `image` er en data-adresse (`image/jpeg` eller `image/png`, base64), eller `null`. 429 over grensen per døgn. Godtas også fra den samlede siden (`site: 'app'`) |
| `GET /api/konto/admin/meldinger?status=ny` | `{ ok, counts: { ny, sett, løst }, reports: [{ id, at, site, part, url, kind, text, view, browser, theme, status, image, person: { id, name, level } }] }` |
| `GET /api/konto/admin/meldinger/<id>/bilde` | Skjermbildet |
| `PATCH /api/konto/admin/meldinger/<id>` med `{ status }` | `{ ok }`. `ny`, `sett` eller `løst` |
| `DELETE /api/konto/admin/meldinger/<id>` | `{ ok }` |

## Innstillinger mellom enheter

Små valg som skal følge personen til alle enhetene og adressene (wx.hofstad.net og app.hofstad.net), som
favorittstasjonene og området i Flyvær i Været ([beslutning 0003](docs/decisions/0003-innstillinger-mellom-enheter.md)).

| Kall | Svar |
|---|---|
| `GET /api/konto/prefs` | `{ ok, id, site, prefs: { <nøkkel>: { v, at } } }` for siden som spør |
| `PUT /api/konto/prefs/<nøkkel>` med `{ "v": … }` | `{ ok, at }`. `v: null` sletter |
| `DELETE /api/konto/prefs/<nøkkel>` | `{ ok, at }` |

- Lagres per person (id, ikke adresse) og side, i tabellen `prefs`. Nøkkelen er `[a-z][a-zA-Z0-9]{0,39}`, verdien
  høyst 4 KB JSON, og høyst 20 nøkler per side. Konto sjekker bare formen. Siden bestemmer hva som lagres, og sender
  aldri posisjoner eller annet om andre.
- `at` er klokka hos Konto. Siste skriving gjelder. Siden har en kopi i nettleseren, så den virker uten nett og når
  Konto er nede. Første gang en enhet logger inn, slår siden sammen lista i nettleseren med den i Konto, så ingenting
  forsvinner, og sender endringer som ble gjort uten nett når den får kontakt igjen. `id` er personen, så en enhet der
  en annen logger inn, tar den nye personens valg i stedet for å slå dem sammen.
- Skriving godtas fra delens egen adresse og fra den samlede siden (`APP_ORIGINS` i `wrangler.jsonc`).
- Slettes når personen fjernes, og er med i sikkerhetskopien.

## Fellespakken

`public/shell/` er delt med sidene, som laster filene fra seg selv under `konto/shell/` (sendt hit over bindingen), så
det er samme kode overalt uten kopier: nivåmerkene (`badges.js`, `badges.css`) og merket i toppfeltet (`chip.js`). Siden
setter et tomt element med `data-hn-konto` i toppfeltet og laster `konto/shell/badges.css` og
`<script type="module" src="konto/shell/chip.js">`. Merket vises bare for innloggede med tilgang og lenker til Konto.
Svarer ikke Konto, vises det ikke, og resten av toppfeltet er som før. Innloggingsboksen, `sso.js`, `theme.js` og
JWT-sjekken flyttes hit etter hvert.

`public/shell/v1/` er felles utseende for alle delene og app.hofstad.net (`konto/shell/v1/…`). Kontrakten mellom
skallet og delene står i `docs/produkt.md` i hofstadnet/app.

| Fil | Hva |
|---|---|
| `tokens.css` | Fargene (mørk som standard, lys med `data-theme="light"`), skriftene Inter og Inter Tight, bakgrunnen fra forsidene (`body.hn`) og stilen til ikonene |
| `icons.js` | `icon(navn)` og `logo(del)`: Hofstad.NET-merket, logoene til Været, Flylogg og Status, og ikonene til toppfeltet og menyen. Bygd med `createElementNS` |
| `shell.js`, `shell.css` | `mountShell()`: menyen og toppfeltet. På PC en sidemeny som Flyloggs: merket og driftsprikken øverst, punktene med ikon i grupper, hovedhandlingen som egen knapp, gruppen Hofstad.NET med de andre delene, og nederst et kort med navn, nivåmerke, tema og Logg ut. Toppfeltet vises da ikke (`--hn-top-h` blir 0). På mobil toppfeltet (merket, driftsprikk, nivåmerke, tema, Konto) og en bunnmeny med tre punkter, pluss for hovedhandlingen og Mer med resten i de samme gruppene. `shell.css` har også finishen fra forsiden til Flylogg: `hn-pub`, `hn-pub-main`, `hn-hero`, `hn-lead`, `hn-login` (med `hn-sso` for Google-knappen og `hn-login-note` for teksten under, like på alle delene), `hn-features`, `hn-feature`, `hn-card`, `hn-btn` (`primary`) og `hn-foot`. `hn-glow` gir boksene med tall og korte svar den blå gløden i begge visninger, med mørke farger inni (tall i lime med `hn-glow-num`). Den brukes ikke på skjemaer, tabeller, varsler, kart og grafer |
| `local.js` | Felles utlogging: `guardLogout()` fanger «Logg ut» (lenkene til `/cdn-cgi/access/logout`) spør først delene (`mayLogout()`: funksjonene i `globalThis.hnLeaveChecks`, der en del med noe som ikke er lagret, gir `false` når personen vil bli, og da slettes ingenting), og kjører så `clearLocalData()`, som sletter det delene har meldt fra om i `localStorage` under `hn.lokalt.<del>` (`{ ls, caches, idb }`), høyst 1,5 s. `mountShell()` og `konto.js` slår den på. Tema og valg som ikke er om personen, meldes ikke og blir stående |
| `share.js` | Del det som vises som bilde eller GIF (kart, grafer, tegninger, webkamera): `sharePanel(box, { make, makeGif, prefix, what, title, gifLabel })` lager bildet med en gang og gir «Kopier bilde» (PNG på utklippstavlen, uten å lagre), «Del …» (delemenyen der nettleseren kan dele filer) og «Last ned», og en knapp for GIF når `makeGif` finnes. GIF kan ikke kopieres i nettleserne, og panelet sier det. Byggesteinene: `framed(lerret, { title, sub, legend, credit, scale, over })` (uten adresse og uten felt over og under: som standard står tittel og undertittel lite oppå øverst til venstre, tegnforklaringen nederst til venstre og krediteringen nederst til høyre, så bildet er like stort som innholdet; `over: false` for grafer og tegninger gir én smal linje under i stedet, så teksten ikke dekker tallene), `svgImage()`/`inlineSvg()` (SVG til bilde med stilene som attributter og skriftene innbakt fra `fontFaces()`, `layer(navn)` styrer elementer med `data-layer`, fargeforløp og filter følger med, `data-particle` og `animateMotion` tas bort, og elementer med CSS-animasjon får ikke opacity fra skjermen), `paintNode()` og `paintMap()` (HTML og Leaflet-kart fra skjermen til lerret, `data-snap-skip` holdes ute), `fit()`, `pngBlob()`, `gifBlob(frames, { delay, last })` og `fileName(prefix, what, ext)`. Alt lages i nettleseren; bildene må komme fra egen opprinnelse eller være blob-adresser. Stilene for `.snap-status` og `.snap-acts` står i `shell.css`. Lastes med dynamisk import, som `shell.js` |
| `report.js` | «Meld fra» (se eget avsnitt): `openReport({ root, part, me, text, kind })` åpner vinduet (text og kind er en valgfri begynnelse på meldingen fra delen; `openReport(me, { text, kind })` i `shell.js` gjør det samme for delene), `pageShot()` tegner skjermbildet av vinduet med `paintNode()` fra `share.js` (bilder, lerret og Leaflet-kart tegnes selv, bilder fra andre adresser blir grå felt, `data-snap-skip` holdes ute), `shotData()` gjør det til JPEG under 1,4 MB. Lastes først ved trykk på knappen |
| `gifenc.js` | GIF-koderen til `share.js`, kopiert fra npm (gifenc, låst versjon) av `npm run build`, ikke i git. Lastes først når en GIF lages |
| `fonts/` | Skriftene, kopiert fra npm av `npm run build` (`scripts/vendor.mjs`), ikke i git |

Slik tar en del pakken i bruk (Status gjorde det først):

- I `<head>`: `konto/shell/v1/tokens.css`, `konto/shell/badges.css` og `konto/shell/v1/shell.css`. Behold sidens egne
  fargevariabler i `:where(:root)` som reserve: da vinner `tokens.css` når den er der, og siden har farger når Konto
  svikter og siden gir tom fil.
- `<body class="hn">` med `<header data-hn-top>`, `<nav data-hn-nav>` og innholdet i `<main>` (eller `data-hn-main`).
  Bunnteksten kan stå som `<footer>` rett under `<body>`.
- Last `shell.js` med dynamisk import og sjekk at `mountShell` finnes, for siden gir `export {}` når Konto svikter, og
  da ville en statisk import stoppe hele modulen:
  `import('./konto/shell/v1/shell.js').then((m) => m.mountShell?.({ part, items, health })).catch(() => {})`.
- Slår siden opp personen selv (som forsiden på app), gir den svaret til menyen med `me`: et løfte om
  `{ me, known }`, der `known: false` betyr at innloggingen er ukjent (feil, for mange kall, tidsavbrudd). Da spørres
  Konto én gang, og siden og menyen er alltid enige. Ved ukjent innlogging blir det som står, stående (siste svar i
  fanen eller den ventende menyen): «Logg inn» tegnes ikke over innhold siden alt viser. Uten `me` spør menyen selv.
- Menypunktene er `{ id, label, href, icon, group, primary }` (som `api/produkt/v1/meny`): høyst 14, `icon` er et navn
  fra `icons.js`, `group` er overskriften (høyst 30 tegn), og punkter uten `group` står øverst uten overskrift. Ett punkt
  kan ha `primary`. Punkter med `tab: true` står i bunnmenyen på mobil (høyst tre, ellers de første). Siden skal ikke i tillegg ha en fanerad med de samme valgene.
- Aktivt menypunkt følges ved `hashchange` og `popstate`. På delens egen adresse står delens logo øverst til venstre.
  Under app.hofstad.net (også når en del står under `/<del>/`) står Hofstad.NET-merket med lenke til forsiden på app,
  bytteren viser alltid alle tre delene (de har åpne forsider), og menyen har «Felles» (I dag og Søk), og delene står som én bryter nederst, rett over temavalget (logo og navn, den man står i markert,
  også nederst i Mer på mobil). Lokalt gir `mountShell({ underApp: true })` det samme. Menyen til delen man står i,
  kommer etter Felles;
  et punkt med id `sok` skjules der, for Felles har søk. På «I dag» vises ingen delmeny.
  Søk i Felles åpner et søkevindu over siden man står på, på PC midt på og på mobil som et kompakt felt øverst (`search.js`, lastes først ved bruk), med treff
  fra `<del>/api/produkt/v1/sok?q=` i delene personen har. `/` eller Ctrl+K åpner det også. Lenken går til `sok` på app,
  som er reserven når vinduet ikke kan åpnes, og forsiden på app åpner vinduet med `?q=`. Nivåmerket og Konto krever
  fortsatt innlogging.
- Utlogget (Konto kjenner ikke personen, eller delen gir ingen menypunkter) vises bare toppfeltet: merket, bytteren med
  alle tre delene, tema og «Logg inn» til høyre. Ingen sidemeny og ingen bunnmeny. Sidemenyen kommer når innloggingen
  er bekreftet (`body.hn-has-side`). På mobil viser bytteren da bare logoene, og under 400 px blir toppfeltet tettere.
  Får ikke alt plass (stor tekst, zoom), ruller bytteren i seg selv, aldri hele siden (ingen vannrett rulling ved 320 px).
- Mens svaret fra Konto er på vei: står hintet `hn_innlogget=1` (sso.js i delene, og menyen setter det selv når Konto
  kjenner personen), tegnes menyen som for en innlogget, med tom plass der Konto-knappen og kortet nederst kommer, aldri
  «Logg inn» eller «Ikke innlogget». Siste svar (navn, nivå, admin og deler) huskes i fanen (`sessionStorage` `hn.me`)
  og brukes bare så lenge hintet står, så menyen er ferdig med en gang ved neste sidebytte. Svarer Konto noe annet,
  tegnes det på nytt. «Logg ut» glemmer det (`local.js`). Hintet gir aldri tilgang.
- Under app husker fanen delen man sist var i (`sessionStorage` `hn.del`: delens id, rot og menypunktene, ingenting om
  personen). «I dag» og Søk viser da menyen til den delen, med delen markert i bryteren, så man kommer rett tilbake.
  En ny fane, eller app.hofstad.net åpnet direkte, viser bare Felles og delene til man har vært i en del. «Logg ut»
  glemmer det.
- `hn-fold` på `<details>` gir en boks som foldes sammen, med pil som dreies når den åpnes. Brukes for detaljer under
  et svar (Bruk og kostnad i Status), så alle delene folder likt.
- Felles byggeklosser, så like valg ser like ut på alle sidene (oversikten over avvikene står i
  [docs/like-funksjoner.md](docs/like-funksjoner.md)):
  - `--hn-max` (1480 px) er største bredde på innholdet i delene, også forsiden «I dag», med `--hn-pad` (40 px) på hver
    side og `--hn-pad-top` (32 px) over på PC. Bare kartvisninger bruker hele flaten.
  - `.seg` (knapperad med ett valg på: periode, hvem sine turer, visning) får formen og høyden (40 px) herfra.
    Valgt knapp har `aria-pressed="true"`, `class="on"` eller `aria-selected="true"`. Delene styrer bare plasseringen.
  - `.hn-crumbs` gir brødsmuler over overskriften, med › mellom leddene.
  - `.hn-empty` for en tom liste, med valgfri knapp.
  - Knappene i «Del bilde» (`.snap-acts .chip-btn`) er stilt her, så de ser like ut i Flylogg, Været og Status.
- «Hopp til innholdet» er første stopp med tastaturet på alle sider, synlig bare med fokus. Har siden sin egen lenke
  (`a.skip`), brukes den. Hoppet flytter fokus til den synlige `<main>` uten å endre adressen, så `#/…` i Flylogg står.
- Lesbarhet: ingen tekst i menyen under 11 px (gruppenavn 11,5 px, bunnmenyen 12 px) og ingen gjennomsiktighet på
  tekst, så den kan leses i sollys. Fargeparene i `tokens.css` har minst 4,5:1 i både lys og mørk.
- Sidebytte under app (samme opphav) bruker view transitions i nettleseren: menyen står stille, og bare innholdet tones.
  Uten støtte, eller med redusert bevegelse, byttes siden som før.

`v1` i stien er versjonen. Endres noe så sider som bruker v1 brekker, kommer det i `v2/`, og v1 blir stående til alle
har byttet.

## Kom i gang

```bash
npm ci
npm run build   # skriftene til fellespakken
npm run test:unit
npm run dev   # http://localhost:4345/konto/ som testbrukeren i .dev.vars (DEV_USER)
```

`.dev.vars` lokalt (ikke i git):

```
DEV_USER=eier@example.invalid
OWNER_EMAIL=eier@example.invalid
OWNER_NAME=Eier Testesen
```

## Kontrakten

RPC-en står i [contracts/rpc/AccountApi.json](contracts/rpc/AccountApi.json). Flylogg, Været og Status har en kopi,
og røyktesten i hofstadnet/operations (`crosscheck.json`) passer på at kopiene er like.

## Sikkerhetskopi og Status

- Hver natt kl. 03:17 UTC skrives alle tabellene som JSON til R2-bøtta `account-backup` (`src/backup.js`), under
  `backup/<dag>/`, med `manifest.json` sist (antall rader og SHA-256 per del). Kopier eldre enn 35 dager slettes.
  Jobben i [hofstadnet/operations](https://github.com/hofstadnet/operations) (`offsite.json`) kopierer de hele kopiene
  kryptert ut av Cloudflare. Kopiene har det samme som databasen: bare sjekksummer av adresser og tokener.
- Hver time sendes et sammendrag til statussiden over binding `STATUS` (`src/status.js`, `hofstadnet-status/1`): om
  ryddingen og kopien gikk, og hvor gammel kopien er. Aldri personer, adresser eller tokener.
- Gjenoppretting: hent en hel kopi (mappe med `manifest.json`), og kjør

  ```bash
  node scripts/restore.mjs <mappe> restore.sql   # kontrollerer hver del mot manifestet, uten tokenene
  npx wrangler d1 execute hofstadnet-account --remote --file restore.sql
  ```

  SQL-en tømmer tabellene og legger inn radene fra kopien, unntatt tokenene: et token som ble trukket tilbake etter
  kopien, skal ikke bli gyldig igjen, så alle lager nye i Konto › Innstillinger › Tokener (`--behold-tokener` legger dem inn, bare når
  ingen er trukket tilbake siden). Personene og nivåene legges inn uten tilgang (ingen sider, ingen Admin, ingen unntak),
  så tilgang som ble tatt bort etter kopien, ikke kommer tilbake av seg selv. Eieren har alltid alt og gir tilgangen
  på nytt i Konto › Admin (`--med-tilganger` legger den inn som i kopien, bare når ingen har mistet tilgang siden).
  Innstillingene (`prefs`) kan mangle i kopier fra før 28.12.2026, og står da urørt.
  Skriptet stopper hvis en annen tabell mangler eller står to ganger i manifestet, og sier
  hvor mange personer og Admin kopien har. Gå gjennom Konto › Admin før sidene tas i bruk igjen.

## Oppsett i drift

- Miljøet `production` i GitHub med `CLOUDFLARE_DEPLOY_TOKEN` (Workers Scripts Edit og D1 Edit), `OWNER_EMAIL` og
  `OWNER_NAME`, og repovariabelen `CLOUDFLARE_ACCOUNT_ID`. `scripts/setup.ps1` lager alt dette første gang
  (`powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`), og tilbyr å publisere. Med `-Backup` lager det også
  bøtta `account-backup` og gir lesetokenet for kopien utenfor Cloudflare lov til å lese den. Publiseringen trenger
  ingen rettigheter på bøtta, men den må finnes før første publisering med sikkerhetskopien.
- Publiseringen fra `main` ([ci.yml](.github/workflows/ci.yml)) noterer versjonen som kjører, og `scripts/smoke.sh`
  sjekker etterpå at fellespakken kommer gjennom delene på app.hofstad.net med innhold, og at Access stopper
  `/api/konto/me`. Feiler den, går Workeren tilbake til versjonen fra før, og jobben feiler.
- Innstillingene står i `github.json` i [hofstadnet/operations](https://github.com/hofstadnet/operations).

## Sikkerhet

Se [SECURITY.md](SECURITY.md).
