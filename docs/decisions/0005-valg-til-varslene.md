# 0005: Jobbene kan lese valgene til dem som har slått på et varsel

- **Dato:** 29.12.2026
- **Status:** Vedtatt (eieren sa ja til varsler i nettleseren, så også andre piloter kan få beskjed kvelden før)

## Bakgrunn
E-posten kvelden før i Været går bare til eieren (beslutning 0004). Varsler i nettleseren kan gå til alle som har
tilgang, men jobben som sender dem om kvelden har ingen innlogget person og trenger favorittene til hver av dem.

## Beslutning
- Ny RPC-metode `prefsWith(site, key)` gir innstillingene på én side til personene som selv har lagret nøkkelen der, og
  som fortsatt har tilgang til siden. Været spør etter `fitAlert`, som bare finnes når personen har slått varselet på
  eller av.
- Svaret har bare Konto-id-en og innstillingene på den siden: ingen adresser, navn, nivå eller andre sider.
- Høyst 500 personer per kall, side for side med markøren `next` (gis som `after`), så ingen faller utenfor når det
  blir flere (lagt til 31.12.2026). Konto tolker fortsatt ikke verdiene.

## Konsekvenser
- En del som vil varsle om noe annet, bruker en egen nøkkel. Personen styrer selv om nøkkelen finnes.
- En person som mister tilgangen til siden, får ingen varsler derfra, selv om valget står igjen.
