# 0003: Innstillinger som følger personen lagres i Konto

- **Dato:** 28.12.2026
- **Status:** Vedtatt (eieren: «Burde en profil ha sync på favoritter? Så en slipper legge det inn på hver enhet»)

## Bakgrunn
Favorittstasjonene og området i Flyvær i Været lå bare i nettleseren. De måtte legges inn på nytt på hver enhet, og
også på wx.hofstad.net og app.hofstad.net hver for seg, fordi de to adressene har hver sin lagring i nettleseren.

## Beslutning
- Konto lagrer små valg per person og side (`/api/konto/prefs`, tabellen `prefs`). Konto kjenner personen på tvers av
  sidene, og har alt sikkerhetskopi og sletting når en person fjernes. Ingen av delene trenger da egne tabeller for
  brukerne.
- Konto tolker ikke verdiene, bare formen og størrelsen (høyst 4 KB og 20 nøkler per side). Delen bestemmer hva som
  lagres, og lagrer aldri posisjoner.
- Siste skriving gjelder, med klokka hos Konto. Delen har en kopi i nettleseren og virker uten Konto. Første gang en
  enhet logger inn, slås lista der sammen med den i Konto.

## Konsekvenser
- Nye deler (startsteder i Flylogg, webkamera) kan bruke det samme uten endringer i Konto.
- To enheter som endrer det samme uten nett, får den siste endringen, ikke en sammenslåing. Det er godt nok for
  favoritter og valg.
- Personvernsiden nevner innstillingene under Konto.
