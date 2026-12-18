# Hustillegg (no.kristo.nattmodus)

Nattmodus for hele huset, opphold (hvem som sover hvor, natt for natt), Sonarr/Radarr-kalender og Homey-systemet som sensorer. Het «Nattmodus» før 1.1.0 (samme app-ID). Brukes av KI MSH-appen (Innstillinger-toppkortet «God natt»).

## Nattmodus
- **Automatisk på:** ved et klokkeslett og/eller når alle som er hjemme står som «Sover» i Homey. Alt er av til du slår det på.
- **Automatisk av:** ved vekketid (hverdag/helg hver for seg), når noen som er hjemme våkner (etter et tidligst-klokkeslett), eller når alle har dratt.
- **Ved leggetid:** slukker lyset (hele huset eller valgte soner, unntatt valgte lys), pauser musikk/TV og kan sette Hjemmealarm til «Hjemme» eller «Borte».
- **Om morgenen:** kan slå Hjemmealarm av.
- Klokkeslett-reglene slår til én gang per dag, så et manuelt valg etter tiden blir stående.

Enheter: **Nattmodus** (av/på, status, neste vekking) og **Systemstatus** (CPU-last, minne, lagring, oppetid, enheter, enheter offline, versjon).

Flow: *Nattmodus slo seg på/av* (med kilde), *Nattmodus er på/av*, *Slå nattmodus på/av/veksle*, *Sett vekketid for hverdager/helg/alle dager*.

Web-API (for KI MSH): `GET /status`, `POST /night { on }`, `POST /config { config }`, `GET /zones`, `GET /system`.

## Installere
```
cd nattmodus
npm install
npx homey app install
```

## Opphold (1.1.0)

Hver 10. minutt mellom 22 og 05 logges Homey-brukerne som er hjemme på natten (natten til = datoen kvelden før).
Sammenhengende netter blir opphold. Planlagte opphold legges inn på innstillingssiden. Installer appen på hver Homey
(hjemme, hytta …), så viser KI MSH → Kalender → Hytta alle stedene samlet.

- `GET /api/app/no.kristo.nattmodus/opphold` → samme form som KI Hyttebesøk-sensoren (`sted`, `rolle`, `opphold`,
  `kommende`, `her_naa`, `netter_i_aar`, `besok_i_aar`, `personer`).
- `POST /opphold/plan` `{ person, start, slutt }`, `DELETE /opphold/plan/:id`, `POST /opphold/natt/slett` `{ dato, person }`.

## Enhetsforbruk (1.5.0)

KI Enhetsforbruk for Homey. Alle enheter som måler strøm finnes automatisk – med energimåler (`meter_power`) brukes
økningen, ellers effekten (`measure_power`, eller Homeys eget anslag) × tid. Per enhet føres kWh og kroner med spotpris
og med Norgespris for i dag, denne måneden og i år (prisen fra KI Energi, med nettleie og avgifter). Hele huset kommer
fra hovedmåleren (HAN/Tibber Pulse – Homeys «kumulative» måler), og døgn og måneder arkiveres (400 døgn, 120 måneder).

Enhetene sorteres i kategorier (Oppvarming → Panelovner, Gulvvarme, Varmepumpe, Varmtvann · Belysning · Hvitvarer ·
Elbil · Media · Data og nettverk · Øvrig), rom (sonen) og kurser. Kursen leses fra navnet eller sonen («K3 Stue»),
eller settes per enhet i innstillingene, der kategorien også kan endres og enheter skjules. Enhetsgrupper, bilen og
solceller telles ikke. KI MSH viser det under Strøm. API: `GET /forbruk`, `GET /forbruk/historikk?maned=YYYY-MM`.

## Vannforbruk (1.6.0)

KI Vann for Homey. Finner husets vannmåler (`meter_water`, f.eks. Quandify Water Grip) og anslår hvor vannet gikk:
dusj, toalett, håndvask, oppvask/matlaging, vaskemaskin, oppvaskmaskin, utendørs og udefinert. Måleren melder gjerne
bare én gang i timen, så mellom avlesningene samles spor hvert minutt: bevegelse på bad, toalett og kjøkken (sonen
eller navnet), fuktigheten på badet, effekten til vaskemaskin og oppvaskmaskin, vanningsanlegget, hvem som er hjemme
og tiden på døgnet. Når måleren øker, fordeles literne på sporene; resten fordeles etter døgnprofilen når noen er
hjemme (merket som anslag), ellers er det udefinert.

Modellen lærer selv: ratene (L per dusjminutt, L per toalettbesøk …) flyttes mot det måleren viste etter hver
avlesning – raskest når bare ett spor var aktivt – og døgnprofilen (time × kategori) glattes inn. Ratene holdes innenfor
faste grenser. Døgn arkiveres (400). KI MSH viser det i «Vann og sprinkler». API: `GET /vann`, `POST /vann/nullstill`.
Vannmåleren og sensorene per rolle (bad, toalett, kjøkken, vaskerom, fukt, vaskemaskin, oppvaskmaskin, vanning) kan
velges i innstillingene (1.6.1); en tom rolle finnes automatisk. Test: `node test/vann.test.js`.

## Elbil mot dieselbil (1.4.0)

`lading.sammenligning` i `/status`: dieselbilen (Audi A6 2.0 TDI / 3.0 TDI quattro 2011 med reelt forbruk fra eiere, eller
egen bil), rekkevidde, hva full tank koster mot full lading (hjemme med strømprisen fra KI Energi, hurtiglader med fast
kr/kWh), kostnad per mil og hvor du ladet denne måneden (egen lader = hjemme, over 22 kW = hurtiglader, ellers annen lader).
Dieselprisen er SSBs månedssnitt for autodiesel (tabell 09654) – crowd-baserte pumpepriser har ikke noe åpent API – eller
egen pris.

## Kalendere (1.4.0)

iCal-lenker (iCloud, Google, Outlook, skole, idrettslag …) legges inn i innstillingene. Homey henter dem hvert 15. min og
`GET /kalender` gir hendelsene under `ical: [{ id, navn, farge, events }]` (gjentakelser, unntak og tidssoner er regnet ut).
Lenkene er hemmelige og går aldri ut av Homey – innstillingene viser bare vertsnavnet. KI MSH viser dem som
`calendar.<navn>` under Kalender.

## Sonarr og Radarr (1.1.0)

Adresse og API-nøkkel på innstillingssiden. Homey henter kalenderen på hjemmenettet; nøklene forlater ikke Homey.

- `GET /kalender?start=&end=` → `{ sonarr: [...], radarr: [...], feil }` i Upcoming Media-form (`title`, `number`,
  `episode`, `airdate` / `release_date`, `poster`, `fanart`, `summary` …). Mellomlagres i 15 min.

## Opphold-enheten og flow (1.2.0)

Legg til enheten **Opphold**: her nå (antall), hvem er her, netter og opphold i år, neste planlagte opphold og neste
episode/film fra Sonarr/Radarr.

Flow:
- *Noen sover her i natt* (person, netter på rad) – én gang per person og natt.
- *Et planlagt opphold starter i dag* (person, netter, slutter).
- *En ny episode eller film er ute* (tittel, episode, type, lastet ned) – én gang hver; sjekkes hvert 30. min.
- *Noen er (ikke) her*, *[person] er (ikke) her*.
- *Planlegg opphold for [person] fra [dato] til [dato]*.

## Privatmodus (1.3.0)

Innendørs UniFi Protect-kameraer slutter å ta opp (opptaksmodus «never»), og forrige modus settes tilbake når den slås av.
Kameraene velges på innstillingssiden (ingen valgt = alle som ikke står ute). Enheten **Privatmodus** (av/på), flow
(*Privatmodus slo seg på/av*, *Privatmodus er på/av*, *Slå privatmodus på/av/veksle*) og `POST /privat { on }`,
`GET /kameraer`. `GET /status` har `privat: { on, siden }`. KI MSH-appen bruker den som Privatmodus i Innstillinger.

## Romscener

Innstillinger → «Lag romscener» lager Homey-stemningene «Maks lys», «Komfort», «Middag» og «TV-kveld» i hvert rom med lys (stemninger som finnes fra før beholdes). KI MSH viser dem som scenefliser i Rom-popupen.

## Søppeltømming

Innstillinger → «Søppeltømming»: avfallstype, en kjent hentedag og intervall (ukentlig, hver 2./3./4. uke). Neste henting regnes ut og sendes til KI MSH (`/status` → `soppel`), som viser den på Hjem.

## Lading

Laderen (klassen `evcharger`: Zaptec, Easee …) eller, uten lader, Teslaen (`measure_charge_power`) leses hvert minutt. Energien (øktmåleren `meter_power.current_session`, ellers effekt × tid) ganges med totalprisen fra KI Energi (`/status` → `pris.total`) og summeres per økt, måned og år. Estimatet for neste lading = (ladegrense − batteri) × batteri-kWh / 0,9 fordelt på de billigste timene det neste døgnet (`/priser`). Sparing = samme kjørelengde på diesel (kWh per mil, liter per mil, dieselpris i innstillingene). `/status` → `lading`; KI MSH viser det i Tesla-popupen (Pris for ladingen, Sist lading, Sparing).
