# 0010: Bilder vaskes for metadata på serveren, med samme kode i alle tjenestene

- **Dato:** 1.1.2027
- **Status:** Vedtatt (eieren ba om at bilder og GPX som kommer inn, vaskes for personopplysninger)

## Bakgrunn
Bilder fra mobil og kamera har ofte mer enn selve bildet: posisjon, tidspunkt, kameramodell, serienummer, navnet på
eieren, kommentarer, et miniatyrbilde og noen ganger hele tilleggsbilder (dybdekart, bilder etter slutten av filen).
Nettleseren tar bort det meste når siden tegner bildet på nytt før opplasting, men serveren kan ikke stole på det, og
noen bilder hentes av serveren selv (webkamera, bilder fra registeret over flysteder).

## Beslutning
- Én modul, `src/metaclean.js`, ligger likt i account, flights og wx. `cleanImage(bytes)` går gjennom filen og tar
  bare med det som står på en liste: pikslene, fargeprofilen og retningen. Alt annet tas bort, også det som er ukjent.
- Bildet kodes ikke på nytt (Workers har ikke noe lerret). Pikslene blir nøyaktig like, og det går fort.
- Retningen (Orientation) skrives inn igjen som en ny, liten EXIF med bare den ene verdien, så bildet står riktig vei.
- Filer som ikke kan leses som JPEG, PNG eller WebP, avvises.
- Brukes der bilder kommer inn: skjermbildet i «Meld fra» (account), profilbilde og klubblogo (flights), bildene fra
  registeret over flysteder som vises gjennom Flylogg (flights), og webkamerabildene (wx) før de lagres eller vises.
- Endres modulen, endres alle tre kopiene i samme omgang. Testen `tests/unit/metaclean.test.mjs` og bildene i
  `tests/fixtures/metaclean/` er like i alle tre.

## Konsekvenser
- En felles pakke ville unngått kopiene, men repoene har ingen felles pakke i dag, og modulen er liten og uten
  avhengigheter. Vi ser på det igjen hvis det blir flere slike moduler.
- Fargeprofilen (ICC) beholdes, fordi bildet ellers kan få andre farger. Den kan ha navnet på profilen (for eksempel
  «Display P3»), men ikke noe om personen.
- Bilder som alt var lagret før dette, vaskes ikke i ettertid; det som fantes, er kontrollert og rapportert til eieren.
