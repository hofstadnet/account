# 0009: «Meld fra» ligger i fellespakken og lagres i Konto

- **Dato:** 1.1.2027
- **Status:** Vedtatt (eieren sa ja til en «Meld fra»-knapp på alle sidene før testpilotene slippes inn)

## Bakgrunn
Siden hadde ingen vei for tilbakemeldinger. Testpilotene skal kunne si fra om feil der de ser dem, og eieren skal
kunne lese alt samlet ett sted. Et skjermbilde gjør meldingen mye lettere å følge opp, men kan vise andres navn og turer.

## Beslutning
- Knappen står i menyen i fellespakken (`public/shell/v1/shell.js`), så den er lik på alle delene og app.hofstad.net
  uten kode i delene. Vinduet og skjermbildet er i `report.js`, som lastes først ved trykk.
- Meldingene lagres i Konto (D1, `reports` og `report_images`), som alt kjenner personen og har Admin. Delene sender
  `/api/konto/meld` videre som resten av `/api/konto/`, og den samlede siden slipper den gjennom for forsiden.
- Skjermbildet tegnes av siden selv i nettleseren, fordi nettleserne ikke kan ta bilde av en side uten å spørre om
  skjermdeling (og ikke i det hele tatt på iPhone). Det vises før sending og kan velges bort.
- Bilder i D1 i stedet for R2: ingen ny bøtte å lage, og noen hundre kB per melding er lite. Skjermbildene slettes
  etter 90 dager og meldingene etter ett år, og de er ikke med i sikkerhetskopien.
- Bare Admin leser meldingene. Personen får sine egne (uten bildet) i «Last ned alt ditt».

## Konsekvenser
- Skjermbildet kan se enklere ut enn skjermen (ingen kanter og skygger), og bilder fra andre adresser blir grå felt.
- Blir det mange meldinger med bilder, flyttes bildene til R2 uten endring i API-et.
- Personvernsiden (avsnittet Felles i hofstadnet-web) sier hva som lagres, og hvor lenge.
