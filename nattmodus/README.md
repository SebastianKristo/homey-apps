# Nattmodus (no.kristo.nattmodus)

Nattmodus for hele huset, og Homey-systemet som sensorer. Brukes av KI MSH-appen (Innstillinger-toppkortet «God natt»).

## Nattmodus
- **Automatisk på:** ved et klokkeslett (standard 23:30) og/eller når alle som er hjemme står som «Sover» i Homey.
- **Automatisk av:** ved vekketid (hverdag/helg hver for seg), når noen som er hjemme våkner (etter et tidligst-klokkeslett), eller når alle har dratt.
- **Ved leggetid:** slukker lyset (hele huset eller valgte soner, unntatt valgte lys), pauser musikk/TV og kan sette Hjemmealarm til «Hjemme» eller «Borte».
- **Om morgenen:** kan slå Hjemmealarm av.
- Klokkeslett-reglene slår til én gang per dag, så et manuelt valg etter tiden blir stående.

Enheter: **Nattmodus** (av/på, status, neste vekking) og **Homey-system** (CPU-last, minne, lagring, oppetid, enheter, enheter offline, versjon).

Flow: *Nattmodus slo seg på/av* (med kilde), *Nattmodus er på/av*, *Slå nattmodus på/av/veksle*, *Sett vekketid for hverdager/helg/alle dager*.

Web-API (for KI MSH): `GET /status`, `POST /night { on }`, `POST /config { config }`, `GET /zones`, `GET /system`.

## Installere
```
cd nattmodus
npm install
npx homey app install
```
