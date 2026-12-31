# 0006: Konto godtar bare JWT fra de kjente Access-appene

- **Dato:** 31.12.2026
- **Status:** Vedtatt (eieren sendte en ny uavhengig vurdering 31.12., funnet om mottakerkontrollen i Konto)

## Bakgrunn
Konto sjekket signatur, utsteder og utløp på JWT-en i `/api/konto/`, men godtok alle Access-appene i teamet når
`ACCESS_AUD` ikke var satt, og den var ikke satt i drift (beslutning 0002). Da var hver app i teamet en del av
tillitsgrunnlaget, også apper som aldri sender noe til Konto (API-ene med token), og en app som noen lager senere.

## Beslutning
- `ACCESS_AUD` står i `wrangler.jsonc` og har bare de fire appene som står foran `/api/konto/`: `app` (app.hofstad.net),
  `flights`, `wx` og `status`. Mottakeren (aud) er ikke hemmelig, og hver app står med navn i kommentaren.
- Lista er påkrevd. Mangler den eller er tom, godtas ingen JWT. En glemt liste stenger altså, i stedet for å åpne.
- Lista ble sjekket mot Access-appene i Cloudflare 31.12.2026. API-appene med token i Flylogg og Været
  (`/api/v1`, `/api/mcp`, `/api/token`) er ikke med: de sender ikke `/api/konto/`.
- En test sjekker at lista har fire gyldige aud-er uten dobbel.

## Konsekvenser
- Lages en av de fire appene på nytt (ny aud, for eksempel når infra lager den om), virker ikke `/api/konto/` for den
  adressen før den nye aud-en er lagt inn her og Konto er publisert. Innloggingen på selve siden virker som før, og
  eieren slipper fortsatt inn. Den nye aud-en står i utdataene fra infra i repoet som eier appen.
- En ny del med egen adresse og egen Access-app må legges inn her før den kan bruke Konto. Delene under
  app.hofstad.net bruker appen `app` og trenger ingenting nytt.

## Alternativer som ble vurdert
- **Hente lista fra Cloudflare ved publisering:** publiseringstokenet til Konto måtte da kunne lese Access, som det ikke
  trenger ellers. Forkastet.
- **Beholde alle appene i teamet:** det var valget i 0002. Forkastet fordi et Access-token med skriverett da kan lage en
  app som Konto stoler på.
