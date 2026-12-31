# Like funksjoner på alle sidene

Det samme valget skal se likt ut og virke likt i Flylogg, Været, Status, Konto og på «I dag», uansett hvilken side man
står på. Her står reglene, hvor koden er, og avvikene som er funnet og rettet. Nye sider følger reglene, og bruker de
felles klassene i fellespakken (`public/shell/v1/shell.css`) der de finnes.

## Reglene

| Funksjon | Regel | Felles kode |
|---|---|---|
| Bredde | Innholdet i delene er høyst `--hn-max` (1480 px), venstrestilt etter sidemenyen. «I dag» er et brett med widgeter og går bredere (2400 px). | `--hn-max` i `tokens.css` |
| Knapperad med ett valg | `<div class="seg" role="group" aria-label="…">` med `<button type="button" aria-pressed>`. 40 px høye knapper, valgt knapp i flatefargen med skygge. | `.seg` i `shell.css` |
| Hvem sine turer | Alle, Klubb, Mine i den rekkefølgen, med de ordene. I adressen som `?vis=`. Klubb bare for den som ser klubbturene. Standard Alle på sider om steder, kart og rekorder, Mine på sider om egen logg. | `scopeSeg` i Flylogg (`public/js/app/common.js`) |
| Periode | Som knapper korte ord: «3 t», «24 t», «7 d», «30 d», «90 d». I en liste hele ord: «Siste 30 dager», «Alle år». Valget står i adressen (eller i `prefs` når det er et oppsett), så det er det samme når man kommer tilbake. | `.seg` |
| Brødsmuler | Over overskriften, med › mellom leddene. Ingen «Tilbake»-knapp med `history.back()`: lenkene går til en fast side. | `.hn-crumbs` (ny), `.crumbs` i Flylogg |
| Vind | m/s overalt, retning med norske bokstaver (N, NØ, Ø …). Fart over bakken i km/t. | `compass` i delene |
| Kartlag | «Kart» og «Flyfoto», knappen «Lag» / «Lag og filtre» med samme panel. Fullskjerm med ikonet med fire hjørner, Esc går ut. | `standardLayers` i Flylogg, `map.js` i Været |
| Del bilde | Samme panel og knapper overalt: Kopier bilde, Del …, Last ned. | `share.js`, `.snap-acts .chip-btn` |
| Tom liste | Én setning som sier hva som mangler, helst med hva man kan gjøre. | `.hn-empty` (ny), `.empty` i Flylogg |
| Sletting | Det som ikke kan angres, spør først og sier hva som forsvinner: `confirm()` med navnet og «Det kan ikke angres» (Flylogg, Været), eller to trykk med «Bekreft: …» som går tilbake etter fem sekunder (Konto). | tekst |
| Henter | «Henter …» med ellipse, aldri «Laster». | tekst |
| Feil | Hva som skjedde, og «Prøv igjen» når et nytt forsøk kan hjelpe. Svarer ikke Konto: «Får ikke sjekket innloggingen akkurat nå», «Kontoen svarer ikke. Prøv igjen om litt.» og knappen «Prøv igjen», aldri «Ingen tilgang» eller den åpne forsiden. | tekst |

## Avvik funnet 31.12.2026, og hva som er gjort

| Avvik | Hvor | Gjort |
|---|---|---|
| Knappene i «Del bilde» var nettleserens standardknapper | Flylogg, Status | Stilt i fellespakken |
| Knapperadene hadde tre former (rund pille, firkant, fylt med primærfarge) | Været og Status, Flylogg, Konto | Én form fra fellespakken |
| Største bredde 1100, 1180 og 1480 px | Konto, Været og Status, Flylogg | `--hn-max` 1480 px for alle |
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

## Ikke endret, med grunn

- Fullskjerm i 3D i Flylogg har tekstknapp («⛶ Fullskjerm») fordi den har avspilling og meny i tillegg. Kartene har
  ikonet som Været.
- Været har ingen Alle/Klubb/Mine: stasjonene er ikke noens. Flyvær har «Område» i stedet.
- Status har ikke søk eller favoritter.
