# Like funksjoner på alle sidene

Det samme valget skal se likt ut og virke likt i Flylogg, Været, Status, Konto og på «I dag», uansett hvilken side man
står på. Her står reglene, hvor koden er, og avvikene som er funnet og rettet. Nye sider følger reglene, og bruker de
felles klassene i fellespakken (`public/shell/v1/shell.css`) der de finnes.

## Reglene

| Funksjon | Regel | Felles kode |
|---|---|---|
| Bredde | Låst og lik på alle sidene med sidemeny, også «I dag»: `main` er høyst `--hn-max` (1480 px), venstrestilt etter sidemenyen, med `--hn-pad` (40 px) på hver side og `--hn-pad-top` (32 px) over. Innholdet er da 1 400 px og starter på samme sted på alle sidene. Bare kartvisninger (Været: Kart og Begge, kart i fullskjerm) bruker hele flaten. Bunnteksten følger samme bredde. Mobil har delenes egen marg. | `--hn-max`, `--hn-pad`, `--hn-pad-top` i `tokens.css` |
| Knapperad med ett valg | `<div class="seg" role="group" aria-label="…">` med `<button type="button" aria-pressed>`. 40 px høye knapper, valgt knapp i flatefargen med skygge. | `.seg` i `shell.css` |
| Hvem sine turer | Alle, Klubb, Mine i den rekkefølgen, med de ordene. I adressen som `?vis=`. Klubb bare for den som ser klubbturene. Standard Alle på sider om steder, kart og rekorder, Mine på sider om egen logg. | `scopeSeg` i Flylogg (`public/js/app/common.js`) |
| Periode | Som knapper korte ord: «3 t», «24 t», «7 d», «30 d», «90 d». I en liste hele ord: «Siste 30 dager», «Alle år». Valget står i adressen (eller i `prefs` når det er et oppsett), så det er det samme når man kommer tilbake. | `.seg` |
| Brødsmuler | Over overskriften, med › mellom leddene. Ingen «Tilbake»-knapp med `history.back()`: lenkene går til en fast side. | `.hn-crumbs` (ny), `.crumbs` i Flylogg |
| Vind | m/s overalt, retning med norske bokstaver (N, NØ, Ø …). Fart over bakken i km/t. | `compass` i delene |
| Kartlag | «Kart» og «Flyfoto», knappen «Lag» / «Lag og filtre» med samme panel. Fullskjerm med ikonet med fire hjørner, Esc går ut. | `standardLayers` i Flylogg, `map.js` i Været |
| Del bilde | Samme panel og knapper overalt: Kopier bilde, Del …, Last ned. | `share.js`, `.snap-acts .chip-btn` |
| Tom liste | Én setning som sier hva som mangler, helst med hva man kan gjøre, midtstilt, eventuelt med en knapp under. Korte «Ingen» i en celle eller rad er ikke tomme lister. | `.hn-empty` (Flylogg, Status) |
| Hvor lenge siden | «nå nettopp» (under 90 s), «for 12 min siden», «for 5 t siden» (under 48 t), så datoen i norsk tid («24. des. 2026»). Bare i trange kort og merker på kartet i Været står det kort: «nå», «12 min», «5 t». | `Format.ago` i Flylogg (`public/js/format.js`), `public/ago.js` i Status, `ageText` i Været (den korte), med samme testtilfeller |
| Sletting | Det som ikke kan angres, spør først og sier hva som forsvinner: `confirm()` med navnet og «Det kan ikke angres» (Flylogg, Været), eller to trykk med «Bekreft: …» som går tilbake etter fem sekunder (Konto). | tekst |
| Henter | «Henter …» med ellipse, aldri «Laster». | tekst |
| Feil | Hva som skjedde, og knappen «Prøv igjen» når et nytt forsøk kan hjelpe (ikke ved 401/403). Svarer ikke Konto: «Får ikke sjekket innloggingen akkurat nå», «Kontoen svarer ikke. Prøv igjen om litt.» og knappen «Prøv igjen», aldri «Ingen tilgang» eller den åpne forsiden. | tekst |

## Avvik funnet 31.12.2026, og hva som er gjort

| Avvik | Hvor | Gjort |
|---|---|---|
| Knappene i «Del bilde» var nettleserens standardknapper | Flylogg, Status | Stilt i fellespakken |
| Knapperadene hadde tre former (rund pille, firkant, fylt med primærfarge) | Været og Status, Flylogg, Konto | Én form fra fellespakken |
| Største bredde 1100, 1180 og 1480 px | Konto, Været og Status, Flylogg | `--hn-max` 1480 px for alle |
| Bredden hoppet mellom sidene (1.1.2027): «I dag» 2 400 px, Flylogg 1 880 px på skjermer over 2 000 px, marg 14 px i Været og Status mot 40 px ellers, bunnteksten 1 180 px i Været | I dag, Flylogg, Været, Status | Alle bruker `--hn-max`, `--hn-pad` og `--hn-pad-top` |
| Alle/Klubb/Mine i ulik rekkefølge og med ulike ord («Mine turer», «Alle turer») | Utvikling, flystedsiden, Kart i Flylogg | `scopeSeg` |
| Periode i knappene med ulike ord («Døgn», «Uke», «Måned», «14 dager», «3 d») | Status, Flylogg, Været | Korte ord overalt |
| Perioden på stasjonssiden og i webkameraet ble glemt ved ny lasting | Været | I adressen |
| Periode og sortering i lista over delte turer på Klubb ble glemt | Flylogg | `prefs.clubList` |
| «Alt» der resten sier «Alle år» | Flylogg Klubb | «Alle år» |
| Brødsmuler med /, · og › om hverandre | Flylogg | › overalt |
| Vind i km/t på turen (anslått fra sirklene, modellvinden time for time), m/s ellers | Flylogg | m/s |
| «Topokart» i 3D, «Kart» i 2D | Flylogg | «Kart» |
| Webkameraets periodevalg var egne brikker, ikke knapperaden | Været | `.seg` |
| Tokener i Konto ble slettet på første trykk, personer krevde «Bekreft» | Konto | To trykk også for tokener |
| Konto nede ga tre ulike tekster («Får ikke sjekket innloggingen», «Kan ikke sjekke tilgangen», «Ingen tilgang») og bare I dag hadde «Prøv igjen» | Konto, Været | Samme tekst og knapp (Flylogg og Kunnskap i egne tråder) |
| Tomme lister som grå tekst i kortet, `.empty` i Flylogg, ingen felles form | Flylogg, Status | `.hn-empty` (1.1.2027) |
| Feil i Status uten «Prøv igjen» (måletall, serie, logger, prognose, detaljer, arkitektur, toppen) | Status | `retryNote` (1.1.2027) |
| Fire ulike «siden»-tekster («5 min siden», «for 5 timer siden», «for under en time siden», dato med klokkeslett) | Status, Flylogg (to steder) | Én regel og én hjelper per del (1.1.2027) |

## Ikke endret, med grunn

- Fullskjerm i 3D i Flylogg har tekstknapp («⛶ Fullskjerm») fordi den har avspilling og meny i tillegg. Kartene har
  ikonet som Været.
- Været har ingen Alle/Klubb/Mine: stasjonene er ikke noens. Flyvær har «Område» i stedet.
- Status har ikke søk eller favoritter.
- «Hvor lenge siden» er en liten hjelper i hver del, ikke i fellespakken: teksten skal virke også når Konto er nede.
  Samme testtilfeller i Flylogg og Status holder dem like.
