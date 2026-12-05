En komplett innbruddsalarm for Homey, laget for Ring Keypad (2. gen), Aqara dør- og vindussensorer og UniFi Protect-kameraer – men den fungerer med alle sensorer i Homey.

Moduser: Av, Hjemme (delvis armert, f.eks. om natta) og Borte (fullt armert), med utgangs- og inngangsforsinkelse.

Ring Keypad: koble tastaturet direkte til denne appen (Z-Wave). Tast koden og trykk Hjemme, Borte eller Av. Tastaturet viser modus, teller ned ved inn- og utgang, bruker sirenen ved alarm og blinker rødt ved feil kode. Tastatur som er koblet til en annen app kan brukes via Flow-kortet «Behandle kode fra tastatur».

Beskyttelse mot utfall: Zigbee-sensorer (særlig Aqara) faller av og til ut av nettet og melder «åpen» når de kobler seg til igjen. Appen lar aldri en slik melding utløse alarmen alene:
- Sensorer som er offline ignoreres, og du får varsel hvis de er borte lenge.
- Meldinger rett etter at en sensor er tilbake, eller fra ukjent tilstand, regnes som mistenkelige.
- Sensorer merket «Bekreft» (standard for Aqara) krever at en annen sensor også reagerer før sirenen går.
Mistenkelig eller ubekreftet aktivitet gir et varsel i stedet for alarm.

Varsler: aktivering og deaktivering (hvem og hvordan), alarm, inngangsforsinkelse, ubekreftet aktivitet, feil koder, sabotasje, sensorer offline og lavt batteri. Sendes til Homey-tidslinjen og som push til valgte brukere.

Kamera: det tas stillbilde fra valgte kameraer når alarmen går. Bruk det med Flow-kortet «Kamerabilde fra alarmen er klart».

Personvern på kamera (UniFi Protect): valgte kameraer viser svart bilde når alarmen er av. Personvernet slås av når alarmen aktiveres (per kamera for Hjemme og/eller Borte) og alltid når alarmen går, og på igjen når den deaktiveres. Krever UniFi Protect-appen, og enten en API-nøkkel fra Homey med Flow-tilgang eller to Flows per kamera med kortet «[kamera] skal vise [svart/vanlig bilde]».

Flow-kort for aktivering, deaktivering, alarm, forsinkelser, nødknapper og sensorstatus, så du kan tenne lys, spille av lyd eller sende meldinger.
