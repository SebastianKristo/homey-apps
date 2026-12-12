# Hjemmealarm (no.kristo.alarm)

Innbrudds-, brann- og vannalarm for Homey Pro med Ring Keypad, Aqara dør-/vindussensorer og UniFi Protect-kameraer.

## Oppsett

1. **Installer appen**: `homey app install` fra denne mappa.
2. **Alarmpanel**: Legg til enhet → Hjemmealarm → *Alarmpanel*. Gir Av/Hjemme/Borte i Homey-appen og på dashbord.
3. **Ring Keypad** (1. og 2. gen): For at lys, nedtelling og sirene på tastaturet skal følge alarmen, må tastaturet kobles til *denne* appen:
   - Fjern det fra Ring Security-appen hvis det er koblet dit: åpne enheten → innstillinger → *Fjern enhet*, og følg instruksjonen (hold inne **1** i 3 sekunder).
   - Legg til enhet → Hjemmealarm → *Ring Keypad (1. gen)* eller *(2. gen)*. Hold inne **1** i 3 sekunder. Ha DSK-koden klar (S2).
   - 1. gen har ingen nødknapper, og nedtellingen går i steg på 15 sekunder (appen justerer slik at den slutter riktig).
   - Vil du heller beholde Ring Security: lag en Flow med *Key sequence entered* → *Behandle kode fra tastatur* (kode = `pincode`, knapp = `actionkey`). Da virker koder og armering, men tastaturet viser ikke modus/nedtelling.
4. **Innstillinger** (Apper → Hjemmealarm → Konfigurer):
   - Legg til sensorer. Inngangsdøra settes til **Forsinket**, bevegelsessensorer til **Følger**, vinduer til **Umiddelbar**.
   - **Bekreft** er slått på som standard for Aqara. Da kan ikke sensoren alene utløse sirenen.
   - Legg inn koder (navn + PIN).
   - Velg kamera for stillbilde og eventuelle sirener/lys som skal slås på.
   - Under **Personvern (UniFi Protect)**: velg i hvilke moduser hvert kamera skal filme. Resten av tiden står de med svart bilde.
   - Trykk *Send testvarsel*. Resultatet vises under knappen (tidslinje OK / push sendt til … / feilmelding).

**Push til mobilen:** Homey lar ikke apper sende push selv. Lag derfor én Flow: *Når* Hjemmealarm «Varsel sendt» → *Så* «Send push-varsel» med taggen **Tekst**. Bruk taggen «Er alarm» i et Og-kort hvis noen bare skal ha alarmer. Alternativ: Homey-appen → Innstillinger → Varsler → slå på push for Hjemmealarm.

## Brann og vann (1.1.0)

Alle sensorer i Homey med røyk, varme, CO eller vannlekkasje overvåkes hele døgnet, uansett alarmmodus. Under **Brann og vann** i innstillingene tar du ut sensorer som ikke skal være med, og velger sirener og vannstopp.

| Hendelse | Det som skjer |
|---|---|
| Første sensor melder | Varsel (kategori Alarm), Flow-kortet «[type]-alarm starter», sirener hvis valgt, røyk/CO vises på Ring Keypad |
| Flere sensorer melder | Legges til den samme hendelsen, med eget varsel |
| Lekkasje | Valgte ventiler/brytere slås **av**. Appen slår dem aldri på igjen |
| Ingen kvitterer | Varselet gjentas hvert 5. minutt (kan endres) |
| Kvittering | Stopper gjentatte varsler og sirenene appen styrer. Sensorene og fysiske røykvarslere avstilles ikke |
| Ingen sensor melder lenger | Varsel og Flow-kortet «Sensorene melder ikke lenger [type]» |

Kvitter fra innstillingssiden, med riktig kode + Av på tastaturet, med knappen på enhetene **Brannalarm** / **Vannalarm**, eller med Flow-kortet «Kvitter [type]-varselet».

Utfallsfilteret for innbrudd gjelder ikke her: én røykvarsler eller lekkasjesensor som melder, er nok.

## Deaktivere en sensor for en modus (1.1.0)

Flow-kortene «Deaktiver [sensor] for [Hjemme/Borte/begge]» og «Aktiver [sensor] for …» holder en sensor utenfor en modus til den aktiveres igjen, også etter omstart. Eksempel: bevegelsessensoren i stua er ute av Hjemme mens robotstøvsugeren går. Deaktiverte sensorer står i armeringsvarselet og øverst på innstillingssiden.

## Hvordan utfallsbeskyttelsen virker

| Situasjon | Resultat |
|---|---|
| Sensor er offline | Ignoreres. Varsel etter 10 min (kan endres). Står også i armeringsvarselet. |
| Sensor melder «åpen» innen 120 s etter at den kom tilbake | Mistenkelig → varsel, ingen sirene |
| Sensor går fra ukjent (`null`) til «åpen» | Mistenkelig → varsel, ingen sirene |
| Sensor med **Bekreft** utløses alene | Varsel, ingen sirene |
| …og en annen sensor reagerer innen 90 s | Alarm |
| Samme verdi meldes på nytt (typisk ved ny tilkobling) | Ignoreres |

Avveiningen: et ekte innbrudd gjennom *bare* et Aqara-vindu med **Bekreft** gir varsel på mobilen, ikke sirene, med mindre for eksempel en bevegelsessensor eller et kamera også reagerer. Ha minst én bevegelsessensor eller ett kamera (UniFi, med bevegelse/person) med i Borte-modus.

## Personvern på UniFi-kamera

Alarmen kjører UniFi Protect-kortet «Sett kameravisning til svart» for kameraene du velger:

| Alarm | Kamera med «Filmer i Hjemme» | Kamera med «Filmer i Borte» |
|---|---|---|
| Av | svart | svart |
| Hjemme | filmer | svart |
| Borte | svart | filmer |
| Alarm (alle moduser) | filmer | filmer |

Personvernet slås av allerede når aktiveringen starter, så kameraene filmer også under utgangsforsinkelsen. Etter omstart av Homey venter appen 30 sekunder så UniFi-appen rekker å starte. Feiler et kamera, prøver appen igjen hvert minutt (opptil fem ganger), og du får et varsel under **Advarsler** hvis et kamera kan stå svart mens alarmen er på.

Homey lar ikke apper kjøre andre apper sine kort uten en egen tillatelse. Velg én av to måter:

1. **API-nøkkel (enklest):** my.homey.app → Innstillinger → API-nøkler → Ny API-nøkkel med tilgang til **Flows** og **Enheter** (kun lese). Lim den inn i feltet **API-nøkkel** under Personvern. Da kjører alarmen UniFi-kortet selv.
2. **Flows:** la feltet stå tomt. Alarmen utløser da Når-kortet **«[kamera] skal vise [svart bilde / vanlig bilde]»**. Lag to Flows per kamera: *vanlig bilde* → UniFi «Sett kameravisning til svart» **av**, *svart bilde* → samme kort **på**.

Når-kortet utløses i begge tilfeller, så du kan også bruke det til annet (lys, varsel osv.).

## Ring Keypad

| Tastatur | Handling |
|---|---|
| Kode + 🏠 (Hjemme) | Aktiver Hjemme |
| Kode + 🔒 (Borte) | Aktiver Borte, med utgangsforsinkelse |
| Kode + ✓ eller Av | Deaktiver / stopp alarm |
| Hjemme/Borte uten kode | Tillatt, med mindre «Krev kode for å aktivere» er på (aldri under alarm eller nedtelling) |
| 5 feil koder innen 10 min | Låst i 1 min + varsel |
| Nødknapper (hold inne) | Alarm + Flow-kortet «Nødknapp trykket» |

Volum for tale, tastelyd og sirene stilles under enhetens innstillinger.

## Flow-kort

**Når**: Alarmen ble aktivert / deaktivert, Alarmmodus endret, Utgangs-/Inngangsforsinkelse startet, Alarmen gikk, Kamerabilde fra alarmen er klart (bilde-token), Alarmen stoppet, Ubekreftet aktivitet, Armering ble stoppet av åpne sensorer, Feil kode tastet, Nødknapp trykket, Sensor offline / tilbake, [kamera] skal vise [svart/vanlig bilde].

**Og**: Alarmmodus er …, Alarmen går, Inn-/utgangsforsinkelse pågår.

**Når** (push): Varsel sendt (Tekst, Kategori, Er alarm).

**Brann og vann**: *Når* [type]-alarm starter / Sensorene melder ikke lenger [type], *Og* [type]-alarm er aktiv, *Så* Kvitter [type]-varselet.

**Så**: Deaktiver / Aktiver [sensor] for [modus], Sett alarmmodus, Behandle kode fra tastatur, Utløs alarmen, Stopp sirenen, Spill ringelyd / Start sirene / Vis alarmstatus på tastatur.

Eksempel på push med bilde: *Kamerabilde fra alarmen er klart* → *Send push-varsel med bilde* med `Stillbilde`-tokenet. Ta et ferskt bilde først med UniFi Protect-kortet hvis du vil.
