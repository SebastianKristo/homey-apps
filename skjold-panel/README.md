# Skjold – 3D-printet alarmpanel med Zigbee

Et veggpanel for [Hjemmealarm](../alarm/) som du printer og lodder selv. Panelet har:

- 12 talltaster og 3 modustaster (Av / Hjemme / Borte)
- RFID-brikke for av/på
- en liten skjerm: 1,8" farge-TFT eller 1,54" e-papir (du velger)
- Zigbee via ESP32-C6, slik at panelet kobler seg rett til Homey
- strøm fra USB-C, med LiPo-batteri som reserve

Hele elektronikken sitter på et vanlig **7 × 9 cm hullkort**. Du trenger ikke å kappe kortet eller bestille PCB.

![Panelet sett forfra](renders/front.png)

| Innsiden (sett bakfra) | Sprengskisse |
|---|---|
| ![Innsiden](renders/inside.png) | ![Sprengskisse](renders/exploded.png) |

**Mål:** 170 × 96 mm med TFT, eller 160 × 96 mm med e-papir. Panelet er 23 mm dypt, og tastene stikker 1,2 mm ut i tillegg.

## Velg skjerm

| | 1,8" TFT, ST7735S (standard) | 1,54" e-papir (Waveshare V2) |
|---|---|---|
| Bilde | Farger, 160 × 128, lyser i mørket | Svart/hvitt, 200 × 200, ikke lys |
| Pris | ca. 40 kr | ca. 150–200 kr |
| Strøm | Bakgrunnslyset trekker ca. 20–30 mA, så skjermen må av når panelet går på batteri | Ingen strøm når bildet står stille |
| På batteri | Slås på av et tastetrykk og står på i ca. 15 s. LED-en viser status ellers. | Viser alltid status |
| Panelbredde | 170 mm | 160 mm |
| STL | `stl/*.stl` | `stl/epapir/` erstatter `front`, `insert` og `lid` |

Står panelet stort sett på USB, gir TFT-skjermen best inntrykk. Skal det gå på batteri alene, er e-papir bedre. Med TFT og fire bruk om dagen blir batteritiden omtrent 10–20 % kortere enn med e-papir.

I modellen velger du med `screen = "tft18"` eller `screen = "epd154"` øverst i `cad/skjold.scad`.

Formen ligger nær de kommersielle tastaturene: en lys flate med taster og et mørkt sidefelt med skjerm og RFID. Utseendet er vårt eget, med Skjold-emblemet og egne ikoner.

## Deler å printe

STL-filene i [`stl/`](stl/) er for TFT-skjermen og ligger allerede riktig vei for printing. Ingen av dem trenger støtte. Bruker du e-papir, tar du `front`, `insert`, `insert_nfc` og `lid` fra [`stl/epapir/`](stl/epapir/).

| Fil | Fargeinnlegg | Foreslått farge | Merknad |
|---|---|---|---|
| `front.stl` | `front_logo.stl` | hvit, SKJOLD-logo i gul | Printes med fronten ned. 0,2 mm lag, 3 vegger. |
| `insert.stl` | `insert_nfc.stl` | svart/antrasitt, skjold og NFC i gul | Printes med fronten ned. Limes i fronten. |
| `keys.stl` | `keys_text.stl` | hvit, tall i mørk grå | 12 taster, med toppen ned. |
| `modekeys.stl` | `modekeys_text.stl` | hvit, tekst og ikoner i mørk grå | 3 modustaster, med toppen ned. |
| `carrier.stl` | | valgfri | Bærer bak hullkortet. |
| `lid.stl` | | valgfri | Bakplate med nøkkelhull. |

Med hvit, svart, mørk grå og gul trenger du fire farger, som passer i én AMS. Logoen og emblemet bruker samme gule. Velg en dyp gul eller oransjegul, så står logoen tydelig også mot den hvite fronten. Vil du klare deg med tre farger, kan tallene printes i samme svarte som innsatsen.

**Innsatsen** er bare 1,2 mm tykk foran RFID-antennen, så brikken leses gjennom plasten. Bruk PLA eller PETG uten metall- eller karbonfyll, fordi det demper RFID-signalet. Det gjelder også emblemet.

### Flerfarge i Bambu Studio

Tall, logo og emblem er 0,6 mm dype innlegg som fyller sporene helt. Alle delene printes med forsiden ned, så fargen havner bare i de tre første lagene. Det gir få fargebytter og lite svinn.

1. Velg **begge** filene til en del samtidig, f.eks. `keys.stl` og `keys_text.stl`, og dra dem inn i Bambu Studio.
2. Svar **Ja** når den spør om filene skal lastes som **ett objekt med flere deler**. Da beholder innlegget plasseringen sin.
3. Velg innlegget i objektlisten og gi det en egen filamentfarge.
4. Bruk 0,2 mm lagtykkelse, også i første lag, så innlegget blir nøyaktig tre lag.
5. Slå gjerne på **«Flush into objects' infill»** for å bruke mindre filament på fargebyttene.

Har du ikke flerfargeprinter, printer du bare hoveddelene. Sporene kan fylles med akrylmaling, og overskuddet tørkes av.

## Komponentliste

| Del | Antall | Merknad |
|---|---|---|
| Seeed Studio XIAO ESP32C6 | 1 | Zigbee 3.0, LiPo-lader og USB-C på kortet |
| Hullkort 70 × 90 mm, 2,54 mm raster | 1 | Stripekort går også, se under |
| Taktil bryter 6 × 6 × 4,3 mm (THT) | 15 | Høyden er viktig: 4,3 mm inkludert knapp |
| Taktil bryter 6 × 6 med lang stamme (≥ 7 mm) | 1 | Sabotasjebryter mot veggen |
| TCA8418-modul (f.eks. Adafruit 4918) | 1 | Tastaturkontroller på I2C med avbrudd |
| PN532 NFC-modul («rød» V3) | 1 | Sett bryterne til I2C. Lodd ledninger, ikke stiftlist. |
| 1,8" TFT ST7735S 128 × 160 (SPI, 8 pinner) **eller** Waveshare 1,54" e-Paper Module (V2) | 1 | TFT-kortet skal være ca. 56 × 35 mm. Mål ditt og juster `disp_mod` hvis det avviker. |
| LiPo 603450 (6 × 34 × 50 mm, ca. 1000–1200 mAh) med JST-PH | 1 | Maks 6,2 mm tykt, ellers treffer det loddepunktene |
| Aktiv summer 12 mm, 3,3 V | 1 | Holder i fronten |
| LED 3 mm + 330 Ω | 1 | Statuslys ved summeren (TFT) eller mellom skjerm og RFID (e-papir) |
| P-MOSFET (AO3401 eller lignende) + 100 kΩ | 2 | Slår helt av PN532 og skjermen (med TFT: strømmen til modulen, ikke bakgrunnslyset) |
| NPN-transistor (2N2222/BC547) + 1 kΩ | 1 | For summeren |
| Motstand 1 MΩ | 2 | Spenningsdeler for batterimåling |
| Skrue M2,5 × 6 | 4 | Bærer → front |
| Skrue M2,5 × 8, senkehode | 4 | Bakplate → front |
| Tynn ledning (0,1–0,25 mm² eller lakktråd) | | Matrisen på hullkortet |

## Slik er tastene bygget

![Snitt gjennom en tast](renders/key-section.png)

Tastene er printede kapper med en flens rundt foten. De legges inn i fronten *bakfra*, og flensen hindrer dem i å falle ut. Bak tastene klemmes hullkortet med en vanlig 6 × 6 mm taktil bryter under hver tast. Når du trykker, presser en liten tapp under kappen på bryteren, og fjæren i bryteren skyver tasten tilbake. Kappene trenger verken lim eller fjær.

Det er 0,15 mm luft mellom tappen og bryteren, og en taktil bryter går bare ca. 0,25 mm ned. Derfor må bryterhøyden stemme. Mål bryterne dine og sett `SW_H` hvis de ikke er 4,3 mm.

## Slik settes panelet sammen

1. **Hullkortet.** Skriv ut [`print/hullkort-mal.svg`](print/hullkort-mal.svg) i 100 % og sjekk at kontrollstreken er 50 mm. Legg malen på komponentsiden av kortet. Hver bryter har fire pinner, tre hull bredt og to hull høyt. Bøy pinnene forsiktig til de treffer. Firkantene langs kanten er klemmeputer, så hold dem fri for komponenter.
2. **Tastematrisen** kobles som 4 rader × 4 kolonner (se tabellen under). Mål med multimeter hvilke bryterpinner som henger sammen før du lodder. To og to pinner er alltid koblet sammen inni bryteren.
3. **Klipp pinnene** så kort som mulig på baksiden. Mellom kortet og bæreren er det bare 2,4 mm.
4. **Bæreren.** Fest batteriet, XIAO-en og TCA8418-modulen med dobbeltsidig teip i de graverte omrissene på baksiden av bæreren. USB-C-kontakten skal peke ned mot hullet i bunnen. Ledningene til kortet går gjennom de to åpningene.
5. **Innsatsen.** Fest skjermen mellom skinnene og PN532-modulen i rammen. Varmlim går fint. Lodd ledninger rett på skjermkortet i stedet for stiftlist. Med e-papir sitter LED-en i innsatsen, med TFT i fronten ved summeren. Lim innsatsen ned i fronten.
6. **Montering.** Legg tastene i fronten med flensen innover. Legg på hullkortet, som klemmes mellom putene. Skru bæreren fast i de fire tårnene. Fest summeren i holderen øverst.
7. **Bakplate og vegg.** Lim sabotasjebryteren i holderen på bakplata, med stammen ut gjennom hullet mot veggen. Skru bakplata fast med fire senkeskruer. Sett to skruer i veggen med 90 mm avstand og heng panelet i nøkkelhullene. Når panelet tas ned fra veggen, slipper sabotasjebryteren og panelet varsler.

USB-kabelen går inn nedenfra. En vinklet USB-C-kabel ser ryddigst ut.

### Stripekort i stedet for hullkort

Det fungerer også, men du må kutte stripene mellom bryterpinnene. Hullkort med tynn ledning er enklest for en 4 × 4-matrise.

## Koblingsskjema

All tastaturhåndtering går via TCA8418. Den skanner matrisen selv og vekker ESP-en med et avbrudd. Ledige pinner på TCA8418 styrer LED, summer og strøm til RFID og skjerm, så XIAO-en får nok pinner.

**XIAO ESP32C6**

| Pinne | GPIO | Til |
|---|---|---|
| D0 | 0 | TCA8418 INT (vekker ESP-en) |
| D1 | 1 | PN532 IRQ |
| D2 | 2 | Batterispenning via 1 MΩ / 1 MΩ |
| D3 | 21 | Skjerm CS |
| D4 | 22 | SDA: TCA8418 og PN532 |
| D5 | 23 | SCL: TCA8418 og PN532 |
| D6 | 16 | Skjerm DC |
| D7 | 17 | Skjerm RST (RES på TFT) |
| D8 | 19 | Skjerm CLK (SCL på TFT) |
| D9 | 20 | TFT: BL (bakgrunnslys, PWM for lysstyrke). E-papir: BUSY. |
| D10 | 18 | Skjerm DIN / SDA (MOSI) |
| BAT+ / BAT− (puter under kortet) | | LiPo |
| 3V3 / GND | | Alle moduler |

**TCA8418**

| Pinne | Til |
|---|---|
| ROW0–ROW3 | Taster: rad 1-2-3, 4-5-6, 7-8-9, X-0-✓ |
| COL0–COL2 | Tallkolonnene |
| COL3 | Modustastene: Av = ROW0, Hjemme = ROW1, Borte = ROW2 |
| COL4 | LED (via 330 Ω) |
| COL5 | Summer (via NPN) |
| COL6 | P-MOSFET → strøm til PN532 |
| COL7 | P-MOSFET → strøm til skjermen |
| COL8 | Sabotasjebryter (inngang med hendelse) |

## Strøm og batteri

Panelet er laget for å stå på USB-C, med batteriet som reserve ved strømbrudd. Det kan også gå på batteri alene:

- **E-papir** bruker ingen strøm når bildet står stille. Den får strøm bare mens den tegnes.
- **TFT** står på hele tiden på USB, dempet om natten. På batteri slår et tastetrykk den på i ca. 15 s, så slås både bakgrunnslys og modul helt av.
- **RFID** er helt avslått på batteri. Trykk en tast, så er leseren aktiv i 10 sekunder og du kan holde brikken mot emblemet. På USB-strøm leser den hele tiden.
- **ESP32-C6** er Zigbee *sleepy end device* når den går på batteri. Den sover mellom tastetrykkene og våkner av avbruddet fra TCA8418.
- **Batterimålingen** går via en 1 MΩ / 1 MΩ-deler som trekker under 2 µA.
- **Fjern strøm-LED-en** på PN532-modulen. Den trekker flere mA hele tiden.

Hvor lenge batteriet varer, avhenger mest av hvor ofte panelet spør Homey om status. Det må måles når fastvaren er klar, så det står ingen tall her ennå.

## Fastvare og Homey

Ikke laget ennå. Planen er:

1. **ESP-IDF Zigbee:** panelet blir en *IAS ACE*-enhet, som er standardklyngen for alarmtastaturer i Zigbee. Kode, modus og panikk sendes som IAS ACE-kommandoer. Status (av / hjemme / borte / nedtelling / alarm) kommer tilbake og vises på e-papir og LED.
2. **Hjemmealarm-appen** får en Zigbee-driver for Skjold. Den kobles til samme alarmmotor som Ring Keypad, så koder, nedtelling og varsler virker likt.
3. **RFID-brikker** registreres i innstillingene til Hjemmealarm som brukerkoder.

## Endre modellen

Alt er parametrisk i [`cad/skjold.scad`](cad/skjold.scad) (OpenSCAD 2021 eller nyere). Fonten Inter ExtraBold ligger i `cad/fonts/` (SIL Open Font License) og lastes automatisk. Vanlige justeringer:

| Parameter | Hva |
|---|---|
| `screen` | `"tft18"` eller `"epd154"` |
| `disp_mod` | Mål på skjermkortet ditt |
| `disp_off` | Flytter skjermvinduet hvis det aktive området på din modul ikke er midt på. Mål modulen først. |
| `SW_H` | Høyden på bryterne dine. Feil verdi gir taster som enten ikke trykker eller alltid er inne. |
| `board_t` | Tykkelsen på hullkortet (1,6 eller 1,2 mm) |
| `bat` | Batterimål |
| `INLAY` | Dybden på fargeinnleggene (0,6 mm = 3 lag à 0,2 mm) |
| `FIT`, `CLR` | Klaringer, hvis printeren din printer stramt |

Eksporter på nytt:

```bash
cd cad
for p in front front_logo insert insert_nfc carrier lid keys keys_text modekeys modekeys_text; do openscad -o ../stl/$p.stl -D "part=\"$p\"" skjold.scad; done
for p in front insert insert_nfc lid; do openscad -o ../stl/epapir/$p.stl -D "part=\"$p\"" -D 'screen="epd154"' skjold.scad; done
openscad -o ../print/hullkort-mal.svg -D 'part="template"' skjold.scad
```
