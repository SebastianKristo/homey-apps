# Skjold – 3D-printet alarmpanel med Zigbee

Et veggpanel for [Hjemmealarm](../alarm/) som du printer og lodder selv. Panelet har:

- 12 talltaster og 3 modustaster (Av / Hjemme / Borte)
- RFID-brikke for av/på
- en liten e-papirskjerm som bare bruker strøm når den endres
- Zigbee via ESP32-C6, slik at panelet kobler seg rett til Homey
- strøm fra USB-C, med LiPo-batteri som reserve

Hele elektronikken sitter på et vanlig **7 × 9 cm hullkort**. Du trenger ikke å kappe kortet eller bestille PCB.

![Panelet sett forfra](renders/front.png)

| Innsiden (sett bakfra) | Sprengskisse |
|---|---|
| ![Innsiden](renders/inside.png) | ![Sprengskisse](renders/exploded.png) |

**Mål:** 160 × 96 mm. Panelet er 23 mm dypt, og tastene stikker 1,2 mm ut i tillegg.

Formen ligger nær de kommersielle tastaturene: en lys flate med taster og et mørkt sidefelt med skjerm og RFID. Utseendet er vårt eget, med Skjold-emblemet og egne ikoner.

## Deler å printe

STL-filene i [`stl/`](stl/) ligger allerede riktig vei for printing. Ingen av dem trenger støtte.

| Fil | Farge | Antall | Merknad |
|---|---|---|---|
| `front.stl` | lys (hvit/grå) | 1 | Printes med fronten ned. 0,2 mm lag, 3 vegger. |
| `insert.stl` | mørk (svart/antrasitt) | 1 | Printes med fronten ned. Limes i fronten. |
| `keys.stl` | lys | 1 | 12 taster. Toppen ned gir en glatt overflate. |
| `modekeys.stl` | lys | 1 | 3 modustaster. |
| `carrier.stl` | valgfri | 1 | Bærer bak hullkortet. |
| `lid.stl` | valgfri | 1 | Bakplate med nøkkelhull. |

**Innsatsen** er bare 1,2 mm tykk foran RFID-antennen, så brikken leses gjennom plasten. Bruk PLA eller PETG uten metall- eller karbonfyll, fordi det demper RFID-signalet.

**Tekst og ikoner** på tastene er gravert 0,6 mm. Vil du ha mørk tekst, kan du fylle sporene med akrylmaling og tørke av overskuddet.

## Komponentliste

| Del | Antall | Merknad |
|---|---|---|
| Seeed Studio XIAO ESP32C6 | 1 | Zigbee 3.0, LiPo-lader og USB-C på kortet |
| Hullkort 70 × 90 mm, 2,54 mm raster | 1 | Stripekort går også, se under |
| Taktil bryter 6 × 6 × 4,3 mm (THT) | 15 | Høyden er viktig: 4,3 mm inkludert knapp |
| Taktil bryter 6 × 6 med lang stamme (≥ 7 mm) | 1 | Sabotasjebryter mot veggen |
| TCA8418-modul (f.eks. Adafruit 4918) | 1 | Tastaturkontroller på I2C med avbrudd |
| PN532 NFC-modul («rød» V3) | 1 | Sett bryterne til I2C. Lodd ledninger, ikke stiftlist. |
| Waveshare 1,54" e-Paper Module (V2, 200 × 200) | 1 | SPI, 48 × 33 mm |
| LiPo 603450 (6 × 34 × 50 mm, ca. 1000–1200 mAh) med JST-PH | 1 | Maks 6,2 mm tykt, ellers treffer det loddepunktene |
| Aktiv summer 12 mm, 3,3 V | 1 | Holder i fronten |
| LED 3 mm + 330 Ω | 1 | Statuslys mellom skjerm og RFID |
| P-MOSFET (AO3401 eller lignende) + 100 kΩ | 2 | Slår helt av PN532 og skjermen |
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
5. **Innsatsen.** Fest skjermen mellom skinnene og PN532-modulen i rammen. Varmlim går fint. Stikk LED-en inn i hullet. Lim innsatsen ned i fronten.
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
| D3 | 21 | E-papir CS |
| D4 | 22 | SDA: TCA8418 og PN532 |
| D5 | 23 | SCL: TCA8418 og PN532 |
| D6 | 16 | E-papir DC |
| D7 | 17 | E-papir RST |
| D8 | 19 | E-papir CLK |
| D9 | 20 | E-papir BUSY |
| D10 | 18 | E-papir DIN (MOSI) |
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
| COL7 | P-MOSFET → strøm til e-papir |
| COL8 | Sabotasjebryter (inngang med hendelse) |

## Strøm og batteri

Panelet er laget for å stå på USB-C, med batteriet som reserve ved strømbrudd. Det kan også gå på batteri alene:

- **E-papir** bruker ingen strøm når bildet står stille. Den får strøm bare mens den tegnes.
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

Alt er parametrisk i [`cad/skjold.scad`](cad/skjold.scad) (OpenSCAD 2021 eller nyere). Vanlige justeringer:

| Parameter | Hva |
|---|---|
| `disp_off` | Flytter skjermvinduet hvis det aktive området på din modul ikke er midt på. Mål modulen først. |
| `SW_H` | Høyden på bryterne dine. Feil verdi gir taster som enten ikke trykker eller alltid er inne. |
| `board_t` | Tykkelsen på hullkortet (1,6 eller 1,2 mm) |
| `bat` | Batterimål |
| `FIT`, `CLR` | Klaringer, hvis printeren din printer stramt |

Eksporter på nytt:

```bash
cd cad
for p in front insert carrier lid keys modekeys; do openscad -o ../stl/$p.stl -D "part=\"$p\"" skjold.scad; done
openscad -o ../print/hullkort-mal.svg -D 'part="template"' skjold.scad
```
